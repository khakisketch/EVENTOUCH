'use strict';
const { atStep, confirmAction, finishStageTransition, openSheetManage, pressStep, reportCreated, settleAnimations, startReportCreate, startStageTransition, waitForStep } = require('./ui-journey-helpers.cjs');

// Full lifecycle through the rendered UI: ONE event created in the browser,
// then opening applications, participant signup, operator approval, a gate,
// check-in, report reflection, ending (which closes applications too) and
// archiving — all driven through the real rendered UI against the SAME real
// isolated API/PostgreSQL and the SAME current production Next build.
//
// Seeded prerequisites (disclosed, never the subject): an operator
// (AGENCY) + staff (STAFF) account with the isolated-test-only password.
// The subject event, its settings, gate, approvals, check-ins, report, and
// stage transitions are all created through rendered UI (the staff assignment
// uses its retained command: the owner took that window out on 2026-12-02).
// QR reads are software-simulated: the participant-rendered SVG QR is
// rasterized in-browser and decoded with jsQR (project dependency, same
// method as web-hanwool-audit), and the decoded synthetic value is typed
// into the staff form. No physical scanner, no camera. Decoded values are
// compared by sha256 in memory; no raw bearer is ever logged.
for (const key of ['SOLAPI_API_KEY', 'SOLAPI_API_SECRET', 'SOLAPI_SENDER', 'SOLAPI_KAKAO_PFID', 'SOLAPI_API_HOST']) delete process.env[key];
process.env.EVENTOUCH_SMS_MOCK = '1';
process.env.EVENTOUCH_MAIL_MOCK = '1';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const { prepareCaptureDir, defaultCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const path = require('node:path');
const axe = require('axe-core').source;
const jsQR = require('../apps/web/node_modules/jsqr');
const fixtureLib = require('./audit-fixture.cjs');
const { fillApplication } = require('./audit-apply.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { confirmInitialStaffDesk, typeTicket, readCode, holdResults, codeField, holdResend } = require('./audit-staff-direction.cjs');
const { openPerson } = require('./roster-filter-helpers.cjs');

const captureRoot = process.env.EVENTOUCH_CAPTURE_ROOT
  || defaultCaptureDir(`lifecycle-${crypto.randomUUID()}`);
const OUT = path.join(captureRoot, 'journey');

const sha256 = (value) => crypto.createHash('sha256').update(String(value)).digest('hex');

async function decodeRenderedTicket(page) {
  const pixels = await page.getByRole('img', { name: /행사 입장 및 퇴장용 QR/ }).locator('svg').evaluate(async (svg) => {
    const image = new Image();
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 360;
    const context = canvas.getContext('2d');
    context.fillStyle = '#fff'; context.fillRect(0, 0, 360, 360);
    context.drawImage(image, 24, 24, 312, 312);
    return Array.from(context.getImageData(0, 0, 360, 360).data);
  });
  const decoded = jsQR(Uint8ClampedArray.from(pixels), 360, 360);
  assert.ok(decoded, 'the rendered admission QR must be software-decodable');
  return decoded.data;
}

async function maskTicketInput(page) {
  const input = page.locator('#staff-ticket');
  if (await input.count() === 0) return;
  await input.evaluate((el) => {
    if (el instanceof HTMLInputElement) el.dataset.fixtureType = el.type;
    if (el instanceof HTMLInputElement) el.setAttribute('type', 'password');
  }).catch(() => {});
}
async function unmaskTicketInput(page) {
  const input = page.locator('#staff-ticket');
  if (await input.count() === 0) return;
  await input.evaluate((el) => {
    if (el instanceof HTMLInputElement) el.setAttribute('type', el.dataset.fixtureType || 'text');
  }).catch(() => {});
}

async function main() {
  prepareCaptureDir(OUT);
  process.env.TMPDIR = ensureRunTmpDir(OUT);
  const buildPath = path.join(__dirname, '..', 'apps', 'web', '.next', 'BUILD_ID');
  const buildId = fs.readFileSync(buildPath, 'utf8').trim();
  if (!buildId) throw new Error('lifecycle audit requires a production Next build');

  const dbUrl = fixtureLib.resolveAuditDatabaseUrl();
  if (!dbUrl) throw new Error('set EVENTOUCH_A11Y_DATABASE_URL (or EVENTOUCH_TEST_DATABASE_URL) to the isolated PostgreSQL');
  process.env.EVENTOUCH_TEST_DATABASE_URL = dbUrl;
  const helpers = fixtureLib.loadHelpers();
  const { startWebApiGateway } = require('../tests/helpers/web-api-gateway.cjs');
  const { hashPassword } = helpers;
  const suffix = crypto.randomUUID().replace(/-/g, '').slice(0, 12);
  const harness = await helpers.startApiHarness();
  let owned = null;
  let gateway = null;
  const checks = [];
  const errors = [];
  const check = (name, ok) => { checks.push({ name, ok: Boolean(ok) }); assert.ok(ok, name); };
  let browser;
  let completed = false;
  const ownerId = `lc-owner-${suffix}`.toLowerCase();
  const staffId = `lc-staff-${suffix}`.toLowerCase();
  const ownerEmail = `${ownerId}@example.test`;
  const staffEmail = `${staffId}@example.test`;
  const eventName = `여정 완주 행사 ${suffix.slice(0, 6)}`;
  const eventSlug = `lifecycle-${suffix.slice(0, 8)}`.toLowerCase().replace(/[^a-z0-9-]/g, '');
  const eventDate = '2027-03-20';
  const participantName = '완주 참가자 갑';
  const participantPhone = '01090000101';
  const participantBName = '완주 참가자 을';
  const participantBPhone = '01090000102';
  let eventId = null;

  const snapshot = async () => (await harness.database.query(
    'SELECT payload FROM event_workspaces WHERE event_id=$1', [eventId],
  )).rows[0].payload;
  const eventRow = async () => (await harness.database.query(
    'SELECT id, slug, org_id, payload FROM events WHERE id=$1', [eventId],
  )).rows[0];

  try {
    await helpers.insertAccount(harness.database, {
      orgId: helpers.LEGACY_ORG, id: ownerId, role: 'AGENCY', name: '완주 운영자', email: ownerEmail,
    });
    await helpers.insertAccount(harness.database, {
      orgId: helpers.LEGACY_ORG, id: staffId, role: 'STAFF', name: '완주 스태프', email: staffEmail,
    });
    const passwordHash = hashPassword(fixtureLib.FIXTURE_PASSWORD);
    await harness.database.query('UPDATE accounts SET password_hash=$1 WHERE id=ANY($2)', [passwordHash, [ownerId, staffId]]);

    owned = await fixtureLib.startOwnedNext({ apiBase: harness.baseUrl });
    {
      const res = await fetch(`${owned.baseUrl}/login`, { headers: { connection: 'close' } });
      await res.text().catch(() => '');
      if (res.status !== 200) {
        throw new Error(`lifecycle audit SSR check failed: GET /login -> ${res.status}`);
      }
    }
    gateway = await startWebApiGateway({ apiBase: harness.baseUrl, webBase: owned.baseUrl });
    const baseUrl = gateway.baseUrl;

    browser = await launchBrowser();
    const axePage = async (page, label) => {
      await page.evaluate(axe);
      const violations = await page.evaluate(async () => (await window.axe.run()).violations
        .filter((item) => ['serious', 'critical'].includes(item.impact)).map((item) => item.id));
      check(`${label}: axe serious/critical 0`, violations.length === 0);
    };
    const geometry = async (page, label, cta, scrollFirst = false) => {
      const viewport = page.viewportSize() || { width: 0, height: 0 };
      const documentWidth = await page.evaluate(() => document.documentElement.scrollWidth);
      check(`${label}: no document overflow`, documentWidth <= viewport.width + 1);
      if (cta) {
        const target = page.locator(cta).first();
        if (scrollFirst) await target.scrollIntoViewIfNeeded().catch(() => {});
        const box = await target.boundingBox().catch(() => null);
        check(`${label}: primary action visible${scrollFirst ? ' (after scroll for long forms)' : ' in the first viewport'}`,
          box !== null && box.y >= 0 && box.y + box.height <= viewport.height + 1);
        check(`${label}: primary action >= 44px`, box !== null && box.width >= 44 && box.height >= 44);
      }
    };

    // ---- 1. Operator @1280 logs in through the rendered form ----
    const op = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
    const login = await op.newPage();
    login.on('pageerror', (error) => errors.push(`login: ${error.message}`));
    await login.goto(`${baseUrl}/login`);
    await login.locator('#login-email').waitFor();
    await login.screenshot({ path: path.join(OUT, '01-login-1280-first.png') });
    await geometry(login, 'login 1280', 'button:has-text("로그인")');
    await login.locator('#login-email').fill(ownerEmail);
    await login.locator('#login-password').fill(fixtureLib.FIXTURE_PASSWORD);
    await login.getByRole('button', { name: '로그인', exact: true }).click();
    await login.waitForURL(/\/console/, { timeout: 20000 });
    check('operator login lands on the console', true);
    await login.locator('text=새 행사 만들기').first().waitFor({ timeout: 15000 });
    await login.screenshot({ path: path.join(OUT, '02-console-home-1280-first.png') });
    await geometry(login, 'console home 1280', 'button:has-text("새 행사 만들기")');
    await axePage(login, 'console home 1280');

    // ---- 2. ONE subject event created through the rendered window, one question at a time ----
    await login.getByRole('button', { name: '새 행사 만들기', exact: true }).click();
    let making = await atStep(login, 'name');
    await settleAnimations(login);
    await login.screenshot({ path: path.join(OUT, '03-create-window-1280.png') });
    await axePage(login, 'create window 1280');
    await making.getByLabel('행사 이름', { exact: true }).fill(eventName);
    await pressStep(login, 'name', '다음');
    making = await atStep(login, 'date');
    await making.getByLabel('행사 날짜', { exact: true }).fill(eventDate);
    check('date choice is echoed with its weekday', await making.getByText('2027년 3월 20일 (토)', { exact: false }).count() === 1);
    await pressStep(login, 'date', '다음');
    making = await atStep(login, 'time');
    await making.locator('[data-choice="own"]').click();
    making = await atStep(login, 'clock');
    await making.getByLabel('시작 시간', { exact: true }).fill('09:00');
    await making.getByLabel('끝나는 시간', { exact: true }).fill('18:00');
    await pressStep(login, 'clock', '다음');
    if (await waitForStep(login, ['client', 'review']) === 'client') await pressStep(login, 'client', '고객사 없이 만들기');
    making = await atStep(login, 'review');
    // The address is made from the name; the operator can still choose it before the event exists.
    await making.getByRole('button', { name: /^참가자 페이지 주소/ }).click();
    making = await atStep(login, 'slug');
    await making.getByLabel('참가자 페이지 주소', { exact: true }).fill(eventSlug);
    await pressStep(login, 'slug', '바꾸기');
    making = await atStep(login, 'review');
    check('the last window shows every answer before anything is made',
      await making.getByText(`…/event/${eventSlug}`, { exact: true }).count() === 1
      && await making.getByText(eventName, { exact: true }).count() === 1
      && await making.getByText('09:00–18:00', { exact: true }).count() === 1
      && (await harness.database.query('SELECT count(*)::int AS n FROM events WHERE slug=$1', [eventSlug])).rows[0].n === 0);
    await login.screenshot({ path: path.join(OUT, '03b-create-review-1280.png') });
    await pressStep(login, 'review', '행사 만들기');
    // Taking applications is asked right after; 「나중에」 leaves the event closed.
    making = await atStep(login, 'ask');
    await making.locator('[data-choice="later"]').click();
    await login.waitForURL(/\/console\/events\//, { timeout: 20000 });
    eventId = decodeURIComponent(new URL(login.url()).pathname.split('/').pop());
    check('subject event created through UI (id in URL)', typeof eventId === 'string' && eventId.length > 0);
    const row = await eventRow();
    check('subject event persists with the UI-driven slug', row && row.slug === eventSlug && row.payload.name === eventName);
    check('single subject identity: one event row, one workspace', (await harness.database.query(
      'SELECT count(*)::int AS n FROM events WHERE slug=$1', [eventSlug])).rows[0].n === 1);
    const home = `${baseUrl}/console/events/${encodeURIComponent(eventId)}`;
    const intakeTask = login.locator('[data-task="people"]');
    await intakeTask.waitFor({ state: 'visible', timeout: 15000 });
    check('a closed new event says on its home that nobody can apply yet',
      await intakeTask.getByText('아직 신청을 받지 않고 있습니다', { exact: true }).isVisible()
      && await login.locator('#event-stage [aria-current="step"]').innerText().then((words) => words.includes('기획')));
    await login.screenshot({ path: path.join(OUT, '04-event-home-1280-first.png'), fullPage: true });
    await geometry(login, 'event home 1280', null);
    await axePage(login, 'event home 1280');

    // ---- 3. Closed event: the task leads to 양식 설정 by keyboard, and the public pages stay shut ----
    await login.locator('[data-stage-next="READY"]').focus();
    let taskReached = false;
    for (let i = 0; i < 12 && !taskReached; i++) {
      await login.keyboard.press('Tab');
      taskReached = await login.evaluate(() => Boolean(document.activeElement?.closest('[data-task="people"]')));
    }
    check('the task that opens applications is reachable by keyboard (Tab)', taskReached);
    await login.keyboard.press('Enter');
    await login.locator('[data-form-home]').waitFor({ state: 'visible', timeout: 15000 });
    check('the task lands on 양식 설정', new URL(login.url()).pathname === `/console/events/${eventId}/form`);
    const linkRow = login.locator('[data-row="link"]');
    check('a closed event offers one way to open applications and shows no link yet',
      await login.locator('[data-intake="open"]').count() === 1 && await login.locator('[data-intake="link"]').count() === 0
      && await linkRow.getByText('참가자가 휴대폰에서 직접 신청합니다. 정원과 승인 방식도 여기서 정합니다.', { exact: true }).isVisible());
    await login.screenshot({ path: path.join(OUT, '05-form-closed-1280.png') });
    await geometry(login, 'form page 1280', null);
    await axePage(login, 'form page 1280');
    const op390 = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
    const login390 = await op390.newPage();
    login390.on('pageerror', (error) => errors.push(`login390: ${error.message}`));
    await login390.goto(`${baseUrl}/login`);
    await login390.locator('#login-email').fill(ownerEmail);
    await login390.locator('#login-password').fill(fixtureLib.FIXTURE_PASSWORD);
    await login390.getByRole('button', { name: '로그인', exact: true }).click();
    await login390.waitForURL(/\/console/, { timeout: 20000 });
    await login390.goto(`${home}/form`);
    await login390.locator('[data-intake="open"]').scrollIntoViewIfNeeded();
    await login390.screenshot({ path: path.join(OUT, '05b-form-closed-390.png') });
    await geometry(login390, 'form page 390', '[data-intake="open"]', true);
    // Public pages before anything is opened: no entry, no application form (stage gate, not assumed).
    const pubClosed = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const pubClosedEntry = await pubClosed.newPage();
    await pubClosedEntry.goto(`${baseUrl}/event/${encodeURIComponent(eventSlug)}`);
    await pubClosedEntry.getByRole('heading', { name: '행사를 찾을 수 없습니다' }).waitFor({ timeout: 15000 });
    check('a new event has no public entry', true);
    const pubClosedReg = await pubClosed.newPage();
    await pubClosedReg.goto(`${baseUrl}/event/${encodeURIComponent(eventSlug)}/register`);
    await pubClosedReg.getByRole('heading', { name: '신청할 수 없는 행사입니다' }).waitFor({ timeout: 15000 });
    check('a new event offers no application form', (await pubClosedReg.locator('form[data-ask]').count()) === 0);

    // ---- 4. Opening applications: how many, approval, contact, consent notice, then one press ----
    await login.locator('[data-intake="open"]').click();
    let opening = await atStep(login, 'count');
    await opening.getByLabel('정원', { exact: true }).fill('200');
    await pressStep(login, 'count', '다음');
    opening = await atStep(login, 'approve');
    await opening.locator('[data-choice="review"]').click();
    opening = await atStep(login, 'review');
    check('the last window names what is missing and what opening does',
      await opening.getByText('문의처가 없습니다. 티켓을 잃은 참가자가 연락할 곳이 없습니다.', { exact: true }).isVisible()
      && await opening.getByText('개인정보 동의 안내는 법률 검토를 받기 전의 초안입니다.', { exact: false }).isVisible()
      && await opening.getByText('링크를 아는 사람은 누구나 참가자 페이지를 볼 수 있게 됩니다.', { exact: true }).isVisible());
    await login.screenshot({ path: path.join(OUT, '06-opening-review-1280.png') });
    await opening.getByRole('button', { name: /^문의처/ }).click();
    opening = await atStep(login, 'contact');
    await opening.getByLabel('문의처', { exact: true }).fill('완주 사무국 02-000-0000');
    await pressStep(login, 'contact', '다음');
    opening = await atStep(login, 'review');
    await opening.getByRole('button', { name: /^개인정보 동의 안내/ }).click();
    opening = await atStep(login, 'consent');
    await opening.getByLabel('개인정보 동의 안내', { exact: true }).fill('완주 여정 동의 안내 초안');
    await pressStep(login, 'consent', '다음');
    opening = await atStep(login, 'review');
    check('what was answered is shown and the warnings go away',
      await opening.getByText('완주 여정 동의 안내 초안', { exact: true }).isVisible() && await opening.getByText('확인하고 확정', { exact: true }).isVisible()
      && await opening.getByText('200명까지', { exact: true }).isVisible() && await opening.getByText('문의처가 없습니다.', { exact: false }).count() === 0
      && await opening.getByText('법률 검토를 받기 전', { exact: false }).count() === 0);
    check('nothing is opened before the last press', (await eventRow()).payload.stage === 'DRAFT' && (await snapshot()).registrationOpen !== true);
    await axePage(login, 'opening window 1280');
    await pressStep(login, 'review', '신청 받기');
    opening = await atStep(login, 'link', 20000);
    check('the window ends with the address participants use',
      await opening.getByText(new RegExp(`/event/${eventSlug}/register$`)).count() >= 1 && await opening.getByRole('img', { name: '참가 신청 QR' }).count() === 1);
    await login.screenshot({ path: path.join(OUT, '07-opened-link-1280.png') });
    const opened = await snapshot(), openedEvent = (await eventRow()).payload;
    check('one press opens applications, moves the event to 준비 and keeps every answer',
      opened.registrationOpen === true && openedEvent.stage === 'READY' && Number(openedEvent.capacity) === 200
      && opened.approvalRequired === true && opened.consentText === '완주 여정 동의 안내 초안' && opened.participantContact === '완주 사무국 02-000-0000');
    await pressStep(login, 'link', '확인');
    await linkRow.getByText('신청을 받고 있습니다 · 신청 0명 / 정원 200명', { exact: true }).waitFor({ timeout: 15000 });
    check('양식 설정 now offers the link instead of opening', await login.locator('[data-intake="open"]').count() === 0 && await login.locator('[data-intake="link"]').count() === 1);
    await login390.locator('[data-row="link"]').getByText('신청을 받고 있습니다', { exact: false }).waitFor({ timeout: 20000 });
    check('another open page follows by itself', await login390.locator('[data-intake="open"]').count() === 0);
    await login390.screenshot({ path: path.join(OUT, '07b-opened-390.png') });

    // ---- 5. The home follows, and the public pages open ----
    await login390.goto(home);
    await login390.locator('#event-stage [aria-current="step"]').getByText('준비').waitFor({ timeout: 15000 });
    check('the home shows 준비 and no longer asks to open applications', await login390.locator('[data-task="people"]').count() === 0);
    await geometry(login390, 'event home 390', null);
    await axePage(login390, 'event home 390');
    await login390.screenshot({ path: path.join(OUT, '07c-event-home-390.png'), fullPage: true });
    await op390.close();
    await pubClosedReg.reload();
    await pubClosedReg.locator('form[data-ask]').waitFor({ timeout: 15000 });
    check('the same public address now takes applications', true);
    await pubClosed.close();

    // ---- 6. Public entry proves the publish (no auth cookie) ----
    const pub = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
    const entry = await pub.newPage();
    entry.on('pageerror', (error) => errors.push(`entry: ${error.message}`));
    await entry.goto(`${baseUrl}/event/${encodeURIComponent(eventSlug)}`);
    await entry.getByRole('link', { name: '참가 신청하기' }).waitFor({ timeout: 15000 });
    await entry.screenshot({ path: path.join(OUT, '08-public-entry-390-first.png') });
    await geometry(entry, 'public entry 390', 'a:has-text("참가 신청하기")');
    await axePage(entry, 'public entry 390');

    // ---- 7. Participant A @390 signs up through the rendered form ----
    await entry.getByRole('link', { name: '참가 신청하기' }).click();
    await entry.locator('form[data-ask]').waitFor({ timeout: 15000 });
    await entry.screenshot({ path: path.join(OUT, '09-register-390-first.png') });
    await geometry(entry, 'register 390', '[data-bottom-action] button');
    await axePage(entry, 'register 390');
    check('gated register lead promises approval, not instant issuance',
      (await entry.getByText('신청 접수 후 운영자가 승인하면 입장 QR이 표시됩니다.').count()) === 1);
    // One question per screen; the last one is the organizer's own notice with an explicit, empty checkbox.
    await fillApplication(entry, { name: participantName, phone: participantPhone }, { agree: false });
    const agree = entry.getByRole('checkbox', { name: '정보 수집 안내에 동의합니다 (필수)', exact: true });
    check('consent identifies the required choice and retains the organizer-provided notice',
      await entry.getByRole('heading', { name: '정보 수집에 동의해 주세요', exact: true }).isVisible()
      && await agree.isVisible() && await agree.getAttribute('required') !== null && !await agree.isChecked()
      && (await entry.getByText('완주 여정 동의 안내 초안', { exact: true }).count()) === 1
      && (await entry.getByText('완주 사무국 02-000-0000', { exact: false }).count()) >= 1);
    await entry.screenshot({ path: path.join(OUT, '09b-register-consent-390.png') });
    await axePage(entry, 'register consent 390');
    await agree.check();
    await entry.getByRole('button', { name: '신청하기', exact: true }).click();
    await entry.getByText('승인 대기').first().waitFor({ timeout: 15000 });
    check('signup A lands on a pending receipt', true);
    await entry.screenshot({ path: path.join(OUT, '10-ticket-pending-390-first.png') });
    await entry.screenshot({ path: path.join(OUT, '10-ticket-pending-390-full.png'), fullPage: true });
    check('pending ticket shows no entry QR',
      (await entry.getByRole('img', { name: /님의 행사 입장 및 퇴장용 QR/ }).count()) === 0);
    const peopleA = (await snapshot()).participants.filter((p) => p.phone === participantPhone);
    check('signup A persists exactly one PENDING participant', peopleA.length === 1 && peopleA[0].status === 'PENDING');

    // ---- 8. Operator approves A through the roster UI ----
    const roster = await op.newPage();
    roster.on('pageerror', (error) => errors.push(`roster: ${error.message}`));
    await roster.goto(`${baseUrl}/console/events/${encodeURIComponent(eventId)}/participants`);
    await roster.locator('#roster-search').waitFor({ timeout: 15000 });
    await roster.screenshot({ path: path.join(OUT, '11-roster-1280-first.png') });
    await geometry(roster, 'roster 1280', null);
    await axePage(roster, 'roster 1280');
    await roster.locator('#roster-search').fill(participantName);
    await roster.getByRole('button', { name: '승인', exact: true }).first().click();
    await confirmAction(roster, '승인');
    await roster.getByText(`${participantName}님의 참가를 승인했습니다.`, { exact: true }).waitFor({ timeout: 15000 });
    check('operator approval persists APPROVED for A',
      (await snapshot()).participants.find((p) => p.phone === participantPhone)?.status === 'APPROVED');

    // ---- 9. A re-checks by keyboard; rendered QR decodes to the server ticket ----
    let recheckFocused = false;
    for (let i = 0; i < 40; i++) {
      await entry.keyboard.press('Tab');
      const label = await entry.evaluate(
        () => ((document.activeElement && document.activeElement.textContent) || '').trim(),
      );
      if (label === '상태 다시 확인') { recheckFocused = true; break; }
    }
    check('pending re-check is reachable by keyboard (Tab)', recheckFocused);
    await entry.keyboard.press('Enter');
    await entry.getByRole('img', { name: /님의 행사 입장 및 퇴장용 QR/ }).waitFor({ timeout: 15000 });
    check('keyboard re-check reaches the approved QR', true);
    await entry.getByText('참가 확정').first().waitFor({ timeout: 15000 });
    await entry.screenshot({ path: path.join(OUT, '12-ticket-approved-390.png'), fullPage: true });
    const decodedA = await decodeRenderedTicket(entry);
    const serverTicketA = (await snapshot()).participants.find((p) => p.phone === participantPhone)?.ticket;
    check('rendered QR decodes to the server-issued ticket (sha256 match, bearer never logged)',
      typeof decodedA === 'string' && decodedA.length > 0 && sha256(decodedA) === sha256(serverTicketA));

    // ---- 10. Gate made through 입장·퇴장 › 출입구 설정, one question at a time ----
    await login.goto(`${home}/operations?setup=1`);
    await login.locator('[data-gate-add]').waitFor({ timeout: 15000 });
    await login.screenshot({ path: path.join(OUT, '13-operations-1280-first.png') });
    await geometry(login, 'operations 1280', '[data-gate-add]');
    await axePage(login, 'operations 1280');
    await login.locator('[data-gate-add]').click();
    const gate = await atStep(login, 'name');
    await gate.getByRole('textbox').fill('완주 입장 출입구');
    await pressStep(login, 'name', '다음');
    await (await atStep(login, 'action')).locator('[data-choice="IN"]').click();
    await pressStep(login, 'all', '추가하기');
    await login.getByText('「완주 입장 출입구」를 추가했습니다.', { exact: true }).first().waitFor({ timeout: 15000 });
    const deskId = (await snapshot()).desks[0]?.id;
    check('gate created through 출입구 설정', typeof deskId === 'string' && deskId.length > 0 && (await snapshot()).desks[0].open === true);
    await login.screenshot({ path: path.join(OUT, '14-gate-created-1280.png') });

    // ---- 11. Staff sees the unassigned state first (empty/permission state) ----
    const st = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
    const staffLogin = await st.newPage();
    staffLogin.on('pageerror', (error) => errors.push(`staff-login: ${error.message}`));
    await staffLogin.goto(`${baseUrl}/login`);
    await staffLogin.locator('#login-email').fill(staffEmail);
    await staffLogin.locator('#login-password').fill(fixtureLib.FIXTURE_PASSWORD);
    await staffLogin.getByRole('button', { name: '로그인', exact: true }).click();
    await staffLogin.waitForURL(/\/staff/, { timeout: 20000 });
    check('staff login lands on the staff hub', true);
    const staffWork = await st.newPage();
    await holdResend(staffWork);
    staffWork.on('pageerror', (error) => errors.push(`staff: ${error.message}`));
    await staffWork.goto(`${baseUrl}/staff/events/${encodeURIComponent(eventId)}`);
    await staffWork.getByText('이 행사에 대한 업무 배정이 없습니다. 운영자에게 문의하세요.', { exact: true }).waitFor({ timeout: 15000 });
    check('unassigned staff sees a stable explanation, not a loop', true);
    await staffWork.screenshot({ path: path.join(OUT, '15-staff-unassigned-390-first.png') });
    await geometry(staffWork, 'staff unassigned 390', null);

    // ---- 12. Staff assignment: hidden in the operations UI since 2026-12-02; the retained command still works ----
    // The staff-only scope is frozen: no 스태프 배정 button, 휴대폰 스태프 step or /staff address on the setup screen.
    await login.goto(`${home}/operations?setup=1`);
    await login.locator(`[data-gate-home] [data-row="${deskId}"]`).waitFor({ timeout: 15000 });
    check('출입구 설정 offers no way to assign new staff',
      (await login.getByRole('button', { name: /배정|담당 (추가|정하기)/ }).count()) === 0
      && (await login.locator('[data-gate-home]').getByText(/스태프 배정|스태프 로그인 주소/).count()) === 0);
    const assignResponse = await helpers.requestJson(harness.baseUrl, `/api/events/${encodeURIComponent(eventId)}/commands`, {
      method: 'POST',
      cookie: await helpers.sessionCookie(harness, ownerId),
      body: { commandId: `lc-assign-${suffix}`, command: 'staff.assign', payload: { accountId: staffId, type: 'DESK', targetId: deskId } },
    });
    check('the retained staff.assign command still assigns an existing STAFF account', assignResponse.status === 201);
    check('staff assignment persists through the command',
      (await snapshot()).assignments.some((a) => a.accountId === staffId && a.targetId === deskId));
    await login.screenshot({ path: path.join(OUT, '17-assigned-1280.png') });

    // ---- 13. READY→LIVE with the intake still open (ENDED edge needs it) ----
    const toLive = await startStageTransition(login, '진행 중');
    await login.screenshot({ path: path.join(OUT, '18-stage-to-live-1280.png') });
    check('the start window says the event day is another day', await toLive.step.getByText('행사일은 3월 20일 (토)입니다. 오늘이 아닙니다.', { exact: true }).isVisible());
    await finishStageTransition(login, toLive);
    check('event reaches LIVE through the step row on 행사 홈', (await eventRow()).payload.stage === 'LIVE');
    await login.screenshot({ path: path.join(OUT, '19-stage-live-1280.png') });

    // ---- 14. Staff checks in A with the decoded QR: loss → same-request retry ----
    await staffWork.goto(`${baseUrl}/staff/events/${encodeURIComponent(eventId)}`);
    await staffWork.locator('#staff-desk').waitFor({ timeout: 15000 });
    await staffWork.screenshot({ path: path.join(OUT, '20-staff-work-390-first.png') });
    await confirmInitialStaffDesk(staffWork);
    await geometry(staffWork, 'staff work 390', 'button:has-text("카메라 켜기")');
    await axePage(staffWork, 'staff work 390');
    if ((await staffWork.locator('#staff-desk').inputValue()) !== deskId) {
      await staffWork.locator('#staff-desk').selectOption(deskId);
    }
    const scanAttempts = [];
    await staffWork.route('**/api/events/*/commands', async (route) => {
      const body = route.request().postDataJSON() || {};
      if (body.command === 'check.scan') {
        if (scanAttempts.length === 0) {
          scanAttempts.push(body);
          const actual = await route.fetch();
          check('first scan commits on the real API', actual.status() === 200);
          return route.fulfill({ status: 502, contentType: 'application/json', body: '{"error":"fixture response lost"}' });
        }
        scanAttempts.push(body);
      }
      return route.continue();
    });
    await typeTicket(staffWork, decodedA);
    await geometry(staffWork, 'staff submit 390', 'button:has-text("입장 처리")', true);
    await staffWork.getByRole('button', { name: '입장 처리', exact: true }).click();
    await staffWork.getByText('연결이 끊겨 다시 보내고 있습니다').first().waitFor({ timeout: 15000 });
    check('lost scan response stays uncertain, not failed', true);
    await maskTicketInput(staffWork);
    await staffWork.screenshot({ path: path.join(OUT, '21-scan-uncertain-390.png') });
    await unmaskTicketInput(staffWork);
    await staffWork.getByRole('button', { name: '같은 요청 재확인', exact: true }).click();
    await staffWork.getByRole('button', { name: /^(다음 참가자|인쇄 없이 다음)$/ }).first().waitFor({ timeout: 15000 });
    check('retry of the identical scan completes check-in', true);
    check('retry replays the identical request (body and command id)',
      scanAttempts.length === 2
      && JSON.stringify(scanAttempts[0]) === JSON.stringify(scanAttempts[1])
      && typeof scanAttempts[0].commandId === 'string'
      && scanAttempts[0].commandId.length > 0);
    await staffWork.screenshot({ path: path.join(OUT, '22-checkin-ok-390.png'), fullPage: true });
    check('checked-in A is inside', (await snapshot()).participants.find((p) => p.phone === participantPhone)?.inside === true);
    const personAId = (await snapshot()).participants.find((p) => p.phone === participantPhone)?.id;
    check('exactly one IN check for A (no duplicate from retry)',
      (await snapshot()).checks.filter((c) => c.participantId === personAId && c.action === 'IN').length === 1);

    // ---- 15. Staff failure state: unknown ticket keeps the typed input ----
    await staffWork.getByRole('button', { name: /^(다음 참가자|인쇄 없이 다음)$/ }).first().click();
    await typeTicket(staffWork, 'ET-INVALID-CODE-0000');
    await staffWork.getByRole('button', { name: '입장 처리', exact: true }).click();
    const failureSection = staffWork.locator('[role="region"][aria-label="스캔 실패"]');
    await failureSection.waitFor({ timeout: 15000 });
    const failureText = ((await failureSection.getByRole('alert').first().innerText()) || '').trim();
    check('failed scan states the error explicitly (alert, not a silent wait)',
      failureText.length > 0 && /티켓|스캔|다시|확인/.test(failureText));
    await maskTicketInput(staffWork);
    await staffWork.screenshot({ path: path.join(OUT, '23-scan-failed-390.png') });
    await unmaskTicketInput(staffWork);
    check('failed scan keeps the typed code for correction', (await readCode(staffWork)) === 'ET-INVALID-CODE-0000');
    await staffWork.unrouteAll({ behavior: 'wait' }).catch(() => {});

    // ---- Staff @320: assigned work on the narrow viewport ----
    const st320 = await browser.newContext({ viewport: { width: 320, height: 568 }, reducedMotion: 'reduce' });
    const staffLogin320 = await st320.newPage();
    staffLogin320.on('pageerror', (error) => errors.push(`staff320: ${error.message}`));
    await staffLogin320.goto(`${baseUrl}/login`);
    await staffLogin320.locator('#login-email').fill(staffEmail);
    await staffLogin320.locator('#login-password').fill(fixtureLib.FIXTURE_PASSWORD);
    await staffLogin320.getByRole('button', { name: '로그인', exact: true }).click();
    await staffLogin320.waitForURL(/\/staff/, { timeout: 20000 });
    const work320 = await st320.newPage();
    work320.on('pageerror', (error) => errors.push(`staff320: ${error.message}`));
    await work320.goto(`${baseUrl}/staff/events/${encodeURIComponent(eventId)}`);
    await work320.locator('#staff-desk').waitFor({ timeout: 15000 });
    await work320.screenshot({ path: path.join(OUT, '22b-staff-work-320-first.png') });
    await confirmInitialStaffDesk(work320);
    // The typed-code form (and its 입장 처리 action) opens from the 코드 입력 sheet; camera scanning is the main path.
    await codeField(work320);
    await geometry(work320, 'staff work 320', 'button:has-text("입장 처리")', true);
    await axePage(work320, 'staff work 320');
    check('assigned staff work renders on 320', true);
    await st320.close();

    // ---- 16. Usable-ticket re-check: transient loss keeps the mounted QR ----
    {
      let ticketCalls = 0;
      await entry.route('**/api/public/events/*/ticket', async (route) => {
        ticketCalls += 1;
        if (ticketCalls === 1) {
          return route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"fixture ticket read lost"}' });
        }
        return route.continue();
      });
      await entry.getByRole('button', { name: '상태 다시 확인', exact: true }).click();
      await entry.getByText('입장 가능 여부는 확정되지 않았습니다').first().waitFor({ timeout: 15000 });
      check('transient re-check failure keeps the mounted QR with a retry path',
        (await entry.getByRole('img', { name: /님의 행사 입장 및 퇴장용 QR/ }).count()) === 1);
      await entry.screenshot({ path: path.join(OUT, '23b-recheck-transient-390.png') });
      await entry.getByRole('button', { name: '상태 다시 확인', exact: true }).click();
      await entry.getByText('입장 중', { exact: true }).waitFor({ timeout: 15000 });
      // Settle gate: the resting label is back, so the counts below cannot
      // race the in-flight retry (waitFor polls until the resting label
      // matches, which is only true after the retry settles).
      await entry.getByRole('button', { name: '상태 다시 확인', exact: true }).waitFor({ timeout: 15000 });
      check('usable re-check succeeds on retry without reload',
        (await entry.getByRole('img', { name: /님의 행사 입장 및 퇴장용 QR/ }).count()) === 1
        && (await entry.getByText('입장 가능 여부는 확정되지 않았습니다').count()) === 0);
      await entry.unrouteAll({ behavior: 'wait' }).catch(() => {});
    }

    // ---- 17. B @320: signup → approval → decoded usable QR ----
    const ctxB = await browser.newContext({ viewport: { width: 320, height: 568 }, reducedMotion: 'reduce' });
    const regB = await ctxB.newPage();
    regB.on('pageerror', (error) => errors.push(`registerB: ${error.message}`));
    await regB.goto(`${baseUrl}/event/${encodeURIComponent(eventSlug)}/register`);
    await regB.locator('form[data-ask]').waitFor({ timeout: 15000 });
    await regB.screenshot({ path: path.join(OUT, '24-register-b-320-first.png') });
    await geometry(regB, 'register B 320', '[data-bottom-action] button');
    await fillApplication(regB, { name: participantBName, phone: participantBPhone });
    await regB.getByRole('button', { name: '신청하기', exact: true }).click();
    await regB.getByText('승인 대기').first().waitFor({ timeout: 15000 });
    await roster.goto(`${baseUrl}/console/events/${encodeURIComponent(eventId)}/participants`);
    await roster.locator('#roster-search').fill(participantBName);
    await roster.getByRole('button', { name: '승인', exact: true }).first().click();
    await confirmAction(roster, '승인');
    await roster.getByText(`${participantBName}님의 참가를 승인했습니다.`, { exact: true }).waitFor({ timeout: 15000 });
    await regB.getByRole('button', { name: '상태 다시 확인', exact: true }).click();
    await regB.getByRole('img', { name: /님의 행사 입장 및 퇴장용 QR/ }).waitFor({ timeout: 15000 });
    check('participant B reaches a usable QR before cancellation', true);
    await regB.screenshot({ path: path.join(OUT, '25-ticket-b-approved-320.png'), fullPage: true });
    const decodedB = await decodeRenderedTicket(regB);
    const serverTicketB = (await snapshot()).participants.find((p) => p.phone === participantBPhone)?.ticket;
    check('rendered B QR decodes to the server-issued ticket (sha256 match, bearer never logged)',
      typeof decodedB === 'string' && decodedB.length > 0 && sha256(decodedB) === sha256(serverTicketB));
    const personBId = (await snapshot()).participants.find((p) => p.phone === participantBPhone)?.id;

    // ---- 18. Cancel B: usable re-check ends the stale QR without reload ----
    await roster.locator('#roster-search').fill(participantBName);
    let sheetB = await openPerson(roster, participantBName);
    await openSheetManage(roster);
    await sheetB.getByRole('combobox', { name: /^신청 상태/ }).selectOption('CANCELLED');
    await roster.getByRole('alertdialog', { name: `${participantBName}님의 신청을 취소할까요?` }).getByRole('button', { name: '신청 취소', exact: true }).click();
    await roster.getByText(`${participantBName}님의 신청을 취소했습니다.`, { exact: true }).waitFor({ timeout: 15000 });
    check('operator cancel persists CANCELLED for B',
      ((await snapshot()).participants.find((p) => p.phone === participantBPhone) || {}).status === 'CANCELLED');
    await regB.getByRole('button', { name: '상태 다시 확인', exact: true }).click();
    await regB.getByText('티켓을 사용할 수 없습니다').waitFor({ timeout: 15000 });
    check('usable re-check ends the stale QR without reload', true);
    check('invalidated ticket shows no entry QR after re-check',
      (await regB.getByRole('img', { name: /님의 행사 입장 및 퇴장용 QR/ }).count()) === 0);
    await regB.screenshot({ path: path.join(OUT, '26-ticket-b-invalidated-320.png'), fullPage: true });
    // Staff scans the decoded (now revoked) B ticket: rejected, no new IN.
    await staffWork.getByRole('button', { name: /^(다음 참가자|인쇄 없이 다음)$/ }).first().click().catch(() => {});
    await typeTicket(staffWork, decodedB);
    await staffWork.getByRole('button', { name: '입장 처리', exact: true }).click();
    await staffWork.locator('[role="region"][aria-label="스캔 실패"]').waitFor({ timeout: 15000 });
    check('staff scan of the cancelled ticket is rejected',
      ((await staffWork.locator('[role="region"][aria-label="스캔 실패"]').getByRole('alert').first().innerText()) || '').trim().length > 0);
    await maskTicketInput(staffWork);
    await staffWork.screenshot({ path: path.join(OUT, '26b-scan-cancelled-rejected-390.png') });
    await unmaskTicketInput(staffWork);
    check('cancelled scan leaves no extra IN record',
      (await snapshot()).checks.filter((c) => c.participantId === personBId && c.action === 'IN').length === 0);
    // Recovery: re-approve B. The server rotates the bearer on reinstatement
    // (setParticipantStatus → reissueTicket), so the previously decoded QR
    // must stay dead at the desk while the record is live again.
    await sheetB.getByRole('combobox', { name: /^신청 상태/ }).selectOption('APPROVED');
    await confirmAction(roster, '다시 승인');
    await roster.getByText(`${participantBName}님의 참가를 승인했습니다.`, { exact: false }).first().waitFor({ timeout: 15000 });
    const reapprovedB = (await snapshot()).participants.find((p) => p.phone === participantBPhone) || {};
    check('operator re-approval persists APPROVED for B (recovery)', reapprovedB.status === 'APPROVED');
    check('reinstatement rotates the bearer (old decoded QR stays dead)',
      typeof reapprovedB.ticket === 'string' && sha256(reapprovedB.ticket) !== sha256(decodedB));
    // Staff scans the OLD decoded B ticket after rotation: rejected, no IN.
    await staffWork.getByRole('button', { name: /^(다음 참가자|인쇄 없이 다음)$/ }).first().click().catch(() => {});
    await typeTicket(staffWork, decodedB);
    await staffWork.getByRole('button', { name: '입장 처리', exact: true }).click();
    await staffWork.locator('[role="region"][aria-label="스캔 실패"]').waitFor({ timeout: 15000 });
    check('rotated-out bearer is rejected after reinstatement',
      ((await staffWork.locator('[role="region"][aria-label="스캔 실패"]').getByRole('alert').first().innerText()) || '').trim().length > 0);
    check('rotated-out scan leaves no IN record',
      (await snapshot()).checks.filter((c) => c.participantId === personBId && c.action === 'IN').length === 0);
    // B's device held the cleared bearer: reload preserves the rejection (no
    // resurrection without the recovery route, which mock-SMS events
    // honestly do not offer — production shows the recover link instead).
    await regB.reload();
    await regB.getByRole('heading', { name: '티켓을 사용할 수 없습니다', exact: true }).waitFor({ timeout: 15000 });
    check('cleared bearer cannot regain authority, even after re-approval', true);
    check('rejected state shows no entry QR',
      (await regB.getByRole('img', { name: /님의 행사 입장 및 퇴장용 QR/ }).count()) === 0);
    await regB.screenshot({ path: path.join(OUT, '26c-ticket-b-missing-320.png'), fullPage: true });
    await ctxB.close();

    // ---- 19. Operator report reflects the persisted journey (still LIVE) ----
    const rep = await op.newPage();
    rep.on('pageerror', (error) => errors.push(`report: ${error.message}`));
    await rep.goto(`${home}/reports`);
    await rep.getByText('아직 보고서가 없습니다', { exact: true }).waitFor({ timeout: 15000 });
    await rep.screenshot({ path: path.join(OUT, '27-reports-1280-first.png') });
    // With no saved report 보고서 만들기 is the page's one strong action; it opens a small window that shows the numbers first.
    await geometry(rep, 'reports 1280', 'button:has-text("보고서 만들기"):visible');
    await axePage(rep, 'reports 1280');
    const makeReport = await startReportCreate(rep);
    await rep.screenshot({ path: path.join(OUT, '28-report-create-1280.png') });
    await makeReport.getByRole('button', { name: '보고서 만들기', exact: true }).click();
    const reportTitle = `${eventName} 결과 보고서`;
    await reportCreated(rep, reportTitle);
    await rep.locator('#report-detail').waitFor({ timeout: 15000 });
    await rep.screenshot({ path: path.join(OUT, '29-report-detail-1280.png'), fullPage: true });
    // 2026-12-23 (owner 시안): the saved report is a slide deck; its data slide prints the frozen check-in count.
    const made = (await snapshot()).reports.find(report => report.title === reportTitle);
    const deck = await rep.context().newPage();
    await deck.goto(`${home}/reports/${made.id}/slides`);
    check('report snapshot counts the real check-in', made.snapshot.metrics.checked === 1 && made.snapshot.metrics.inside === 1
      && /1명\s*QR 체크인 참가자/.test(await deck.getByRole('main', { name: '슬라이드' }).innerText()));
    await deck.close();
    await rep.close();

    // ---- 20. LIVE→ENDED: ending the event closes applications with it ----
    const peopleBefore = (await snapshot()).participants.length;
    check('applications are still open right before the end', (await snapshot()).registrationOpen === true);
    const toEnded = await startStageTransition(login, '종료');
    await login.screenshot({ path: path.join(OUT, '30a-stage-to-ended-1280.png') });
    await axePage(login, 'closing window 1280');
    await finishStageTransition(login, toEnded);
    check('ending persists and applications end with it',
      (await eventRow()).payload.stage === 'ENDED' && (await snapshot()).registrationOpen !== true);
    await login.goto(home);
    await login.locator('#event-stage [aria-current="step"]').getByText('종료').waitFor({ timeout: 15000 });
    check('the home of an ended event offers no further step', await login.locator('[data-stage-next]').count() === 0);
    await login.goto(`${home}/form`);
    await linkRow.getByText('끝난 행사라서 신청을 받을 수 없습니다.', { exact: true }).waitFor({ timeout: 15000 });
    check('양식 설정 says why nobody can apply and offers no opening',
      await login.locator('[data-intake="open"], [data-intake="link"]').count() === 0);
    await login.screenshot({ path: path.join(OUT, '30b-form-ended-1280.png') });
    // Public pages after the end: the entry hides the application link, the application page hides the form.
    const pubEnded = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const pubEndedEntry = await pubEnded.newPage();
    await pubEndedEntry.goto(`${baseUrl}/event/${encodeURIComponent(eventSlug)}`);
    await pubEndedEntry.getByText('종료된 행사입니다.', { exact: true }).first().waitFor({ timeout: 15000 });
    check('the entry of an ended event no longer offers an application link',
      (await pubEndedEntry.getByRole('link', { name: '참가 신청하기' }).count()) === 0);
    await pubEndedEntry.screenshot({ path: path.join(OUT, '30c-entry-ended-closed-390-first.png') });
    const pubEndedReg = await pubEnded.newPage();
    await pubEndedReg.goto(`${baseUrl}/event/${encodeURIComponent(eventSlug)}/register`);
    await pubEndedReg.getByText('종료된 행사입니다.', { exact: true }).first().waitFor({ timeout: 15000 });
    check('the application page of an ended event renders the closed state, not a live form',
      (await pubEndedReg.locator('form[data-ask]').count()) === 0);
    await pubEndedReg.screenshot({ path: path.join(OUT, '30d-register-ended-closed-390.png') });
    await pubEnded.close();
    // Server authority: direct signup in ENDED fails 409 and persists nothing.
    {
      const version = (await snapshot()).publishedVersion;
      const res = await helpers.requestJson(harness.baseUrl, `/api/events/${encodeURIComponent(eventSlug)}/signup`, {
        method: 'POST',
        body: { commandId: crypto.randomUUID(), formVersion: version, name: '종료 후 신청자', phone: '01090000999' },
      });
      check('direct signup in ENDED is rejected 409 by the server', res.status === 409);
      check('rejected signup persists no participant',
        (await snapshot()).participants.length === peopleBefore);
    }
    // 보관 is a separate later step that starts from 결과 보고서.
    const toArchive = await startStageTransition(login, '보관');
    await login.screenshot({ path: path.join(OUT, '30-stage-to-archive-1280.png') });
    await finishStageTransition(login, toArchive);
    check('event reaches ARCHIVED from 결과 보고서', (await eventRow()).payload.stage === 'ARCHIVED');
    await login.screenshot({ path: path.join(OUT, '31-stage-archived-1280.png') });
    // Closed public state: registration no longer accepts (reliable marker, no fixed sleep).
    const closed = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const closedPage = await closed.newPage();
    await closedPage.goto(`${baseUrl}/event/${encodeURIComponent(eventSlug)}/register`);
    await closedPage.getByRole('heading', { name: '신청할 수 없는 행사입니다' }).waitFor({ timeout: 15000 });
    await closedPage.screenshot({ path: path.join(OUT, '32-register-closed-390.png') });
    check('closed event no longer offers a live signup form',
      (await closedPage.locator('form[data-ask]').count()) === 0);
    await closed.close();

    check('no unexpected browser runtime errors', errors.length === 0);
    completed = true;
  } finally {
    let finalBuildId = '';
    try {
      finalBuildId = fs.readFileSync(buildPath, 'utf8').trim();
    } catch { /* A removed artifact cannot substantiate a successful audit. */ }
    if (finalBuildId !== buildId) {
      completed = false;
      errors.push('Next build changed or disappeared during the audit');
      process.exitCode = 1;
    }
    try {
      const finalPayload = eventId
        ? (await harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [eventId])).rows[0]?.payload || null
        : null;
      const finalEvent = eventId
        ? (await harness.database.query('SELECT slug, payload FROM events WHERE id=$1', [eventId])).rows[0] || null
        : null;
      fs.writeFileSync(path.join(OUT, 'verification.json'), JSON.stringify({
        completed, checks, errors,
        build: buildId,
        buildSource: 'apps/web/.next/BUILD_ID',
        subject: eventId ? {
          eventId, slug: eventSlug, name: eventName,
          stage: finalEvent?.payload?.stage || null,
          participants: Array.isArray(finalPayload?.participants) ? finalPayload.participants.map((p) => ({
            id: p.id, name: p.name, phone: String(p.phone || '').replace(/\d(?=\d{4})/g, '*'),
            status: p.status, inside: p.inside === true,
          })) : [],
          checks: Array.isArray(finalPayload?.checks) ? finalPayload.checks.map((c) => ({
            participantId: c.participantId, action: c.action,
          })) : [],
          reports: Array.isArray(finalPayload?.reports) ? finalPayload.reports.map((r) => ({
            id: r.id, title: r.title, status: r.status, version: r.version,
          })) : [],
          assignments: Array.isArray(finalPayload?.assignments) ? finalPayload.assignments.map((a) => ({
            accountId: a.accountId, type: a.type,
          })) : [],
          registrationOpen: finalPayload?.registrationOpen === true,
        } : null,
        disclosures: [
          'isolated synthetic accounts (agency owner + staff) seeded with an isolated-test-only password; logins driven through the rendered login form',
          'ONE subject event created through the rendered create window; every setting, gate, approval, check-in, report, and stage transition driven through rendered UI on the same isolated API/PostgreSQL and the same production Next build (the staff assignment alone uses its retained command)',
          'QR reads are software simulation, not camera scans: each participant-rendered SVG QR is rasterized in-browser and decoded with jsQR, compared by sha256 to the server-issued subject ticket in memory, and the decoded value is typed into the staff form; no raw bearer is logged (phones masked, ticket hashes compared, never printed)',
          'first staff scan response replaced with intercepted 502 after a real 200 commit (simulated loss); both request bodies and command ids captured and compared, exactly one persisted check asserted',
          'staff ticket entry is manual typing of the decoded bearer (simulated QR read); input masked as password dots for failure screenshots only, value asserted separately and restored',
          'QR images necessarily encode synthetic bearers of the dropped disposable schema; no raw bearer appears in logs',
          'usable-ticket re-check (manual, same in-tab bearer, no new persistence): transient 500 keeps the mounted QR with a retry path; definitive 404 clears the bearer and ends the stale QR without reload; cancellation plus re-approval proven at 320/390 — reinstatement rotates the bearer (old decoded QR stays rejected at the desk with no IN), and the cleared device lands on missing without resurrection (mock-SMS events honestly offer no recovery link; production shows it)',
          'cancelled-ticket staff scan proven rejected with no extra IN record, using the same decoded rendered QR',
          'LIVE→ENDED closes applications in the same press: public entry and application page provably render the closed state, direct API signup provably 409s with no persisted participant, then the event is archived from 결과 보고서',
          'opening applications is one window (how many, approval, contact, consent notice, confirm): nothing is stored before the last press, which also moves the event to 준비',
          'keyboard paths use real key presses throughout: pending re-check reached by Tab cycling (up to 40 Tabs) + Enter, the home task that opens applications reached by Tab + Enter, usable re-check and staff retry driven by click only',
          'no fixed sleeps on loaded/closed-state assertions; every readiness gate waits on a rendered marker',
          'Chromium only; no real device, Safari, screen-reader listening, real messages, or customer acceptance',
        ],
      }, null, 2), { mode: 0o600 });
      if (completed) console.log(`[lifecycle-journey] ${checks.length} checks passed; evidence: ${OUT}`);
    } finally {
      try {
        if (browser) await browser.close();
      } finally {
        try { if (gateway) await gateway.close(); } finally {
          try { if (owned) await owned.close(); } finally {
            await harness.close();
          }
        }
      }
    }
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });

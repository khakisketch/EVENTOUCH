'use strict';
const { atStep, pressStep, settleLayout } = require('./ui-journey-helpers.cjs');

// Event-card product audit: the current directory-row implementation,
// published-only theme link, and
// in-dialog duplication against a real production build with an isolated
// API/PostgreSQL fixture. Nothing here touches a deployed, review, or shared
// database: all writes land in the harness's dropped schema.
//
// The retired A2 full-header tint is historical. This audit checks the
// current directory-row implementation and published-color treatment; it does
// not make those choices mandatory for other screens.
// The customer published attendee home itself is untouched by this audit.
// Captures honor EVENTOUCH_CAPTURE_ROOT when set, else
// /tmp/eventouch-private-<uid>/eventouch-captures/event-card-a2/. (per-run leaf; fresh per run).
//
// Run after `npm run build` with an isolated database, e.g.
//   EVENTOUCH_TEST_DATABASE_URL='postgres://...' npm run web:cards:audit
// Chromium: root Playwright + CHROMIUM_EXECUTABLE when set (audit-browser).
for (const key of ['SOLAPI_API_KEY', 'SOLAPI_API_SECRET', 'SOLAPI_SENDER', 'SOLAPI_KAKAO_PFID']) delete process.env[key];
process.env.EVENTOUCH_SMS_MOCK = '1';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { prepareCaptureDir, ensureCaptureDir, defaultCaptureDir, runStamp, ensureRunTmpDir } = require('./capture-dir.cjs');
const path = require('node:path');
const crypto = require('node:crypto');
const { startAuditFixture } = require('./audit-fixture.cjs');
const { launchBrowser } = require('./audit-browser.cjs');

const OUT = process.env.EVENTOUCH_CAPTURE_ROOT
  ? path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'event-card-a2', 'after')
  : path.join(defaultCaptureDir(`event-card-a2-${runStamp()}`), 'after');

// Browser-serializable: transparent children expose their ancestor paint.
// Unsupported paint fails closed rather than inventing a contrast result.
function effectiveBackground(element) {
  const rgb = [0, 0, 0];
  let coverage = 0;
  for (let node = element; node; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (Number(style.opacity) !== 1) throw new Error('group opacity requires pixel-based background measurement');
    if (coverage === 1) continue;
    if (style.backgroundImage !== 'none') throw new Error('background image requires pixel-based background measurement');
    const match = /^rgba?\(\s*([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\s*\)$/.exec(style.backgroundColor);
    if (!match) throw new Error(`expected an rgb color, got ${style.backgroundColor}`);
    const color = match.slice(1, 4).map(Number);
    const alpha = match[4] === undefined ? 1 : Number(match[4]);
    if (color.some(channel => !Number.isFinite(channel) || channel < 0 || channel > 255) || !Number.isFinite(alpha) || alpha < 0 || alpha > 1) {
      throw new Error(`invalid rgb color: ${style.backgroundColor}`);
    }
    const contribution = (1 - coverage) * alpha;
    for (let i = 0; i < 3; i++) rgb[i] += color[i] * contribution;
    coverage += contribution;
  }
  if (coverage !== 1) throw new Error('no explicit opaque background behind the audited content');
  return rgb.map(Math.round);
}

async function main() {
  prepareCaptureDir(OUT);
  process.env.TMPDIR = ensureRunTmpDir(OUT);
  const buildId = fs.readFileSync(path.join(__dirname, '..', 'apps', 'web', '.next', 'BUILD_ID'), 'utf8').trim();
  assert.ok(buildId, 'event-card-a2 audit requires a production Next build');
  // Historical baseline pointer: the A2 mock below is retired. This audit
  // checks the current directory-row example only; it does not define a global
  // design authority. No fake product "before" render is manufactured here.
  ensureCaptureDir(path.join(OUT, '..', 'before'));
  fs.writeFileSync(
    path.join(OUT, '..', 'before', 'source.json'),
    JSON.stringify({
      note: 'RETIRED A2 reference (historical only). Current implementation uses a flat directory row with an 8px identity dot; this audit checks that example, not a required pattern for other screens.',
      retiredMock: '/tmp/opencode/eventouch-captures/event-card-abc/visual.html?view=A2',
      retiredCaptures: [
        '/tmp/opencode/eventouch-captures/event-card-a-visual/a2-1139.png',
        '/tmp/opencode/eventouch-captures/event-card-a-visual/a2-390.png',
        '/tmp/opencode/eventouch-captures/event-card-a-visual/compare1440.png',
      ],
    }, null, 2), { mode: 0o600, flag: 'wx' },
  );
  const f = await startAuditFixture();
  const verdicts = [];
  const check = (name, ok, detail) => {
    verdicts.push({ name, ok: Boolean(ok), detail: detail ?? null });
    assert.ok(ok, `${name}${detail ? `: ${detail}` : ''}`);
  };
  const run = async (eventId, cookie, command, payload) => {
    const r = await f.helpers.requestJson(f.harness.baseUrl, `/api/events/${eventId}/commands`, {
      cookie, method: 'POST', body: { commandId: crypto.randomUUID(), command, payload },
    });
    assert.ok(r.status >= 200 && r.status < 300, `${command} -> ${r.status} ${JSON.stringify(r.json)}`);
    return r.json;
  };
  let browser;
  try {
    const ownerCookie = await f.helpers.sessionCookie(f.harness, `audit-owner-${f.suffix}`);
    const savePage = async (eventId, backgroundColor) => {
      await run(eventId, ownerCookie, 'attendee.page.save', {
        intro: '감사 소개 문구입니다.',
        accent: '#E76D26',
        showAnnouncements: true,
        showSchedule: true,
        showVenue: true,
        showPrograms: true,
        homeStyle: { backgroundColor },
      });
    };
    const publishPage = async (eventId) => {
      await run(eventId, ownerCookie, 'attendee.page.publish', {});
    };
    // Long name + unknown schedule (wrapping, explicit unknown labels).
    const longName = '아주 긴 이름의 검증 행사 '.repeat(6).trim();
    // A real near-term event is needed to test the highlighted date voice;
    // the other published/draft fixtures remain useful even on a future date.
    const localDate = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    const today = localDate(new Date());
    const tomorrowDate = new Date(); tomorrowDate.setDate(tomorrowDate.getDate() + 1);
    const pastDate = new Date(); pastDate.setDate(pastDate.getDate() - 2);
    const seed = [
      // [idSuffix, name, date, stage, pageFlow]
      ['navy', '남색 게시 행사', '2027-02-10', 'READY', { save: '#17252B', publish: true }],
      ['white', '흰색 게시 행사', '2027-02-11', 'LIVE', { save: '#FFFFFF', publish: true }],
      ['brand', '주황 게시 행사', '2027-02-12', 'DRAFT', { save: '#E76D26', publish: true }],
      ['draftonly', '초안만 있는 행사', '2027-02-13', 'DRAFT', { save: '#E76D26', publish: false }],
      ['undated', longName, '', 'DRAFT', null],
      ['today', '오늘 진행 검증 행사', today, 'READY', { save: '#17252B', publish: true }],
      ['tomorrow', '내일 진행 검증 행사', localDate(tomorrowDate), 'READY', null],
      ['ended', '종료 검증 행사', localDate(pastDate), 'ENDED', null],
    ];
    for (const [suffix, name, date, stage, flow] of seed) {
      const id = `cards-${suffix}-${f.suffix}`;
      await f.helpers.insertEvent(f.harness.database, {
        orgId: f.helpers.LEGACY_ORG,
        id, slug: id,
        payload: { id, slug: id, name, stage, date, start: date ? '09:00' : '', end: date ? '17:00' : '', features: ['screen'] },
        workspace: f.helpers.emptyWorkspace(),
      });
      if (flow?.save) await savePage(id, flow.save);
      if (flow?.publish) await publishPage(id);
    }
    // One pending approval on the fixture event so its card must carry the
    // direct approval link: import an approved row, then move it back to
    // PENDING through the real operator status path.
    // The running event shows as the page's one live card (no row action), so the pending approval
    // goes on a regular row.
    const pendingEvent = `cards-navy-${f.suffix}`;
    const imported = await run(pendingEvent, ownerCookie, 'participant.import', {
      rows: [{ name: '대기 참가자', phone: '01099998888', company: '대기 업체' }],
    });
    const importedId = imported.participants[0].id;
    await run(pendingEvent, ownerCookie, 'participant.status', { id: importedId, status: 'PENDING' });

    browser = await launchBrowser();
    const context = await browser.newContext();
    const pageerrors = [];
    await context.addCookies([{ name: 'etko_session', value: decodeURIComponent(ownerCookie.slice('etko_session='.length)), url: f.baseUrl }]);
    const page = await context.newPage();
    page.on('pageerror', (error) => pageerrors.push(String(error && error.message || error)));

    // The directory is the confirmed flat-row list (docs: DESIGN.md "행사 목록 확정 구성", pinned by
    // web-console-events-composition and the redesign smoke audit); the old white-card paint,
    // identity-dot and entry-zone checks belonged to the retired card layout. What this audit still
    // owns on the directory is what the create/duplicate dialogs depend on.
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      await page.goto(`${f.baseUrl}/console`, { waitUntil: 'networkidle' });
      await page.locator('#console-event-directory').waitFor();
      check(`console directory ready at ${width}px`, true);
      // A row with pending approvals keeps one direct link to that queue, at a touch-sized target.
      const approval = page.getByRole('link', { name: /승인 대기 \d+명 처리/ }).first();
      check(`pending row keeps a direct approval link at ${width}px`, (await approval.count()) === 1);
      check(`approval link targets the PENDING queue at ${width}px`, ((await approval.getAttribute('href')) || '').includes('participants?status=PENDING'));
      const approvalBox = await approval.boundingBox();
      check(`approval link keeps a 44px target at ${width}px`, Boolean(approvalBox) && approvalBox.height >= 44, JSON.stringify(approvalBox));
      check(`no per-event duplicate button at ${width}px`, (await page.getByRole('button', { name: '복제', exact: true }).count()) === 0);
      for (const [, name] of seed) {
        check(`seeded event "${name.slice(0, 12)}" is listed at ${width}px`, (await page.getByText(name.slice(0, 12), { exact: false }).count()) >= 1);
      }
      check(`long event name wraps inside its row at ${width}px`, await page.getByText(longName.slice(0, 20), { exact: false }).first()
        .evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
      check(`no horizontal overflow at ${width}px`, await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
      await page.screenshot({ path: path.join(OUT, `console-${width}.png`), fullPage: true });
    }

    // -- 새 행사 만들기: 한 화면에 하나씩 묻고, 다 답하면 「이대로 만들까요?」에서 만든다 (owner 2026-12-28) --
    const openCreate = async () => {
      await page.goto(`${f.baseUrl}/console`, { waitUntil: 'networkidle' });
      await page.locator('#console-event-directory').waitFor();
      await page.getByRole('button', { name: '새 행사 만들기' }).click();
      const step = await atStep(page, 'name');
      // The window scales in; a box read mid-transition reports a target nobody ever presses. Measure at rest.
      await settleLayout(page);
      return step;
    };
    const line = (step, label) => step.getByRole('button', { name: new RegExp(`^${label}`, 'u') });
    const lines = async (step) => (await step.locator('button').allInnerTexts()).map((text) => text.replace(/\s+/gu, ' ').trim());
    const eventsNamed = async (name) => {
      const state = await f.helpers.requestJson(f.harness.baseUrl, '/api/bootstrap', { cookie: ownerCookie });
      return (state.json.state.events || []).filter((item) => item.name === name);
    };
    /** 「신청을 받을까요?」에서 나중에 하기로 하면 만든 행사로 간다. */
    const enterMade = async () => {
      await (await atStep(page, 'ask')).locator('[data-choice="later"]').click();
      await page.waitForURL(/\/console\/events\/.+/, { timeout: 20000 });
      return decodeURIComponent(page.url().split('/console/events/')[1].split(/[?#]/)[0]);
    };
    /** 지난 행사를 골라 「이대로 복사할까요?」까지 간다. */
    const copyOf = async (name, date = '2027-03-10') => {
      await openCreate();
      await pressStep(page, 'name', '지난 행사 복사하기');
      await (await atStep(page, 'source')).getByRole('button', { name: new RegExp(`^${name}`, 'u') }).click();
      check(`the copy of "${name}" is named after it`, (await (await atStep(page, 'name')).getByLabel('행사 이름', { exact: true }).inputValue()) === `${name} 복사본`);
      await pressStep(page, 'name', '다음');
      const day = (await atStep(page, 'date')).getByLabel('행사 날짜', { exact: true });
      check(`the copy of "${name}" asks for its own date`, (await day.inputValue()) === '');
      await day.fill(date);
      await pressStep(page, 'date', '다음');
      return atStep(page, 'review');
    };

    await page.setViewportSize({ width: 1280, height: 900 });
    let step = await openCreate();
    check('the first question is the name, with nothing else on the screen', (await step.locator('input:visible').count()) === 1
      && await step.getByLabel('행사 이름', { exact: true }).evaluate((el) => document.activeElement === el));
    check('the first question has no way back and offers a copy of an earlier event', (await step.getByRole('button', { name: '이전 질문', exact: true }).count()) === 0
      && await step.getByRole('button', { name: '지난 행사 복사하기', exact: true }).isVisible());
    check('an empty name cannot move on', await step.getByRole('button', { name: '다음', exact: true }).isDisabled());
    await page.screenshot({ path: path.join(OUT, 'dialog-new-1280.png') });
    await step.getByLabel('행사 이름', { exact: true }).fill('새로 만든 검증 행사');
    await page.keyboard.press('Enter');
    step = await atStep(page, 'date');
    check('Enter answers the question and the next one appears', await step.getByLabel('행사 날짜', { exact: true }).isVisible());
    check('a missing date cannot move on', await step.getByRole('button', { name: '다음', exact: true }).isDisabled());
    await step.getByLabel('행사 날짜', { exact: true }).fill('2027-02-10');
    await pressStep(page, 'date', '다음');
    step = await atStep(page, 'time');
    await step.locator('[data-choice="full"]').click();
    // With no customer yet the question is left out; the summary says 없음 and still opens it.
    step = await atStep(page, 'review');
    const summary = await lines(step);
    check('the summary repeats every answer', [['행사 이름', '새로 만든 검증 행사'], ['날짜', '2월 10일'], ['시간', '09:00'], ['고객사', '없음'], ['참가자 페이지 주소', '/event/']]
      .every(([label, value]) => summary.some((text) => text.startsWith(label) && text.includes(value))), JSON.stringify(summary));

    // One line can be changed on its own; going back leaves it as it was.
    await line(step, '행사 이름').click();
    await (await atStep(page, 'name')).getByLabel('행사 이름', { exact: true }).fill('지울 이름');
    await (await atStep(page, 'name')).getByRole('button', { name: '이전 질문', exact: true }).click();
    step = await atStep(page, 'review');
    check('going back from one line keeps the earlier answer', (await lines(step)).some((text) => text.includes('새로 만든 검증 행사')) && !(await lines(step)).some((text) => text.includes('지울 이름')));

    // A customer who is not registered yet is registered on the way.
    await line(step, '고객사').click();
    step = await atStep(page, 'new-client');
    await step.getByLabel('고객사 이름', { exact: true }).fill('새로 등록한 고객사');
    await pressStep(page, 'new-client', '고객사 등록');
    step = await atStep(page, 'review');
    check('a customer registered on the way is chosen', (await lines(step)).some((text) => text.startsWith('고객사') && text.includes('새로 등록한 고객사')), JSON.stringify(await lines(step)));

    // The address: a wrong one is refused on the spot, a taken one gets the next free one.
    await line(step, '참가자 페이지 주소').click();
    step = await atStep(page, 'slug');
    await step.getByLabel('참가자 페이지 주소', { exact: true }).fill('한글 주소');
    check('an address that cannot work is explained and cannot be saved', await step.getByRole('button', { name: '바꾸기', exact: true }).isDisabled() && await step.getByRole('alert').isVisible());
    const taken = `cards-navy-${f.suffix}`;
    await step.getByLabel('참가자 페이지 주소', { exact: true }).fill(taken);
    await pressStep(page, 'slug', '바꾸기');
    await pressStep(page, 'review', '행사 만들기');
    step = await atStep(page, 'review');
    await step.getByRole('alert').filter({ hasText: '이미 쓰는 주소라서' }).waitFor();
    check('a taken address is replaced by a free one before saving', (await eventsNamed('새로 만든 검증 행사')).length === 0 && (await lines(step)).some((text) => text.startsWith('참가자 페이지 주소') && text.includes(`${taken}-2`)), JSON.stringify(await lines(step)));
    await pressStep(page, 'review', '행사 만들기');
    const newId = await enterMade();
    const [made] = await eventsNamed('새로 만든 검증 행사');
    check('the new event is saved as answered and opened', Boolean(made) && made.id === newId && made.slug === `${taken}-2` && made.date === '2027-02-10' && made.start === '09:00' && made.end === '18:00' && made.stage === 'DRAFT' && Boolean(made.clientId),
      JSON.stringify(made && { id: made.id, slug: made.slug, date: made.date, start: made.start, end: made.end, stage: made.stage, clientId: made.clientId }));

    // -- Copy of an earlier event ----------------------------------------------
    step = await copyOf('남색 게시 행사');
    check('the copy names itself and says what stays behind', (await step.getByRole('heading', { name: '이대로 복사할까요?', exact: true }).count()) === 1
      && /참가자와 기록, 추첨, 사진과 첨부 파일은 가져오지 않습니다/u.test(await step.innerText()));
    await page.screenshot({ path: path.join(OUT, 'dialog-copy-1280.png') });
    await pressStep(page, 'review', '행사 복사');
    const createdId = await enterMade();
    const [createdEvent] = await eventsNamed('남색 게시 행사 복사본');
    check('duplicate submit saves a real event and opens it', Boolean(createdEvent) && createdEvent.id === createdId && createdEvent.date === '2027-03-10',
      JSON.stringify(createdEvent && { id: createdEvent.id, name: createdEvent.name, date: createdEvent.date }));
    const follow = await f.helpers.requestJson(f.harness.baseUrl, `/api/events/${createdEvent.id}/commands`, {
      cookie: ownerCookie, method: 'POST', body: { commandId: crypto.randomUUID(), command: 'event.stage', payload: { stage: 'READY' } },
    });
    check('created copy accepts follow-up commands', follow.status >= 200 && follow.status < 300, String(follow.status));

    // -- In-flight lock: a delayed copy keeps the window as it is ----------------
    step = await copyOf('흰색 게시 행사');
    await page.route('**/api/events/*/duplicate', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      await route.continue();
    });
    await step.getByRole('button', { name: '행사 복사', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('[data-step-dialog][data-step="review"] [aria-label="닫기"]')?.disabled === true);
    check('in-flight answers, back and close are locked', await step.locator('button').evaluateAll((els) => els.every((el) => el.disabled || el.getAttribute('aria-disabled') === 'true')), JSON.stringify(await step.locator('button').evaluateAll((els) => els.map((el) => [el.textContent, el.disabled, el.getAttribute('aria-disabled')]))));
    await page.keyboard.press('Escape');
    await step.getByRole('button', { name: '행사 복사', exact: true }).click({ force: true, timeout: 1000 }).catch(() => {});
    check('in-flight Escape and a second press change nothing', (await step.getByRole('heading', { name: '이대로 복사할까요?', exact: true }).count()) === 1);
    await enterMade();
    await page.unroute('**/api/events/*/duplicate');
    const flightCopies = await eventsNamed('흰색 게시 행사 복사본');
    check('delayed duplicate still saves exactly one event', flightCopies.length === 1, String(flightCopies.length));

    // -- Ambiguous loss: commit server-side, 500 to the client -----------------
    // The window sends the same request once more by itself; when that answer is lost too it says so,
    // keeps every answer locked, and the next press repeats the very same request.
    const seenCommandIds = [];
    await page.route('**/api/events/*/duplicate', async (route) => {
      const req = route.request();
      const bodyText = req.postData() || '{}';
      seenCommandIds.push(JSON.parse(bodyText).commandId);
      if (seenCommandIds.length > 2) return route.continue();
      if (seenCommandIds.length === 1) {
        const headers = await req.allHeaders();
        const upstream = await fetch(req.url(), {
          method: 'POST',
          headers: { 'content-type': 'application/json', cookie: headers.cookie || '' },
          body: bodyText,
        });
        await upstream.arrayBuffer();
      }
      return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: '응답 확인 실패' }) });
    });
    step = await copyOf('주황 게시 행사');
    await step.getByRole('button', { name: '행사 복사', exact: true }).click();
    await step.getByRole('alert').filter({ hasText: '행사가 만들어졌는지 확인하지 못했습니다' }).waitFor({ timeout: 12000 });
    check('unresolved answers are locked and there is no way back', (await step.getByRole('button', { name: '이전 질문', exact: true }).count()) === 0
      && (await line(step, '행사 이름').isDisabled()) && (await line(step, '날짜').isDisabled()) && (await line(step, '참가자 페이지 주소').isDisabled()));
    check('unresolved answers stay on the screen', (await lines(step)).some((text) => text.includes('주황 게시 행사 복사본')), JSON.stringify(await lines(step)));
    await step.getByRole('button', { name: '닫기', exact: true }).click();
    step = page.locator('[data-step-dialog][data-small="quit"]');
    await step.getByRole('heading', { name: '확인하지 않고 닫을까요?', exact: true }).waitFor();
    check('closing an unresolved copy says it may already exist', /행사가 이미 만들어졌을 수 있습니다/u.test(await step.innerText()));
    await step.getByRole('button', { name: '돌아가기', exact: true }).click();
    await pressStep(page, 'review', '행사 복사');
    await enterMade();
    await page.unroute('**/api/events/*/duplicate');
    check('lost response retried with the identical command id',
      seenCommandIds.length === 3 && Boolean(seenCommandIds[0]) && seenCommandIds.every((id) => id === seenCommandIds[0]),
      JSON.stringify(seenCommandIds));
    const lossCopies = await eventsNamed('주황 게시 행사 복사본');
    check('same-id retry replays exactly one record, no second command', lossCopies.length === 1, String(lossCopies.length));

    // -- Keyboard: card entry opens on Enter; closing the window returns focus ------
    await page.goto(`${f.baseUrl}/console`, { waitUntil: 'networkidle' });
    await page.locator('#console-event-directory').waitFor();
    // A directory row is one link to the event; Enter on it opens the event.
    await page.getByRole('link').filter({ hasText: '흰색 게시 행사' }).first().focus();
    await page.keyboard.press('Enter');
    await page.waitForURL(/\/console\/events\/.+/, { timeout: 15000 });
    check('keyboard Enter opens the event home', true, page.url());
    const focusIsBack = () => page.evaluate(() => document.activeElement?.textContent === '새 행사 만들기');
    await openCreate();
    await page.keyboard.press('Escape');
    await page.locator('[data-step-dialog]').waitFor({ state: 'detached' });
    check('closing an untouched window returns focus to the create entry', await focusIsBack());

    // -- 390px list after the flows ----------------------------------------------
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${f.baseUrl}/console`, { waitUntil: 'networkidle' });
    await page.locator('#console-event-directory').waitFor();
    check('no horizontal overflow at 390px after flows', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await page.screenshot({ path: path.join(OUT, 'console-390-final.png'), fullPage: true });

    // -- Every question at 4 sizes: the way out and the answer stay in reach --------
    // The head (이전 질문, 닫기) and the foot never cover the question, its last line or the keyboard focus,
    // however short the screen is. Nothing here saves an event.
    async function stickyHitOk(locator) {
      const box = await locator.boundingBox();
      if (!box) return { ok: false, reason: 'no-box', box: null };
      const vp = page.viewportSize();
      const cx = box.x + box.width / 2;
      const cy = box.y + box.height / 2;
      if (cx < 0 || cy < 0 || cx > vp.width || cy > vp.height) {
        return { ok: false, reason: 'outside-viewport', box };
      }
      const hit = await locator.evaluate((el, pt) => {
        const found = document.elementFromPoint(pt.x, pt.y);
        return found === el || (found instanceof Node && el.contains(found));
      }, { x: cx, y: cy });
      return { ok: hit === true, reason: hit === true ? null : 'covered-by-chrome', box };
    }
    async function expectStickyVisible(name, locator, minHeight = 44) {
      check(`${name} is visible`, await locator.isVisible());
      const box = await locator.boundingBox();
      check(`${name} keeps a 44px target`, Boolean(box) && box.height >= minHeight, JSON.stringify(box));
      const hit = await stickyHitOk(locator);
      check(`${name} is hit-testable at its center (not covered)`, hit.ok, JSON.stringify({ reason: hit.reason, box: hit.box }));
    }
    /** 한글 낱말이 두 줄로 갈라졌는지: 낱말마다 줄이 하나여야 한다. */
    const brokenWords = (locator) => locator.evaluate((el) => {
      const broken = [];
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode;
        for (const found of node.textContent.matchAll(/[가-힣]+/gu)) {
          const range = document.createRange();
          range.setStart(node, found.index);
          range.setEnd(node, found.index + found[0].length);
          const tops = new Set(Array.from(range.getClientRects()).filter((r) => r.width > 0.5 && r.height > 0.5).map((r) => Math.round(r.top)));
          if (tops.size > 1) broken.push(found[0]);
        }
      }
      return broken;
    });
    const axeSource = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
    const stickyViewports = [
      { width: 1280, height: 900 },
      { width: 1280, height: 600 },
      { width: 390, height: 844 },
      { width: 320, height: 568 },
    ];
    /** 지금 묻는 화면 하나를 본다: 나가는 길, 답하는 버튼, 마지막 줄, 낱말, 접근성. */
    async function lookAt(key, tag, { back = true, main = '', last } = {}) {
      const shown = await atStep(page, key);
      await settleLayout(page);
      const where = `${key} at ${tag}`;
      check(`no horizontal overflow on ${where}`, await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth) && await shown.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
      await expectStickyVisible(`header close on ${where}`, shown.getByRole('button', { name: '닫기', exact: true }));
      if (back) await expectStickyVisible(`way back on ${where}`, shown.getByRole('button', { name: '이전 질문', exact: true }));
      if (main) await expectStickyVisible(`answer button on ${where}`, shown.getByRole('button', { name: main, exact: true }));
      check(`the question is a heading in view on ${where}`, (await stickyHitOk(shown.getByRole('heading', { level: 2 }))).ok);
      check(`no Korean word is split on ${where}`, (await brokenWords(shown)).length === 0, JSON.stringify(await brokenWords(shown)));
      if (last) {
        await last(shown).scrollIntoViewIfNeeded();
        await expectStickyVisible(`last line on ${where}`, last(shown));
        if (main) await expectStickyVisible(`answer button after the scroll on ${where}`, shown.getByRole('button', { name: main, exact: true }));
      }
      if (main && Number(tag.split('x')[0]) <= 480) {
        const box = await shown.getByRole('button', { name: main, exact: true }).boundingBox();
        const frame = await shown.boundingBox();
        check(`narrow answer button uses the width on ${where}`, box.width >= frame.width * 0.8, JSON.stringify({ box, frame }));
        check(`narrow answer button text renders without clipping on ${where}`, await shown.getByRole('button', { name: main, exact: true }).evaluate((el) => el.scrollWidth <= el.clientWidth + 2 && el.scrollHeight <= el.clientHeight + 2));
      }
      await page.evaluate(axeSource);
      const violations = await page.evaluate(async () => (await axe.run(document, { resultTypes: ['violations'] })).violations.filter((item) => ['serious', 'critical'].includes(item.impact)).map((item) => `${item.id}: ${item.nodes[0]?.target}`));
      check(`no serious accessibility problem on ${where}`, violations.length === 0, violations.join(' | '));
      await page.screenshot({ path: path.join(OUT, `dialog-${key}-${tag}.png`) });
      return shown;
    }
    for (const vp of stickyViewports) {
      const tag = `${vp.width}x${vp.height}`;
      await page.setViewportSize(vp);
      step = await openCreate();
      await lookAt('name', tag, { back: false, main: '다음' });
      // The list to copy from is long: the last event is reached by scrolling and the search narrows it.
      await pressStep(page, 'name', '지난 행사 복사하기');
      step = await lookAt('source', tag, { last: (shown) => shown.locator('button[type="button"]').last() });
      await step.getByLabel('행사 찾기', { exact: true }).fill('없는 행사');
      check(`a search without a hit says so at ${tag}`, await step.getByText('찾는 행사가 없습니다.', { exact: true }).isVisible());
      await step.getByRole('button', { name: '이전 질문', exact: true }).click();
      step = await atStep(page, 'name');
      check(`leaving the copy list keeps a new event new at ${tag}`, (await step.getByLabel('행사 이름', { exact: true }).inputValue()) === '');
      await step.getByLabel('행사 이름', { exact: true }).fill(longName);
      await pressStep(page, 'name', '다음');
      step = await lookAt('date', tag, { main: '다음', last: (shown) => shown.getByRole('button', { name: '1개월 뒤', exact: true }) });
      await step.getByLabel('행사 날짜', { exact: true }).fill('2027-02-10');
      await pressStep(page, 'date', '다음');
      step = await lookAt('time', tag, { last: (shown) => shown.locator('[data-choice="own"]') });
      await step.locator('[data-choice="own"]').click();
      step = await lookAt('clock', tag, { main: '다음' });
      await step.getByLabel('끝나는 시간', { exact: true }).fill('08:00');
      check(`an end before the start is explained and cannot move on at ${tag}`, await step.getByRole('button', { name: '다음', exact: true }).isDisabled() && await step.getByRole('alert').isVisible());
      await step.getByLabel('끝나는 시간', { exact: true }).fill('17:00');
      await pressStep(page, 'clock', '다음');
      // A customer exists now, so the question is asked; the last row is the way to a new one.
      step = await lookAt('client', tag, { last: (shown) => shown.getByRole('button', { name: '새 고객사', exact: true }) });
      await step.getByRole('button', { name: '새 고객사', exact: true }).click();
      step = await lookAt('new-client', tag, { main: '고객사 등록' });
      check(`the new customer question focuses its field at ${tag}`, await step.getByLabel('고객사 이름', { exact: true }).evaluate((el) => document.activeElement === el));
      await step.getByRole('button', { name: '이전 질문', exact: true }).click();
      await pressStep(page, 'client', '고객사 없이 만들기');
      step = await lookAt('review', tag, { main: '행사 만들기', last: (shown) => line(shown, '참가자 페이지 주소') });
      // Tab stays inside the window and wraps both ways.
      await step.getByRole('button', { name: '행사 만들기', exact: true }).focus();
      await page.keyboard.press('Tab');
      check(`Tab wraps from the answer button to the way back at ${tag}`, await step.getByRole('button', { name: '이전 질문', exact: true }).evaluate((el) => document.activeElement === el));
      await page.keyboard.press('Shift+Tab');
      check(`Shift+Tab wraps back to the answer button at ${tag}`, await step.getByRole('button', { name: '행사 만들기', exact: true }).evaluate((el) => document.activeElement === el));
      await line(step, '참가자 페이지 주소').click();
      await lookAt('slug', tag, { main: '바꾸기' });
      // Leaving with answers asks first; 「계속 만들기」 keeps them, 「그만 만들기」 closes without saving.
      await page.keyboard.press('Escape');
      const quit = page.locator('[data-step-dialog][data-small="quit"]');
      await quit.getByRole('heading', { name: '그만 만들까요?', exact: true }).waitFor();
      await settleLayout(page);
      await expectStickyVisible(`stay button at ${tag}`, quit.getByRole('button', { name: '계속 만들기', exact: true }));
      await expectStickyVisible(`leave button at ${tag}`, quit.getByRole('button', { name: '그만 만들기', exact: true }));
      const [stayBox, leaveBox] = [await quit.getByRole('button', { name: '계속 만들기', exact: true }).boundingBox(), await quit.getByRole('button', { name: '그만 만들기', exact: true }).boundingBox()];
      check(`the two answers share one row at ${tag}`, Math.abs((stayBox.y + stayBox.height / 2) - (leaveBox.y + leaveBox.height / 2)) < Math.min(stayBox.height, leaveBox.height) && stayBox.width >= 90 && leaveBox.width >= 90, JSON.stringify({ stayBox, leaveBox }));
      await page.screenshot({ path: path.join(OUT, `dialog-quit-${tag}.png`) });
      await quit.getByRole('button', { name: '계속 만들기', exact: true }).click();
      check(`staying keeps the question at ${tag}`, await (await atStep(page, 'slug')).getByLabel('참가자 페이지 주소', { exact: true }).isVisible());
      await (await atStep(page, 'slug')).getByRole('button', { name: '닫기', exact: true }).click();
      await quit.getByRole('button', { name: '그만 만들기', exact: true }).click();
      await page.locator('[data-step-dialog]').waitFor({ state: 'detached' });
      check(`leaving returns focus to the create entry at ${tag}`, await focusIsBack());
    }
    check('looking and leaving saved nothing', (await eventsNamed(longName)).length === 1);

    check('no page errors through the audit', pageerrors.length === 0, pageerrors.slice(0, 3).join(' | '));
    const result = { ok: true, buildId, verdicts, captures: fs.readdirSync(OUT).filter((name) => name !== 'tmp') };
    fs.writeFileSync(path.join(OUT, 'verification.json'), JSON.stringify(result, null, 2), { mode: 0o600 });
    process.stderr.write(`[eventouch] event-card-a2 audit: ${verdicts.length} checks passed\n`);
  } finally {
    if (browser) await browser.close().catch(() => {});
    await f.close();
  }
}

main().catch((error) => {
  process.stderr.write(`[eventouch] event-card-a2 audit failed: ${error && error.stack || error}\n`);
  process.exitCode = 1;
});

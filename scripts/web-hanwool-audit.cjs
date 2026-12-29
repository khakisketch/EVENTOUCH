'use strict';
const { openPlayHub } = require('./attendee-play-hub.cjs');
const { setSimulate, setMessageTitle, messageStep, selectDrawStage, openRecipientList, openMessageMore } = require('./ui-journey-helpers.cjs');
// The roulette settings sit in a collapsed disclosure of the roulette card.
async function openRouletteSettings(page) {
  await selectDrawStage(page, '모바일 룰렛');
  const settings = page.locator('details').filter({ hasText: '룰렛 운영 설정' });
  if (!await settings.evaluate((el) => el.open)) await settings.locator('summary').click();
}

const { chooseRadio } = require('./ui-journey-helpers.cjs');

// Real browser / real API / isolated PostgreSQL. Only network response loss
// is injected; no successful API data is fabricated and no message is sent.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const { prepareCaptureDir, ensureCaptureDir, defaultCaptureDir, runStamp, ensureRunTmpDir } = require('./capture-dir.cjs');
const path = require('node:path');
process.env.EVENTOUCH_SMS_MOCK = '1';
process.env.EVENTOUCH_MAIL_MOCK = '1';
for (const key of ['SOLAPI_API_KEY', 'SOLAPI_API_SECRET', 'SOLAPI_SENDER', 'SOLAPI_KAKAO_PFID', 'SOLAPI_API_HOST']) delete process.env[key];
const { startOwnedNext, ensureAuditDatabaseEnv } = require('./audit-fixture.cjs');
ensureAuditDatabaseEnv();
const { chromium } = require('playwright');
const XLSX = require('../apps/web/node_modules/xlsx');
const jsQR = require('../apps/web/node_modules/jsqr');
const axeSource = require('axe-core').source;
const { emptyWorkspace } = require('../server/state');
const { buildMessageDispatch } = require('../server/commands/content-results');
const { startApiHarness, insertAccount, insertEvent, insertMembership, insertAssignment, sessionCookie, requestJson, LEGACY_ORG } = require('../tests/helpers/postgres-api-server.cjs');
const { startWebApiGateway } = require('../tests/helpers/web-api-gateway.cjs');
const { typeTicket, collect } = require('./audit-staff-direction.cjs');

const captures = process.env.EVENTOUCH_CAPTURE_ROOT
  ? path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'hanwool-real')
  : defaultCaptureDir(`hanwool-real-${runStamp()}`);
const webBaseExplicit = Object.hasOwn(process.env, 'WEB_BASE');
let phase = 'setup';

function matchesCommand(response, command) {
  if (!response.url().includes('/commands') || response.request().method() !== 'POST') return false;
  try { return response.request().postDataJSON().command === command; } catch { return false; }
}

// `settle: false`: the run popup keeps a live TV preview open, so the page never goes network-idle.
async function clickCommand(page, button, command, { settle = true } = {}) {
  const pending = page.waitForResponse((response) => matchesCommand(response, command), { timeout: 15000 });
  pending.catch(() => {}); // Keep an actionability failure from masking its own error during teardown.
  await button.click();
  const response = await pending;
  // The body is only for the failure message. A page that navigates before it is read must not turn an
  // exact status check into a protocol error, so read it best-effort and keep the status assertion.
  const data = await response.json().catch(() => null);
  assert.ok(response.ok(), `${command}: ${response.status()} ${JSON.stringify(data)}`);
  if (settle) await page.waitForLoadState('networkidle');
  return data;
}

// Participant guidance/result copy must wrap by eojeol (word-break keep-all),
// never mid-syllable (확/률, 있습/니다), at narrow phone widths. CSS-module
// hashes are production-build unstable, so helpers locate copy by its real
// text and check layout facts only: computed wrapping + per-word line boxes
// + document overflow. No API data is fabricated or altered here.
async function assertNoHorizontalOverflow(page, label) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
  assert.equal(overflow, false, `${label}: horizontal overflow`);
}

async function assertEojeolWrap(page, textPattern, label) {
  // getByText matches ancestors too (they precede descendants in DOM order),
  // so the deepest match — the wrapping paragraph itself — is last.
  const target = page.getByText(textPattern).last();
  await target.waitFor();
  const kept = await target.evaluate((element) => window.getComputedStyle(element).wordBreak);
  assert.equal(kept, 'keep-all', `${label}: helper copy must keep eojeol together`);
  const broken = await target.evaluate((element) => {
    const nodes = [];
    const collector = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    let textNode;
    while ((textNode = collector.nextNode())) nodes.push(textNode.data);
    const joined = nodes.join('');
    const words = joined.split(/\s+/).filter(Boolean);
    const range = document.createRange();
    const live = [];
    const liveCollector = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    let liveNode;
    while ((liveNode = liveCollector.nextNode())) live.push(liveNode);
    const brokenWords = [];
    let searchFrom = 0;
    for (const word of words) {
      const at = joined.indexOf(word, searchFrom);
      if (at === -1) continue;
      searchFrom = at + word.length;
      let acc = 0, startNode = null, startOff = 0, endNode = null, endOff = 0;
      for (const node of live) {
        const next = acc + node.data.length;
        if (startNode === null && at < next) { startNode = node; startOff = at - acc; }
        if (startNode !== null && at + word.length <= next) { endNode = node; endOff = at + word.length - acc; break; }
        acc = next;
      }
      if (!startNode || !endNode) continue;
      range.setStart(startNode, startOff);
      range.setEnd(endNode, endOff);
      if (range.getClientRects().length > 1) brokenWords.push(word);
    }
    return brokenWords;
  });
  assert.deepEqual(broken, [], `${label}: mid-syllable line break`);
}

// Product execution-confirm: the trigger opens an in-place '실행 확인'
// group and only the confirming button sends the command. The response
// waiter is armed before the trigger so the same receipt/idempotence
// assertions as clickCommand hold; only the extra confirm click is new.
async function clickCommandConfirm(page, button, confirmName, command) {
  const pending = page.waitForResponse((response) => matchesCommand(response, command), { timeout: 20000 });
  pending.catch(() => {});
  await button.click();
  const confirmGroup = page.locator('[role="alertdialog"], [role="group"][aria-label="실행 확인"]');
  await confirmGroup.waitFor();
  // The message final step also asks for a 「… 확인했습니다」 tick before its button enables.
  const acknowledge = confirmGroup.getByRole('checkbox');
  if (await acknowledge.count() && !(await acknowledge.isChecked())) await acknowledge.check();
  await confirmGroup.getByRole('button', { name: confirmName, exact: true }).click();
  const response = await pending;
  // The body is only for the failure message. A page that navigates before it is read must not turn an
  // exact status check into a protocol error, so read it best-effort and keep the status assertion.
  const data = await response.json().catch(() => null);
  assert.ok(response.ok(), `${command}: ${response.status()} ${JSON.stringify(data)}`);
  await page.waitForLoadState('networkidle');
  return data;
}

function participantWorkbook() {
  const rows = [['이름', '연락처', '소속']];
  for (let index = 1; index <= 8; index += 1) rows.push([`검증 참가자 ${index}`, `010000000${String(index).padStart(2, '0')}`, `검증 업체 ${(index - 1) % 4 + 1}`]);
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), '참가자');
  return XLSX.write(book, { type: 'buffer', bookType: 'xlsx' });
}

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

async function main() {
  prepareCaptureDir(captures);
  // Browser profiles (session cookies) and the harness file store
  // (uploaded fixture bytes) must live under this run's private tree,
  // never the shared /tmp/opencode directory.
  process.env.TMPDIR = ensureRunTmpDir(captures);
  const buildId = fs.readFileSync(path.join(__dirname, '..', 'apps', 'web', '.next', 'BUILD_ID'), 'utf8').trim();
  assert.ok(buildId, 'hanwool audit requires a production Next build');
  const oldOrigin = process.env.EVENTOUCH_PUBLIC_URL;
  let harness, owned, gateway, browser;
  let fixtureEventId;
  const pages = [];
  try {
    harness = await startApiHarness();
    if (webBaseExplicit) process.stderr.write('[hanwool-audit] WEB_BASE is superseded: auditing the isolated owned Next server\n');
    owned = await startOwnedNext({ apiBase: harness.baseUrl });
    {
      const probe = await fetch(`${owned.baseUrl}/login`, { headers: { connection: 'close' } });
      await probe.text().catch(() => '');
      assert.equal(probe.status, 200, 'owned Next must serve the login shell before the browser runs');
    }
    const suffix = crypto.randomUUID().replace(/-/g, '');
    const eventId = `browser-hanwool-${suffix}`;
    fixtureEventId = eventId;
    const slug = eventId;
    const managerId = `browser-manager-${suffix}`;
    const staffId = `browser-staff-${suffix}`;
    const event = { id: eventId, slug, name: '실제 연동 검증 행사', date: '2027-01-16', start: '09:00', end: '17:00', capacity: 100, stage: 'LIVE', features: ['draw', 'poll', 'reward', 'screen', 'venue'] };
    await insertAccount(harness.database, { orgId: LEGACY_ORG, id: managerId, role: 'MANAGER', name: '검증 운영자', email: `${managerId}@example.test` });
    await insertAccount(harness.database, { orgId: LEGACY_ORG, id: staffId, role: 'STAFF', name: '검증 스태프', email: `${staffId}@example.test` });
    await insertEvent(harness.database, { orgId: LEGACY_ORG, id: eventId, slug, payload: event, workspace: emptyWorkspace() });
    await insertMembership(harness.database, managerId, eventId, ['all']);
    const managerCookie = await sessionCookie(harness, managerId);
    const staffCookie = await sessionCookie(harness, staffId);
    const command = async (name, payload, options = {}) => {
      const response = await requestJson(harness.baseUrl, `/api/events/${eventId}/commands`, {
        method: 'POST', cookie: Object.hasOwn(options, 'cookie') ? options.cookie : managerCookie, bearer: options.bearer,
        body: { commandId: `browser-${crypto.randomUUID()}`, command: name, payload, ...(options.assignmentId ? { assignmentId: options.assignmentId } : {}) },
      });
      assert.ok(response.status >= 200 && response.status < 300, `${name}: ${response.status} ${JSON.stringify(response.json)}`);
      return response.json;
    };
    const read = async () => (await harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [eventId])).rows[0].payload;
    const inDesk = (await command('desk.save', { name: '검증 입장 데스크', action: 'IN', mode: 'desk', open: true })).desk;
    const outDesk = (await command('desk.save', { name: '검증 퇴장 데스크', action: 'OUT', mode: 'desk', open: true })).desk;
    const inAssignment = `browser-in-${suffix}`, outAssignment = `browser-out-${suffix}`;
    await insertAssignment(harness.database, { id: inAssignment, accountId: staffId, eventId, type: 'DESK', targetId: inDesk.id });
    await insertAssignment(harness.database, { id: outAssignment, accountId: staffId, eventId, type: 'DESK', targetId: outDesk.id });
    gateway = await startWebApiGateway({ apiBase: harness.baseUrl, webBase: owned.baseUrl, loseFirstResponseFor: ['draw.program.run', 'reward.collect'] });
    process.env.EVENTOUCH_PUBLIC_URL = gateway.baseUrl;
    browser = await chromium.launch(process.env.CHROMIUM_EXECUTABLE ? { executablePath: process.env.CHROMIUM_EXECUTABLE } : {});
    const errors = [];
    const newPage = async (context) => {
      const page = await context.newPage(); pages.push(page);
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('dialog', (dialog) => dialog.accept());
      return page;
    };
    const authenticated = async (cookie, viewport) => {
      const context = await browser.newContext({ viewport });
      await context.addCookies([{ name: 'etko_session', value: decodeURIComponent(cookie.slice('etko_session='.length)), url: gateway.baseUrl, httpOnly: true, sameSite: 'Lax' }]);
      return context;
    };
    const operator = await newPage(await authenticated(managerCookie, { width: 1440, height: 1000 }));
    const staff = await newPage(await authenticated(staffCookie, { width: 390, height: 844 }));

    phase = 'UI Excel import';
    await operator.goto(`${gateway.baseUrl}/console/events/${eventId}/participants/import`, { waitUntil: 'networkidle' });
    await operator.locator('input[type=file]').setInputFiles({ name: '검증참가자.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: participantWorkbook() });
    // Counts are now separate status pills; still require both the exact
    // accepted and rejected counts before committing the same real import.
    const review = operator.locator(':is(section,[role=region])[aria-labelledby="participant-import-review-heading"]');
    await review.locator('[class*="heroNumber"]').getByText('8', { exact: true }).waitFor();
    assert.equal(await review.getByRole('heading', { name: /행은 등록하지 않아요/ }).count(), 0, 'no row is excluded');
    await clickCommand(operator, operator.getByRole('button', { name: /^8명 등록$/ }), 'participant.import');
    let workspace = await read();
    assert.equal(workspace.participants.length, 8);
    const people = workspace.participants;

    phase = 'UI teams, exact ballot and lucky preassignment';
    await operator.goto(`${gateway.baseUrl}/console/events/${eventId}/draws`, { waitUntil: 'networkidle' });
    await selectDrawStage(operator, '팀 투표');
    // Setup sections render collapsed; expand them so the existing setup
    // controls stay drivable without changing what the audit asserts.
    await operator.evaluate(() => { document.querySelectorAll('details:not([open])').forEach((el) => { el.open = true; }); });
    for (let index = 1; index <= 20; index += 1) {
      await operator.locator('#draws-team-name').fill(`검증팀 ${String(index).padStart(2, '0')}`);
      await clickCommand(operator, operator.getByRole('button', { name: '팀 등록', exact: true }), 'team.save');
    }
    await operator.locator('#vote-pick-count').fill('5');
    await selectDrawStage(operator, '팀 투표');
    await operator.locator('#vote-status').selectOption('CLOSED');
    await clickCommand(operator, operator.getByRole('button', { name: '투표 설정 저장', exact: true }), 'vote.config.save');
    await selectDrawStage(operator, '럭키번호');
    // The range settings sit in a collapsed disclosure of the lucky-number card.
    const luckyRange = operator.locator('details').filter({ hasText: '럭키번호 범위 설정' });
    if (!await luckyRange.evaluate((el) => el.open)) await luckyRange.locator('summary').click();
    await operator.locator('#lucky-min').fill('1'); await operator.locator('#lucky-max').fill('900');
    await clickCommand(operator, operator.getByRole('button', { name: '번호 범위 저장', exact: true }), 'lucky.config.save-reviewed');
    // Registration now issues each approved participant a lucky number automatically (d7f76645), so after the range is saved
    // nothing is left for the bulk pre-assignment: the screen says so and offers no assignment (checkbox and button stay disabled).
    // The 8 numbers are checked below exactly as before.
    await operator.getByText('승인 참가자에게 번호가 모두 배정되었습니다.', { exact: true }).waitFor();
    assert.equal(await operator.locator('#lucky-preassign-all').isDisabled(), true, 'no one is left to pre-assign');
    assert.equal(await operator.getByRole('button', { name: '번호 배정 완료', exact: true }).isDisabled(), true);
    workspace = await read();
    assert.equal(workspace.luckyNumbers.length, 8);
    assert.equal(new Set(workspace.luckyNumbers.map((item) => item.number)).size, 8);
    assert.ok(workspace.luckyNumbers.every((item) => item.number >= 1 && item.number <= 900));

    phase = 'UI simulated invitation and real personalized entry';
    await operator.goto(`${gateway.baseUrl}/console/events/${eventId}/messages/compose`, { waitUntil: 'networkidle' });
    // Reopened 2026-11-24 (시안 A): the list is folded inside the 받는 사람 panel and the optional title sits under 더 보기.
    await openRecipientList(operator);
    await operator.getByRole('checkbox', { name: /보이는 \d+명 모두 고르기/ }).check();
    await messageStep(operator, 2);
    await operator.locator('#campaign-body').fill('{{이름}}님, 럭키번호 {{럭키번호}} / {{티켓링크}}');
    await setMessageTitle(operator, '검증 초대');
    await messageStep(operator, 3);
    await setSimulate(operator, true);
    await clickCommandConfirm(operator, operator.locator('#campaign-submit'), '연습 기록 남기기', 'message.create-charset-reviewed');
    workspace = await read();
    const invitation = workspace.messages.find((message) => message.title === '검증 초대');
    assert.equal(invitation.status, 'SIMULATED'); assert.equal(invitation.simulate, true);
    const dispatch = buildMessageDispatch(event, workspace, invitation);
    assert.equal(dispatch.recipients.length, 8);
    assert.equal(new Set(dispatch.recipients.map((recipient) => recipient.variables.티켓링크)).size, 8);
    const variables = dispatch.recipients.find((recipient) => recipient.participantId === people[0].id).variables;
    assert.ok(variables.럭키번호);
    const entry = new URL(variables.티켓링크);
    assert.equal(entry.origin, gateway.baseUrl); assert.equal(entry.searchParams.get('ticket'), people[0].ticket);
    const mobile = await newPage(await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'no-preference' }));
    await mobile.goto(entry.href, { waitUntil: 'networkidle' });
    await mobile.getByRole('button', { name: /^모바일 티켓/ }).waitFor();
    assert.equal(new URL(mobile.url()).searchParams.has('ticket'), false);
    assert.equal(await mobile.evaluate((token) => Object.values(localStorage).some((value) => value.includes(token)), people[0].ticket), false);
    await mobile.screenshot({ path: path.join(captures, 'home-390.png'), fullPage: true });
    await mobile.getByRole('button', { name: /^모바일 티켓/ }).click();
    const decodedTicket = await decodeRenderedTicket(mobile);
    assert.equal(decodedTicket, people[0].ticket);

    phase = 'real staff admission with displayed QR';
    await staff.goto(`${gateway.baseUrl}/staff/events/${eventId}`, { waitUntil: 'networkidle' });
    await staff.locator('#staff-desk').selectOption(inDesk.id);
    await typeTicket(staff, decodedTicket);
    await clickCommand(staff, staff.getByRole('button', { name: /체크인|입장 처리/, exact: false }).first(), 'check.scan');
    workspace = await read(); assert.equal(workspace.participants[0].everIn, true);
    assert.ok(workspace.checks.find((check) => check.participantId === people[0].id && check.action === 'IN' && check.at));

    phase = 'live exact 5-of-20 ballot and retained choices';
    // 2026-12-01: 게임·투표·부스 타일은 홈의 '참여하기' 허브 한 곳으로 모였다. 상세의 뒤로가기는 연 자리(허브 또는 홈)로 돌아간다.
    const openPlayGame = async (title) => {
      const back = mobile.getByRole('button', { name: /^(참여하기로|참가자 홈으로) 돌아가기$/ });
      if (await back.count()) await back.click();
      await openPlayHub(mobile);
      await mobile.getByRole('button', { name: new RegExp(`^${title}`) }).click();
    };
    await openPlayGame('투표/설문');
    await operator.goto(`${gateway.baseUrl}/console/events/${eventId}/draws`, { waitUntil: 'networkidle' });
    await selectDrawStage(operator, '팀 투표');
    await operator.evaluate(() => { document.querySelectorAll('details:not([open])').forEach((el) => { el.open = true; }); });
    await operator.locator('#vote-status').selectOption('OPEN');
    await clickCommand(operator, operator.getByRole('button', { name: '투표 설정 저장', exact: true }), 'vote.config.save');
    const choice = (index) => mobile.getByRole('button', { name: `검증팀 ${String(index).padStart(2, '0')} 선택`, exact: true });
    await choice(1).click(); await choice(2).click();
    for (let index = 0; index < 2; index += 1) await mobile.waitForResponse((response) => response.url().endsWith(`/api/public/events/${slug}/ticket`) && response.ok(), { timeout: 10000 });
    assert.equal(await choice(1).getAttribute('aria-pressed'), 'true');
    assert.equal(await choice(2).getAttribute('aria-pressed'), 'true');
    for (let index = 3; index <= 5; index += 1) await choice(index).click();
    await choice(6).click(); assert.equal(await choice(6).getAttribute('aria-pressed'), 'false');
    await clickCommand(mobile, mobile.getByRole('button', { name: '투표 제출', exact: true }), 'vote.ranked');
    await mobile.getByText('투표가 접수되었습니다.', { exact: true }).waitFor();
    workspace = await read(); assert.equal(workspace.votes.length, 1); assert.equal(workspace.votes[0].picks.length, 5);
    const publicBefore = await requestJson(harness.baseUrl, `/api/public/events/${slug}/ticket`, { bearer: people[0].ticket });
    assert.deepEqual(publicBefore.json.workspace.voteCounts, {});
    const teams = [...workspace.teams].sort((a, b) => a.order - b.order);
    const additional = [[1, 2, 3, 6, 7], [1, 2, 3, 8, 9], [1, 2, 4, 10, 11], [1, 3, 12, 13, 14], [1, 2, 5, 15, 16]];
    for (let index = 0; index < additional.length; index += 1) await command('vote.ranked', { picks: additional[index].map((number) => ({ teamId: teams[number - 1].id })) }, { cookie: null, bearer: people[index + 1].ticket });
    await selectDrawStage(operator, '팀 투표');
    await operator.locator('#vote-status').selectOption('CLOSED');
    await operator.getByRole('checkbox', { name: '참가자에게 집계 결과 공개', exact: true }).check();
    await clickCommand(operator, operator.getByRole('button', { name: '투표 설정 저장', exact: true }), 'vote.config.save');
    const tally = await clickCommand(operator, operator.getByRole('button', { name: '서버 집계 새로고침', exact: true }), 'vote.tally');
    assert.equal(tally.totalVotes, 6); assert.deepEqual(tally.top3.map((row) => row.teamId), teams.slice(0, 3).map((team) => team.id));
    const publishedVote = await requestJson(harness.baseUrl, `/api/public/events/${slug}`);
    assert.equal(publishedVote.json.workspace.voteCounts[teams[0].id].count, 6);
    assert.equal(publishedVote.json.workspace.ownVote, null);
    await mobile.reload({ waitUntil: 'networkidle' }); await mobile.getByText('투표가 접수되었습니다.', { exact: true }).waitFor();
    await mobile.screenshot({ path: path.join(captures, 'vote-submitted-390.png'), fullPage: true });
    await assertEojeolWrap(mobile, /내 선택 ·/, 'vote-submitted-390');
    await assertNoHorizontalOverflow(mobile, 'vote-submitted-390');

    phase = 'independent mobile roulette and persisted entitlement';
    const spinControl = mobile.getByRole('button', { name: '돌리기', exact: true });
    await openRouletteSettings(operator);
    await operator.locator('#roulette-status').selectOption('CLOSED');
    await operator.getByLabel('경품 이름', { exact: true }).first().fill('검증 기념품 A');
    await operator.getByLabel('유한 재고 수량', { exact: true }).first().fill('4');
    await operator.getByRole('button', { name: '경품 추가', exact: true }).click();
    await operator.getByLabel('경품 이름', { exact: true }).nth(1).fill('검증 기념품 B');
    await operator.getByLabel('유한 재고 수량', { exact: true }).nth(1).fill('4');
    await clickCommand(operator, operator.getByRole('button', { name: '룰렛 설정 저장', exact: true }), 'roulette.config.save-reviewed');
    await openPlayGame('룰렛 이벤트');
    assert.equal(await spinControl.count(), 0);
    await openRouletteSettings(operator);
    await operator.locator('#roulette-status').selectOption('OPEN');
    await clickCommandConfirm(operator, operator.getByRole('button', { name: '룰렛 설정 저장', exact: true }), '룰렛 운영 시작', 'roulette.config.save-reviewed');
    await spinControl.waitFor();
    await mobile.screenshot({ path: path.join(captures, 'roulette-ready-390.png'), fullPage: true });
    await assertEojeolWrap(mobile, /칸의 크기는 당첨 확률과/, 'roulette-ready-390');
    await assertNoHorizontalOverflow(mobile, 'roulette-ready-390');
    await clickCommand(mobile, spinControl, 'roulette.spin');
    workspace = await read(); assert.equal(workspace.rouletteResults.length, 1);
    const spin = workspace.rouletteResults[0];
    assert.ok(['검증 기념품 A', '검증 기념품 B'].includes(spin.label));
    assert.equal(workspace.rewards.filter((reward) => reward.participantId === people[0].id).length, 1);
    const resultPanel = mobile.getByRole('status').filter({ hasText: '내 결과 ·' });
    await resultPanel.waitFor();
    assert.ok((await resultPanel.innerText()).includes(spin.label));
    // Owner 2026-12-29: when the wheel stops, a window says what was won and how to collect it. Closed, the line under the wheel stays.
    const winWindow = (page) => page.locator('[data-result-window="win"]');
    const closeWin = async (page) => { await page.getByRole('button', { name: '닫기', exact: true }).click(); await winWindow(page).waitFor({ state: 'detached' }); };
    const winSays = async (page, ...lines) => {
      await winWindow(page).waitFor({ timeout: 15000 });
      const said = await winWindow(page).innerText();
      for (const line of ['축하합니다!', ...lines, '경품 지급 데스크에서 티켓 QR을 보여 주세요.']) assert.ok(said.includes(line), `the window says ${line}: ${said}`);
    };
    await winSays(mobile, spin.label);
    await mobile.screenshot({ path: path.join(captures, 'roulette-win-390.png') });
    await closeWin(mobile);
    const rotor = mobile.getByRole('img', { name: '경품 룰렛: 검증 기념품 A, 검증 기념품 B', exact: true }).locator('[data-wheel-rotor]');
    const rotation = await rotor.evaluate((element) => element.style.transform);
    const angle = Number(rotation.match(/rotate\((-?[\d.]+)deg\)/)?.[1]);
    const prizeCount = workspace.rouletteConfig.prizes.length;
    const expectedAngle = (360 - (spin.tier - 1) * 360 / prizeCount) % 360; // the first slice is centred at the top
    assert.ok(Math.abs(angle - expectedAngle) < 0.01, 'the fixed pointer must land on the actual server-selected sector');

    const reduced = await newPage(await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' }));
    const reducedEntry = new URL(dispatch.recipients.find((recipient) => recipient.participantId === people[1].id).variables.티켓링크);
    reducedEntry.searchParams.set('view', 'roulette');
    await reduced.goto(reducedEntry.href, { waitUntil: 'networkidle' });
    const reducedAt = Date.now();
    await clickCommand(reduced, reduced.getByRole('button', { name: '돌리기', exact: true }), 'roulette.spin');
    await reduced.getByRole('status').filter({ hasText: '내 결과 ·' }).waitFor();
    assert.ok(Date.now() - reducedAt < 2000, 'reduced motion must not wait for the 3.4-second wheel reveal');
    await winSays(reduced); await closeWin(reduced);
    // 「프로그램」 tells this person the wheel is done; to anybody else it can still be turned.
    await reduced.goto(`${gateway.baseUrl}/event/${slug}/program`, { waitUntil: 'networkidle' });
    await reduced.locator('main a', { hasText: '룰렛' }).filter({ hasText: '돌렸습니다' }).waitFor();
    assert.match(await (await fetch(`${gateway.baseUrl}/event/${slug}/program`)).text(), /지금 돌릴 수 있습니다/u);
    workspace = await read(); assert.equal(workspace.rouletteResults.length, 2);
    await openRouletteSettings(operator);
    await operator.locator('#roulette-status').selectOption('CLOSED');
    await clickCommand(operator, operator.getByRole('button', { name: '룰렛 설정 저장', exact: true }), 'roulette.config.save-reviewed');
    await mobile.reload({ waitUntil: 'networkidle' }); await mobile.getByText(spin.label, { exact: true }).first().waitFor();
    assert.equal(await spinControl.count(), 0);
    assert.equal(await rotor.evaluate((element) => element.style.transform), rotation, 'reload must restore the same stopped sector without a new spin');
    assert.equal(await winWindow(mobile).count(), 0, 'a reload does not celebrate the same spin again');
    await mobile.screenshot({ path: path.join(captures, 'roulette-result-390.png'), fullPage: true });
    await assertEojeolWrap(mobile, /경품 지급 데스크에서 티켓 QR을/, 'roulette-result-390');
    await assertNoHorizontalOverflow(mobile, 'roulette-result-390');

    phase = 'narrow 320 word wrap and overflow';
    const narrowEntry = new URL(dispatch.recipients.find((recipient) => recipient.participantId === people[0].id).variables.티켓링크);
    const narrow = await newPage(await browser.newContext({ viewport: { width: 320, height: 844 }, isMobile: true, hasTouch: true }));
    narrowEntry.searchParams.set('view', 'roulette');
    await narrow.goto(narrowEntry.href, { waitUntil: 'networkidle' });
    await narrow.getByText(spin.label, { exact: true }).first().waitFor();
    await narrow.screenshot({ path: path.join(captures, 'roulette-result-320.png'), fullPage: true });
    await assertEojeolWrap(narrow, /경품 지급 데스크에서 티켓 QR을/, 'roulette-result-320');
    await assertNoHorizontalOverflow(narrow, 'roulette-result-320');
    narrowEntry.searchParams.set('view', 'vote');
    await narrow.goto(narrowEntry.href, { waitUntil: 'networkidle' });
    await narrow.getByText('투표가 접수되었습니다.', { exact: true }).waitFor();
    await narrow.screenshot({ path: path.join(captures, 'vote-submitted-320.png'), fullPage: true });
    await assertEojeolWrap(narrow, /내 선택 ·/, 'vote-submitted-320');
    await assertNoHorizontalOverflow(narrow, 'vote-submitted-320');

    phase = 'published light, dark and mid-tone background contrast';
    for (const [styleName, backgroundColor] of [['light', '#FFFFFF'], ['dark', '#1E2A38'], ['mid', '#75828E']]) {
      const savedPage = await command('attendee.page.save', {
        intro: '참가에 필요한 안내와 내 티켓을 확인하세요.',
        accent: '#E76D26',
        homeStyle: { backgroundColor },
      });
      assert.ok(savedPage.draftVersion >= 1, `${styleName}: page draft saved`);
      const publishedPage = await command('attendee.page.publish', {});
      assert.equal(publishedPage.published.homeStyle.backgroundColor, backgroundColor, `${styleName}: style published`);
      narrowEntry.searchParams.set('view', 'vote');
      await narrow.goto(narrowEntry.href, { waitUntil: 'networkidle' });
      await narrow.getByText('투표가 접수되었습니다.', { exact: true }).waitFor();
      await narrow.screenshot({ path: path.join(captures, `vote-submitted-320-${styleName}.png`), fullPage: true });
      await assertEojeolWrap(narrow, /내 선택 ·/, `vote-submitted-320-${styleName}`);
      await assertNoHorizontalOverflow(narrow, `vote-submitted-320-${styleName}`);
      await narrow.evaluate(axeSource);
      const styleFindings = await narrow.evaluate(async () => {
        const results = await window.axe.run(document, { resultTypes: ['violations'], runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } });
        return results.violations.filter((violation) => violation.impact === 'serious' || violation.impact === 'critical');
      });
      assert.deepEqual(styleFindings.map((finding) => finding.id), [], `${styleName} background: blocking accessibility findings`);
    }

    phase = 'UI stage modules and individual draw';
    async function createModule(title) {
      await operator.goto(`${gateway.baseUrl}/console/events/${eventId}/programs`, { waitUntil: 'networkidle' });
      // 2026-12-23 (owner 시안): 「이벤트 만들기」 is a two-step chooser; 「내용 작성」 opens the create popup.
      await operator.getByRole('link', { name: '이벤트 만들기', exact: true }).click();
      await operator.getByRole('button', { name: /^간단 추첨/ }).click();
      await operator.getByRole('button', { name: /내용 작성 →$/ }).click();
      const dialog = operator.getByRole('dialog');
      await dialog.locator('#program-title').fill(title);
      // 2026-12-16: 유형은 위에서 「간단 추첨」 카드로 이미 골랐다. 새 프로그램 창에는 유형 선택 칸이 없고(수정할 때만 있다), 고른 유형이 그대로 저장된다.
      assert.equal(await dialog.locator('#program-type').count(), 0, 'a new program takes its type from the chosen card');
      await clickCommand(operator, dialog.getByRole('button', { name: /저장|만들기/, exact: false }).last(), 'module.save');
      const module = (await read()).modules.find((item) => item.title === title);
      // 2026-12-23 (owner 시안): the new program opens as its own screen, its title over 「시작」.
      await operator.getByRole('heading', { name: title, exact: true }).waitFor();
      await clickCommandConfirm(operator, operator.getByRole('button', { name: '시작', exact: true }), '시작하기', 'module.status');
      return module;
    }
    const personModule = await createModule('개인 검증 무대');
    const companyModule = await createModule('업체 검증 무대');
    await operator.goto(`${gateway.baseUrl}/console/events/${eventId}/draws`, { waitUntil: 'networkidle' });
    async function createProgram(name, module, eligibility, quota, tier) {
      // Programs are created in a dialog that 참여 이벤트 opens through /draws?new=program (there is no 무대 추첨 tab or header button).
      await operator.goto(`${gateway.baseUrl}/console/events/${eventId}/draws?new=program`, { waitUntil: 'networkidle' });
      await operator.locator('#draws-program-name').fill(name);
      // 2026-12-22: 대상·중복·등급은 「고급 설정」 아래 접혀 있다.
      await operator.locator('[data-draw-advanced] > summary').click();
      await operator.locator('#draws-program-module').selectOption(module.id); await chooseRadio(operator, 'draws-program-eligibility', eligibility);
      await chooseRadio(operator, 'draws-program-overlap', 'PROGRAM');
      // 2026-12-22: 등급표(기본 1~3등 빈 줄)가 고급 설정 밖에 있다. 1등 줄에 상품 이름·인원을 쓰면 총 인원은 그 합계다.
      await operator.getByLabel('1등 상품 이름', { exact: true }).fill(tier); await operator.getByLabel('1등 인원', { exact: true }).fill(String(quota));
      await clickCommand(operator, operator.getByRole('button', { name: '저장만 하기', exact: true }), 'draw.program.save');
      const program = (await read()).drawPrograms.find((item) => item.name === name);
      // The program's detail card shows once its row in the stage list ("무대 선택") is selected.
      await operator.getByRole('button', { name: new RegExp(`^${name}`) }).click();
      const card = () => operator.locator(`section[id="draw-program-${program.id}"]`);
      await clickCommandConfirm(operator, card().getByRole('button', { name: '운영 시작', exact: true }), '시작한다', 'draw.program.save');
      return { program, card };
    }
    const personRun = await createProgram('개인 검증 추첨', personModule, 'PERSON', 1, '개인 검증상');
    const stage = await newPage(await browser.newContext({ viewport: { width: 1920, height: 1080 } }));
    await stage.goto(`${gateway.baseUrl}/screen/${slug}`, { waitUntil: 'networkidle' });
    await stage.waitForResponse((response) => response.url().endsWith(`/api/public/events/${slug}`) && response.ok());
    const stageUpdated = stage.waitForResponse(async (response) => {
      if (!response.url().endsWith(`/api/public/events/${slug}`) || !response.ok()) return false;
      const data = await response.json(); return data.workspace?.display?.moduleId === personModule.id && data.workspace?.modules?.some((module) => module.id === personModule.id && module.drawHistory?.length);
    }).then(() => Date.now());
    stageUpdated.catch(() => {});
    // 2026-12-28 (owner): one popup carries a draw from 「어느 화면에 띄울까요?」 to 「돌리기」 and 「멈추기」; the server picks at 「멈추기」.
    const spinButton = (step) => step.getByRole('button', { name: /^(돌리기|.+ 더 뽑기)$/ });
    const stopButton = (step) => step.getByRole('button', { name: '멈추기', exact: true });
    const openRunPopup = async (program) => {
      await operator.goto(`${gateway.baseUrl}/console/events/${eventId}/live-board?item=${encodeURIComponent(`draw:${program.id}`)}`, { waitUntil: 'networkidle' });
      const step = operator.locator('[data-step-dialog]');
      const main = step.locator('[data-choice="main"]');
      await main.waitFor();
      if (await main.getAttribute('aria-pressed') !== 'true') await main.click();
      const phones = step.locator('[data-choice="phones"]');
      if (await phones.count() && await phones.getAttribute('aria-pressed') === 'true') await phones.click();
      await clickCommand(operator, step.getByRole('button', { name: '1곳에 띄우기', exact: true }), 'display.set', { settle: false });
      await spinButton(step).waitFor();
      return step;
    };
    const stranger = await newPage(await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }));
    const strangerTicketReads = [];
    stranger.on('request', (request) => { if (request.url().endsWith(`/api/public/events/${slug}/ticket`)) strangerTicketReads.push(request.method()); });
    await stranger.goto(`${gateway.baseUrl}/event/${slug}`, { waitUntil: 'networkidle' });
    const personControls = await openRunPopup(personRun.program);
    await clickCommand(operator, spinButton(personControls), 'draw.spin.start', { settle: false });
    const touchAt = Date.now();
    await stopButton(personControls).click();
    await gateway.waitForResponseLoss('draw.program.run');
    const firstStageDelayMs = (await stageUpdated) - touchAt;
    assert.ok(firstStageDelayMs < 2500, `first MC touch reached public stage too late: ${firstStageDelayMs}ms`);
    await operator.screenshot({ path: path.join(captures, 'stage-retry-1440.png'), fullPage: true });
    workspace = await read(); assert.equal(workspace.drawPrograms[0].winners.length, 1); assert.equal(workspace.display.moduleId, personModule.id);
    // The popup asks once more with the same commandId, so the receipt answers: it shows the winner that was drawn and offers no second spin.
    await personControls.getByText(`당첨 ${people[0].name}`, { exact: true }).waitFor();
    assert.equal(await personControls.getByRole('alert').count(), 0, 'the unsure note goes away once the outcome is known');
    assert.equal(await spinButton(personControls).count() + await stopButton(personControls).count(), 0, 'nothing left to spin');
    // The board re-reads itself, so the winner can show before the resend (1.2 s after the lost answer) has gone out.
    const sends = () => gateway.commands.filter((item) => item.command === 'draw.program.run');
    for (let waited = 0; sends().length < 2 && waited < 6000; waited += 100) await new Promise((resolve) => setTimeout(resolve, 100));
    const drawSends = sends();
    assert.deepEqual(drawSends.map((item) => item.responseLost), [true, false], 'one automatic resend after the lost answer');
    assert.equal(new Set(drawSends.map((item) => item.commandId)).size, 1, 'the resend is the same request');
    assert.equal(await operator.getByText('처리 결과 확인', { exact: true }).count(), 0, 'nothing is left for the operator to check');
    assert.equal(workspace.drawPrograms[0].winners.length, 1); assert.equal(workspace.drawPrograms[0].winners[0].id, people[0].id);
    const calledNumber = workspace.luckyNumbers.find((entry) => entry.participantId === people[0].id).number;
    await stage.getByRole('img', { name: `럭키번호 ${calledNumber}`, exact: true }).waitFor();
    await stage.getByText(people[0].name, { exact: true }).first().waitFor();
    await stage.screenshot({ path: path.join(captures, 'person-stage-1920.png'), fullPage: true });

    phase = 'the winner is congratulated on their own phones, after the screen has said the name';
    const nameOutAt = Date.parse(workspace.drawPrograms[0].winners[0].identityRevealAt);
    await winSays(mobile, '개인 검증 추첨 · 1등', '개인 검증상');
    assert.ok(Date.now() >= nameOutAt + 1500, 'the phone waits for the venue screen');
    await mobile.screenshot({ path: path.join(captures, 'draw-win-390.png') });
    // The same person's second phone (320 wide, still open here for the accessibility pass) is told too; nobody else is.
    await winSays(narrow, '개인 검증 추첨 · 1등', '개인 검증상');
    await narrow.screenshot({ path: path.join(captures, 'draw-win-320.png') });
    await assertEojeolWrap(narrow, /경품 지급 데스크에서 티켓 QR을/, 'draw-win-320');
    await stranger.waitForResponse((response) => response.url().endsWith(`/api/public/events/${slug}`) && response.ok(), { timeout: 10000 });
    await stranger.waitForTimeout(2500);
    assert.equal(await winWindow(reduced).count(), 0, 'another attendee is told nothing');
    assert.equal(await winWindow(stranger).count(), 0, 'a phone without a ticket is told nothing');
    assert.deepEqual(strangerTicketReads, [], 'and asks for nothing');
    await stranger.context().close();
    // Its button opens the ticket this prize is collected with; a prize closed once does not come back.
    await mobile.getByRole('link', { name: '내 티켓 QR 보기', exact: true }).click();
    await mobile.waitForURL((url) => url.searchParams.get('view') === 'qr');
    assert.equal(await decodeRenderedTicket(mobile), people[0].ticket);
    await mobile.waitForResponse((response) => response.url().endsWith(`/api/public/events/${slug}`) && response.ok(), { timeout: 10000 });
    await mobile.waitForTimeout(2500);
    assert.equal(await winWindow(mobile).count(), 0, 'the same prize is celebrated once');

    phase = 'four sequential company touches and explicit recipients';
    for (const person of people.slice(1)) await command('check.scan', { deskId: inDesk.id, ticket: person.ticket }, { cookie: staffCookie, assignmentId: inAssignment });
    const companyRun = await createProgram('업체 검증 추첨', companyModule, 'COMPANY', 4, '업체 검증상');
    const companyControls = await openRunPopup(companyRun.program);
    for (let index = 0; index < 4; index += 1) {
      await clickCommand(operator, spinButton(companyControls), 'draw.spin.start', { settle: false });
      await clickCommand(operator, stopButton(companyControls), 'draw.program.run', { settle: false });
      const current = (await read()).drawPrograms.find((item) => item.id === companyRun.program.id);
      assert.equal(current.winners.length, index + 1);
    }
    workspace = await read();
    const companyProgram = workspace.drawPrograms.find((item) => item.id === companyRun.program.id);
    assert.equal(new Set(companyProgram.winners.map((winner) => winner.company)).size, 4);
    const pendingCompany = workspace.rewards.filter((reward) => reward.source?.programId === companyProgram.id);
    assert.equal(pendingCompany.length, 4); assert.ok(pendingCompany.every((reward) => reward.status === 'PENDING' && reward.participantId === null));
    // Recipients are still chosen on 경품 추첨.
    await operator.goto(`${gateway.baseUrl}/console/events/${eventId}/draws`, { waitUntil: 'networkidle' });
    await operator.getByRole('button', { name: /^업체 검증 추첨/ }).click();
    for (const reward of pendingCompany) {
      const recipient = people.find((person) => person.company === reward.company);
      const select = operator.locator(`select[id=${JSON.stringify(`recipient-${reward.id}`)}]`);
      await select.selectOption(recipient.id);
      await clickCommand(operator, select.locator('..').getByRole('button', { name: '수령자 지정', exact: true }), 'reward.assign');
    }
    // A company's prize becomes somebody's only now, so their phone says it when it is opened again.
    await mobile.reload({ waitUntil: 'networkidle' });
    await winSays(mobile, '업체 검증 추첨 · 1등', '업체 검증상');
    await mobile.getByRole('button', { name: '내 티켓 QR 보기', exact: true }).click(); // on the ticket already: it only closes
    await winWindow(mobile).waitFor({ state: 'detached' });
    await stage.getByText(companyProgram.winners[3].company, { exact: true }).first().waitFor();
    await stage.screenshot({ path: path.join(captures, 'company-stage-1920.png'), fullPage: true });

    phase = 'STAFF scoped OUT scan, explicit collection and lost response';
    await staff.locator('#staff-desk').selectOption(outDesk.id);
    await typeTicket(staff, decodedTicket);
    await clickCommand(staff, staff.getByRole('button', { name: /체크인|퇴장 처리/, exact: false }).first(), 'check.scan');
    workspace = await read();
    const ownRewards = workspace.rewards.filter((reward) => reward.participantId === people[0].id);
    assert.equal(ownRewards.length, 3); assert.ok(ownRewards.every((reward) => reward.status === 'READY'));
    const prizePanel = staff.getByRole('region', { name: '경품 확인 및 수령', exact: true });
    await collect(staff, prizePanel.getByRole('button', { name: '수령 확인', exact: true }).first());
    await gateway.waitForResponseLoss('reward.collect');
    await prizePanel.getByRole('alert').waitFor();
    await staff.screenshot({ path: path.join(captures, 'staff-claim-retry-390.png'), fullPage: true });
    await clickCommand(staff, prizePanel.getByRole('button', { name: '같은 요청으로 다시 확인', exact: true }), 'reward.collect');
    while (await prizePanel.getByRole('button', { name: '수령 확인', exact: true }).count()) {
      await prizePanel.getByRole('button', { name: '수령 확인', exact: true }).first().click();
      await clickCommand(staff, staff.getByRole('alertdialog').getByRole('button', { name: '수령 확인', exact: true }), 'reward.collect');
    }
    const collectedCalls = gateway.commands.filter((item) => item.command === 'reward.collect');
    assert.equal(collectedCalls[0].commandId, collectedCalls[1].commandId);
    workspace = await read(); assert.ok(workspace.rewards.filter((reward) => reward.participantId === people[0].id).every((reward) => reward.status === 'RECEIVED'));
    const staffBoot = await requestJson(harness.baseUrl, '/api/bootstrap', { cookie: staffCookie });
    assert.deepEqual(staffBoot.json.state.workspaces[eventId].rewards, []);
    assert.equal(JSON.stringify(staffBoot.json).includes(people[0].ticket), false);
    await staff.screenshot({ path: path.join(captures, 'staff-received-390.png'), fullPage: true });
    await staff.reload({ waitUntil: 'networkidle' }); await staff.locator('#staff-desk').selectOption(outDesk.id);
    // The ticket lookup lives in the 경품 확인·수령 sheet, opened from the bottom action bar.
    await staff.getByRole('button', { name: '경품 조회', exact: true }).click();
    await staff.locator('#reward-lookup-ticket').fill(decodedTicket);
    await clickCommand(staff, staff.getByRole('dialog').getByRole('button', { name: '경품 조회', exact: true }), 'reward.lookup');
    assert.equal(await staff.getByRole('region', { name: '경품 확인 및 수령', exact: true }).getByRole('button', { name: '수령 확인', exact: true }).count(), 0);
    phase = 'real-content accessibility and overflow';
    for (const [name, page] of [['operator', operator], ['staff', staff], ['mobile', mobile], ['reduced-motion', reduced], ['narrow-320', narrow], ['stage', stage]]) {
      await page.evaluate(axeSource);
      const findings = await page.evaluate(async () => {
        const results = await window.axe.run(document, { resultTypes: ['violations'], runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } });
        return results.violations.filter((violation) => violation.impact === 'serious' || violation.impact === 'critical').map((violation) => ({ id: violation.id, nodes: violation.nodes.map((node) => ({ html: node.html, summary: node.failureSummary })) }));
      });
      assert.deepEqual(findings, [], `${name}: blocking accessibility findings`);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
      assert.equal(overflow, false, `${name}: horizontal overflow`);
    }
    phase = 'HTTP restart persistence';
    await harness.restartHttp();
    const persisted = await requestJson(harness.baseUrl, '/api/bootstrap', { cookie: managerCookie });
    assert.equal(persisted.json.state.workspaces[eventId].votes.length, 6);
    assert.equal(persisted.json.state.workspaces[eventId].rouletteResults.length, 2);
    assert.equal(persisted.json.state.workspaces[eventId].rewards.filter((reward) => reward.status === 'RECEIVED').length, 3);
    assert.deepEqual(errors, []);
    const result = { outcome: 'passed', buildId, ownedNext: owned.baseUrl, apiResponsesMocked: false, realDeliveryAttempted: false, participants: 8, teams: 20, exactPicks: 5, browserBallots: 1, apiFixtureBallots: 5, renderedQrDecoded: true, browserAdmissions: 1, apiFixtureAdmissions: 7, independentRoulette: true, wheelStopsAtServerPrize: true, wheelStopRestoredOnReload: true, reducedMotionImmediateResult: true, browserRouletteParticipants: 2, narrowWordWrapScreens: 2, eojeolWrapViolations: 0, publishedStyleContrastScreens: 3, individualTouchReplayedWithoutDuplicate: true, companyTouches: 4, companyRecipientsExplicit: true, firstStageDelayMs, staffBootstrapGlobalRewards: 0, collectedPrizes: 3, collectionRetryReusedId: true, persistedAfterHttpRestart: true, realContentAxeBlockingFindings: 0, horizontalOverflow: 0, pageErrors: 0, captures };
    fs.writeFileSync(path.join(captures, 'verification.json'), JSON.stringify(result, null, 2), { mode: 0o600 });
    console.log(JSON.stringify(result));
  } catch (error) {
    if (harness && fixtureEventId) {
      const row = await harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [fixtureEventId]).catch(() => null);
      const state = row?.rows?.[0]?.payload;
      console.error(JSON.stringify({ phase, commands: gateway?.commands, programs: state?.drawPrograms?.map((program) => ({ id: program.id, status: program.status, winners: program.winners?.length })), display: state?.display }));
    }
    for (let index = 0; index < pages.length; index += 1) await pages[index].screenshot({ path: path.join(captures, `failure-${index}.png`), fullPage: true }).catch(() => {});
    console.error(`Failed phase: ${phase}`); throw error;
  } finally {
    if (browser) await browser.close();
    if (gateway) await gateway.close().catch(() => {});
    if (owned) await owned.close().catch(() => {});
    if (harness) await harness.close();
    if (oldOrigin === undefined) delete process.env.EVENTOUCH_PUBLIC_URL; else process.env.EVENTOUCH_PUBLIC_URL = oldOrigin;
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });

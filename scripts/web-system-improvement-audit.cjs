'use strict';
const { atStep, openCampaignDetail, pickMenu, settleAnimations } = require('./ui-journey-helpers.cjs');

// Task-owned synthetic runtime. Never connects to the deployed UI or its DB.
for (const key of ['SOLAPI_API_KEY', 'SOLAPI_API_SECRET', 'SOLAPI_SENDER', 'SOLAPI_KAKAO_PFID']) delete process.env[key];
process.env.EVENTOUCH_SMS_MOCK = '1';
const fs = require('node:fs');
const { prepareCaptureDir, defaultCaptureDir, runStamp, ensureRunTmpDir } = require('./capture-dir.cjs');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const { startAuditFixture } = require('./audit-fixture.cjs');
const { loadPlaywright } = require('./audit-browser.cjs');
const { confirmInitialStaffDesk, typeTicket, turnCameraOff } = require('./audit-staff-direction.cjs');
const captureRoot = process.env.EVENTOUCH_CAPTURE_ROOT || defaultCaptureDir(`system-improvement-20261024/ux-${runStamp()}`);
const runId = process.env.EVENTOUCH_AUDIT_RUN_ID || new Date().toISOString().replace(/[:.]/g, '-');
const OUT = path.join(captureRoot, `system-ui-${runId}`);

async function settleVisualState(page) {
  // Readiness markers can appear during the finite page-entry fade. Wait for
  // its real completion before capturing/measuring settled text contrast;
  // do not turn off motion or remove any contrast rule.
  await page.waitForFunction(() => document.fonts.status === 'loaded');
  await settleAnimations(page);
}

async function main() {
  prepareCaptureDir(OUT);
  process.env.TMPDIR = ensureRunTmpDir(OUT);
  const f = await startAuditFixture({ loseFirstResponseFor: ['check.correct'] });
  const checks = [], errors = [], requests = [], accessibility = [];
  let browser;
  const check = (name, ok, details = null) => {
    checks.push({ name, ok: Boolean(ok), details });
    assert.ok(ok, `${name}: ${JSON.stringify(details)}`);
  };
  const checkAccessibility = async (page, name) => {
    await settleVisualState(page);
    await page.evaluate(require('axe-core').source);
    const raw = await page.evaluate(async () => {
      const animations = document.getAnimations().map(a => ({ state: a.playState, time: a.currentTime }));
      const result = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] } });
      return { animations, violations: result.violations };
    });
    if (raw.violations.length) fs.writeFileSync(path.join(OUT, `axe-${name}.json`), JSON.stringify(raw, null, 2), { mode: 0o600 });
    const violations = raw.violations.map((violation) => ({ id: violation.id, impact: violation.impact, nodes: violation.nodes.length }));
    accessibility.push({ name, violations });
    check(`${name} axe has no serious or critical violations`, !violations.some((row) => ['serious', 'critical'].includes(row.impact)), violations);
  };
  const api = (url, options = {}) => f.helpers.requestJson(f.harness.baseUrl, url, { cookie: f.manager.cookie, ...options });
  const command = async (name, payload) => {
    const response = await api(`/api/events/${f.eventId}/commands`, { method: 'POST', body: { commandId: crypto.randomUUID(), command: name, payload } });
    assert.ok(response.status < 300, `${name}: ${JSON.stringify(response.json)}`);
    return response.json;
  };
  const bootstrap = async () => (await api(`/api/events/${f.eventId}/bootstrap`)).json.state;
  try {
    await command('event.features', { features: ['qa', 'photo', 'board', 'draw', 'poll', 'reward', 'screen', 'venue'] });
    for (const [id, type, title] of [['ux-qa', 'qa', '운영 질의응답'], ['ux-photo', 'photo', '참가자 사진 검토'], ['ux-board', 'board', '참가 후기 검토']]) {
      await command('module.save', { id, type, title });
      await command('module.status', { id, status: 'OPEN' });
    }
    let state = await bootstrap();
    const person = state.workspaces[f.eventId].participants[0];
    // Explicit synthetic backlog, including a reservation whose clock elapsed.
    const questions = Array.from({ length: 13 }, (_, index) => ({
      id: `ux-question-${index + 1}`, moduleId: 'ux-qa', participantId: person.id,
      name: `참가자 ${index + 1}`, text: `행사 진행 질문 ${index + 1}`, answer: '', approved: false, likes: [], at: new Date().toISOString(),
    }));
    const posts = Array.from({ length: 13 }, (_, index) => ({ id: `ux-post-${index + 1}`, participantId: person.id, name: `참가자 ${index + 1}`, body: `현장 후기 ${index + 1}`, status: 'PENDING', at: new Date().toISOString() }));
    const messages = [{ id: 'ux-overdue', title: '수동 예약 행사 안내', channel: 'SMS', body: '합성 검증 안내', scheduled: '2026-01-01T00:00:00Z', status: 'SCHEDULED', simulate: true, recipientIds: [person.id], at: new Date().toISOString(), count: 1, logs: [] }];
    await f.harness.database.query(`UPDATE event_workspaces SET payload = payload || $2::jsonb, revision = revision + 1 WHERE event_id=$1`, [f.eventId, JSON.stringify({ questions, posts, messages })]);
    browser = await loadPlaywright().chromium.launch({
      executablePath: process.env.CHROMIUM_EXECUTABLE || undefined,
      args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
    });
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const addSession = async (context, cookie) => context.addCookies([{ name: 'etko_session', value: decodeURIComponent(cookie.slice('etko_session='.length)), domain: '127.0.0.1', path: '/' }]);
    await addSession(context, f.manager.cookie);
    const page = await context.newPage();
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('request', (request) => { if (request.url().includes('/api/')) requests.push({ url: new URL(request.url()).pathname, method: request.method() }); });
    const base = `${f.baseUrl}/console/events/${f.eventId}`;
    const capture = async (name) => {
      await settleVisualState(page);
      await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true });
      await page.screenshot({ path: `${OUT}/${name}-viewport.png`, fullPage: false });
    };
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 900 });
      for (const [name, route, marker] of [
        ['overview', '', '[data-event-home]'], ['roster', '/participants', '#roster-search'],
        ['events', '/live-board', '[data-board-card="qa:ux-qa"]'], ['moderation', '/programs/board', '[data-posts="board"] [data-post="ux-post-1"]'],
        ['manual-reservation', '/messages?attention=1', '#campaign-ux-overdue'],
      ]) {
        await page.goto(base + route);
        await page.locator(marker).waitFor();
        await capture(`${name}-${width}`);
        check(`${name} no horizontal overflow ${width}`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        await checkAccessibility(page, `${name}-${width}`);
        if (name === 'roster' && width === 390) {
          // The pager only exists once the roster spans more than one page (25 rows, 2026-12-01),
          // so the 8-person fixture has none: add enough synthetic people for a second page first.
          check('a one-page roster draws no pager', await page.getByRole('navigation', { name: '참가자 목록 쪽' }).count() === 0);
          await command('participant.import', { rows: Array.from({ length: 20 }, (_, index) => ({ name: `감사 추가 ${index + 1}`, phone: `0109${String(index + 1).padStart(6, '0')}`, company: '감사 업체 5' })) });
          await page.reload();
          await page.locator('#roster-search').waitFor();
          check('mobile pager stays in flow rather than covering roster cards', await page.getByRole('navigation', { name: '참가자 목록 쪽' }).evaluate((element) => getComputedStyle(element).position === 'static'));
        }
      }
    }
    check('event screens never request organization-wide workspace bootstrap', !requests.some((request) => request.url === '/api/bootstrap'));
    // At the last (phone) viewport badges live inside the closed navigation.
    // Open the real menu rather than counting inaccessible hidden elements.
    await page.locator('.console-global-trigger').click();
    await page.getByRole('img', { name: '보내기를 기다리는 예약이 있습니다', exact: true }).first().waitFor();
    check('overdue reservation exposes a compact marker on the 문자·알림톡 menu', await page.getByRole('img', { name: '보내기를 기다리는 예약이 있습니다', exact: true }).count() > 0);
    await page.keyboard.press('Escape');
    const overdueDetail = await openCampaignDetail(page, '수동 예약 행사 안내');
    check('overdue reservation is discoverable through attention deep link', /시각이 지났습니다\. 「지금 보내기」를 누르면/u.test(await overdueDetail.innerText()));
    await overdueDetail.getByRole('button', { name: '지금 보내기', exact: true }).click();
    check('opening manual execution review does not send', (await bootstrap()).workspaces[f.eventId].messages[0].status === 'SCHEDULED');
    // The send asks once in its own popup; 취소 there leaves the reservation untouched.
    await page.getByRole('alertdialog').filter({ hasText: '지금 보낼까요?' }).getByRole('button', { name: '취소', exact: true }).click();
    assert.equal((await bootstrap()).workspaces[f.eventId].messages[0].status, 'SCHEDULED');
    await page.setViewportSize({ width: 1280, height: 900 });
    // Thirteen waiting questions are all in reach in one window; choosing one saves only that one.
    await page.goto(base + '/live-board?item=qa:ux-qa');
    const run = await atStep(page, 'run-qa:ux-qa');
    await run.getByRole('button', { name: '질문 고르기', exact: true }).click();
    let choosing = await atStep(page, 'questions');
    check('all thirteen unanswered questions can be chosen', await choosing.locator('button[aria-pressed="false"]').count() === 13);
    const last = choosing.locator('button[aria-pressed]').last();
    await last.scrollIntoViewIfNeeded();
    check('the last question is reachable by scrolling inside the window', await last.evaluate((element) => { const box = element.getBoundingClientRect(); const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2); return element === hit || element.contains(hit); }));
    const firstQuestion = choosing.getByRole('button', { name: /^행사 진행 질문 1(?!\d)/u });
    await firstQuestion.focus();
    await page.keyboard.press('Enter');
    await run.getByRole('button', { name: '다른 질문 고르기', exact: true }).waitFor();
    state = await bootstrap();
    check('question approval saved through actual command', state.workspaces[f.eventId].questions.filter((row) => row.approved).map((row) => row.id).join() === 'ux-question-1');
    await run.getByRole('button', { name: '다른 질문 고르기', exact: true }).click();
    choosing = await atStep(page, 'questions');
    check('the remaining twelve can still be chosen', await choosing.locator('button[aria-pressed="false"]').count() === 12 && await choosing.locator('button[aria-pressed="true"]').count() === 1);
    await capture('moderation-processed-keyboard-1280');

    await page.goto(base + '/participants');
    const selected = page.getByRole('checkbox', { name: `${person.name} 고르기`, exact: true });
    await selected.check();
    await command('participant.status', { ids: [person.id], status: 'PENDING' });
    await page.evaluate(() => { const original = Date.now; Date.now = () => original() + 16000; window.dispatchEvent(new Event('focus')); });
    await page.getByRole('row').filter({ has: selected }).getByRole('button', { name: '승인', exact: true }).waitFor();
    check('focus refresh preserves roster selection', await selected.isChecked());
    await capture('roster-focus-refreshed-selection-1280');

    // Scope fixture: read-only first, then participant-only cross-scope checks.
    await f.harness.database.query(`UPDATE memberships SET write_permissions=$3::jsonb WHERE account_id=$1 AND event_id=$2`, [f.manager.id, f.eventId, '[]']);
    await page.goto(base + '/participants');
    await page.locator('#roster-search').waitFor();
    const addReadOnly = page.getByRole('button', { name: '참가자 추가', exact: true });
    check('read-only roster has no enabled add action', await addReadOnly.count() === 0 || await addReadOnly.isDisabled());
    await page.getByRole('button', { name: '명단 더 보기', exact: true }).click();
    const csvRead = page.getByRole('menuitem', { name: /^CSV 내보내기/u });
    check('read-only roster retains CSV read', await csvRead.isVisible() && await csvRead.isEnabled());
    await page.keyboard.press('Escape');
    check('read-only roster offers no dead-end selection', await page.getByRole('checkbox', { name: /고르기$/u }).count() === 0);
    await capture('roster-read-only-1280');
    await f.harness.database.query(`UPDATE memberships SET write_permissions=$3::jsonb WHERE account_id=$1 AND event_id=$2`, [f.manager.id, f.eventId, '["participants"]']);
    await page.goto(base + '/participants');
    await page.locator('#roster-search').waitFor();
    check('participant scope restores roster add action', await page.getByRole('button', { name: '참가자 추가', exact: true }).isEnabled());
    await page.goto(base + '/messages');
    await page.locator('[data-sent-history]').first().waitFor();
    check('participant-only scope is told who can give the message permission', await page.getByText('이 계정은 볼 수만 있습니다. 메시지를 보내려면 담당 운영자에게 권한을 요청하세요.', { exact: true }).isVisible());
    check('read-only messaging retains history access', await page.getByRole('heading', { name: '보낸 내역', exact: true, level: 1 }).isVisible() && await page.getByText('수동 예약 행사 안내', { exact: true }).first().isVisible());
    const heldRow = await openCampaignDetail(page, '수동 예약 행사 안내');
    check('participant-only scope cannot run a reservation', await heldRow.getByRole('button', { name: '지금 보내기', exact: true }).evaluateAll((buttons) => buttons.every((button) => button.disabled || button.getAttribute('aria-disabled') === 'true')));
    await page.goto(base + '/messages/compose');
    await page.getByRole('heading', { level: 1 }).first().waitFor();
    await settleVisualState(page);
    const sendButton = page.locator('#campaign-submit');
    check('participant scope cannot send messages', await sendButton.count() === 0 || await sendButton.isDisabled());
    await page.setViewportSize({ width: 390, height: 844 });
    await capture('messages-no-write-390');

    const owner = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const ownerCookie = await f.helpers.sessionCookie(f.harness, `audit-owner-${f.suffix}`);
    await addSession(owner, ownerCookie);
    const ownerPage = await owner.newPage();
    ownerPage.on('pageerror', (error) => errors.push(error.message));
    const memberAttempts = [];
    await ownerPage.route('**/api/events/*/members', async (route) => {
      memberAttempts.push(route.request().postDataJSON());
      if (memberAttempts.length === 1) {
        const actual = await route.fetch();
        assert.ok(actual.ok(), `membership commit: ${actual.status()}`);
        await route.fulfill({ status: 502, json: { error: '합성 커밋 후 응답 유실' } });
      } else await route.continue();
    });
    await ownerPage.goto(f.baseUrl + '/console/team');
    await ownerPage.getByRole('tab', { name: '행사별 권한' }).click();
    const permissionList = ownerPage.getByRole('region', { name: '행사별 쓰기 권한', exact: true });
    await ownerPage.getByRole('combobox', { name: '권한을 바꿀 행사 선택' }).selectOption(f.eventId);
    await ownerPage.getByRole('list', { name: /쓰기 권한 목록/ }).getByRole('button').first().click();
    const permissions = ownerPage.getByRole('dialog', { name: /쓰기 권한/ });
    for (const width of [1280, 390]) {
      await ownerPage.setViewportSize({ width, height: 900 });
      await ownerPage.screenshot({ path: `${OUT}/team-permission-editor-${width}.png`, fullPage: true });
      await permissions.screenshot({ path: `${OUT}/team-permission-section-${width}.png` });
      await ownerPage.screenshot({ path: `${OUT}/team-permission-viewport-${width}.png`, fullPage: false });
      check(`permission editor no overflow ${width}`, await ownerPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await checkAccessibility(ownerPage, `team-permissions-${width}`);
    }
    await permissions.getByText('직접 선택', { exact: false }).first().click();
    await permissions.getByRole('checkbox', { name: /^참가자 등록/u }).uncheck();
    await permissions.getByRole('button', { name: '권한 저장', exact: true }).click();
    await permissions.getByRole('button', { name: '같은 요청으로 다시 시도', exact: true }).waitFor();
    check('unknown permission write freezes event and scopes', await ownerPage.getByRole('combobox', { name: '권한을 바꿀 행사 선택' }).isDisabled() && await permissions.getByRole('checkbox', { name: /^참가자 등록/u }).isDisabled());
    await ownerPage.screenshot({ path: `${OUT}/team-permission-unknown-390.png`, fullPage: true });
    await ownerPage.screenshot({ path: `${OUT}/team-permission-unknown-viewport-390.png`, fullPage: false });
    await permissions.getByRole('button', { name: '같은 요청으로 다시 시도', exact: true }).click();
    await permissions.waitFor({ state: 'hidden' });
    check('membership retry uses identical receipt and payload', memberAttempts.length === 2 && JSON.stringify(memberAttempts[0]) === JSON.stringify(memberAttempts[1]), memberAttempts);
    const persistedMembership = (await f.harness.database.query(`SELECT write_permissions FROM memberships WHERE account_id=$1 AND event_id=$2`, [f.manager.id, f.eventId])).rows[0];
    check('owner editor persists explicit read-only grant', JSON.stringify(persistedMembership.write_permissions) === '[]');
    await owner.close();

    await f.harness.database.query(`UPDATE memberships SET write_permissions='["all"]'::jsonb WHERE account_id=$1 AND event_id=$2`, [f.manager.id, f.eventId]);
    await command('participant.status', { ids: [person.id], status: 'APPROVED' });
    const staff = await browser.newContext({ viewport: { width: 390, height: 844 }, permissions: ['camera'] });
    await addSession(staff, f.staff.cookie);
    await staff.addInitScript(() => {
      const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = async (constraints) => {
        const stream = await original(constraints);
        window.__syntheticCameraTracks = stream.getTracks();
        return stream;
      };
    });
    const staffPage = await staff.newPage();
    staffPage.on('pageerror', (error) => errors.push(error.message));
    await staffPage.goto(`${f.baseUrl}/staff/events/${f.eventId}`);
    await staffPage.locator('#staff-desk').waitFor();
    await confirmInitialStaffDesk(staffPage);
    await staffPage.getByRole('button', { name: /카메라/ }).click();
    await staffPage.waitForFunction(() => window.__syntheticCameraTracks?.some((track) => track.readyState === 'live'));
    await staffPage.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await staffPage.waitForFunction(() => window.__syntheticCameraTracks?.every((track) => track.readyState === 'ended'));
    check('synthetic camera stops all tracks when hidden', true);
    await staffPage.screenshot({ path: `${OUT}/staff-camera-paused-390.png`, fullPage: true });
    await checkAccessibility(staffPage, 'staff-camera-paused-390');
    await staffPage.evaluate(() => { delete document.hidden; });
    await turnCameraOff(staffPage);
    const raw = (await f.harness.database.query(`SELECT payload FROM event_workspaces WHERE event_id=$1`, [f.eventId])).rows[0].payload;
    await (await typeTicket(staffPage, raw.participants.find((row) => row.id === person.id).ticket)).press('Enter');
    await staffPage.getByRole('button', { name: '잘못 스캔했어요', exact: true }).click();
    await staffPage.locator('#correct-reason').waitFor();
    await staffPage.locator('#correct-reason').fill('합성 UI 검증 오스캔 정정');
    await staffPage.getByRole('button', { name: '최신 기록 정정', exact: true }).click();
    await f.gateway.waitForResponseLoss('check.correct');
    await staffPage.getByRole('button', { name: '같은 요청으로 다시 시도', exact: true }).waitFor();
    check('unknown correction locks target and reason', await staffPage.locator('#staff-desk').isDisabled() && await staffPage.locator('#correct-reason').isDisabled());
    await staffPage.screenshot({ path: `${OUT}/staff-correction-unknown-390.png`, fullPage: true });
    check('unknown correction is not reported as a success', await staffPage.getByText('기록을 정정했습니다.', { exact: false }).count() === 0 && await staffPage.getByRole('region', { name: '기록 정정', exact: true }).getByRole('button', { name: '같은 요청으로 다시 시도', exact: true }).isVisible());
    await checkAccessibility(staffPage, 'staff-correction-unknown-390');
    await staffPage.getByRole('button', { name: '같은 요청으로 다시 시도', exact: true }).click();
    await staffPage.getByText('기록을 정정했습니다. 현재 입장 상태에 반영되었습니다.', { exact: true }).waitFor();
    const corrections = f.gateway.commands.filter((row) => row.command === 'check.correct');
    check('lost correction retries identical commandId once', corrections.length === 2 && corrections[0].commandId === corrections[1].commandId, corrections);
    await staff.close();

    // Hung session read: transport fault only, setup and login use the real API.
    const login = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const loginPage = await login.newPage();
    loginPage.on('pageerror', (error) => errors.push(error.message));
    await loginPage.route('**/api/auth/me', () => {});
    await loginPage.goto(f.baseUrl + '/login');
    await loginPage.getByLabel('이메일', { exact: true }).fill(f.manager.email);
    await loginPage.getByLabel('비밀번호', { exact: true }).fill(f.manager.password);
    check('login form usable while session read hangs', await loginPage.getByRole('button', { name: '로그인', exact: true }).isEnabled());
    await loginPage.screenshot({ path: `${OUT}/login-pending-session-390.png`, fullPage: true });
    await checkAccessibility(loginPage, 'login-pending-session-390');
    await loginPage.getByRole('button', { name: '로그인', exact: true }).click();
    await loginPage.waitForURL('**/console');
    check('real login proceeds despite hung session read', loginPage.url().endsWith('/console'));
    await login.close();
    const anonymous = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const publicPage = await anonymous.newPage();
    publicPage.on('pageerror', (error) => errors.push(error.message));
    let failPublicRead = true;
    await publicPage.route(`**/api/public/events/${f.slug}`, async (route) => {
      if (failPublicRead) {
        await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: '합성 일시 통신 오류' }) });
      } else await route.continue();
    });
    await publicPage.goto(`${f.baseUrl}/event/${f.slug}/home?view=notice`);
    await publicPage.getByRole('button', { name: '다시 시도', exact: true }).waitFor();
    await publicPage.screenshot({ path: `${OUT}/attendee-transient-390.png`, fullPage: true });
    await checkAccessibility(publicPage, 'attendee-transient-390');
    failPublicRead = false;
    await publicPage.getByRole('button', { name: '다시 시도', exact: true }).click();
    await publicPage.getByRole('region', { name: '공지사항', exact: true }).waitFor();
    await publicPage.getByRole('link', { name: '행사 안내 보기', exact: true }).waitFor();
    check('attendee retry keeps the same detail context', new URL(publicPage.url()).searchParams.get('view') === 'notice');
    await publicPage.screenshot({ path: `${OUT}/attendee-retry-notice-context-390.png`, fullPage: true });
    await publicPage.goto(`${f.baseUrl}/event/not-an-event-ux/home`);
    await publicPage.getByRole('heading', { name: '행사를 찾을 수 없습니다', exact: true }).waitFor();
    check('actual missing event differs from retryable communication error', await publicPage.getByRole('button', { name: '다시 시도', exact: true }).count() === 0);
    await publicPage.screenshot({ path: `${OUT}/attendee-missing-event-390.png`, fullPage: true });
    await checkAccessibility(publicPage, 'attendee-missing-390');
    await anonymous.close();
    check('no page errors', errors.length === 0, errors);
  } finally {
    fs.writeFileSync(`${OUT}/verification.json`, JSON.stringify({ build: fs.readFileSync('apps/web/.next/BUILD_ID', 'utf8'), checks, errors, requests, accessibility, simulation: 'Synthetic questions/posts and elapsed reservation; hung auth read, Date.now+16s focus, Chrome fake camera, and committed correction response loss simulated. All writes actual task-only API/PG.' }, null, 2), { mode: 0o600 });
    console.log(`System UI evidence: ${OUT}`);
    if (browser) await browser.close();
    await f.close();
  }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });

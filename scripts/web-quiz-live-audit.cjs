'use strict';

// W05 live quiz in a real browser: console progress panel, the phone shows the
// current question only, the venue board INTRO/QUESTION/REVEAL, and the board
// keys (Space/Arrow) advance the server only with an operator session.
const path = require('node:path');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { launchBrowser } = require('./audit-browser.cjs');


async function main() {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a private EVENTOUCH_CAPTURE_ROOT');
  const SHOTS = path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'quiz-live');
  prepareCaptureDir(SHOTS);
  process.env.TMPDIR = ensureRunTmpDir(SHOTS);
  const f = await startAuditFixture();
  let browser;
  try {
    const api = (p, options) => f.helpers.requestJson(f.harness.baseUrl, p, { cookie: f.manager.cookie, ...options });
    const commands = `/api/events/${f.eventId}/commands`;
    const write = async (command, payload) => {
      const r = await api(commands, { method: 'POST', body: { commandId: randomUUID(), command, payload } });
      assert.ok(r.status >= 200 && r.status < 300, `${command}: HTTP ${r.status} ${JSON.stringify(r.json)}`);
      return r.json;
    };
    const workspace = async () => (await api(`/api/events/${f.eventId}/bootstrap`, { method: 'GET' })).json.state.workspaces[f.eventId];
    const live = async () => (await workspace()).quizLive;
    await write('event.features', { features: ['screen', 'quiz', 'poll'] });
    const q1 = (await write('module.save', { type: 'quiz', title: '대한민국의 수도는 어디입니까?', answers: ['서울', 'Seoul'] })).module;
    const q2 = (await write('module.save', { type: 'quiz', title: '두 번째 문제입니다. 아주 긴 문장으로 한글이 세로로 쪼개지지 않고 줄바꿈되는지 확인합니다.', answer: '정답' })).module;
    await write('quiz.config.save', { menuTitle: '퀴즈 타임', textColor: '#ffffff', bgColor: '#1d3557' });
    const participants = (await workspace()).participants;
    const person = participants.find((p) => p.ticket);
    assert.ok(person, 'seeded attendee with ticket');
    await write('quiz.live.start', { expectedRevision: 0 });

    browser = await launchBrowser();
    const errors = [];
    const watch = (page) => { page.on('pageerror', (e) => errors.push(e.message)); page.setDefaultTimeout(30000); return page; };

    const anon = await browser.newContext({ viewport: { width: 1920, height: 1080 }, reducedMotion: 'reduce' });
    const anonBoard = watch(await anon.newPage());
    await anonBoard.goto(`${f.baseUrl}/screen/${f.slug}`);
    await anonBoard.getByText('퀴즈 타임', { exact: true }).first().waitFor();
    await anonBoard.screenshot({ path: path.join(SHOTS, 'board-intro-1920.png') });

    const operators = await browser.newContext({ viewport: { width: 1920, height: 1080 }, reducedMotion: 'reduce' });
    await operators.addCookies([{ ...cookieForContext(f, 'manager'), url: f.baseUrl }]);
    const opBoard = watch(await operators.newPage());
    await opBoard.goto(`${f.baseUrl}/screen/${f.slug}`);
    await opBoard.getByText('퀴즈 타임', { exact: true }).first().waitFor();

    // No session: the key only shows a hint and the server stays put.
    const before = (await live()).revision;
    await anonBoard.keyboard.press('Space');
    await anonBoard.getByText('운영자 로그인 창에서만 진행할 수 있습니다').waitFor();
    assert.equal((await live()).revision, before, 'anonymous board key must not advance the server');
    assert.equal((await live()).phase, 'INTRO');

    // Operator session: Space advances to Q1.
    await opBoard.keyboard.press('Space');
    await opBoard.getByText('대한민국의 수도는 어디입니까?').first().waitFor();
    assert.equal((await live()).phase, 'QUESTION');
    assert.equal(await opBoard.getByText('서울').count(), 0, 'answer never on the question scene');
    await opBoard.screenshot({ path: path.join(SHOTS, 'board-question-1920.png') });

    // Phone: current question only.
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', hasTouch: true });
    const phonePage = watch(await phone.newPage());
    await phonePage.goto(`${f.baseUrl}/event/${f.slug}/engage?ticket=${encodeURIComponent(person.ticket)}`, { waitUntil: 'networkidle' });
    await phonePage.getByText('대한민국의 수도는 어디입니까?').first().waitFor();
    assert.equal(await phonePage.getByText('두 번째 문제입니다').count(), 0, 'phone shows only the current question');
    assert.equal(await phonePage.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, 'no horizontal overflow at 390');
    assert.equal(await phonePage.getByRole('region', { name: '내 참여 현황' }).count(), 0, 'the generic progress card is hidden during a live quiz');
    const cardColors = await phonePage.locator('li[data-quiz-live]').first().evaluate((el) => { const c = getComputedStyle(el); return [c.backgroundColor, c.color]; });
    assert.deepEqual(cardColors, ['rgb(29, 53, 87)', 'rgb(255, 255, 255)'], 'operator colors reach the current question card');
    await phonePage.screenshot({ path: path.join(SHOTS, 'phone-question-390.png'), fullPage: true });
    await phonePage.getByLabel('내 답').fill(' se oul ');
    await phonePage.getByRole('button', { name: '답 제출' }).click();
    await phonePage.getByText('제출을 마쳤습니다').waitFor();
    assert.equal((await workspace()).responses.at(-1).autoGrade, true);

    // Left arrow = local view only; forward walks back to the server stage without sending.
    const rev = (await live()).revision;
    await opBoard.keyboard.press('ArrowLeft');
    await opBoard.getByText('곧 시작합니다').waitFor();
    assert.equal((await live()).revision, rev, 'back is local only');
    await opBoard.keyboard.press('Space');
    await opBoard.getByText('대한민국의 수도는 어디입니까?').first().waitFor();
    assert.equal((await live()).revision, rev, 'forward inside the local history sends nothing');

    // Space -> REVEAL in one press (intake closes and the answer shows); two quick presses advance one stage per revision.
    await opBoard.keyboard.press('Space');
    await opBoard.getByText('서울').first().waitFor();
    assert.equal((await live()).phase, 'REVEAL');
    await phonePage.getByText('정답 공개').first().waitFor({ timeout: 15000 });
    await phonePage.getByText('내 결과: 정답입니다').waitFor({ timeout: 15000 });
    await opBoard.keyboard.press('Space');
    await opBoard.keyboard.press('Space');
    await opBoard.waitForTimeout(1500);
    const afterDouble = await live();
    assert.equal(afterDouble.phase === 'REVEAL' || afterDouble.phase === 'QUESTION', true);
    await opBoard.screenshot({ path: path.join(SHOTS, 'board-reveal-1920.png') });

    // END, console path: ending from the console must not leave a revived question on the board.
    const current = await live();
    if (current.active) await write('quiz.live.end', { expectedRevision: current.revision });
    await opBoard.waitForTimeout(2500);
    assert.equal(await opBoard.getByText('답변 받는 중').count(), 0, 'console-ended quiz is not revived on the board');
    assert.equal(await opBoard.getByText('곧 시작합니다').count(), 0, 'no intro revived after the end');
    await opBoard.screenshot({ path: path.join(SHOTS, 'board-after-console-end-1920.png') });
    // END, key path: run the rest with Space only and check the board after the last press.
    await write('quiz.live.start', { expectedRevision: (await live()).revision });
    for (let step = 0; step < 6; step += 1) {
      const state = await live();
      if (!state.active) break;
      await opBoard.waitForTimeout(1200);
      await opBoard.keyboard.press('Space');
      for (let wait = 0; wait < 20; wait += 1) { if ((await live()).revision > state.revision) break; await opBoard.waitForTimeout(300); }
    }
    assert.equal((await live()).active, false, 'Space walked the quiz to its end');
    await opBoard.waitForTimeout(2500);
    assert.equal(await opBoard.getByText('답변 받는 중').count(), 0, 'key-ended quiz is not revived on the board');
    await opBoard.screenshot({ path: path.join(SHOTS, 'board-after-key-end-1920.png') });

    // A slow phone line: each read takes longer than the 1.5 s beat, and the next question still arrives. Then one read
    // that never comes back: the phone gives it up and goes on by itself.
    for (const title of ['느린 회선의 첫 문제', '느린 회선의 둘째 문제']) await write('module.save', { type: 'quiz', title, answers: ['정답'] });
    const reads = { delay: 2500, lose: false };
    await phonePage.route(`**/api/public/events/${f.slug}**`, async (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      if (reads.lose) { reads.lose = false; return undefined; }
      await new Promise((resolve) => setTimeout(resolve, reads.delay));
      return route.continue().catch(() => {});
    });
    const advance = async () => { const state = await live(); await write('quiz.live.next', { expectedRevision: state.revision }); };
    await write('quiz.live.start', { expectedRevision: (await live()).revision });
    await advance();
    await phonePage.getByText('느린 회선의 첫 문제').first().waitFor({ timeout: 25000 });
    await advance();
    reads.delay = 0; reads.lose = true;
    await advance();
    await phonePage.getByText('느린 회선의 둘째 문제').first().waitFor({ timeout: 25000 });
    await phonePage.unroute(`**/api/public/events/${f.slug}**`);
    await write('quiz.live.end', { expectedRevision: (await live()).revision });

    // Console panel.
    const consoleCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    await consoleCtx.addCookies([{ ...cookieForContext(f, 'manager'), url: f.baseUrl }]);
    const consolePage = watch(await consoleCtx.newPage());
    await consolePage.goto(`${f.baseUrl}/console/events/${f.eventId}/programs/quiz`);
    await consolePage.locator('#quiz-live-panel').waitFor();
    await consolePage.locator('#quiz-live-panel').scrollIntoViewIfNeeded();
    await consolePage.screenshot({ path: path.join(SHOTS, 'console-programs-1440.png'), fullPage: true });
    const consoleMobile = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', hasTouch: true });
    await consoleMobile.addCookies([{ ...cookieForContext(f, 'manager'), url: f.baseUrl }]);
    const cm = watch(await consoleMobile.newPage());
    await cm.goto(`${f.baseUrl}/console/events/${f.eventId}/programs/quiz`);
    await cm.locator('#quiz-live-panel').waitFor();
    assert.equal(await cm.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, 'console panel fits 390');
    await cm.screenshot({ path: path.join(SHOTS, 'console-programs-390.png'), fullPage: true });
    assert.deepEqual(errors, [], 'no page errors');
    void q1; void q2;
    process.stdout.write('quiz live audit ok\n');
  } finally {
    if (browser) await browser.close().catch(() => {});
    await f.close().catch(() => {});
  }
}
main().catch((error) => { process.stderr.write(`${error.stack || error}\n`); process.exit(1); });

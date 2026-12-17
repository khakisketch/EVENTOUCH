'use strict';

// 추첨 무대 회전 감사(RT-06·RT-07·HT15): 실제 API·실제 빌드·실제 브라우저.
// 콘솔 추첨 화면이 전광판에 추첨 준비 화면을 띄우고 「추첨 시작」(draw.spin.start)을 누르면, 세션이 없는 독립 스크린 둘
// (대형 화면 따라가기 1920x1080, 같은 추첨의 프로그램 장면 1080x1920)이 번호를 돌린다. 「멈추고 추첨」(확인을 거친
// draw.program.run + showOnScreen)이 결과를 내면 두 화면은 빈칸 공개 없이 계속 돌다가 번호를 먼저(drawnAt + 1.5초 무렵),
// 이름을 약 3초 뒤에 보인다. 결과가 떠 있을 때 새로 열면 정지 화면이고(다시 재생하지 않음), 회전 중 새로 열면 돈다.
// 「회전 취소」는 모든 화면을 멈춘다. 운영자 HDMI 보드(/screen)의 스페이스바 회전도 독립 스크린을 함께 돌린다.
// 콘솔 추첨 카드(1440·390)와 현장 모드 추첨 프로그램 접기를 캡처한다.
// 두 운영자가 한 회전을 함께 멈추면(콘솔 「멈추고 추첨」 확인 + HDMI 보드 스페이스바) 당첨은 한 명만 늘고, 진 쪽은 409
// DRAW_SPIN_ENDED 안내를 보인다(멈춤은 expectedSpin으로 그 회전에 묶인다).
// 실행: EVENTOUCH_CAPTURE_ROOT=<새 폴더> node scripts/web-draw-spin-audit.cjs
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');

const LANDSCAPE = { width: 1920, height: 1080 };
const PORTRAIT = { width: 1080, height: 1920 };
const LAND_MS = 1500; // DisplayBoard DRAW_LAND_MS
const IDENTITY_MS = 3000; // server DRAW_IDENTITY_DELAY_MS

// 화면 상태를 40ms마다 적는다(문서 시작부터, 새로 고침마다 새로). 상태: ready · spin · blank-reveal · number · identity · other.
function markStates() {
  window.__drawMarks = [];
  let last = '';
  window.setInterval(() => {
    const text = document.body ? document.body.textContent || '' : '';
    const state = text.includes('추첨 중입니다') ? 'spin'
      : text.includes('럭키번호를 공개합니다') ? 'blank-reveal'
        : document.querySelector('[role="img"][aria-label^="럭키번호"]') ? (text.includes('이름 공개 준비 중') ? 'number' : 'identity')
          : text.includes('추첨 결과를 기다리고 있습니다') ? 'ready' : 'other';
    if (state !== last) {
      window.__drawMarks.push({ state, at: Date.now() });
      last = state;
    }
  }, 40);
}

async function main() {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a private EVENTOUCH_CAPTURE_ROOT');
  const out = prepareCaptureDir(path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'draw-spin'));
  process.env.TMPDIR = ensureRunTmpDir(out);
  const fixture = await startAuditFixture();
  let browser;
  const measured = {};
  try {
    const { harness, helpers, eventId, slug, suffix } = fixture;
    const { requestJson } = helpers;
    const command = (cookie, name, payload, assignmentId) => requestJson(harness.baseUrl, `/api/events/${eventId}/commands`, {
      method: 'POST', cookie, body: { commandId: crypto.randomUUID(), command: name, ...(assignmentId ? { assignmentId } : {}), payload },
    });
    const ok = async (response, label) => {
      assert.ok(response.status >= 200 && response.status < 300, `${label}: ${response.status} ${JSON.stringify(response.json)}`);
      return response.json;
    };
    const manager = async (name, payload) => ok(await command(fixture.manager.cookie, name, payload), name);
    const workspace = async () => (await harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [eventId])).rows[0].payload;

    // Six people really come in through the entry desk.
    const people = (await workspace()).participants;
    const assignmentId = `audit-assign-${suffix}`.toLowerCase();
    for (const person of people.slice(0, 6)) {
      await ok(await command(fixture.staff.cookie, 'check.scan', { deskId: fixture.deskId, ticket: person.ticket }, assignmentId), 'scan');
    }
    const module = (await manager('module.save', { type: 'draw', title: '무대 럭키드로우' })).module;
    await manager('module.status', { id: module.id, status: 'OPEN' });
    const program = (await manager('draw.program.save', { name: '경품 추첨', quota: 4, moduleId: module.id, status: 'OPEN', published: true, overlap: 'EVENT' })).program;
    const follow = (await manager('screen.create', { name: '로비 대형 화면', content: { kind: 'follow' } })).access.token;
    const stage = (await manager('screen.create', {
      name: '무대 옆 세로 화면', content: { kind: 'program', display: { type: 'draw', moduleId: module.id, ready: true, programId: program.id } },
    })).access.token;

    browser = await launchBrowser();
    const operatorContext = async (viewport) => {
      const context = await browser.newContext({ viewport, locale: 'ko-KR', timezoneId: 'Asia/Seoul' });
      await context.addCookies([{ ...cookieForContext(fixture, 'manager'), url: fixture.baseUrl }]);
      return context;
    };
    const pageErrors = [];
    // Screens have no session at all; motion is allowed so the digits really turn.
    const openScreen = async (token, viewport, name) => {
      const context = await browser.newContext({ viewport, locale: 'ko-KR', timezoneId: 'Asia/Seoul', reducedMotion: 'no-preference' });
      await context.addInitScript(markStates);
      const page = await context.newPage();
      page.setDefaultTimeout(20000);
      page.on('pageerror', (error) => pageErrors.push(`${name}: ${error.message}`));
      await page.goto(`${fixture.baseUrl}/display/${token}`);
      return { context, page, name };
    };
    const marks = (screen) => screen.page.evaluate(() => window.__drawMarks.slice());
    const spinDigits = (page) => page.evaluate(() => {
      const label = [...document.querySelectorAll('span')].find((node) => node.textContent === '추첨 중입니다.');
      const box = label && label.parentElement ? label.parentElement.querySelector('[aria-hidden="true"]') : null;
      return box ? box.textContent : null;
    });
    const waitState = async (screen, state, timeout = 8000) => {
      const started = Date.now();
      while (Date.now() - started < timeout) {
        const list = await marks(screen);
        if (list.length && list[list.length - 1].state === state) return list[list.length - 1];
        await screen.page.waitForTimeout(50);
      }
      throw new Error(`${screen.name}: no ${state} within ${timeout}ms; marks ${JSON.stringify(await marks(screen))}`);
    };
    const shot = (page, name) => page.screenshot({ path: path.join(out, `${name}.png`) });

    // ── Console: put the draw on the board, then the primary is 「추첨 시작」. ──
    const consoleContext = await operatorContext({ width: 1440, height: 900 });
    const desk = await consoleContext.newPage();
    desk.on('pageerror', (error) => pageErrors.push(`console: ${error.message}`));
    await desk.goto(`${fixture.baseUrl}/console/events/${eventId}/draws`, { waitUntil: 'networkidle' });
    await desk.waitForSelector('[data-eligible-count]', { timeout: 15000 });
    assert.equal(await desk.locator('[data-draw-spin-start]').count(), 0, 'off the board: no spin button, the card is unchanged');
    assert.equal(await desk.getByRole('button', { name: '1명 추첨 실행', exact: true }).count(), 1, 'off the board: the ordinary run stays the primary');
    await desk.locator('[data-draw-ready-board]').first().click();
    await desk.waitForSelector('text=전광판에 럭키드로우 준비 화면을 띄웠습니다', { timeout: 8000 });
    const start = desk.locator('[data-draw-spin-start]');
    await start.waitFor({ timeout: 10000 });
    assert.equal((await start.innerText()).trim(), '추첨 시작');
    assert.equal(await desk.getByRole('button', { name: '무대 터치 실행', exact: true }).count(), 1, 'the direct stage path stays');
    await shot(desk, 'console-1440-on-board');

    const landscape = await openScreen(follow, LANDSCAPE, 'follow-1920');
    const portrait = await openScreen(stage, PORTRAIT, 'program-1080x1920');
    for (const screen of [landscape, portrait]) await waitState(screen, 'ready', 15000);
    await shot(landscape.page, 'screen-1920-ready');
    await shot(portrait.page, 'screen-1080x1920-ready');

    // 「추첨 시작」: no confirmation (it decides nothing); every screen on that draw spins.
    const spinClick = Date.now();
    await start.click();
    await desk.waitForSelector('text=전광판에서 추첨 번호가 돌기 시작했습니다', { timeout: 8000 });
    for (const screen of [landscape, portrait]) {
      const mark = await waitState(screen, 'spin', 5000);
      measured[`${screen.name} spin after click`] = mark.at - spinClick;
    }
    const samples = [];
    for (let i = 0; i < 4; i += 1) {
      samples.push(await spinDigits(landscape.page));
      await landscape.page.waitForTimeout(250);
    }
    assert.ok(new Set(samples).size > 1, `the digits turn: ${JSON.stringify(samples)}`);
    measured['landscape digit samples'] = samples.join(' ');
    measured['same moment digits'] = `${await spinDigits(landscape.page)} / ${await spinDigits(portrait.page)}`;
    await shot(landscape.page, 'screen-1920-spinning');
    await shot(portrait.page, 'screen-1080x1920-spinning');
    const stop = desk.locator('[data-draw-spin-stop]');
    await stop.waitFor({ timeout: 8000 });
    assert.equal((await stop.innerText()).trim(), '멈추고 추첨');
    assert.equal((await desk.locator('[data-draw-spin-cancel]').innerText()).trim(), '회전 취소');
    assert.equal(await desk.getByRole('button', { name: '무대 터치 실행', exact: true }).count(), 0, 'while spinning the stop is the one way to draw');
    await shot(desk, 'console-1440-spinning');

    // Mobile console: the same card at 390px.
    const phoneContext = await operatorContext({ width: 390, height: 844 });
    const phone = await phoneContext.newPage();
    await phone.goto(`${fixture.baseUrl}/console/events/${eventId}/draws`, { waitUntil: 'networkidle' });
    await phone.locator('[data-draw-spin-stop]').waitFor({ timeout: 15000 });
    for (const selector of ['[data-draw-spin-stop]', '[data-draw-spin-cancel]']) {
      const box = await phone.locator(selector).boundingBox();
      measured[`390 ${selector} size`] = `${Math.round(box.width)}x${Math.round(box.height)}`;
      assert.ok(box.height >= 36, `${selector} is tappable at 390px (${box.height}px)`);
    }
    const phoneOverflow = await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(phoneOverflow <= 1, `390 console overflow ${phoneOverflow}px`);
    await phone.locator('[data-draw-spin-stop]').scrollIntoViewIfNeeded();
    await phone.screenshot({ path: path.join(out, 'console-390-spinning.png') });
    await phone.screenshot({ path: path.join(out, 'console-390-spinning-full.png'), fullPage: true });
    await phoneContext.close();

    // A screen opened during the spin spins at once (RT-07: the live state, no replay of anything).
    await portrait.page.reload();
    await waitState(portrait, 'spin', 8000);
    const reopened = await marks(portrait);
    assert.ok(!reopened.some((mark) => ['number', 'identity', 'blank-reveal'].includes(mark.state)), `reopened during the spin: ${JSON.stringify(reopened)}`);

    // 「멈추고 추첨」: the stage run's confirmation, then number first, name ~3s later, on both screens.
    const stopClick = Date.now();
    await stop.click();
    const confirmGroup = desk.getByRole('group', { name: '실행 확인', exact: true });
    await confirmGroup.waitFor();
    const runResponse = desk.waitForResponse((response) => response.url().endsWith('/commands') && response.request().method() === 'POST' &&
      (response.request().postData() || '').includes('"draw.program.run"'), { timeout: 20000 });
    await confirmGroup.getByRole('button', { name: '추첨하고 전광판에 표시', exact: true }).click();
    assert.equal((await runResponse).status(), 200);
    measured['stop click to run response'] = Date.now() - stopClick;
    const drawn = (await workspace()).modules.find((item) => item.id === module.id).drawHistory[0];
    const drawnAt = Date.parse(drawn.at);
    const winner = drawn.winners[0];
    assert.equal((await workspace()).drawSpin, undefined, 'the result ended the spin');
    // The number lands about 1.5 s before the name: capture both screens in that window.
    await Promise.all([waitState(landscape, 'number', 8000), waitState(portrait, 'number', 8000)]);
    assert.equal(await landscape.page.getByText(winner.name, { exact: true }).count(), 0, 'no name before the reveal moment');
    await Promise.all([shot(landscape.page, 'screen-1920-number'), shot(portrait.page, 'screen-1080x1920-number')]);
    for (const screen of [landscape, portrait]) {
      await waitState(screen, 'identity', 8000);
      await screen.page.waitForTimeout(400);
      await shot(screen.page, `${screen.name === 'follow-1920' ? 'screen-1920' : 'screen-1080x1920'}-identity`);
      assert.ok(await screen.page.getByText(winner.name, { exact: true }).count() >= 1, `${screen.name} names the winner`);
      const list = await marks(screen);
      const states = list.map((mark) => mark.state);
      assert.ok(!states.includes('blank-reveal'), `${screen.name}: a spun result never plays the blank reveal: ${states.join(' > ')}`);
      const spin = list.filter((mark) => mark.state === 'spin').pop();
      const number = list.find((mark) => mark.state === 'number' && mark.at > spin.at);
      const identity = list.find((mark) => mark.state === 'identity' && mark.at > number.at);
      measured[`${screen.name} number after drawnAt`] = number.at - drawnAt;
      measured[`${screen.name} name after drawnAt`] = identity.at - drawnAt;
      assert.ok(number.at - drawnAt >= LAND_MS - 300, `${screen.name}: kept spinning to the landing moment (${number.at - drawnAt}ms)`);
      assert.ok(number.at - drawnAt < IDENTITY_MS, `${screen.name}: number before the name (${number.at - drawnAt}ms)`);
      assert.ok(identity.at - drawnAt >= IDENTITY_MS - 300 && identity.at - drawnAt <= IDENTITY_MS + 2500, `${screen.name}: name at the server reveal (${identity.at - drawnAt}ms)`);
    }

    // Reload while the result is shown: static, no spin and no reveal replay (RT-07).
    await landscape.page.reload();
    await waitState(landscape, 'identity', 15000);
    await landscape.page.waitForTimeout(1200);
    const reloaded = (await marks(landscape)).map((mark) => mark.state);
    assert.ok(!reloaded.includes('spin') && !reloaded.includes('blank-reveal') && !reloaded.includes('number'), `reload shows the result still: ${reloaded.join(' > ')}`);
    await shot(landscape.page, 'screen-1920-reloaded-static');

    // Spin again over the shown result, then 「회전 취소」: every screen stops and shows the last result again.
    await desk.waitForSelector('[data-draw-spin-start]', { timeout: 10000 });
    await desk.locator('[data-draw-spin-start]').click();
    for (const screen of [landscape, portrait]) await waitState(screen, 'spin', 5000);
    await desk.locator('[data-draw-spin-cancel]').waitFor({ timeout: 8000 });
    const cancelClick = Date.now();
    await desk.locator('[data-draw-spin-cancel]').click();
    await desk.waitForSelector('text=전광판 회전을 멈췄습니다', { timeout: 8000 });
    for (const screen of [landscape, portrait]) {
      const mark = await waitState(screen, 'identity', 5000);
      measured[`${screen.name} stop after cancel`] = mark.at - cancelClick;
    }
    assert.equal((await workspace()).drawSpin, undefined);
    assert.equal((await workspace()).drawPrograms[0].winners.length, 1, 'a cancelled spin draws nobody');
    await shot(desk, 'console-1440-after-cancel');

    // Live mode: the same two steps in the 추첨 프로그램 fold (the stage pane keeps the one primary).
    const live = await consoleContext.newPage();
    live.on('pageerror', (error) => pageErrors.push(`live: ${error.message}`));
    await live.goto(`${fixture.baseUrl}/console/events/${eventId}/live`, { waitUntil: 'networkidle' });
    const fold = live.locator('[data-live-fold="programs"]');
    await fold.waitFor({ timeout: 15000 });
    if (!(await fold.evaluate((node) => node.open))) await fold.locator('> summary').click();
    const liveStart = live.locator('[data-draw-spin="start"]');
    await liveStart.waitFor({ timeout: 10000 });
    assert.equal((await liveStart.innerText()).trim(), '추첨 시작');
    await liveStart.scrollIntoViewIfNeeded();
    await live.screenshot({ path: path.join(out, 'live-1440-on-board.png') });
    await liveStart.click();
    for (const screen of [landscape, portrait]) await waitState(screen, 'spin', 6000);
    const liveStop = live.locator('[data-draw-spin="stop"]');
    await liveStop.waitFor({ timeout: 10000 });
    assert.equal((await live.locator('[data-draw-spin="cancel"]').innerText()).trim(), '회전 취소');
    await liveStop.scrollIntoViewIfNeeded();
    await live.screenshot({ path: path.join(out, 'live-1440-spinning.png') });
    await live.locator('[data-draw-spin="cancel"]').click();
    for (const screen of [landscape, portrait]) await waitState(screen, 'identity', 6000);
    await live.close();

    // Operator HDMI board: Space spins every screen on that draw, the second Space draws.
    const boardContext = await operatorContext(LANDSCAPE);
    await boardContext.addInitScript(markStates);
    const board = await boardContext.newPage();
    board.on('pageerror', (error) => pageErrors.push(`board: ${error.message}`));
    await board.goto(`${fixture.baseUrl}/screen/${slug}`, { waitUntil: 'networkidle' });
    await board.waitForSelector('[role="img"][aria-label^="럭키번호"]', { timeout: 10000 });
    await board.waitForTimeout(1500);
    const spaceAt = Date.now();
    await board.keyboard.press('Space');
    await board.waitForSelector('text=추첨 중입니다', { state: 'attached', timeout: 8000 });
    const followSpin = await waitState(landscape, 'spin', 5000);
    measured['Space to follow-screen spin'] = followSpin.at - spaceAt;
    await waitState(portrait, 'spin', 5000);
    await board.waitForTimeout(600);
    await board.keyboard.press('Space');
    for (const screen of [landscape, portrait]) await waitState(screen, 'identity', 10000);
    await board.waitForSelector('text=이름 공개 준비 중', { state: 'detached', timeout: 10000 }).catch(() => {});
    await board.waitForTimeout(500);
    await board.screenshot({ path: path.join(out, 'board-1920-space-result.png') });
    const boardStates = (await board.evaluate(() => window.__drawMarks.slice())).map((mark) => mark.state);
    assert.ok(!boardStates.includes('blank-reveal'), `HDMI board: ${boardStates.join(' > ')}`);
    assert.equal((await workspace()).drawPrograms[0].winners.length, 2, 'Space drew one more');
    assert.equal((await workspace()).drawSpin, undefined);

    // Two operators stop the same spin together: the console confirms 「멈추고 추첨」 while the MC presses Space on
    // the HDMI board. One spin gives one result; the other stop is refused (DRAW_SPIN_ENDED) and says so.
    await desk.reload({ waitUntil: 'networkidle' });
    await desk.locator('[data-draw-spin-start]').waitFor({ timeout: 15000 });
    await desk.locator('[data-draw-spin-start]').click();
    await desk.waitForSelector('text=전광판에서 추첨 번호가 돌기 시작했습니다', { timeout: 8000 });
    for (const screen of [landscape, portrait]) await waitState(screen, 'spin', 6000);
    const boardSpinSeen = Date.now();
    while ((await board.evaluate(() => window.__drawMarks.slice())).pop()?.state !== 'spin') {
      assert.ok(Date.now() - boardSpinSeen < 8000, 'the HDMI board shows the console spin');
      await board.waitForTimeout(100);
    }
    await desk.locator('[data-draw-spin-stop]').click();
    const raceGroup = desk.getByRole('group', { name: '실행 확인', exact: true });
    await raceGroup.waitFor();
    const isRun = (response) => response.url().endsWith('/commands') && response.request().method() === 'POST' &&
      (response.request().postData() || '').includes('"draw.program.run"');
    const consoleRun = desk.waitForResponse(isRun, { timeout: 20000 });
    const boardRun = board.waitForResponse(isRun, { timeout: 20000 });
    await Promise.all([
      raceGroup.getByRole('button', { name: '추첨하고 전광판에 표시', exact: true }).click(),
      board.keyboard.press('Space'),
    ]);
    const [consoleAnswer, boardAnswer] = await Promise.all([consoleRun, boardRun]);
    const statuses = [consoleAnswer.status(), boardAnswer.status()];
    measured['race statuses (console, board)'] = statuses.join(', ');
    assert.deepEqual([...statuses].sort(), [200, 409], `one stop draws, the other is refused: ${statuses}`);
    for (const answer of [consoleAnswer, boardAnswer]) {
      const sent = JSON.parse(answer.request().postData() || '{}').payload || {};
      assert.equal(sent.expectedSpin && sent.expectedSpin.programId, program.id, 'each stop names the spin it stops');
    }
    const loser = statuses[0] === 409 ? consoleAnswer : boardAnswer;
    assert.equal((await loser.json()).code, 'DRAW_SPIN_ENDED');
    assert.equal((await workspace()).drawPrograms[0].winners.length, 3, 'exactly one new winner for one spin');
    if (statuses[0] === 409) {
      await desk.waitForSelector('text=회전이 그사이 끝나 추첨하지 않았습니다', { timeout: 8000 });
      measured['race notice'] = 'console';
    } else {
      await board.waitForSelector('text=회전이 그사이 끝나 추첨하지 않았습니다', { timeout: 8000 });
      measured['race notice'] = 'board';
    }
    for (const screen of [landscape, portrait]) await waitState(screen, 'identity', 10000);
    await desk.waitForTimeout(500);
    await shot(desk, 'console-1440-race');
    await board.screenshot({ path: path.join(out, 'board-1920-race.png') });
    const raceRuns = (await workspace()).modules.find((item) => item.id === module.id).drawHistory.filter((row) => row.spun === true);
    assert.ok(raceRuns.length >= 1, 'the result that ended a spin is marked spun');

    assert.deepEqual(pageErrors, []);
    console.log(JSON.stringify(measured, null, 2));
    console.log('web-draw-spin-audit ok');
  } finally {
    if (browser) await browser.close().catch(() => {});
    await fixture.close();
  }
}

if (require.main === module) main().catch((error) => { console.error(error); process.exit(1); });

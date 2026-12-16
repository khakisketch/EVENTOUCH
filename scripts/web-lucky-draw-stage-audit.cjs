'use strict';
// W06 럭키드로우: 운영자 세션이 있는 전광판에서 스페이스 두 번(회전 -> 정지)으로 추첨하고,
// 번호가 먼저 나온 뒤 약 3초 뒤에 이름이 공개되는지 확인한다. 현재 입장 상태는 실제 입장 스캔으로 만든다.
// 운영자 세션이 없는 화면은 키를 무시한다. 콘솔 추첨 화면과 휴대폰 럭키번호 카드를 캡처한다.
// 실행: EVENTOUCH_A11Y_DATABASE_URL=<격리 DB> EVENTOUCH_CAPTURE_ROOT=<폴더> node scripts/web-lucky-draw-stage-audit.cjs
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const fs = require('node:fs');
// capture-dir.cjs insists on POSIX owner checks; on Windows a plain folder is enough.
const { prepareCaptureDir } = process.platform === 'win32' ? { prepareCaptureDir: (dir) => fs.mkdirSync(dir, { recursive: true }) } : require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');

async function main() {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a private EVENTOUCH_CAPTURE_ROOT');
  const out = path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'lucky-draw-stage');
  prepareCaptureDir(out);
  const fixture = await startAuditFixture();
  let browser;
  try {
    const { harness, helpers, eventId, slug, suffix } = fixture;
    const { requestJson } = helpers;
    const command = (cookie, name, payload, assignmentId) => requestJson(harness.baseUrl, `/api/events/${eventId}/commands`, {
      method: 'POST', cookie, body: { commandId: crypto.randomUUID(), command: name, ...(assignmentId ? { assignmentId } : {}), payload },
    });
    const ok = async (response, label) => { assert.ok(response.status >= 200 && response.status < 300, `${label}: ${response.status} ${JSON.stringify(response.json)}`); return response.json; };
    const workspace = async () => (await harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [eventId])).rows[0].payload;

    // Everyone starts outside; six people really enter through the entry desk.
    const people = (await workspace()).participants;
    assert.equal(people.length, 8);
    const assignmentId = `audit-assign-${suffix}`.toLowerCase();
    for (const person of people.slice(0, 6)) {
      await ok(await command(fixture.staff.cookie, 'check.scan', { deskId: fixture.deskId, ticket: person.ticket }, assignmentId), 'scan');
    }
    const module = (await ok(await command(fixture.manager.cookie, 'module.save', { type: 'draw', title: '무대 추첨' }), 'module')).module;
    await ok(await command(fixture.manager.cookie, 'module.status', { id: module.id, status: 'OPEN' }), 'open');
    await ok(await command(fixture.manager.cookie, 'draw.style.save', { textColor: '#fff4d6', bgColor: '#1b2a41' }), 'style');
    const program = (await ok(await command(fixture.manager.cookie, 'draw.program.save', { name: '경품 추첨', quota: 4, moduleId: module.id, status: 'OPEN', overlap: 'EVENT' }), 'program')).program;
    // The first draw puts the draw scene on the board (display.set needs a published result).
    const first = await ok(await command(fixture.manager.cookie, 'draw.program.run', { id: program.id, count: 1, showOnScreen: true }), 'first draw');
    assert.equal(first.winners.length, 1);

    browser = await launchBrowser();
    const stageContext = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
    await stageContext.addCookies([{ ...cookieForContext(fixture, 'manager'), url: fixture.baseUrl }]);
    const board = await stageContext.newPage();
    const errors = [];
    board.on('pageerror', (error) => errors.push(error.message));
    await board.goto(`${fixture.baseUrl}/screen/${slug}`, { waitUntil: 'networkidle' });
    await board.waitForTimeout(4500); // let the first result's name release
    await board.screenshot({ path: path.join(out, 'board-1-result.png') });

    await board.keyboard.press('Space');
    await board.waitForSelector('text=추첨 중입니다', { state: 'attached' });
    await board.waitForTimeout(500);
    await board.screenshot({ path: path.join(out, 'board-2-spinning.png') });
    await board.keyboard.press('Space');
    await board.waitForSelector('text=이름 공개 준비 중', { timeout: 6000 });
    await board.screenshot({ path: path.join(out, 'board-3-number.png') });
    const pendingAt = Date.now();
    const winner = (await workspace()).drawPrograms[0].winners[1];
    assert.ok(winner && winner.id !== first.winners[0].id, 'the Space draw picked a different, currently inside person');
    assert.ok(people.slice(0, 6).some((person) => person.id === winner.id));
    assert.equal(await board.getByText(winner.name, { exact: true }).count(), 0, 'no name before the reveal moment');
    await board.waitForSelector(`text=${winner.name}`, { timeout: 8000 });
    const elapsed = Date.now() - pendingAt;
    assert.ok(elapsed < 6000, `identity released ${elapsed}ms after the number`);
    await board.waitForTimeout(700);
    await board.screenshot({ path: path.join(out, 'board-4-identity.png') });
    assert.deepEqual(errors, []);

    // A browser without an operator session ignores the key and says why.
    const guest = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage();
    await guest.goto(`${fixture.baseUrl}/screen/${slug}`, { waitUntil: 'networkidle' });
    await guest.waitForTimeout(1500);
    const before = (await workspace()).drawPrograms[0].winners.length;
    await guest.keyboard.press('Space');
    await guest.keyboard.press('Space');
    await guest.waitForSelector('text=운영자 로그인 후', { timeout: 3000 });
    await guest.waitForTimeout(500);
    assert.equal((await workspace()).drawPrograms[0].winners.length, before, 'guest keys draw nothing');
    await guest.screenshot({ path: path.join(out, 'board-5-guest.png') });

    // Console: eligible count and the look settings, desktop and mobile.
    for (const [name, viewport] of [['console-1440', { width: 1440, height: 900 }], ['console-390', { width: 390, height: 844 }]]) {
      const context = await browser.newContext({ viewport });
      await context.addCookies([{ ...cookieForContext(fixture, 'manager'), url: fixture.baseUrl }]);
      const page = await context.newPage();
      await page.goto(`${fixture.baseUrl}/console/events/${eventId}/draws`, { waitUntil: 'networkidle' });
      await page.waitForSelector('[data-eligible-count]', { timeout: 15000 });
      const count = await page.locator('[data-eligible-count]').first().getAttribute('data-eligible-count');
      assert.equal(count, '4', 'six inside minus the two active winners');
      await page.screenshot({ path: path.join(out, `${name}-program.png`), fullPage: true });
      await page.getByRole('button', { name: /럭키번호/ }).first().click();
      await page.locator('#draws-style-setup summary').click();
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(out, `${name}-style.png`), fullPage: true });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert.ok(overflow <= 1, `${name} horizontal overflow ${overflow}px`);
      await context.close();
    }

    // Phone: the issued number is padded to the event's digit width.
    const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
    await phone.goto(`${fixture.baseUrl}/event/${slug}/home?ticket=${encodeURIComponent(people[0].ticket)}`, { waitUntil: 'networkidle' });
    await phone.getByRole('button', { name: /^럭키|럭키번호|추첨/ }).first().click().catch(() => {});
    await phone.waitForTimeout(800);
    await phone.screenshot({ path: path.join(out, 'phone-390-lucky.png'), fullPage: true });
    console.log('web-lucky-draw-stage-audit ok');
  } finally {
    if (browser) await browser.close().catch(() => {});
    await fixture.close();
  }
}

main().catch((error) => { console.error(error); process.exit(1); });

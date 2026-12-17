'use strict';
const { openPlayHub } = require('./attendee-play-hub.cjs');
// W06 럭키드로우: 준비 화면 -> 스페이스 두 번(회전 -> 정지) 추첨 -> 번호 먼저, 약 3초 뒤 이름 공개를 확인한다.
// 현재 입장 상태는 실제 입장 스캔으로 만든다. 운영자 세션이 없는 화면은 키를 무시하고,
// 후보가 0명이면 회전하지 않는다. 콘솔 추첨 화면과 휴대폰 럭키번호 카드(색·배경 이미지 적용)를 캡처한다.
// 실행: EVENTOUCH_A11Y_DATABASE_URL=<격리 DB> EVENTOUCH_CAPTURE_ROOT=<폴더> node scripts/web-lucky-draw-stage-audit.cjs
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const path = require('node:path');
const { prepareCaptureDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');

// A small two-tone PNG (well under the 500KB limit) used as the custom background.
function backgroundPng(width = 96, height = 54) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 2;
  const rowBytes = width * 3 + 1;
  const pixels = Buffer.alloc(rowBytes * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = y * rowBytes + 1 + x * 3;
      pixels[at] = 20; pixels[at + 1] = 90 + Math.round((x / width) * 110); pixels[at + 2] = 110 + Math.round((y / height) * 60);
    }
  }
  const table = (() => { const t = []; for (let n = 0; n < 256; n += 1) { let c = n; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    let crc = 0xffffffff;
    for (const byte of body) crc = table[(crc ^ byte) & 0xff] ^ (crc >>> 8);
    const length = Buffer.alloc(4); length.writeUInt32BE(data.length);
    const sum = Buffer.alloc(4); sum.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
    return Buffer.concat([length, body, sum]);
  };
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header), chunk('IDAT', zlib.deflateSync(pixels)), chunk('IEND', Buffer.alloc(0))]);
}

async function run(out, { skipBackgroundImage = false } = {}) {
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
    const publicDisplay = async () => (await requestJson(harness.baseUrl, `/api/public/events/${slug}`)).json.workspace.display;

    // Everyone starts outside; six people really enter through the entry desk.
    const people = (await workspace()).participants;
    assert.equal(people.length, 8);
    const assignmentId = `audit-assign-${suffix}`.toLowerCase();
    for (const person of people.slice(0, 6)) {
      await ok(await command(fixture.staff.cookie, 'check.scan', { deskId: fixture.deskId, ticket: person.ticket }, assignmentId), 'scan');
    }
    const module = (await ok(await command(fixture.manager.cookie, 'module.save', { type: 'draw', title: '무대 럭키드로우' }), 'module')).module;
    await ok(await command(fixture.manager.cookie, 'module.status', { id: module.id, status: 'OPEN' }), 'open');
    let bgImage = null;
    if (!skipBackgroundImage) {
      const uploaded = await fetch(`${harness.baseUrl}/api/events/${eventId}/files?name=bg.png&commandId=${crypto.randomUUID()}`, {
        method: 'POST', headers: { cookie: fixture.manager.cookie, 'content-type': 'image/png' }, body: backgroundPng(),
      });
      assert.equal(uploaded.status, 201, `upload ${uploaded.status}`);
      bgImage = { fileId: (await uploaded.json()).file.fileId };
    }
    await ok(await command(fixture.manager.cookie, 'draw.style.save', { textColor: '#fff4d6', bgColor: '#1b2a41', bgImage }), 'style');
    const program = (await ok(await command(fixture.manager.cookie, 'draw.program.save', { name: '경품 추첨', quota: 4, moduleId: module.id, status: 'OPEN', overlap: 'EVENT' }), 'program')).program;
    assert.equal(program.requireLuckyNumber, true, 'a new program defaults to numbered holders');

    browser = await launchBrowser();
    const managerContext = (viewport) => browser.newContext({ viewport }).then(async (context) => {
      await context.addCookies([{ ...cookieForContext(fixture, 'manager'), url: fixture.baseUrl }]);
      return context;
    });

    // Console: the draw program card, its settings and the READY board button (desktop + mobile).
    for (const [name, viewport] of [['console-1440', { width: 1440, height: 900 }], ['console-390', { width: 390, height: 844 }]]) {
      const context = await managerContext(viewport);
      const page = await context.newPage();
      await page.goto(`${fixture.baseUrl}/console/events/${eventId}/draws`, { waitUntil: 'networkidle' });
      await page.waitForSelector('[data-eligible-count]', { timeout: 15000 });
      assert.equal(await page.locator('[data-eligible-count]').first().getAttribute('data-eligible-count'), '6', 'six people are inside');
      await page.screenshot({ path: path.join(out, `${name}-program.png`), fullPage: true });
      if (name === 'console-1440') {
        const ready = page.locator('[data-draw-ready-board]').first();
        await ready.waitFor({ timeout: 10000 });
        assert.ok((await ready.boundingBox()).height >= 36, 'ready button is tappable');
        await ready.click();
        await page.waitForSelector('text=전광판에 럭키드로우 준비 화면을 띄웠습니다', { timeout: 8000 });
        await page.screenshot({ path: path.join(out, `${name}-ready-placed.png`), fullPage: true });
      }
      await page.getByRole('button', { name: '설정 수정' }).first().click();
      const lucky = page.locator('#draws-program-require-lucky');
      await lucky.waitFor();
      assert.equal(await lucky.isChecked(), true);
      await page.screenshot({ path: path.join(out, `${name}-program-form.png`), fullPage: false });
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: /럭키번호/ }).first().click().catch(() => {});
      await page.locator('#draws-style-setup summary').click().catch(() => {});
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(out, `${name}-style.png`), fullPage: true });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert.ok(overflow <= 1, `${name} horizontal overflow ${overflow}px`);
      await context.close();
    }
    const placed = await publicDisplay();
    assert.equal(placed.ready, true, 'the board holds the ready scene before any result');

    // Board: ready -> Space -> spin -> Space -> number first, name ~3s later.
    const stageContext = await managerContext({ width: 1920, height: 1080 });
    const board = await stageContext.newPage();
    const errors = [];
    board.on('pageerror', (error) => errors.push(error.message));
    await board.goto(`${fixture.baseUrl}/screen/${slug}`, { waitUntil: 'networkidle' });
    await board.waitForSelector('text=추첨 결과를 기다리고 있습니다', { timeout: 10000 });
    await board.waitForTimeout(1500);
    await board.screenshot({ path: path.join(out, 'board-1-ready.png') });
    await board.keyboard.press('Space');
    await board.waitForSelector('text=추첨 중입니다', { state: 'attached', timeout: 8000 });
    await board.waitForTimeout(500);
    await board.screenshot({ path: path.join(out, 'board-2-spinning.png') });
    await board.keyboard.press('Space');
    await board.waitForSelector('text=이름 공개 준비 중', { timeout: 8000 });
    const numberBox = board.locator('[role="img"][aria-label^="럭키번호"]').first();
    await numberBox.waitFor({ timeout: 4000 });
    const boxBefore = await numberBox.boundingBox();
    await board.screenshot({ path: path.join(out, 'board-3-number.png') });
    const pendingAt = Date.now();
    const winner = (await workspace()).drawPrograms[0].winners[0];
    assert.ok(winner && people.slice(0, 6).some((person) => person.id === winner.id), 'the Space draw picked a currently inside person');
    assert.equal(await board.getByText(winner.name, { exact: true }).count(), 0, 'no name before the reveal moment');
    await board.waitForSelector(`text=${winner.name}`, { timeout: 8000 });
    assert.ok(Date.now() - pendingAt < 6000, 'identity released within seconds');
    await board.waitForTimeout(700);
    const boxAfter = await numberBox.boundingBox();
    await board.screenshot({ path: path.join(out, 'board-4-identity.png') });
    const shift = Math.abs(boxAfter.y - boxBefore.y);
    console.log(`number box y before=${boxBefore.y} after=${boxAfter.y} shift=${shift}`);
    assert.ok(shift <= 1, `the number moved ${shift}px when the identity appeared`);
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

    // Zero candidates: a program nobody qualifies for does not spin.
    const emptyModule = (await ok(await command(fixture.manager.cookie, 'module.save', { type: 'draw', title: '빈 추첨' }), 'module2')).module;
    await ok(await command(fixture.manager.cookie, 'module.status', { id: emptyModule.id, status: 'OPEN' }), 'open2');
    const emptyProgram = (await ok(await command(fixture.manager.cookie, 'draw.program.save', {
      name: '대상 없는 럭키드로우', quota: 1, moduleId: emptyModule.id, status: 'OPEN', eligibleGroups: ['존재하지 않는 그룹'],
    }), 'program2')).program;
    await ok(await command(fixture.manager.cookie, 'display.set', { type: 'draw', moduleId: emptyModule.id, ready: true, programId: emptyProgram.id }), 'ready2');
    await board.waitForTimeout(2500);
    await board.keyboard.press('Space');
    await board.waitForSelector('text=지금 추첨할 수 있는 현재 입장 참가자가 없습니다', { timeout: 6000 });
    assert.equal(await board.getByText('추첨 중입니다').count(), 0, 'no spin when nobody qualifies');
    await board.screenshot({ path: path.join(out, 'board-6-zero-candidates.png') });

    // Phone: lucky tab with the custom look and the padded number (390x844).
    const phoneContext = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const phone = await phoneContext.newPage();
    await phone.goto(`${fixture.baseUrl}/event/${slug}/home?ticket=${encodeURIComponent(people[0].ticket)}`, { waitUntil: 'networkidle' });
    // 2026-12-16: 럭키드로우 is a row of the home's extra menus (the plan's name), the 참여하기 list its fallback.
    const entry = phone.getByRole('button', { name: /^럭키드로우/ }).first();
    if (!(await entry.isVisible().catch(() => false))) await openPlayHub(phone).catch(() => {});
    await phone.getByRole('button', { name: /^럭키드로우/ }).first().click();
    await phone.waitForSelector('[aria-label^="럭키번호"]', { timeout: 10000 });
    const digits = (await phone.locator('[aria-label^="럭키번호"]').first().innerText()).replace(/\D/g, '');
    assert.ok(digits.length >= 3, `padded lucky number: ${digits}`);
    const lookInfo = await phone.evaluate(() => { const el = document.querySelector('[aria-label^="럭키번호"]').closest('div'); const cs = getComputedStyle(el); return { style: el.getAttribute('style'), color: cs.color, bg: cs.backgroundImage.slice(0, 60) }; });
    console.log('phone lucky card look', JSON.stringify(lookInfo));
    assert.equal(lookInfo.color, 'rgb(255, 244, 214)', 'custom text color applied');
    await phone.waitForTimeout(600);
    await phone.screenshot({ path: path.join(out, 'phone-390-lucky.png'), fullPage: true });
    const phoneOverflow = await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(phoneOverflow <= 1, `phone overflow ${phoneOverflow}px`);
    console.log('web-lucky-draw-stage-audit ok');
  } finally {
    if (browser) await browser.close().catch(() => {});
    await fixture.close();
  }
}

async function main() {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a private EVENTOUCH_CAPTURE_ROOT');
  const out = path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'lucky-draw-stage');
  prepareCaptureDir(out);
  await run(out);
}

module.exports = { run };
if (require.main === module) main().catch((error) => { console.error(error); process.exit(1); });

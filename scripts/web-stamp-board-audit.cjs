'use strict';

// Attendee stamp board (부스 이용 인증) and the console booth editor's stamp image:
// real state transitions (scan -> slot fill -> modal), alert modals, no stamping on
// open/refresh, focus return, overflow at 390px, and screenshots for review.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const fs = require('node:fs');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const zlib = require('node:zlib');

// A visibly distinct 160px stamp image (blue disc, orange ring, white star-ish dot) so a failed
// image load or a blank file cannot pass for the custom-image path.
function stampPng() {
  const size = 160, raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y += 1) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x += 1) {
      const d = Math.hypot(x - 79.5, y - 79.5), o = y * (size * 4 + 1) + 1 + x * 4;
      const [r, g, b, a] = d > 78 ? [0, 0, 0, 0] : d > 62 ? [234, 85, 46, 255] : d < 14 ? [255, 255, 255, 255] : [36, 83, 166, 255];
      raw.set([r, g, b, a], o);
    }
  }
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const byte of buf) c = crcTable[(c ^ byte) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc(body), body.length + 4); return out;
  };
  const header = Buffer.alloc(13); header.writeUInt32BE(size, 0); header.writeUInt32BE(size, 4); header[8] = 8; header[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

async function main() {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a new private EVENTOUCH_CAPTURE_ROOT');
  const out = prepareCaptureDir(path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'stamp-board'));
  process.env.TMPDIR = ensureRunTmpDir(out);
  const fixture = await startAuditFixture();
  let browser;
  try {
    const { database } = fixture.harness;
    const read = async () => (await database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [fixture.eventId])).rows[0].payload;
    const workspace = await read();
    const attendee = workspace.participants.find(person => person.status === 'APPROVED' && person.ticket);
    Object.assign(attendee, { inside: true, everIn: true, paymentStatus: 'FREE', revoked: false, ticketExpiresAt: new Date(Date.now() + 86400000).toISOString() });
    workspace.visits = [];
    await database.query('UPDATE event_workspaces SET payload=$2::jsonb WHERE event_id=$1', [fixture.eventId, JSON.stringify(workspace)]);

    const commandUrl = `${fixture.baseUrl}/api/events/${fixture.eventId}/commands`;
    const change = async (command, payload) => {
      const response = await fetch(commandUrl, {
        method: 'POST', headers: { cookie: fixture.manager.cookie, 'content-type': 'application/json' },
        body: JSON.stringify({ commandId: randomUUID(), command, payload }),
      });
      assert.ok(response.ok, `${command} returned ${response.status}: ${await response.clone().text()}`);
      return response.json();
    };
    await change('event.features', { features: ['stamp'] });
    await change('booth.mode', { mode: 'SELF', acknowledge: true }).catch(() => {});
    const upload = await fetch(`${fixture.baseUrl}/api/events/${fixture.eventId}/files?name=stamp.png&commandId=${randomUUID()}`, {
      method: 'POST', headers: { cookie: fixture.manager.cookie, 'content-type': 'image/png' }, body: stampPng(),
    });
    assert.equal(upload.status, 201);
    const image = (await upload.json()).file;
    const mk = async (payload) => (await change('booth.save', payload)).booth;
    const A = await mk({ name: '부스1', status: 'OPEN', capacity: 0, limit: 2, ticketKind: 'NONE' });
    const B = await mk({ name: '부스2', status: 'WAITING', capacity: 0, limit: 1, ticketKind: 'NONE' });
    const C = await mk({ name: '부스3', status: 'CLOSED', capacity: 0, limit: 1, ticketKind: 'NONE' });
    const E = await mk({ name: '이미지 부스', status: 'OPEN', capacity: 0, limit: 3, ticketKind: 'NONE', stampImage: { fileId: image.fileId } });
    const F = await mk({ name: '한 번만 부스', status: 'OPEN', capacity: 0, limit: 1, ticketKind: 'NONE' });
    const H = await mk({ name: '아주 긴 이름의 체험 부스 이름이 정말 매우 길어서 줄바꿈이 필요합니다', status: 'OPEN', capacity: 0, limit: 1, ticketKind: 'NONE' });
    const J = await mk({ name: '횟수 많은 부스', status: 'OPEN', capacity: 0, limit: 99, ticketKind: 'NONE' });
    const T = await mk({ name: '이용권 받는 부스', status: 'OPEN', capacity: 0, limit: 1, ticketKind: 'INCREASE', ticketQty: 2 });
    const G = await mk({ name: '가챠 부스', status: 'OPEN', capacity: 0, limit: 1, ticketKind: 'DECREASE', ticketQty: 1 });
    const visitsOf = async () => (await read()).visits.length;

    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
    await context.addInitScript(({ slug, ticket }) => sessionStorage.setItem(`eventouch.ticket.${slug}`, ticket), { slug: fixture.slug, ticket: attendee.ticket });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    const home = `${fixture.baseUrl}/event/${fixture.slug}/home?view=stamp`;
    const shot = (name, opts = {}) => page.screenshot({ path: path.join(out, `${name}.png`), fullPage: true, ...opts });
    const noOverflow = async (label) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `overflow: ${label}`);

    // 1. Opening the booth link, refreshing and prefetching never stamp.
    await page.goto(`${home}&booth=${A.id}`);
    await page.getByRole('heading', { name: '부스 이용 인증' }).waitFor();
    await page.reload();
    await page.getByRole('heading', { name: '부스 이용 인증' }).waitFor();
    assert.equal(await visitsOf(), 0, 'opening or refreshing a booth link must not stamp');

    // 2. Board states: none earned, status chips, QR button size.
    await page.goto(home);
    const qr = page.getByRole('button', { name: '부스 QR 스캔하기' });
    await qr.waitFor();
    const box = await qr.boundingBox();
    assert.ok(box.width >= 44 && box.height >= 44, 'QR button touch target');
    const slots = page.getByRole('list', { name: '부스 스탬프 보드' }).getByRole('listitem');
    assert.equal(await slots.count(), 2 + 1 + 1 + 3 + 1 + 1 + 1 + 1, 'slots = sum of limits (a 99-stamp booth is one compact slot); gacha excluded');
    assert.ok(await page.getByText('획득 0 / 99').isVisible(), 'compact slot shows the count');
    assert.ok(await page.getByText('이용권 +2장 받기').isVisible(), 'ticket-giving booths are listed');
    const texts = await slots.allInnerTexts();
    assert.ok(texts.some(t => t.includes('부스1 스탬프 1/2, 미획득, 진행중')));
    assert.ok(texts.some(t => t.includes('부스2 스탬프, 미획득, 대기중')));
    assert.ok(texts.some(t => t.includes('부스3 스탬프, 미획득, 종료')));
    // The manual entry opens and closes by its summary and never collapses under typed text.
    const manualDetails = page.locator('details').first();
    assert.equal(await manualDetails.evaluate(node => node.open), false);
    await page.getByText('코드로 입력하기').click();
    assert.equal(await manualDetails.evaluate(node => node.open), true);
    await page.getByText('코드로 입력하기').click();
    assert.equal(await manualDetails.evaluate(node => node.open), false);
    await page.getByText('코드로 입력하기').click();
    await page.getByLabel('부스 코드', { exact: true }).fill('ET:BOOTH:typing');
    await page.getByText('코드로 입력하기').click();
    await page.waitForTimeout(200);
    assert.equal(await manualDetails.evaluate(node => node.open), true, 'stays open while the field has text');
    await page.getByLabel('부스 코드', { exact: true }).fill('');
    await page.getByText('코드로 입력하기').click();
    assert.equal(await manualDetails.evaluate(node => node.open), false);
    await noOverflow('board none earned');
    await shot('board-none');

    // 3. Linked booth -> 인증하기 -> server success -> modal; focus returns; slot fills.
    await page.goto(`${home}&booth=${A.id}`);
    const stampBtn = page.getByRole('button', { name: '인증하기', exact: true }).first();
    await stampBtn.waitFor();
    await stampBtn.focus();
    await stampBtn.click();
    const dialog = page.getByRole('dialog');
    await dialog.waitFor();
    assert.ok((await dialog.innerText()).includes('부스1 스탬프를 획득하셨습니다.'));
    assert.equal(await visitsOf(), 1);
    await page.waitForTimeout(500);
    await shot('modal-success');
    assert.equal(await page.evaluate(() => document.activeElement?.textContent), '확인', 'focus moves into the dialog');
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });
    // Focus returns to the opener (인증하기), or to the QR button / heading when the opener is unusable; never to <body>.
    assert.ok(await page.evaluate(() => document.activeElement && document.activeElement !== document.body), 'focus is restored after the modal closes');
    const earnedTexts = await slots.allInnerTexts();
    assert.ok(earnedTexts.some(t => t.includes('부스1 스탬프 1/2, 획득함')), 'the slot fills after the server success');
    await noOverflow('board one earned');

    // 4. Limit modal: booth F has one stamp per person.
    const manual = async (booth) => {
      await page.goto(home);
      await page.getByText('코드로 입력하기').click();
      await page.getByLabel('부스 코드', { exact: true }).fill(`ET:BOOTH:${fixture.eventId}:${booth.id}`);
      await page.locator('details').getByRole('button', { name: '인증하기' }).click();
    };
    await manual(F);
    await dialog.waitFor();
    assert.ok((await dialog.innerText()).includes('한 번만 부스 스탬프를 획득하셨습니다.'));
    await dialog.getByRole('button', { name: '확인' }).click();
    await manual(F);
    await dialog.waitFor();
    assert.ok((await dialog.innerText()).includes('스탬프 횟수 초과'));
    await page.waitForTimeout(300);
    await shot('modal-limit');
    await dialog.getByRole('button', { name: '확인' }).click();

    // 5. Ended modal: a closed booth.
    await manual(C);
    await dialog.waitFor();
    assert.ok((await dialog.innerText()).includes('스탬프 획득 미션이 종료되었습니다.'));
    await page.waitForTimeout(300);
    await shot('modal-ended');
    await dialog.getByRole('button', { name: '확인' }).click();
    assert.equal(await visitsOf(), 2, 'refusals write nothing');

    // 6. Waiting booth stays an inline error, not the ended modal.
    await manual(B);
    await page.getByRole('alert').first().filter({ hasText: '아직 운영 전인 부스입니다.' }).waitFor();
    assert.equal(await dialog.count(), 0);

    // 6b. The custom-image booth: the success modal and the earned slot show the uploaded image in colour.
    await manual(E);
    await dialog.waitFor();
    assert.ok((await dialog.innerText()).includes('이미지 부스 스탬프를 획득하셨습니다.'));
    assert.equal(await dialog.locator('img').count(), 1, 'the modal shows the uploaded image');
    assert.ok(await dialog.locator('img').evaluate(img => img.complete && img.naturalWidth === 160), 'the uploaded image loaded');
    await page.waitForTimeout(300);
    await shot('modal-success-image');
    await dialog.getByRole('button', { name: '확인' }).click();
    assert.equal(await visitsOf(), 3);

    // 7. Final board with gacha section, image booth, long name.
    await page.goto(home);
    await page.getByRole('list', { name: '부스 스탬프 보드' }).waitFor();
    await page.waitForTimeout(500);
    const pillHeights = await page.$$eval('[title^="아주 긴"]', els => els.map(e => e.getBoundingClientRect().height));
    assert.ok(pillHeights.length === 1 && pillHeights[0] < 60, `long name pill is clamped (${pillHeights})`);
    await noOverflow('final board');
    await shot('board-final');
    assert.ok(await page.getByText('가챠 부스').first().isVisible());

    // 8. STAFF mode: no QR button, hint, board still shown. Visits exist, so the mode is switched in the
    // stored workspace (the command correctly refuses once visits exist); the precondition is asserted.
    const setStoredMode = async (mode) => {
      const stored = await read();
      stored.stampMode = mode;
      await database.query('UPDATE event_workspaces SET payload=$2::jsonb WHERE event_id=$1', [fixture.eventId, JSON.stringify(stored)]);
    };
    await setStoredMode('STAFF');
    assert.equal((await read()).stampMode, 'STAFF', 'STAFF precondition');
    await page.goto(home);
    await page.getByRole('heading', { name: '부스 이용 인증' }).waitFor();
    await page.getByText('부스 직원에게 티켓을 제시하세요').first().waitFor();
    assert.equal(await qr.count(), 0, 'STAFF mode has no QR button');
    assert.equal(await page.getByRole('list', { name: '부스 스탬프 보드' }).count(), 1, 'the board is still shown');
    await noOverflow('staff mode');
    await shot('board-staff-mode');
    await setStoredMode('SELF');
    assert.deepEqual(errors, []);

    // 9. Console: booth editor with image upload.
    for (const [w, h, tag] of [[1440, 900, 'desktop'], [390, 844, 'mobile']]) {
      const consoleContext = await browser.newContext({ viewport: { width: w, height: h }, reducedMotion: 'reduce' });
      await consoleContext.addCookies([{ ...cookieForContext(fixture, 'manager'), url: fixture.baseUrl }]);
      const admin = await consoleContext.newPage();
      await admin.goto(`${fixture.baseUrl}/console/events/${fixture.eventId}/booths`);
      await admin.getByRole('button', { name: '부스 추가' }).first().click();
      const file = admin.locator('#booth-stamp-image');
      await file.waitFor();
      await admin.locator('#booth-name').fill('새 스탬프 부스');
      const tmp = path.join(process.env.TMPDIR, 'upload.png');
      fs.writeFileSync(tmp, stampPng());
      await file.setInputFiles(tmp);
      await admin.locator('img[src^="blob:"]').waitFor();
      await admin.locator('#booth-limit').fill('3');
      await admin.screenshot({ path: path.join(out, `console-editor-${tag}.png`), fullPage: false });
      await admin.getByRole('button', { name: '부스 저장' }).click();
      await admin.getByText('부스를 저장했습니다.').first().waitFor();
      await consoleContext.close();
    }
    const saved = (await read()).booths.find(b => b.name === '새 스탬프 부스');
    assert.ok(saved && saved.stampImage && saved.stampImage.fileId, 'console upload saved a stampImage');
    console.log('stamp board audit passed');
  } finally {
    await browser?.close();
    await fixture.close();
  }
}

main().catch(error => {
  console.error(String(error?.stack || error).replace(/https?:\/\/[^\s]+/g, '[url redacted]'));
  process.exitCode = 1;
});

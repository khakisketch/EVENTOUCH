'use strict';

// 현장 사진: 실제 API·격리 DB로 올리기, 응답이 깨지거나 끊겼을 때의 복구(같은 사진을 두 번 올리지 않는다), 새로고침 뒤 확인, 옮기기와 지우기를 본다.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const axeSource = require('axe-core').source;
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { pickMenu } = require('./ui-journey-helpers.cjs');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

async function main() {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a private EVENTOUCH_CAPTURE_ROOT');
  const out = prepareCaptureDir(path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'evidence-recovery'));
  process.env.TMPDIR = ensureRunTmpDir(out);
  const checks = [], errors = [];
  const flow = async (name, run) => { await run(); checks.push(name); console.log(`PASS: ${name}`); };
  let fixture, browser, page;
  try {
    fixture = await startAuditFixture();
    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'ko-KR', reducedMotion: 'reduce' });
    await context.addCookies([{ ...cookieForContext(fixture, 'manager'), url: fixture.baseUrl }]);
    page = await context.newPage();
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('dialog', (dialog) => dialog.accept());

    // 기록 요청의 답을 바꾼다: 서버는 이미 처리했다. faults = 앞으로 바꿀 답의 순서.
    let faults = [], uploads = 0;
    const ids = { 'evidence.photo.add': [], 'evidence.photo.move': [], 'evidence.photo.remove': [] };
    await page.route(/\/api\/events\/[^/]+\/files\?/, (route) => { if (route.request().method() === 'POST') uploads += 1; return route.continue(); });
    await page.route('**/api/events/*/commands', async (route) => {
      const body = route.request().method() === 'POST' ? route.request().postDataJSON() : null;
      if (!body || !Object.hasOwn(ids, body.command)) return route.continue();
      ids[body.command].push(body.commandId);
      const fault = faults.shift();
      if (!fault) return route.continue();
      const response = await route.fetch();
      assert.ok(response.ok(), 'the command is committed before its answer is spoiled');
      return fault === 'lost' ? route.abort('failed') : route.fulfill({ status: 200, contentType: 'application/json', body: '{"photo":{"id":"wrong"}}' });
    });
    const photos = async () => (await fixture.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [fixture.eventId])).rows[0].payload.evidencePhotos ?? [];
    const named = async (name) => (await photos()).filter((photo) => photo.image.name === name);
    const popup = page.locator('[data-step-dialog]');
    const press = (name) => popup.getByRole('button', { name, exact: true }).click();
    const done = (words) => page.locator('main').getByText(words, { exact: true }).waitFor();
    const open = async () => { await page.goto(`${fixture.baseUrl}/console/events/${fixture.eventId}/photos`, { waitUntil: 'networkidle' }); await page.locator('[data-photo-upload]').waitFor(); };
    const choose = async (section, files) => {
      await page.locator('[data-photo-upload]').click();
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), popup.locator(`[data-choice="${section}"]`).click()]);
      await chooser.setFiles(files.map((name) => ({ name, mimeType: 'image/png', buffer: png })));
      await popup.getByRole('heading', { name: new RegExp(`${files.length}장을 올릴까요\\?$`, 'u') }).waitFor();
    };
    const menu = async (id, item) => { await pickMenu(page.locator(`[data-photo="${id}"]`), item); };
    const look = async (name) => {
      for (const [width, height] of [[1280, 900], [390, 844]]) {
        await page.setViewportSize({ width, height });
        await page.screenshot({ path: path.join(out, `${name}-${width}.png`) });
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name}: no sideways scroll at ${width}`);
        await page.evaluate(axeSource);
        assert.deepEqual(await page.evaluate(async () => (await window.axe.run(document, { rules: { 'label-content-name-mismatch': { enabled: true } } })).violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => `${v.id}: ${v.nodes[0].html.slice(0, 160)}`)), [], `${name}: accessibility at ${width}`);
      }
      await page.setViewportSize({ width: 1280, height: 900 });
    };

    await open();
    await flow('빈 구역의 상자를 눌러도 바로 사진을 고르고, 그 구역에 올릴지 묻는다', async () => {
      await look('empty');
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: /^이 구역에는 아직 사진이 없습니다/u }).click()]);
      await chooser.setFiles([{ name: '현장-상자.png', mimeType: 'image/png', buffer: png }]);
      await popup.getByRole('heading', { name: '「공간 구성」에 1장을 올릴까요?' }).waitFor();
      await popup.getByRole('button', { name: '닫기', exact: true }).first().click();
      await press('그만두기');
      await popup.waitFor({ state: 'detached' });
      assert.deepEqual([uploads, (await photos()).length], [0, 0]);
    });

    await flow('구역을 누르면 바로 사진을 고르고, 고른 사진을 본 뒤에만 올라간다', async () => {
      await choose('SPACE', ['현장-하나.png', '현장-둘.png']);
      assert.equal(uploads, 0, 'choosing alone uploads nothing');
      await look('check');
      await press('올리기');
      await done('「공간 구성」에 사진 2장을 올렸습니다.');
      assert.equal(uploads, 2);
      assert.deepEqual((await photos()).map((photo) => [photo.section, photo.image.name]), [['SPACE', '현장-둘.png'], ['SPACE', '현장-하나.png']]);
      // The list is read again right after these words, so for a moment it can still say one photo.
      await page.locator('[data-section="SPACE"]').filter({ hasText: /공간 구성\s*2장/u }).waitFor();
      await look('saved');
    });

    await flow('깨진 답은 같은 번호로 다시 물어, 파일도 기록도 하나만 남는다', async () => {
      ids['evidence.photo.add'].length = 0; uploads = 0; faults = ['wrong'];
      await choose('STAGE', ['현장-깨진답.png']);
      await press('올리기');
      await done('「무대 연출」에 사진 1장을 올렸습니다.');
      assert.equal(ids['evidence.photo.add'].length, 2);
      assert.equal(new Set(ids['evidence.photo.add']).size, 1);
      assert.equal(uploads, 1);
      assert.equal((await named('현장-깨진답.png')).length, 1);
    });

    await flow('답이 끊기면 못 올린 사진만 보여 주고, 다시 올려도 하나만 남는다', async () => {
      ids['evidence.photo.add'].length = 0; uploads = 0; faults = ['lost', 'lost'];
      await choose('STAGE', ['현장-끊김.png', '현장-다음.png']);
      await press('올리기');
      await popup.getByRole('heading', { name: '1장을 올리지 못했습니다' }).waitFor();
      assert.match(await popup.innerText(), /1장은 올렸습니다[\s\S]*현장-끊김\.png[\s\S]*올라갔는지 확인하지 못했습니다/u);
      await look('failed');
      await press('다시 올리기');
      await done('「무대 연출」에 사진 2장을 올렸습니다.');
      assert.equal(uploads, 2, 'the file itself is not sent again');
      assert.equal(new Set(ids['evidence.photo.add']).size, 2, 'one number for each photo');
      assert.deepEqual([(await named('현장-끊김.png')).length, (await named('현장-다음.png')).length], [1, 1]);
    });

    await flow('확인하지 못한 채 새로고침하면 번호만 남아 있고, 서버에 물어 끝낸다', async () => {
      faults = ['lost', 'lost'];
      await choose('PROGRAM', ['현장-새로고침.png']);
      await press('올리기');
      await popup.getByRole('heading', { name: '1장을 올리지 못했습니다' }).waitFor();
      const kept = await page.evaluate(() => sessionStorage.getItem('eventouch.receipts.operator') || '');
      assert.ok(kept.includes('evidence.photo.add') && !kept.includes('현장-새로고침.png'), 'only the request number is kept');
      const sent = ids['evidence.photo.add'].length;
      await page.reload({ waitUntil: 'networkidle' });
      const box = page.getByRole('region', { name: '처리 결과 확인' });
      await box.getByRole('button', { name: '서버 처리 확인' }).click();
      await box.getByText('서버에 반영된 것을 확인했습니다. 화면의 최신 내용을 확인하세요.').waitFor();
      assert.equal(ids['evidence.photo.add'].length, sent, 'checking sends no new record');
      assert.equal((await named('현장-새로고침.png')).length, 1);
      await page.locator('[data-section="PROGRAM"]').filter({ hasText: '1장' }).waitFor();
    });

    const [{ id }] = await named('현장-하나.png');
    await flow('옮기기는 구역을 누르면 바로 되고, 되돌리면 새 일로 처리한다', async () => {
      await page.locator('[data-section="SPACE"]').click();
      faults = ['wrong'];
      await menu(id, '다른 구역으로 옮기기');
      assert.equal(await popup.locator('[data-choice]').count(), 7, 'the section it is in is not offered');
      await popup.locator('[data-choice="AWARDS"]').click();
      await done('사진을 「시상식」으로 옮겼습니다.');
      assert.equal((await photos()).find((photo) => photo.id === id).section, 'AWARDS');
      await page.locator(`[data-photo="${id}"]`).waitFor({ state: 'detached' });
      await page.locator('[data-section="AWARDS"]').click();
      await menu(id, '다른 구역으로 옮기기');
      await popup.locator('[data-choice="SPACE"]').click();
      await done('사진을 「공간 구성」으로 옮겼습니다.');
      assert.equal((await photos()).find((photo) => photo.id === id).section, 'SPACE');
      const [first, again, back] = ids['evidence.photo.move'];
      assert.equal(first, again);
      assert.notEqual(first, back);
    });

    await flow('크게 넘겨 보고, 물어본 뒤에만 지운다', async () => {
      await page.locator('[data-section="SPACE"]').click();
      await page.locator('[data-photo] button').first().click();
      await popup.getByText(/^2장 중 1번째/u).waitFor();
      await page.keyboard.press('ArrowRight');
      await popup.getByText(/^2장 중 2번째/u).waitFor();
      await look('large');
      await press('확인');
      await menu(id, '지우기');
      assert.ok((await photos()).some((photo) => photo.id === id));
      await press('지우기');
      await done('사진을 지웠습니다.');
      assert.ok(!(await photos()).some((photo) => photo.id === id));
    });

    assert.deepEqual(errors, []);
    fs.writeFileSync(path.join(out, 'verification.json'), JSON.stringify({ outcome: 'passed', isolated: true, checks }, null, 2), { mode: 0o600 });
    console.log(`Evidence recovery audit passed: ${checks.length} flows`);
  } catch (error) {
    if (page) await page.screenshot({ path: path.join(out, 'failure.png') }).catch(() => {});
    throw error;
  } finally {
    if (browser) await browser.close();
    if (fixture) await fixture.close();
  }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });

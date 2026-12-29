'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { commandName, openSettingsBasics } = require('./ui-journey-helpers.cjs');
let stage = 'setup';
async function main() {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a new private EVENTOUCH_CAPTURE_ROOT');
  const out = path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'operator-receipts');
  prepareCaptureDir(out);
  process.env.TMPDIR = ensureRunTmpDir(out);
  const fixture = await startAuditFixture();
  let browser;
  try {
    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await context.addCookies([{ ...cookieForContext(fixture, 'manager'), url: fixture.baseUrl }]);
    const page = await context.newPage();
    // 저장은 됐지만 응답을 두 번 연달아 놓친다(처음 것과 저절로 한 번 더 보낸 것).
    const writes = [];
    await page.route('**/api/events/*/commands', async route => {
      const body = route.request().postDataJSON();
      if (body?.command !== 'event.basics.save') return route.continue();
      writes.push(body.commandId);
      if (writes.length > 2) return route.continue();
      const response = await route.fetch(); assert.equal(response.status(), 200);
      return route.abort('failed');
    });
    await page.goto(`${fixture.baseUrl}/console/events/${fixture.eventId}/settings`, { waitUntil: 'networkidle' });
    const step = await openSettingsBasics(page, 'name');
    await step.getByLabel('행사 이름').fill('합성 결과 확인 행사');
    await step.getByRole('button', { name: '바꾸기', exact: true }).click();
    stage = 'lost response';
    await step.getByRole('alert').filter({ hasText: '응답을 확인하지 못했습니다' }).waitFor();
    assert.equal(await step.getByLabel('행사 이름').inputValue(), '합성 결과 확인 행사', 'the window keeps what was typed until the result is known');
    assert.deepEqual([writes.length, new Set(writes).size], [2, 1], 'the automatic resend is the same request');
    const raw = await page.evaluate(() => sessionStorage.getItem('eventouch.receipts.operator'));
    const pointers = JSON.parse(raw);
    assert.deepEqual(Object.keys(pointers[0]).sort(), ['command', 'commandId', 'eventId', 'organizationId', 'userId']);
    assert.equal(pointers[0].command, 'event.basics.save');
    assert.equal(raw.includes('합성 결과 확인 행사'), false);
    await page.screenshot({ path: path.join(out, 'operator-recovery-390.png'), fullPage: true });
    stage = 'reload';
    page.once('dialog', d => d.accept());
    await page.reload({ waitUntil: 'networkidle' });
    const panel = page.getByRole('region', { name: '처리 결과 확인' });
    await panel.getByRole('button', { name: '서버 처리 확인' }).waitFor();
    await panel.getByText(commandName('event.basics.save'), { exact: true }).waitFor();
    await page.locator('[data-row="basics"]').getByText('합성 결과 확인 행사', { exact: false }).waitFor();
    await panel.getByRole('button', { name: '서버 처리 확인' }).click();
    const status = panel.getByRole('status').filter({ hasText: '서버에 행사 정보 저장 기록이 있습니다' });
    await status.waitFor();
    await status.getByText('원래 화면에서 같은 요청을 다시 확인하거나', { exact: false }).waitFor();
    assert.equal(await status.getByRole('link', { name: '티켓 확인 필요 명단 보기' }).getAttribute('href'), `/console/events/${encodeURIComponent(fixture.eventId)}/participants?ticket=review`);
    assert.equal(writes.length, 2, 'checking a receipt never submits another write');
    assert.ok((await page.evaluate(() => sessionStorage.getItem('eventouch.receipts.operator'))).includes('event.basics.save'), 'status only cannot release the reviewed request');
    await panel.getByRole('button', { name: '목록에서 지우기' }).click();
    await page.getByRole('alertdialog', { name: '확인할 목록에서 지울까요?' }).getByRole('button', { name: '지우기', exact: true }).click();
    assert.equal(await page.evaluate(() => sessionStorage.getItem('eventouch.receipts.operator')), null);
    const row = (await fixture.harness.database.query('SELECT payload FROM events WHERE id=$1', [fixture.eventId])).rows[0];
    assert.equal(row.payload.name, '합성 결과 확인 행사');
    await context.close();
    process.stdout.write('Operator receipt recovery: response loss, reload, scoped status GET and no resend passed\n');
  } finally {
    if (browser) await browser.close();
    await fixture.close();
  }
}
main().catch(error => {
  const message = String(error && error.message || 'Unknown failure').split('\n')[0].replace(/https?:\/\/[^\s]+/g, '[url redacted]');
  console.error(`Stage ${stage}: ${message}`);
  process.exitCode = 1;
});

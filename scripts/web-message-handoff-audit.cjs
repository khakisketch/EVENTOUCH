'use strict';
// Roster -> message compose handoff, as an ordinary operator does it: tick two synthetic roster rows, open 메시지 작성, check the
// chosen people arrive (count and notice), that moving around sends nothing, that changing the selection ends the notice, then
// record one mock-only (모의) message. Isolated synthetic fixture only; a real delivery is never permitted.
for (const key of Object.keys(process.env)) {
  if (/^(?:SOLAPI_|MESSAGING_|ADMIN_)/.test(key) || /^EVENTOUCH_(?:MESSAGE_|PUBLIC_URL|DEV_)/.test(key)) delete process.env[key];
}
process.env.EVENTOUCH_SMS_MOCK = '1';
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { messageStep, openMessageMore, openRecipientList, confirmMessageSend } = require('./ui-journey-helpers.cjs');

async function main() {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a private EVENTOUCH_CAPTURE_ROOT');
  const out = prepareCaptureDir(path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'message-handoff'));
  process.env.TMPDIR = ensureRunTmpDir(out);
  const f = await startAuditFixture();
  let browser, page;
  let phase = 'setup';
  try {
    const command = async (name, payload) => {
      const response = await f.helpers.requestJson(f.harness.baseUrl, `/api/events/${f.eventId}/commands`, {
        method: 'POST', cookie: f.manager.cookie, body: { commandId: crypto.randomUUID(), command: name, payload },
      });
      assert.ok(response.status >= 200 && response.status < 300, `${name}: ${response.status}`);
      return response.json;
    };
    const messages = async () => (await f.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0].payload.messages;
    await command('participant.import', { rows: [
      { name: '합성 수신자 가', phone: '01011110001', company: '합성 업체 1' },
      { name: '합성 수신자 나', phone: '01011110002', company: '합성 업체 2' },
    ] });
    const payload = (await f.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0].payload;
    const mine = payload.participants.filter(p => p.name.startsWith('합성 수신자 '));
    assert.equal(mine.length, 2, 'two synthetic recipients seeded');
    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ko-KR', timezoneId: 'Asia/Seoul', reducedMotion: 'reduce' });
    await context.addCookies([{ ...cookieForContext(f, 'manager'), url: f.baseUrl }]);
    page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const base = `${f.baseUrl}/console/events/${f.eventId}`;
    const box = name => page.getByRole('checkbox', { name: `${name} 선택`, exact: true });

    phase = 'roster selection';
    await page.goto(`${base}/participants`);
    await box('합성 수신자 가').waitFor();
    await box('합성 수신자 가').check();
    await box('합성 수신자 나').check();
    assert.match(await page.locator('#roster-selection-count').textContent(), /선택 2명/);
    const before = (await messages()).length;

    phase = 'handoff';
    await page.locator('#roster-send-message').click();
    await page.locator('[data-mode="compose"]').waitFor();
    await page.locator('#recipient-summary').filter({ hasText: '선택 2명' }).waitFor({ timeout: 15000 });
    assert.match(await page.locator('#handoff-notice').textContent(), /2명을 인계받았습니다/);
    assert.deepEqual(await page.evaluate(() => new URL(location.href).searchParams.has('to')), false, 'the consumed ?to= leaves the address');
    assert.equal((await messages()).length, before, 'arriving on the compose screen sends nothing');
    await page.screenshot({ path: path.join(out, 'compose-handoff-1440.png'), fullPage: true });

    phase = 'selection change ends the notice';
    await openRecipientList(page);
    const rows = page.locator('ul[aria-label="참가자 선택"] input[type="checkbox"]');
    assert.equal(await rows.count(), 2, 'the handed-over list shows exactly the two chosen people');
    const name = await rows.first().evaluate(e => e.closest('label')?.querySelector('span')?.textContent?.trim());
    await rows.first().click(); // the row leaves the selected-only list at once, so no state re-check
    await page.locator('#recipient-summary').filter({ hasText: '선택 1명' }).waitFor();
    await page.locator('#handoff-notice').waitFor({ state: 'detached', timeout: 5000 });
    await page.locator('#recipient-selected-only').uncheck();
    await page.locator('#recipient-status-filter').selectOption('ALL');
    await page.locator('#recipient-search').fill(name);
    await rows.first().check();
    await page.locator('#recipient-search').clear();
    await page.locator('#recipient-summary').filter({ hasText: '선택 2명' }).waitFor();
    assert.equal(await page.locator('#handoff-notice').count(), 0, 'restoring the same two does not bring the old notice back');

    phase = 'mock-only record';
    await messageStep(page, 2);
    await openMessageMore(page);
    await page.locator('#campaign-title').fill('합성 안내 제목');
    await page.locator('#campaign-body').fill('합성 안내 본문입니다. 실제 발송이 아닙니다.');
    await messageStep(page, 3);
    await page.getByLabel('실제 전송 없이 모의 기록', { exact: false }).check();
    await page.locator('#campaign-submit').click();
    assert.equal((await messages()).length, before, 'the review dialog sends nothing by itself');
    await confirmMessageSend(page, '모의 기록 남기기');
    await page.getByText('모의 발송을 기록했습니다', { exact: false }).first().waitFor();
    const after = await messages();
    assert.equal(after.length, before + 1);
    const recorded = after.at(-1);
    assert.equal(recorded.simulate, true);
    assert.deepEqual([...recorded.recipientIds].sort(), mine.map(p => p.id).sort());
    await page.screenshot({ path: path.join(out, 'compose-mock-done-1440.png'), fullPage: true });

    phase = 'phone width';
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${base}/messages/compose`);
    await page.locator('[data-mode="compose"]').waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
    await page.screenshot({ path: path.join(out, 'compose-390.png'), fullPage: true });
    assert.deepEqual(errors, []);
    await context.close();
    console.log('Synthetic roster handoff, selection change and mock-only record passed');
  } catch (error) {
    if (page) await page.screenshot({ path: path.join(out, 'failure.png'), fullPage: true }).catch(() => {});
    console.error(`Failed phase: ${phase}`);
    throw error;
  } finally {
    await browser?.close();
    await f.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });

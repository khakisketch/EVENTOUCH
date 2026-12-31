'use strict';
// Real isolated API/Postgres; responses are faulted only after real commits.
// 경품 지급: 응답을 놓쳐도 두 번 건네지 않는다. 창은 결과를 알 때까지 남고, 같은 요청(같은 번호)만 다시 나간다.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const axeSource = require('axe-core').source;
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { atStep, commandName, pickMenu, settleAnimations } = require('./ui-journey-helpers.cjs');
let stage = 'setup';
async function main() {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a private EVENTOUCH_CAPTURE_ROOT');
  const out = path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'reward-recovery');
  prepareCaptureDir(out); process.env.TMPDIR = ensureRunTmpDir(out);
  const fixture = await startAuditFixture();
  let browser, page;
  try {
    const database = fixture.harness.database;
    const readWorkspace = async () => (await database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [fixture.eventId])).rows[0].payload;
    const statusOf = async (n) => (await readWorkspace()).rewards.find(item => item.id === `audit-reward-${n}`).status;
    const workspace = await readWorkspace();
    const person = workspace.participants[0];
    for (let n = 1; n <= 5; n += 1) workspace.rewards.push({
      id: `audit-reward-${n}`, participantId: person.id, name: `합성 경품 ${n}`, method: 'ONSITE', status: 'READY', at: '2026-10-01T00:00:00Z',
    });
    await database.query('UPDATE event_workspaces SET payload=$2::jsonb WHERE event_id=$1', [fixture.eventId, JSON.stringify(workspace)]);
    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ko-KR', reducedMotion: 'reduce' });
    await context.addCookies([{ ...cookieForContext(fixture, 'manager'), url: fixture.baseUrl }]);
    page = await context.newPage();
    const errors = [], attempts = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('dialog', dialog => dialog.accept());
    // 차례로 쓰는 고장: lost = 저장된 뒤 응답을 놓침, denied = 403, wrong = 다른 경품의 답, busy = 429, pass = 그대로.
    let faults = [];
    await page.route('**/api/events/*/commands', async route => {
      let body; try { body = route.request().postDataJSON(); } catch { return route.continue(); }
      if (!['reward.fulfill', 'reward.cancel'].includes(body.command)) return route.continue();
      attempts.push({ command: body.command, commandId: body.commandId, id: body.payload.id });
      const fault = faults.shift() ?? 'pass';
      if (fault === 'denied') return route.fulfill({ status: 403, contentType: 'application/json', body: '{"error":"권한을 확인해 주세요."}' });
      if (fault === 'busy') return route.fulfill({ status: 429, contentType: 'application/json', body: '{}' });
      if (fault === 'pass') return route.continue();
      const response = await route.fetch(); assert.equal(response.status(), 200);
      return fault === 'lost' ? route.abort('failed')
        : route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ reward: { id: 'another-reward', status: 'RECEIVED' } }) });
    });
    let reads = 'pass';
    await page.route('**/api/events/*/bootstrap*', route => (reads === 'pass' ? route.continue() : route.fulfill({ status: 503, contentType: 'application/json', body: '{}' })));

    await page.goto(`${fixture.baseUrl}/console/events/${fixture.eventId}/rewards`, { waitUntil: 'networkidle' });
    const row = (n) => page.locator(`[data-reward="audit-reward-${n}"]`);
    const receive = async (n) => { await row(n).locator('[data-reward-press="receive"]').click(); return atStep(page, 'ask'); };
    const yes = (step, name = '수령 처리') => step.getByRole('button', { name, exact: true }).click();
    const problem = (step, pattern) => step.getByRole('alert').filter({ hasText: pattern }).waitFor();
    const sentFor = (n) => attempts.filter(item => item.id === `audit-reward-${n}`);
    const shown = (n, state) => page.locator(`[data-reward="audit-reward-${n}"][data-state="${state}"]`).waitFor();

    stage = 'lost fulfill, then a refused resend';
    faults = ['lost', 'denied'];
    let step = await receive(1);
    assert.match(await step.innerText(), /합성 경품 1/, 'the question names the prize');
    assert.equal(attempts.length, 0, 'opening the question sends nothing');
    await yes(step);
    await problem(step, /처리됐는지 확인하지 못했습니다/);
    assert.equal(await statusOf(1), 'RECEIVED');
    assert.deepEqual([sentFor(1).length, new Set(sentFor(1).map(item => item.commandId)).size], [2, 1], 'the automatic resend is the same request');
    await page.evaluate(axeSource);
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: width === 1280 ? 900 : 844 });
      await settleAnimations(page);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, `no horizontal overflow at ${width}`);
      for (const button of await step.getByRole('button').all()) {
        const box = await button.boundingBox();
        assert.ok(box && box.height >= 44 && box.width >= 44, `recovery target >=44px at ${width}`);
      }
      assert.deepEqual(await page.evaluate(async () => (await window.axe.run()).violations.filter(v => ['serious', 'critical'].includes(v.impact)).map(v => v.id)), []);
      await page.screenshot({ path: path.join(out, `reward-lost-${width}.png`) });
    }
    await page.setViewportSize({ width: 390, height: 844 });
    // 다시 눌러도 새로 읽은 목록에 이미 「수령 완료」라 더 보내지 않는다.
    await yes(step);
    await step.waitFor({ state: 'detached' });
    await shown(1, 'received');
    assert.equal(sentFor(1).length, 2, 'pressing again after the prize was handed over sends nothing more');
    await page.waitForFunction(() => !JSON.parse(sessionStorage.getItem('eventouch.receipts.operator') || '[]').length);
    assert.equal(await page.getByRole('region', { name: '처리 결과 확인' }).count(), 0, 'a result the list has confirmed is not left to be checked');

    stage = 'an answer about another prize is not this answer';
    faults = ['wrong'];
    step = await receive(2);
    await yes(step);
    await step.waitFor({ state: 'detached' });
    await shown(2, 'received');
    assert.deepEqual([sentFor(2).length, new Set(sentFor(2).map(item => item.commandId)).size], [2, 1], 'the mismatched answer is checked again with the same request');
    assert.equal(await statusOf(2), 'RECEIVED');

    stage = 'nothing is sent while the list cannot be read';
    step = await receive(3);
    reads = 'fail';
    await yes(step);
    await problem(step, /불러오지 못했습니다/);
    assert.equal(sentFor(3).length, 0);
    assert.equal(await statusOf(3), 'READY');
    reads = 'pass';
    await yes(step);
    await step.waitFor({ state: 'detached' });
    await shown(3, 'received');
    assert.equal(sentFor(3).length, 1);

    stage = 'lost cancellation and reload';
    faults = ['lost', 'lost'];
    await pickMenu(row(4), '경품 취소');
    step = await atStep(page, 'ask');
    await yes(step, '경품 취소');
    await problem(step, /응답을 확인하지 못했습니다/);
    await page.waitForFunction(() => JSON.parse(sessionStorage.getItem('eventouch.receipts.operator') || '[]').some(item => item.command === 'reward.cancel'));
    const pointer = await page.evaluate(() => sessionStorage.getItem('eventouch.receipts.operator') || '');
    assert.equal(pointer.includes(person.name), false); assert.equal(pointer.includes('합성 경품 4'), false);
    const countBeforeReload = attempts.length;
    await page.reload({ waitUntil: 'networkidle' });
    const common = page.getByRole('region', { name: '처리 결과 확인' });
    await common.getByText(commandName('reward.cancel'), { exact: true }).waitFor();
    await shown(4, 'cancelled');
    await common.getByRole('button', { name: '서버 처리 확인', exact: true }).click();
    await common.getByText(/서버에 반영된 것을 확인했습니다/).waitFor();
    assert.equal(attempts.length, countBeforeReload, 'reload and the status check never resend');
    assert.equal(await statusOf(4), 'CANCELLED');

    stage = 'rate limit and same-id retry';
    faults = ['busy'];
    step = await receive(5);
    await yes(step);
    await step.waitFor({ state: 'detached' });
    await shown(5, 'received');
    assert.deepEqual([sentFor(5).length, new Set(sentFor(5).map(item => item.commandId)).size], [2, 1]);
    assert.equal(await statusOf(5), 'RECEIVED');

    stage = 'closing without knowing leaves a way to check';
    const again = (await readWorkspace());
    again.rewards.push({ id: 'audit-reward-6', participantId: person.id, name: '합성 경품 6', method: 'ONSITE', status: 'READY', at: '2026-10-01T00:00:00Z' });
    await database.query('UPDATE event_workspaces SET payload=$2::jsonb, revision=revision+1 WHERE event_id=$1', [fixture.eventId, JSON.stringify(again)]);
    await page.reload({ waitUntil: 'networkidle' });
    faults = ['lost', 'lost'];
    step = await receive(6);
    await yes(step);
    await problem(step, /응답을 확인하지 못했습니다/);
    // 모르는 채 닫으려 하면 한 번 묻는다. 그래도 닫으면 확인할 길이 화면에 남는다.
    await step.getByRole('button', { name: '닫기', exact: true }).first().click();
    const unsure = page.locator('[data-step-dialog]').filter({ hasText: '확인하지 않고 닫을까요?' });
    assert.match(await unsure.innerText(), /이미 저장됐을 수 있습니다/, 'closing without knowing does not claim that nothing happened');
    await unsure.getByRole('button', { name: '닫기', exact: true }).last().click();
    await page.locator('[data-step-dialog]').waitFor({ state: 'detached' });
    await page.getByRole('region', { name: '처리 결과 확인' }).getByText(commandName('reward.fulfill'), { exact: true }).waitFor();
    await shown(6, 'received');
    assert.equal(await row(6).locator('[data-reward-press="receive"]').count(), 0, 'the list says it was handed over, so it cannot be handed over again');
    assert.deepEqual(errors, []);
    fs.writeFileSync(path.join(out, 'verification.json'), JSON.stringify({ outcome: 'passed', realDatabase: true, lostAndMalformed: true, sameIdRetry: true, scopedStatus: true, unreadableListSendsNothing: true }, null, 2), { mode: 0o600 });
    console.log('Reward desk: loss, rejected retry, scoped status and unreadable list passed');
  } catch (error) {
    if (page) await page.screenshot({ path: path.join(out, 'failure.png'), fullPage: true }).catch(() => {});
    throw error;
  } finally {
    if (browser) await browser.close();
    await fixture.close();
  }
}
main().catch(error => { console.error(`Failed phase: ${stage}`, error); process.exitCode = 1; });

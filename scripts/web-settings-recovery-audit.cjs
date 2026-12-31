'use strict';
// Isolated synthetic event. Response faults occur after the real commit.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const axeSource = require('axe-core').source;
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { openSettingsBasics, openSettingsFeatures, openStageFold } = require('./ui-journey-helpers.cjs');
const before = process.argv.includes('--before');
let phase = 'setup';
async function main() {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a private EVENTOUCH_CAPTURE_ROOT');
  const out = path.join(process.env.EVENTOUCH_CAPTURE_ROOT, before ? 'settings-recovery-before' : 'settings-recovery');
  prepareCaptureDir(out);
  process.env.TMPDIR = ensureRunTmpDir(out);
  const fixture = await startAuditFixture();
  let browser, page;
  try {
    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, timezoneId: 'Asia/Seoul' });
    await context.addCookies([{ ...cookieForContext(fixture, 'manager'), url: fixture.baseUrl }]);
    page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('dialog', (dialog) => dialog.accept());
    const requests = new Map();
    let publishRequests = 0;
    await page.route('**/api/events/*/commands', async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      const body = route.request().postDataJSON();
      if (body.command === 'form.publish') publishRequests += 1;
      let key = '';
      if (body.command === 'event.basics.save' && body.payload.name.startsWith('합성 설정 복구')) key = body.payload.name;
      if (body.command === 'event.features') key = 'features';
      if (body.command === 'form.publish' && body.payload.consentText === '합성 동의 초안') key = 'publish';
      if (body.command === 'event.stage' && body.payload.stage === 'ENDED') key = 'stage';
      if (!key) return route.continue();
      const rows = requests.get(key) || [];
      rows.push(body); requests.set(key, rows);
      if (rows.length === 1) {
        const response = await route.fetch();
        assert.ok(response.status() >= 200 && response.status() < 300, `${key} committed before response fault`);
        if (key.endsWith('부분 응답')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ event: { id: fixture.eventId } }) });
        if (key === 'features') return route.fulfill({ status: 200, contentType: 'application/json', body: '{"features":["other"]}' });
        return route.abort('failed');
      }
      if (rows.length === 2 && (key.endsWith('원래 요청') || key === 'stage')) return route.fulfill({ status: 403, contentType: 'application/json', body: '{"error":"접근을 확인하세요"}' });
      return route.continue();
    });
    const event = async () => (await fixture.harness.database.query('SELECT payload FROM events WHERE id=$1', [fixture.eventId])).rows[0].payload;
    const workspace = async () => (await fixture.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [fixture.eventId])).rows[0].payload;
    const tab = async (name) => {
      // No tab strip: sections are always visible, basics editing opens a drawer.
      if (name === '기본 정보') {
        await openSettingsBasics(page);
        return;
      }
      // V3.3 (2026-12-02): 참가 접수 moved to 참가자 › 참가 접수 (동의 안내는 행사 페이지 › 신청 양식).
      // 2026-12-14 (AF6): 진행 단계 is no longer a settings zone — its transition runs on the overview card (see the stage phase below).
      const id = { '사용 기능': 'settings-features' }[name];
      if (!id) throw new Error(`settings: unknown zone ${name}`);
      if (id === 'settings-features') await openSettingsFeatures(page);
      await page.locator(`#${id}`).scrollIntoViewIfNeeded();
    };
    async function checkBasicsLock(expected) {
      await openSettingsBasics(page);
      const drawer = page.getByRole('dialog', { name: '기본 정보', exact: true });
      assert.equal(await drawer.locator('#set-name').isDisabled(), expected);
      await drawer.getByRole('button', { name: '닫기', exact: true }).click();
      await drawer.waitFor({ state: 'hidden' });
    }
    const panel = page.getByRole('region', { name: '행사 설정 처리 확인 필요' });
    const original = '합성 설정 복구 원래 요청';
    await page.goto(`${fixture.baseUrl}/console/events/${fixture.eventId}/settings`, { waitUntil: 'networkidle' });
    phase = 'lost event update';
    await tab('기본 정보');
    await page.locator('#set-name').fill(original);
    await page.getByRole('button', { name: '기본 정보 저장', exact: true }).click();
    if (before) {
      await page.getByText(/같은 요청으로 다시 시도하세요/).first().waitFor();
      await page.setViewportSize({ width: 390, height: 844 });
      await page.screenshot({ path: path.join(out, 'before-unconfirmed-390.png'), fullPage: true });
      assert.equal(await page.locator('#set-name').isDisabled(), false);
      console.log('Settings before capture: the prior request is not locked');
      return;
    }
    await panel.waitFor();
    await panel.getByText(/기본 정보 저장 요청이 반영됐을 수 있습니다/).waitFor();
    await page.waitForFunction(() => document.activeElement?.id === 'settings-recovery-heading');
    await checkBasicsLock(true);
    const denied = page.waitForResponse((item) => item.status() === 403 && item.url().includes('/commands'));
    await panel.getByRole('button', { name: '같은 요청 다시 시도' }).click();
    await denied;
    await page.waitForFunction(() => [...document.querySelectorAll('button')].some((button) => button.textContent?.trim() === '같은 요청 다시 시도' && !button.disabled));
    await checkBasicsLock(true);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: path.join(out, 'unconfirmed-390.png'), fullPage: true });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
    await page.evaluate(axeSource);
    assert.deepEqual(await page.evaluate(async () => (await window.axe.run()).violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => v.id)), []);
    await panel.getByRole('button', { name: '같은 요청 다시 시도' }).click();
    await panel.waitFor({ state: 'hidden' });
    assert.equal(new Set(requests.get(original).map((item) => item.commandId)).size, 1);
    assert.equal(new Set(requests.get(original).map((item) => JSON.stringify(item.payload))).size, 1);
    assert.equal((await event()).name, original);

    phase = 'partial update and status-only read';
    await page.setViewportSize({ width: 1280, height: 900 });
    await tab('기본 정보');
    const partial = '합성 설정 복구 부분 응답';
    await page.locator('#set-name').fill(partial);
    await page.getByRole('button', { name: '기본 정보 저장', exact: true }).click();
    await panel.waitFor();
    const partialWrites = requests.get(partial).length;
    await panel.getByRole('button', { name: '서버 처리 확인' }).click();
    await panel.getByText(/저장 내용과 티켓 영향을 확인하려면 같은 요청/).waitFor();
    assert.equal(requests.get(partial).length, partialWrites);
    await panel.getByRole('button', { name: '같은 요청 다시 시도' }).click();
    await panel.waitFor({ state: 'hidden' });
    assert.equal(new Set(requests.get(partial).map((item) => item.commandId)).size, 1);
    assert.equal((await event()).name, partial);

    phase = 'features response must match the selected flags';
    await tab('사용 기능');
    const checkbox = page.getByRole('checkbox', { name: 'Q&A', exact: true });
    const next = !(await checkbox.isChecked());
    // The row's label covers the whole row (one big tap target): an operator clicks the label.
    if (next !== await checkbox.isChecked()) await page.locator('label[for="feature-qa"]').click();
    await page.getByRole('button', { name: '운영 기능 저장', exact: true }).click();
    await panel.waitFor();
    assert.equal(await checkbox.isDisabled(), true);
    await panel.getByRole('button', { name: '서버 처리 확인' }).click();
    await panel.waitFor({ state: 'hidden' });
    assert.equal((await event()).features.includes('qa'), next);
    assert.equal(requests.get('features').length, 1);

    phase = 'publish retains the original consent (행사 페이지 › 신청 양식)';
    await page.goto(`${fixture.baseUrl}/console/events/${fixture.eventId}/form`, { waitUntil: 'networkidle' });
    await page.locator('#form-consent').fill('합성 동의 초안');
    const formPanel = page.getByRole('region', { name: '신청 항목 처리 확인 필요' });
    const publishName = /^(양식 게시|양식 게시·접수 열기|양식 다시 게시|변경 게시)$/;
    await page.getByRole('button', { name: publishName }).click();
    await page.locator('[role="alertdialog"], [role="group"][aria-label="실행 확인"]').getByRole('button', { name: publishName }).click();
    await formPanel.waitFor();
    await formPanel.getByRole('button', { name: '서버 처리 확인' }).click();
    await formPanel.waitFor({ state: 'hidden' });
    assert.equal((await workspace()).consentText, '합성 동의 초안');
    assert.equal((await workspace()).registrationOpen, true);
    assert.equal(requests.get('publish').length, 1);
    await page.locator('#form-consent').fill('');
    const publishCount = publishRequests;
    await page.getByRole('button', { name: publishName }).click();
    await page.locator('[role="alertdialog"], [role="group"][aria-label="실행 확인"]').getByRole('button', { name: publishName }).click();
    await page.getByText('빈 동의 안내는 저장되지 않습니다. 기존 안내를 유지하거나 내용을 입력하세요.').first().waitFor();
    assert.equal(await page.getByText('빈 동의 안내는 저장되지 않습니다. 기존 안내를 유지하거나 내용을 입력하세요.').count(), 1);
    assert.equal(publishRequests, publishCount, 'an empty editor never silently reuses stored consent');
    assert.equal(await page.locator('#form-consent').inputValue(), '');
    assert.equal(await page.locator('#form-consent').getAttribute('aria-describedby'), 'form-consent-error');
    await page.waitForFunction(() => document.activeElement?.id === 'form-consent');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: path.join(out, 'consent-error-390.png'), fullPage: true });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
    await page.evaluate(axeSource);
    assert.deepEqual(await page.evaluate(async () => (await window.axe.run()).violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => v.id)), []);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.getByRole('button', { name: '기존 안내 되돌리기' }).click();
    assert.equal(await page.locator('#form-consent').inputValue(), '합성 동의 초안');
    assert.equal(publishRequests, publishCount, 'restoring the draft does not publish it');

    phase = 'intake close and policy recover on 참가 접수';
    await page.goto(`${fixture.baseUrl}/console/events/${fixture.eventId}/participants/registration`, { waitUntil: 'networkidle' });
    const intakePanel = page.getByRole('region', { name: '참가 접수 처리 확인 필요' });
    await page.getByRole('button', { name: '설정 변경', exact: true }).click(); // 접수 설정 변경 drawer holds the capacity field
    await page.locator('#registration-capacity').fill('77');
    await page.getByRole('button', { name: '접수 정책 저장', exact: true }).click();
    await page.waitForResponse((item) => item.url().includes('/commands') && item.request().postDataJSON()?.command === 'event.basics.save');
    await page.getByText('접수 정책을 저장했습니다.', { exact: false }).first().waitFor();
    assert.equal((await event()).capacity, 77);
    assert.equal((await event()).name, '합성 설정 복구 부분 응답', 'the policy save keeps every other value');
    await page.getByRole('button', { name: '접수 닫기', exact: true }).click();
    await page.locator('[role="alertdialog"], [role="group"][aria-label="실행 확인"]').getByRole('button', { name: '접수 닫기', exact: true }).click();
    await page.getByText('접수를 닫았습니다.', { exact: false }).first().waitFor();
    assert.equal((await workspace()).registrationOpen, false);
    assert.equal(await intakePanel.count(), 0);

    phase = 'reload leaves only a scoped pointer';
    await page.goto(`${fixture.baseUrl}/console/events/${fixture.eventId}/settings`, { waitUntil: 'networkidle' });
    await tab('기본 정보');
    const reloaded = '합성 설정 복구 새로고침';
    await page.locator('#set-name').fill(reloaded);
    await page.getByRole('button', { name: '기본 정보 저장', exact: true }).click();
    await panel.waitFor();
    const stored = await page.evaluate(() => sessionStorage.getItem('eventouch.receipts.operator') || '');
    assert.ok(stored.includes('event.basics.save') && !stored.includes(reloaded));
    await page.reload({ waitUntil: 'networkidle' });
    const shared = page.getByRole('region', { name: '처리 결과 확인' });
    await shared.waitFor();
    await checkBasicsLock(true);
    const beforeCheck = requests.get(reloaded).length;
    await shared.getByRole('button', { name: '서버 처리 확인' }).click();
    await shared.getByText(/원래 화면에서 같은 요청을 다시 확인/).waitFor();
    await checkBasicsLock(true);
    await shared.getByRole('button', { name: '목록에서 지우기' }).click();
    const dismiss = page.getByRole('alertdialog', { name: '확인할 목록에서 지울까요?' });
    await dismiss.getByRole('button', { name: '지우기', exact: true }).click();
    await dismiss.waitFor({ state: 'hidden' });
    await shared.getByRole('status').filter({ hasText: /목록에서 지웠습니다/ }).waitFor();
    assert.equal(await shared.getByRole('button', { name: '서버 처리 확인' }).count(), 0);
    assert.equal(await page.evaluate(() => sessionStorage.getItem('eventouch.receipts.operator')), null);
    await checkBasicsLock(false);
    assert.equal(requests.get(reloaded).length, beforeCheck);
    assert.equal((await event()).name, reloaded);

    phase = 'stage loss followed by denial';
    // The stage move lives on the overview's 진행 단계 card. The card keeps a lost response in its own 「단계 전환 처리 확인」 group
    // only until the overview re-reads the (already committed) stage; the card is then re-drawn for the new stage (key=currentStage)
    // and the receipt stays in the page-level 「처리 결과 확인」 list, whose 서버 처리 확인 never re-sends. So the denial-after-retry
    // half is no longer reachable on this screen (the other phases above still cover a 403 on the same-id retry); what is asserted here
    // is that the lost response is neither forgotten nor written twice.
    await page.goto(`${fixture.baseUrl}/console/events/${fixture.eventId}`, { waitUntil: 'networkidle' });
    const stageCard = await openStageFold(page);
    await stageCard.getByRole('button', { name: '「종료」로 바꾸기', exact: true }).click();
    await page.getByRole('alertdialog', { name: /단계로 전환할까요\?$/ }).getByRole('button', { name: /^전환 · / }).click();
    const stageShared = page.getByRole('region', { name: '처리 결과 확인' });
    await stageShared.getByText(/행사 단계 전환/).waitFor();
    await stageShared.getByRole('button', { name: '서버 처리 확인' }).click();
    await stageShared.getByText(/행사 단계 전환/).waitFor({ state: 'hidden' });
    assert.equal((await event()).stage, 'ENDED');
    assert.equal(requests.get('stage').length, 1, 'the lost stage move is checked on the server, never re-sent');
    assert.equal(new Set(requests.get('stage').map((item) => item.commandId)).size, 1);
    assert.equal(new Set(requests.get('stage').map((item) => JSON.stringify(item.payload))).size, 1);
    assert.deepEqual(errors, []);
    fs.writeFileSync(path.join(out, 'verification.json'), JSON.stringify({ outcome: 'passed', isolated: true, sameIdAndPayload: true, after403: true, statusOnly: true, otherDraftPreserved: true, noContentPersisted: true }, null, 2), { mode: 0o600 });
    console.log('Settings: exact update, features, publish and stage outcomes recover without a duplicate write');
  } catch (error) {
    if (page) await page.screenshot({ path: path.join(out, 'failure.png'), fullPage: true }).catch(() => {});
    throw error;
  } finally {
    if (browser) await browser.close();
    await fixture.close();
  }
}
main().catch((error) => { console.error(`Failed phase: ${phase}`, error); process.exitCode = 1; });

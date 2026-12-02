'use strict';

// Two operators, isolated PostgreSQL, real browser and real command receipts.
// Network interception is restricted to testing failed/incomplete reads.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { openSettingsBasics, closeSettingsBasics, openSettingsFeatures } = require('./ui-journey-helpers.cjs');
const axeSource = require('axe-core').source;

(async () => {
  const output = prepareCaptureDir(process.env.EVENTOUCH_CAPTURE_ROOT);
  process.env.TMPDIR = ensureRunTmpDir(output);
  const fixture = await startAuditFixture();
  let browser;
  let phase = 'setup';
  try {
    const endpoint = `/api/events/${fixture.eventId}`;
    const request = (url, options = {}) => fixture.helpers.requestJson(fixture.harness.baseUrl, url, { cookie: fixture.manager.cookie, ...options });
    const bootstrap = async () => {
      const result = await request(`${endpoint}/bootstrap`);
      assert.equal(result.status, 200);
      return result.json.state;
    };
    const command = async (name, payload) => request(`${endpoint}/commands`, {
      method: 'POST', body: { commandId: crypto.randomUUID(), command: name, payload },
    });
    const workspace = async () => (await bootstrap()).workspaces[fixture.eventId];
    const event = async () => (await bootstrap()).events.find((item) => item.id === fixture.eventId);
    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'ko-KR' });
    await context.addCookies([{ ...cookieForContext(fixture, 'manager'), url: fixture.baseUrl }]);
    const page = await context.newPage();
    // Reopened 2026-11-20: 접수가 열려 있고 작성 중인 변경이 있으면 게시 버튼은 '변경 게시', 그 밖에는 '양식 게시·접수 열기'로 불린다. 기획 단계(새 행사)에서는 접수가 열리지 않으므로 '양식 게시'로, 접수가 열린 뒤 변경이 없으면 '양식 다시 게시'로 불린다.
    const publishButton = () => page.getByRole('button', { name: /^(양식 게시|양식 게시·접수 열기|양식 다시 게시|변경 게시)$/ });
    const posts = [];
    page.on('request', (req) => {
      if (req.url().endsWith('/commands') && req.method() === 'POST') posts.push(req.postDataJSON());
    });
    let tamper = '';
    let releaseDelayed;
    await page.route('**/bootstrap', async (route) => {
      const mode = tamper;
      tamper = '';
      if (mode === 'delayed') await new Promise((resolve) => { releaseDelayed = resolve; });
      if (mode === 'failure') return route.fulfill({ status: 503, json: { error: 'synthetic' } });
      if (mode === 'partial-intake' || mode === 'partial-basics') {
        const response = await route.fetch();
        const data = await response.json();
        if (mode === 'partial-intake') delete data.state.workspaces[fixture.eventId].consentVersion;
        else delete data.state.events.find((item) => item.id === fixture.eventId).date;
        return route.fulfill({ response, json: data });
      }
      return route.continue();
    });
    let commandFault = '';
    await page.route('**/commands', async (route) => {
      const mode = commandFault;
      commandFault = '';
      if (mode === 'abort') return route.abort('failed');
      if (mode === 'deny') return route.fulfill({ status: 403, json: { error: '합성 권한 오류' } });
      if (mode === 'generic-conflict') return route.fulfill({ status: 409, json: { error: '합성 일반 충돌' } });
      if (mode === 'commit-loss') {
        const response = await route.fetch();
        assert.equal(response.status(), 200);
        return route.abort('failed');
      }
      return route.continue();
    });
    async function inspectLayout(label) {
      await page.evaluate(axeSource);
      for (const width of [320, 390, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        // 너비를 바꾸면 드로어가 오른쪽 패널에서 아래 시트로 바뀌며 입장 애니메이션이 다시 시작된다.
        // 투명도가 절반인 채로 대비를 재면 실제 색이 아닌 값이 나오므로, 진행 중인 CSS 애니메이션이 끝난 뒤에 검사한다.
        await page.evaluate(() => Promise.all(document.getAnimations().filter((item) => item.constructor.name === 'CSSAnimation').map((item) => item.finished.catch(() => {}))));
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
        assert.equal(overflow, false, `${label}: overflow at ${width}`);
        const violations = await page.evaluate(async () => (await window.axe.run()).violations.filter((item) => ['serious', 'critical'].includes(item.impact)).map((item) => item.id));
        assert.deepEqual(violations, [], `${label}: axe at ${width}`);
        if (width === 390) await page.screenshot({ path: path.join(output, `${label}-390.png`), fullPage: true });
      }
    }
    // V3.3 (2026-12-02): 참가 접수 moved out of 행사 설정. This audit now covers three concurrency surfaces with two operators:
    // 행사 설정 › 기본 정보 (EVENT_BASICS_CHANGED, comparison table), 참가자 › 신청 및 접수 (the same command, policy only) and
    // 행사 페이지 › 신청 양식 (form.publish version/consent conflict). Explicit choices never write.
    await page.goto(`${fixture.baseUrl}/console/events/${fixture.eventId}/settings`);
    // Reopened 2026-11-20: 기본 정보는 뒤쪽 화면을 막는 드로어에서 편집한다. 작성 중인 이름은 드로어를 닫아도 남으므로(저장 안 됨)
    // 닫은 뒤에도 같은 드로어를 다시 열어 저장하거나 충돌을 확인한다.
    await openSettingsBasics(page);
    await page.locator('#set-name').fill('합성 운영자 A의 이름');
    await closeSettingsBasics(page);

    phase = 'basic baseline survives unrelated save';
    const otherEvent = await event();
    const otherWorkspace = await workspace();
    const changed = await command('event.update', {
      name: otherEvent.name, slug: otherEvent.slug, clientId: otherEvent.clientId || '', date: otherEvent.date,
      start: otherEvent.start, end: '18:30', capacity: 350, price: Number(otherWorkspace.price) || 0,
      format: otherEvent.format || '', approvalRequired: otherWorkspace.approvalRequired === true,
      allowReentry: otherWorkspace.allowReentry !== false, verificationRequired: true,
    });
    assert.equal(changed.status, 200);
    // The feature row's label covers the whole row (one big tap target): an operator clicks the label, which toggles the checkbox.
    await openSettingsFeatures(page);
    await page.locator('label[for="feature-quiz"]').click();
    assert.equal(await page.getByLabel('퀴즈', { exact: true }).isChecked(), true);
    await page.getByRole('button', { name: '운영 기능 저장' }).click();
    await page.getByText('운영 기능 설정을 저장했습니다.', { exact: false }).first().waitFor();
    await openSettingsBasics(page);
    assert.equal(await page.locator('#set-name').inputValue(), '합성 운영자 A의 이름');
    const [basicResponse] = await Promise.all([
      page.waitForResponse((r) => r.url().endsWith('/commands') && r.request().postDataJSON()?.command === 'event.basics.save'),
      page.getByRole('button', { name: '기본 정보 저장' }).click(),
    ]);
    assert.equal(basicResponse.status(), 409);
    assert.equal((await basicResponse.json()).code, 'EVENT_BASICS_CHANGED');
    assert.equal((await event()).capacity, 350);
    assert.equal((await workspace()).verificationRequired, true);
    await page.getByRole('heading', { name: '다른 작업에서 기본 정보가 변경됐습니다' }).waitFor();
    tamper = 'partial-basics';
    await page.getByRole('button', { name: '최신 설정 확인', exact: true }).click();
    await page.getByText('최신 설정을 불러오지 못했습니다.', { exact: false }).waitFor();
    assert.equal(await page.getByText('최신 기본 정보').count(), 0);
    await page.getByRole('button', { name: '최신 설정 확인', exact: true }).click();
    await page.getByText('최신 기본 정보').waitFor();
    const basicTable = page.getByRole('table', { name: '최신 정보와 내가 작성 중인 기본 정보 비교' });
    // V3.3: 정원·확정 방식·재입장·본인 확인은 신청 및 접수의 접수 정책이라 비교 항목은 6개(행사명·주소·고객사·날짜·시작·종료)다.
    assert.equal(await basicTable.locator('tbody tr').count(), 6, 'all basic fields remain reviewable');
    const endRow = basicTable.getByRole('row', { name: /종료 다름/ });
    assert.deepEqual(await endRow.locator('td').allTextContents(), ['18:30', '17:00'], 'each changed value stays beside its corresponding field');
    assert.equal(await basicTable.getByRole('rowheader', { name: '날짜' }).getByText('다름').count(), 0, 'unchanged fields are not marked different');
    await page.getByText('다른 운영자가 바꾼 항목을 포함해 현재 입력된 기본 정보 전체가 적용됩니다.', { exact: false }).waitFor();
    await inspectLayout('basics');
    await page.screenshot({ path: path.join(output, 'basics-conflict.png'), fullPage: true });
    const beforeLatest = posts.length;
    await page.getByRole('button', { name: '최신 정보 사용' }).click();
    assert.equal(posts.length, beforeLatest);
    assert.equal(await page.locator('#set-end').inputValue(), '18:30');
    assert.equal(await page.locator('#set-name').inputValue(), otherEvent.name);
    await page.locator('#set-name').fill('합성 확인 후 저장');
    await page.getByRole('button', { name: '기본 정보 저장' }).click();
    await page.getByText('기본 정보를 저장했습니다.', { exact: false }).first().waitFor();
    assert.equal((await event()).name, '합성 확인 후 저장');
    assert.equal((await event()).capacity, 350, 'the policy the other operator saved is not overwritten from 행사 설정');
    assert.equal((await workspace()).verificationRequired, true);
    assert.equal(await page.locator('#set-capacity').count(), 0, 'the capacity has one editor: 신청 및 접수');

    phase = 'registration policy: two screens, one command';
    const registrationUrl = `${fixture.baseUrl}/console/events/${fixture.eventId}/participants/registration`;
    await page.goto(registrationUrl);
    await page.locator('#registration-capacity').waitFor({ state: 'visible' });
    await page.locator('#registration-capacity').fill('123');
    await page.getByLabel('운영자 승인', { exact: false }).check();
    const raceBase = await event();
    assert.equal((await command('event.update', {
      name: '합성 다른 화면의 이름', slug: raceBase.slug, clientId: raceBase.clientId || '', date: raceBase.date, start: raceBase.start, end: raceBase.end,
      capacity: raceBase.capacity, price: 0, format: raceBase.format || '', approvalRequired: false, allowReentry: true, verificationRequired: true,
    })).status, 200);
    const [policyResponse] = await Promise.all([
      page.waitForResponse((r) => r.url().endsWith('/commands') && r.request().postDataJSON()?.command === 'event.basics.save'),
      page.getByRole('button', { name: '접수 정책 저장', exact: true }).click(),
    ]);
    assert.equal(policyResponse.status(), 409);
    assert.equal((await policyResponse.json()).code, 'EVENT_BASICS_CHANGED');
    await page.getByText('다른 화면에서 행사 정보가 바뀌어 최신 내용을 다시 불러왔습니다', { exact: false }).waitFor();
    assert.equal(await page.locator('#registration-capacity').inputValue(), '123', 'the typed policy survives the re-read');
    assert.equal((await event()).name, '합성 다른 화면의 이름');
    assert.equal((await event()).capacity, 350, 'nothing of the refused save applied');
    await inspectLayout('registration');
    const afterReread = posts.length;
    await page.getByRole('button', { name: '접수 정책 저장', exact: true }).click();
    await page.getByText('접수 정책을 저장했습니다.', { exact: false }).first().waitFor();
    assert.equal(posts.length, afterReread + 1);
    assert.equal((await event()).capacity, 123);
    assert.equal((await workspace()).approvalRequired, true);
    assert.equal((await event()).name, '합성 다른 화면의 이름', 'the other screen\'s change is kept');
    assert.equal((await workspace()).verificationRequired, true);

    phase = 'form: version and consent conflict';
    await page.goto(`${fixture.baseUrl}/console/events/${fixture.eventId}/form`);
    await page.locator('#form-consent').waitFor({ state: 'visible' });
    await page.locator('#form-consent').fill('합성 운영자 A의 안내');
    const before = await workspace();
    const published = await command('form.publish', { consentText: '합성 운영자 B의 안내', expectedFormVersion: before.formVersion });
    assert.equal(published.status, 200);
    // The comparison lives in the conflict panel; the phone preview beside it prints the published notice too, so scope to the panel.
    const formConflict = page.getByRole('region', { name: '신청 항목이 변경됐습니다' });
    const publishFromForm = () => page.getByRole('button', { name: /^(양식 게시|양식 게시·접수 열기|양식 다시 게시|변경 게시)$/ });
    await publishFromForm().click();
    const [formResponse] = await Promise.all([
      page.waitForResponse((r) => r.url().endsWith('/commands') && r.request().postDataJSON()?.command === 'form.publish'),
      publishFromForm().click(),
    ]);
    assert.equal(formResponse.status(), 409);
    await page.getByRole('heading', { name: '신청 항목이 변경됐습니다' }).waitFor();
    assert.equal(await page.locator('#form-consent').inputValue(), '합성 운영자 A의 안내', 'the typed notice is kept');
    await formConflict.getByText('합성 운영자 B의 안내', { exact: true }).waitFor();
    await inspectLayout('form');
    await page.screenshot({ path: path.join(output, 'form-conflict.png'), fullPage: true });
    const beforeChoice = posts.length;
    await page.getByRole('button', { name: '최신 안내 사용' }).click();
    assert.equal(posts.length, beforeChoice, 'a choice never writes');
    assert.equal(await page.locator('#form-consent').inputValue(), '합성 운영자 B의 안내');
    assert.equal((await workspace()).consentText, '합성 운영자 B의 안내');


    // ---- Restored recovery steps (MEDIUM-3), now on 행사 페이지 › 신청 양식 ----
    const publishName = /^(양식 게시|양식 게시·접수 열기|양식 다시 게시|변경 게시)$/;
    const publishConfirmed = async () => {
      await publishFromForm().click();
      await page.getByRole('group', { name: '실행 확인' }).getByRole('button', { name: publishName }).click();
    };
    const raceConsent = async (text) => {
      const latest = await workspace();
      const result = await command('form.publish', { consentText: text, expectedFormVersion: latest.formVersion });
      assert.equal(result.status, 200, JSON.stringify(result.json));
    };

    phase = 'form: late response keeps the draft and the write lock';
    await page.locator('#form-consent').fill('합성 늦은 응답 A');
    await raceConsent('합성 늦은 응답 B');
    tamper = 'delayed';
    const lateResponse = page.waitForResponse((r) => r.url().endsWith('/commands') && r.request().postDataJSON()?.command === 'form.publish');
    await publishConfirmed();
    assert.equal((await lateResponse).status(), 409);
    await page.getByRole('heading', { name: '신청 항목이 변경됐습니다' }).waitFor();
    assert.equal(await page.locator('#form-consent').inputValue(), '합성 늦은 응답 A', 'the draft survives while the latest is still being read');
    assert.equal(await publishFromForm().isDisabled(), true, 'no write while the re-read is pending');
    releaseDelayed();
    await formConflict.getByText('합성 늦은 응답 B', { exact: true }).waitFor();
    await page.getByRole('button', { name: '최신 안내 사용' }).click();

    for (const mode of ['failure', 'partial-intake']) {
      phase = `form: ${mode} re-read keeps the draft and never shows stale text as the latest`;
      await page.locator('#form-consent').fill(`합성 ${mode} A`);
      await raceConsent(`합성 ${mode} B`);
      tamper = mode;
      await publishConfirmed();
      await page.getByRole('heading', { name: '신청 항목이 변경됐습니다' }).waitFor();
      await page.getByText('최신 동의 안내를 불러오지 못했습니다', { exact: false }).waitFor();
      assert.equal(await page.getByText('최신 동의 안내', { exact: true }).count(), 0, 'no comparison from an unread latest');
      assert.equal(await page.locator('#form-consent').inputValue(), `합성 ${mode} A`);
      assert.equal(await publishFromForm().count() === 0 || await publishFromForm().isDisabled(), true, 'writes stay locked until the latest is read');
      await page.getByRole('button', { name: '새로고침', exact: true }).click();
      await formConflict.getByText(`합성 ${mode} B`, { exact: true }).waitFor();
      const beforeKeep = posts.length;
      await page.getByRole('button', { name: '최신 안내 사용' }).click();
      assert.equal(posts.length, beforeKeep, 'a choice never writes');
      assert.equal(await page.locator('#form-consent').inputValue(), `합성 ${mode} B`);
    }

    phase = 'form: unconfirmed receipt versus confirmed conflict';
    const recovery = page.getByRole('region', { name: '신청 항목 처리 확인 필요' });
    await page.locator('#form-consent').fill('합성 미확정 A');
    commandFault = 'abort';
    await publishConfirmed();
    await recovery.waitFor();
    let pendingGuard = '';
    page.once('dialog', async (dialog) => { pendingGuard = dialog.message(); await dialog.dismiss(); });
    await page.getByRole('link', { name: '안내 내용', exact: true }).click();
    assert.match(pendingGuard, /처리 결과가 확인되지 않았습니다/);
    await raceConsent('합성 미확정 B');
    commandFault = 'deny';
    await recovery.getByRole('button', { name: '같은 요청 다시 시도' }).click();
    await page.waitForFunction(() => [...document.querySelectorAll('button')].some((button) => button.textContent?.trim() === '같은 요청 다시 시도' && !button.disabled));
    assert.equal(await recovery.isVisible(), true, 'a later generic denial cannot settle an uncertain receipt');
    commandFault = 'generic-conflict';
    await recovery.getByRole('button', { name: '같은 요청 다시 시도' }).click();
    await page.waitForFunction(() => [...document.querySelectorAll('button')].some((button) => button.textContent?.trim() === '같은 요청 다시 시도' && !button.disabled));
    assert.equal(await recovery.isVisible(), true, 'a generic conflict cannot settle an uncertain receipt');
    await recovery.getByRole('button', { name: '같은 요청 다시 시도' }).click();
    await recovery.waitFor({ state: 'hidden' });
    await page.getByRole('heading', { name: '신청 항목이 변경됐습니다' }).waitFor();
    assert.equal(await page.locator('#form-consent').inputValue(), '합성 미확정 A', 'the confirmed conflict keeps the typed notice');
    await formConflict.getByText('합성 미확정 B', { exact: true }).waitFor();
    await page.getByRole('button', { name: '내 입력으로 계속' }).click();
    commandFault = 'commit-loss';
    await publishConfirmed();
    await recovery.waitFor();
    const committed = await workspace();
    assert.equal(committed.consentText, '합성 미확정 A');
    await raceConsent('합성 나중 B');
    await recovery.getByRole('button', { name: '같은 요청 다시 시도' }).click();
    await recovery.waitFor({ state: 'hidden' });
    assert.equal(await page.getByRole('heading', { name: '신청 항목이 변경됐습니다' }).count(), 0, 'a committed request replays its receipt, it is not a conflict');
    assert.equal((await workspace()).consentText, '합성 나중 B', 'the replay did not re-apply the old notice');

    phase = 'saving another section keeps the draft';
    await page.reload({ waitUntil: 'networkidle' });
    await page.locator('#form-consent').fill('합성 다른 구역 저장 중인 안내');
    await page.getByRole('button', { name: '항목 추가' }).click();
    await page.getByLabel('항목 이름').fill('합성 구역 항목');
    await page.getByRole('button', { name: '항목 저장' }).click();
    await page.getByRole('button', { name: '합성 구역 항목 수정' }).waitFor();
    assert.equal(await page.locator('#form-consent').inputValue(), '합성 다른 구역 저장 중인 안내', 'a field save keeps the unsaved consent notice');
    await page.goto(registrationUrl);
    await page.locator('#registration-capacity').waitFor({ state: 'visible' });
    await page.locator('#registration-capacity').fill('55');
    await page.locator('#registration-contact').fill('02-000-0000');
    await page.getByRole('button', { name: '문의처 저장', exact: true }).click();
    await page.getByText('참가자 문의처를 저장했습니다.', { exact: false }).first().waitFor();
    assert.equal(await page.locator('#registration-capacity').inputValue(), '55', 'saving the 문의처 keeps the unsaved policy draft');
    assert.equal((await event()).capacity === 55, false, 'and did not save it');

    phase = 'clean consent still requires review of changed fields';
    const fresh = await context.newPage();
    await fresh.goto(`${fixture.baseUrl}/console/events/${fixture.eventId}/participants/registration`);
    await fresh.locator('#registration-capacity').waitFor({ state: 'visible' });
    const fieldBefore = await workspace();
    assert.equal((await command('field.save', { id: 'synthetic-new', label: '합성 새 항목', type: 'select', required: true,
      options: ['선택 하나', '선택 둘'], expectedFormVersion: fieldBefore.formVersion })).status, 200);
    const [fieldConflict] = await Promise.all([
      fresh.waitForResponse((response) => response.url().endsWith('/commands') && response.request().postDataJSON()?.command === 'form.publish'),
      (async () => {
        // The draft has unpublished changes, so 신청 및 접수 asks first; the reviewed versions are sent on the confirm.
        await fresh.getByRole('button', { name: /^(양식 게시|양식 게시·접수 열기|양식 다시 게시|변경 게시)$/ }).click();
        await fresh.getByRole('group', { name: '실행 확인' }).getByRole('button', { name: /^(양식 게시|양식 게시·접수 열기|양식 다시 게시|변경 게시)$/ }).click();
      })(),
    ]);
    assert.equal(fieldConflict.status(), 409, 'opening intake publishes the draft that was reviewed, so a changed draft is refused');
    await fresh.getByText('다른 작업에서 신청 양식이 바뀌어 이번 게시는 반영되지 않았습니다', { exact: false }).waitFor();
    // The refused publish changed nothing: the new field is in the draft only, and the changed-count line now includes it.
    const afterRefused = await workspace();
    assert.ok(afterRefused.fields.some((field) => field.id === 'synthetic-new') && !(afterRefused.publishedFields || []).some((field) => field.id === 'synthetic-new'));
    await fresh.close();
    fs.writeFileSync(path.join(output, 'verification.json'), JSON.stringify({ basicsConflictWithPartialRead: true, basicsBaselineAfterOtherSave: true,
      registrationPolicyConflictKeepsDraft: true, policyNotOverwrittenFromSettings: true, formConsentConflictKeepsDraft: true,
      explicitChoicesDoNotWrite: true, changedDraftRefusedOnOpen: true, lateFailurePartialRereads: true, unconfirmedVersusConfirmedConflict: true, committedReceiptReplay: true, otherSectionSaveKeepsDraft: true, responsiveAndAxe: [320, 390, 1280] }, null, 2), { mode: 0o600 });
    console.log(`settings conflict audit passed: ${output}`);
  } catch (error) {
    console.error(`settings conflict audit failed at ${phase}`);
    throw error;
  } finally {
    await browser?.close();
    await fixture.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });

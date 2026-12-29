'use strict';

// A partial HTTP 200 must not replace a reviewed signup form with invented
// defaults. All event data and participants in this audit are synthetic.
// The form asks one thing at a time and the agreement comes last, so the kept answers are read there and by walking back.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { startAuditFixture } = require('./audit-fixture.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { prepareCaptureDir, ensureRunTmpDir, defaultCaptureDir, runStamp } = require('./capture-dir.cjs');
const { askOf, fillApplication, nextButton, waitForAsk } = require('./audit-apply.cjs');

async function main() {
  const out = prepareCaptureDir(process.env.EVENTOUCH_CAPTURE_ROOT || defaultCaptureDir(`register-partial-response-${runStamp()}`));
  process.env.TMPDIR = ensureRunTmpDir(out);
  const fixture = await startAuditFixture();
  let browser;
  try {
    const read = async () => (await fixture.harness.database.query(
      'SELECT payload FROM event_workspaces WHERE event_id=$1', [fixture.eventId]
    )).rows[0].payload;
    const command = async (name, payload) => {
      const response = await fixture.helpers.requestJson(fixture.harness.baseUrl, `/api/events/${fixture.eventId}/commands`, {
        method: 'POST', cookie: fixture.manager.cookie,
        body: { commandId: crypto.randomUUID(), command: name, payload },
      });
      assert.equal(response.status, 200);
      return read();
    };
    let state = await read();
    state = await command('field.save', { id: 'field-meal', label: '식사', type: 'select', required: true,
      options: ['채식', '일반'], expectedFormVersion: state.formVersion });
    state = await command('form.publish', { consentText: '합성 동의 안내 A', expectedFormVersion: state.formVersion });
    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ko-KR', reducedMotion: 'reduce' });
    const page = await context.newPage();
    await page.goto(`${fixture.baseUrl}/event/${fixture.slug}/register`);
    await fillApplication(page, { name: '합성 참가자', phone: '01099112233', 'field-meal': '채식' });
    const reload = page.getByRole('button', { name: '최신 신청 양식 불러오기', exact: true });
    const send = page.getByRole('button', { name: '신청하기', exact: true });
    const applyAs = page.getByText('합성 참가자 · 010-9911-2233으로 신청합니다.', { exact: true });
    await page.getByText('합성 동의 안내 A', { exact: true }).waitFor();
    await applyAs.waitFor();
    state = await command('form.publish', { consentText: '합성 동의 안내 B', expectedFormVersion: state.formVersion });
    const [rejected] = await Promise.all([
      page.waitForResponse(response => response.url().includes('/signup') && response.request().method() === 'POST'),
      send.click(),
    ]);
    assert.equal(rejected.status(), 409);
    assert.equal((await rejected.json()).code, 'SIGNUP_FORM_CHANGED');
    await reload.waitFor();

    const cases = [
      ['consent-text', value => { delete value.workspace.consentText; }],
      ['consent-version', value => { delete value.workspace.consentVersion; }],
      ['verification', value => { delete value.workspace.verificationRequired; }],
      ['approval', value => { delete value.workspace.approvalRequired; }],
      ['stage', value => { delete value.event.stage; }],
      ['features', value => { delete value.event.features; }],
      ['price', value => { delete value.workspace.price; }],
      ['form-version', value => { value.workspace.formVersion += 1; }],
      ['field-required', value => { delete value.workspace.publishedFields.find(field => field.id === 'field-meal').required; }],
      ['field-type', value => { value.workspace.publishedFields.find(field => field.id === 'field-meal').type = 'unknown'; }],
      ['field-options', value => { value.workspace.publishedFields.find(field => field.id === 'field-meal').options = [1]; }],
      ['required-select-empty', value => { value.workspace.publishedFields.find(field => field.id === 'field-meal').options = []; }],
      ['duplicate-field', value => { const field = value.workspace.publishedFields.find(item => item.id === 'field-meal'); value.workspace.publishedFields.push({ ...field }); }],
    ];
    let selected = null;
    await page.route('**/api/public/events/*', async route => {
      if (route.request().method() !== 'GET' || !selected) return route.continue();
      const original = await route.fetch();
      const value = await original.json();
      selected(value);
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(value) });
    });
    const answered = response => new URL(response.url()).pathname === `/api/public/events/${fixture.slug}`;
    for (const [name, mutate] of cases) {
      selected = mutate;
      await Promise.all([page.waitForResponse(answered), reload.click()]);
      await page.getByText('최신 양식을 불러오지 못했습니다.', { exact: false }).waitFor();
      assert.equal(await askOf(page), 'send', `${name}: the person stays on the agreement`);
      assert.equal(await send.count(), 0, `${name}: the old form cannot be sent`);
      assert.equal(await applyAs.isVisible(), true, `${name}: name and phone are kept`);
      assert.equal(await page.locator('#consent').isChecked(), true, `${name}: the agreement to the old text is untouched`);
      assert.equal(await page.getByText('합성 동의 안내 A', { exact: true }).isVisible(), true, `${name}: the reviewed text is still the one shown`);
    }
    await page.screenshot({ path: path.join(out, 'partial-390.png'), fullPage: true, mask: [applyAs] });
    const mealKept = async () => {
      await page.getByRole('button', { name: '이전 질문', exact: true }).click();
      await waitForAsk(page, 'field:field-meal');
      assert.equal(await page.locator('[data-answer="채식"]').getAttribute('aria-pressed'), 'true', 'the chosen answer is kept');
      assert.deepEqual(await page.locator('[data-answer]').allInnerTexts(), ['채식', '일반'], 'a broken reply never changes the choices');
      await nextButton(page).click();
      await waitForAsk(page, 'send');
    };
    await mealKept();
    assert.equal(await reload.isVisible(), true, 'walking back and forth does not skip the changed text');
    selected = null;
    await reload.click();
    await page.getByText('합성 동의 안내 B', { exact: true }).waitFor();
    await applyAs.waitFor();
    assert.equal(await page.locator('#consent').isChecked(), false, 'a new text needs a new agreement');
    await mealKept();
    await page.locator('#consent').check();
    await send.click();
    await page.getByText('합성 참가자', { exact: true }).first().waitFor();
    const people = (await read()).participants.filter(person => person.name === '합성 참가자');
    assert.equal(people.length, 1);
    assert.equal(people[0].consent.version, state.consentVersion);
    fs.writeFileSync(path.join(out, 'verification.json'), JSON.stringify({ partialCasesRejected: cases.map(([name]) => name),
      inputPreserved: true, signupLockedUntilComplete: true, finalSignupCount: people.length, actualProvider: false }, null, 2), { mode: 0o600 });
    console.log('[register-partial-response] partial payloads rejected; normal recovery passed');
  } finally {
    await browser?.close();
    await fixture.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });

'use strict';

// Isolated public signup: a stale consent notice cannot be recorded as a
// newer notice, even after an ambiguous response. All people are synthetic.
// The form asks one thing at a time (name → phone → … → agreement); after a change it stops only at what needs another look.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { startAuditFixture } = require('./audit-fixture.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { prepareCaptureDir, ensureRunTmpDir, defaultCaptureDir, runStamp } = require('./capture-dir.cjs');
const { askOf, answerAsk, fillApplication, waitForAsk } = require('./audit-apply.cjs');
const axe = require('axe-core').source;

async function main() {
  const out = prepareCaptureDir(process.env.EVENTOUCH_CAPTURE_ROOT || defaultCaptureDir(`consent-change-recovery-${runStamp()}`));
  process.env.TMPDIR = ensureRunTmpDir(out);
  const f = await startAuditFixture();
  let browser;
  try {
    const read = async () => (await f.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0].payload;
    const command = async (name, payload) => {
      const { formVersion } = await read();
      const response = await f.helpers.requestJson(f.harness.baseUrl, `/api/events/${f.eventId}/commands`, {
        method: 'POST', cookie: f.manager.cookie,
        body: { commandId: crypto.randomUUID(), command: name, payload: { ...payload, expectedFormVersion: formVersion } },
      });
      assert.equal(response.status, 200, `${name}: ${JSON.stringify(response.json)}`);
      return read();
    };
    const publish = consentText => command('form.publish', { consentText });
    await command('field.save', { id: 'field-meal', label: '식사', type: 'select', options: ['기존 선택', '다른 선택'] });
    await command('field.save', { id: 'field-extra', label: '삭제 예정', type: 'text' });
    await publish('합성 동의 안내 A');

    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ko-KR', reducedMotion: 'reduce' });
    const reloadOf = page => page.getByRole('button', { name: '최신 신청 양식 불러오기', exact: true });
    const sendOf = page => page.getByRole('button', { name: '신청하기', exact: true });
    const noticeOf = (page, text) => page.getByText(text, { exact: true });
    const signupAnswer = page => page.waitForResponse(response => response.url().includes('/signup') && response.request().method() === 'POST');
    const prepare = async (answers, notice) => {
      const page = await context.newPage();
      await page.goto(`${f.baseUrl}/event/${f.slug}/register`);
      await fillApplication(page, answers);
      await noticeOf(page, notice).waitFor();
      return page;
    };
    const changed = async (page, response) => {
      assert.equal(response.status(), 409);
      assert.equal((await response.json()).code, 'SIGNUP_FORM_CHANGED');
      await page.locator('#signup-form-changed[role="alert"]').waitFor();
      await reloadOf(page).waitFor();
      assert.equal(await sendOf(page).count(), 0, 'the old form cannot be sent again');
    };

    // 1. The agency publishes a new text while a phone shows the old one.
    const a = await prepare({ name: '합성 참가자 가', phone: '01099001231' }, '합성 동의 안내 A');
    const old = await read();
    const b = await publish('합성 동의 안내 B');
    assert.ok(b.formVersion > old.formVersion);
    assert.equal(await noticeOf(a, '합성 동의 안내 A').isVisible(), true);
    const [reject] = await Promise.all([signupAnswer(a), sendOf(a).click()]);
    await changed(a, reject);
    assert.equal((await read()).participants.some(person => person.name === '합성 참가자 가'), false);
    const applyAsA = a.getByText('합성 참가자 가 · 010-9900-1231로 신청합니다.', { exact: true });
    await a.screenshot({ path: path.join(out, 'conflict-390.png'), fullPage: true, mask: [applyAsA] });

    let releaseRefresh;
    let markRefresh;
    const refreshSeen = new Promise(resolve => { markRefresh = resolve; });
    const refreshGate = new Promise(resolve => { releaseRefresh = resolve; });
    await a.route('**/api/public/events/*', async route => {
      if (route.request().method() === 'GET') { markRefresh(); await refreshGate; }
      return route.continue();
    });
    await reloadOf(a).click();
    await Promise.race([refreshSeen, new Promise((_, stop) => setTimeout(() => stop(new Error('refresh request not observed')), 10000))]);
    assert.equal(await sendOf(a).count(), 0, 'nothing can be sent while the new form is on its way');
    assert.equal(await reloadOf(a).isEnabled(), true, 'a slow refresh can be tried again');
    await a.getByText('최신 내용을 확인하고 있습니다. 연결이 늦으면 다시 눌러 주세요.', { exact: true }).waitFor();
    releaseRefresh();
    await noticeOf(a, '합성 동의 안내 B').waitFor();
    await a.unroute('**/api/public/events/*');
    await a.getByText('최신 신청 양식을 불러왔습니다.', { exact: true }).waitFor();
    await sendOf(a).waitFor();
    assert.equal(await askOf(a), 'send', 'only the text changed, so nothing is asked again');
    assert.equal(await applyAsA.isVisible(), true, 'name and phone are kept');
    assert.equal(await a.locator('#consent').isChecked(), false, 'a new text needs a new agreement');
    assert.equal(await a.getByText(`동의 버전 ${b.consentVersion} ·`, { exact: false }).count(), 1);
    await sendOf(a).click();
    await a.getByRole('alert').filter({ hasText: '동의해야 신청할 수 있습니다.' }).waitFor();
    await a.locator('#consent').check();
    await sendOf(a).click();
    await noticeOf(a, '합성 참가자 가').first().waitFor();
    assert.equal((await read()).participants.find(person => person.name === '합성 참가자 가').consent.version, b.consentVersion);

    // 2. The answer is lost, and the questions change before the person asks again.
    const c = await prepare({ name: '합성 참가자 나', phone: '01099001232', 'field-meal': '기존 선택', 'field-extra': '숨은 값' }, '합성 동의 안내 B');
    const stalePublic = (await f.helpers.requestJson(f.harness.baseUrl, `/api/public/events/${f.slug}`)).json;
    let firstBody;
    let lastBody;
    let count = 0;
    await c.route('**/api/events/*/signup', async route => {
      count += 1;
      if (count === 1) { firstBody = route.request().postData(); return route.abort('failed'); }
      if (count === 2) assert.ok(route.request().postData() === firstBody, 'replay keeps same original request');
      else lastBody = route.request().postDataJSON();
      return route.continue();
    });
    await sendOf(c).click();
    const again = c.getByRole('button', { name: '신청 결과 다시 확인', exact: true });
    await again.waitFor();
    await command('field.delete', { id: 'field-extra' });
    await command('field.save', { id: 'field-meal', label: '식사', type: 'select', options: ['다른 선택', '새 선택'] });
    await command('field.save', { id: 'field-room', label: '새 필수 항목', type: 'text', required: true });
    const latest = await publish('합성 동의 안내 C');
    const [conflict] = await Promise.all([signupAnswer(c), again.click()]);
    await changed(c, conflict);
    assert.equal(await c.getByText('신청 결과를 확인하지 못했습니다', { exact: false }).count(), 0, 'the refusal proves the first request was not saved');
    const applyAsC = c.getByText('합성 참가자 나 · 010-9900-1232로 신청합니다.', { exact: true });

    let refreshTries = 0;
    await c.route('**/api/public/events/*', async route => {
      if (route.request().method() !== 'GET') return route.continue();
      refreshTries += 1;
      if (refreshTries === 1) return route.abort('failed');
      if (refreshTries === 2) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(stalePublic) });
      return route.continue();
    });
    for (const words of ['최신 양식을 불러오지 못했습니다.', '최신 변경 사항을 아직 확인하지 못했습니다.']) {
      await reloadOf(c).click();
      await c.getByText(words, { exact: false }).waitFor();
      assert.equal(await applyAsC.isVisible(), true, 'a failed refresh keeps what was typed');
      assert.equal(await sendOf(c).count(), 0);
    }
    // The chosen meal is gone: although that question is optional, its lost answer is asked again instead of vanishing. Then the new one.
    await reloadOf(c).click();
    await waitForAsk(c, 'field:field-meal');
    await c.unroute('**/api/public/events/*');
    await c.getByText('최신 신청 양식을 불러왔습니다.', { exact: true }).waitFor();
    assert.deepEqual(await c.locator('[data-answer]').allInnerTexts(), ['다른 선택', '새 선택']);
    assert.equal(await c.locator('[data-answer][aria-pressed="true"]').count(), 0, 'the removed choice is not carried over');
    await c.evaluate(axe);
    const looks = async at => {
      for (const width of [320, 390, 768, 1280]) {
        await c.setViewportSize({ width, height: 900 });
        assert.equal(await c.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, `${at}@${width}: horizontal overflow`);
        assert.deepEqual(await c.evaluate(async () => (await window.axe.run()).violations.filter(v => ['serious', 'critical'].includes(v.impact)).map(v => v.id)), [], `${at}@${width}`);
      }
      await c.setViewportSize({ width: 390, height: 844 });
      await c.screenshot({ path: path.join(out, `${at}-390.png`), fullPage: true, mask: [applyAsC] });
    };
    await looks('asked-again');
    await answerAsk(c, '새 선택');
    assert.equal(await askOf(c), 'field:field-room');
    assert.equal(await c.locator('#field-field-room').inputValue(), '');
    await answerAsk(c, '합성 답변');
    assert.equal(await askOf(c), 'send', 'nothing else is asked again');
    await noticeOf(c, '합성 동의 안내 C').waitFor();
    assert.equal(await applyAsC.isVisible(), true, 'name and phone are kept');
    assert.equal(await c.locator('#consent').isChecked(), false);
    await looks('refreshed');
    await c.locator('#consent').check();
    await sendOf(c).click();
    await noticeOf(c, '합성 참가자 나').first().waitFor();
    assert.ok(lastBody && !Object.hasOwn(lastBody, 'field-extra'), 'deleted answer is never submitted');
    assert.equal(lastBody['field-meal'], '새 선택');
    assert.equal(lastBody['field-room'], '합성 답변');
    const people = (await read()).participants.filter(person => /^합성 참가자/.test(person.name));
    assert.deepEqual(people.map(person => person.consent.version).sort(), [b.consentVersion, latest.consentVersion].sort());
    const report = { staleConsentRejected: true, sameRequestAfterLostResponseRejected: true, inputsPreserved: true, consentReset: true, versionShown: b.consentVersion,
      registrationCount: people.length, failedRefreshRetained: true, oldResponseRetained: true, lostAnswerAskedAgain: true, removedAnswerNotSubmitted: true, actualProvider: false };
    fs.writeFileSync(path.join(out, 'verification.json'), JSON.stringify(report, null, 2), { mode: 0o600 });
    console.log(JSON.stringify(report));
  } finally {
    await browser?.close();
    await f.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });

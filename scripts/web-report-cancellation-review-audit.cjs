'use strict';
// axe reads the screen, not the slide pictures: a slide is the report document in the owner's template colours (기획안 p87~104).
const assert = require('node:assert/strict');
const path = require('node:path');
const crypto = require('node:crypto');
const axe = require('axe-core').source;
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { atStep, closeStep, openEventClose, openSheetMoreMenu, reportCreated, selectSavedReport, settleLayout, startReportCreate, waitForStep } = require('./ui-journey-helpers.cjs');
const { openPerson, rosterFilterBadge, rosterFilterPillName, rosterFilterValue, rosterFilterRadio, openRosterFilters } = require('./roster-filter-helpers.cjs');
async function main() {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a private EVENTOUCH_CAPTURE_ROOT');
  const out = path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'report-cancellation-review');
  prepareCaptureDir(out); process.env.TMPDIR = ensureRunTmpDir(out);
  const f = await startAuditFixture(); let browser;
  try {
    const read = async () => (await f.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0].payload;
    const save = async workspace => f.harness.database.query('UPDATE event_workspaces SET payload=$2::jsonb WHERE event_id=$1', [f.eventId, JSON.stringify(workspace)]);
    const source = await read();
    const person = source.participants.find(item => item.status === 'APPROVED' && item.cancelled !== true);
    assert.ok(person);
    const oldReport = await f.helpers.requestJson(f.harness.baseUrl, `/api/events/${f.eventId}/commands`, { method: 'POST', cookie: f.manager.cookie,
      body: { commandId: crypto.randomUUID(), command: 'report.create', payload: { title: '합성 이전 집계' } } });
    assert.equal(oldReport.status, 201);
    const saved = await read(); saved.participants.find(item => item.id === person.id).cancelled = true;
    delete saved.reports.find(item => item.id === oldReport.json.report.id).snapshot.metrics.cancellationReview; await save(saved);
    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
    await context.addCookies([{ ...cookieForContext(f, 'manager'), url: f.baseUrl }]);
    const page = await context.newPage(); const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const eventPath = `${f.baseUrl}/console/events/${f.eventId}`;
    const reports = () => page.goto(`${eventPath}/reports`, { waitUntil: 'networkidle' });
    const conflictNote = /취소 기록과 신청 상태가 다른 1명이 신청에 들어 있습니다/;
    const fits = async (name, widths, shotAt = widths) => {
      await page.evaluate(axe);
      for (const width of widths) {
        await page.setViewportSize({ width, height: 900 });
        await settleLayout(page);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, `${name} ${width}`);
        assert.deepEqual(await page.evaluate(async () => (await window.axe.run({ exclude: [['[data-slide-frame]']] })).violations.filter(v => ['serious','critical'].includes(v.impact)).map(v => v.id)), [], `${name} ${width}`);
        if (shotAt.includes(width)) await page.screenshot({ path: path.join(out, `${name}-${width}.png`), fullPage: true });
      }
    };
    // 행사 홈의 할 일이 그 사람을 말하고, 누르면 확인할 사람만 걸린 명단이 열린다.
    await page.goto(eventPath, { waitUntil: 'networkidle' });
    const task = page.locator('[data-task="mixed"]');
    assert.match((await task.innerText()).replace(/\s+/g, ' '), /취소 기록 확인.*1명/);
    await fits('overview', [320, 390, 1280], [390, 1280]);
    // 만들기 전에 물을 때, 그 사람이 숫자에 들어 있다고 말한다.
    await reports();
    let make = await startReportCreate(page);
    assert.match(await make.innerText(), conflictNote);
    await fits('make', [320, 390, 1280], [390, 1280]);
    await closeStep(page);
    // 종료하면 그 기록을 더 고칠 수 없으니, 종료를 묻는 창이 먼저 말하고 명단으로 가는 길을 준다.
    await openEventClose(page);
    while (await waitForStep(page, ['pending', 'events', 'survey', 'end']) !== 'end') {
      const now = await waitForStep(page, ['pending', 'events', 'survey']);
      const step = await atStep(page, now);
      if (now === 'pending') { await step.locator('[data-choice="leave"]').click(); await step.getByRole('button', { name: '다음', exact: true }).click(); }
      else if (now === 'events') await step.getByRole('button', { name: '그대로 두기', exact: true }).click();
      else await step.locator('[data-choice="keep"]').click();
    }
    const end = await atStep(page, 'end');
    assert.match(await end.innerText(), /취소 기록과 신청 상태가 다른 사람 1명이 있습니다\. 종료하면 더 고칠 수 없습니다/);
    assert.equal(await end.getByRole('button', { name: '명단에서 먼저 확인하기', exact: true }).count(), 1);
    await closeStep(page);
    const reportId = async known => { const list = (await read()).reports; return list.find(report => !known.includes(report.id)); };
    const idsNow = async () => (await read()).reports.map(report => report.id);
    let known = await idsNow();
    const madeTitle = `${(await f.harness.database.query('SELECT payload FROM events WHERE id=$1', [f.eventId])).rows[0].payload.name} 결과 보고서`;
    make = await startReportCreate(page);
    await make.getByRole('button', { name: '보고서 만들기', exact: true }).click();
    await reportCreated(page, madeTitle);
    const final = await reportId(known);
    assert.equal(final.snapshot.metrics.cancellationReview, 1);
    // 2026-12-23 (owner 시안): a saved report is a slide deck; collect what the operator can read with each one open.
    const savedScreen = async report => {
      await reports();
      if ((await read()).reports.length > 1) await selectSavedReport(page, report.title);
      const deck = await context.newPage();
      await deck.goto(`${eventPath}/reports/${report.id}/slides`, { waitUntil: 'networkidle' });
      const deckText = await deck.getByRole('main', { name: '슬라이드' }).innerText(); await deck.close();
      return { screen: await page.locator('#report-detail').innerText(), deck: deckText };
    };
    const conflictScreen = await savedScreen(final);
    const oldScreen = await savedScreen((await read()).reports.find(report => report.title === '합성 이전 집계'));
    const clean = await read(); clean.participants.find(item => item.id === person.id).cancelled = false; await save(clean);
    // 창을 연 뒤에 생긴 어긋남: 서버가 본 숫자와 달라 거절하고, 창이 바뀐 숫자를 보인 뒤 다시 누르게 한다.
    await reports();
    make = await startReportCreate(page);
    assert.doesNotMatch(await make.innerText(), /취소 기록과 신청 상태가 다른/);
    known = await idsNow();
    await page.route(`**/api/events/${f.eventId}/commands`, async route => {
      const changed = await read(); changed.participants.find(item => item.id === person.id).cancelled = true; await save(changed);
      return route.continue();
    }, { times: 1 });
    const [rejected] = await Promise.all([
      page.waitForResponse(response => response.url().endsWith(`/api/events/${f.eventId}/commands`) && response.request().method() === 'POST'),
      make.getByRole('button', { name: '보고서 만들기', exact: true }).click(),
    ]);
    assert.equal(rejected.status(), 409, 'a newly conflicted participant invalidates the reviewed aggregate');
    assert.equal((await rejected.json()).field, 'expectedAttendance');
    await make.getByRole('alert').filter({ hasText: '그사이 숫자가 바뀌었습니다' }).waitFor();
    await make.getByText(conflictNote).waitFor();
    assert.deepEqual(await idsNow(), known, 'nothing is frozen before the operator has seen the new number');
    await make.getByRole('button', { name: '보고서 만들기', exact: true }).click();
    await page.locator('[data-step-dialog]').waitFor({ state: 'detached' });
    assert.equal((await reportId(known)).snapshot.metrics.cancellationReview, 1);
    const bootstrap = new RegExp(`/api/events/${f.eventId}/bootstrap(\\?.*)?$`);
    await page.route(bootstrap, async route => {
      const response = await route.fetch(); const data = await response.json();
      if (data.state?.workspaces?.[f.eventId]) delete data.state.workspaces[f.eventId].reportCancellationReviewVersion;
      await route.fulfill({ response, json: data });
    });
    await reports();
    // 예전 서버는 이 어긋남을 지켜 준다고 말할 수 없다: 새 보고서를 만들 수 없다고 하고 이유를 말한다.
    assert.match(await page.innerText('body'), /취소 기록 검토 자료를 확인할 수 없어 새 보고서를 만들 수 없습니다/);
    await page.locator('[data-report-bar] [data-row-menu]').click();
    await page.getByRole('menuitem', { name: '보고서 설정', exact: true }).click();
    assert.equal(await (await atStep(page, 'settings')).getByRole('button', { name: '지금 숫자로 새로 만들기', exact: true }).isDisabled(), true, 'an older server cannot claim to guard this review');
    await closeStep(page);
    await page.unroute(bootstrap);
    await page.goto(eventPath, { waitUntil: 'networkidle' });
    const link = task.getByRole('link');
    assert.match(await link.getAttribute('href'), /ticket=review/);
    await link.click(); await page.waitForURL(/\/participants\?ticket=review/);
    // 필터 창은 열지 않는다: 버튼이 걸린 필터를 말하고, 창을 열면 그 칩이 눌려 있다.
    await page.waitForFunction(() => /1 걸림/.test(document.querySelector('#roster-filter-toggle')?.textContent || ''));
    assert.match(await rosterFilterPillName(page), /티켓 확인 필요/);
    assert.equal(await rosterFilterBadge(page), '1');
    assert.equal(await rosterFilterValue(page, 'ticket'), 'review');
    await openRosterFilters(page);
    assert.equal(await rosterFilterRadio(page, 'ticket', 'review').isChecked(), true);
    await page.locator('#roster-filter-done').click();
    assert.match(await page.innerText('body'), new RegExp(person.name));
    const personDialog = await openPerson(page, person.name);
    await openSheetMoreMenu(personDialog);
    await personDialog.getByRole('button', { name: '신청 취소 기록 확인', exact: true }).click();
    const review = page.getByRole('dialog', { name: '신청 취소 기록 확인' });
    await review.getByLabel('확인 사유 (필수)').fill('합성 참가자의 참가 의사를 확인');
    await review.getByLabel('참가자가 취소하지 않고 참가하기로 확인했습니다.').check();
    await review.getByRole('button', { name: '확인 내용 저장', exact: true }).click();
    await review.waitFor({ state: 'hidden' });
    const resolved = await read();
    assert.equal(resolved.participants.find(item => item.id === person.id).cancelled, false);
    assert.equal(resolved.participants.find(item => item.id === person.id).revoked, true, 'old ticket stays revoked');
    assert.equal(resolved.reports.find(report => report.id === final.id).snapshot.metrics.cancellationReview, 1, 'resolving the participant does not rewrite a frozen report');
    await reports();
    assert.doesNotMatch(await (await startReportCreate(page)).innerText(), /취소 기록과 신청 상태가 다른/);
    await closeStep(page);
    const ended = await read(); ended.participants.find(item => item.id === person.id).cancelled = true; await save(ended);
    const event = (await f.harness.database.query('SELECT payload FROM events WHERE id=$1', [f.eventId])).rows[0].payload;
    event.stage = 'ENDED';
    await f.harness.database.query('UPDATE events SET payload=$2::jsonb WHERE id=$1', [f.eventId, JSON.stringify(event)]);
    await reports();
    known = await idsNow();
    make = await startReportCreate(page);
    assert.match(await make.innerText(), conflictNote);
    await make.getByRole('button', { name: '보고서 만들기', exact: true }).click();
    await page.locator('[data-step-dialog]').waitFor({ state: 'detached' });
    assert.equal((await reportId(known)).snapshot.metrics.cancellationReview, 1);
    assert.deepEqual(errors, []);
    // 2026-12-23: the slides are the client's document; the operator reads the frozen warnings beside them.
    assert.match(conflictScreen.screen, /취소 기록과 신청 상태가 다른 1명이 등록 집계에 포함돼 있습니다/, 'the saved report says it was frozen with a cancellation conflict');
    assert.match(oldScreen.screen, /취소 기록과 신청 상태를 확인한 결과가 저장되지 않았습니다/, 'an older saved report says the check was not recorded');
    for (const shown of [conflictScreen, oldScreen]) assert.doesNotMatch(shown.deck, /취소 기록/, 'the client document carries no internal warning');
    console.log('PASS: cancellation conflict is visible before and after freezing, with historical uncertainty');
  } finally { await browser?.close(); await f.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });

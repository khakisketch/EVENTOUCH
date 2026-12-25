'use strict';
// axe reads the screen, not the slide pictures: a slide is the report document in the owner's template colours (기획안 p87~104).
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const axe = require('axe-core').source;
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { openReportAnalysis, openEventClose, selectSavedReport, reportEditor, settleLayout } = require('./ui-journey-helpers.cjs');

async function main() {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a private EVENTOUCH_CAPTURE_ROOT');
  const out = path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'report-live-availability');
  prepareCaptureDir(out); process.env.TMPDIR = ensureRunTmpDir(out);
  const f = await startAuditFixture(); let browser;
  try {
    const read = async () => (await f.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0].payload;
    const save = async workspace => f.harness.database.query('UPDATE event_workspaces SET payload=$2::jsonb WHERE event_id=$1', [f.eventId, JSON.stringify(workspace)]);
    const send = async (command, payload) => f.helpers.requestJson(f.harness.baseUrl, `/api/events/${f.eventId}/commands`, {
      method: 'POST', cookie: f.manager.cookie, body: { commandId: crypto.randomUUID(), command, payload },
    });
    const created = await send('report.create', { title: '합성 공유 보고서' });
    assert.equal(created.status, 201);
    assert.equal((await send('report.publish', { id: created.json.report.id })).status, 200);
    const original = await read();
    const damaged = structuredClone(original);
    damaged.participants = { original: '참가자 원본' }; damaged.modules = { original: '콘텐츠 원본' };
    damaged.photos = { original: '사진 원본' }; damaged.booths = [{ name: '합성 부스', used: 'broken', capacity: 10 }];
    await save(damaged);
    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
    await context.addCookies([{ ...cookieForContext(f, 'manager'), url: f.baseUrl }]);
    const page = await context.newPage(); const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const url = `${f.baseUrl}/console/events/${f.eventId}/reports`;
    await page.goto(url, { waitUntil: 'networkidle' });
    // 2026-11-15 redesign: 결과 분석 is no longer a separate tab reached
    // through a handoff button — it is always visible in the rail beside
    // the report desk, inside the one 보고서 panel (reports-list).
    if (!process.argv.includes('--baseline')) {
      const reportList = page.locator('[data-workspace-section="reports-list"]');
      assert.equal(await reportList.getByRole('button', { name: '조회된 집계 보기', exact: true }).count(), 0, 'the handoff button is gone now that analysis is always visible');
      // With saved reports the analysis sits in the 「최근 결과 집계 확인」 fold under the report; open it like an operator does.
      const analysisPre = await openReportAnalysis(page);
      assert.match(await analysisPre.innerText(), /참가·입장 자료를 확인할 수 없어 집계를 표시할 수 없습니다/);
      await page.evaluate(axe);
      for (const width of [320, 390, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        await settleLayout(page);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, `horizontal overflow at ${width}px`);
        assert.deepEqual(await page.evaluate(async () => (await window.axe.run({ exclude: [['[data-slide-frame]']] })).violations.filter(v => ['serious','critical'].includes(v.impact)).map(v => v.id)), []);
        if (width !== 320) await page.screenshot({ path: path.join(out, `report-list-${width}.png`) });
      }
      const writes = [];
      page.on('request', request => { if (request.method() === 'POST' && request.url().includes('/commands')) writes.push(request.url()); });
      await page.reload({ waitUntil: 'networkidle' });
      assert.match(await (await openReportAnalysis(page)).innerText(), /참가·입장 자료를 확인할 수 없어 집계를 표시할 수 없습니다/, 'analysis is one fold away after reload, with no tab selection to lose');
      assert.equal(writes.length, 0, 'viewing analysis never writes or changes a frozen report');
    }
    const analysis = await openReportAnalysis(page);
    if (process.argv.includes('--baseline')) {
      await page.screenshot({ path: path.join(out, 'before-analysis-1280.png'), fullPage: true });
      assert.match(await analysis.innerText(), /취소 제외 등록\s+\d+\s+명/);
      assert.match(await analysis.innerText(), /누적 입장률/);
      assert.doesNotMatch(await analysis.innerText(), /확인할 수 없/);
      await openEventClose(page);
      assert.match(await page.innerText('body'), /승인 대기\s*0명/);
      await page.screenshot({ path: path.join(out, 'before-close-1280.png'), fullPage: true });
      console.log('REPRODUCED: malformed sources become zero in live analysis and event close');
      return;
    }
    assert.match(await analysis.innerText(), /참가.*확인할 수 없/);
    assert.doesNotMatch(await analysis.innerText(), /누적 입장률 \(%\)/);
    await analysis.locator('summary').filter({ hasText: '그룹·부스·프로그램별 상세 집계' }).click();
    const text = await analysis.innerText();
    assert.match(text, /부스.*확인할 수 없/);
    assert.match(text, /참여 프로그램.*확인할 수 없/);
    assert.match(text, /사진.*확인할 수 없/);
    assert.doesNotMatch(text, /승인 사진 0건|부스 데이터가 없습니다|참여 기록이 없습니다/);
    await page.evaluate(axe);
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await settleLayout(page);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
      assert.deepEqual(await page.evaluate(async () => (await window.axe.run({ exclude: [['[data-slide-frame]']] })).violations.filter(v => ['serious','critical'].includes(v.impact)).map(v => v.id)), []);
      if (width !== 320) await page.screenshot({ path: path.join(out, `after-analysis-${width}.png`), fullPage: true });
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    // 「행사 마감」 tab is drawn only while selected; the title's 「행사 마감 확인」 link is the way in.
    await openEventClose(page);
    assert.match(await page.innerText('body'), /마감.*확인할 수 없/);
    assert.doesNotMatch(await page.innerText('body'), /승인 대기\s*0명/);
    await page.screenshot({ path: path.join(out, 'after-close-1280.png'), fullPage: true });
    await page.getByRole('tab', { name: '보고서', exact: true }).click();
    assert.equal(await page.getByRole('button', { name: '보고서 만들기', exact: true }).first().isDisabled(), true);
    assert.match(await page.innerText('body'), /보고서를 만들 수 없/);
    assert.deepEqual(await read(), damaged, 'read and blocked actions preserve source data');
    // Saved reports are picked through the ink-underline switcher now, not a row list.
    await selectSavedReport(page, '합성 공유 보고서');
    assert.match(await page.innerText('body'), /최근 참가·입장 집계를 확인할 수 없어 저장된 보고서와 비교할 수 없습니다/);
    await page.getByRole('button', { name: '새 버전 만들기', exact: true }).click();
    assert.equal(await page.getByRole('radio', { name: '현재 집계를 새로 반영' }).isDisabled(), true);
    assert.equal(await page.getByRole('radio', { name: '이 보고서의 집계 유지' }).isChecked(), true);
    await page.getByRole('button', { name: '새 버전 만들기', exact: true }).click();
    await page.waitForFunction(() => document.body.textContent.includes('새 보고서 버전을 만들었습니다'));
    let afterCopy = await read();
    const copy = afterCopy.reports.find(report => report.parentId === created.json.report.id);
    assert.deepEqual(copy.snapshot, created.json.report.snapshot, 'the existing frozen report remains reusable');
    await selectSavedReport(page, /합성 공유 보고서.*작성 중/);
    // 2026-12-23 (owner 시안): the report form keeps only the title; 「슬라이드 편집」 opens it and 「수정 저장」 sits in the report bar.
    if (!await page.locator('#report-title').isVisible()) await page.getByRole('button', { name: '슬라이드 편집', exact: true }).first().click();
    await page.locator('#report-title').fill('합성 변경');
    // While saving the button reads 「저장 중입니다」, so its disappearance alone does not mean the save landed: wait for the answer.
    const [savedTitle] = await Promise.all([
      page.waitForResponse(response => response.url().endsWith(`/api/events/${f.eventId}/commands`) && response.request().postDataJSON()?.command === 'report.update'),
      page.getByRole('button', { name: '수정 저장', exact: true }).click(),
    ]);
    assert.equal(savedTitle.status(), 200);
    afterCopy = await read();
    assert.equal(afterCopy.reports.find(report => report.id === copy.id).title, '합성 변경');
    assert.deepEqual(afterCopy.reports.find(report => report.id === copy.id).snapshot, copy.snapshot, 'editing a draft leaves its frozen snapshot untouched');
    const partlyRepaired = structuredClone(afterCopy);
    partlyRepaired.participants = original.participants; partlyRepaired.modules = original.modules;
    partlyRepaired.booths = original.booths; partlyRepaired.photos = { original: '사진 원본' };
    await save(partlyRepaired);
    await page.reload({ waitUntil: 'networkidle' });
    // 결과 분석 is one fold away (최근 결과 집계 확인) while a saved report is open; no tab click is needed to reach it.
    await openReportAnalysis(page);
    assert.match(await analysis.innerText(), /취소 제외 등록\s+\d+\s+명/, 'available attendance remains visible');
    assert.match(await analysis.innerText(), /사진 자료를 확인할 수 없습니다/, 'partial availability is visible without expanding details');
    await analysis.locator('summary').filter({ hasText: '그룹·부스·프로그램별 상세 집계' }).click();
    assert.match(await analysis.innerText(), /사진.*확인할 수 없/);
    await page.screenshot({ path: path.join(out, 'after-partial-1280.png'), fullPage: true });
    assert.equal(await page.getByRole('button', { name: '보고서 만들기', exact: true }).first().isDisabled(), true);
    // Partial availability is visible in 결과 분석's own warning (attendance
    // stays shown; only the still-unavailable source says so), distinct from
    // the full-unavailability warning asserted below once nothing refreshes.
    assert.match(await analysis.innerText(), /다른 집계는 확인 가능한 자료를 표시합니다/, 'partial unavailability is distinguished from total unavailability');
    const reportList = page.locator('[data-workspace-section="reports-list"]');
    const bootstrapUrl = `**/api/events/${f.eventId}/bootstrap`;
    await page.route(bootstrapUrl, route => route.fulfill({ status: 503, body: 'unavailable' }));
    await page.getByRole('button', { name: '보고서 자료 다시 확인', exact: true }).click();
    // Opening a draft opens its inline editor (87fc62eb), which owns the refresh failure and says the typed input is kept; with the
    // editor closed the page-level message says the last read is shown. Either way the failed re-read is reported, not hidden.
    await page.getByText(/마지막으로 확인한 내용을 표시합니다|작성한 입력은 유지됩니다/).first().waitFor();
    await page.unroute(bootstrapUrl);
    const restored = await read(); restored.photos = original.photos; await save(restored);
    await page.getByRole('button', { name: '보고서 자료 다시 확인', exact: true }).click();
    await page.waitForFunction(() => [...document.querySelectorAll('button')].some(button => button.textContent.trim() === '보고서 만들기' && !button.disabled));
    await page.waitForFunction(() => !document.body.textContent.includes('사진 자료를 확인할 수 없'));
    assert.match(await analysis.innerText(), /취소 제외 등록\s+\d+\s+명/);
    // With saved reports and every source available the list-bar 보고서 만들기 is hidden (87fc62eb); the same create action is
    // 「보고서 추가」 in the folded 보고서 이력, which must be enabled again once the sources are back.
    const history = page.locator('details').filter({ has: page.locator('summary', { hasText: /^보고서 이력/ }) }).first();
    if (!await history.evaluate(el => el.open)) await history.locator('summary').click();
    assert.equal(await history.getByRole('button', { name: '보고서 추가', exact: true }).isEnabled(), true);
    assert.doesNotMatch(await reportList.innerText(), /자료를 확인할 수 없어 현재 집계로 보고서를 만들 수 없습니다/);
    for (const missing of ['participants', 'reportSourceAvailability']) {
      const bootstrap = `**/api/events/${f.eventId}/bootstrap`;
      await page.route(bootstrap, async route => {
        const response = await route.fetch(); const data = await response.json();
        delete data.state.workspaces[f.eventId][missing];
        await route.fulfill({ response, json: data });
      });
      await page.reload({ waitUntil: 'networkidle' });
      await openReportAnalysis(page);
      assert.match(await analysis.innerText(), /참가.*확인할 수 없/, `${missing} must not become zero`);
      assert.equal(await page.getByRole('button', { name: '보고서 만들기', exact: true }).first().isDisabled(), true);
      await page.unroute(bootstrap);
    }
    assert.deepEqual(errors, []);
    console.log('PASS: live partial availability, blocked unsafe close/create, restoration');
  } finally { await browser?.close(); await f.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });

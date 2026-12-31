'use strict';
// axe reads the screen, not the slide pictures: a slide is the report document in the owner's template colours (기획안 p87~104).
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const axe = require('axe-core').source;
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { openEventClose, atStep, closeStep, pickMenu, pressStep, reportBar, selectSavedReport, settleLayout } = require('./ui-journey-helpers.cjs');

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
    const writes = [];
    page.on('request', request => { if (request.method() === 'POST' && request.url().includes('/commands')) writes.push(request.postDataJSON()?.command); });
    const base = `${f.baseUrl}/console/events/${f.eventId}`;
    const inspect = async name => {
      await page.evaluate(axe);
      for (const width of [320, 390, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        await settleLayout(page);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, `${name}: horizontal overflow at ${width}px`);
        assert.deepEqual(await page.evaluate(async () => (await window.axe.run({ exclude: [['[data-slide-frame]']] })).violations.filter(v => ['serious','critical'].includes(v.impact)).map(v => v.id)), [], `${name} at ${width}px`);
        if (width !== 320) await page.screenshot({ path: path.join(out, `${name}-${width}.png`), fullPage: true });
      }
      await page.setViewportSize({ width: 1280, height: 900 });
    };

    // 1. 통계: 읽지 못한 자료를 0으로 보이지 않는다.
    const unread = page.getByText('참가자나 출입 기록을 다 읽지 못해 숫자를 보여 줄 수 없습니다.', { exact: false });
    await page.goto(`${base}/analysis`, { waitUntil: 'networkidle' });
    await unread.waitFor();
    assert.equal(await page.locator('[data-stat]').count(), 0, 'malformed sources never become zero on 통계');
    await inspect('stats-unreadable');

    // 2. 보고서: 무엇을 못 읽었는지 이름을 말하고 새로 만들기를 막는다. 저장된 보고서는 그대로 열린다.
    await page.goto(`${base}/reports`, { waitUntil: 'networkidle' });
    const warning = page.getByText(/자료를 확인할 수 없어 새 보고서를 만들 수 없습니다/).first();
    await warning.waitFor();
    for (const source of ['참가', '사진', '부스']) assert.match(await warning.innerText(), new RegExp(source), `${source} is named`);
    await inspect('report-unreadable');
    await pickMenu(reportBar(page), '보고서 설정');
    assert.equal(await (await atStep(page, 'settings')).getByRole('button', { name: '지금 숫자로 새로 만들기', exact: true }).isDisabled(), true);
    await closeStep(page);

    // 3. 행사 마감: 남은 일을 다 안다고 말하지 않는다.
    await openEventClose(page);
    const end = await atStep(page, 'end');
    assert.match(await end.innerText(), /읽지 못한 것이 있어, 남은 일을 다 확인하지 못했습니다/);
    await page.screenshot({ path: path.join(out, 'close-unreadable-1280.png') });
    await end.getByRole('button', { name: '취소', exact: true }).click();
    assert.deepEqual(writes, [], 'looking never writes');
    assert.deepEqual(await read(), damaged, 'read and blocked actions preserve source data');

    // 4. 잠긴 보고서는 제 숫자 그대로 옮겨 새로 고칠 수 있다. 지금 숫자는 읽지 못했으므로 고를 수 없다.
    await reportBar(page).getByRole('button', { name: '새로 만들어 고치기', exact: true }).click();
    const again = await atStep(page, 'again');
    assert.equal(await again.locator('[data-choice="current"]').isDisabled(), true);
    await again.locator('[data-choice="snapshot"]').click();
    await page.getByText('보고서를 만들었습니다.', { exact: true }).waitFor();
    let afterCopy = await read();
    const copy = afterCopy.reports.find(report => report.parentId === created.json.report.id);
    assert.deepEqual(copy.snapshot, created.json.report.snapshot, 'the existing frozen report remains reusable');
    await page.locator('#report-title').fill('합성 변경');
    // While saving the button is busy, so its disappearance alone does not mean the save landed: wait for the answer.
    const [savedTitle] = await Promise.all([
      page.waitForResponse(response => response.url().endsWith(`/api/events/${f.eventId}/commands`) && response.request().postDataJSON()?.command === 'report.update'),
      page.getByRole('button', { name: '수정 저장', exact: true }).click(),
    ]);
    assert.equal(savedTitle.status(), 200);
    afterCopy = await read();
    assert.equal(afterCopy.reports.find(report => report.id === copy.id).title, '합성 변경');
    assert.deepEqual(afterCopy.reports.find(report => report.id === copy.id).snapshot, copy.snapshot, 'editing a draft leaves its frozen snapshot untouched');
    await selectSavedReport(page, '합성 공유 보고서');
    await page.getByRole('heading', { name: '합성 공유 보고서', exact: true }).waitFor();
    await selectSavedReport(page, '합성 변경');
    await page.waitForFunction(() => document.getElementById('report-title')?.value === '합성 변경');

    // 5. 일부만 돌아왔을 때: 읽은 숫자는 보이고, 못 읽은 것만 이름을 말하며 만들기를 막는다.
    const partlyRepaired = structuredClone(afterCopy);
    partlyRepaired.participants = original.participants; partlyRepaired.modules = original.modules;
    partlyRepaired.booths = original.booths; partlyRepaired.photos = { original: '사진 원본' };
    await save(partlyRepaired);
    await page.goto(`${base}/analysis`, { waitUntil: 'networkidle' });
    await page.locator('[data-stat="entered"]').waitFor();
    assert.equal(await unread.count(), 0, 'available attendance remains visible');
    await page.goto(`${base}/reports`, { waitUntil: 'networkidle' });
    await warning.waitFor();
    assert.match(await warning.innerText(), /^사진 자료를 확인할 수 없어/, 'only the source that is still broken is named');
    await page.screenshot({ path: path.join(out, 'report-partial-1280.png'), fullPage: true });

    // 6. 다시 읽기에 실패하면 실패했다고 말하고, 마지막으로 읽은 것을 남긴다.
    const bootstrap = `**/api/events/${f.eventId}/bootstrap`;
    const refresh = page.getByRole('button', { name: '보고서 자료 다시 확인', exact: true });
    await page.route(bootstrap, route => route.fulfill({ status: 503, body: 'unavailable' }));
    await refresh.click();
    await page.getByText(/마지막으로 확인한 내용을 보이고 있습니다/).first().waitFor();
    assert.equal(await page.locator('#report-title').inputValue(), '합성 변경', 'the open report stays');
    await page.unroute(bootstrap);
    const restored = await read(); restored.photos = original.photos; await save(restored);
    await refresh.click();
    await warning.waitFor({ state: 'detached' });
    await pickMenu(reportBar(page), '보고서 설정');
    await pressStep(page, 'settings', '지금 숫자로 새로 만들기');
    assert.equal(await (await atStep(page, 'make')).getByRole('button', { name: '보고서 만들기', exact: true }).isEnabled(), true, 'creation is back once every source is');
    await closeStep(page);

    // 7. 옛 서버가 필요한 값을 주지 않아도 0으로 보이지 않는다.
    for (const missing of ['participants', 'reportSourceAvailability']) {
      await page.route(bootstrap, async route => {
        const response = await route.fetch(); const data = await response.json();
        delete data.state.workspaces[f.eventId][missing];
        await route.fulfill({ response, json: data });
      });
      await page.goto(`${base}/analysis`, { waitUntil: 'networkidle' });
      await unread.waitFor();
      assert.equal(await page.locator('[data-stat]').count(), 0, `${missing} must not become zero`);
      await page.goto(`${base}/reports`, { waitUntil: 'networkidle' });
      await warning.waitFor();
      await page.unroute(bootstrap);
    }
    assert.deepEqual(errors, []);
    console.log('PASS: live partial availability, blocked unsafe close/create, restoration');
  } finally { await browser?.close(); await f.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });

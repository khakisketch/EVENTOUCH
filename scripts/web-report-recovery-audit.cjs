'use strict';
// axe reads the screen, not the slide pictures: a slide is the report document in the owner's template colours (기획안 p87~104).
// 답이 끊겨도 보고서는 한 번만 만들어지고 저장된다. 두 사람이 함께 고치면 덮어쓰지 않고, 고치던 글을 남긴 채 묻는다.
// 모두 합성 자료다. 숫자가 바뀐 채 만드는 것은 report-cancellation-review, PDF와 사진은 report-export-scope가 본다.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const axeSource = require('axe-core').source;
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { reportCreated, settleLayout, startReportCreate } = require('./ui-journey-helpers.cjs');
const { floorplanPng } = require('../tests/helpers/floorplan-image.cjs');
const railOf = (page) => page.getByRole('navigation', { name: '슬라이드 목록' }).getByRole('listitem');
const stageOf = (page) => page.locator('section[aria-label*="쪽 "]');
let phase = 'setup';

async function main() {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a private EVENTOUCH_CAPTURE_ROOT');
  const out = path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'report-recovery');
  prepareCaptureDir(out);
  process.env.TMPDIR = ensureRunTmpDir(out);
  const fixture = await startAuditFixture();
  let browser, page;
  try {
    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await context.addCookies([{ ...cookieForContext(fixture, 'manager'), url: fixture.baseUrl }]);
    page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const one = async (table, id) => (await fixture.harness.database.query(`SELECT payload FROM ${table} WHERE ${table === 'events' ? 'id' : 'event_id'}=$1`, [id])).rows[0].payload;
    const reports = async () => (await one('event_workspaces', fixture.eventId)).reports ?? [];
    const madeTitle = `${(await one('events', fixture.eventId)).name} 결과 보고서`;

    // lost: 서버는 처리했는데 답이 끊겼다. wrong: 알아볼 수 없는 답이 왔다. refused: 다시 물었더니 거절당했다(서버에 닿지 않는다). unsent: 가다가 끊겨 서버에 닿지 않았다. slow: 답이 release()까지 늦는다.
    let answers = [], release = null;
    const sent = { 'report.create': [], 'report.update': [] };
    await page.route('**/api/events/*/commands', async (route) => {
      const body = route.request().method() === 'POST' ? route.request().postDataJSON() : null;
      if (!Object.hasOwn(sent, body?.command)) return route.continue();
      sent[body.command].push(body.commandId);
      const answer = answers.shift();
      if (answer === 'refused') return route.fulfill({ status: 403, contentType: 'application/json', body: '{"error":"접근을 확인하세요"}' });
      if (!answer) return route.continue();
      if (answer === 'unsent') return route.abort('failed');
      if (answer === 'slow') { const reply = await route.fetch(); await new Promise((done) => { release = done; }); return route.fulfill({ response: reply }); }
      assert.ok((await route.fetch()).ok(), `${body.command} is applied before its answer is spoiled`);
      return answer === 'lost' ? route.abort('failed') : route.fulfill({ status: 200, contentType: 'application/json', body: '{"report":{"id":"wrong"}}' });
    });
    const recovery = page.getByRole('region', { name: '보고서 처리 확인 필요', exact: true });
    const press = (name) => recovery.getByRole('button', { name, exact: true }).click();
    const title = page.getByRole('textbox', { name: '보고서 제목', exact: true });
    const save = page.getByRole('button', { name: '수정 저장', exact: true });
    const looksRight = async (name) => {
      for (const width of [390, 1280]) {
        await page.setViewportSize({ width, height: 844 }); await settleLayout(page);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, `${name}: nothing is wider than ${width}`);
        await page.screenshot({ path: path.join(out, `${name}-${width}.png`) });
      }
      await page.evaluate(axeSource);
      assert.deepEqual(await page.evaluate(async () => (await window.axe.run({ exclude: [['[data-slide-frame]']] })).violations
        .filter((item) => ['serious', 'critical'].includes(item.impact)).map((item) => item.id)), [], `${name}: accessibility`);
    };

    /** 저장을 누른 순간부터 다시 받아 온 뒤까지 제목 칸에 보인 것 전부. 다시 받아 오는 답은 일부러 늦춘다. */
    const shownWhileSaving = async () => {
      const again = new RegExp(`/api/events/${fixture.eventId}/bootstrap(\\?.*)?$`);
      await page.route(again, async (route) => { await new Promise((done) => setTimeout(done, 600)); await route.continue(); });
      await page.evaluate(() => {
        const shown = []; window.__shown = shown;
        const look = () => { if (window.__shown !== shown) return; const now = document.getElementById('report-title')?.value ?? '(칸이 닫힘)'; if (shown.at(-1) !== now) shown.push(now); requestAnimationFrame(look); };
        look();
      });
      await Promise.all([page.waitForResponse((reply) => again.test(reply.url())), save.click()]);
      await settleLayout(page);
      await page.unroute(again);
      return page.evaluate(() => { const shown = window.__shown; window.__shown = null; return shown; });
    };

    phase = 'a report whose answer was lost, then refused';
    await page.goto(`${fixture.baseUrl}/console/events/${fixture.eventId}/reports`, { waitUntil: 'networkidle' });
    const atFirst = (await reports()).length;
    answers = ['lost', 'refused'];
    await (await startReportCreate(page)).getByRole('button', { name: '보고서 만들기', exact: true }).click();
    await recovery.waitFor();
    assert.equal(await page.locator('[data-step-dialog]').count(), 0, 'the window closes and the question stays on the page');
    await looksRight('unconfirmed');
    await press('같은 요청 다시 시도');
    await recovery.getByRole('alert').filter({ hasText: '결과를 아직 확인하지 못했습니다' }).waitFor();
    await press('같은 요청 다시 시도');
    await recovery.waitFor({ state: 'detached' });
    await reportCreated(page, madeTitle);
    assert.deepEqual([sent['report.create'].length, new Set(sent['report.create']).size, (await reports()).length], [3, 1, atFirst + 1], 'asked three times with one number, made once');

    phase = 'a report whose answer made no sense is looked up, not made again';
    answers = ['wrong'];
    await (await startReportCreate(page)).getByRole('button', { name: '보고서 만들기', exact: true }).click();
    await recovery.waitFor();
    await press('서버 처리 확인');
    await recovery.waitFor({ state: 'detached' });
    assert.deepEqual([sent['report.create'].length, (await reports()).length], [4, atFirst + 2]);
    const draft = sent['report.create'].at(-1), read = async () => (await reports()).find((report) => report.id === draft);
    // 두 보고서의 이름이 같다: 앞의 보고서가 그대로 열려 있으면 모르고 그것을 고치게 된다.
    await page.waitForFunction((id) => window.location.hash === `#report-${id}` && document.getElementById('report-title'), draft, { timeout: 8000 });

    phase = 'an edit whose answer was lost is saved once';
    answers = ['lost'];
    await title.fill('답이 끊긴 제목');
    await save.click();
    await recovery.waitFor();
    assert.equal(await title.inputValue(), '답이 끊긴 제목', 'what was typed stays');
    await press('서버 처리 확인');
    await recovery.waitFor({ state: 'detached' });
    await reportCreated(page, '답이 끊긴 제목');
    assert.deepEqual([sent['report.update'].length, (await read()).title, (await read()).version], [1, '답이 끊긴 제목', 2]);

    phase = 'sending the same save again, or giving up on it, leaves the report open to edit';
    answers = ['lost'];
    await title.fill('다시 보낸 제목');
    await save.click();
    await recovery.waitFor();
    await press('같은 요청 다시 시도');
    await recovery.waitFor({ state: 'detached' });
    await page.locator('[data-report-bar] [role="status"]').filter({ hasText: '저장됨' }).waitFor();
    assert.deepEqual([await title.inputValue(), (await read()).title, (await read()).version], ['다시 보낸 제목', '다시 보낸 제목', 3]);
    answers = ['unsent'];
    await title.fill('보내지 못한 제목');
    await save.click();
    await recovery.waitFor();
    await press('확인 전 그만두기');
    await page.getByRole('button', { name: '확인 그만두기', exact: true }).click();
    await recovery.waitFor({ state: 'detached' });
    await reportCreated(page, '다시 보낸 제목');
    assert.deepEqual([await title.isEditable(), (await read()).version], [true, 3], 'nothing was saved and the report can be edited at once');

    phase = 'a reload keeps the question but never the words';
    answers = ['wrong'];
    await title.fill('새로고침 전에 적은 제목');
    await save.click();
    await recovery.waitFor();
    const kept = await page.evaluate(() => JSON.stringify([{ ...sessionStorage }, { ...localStorage }]));
    assert.ok(kept.includes('report.update') && !kept.includes('새로고침 전에 적은 제목'), 'only the request number is kept in the browser');
    page.once('dialog', (dialog) => dialog.accept());
    await page.reload({ waitUntil: 'networkidle' });
    const leftover = page.getByRole('region', { name: '처리 결과 확인' });
    await leftover.getByRole('button', { name: '서버 처리 확인' }).click();
    await leftover.getByRole('status').filter({ hasText: '서버에 반영된 것을 확인했습니다' }).waitFor();
    assert.equal(await leftover.getByRole('button', { name: '서버 처리 확인' }).count(), 0, 'nothing is left to look up');
    assert.deepEqual([sent['report.update'].length, (await read()).title, (await read()).version], [5, '새로고침 전에 적은 제목', 4]);

    phase = 'two people change one report';
    await page.goto(`${fixture.baseUrl}/console/events/${fixture.eventId}/reports#report-${draft}`, { waitUntil: 'networkidle' });
    await reportCreated(page, '새로고침 전에 적은 제목');
    const elsewhere = async (payload) => {
      const result = await fixture.helpers.requestJson(fixture.harness.baseUrl, `/api/events/${fixture.eventId}/commands`, {
        method: 'POST', cookie: fixture.manager.cookie, body: { commandId: crypto.randomUUID(), command: 'report.update', payload: { id: draft, ...payload } },
      });
      assert.ok(result.status >= 200 && result.status < 300, `the other person's save: ${result.status}`);
    };
    for (const [mine, theirs, answer] of [['내가 적은 제목', '다른 사람의 제목', '내가 고친 것 쓰기'], ['또 고친 제목', '다른 사람의 둘째 제목', '먼저 저장한 것으로 맞추기']]) {
      const keepMine = answer === '내가 고친 것 쓰기';
      await title.fill(mine);
      await elsewhere({ title: theirs });
      // 화면이 먼저 알아차리면 저장 버튼이 잠기고, 아니면 서버가 409로 거절한다. 어느 쪽이든 덮어쓰지 않는다.
      if (await save.isEnabled()) await save.click({ timeout: 3000 }).catch(() => {});
      await page.getByText('다른 사람이 이 보고서를 먼저 저장했습니다. 고치던 내용은 그대로 남아 있습니다.', { exact: true }).waitFor();
      await page.getByText(`먼저 저장한 것 · ${theirs}`, { exact: true }).waitFor();
      await page.getByText(`내가 고친 것 · ${mine}`, { exact: true }).waitFor();
      assert.deepEqual([await title.inputValue(), await save.isDisabled(), (await read()).title], [mine, true, theirs], 'nothing is overwritten and nothing typed is lost');
      if (keepMine) await looksRight('two-people');
      await page.getByRole('button', { name: answer, exact: true }).click();
      await page.waitForFunction((want) => document.getElementById('report-title')?.value === want, keepMine ? mine : theirs);
      if (!keepMine) continue;
      assert.deepEqual(await shownWhileSaving(), [mine], 'the old words never come back for a moment, and the box stays open to keep typing');
      await page.locator('[data-report-bar] [role="status"]').filter({ hasText: '저장됨' }).waitFor();
      assert.equal((await read()).title, mine);
    }
    assert.equal(await save.isDisabled(), true, 'after taking the other save there is nothing left to save');
    assert.equal((await reports()).length, atFirst + 2);

    phase = 'a photo that finishes while the report is being saved waits for the next save';
    await railOf(page).filter({ hasText: '키 비주얼' }).first().getByRole('button').first().click();
    // While it is being saved the slide cannot be edited, so the picture itself is looked for.
    const cell = stageOf(page).locator('[data-kind="image"][data-edit]').first(), pictures = stageOf(page).locator('[data-kind="image"] img'), had = await pictures.count();
    let uploaded; const landed = new Promise((done) => { uploaded = done; });
    const files = new RegExp(`/api/events/${fixture.eventId}/files(\\?.*)?$`);
    await page.route(files, async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      const reply = await route.fetch(); await landed; return route.fulfill({ response: reply });
    });
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), cell.click()]);
    await chooser.setFiles({ name: 'synthetic.png', mimeType: 'image/png', buffer: floorplanPng() });
    await page.getByText('사진을 올리고 있습니다…', { exact: true }).waitFor();
    answers = ['slow'];
    await title.fill('사진이 올라오는 동안 저장한 제목');
    await save.click();
    for (let i = 0; i < 100 && !release; i += 1) await page.waitForTimeout(100);
    uploaded();
    await pictures.nth(had).waitFor();
    release();
    await page.waitForFunction(() => ![...document.querySelectorAll('button')].some((button) => button.textContent.trim() === '저장 중입니다'));
    const withPhoto = async () => JSON.stringify((await read()).slides).includes('"fileId"');
    assert.deepEqual([(await read()).title, await withPhoto()], ['사진이 올라오는 동안 저장한 제목', false]);
    await settleLayout(page);
    assert.deepEqual([await pictures.count(), await save.isEnabled()], [had + 1, true], 'the photo is still on the slide and still to be saved');
    await save.click();
    await page.locator('[data-report-bar] [role="status"]').filter({ hasText: '저장됨' }).waitFor();
    assert.equal(await withPhoto(), true);
    await page.unroute(files);

    assert.deepEqual(errors, []);
    fs.writeFileSync(path.join(out, 'verification.json'), JSON.stringify({ outcome: 'passed', syntheticOnly: true, sameRequestRetried: true, statusOnlyLookup: true, noReportTextPersisted: true, concurrentSaveAsked: true }, null, 2), { mode: 0o600 });
    console.log('Reports: a lost answer never makes or saves anything twice, and two people never overwrite each other');
  } catch (error) {
    if (page) await page.screenshot({ path: path.join(out, 'failure.png'), fullPage: true }).catch(() => {});
    throw error;
  } finally {
    if (browser) await browser.close();
    await fixture.close();
  }
}
main().catch((error) => { console.error(`Failed phase: ${phase}`, error); process.exitCode = 1; });

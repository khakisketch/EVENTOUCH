'use strict';
// axe reads the screen, not the slide pictures: a slide is the report document in the owner's template colours (기획안 p87~104).

// Frozen report rendering and print: genuine empty data differs from fields
// absent in an old or damaged synthetic snapshot. Never targets real data.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const axe = require('axe-core').source;
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { startReportCreate, pickMenu, reportBar, atStep, closeStep, printedDeckText, settleLayout } = require('./ui-journey-helpers.cjs');

async function main() {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a private EVENTOUCH_CAPTURE_ROOT');
  const out = path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'report-data-availability');
  prepareCaptureDir(out); process.env.TMPDIR = ensureRunTmpDir(out);
  const f = await startAuditFixture(); let browser;
  try {
    const read = async () => (await f.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0].payload;
    const save = async workspace => f.harness.database.query('UPDATE event_workspaces SET payload=$2::jsonb WHERE event_id=$1', [f.eventId, JSON.stringify(workspace)]);
    const workspace = await read();
    workspace.modules = []; workspace.booths = []; workspace.photos = []; workspace.responses = [];
    await save(workspace);
    const create = async (title, sections = ['overview','attendance','programs','survey','photos']) => {
      const result = await f.helpers.requestJson(f.harness.baseUrl, `/api/events/${f.eventId}/commands`, {
        method: 'POST', cookie: f.manager.cookie, body: { commandId: crypto.randomUUID(), command: 'report.create', payload: { title, sections } },
      });
      assert.equal(result.status, 201); return result.json.report;
    };
    const empty = await create('합성 빈 보고서');
    assert.deepEqual([empty.snapshot.programs, empty.snapshot.booths, empty.snapshot.survey, empty.snapshot.photos], [[],[],[],[]]);
    const legacy = await create('합성 이전 보고서');
    const mixed = await create('합성 일부 확인 보고서');
    const overview = await create('합성 요약 전용 보고서', ['overview']);
    const changed = await read(); const old = changed.reports.find(item => item.id === legacy.id);
    delete old.snapshot.metrics; delete old.snapshot.programs; delete old.snapshot.booths;
    delete old.snapshot.survey; delete old.snapshot.photos;
    delete old.snapshot.programList; delete old.snapshot.satisfaction; delete old.snapshot.registration; delete old.snapshot.checkouts;
    delete old.slides; // a report saved before slides existed builds its deck from the frozen snapshot
    const partial = changed.reports.find(item => item.id === mixed.id).snapshot;
    partial.metrics = { total: '손상', checked: null, inside: 0, rate: 101, attendanceReview: 0, attendanceReviewVersion: 2 };
    partial.groups = [null, { name: '합성 게스트', count: 0 }];
    partial.programs = [{ name: '합성 질문', responses: 2 }, null, { name: '', responses: null }];
    partial.booths = '손상';
    partial.survey = [{ name: '합성 만족도', count: 1, average: 'NaN', questions: [null, { name: '진행 만족', count: null, average: null }] }];
    partial.photos = [null, { image: null, caption: '합성 사진 설명' }];
    delete changed.reports.find(item => item.id === mixed.id).slides;
    await save(changed);
    const frozen = JSON.stringify((await read()).reports);
    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
    await context.addCookies([{ ...cookieForContext(f, 'manager'), url: f.baseUrl }]);
    const page = await context.newPage(); const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await context.addInitScript(() => { window.print = () => { window.__printed = true; }; });
    const open = async report => {
      await page.goto(`${f.baseUrl}/console/events/${f.eventId}/reports#report-${report.id}`, { waitUntil: 'networkidle' });
      // 펴 둔 보고서의 제목은 바로 고칠 수 있는 칸이다.
      await page.waitForFunction((title) => document.getElementById('report-title')?.value === title, report.title);
    };
    const noOverflowAndAxe = async () => {
      await page.evaluate(axe);
      for (const width of [320, 390, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        await settleLayout(page);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, `horizontal overflow at ${width}px`);
        assert.deepEqual(await page.evaluate(async () => (await window.axe.run({ exclude: [['[data-slide-frame]']] })).violations.filter(v => ['serious','critical'].includes(v.impact)).map(v => v.id + ' ' + JSON.stringify(v.nodes.map(n => n.target)))), []);
        if (width !== 320) await page.screenshot({ path: path.join(out, `saved-${width}.png`) });
      }
    };
    await open(empty);
    const emptyDeck = await printedDeckText(page);
    assert.match(emptyDeck, /기록된 부스가 없습니다/);
    assert.match(emptyDeck, /0명\s*전체 참가자|\d+명\s*전체 참가자/);
    await open(legacy);
    const legacyDeck = await printedDeckText(page);
    for (const label of ['전체 참가자', '사전등록 참가자', 'QR 체크인 참가자']) assert.match(legacyDeck, new RegExp(`-\\s*${label}`), `${label} is unknown, not zero`);
    await noOverflowAndAxe();
    await open(mixed);
    const mixedDeck = await printedDeckText(page);
    for (const label of ['전체 참가자', 'QR 체크인 참가자']) assert.match(mixedDeck, new RegExp(`-\\s*${label}`), `damaged ${label} is unknown`);
    assert.equal(JSON.stringify((await read()).reports), frozen, 'viewing and printing must not change the frozen reports');
    await page.setViewportSize({ width: 1280, height: 900 });

    // A damaged source must not become a new, apparently empty frozen report.
    const damaged = await read();
    const savedPhotos = damaged.photos;
    damaged.photos = { original: '복구할 사진 자료' };
    await page.goto(`${f.baseUrl}/console/events/${f.eventId}/reports`, { waitUntil: 'networkidle' });
    const step = await startReportCreate(page); // 새 보고서는 가운데 창에서 숫자를 보고 만든다
    const count = async () => (await read()).reports.length;
    const before = await count();
    // Corrupt after the dialog was opened: the authoritative write guard must
    // still catch a change newer than the client-side availability projection.
    await save(damaged);
    await step.getByRole('button', { name: '보고서 만들기', exact: true }).click();
    const failure = step.getByRole('alert').filter({ hasText: '사진 자료를 확인할 수 없어 보고서를 만들 수 없습니다' });
    await failure.waitFor(); // 창은 열린 채로 까닭을 말한다
    assert.deepEqual((await read()).photos, damaged.photos, 'the unavailable source remains untouched');
    assert.equal(await count(), before, 'a refused report is not saved');
    await page.evaluate(axe);
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await settleLayout(page);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, `horizontal overflow at ${width}px: ${await page.evaluate(() => (() => { const chain = []; for (let el = document.querySelector('details[class*=reportHistory]'); el && el !== document.body; el = el.parentElement) chain.push(`${el.tagName}.${String(el.className).slice(0, 30)}:${Math.round(el.getBoundingClientRect().width)}:${getComputedStyle(el).display}`); return chain.join(' < '); })())}`);
      assert.deepEqual(await page.evaluate(async () => (await window.axe.run({ exclude: [['[data-slide-frame]']] })).violations.filter(v => ['serious','critical'].includes(v.impact)).map(v => v.id + ' ' + JSON.stringify(v.nodes.map(n => n.target)))), []);
      if (width !== 320) {
        await failure.scrollIntoViewIfNeeded();
        await page.screenshot({ path: path.join(out, `source-unavailable-${width}.png`) });
      }
    }
    await closeStep(page);
    await page.setViewportSize({ width: 1280, height: 900 });
    // 다시 읽으면 화면이 무엇을 못 읽었는지 말하고, 만들기를 막는다.
    await page.reload({ waitUntil: 'networkidle' });
    const warning = page.getByText(/^사진 자료를 확인할 수 없어 새 보고서를 만들 수 없습니다/);
    await warning.waitFor();
    await pickMenu(reportBar(page), '보고서 설정');
    assert.equal(await (await atStep(page, 'settings')).getByRole('button', { name: '지금 숫자로 새로 만들기', exact: true }).isDisabled(), true);
    await closeStep(page);
    const repaired = await read(); repaired.photos = savedPhotos; await save(repaired);
    await page.getByRole('button', { name: '보고서 자료 다시 확인', exact: true }).click();
    await warning.waitFor({ state: 'detached' });
    await (await startReportCreate(page)).getByRole('button', { name: '보고서 만들기', exact: true }).click();
    await page.locator('[data-step-dialog]').waitFor({ state: 'detached' });
    assert.equal(await count(), before + 1, 'one new report after the source is back');
    assert.deepEqual((await read()).reports.at(-1).snapshot.photos.length > 0, savedPhotos.some(photo => photo.status === 'APPROVED'), 'the new report holds the repaired photos');
    assert.deepEqual(errors, []);
    // 2026-12-23: an unreadable stored value is never shown as "none"; the operator reads which ones beside the slides.
    await page.unrouteAll();
    await page.setViewportSize({ width: 1280, height: 900 });
    assert.doesNotMatch(legacyDeck, /기록된 부스가 없습니다/, 'unreadable stored booths must not print as "no booths"');
    assert.doesNotMatch(mixedDeck, /기록된 부스가 없습니다/, 'damaged stored booths must not print as "no booths"');
    await open(legacy);
    const screen = await page.locator('body').innerText();
    for (const fact of [/저장된 참가·입장 집계를 확인할 수 없/, /저장된 이벤트와 부스 정보를 확인할 수 없/, /저장된 만족도 정보를 확인할 수 없/, /저장된 승인 사진 정보를 확인할 수 없/]) assert.match(screen, fact);
    await open(mixed);
    const mixedScreen = await page.locator('body').innerText();
    for (const fact of [/취소 기록과 신청 상태를 확인한 결과가 저장되지 않았/, /저장된 이벤트와 부스 정보를 확인할 수 없/, /저장된 승인 사진 정보를 확인할 수 없/]) assert.match(mixedScreen, fact);
    await open(empty);
    assert.doesNotMatch(await page.locator('body').innerText(), /저장된 .*확인할 수 없|저장되지 않았/, 'an intact report carries no warning');
    console.log('PASS: empty versus unavailable snapshots, frozen data, print and damaged source recovery');
  } finally { await browser?.close(); await f.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });

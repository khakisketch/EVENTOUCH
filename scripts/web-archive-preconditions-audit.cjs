'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const crypto = require('node:crypto');
const axe = require('axe-core').source;
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { atStep, closeStep, openEventClose, settleLayout, waitForStep } = require('./ui-journey-helpers.cjs');
async function main() {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a private EVENTOUCH_CAPTURE_ROOT');
  const out = path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'archive-preconditions');
  prepareCaptureDir(out); process.env.TMPDIR = ensureRunTmpDir(out);
  const f = await startAuditFixture(); let browser;
  try {
    const read = async () => (await f.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0].payload;
    const save = async workspace => f.harness.database.query('UPDATE event_workspaces SET payload=$2::jsonb, revision=revision+1 WHERE event_id=$1', [f.eventId, JSON.stringify(workspace)]);
    const event = (await f.harness.database.query('SELECT payload FROM events WHERE id=$1', [f.eventId])).rows[0].payload;
    event.stage = 'ENDED'; await f.harness.database.query('UPDATE events SET payload=$2::jsonb WHERE id=$1', [f.eventId, JSON.stringify(event)]);
    const source = await read(); const modules = source.modules, participants = source.participants, checks = source.checks;
    source.modules = { original: '합성 참여 이벤트 원본' }; source.registrationOpen = false; await save(source);
    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
    await context.addCookies([{ ...cookieForContext(f, 'manager'), url: f.baseUrl }]);
    const page = await context.newPage(); const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const eventPath = `${f.baseUrl}/console/events/${f.eventId}`;
    const reports = () => page.goto(`${eventPath}/reports`, { waitUntil: 'networkidle' });
    const setStage = async stage => { event.stage = stage; await f.harness.database.query('UPDATE events SET payload=$2::jsonb, revision=revision+1 WHERE id=$1', [f.eventId, JSON.stringify(event)]); };
    // 보관은 결과 보고서의 「행사 보관」에서만 시작한다. 읽지 못한 기록이 있으면 「보관하기」가 없다.
    const openArchive = async () => { await reports(); await openEventClose(page); return atStep(page, 'archive'); };
    const archiveOffered = async step => (await step.getByRole('button', { name: '보관하기', exact: true }).count()) > 0;
    const refused = /지금은 행사를 보관할 수 없습니다/;
    let step = await openArchive();
    assert.equal(await archiveOffered(step), false, 'unreadable program state does not offer the archive move');
    assert.match(await step.innerText(), refused);
    await page.evaluate(axe);
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 900 }); await settleLayout(page);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
      assert.deepEqual(await page.evaluate(async () => (await window.axe.run()).violations.filter(v => ['serious','critical'].includes(v.impact)).map(v => v.id)), []);
      if (width !== 320) await page.screenshot({ path: path.join(out, `archive-refused-${width}.png`), fullPage: true });
    }
    await closeStep(page);
    // 진행 중인 행사를 마감할 때도, 읽지 못한 것이 있으면 남은 일이 없다고 말하지 않는다.
    await setStage('LIVE'); await reports(); await openEventClose(page);
    assert.equal(await waitForStep(page, ['pending', 'end']), 'end');
    assert.match(await (await atStep(page, 'end')).innerText(), /읽지 못한 것이 있어, 남은 일을 다 확인하지 못했습니다/);
    await closeStep(page); await setStage('ENDED');
    const damaged = await read(); damaged.participants = { original: '합성 참가자 원본' }; await save(damaged);
    await page.goto(`${f.baseUrl}/console/events/${f.eventId}`, { waitUntil: 'networkidle' });
    assert.match(await page.innerText('body'), /읽지 못한 자료가 있어 할 일이/);
    assert.doesNotMatch(await page.innerText('body'), /지금 할 일이 없습니다/, 'missing data never reads as an all-clear');
    assert.match(await page.innerText('body'), /확인 불가/, 'an unreadable number is never shown as zero');
    assert.match(await page.innerText('body'), /출입 기록을 읽지 못했습니다/);
    assert.equal(await page.getByRole('progressbar').count(), 0);
    await page.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 0); });
    await page.evaluate(axe);
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
      assert.deepEqual(await page.evaluate(async () => (await window.axe.run()).violations.filter(v => ['serious','critical'].includes(v.impact)).map(v => v.id)), []);
      if (width !== 320) await page.screenshot({ path: path.join(out, `overview-unavailable-${width}.png`), fullPage: true });
    }
    await page.goto(`${f.baseUrl}/console/events/${f.eventId}/analysis`, { waitUntil: 'networkidle' });
    assert.match(await page.innerText('body'), /참가자나 출입 기록을 다 읽지 못해 숫자를 보여 줄 수 없습니다/);
    await page.goto(`${f.baseUrl}/console/events/${f.eventId}/participants`, { waitUntil: 'networkidle' });
    assert.match(await page.innerText('body'), /참가자 명단을 (완전히 )?확인할 수 없습니다/);
    assert.doesNotMatch(await page.innerText('body'), /아직 등록된 참가자가 없습니다/);
    await page.screenshot({ path: path.join(out, 'participants-unavailable-1280.png'), fullPage: true });
    damaged.participants = participants; damaged.modules = modules; damaged.checks = null; await save(damaged);
    await page.getByRole('button', { name: /다시 불러오기/ }).click();
    const selected = page.getByRole('checkbox', { name: `${participants[0].name} 고르기`, exact: true }).first();
    await selected.check();
    // 내보내기는 명단의 ⋯ 안에 있다.
    const exports = async () => {
      await page.getByRole('button', { name: '명단 더 보기', exact: true }).click();
      const states = [];
      for (const name of [/^엑셀 내보내기/, /^CSV 내보내기/]) states.push(await page.getByRole('menuitem', { name }).isEnabled());
      await page.keyboard.press('Escape');
      return states;
    };
    assert.deepEqual(await exports(), [true, true]);
    // 명단은 스스로 다시 읽는다.
    const stale = await read(); stale.participants = { original: '다시 확인할 참가자 원본' }; await save(stale);
    await page.getByText(/이전에 확인한 목록을 표시합니다/).waitFor();
    assert.equal(await selected.isChecked(), true, 'a failed refresh preserves an existing selection');
    assert.deepEqual(await exports(), [false, false], 'a stale list cannot be exported');
    stale.participants = participants; await save(stale);
    await page.getByRole('button', { name: '다시 불러오기', exact: true }).click();
    await page.getByText(/이전에 확인한 목록을 표시합니다/).waitFor({ state: 'hidden' });
    assert.equal(await selected.isChecked(), true);
    assert.deepEqual(await exports(), [true, true]);
    await page.goto(`${f.baseUrl}/console/events/${f.eventId}`, { waitUntil: 'networkidle' });
    assert.match(await page.innerText('body'), /출입 기록을 읽지 못했습니다/);
    assert.equal(await page.getByRole('progressbar').count(), 0);
    damaged.checks = checks; damaged.modules = source.modules; await save(damaged);
    step = await openArchive();
    assert.equal(await archiveOffered(step), false);
    await closeStep(page);
    assert.deepEqual((await read()).modules, source.modules, 'unavailable data is not repaired by viewing');
    const repaired = await read(); repaired.modules = modules; await save(repaired);
    step = await openArchive();
    assert.equal(await archiveOffered(step), true, 'normal archive is available once sources are verified');
    const noIntake = await read(); noIntake.registrationOpen = null; await save(noIntake);
    step = await openArchive();
    assert.equal(await archiveOffered(step), false, 'an unknown intake state cannot become closed');
    noIntake.registrationOpen = false; await save(noIntake);
    await step.getByRole('button', { name: '다시 확인', exact: true }).click();
    await step.getByRole('button', { name: '보관하기', exact: true }).waitFor();
    // The page reads the bootstrap with a query (?messageRecipientReview=1), so match the path with or without one.
    const bootstrap = new RegExp(`/api/events/${f.eventId}/bootstrap(\\?.*)?$`);
    await page.route(bootstrap, async route => {
      const response = await route.fetch(); const body = await response.json();
      if (body.state?.workspaces?.[f.eventId]) delete body.state.workspaces[f.eventId].archivePreconditions;
      await route.fulfill({ response, json: body });
    });
    step = await openArchive();
    assert.equal(await archiveOffered(step), false, 'an older server without proof is not assumed safe');
    await page.unroute(bootstrap);
    await step.getByRole('button', { name: '다시 확인', exact: true }).click();
    const archive = step.getByRole('button', { name: '보관하기', exact: true });
    await archive.waitFor();
    // A source may become unreadable after the question is opened: the page reads again first, and the
    // transaction itself refuses a request that slips between that read and the write.
    const sends = [];
    page.on('request', request => { if (request.method() === 'POST' && request.url().endsWith(`/api/events/${f.eventId}/commands`)) sends.push(request.postDataJSON()); });
    const changed = await read();
    // The refusal is read on its way to the page: asked afterwards, the browser sometimes no longer has the body.
    let refusal;
    await page.route(`**/api/events/${f.eventId}/commands`, async route => {
      changed.modules = { original: '확인 중 변경된 자료' }; await save(changed);
      const response = await route.fetch(); refusal = await response.json();
      return route.fulfill({ response });
    }, { times: 1 });
    const [blocked] = await Promise.all([
      page.waitForResponse(response => response.url().endsWith(`/api/events/${f.eventId}/commands`) && response.request().method() === 'POST'),
      archive.click(),
    ]);
    assert.equal(blocked.status(), 409); assert.equal(refusal.code, 'ARCHIVE_PRECONDITIONS_UNAVAILABLE');
    await step.getByRole('alert').filter({ hasText: /\S/ }).waitFor();
    const stageNow = async () => (await f.harness.database.query('SELECT payload FROM events WHERE id=$1', [f.eventId])).rows[0].payload.stage;
    assert.equal(await stageNow(), 'ENDED');
    await page.route(bootstrap, route => route.fulfill({ status: 503, contentType: 'application/json', body: '{}' }));
    const sentSoFar = sends.length;
    await archive.click();
    await step.getByRole('alert').filter({ hasText: '행사 정보를 불러오지 못했습니다' }).waitFor();
    assert.equal(sends.length, sentSoFar, 'nothing is sent while the event cannot be read');
    await page.unroute(bootstrap);
    step = await openArchive();
    assert.equal(await archiveOffered(step), false, 'a refused archive is not offered again until the sources are read fresh');
    changed.modules = modules; await save(changed);
    await step.getByRole('button', { name: '다시 확인', exact: true }).click();
    await step.getByRole('button', { name: '보관하기', exact: true }).click();
    await (await atStep(page, 'archived')).getByRole('button', { name: '확인', exact: true }).click();
    await page.getByText('보관한 행사입니다. 보고서는 보고 저장할 수만 있습니다.', { exact: false }).waitFor();
    const stored = (await f.harness.database.query('SELECT payload FROM events WHERE id=$1', [f.eventId])).rows[0].payload;
    assert.equal(stored.stage, 'ARCHIVED');
    assert.deepEqual(errors, []);
    console.log('PASS: archive unavailable source, close navigation and repair-to-archive');
  } finally { await browser?.close(); await f.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });

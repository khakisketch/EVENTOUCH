'use strict';
const assert = require('node:assert/strict');
const { printedDeckText, startReportCreate } = require('./ui-journey-helpers.cjs');
const crypto = require('node:crypto');
const path = require('node:path');
const { source: axeSource } = require('axe-core');
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { openPerson, openRosterFilters, personButton, rosterFilterPillName, rosterFilterRadio, rosterFilterValue } = require('./roster-filter-helpers.cjs');

async function main() {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a private EVENTOUCH_CAPTURE_ROOT');
  const out = path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'attendance-after');
  prepareCaptureDir(out);
  process.env.TMPDIR = ensureRunTmpDir(out);
  const f = await startAuditFixture();
  let browser;
  try {
    const { rows } = await f.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId]);
    const workspace = rows[0].payload;
    workspace.participants.forEach((person, index) => {
      person.status = index === 0 ? 'APPROVED' : 'CANCELLED';
      if (index === 0) { person.inside = null; person.everIn = false; }
    });
    await f.harness.database.query('UPDATE event_workspaces SET payload=$2::jsonb WHERE event_id=$1', [f.eventId, JSON.stringify(workspace)]);
    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'ko-KR' });
    await context.addCookies([{ ...cookieForContext(f, 'manager'), url: f.baseUrl }]);
    const page = await context.newPage();
    await page.goto(`${f.baseUrl}/console/events/${f.eventId}`);
    // 출입 기록이 맞지 않는 사람은 입장·미입장 수에 섞이지 않고, 「지금 할 일」의 「출입 기록 확인」이 따로 말한다.
    const task = page.locator('[data-task="unclear"]');
    await task.waitFor();
    await page.screenshot({ path: path.join(out, 'overview-1280.png'), fullPage: true });
    {
      const entry = page.getByRole('region', { name: '누적 입장', exact: true });
      assert.match((await entry.innerText()).replace(/\s+/g, ' '), /누적 입장 0명 참가 확정 1명 중 0명 입장/);
      assert.match((await page.getByRole('link', { name: /^미입장/ }).innerText()).replace(/\s+/g, ' '), /미입장 0명/);
      assert.match((await task.innerText()).replace(/\s+/g, ' '), /출입 기록 확인 입장·퇴장 기록이 서로 맞지 않습니다 1명/);
      await page.setViewportSize({ width: 390, height: 900 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
      await page.screenshot({ path: path.join(out, 'overview-390.png'), fullPage: true });
      await task.getByRole('link').focus();
      await page.keyboard.press('Enter');
      await personButton(page, workspace.participants[0].name).waitFor();
      assert.equal(await rosterFilterValue(page, 'attendance'), 'REVIEW');
      assert.match(await rosterFilterPillName(page), /필터 1 걸림: 출입 기록 확인 필요/);
      await openRosterFilters(page);
      assert.equal(await rosterFilterRadio(page, 'attendance', 'REVIEW').isChecked(), true, 'the review chip is pressed');
      await page.locator('#roster-filter-done').click();
      await page.screenshot({ path: path.join(out, 'roster-390.png'), fullPage: true });
      await page.evaluate(axeSource);
      assert.deepEqual(await page.evaluate(async () => (await window.axe.run()).violations.filter(v => ['serious', 'critical'].includes(v.impact)).map(v => v.id)), []);

      const command = async (payload) => f.helpers.requestJson(f.harness.baseUrl, `/api/events/${f.eventId}/commands`, {
        method: 'POST', cookie: f.manager.cookie,
        body: { commandId: crypto.randomUUID(), command: 'report.create', payload },
      });
      const attendance = { total: 1, approved: 1, checked: 0, inside: 0, attendanceReview: 1 };
      const rejected = await command({ title: '오래된 검토', expectedAttendance: { ...attendance, attendanceReview: 0 } });
      assert.equal(rejected.status, 409);
      const created = await command({ title: '출입 검토 보고서', expectedAttendance: attendance });
      assert.equal(created.status, 201, JSON.stringify(created.json));
      assert.equal(created.json.report.snapshot.metrics.attendanceReview, 1);
      const oldClient = await command({ title: '이전 클라이언트 보고서' });
      assert.equal(oldClient.status, 201);
      const priorVersion = await command({ title: '이전 집계 기준 보고서' });
      assert.equal(priorVersion.status, 201);
      const latest = (await f.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0].payload;
      delete latest.reports.find(report => report.id === oldClient.json.report.id).snapshot.metrics.attendanceReview;
      delete latest.reports.find(report => report.id === priorVersion.json.report.id).snapshot.metrics.attendanceReviewVersion;
      await f.harness.database.query('UPDATE event_workspaces SET payload=$2::jsonb WHERE event_id=$1', [f.eventId, JSON.stringify(latest)]);
      await page.goto(`${f.baseUrl}/console/events/${f.eventId}/reports`);
      const dialog = await startReportCreate(page);
      assert.match(await dialog.innerText(), /출입 기록을 확인해야 하는 사람이 1명 있어 입장 숫자가 실제와 다를 수 있습니다/);
      const [response] = await Promise.all([
        page.waitForResponse(reply => reply.request().method() === 'POST' && reply.url().endsWith(`/api/events/${f.eventId}/commands`)),
        dialog.getByRole('button', { name: '보고서 만들기', exact: true }).click(),
      ]);
      assert.equal(response.status(), 201);
      assert.equal(response.request().postDataJSON().payload.expectedAttendance.attendanceReview, 1);
      assert.equal((await response.json()).report.snapshot.metrics.attendanceReview, 1);
      // 만든 보고서 옆에서도, 담긴 숫자에 확인할 사람이 있다고 말한다(슬라이드에는 넣지 않는다).
      await page.locator('#report-detail').getByText('출입 기록 확인 필요 1명 · 입장 수와 입장률이 실제와 다를 수 있습니다.').waitFor();
      await page.screenshot({ path: path.join(out, 'report-analysis-390.png'), fullPage: true });
      // 2026-12-23 (owner 시안): a saved report is a slide deck. Collect what the operator can read and print with each one open.
      await context.addInitScript(() => { window.print = () => { window.__printed = true; }; });
      const savedScreen = async report => {
        await page.goto(`${f.baseUrl}/console/events/${f.eventId}/reports#report-${report.id}`, { waitUntil: 'networkidle' });
        await page.locator('#report-detail').waitFor();
        await page.waitForFunction(title => document.querySelector('[data-report-bar]')?.textContent.includes(title) || document.getElementById('report-title')?.value === title, report.title);
        const deckText = await printedDeckText(page);
        return { deckText, screen: `${await page.locator('#report-detail').innerText()}\n${deckText}` };
      };
      const frozen = await savedScreen(created.json.report);
      await page.screenshot({ path: path.join(out, 'frozen-report-390.png'), fullPage: true });
      const unrecorded = await savedScreen(oldClient.json.report);
      const olderBasis = await savedScreen(priorVersion.json.report);
      const matrix = (await f.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0].payload;
      const cases = [
        { status: 'APPROVED', inside: null, everIn: false },
        { status: 'APPROVED', inside: true, everIn: false },
        { status: 'APPROVED', inside: false, everIn: false },
        { status: 'APPROVED', inside: false, everIn: true },
        { status: 'APPROVED', inside: true, everIn: true },
        { status: 'PENDING', inside: false, everIn: null },
        { status: 'CANCELLED', inside: null, everIn: false },
      ];
      cases.forEach((value, index) => Object.assign(matrix.participants[index], value));
      await f.harness.database.query('UPDATE event_workspaces SET payload=$2::jsonb WHERE event_id=$1', [f.eventId, JSON.stringify(matrix)]);
      for (const url of ['/api/bootstrap', `/api/events/${f.eventId}/bootstrap`]) {
        const staffRead = await f.helpers.requestJson(f.harness.baseUrl, url, { cookie: f.staff.cookie });
        assert.equal(staffRead.status, 200);
        const staffPeople = staffRead.json.state.workspaces[f.eventId].participants;
        assert.equal(staffPeople.find(person => person.id === matrix.participants[0].id).attendanceReview, true);
        assert.equal(staffPeople.find(person => person.id === matrix.participants[2].id).attendanceReview, false);
        assert.equal(Object.hasOwn(staffPeople[0], 'phone'), false);
      }
      await page.goto(`${f.baseUrl}/console/events/${f.eventId}`);
      await task.getByText('3명', { exact: true }).waitFor();
      // 「미입장」은 기록이 분명한 사람만 세고, 누르면 그 사람들만 걸린 명단이 열린다.
      const notEntered = page.getByRole('link', { name: /^미입장/ });
      assert.match((await notEntered.innerText()).replace(/\s+/g, ' '), /미입장 1명/);
      await notEntered.click();
      await personButton(page, matrix.participants[2].name).waitFor();
      for (const index of [0, 1, 3, 4, 5, 6]) assert.equal(await personButton(page, matrix.participants[index].name).count(), 0);
      await page.goto(`${f.baseUrl}/console/events/${f.eventId}/participants?attendance=REVIEW`);
      for (const index of [0, 1, 5]) await personButton(page, matrix.participants[index].name).waitFor();
      for (const index of [2, 3, 4, 6]) assert.equal(await personButton(page, matrix.participants[index].name).count(), 0);
      const sheet = await openPerson(page, matrix.participants[1].name);
      await sheet.getByText('지금 상태와 그동안의 입장 기록이 서로 다릅니다.').or(sheet.getByText(/출입 기록과 현재 상태가 달라/)).first().waitFor();
      await page.screenshot({ path: path.join(out, 'contradictory-record-390.png'), fullPage: true });
      // 2026-12-23: the slides are the client's document; the operator reads the frozen warnings beside them.
      assert.match(frozen.screen, /출입 기록 확인 필요 1명 · 입장 수와 입장률이 실제와 다를 수 있습니다\./);
      assert.match(unrecorded.screen, /저장 당시 출입 기록의 확인 필요 여부는 이 보고서에서 확인할 수 없습니다\./);
      assert.match(olderBasis.screen, /저장 당시 최근 출입 이력과의 일치 여부는 확인할 수 없습니다\./);
      console.log('Overview, roster, live and frozen reports, legacy snapshots and stale review guard passed.');
    }
    await context.close();
  } finally {
    if (browser) await browser.close();
    await f.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });

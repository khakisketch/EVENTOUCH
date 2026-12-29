'use strict';
// Isolated fixture only. The fault drops the response after a real commit.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const axeSource = require('axe-core').source;
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { openSettingsBasics, settleLayout, openSheetManage, atStep, pressStep } = require('./ui-journey-helpers.cjs');
const { openPerson, openRosterFilters, closeRosterFilters, rosterFilterValue, rosterFilterPillName, rosterFilterBadge } = require('./roster-filter-helpers.cjs');
(async () => {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a private capture root');
  const out = path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'ticket-postponement');
  prepareCaptureDir(out); process.env.TMPDIR = ensureRunTmpDir(out);
  const f = await startAuditFixture(); let browser;
  try {
    const read = async () => (await f.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0].payload;
    const w = await read();
    w.participants[0].ticketExpiresAt = '2020-01-01T00:00:00.000Z';
    w.participants[1].revoked = true;
    w.participants[2].ticket = 'malformed-synthetic';
    w.participants[6].cancelled = true;
    await f.harness.database.query('UPDATE event_workspaces SET payload=$2::jsonb WHERE event_id=$1', [f.eventId, JSON.stringify(w)]);
    browser = await launchBrowser();
    const c = await browser.newContext({ viewport: { width: 1280, height: 900 }, timezoneId: 'Asia/Seoul' });
    await c.addCookies([{ ...cookieForContext(f, 'manager'), url: f.baseUrl }]);
    const page = await c.newPage(); const errors = [], commands = [], oldAttempts = [];
    // 첫 요청은 옛 서버가 거절하고, 다음 요청의 첫 세 응답은 서버가 저장한 뒤 사라진다.
    let oldServer = true;
    page.on('pageerror', e => errors.push(e.message)); page.on('dialog', d => d.accept());
    await page.route('**/api/events/*/commands', async route => {
      const body = route.request().postDataJSON();
      if (body.command !== 'event.basics.save') return route.continue();
      if (oldServer) {
        oldAttempts.push(body); oldServer = false;
        return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: '지원하지 않는 참가자 작업입니다', field: 'command' }) });
      }
      commands.push(body);
      if (commands.length <= 3) { const res = await route.fetch(); assert.equal(res.status(), 200); return route.abort('failed'); }
      return route.continue();
    });
    await page.goto(`${f.baseUrl}/console/events/${f.eventId}/settings`, { waitUntil: 'networkidle' });
    const dateStep = await openSettingsBasics(page, 'date');
    const dateInput = dateStep.getByLabel('행사 날짜');
    assert.match(await dateStep.innerText(), /바꾸면 일정과 문자 예약도 같은 날수만큼 함께 옮깁니다/, 'the question says what moves with the date');
    await dateInput.fill('2027-12-31');
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await settleLayout(page);
      await page.screenshot({ path: path.join(out, `date-question-${width}.png`) });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
      if (width === 390) { await page.addScriptTag({ content: axeSource }); assert.deepEqual(await page.evaluate(async () => (await window.axe.run()).violations.filter(v => ['serious','critical'].includes(v.impact)).map(v => v.id)), []); }
    }
    const eventDate = async () => (await f.harness.database.query('SELECT payload FROM events WHERE id=$1', [f.eventId])).rows[0].payload.date;
    const originalDate = await eventDate();
    const save = dateStep.getByRole('button', { name: '바꾸기', exact: true });
    await save.focus();
    await page.keyboard.press('Enter');
    const refused = dateStep.getByRole('alert').filter({ hasText: /\S/ });
    await refused.waitFor();
    assert.equal(oldAttempts.length, 1, 'a refusal is not sent again by itself');
    assert.equal(await dateInput.inputValue(), '2027-12-31', 'a refusal keeps what was typed');
    assert.equal(await eventDate(), originalDate, 'a refusal makes no write');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => Boolean(document.activeElement?.closest('[data-step-dialog]'))), true, 'keyboard stays inside the window that has the failed action');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
    // axe samples colours; wait for the dialog's entrance fade to finish first.
    await settleLayout(page);
    assert.deepEqual(await page.evaluate(async () => (await window.axe.run()).violations.filter(v => ['serious','critical'].includes(v.impact)).map(v => v.id)), []);
    await page.screenshot({ path: path.join(out, 'refused-390.png'), fullPage: true });
    await page.setViewportSize({ width: 1280, height: 900 });
    // 응답을 두 번 연달아 놓치면 모른다고 말하고, 다시 누르면 같은 요청을 다시 보낸다: 두 번 옮기지 않는다.
    await save.click();
    await dateStep.getByRole('alert').filter({ hasText: '응답을 확인하지 못했습니다' }).waitFor();
    assert.equal(commands.length, 2, 'one automatic resend, then it asks the operator');
    assert.equal(await eventDate(), '2027-12-31', 'the lost request had been saved');
    await save.click();
    const moved = await atStep(page, 'moved');
    assert.equal(commands.length, 4);
    assert.equal(new Set(commands.map(item => item.commandId)).size, 1, 'every resend is the same request');
    assert.match(await moved.innerText(), /참가자 티켓 4장의 쓸 수 있는 날을 새 날짜까지 늘렸습니다/);
    assert.match(await moved.innerText(), /티켓 4장은 늘리지 않았습니다/);
    assert.match(await moved.innerText(), /이미 올린 공지나 보낸 문자에 옛 날짜가 적혀 있으면 직접 고쳐 주세요/);
    const guest = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await guest.goto(`${f.baseUrl}/event/${f.slug}/ticket?ticket=${encodeURIComponent(w.participants[3].ticket)}`);
    await guest.getByRole('img', { name: /행사 입장 및 퇴장용 QR/ }).waitFor();
    assert.ok(!new URL(guest.url()).searchParams.has('ticket'));
    await guest.close();
    await pressStep(page, 'moved', '티켓을 확인할 참가자 보기');
    await page.waitForURL(/ticket=review/);
    await page.getByText('감사 참가자 1', { exact: true }).first().waitFor();
    await page.getByText('감사 참가자 7', { exact: true }).first().waitFor();
    await page.getByText('취소 기록 확인 필요', { exact: true }).first().waitFor();
    assert.equal(await page.getByText('감사 참가자 4', { exact: true }).count(), 0);
    const sheet = await openPerson(page, '감사 참가자 1');
    await sheet.getByText('티켓의 기한이 지났습니다.', { exact: false }).waitFor();
    await openSheetManage(page);
    assert.equal(await sheet.getByRole('button', { name: '티켓 재발급', exact: true }).count(), 1);
    await sheet.getByRole('button', { name: '닫기', exact: true }).last().click();
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByText('감사 참가자 1', { exact: true }).first().waitFor();
    assert.equal(await page.getByText('감사 참가자 4', { exact: true }).count(), 0);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: path.join(out, 'roster-review-390.png'), fullPage: true });
    // 주소로 열어도 필터 창은 열지 않는다: 「필터」 버튼이 무엇이 걸렸는지 말하고, 열면 그 칩이 눌려 있다.
    assert.equal(await page.locator('#roster-filters').count(), 0, 'a deep link leaves the filter window closed');
    assert.match(await rosterFilterPillName(page), /필터 1 걸림: 티켓 확인 필요/, 'the button names the applied ticket filter');
    assert.equal(await rosterFilterBadge(page), '1', 'the button shows only the count');
    await openRosterFilters(page);
    assert.equal(await rosterFilterValue(page, 'ticket'), 'review', 'the ticket chip is selected');
    await closeRosterFilters(page);
    assert.ok(new URL(page.url()).searchParams.get('ticket') === 'review', 'closing the window preserves the URL and selection');
    assert.equal(await page.getByText('감사 참가자 4', { exact: true }).count(), 0);
    const tabs = page.locator('[data-count-tabs]').first();
    assert.equal(await tabs.locator('[aria-pressed="true"]').count(), 0, 'ticket filter does not masquerade as 전체');
    await tabs.locator('[data-tab="all"]').click();
    await page.getByText('감사 참가자 4', { exact: true }).last().waitFor();
    assert.equal(new URL(page.url()).searchParams.has('ticket'), false, '전체 clears the ticket filter');
    assert.deepEqual(errors, []);
    fs.writeFileSync(path.join(out, 'verification.json'), JSON.stringify({ outcome:'passed', isolated:true, simulatedOldServerRejectedBeforeWrite:true, responseLostAfterCommit:true, sameRequestReplayed:true, expiredRevokedMalformedFound:true, filterSurvivesReload:true, mobileFilterDisclosureAndPresets:true, publicTicketRendersAfterPostponement:true, viewports:[320,390,1280] }, null, 2), { mode:0o600 });
    console.log('Ticket postponement and roster recovery passed');
  } finally { if (browser) await browser.close(); await f.close(); }
})().catch(e => { console.error(e.stack || e); process.exitCode = 1; });

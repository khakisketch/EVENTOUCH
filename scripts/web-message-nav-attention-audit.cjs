'use strict';

// 메뉴 「문자·알림톡」의 표시: 보낸 내역에 확인할 것이 있으면 어느 화면에서든 알려 준다. 메뉴를 누르면 「보내기」가 열리고, 같은 표시가 붙은
// 탭 「보낸 내역」을 누르면 확인할 것만 추린 내역이 열린다. 요약을 읽지 못하면 괜찮다고 하지 않고 전체 내역으로 보낸다. 요약에는 확인에 필요한 것만 담기고 스태프에게는 가지 않는다.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const { source: axeSource } = require('axe-core');
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { menuTab, openMenuPage, pageTitle } = require('./ui-journey-helpers.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');

const ATTENTION = '보낸 내역에 확인할 것이 있습니다';
const UNKNOWN = '예약 발송 상태를 확인하지 못했습니다';

async function main() {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a private EVENTOUCH_CAPTURE_ROOT');
  const out = prepareCaptureDir(path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'message-navigation'));
  process.env.TMPDIR = ensureRunTmpDir(out);
  const f = await startAuditFixture(); let browser;
  const command = (name, payload) => f.helpers.requestJson(f.harness.baseUrl, `/api/events/${f.eventId}/commands`, {
    method: 'POST', cookie: f.manager.cookie, body: { commandId: randomUUID(), command: name, payload },
  });
  const read = async () => (await f.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0].payload;
  const write = (workspace) => f.harness.database.query('UPDATE event_workspaces SET payload=$2::jsonb, revision=revision+1 WHERE event_id=$1', [f.eventId, JSON.stringify(workspace)]);
  try {
    const person = (await read()).participants.find(item => item.status === 'APPROVED'); assert.ok(person);
    const reservation = await command('message.create', { ids: [person.id], title: '연락처 변경 예약', channel: 'SMS', body: '합성 예약 안내', scheduled: '2999-01-01T00:00:00Z', scheduleMode: 'AUTO' });
    assert.equal(reservation.status, 201, JSON.stringify(reservation.json));
    assert.equal((await command('participant.update', { id: person.id, phone: '01099990000' })).status, 200);
    const summaryUrl = `/api/events/${f.eventId}/bootstrap?messageAttentionSummary=1`;
    const ask = (url, options = { cookie: f.manager.cookie }) => f.helpers.requestJson(f.harness.baseUrl, url, options);
    const summary = await ask(summaryUrl);
    assert.equal(summary.status, 200);
    assert.equal(summary.json.state.messageAttentionSummary.available, true);
    assert.equal(summary.json.state.messageAttentionSummary.blocked, true);
    assert.ok(Number.isFinite(summary.json.state.messageAttentionSummary.nextScheduledAt));
    assert.ok(Number.isFinite(Date.parse(summary.json.state.messageAttentionSummary.observedAt)));
    assert.deepEqual(Object.keys(summary.json.state).sort(), ['messageAttentionSummary', 'refreshVersion']);
    const unchanged = await ask(`${summaryUrl}&ifVersion=${summary.json.state.refreshVersion}`);
    assert.equal(unchanged.json.state.unchanged, true);
    assert.equal(unchanged.json.state.refreshVersion, summary.json.state.refreshVersion);
    assert.ok(Number.isFinite(Date.parse(unchanged.json.state.messageReadObservedAt)));
    assert.deepEqual(Object.keys(unchanged.json.state).sort(), ['messageReadObservedAt', 'refreshVersion', 'unchanged']);
    const changedVersion = await ask(`${summaryUrl}&messageVersionOnly=1&ifVersion=0.0`);
    assert.equal(changedVersion.json.state.changed, true);
    assert.deepEqual(Object.keys(changedVersion.json.state).sort(), ['changed', 'messageReadObservedAt', 'refreshVersion']);
    assert.equal((await ask(`${summaryUrl}&messageVersionOnly=1&ifVersion=0.0`, {})).status, 401);
    assert.equal((await ask(summaryUrl, {})).status, 401);
    assert.equal((await ask('/api/events/not-a-visible-event/bootstrap?messageAttentionSummary=1')).status, 404);
    const staffSummary = await ask(summaryUrl, { cookie: f.staff.cookie });
    assert.equal(staffSummary.status, 200);
    assert.deepEqual(staffSummary.json.state.messageAttentionSummary, { available: false });
    assert.deepEqual(Object.keys(staffSummary.json.state).sort(), ['messageAttentionSummary', 'refreshVersion']);
    const staffDirectory = await ask('/api/console/directory', { cookie: f.staff.cookie });
    const staffEvent = staffDirectory.json.directory.events.find(event => event.id === f.eventId);
    for (const key of ['scheduledMessages', 'invalidScheduled', 'messageRefreshVersion']) assert.equal(Object.hasOwn(staffEvent, key), false, `staff do not receive ${key}`);

    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'ko-KR', reducedMotion: 'reduce' });
    await context.addCookies([{ ...cookieForContext(f, 'manager'), url: f.baseUrl }]);
    const page = await context.newPage(), errors = [];
    page.setDefaultTimeout(15000);
    page.on('pageerror', error => errors.push(error.message));
    const openRoster = async () => { await page.goto(`${f.baseUrl}/console/events/${f.eventId}/participants`); await page.getByRole('heading', { name: pageTitle('participants'), exact: true, level: 1 }).waitFor(); };
    // 데스크톱은 왼쪽 메뉴, 휴대폰은 펼친 메뉴의 「문자·알림톡」 줄.
    const line = page.locator('a[data-menu-section="messages"]:visible').first();
    const mark = name => line.getByRole('img', { name, exact: true });
    const narrow = async name => {
      await page.setViewportSize({ width: 320, height: 900 });
      await page.locator('.console-global-trigger').click();
      await mark(name).waitFor();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
    };
    const wide = async () => { await page.keyboard.press('Escape'); await page.setViewportSize({ width: 1280, height: 900 }); };
    await openRoster();
    await mark(ATTENTION).waitFor();
    await page.screenshot({ path: path.join(out, 'participants-1280.png'), fullPage: true });
    await page.addScriptTag({ content: axeSource });
    assert.deepEqual(await page.evaluate(async () => (await window.axe.run(document)).violations.filter(v => ['serious', 'critical'].includes(v.impact)).map(v => [v.id, v.nodes.map(n => n.target)])), []);
    await narrow(ATTENTION);
    await page.screenshot({ path: path.join(out, 'participants-320.png'), fullPage: true });
    await wide();
    // 해결되면 스스로 사라지고, 다시 생기면 다시 나타난다.
    assert.equal((await command('participant.update', { id: person.id, phone: person.phone })).status, 200);
    await mark(ATTENTION).waitFor({ state: 'hidden', timeout: 45000 });
    assert.equal((await command('participant.update', { id: person.id, phone: '01099990000' })).status, 200);
    await page.evaluate(() => window.dispatchEvent(new Event('eventouch:shell-reload')));
    await mark(ATTENTION).waitFor();
    const tab = menuTab(page, 'messages');
    await (await openMenuPage(page, 'messages')).click();
    await page.waitForURL(url => url.pathname.endsWith('/messages/compose'));
    await tab.getByRole('img', { name: ATTENTION, exact: true }).waitFor();
    assert.match(await tab.getAttribute('href'), /attention=1/);
    await tab.click();
    await page.getByText('연락처 변경 예약', { exact: true }).waitFor();
    assert.match(page.url(), /attention=1/);

    // A failed or old-server summary must never look like an all-clear and
    // must lead to the complete history, not a potentially partial filter.
    const SUMMARY = '**/bootstrap?messageAttentionSummary=1*';
    await page.route(SUMMARY, route => route.fulfill({ status: 503, contentType: 'application/json', body: '{}' }));
    await openRoster();
    await mark(UNKNOWN).waitFor();
    assert.equal(await mark(UNKNOWN).textContent(), '상태 확인');
    await page.screenshot({ path: path.join(out, 'summary-unavailable.png'), fullPage: true });
    await narrow(UNKNOWN);
    await wide();
    await line.click();
    await tab.getByRole('img', { name: UNKNOWN, exact: true }).waitFor();
    assert.doesNotMatch(await tab.getAttribute('href'), /attention=1/);
    await tab.click();
    await page.getByText('연락처 변경 예약', { exact: true }).waitFor();
    assert.doesNotMatch(page.url(), /attention=1/);
    await page.unroute(SUMMARY);

    const current = await read(); current.messages = []; await write(current);
    const refreshedDirectory = page.waitForResponse(response => response.url().endsWith('/api/console/directory') && response.ok());
    await openRoster();
    await refreshedDirectory;
    await page.waitForTimeout(300);
    assert.equal(await line.getByRole('img').count(), 0, 'nothing to look at, so no mark');

    current.messages = [
      { id: 'unconfirmed-without-reservation', status: 'SENDING', genericSubmissionUnconfirmed: true },
      { id: 'invalid-simulated-reservation', status: 'SCHEDULED', scheduled: 'invalid', simulate: true },
    ];
    await write(current);
    const directory = await ask('/api/console/directory');
    const item = directory.json.directory.events.find(event => event.id === f.eventId);
    assert.equal(item.messageAttention, 1, 'an unconfirmed submission is independently visible');
    assert.equal(item.invalidScheduled, true, 'an invalid simulated reservation is not silently omitted');
    await page.reload();
    await mark(ATTENTION).waitFor();
    assert.deepEqual(errors, []);
    console.log('message navigation attention: passed');
  } finally { if (browser) await browser.close(); await f.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });

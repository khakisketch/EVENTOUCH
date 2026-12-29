'use strict';
// 보낸 뒤: 도착·실패·확인 중을 섞지 않고 말하는지, 옛 기록과 시각을 읽을 수 없는 예약을 지어내지 않는지, 어느 나라 컴퓨터에서 예약해도 한국 시각인지,
// 받는 사람이 바뀌어 멈춘 예약을 다시 예약할 수 있는지. 상태는 만들어 넣은 것이고 발송 업체를 부르지 않는다.
for (const key of Object.keys(process.env)) {
  if (/^(?:SOLAPI_|MESSAGING_|ADMIN_)/.test(key) || /^EVENTOUCH_(?:MESSAGE_|PUBLIC_URL|DEV_)/.test(key)) delete process.env[key];
}
process.env.EVENTOUCH_SMS_MOCK = '1';
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const axeSource = require('axe-core').source;
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { atStep, closeCampaignDetail, closeDone, openCampaignDetail, openSend, pickAnswer, pickPeople, pressSend, setPractice, walkSend } = require('./ui-journey-helpers.cjs');
const WHEN = '2030년 11월 12일 (화) 오전 9:00', SCHEDULED = '2030-11-12T00:00:00.000Z';
let phase = 'setup';

async function main() {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a private EVENTOUCH_CAPTURE_ROOT');
  const out = path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'message-results');
  prepareCaptureDir(out);
  process.env.TMPDIR = ensureRunTmpDir(out);
  const fixture = await startAuditFixture();
  let browser, page;
  try {
    const { database } = fixture.harness;
    const read = async () => (await database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [fixture.eventId])).rows[0].payload;
    const send = (cookie, command, payload) => fixture.helpers.requestJson(fixture.harness.baseUrl, `/api/events/${fixture.eventId}/commands`, { method: 'POST', cookie, body: { commandId: crypto.randomUUID(), command, payload } });
    const workspace = await read(), persons = workspace.participants.slice(0, 3);
    const common = { channel: 'SMS', body: '합성 안내', at: '2026-10-01T00:00:00Z', simulate: false, attempts: 1, deliveries: [] };
    const to = (...statuses) => ({ recipientIds: persons.slice(0, statuses.length).map((person) => person.id), deliveries: statuses.map((status, index) => ({ participantId: persons[index].id, name: persons[index].name, status, at: common.at })) });
    const waiting = { ...common, recipientIds: [persons[0].id], status: 'SCHEDULED', scheduleMode: 'MANUAL', simulate: true, attempts: 0 };
    const old = [
      { ...waiting, id: 'at-utc', title: '합성 기존 UTC', scheduled: SCHEDULED },
      { ...waiting, id: 'at-offset', title: '합성 기존 오프셋', scheduled: '2030-11-12T05:30:00+05:30' },
      { ...waiting, id: 'at-no-zone', title: '합성 시간대 미기록', scheduled: '2030-11-12T09:00:00' },
      { ...waiting, id: 'at-bad-date', title: '합성 잘못된 날짜', scheduled: '2030-02-30T09:00:00Z' },
      { ...waiting, id: 'at-bad-offset', title: '합성 잘못된 오프셋', scheduled: '2030-11-12T09:00:00+14:30' },
      { ...waiting, id: 'at-missing', title: '합성 시각 미기록', scheduled: '' },
      { ...waiting, id: 'at-needs-connection', title: '합성 연결 필요', status: 'NEEDS_CONNECTION', scheduled: '2030-11-12T09:00:00' },
    ];
    workspace.luckyNumbers = []; // 참가가 확정되면 번호가 저절로 붙는다: 번호가 없는 때를 만든다
    workspace.messages = [
      { ...common, id: 'sent-mixed', title: '합성 섞인 결과', status: 'SENDING', providerKind: 'solapi', acceptedCount: 2, ...to('SENT', 'FAILED', 'SENDING') },
      { ...common, id: 'sent-unknown', title: '합성 접수 미확인', status: 'SENDING', providerSubmission: { id: crypto.randomUUID(), at: common.at }, ...to('SENDING') },
      { ...common, id: 'sent-legacy', title: '합성 출처 미확인', status: 'SENT', ...to('SENT') },
      { ...waiting, id: 'due-no-number', title: '합성 번호 없음', simulate: false, body: '{{럭키번호}}', scheduled: '2020-01-01T00:00:00Z' },
      ...old,
    ];
    await database.query('UPDATE event_workspaces SET payload=$2::jsonb WHERE event_id=$1', [fixture.eventId, JSON.stringify(workspace)]);
    browser = await launchBrowser();
    const errors = [], base = `${fixture.baseUrl}/console/events/${fixture.eventId}/messages`;
    const visit = async (timezoneId, width) => {
      const context = await browser.newContext({ viewport: { width, height: width > 700 ? 900 : 844 }, locale: 'ko-KR', timezoneId, reducedMotion: 'reduce' });
      await context.addCookies([{ ...cookieForContext(fixture, 'manager'), url: fixture.baseUrl }]);
      page = await context.newPage(); page.setDefaultTimeout(15000);
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('dialog', (dialog) => dialog.accept());
      await page.goto(base, { waitUntil: 'networkidle' });
      return context;
    };
    const assess = async (name) => {
      await page.screenshot({ path: path.join(out, `${name}.png`) });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, `${name}: no page overflow`);
      await page.evaluate(axeSource);
      assert.deepEqual(await page.evaluate(async () => (await window.axe.run()).violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => v.id)), [], name);
    };
    const row = (id) => page.locator(`#campaign-${id}`);
    const buttons = (window) => window.getByRole('button').allInnerTexts();

    phase = 'what became of a message';
    let context = await visit('Asia/Seoul', 1280);
    for (const [id, state] of [['sent-mixed', '1명 실패'], ['sent-unknown', '보냈는지 확인 필요'], ['sent-legacy', '도착 확인 안 됨'], ['due-no-number', '확인 필요']]) assert.ok((await row(id).innerText()).includes(state), `${id}: ${await row(id).innerText()}`);
    await assess('list-1280');
    let detail = await openCampaignDetail(page, 'sent-mixed');
    assert.match(await detail.innerText(), /3명 중 1명 도착, 1명 실패, 1명 확인 중\./);
    assert.match(await detail.locator(`[data-sent-person="${persons[1].id}"]`).innerText(), /실패/, 'who did not get it is in sight without another press');
    await assess('mixed-1280');
    detail = await openCampaignDetail(page, 'sent-unknown');
    assert.match(await detail.innerText(), /이미 나갔을 수 있으니 같은 안내를 다시 보내지 말고 「도착 결과 확인」을 눌러 주세요\./);
    assert.equal((await buttons(detail)).some((name) => /^(지금|다시) 보내기$/.test(name)), false, 'something that may have gone out is never offered again');
    detail = await openCampaignDetail(page, 'sent-legacy');
    assert.match(await detail.innerText(), /예전 기록이라 실제로 도착했는지 알 수 없습니다\./);
    detail = await openCampaignDetail(page, 'due-no-number');
    assert.match(await detail.innerText(), /1명에게 럭키번호가 없습니다\. 번호를 준 뒤 다시 확인해 주세요\./);
    assert.equal((await buttons(detail)).includes('지금 보내기'), false, 'it cannot be sent while the reason stands');
    await assess('no-number-1280');
    await context.close();

    phase = 'the time is Korean time on any computer';
    for (const [timezoneId, width] of [['America/Los_Angeles', 1280], ['UTC', 390]]) {
      context = await visit(timezoneId, width);
      for (const id of ['at-utc', 'at-offset']) assert.ok((await row(id).innerText()).includes(WHEN), `${timezoneId} ${id}: ${await row(id).innerText()}`);
      for (const id of ['at-no-zone', 'at-bad-date', 'at-bad-offset', 'at-missing']) assert.match(await row(id).innerText(), /시각 확인 필요/, `${timezoneId} ${id}: a time that cannot be read is never guessed`);
      const body = `${timezoneId}에서 예약한 안내`;
      await openSend(page);
      const last = await walkSend(page, { body, when: 'date', date: '2030-11-12', time: '09:00' });
      await setPractice(page);
      assert.ok((await last.innerText()).includes(WHEN), await last.innerText());
      await assess(`reserve-${width}`);
      await pressSend(page, '연습 예약하기'); await closeDone(page);
      const stored = (await read()).messages.filter((item) => item.body === body);
      assert.deepEqual(stored.map((item) => [item.scheduled, item.simulate, item.status]), [[SCHEDULED, true, 'SCHEDULED']]);
      assert.ok((await row(stored[0].id).innerText()).includes(WHEN));
      await context.close();
    }

    phase = 'a time that cannot be read';
    context = await visit('Asia/Seoul', 390);
    for (const [id, words, way] of [['at-no-zone', '예약 시각을 읽을 수 없습니다. 예약을 취소하고 다시 예약해 주세요.', '예약 취소'], ['at-needs-connection', '예약 시각을 읽을 수 없습니다. 보내기를 취소하고 다시 예약해 주세요.', '보내기 취소']]) {
      detail = await openCampaignDetail(page, id);
      await detail.getByText(words, { exact: false }).first().waitFor();
      const offered = await buttons(detail);
      assert.ok(offered.includes(way) && !offered.some((name) => /^(지금|다시) 보내기$/.test(name)), `${id}: ${offered}`);
    }
    await assess('unreadable-time-390');
    await closeCampaignDetail(page);
    for (const item of old) assert.equal((await read()).messages.find((message) => message.id === item.id).scheduled, item.scheduled, 'reading never rewrites an old record');

    phase = 'the people of a reservation changed';
    const reservation = (await send(fixture.manager.cookie, 'message.create', { ids: persons.slice(0, 2).map((person) => person.id), title: '합성 바뀐 예약', body: '바뀐 사람에게 갈 안내', channel: 'SMS', scheduled: new Date(Date.now() + 3_600_000).toISOString() })).json.message;
    await send(fixture.manager.cookie, 'participant.update', { id: persons[0].id, phone: '01000009998' });
    await send(fixture.manager.cookie, 'participant.status', { ids: [persons[1].id], status: 'CANCELLED' });
    await page.goto(base, { waitUntil: 'networkidle' });
    detail = await openCampaignDetail(page, reservation.id);
    assert.equal(await detail.getByRole('region', { name: '바뀐 사람', exact: true }).getByRole('listitem').count(), 2);
    assert.equal((await buttons(detail)).includes('지금 보내기'), false, 'it is held until someone looks at it');
    await assess('changed-people-390');
    await detail.getByRole('button', { name: /^받는 사람/ }).click();
    await pickAnswer(page, 'who', 'pick'); await pickPeople(page, [persons[0].id]);
    assert.match(await (await atStep(page, 'people')).locator(`[data-person="${persons[0].id}"]`).innerText(), /9998/, 'the list shows the contact as it is now');
    await page.locator('[data-step-dialog]').getByRole('button', { name: '1명 고르기', exact: true }).click(); await atStep(page, 'ok');
    await pressSend(page, '예약 바꾸기'); await closeDone(page);
    const saved = (await read()).messages.filter((message) => message.body === '바뀐 사람에게 갈 안내');
    const before = saved.find((message) => message.id === reservation.id), after = saved.find((message) => message.id !== reservation.id);
    assert.deepEqual([saved.length, before.status, before.attempts], [2, 'CANCELLED', 0], 'the held one is cancelled and never went out');
    assert.deepEqual([after.status, after.recipientIds, after.recipientSnapshot[0].phone], ['SCHEDULED', [persons[0].id], '01000009998']);
    await context.close();

    phase = 'staff may not write messages';
    const count = (await read()).messages.length;
    assert.equal((await send(fixture.staff.cookie, 'message.create', { ids: [persons[0].id], title: '합성 권한 확인', body: '전달되지 않는 합성 예약', channel: 'SMS', scheduled: SCHEDULED, simulate: true })).status, 403);
    assert.equal((await read()).messages.length, count);
    assert.equal(fixture.gateway.commands.filter((call) => /^message\.retry/.test(call.command)).length, 0, 'nothing was sent in this audit');
    assert.deepEqual(errors, []);
    fs.writeFileSync(path.join(out, 'verification.json'), JSON.stringify({ outcome: 'passed', syntheticOnly: true, providerCalled: false, koreanTimeEverywhere: true, oldRecordsUnchanged: true, heldReservationReplaced: true }, null, 2), { mode: 0o600 });
    console.log('Messages: results, old records, Korean time on any computer and held reservations passed');
  } catch (error) {
    if (page) await page.screenshot({ path: path.join(out, 'failure.png') }).catch(() => {});
    throw error;
  } finally {
    if (browser) await browser.close();
    await fixture.close();
  }
}
main().catch((error) => { console.error(`Failed phase: ${phase}`, error); process.exitCode = 1; });

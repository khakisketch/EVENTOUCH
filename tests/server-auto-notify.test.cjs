'use strict';
// 자동 안내(2026-11-24 결정): 기본 꺼짐, 규칙별 옵트인, 켜기 전 확정자에게 소급 발송 금지, 한 번만 안내,
// 리마인드는 예정 시각 뒤 30분 안에서만 만든다. 이 모듈은 발송하지 않고 기존 AUTO 예약 경로가 맡는다.
const { test: nodeTest } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { materializeForEvent, materializeAutoNotices, eligibleRecipient, readdress, saveAutoNotify } = require('../server/auto-notify');
const { messageRecipientChangeCount } = require('../server/commands/content-results');
const { anchorInstant } = require('../server/message-schedule-anchor');
const { emptyWorkspace } = require('../server/state');
const { enqueueDueScheduled, runMessageMaintenance } = require('../server/message-maintenance');
const { drainMessageOutbox } = require('../server/message-outbox');
const { databaseUrl, startApiHarness, insertAccount, insertEvent, insertMembership, sessionCookie, requestJson, LEGACY_ORG } = require('./helpers/postgres-api-server.cjs');
const dbTest = databaseUrl ? nodeTest : (name, fn) => nodeTest(name, { skip: 'set EVENTOUCH_TEST_DATABASE_URL to an isolated PostgreSQL database' }, fn);

const person = (id, status = 'APPROVED', phone = '01012345678') => ({ id, name: `합성 ${id}`, phone, status, group: '일반' });

nodeTest('only confirmed people with a phone are eligible', () => {
  assert.equal(eligibleRecipient(person('a')), true);
  assert.equal(eligibleRecipient(person('a', 'PENDING')), false);
  assert.equal(eligibleRecipient(person('a', 'CANCELLED')), false);
  assert.equal(eligibleRecipient(person('a', 'APPROVED', '')), false);
  // 확정으로 남아 있어도 티켓이 취소된 사람이 섞이면 보내기 직전의 확인이 받는 사람 모두를 막는다.
  assert.equal(eligibleRecipient({ ...person('a'), revoked: true }), false);
  assert.equal(eligibleRecipient({ ...person('a'), cancelled: true }), false);
  assert.equal(eligibleRecipient(null), false);
});

nodeTest('nothing is created while rules are off or missing', () => {
  const workspace = { ...emptyWorkspace(), participants: [person('a')] };
  const event = { id: 'e', date: '2030-11-13', stage: 'READY' };
  const made = materializeForEvent(workspace, event, { now: '2030-11-12T09:00:00.000Z' });
  assert.deepEqual(made.created, []); assert.equal(made.changed, false);
  workspace.autoNotify = { rules: { confirmed: { enabled: false, body: '안내' }, reminder: { enabled: false, body: '안내', days: 1, time: '18:00' } }, notified: { confirmed: [] }, reminderSlots: [] };
  assert.deepEqual(materializeForEvent(workspace, event, { now: '2030-11-12T09:00:00.000Z' }).created, []);
  assert.equal(workspace.messages.length, 0);
});

nodeTest('confirmed rule notifies each newly confirmed person once as an AUTO reservation', () => {
  const workspace = { ...emptyWorkspace(), participants: [person('old'), person('new'), person('wait', 'PENDING')] };
  workspace.autoNotify = { rules: { confirmed: { enabled: true, body: '{{이름}}님 참가가 확정되었습니다.', enabledAt: '2030-11-01T00:00:00.000Z' } },
    notified: { confirmed: ['old'] }, reminderSlots: [] };
  const event = { id: 'e', date: '2030-11-13', stage: 'READY' };
  const now = '2030-11-02T03:00:00.000Z';
  const made = materializeForEvent(workspace, event, { now });
  assert.equal(made.created.length, 1); assert.equal(made.created[0].recipients, 1);
  const message = workspace.messages[0];
  assert.deepEqual(message.recipientIds, ['new']);
  assert.equal(message.status, 'SCHEDULED'); assert.equal(message.scheduleMode, 'AUTO'); assert.equal(message.autoScheduleIntent, 'confirmed-v1');
  assert.equal(message.simulate, false); assert.equal(message.channel, 'SMS'); assert.equal(message.scheduled, now);
  assert.equal(message.deliveries[0].status, 'WAITING');
  assert.deepEqual(workspace.autoNotify.notified.confirmed, ['old', 'new']);
  assert.equal(workspace.audit[0].type, 'autoNotify.create'); assert.equal(workspace.audit[0].actor, 'maintenance');
  const again = materializeForEvent(workspace, event, { now: '2030-11-02T03:01:00.000Z' });
  assert.deepEqual(again.created, []); assert.equal(again.changed, false); assert.equal(workspace.messages.length, 1);
});

nodeTest('someone who left the list before the notice went out gets one when they are confirmed again', () => {
  const workspace = { ...emptyWorkspace(), participants: [person('stays'), person('leaves')] };
  workspace.autoNotify = { rules: { confirmed: { enabled: true, body: '{{이름}}님 참가가 확정되었습니다.', enabledAt: '2030-11-01T00:00:00.000Z' } }, notified: { confirmed: ['old'] }, reminderSlots: [] };
  const event = { id: 'e', date: '2030-11-13', stage: 'READY' }, leaves = workspace.participants[1];
  materializeForEvent(workspace, event, { now: '2030-11-02T03:00:00.000Z' });
  leaves.status = 'PENDING';
  assert.equal(readdress(workspace.messages[0], workspace, '2030-11-02T03:00:30.000Z'), true);
  assert.deepEqual([workspace.messages[0].recipientIds, workspace.autoNotify.notified.confirmed], [['stays'], ['old', 'stays']]);
  leaves.status = 'APPROVED';
  materializeForEvent(workspace, event, { now: '2030-11-02T03:01:00.000Z' });
  assert.deepEqual(workspace.messages.map((message) => message.recipientIds), [['leaves'], ['stays']], 'and the other one is not told twice');
});

nodeTest('reminder rule fires once, only inside the 30 minutes after its slot, and not for a slot passed before it was enabled', () => {
  const event = { id: 'e', date: '2030-11-13', stage: 'READY' };
  const slot = anchorInstant('2030-11-13', { kind: 'EVENT_DATE', days: 1, time: '18:00' });
  const make = (enabledAt) => {
    const workspace = { ...emptyWorkspace(), participants: [person('a'), person('b'), person('c', 'CANCELLED')] };
    workspace.autoNotify = { rules: { reminder: { enabled: true, body: '내일 뵙겠습니다', days: 1, time: '18:00', enabledAt } }, notified: { confirmed: [] }, reminderSlots: [] };
    return workspace;
  };
  const at = (ms) => new Date(Date.parse(slot) + ms).toISOString();
  const early = make('2030-11-01T00:00:00.000Z');
  assert.deepEqual(materializeForEvent(early, event, { now: at(-1000) }).created, []);
  const fired = materializeForEvent(early, event, { now: at(60 * 1000) });
  assert.equal(fired.created.length, 1); assert.deepEqual(early.messages[0].recipientIds, ['a', 'b']); assert.equal(early.messages[0].autoNotice.slot, slot);
  assert.deepEqual(materializeForEvent(early, event, { now: at(120 * 1000) }).created, [], 'one slot never fires twice');
  assert.deepEqual(materializeForEvent(make('2030-11-01T00:00:00.000Z'), event, { now: at(31 * 60 * 1000) }).created, [], 'no late catch-up');
  assert.deepEqual(materializeForEvent(make(at(5 * 60 * 1000)), event, { now: at(10 * 60 * 1000) }).created, [], 'a slot passed before enabling is skipped');
  const moved = { id: 'e', date: '2030-11-20', stage: 'READY' };
  const nextSlot = anchorInstant('2030-11-20', { kind: 'EVENT_DATE', days: 1, time: '18:00' });
  assert.equal(materializeForEvent(early, moved, { now: new Date(Date.parse(nextSlot) + 1000).toISOString() }).created.length, 1, 'a moved event date is a new slot');
});

const crowd = (count) => Array.from({ length: count }, (_, i) => person(`p${i}`, 'APPROVED', `010${String(10000000 + i)}`));

nodeTest('nobody is announced twice, however many people the event has', () => {
  // 「이미 알린 사람」을 5,000명까지만 적어 두던 때에는 넘친 사람에게 매 분 500건씩 끝없이 다시 나갔다.
  const workspace = { ...emptyWorkspace(), participants: crowd(5600) };
  const ctx = { workspace, now: '2030-11-01T00:00:00.000Z', clean: (value, max) => String(value ?? '').trim().slice(0, max), fail: (status, message) => Object.assign(new Error(message), { status }) };
  saveAutoNotify(ctx, { rule: 'confirmed', enabled: true, body: '{{이름}}님 참가가 확정되었습니다.' });
  const event = { id: 'e', date: '2030-11-13', stage: 'READY' };
  const at = (minute) => new Date(Date.parse('2030-11-02T00:00:00.000Z') + minute * 60000).toISOString();
  for (let minute = 0; minute < 3; minute += 1) assert.deepEqual(materializeForEvent(workspace, event, { now: at(minute) }).created, [], '켜기 전에 확정된 사람에게는 보내지 않는다');
  workspace.participants.push(...crowd(6700).slice(5600));
  const told = [];
  for (let minute = 3; minute < 9; minute += 1) { materializeForEvent(workspace, event, { now: at(minute) }); told.push(...workspace.messages.splice(0).flatMap((message) => message.recipientIds)); }
  assert.equal(told.length, 1100, '새로 확정된 사람은 500명씩 나누어 모두에게 간다');
  assert.equal(new Set(told).size, 1100, '한 사람에게 한 번');
});

nodeTest('the reminder reaches everyone who is confirmed, and its name is fit to be read by them', () => {
  const event = { id: 'e', date: '2030-11-13', stage: 'READY' };
  const slot = anchorInstant('2030-11-13', { kind: 'EVENT_DATE', days: 0, time: '08:00' });
  for (const [count, sizes] of [[800, [800]], [5200, [200, 5000]]]) {
    const workspace = { ...emptyWorkspace(), participants: crowd(count) };
    workspace.participants[3].revoked = true;
    workspace.autoNotify = { rules: { reminder: { enabled: true, body: '오늘 뵙겠습니다', days: 0, time: '08:00', enabledAt: '2030-11-01T00:00:00.000Z' } }, notified: { confirmed: [] }, reminderSlots: [] };
    const now = new Date(Date.parse(slot) + 1000).toISOString();
    materializeForEvent(workspace, event, { now });
    assert.deepEqual(workspace.messages.map((message) => message.recipientIds.length), sizes.map((size, i) => (i ? size : size - 1)), `${count}명`);
    assert.equal(new Set(workspace.messages.flatMap((message) => message.recipientIds)).size, count - 1);
    // 긴 문자에서는 이름이 제목으로 나간다: 내부 표시와 (한국 아침에는 하루 틀린) 날짜가 붙지 않는다.
    for (const message of workspace.messages) assert.equal(message.title, '행사 전 안내');
    assert.equal(messageRecipientChangeCount(workspace.messages[0], workspace), 0, '티켓이 취소된 사람 때문에 막히지 않는다');
    assert.deepEqual(materializeForEvent(workspace, event, { now }).created, []);
  }
});

nodeTest('a failing guard turns the rule off with a reason instead of creating a campaign', () => {
  const workspace = { ...emptyWorkspace(), participants: [person('a')] };
  workspace.autoNotify = { rules: { confirmed: { enabled: true, body: '{{티켓링크}}', enabledAt: '2030-11-01T00:00:00.000Z' } }, notified: { confirmed: [] }, reminderSlots: [] };
  const made = materializeForEvent(workspace, { id: 'e', date: '2030-11-13', stage: 'READY' }, { now: '2030-11-02T03:00:00.000Z' });
  assert.deepEqual(made.created, []);
  assert.equal(made.issues.length, 1);
  assert.equal(workspace.autoNotify.rules.confirmed.enabled, false);
  assert.ok(workspace.autoNotify.rules.confirmed.issue.reason);
  assert.equal(workspace.messages.length, 0);
});

nodeTest('ended and archived events never create automatic notices', () => {
  const workspace = { ...emptyWorkspace(), participants: [person('a')] };
  workspace.autoNotify = { rules: { confirmed: { enabled: true, body: '안내', enabledAt: '2030-11-01T00:00:00.000Z' } }, notified: { confirmed: [] }, reminderSlots: [] };
  for (const stage of ['ENDED', 'ARCHIVED']) assert.deepEqual(materializeForEvent(workspace, { id: 'e', date: '2030-11-13', stage }, { now: '2030-11-02T03:00:00.000Z' }).created, [], stage);
});

dbTest('saving a rule baselines current confirmations; the maintenance pass creates and queues exactly one send', async () => {
  const h = await startApiHarness();
  try {
    const eventId = `auto-${crypto.randomUUID()}`, manager = `manager-${crypto.randomUUID()}`;
    const workspace = emptyWorkspace();
    workspace.participants = [person('old')];
    await insertAccount(h.database, { id: manager, role: 'MANAGER', name: '합성 운영자', email: `${manager}@example.test`, orgId: LEGACY_ORG });
    await insertEvent(h.database, { id: eventId, slug: eventId, orgId: LEGACY_ORG, payload: { id: eventId, slug: eventId, name: '합성 행사', date: '2030-11-13', stage: 'READY', features: [] }, workspace });
    await insertMembership(h.database, manager, eventId, ['all']);
    const cookie = await sessionCookie(h, manager);
    const send = (command, payload) => requestJson(h.baseUrl, `/api/events/${eventId}/commands`, { method: 'POST', cookie, body: { commandId: crypto.randomUUID(), command, payload } });
    const read = async () => (await h.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [eventId])).rows[0].payload;

    assert.equal((await send('autoNotify.save', { rule: 'confirmed', enabled: true, body: '' })).status, 400);
    assert.equal((await send('autoNotify.save', { rule: 'confirmed', enabled: true, body: '{{없는변수}}' })).status, 400);
    assert.equal((await send('autoNotify.save', { rule: 'other', enabled: true, body: '안내' })).status, 400);
    assert.equal((await send('autoNotify.save', { rule: 'reminder', enabled: true, body: '안내', days: 40, time: '18:00' })).status, 400);
    const saved = await send('autoNotify.save', { rule: 'confirmed', enabled: true, body: '{{이름}}님 참가가 확정되었습니다.' });
    assert.equal(saved.status, 200, JSON.stringify(saved.json));
    let state = await read();
    assert.deepEqual(state.autoNotify.notified.confirmed, ['old'], 'people confirmed before enabling are never messaged');
    assert.equal(state.messages.length, 0);

    const none = await materializeAutoNotices(h.database, { now: new Date().toISOString() });
    assert.equal(none.created, 0);

    state.participants.push(person('fresh'));
    await h.database.query('UPDATE event_workspaces SET payload=$2::jsonb WHERE event_id=$1', [eventId, JSON.stringify(state)]);
    const now = new Date().toISOString();
    const first = await materializeAutoNotices(h.database, { now });
    assert.equal(first.created, 1);
    const second = await materializeAutoNotices(h.database, { now });
    assert.equal(second.created, 0, 'the same person is never announced twice');
    state = await read();
    assert.equal(state.messages.length, 1);
    assert.equal(state.messages[0].status, 'SCHEDULED');
    assert.deepEqual(state.messages[0].recipientIds, ['fresh']);

    const queued = await enqueueDueScheduled(h.database, { now: new Date().toISOString(), eventIds: [eventId] });
    assert.equal(queued.enqueued, 1, JSON.stringify(queued));
    state = await read();
    assert.equal(state.messages[0].status, 'SENDING');
    const outbox = await h.database.query('SELECT count(*)::int AS n FROM message_outbox WHERE event_id=$1', [eventId]).catch(() => null);
    if (outbox) assert.equal(outbox.rows[0].n, 1);

    const off = await send('autoNotify.save', { rule: 'confirmed', enabled: false });
    assert.equal(off.status, 200);
    assert.equal((await read()).autoNotify.rules.confirmed.enabled, false);

    // 배포 옵트인이 없으면 유지보수 루프는 아무것도 만들지 않는다.
    const provider = { state: { connected: true, provider: 'solapi' } };
    state = await read(); state.participants.push(person('later')); state.autoNotify.rules.confirmed.enabled = true;
    await h.database.query('UPDATE event_workspaces SET payload=$2::jsonb WHERE event_id=$1', [eventId, JSON.stringify(state)]);
    const idle = await runMessageMaintenance(h.database, provider, { enabled: true, autoSendDue: false });
    assert.equal(idle.autoNotices, null);
    assert.equal((await read()).messages.length, 1);
  } finally { await h.close(); }
});

dbTest('people who drop out or change after an automatic notice was made do not stop it for the others', async () => {
  const h = await startApiHarness();
  try {
    const eventId = `auto-${crypto.randomUUID()}`, workspace = emptyWorkspace();
    workspace.participants = crowd(6);
    workspace.autoNotify = { rules: { confirmed: { enabled: true, body: '{{이름}}님 참가가 확정되었습니다.', enabledAt: '2026-01-01T00:00:00.000Z' } }, notified: { confirmed: [] }, reminderSlots: [] };
    await insertEvent(h.database, { id: eventId, slug: eventId, orgId: LEGACY_ORG, payload: { id: eventId, slug: eventId, name: '합성 행사', date: '2030-11-13', stage: 'READY', features: [] }, workspace });
    const read = async () => (await h.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [eventId])).rows[0].payload;
    const edit = async (change) => { const state = await read(); change(state.participants); await h.database.query('UPDATE event_workspaces SET payload=$2::jsonb WHERE event_id=$1', [eventId, JSON.stringify(state)]); };
    const now = new Date().toISOString(), seen = [];
    const provider = { state: { connected: true, provider: 'solapi' }, groupMessages: async () => ({ ok: true, messages: {} }),
      sendBatch: async (batch) => { seen.push(...batch); return { accepted: true, groupId: 'G-1', rejected: [], registered: batch.map((item) => ({ participantId: item.participantId, accepted: true, type: 'SMS' })) }; } };
    assert.equal((await materializeAutoNotices(h.database, { now })).created, 1);

    // Between making it and queueing it: one cancels, one gets another number.
    await edit((people) => { people[0].status = 'CANCELLED'; people[1].phone = '01099990001'; });
    const queued = await enqueueDueScheduled(h.database, { now, eventIds: [eventId], providerKind: 'solapi' });
    assert.deepEqual([queued.enqueued, queued.skippedDue], [1, []]);
    // Between queueing it and handing it over: another one is taken off, one is renamed.
    await edit((people) => { people[2].revoked = true; people[3].name = '바뀐 이름'; });
    await drainMessageOutbox(h.database, provider);
    assert.deepEqual(seen.map((one) => [one.participantId, one.to, one.variables['이름']]), [
      ['p1', '01099990001', '합성 p1'], ['p3', '01010000003', '바뀐 이름'], ['p4', '01010000004', '합성 p4'], ['p5', '01010000005', '합성 p5']]);
    const [message] = (await read()).messages;
    assert.deepEqual([message.status, message.recipientIds, message.deliveries.map((one) => one.participantId)], ['SENDING', ['p1', 'p3', 'p4', 'p5'], ['p1', 'p3', 'p4', 'p5']]);
    assert.equal(message.recipientChangeCount, undefined);
    assert.deepEqual((await read()).autoNotify.notified.confirmed, ['p1', 'p3', 'p4', 'p5'], 'the two who were taken off have not been told');

    // Nobody is left: nothing goes out, and the record says why.
    await edit((people) => { people.push(person('last', 'APPROVED', '01055556666')); });
    seen.length = 0;
    await materializeAutoNotices(h.database, { now });
    await enqueueDueScheduled(h.database, { now, eventIds: [eventId], providerKind: 'solapi' });
    await edit((people) => { people.at(-1).status = 'CANCELLED'; });
    await drainMessageOutbox(h.database, provider);
    const [none] = (await read()).messages;
    assert.deepEqual([seen.length, none.status, none.recipientChangeCount, none.recipientIds], [0, 'FAILED', 1, ['last']]);

    // The two are confirmed again: they get their notice, and nobody gets a second one.
    await edit((people) => { people[0].status = 'APPROVED'; people[2].revoked = false; });
    await materializeAutoNotices(h.database, { now });
    assert.deepEqual((await read()).messages[0].recipientIds, ['p0', 'p2']);
  } finally { await h.close(); }
});

nodeTest('automatic notices are wired as an opt-in maintenance step and a section of the template screen', () => {
  const fs = require('node:fs');
  const maintenance = fs.readFileSync('server/message-maintenance.js', 'utf8');
  const guarded = maintenance.slice(maintenance.indexOf('if (autoSendDue) {'), maintenance.indexOf('} else {', maintenance.indexOf('if (autoSendDue) {')));
  assert.match(guarded, /materializeAutoNotices\(/u, 'rule-driven campaigns exist only when the deployment opted into automatic sends');
  assert.doesNotMatch(maintenance.slice(maintenance.indexOf('} else {')), /materializeAutoNotices\(/u);
  assert.match(fs.readFileSync('server/event-permissions.js', 'utf8'), /'autoNotify\.save': 'messages'/u);
  assert.match(fs.readFileSync('apps/web/lib/event-capabilities.ts', 'utf8'), /"autoNotify\.save": "messages"/u);
  // 자동 안내는 템플릿 설정에서 켜져 있거나 서버가 저절로 껐을 때만 보인다(owner 2026-12-25, web-template-settings가 그려서 본다). 옛 탭 주소도 그 자리로 간다.
  const templates = 'apps/web/app/console/events/[id]/messages/templates/';
  assert.match(fs.readFileSync('apps/web/app/console/events/[id]/messages/page.tsx', 'utf8'), /"#auto-notify-heading": `\$\{templates\}#auto-notify-heading`/u, 'the old address is forwarded');
  const panel = fs.readFileSync(`${templates}AutoNotify.tsx`, 'utf8');
  assert.match(panel, /<MessageGroup id="auto-notify-heading" title="자동 안내">/u);
  assert.match(panel, /<EventAsk [\s\S]{0,300}?yes=\{on \? "켜기" : "끄기"\}/u, 'the row switch asks before it changes anything');
});

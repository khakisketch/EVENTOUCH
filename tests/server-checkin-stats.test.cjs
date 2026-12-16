'use strict';

// W02-C: aggregates, rejected-scan attempts and the history read. The journey runs
// through real scan commands (no injected inside/everIn).

const { test: nodeTest, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const {
  databaseUrl, startApiHarness, insertAccount, insertEvent, insertMembership, insertAssignment,
  sessionCookie, requestJson, LEGACY_ORG,
} = require('./helpers/postgres-api-server.cjs');

const test = databaseUrl ? nodeTest : (name, fn) => nodeTest(name, { skip: 'set EVENTOUCH_TEST_DATABASE_URL to an isolated PostgreSQL test database' }, fn);
const suffix = crypto.randomUUID().replace(/-/g, '').slice(0, 12);
const accounts = { manager: `cs-manager-${suffix}`, staff: `cs-staff-${suffix}`, outsider: `cs-outsider-${suffix}`, owner: `cs-owner-${suffix}`, foreign: `cs-foreign-${suffix}` };
const OTHER_ORG = `org-cs-b-${suffix}`;
const cookies = {};
let harness;
let counter = 0;
const cid = () => `cs-${crypto.randomUUID()}`;

function person(eventId, name, extra = {}) {
  return {
    id: `person-${crypto.randomUUID()}`, name, phone: '01012345678', email: '', company: `${name} 회사`, group: '일반', status: 'APPROVED',
    inside: false, everIn: false, revoked: false, ticket: `ET:${eventId}:T-${crypto.randomBytes(32).toString('base64url')}`,
    ticketExpiresAt: new Date(Date.now() + 10 * 86400000).toISOString(), paymentStatus: 'FREE', answers: {}, consent: null,
    createdAt: new Date().toISOString(), ...extra,
  };
}

async function fixture(people) {
  counter += 1;
  const id = `cs-${counter}-${suffix}`;
  const desks = [
    { id: `in-${counter}-${suffix}`, name: '정문 입장', action: 'IN', mode: 'desk', open: true },
    { id: `out-${counter}-${suffix}`, name: '정문 퇴장', action: 'OUT', mode: 'desk', open: true },
  ];
  const participants = people(id);
  await insertEvent(harness.database, {
    orgId: LEGACY_ORG, id, slug: id,
    payload: { id, slug: id, name: '집계 행사', date: '2026-12-01', start: '09:00', end: '17:00', capacity: 100, stage: 'LIVE', features: [] },
    workspace: {
      participants, desks, booths: [], assignments: [], checks: [], visits: [], audit: [],
      publishedFields: [{ id: 'diet', label: '식이', type: 'text', required: false }],
    },
  });
  await insertMembership(harness.database, accounts.manager, id, ['all']);
  const assignmentId = `assignment-${crypto.randomUUID()}`;
  await insertAssignment(harness.database, { id: assignmentId, accountId: accounts.staff, eventId: id, type: 'DESK', targetId: desks[0].id });
  return { id, inDesk: desks[0].id, outDesk: desks[1].id, assignmentId, participants };
}

const scan = (event, deskId, body, { id = cid(), actor = 'manager' } = {}) =>
  requestJson(harness.baseUrl, `/api/events/${event.id}/commands`, {
    method: 'POST', cookie: cookies[actor],
    body: { commandId: id, command: 'check.scan', payload: { deskId, ...body } },
  });
const stats = (event, query = '', actor = 'manager') => requestJson(harness.baseUrl, `/api/events/${event.id}/checkin-stats${query}`, { cookie: cookies[actor] });
const history = (event, query = '', actor = 'manager') => requestJson(harness.baseUrl, `/api/events/${event.id}/checkin-history${query}`, { cookie: cookies[actor] });

before(async () => {
  if (!databaseUrl) return;
  harness = await startApiHarness();
  await harness.database.query('INSERT INTO organizations (id, name) VALUES ($1, $2)', [OTHER_ORG, '다른 운영사']);
  for (const [key, role, orgId] of [['manager', 'MANAGER'], ['staff', 'STAFF'], ['outsider', 'MANAGER'], ['owner', 'AGENCY'], ['foreign', 'AGENCY', OTHER_ORG]]) {
    await insertAccount(harness.database, { orgId: orgId || LEGACY_ORG, id: accounts[key], role, name: key, email: `${accounts[key]}@example.test` });
    cookies[key] = await sessionCookie(harness, accounts[key]);
  }
});
after(async () => { if (harness) await harness.close(); });

test('IN -> OUT -> IN is one cumulative person, one inside, IN 2, OUT 1, reentry 1; failures stay out of the counts', async () => {
  const event = await fixture((id) => [person(id, '홍길동', { answers: { diet: '=SUM(1,1)' } }), person(id, '김철수'), person(id, '취소자', { status: 'CANCELLED' })]);
  const [hong] = event.participants;
  assert.equal((await scan(event, event.inDesk, { ticket: hong.ticket })).status, 200);
  assert.equal((await scan(event, event.outDesk, { ticket: hong.ticket })).status, 200);
  const last = cid();
  assert.equal((await scan(event, event.inDesk, { ticket: hong.ticket }, { id: last })).status, 200);
  // Replay of a committed scan is not a new attempt and not a new check.
  assert.equal((await scan(event, event.inDesk, { ticket: hong.ticket }, { id: last })).status, 200);

  // Rejections: duplicate entry, unknown ticket (also a ticket from another event).
  const dup = cid();
  assert.equal((await scan(event, event.inDesk, { ticket: hong.ticket }, { id: dup })).status, 409);
  assert.equal((await scan(event, event.inDesk, { ticket: hong.ticket }, { id: dup })).status, 409);
  const other = await fixture((id) => [person(id, '타행사')]);
  assert.equal((await scan(event, event.inDesk, { ticket: other.participants[0].ticket })).status, 404);

  const result = await stats(event);
  assert.equal(result.status, 200, JSON.stringify(result.json));
  const s = result.json;
  assert.deepEqual([s.total, s.cumulative, s.inside, s.exited, s.notEntered], [2, 1, 1, 0, 1]);
  assert.deepEqual([s.inCount, s.outCount, s.reentry], [2, 1, 1]);
  const inDesk = s.byDesk.find((d) => d.deskId === event.inDesk);
  assert.deepEqual([inDesk.in, inDesk.inPeople, inDesk.deskName], [2, 1, '정문 입장']);
  assert.equal(s.hourly.reduce((n, h) => n + h.in, 0), 2);
  assert.equal(s.failures.total, 2, 'same command id counts once');
  const codes = Object.fromEntries(s.failures.byCode.map((c) => [c.code, c.count]));
  assert.equal(codes.ALREADY_CHECKED_IN, 1);
  assert.equal(codes.TICKET_NOT_FOUND, 1);
  assert.ok(s.failures.recent.length <= 50);
  assert.equal(JSON.stringify(s).includes(hong.ticket), false);
  const raw = await harness.database.query('SELECT * FROM checkin_attempts WHERE event_id=$1', [event.id]);
  assert.equal(JSON.stringify(raw.rows).includes('T-'), false, 'no ticket text stored');
  // The other event saw none of it.
  assert.equal((await stats(other)).json.failures.total, 0);

  // Filters: desk and range narrow the activity numbers, not the snapshot.
  const byOut = (await stats(event, `?deskId=${event.outDesk}`)).json;
  assert.deepEqual([byOut.inCount, byOut.outCount, byOut.total], [0, 1, 2]);
  const future = (await stats(event, '?from=2099-01-01')).json;
  assert.deepEqual([future.inCount, future.outCount], [0, 0]);
  assert.equal((await stats(event, '?from=nope')).status, 400);
});

test('history is one row per action with published extra fields; failures filter by result; roles and events are bounded', async () => {
  const event = await fixture((id) => [person(id, '이영희', { answers: { diet: '+cmd', secret: 'hidden' } })]);
  const [lee] = event.participants;
  await scan(event, event.inDesk, { ticket: lee.ticket });
  await scan(event, event.inDesk, { ticket: lee.ticket });
  await scan(event, event.outDesk, { participantId: lee.id });
  const all = (await history(event)).json;
  assert.deepEqual(all.fields, [{ id: 'diet', label: '식이' }]);
  assert.equal(all.rows.length, 3);
  const ok = all.rows.filter((r) => r.result === 'SUCCESS');
  assert.equal(ok.length, 2);
  assert.ok(ok.every((r) => r.name === '이영희' && r.answers.diet === '+cmd' && !('secret' in r.answers) && r.deskName));
  assert.equal(all.rows.find((r) => r.result === 'FAILED').resultCode, 'ALREADY_CHECKED_IN');
  assert.equal((await history(event, '?action=OUT')).json.rows.filter((r) => r.action === 'OUT').length, 1);
  assert.equal((await history(event, '?result=FAILED')).json.rows.length, 1);
  assert.equal((await history(event, '?result=SUCCESS')).json.rows.length, 2);
  assert.equal((await history(event, '?action=SIDEWAYS')).status, 400);
  // Staff with a desk assignment and a manager with no membership are refused.
  assert.equal((await history(event, '', 'staff')).status, 403);
  assert.equal((await stats(event, '', 'staff')).status, 403);
  assert.ok([403, 404].includes((await history(event, '', 'outsider')).status));
  assert.ok([403, 404].includes((await stats(event, '', 'outsider')).status));
});

test('an erased participant is detached from earlier failed attempts', async () => {
  const event = await fixture((id) => [person(id, '삭제 대상')]);
  const [target] = event.participants;
  await scan(event, event.inDesk, { ticket: target.ticket });
  await scan(event, event.inDesk, { ticket: target.ticket });
  await scan(event, event.outDesk, { ticket: target.ticket });
  const before = await harness.database.query('SELECT participant_id FROM checkin_attempts WHERE event_id=$1', [event.id]);
  assert.equal(before.rows[0].participant_id, target.id);
  const erased = await requestJson(harness.baseUrl, `/api/events/${event.id}/commands`, {
    method: 'POST', cookie: cookies.manager,
    body: { commandId: cid(), command: 'participant.erase', payload: { id: target.id } },
  });
  assert.equal(erased.status, 200, JSON.stringify(erased.json));
  const after = await harness.database.query('SELECT participant_id FROM checkin_attempts WHERE event_id=$1', [event.id]);
  assert.equal(after.rows[0].participant_id, null);
});

const workspaceOf = async (event) => (await harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [event.id])).rows[0].payload;
const command = (event, name, payload, actor = 'manager') => requestJson(harness.baseUrl, `/api/events/${event.id}/commands`, {
  method: 'POST', cookie: cookies[actor], body: { commandId: cid(), command: name, payload },
});

test('revoked, erased and cancelled registrations leave the population (same as the live screen)', async () => {
  const event = await fixture((id) => [person(id, '정상'), person(id, '회수', { revoked: true }), person(id, '삭제', { erased: true }), person(id, '취소', { cancelled: true })]);
  const s = (await stats(event)).json;
  assert.deepEqual([s.total, s.notEntered], [1, 1]);
});

test('a corrected check leaves the counts and stays visible in the history as corrected', async () => {
  const event = await fixture((id) => [person(id, '정정 대상'), person(id, '그대로')]);
  const [wrong, stays] = event.participants;
  const entry = await scan(event, event.inDesk, { ticket: wrong.ticket });
  await scan(event, event.inDesk, { ticket: stays.ticket });
  const corrected = await command(event, 'check.correct', { id: entry.json.checkId, reason: '잘못 스캔' });
  assert.equal(corrected.status, 200, JSON.stringify(corrected.json));
  const s = (await stats(event)).json;
  assert.deepEqual([s.cumulative, s.inside, s.inCount], [1, 1, 1]);
  const rows = (await history(event)).json.rows.filter((r) => r.name === '정정 대상');
  assert.deepEqual(rows.map((r) => r.corrected), [true]);
});

test('a participant cancelled after entering leaves every count', async () => {
  const event = await fixture((id) => [person(id, '입장 후 취소'), person(id, '남는 사람')]);
  const [gone, stays] = event.participants;
  await scan(event, event.inDesk, { ticket: gone.ticket });
  await scan(event, event.inDesk, { ticket: stays.ticket });
  assert.equal((await scan(event, event.outDesk, { ticket: gone.ticket })).status, 200);
  const cancelled = await command(event, 'participant.status', { ids: [gone.id], status: 'CANCELLED' });
  assert.equal(cancelled.status, 200, JSON.stringify(cancelled.json));
  const s = (await stats(event)).json;
  assert.deepEqual([s.total, s.cumulative, s.inside, s.inCount, s.outCount], [1, 1, 1, 1, 0]);
});

test('an attendance reconciliation changes who is inside without inventing a check row', async () => {
  const event = await fixture((id) => [person(id, '대조 대상', { inside: false, everIn: true })]);
  const [target] = event.participants;
  const ws = await workspaceOf(event);
  ws.checks = [{ id: 'entry-a', participantId: target.id, name: target.name, action: 'IN', deskId: event.inDesk, actor: accounts.manager, at: '2026-11-07T01:00:00.000Z', corrected: false, before: { inside: false, everIn: false } }];
  await harness.database.query('UPDATE event_workspaces SET payload=$2::jsonb WHERE event_id=$1', [event.id, JSON.stringify(ws)]);
  const boot = await requestJson(harness.baseUrl, `/api/events/${event.id}/bootstrap`, { cookie: cookies.manager });
  const candidate = boot.json.state.workspaces[event.id].participants[0].attendanceReconciliation;
  assert.ok(candidate && candidate.fingerprint);
  assert.deepEqual([(await stats(event)).json.inside, (await stats(event)).json.needsReview], [0, 1]);
  const done = await command(event, 'check.reconcile', { participantId: target.id, checkId: 'entry-a', action: 'IN', fingerprint: candidate.fingerprint, reason: '현장 책임자가 위치를 대조함', confirmed: true });
  assert.equal(done.status, 200, JSON.stringify(done.json));
  const s = (await stats(event)).json;
  assert.deepEqual([s.inside, s.cumulative, s.inCount, s.needsReview], [1, 1, 1, 0]);
  assert.equal((await workspaceOf(event)).checks.length, 1, 'no new check row');
});

test('registration type comes from participants created through real commands', async () => {
  const event = await fixture(() => []);
  const pre = await command(event, 'participant.create', { name: '사전 참가자', phone: '01077770011', registrationType: 'PRE' });
  const onsite = await command(event, 'participant.create', { name: '현장 참가자', phone: '01077770012', registrationType: 'ONSITE' });
  assert.equal(pre.status, 201, JSON.stringify(pre.json));
  assert.equal(onsite.status, 201, JSON.stringify(onsite.json));
  const ws = await workspaceOf(event);
  for (const created of ws.participants) assert.equal((await scan(event, event.inDesk, { ticket: created.ticket })).status, 200);
  const rows = (await history(event)).json.rows;
  assert.equal(rows.find((r) => r.name === '사전 참가자').registrationType, 'PRE');
  assert.equal(rows.find((r) => r.name === '현장 참가자').registrationType, 'ONSITE');
});

test('permission matrix: owner allowed, other org and non-member denied, anonymous 401, strict dates 400', async () => {
  const event = await fixture((id) => [person(id, '권한 확인')]);
  for (const route of [stats, history]) {
    assert.equal((await route(event, '', 'owner')).status, 200);
    assert.equal((await route(event, '', 'manager')).status, 200);
    assert.equal((await route(event, '', 'staff')).status, 403);
    assert.equal((await route(event, '', 'outsider')).status, 403);
    { const r = await route(event, '', 'foreign'); assert.deepEqual([r.status, r.json.code], [409, 'ORGANIZATION_CONTEXT_CHANGED']); assert.equal(JSON.stringify(r.json).includes('권한 확인'), false); }
    assert.equal((await route(event, '', 'nobody')).status, 401);
    assert.equal((await route({ id: `missing-${suffix}` }, '', 'owner')).status, 404);
    for (const bad of ['2026-02-30', '2026-13-01', '20261201', '2026-12-01T10:00', 'tomorrow']) {
      assert.equal((await route(event, `?from=${encodeURIComponent(bad)}`)).status, 400, bad);
    }
    assert.equal((await route(event, `?from=${encodeURIComponent('2026-12-01T10:00:00+09:00')}&to=2026-12-31`)).status, 200);
  }
});

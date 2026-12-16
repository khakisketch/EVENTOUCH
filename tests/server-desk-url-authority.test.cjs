'use strict';

// 데스크 전용 접속 주소(현장 장비 기획서 DESK-03·04·06, HT01·HT02): 주소는 `?desk=`만 가리킬 뿐 권한이 아니다.
// 실제 명령(check.scan)과 실제 부트스트랩 읽기로, 주소를 안다는 사실이 아니라 로그인한 계정의 행사·데스크 권한이
// 서버에서 매번 확인됨을 본다. 클라이언트가 보여 주는 안내와 상관없이 서버가 막는다.
const { test: nodeTest, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const {
  databaseUrl,
  startApiHarness,
  insertAccount,
  insertEvent,
  insertMembership,
  insertAssignment,
  sessionCookie,
  requestJson,
  deleteFixtureRows,
  LEGACY_ORG,
} = require('./helpers/postgres-api-server.cjs');

const test = databaseUrl
  ? nodeTest
  : (name, fn) => nodeTest(name, { skip: 'set EVENTOUCH_TEST_DATABASE_URL to an isolated PostgreSQL test database' }, fn);

const suffix = crypto.randomUUID().replace(/-/g, '');
const accountIds = {
  manager: `desk-url-manager-${suffix}`,
  limited: `desk-url-limited-${suffix}`,
  assigned: `desk-url-assigned-${suffix}`,
  unassigned: `desk-url-unassigned-${suffix}`,
};
const eventIds = [];
let harness;
let cookies = {};
let fixtureNumber = 0;

const commandId = () => `cmd-${crypto.randomUUID()}`;

function makeParticipant(name) {
  return {
    id: `person-${crypto.randomUUID()}`, name,
    phone: `010${String(crypto.randomInt(10000000, 99999999))}`, email: '', company: '', group: '일반',
    status: 'APPROVED', inside: false, everIn: false, revoked: false,
    ticket: `ET:desk-url:T-${crypto.randomBytes(32).toString('base64url')}`,
    ticketExpiresAt: new Date(Date.now() + 10 * 86400000).toISOString(),
    registrationType: 'PRE', paymentStatus: 'FREE', answers: {}, consent: null, createdAt: new Date().toISOString(),
  };
}

async function createFixture({ stage = 'LIVE' } = {}) {
  fixtureNumber += 1;
  const id = `desk-url-${fixtureNumber}-${suffix}`;
  const deskIn = `desk-in-${fixtureNumber}-${suffix}`;
  const deskOut = `desk-out-${fixtureNumber}-${suffix}`;
  const participants = [makeParticipant('주소 검증 가'), makeParticipant('주소 검증 나'), makeParticipant('주소 검증 다')];
  const workspace = {
    participants,
    desks: [
      { id: deskIn, name: '입장 데스크', action: 'IN', mode: 'desk', open: true },
      { id: deskOut, name: '퇴장 데스크', action: 'OUT', mode: 'desk', open: true },
    ],
    booths: [], assignments: [], checks: [], visits: [], audit: [], stampMode: 'STAFF', allowReentry: true,
  };
  await insertEvent(harness.database, {
    orgId: LEGACY_ORG, id, slug: id,
    payload: { id, slug: id, name: '데스크 주소 검증 행사', date: '2026-12-01', start: '09:00', end: '17:00', capacity: 100, stage, features: [] },
    workspace,
  });
  await insertMembership(harness.database, accountIds.manager, id, ['all']);
  eventIds.push(id);
  return { id, deskIn, deskOut, participants };
}

async function readWorkspace(eventId) {
  return (await harness.database.query('SELECT payload FROM event_workspaces WHERE event_id = $1', [eventId])).rows[0].payload;
}

async function writeWorkspace(eventId, workspace) {
  await harness.database.query('UPDATE event_workspaces SET payload = $2::jsonb WHERE event_id = $1', [eventId, JSON.stringify(workspace)]);
}

async function assign(event, accountId, targetId) {
  const assignment = { id: `assignment-${crypto.randomUUID()}`, accountId, eventId: event.id, type: 'DESK', targetId };
  await insertAssignment(harness.database, assignment);
  const saved = await readWorkspace(event.id);
  saved.assignments.push({ id: assignment.id, accountId, type: 'DESK', targetId });
  await writeWorkspace(event.id, saved);
  return assignment;
}

function command(eventId, name, payload, { actor = 'manager', assignmentId, cookie } = {}) {
  return requestJson(harness.baseUrl, `/api/events/${eventId}/commands`, {
    method: 'POST', cookie: cookie ?? cookies[actor], body: { commandId: commandId(), command: name, assignmentId, payload },
  });
}

const scan = (event, person, deskId, options) => command(event.id, 'check.scan', { deskId, ticket: person.ticket }, options);
const checks = async (event) => (await readWorkspace(event.id)).checks;

before(async () => {
  if (!databaseUrl) return;
  harness = await startApiHarness();
  for (const [key, role, name] of [['manager', 'MANAGER', '행사 매니저'], ['limited', 'MANAGER', '현장 권한 없는 매니저'],
    ['assigned', 'STAFF', '배정된 스태프'], ['unassigned', 'STAFF', '배정 없는 스태프']]) {
    await insertAccount(harness.database, { orgId: LEGACY_ORG, id: accountIds[key], role, name, email: `${accountIds[key]}@example.test` });
    cookies[key] = await sessionCookie(harness, accountIds[key]);
  }
});

after(async () => {
  if (!harness) return;
  try {
    await deleteFixtureRows(harness.database, { eventIds, accountIds: Object.values(accountIds) });
  } finally {
    await harness.close();
  }
});

test('HT01: a manager with the desk grant scans on the desk the address names; another event\'s desk is refused', async () => {
  const event = await createFixture();
  const other = await createFixture();
  const ok = await scan(event, event.participants[0], event.deskIn);
  assert.equal(ok.status, 200, JSON.stringify(ok.json));
  assert.equal((await checks(event)).length, 1);
  // 주소의 desk가 다른 행사의 데스크이면 이 행사의 명령은 그 데스크를 알지 못한다.
  const crossed = await scan(event, event.participants[1], other.deskIn);
  assert.ok([400, 403, 404].includes(crossed.status), `crossed desk is refused: ${crossed.status} ${JSON.stringify(crossed.json)}`);
  assert.equal((await checks(event)).length, 1);
  // 다른 행사에 대한 권한이 없는 계정은 그 행사에 어떤 명령도 보낼 수 없다.
  await harness.database.query('DELETE FROM memberships WHERE account_id = $1 AND event_id = $2', [accountIds.manager, other.id]);
  const noMembership = await scan(other, other.participants[0], other.deskIn);
  assert.equal(noMembership.status, 403);
  assert.equal((await checks(other)).length, 0);
});

test('HT01: a manager without the on-site grant is refused, and the refusal writes nothing', async () => {
  const event = await createFixture();
  await insertMembership(harness.database, accountIds.limited, event.id, ['participants']);
  const denied = await scan(event, event.participants[0], event.deskIn, { actor: 'limited' });
  assert.equal(denied.status, 403, JSON.stringify(denied.json));
  assert.equal((await checks(event)).length, 0);
  assert.equal((await readWorkspace(event.id)).participants.find((p) => p.id === event.participants[0].id).inside, false);
});

test('HT01: an unassigned STAFF account cannot scan and sees no desk; the desk URL grants nothing', async () => {
  const event = await createFixture();
  const denied = await scan(event, event.participants[0], event.deskIn, { actor: 'unassigned' });
  assert.ok([403, 404].includes(denied.status), `unassigned: ${denied.status}`);
  assert.equal((await checks(event)).length, 0);
  // 같은 계정이 다른 데스크에 배정돼 있어도 주소가 가리키는 데스크에는 닿지 않는다.
  const assignment = await assign(event, accountIds.assigned, event.deskOut);
  const wrongDesk = await scan(event, event.participants[0], event.deskIn, { actor: 'assigned', assignmentId: assignment.id });
  assert.ok([403, 404].includes(wrongDesk.status), `assigned elsewhere: ${wrongDesk.status}`);
  assert.equal((await checks(event)).length, 0);
  const view = await requestJson(harness.baseUrl, '/api/bootstrap', { cookie: cookies.unassigned });
  const seen = view.json?.state?.workspaces?.[event.id]?.desks ?? [];
  assert.equal(seen.length, 0, 'an unassigned staff account is not even told which desks exist');
});

test('DESK-03/06: an assigned STAFF account scans on its desk through the desk URL; revoking the assignment refuses the very next scan', async () => {
  const event = await createFixture();
  const assignment = await assign(event, accountIds.assigned, event.deskIn);
  const view = await requestJson(harness.baseUrl, '/api/bootstrap', { cookie: cookies.assigned });
  const seen = view.json?.state?.workspaces?.[event.id]?.desks ?? [];
  assert.ok(seen.some((desk) => desk.id === event.deskIn), 'the assigned staff account is told about its own desk');
  const first = await scan(event, event.participants[0], event.deskIn, { actor: 'assigned', assignmentId: assignment.id });
  assert.equal(first.status, 200, JSON.stringify(first.json));
  assert.equal((await checks(event)).length, 1);
  // 근무 중 배정 회수(DESK-06): 같은 세션·같은 주소에서 다음 스캔부터 서버가 거절한다. 이미 확정된 기록은 그대로다.
  const revoked = await command(event.id, 'staff.unassign', { id: assignment.id });
  assert.equal(revoked.status, 200, JSON.stringify(revoked.json));
  const after = await scan(event, event.participants[1], event.deskIn, { actor: 'assigned', assignmentId: assignment.id });
  assert.ok([403, 404, 409].includes(after.status), `after revoke: ${after.status} ${JSON.stringify(after.json)}`);
  assert.equal((await checks(event)).length, 1, 'the refused scan wrote nothing; the earlier check stays');
  const view2 = await requestJson(harness.baseUrl, '/api/bootstrap', { cookie: cookies.assigned });
  assert.equal((view2.json?.state?.workspaces?.[event.id]?.desks ?? []).length, 0, 'a revoked staff account no longer sees the desk');
});

test('HT01: a closed or deleted desk and an ended event refuse new scans on the server; records stay', async () => {
  const event = await createFixture();
  const first = await scan(event, event.participants[0], event.deskIn);
  assert.equal(first.status, 200);
  assert.equal((await command(event.id, 'desk.set-open', { id: event.deskIn, open: false })).status, 200);
  const closed = await scan(event, event.participants[1], event.deskIn);
  assert.equal(closed.status, 409);
  assert.equal(closed.json.code, 'DESK_CLOSED');
  assert.equal((await command(event.id, 'desk.set-open', { id: event.deskIn, open: true })).status, 200);
  const removed = await command(event.id, 'desk.delete', { ids: [event.deskOut] });
  assert.equal(removed.status, 200, JSON.stringify(removed.json));
  const deleted = await scan(event, event.participants[1], event.deskOut);
  assert.ok([404, 409].includes(deleted.status), `deleted desk: ${deleted.status}`);
  assert.equal((await checks(event)).filter((check) => check.participantId === event.participants[1].id).length, 0);
  // 행사 종료: 새 스캔은 막히고 이미 확정된 기록은 그대로다.
  assert.equal((await command(event.id, 'event.stage', { stage: 'ENDED' })).status, 200);
  const ended = await scan(event, event.participants[2], event.deskIn);
  assert.equal(ended.status, 409, JSON.stringify(ended.json));
  assert.equal((await checks(event)).length, 1);
});

test('HT02: a new session for the same account reaches the same desk scope and history (a laptop swap)', async () => {
  const event = await createFixture();
  const assignment = await assign(event, accountIds.assigned, event.deskIn);
  const before = await scan(event, event.participants[0], event.deskIn, { actor: 'assigned', assignmentId: assignment.id });
  assert.equal(before.status, 200, JSON.stringify(before.json));
  // 새 노트북 = 같은 계정의 새 로그인 세션. 이전 기기의 쿠키 없이도 같은 데스크 권한이 그대로 있다.
  const freshCookie = await sessionCookie(harness, accountIds.assigned);
  assert.notEqual(freshCookie, cookies.assigned);
  const view = await requestJson(harness.baseUrl, '/api/bootstrap', { cookie: freshCookie });
  assert.equal(view.status, 200);
  const desks = view.json.state.workspaces[event.id].desks.map((desk) => desk.id);
  assert.deepEqual(desks, [event.deskIn]);
  const after = await scan(event, event.participants[1], event.deskIn, { cookie: freshCookie, assignmentId: assignment.id });
  assert.equal(after.status, 200, JSON.stringify(after.json));
  assert.equal((await checks(event)).length, 2, 'history from the first laptop is kept and continues');
  // 새 세션이어도 배정 밖 데스크는 열리지 않는다.
  const outside = await scan(event, event.participants[2], event.deskOut, { cookie: freshCookie, assignmentId: assignment.id });
  assert.ok([403, 404].includes(outside.status), `outside the assignment: ${outside.status}`);
});

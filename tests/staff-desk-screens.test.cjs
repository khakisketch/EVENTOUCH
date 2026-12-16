'use strict';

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
  agency: `deskscreen-agency-${suffix}`,
  manager: `deskscreen-manager-${suffix}`,
  staff: `deskscreen-staff-${suffix}`,
  otherStaff: `deskscreen-other-staff-${suffix}`,
};
const eventIds = [];
let harness;
let cookies = {};
let fixtureNumber = 0;

function commandId() {
  return `cmd-${crypto.randomUUID()}`;
}

function makeParticipant(eventId, name, overrides = {}) {
  return {
    id: `person-${crypto.randomUUID()}`,
    name,
    phone: `010${String(crypto.randomInt(10000000, 99999999))}`,
    email: '',
    company: '',
    group: '일반',
    status: 'APPROVED',
    inside: false,
    everIn: false,
    revoked: false,
    ticket: `ET:${eventId}:T-${crypto.randomBytes(32).toString('base64url')}`,
    ticketExpiresAt: new Date(Date.now() + 10 * 86400000).toISOString(),
    registrationType: 'PRE',
    paymentStatus: 'FREE',
    answers: {},
    consent: null,
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

async function createFixture({
  stage = 'LIVE',
  features = ['stamp'],
  allowReentry = true,
  participants = [],
  stampMode = 'STAFF',
} = {}) {
  fixtureNumber += 1;
  const id = `deskscreen-${fixtureNumber}-${suffix}`;
  const slug = `deskscreen-${fixtureNumber}-${suffix}`;
  const deskIn = `desk-in-${fixtureNumber}-${suffix}`;
  const deskOut = `desk-out-${fixtureNumber}-${suffix}`;
  const boothId = `booth-${fixtureNumber}-${suffix}`;
  const workspace = {
    participants,
    desks: [
      { id: deskIn, name: '입장 데스크', action: 'IN', mode: 'kiosk', open: true, nametag: true },
      { id: deskOut, name: '퇴장 데스크', action: 'OUT', mode: 'tablet', open: true },
    ],
    booths: [
      {
        id: boothId,
        name: '체험 부스',
        zone: '로비',
        status: 'OPEN',
        capacity: 10,
        limit: 1,
        used: 0,
        startsAt: '',
        endsAt: '',
      },
    ],
    assignments: [],
    checks: [],
    visits: [],
    audit: [],
    stampMode,
    allowReentry,
    publishedFields: [
      { id: 'meal', label: '식사', type: 'text', showAtDesk: true },
      { id: 'secret', label: '내부 메모', type: 'text', showAtDesk: false },
      { id: 'vip', label: 'VIP', type: 'checkbox', showAtDesk: true },
    ],
    fields: [{ id: 'draftOnly', label: '초안 항목', type: 'text', showAtDesk: true }],
  };
  await insertEvent(harness.database, {orgId: LEGACY_ORG,
    id,
    slug,
    payload: {
      id,
      slug,
      name: '현장 운영 검증 행사',
      date: '2026-12-01',
      start: '09:00',
      end: '17:00',
      capacity: 100,
      stage,
      features,
    },
    workspace,
  });
  await insertMembership(harness.database, accountIds.manager, id, ['all']);
  eventIds.push(id);
  return { id, slug, deskIn, deskOut, boothId, workspace };
}

async function seedAssignment(event, { accountId = accountIds.staff, type = 'DESK', targetId } = {}) {
  const assignment = {
    id: `assignment-${crypto.randomUUID()}`,
    accountId,
    eventId: event.id,
    type,
    targetId: targetId || (type === 'DESK' ? event.deskIn : event.boothId),
  };
  await insertAssignment(harness.database, assignment);
  const saved = await readWorkspace(event.id);
  saved.assignments.push({
    id: assignment.id,
    accountId: assignment.accountId,
    type: assignment.type,
    targetId: assignment.targetId,
  });
  await writeWorkspace(event.id, saved);
  return assignment;
}

async function readWorkspace(eventId) {
  const result = await harness.database.query(
    'SELECT payload FROM event_workspaces WHERE event_id = $1',
    [eventId]
  );
  return result.rows[0].payload;
}

async function writeWorkspace(eventId, workspace) {
  await harness.database.query(
    'UPDATE event_workspaces SET payload = $2::jsonb WHERE event_id = $1',
    [eventId, JSON.stringify(workspace)]
  );
}

function operatorCommand(eventId, command, payload, {
  actor = 'manager',
  assignmentId,
  id = commandId(),
} = {}) {
  return requestJson(harness.baseUrl, `/api/events/${eventId}/commands`, {
    method: 'POST',
    cookie: cookies[actor],
    body: { commandId: id, command, assignmentId, payload },
  });
}

function attendeeBoothCommand(event, ticket, code, id = commandId()) {
  return requestJson(harness.baseUrl, `/api/events/${event.id}/commands`, {
    method: 'POST',
    bearer: ticket,
    body: { commandId: id, command: 'booth.visit', payload: { code } },
  });
}

async function assignStaff(event, { accountId = accountIds.staff, type = 'DESK', targetId } = {}) {
  return operatorCommand(event.id, 'staff.assign', {
    accountId,
    type,
    targetId: targetId || (type === 'DESK' ? event.deskIn : event.boothId),
  });
}

async function scan(event, participant, {
  actor = 'manager',
  assignmentId,
  deskId = event.deskIn,
  id = commandId(),
} = {}) {
  return operatorCommand(event.id, 'check.scan', { deskId, ticket: participant.ticket }, {
    actor,
    assignmentId,
    id,
  });
}

before(async () => {
  if (!databaseUrl) return;
  harness = await startApiHarness();
  for (const [key, role, name] of [
    ['agency', 'AGENCY', '운영사 관리자'],
    ['manager', 'MANAGER', '행사 매니저'],
    ['staff', 'STAFF', '현장 스태프'],
    ['otherStaff', 'STAFF', '다른 스태프'],
  ]) {
    await insertAccount(harness.database, {orgId: LEGACY_ORG,
      id: accountIds[key],
      role,
      name,
      email: `${accountIds[key]}@example.test`,
    });
    cookies[key] = await sessionCookie(harness, accountIds[key]);
  }
});

after(async () => {
  if (!harness) return;
  try {
    await deleteFixtureRows(harness.database, {
      eventIds,
      accountIds: Object.values(accountIds),
    });
  } finally {
    await harness.close();
  }
});


function deskParticipantUrl(event, deskId, participantId, assignmentId) {
  return `/api/events/${event.id}/desks/${deskId}/participants/${participantId}${assignmentId ? `?assignmentId=${assignmentId}` : ''}`;
}

test('desk save accepts the kiosk screen, keeps it through open/close, and rejects unknown screens', async () => {
  const event = await createFixture({ stage: 'READY' });
  const created = await operatorCommand(event.id, 'desk.save', { name: '키오스크 데스크', action: 'IN', mode: 'kiosk', open: true });
  assert.equal(created.status, 201, JSON.stringify(created.json));
  assert.equal(created.json.desk.mode, 'kiosk');
  const closed = await operatorCommand(event.id, 'desk.set-open', { id: created.json.desk.id, open: false });
  assert.equal(closed.status, 200, JSON.stringify(closed.json));
  const reopened = await operatorCommand(event.id, 'desk.set-open', { id: created.json.desk.id, open: true });
  assert.equal(reopened.status, 200, JSON.stringify(reopened.json));
  assert.equal((await readWorkspace(event.id)).desks.find((d) => d.id === created.json.desk.id).mode, 'kiosk');
  const bad = await operatorCommand(event.id, 'desk.save', { name: '알 수 없는 화면', action: 'IN', mode: 'wall', open: true });
  assert.equal(bad.status, 400);
});

test('the staff projection carries the desk screen mode of assigned desks only', async () => {
  const person = makeParticipant('x', '집계 참가자', { answers: { meal: '채식' } });
  const event = await createFixture({ participants: [person] });
  await seedAssignment(event);
  const res = await requestJson(harness.baseUrl, `/api/events/${event.id}/bootstrap`, { cookie: cookies.staff });
  assert.equal(res.status, 200, JSON.stringify(res.json).slice(0, 300));
  const workspace = res.json.state.workspaces[event.id];
  const desks = workspace.desks;
  assert.deepEqual(desks.map((d) => [d.id, d.mode]), [[event.deskIn, 'kiosk']]);
  assert.equal(JSON.stringify(res.json).includes('채식') || JSON.stringify(res.json).includes(person.phone), false, 'no extra-field values in the bulk projection');
});

test('a desk-screen participant detail shows the contact and only the show-at-desk published fields', async () => {
  const person = makeParticipant('x', '상세 참가자', { company: '이벤터치', group: '운영', registrationType: 'ONSITE', answers: { meal: '채식', secret: '비공개', vip: true, draftOnly: '초안값' } });
  const event = await createFixture({ participants: [person] });
  const assignment = await seedAssignment(event);
  const staff = await requestJson(harness.baseUrl, deskParticipantUrl(event, event.deskIn, person.id, assignment.id), { cookie: cookies.staff });
  assert.equal(staff.status, 200, JSON.stringify(staff.json));
  const detail = staff.json.participant;
  assert.equal(detail.name, '상세 참가자');
  assert.equal(detail.phone, person.phone);
  assert.equal(detail.company, '이벤터치');
  assert.equal(detail.registrationType, 'ONSITE');
  assert.deepEqual(detail.extras, [{ label: '식사', value: '채식' }, { label: 'VIP', value: '예' }]);
  const text = JSON.stringify(staff.json);
  assert.equal(text.includes('비공개') || text.includes('초안값') || text.includes('ET:'), false);
  const manager = await requestJson(harness.baseUrl, deskParticipantUrl(event, event.deskIn, person.id), { cookie: cookies.manager });
  assert.equal(manager.status, 200, JSON.stringify(manager.json));
});

test('a desk-screen participant detail is refused to unassigned staff, other desks, other events and attendees', async () => {
  const person = makeParticipant('x', '비공개 참가자');
  const event = await createFixture({ participants: [person] });
  const other = await createFixture({ participants: [makeParticipant('y', '다른 행사 참가자')] });
  const assignment = await seedAssignment(event);
  const otherAssignment = await seedAssignment(event, { accountId: accountIds.otherStaff, targetId: event.deskOut });
  const denied = (res) => assert.ok([401, 403, 404].includes(res.status), `${res.status} ${JSON.stringify(res.json)}`);
  // a staff account with no assignment of its own
  denied(await requestJson(harness.baseUrl, deskParticipantUrl(event, event.deskIn, person.id, 'assignment-none'), { cookie: cookies.otherStaff }));
  // assigned to another desk of the same event, asking about this desk
  denied(await requestJson(harness.baseUrl, deskParticipantUrl(event, event.deskIn, person.id, otherAssignment.id), { cookie: cookies.otherStaff }));
  // the assignment id of another staff account
  denied(await requestJson(harness.baseUrl, deskParticipantUrl(event, event.deskIn, person.id, assignment.id), { cookie: cookies.otherStaff }));
  // assigned staff of event 1 reading event 2
  denied(await requestJson(harness.baseUrl, deskParticipantUrl(other, other.deskIn, other.workspace.participants[0].id, assignment.id), { cookie: cookies.staff }));
  // a participant of another event through this desk
  const crossed = await requestJson(harness.baseUrl, deskParticipantUrl(event, event.deskIn, other.workspace.participants[0].id, assignment.id), { cookie: cookies.staff });
  assert.equal(crossed.status, 404);
  // an attendee ticket is not a staff login
  denied(await requestJson(harness.baseUrl, deskParticipantUrl(event, event.deskIn, person.id), { bearer: person.ticket }));
  denied(await requestJson(harness.baseUrl, deskParticipantUrl(event, event.deskIn, person.id), {}));
});

test('a name-tag IN desk admits on the scan itself and printing is not a condition', async () => {
  const person = makeParticipant('x', '스캔 즉시 입장');
  const event = await createFixture({ participants: [person] });
  assert.equal(event.workspace.desks[0].nametag, true);
  const assignment = await seedAssignment(event);
  const id = commandId();
  const first = await scan(event, person, { actor: 'staff', assignmentId: assignment.id, id });
  assert.equal(first.status, 200, JSON.stringify(first.json));
  assert.equal(first.json.action, 'IN');
  let stored = (await readWorkspace(event.id)).participants.find((p) => p.id === person.id);
  assert.equal(stored.inside, true);
  assert.equal(stored.everIn, true);
  // the same command id again is a replay, and a new scan is a duplicate: neither adds a check
  assert.equal((await scan(event, person, { actor: 'staff', assignmentId: assignment.id, id })).status, 200);
  const again = await scan(event, person, { actor: 'staff', assignmentId: assignment.id });
  assert.equal(again.status, 409);
  const workspace = await readWorkspace(event.id);
  assert.equal(workspace.checks.filter((c) => c.participantId === person.id).length, 1);
  assert.equal(workspace.arrivals === undefined || workspace.arrivals.length === 0, true, 'no waiting-list entry was needed');
});

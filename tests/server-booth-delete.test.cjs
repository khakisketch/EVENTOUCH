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
  agency: `bdel-agency-${suffix}`,
  manager: `bdel-manager-${suffix}`,
  staff: `bdel-staff-${suffix}`,
  otherStaff: `bdel-other-staff-${suffix}`,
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
  const id = `bdel-${fixtureNumber}-${suffix}`;
  const slug = `bdel-${fixtureNumber}-${suffix}`;
  const deskIn = `desk-in-${fixtureNumber}-${suffix}`;
  const deskOut = `desk-out-${fixtureNumber}-${suffix}`;
  const boothId = `booth-${fixtureNumber}-${suffix}`;
  const workspace = {
    participants,
    desks: [
      { id: deskIn, name: '입장 데스크', action: 'IN', mode: 'desk', open: true },
      { id: deskOut, name: '퇴장 데스크', action: 'OUT', mode: 'tablet', open: true },
    ],
    booths: [
      {
        id: boothId,
        name: '체험 부스',
        zone: '로비',
        status: 'OPEN',
        capacity: 0,
        limit: 1,
        ticketKind: 'INCREASE',
        ticketQty: 2,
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
  };
  await insertEvent(harness.database, {orgId: LEGACY_ORG,
    id,
    slug,
    payload: {
      id,
      slug,
      name: '이용권 검증 행사',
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


const NOW_OPEN = { startsAt: '', endsAt: '' };

async function enter(event, person) {
  const res = await scan(event, person);
  assert.equal(res.status, 200, JSON.stringify(res.json));
}

async function addBooth(event, fields) {
  const res = await operatorCommand(event.id, 'booth.save', {
    name: fields.name || '부스', zone: '', status: 'OPEN', capacity: 0, limit: 1, ...NOW_OPEN, ...fields,
  });
  assert.equal(res.status, 201, JSON.stringify(res.json));
  return res.json.booth;
}

async function setup(initial = 0, extra = {}) {
  const person = makeParticipant('p', '참가자');
  const event = await createFixture({ participants: [person], stampMode: 'SELF', ...extra });
  person.ticket = `ET:${event.id}:T-${crypto.randomBytes(32).toString('base64url')}`;
  const ws = await readWorkspace(event.id);
  ws.participants[0].ticket = person.ticket;
  if (initial) ws.ticketInitial = initial;
  await writeWorkspace(event.id, ws);
  await enter(event, person); // real state transition: desk scan sets inside
  return { event, person };
}

const code = (event, boothId) => `ET:BOOTH:${event.id}:${boothId}`;
const visit = (event, person, boothId, id) => attendeeBoothCommand(event, person.ticket, code(event, boothId), id);

const publicView = async (event) => (await requestJson(harness.baseUrl, `/api/public/events/${event.slug}`)).json;
const boothIdsOf = (view) => JSON.stringify(view).match(/"booths":(\[.*?\])/u)?.[1] ?? '';

test('a booth made in the console reaches the attendee view, and deleting it takes it away with its map position', async () => {
  const { event, person } = await setup();
  const added = await addBooth(event, { name: '새로 만든 부스' });
  assert.match(boothIdsOf(await publicView(event)), new RegExp(added.id));
  assert.equal((await visit(event, person, event.boothId)).status, 201);
  const ws = await readWorkspace(event.id);
  const map = () => ({ version: 1, image: null, points: [{ boothId: event.boothId, x: 0.2, y: 0.2 }, { boothId: added.id, x: 0.5, y: 0.5 }] });
  ws.boothMap = { draft: map(), published: map() };
  await writeWorkspace(event.id, ws);
  const assigned = await assignStaff(event, { type: 'BOOTH' });
  assert.ok(assigned.status < 300, JSON.stringify(assigned.json));

  const id = commandId();
  const removed = await operatorCommand(event.id, 'booth.delete', { id: event.boothId, expectedName: '체험 부스' }, { id });
  assert.ok(removed.status < 300, JSON.stringify(removed.json));
  assert.equal(removed.json.deleted, event.boothId);

  const view = JSON.stringify(await publicView(event));
  assert.doesNotMatch(view, new RegExp(event.boothId), 'neither the stamp board nor the map names it');
  assert.match(view, new RegExp(added.id));
  assert.doesNotMatch(view, /removedBooths/u);

  const after = await readWorkspace(event.id);
  assert.deepEqual(after.booths.map((item) => item.id), [added.id]);
  assert.equal(after.removedBooths[0].id, event.boothId);
  assert.equal(after.visits.length, 1, 'stamps already given are kept');
  for (const side of ['draft', 'published']) assert.deepEqual(after.boothMap[side].points.map((point) => point.boothId), [added.id]);
  assert.equal(after.assignments.filter((item) => item.type === 'BOOTH').length, 0);
  const rows = await harness.database.query("SELECT active FROM staff_assignments WHERE event_id = $1 AND type = 'BOOTH'", [event.id]);
  assert.deepEqual(rows.rows.map((row) => row.active), [false]);

  const replay = await operatorCommand(event.id, 'booth.delete', { id: event.boothId, expectedName: '체험 부스' }, { id });
  assert.equal(replay.status, 200);
  assert.equal((await readWorkspace(event.id)).removedBooths.length, 1);
  assert.equal((await operatorCommand(event.id, 'booth.delete', { id: event.boothId })).status, 404);
  const scanned = await visit(event, person, event.boothId);
  assert.ok(scanned.status >= 400 && scanned.status < 500, `a printed QR of a removed booth is refused (${scanned.status})`);
});

test('booth deletion refuses a renamed booth, field staff and strangers', async () => {
  const { event } = await setup();
  const renamed = await operatorCommand(event.id, 'booth.delete', { id: event.boothId, expectedName: '예전 이름' });
  assert.equal(renamed.status, 409);
  assert.equal(renamed.json.code, 'BOOTH_CHANGED');
  const assigned = await assignStaff(event, { type: 'BOOTH' });
  for (const options of [{ actor: 'staff', assignmentId: assigned.json.assignment?.id }, { actor: 'otherStaff' }]) {
    const res = await operatorCommand(event.id, 'booth.delete', { id: event.boothId }, options);
    assert.ok([403, 404].includes(res.status), `${options.actor} ${res.status}`);
  }
  assert.equal((await readWorkspace(event.id)).booths.length, 1);
});

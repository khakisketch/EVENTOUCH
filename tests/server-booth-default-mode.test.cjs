'use strict';

// 2026-12-02 staff-scope freeze (docs/design-decisions.md H3, H6).
//
// H3: only the new-event creation template starts the booth certification
// mode as SELF (attendees scan the booth QR). Events that already store a
// mode keep it, and rows that never stored one keep the historical STAFF
// reading without being rewritten.
// H6: a console operator (owner or member with the onsite grant) opens a desk
// and processes entry and exit with no staff assignment at all; the same holds
// for confirming a booth ticket when the event's booth mode is STAFF (H8).

const { test: nodeTest, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const {
  databaseUrl,
  startApiHarness,
  insertAccount,
  insertEvent,
  insertMembership,
  sessionCookie,
  requestJson,
  deleteFixtureRows,
  LEGACY_ORG,
} = require('./helpers/postgres-api-server.cjs');

const test = databaseUrl
  ? nodeTest
  : (name, fn) => nodeTest(name, { skip: 'set EVENTOUCH_TEST_DATABASE_URL to an isolated PostgreSQL test database' }, fn);

const suffix = crypto.randomUUID().replace(/-/g, '').slice(0, 12);
const accountIds = { agency: `bdm-agency-${suffix}`, manager: `bdm-manager-${suffix}` };
const eventIds = [];
const cookies = {};
let harness;

const api = (url, options) => requestJson(harness.baseUrl, url, options);
const commandId = () => `bdm-${crypto.randomUUID()}`;

before(async () => {
  if (!databaseUrl) return;
  harness = await startApiHarness();
  for (const [key, role, name] of [['agency', 'AGENCY', '기본값 소유자'], ['manager', 'MANAGER', '기본값 구성원']]) {
    await insertAccount(harness.database, {
      orgId: LEGACY_ORG, id: accountIds[key], role, name, email: `${accountIds[key]}@example.test`,
    });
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

const storedWorkspace = async (eventId) =>
  (await harness.database.query('SELECT payload FROM event_workspaces WHERE event_id = $1', [eventId])).rows[0].payload;
const storedText = async (eventId) =>
  (await harness.database.query('SELECT payload::text AS p FROM event_workspaces WHERE event_id = $1', [eventId])).rows[0].p;

async function insertLegacyEvent(label, workspace, { stage = 'LIVE' } = {}) {
  const id = `bdm-${label}-${suffix}`;
  const slug = `bdm-${label}-${suffix}`;
  await insertEvent(harness.database, {
    orgId: LEGACY_ORG,
    id,
    slug,
    payload: { id, slug, name: `기본값 ${label}`, date: '2026-12-01', start: '09:00', end: '17:00', capacity: 50, stage, features: ['stamp'] },
    workspace,
  });
  await insertMembership(harness.database, accountIds.manager, id, ['all']);
  eventIds.push(id);
  return id;
}

async function bootstrapMode(eventId) {
  const res = await api(`/api/events/${eventId}/bootstrap`, { cookie: cookies.agency });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  return res.json.state.workspaces[eventId].stampMode;
}

test('a newly created event starts with attendee self-scan booth certification', async () => {
  const created = await api('/api/events', {
    method: 'POST', cookie: cookies.agency,
    body: { commandId: commandId(), name: `기본값 새 행사 ${suffix}`, slug: `bdm-new-${suffix}`, date: '2026-12-01', start: '10:00', end: '17:00', capacity: 50 },
  });
  assert.equal(created.status, 201, JSON.stringify(created.json));
  const id = created.json.event.id;
  eventIds.push(id);
  assert.equal((await storedWorkspace(id)).stampMode, 'SELF', 'creation template stores SELF');
  assert.equal(await bootstrapMode(id), 'SELF', 'the console reads SELF');
});

test('a duplicate keeps the source mode; a source that never stored one stays STAFF', async () => {
  const staffSource = await insertLegacyEvent('dup-staff', { participants: [], desks: [], booths: [], stampMode: 'STAFF' });
  const selfSource = await insertLegacyEvent('dup-self', { participants: [], desks: [], booths: [], stampMode: 'SELF' });
  const silentSource = await insertLegacyEvent('dup-silent', { participants: [], desks: [], booths: [] });
  const expected = [[staffSource, 'STAFF'], [selfSource, 'SELF'], [silentSource, 'STAFF']];
  for (const [sourceId, mode] of expected) {
    const dup = await api(`/api/events/${sourceId}/duplicate`, {
      method: 'POST', cookie: cookies.agency,
      body: { commandId: commandId(), name: `복제 ${mode}`, slug: `bdm-dup-${mode.toLowerCase()}-${crypto.randomUUID().slice(0, 8)}`, date: '2026-12-05', start: '10:00', end: '17:00', capacity: 50 },
    });
    assert.equal(dup.status, 201, JSON.stringify(dup.json));
    eventIds.push(dup.json.event.id);
    assert.equal((await storedWorkspace(dup.json.event.id)).stampMode, mode, `duplicate of ${sourceId} keeps ${mode}`);
  }
});

test('a duplicate keeps the starting ticket setting', async () => {
  const source = await insertLegacyEvent('dup-tickets', { participants: [], desks: [], booths: [], stampMode: 'SELF', ticketInitial: 3 });
  const dup = await api(`/api/events/${source}/duplicate`, {
    method: 'POST', cookie: cookies.agency,
    body: { commandId: commandId(), name: '이용권 복제', slug: `bdm-dup-tickets-${crypto.randomUUID().slice(0, 8)}`, date: '2026-12-05', start: '10:00', end: '17:00', capacity: 50 },
  });
  assert.equal(dup.status, 201, JSON.stringify(dup.json));
  eventIds.push(dup.json.event.id);
  assert.equal((await storedWorkspace(dup.json.event.id)).ticketInitial, 3);
});

test('existing events keep their stored mode and old rows without one read as STAFF without being rewritten', async () => {
  const staffId = await insertLegacyEvent('existing-staff', { participants: [], desks: [], booths: [], stampMode: 'STAFF' });
  const selfId = await insertLegacyEvent('existing-self', { participants: [], desks: [], booths: [], stampMode: 'SELF' });
  const oldId = await insertLegacyEvent('existing-old', { participants: [], desks: [], booths: [] });

  assert.equal(await bootstrapMode(staffId), 'STAFF');
  assert.equal(await bootstrapMode(selfId), 'SELF');
  assert.equal(await bootstrapMode(oldId), 'STAFF', 'a row that never stored a mode keeps the historical reading');

  const before = await storedText(oldId);
  assert.ok(!before.includes('stampMode'), 'fixture carries no stored mode');
  await bootstrapMode(oldId);
  assert.equal(await storedText(oldId), before, 'reads do not backfill the new default');

  // An unrelated write keeps the old row's reading and never invents SELF.
  const desk = await api(`/api/events/${oldId}/commands`, {
    method: 'POST', cookie: cookies.agency,
    body: { commandId: commandId(), command: 'desk.save', payload: { name: '기본값 데스크', action: 'IN', mode: 'desk', confirmDirection: true } },
  });
  assert.equal(desk.status, 201, JSON.stringify(desk.json));
  assert.notEqual((await storedWorkspace(oldId)).stampMode, 'SELF', 'an unrelated write does not flip an old event to SELF');
  assert.equal(await bootstrapMode(oldId), 'STAFF');
  assert.equal(await bootstrapMode(staffId), 'STAFF');
  assert.equal(await bootstrapMode(selfId), 'SELF');
});

test('console operators open a desk and process entry and exit with no staff assignment (H6)', async () => {
  const person = {
    id: `person-${crypto.randomUUID()}`, name: '배정 없는 참가자', phone: `010${crypto.randomInt(10000000, 99999999)}`,
    email: '', company: '', group: '일반', status: 'APPROVED', inside: false, everIn: false, revoked: false,
    ticket: `ET:bdm-h6-${suffix}:T-${crypto.randomBytes(32).toString('base64url')}`,
    ticketExpiresAt: new Date(Date.now() + 10 * 86400000).toISOString(),
    registrationType: 'PRE', paymentStatus: 'FREE', answers: {}, consent: null, createdAt: new Date().toISOString(),
  };
  const deskIn = `bdm-desk-in-${suffix}`;
  const deskOut = `bdm-desk-out-${suffix}`;
  const id = await insertLegacyEvent('h6', {
    participants: [person],
    desks: [
      { id: deskIn, name: '입장 데스크', action: 'IN', mode: 'desk', open: true },
      { id: deskOut, name: '퇴장 데스크', action: 'OUT', mode: 'desk', open: true },
    ],
    booths: [], assignments: [], checks: [], visits: [], audit: [], allowReentry: true,
  });
  const command = (actor, name, payload) => api(`/api/events/${id}/commands`, {
    method: 'POST', cookie: cookies[actor], body: { commandId: commandId(), command: name, payload },
  });

  // The owner stops and reopens a desk, then admits the person.
  assert.equal((await command('agency', 'desk.set-open', { id: deskIn, open: false })).status, 200);
  assert.equal((await command('agency', 'desk.set-open', { id: deskIn, open: true })).status, 200);
  const entered = await command('agency', 'check.scan', { deskId: deskIn, ticket: person.ticket });
  assert.equal(entered.status, 200, JSON.stringify(entered.json));
  // A member holding the onsite grant processes the exit at the other desk.
  const left = await command('manager', 'check.scan', { deskId: deskOut, ticket: person.ticket });
  assert.equal(left.status, 200, JSON.stringify(left.json));
  const saved = await storedWorkspace(id);
  assert.deepEqual(saved.assignments, [], 'no assignment was created or needed');
  const checks = saved.checks.filter((check) => check.participantId === person.id);
  assert.deepEqual(checks.map((check) => check.action).sort(), ['IN', 'OUT']);
});

test('console operators confirm a booth ticket in a STAFF-mode event with no staff assignment (H6 for booths, H8)', async () => {
  const person = {
    id: `person-${crypto.randomUUID()}`, name: '배정 없는 부스 참가자', phone: `010${crypto.randomInt(10000000, 99999999)}`,
    email: '', company: '', group: '일반', status: 'APPROVED', inside: true, everIn: true, revoked: false,
    ticket: `ET:bdm-h8-${suffix}:T-${crypto.randomBytes(32).toString('base64url')}`,
    ticketExpiresAt: new Date(Date.now() + 10 * 86400000).toISOString(),
    registrationType: 'PRE', paymentStatus: 'FREE', answers: {}, consent: null, createdAt: new Date().toISOString(),
  };
  const boothId = `bdm-booth-${suffix}`;
  const id = await insertLegacyEvent('h8', {
    participants: [person],
    desks: [{ id: `bdm-desk-h8-${suffix}`, name: '입장 데스크', action: 'IN', mode: 'desk', open: true }],
    booths: [{ id: boothId, name: '확인 부스', status: 'OPEN', used: 0, capacity: 0, limit: 2 }],
    assignments: [], checks: [], visits: [], audit: [], allowReentry: true, stampMode: 'STAFF',
  });
  assert.equal(await bootstrapMode(id), 'STAFF');
  const command = (actor) => api(`/api/events/${id}/commands`, {
    method: 'POST', cookie: cookies[actor], body: { commandId: commandId(), command: 'booth.visit', payload: { boothId, ticket: person.ticket } },
  });
  const done = await command('agency');
  assert.equal(done.status, 201, JSON.stringify(done.json));
  const saved = await storedWorkspace(id);
  assert.deepEqual(saved.assignments, [], 'no assignment was created or needed');
  assert.equal(saved.visits.filter((visit) => visit.participantId === person.id && visit.boothId === boothId).length, 1);
});

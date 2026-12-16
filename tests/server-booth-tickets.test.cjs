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
  agency: `tickets-agency-${suffix}`,
  manager: `tickets-manager-${suffix}`,
  staff: `tickets-staff-${suffix}`,
  otherStaff: `tickets-other-staff-${suffix}`,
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
  const id = `tickets-${fixtureNumber}-${suffix}`;
  const slug = `tickets-${fixtureNumber}-${suffix}`;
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

test('ticket-table-5-1-increase-decrease-and-refuse-at-zero', async () => {
  const { event, person } = await setup(0);
  const a = await addBooth(event, { name: 'A', ticketKind: 'INCREASE', ticketQty: 2 });
  const b = await addBooth(event, { name: 'B', ticketKind: 'INCREASE', ticketQty: 1 });
  const g = await addBooth(event, { name: '가챠', ticketKind: 'DECREASE', ticketQty: 1 });
  assert.equal(a.ticketKind, 'INCREASE');
  const ra = await visit(event, person, a.id);
  assert.equal(ra.status, 201, JSON.stringify(ra.json));
  assert.equal(ra.json.delta, 2); assert.equal(ra.json.balanceAfter, 2);
  const rb = await visit(event, person, b.id);
  assert.equal(rb.json.balanceAfter, 3);
  for (const left of [2, 1, 0]) {
    const r = await visit(event, person, g.id);
    assert.equal(r.status, 201, JSON.stringify(r.json));
    assert.equal(r.json.delta, -1); assert.equal(r.json.balanceAfter, left);
  }
  const before = await readWorkspace(event.id);
  const refused = await visit(event, person, g.id);
  assert.equal(refused.status, 409);
  assert.equal(refused.json.code, 'TICKET_INSUFFICIENT');
  const after = await readWorkspace(event.id);
  assert.equal(after.visits.length, before.visits.length);
  assert.deepEqual(after.booths, before.booths, 'used counters unchanged');
});

test('initial-tickets-let-first-gacha-succeed-and-setting-is-validated', async () => {
  const { event, person } = await setup(0);
  const g = await addBooth(event, { name: '가챠', ticketKind: 'DECREASE', ticketQty: 1 });
  const none = await visit(event, person, g.id);
  assert.equal(none.status, 409);
  const set = await operatorCommand(event.id, 'stamp.goal.save', { ticketInitial: 3 });
  assert.equal(set.status, 200, JSON.stringify(set.json));
  assert.equal((await readWorkspace(event.id)).ticketInitial, 3);
  const r = await visit(event, person, g.id);
  assert.equal(r.status, 201); assert.equal(r.json.balanceAfter, 2);
  const bad = await operatorCommand(event.id, 'stamp.goal.save', { ticketInitial: -1 });
  assert.equal(bad.status, 400);
  const tooLow = await operatorCommand(event.id, 'stamp.goal.save', { ticketInitial: 0 });
  assert.equal(tooLow.status, 409);
  assert.equal((await readWorkspace(event.id)).ticketInitial, 3);
});

test('last-ticket-concurrent-requests-yield-exactly-one-success', async () => {
  const { event, person } = await setup(1);
  const g = await addBooth(event, { name: '가챠', ticketKind: 'DECREASE', ticketQty: 1 });
  const results = await Promise.all([visit(event, person, g.id), visit(event, person, g.id), visit(event, person, g.id)]);
  assert.equal(results.filter((r) => r.status === 201).length, 1, JSON.stringify(results.map((r) => r.status)));
  assert.equal(results.filter((r) => r.json && r.json.code === 'TICKET_INSUFFICIENT').length, 2);
  const ws = await readWorkspace(event.id);
  assert.equal(ws.visits.length, 1);
});

test('same-command-id-replays-once-and-does-not-double-spend', async () => {
  const { event, person } = await setup(5);
  const g = await addBooth(event, { name: '가챠', ticketKind: 'DECREASE', ticketQty: 2 });
  const id = commandId();
  const first = await visit(event, person, g.id, id);
  const replay = await visit(event, person, g.id, id);
  assert.equal(first.status, 201);
  assert.equal(replay.status, 200);
  assert.deepEqual(replay.json, first.json);
  const ws = await readWorkspace(event.id);
  assert.equal(ws.visits.length, 1);
  assert.equal(ws.visits[0].balanceAfter, 3);
  // same id, different booth is a mismatch, not a second spend
  const other = await addBooth(event, { name: 'B' });
  const mismatch = await visit(event, person, other.id, id);
  assert.equal(mismatch.status, 409);
  assert.equal((await readWorkspace(event.id)).visits.length, 1);
});

test('rejections-change-nothing-and-gacha-skips-per-person-limit', async () => {
  const { event, person } = await setup(10);
  const other = await setup(10);
  const g = await addBooth(event, { name: '가챠', ticketKind: 'DECREASE', ticketQty: 1, limit: 1 });
  const inc = await addBooth(event, { name: 'A', ticketKind: 'INCREASE', ticketQty: 1, limit: 1 });
  const closed = await addBooth(event, { name: 'C', status: 'CLOSED', ticketKind: 'DECREASE' });
  const waiting = await addBooth(event, { name: 'W', status: 'WAITING', ticketKind: 'DECREASE' });
  const full = await addBooth(event, { name: 'F', capacity: 1, ticketKind: 'INCREASE' });
  const past = await addBooth(event, { name: 'P', ticketKind: 'DECREASE',
    startsAt: new Date(Date.now() - 7200000).toISOString(), endsAt: new Date(Date.now() - 3600000).toISOString() });
  assert.equal((await visit(event, person, g.id)).status, 201);
  assert.equal((await visit(event, person, g.id)).status, 201, 'gacha ignores 1인 limit');
  assert.equal((await visit(event, person, inc.id)).status, 201);
  assert.equal((await visit(event, person, inc.id)).status, 409, 'INCREASE limit applies');
  assert.equal((await visit(event, person, full.id)).status, 201);
  const snapshot = JSON.stringify(await readWorkspace(event.id));
  for (const id of [closed.id, waiting.id, full.id, past.id]) {
    assert.equal((await visit(event, person, id)).status, 409);
  }
  // other event's booth code, other person's ticket on this booth
  const cross = await attendeeBoothCommand(event, person.ticket, code(other.event, g.id));
  assert.equal(cross.status, 400);
  const foreign = await attendeeBoothCommand(event, other.person.ticket, code(event, g.id));
  assert.ok(foreign.status >= 400, String(foreign.status));
  assert.equal(JSON.stringify(await readWorkspace(event.id)), snapshot);
});

test('corrections-refund-spends-and-block-negative-balance', async () => {
  const { event, person } = await setup(0);
  const a = await addBooth(event, { name: 'A', ticketKind: 'INCREASE', ticketQty: 1 });
  const g = await addBooth(event, { name: '가챠', ticketKind: 'DECREASE', ticketQty: 1 });
  const va = commandId(), vg = commandId();
  assert.equal((await visit(event, person, a.id, va)).status, 201);
  assert.equal((await visit(event, person, g.id, vg)).status, 201);
  const blocked = await operatorCommand(event.id, 'booth.visit-correct', { visitId: va, reason: '오인증' });
  assert.equal(blocked.status, 409);
  assert.equal(blocked.json.code, 'TICKET_BALANCE_WOULD_GO_NEGATIVE');
  assert.equal((await readWorkspace(event.id)).visits.find((v) => v.id === va).corrected, undefined);
  const refund = await operatorCommand(event.id, 'booth.visit-correct', { visitId: vg, reason: '오인증' });
  assert.equal(refund.status, 200, JSON.stringify(refund.json));
  const again = await visit(event, person, g.id);
  assert.equal(again.status, 201);
  assert.equal(again.json.balanceAfter, 0);
});

test('booth-ticket-config-defaults-and-lock-after-visits', async () => {
  const { event, person } = await setup(0);
  const created = await addBooth(event, { name: '새 부스' });
  assert.equal(created.ticketKind, 'INCREASE'); assert.equal(created.ticketQty, 1);
  const badQty = await operatorCommand(event.id, 'booth.save', { id: created.id, name: 'x', status: 'OPEN', capacity: 0, limit: 1, ticketQty: 100 });
  assert.equal(badQty.status, 400);
  assert.equal((await visit(event, person, created.id)).status, 201);
  const locked = await operatorCommand(event.id, 'booth.save', { id: created.id, name: '새 부스', status: 'OPEN', capacity: 0, limit: 1, ticketKind: 'DECREASE' });
  assert.equal(locked.status, 409);
  assert.equal(locked.json.code, 'BOOTH_TICKET_LOCKED');
  const rename = await operatorCommand(event.id, 'booth.save', { id: created.id, name: '이름변경', status: 'OPEN', capacity: 0, limit: 1 });
  assert.equal(rename.status, 200);
  assert.equal(rename.json.booth.ticketKind, 'INCREASE');
});

test('legacy-booth-without-ticket-fields-keeps-old-behavior', async () => {
  const { event, person } = await setup(0);
  const ws = await readWorkspace(event.id);
  delete ws.booths[0].ticketKind; delete ws.booths[0].ticketQty;
  await writeWorkspace(event.id, ws);
  const r = await visit(event, person, event.boothId);
  assert.equal(r.status, 201);
  assert.equal(Object.hasOwn(r.json, 'delta'), false);
  const row = (await readWorkspace(event.id)).visits[0];
  assert.equal(Object.hasOwn(row, 'delta'), false);
  const proj = (await requestJson(harness.baseUrl, `/api/public/events/${event.slug}/ticket`, { headers: { authorization: `Bearer ${person.ticket}` } })).json.workspace;
  assert.equal(proj.ticketBalance, 0);
});

test('public-projection-exposes-only-own-balance-and-opening-url-state-is-read-only', async () => {
  const { event, person } = await setup(1);
  const second = makeParticipant(event.id, '다른 참가자');
  const ws = await readWorkspace(event.id);
  ws.participants.push(second);
  await writeWorkspace(event.id, ws);
  await enter(event, second);
  const g = await addBooth(event, { name: '가챠', ticketKind: 'DECREASE', ticketQty: 1 });
  assert.equal((await visit(event, person, g.id)).status, 201);
  const read = async (ticket) => (await requestJson(harness.baseUrl, `/api/public/events/${event.slug}/ticket`, { headers: { authorization: `Bearer ${ticket}` } })).json.workspace;
  const mine = await read(person.ticket);
  const theirs = await read(second.ticket);
  assert.equal(mine.ticketBalance, 0);
  assert.equal(theirs.ticketBalance, 1);
  assert.ok(mine.visits.every((v) => v.participantId === person.id));
  assert.equal(theirs.visits.length, 0);
  assert.equal(JSON.stringify(theirs).includes(person.id), false);
  const booth = mine.booths.find((x) => x.id === g.id);
  assert.equal(booth.ticketKind, 'DECREASE'); assert.equal(booth.ticketQty, 1);
  // repeated reads (what opening a booth URL does) never change state
  const snap = JSON.stringify(await readWorkspace(event.id));
  await read(person.ticket); await read(second.ticket);
  await requestJson(harness.baseUrl, `/api/public/events/${event.slug}`);
  assert.equal(JSON.stringify(await readWorkspace(event.id)), snap);
});

test('booth-link-survives-ticket-recovery-and-poster-uses-home-route', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const web = path.join(__dirname, '../apps/web/app/event/[slug]');
  const home = fs.readFileSync(path.join(web, 'home/HomeShell.tsx'), 'utf8');
  const recover = fs.readFileSync(path.join(web, 'ticket/recover/RecoverForm.tsx'), 'utf8');
  assert.match(home, /ticket\/recover\?next=\$\{encodeURIComponent\(next\)\}/);
  assert.match(home, /home\?view=stamp&booth=\$\{encodeURIComponent\(booth\)\}/);
  assert.match(recover, /get\("next"\)/);
  assert.match(recover, /next\.startsWith\(`\/event\/\$\{encodeURIComponent\(slug\)\}\/home\?view=stamp&booth=`\)/);
  assert.match(recover, /router\.push\(next\)/);
  const poster = fs.readFileSync(path.join(__dirname, '../apps/web/app/console/events/[id]/operations/DeskPoster.tsx'), 'utf8');
  assert.match(poster, /\/home\?view=stamp&booth=/);
});

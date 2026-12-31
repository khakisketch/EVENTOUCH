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

// A booth that takes tickets is also used up to its 1인 횟수 (owner 2026-12-23); the balance tests below leave room for it.
async function addBooth(event, fields) {
  const res = await operatorCommand(event.id, 'booth.save', {
    name: fields.name || '부스', zone: '', status: 'OPEN', capacity: 0, limit: fields.ticketKind === 'DECREASE' ? 20 : 1, ...NOW_OPEN, ...fields,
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

test('rejections-change-nothing-and-every-booth-keeps-its-per-person-limit', async () => {
  const { event, person } = await setup(10);
  const other = await setup(10);
  const g = await addBooth(event, { name: '음료', ticketKind: 'DECREASE', ticketQty: 1, limit: 2 });
  const inc = await addBooth(event, { name: 'A', ticketKind: 'INCREASE', ticketQty: 1, limit: 1 });
  const closed = await addBooth(event, { name: 'C', status: 'CLOSED', ticketKind: 'DECREASE' });
  const waiting = await addBooth(event, { name: 'W', status: 'WAITING', ticketKind: 'DECREASE' });
  const full = await addBooth(event, { name: 'F', capacity: 1, ticketKind: 'INCREASE' });
  const past = await addBooth(event, { name: 'P', ticketKind: 'DECREASE',
    startsAt: new Date(Date.now() - 7200000).toISOString(), endsAt: new Date(Date.now() - 3600000).toISOString() });
  assert.equal((await visit(event, person, g.id)).status, 201);
  assert.equal((await visit(event, person, g.id)).status, 201, 'the second of two uses');
  const third = await visit(event, person, g.id);
  assert.deepEqual([third.status, third.json.code], [409, 'BOOTH_LIMIT_REACHED'], 'tickets are left (10), the 1인 횟수 is not');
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
  // another event's ticket is not a ticket of this event: the booth is not found for it
  const foreign = await attendeeBoothCommand(event, other.person.ticket, code(event, g.id));
  assert.equal(foreign.status, 404, JSON.stringify(foreign.json));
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
  assert.match(poster, /`home\?view=stamp&booth=\$\{encodeURIComponent\(booth\.id\)\}`/);
});

test('staff-mode-gacha-spends-and-refuses-through-the-staff-path', async () => {
  const { event, person } = await setup(2, { stampMode: 'STAFF' });
  const g = await addBooth(event, { name: '가챠', ticketKind: 'DECREASE', ticketQty: 2 });
  const other = await addBooth(event, { name: '다른 부스', ticketKind: 'INCREASE', ticketQty: 1 });
  const mine = await assignStaff(event, { type: 'BOOTH', targetId: g.id });
  assert.equal(mine.status, 201, JSON.stringify(mine.json));
  const asStaff = (boothId, ticket = person.ticket, id = commandId(), assignmentId = mine.json.assignment.id, actor = 'staff') =>
    operatorCommand(event.id, 'booth.visit', { boothId, ticket }, { actor, assignmentId, id });
  const ok = await asStaff(g.id);
  assert.equal(ok.status, 201, JSON.stringify(ok.json));
  assert.equal(ok.json.delta, -2); assert.equal(ok.json.balanceAfter, 0);
  const snap = JSON.stringify(await readWorkspace(event.id));
  const refused = await asStaff(g.id);
  assert.equal(refused.status, 409); assert.equal(refused.json.code, 'TICKET_INSUFFICIENT');
  // a staff member assigned to one booth cannot certify at another
  const wrongBooth = await asStaff(other.id);
  assert.equal(wrongBooth.status, 403, JSON.stringify(wrongBooth.json));
  // and a staff member without any assignment cannot certify at all
  const unassigned = await asStaff(g.id, person.ticket, commandId(), undefined, 'otherStaff');
  assert.ok([401, 403].includes(unassigned.status), String(unassigned.status));
  assert.equal(JSON.stringify(await readWorkspace(event.id)), snap);
  // the attendee-scan path is closed while the event runs staff mode
  const guest = await visit(event, person, g.id);
  assert.equal(guest.status, 409); assert.equal(guest.json.code, 'BOOTH_MODE_CHANGED');
});

test('staff-visit-in-self-mode-is-refused', async () => {
  const { event, person } = await setup(2);
  const g = await addBooth(event, { name: '가챠', ticketKind: 'DECREASE', ticketQty: 1 });
  const res = await operatorCommand(event.id, 'booth.visit', { boothId: g.id, ticket: person.ticket });
  assert.equal(res.status, 409); assert.equal(res.json.code, 'BOOTH_MODE_CHANGED');
  assert.equal((await readWorkspace(event.id)).visits.length, 0);
});

test('a refused spend is not remembered: the same command id succeeds once the balance allows it', async () => {
  const { event, person } = await setup(0);
  const g = await addBooth(event, { name: '가챠', ticketKind: 'DECREASE', ticketQty: 1 });
  const id = commandId();
  const first = await visit(event, person, g.id, id);
  assert.equal(first.status, 409); assert.equal(first.json.code, 'TICKET_INSUFFICIENT');
  assert.equal((await operatorCommand(event.id, 'stamp.goal.save', { ticketInitial: 1 })).status, 200);
  const retry = await visit(event, person, g.id, id);
  assert.equal(retry.status, 201, JSON.stringify(retry.json));
  assert.equal(retry.json.balanceAfter, 0);
  assert.equal((await readWorkspace(event.id)).visits.length, 1);
});

test('gacha capacity runs out, a correction gives the stock back, and a second correction is refused', async () => {
  const { event, person } = await setup(5);
  const g = await addBooth(event, { name: '가챠', ticketKind: 'DECREASE', ticketQty: 1, capacity: 1 });
  const id = commandId();
  assert.equal((await visit(event, person, g.id, id)).status, 201);
  const full = await visit(event, person, g.id);
  assert.equal(full.status, 409); assert.equal(full.json.code, 'BOOTH_UNAVAILABLE');
  let ws = await readWorkspace(event.id);
  assert.equal(ws.booths.find((b) => b.id === g.id).used, 1);
  const fix = await operatorCommand(event.id, 'booth.visit-correct', { visitId: id, reason: '오인증' });
  assert.equal(fix.status, 200, JSON.stringify(fix.json));
  ws = await readWorkspace(event.id);
  assert.equal(ws.booths.find((b) => b.id === g.id).used, 0);
  const again = await operatorCommand(event.id, 'booth.visit-correct', { visitId: id, reason: '또' });
  assert.equal(again.status, 409); assert.equal(again.json.code, 'VISIT_ALREADY_CORRECTED');
  const next = await visit(event, person, g.id);
  assert.equal(next.status, 201); assert.equal(next.json.balanceAfter, 4);
});

test('stamp-goal prize is minted, cancelled by a refund correction and minted again with gacha visits', async () => {
  const { event, person } = await setup(1, { features: ['stamp', 'reward'] });
  const a = await addBooth(event, { name: 'A', ticketKind: 'INCREASE', ticketQty: 1 });
  const g = await addBooth(event, { name: '가챠', ticketKind: 'DECREASE', ticketQty: 1 });
  assert.equal((await operatorCommand(event.id, 'stamp.goal.save', { count: 2, prize: '텀블러' })).status, 200);
  assert.equal((await visit(event, person, a.id)).status, 201);
  const vg = commandId();
  const reached = await visit(event, person, g.id, vg);
  assert.equal(reached.status, 201, JSON.stringify(reached.json));
  assert.equal(reached.json.stampGoal.reached, true);
  const prize = async () => (await readWorkspace(event.id)).rewards.find((r) => r.id === `stampgoal-${person.id}`);
  assert.equal((await prize()).status, 'READY');
  const fix = await operatorCommand(event.id, 'booth.visit-correct', { visitId: vg, reason: '오인증' });
  assert.equal(fix.status, 200); assert.equal(fix.json.rewardCancelled, true);
  assert.equal((await prize()).status, 'CANCELLED');
  const again = await visit(event, person, g.id);
  assert.equal(again.status, 201, JSON.stringify(again.json));
  assert.equal((await prize()).status, 'READY');
  assert.equal((await readWorkspace(event.id)).rewards.filter((r) => r.id === `stampgoal-${person.id}`).length, 1);
});

test('the stamp-goal prize is switched off and on without losing its count and name (2026-12-28 owner)', async () => {
  const { event, person } = await setup(1, { features: ['stamp', 'reward'] });
  const booth = await addBooth(event, { name: 'A', ticketKind: 'INCREASE', ticketQty: 1 });
  assert.equal((await operatorCommand(event.id, 'stamp.goal.save', { count: 1, prize: '텀블러', enabled: true })).status, 200);
  const off = await operatorCommand(event.id, 'stamp.goal.save', { count: 1, prize: '텀블러', enabled: false });
  assert.deepEqual(off.json.stampGoal, { count: 1, prize: '텀블러', enabled: false });
  const reached = await visit(event, person, booth.id);
  assert.equal(reached.status, 201, JSON.stringify(reached.json));
  assert.equal(reached.json.stampGoal, undefined);
  const prizes = async () => ((await readWorkspace(event.id)).rewards || []).filter((r) => r.id === `stampgoal-${person.id}`);
  assert.equal((await prizes()).length, 0, 'nobody gets the prize while it is off');
  const on = await operatorCommand(event.id, 'stamp.goal.save', { count: 1, prize: '텀블러', enabled: true });
  assert.deepEqual(on.json.stampGoal, { count: 1, prize: '텀블러' });
  assert.equal(on.json.minted, 1, 'people who already finished get it when it is switched on');
  assert.equal((await prizes())[0].status, 'READY');
  for (const bad of [{ count: 1, prize: '', enabled: true }, { count: 1, prize: '텀블러', enabled: 'no' }]) {
    assert.equal((await operatorCommand(event.id, 'stamp.goal.save', bad)).status, 400);
  }
});

test('a wrong stamp corrected while the prize is switched off still takes the waiting prize back', async () => {
  const { event, person } = await setup(1, { features: ['stamp', 'reward'] });
  const booth = await addBooth(event, { name: 'A', ticketKind: 'INCREASE', ticketQty: 1 });
  const goal = (enabled) => operatorCommand(event.id, 'stamp.goal.save', { count: 1, prize: '텀블러', enabled });
  assert.equal((await goal(true)).status, 200);
  const id = commandId();
  assert.equal((await visit(event, person, booth.id, id)).status, 201);
  const prize = async () => (await readWorkspace(event.id)).rewards.find((r) => r.id === `stampgoal-${person.id}`);
  assert.equal((await prize()).status, 'READY');
  assert.equal((await goal(false)).status, 200);
  const fix = await operatorCommand(event.id, 'booth.visit-correct', { visitId: id, reason: '오인증' });
  assert.equal(fix.status, 200, JSON.stringify(fix.json));
  assert.equal(fix.json.rewardCancelled, true);
  assert.equal((await prize()).status, 'CANCELLED', 'nobody hands out a prize for a stamp that never was');
});

test('a correction takes a prize back by the count it was given for, not by a goal raised since (2026-12-30)', async () => {
  const { event, person } = await setup(1, { features: ['stamp', 'reward'] });
  const booths = [];
  for (const name of ['A', 'B', 'C']) booths.push(await addBooth(event, { name, ticketKind: 'INCREASE', ticketQty: 1 }));
  const goal = (count) => operatorCommand(event.id, 'stamp.goal.save', { count, prize: '텀블러' });
  const prize = async () => (await readWorkspace(event.id)).rewards.find((r) => r.id === `stampgoal-${person.id}`).status;
  const fix = (visitId) => operatorCommand(event.id, 'booth.visit-correct', { visitId, reason: '오인증' });
  assert.equal((await goal(2)).status, 200);
  const ids = [commandId(), commandId(), commandId()];
  for (const [index, booth] of booths.entries()) assert.equal((await visit(event, person, booth.id, ids[index])).status, 201);
  assert.equal(await prize(), 'READY');
  assert.equal((await goal(3)).status, 200);
  const third = await fix(ids[2]);
  assert.deepEqual([third.status, third.json.rewardCancelled, await prize()], [200, undefined, 'READY'], 'two stamps earned it and two are left');
  const second = await fix(ids[1]);
  assert.deepEqual([second.status, second.json.rewardCancelled, await prize()], [200, true, 'CANCELLED']);
});

test('starting tickets are independent of the goal and always echoed', async () => {
  const { event } = await setup(0);
  const res = await operatorCommand(event.id, 'stamp.goal.save', { ticketInitial: 4, prize: '', count: 1 });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  assert.equal(res.json.ticketInitial, 4); assert.equal(res.json.stampGoal, null);
  assert.equal((await readWorkspace(event.id)).ticketInitial, 4);
  const both = await operatorCommand(event.id, 'stamp.goal.save', { ticketInitial: 5, prize: '선물', count: 1 });
  assert.equal(both.json.ticketInitial, 5);
  assert.deepEqual(both.json.stampGoal, { count: 1, prize: '선물' });
});

test('a stale booth dialog cannot silently revert the ticket type', async () => {
  const { event } = await setup(0);
  const b = await addBooth(event, { name: '부스', ticketKind: 'INCREASE', ticketQty: 1 });
  const expected = { name: '부스', zone: '', status: 'OPEN', startsAt: '', endsAt: '', capacity: 0, limit: 1, ticketKind: 'INCREASE', ticketQty: 1 };
  const change = await operatorCommand(event.id, 'booth.save', { id: b.id, name: '부스', status: 'OPEN', capacity: 0, limit: 1, ticketKind: 'DECREASE', ticketQty: 1, expectedBooth: expected });
  assert.equal(change.status, 200, JSON.stringify(change.json));
  const stale = await operatorCommand(event.id, 'booth.save', { id: b.id, name: '부스 2', status: 'OPEN', capacity: 0, limit: 1, ticketKind: 'INCREASE', ticketQty: 1, expectedBooth: expected });
  assert.equal(stale.status, 409); assert.equal(stale.json.code, 'BOOTH_CHANGED');
  assert.equal((await readWorkspace(event.id)).booths.find((x) => x.id === b.id).ticketKind, 'DECREASE');
});

test('alternatives count skips gacha booths the attendee cannot afford', async () => {
  const { event, person } = await setup(0);
  const done = await addBooth(event, { name: 'A', ticketKind: 'INCREASE', ticketQty: 1, limit: 1 });
  await addBooth(event, { name: '가챠', ticketKind: 'DECREASE', ticketQty: 3 });
  assert.equal((await visit(event, person, done.id)).status, 201);
  const again = await visit(event, person, done.id);
  assert.equal(again.status, 409); assert.equal(again.json.code, 'BOOTH_LIMIT_REACHED');
  assert.match(again.json.error, /다른 부스는 1곳/); // the fixture booth only; the 3-ticket gacha is unaffordable
});

test('opening a booth link never sends a certification: only the button, scanner and form can', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const source = fs.readFileSync(path.join(__dirname, '../apps/web/app/event/[slug]/home/HomeShell.tsx'), 'utf8');
  const tab = source.slice(source.indexOf('function StampTab('), source.indexOf('function VoteTab('));
  // the effect that reads ?booth= only stores state
  const effect = tab.match(/useEffect\(\(\) => \{\s*setLinkedBoothId\([^;]*\);\s*\}, \[\]\);/);
  assert.ok(effect, 'the booth-link effect is a lone setLinkedBoothId call');
  assert.doesNotMatch(effect[0], /submit|onVisit|fetch/);
  // the certification is reached only from explicit user actions.
  // Reopened 2026-12-16 (stamp board, mockup ⑩): the full-screen scanner carries its own 「코드 입력」 sheet besides the
  // board's 「코드로 입력하기」 form, so there are four entry points, each a press, a scan or a submitted form.
  const calls = [...tab.matchAll(/void submit\(/g)].length;
  assert.equal(calls, 4, 'button, in-app scanner, scanner code sheet, board code form');
  assert.match(tab, /onClick=\{\(\) => void submit\(`ET:BOOTH:\$\{eventId\}:\$\{linkedBooth\.id\}`\)\}/);
  assert.match(tab, /onDetected=\{\(scanned\) => \{[^}]*void submit\(scanned\)/);
  assert.match(tab, /onSubmit=\{\(event\) => \{\s*event\.preventDefault\(\);\s*void submit\(code\);/);
  assert.match(tab, /onSubmit=\{\(event\) => \{\s*event\.preventDefault\(\);\s*setScanSheetOpen\(false\);\s*void submit\(code\);/);
  assert.equal([...tab.matchAll(/onVisit\(/g)].length, 1, 'only submit() calls onVisit');
  assert.equal([...source.matchAll(/"booth\.visit", \{ code \}/g)].length, 1, 'one command call site');
  // the booth button explains itself instead of silently doing nothing
  assert.match(tab, /linkedBlock/);
  assert.match(tab, /<span role="note">\{linkedBlock\}<\/span>/);
});

test('a refused booth visit says why: closed, waiting, not started, ended, sold out and invalid hours', async () => {
  const { event, person } = await setup(0);
  const hour = 3600000;
  const cases = [
    ['CLOSED', { status: 'CLOSED' }],
    ['WAITING', { status: 'WAITING' }],
    ['NOT_STARTED', { startsAt: new Date(Date.now() + hour).toISOString(), endsAt: new Date(Date.now() + 2 * hour).toISOString() }],
    ['ENDED', { startsAt: new Date(Date.now() - 2 * hour).toISOString(), endsAt: new Date(Date.now() - hour).toISOString() }],
    ['SOLD_OUT', { capacity: 1 }],
    ['INVALID_HOURS', null],
  ];
  for (const [reason, fields] of cases) {
    const b = await addBooth(event, { name: reason, ...(fields || {}) });
    if (reason === 'SOLD_OUT') {
      const ws = await readWorkspace(event.id);
      ws.booths.find((item) => item.id === b.id).used = 1;
      await writeWorkspace(event.id, ws);
    }
    if (reason === 'INVALID_HOURS') {
      const ws = await readWorkspace(event.id);
      ws.booths.find((item) => item.id === b.id).startsAt = '2026-11-06T09:00';
      await writeWorkspace(event.id, ws);
    }
    const res = await visit(event, person, b.id);
    assert.equal(res.status, 409, reason);
    assert.equal(res.json.code, 'BOOTH_UNAVAILABLE', reason);
    assert.equal(res.json.details.reason, reason);
  }
  assert.equal((await readWorkspace(event.id)).visits.length, 0, 'refusals write nothing');
});

'use strict';

// check.import-preview / check.import-apply, desk.delete / desk.duplicate and
// the NOT_CHECKED_IN code, all through the real command route. Journeys use
// real scans for current state; only the file rows carry past timestamps.

const { test: nodeTest, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const {
  databaseUrl, startApiHarness, insertAccount, insertEvent, insertMembership, insertAssignment,
  sessionCookie, requestJson, LEGACY_ORG,
} = require('./helpers/postgres-api-server.cjs');
const { parseImportTime } = require('../server/commands/checkin-import');

const test = databaseUrl
  ? nodeTest
  : (name, fn) => nodeTest(name, { skip: 'set EVENTOUCH_TEST_DATABASE_URL to an isolated PostgreSQL test database' }, fn);

const suffix = crypto.randomUUID().replace(/-/g, '');
const accountIds = { manager: `imp-manager-${suffix}`, limited: `imp-limited-${suffix}`, staff: `imp-staff-${suffix}` };
let harness;
const cookies = {};
let fixtureNumber = 0;

// The event day is three days ago (Korea time) so every file time is a real past time on the event day.
const KST_DAY = 86400000;
const eventDay = new Date(Date.now() + 9 * 3600000 - 3 * KST_DAY).toISOString().slice(0, 10);
const T = (offsetDays) => new Date(Date.parse(`${eventDay}T00:00:00Z`) + offsetDays * KST_DAY).toISOString().slice(0, 10).replace(/-/g, '/');

const cid = () => `imp-cmd-${crypto.randomUUID()}`;

function makeParticipant(eventId, name, extra = {}) {
  return {
    id: `person-${crypto.randomUUID()}`, name, phone: `010${String(crypto.randomInt(10000000, 99999999))}`,
    email: '', company: '', group: '일반', status: 'APPROVED', inside: false, everIn: false, revoked: false,
    ticket: `ET:${eventId}:T-${crypto.randomBytes(32).toString('base64url')}`,
    ticketExpiresAt: new Date(Date.now() + 10 * 86400000).toISOString(),
    paymentStatus: 'FREE', answers: {}, consent: null, createdAt: new Date().toISOString(), ...extra,
  };
}

async function writeWorkspace(eventId, workspace) {
  await harness.database.query('UPDATE event_workspaces SET payload = $2::jsonb WHERE event_id = $1', [eventId, JSON.stringify(workspace)]);
}

async function fixture({ stage = 'LIVE', allowReentry, people = 0 } = {}) {
  fixtureNumber += 1;
  const id = `imp-${fixtureNumber}-${suffix}`;
  const deskIn = `desk-in-${fixtureNumber}-${suffix}`;
  const deskOut = `desk-out-${fixtureNumber}-${suffix}`;
  const participants = Array.from({ length: people }, (_, index) => makeParticipant(id, `참가자${index + 1}`));
  await insertEvent(harness.database, {
    orgId: LEGACY_ORG, id, slug: id,
    payload: { id, slug: id, name: '일괄 등록 행사', date: eventDay, start: '09:00', end: '17:00', capacity: 100, stage, features: [] },
    workspace: {
      participants,
      desks: [
        { id: deskIn, name: '입장 데스크', action: 'IN', mode: 'desk', open: true },
        { id: deskOut, name: '퇴장 데스크', action: 'OUT', mode: 'desk', open: true },
      ],
      booths: [], assignments: [], checks: [], visits: [], audit: [],
      ...(allowReentry === undefined ? {} : { allowReentry }),
    },
  });
  await insertMembership(harness.database, accountIds.manager, id, ['all']);
  await insertMembership(harness.database, accountIds.limited, id, ['page']);
  const assignmentId = `assignment-${crypto.randomUUID()}`;
  await insertAssignment(harness.database, { id: assignmentId, accountId: accountIds.staff, eventId: id, type: 'DESK', targetId: deskIn });
  const saved = await workspaceOf(id);
  saved.assignments.push({ id: assignmentId, accountId: accountIds.staff, type: 'DESK', targetId: deskIn });
  await writeWorkspace(id, saved);
  return { id, deskIn, deskOut, assignmentId, participants };
}

async function workspaceOf(eventId) {
  return (await harness.database.query('SELECT payload FROM event_workspaces WHERE event_id = $1', [eventId])).rows[0].payload;
}
async function counts(eventId) {
  const records = await harness.database.query('SELECT count(*)::int AS n FROM checkin_records WHERE event_id = $1', [eventId]);
  const receipts = await harness.database.query('SELECT count(*)::int AS n FROM command_receipts WHERE event_id = $1', [eventId]);
  return { records: records.rows[0].n, receipts: receipts.rows[0].n };
}
function send(event, command, payload, { actor = 'manager', id = cid(), assignmentId } = {}) {
  return requestJson(harness.baseUrl, `/api/events/${event.id}/commands`, {
    method: 'POST', cookie: cookies[actor], body: { commandId: id, command, payload, ...(assignmentId ? { assignmentId } : {}) },
  });
}
const scanAt = (event, deskId, person) => send(event, 'check.scan', { deskId, ticket: person.ticket });
const rowsOf = (list) => list.map(([person, at, line], index) => ({ line: line || index + 1, qr: typeof person === 'string' ? person : person.ticket, at }));
const preview = (event, action, rows, deskId, opts) => send(event, 'check.import-preview', { deskId: deskId || event.deskIn, action, rows }, opts);
const applyBatch = (event, action, rows, hash, deskId, opts) => send(event, 'check.import-apply',
  { deskId: deskId || event.deskIn, action, rows, batchHash: hash }, opts);
async function previewAndApply(event, action, rows, deskId, opts) {
  const seen = await preview(event, action, rows, deskId);
  assert.equal(seen.status, 200, JSON.stringify(seen.json));
  return { seen, done: await applyBatch(event, action, rows, seen.json.batchHash, deskId, opts) };
}
const statuses = (json) => json.rows.map((row) => row.status);

function assertNewestFirst(checks) {
  const times = checks.map((check) => Date.parse(check.at));
  for (let i = 1; i < times.length; i += 1) assert.ok(times[i - 1] >= times[i], `checks not newest-first at ${i}`);
}

before(async () => {
  if (!databaseUrl) return;
  harness = await startApiHarness();
  for (const [key, role, name] of [['manager', 'MANAGER', '행사 매니저'], ['limited', 'MANAGER', '제한 매니저'], ['staff', 'STAFF', '현장 스태프']]) {
    await insertAccount(harness.database, { orgId: LEGACY_ORG, id: accountIds[key], role, name, email: `${accountIds[key]}@example.test` });
    cookies[key] = await sessionCookie(harness, accountIds[key]);
  }
});
after(async () => { if (harness) await harness.close(); });

test('the TXT time reader treats a bare time as Korea time and rejects impossible dates', () => {
  assert.equal(parseImportTime('2026/12/01 09:00:00'), Date.parse('2026-12-01T09:00:00+09:00'));
  assert.equal(parseImportTime('2026-12-01 09:00'), Date.parse('2026-12-01T09:00:00+09:00'));
  assert.equal(parseImportTime('2026-12-01T00:00:00Z'), Date.parse('2026-12-01T00:00:00Z'));
  for (const bad of ['', '2026/02/30 09:00:00', '2026/12/01 24:00:00', '2026/12/01 09:61:00', '어제', '2026/12/01']) {
    assert.equal(parseImportTime(bad), null, bad);
  }
});

test('preview classifies every row, and writes nothing', async () => {
  const event = await fixture({ people: 4 });
  const [a, b, c, d] = event.participants;
  const foreign = await fixture({ people: 1 });
  const cancelled = makeParticipant(event.id, '취소자', { status: 'CANCELLED', cancelled: true });
  const ws = await workspaceOf(event.id);
  ws.participants.push(cancelled);
  await writeWorkspace(event.id, ws);
  const first = await previewAndApply(event, 'IN', rowsOf([[c, `${T(-1)} 09:00:00`]]));
  assert.equal(first.done.status, 200, JSON.stringify(first.done.json));
  assert.equal((await scanAt(event, event.deskIn, d)).status, 200);

  const snapshot = { ...(await counts(event.id)), ws: JSON.stringify(await workspaceOf(event.id)) };
  const rows = rowsOf([
    [a, `${T(0)} 09:00:00`],
    [a, `${T(0)} 09:00:00`],
    ['ET:other-event:T-abc', `${T(0)} 09:00:00`],
    ['not-a-ticket', `${T(0)} 09:00:00`],
    [b, `${T(0)} 25:00:00`],
    [b, '2999/01/01 09:00:00'],
    [c, `${T(-1)} 09:00:00`],
    [cancelled, `${T(0)} 09:00:00`],
    [d, `${T(0)} 10:00:00`],
    [foreign.participants[0], `${T(0)} 09:00:00`],
  ]);
  const seen = await preview(event, 'IN', rows);
  assert.equal(seen.status, 200, JSON.stringify(seen.json));
  assert.deepEqual(statuses(seen.json), ['OK', 'DUPLICATE_IN_FILE', 'OTHER_EVENT', 'BAD_QR', 'BAD_TIME', 'FUTURE_TIME',
    'ALREADY_RECORDED', 'NOT_ELIGIBLE', 'CONFLICT', 'OTHER_EVENT']);
  assert.equal(seen.json.summary.ok, 1);
  assert.equal(seen.json.summary.total, 10);
  assert.ok(seen.json.rows.every((row) => row.status === 'OK' || row.reason));
  assert.ok(!JSON.stringify(seen.json).includes('ET:'), 'no ticket bearer is echoed');
  assert.deepEqual({ ...(await counts(event.id)), ws: JSON.stringify(await workspaceOf(event.id)) }, snapshot, 'preview left no trace');
});

test('apply writes only the OK rows, newest-first, with source, batch and desk name', async () => {
  const event = await fixture({ people: 3 });
  const [a, b, c] = event.participants;
  assert.equal((await scanAt(event, event.deskIn, c)).status, 200);
  const rows = rowsOf([[a, `${T(0)} 09:00:00`], [b, `${T(0)} 08:00:00`], ['bad', `${T(0)} 08:00:00`], [c, `${T(0)} 07:00:00`]]);
  const batchId = cid();
  const seen = await preview(event, 'IN', rows);
  const done = await applyBatch(event, 'IN', rows, seen.json.batchHash, undefined, { id: batchId });
  assert.equal(done.status, 200, JSON.stringify(done.json));
  assert.equal(done.json.applied, 2);
  assert.deepEqual(done.json.rows.map((row) => [row.line, row.status]), [[3, 'BAD_QR'], [4, 'CONFLICT']]);
  assert.ok(!JSON.stringify(done.json).includes(c.name), 'the stored apply result carries no participant name');
  assert.ok(seen.json.rows.some((row) => row.name === a.name), 'the preview (never stored) still names people');
  const ws = await workspaceOf(event.id);
  assert.equal(ws.checks.length, 3);
  assertNewestFirst(ws.checks);
  assert.equal(ws.checks[0].participantId, c.id, 'the real scan from now stays newest');
  const imported = ws.checks.filter((check) => check.source === 'IMPORT');
  assert.equal(imported.length, 2);
  for (const check of imported) {
    assert.equal(check.importBatchId, batchId);
    assert.equal(check.deskName, '입장 데스크');
    assert.equal(check.corrected, false);
  }
  assert.equal(ws.participants.find((p) => p.id === a.id).inside, true);
  assert.equal(ws.participants.find((p) => p.id === c.id).inside, true);
  const records = (await harness.database.query(
    'SELECT source, import_batch_id, desk_name FROM checkin_records WHERE event_id = $1 AND source IS NOT NULL', [event.id])).rows;
  assert.equal(records.length, 2);
  assert.ok(records.every((row) => row.import_batch_id === batchId && row.desk_name === '입장 데스크'));
  assert.equal(ws.audit.filter((item) => item.type === 'check.import-apply').length, 1);
  assert.ok(!JSON.stringify(ws.audit).includes('ET:'));
});

test('retry with the same command id adds once; a different id with the same file adds nothing; other content is refused', async () => {
  const event = await fixture({ people: 2 });
  const rows = rowsOf([[event.participants[0], `${T(0)} 09:00:00`], [event.participants[1], `${T(0)} 09:05:00`]]);
  const seen = await preview(event, 'IN', rows);
  const id = cid();
  const first = await applyBatch(event, 'IN', rows, seen.json.batchHash, undefined, { id });
  const again = await applyBatch(event, 'IN', rows, seen.json.batchHash, undefined, { id });
  assert.deepEqual([first.status, again.status, first.json.applied, again.json.applied], [200, 200, 2, 2]);
  assert.equal((await workspaceOf(event.id)).checks.length, 2);

  const reupload = await preview(event, 'IN', rows);
  assert.deepEqual(statuses(reupload.json), ['ALREADY_RECORDED', 'ALREADY_RECORDED']);
  const second = await applyBatch(event, 'IN', rows, reupload.json.batchHash);
  assert.equal(second.status, 200);
  assert.equal(second.json.applied, 0);
  assert.equal((await workspaceOf(event.id)).checks.length, 2);
  assert.equal((await counts(event.id)).records, 2);

  const other = rowsOf([[event.participants[0], `${T(2)} 09:00:00`]]);
  const otherHash = (await preview(event, 'IN', other)).json.batchHash;
  const mismatch = await applyBatch(event, 'IN', other, otherHash, undefined, { id });
  assert.deepEqual([mismatch.status, mismatch.json.code], [409, 'IMPORT_RECEIPT_MISMATCH']);
  const stale = await applyBatch(event, 'IN', other, seen.json.batchHash);
  assert.deepEqual([stale.status, stale.json.code], [400, 'IMPORT_BATCH_CHANGED']);
});

test('two concurrent applies of one file leave exactly one copy', async () => {
  const event = await fixture({ people: 6 });
  const rows = rowsOf(event.participants.map((person, index) => [person, `${T(0)} 09:0${index}:00`]));
  const hash = (await preview(event, 'IN', rows)).json.batchHash;
  const results = await Promise.all([applyBatch(event, 'IN', rows, hash), applyBatch(event, 'IN', rows, hash)]);
  assert.deepEqual(results.map((result) => result.status), [200, 200]);
  assert.deepEqual(results.map((result) => result.json.applied).sort(), [0, 6]);
  const ws = await workspaceOf(event.id);
  assert.equal(ws.checks.length, 6);
  assert.equal(new Set(ws.checks.map((check) => check.id)).size, 6);
  assert.equal((await counts(event.id)).records, 6);
});

test('a past IN never reopens someone who already left; state follows the newest valid record', async () => {
  const event = await fixture({ people: 2 });
  const [left, fresh] = event.participants;
  assert.equal((await scanAt(event, event.deskIn, left)).status, 200);
  assert.equal((await scanAt(event, event.deskOut, left)).status, 200);
  const baseline = await workspaceOf(event.id);

  const alone = await previewAndApply(event, 'IN', rowsOf([[left, `${T(0)} 09:00:00`]]));
  assert.equal(alone.seen.json.rows[0].status, 'CONFLICT');
  assert.equal(alone.done.json.applied, 0);
  const afterConflict = await workspaceOf(event.id);
  assert.deepEqual(afterConflict.checks, baseline.checks);
  assert.deepEqual(afterConflict.participants, baseline.participants, 'someone who left stays outside');

  const outFirst = await previewAndApply(event, 'OUT', rowsOf([[left, `${T(0)} 10:00:00`]]), event.deskOut);
  assert.equal(outFirst.seen.json.rows[0].status, 'CONFLICT');

  const enter = await previewAndApply(event, 'IN', rowsOf([[fresh, `${T(0)} 09:00:00`]]));
  assert.equal(enter.done.json.applied, 1);
  let person = (await workspaceOf(event.id)).participants.find((p) => p.id === fresh.id);
  assert.deepEqual([person.inside, person.everIn], [true, true]);
  const leave = await previewAndApply(event, 'OUT', rowsOf([[fresh, `${T(0)} 11:00:00`]]), event.deskOut);
  assert.equal(leave.done.json.applied, 1);
  person = (await workspaceOf(event.id)).participants.find((p) => p.id === fresh.id);
  assert.deepEqual([person.inside, person.everIn], [false, true]);
  const older = await previewAndApply(event, 'IN', rowsOf([[fresh, `${T(-1)} 09:00:00`]]));
  assert.equal(older.seen.json.rows[0].status, 'CONFLICT');
  const again = await previewAndApply(event, 'IN', rowsOf([[fresh, `${T(1)} 09:00:00`]]));
  assert.equal(again.done.json.applied, 1);
  const ws = await workspaceOf(event.id);
  assertNewestFirst(ws.checks);
  person = ws.participants.find((p) => p.id === fresh.id);
  assert.deepEqual([person.inside, person.everIn], [true, true]);
  assert.equal((await scanAt(event, event.deskOut, fresh)).status, 200, 'a real exit still works after the imports');
});

test('a file that repeats one action for a person cannot slip a broken order in', async () => {
  const event = await fixture({ people: 1 });
  const [person] = event.participants;
  assert.equal((await scanAt(event, event.deskIn, person)).status, 200);
  assert.equal((await scanAt(event, event.deskOut, person)).status, 200);
  const rows = rowsOf([[person, `${T(0)} 09:00:00`], [person, `${T(0)} 10:00:00`]]);
  const both = await preview(event, 'IN', rows);
  assert.deepEqual(statuses(both.json), ['CONFLICT', 'CONFLICT']);
  const blank = await previewAndApply(event, 'IN', rowsOf([[person, `${T(2)} 09:00:00`], [person, `${T(2)} 09:30:00`]]));
  assert.equal(blank.done.json.applied, 0);
  assert.equal((await workspaceOf(event.id)).checks.length, 2);
});

test('an OUT for someone never inside, and a tie with an existing time, are conflicts', async () => {
  const event = await fixture({ people: 2 });
  const [never, entered] = event.participants;
  const out = await preview(event, 'OUT', rowsOf([[never, `${T(0)} 09:00:00`]]), event.deskOut);
  assert.equal(out.json.rows[0].status, 'CONFLICT');
  const first = await previewAndApply(event, 'IN', rowsOf([[entered, `${T(0)} 09:00:00`]]));
  assert.equal(first.done.json.applied, 1);
  const tie = await preview(event, 'OUT', rowsOf([[entered, `${T(0)} 09:00:00`]]), event.deskOut);
  assert.equal(tie.json.rows[0].status, 'CONFLICT');
  const id = (await workspaceOf(event.id)).checks[0].id;
  const corrected = await send(event, 'check.correct', { id, reason: '잘못 등록' });
  assert.equal(corrected.status, 200, JSON.stringify(corrected.json));
  const afterCorrection = await preview(event, 'OUT', rowsOf([[entered, `${T(0)} 09:00:00`]]), event.deskOut);
  assert.equal(afterCorrection.json.rows[0].status, 'CONFLICT', 'the corrected record still occupies that instant');
});

test('events that forbid re-entry refuse an IN after an exit; allowing it works', async () => {
  for (const allowReentry of [false, true]) {
    const event = await fixture({ people: 1, allowReentry });
    const [person] = event.participants;
    assert.equal((await previewAndApply(event, 'IN', rowsOf([[person, `${T(0)} 09:00:00`]]))).done.json.applied, 1);
    assert.equal((await previewAndApply(event, 'OUT', rowsOf([[person, `${T(0)} 10:00:00`]]), event.deskOut)).done.json.applied, 1);
    const back = await previewAndApply(event, 'IN', rowsOf([[person, `${T(0)} 11:00:00`]]));
    const state = (await workspaceOf(event.id)).participants[0];
    if (allowReentry) {
      assert.equal(back.done.json.applied, 1);
      assert.equal(state.inside, true);
    } else {
      assert.equal(back.seen.json.rows[0].status, 'CONFLICT');
      assert.equal(back.done.json.applied, 0);
      assert.equal(state.inside, false);
    }
  }
});

test('only operators can import; a limited manager, staff and another event are refused', async () => {
  const event = await fixture({ people: 1 });
  const rows = rowsOf([[event.participants[0], `${T(0)} 09:00:00`]]);
  const hash = (await preview(event, 'IN', rows)).json.batchHash;
  for (const actor of ['limited', 'staff']) {
    const seen = await preview(event, 'IN', rows, undefined, { actor, assignmentId: event.assignmentId });
    assert.equal(seen.status, 403, `${actor} preview`);
    const done = await applyBatch(event, 'IN', rows, hash, undefined, { actor, assignmentId: event.assignmentId });
    assert.equal(done.status, 403, `${actor} apply`);
  }
  const elsewhere = await fixture({ people: 0 });
  const wrongEvent = await preview(elsewhere, 'IN', rows);
  assert.equal(wrongEvent.json.rows[0].status, 'OTHER_EVENT', 'a ticket of event A is not recognised in event B');
  assert.equal((await workspaceOf(event.id)).checks.length, 0);
});

test('input limits, desk rules and stage', async () => {
  const event = await fixture({ people: 1 });
  const many = Array.from({ length: 5001 }, (_, index) => ({ line: index + 1, qr: 'x', at: '2020/01/01 00:00:00' }));
  const tooMany = await preview(event, 'IN', many);
  assert.deepEqual([tooMany.status, tooMany.json.code], [400, 'IMPORT_TOO_MANY_ROWS']);
  const exact = await preview(event, 'IN', many.slice(0, 5000));
  assert.equal(exact.status, 200);
  assert.equal(exact.json.summary.counts.BAD_QR, 5000);
  assert.equal((await preview(event, 'IN', [])).status, 400);
  assert.equal((await preview(event, 'SIDEWAYS', many.slice(0, 1))).status, 400);
  assert.equal((await preview(event, 'IN', many.slice(0, 1), 'desk-nope')).status, 404);
  const draft = await fixture({ stage: 'DRAFT', people: 1 });
  const early = await preview(draft, 'IN', rowsOf([[draft.participants[0], `${T(0)} 09:00:00`]]));
  assert.deepEqual([early.status, early.json.code], [409, 'IMPORT_STAGE']);
});

test('desk.delete is a soft delete that keeps history, state and names; scans, arrivals and import refuse it', async () => {
  const event = await fixture({ people: 2 });
  const [inside, outside] = event.participants;
  assert.equal((await scanAt(event, event.deskIn, inside)).status, 200);
  const staffScan = await send(event, 'check.scan', { deskId: event.deskIn, ticket: outside.ticket }, { actor: 'staff', assignmentId: event.assignmentId });
  assert.equal(staffScan.status, 200);
  const before = await workspaceOf(event.id);
  const snapshot = (name = '입장 데스크') => ({ id: event.deskIn, name, action: 'IN', mode: 'desk', open: true });

  const guarded = await send(event, 'desk.delete', { ids: [event.deskIn], expectedDesks: [snapshot('다른 이름')] });
  assert.deepEqual([guarded.status, guarded.json.code], [409, 'DESK_CHANGED']);
  assert.equal((await send(event, 'desk.delete', { ids: [event.deskIn, event.deskIn] })).status, 400);
  assert.equal((await send(event, 'desk.delete', { ids: ['desk-nope'] })).status, 404);
  assert.equal((await send(event, 'desk.delete', { ids: [event.deskIn] }, { actor: 'staff', assignmentId: event.assignmentId })).status, 403);
  assert.equal((await send(event, 'desk.delete', { ids: [event.deskIn] }, { actor: 'limited' })).status, 403);

  const deleteId = cid();
  const deleted = await send(event, 'desk.delete', { ids: [event.deskIn], expectedDesks: [snapshot()] }, { id: deleteId });
  assert.equal(deleted.status, 200, JSON.stringify(deleted.json));
  assert.deepEqual(deleted.json.deleted, [event.deskIn]);
  assert.equal((await send(event, 'desk.delete', { ids: [event.deskIn], expectedDesks: [snapshot()] }, { id: deleteId })).status, 200, 'same command id replays');
  assert.equal((await send(event, 'desk.delete', { ids: [event.deskIn] })).status, 404, 'already deleted');

  const after = await workspaceOf(event.id);
  assert.deepEqual(after.checks, before.checks, 'history untouched');
  assert.deepEqual(after.participants, before.participants, 'participant state untouched');
  const desk = after.desks.find((item) => item.id === event.deskIn);
  assert.ok(desk.deletedAt);
  assert.equal(desk.open, false);
  assert.equal(desk.name, '입장 데스크', 'old rows still resolve a name');
  assert.equal(after.assignments.length, 0);
  const active = await harness.database.query('SELECT count(*)::int AS n FROM staff_assignments WHERE event_id = $1 AND active = true', [event.id]);
  assert.equal(active.rows[0].n, 0);

  const scanned = await scanAt(event, event.deskIn, outside);
  assert.deepEqual([scanned.status, scanned.json.code], [409, 'DESK_DELETED']);
  assert.equal((await send(event, 'check.scan', { deskId: event.deskIn, ticket: outside.ticket }, { actor: 'staff', assignmentId: event.assignmentId })).status, 403);
  assert.equal((await send(event, 'desk.set-open', { id: event.deskIn, open: true })).json.code, 'DESK_DELETED');
  assert.equal((await send(event, 'desk.save', { id: event.deskIn, name: '되살리기', action: 'IN' })).json.code, 'DESK_DELETED');
  const assign = await send(event, 'staff.assign', { accountId: accountIds.staff, type: 'DESK', targetId: event.deskIn });
  assert.equal(assign.status, 404);
  const imp = await preview(event, 'IN', rowsOf([[outside, `${T(0)} 09:00:00`]]));
  assert.deepEqual([imp.status, imp.json.code], [409, 'DESK_DELETED']);
  assert.equal((await send(event, 'desk.duplicate', { id: event.deskIn })).json.code, 'DESK_DELETED');
  assert.equal((await scanAt(event, event.deskOut, inside)).status, 200, 'the other desk still works');
});

test('deleting a desk cancels its waiting arrivals and many desks delete together', async () => {
  const event = await fixture({ people: 1 });
  const arrived = await send(event, 'arrival.record', { deskId: event.deskIn, ticket: event.participants[0].ticket });
  assert.equal(arrived.status, 200, JSON.stringify(arrived.json));
  const deleted = await send(event, 'desk.delete', { ids: [event.deskIn, event.deskOut] });
  assert.equal(deleted.status, 200, JSON.stringify(deleted.json));
  assert.equal(deleted.json.cancelledArrivals, 1);
  const after = await workspaceOf(event.id);
  assert.ok(after.arrivals[0].cancelledAt);
  assert.ok(after.desks.every((desk) => desk.deletedAt && desk.open === false));
});

test('desk.duplicate copies settings only, with a new id, closed, no assignments or records', async () => {
  const event = await fixture({ people: 1 });
  assert.equal((await scanAt(event, event.deskIn, event.participants[0])).status, 200);
  const made = await send(event, 'desk.duplicate', { id: event.deskIn });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  const copy = made.json.desk;
  assert.notEqual(copy.id, event.deskIn);
  assert.equal(copy.name, '「입장 데스크」 복사');
  assert.deepEqual([copy.action, copy.mode, copy.open], ['IN', 'desk', false]);
  const ws = await workspaceOf(event.id);
  assert.equal(ws.desks.length, 3);
  assert.equal(ws.checks.filter((check) => check.deskId === copy.id).length, 0);
  assert.equal(ws.assignments.filter((item) => item.targetId === copy.id).length, 0);
  const closed = await scanAt(event, copy.id, event.participants[0]);
  assert.equal(closed.json.code, 'DESK_CLOSED');
  assert.equal((await send(event, 'desk.duplicate', { id: 'desk-nope' })).status, 404);
  assert.equal((await send(event, 'desk.duplicate', { id: event.deskIn }, { actor: 'staff', assignmentId: event.assignmentId })).status, 403);
  const stale = await send(event, 'desk.duplicate', { id: event.deskIn, expectedDesk: { name: 'x', action: 'IN', mode: 'desk', open: true } });
  assert.equal(stale.json.code, 'DESK_CHANGED');
});

test('a scan records the desk name next to the row, and an exit for someone not inside carries NOT_CHECKED_IN', async () => {
  const event = await fixture({ people: 1 });
  const [person] = event.participants;
  const never = await scanAt(event, event.deskOut, person);
  assert.deepEqual([never.status, never.json.code], [409, 'NOT_CHECKED_IN']);
  assert.match(never.json.error, /현재 입장 상태가 아닙니다/);
  assert.equal((await scanAt(event, event.deskIn, person)).status, 200);
  const ws = await workspaceOf(event.id);
  assert.equal(ws.checks[0].deskName, '입장 데스크');
  const row = (await harness.database.query('SELECT desk_name, source FROM checkin_records WHERE event_id = $1', [event.id])).rows[0];
  assert.deepEqual([row.desk_name, row.source], ['입장 데스크', null]);
});

test('batches interleaved with each other and with real scans keep the newest-first order', async () => {
  const event = await fixture({ people: 6 });
  const p = event.participants;
  assert.equal((await previewAndApply(event, 'IN', rowsOf([[p[0], `${T(0)} 10:00:00`], [p[1], `${T(0)} 12:00:00`], [p[2], `${T(0)} 08:00:00`]]))).done.json.applied, 3);
  assert.equal((await scanAt(event, event.deskIn, p[3])).status, 200);
  const second = await previewAndApply(event, 'IN', rowsOf([[p[4], `${T(0)} 11:00:00`], [p[5], `${T(0)} 07:00:00`], [p[2], `${T(0)} 06:00:00`]]));
  assert.equal(second.done.json.applied, 2);
  const out = await previewAndApply(event, 'OUT', rowsOf([[p[0], `${T(0)} 10:30:00`], [p[1], `${T(0)} 12:30:00`]]), event.deskOut);
  assert.equal(out.done.json.applied, 2);
  const ws = await workspaceOf(event.id);
  assert.equal(ws.checks.length, 8);
  assertNewestFirst(ws.checks);
  assert.equal(ws.checks[0].participantId, p[3].id);
  const flags = Object.fromEntries(ws.participants.map((person) => [person.id, [person.inside, person.everIn]]));
  assert.deepEqual(flags[p[0].id], [false, true]);
  assert.deepEqual(flags[p[2].id], [true, true]);
  assert.deepEqual(flags[p[5].id], [true, true]);
});

test('erasing a participant leaves no name in import receipts, and an erased person is not eligible', async () => {
  const event = await fixture({ people: 2 });
  const [left, other] = event.participants;
  left.name = `삭제대상${crypto.randomBytes(4).toString('hex')}`;
  const ws = await workspaceOf(event.id);
  ws.participants[0].name = left.name;
  await writeWorkspace(event.id, ws);
  assert.equal((await scanAt(event, event.deskIn, left)).status, 200);
  assert.equal((await scanAt(event, event.deskOut, left)).status, 200);
  const rows = rowsOf([[left, `${T(0)} 09:00:00`], [other, `${T(0)} 09:10:00`]]);
  const run = await previewAndApply(event, 'IN', rows);
  assert.equal(run.done.json.applied, 1);
  assert.equal(run.done.json.rows[0].status, 'CONFLICT');
  const erased = await send(event, 'participant.erase', { id: left.id });
  assert.equal(erased.status, 200, JSON.stringify(erased.json));
  const receipts = await harness.database.query('SELECT result::text AS text FROM command_receipts WHERE event_id = $1', [event.id]);
  assert.ok(receipts.rows.every((row) => !row.text.includes(left.name)), 'no receipt keeps the erased name');
  const again = await preview(event, 'IN', rows);
  assert.equal(again.json.rows[0].status, 'NOT_ELIGIBLE');
});

test('times far outside the event day are BAD_TIME in preview and apply alike, never a 500', async () => {
  const event = await fixture({ people: 4 });
  const [a, b, c, d] = event.participants;
  const rows = rowsOf([[a, '0001/01/01 05:00:00'], [b, '2019/05/01 09:00:00'], [c, `${T(-2)} 09:00:00`], [d, `${T(-1)} 09:00:00`]]);
  const seen = await preview(event, 'IN', rows);
  assert.equal(seen.status, 200, JSON.stringify(seen.json));
  assert.deepEqual(statuses(seen.json), ['BAD_TIME', 'BAD_TIME', 'BAD_TIME', 'OK']);
  assert.match(seen.json.rows[0].reason, /하루 넘게/);
  const done = await applyBatch(event, 'IN', rows, seen.json.batchHash);
  assert.equal(done.status, 200, JSON.stringify(done.json));
  assert.deepEqual([done.json.applied, done.json.rows.map((row) => row.status)], [1, ['BAD_TIME', 'BAD_TIME', 'BAD_TIME']]);
  const ws = await workspaceOf(event.id);
  assert.deepEqual(ws.participants.map((p) => p.inside), [false, false, false, true]);
});

test('an imported entry ends the participant waiting at a desk, like a scan', async () => {
  const event = await fixture({ people: 1 });
  const [person] = event.participants;
  const arrived = await send(event, 'arrival.record', { deskId: event.deskIn, ticket: person.ticket });
  assert.equal(arrived.status, 200, JSON.stringify(arrived.json));
  assert.ok(!(await workspaceOf(event.id)).arrivals[0].handedAt);
  const run = await previewAndApply(event, 'IN', rowsOf([[person, `${T(0)} 09:00:00`]]));
  assert.equal(run.done.json.applied, 1);
  const after = (await workspaceOf(event.id)).arrivals[0];
  assert.ok(after.handedAt);
  assert.equal(after.checkId, (await workspaceOf(event.id)).checks[0].id);
});

test('desk.delete audit names the desks and the cancelled arrivals; the poster of a deleted desk is not found', async () => {
  const event = await fixture({ people: 1 });
  assert.equal((await send(event, 'arrival.record', { deskId: event.deskIn, ticket: event.participants[0].ticket })).status, 200);
  assert.equal((await send(event, 'desk.delete', { ids: [event.deskIn] })).status, 200);
  const audit = (await workspaceOf(event.id)).audit.find((item) => item.type === 'desk.delete');
  assert.match(audit.detail, /입장 데스크/);
  assert.match(audit.detail, /대기 도착 1건/);
  const poster = await requestJson(harness.baseUrl, `/api/public/events/${event.id}/arrival`, {
    method: 'POST', body: { action: 'arrive', deskId: event.deskIn, commandId: cid(), name: '아무개', phone: '01011112222' },
  });
  assert.deepEqual([poster.status, poster.json.code], [404, 'ARRIVAL_DESK_NOT_FOUND']);
  const live = await requestJson(harness.baseUrl, `/api/public/events/${event.id}/arrival`, {
    method: 'POST', body: { action: 'arrive', deskId: event.deskOut, commandId: cid(), name: '아무개', phone: '01011112222' },
  });
  assert.notEqual(live.json.code, 'ARRIVAL_DESK_NOT_FOUND', 'another desk is still found');
});

test('a body over 1 MiB gets a coded 400, and a large legal file still applies in one statement', async () => {
  const event = await fixture({ people: 0 });
  const url = (index) => `https://example.test/ticket?ticket=ET:${event.id}:T-${String(index).padStart(5, '0')}${'x'.repeat(120)}`;
  const rows = Array.from({ length: 5000 }, (_, index) => ({ line: index + 1, qr: url(index), at: `${T(0)} 09:00:00` }));
  const big = await preview(event, 'IN', rows);
  assert.deepEqual([big.status, big.json.error], [400, '요청이 너무 큽니다']);
  assert.equal((await workspaceOf(event.id)).checks.length, 0);

  const crowd = await fixture({ people: 1500 });
  const list = crowd.participants.map((person, index) => [person, `${T(0)} 09:${String(Math.floor(index / 60) % 60).padStart(2, '0')}:${String(index % 60).padStart(2, '0')}`]);
  const started = Date.now();
  const run = await previewAndApply(crowd, 'IN', rowsOf(list));
  assert.equal(run.done.json.applied, 1500, JSON.stringify(run.done.json.summary));
  assert.equal((await counts(crowd.id)).records, 1500);
  assertNewestFirst((await workspaceOf(crowd.id)).checks);
  assert.ok(Date.now() - started < 60000);
});

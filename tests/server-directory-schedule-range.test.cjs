'use strict';

// V3.3 U2 (docs/design-decisions.md V16): the console directory carries, per
// event, only the first and last day of its PUBLISHED schedule items so the
// event calendar can draw multi-day events. Dates only: no titles, places or
// staff data, nothing from drafts or unpublished items, nothing from another
// organisation, and nothing for STAFF. Runs against the task-isolated
// PostgreSQL database only (EVENTOUCH_TEST_DATABASE_URL).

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
  deleteFixtureRows,
  LEGACY_ORG,
} = require('./helpers/postgres-api-server.cjs');
const { createState } = require('../server/state');

const test = databaseUrl
  ? nodeTest
  : (name, fn) => nodeTest(name, { skip: 'set EVENTOUCH_TEST_DATABASE_URL to the task-isolated PostgreSQL database' }, fn);

const suffix = crypto.randomUUID().replace(/-/g, '');
const ids = {
  agency: `range-agency-${suffix}`,
  manager: `range-manager-${suffix}`,
  staff: `range-staff-${suffix}`,
  other: `range-other-${suffix}`,
  multi: `range-multi-${suffix}`,
  quiet: `range-quiet-${suffix}`,
  foreign: `range-foreign-${suffix}`,
  desk: `range-desk-${suffix}`,
  assignment: `range-assignment-${suffix}`,
  crossManager: `range-cross-manager-${suffix}`,
  idleStaff: `range-idle-staff-${suffix}`,
  idleAssignment: `range-idle-assignment-${suffix}`,
  notArray: `range-not-array-${suffix}`,
  noWorkspace: `range-no-workspace-${suffix}`,
  unpublished: `range-unpublished-${suffix}`,
  nonBoolean: `range-non-boolean-${suffix}`,
};
const foreignOrg = `range-org-${suffix}`;
let harness;
let state;

function eventPayload(id, name, date) {
  return { id, slug: `slug-${id}`, name, date, start: '09:00', end: '18:00', capacity: 100, stage: 'READY', features: [] };
}

before(async () => {
  if (!databaseUrl) return;
  harness = await startApiHarness();
  state = createState(harness.database);
  await insertAccount(harness.database, { orgId: LEGACY_ORG, id: ids.agency, role: 'AGENCY', name: '조직 관리자', email: `${ids.agency}@example.test` });
  await insertAccount(harness.database, { orgId: LEGACY_ORG, id: ids.manager, role: 'MANAGER', name: '담당 매니저', email: `${ids.manager}@example.test` });
  await insertAccount(harness.database, { orgId: LEGACY_ORG, id: ids.staff, role: 'STAFF', name: '현장 스태프', email: `${ids.staff}@example.test` });
  await harness.database.query('INSERT INTO organizations (id, name) VALUES ($1, $2)', [foreignOrg, '다른 조직']);
  await insertAccount(harness.database, { orgId: foreignOrg, id: ids.other, role: 'AGENCY', name: '다른 조직 관리자', email: `${ids.other}@example.test` });
  await insertEvent(harness.database, {
    orgId: LEGACY_ORG, id: ids.multi, slug: `slug-${ids.multi}`,
    payload: eventPayload(ids.multi, '여러 날 행사', '2026-12-13'),
    workspace: {
      participants: [],
      desks: [{ id: ids.desk, name: '배정 데스크', action: 'IN' }],
      program: [
        { id: 'p-1', published: true, date: '2026-12-15', start: '10:00', title: '비밀 세션 제목', place: '비밀 장소', speaker: '비밀 연사' },
        { id: 'p-2', published: true, date: '2026-12-13', start: '09:00', title: '첫날 세션', place: '대강당' },
        // A later edit is only a draft: the published copy keeps the top-level date.
        { id: 'p-3', published: true, date: '2026-12-14', title: '둘째 날', draft: { date: '2027-02-02', title: '수정 중' } },
        // Not published (or never published): never counts, even with a far date.
        { id: 'p-4', published: false, date: '2027-01-30', title: '미게시 세션' },
        { id: 'p-5', date: '2027-03-01', title: '게시 상태 없음' },
        // A malformed date never reaches the response.
        { id: 'p-6', published: true, date: 'next-week', title: '날짜 오류' },
        'not-an-object',
      ],
    },
  });
  await insertEvent(harness.database, {
    orgId: LEGACY_ORG, id: ids.quiet, slug: `slug-${ids.quiet}`,
    payload: eventPayload(ids.quiet, '일정 없는 행사', '2026-12-20'),
    workspace: { participants: [], program: [{ id: 'q-1', published: false, date: '2026-12-21', title: '미게시' }] },
  });
  await insertEvent(harness.database, {
    orgId: foreignOrg, id: ids.foreign, slug: `slug-${ids.foreign}`,
    payload: eventPayload(ids.foreign, '다른 조직의 비공개 행사', '2030-05-05'),
    workspace: { participants: [], program: [{ id: 'f-1', published: true, date: '2030-05-07', title: '다른 조직 세션' }] },
  });
  // Shapes the stored JSON may legally have: a program that is not a list, an event with no workspace row,
  // an item that was published and then unpublished, and "published" values that are not the boolean true.
  await insertEvent(harness.database, {
    orgId: LEGACY_ORG, id: ids.notArray, slug: `slug-${ids.notArray}`,
    payload: eventPayload(ids.notArray, '목록이 아닌 일정', '2026-12-21'),
    workspace: { participants: [], program: { id: 'x', published: true, date: '2026-12-22' } },
  });
  await harness.database.query(
    'INSERT INTO events (id, slug, payload, org_id) VALUES ($1, $2, $3::jsonb, $4)',
    [ids.noWorkspace, `slug-${ids.noWorkspace}`, JSON.stringify(eventPayload(ids.noWorkspace, '작업 영역 없는 행사', '2026-12-22')), LEGACY_ORG]
  );
  await insertEvent(harness.database, {
    orgId: LEGACY_ORG, id: ids.unpublished, slug: `slug-${ids.unpublished}`,
    payload: eventPayload(ids.unpublished, '게시를 내린 일정', '2026-12-23'),
    workspace: { participants: [], program: [{ id: 'u-1', published: false, publishedAt: '2026-11-01T00:00:00.000Z', date: '2026-12-24', draft: { date: '2026-12-25' } }] },
  });
  await insertEvent(harness.database, {
    orgId: LEGACY_ORG, id: ids.nonBoolean, slug: `slug-${ids.nonBoolean}`,
    payload: eventPayload(ids.nonBoolean, '불리언이 아닌 게시값', '2026-12-24'),
    workspace: { participants: [], program: [{ id: 'n-1', published: 'true', date: '2026-12-25' }, { id: 'n-2', published: 1, date: '2026-12-26' }, { id: 'n-3', published: null, date: '2026-12-27' }] },
  });
  await insertAccount(harness.database, { orgId: LEGACY_ORG, id: ids.crossManager, role: 'MANAGER', name: '두 조직 담당', email: `${ids.crossManager}@example.test` });
  await insertMembership(harness.database, ids.crossManager, ids.multi, ['all']);
  await insertMembership(harness.database, ids.crossManager, ids.foreign, ['all']);
  await insertAccount(harness.database, { orgId: LEGACY_ORG, id: ids.idleStaff, role: 'STAFF', name: '배정 해제 스태프', email: `${ids.idleStaff}@example.test` });
  await insertAssignment(harness.database, { id: ids.idleAssignment, accountId: ids.idleStaff, eventId: ids.multi, type: 'DESK', targetId: ids.desk, active: false });
  await insertMembership(harness.database, ids.manager, ids.multi, ['all']);
  await insertAssignment(harness.database, { id: ids.assignment, accountId: ids.staff, eventId: ids.multi, type: 'DESK', targetId: ids.desk });
});

after(async () => {
  if (!harness) return;
  try {
    await deleteFixtureRows(harness.database, {
      eventIds: [ids.multi, ids.quiet, ids.foreign, ids.notArray, ids.noWorkspace, ids.unpublished, ids.nonBoolean],
      accountIds: [ids.agency, ids.manager, ids.staff, ids.other, ids.crossManager, ids.idleStaff],
    });
    await harness.database.query('DELETE FROM organizations WHERE id = $1', [foreignOrg]);
  } finally {
    await harness.close();
  }
});

test('directory carries the first and last day of the published schedule items only', async () => {
  const directory = await state.loadDirectory({ id: ids.agency });
  const multi = directory.events.find((event) => event.id === ids.multi);
  assert.equal(multi.scheduleFrom, '2026-12-13');
  assert.equal(multi.scheduleTo, '2026-12-15', 'drafts, unpublished and malformed dates are ignored');
  // Only these two additive scalars; no schedule content rides along.
  const extra = Object.keys(multi).filter((key) => /schedule/i.test(key) && !['scheduledMessages', 'invalidScheduled'].includes(key)).sort();
  assert.deepEqual(extra, ['scheduleFrom', 'scheduleTo']);
  const flat = JSON.stringify(directory);
  for (const secret of ['비밀 세션 제목', '비밀 장소', '비밀 연사', '첫날 세션', '수정 중', '미게시 세션', '2027-02-02', '2027-01-30', '2027-03-01', 'next-week']) {
    assert.ok(!flat.includes(secret), `directory must not carry ${secret}`);
  }
});

test('an event without a published schedule keeps the legacy summary shape', async () => {
  const directory = await state.loadDirectory({ id: ids.agency });
  const quiet = directory.events.find((event) => event.id === ids.quiet);
  assert.ok(quiet);
  assert.ok(!('scheduleFrom' in quiet) && !('scheduleTo' in quiet));
});

test('the range stays inside the organisation and the viewer scope', async () => {
  const agency = await state.loadDirectory({ id: ids.agency });
  assert.ok(!agency.events.some((event) => event.id === ids.foreign));
  assert.ok(!JSON.stringify(agency).includes('다른 조직'));
  assert.ok(!JSON.stringify(agency).includes('2030-05'));

  const other = await state.loadDirectory({ id: ids.other });
  assert.deepEqual(other.events.map((event) => event.id), [ids.foreign]);
  assert.equal(other.events[0].scheduleTo, '2030-05-07');
  assert.ok(!JSON.stringify(other).includes('2026-12-15'), 'the other organisation never sees these events');

  const manager = await state.loadDirectory({ id: ids.manager });
  assert.deepEqual(manager.events.map((event) => event.id), [ids.multi]);
  assert.equal(manager.events[0].scheduleFrom, '2026-12-13');
  assert.equal(manager.events[0].scheduleTo, '2026-12-15');
});

test('odd stored shapes never produce a range', async () => {
  const directory = await state.loadDirectory({ id: ids.agency });
  for (const id of [ids.notArray, ids.noWorkspace, ids.unpublished, ids.nonBoolean]) {
    const event = directory.events.find((item) => item.id === id);
    assert.ok(event, `${id} is still listed`);
    assert.ok(!('scheduleFrom' in event) && !('scheduleTo' in event), `${id}: no range from a non-list program, a missing workspace, an unpublished item or a non-boolean published value`);
  }
  const flat = JSON.stringify(directory);
  for (const secret of ['2026-12-22', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27']) {
    assert.ok(!flat.includes(`"scheduleFrom":"${secret}"`) && !flat.includes(`"scheduleTo":"${secret}"`), `${secret} never becomes a range end`);
  }
});

test('a manager with a membership row in another organisation never gets that event or its range', async () => {
  const manager = await state.loadDirectory({ id: ids.crossManager });
  assert.deepEqual(manager.events.map((event) => event.id), [ids.multi]);
  assert.equal(manager.events[0].scheduleTo, '2026-12-15');
  assert.ok(!JSON.stringify(manager).includes('2030-05'));
});

test('a staff member whose assignment is inactive sees no events and no range', async () => {
  const idle = await state.loadDirectory({ id: ids.idleStaff });
  assert.deepEqual(idle.events, []);
  assert.ok(!JSON.stringify(idle).includes('2026-12-15'));
});

test('staff never receive the schedule range', async () => {
  const staff = await state.loadDirectory({ id: ids.staff });
  assert.deepEqual(staff.events.map((event) => event.id), [ids.multi]);
  assert.ok(!('scheduleFrom' in staff.events[0]) && !('scheduleTo' in staff.events[0]));
  assert.ok(!JSON.stringify(staff).includes('2026-12-15'));
});

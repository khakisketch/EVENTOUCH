'use strict';

// Team -> operations staff handoff (candidates 1/2) plus the same-day
// display reorder (candidate 5). Source-only assertions plus behavioral
// checks of the real helper logic; rendering and browser exercise belong
// to main.

const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const WEB = path.join(__dirname, '..', 'apps', 'web');
const read = (rel) => fs.readFileSync(path.join(WEB, rel), 'utf8');
const TEAM = 'app/console/team/TeamWorkspace.tsx';

let handoff = null;
before(async () => {
  // The helper is TypeScript with an extensionless Next.js import; execute
  // the verbatim logic by rewriting only that specifier to a scratch copy.
  const web = path.join(WEB, 'app');
  const dir = '/tmp/opencode/eventouch-handoff-under-test';
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'event-stage.ts'),
    fs.readFileSync(path.join(web, 'event-stage.ts'), 'utf8')
  );
  const source = fs.readFileSync(path.join(web, 'console', 'console-handoff.ts'), 'utf8');
  const rewritten = source.replace(
    /from\s+["']\.\.\/event-stage["']/,
    'from "./event-stage.ts"'
  );
  assert.notEqual(rewritten, source, 'helper must reuse eventStageLabel, not a copy');
  const helperPath = path.join(dir, 'console-handoff.under-test.ts');
  fs.writeFileSync(helperPath, rewritten);
  handoff = await import(`file://${helperPath}`);
});

// --- helper behavior: team event options -----------------------------------

test('active stages sort before closed ones, unknown stages last, stably', () => {
  const events = [
    { id: 'archived', name: '보관 행사', stage: 'ARCHIVED' },
    { id: 'mystery', name: '미지정 행사', stage: '' },
    { id: 'live', name: '진행 행사', stage: 'LIVE' },
    { id: 'draft', name: '기획 행사', stage: 'DRAFT' },
    { id: 'ended', name: '종료 행사', stage: 'ENDED' },
    { id: 'ready', name: '준비 행사', stage: 'READY' },
    { id: 'weird', name: '이상 단계', stage: 'SOMEDAY' },
    { id: 'live2', name: '진행 행사 둘', stage: 'live' },
  ];
  const sorted = handoff.sortTeamEventsForAssign(events);
  assert.deepEqual(
    sorted.map((event) => event.id),
    ['draft', 'ready', 'live', 'live2', 'ended', 'archived', 'mystery', 'weird']
  );
  // Stability: equal ranks keep bootstrap order (live before live2,
  // mystery before weird).
  assert.deepEqual(events.map((event) => event.id), [
    'archived', 'mystery', 'live', 'draft', 'ended', 'ready', 'weird', 'live2',
  ]);
});

test('option labels name the server stage and flag read-only/unknown', () => {
  assert.equal(
    handoff.teamEventOptionLabel({ id: 'e1', name: '파트너 컨퍼런스', stage: 'LIVE' }),
    '파트너 컨퍼런스 · 진행 중'
  );
  assert.equal(
    handoff.teamEventOptionLabel({ id: 'e2', name: '기획 회의', stage: 'draft' }),
    '기획 회의 · 기획'
  );
  // Archived events stay selectable but read as read-only; ended events
  // keep only their stage (assignment still writes there server-side).
  assert.equal(
    handoff.teamEventOptionLabel({ id: 'e3', name: '작년 행사', stage: 'ARCHIVED' }),
    '작년 행사 · 보관 · 읽기 전용'
  );
  assert.equal(
    handoff.teamEventOptionLabel({ id: 'e4', name: '지난 행사', stage: 'ENDED' }),
    '지난 행사 · 종료'
  );
  assert.equal(
    handoff.teamEventOptionLabel({ id: 'e5', name: '미지정 행사', stage: '' }),
    '미지정 행사 · 단계 확인 필요'
  );
  assert.equal(
    handoff.teamEventOptionLabel({ id: 'e6', name: '', stage: 'READY' }),
    'e6 · 운영 준비'
  );
});

test('assign-account param reads trimmed, absent reads empty', () => {
  assert.equal(handoff.readAssignAccountParam('?assignAccount=abc-123'), 'abc-123');
  assert.equal(handoff.readAssignAccountParam('?assignAccount=%20abc%20'), 'abc');
  assert.equal(handoff.readAssignAccountParam('?other=1'), '');
  assert.equal(handoff.readAssignAccountParam(''), '');
});

test('staff handoff href carries the person as a query before the anchor', () => {
  assert.equal(
    handoff.buildStaffAssignHandoffHref('event-1', 'staff-9'),
    '/console/events/event-1/operations?assignAccount=staff-9#ops-staff'
  );
  assert.equal(
    handoff.buildStaffAssignHandoffHref('event 1', 'a/b'),
    '/console/events/event%201/operations?assignAccount=a%2Fb#ops-staff'
  );
});

// --- team screen wiring ------------------------------------------------------

test('team parses the server stage and offers staged, sorted options', () => {
  const team = read(TEAM);
  assert.match(team, /stage: text\(event\.stage\)\.toUpperCase\(\)/u, 'stage comes from the server record');
  assert.match(team, /sortTeamEventsForAssign\(events\)/u, 'options sort active before closed');
  assert.match(team, /teamEventOptionLabel\(item\)/u, 'options read 이름 · 단계');
  assert.match(team, /buildStaffAssignHandoffHref\(chosen\.id, accountId\)/u, 'the link hands off the person as a query');
  // Lone-event preselect and the existing guidance stay.
  assert.match(team, /events\.length === 1 && events\[0\] \? events\[0\]\.id : ""/u);
  assert.match(team, /배정할 행사를 선택하세요/u);
  assert.match(team, /배정할 행사를 선택하면 이동 링크가 나타납니다/u);
  assert.match(team, /배정할 수 있는 행사가 없습니다/u);
  // The team screen still never writes: no assignment command passes here.
  assert.doesNotMatch(team, /staff\.assign/u);
  assert.doesNotMatch(team, /\/commands/u);
});

// The other end (an old ?assignAccount= address opens nothing, writes nothing and only says so) is pinned by
// tests/web-staff-freeze-contract.test.cjs (H9): staff assignment is not offered today.

// --- candidate 5: the display output lives in 현장 모드 ------------------------

test('the display output is in 현장 모드 with its copy and handlers, not on 입장·퇴장', () => {
  for (const file of ['EntryHome.tsx', 'GateHome.tsx']) assert.doesNotMatch(read(`app/console/events/[id]/operations/${file}`), /ops-display|live-display-pick/u, 'moved, not copied');
  const live = read('app/console/events/[id]/live/LivePanes.tsx') + read('app/console/events/[id]/live/live-schedule.ts');
  assert.match(live, /htmlFor="live-display-pick">행사장 화면 출력 선택/u);
  assert.match(live, /<option value="">출력 고르기<\/option>/u);
  assert.match(live, /if \(notice\.published\) choices\.push/u);
  assert.match(live, /if \(!module\.published\) continue/u);
  assert.match(live, /선택한 출력은 아직 적용되지 않았습니다/u);
  assert.match(live, /onClick=\{props\.onApplyDisplay\}/u);
});

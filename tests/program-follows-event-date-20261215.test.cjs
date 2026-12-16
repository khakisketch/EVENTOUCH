'use strict';
// 행사 날짜를 바꾸면 일정이 같은 날수만큼 함께 옮겨진다 (소유자 2026-12-15 "그래 고쳐줘").
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { followProgramDates } = require('../server/commands/preparation.js');

test('event date change moves published and draft program dates by the same delta', () => {
  const workspace = { program: [
    { id: 'a', date: '2026-12-14', start: '09:00', version: 3, draft: { date: '2026-12-14' } },
    { id: 'b', date: '2026-12-15', start: '10:00', draft: { date: '2026-12-16' } },
  ] };
  assert.equal(followProgramDates(workspace, '2026-12-14', '2026-12-20'), 2);
  assert.deepEqual(workspace.program.map((item) => [item.id, item.date, item.draft.date, item.version]), [
    ['a', '2026-12-20', '2026-12-20', 4],
    ['b', '2026-12-21', '2026-12-22', 1],
  ]);
});

test('no move without a real date change', () => {
  const workspace = { program: [{ id: 'a', date: '2026-12-14', start: '09:00', version: 1 }] };
  assert.equal(followProgramDates(workspace, '2026-12-14', '2026-12-14'), 0);
  assert.equal(followProgramDates(workspace, '', '2026-12-20'), 0);
  assert.equal(workspace.program[0].date, '2026-12-14');
  assert.equal(workspace.program[0].version, 1);
});

test('basics save wires the follow and reports it', () => {
  const src = fs.readFileSync(path.join(__dirname, '../server/commands/preparation.js'), 'utf8');
  assert.match(src, /const programsMoved = dateChanged \? followProgramDates\(workspace, event\.date, eventDate\) : 0;\s*Object\.assign\(event,/u);
  assert.match(src, /programFollow: \{ moved: programsMoved \}/u);
});

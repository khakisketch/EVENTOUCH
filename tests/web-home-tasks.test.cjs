'use strict';

// 행사 홈 「지금 할 일」: 읽지 못한 값을 0이나 「제한 없음」으로 말하지 않고, 할 수 없는 일은 보이지 않는다.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadWebModule, EVENT } = require('./helpers/web-module.cjs');

const home = loadWebModule(`${EVENT}/home/home-model.ts`);
const person = (id, status, more = {}) => ({ id, status, inside: false, everIn: false, ...more });
const tasks = (event, participants) => {
  const workspace = { participants, checks: [] };
  return home.homeTasks({
    event: { stage: 'LIVE', date: '2099-01-01', end: '18:00', ...event }, workspace, boot: {}, items: [], people: Array.isArray(participants) ? home.peopleOf(workspace) : null,
    at: new Date('2026-12-29T03:00:00Z'), canMove: false,
  });
};
const waiting = (event, participants) => tasks(event, participants).find((task) => task.key === 'waiting');
const full = [person('a', 'APPROVED'), person('b', 'APPROVED'), person('c', 'WAITLIST')];

test('대기 명단은 자리가 있을 때만 할 일이 되고, 몇 자리인지 말한다', () => {
  assert.equal(waiting({ capacity: 2 }, full), undefined);
  assert.deepEqual([waiting({ capacity: 3 }, full).note, waiting({ capacity: 3 }, full).count], ['자리가 1개 남았습니다', '1명']);
  assert.equal(waiting({ capacity: 0 }, full).note, '정원 제한이 없어 확정할 수 있습니다');
  assert.equal(waiting({ capacity: 3, stage: 'ENDED' }, full), undefined, '끝난 행사에서는 확정하지 않는다');
  assert.equal(waiting({ capacity: 3, stage: 'UNKNOWN' }, full), undefined);
});

test('정원이나 신청 상태를 읽지 못하면 자리가 있다고도, 제한이 없다고도 말하지 않는다', () => {
  for (const [event, people] of [[{ capacity: 'unavailable' }, full], [{ capacity: -1 }, full], [{ capacity: 9 }, [...full, person('d', 'UNKNOWN')]]]) {
    assert.equal(waiting(event, people).note, '남은 자리를 확인할 수 없습니다');
  }
  assert.equal(waiting({ capacity: 9 }, { original: '읽을 수 없는 명단' }), undefined, '명단을 읽지 못하면 비어 있다고 보지 않는다');
});

test('취소 기록이 남은 대기자는 확정할 사람으로 세지 않고, 확인할 일로 따로 보인다', () => {
  const people = [person('a', 'APPROVED'), person('b', 'WAITLIST', { cancelled: true }), person('', 'WAITLIST')];
  assert.equal(waiting({ capacity: 5 }, people), undefined);
  assert.equal(tasks({ capacity: 5 }, people).find((task) => task.key === 'mixed').count, '1명');
});

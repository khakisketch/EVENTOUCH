'use strict';

// 통계의 셈(analysis/stats-model.ts)을 실제 모듈로 돌려 본다. 화면은 이 값을 그대로 그린다.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadWebModule, EVENT } = require('./helpers/web-module.cjs');

const model = loadWebModule(`${EVENT}/analysis/stats-model.ts`);
/** 이 컴퓨터의 달력 날짜로 적는다(어느 시간대에서 돌려도 같다). */
const at = (day, hour = 12, minute = 0) => new Date(`${day}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00`).toISOString();
const person = (id, day, more = {}) => ({ id, name: id, status: 'APPROVED', createdAt: at(day), everIn: false, inside: false, ...more });
const entry = (id, participantId, when, more = {}) => ({ id, participantId, action: 'IN', at: when, corrected: false, deskId: 'gate', ...more });
const facts = (participants, checks, event = {}) => model.statFactsOf(
  { stage: 'LIVE', date: '2026-12-23', start: '09:00', end: '18:00', ...event },
  { participants, checks, reportSourceAvailability: { participants: true, checks: true } },
);
const plain = (value) => JSON.parse(JSON.stringify(value));
const brief = (columns) => plain(columns).map((column) => [column.tick, column.applications, column.entered]);

test('취소한 사람과 정정한 기록, 나간 기록은 세지 않는다', () => {
  const read = facts(
    [person('a', '2026-12-20', { everIn: true, inside: true }), person('b', '2026-12-21'), person('gone', '2026-12-21', { status: 'CANCELLED' })],
    [entry('1', 'a', at('2026-12-23', 9)), entry('2', 'b', at('2026-12-23', 9), { corrected: true }), entry('3', 'gone', at('2026-12-23', 9)), entry('4', 'a', at('2026-12-23', 17), { action: 'OUT' })],
  );
  assert.deepEqual(plain(model.countIn(read, { from: '2026-12-20', to: '2026-12-23' })), { applications: 2, entered: 1 });
  assert.equal(read.people.registered, 2);
  assert.equal(read.people.entered, 1);
  assert.equal(read.people.notEntered, 1);
  // 취소 기록만 있고 신청 상태는 그대로인 사람은 행사 홈처럼 확인 전까지 센다. 신청 시각을 읽을 수 없는 사람은 막대에만 없다.
  const mixed = facts([person('m', '2026-12-20', { cancelled: true, everIn: true, inside: true }), person('t', '2026-12-20', { createdAt: 'invalid-date' })], [entry('1', 'm', at('2026-12-23', 9)), entry('2', 'm', 'invalid-date')]);
  assert.deepEqual(plain(model.countIn(mixed, { from: '2026-12-20', to: '2026-12-23' })), { applications: 1, entered: 1 });
  assert.deepEqual([mixed.people.registered, mixed.people.entered], [2, 1]);
});

test('자료를 다 읽지 못하면 숫자를 만들지 않는다', () => {
  assert.equal(model.statFactsOf({}, { participants: [], checks: [], reportSourceAvailability: { participants: true, checks: false } }), null);
  assert.equal(model.statFactsOf({}, { participants: null, checks: [], reportSourceAvailability: { participants: true, checks: true } }), null);
});

test('행사 전체는 첫 신청부터 행사 날까지고, 행사 뒤의 빈 날과 아직 오지 않은 날은 넣지 않는다', () => {
  const people = [person('a', '2026-12-16'), person('b', '2026-12-20')];
  const span = (event, now, checks = []) => plain(model.roundSpan('all', facts(people, checks, event), now));
  assert.deepEqual(span({}, new Date(2027, 1, 10)), { from: '2026-12-16', to: '2026-12-23' }, '두 달 뒤에 열어도 행사 날에서 끝난다');
  assert.deepEqual(span({}, new Date(2026, 11, 21)), { from: '2026-12-16', to: '2026-12-21' }, '행사 전에는 오늘까지다');
  assert.deepEqual(span({}, new Date(2027, 1, 10), [entry('late', 'a', at('2026-12-24', 1))]), { from: '2026-12-16', to: '2026-12-24' }, '행사 날 뒤에 기록이 있으면 그날까지다');
  assert.deepEqual(plain(model.roundSpan('all', facts([], []), new Date(2026, 11, 1))), { from: '2026-12-01', to: '2026-12-01' });
});

test('오늘·어제·최근 7일은 달과 해가 바뀌어도 달력 날짜다', () => {
  const read = facts([], []);
  for (const hour of [0, 23]) {
    const now = new Date(2027, 0, 1, hour, 30);
    assert.deepEqual(plain(model.roundSpan('today', read, now)), { from: '2027-01-01', to: '2027-01-01' });
    assert.deepEqual(plain(model.roundSpan('yesterday', read, now)), { from: '2026-12-31', to: '2026-12-31' });
    assert.deepEqual(plain(model.roundSpan('last7', read, now)), { from: '2026-12-26', to: '2027-01-01' });
  }
  assert.equal(model.daysIn({ from: '2028-02-28', to: '2028-03-01' }), 3);
  assert.equal(model.daysIn({ from: '2026-03-07', to: '2026-03-09' }), 3);
});

test('견줄 앞 기간은 바로 앞의 같은 길이이고, 행사 전체에는 없다', () => {
  assert.deepEqual(plain(model.spanBefore('last7', { from: '2026-12-12', to: '2026-12-18' })), { span: { from: '2026-12-05', to: '2026-12-11' }, name: '그 앞 7일' });
  assert.deepEqual(plain(model.spanBefore('today', { from: '2026-03-01', to: '2026-03-01' })), { span: { from: '2026-02-28', to: '2026-02-28' }, name: '어제' });
  assert.equal(model.spanBefore('custom', { from: '2026-12-23', to: '2026-12-23' }).name, '전날');
  assert.equal(model.spanBefore('all', { from: '2026-12-12', to: '2026-12-18' }), null);
});

test('기간은 사람이 읽는 말로 적고, 올해가 아니면 해를 붙인다', () => {
  const now = new Date(2026, 11, 29);
  assert.equal(model.spanWords({ from: '2026-12-16', to: '2026-12-23' }, now), '12월 16일 – 12월 23일');
  assert.equal(model.spanWords({ from: '2026-12-23', to: '2026-12-23' }, now), '12월 23일 (수)');
  assert.equal(model.spanWords({ from: '2026-12-16', to: '2027-01-03' }, now), '2026년 12월 16일 – 2027년 1월 3일');
});

test('직접 고른 기간의 잘못은 무엇이 잘못인지 말한다', () => {
  assert.equal(model.spanProblem({ from: '2026-12-16', to: '2026-12-23' }), '');
  assert.match(model.spanProblem({ from: '', to: '2026-12-23' }), /시작하는 날/);
  assert.match(model.spanProblem({ from: '2026-12-16', to: '2026-02-30' }), /끝나는 날/);
  assert.match(model.spanProblem({ from: '2026-12-23', to: '2026-12-16' }), /빠릅니다/);
});

test('날짜별: 같은 날 다시 들어온 사람은 한 번, 다른 날 다시 온 사람은 그날에도 센다', () => {
  const read = facts([person('a', '2026-12-21'), person('b', '2026-12-22'), person('c', '2026-12-22')], [
    entry('1', 'a', at('2026-12-22', 9)), entry('2', 'a', at('2026-12-22', 14)), entry('3', 'b', at('2026-12-22', 10)), entry('4', 'a', at('2026-12-23', 9)),
  ]);
  const span = { from: '2026-12-21', to: '2026-12-23' };
  const { unit, columns } = model.columnsOf(read, span);
  assert.equal(unit, 'day');
  assert.deepEqual(brief(columns), [['12/21', 1, 0], ['12/22', 2, 2], ['12/23', 0, 1]]);
  assert.equal(model.countIn(read, span).entered, 2, '기간 전체에서는 한 사람을 한 번만 센다');
  for (const column of columns) {
    const inside = model.countIn(read, column.span);
    assert.deepEqual([inside.applications, inside.entered], [column.applications, column.entered], '막대를 누르면 위의 숫자가 그 막대와 같다');
  }
});

test('하루: 그날 처음 들어온 시각에 세고, 행사 날은 행사 시간을 다 보인다', () => {
  const read = facts([person('a', '2026-12-23')], [
    entry('1', 'a', at('2026-12-23', 14)), entry('2', 'a', at('2026-12-23', 8, 50)), entry('3', 'b', at('2026-12-23', 9, 10)), entry('4', 'c', at('2026-12-22', 9)),
  ]);
  const { unit, columns } = model.columnsOf(read, { from: '2026-12-23', to: '2026-12-23' });
  assert.equal(unit, 'hour');
  assert.equal(columns[0].tick, '8시');
  assert.equal(columns.at(-1).tick, '18시');
  assert.deepEqual(brief(columns).filter(([, applications, entered]) => applications || entered), [['8시', 0, 1], ['9시', 0, 1], ['12시', 1, 0]]);
  assert.ok(columns.every((column) => column.span === null), '시간 칸은 더 나누지 않는다');
  const quiet = model.columnsOf(facts([person('a', '2026-11-02')], []), { from: '2026-11-02', to: '2026-11-02' }).columns;
  assert.equal(quiet.length, 8, '기록이 한 시각뿐이어도 여덟 칸은 둔다');
  assert.equal(quiet.reduce((sum, column) => sum + column.applications, 0), 1);
});

test('긴 기간은 주별·월별로 묶고 어느 날도 빠뜨리지 않는다', () => {
  const read = facts([person('a', '2026-10-10'), person('b', '2026-10-11'), person('c', '2026-10-12'), person('d', '2026-12-23')], [entry('1', 'd', at('2026-12-23', 9))]);
  const weeks = model.columnsOf(read, { from: '2026-10-10', to: '2026-12-23' });
  assert.equal(weeks.unit, 'week');
  assert.deepEqual(plain(weeks.columns.slice(0, 2).map((column) => [column.span, column.applications])), [[{ from: '2026-10-10', to: '2026-10-11' }, 2], [{ from: '2026-10-12', to: '2026-10-18' }, 1]], '주는 월요일에 시작한다');
  assert.equal(weeks.columns.at(-1).span.to, '2026-12-23');
  assert.equal(weeks.columns.reduce((sum, column) => sum + column.applications, 0), 4);
  assert.equal(weeks.columns.at(-1).entered, 1, '행사 날이 잘려 나가지 않는다');
  const months = model.columnsOf(read, { from: '2026-01-15', to: '2026-12-31' });
  assert.equal(months.unit, 'month');
  assert.deepEqual(months.columns.map((column) => column.tick), Array.from({ length: 12 }, (_, index) => `${index + 1}월`));
  assert.deepEqual(plain(months.columns[1].span), { from: '2026-02-01', to: '2026-02-28' });
  for (const [from, to] of [['2026-12-01', '2026-12-31'], ['2026-10-10', '2026-12-23'], ['2025-01-01', '2026-12-31']]) {
    const { columns } = model.columnsOf(read, { from, to });
    assert.equal(columns.reduce((sum, column) => sum + model.daysIn(column.span), 0), model.daysIn({ from, to }));
    assert.ok(columns.length <= 31);
  }
});

test('눈금의 꼭대기는 읽기 쉬운 수다', () => {
  assert.deepEqual([0, 1, 3, 7, 13, 33, 45, 70, 120, 1000].map(model.niceTop), [1, 1, 3, 10, 20, 40, 50, 100, 200, 1000]);
});

test('출입 기록: 고를 것이 하나뿐이면 묻지 않고, 지운 출입구의 기록도 고를 수 있다', () => {
  const desks = [{ id: 'gate', name: '정문', action: 'IN', mode: 'desk' }];
  assert.deepEqual(plain(model.entryPicks({ desks, checks: [entry('1', 'a', at('2026-12-23'))] })).map((pick) => pick.key), ['all']);
  const picks = plain(model.entryPicks({
    desks: [...desks, { id: 'back', name: '후문', action: 'OUT', mode: 'desk' }],
    checks: [entry('1', 'a', at('2026-12-23')), entry('2', 'a', at('2026-12-23'), { action: 'OUT', deskId: 'back' }), entry('3', 'b', at('2026-12-23'), { deskId: 'old', deskName: '옆문' })],
  }));
  assert.deepEqual(picks.map((pick) => [pick.key, pick.title]), [['all', '모두'], ['IN', '입장 기록만'], ['OUT', '퇴장 기록만'], ['gate', '정문'], ['back', '후문'], ['old', '옆문']]);
  assert.equal(picks.at(-1).note, '지운 출입구');
  const query = new URLSearchParams(model.entryQuery(picks[4], { from: '2026-12-22', to: '2026-12-23' }));
  assert.equal(query.get('deskId'), 'back');
  assert.equal(query.get('action'), null);
  assert.equal(query.get('from'), at('2026-12-22', 0));
  assert.equal(Date.parse(query.get('to')) + 1, Date.parse(at('2026-12-24', 0)), '끝나는 날의 마지막 순간까지');
});

test('처리되지 못한 스캔은 까닭마다 많은 순서로 센다', () => {
  const row = (result, resultCode) => ({ result, resultCode });
  assert.deepEqual(plain(model.refusedWords({ fields: [], truncated: false, rows: [row('SUCCESS', 'OK'), row('FAILED', 'TICKET_NOT_FOUND'), row('FAILED', 'ALREADY_CHECKED_IN'), row('FAILED', 'ALREADY_CHECKED_IN')] })),
    { count: 3, words: '이미 입장 2건 · 티켓 없음 1건' });
  assert.equal(model.refusedWords({ fields: [], truncated: false, rows: [] }).count, 0);
});

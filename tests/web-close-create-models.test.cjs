'use strict';

// 행사 마감(남은 일 → 종료 → 보고서 → 보관)과 새 행사 만들기의 순수 모델.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadWebModule, EVENT } = require('./helpers/web-module.cjs');
const close = loadWebModule(`${EVENT}/close/close-model.ts`);
const create = loadWebModule('app/console/create-event-model.ts');
const plain = (value) => JSON.parse(JSON.stringify(value));

const PROOF = { participantsAvailable: true, modulesAvailable: true, registrationAvailable: true };
const facts = (workspace = {}, event = {}) => close.closeFactsOf({ name: '행사', stage: 'LIVE', capacity: 3, ...event }, { registrationOpen: true, archivePreconditions: PROOF, ...workspace });
const open = (id, type, over = {}) => ({ id, type, title: id, status: 'OPEN', ...over });

test('남은 일이 없으면 끝낼지만 묻는다. 시작 전에 끝내면 먼저 그 말을 한다', () => {
  assert.deepEqual(plain(close.asksOf(facts(), 'LIVE')), ['end']);
  assert.deepEqual(plain(close.asksOf(facts({}, { stage: 'READY' }), 'READY')), ['early', 'end']);
  assert.deepEqual(plain(close.asksOf(facts({}, { stage: 'ARCHIVED' }), 'ARCHIVED')), ['archived']);
});

test('승인 대기, 열린 이벤트, 만족도 평가를 따로 묻고, 할 수 없는 계정에게는 묻지 않는다', () => {
  const now = facts({ participants: [{ id: 'p1', status: 'PENDING' }, { id: 'p2', status: 'PENDING', cancelled: true }, { id: 'p3', status: 'APPROVED' }], modules: [open('투표', 'poll'), open('평가', 'survey'), open('닫힘', 'poll', { status: 'CLOSED' })] });
  assert.deepEqual(plain(close.asksOf(now, 'LIVE')), ['pending', 'events', 'survey', 'end']);
  assert.deepEqual(plain(close.asksOf(now, 'LIVE', (command) => command === 'event.stage')), ['end']);
  assert.deepEqual([now.pendingIds.join(), now.room], ['p1', 2]);
  assert.deepEqual(close.closing(now, 'events').map((item) => item.title), ['투표']);
  assert.deepEqual(close.closing(now, 'survey').map((item) => item.title), ['평가']);
  assert.equal(close.leftWords(now), '승인 대기 1명과 열린 이벤트 1개는 그대로 남습니다.');
  // 종료하면 서버가 참가자와 출입 기록을 더 바꿔 주지 않는다: 고칠 것이 남았으면 종료를 묻는 화면이 먼저 말한다.
  assert.equal(close.lastChanceWords({ cancellationReview: 0, attendanceReview: 0 }), '');
  assert.equal(close.lastChanceWords({ cancellationReview: 0, attendanceReview: 3 }), '입장·퇴장 기록이 맞지 않는 사람 3명이 있습니다. 종료하면 더 고칠 수 없습니다.');
  assert.equal(close.lastChanceWords({ cancellationReview: 2, attendanceReview: 1 }), '취소 기록과 신청 상태가 다른 사람 2명, 입장·퇴장 기록이 맞지 않는 사람 1명이 있습니다. 종료하면 더 고칠 수 없습니다.');
});

test('진행 중인 퀴즈는 권한과 상관없이 먼저 끝낸다: 끝내지 않으면 서버가 행사를 종료해 주지 않는다', () => {
  const now = facts({
    modules: [open('q1', 'quiz'), open('q2', 'quiz'), open('q3', 'quiz')],
    quizSets: [{ id: 's1', title: 'IT 퀴즈', moduleIds: ['q1'] }, { id: 's2', title: '상식', moduleIds: ['q2', 'q3'] }],
    quizLive: { active: true, setId: 's1', moduleIds: ['q1'], revision: 7 },
    responses: [{ moduleId: 'q2' }, { moduleId: 'q3' }, { moduleId: 'q1' }],
  });
  assert.deepEqual(plain(now.events[0]).calls, [{ command: 'quiz.live.end', payload: { expectedRevision: 7 } }]);
  assert.deepEqual(now.events.map((item) => [item.title, item.received, item.calls.length]), [['IT 퀴즈', 0, 1], ['상식', 2, 2]], '한 묶음의 문제는 한 줄로 모은다');
  assert.deepEqual(plain(close.asksOf(now, 'LIVE', () => false)), ['events', 'end']);
});

test('뽑기만 하는 추첨은 묻지 않고 보관할 때 함께 닫는다', () => {
  const now = facts({ modules: [open('d1', 'draw'), open('d2', 'draw', { entryMode: 'ENTRY' })], voteConfig: { status: 'OPEN', title: '순위 투표' }, votes: [{}, {}], rouletteConfig: { status: 'OPEN' }, rouletteConfigVersion: 4 });
  assert.deepEqual(now.events.map((item) => item.title), ['d2', '순위 투표', '룰렛']);
  assert.deepEqual(plain(now.events[2].calls), [{ command: 'roulette.config.save-reviewed', payload: { expectedVersion: 4, status: 'CLOSED' } }]);
  // 룰렛이 여러 개면 열려 있는 것마다 한 줄이고, 닫는 명령도 그 룰렛 것이다.
  const wheels = facts({ rouletteConfig: { status: 'CLOSED' }, roulettes: [{ id: 'a', name: '점심 룰렛', version: 2, status: 'OPEN' }, { id: 'b', name: '저녁 룰렛', version: 1, status: 'DRAFT' }], rouletteResults: [{ rouletteId: 'a' }, {}] });
  assert.deepEqual(plain(wheels.events.map((item) => [item.key, item.title, item.received, item.calls])), [['roulette:a', '점심 룰렛', 1, [{ command: 'roulette.config.save-reviewed', payload: { id: 'a', expectedVersion: 2, status: 'CLOSED' } }]]]);
  const ended = { ...now, stage: 'ENDED' };
  assert.deepEqual(close.archiveCalls(ended).map((call) => [call.command, call.payload.id ?? call.payload.stage ?? '']), [['form.close', ''], ['module.status', 'd1'], ['event.stage', 'ARCHIVED']]);
});

test('확정·취소는 500명씩, 본 상태가 그대로일 때만', () => {
  const now = facts({ participants: Array.from({ length: 1001 }, (_, index) => ({ id: `p${index}`, status: 'PENDING' })) });
  const calls = close.pendingCalls(now, 'APPROVED');
  assert.deepEqual(calls.map((call) => call.payload.ids.length), [500, 500, 1]);
  assert.ok(calls.every((call) => call.payload.expectedStatus === 'PENDING' && call.payload.status === 'APPROVED'));
});

test('끝낼 때 신청도 함께 닫고, 이미 끝났으면 다시 보내지 않는다', () => {
  assert.deepEqual(close.endCalls(facts()).map((call) => call.command), ['form.close', 'event.stage']);
  assert.deepEqual(close.endCalls(facts({ registrationOpen: false })).map((call) => call.command), ['event.stage']);
  assert.deepEqual(plain(close.endCalls(facts({}, { stage: 'ENDED' }))), []);
  assert.deepEqual(plain(close.archiveCalls(facts({}, { stage: 'ARCHIVED' }))), []);
  assert.equal(close.endWords(facts({ screens: [{ id: 's1' }, { id: 's2', deletedAt: 'x' }] })).at(-1), 'TV 1대의 화면이 내려갑니다');
  assert.match(close.archiveWords(facts({ rewards: [{ status: 'ASSIGNED' }, { status: 'RECEIVED' }, { status: 'CANCELLED' }] })).at(-1), /경품 1건/);
});

test('끝난 뒤에는 보고서를 묻고, 보관은 열린 것이 있으면 그것부터 닫는다', () => {
  const ended = facts({ modules: [open('평가', 'survey')] }, { stage: 'ENDED' });
  assert.deepEqual(plain(close.asksOf(ended, 'LIVE')), ['report', 'done']);
  assert.deepEqual(plain(close.asksOf(ended, 'LIVE', () => false)), ['done']);
  assert.deepEqual(plain(close.asksOf(ended, 'ENDED')), ['events', 'archive']);
  assert.equal(close.closing(ended, 'events').length, 1, '보관하려면 만족도 평가도 닫는다');
});

test('읽지 못한 것이 있으면 남은 일을 다 안다고 하지 않는다', () => {
  assert.equal(facts().unreadable, false);
  assert.equal(facts({ archivePreconditions: { ...PROOF, modulesAvailable: false } }).unreadable, true);
  assert.equal(facts({ archivePreconditions: undefined }).unreadable, true);
  assert.equal(close.reportTitle(''), '행사 결과 보고서');
  assert.equal(close.reportTitle('가'.repeat(200)).length, 100);
});

/* 새 행사 */
test('참가자 페이지 주소: 영문 이름이면 이름에서, 한글이면 정해 둔 값에서. 줄표로 시작하거나 끝나지 않는다', () => {
  assert.equal(create.suggestedSlug('Dev Conf 2026!', 'event-1'), 'dev-conf-2026');
  assert.equal(create.suggestedSlug('개발자 대회 2026', 'event-1'), 'event-1');
  assert.equal(create.suggestedSlug('AI', 'event-1'), 'event-1', '너무 짧으면 다른 행사와 겹치기 쉽다');
  assert.match(create.randomSlug(), /^event-[a-z0-9]{6}$/);
  assert.equal(create.nextSlug('dev-conf'), 'dev-conf-2');
  assert.equal(create.nextSlug('dev-conf-9'), 'dev-conf-10');
  assert.equal(create.copySlug('a'.repeat(60)).length, 50);
  assert.equal(create.nextSlug('a'.repeat(50)).length, 48);
  assert.equal(create.copyName('가'.repeat(200)).length, 99);
});

test('날짜 버튼: 달의 끝을 넘지 않고, 며칠 뒤인지 말한다', () => {
  const today = new Date(2027, 0, 31, 23, 50);
  assert.equal(create.chipDate('내일', today), '2027-02-01');
  assert.equal(create.chipDate('1주 뒤', today), '2027-02-07');
  assert.equal(create.chipDate('1개월 뒤', today), '2027-02-28');
  assert.equal(create.awayWords('2027-01-31', today), '오늘');
  assert.equal(create.awayWords('2027-02-01', today), '1일 뒤');
  assert.equal(create.awayWords('2027-01-30', today), '이미 지난 날짜입니다');
  assert.equal(create.awayWords('아무 때', today), '');
});

test('복사할 행사 찾기와 같은 이름 알림', () => {
  const list = [{ id: 'a', name: '봄 행사', clientName: '라온', date: '2026-04-01' }, { id: 'b', name: '가을 행사', clientName: '다온', date: '2026-10-01' }];
  assert.deepEqual(create.sourceList(list, '').map((item) => item.id), ['b', 'a'], '최근 행사부터');
  assert.deepEqual(create.sourceList(list, ' 라온 ').map((item) => item.id), ['a']);
  assert.equal(create.sameName(list, ' 봄 행사 ').id, 'a');
  assert.equal(create.sameName(list, '봄 행사', 'a'), null);
  assert.equal(create.sameName(list, ' '), null);
});

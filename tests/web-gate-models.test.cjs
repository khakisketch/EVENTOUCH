'use strict';

// 출입구 설정·행사 시작·TV에 띄우는 「입장·퇴장 고객」의 순수 모델: 서버에 무엇을 보내고 무엇을 미리 말하는지.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadWebModule, EVENT } = require('./helpers/web-module.cjs');
const gates = loadWebModule(`${EVENT}/operations/gate-model.ts`);
const stages = loadWebModule(`${EVENT}/home/stage-model.ts`);
const entry = loadWebModule(`${EVENT}/operations/entry-screen-model.ts`);
const plain = (value) => JSON.parse(JSON.stringify(value));
const noNames = new Map();

const desk = (over = {}) => ({ id: 'd1', name: '정문', action: 'IN', mode: 'desk', open: true, nametag: true, ...over });
const event = (over = {}) => ({ id: 'e1', name: '행사', slug: 'conf', stage: 'READY', date: '2026-12-29', start: '09:00', end: '18:00', capacity: 200, ...over });
const facts = (desks, over = {}, workspace = {}) => gates.gateFactsOf(event(over), { desks, ...workspace });

test('지운 출입구는 읽지 않고, 읽지 못한 답은 빈 채로 두어 다시 묻게 한다', () => {
  const list = gates.gatesOf({ desks: [desk(), desk({ id: 'd2', deletedAt: '2026-12-01' }), desk({ id: 'd3', name: ' ', action: 'SIDE', mode: 'phone' }), { name: '아이디 없음' }] });
  assert.deepEqual(list.map((gate) => gate.id), ['d1', 'd3']);
  assert.equal(gates.missingAnswer(list[0]), null);
  assert.equal(gates.missingAnswer(list[1]), 'name');
  assert.equal(gates.gateProblem(list[1]), '이름을 정해야 받을 수 있습니다.');
  assert.equal(gates.gateProblem({ ...list[1], name: '옆문' }), '입장인지 퇴장인지 정해야 받을 수 있습니다.');
  assert.equal(gates.gateProblem({ ...list[1], name: '옆문', action: 'OUT' }), '받을 기기를 정해야 받을 수 있습니다.');
});

test('저장·열기·멈추기·지우기는 화면이 본 값을 함께 보낸다: 그사이 다른 사람이 바꿨으면 서버가 거절한다', () => {
  const [gate] = gates.gatesOf({ desks: [desk({ name: ' 정문 ' })] });
  const stored = { name: ' 정문 ', action: 'IN', mode: 'desk', open: true };
  const same = plain(gates.saveGateCall(gate, { name: '동문', action: 'IN', mode: 'tablet', nametag: false }));
  assert.equal(same.command, 'desk.save');
  assert.deepEqual(same.payload, { name: '동문', action: 'IN', mode: 'tablet', nametag: false, open: true, id: 'd1', expectedDesk: stored });
  assert.equal(gates.saveGateCall(gate, { ...gate, action: 'OUT' }).payload.confirmDirectionChange, true, '입장과 퇴장을 바꾸는 일은 따로 확인한다');
  assert.equal(gates.saveGateCall(null, { ...gates.newGate(), name: '새 문', action: 'IN' }).payload.expectedDesk, undefined);
  assert.deepEqual(plain(gates.openGateCall(gate, false)), { command: 'desk.set-open', payload: { id: 'd1', open: false, expectedOpen: true, expectedDesk: stored } });
  assert.deepEqual(plain(gates.removeGatesCall([gate])), { command: 'desk.delete', payload: { ids: ['d1'], expectedDesks: [{ id: 'd1', ...stored }] } });
});

test('다시 받기: 답이 다 있으면 열기만, 빠진 답이 있으면 채워 저장한 뒤 그 값으로 연다', () => {
  const [full, half] = gates.gatesOf({ desks: [desk({ open: false }), desk({ id: 'd2', name: '', action: null, open: false })] });
  assert.deepEqual(gates.reopenCalls(full).map((call) => call.command), ['desk.set-open']);
  const calls = plain(gates.reopenCalls(half));
  assert.deepEqual(calls.map((call) => call.command), ['desk.save', 'desk.set-open']);
  assert.deepEqual(calls[1].payload.expectedDesk, { name: '입장', action: 'IN', mode: 'desk', open: false }, '방금 저장한 값과 맞춰 본다');
});

test('행사 중에 마지막 입장 출입구를 멈추거나 지우면 먼저 말한다', () => {
  const desks = [desk(), desk({ id: 'd2', name: '옆문', open: false }), desk({ id: 'd3', name: '퇴장', action: 'OUT' })];
  const live = facts(desks, { stage: 'LIVE' }, { arrivals: [{ deskId: 'd1' }, { deskId: 'd1', handedAt: 'x' }, { deskId: 'd1', cancelledAt: 'x' }], assignments: [{ id: 'a1', type: 'DESK', targetId: 'd1', accountId: 'u1' }] });
  assert.equal(gates.lastEntries(live, ['d1']), true);
  assert.equal(gates.lastEntries(live, ['d3']), false);
  assert.equal(gates.lastEntries(facts(desks, { stage: 'READY' }), ['d1']), false, '시작 전에는 막힐 사람이 없다');
  assert.deepEqual(plain(gates.removeNotes(live, ['d1'])), ['입장을 받는 출입구가 하나도 남지 않습니다.', '도착을 알리고 기다리는 1명의 도착 표시가 취소됩니다.', '담당으로 지정해 둔 사람도 함께 풀립니다.']);
  assert.deepEqual(plain(gates.removeNotes(live, ['d3'])), []);
  assert.deepEqual(plain(gates.keeperNames(live.gates[0], live, noNames)), [{ id: 'a1', name: '이름을 알 수 없는 계정' }]);
  assert.deepEqual(plain(gates.releaseCall('a1')), { command: 'staff.unassign', payload: { id: 'a1' } });
});

test('출입구 줄은 방향·명찰·기기를 말하고, 시작 전에는 사람 수를 말하지 않는다', () => {
  const ready = facts([desk({ mode: 'kiosk' }), desk({ id: 'd2', action: 'OUT', nametag: true })]);
  assert.equal(gates.gateNote(ready.gates[0], ready, noNames, Date.now()), '입장 · 명찰 인쇄 · 큰 터치 화면');
  assert.equal(gates.gateNote(ready.gates[1], ready, noNames, Date.now()), '퇴장', '나갈 때는 명찰 말을 하지 않는다');
});

test('재입장 스위치는 그것 하나만 바꾸고 나머지 행사 정보는 본 그대로 견준다', () => {
  const call = plain(gates.reentryCall(facts([desk()], {}, { allowReentry: true }), false));
  assert.equal(call.command, 'event.basics.save');
  assert.equal(call.payload.allowReentry, false);
  assert.equal(call.payload.capacity, 200);
  assert.equal(call.payload.expectedBasics.allowReentry, true);
});

/* 행사 단계 */
const stage = (over = {}, workspace = {}) => stages.stageFactsOf(event(over), { desks: [desk()], participants: [{ id: 'p1', status: 'APPROVED' }], ...workspace });

test('단계는 앞으로만 간다', () => {
  assert.deepEqual(['DRAFT', 'READY', 'LIVE', 'ENDED', 'ARCHIVED', null].map((now) => stages.nextStageOf(now)), ['READY', 'LIVE', 'ENDED', null, null, null]);
  assert.equal(stages.stageOf('live'), 'LIVE');
  assert.equal(stages.stageOf('PAUSED'), null, '모르는 단계를 짐작하지 않는다');
  assert.equal(stages.reached('LIVE', 'READY'), true);
  assert.equal(stages.reached(null, 'DRAFT'), false);
  assert.deepEqual(plain(stages.publishCalls(stage({ stage: 'DRAFT' }))), [{ command: 'event.stage', payload: { stage: 'READY' } }]);
  assert.deepEqual(plain(stages.publishCalls(stage())), [], '다른 기기에서 이미 넘겼으면 보내지 않는다');
  assert.deepEqual(plain(stages.startCalls(stage({ stage: 'LIVE' }))), []);
});

test('행사 시작: 입장을 받는 출입구가 없으면 멈춘 것을 다시 열거나 하나를 만들고 나서 시작한다', () => {
  assert.deepEqual(stages.startCalls(stage()).map((call) => call.command), ['event.stage']);
  const stopped = stage({}, { desks: [desk({ open: false }), desk({ id: 'd2', name: '옆문', open: false }), desk({ id: 'd3', action: 'OUT' })] });
  assert.deepEqual(stages.startCalls(stopped).map((call) => call.command), ['desk.set-open', 'event.stage']);
  assert.equal(stages.gateCalls(stopped, 'd2')[0].payload.id, 'd2', '고른 출입구를 연다');
  const none = plain(stages.startCalls(stage({}, { desks: [] })));
  assert.deepEqual(none.map((call) => call.command), ['desk.save', 'event.stage']);
  assert.deepEqual([none[0].payload.name, none[0].payload.action, none[0].payload.open], ['입장', 'IN', true]);
});

test('시작을 묻는 창은 어긋난 것을 모두 말한다', () => {
  assert.deepEqual(plain(stages.startNotes(stage(), '2026-12-29')), []);
  const odd = stage({ date: '2026-12-31' }, { desks: [desk({ open: false })], participants: [{ id: 'p1', status: 'PENDING' }, { id: 'p2', status: 'APPROVED', cancelled: true }] });
  assert.deepEqual(plain(stages.startNotes(odd, '2026-12-29')), [
    '행사일은 12월 31일 (목)입니다. 오늘이 아닙니다.', '아직 참가 확정된 사람이 없습니다.', '승인 대기 1명은 확정해야 입장할 수 있습니다.', '멈춰 둔 「정문」에서 입장을 다시 받습니다.',
  ]);
  assert.match(stages.startNotes(stage({}, { desks: [] }), '2026-12-29').join(), /출입구 「입장」을 함께 만듭니다/);
});

/* TV에 띄우는 「입장·퇴장 고객」 */
const policy = (over = {}) => ({ name: 'none', company: false, confirmedAt: null, revision: 3, ...over });

test('이름을 TV에 보이려면 참가자에게 알렸다고 확인해야 한다', () => {
  assert.equal(entry.mustTell('none', policy()), false);
  assert.equal(entry.mustTell('name', policy()), true);
  assert.equal(entry.mustTell('name', policy({ name: 'full', confirmedAt: '2026-12-29' })), false, '이미 확인한 같은 답은 다시 묻지 않는다');
  assert.equal(entry.mustTell('both', policy({ name: 'full', confirmedAt: '2026-12-29' })), true, '더 많이 보이게 바꾸면 다시 묻는다');
  assert.deepEqual(plain(entry.nameSteps('none', policy())), []);
  assert.deepEqual(plain(entry.nameSteps('both', policy())), [{ command: 'screen.publicFields', payload: { name: 'full', company: true, noticeConfirmed: true, expectedRevision: 3 } }]);
  assert.deepEqual(plain(entry.nameSteps('none', policy({ name: 'full', confirmedAt: 'x' }))), [{ command: 'screen.publicFields', payload: { name: 'none', company: false, noticeConfirmed: false, expectedRevision: 3 } }]);
  assert.equal(entry.choiceOf({ name: 'masked', company: true }), null, '예전에 저장한 조합은 고른 답으로 꾸미지 않는다');
  assert.equal(entry.nameWords({ name: 'masked', company: true }), '가린 이름과 소속');
});

test('띄우고 내리는 일은 고른 TV에만, 이벤트가 덮고 있는 TV는 끝난 뒤의 화면만 바꾼다', () => {
  assert.deepEqual(plain(entry.launchSteps(['s1'], 'all')), [{ command: 'screen.content.set', payload: { targets: ['s1'], expected: {}, content: { kind: 'checkins', deskId: 'all', showSeconds: 10 } } }]);
  const tv = (id, kind, base, over = {}) => ({ id, name: id, content: { kind }, baseContent: { kind: base }, usualContent: { kind: 'follow' }, presence: { state: 'online' }, revokedAt: null, ...over });
  const air = entry.entryAir([tv('로비', 'checkins', 'checkins'), tv('무대', 'quiz', 'checkins'), tv('복도', 'welcome', 'follow'), tv('옛 TV', 'checkins', 'checkins', { revokedAt: '2026-12-01' })]);
  assert.deepEqual([air.on.map((one) => one.id), air.covered.map((one) => one.id)], [['로비'], ['무대']]);
  assert.deepEqual(plain(entry.lowerSteps(air))[0].payload, { targets: ['로비', '무대'], expected: {}, content: { kind: 'base', of: 'checkins' } });
  assert.match(entry.lowerSentence(air), /무대에 나오는 이벤트는 그대로 두고/);
  assert.deepEqual(plain(entry.lowerSteps(air, [{ kind: 'screen', id: '로비' }]))[0].payload.targets, ['로비'], '한 대만 골라 내린다');
  assert.deepEqual(plain(entry.lowerPlaces(air)).map((place) => place.name), ['로비', '무대']);
  assert.deepEqual(plain(entry.lowerSteps({ on: [], covered: [] })), []);
  assert.equal(entry.airWords({ on: [], covered: [] }), null);
});

'use strict';

// 경품 지급(owner 시안 12, 2026-12-28): 무엇이 지금 할 일이고 무엇이 막혀 있는지는 순수 모델이 정한다.
const test = require('node:test');
const assert = require('node:assert/strict');
const { EVENT, loadWebModule, readWeb } = require('./helpers/web-module.cjs');

const { prizeFactsOf, prizeWords, blockWords, findPrizes, pickable, prizeHistory, ticketOf, handoutOf, strangeTicket } = loadWebModule(`${EVENT}/rewards/reward-model.ts`);

const person = (id, name, extra = {}) => ({ id, name, company: '가온테크', status: 'APPROVED', phone: '010-1234-5678', ...extra });
const at = (minute) => `2026-12-29T01:${String(minute).padStart(2, '0')}:00Z`;
const workspace = {
  participants: [
    person('p1', '강수아'), person('p2', '김하준', { status: 'CANCELLED' }), person('p3', '문하윤', { status: 'PENDING' }),
    person('p4', '주다은', { company: '새림데이터' }), person('p5', '강수아', { phone: '01000001111' }),
  ],
  drawPrograms: [
    { id: 'd1', name: '경품 추첨', winners: [{ id: 'p1' }, { id: 'p4', cancelled: { at: at(30), reason: 'ABSENT' } }] },
    { id: 'd2', name: '업체 추첨', winners: [{ company: '가온테크' }] },
  ],
  rewards: [
    { id: 'received', participantId: 'p4', name: '노트', method: 'ONSITE', status: 'RECEIVED', at: at(1), claim: { at: at(9) } },
    { id: 'ready', participantId: 'p1', name: '무선 이어폰', method: 'ONSITE', status: 'READY', at: at(2), source: { kind: 'draw', programId: 'd1', winnerIndex: 0 } },
    { id: 'newer', participantId: 'p1', name: '텀블러', method: 'ONSITE', status: 'READY', at: at(5), source: { kind: 'stamp' } },
    { id: 'company', participantId: null, company: '가온테크', name: '업체 추첨', method: 'ONSITE', status: 'PENDING', at: at(3), source: { kind: 'draw', programId: 'd2', winnerIndex: 0 } },
    { id: 'left', participantId: 'p2', name: '에코백', method: 'ONSITE', status: 'READY', at: at(4) },
    { id: 'unsure', participantId: 'p3', name: '에코백', method: 'ONSITE', status: 'READY', at: at(4) },
    { id: 'ghost', participantId: 'nobody', name: '에코백', method: 'ONSITE', status: 'READY', at: at(4) },
    { id: 'gift', participantId: 'p1', name: '커피 쿠폰', method: 'GIFT', status: 'READY', at: at(1) },
    { id: 'absent', participantId: 'p4', name: '무선 이어폰', method: 'ONSITE', status: 'CANCELLED', at: at(2), source: { kind: 'draw', programId: 'd1', winnerIndex: 1 } },
    { id: 'failed', participantId: 'p1', name: '스티커', method: 'ONSITE', status: 'FAILED', at: at(1) },
    { broken: true }, null,
  ],
};
const facts = prizeFactsOf({ stage: 'live' }, workspace);
const prize = (id) => facts.prizes.find((item) => item.id === id);

test('지금 할 일: 건넬 것, 받을 사람을 정할 것, 막힌 것이 서로 섞이지 않는다', () => {
  const states = Object.fromEntries(facts.prizes.map((item) => [item.id, item.state]));
  assert.deepEqual(states, { company: 'pick', left: 'blocked', unsure: 'blocked', ghost: 'blocked', failed: 'hand', newer: 'hand', ready: 'hand', gift: 'gift', received: 'received', absent: 'cancelled' });
  assert.equal(blockWords(prize('left')), '참가를 취소한 사람입니다');
  assert.equal(blockWords(prize('unsure')), '아직 참가 확정되지 않았습니다');
  assert.equal(blockWords(prize('ghost')), '참가자 명단에서 찾을 수 없습니다');
  assert.equal(blockWords(prize('ready')), '', '바로 건넬 수 있으면 아무 말도 붙이지 않는다');
  assert.match(blockWords(prize('gift')), /보낼 수 없습니다/);
  assert.match(blockWords(prize('failed')), /다시 처리/);
});

test('차례: 먼저 풀어야 할 것 → 건넬 것(새것부터) → 받아 간 것 → 취소', () => {
  assert.deepEqual(facts.prizes.map((item) => item.group), ['attention', 'attention', 'attention', 'attention', 'attention', 'waiting', 'waiting', 'waiting', 'received', 'cancelled']);
  assert.deepEqual(facts.prizes.filter((item) => item.group === 'waiting').map((item) => item.id), ['newer', 'ready', 'gift']);
});

test('줄의 말: 경품과 받은 곳을 적고, 같은 이름이면 한 번만 적는다', () => {
  assert.equal(prizeWords(prize('ready')), '무선 이어폰 · 경품 추첨');
  assert.equal(prizeWords(prize('newer')), '텀블러 · 부스 완주');
  assert.equal(prizeWords(prize('company')), '업체 추첨');
  assert.equal(prizeWords(prize('left')), '에코백 · 직접 등록');
  assert.deepEqual([prize('company').who, prize('company').owner], ['가온테크', '가온테크'], '사람이 아니면 「님」을 붙이지 않는다');
  assert.equal(prize('ready').owner, '강수아님');
  assert.equal(prize('ghost').known, false);
});

test('룰렛 경품에는 어느 룰렛에서 나왔는지 적는다(룰렛을 여러 개 만든다, 2026-12-29)', () => {
  const from = (extra, source) => prizeFactsOf({}, { ...extra, participants: [], rewards: [{ id: 'r', participantId: 'p1', name: '우산', status: 'READY', source: { kind: 'roulette', ...source } }] }).prizes[0].from;
  const two = { rouletteConfig: { prizes: [] }, roulettes: [{ id: 'w1', name: '점심 룰렛' }] };
  assert.deepEqual([from(two, { rouletteId: 'w1' }), from(two, {}), from({ ...two, rouletteConfig: { name: '아침 룰렛' } }, {}), from(two, { rouletteId: '지운 룰렛' })], ['점심 룰렛', '룰렛', '아침 룰렛', '룰렛']);
});

test('찾기: 이름·소속·경품·추첨 이름을 띄어쓰기와 상관없이 찾는다', () => {
  const ids = (words) => findPrizes(facts.prizes, words).map((item) => item.id).sort();
  assert.deepEqual(ids('무선이어폰'), ['absent', 'ready']);
  assert.deepEqual(ids('새림'), ['absent', 'received']);
  assert.deepEqual(ids('부스 완주'), ['newer']);
  assert.equal(ids('  ').length, facts.prizes.length);
  assert.deepEqual(ids('없는 말'), []);
});

test('업체 경품: 그 업체에서 참가 확정된 사람만 고를 수 있고, 이름이 같으면 연락처로 가린다', () => {
  const people = pickable(facts, prize('company'));
  assert.deepEqual(people.map((one) => [one.id, one.tail]), [['p1', '5678'], ['p5', '1111']]);
});

test('처리 기록: 되돌린 이유와 자리에 없어 취소한 것까지 차례로 남는다', () => {
  const now = Date.parse(at(59));
  assert.deepEqual(prizeHistory(prize('received'), now).map((item) => `${item.title} ${item.note}`), ['경품을 등록했습니다 10:01', '수령 처리했습니다 10:09']);
  assert.deepEqual(prizeHistory(prize('absent'), now).map((item) => `${item.title} ${item.note}`), ['「경품 추첨」에 당첨됐습니다 10:02', '자리에 없어 당첨을 취소했습니다 10:30']);
  const undone = prizeFactsOf({}, { ...workspace, rewards: [{ ...workspace.rewards[1], history: [{ kind: 'unreceive', at: at(20), actor: 'account-7', reason: '잘못 눌렀어요', claim: { at: at(12), actor: 'account-7' } }] }] }).prizes[0];
  const words = prizeHistory(undone, now).map((item) => `${item.title} ${item.note}`);
  assert.deepEqual(words, ['「경품 추첨」에 당첨됐습니다 10:02', '수령 처리했습니다 10:12', '수령을 취소했습니다 10:20 · 잘못 눌렀어요']);
  assert.doesNotMatch(JSON.stringify(undone), /account-7/, '운영자 계정 번호는 화면에 싣지 않는다');
});

test('티켓 QR: 찍은 사람이 지금 받을 것, 업체가 당첨된 것, 이미 받은 것, 줄 수 없는 것을 가른다', () => {
  const withTickets = prizeFactsOf({ stage: 'live' }, { ...workspace, participants: [
    { ...workspace.participants[0], ticket: 'ET:e1:T-1' }, { ...workspace.participants[1], ticket: 'ET:e1:T-2' }, { ...workspace.participants[3], ticket: 'ET:e1:T-4' }, workspace.participants[4],
  ] });
  const ids = (items) => items.map((item) => item.id).sort();
  const mine = handoutOf(withTickets, '  ET:e1:T-1 ');
  assert.deepEqual([mine.owner.name, mine.owner.company, mine.owner.issue], ['강수아', '가온테크', '']);
  assert.deepEqual([ids(mine.ready), ids(mine.picks), ids(mine.received), ids(mine.held)], [['failed', 'newer', 'ready'], ['company'], [], ['gift']]);
  assert.deepEqual(ids(handoutOf(withTickets, 'https://example.test/event/e/ticket?ticket=ET%3Ae1%3AT-4').received), ['received'], 'a QR that carries the ticket address reads the same');
  const left = handoutOf(withTickets, 'ET:e1:T-2');
  assert.deepEqual([left.owner.issue !== '', ids(left.ready), ids(left.picks), ids(left.held)], [true, [], [], ['left']], 'someone who cancelled gets nothing, and the reason stays with the prize');
  assert.equal(handoutOf(withTickets, 'ET:e1:T-9'), null);
  assert.equal(handoutOf(withTickets, ''), null, 'a person without a ticket is not found by an empty code');
  assert.equal(ticketOf('ET:e1:T-1'), 'ET:e1:T-1');
  assert.deepEqual([strangeTicket('ET:e1:T-9', 'e1').title, strangeTicket('ET:e2:T-1', 'e1').title, strangeTicket('https://example.test', 'e1').title, strangeTicket('ET:BOOTH:e1:b1', 'e1').title],
    ['이제 쓰지 않는 티켓입니다', '다른 행사의 티켓입니다', '참가자 티켓이 아닙니다', '참가자 티켓이 아닙니다']);
});

test('티켓 QR 창: 찍는 것만으로는 아무것도 바뀌지 않고, 앞사람을 처리하기 전에는 다음 사람을 받지 않는다', () => {
  const home = readWeb(`${EVENT}/rewards/RewardsHome.tsx`);
  const steps = readWeb(`${EVENT}/rewards/TicketSteps.tsx`);
  const scanner = readWeb(`${EVENT}/rewards/use-ticket-scanner.ts`);
  assert.match(home, /variant="primary" icon=\{<TicketIcon \/>\}[^>]*data-reward-scan=""/, 'the one main button of the page');
  assert.match(home, /useTicketScanner\(canEdit && !at, /, 'an account that can only look hands nothing over, and another window is not disturbed');
  assert.match(home, /if \(holding\.current\) \{ setWarn\(/);
  assert.doesNotMatch(`${home}${scanner}`, /command: "reward\.fulfill"|useEventSteps/);
  assert.match(steps, /onPress: \(\) => void give\(\)/, 'only 「수령 처리」 sends');
  assert.match(steps, /prize\.state !== "hand" \|\| prize\.personId !== owner\.id/, 'the newest state is checked before each hand-over');
  assert.match(steps, /if \(lost === "reward\.fulfill"\) continue; return TAKEN;/, 'a lost answer is not told as a second hand-over');
  assert.match(scanner, /fieldScanAction\(code, field\.value, meta, true\)/, 'typing in the search box is not taken for a scan');
});

test('화면: 줄마다 할 일 하나와 ⋯, 실행은 모두 먼저 묻는다', () => {
  const home = readWeb(`${EVENT}/rewards/RewardsHome.tsx`);
  const steps = readWeb(`${EVENT}/rewards/RewardSteps.tsx`);
  assert.match(home, /items\.length > 1 \? <RowMenu/, '하나뿐이면 ⋯를 만들지 않는다');
  assert.doesNotMatch(home, /useRunCommand|reward\.cancel|reward\.unreceive|reward\.assign/, '목록에서 바로 실행하지 않는다');
  for (const command of ['reward.fulfill', 'reward.assign', 'reward.unreceive', 'reward.cancel']) assert.match(steps, new RegExp(`command: "${command.replace('.', '\\.')}"`));
  assert.match(steps, /danger: true, disabled: !reason/, '이유 없이 수령을 취소할 수 없다');
  assert.match(steps, /setAt\(\{ do: "receive", id: prize\.id \}\)/, '받을 사람을 정하면 바로 수령 처리로 이어진다');
});

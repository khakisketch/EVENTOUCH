'use strict';

// TV의 룰렛 장면(소유자 2026-12-30): 휴대폰과 같은 돌림판이 서버가 정한 칸에서, 서버가 정한 시각에 멈춘다.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EVENT, loadWebModule } = require('./helpers/web-module.cjs');

const { WHEEL_SPEED, wheelFree, wheelGlide, wheelRest } = loadWebModule('lib/wheel-turn.ts');
const { stageWheelNow, stageWheelOf, stageWheelWords, TOLD_MS } = loadWebModule('lib/stage-wheel.ts');
const { STAGE_NAME_SIZES, wheelNames } = loadWebModule('lib/wheel-names.ts');
const model = loadWebModule(`${EVENT}/live/look-model.ts`);

const near = (a, b, gap, words) => assert.ok(Math.abs(a - b) <= gap, `${words ?? ''} ${a} / ${b}`);

test('멈추는 자리: 그 칸의 가운데가 화살표 아래에 온다', () => {
  assert.deepEqual([wheelRest(0, 6), wheelRest(1, 6), wheelRest(5, 6), wheelRest(0, 1)], [0, 300, 60, 0]);
  for (let count = 1; count <= 20; count += 1) for (let index = 0; index < count; index += 1) {
    const rest = wheelRest(index, count);
    assert.ok(rest >= 0 && rest < 360);
    near((rest + index * (360 / count)) % 360 % 360, 0, 1e-9);
  }
});

test('누른 뒤 답을 기다리는 동안: 뒤로 가지 않고 곧 제 빠르기가 된다', () => {
  assert.equal(wheelFree(40, 0), 40);
  let before = 40;
  for (let ms = 16; ms <= 4000; ms += 16) { const now = wheelFree(40, ms); assert.ok(now > before); before = now; }
  near(wheelFree(0, 3001) - wheelFree(0, 3000), WHEEL_SPEED, 1e-9);
});

test('천천히 멈추기: 늦지도 이르지도 않게 정확히 그 칸에서, 빠르기가 튀지 않고 멈춘다', () => {
  for (const span of [1200, 3000, 4800, 5200]) for (const from of [0, 17.3, 181, 359.9]) for (let index = 0; index < 7; index += 1) {
    const rest = wheelRest(index, 7), path = wheelGlide(from, rest, span);
    assert.equal(path(0), from);
    near((((path(span) - rest) % 360) + 360 + 180) % 360, 180, 1e-6, '멈춘 자리');
    assert.equal(path(span + 5000), path(span), '그 뒤로는 움직이지 않는다');
    let before = from, step = Infinity;
    for (let ms = 16; ms <= span; ms += 16) {
      const now = path(ms);
      assert.ok(now >= before - 1e-9, '뒤로 가지 않는다');
      assert.ok(now - before <= step + 1e-6, '점점 느려진다');
      step = now - before;
      before = now;
    }
    if (span >= 4800) near((path(1) - from) / WHEEL_SPEED, 1, 0.55, '답이 온 순간의 빠르기');
  }
});

const prizes = [{ id: 'a', tier: 1, label: '커피 쿠폰' }, { id: 'b', tier: 2, label: '우산' }, { id: 'c', tier: 9, label: '다음 기회에', noReward: true }];

test('봉투의 룰렛: 경품이 없으면 옛 안내 장면이고, 마지막 결과는 멈출 시각과 함께 읽는다', () => {
  const at = '2026-12-30T05:00:00.000Z', landAt = '2026-12-30T05:00:05.200Z';
  const wheel = stageWheelOf({ name: '점심 룰렛', status: 'OPEN', open: true, prizes, last: { prizeId: 'b', at, landAt } });
  assert.deepEqual(wheel.last, { prizeId: 'b', landMs: Date.parse(landAt) });
  assert.deepEqual([wheel.name, wheel.open, wheel.prizes.length, wheel.prizes[2].noReward], ['점심 룰렛', true, 3, true]);
  assert.equal(stageWheelOf({ name: '점심 룰렛', status: 'OPEN', open: true, prizes }).last, null);
  assert.equal(stageWheelOf({ name: '점심 룰렛', status: 'OPEN', open: true, prizes, last: { prizeId: 'b', landAt: '없음' } }).last, null);
  for (const value of [null, undefined, [], 'x', { prizes: [] }]) assert.equal(stageWheelOf(value), null);
});

test('결과는 멈추는 순간부터 1분 동안 나온다. 움직임을 줄인 TV도 먼저 말하지 않는다', () => {
  const landMs = Date.parse('2026-12-30T05:00:05.200Z'), wheel = stageWheelOf({ name: '룰렛', status: 'OPEN', open: true, prizes, last: { prizeId: 'b', landAt: new Date(landMs).toISOString() } });
  for (const still of [false, true]) {
    const at = (ms) => { const { landing, told, rest } = stageWheelNow(wheel, landMs + ms, still); return [landing, told, rest]; };
    assert.deepEqual(at(-1), [true, false, still ? 0 : wheelRest(1, 3)], '도는 동안: 돌지 않는 TV는 답이 있는 칸을 가리키지 않는다');
    assert.deepEqual([at(0), at(TOLD_MS - 1), at(TOLD_MS)], [[false, true, wheelRest(1, 3)], [false, true, wheelRest(1, 3)], [false, false, wheelRest(1, 3)]]);
  }
  const none = stageWheelNow(stageWheelOf({ name: '룰렛', status: 'OPEN', open: true, prizes }), landMs, false);
  assert.deepEqual([none.at, none.landing, none.told, none.rest], [-1, false, false, 0], '아직 돌리지 않은 룰렛');
});

test('돌릴 수 없을 때 적는 말', () => {
  const now = Date.parse('2026-12-30T04:00:00.000Z'); // 서울 13:00
  const of = (more) => stageWheelWords(stageWheelOf({ name: '룰렛', status: 'OPEN', open: false, prizes, ...more }), now);
  assert.equal(of({ open: true }), '');
  assert.equal(of({ startsAt: '2026-12-30T05:00:00.000Z', endsAt: '2026-12-30T06:00:00.000Z' }), '14:00부터 돌릴 수 있습니다');
  assert.equal(of({ startsAt: '2026-12-31T00:30:00.000Z', endsAt: '2026-12-31T06:00:00.000Z' }), '12월 31일 09:30부터 돌릴 수 있습니다');
  assert.equal(of({ startsAt: '2026-12-30T01:00:00.000Z', endsAt: '2026-12-30T03:00:00.000Z' }), '룰렛이 끝났습니다');
  assert.equal(of({ status: 'CLOSED' }), '룰렛이 끝났습니다');
  assert.equal(of({ status: 'DRAFT' }), '준비하고 있습니다');
  assert.equal(of({}), '경품이 모두 나갔습니다');
});

test('TV의 칸 이름은 휴대폰보다 작은 글자까지 넣어 본다(돌림판이 훨씬 크다)', () => {
  const label = ['스타벅스 아메리카노', '문화상품권', '무선 이어폰', '텀블러', '다음 기회에', '우산', '노트', '펜'];
  assert.ok(wheelNames(label, STAGE_NAME_SIZES), '여덟 칸의 보통 이름은 들어간다');
  assert.equal(wheelNames(Array.from({ length: 20 }, (_, index) => `아주 길고 긴 경품 이름 ${index} 한정판 세트 구성`), STAGE_NAME_SIZES), null, '들어가지 않으면 번호와 목록이다');
});

test('콘솔 「화면 꾸미기」의 TV 미리보기도 그 룰렛의 칸을 그린다', () => {
  const stored = { revision: 1, default: model.EMPTY_LOOK, programs: {} };
  const shown = (options) => stageWheelOf(model.previewPayload({ eventName: '행사', eventDate: '2026-12-29', scene: { type: 'roulette', id: 'a', title: '점심 룰렛', options }, stored, scope: 'roulette:a', draft: model.EMPTY_LOOK }).workspace.stageWheel);
  assert.deepEqual(shown(['커피', '우산']).prizes.map((prize) => prize.label), ['커피', '우산']);
  assert.deepEqual([shown(['커피', '우산']).open, shown(['커피', '우산']).last], [true, null]);
});

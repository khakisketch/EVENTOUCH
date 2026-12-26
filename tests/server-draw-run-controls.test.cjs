'use strict';

// 「돌리기·멈추기」(DrawRunControls)가 기대는 서버 약속: 당첨자는 멈추기 순간 서버가 정하고(화면이 보낸 값은 쓰지 않는다),
// 같은 멈추기를 다시 보내도 당첨은 한 번이며, 같은 회차에 같은 사람이 두 번 당첨되지 않고, 권한 없는 사용자는 돌리기도 멈추기도 못 한다.
// 상태 변화는 실제 명령(돌리기=draw.spin.start, 멈추기=draw.program.run + expectedSpin)으로 일으킨다.

const { test: nodeTest, before, after } = require('node:test');
const assert = require('node:assert/strict');
const {
  startScreenHarness, createWorld, person,
} = require('./helpers/screen-harness.cjs');
const { databaseUrl } = require('./helpers/postgres-api-server.cjs');

const test = databaseUrl ? nodeTest : (name, fn) => nodeTest(name, { skip: 'set EVENTOUCH_TEST_DATABASE_URL to an isolated PostgreSQL test database' }, fn);
const names = ['홍길동', '김철', '이영희', '박민수'];
const people = () => names.map((name) => (id) => person(id, name));

let harness;
let world;

before(async () => {
  if (!databaseUrl) return;
  harness = await startScreenHarness({ heartbeatMs: 250, probeTimeoutMs: 600, listenDownTickMs: 150, initialRetryMs: 100, listenBackoff: { backoffMinMs: 50, backoffMaxMs: 200 } });
  world = createWorld(harness);
  await world.init();
});
after(async () => {
  if (harness) await harness.close();
});


const ready = (event, moduleId, programId) =>
  world.run('manager', event, 'display.set', { type: 'draw', moduleId, ready: true, programId });

async function spinning({ quota = 3, overlap = 'PROGRAM' } = {}) {
  const event = await world.event({ features: ['screen', 'draw'], people: people() });
  for (const who of event.participants) await world.scan(event, 'in1', who);
  const module = await world.run('manager', event, 'module.save', { type: 'draw', title: '무대 추첨' });
  assert.equal(module.status, 201, JSON.stringify(module.json));
  const moduleId = module.json.module.id;
  assert.equal((await world.run('manager', event, 'module.status', { id: moduleId, status: 'OPEN' })).status, 200);
  const saved = await world.run('manager', event, 'draw.program.save', {
    name: '경품 추첨', quota, moduleId, status: 'OPEN', published: true, eligibility: 'PERSON', overlap, requireLuckyNumber: false,
  });
  assert.ok(saved.status >= 200 && saved.status < 300, JSON.stringify(saved.json));
  const programId = saved.json.program.id;
  assert.equal((await ready(event, moduleId, programId)).status, 200);
  const started = await world.run('programs', event, 'draw.spin.start', { programId });
  assert.equal(started.status, 200, JSON.stringify(started.json));
  return { event, programId, expectedSpin: { programId, startedAt: started.json.spin.startedAt } };
}
const winnersOf = async (event, programId) =>
  (await world.workspace(event)).drawPrograms.find((item) => item.id === programId).winners.filter((winner) => !winner.cancelled);

test('멈추기: 당첨자는 서버가 정한다 — 화면이 보낸 당첨자 값은 쓰이지 않고, 한 번에 N명도 서로 다른 입장 참가자다', async () => {
  const { event, programId, expectedSpin } = await spinning({ quota: 3 });
  // 화면(클라이언트)이 멈춘 순간 보고 있던 이름을 payload에 실어도 서버는 그 값으로 정하지 않는다.
  const stop = await world.run('manager', event, 'draw.program.run', { id: programId, count: 2, showOnScreen: true, expectedSpin, winners: [{ name: '조작' }], winner: '조작' });
  assert.equal(stop.status, 200, JSON.stringify(stop.json));
  assert.equal(stop.json.winners.length, 2);
  const stored = await winnersOf(event, programId);
  assert.equal(stored.length, 2);
  const roster = new Set(names);
  for (const winner of stored) assert.ok(roster.has(winner.name), `${winner.name} is a real participant`);
  assert.notEqual(stored[0].name, stored[1].name, 'one stop never draws the same person twice');
  assert.ok(!stored.some((winner) => winner.name === '조작'));
  assert.deepEqual(stop.json.winners.map((winner) => winner.name).sort(), stored.map((winner) => winner.name).sort(), 'the receipt shows what the server stored');
});

test('멈추기를 같은 요청으로 다시 보내도 당첨은 한 번이다(영수증), 다른 요청이 같은 회전을 멈추면 거절된다', async () => {
  const { event, programId, expectedSpin } = await spinning({ quota: 3 });
  const id = `stop-${world.suffix}-retry`;
  const payload = { id: programId, count: 1, showOnScreen: true, expectedSpin };
  const first = await world.run('manager', event, 'draw.program.run', payload, { id });
  assert.equal(first.status, 200, JSON.stringify(first.json));
  const resent = await world.run('manager', event, 'draw.program.run', payload, { id });
  assert.equal(resent.status, 200);
  assert.deepEqual(resent.json, first.json, 'the lost response is answered from the receipt');
  const other = await world.run('manager', event, 'draw.program.run', payload, { id: `${id}-second` });
  assert.equal(other.status, 409);
  assert.equal(other.json.code, 'DRAW_SPIN_ENDED');
  assert.equal((await winnersOf(event, programId)).length, 1);
});

test('같은 회차에 같은 사람이 두 번 당첨되지 않는다: 남은 자리가 없으면 더 뽑지 못한다', async () => {
  const { event, programId, expectedSpin } = await spinning({ quota: 2 });
  assert.equal((await world.run('manager', event, 'draw.program.run', { id: programId, count: 2, showOnScreen: true, expectedSpin })).status, 200);
  const stored = await winnersOf(event, programId);
  assert.equal(stored.length, 2);
  assert.equal(new Set(stored.map((winner) => winner.name)).size, 2, 'two different people');
  const more = await world.run('manager', event, 'draw.program.run', { id: programId, count: 1 });
  assert.ok(more.status >= 400 && more.status < 500, JSON.stringify(more.json));
  assert.equal((await winnersOf(event, programId)).length, 2, 'nobody is added past the quota');
});

test('권한 없는 사용자는 돌리기도 멈추기도 못 한다 — 아무것도 남기지 않는다', async () => {
  const { event, programId, expectedSpin } = await spinning({ quota: 2 });
  const before = await world.workspace(event);
  for (const actor of ['staff', 'settings', 'other']) {
    const stop = await world.run(actor, event, 'draw.program.run', { id: programId, count: 1, showOnScreen: true, expectedSpin });
    assert.equal(stop.status, 403, `${actor} stop: ${JSON.stringify(stop.json)}`);
    const start = await world.run(actor, event, 'draw.spin.start', { programId });
    assert.equal(start.status, 403, `${actor} spin: ${JSON.stringify(start.json)}`);
  }
  const after = await world.workspace(event);
  assert.equal((await winnersOf(event, programId)).length, 0);
  assert.deepEqual(after.drawSpin, before.drawSpin, 'the spin is untouched');
  assert.equal(after.audit.length, before.audit.length, 'refusals write nothing');
});

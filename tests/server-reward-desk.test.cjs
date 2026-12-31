'use strict';

// 경품 지급(owner 2026-12-28): 두 자리에서 함께 눌러도 한 번만 건네고, 기능을 꺼 둔 옛 행사에서도 남은 경품을 정리할 수 있다.

const { test: nodeTest, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startScreenHarness, createWorld, person } = require('./helpers/screen-harness.cjs');
const { databaseUrl } = require('./helpers/postgres-api-server.cjs');

const test = databaseUrl ? nodeTest : (name, fn) => nodeTest(name, { skip: 'set EVENTOUCH_TEST_DATABASE_URL to an isolated PostgreSQL test database' }, fn);
const guest = (id) => person(id, '강수아');

let harness;
let world;
before(async () => {
  if (!databaseUrl) return;
  harness = await startScreenHarness({});
  world = createWorld(harness);
  await world.init();
});
after(async () => { if (harness) await harness.close(); });

const made = async (event, name) => {
  const created = await world.run('manager', event, 'reward.create', { participantId: event.participants[0].id, name, method: 'ONSITE' });
  assert.equal(created.status, 201, JSON.stringify(created.json));
  return created.json.reward.id;
};
const featuresOf = async (event) => (await harness.database.query('SELECT payload FROM events WHERE id = $1', [event.id])).rows[0].payload.features;
const turnOff = (event) => harness.database.query(`UPDATE events SET payload = jsonb_set(payload, '{features}', '[]'::jsonb) WHERE id = $1`, [event.id]);

test('수령 처리: 먼저 건넨 자리가 있으면 이미 받았다고, 취소한 경품이면 취소됐다고 알려 준다', async () => {
  const event = await world.event({ features: ['reward'], people: [guest] });
  const id = await made(event, '무선 이어폰');
  const both = await Promise.all([1, 2].map(() => world.run('manager', event, 'reward.fulfill', { id })));
  assert.deepEqual(both.map((answer) => answer.status).sort(), [200, 409]);
  const refused = both.find((answer) => answer.status === 409).json;
  assert.equal(refused.code, 'REWARD_ALREADY_RECEIVED');
  assert.match(refused.error, /이미 수령 완료/);
  const gone = await made(event, '텀블러');
  assert.equal((await world.run('manager', event, 'reward.cancel', { id: gone })).status, 200);
  assert.equal((await world.run('manager', event, 'reward.fulfill', { id: gone })).json.code, 'REWARD_CANCELLED');
});

test('경품 기능이 꺼진 행사: 취소는 기능을 켜지 않고 되고, 수령 취소는 기능을 켜서 지급 대기로 돌려놓는다', async () => {
  const event = await world.event({ features: ['reward'], people: [guest] });
  const left = await made(event, '에코백');
  const handed = await made(event, '노트');
  assert.equal((await world.run('manager', event, 'reward.fulfill', { id: handed })).status, 200);
  await turnOff(event);
  const cancelled = await world.run('manager', event, 'reward.cancel', { id: left });
  assert.equal(cancelled.status, 200, JSON.stringify(cancelled.json));
  assert.deepEqual(await featuresOf(event), [], '남은 것을 정리한다고 경품이 다시 켜지지는 않는다');
  const undone = await world.run('manager', event, 'reward.unreceive', { id: handed, reason: '잘못 눌렀어요' });
  assert.equal(undone.status, 200, JSON.stringify(undone.json));
  assert.equal(undone.json.reward.status, 'READY');
  assert.deepEqual(await featuresOf(event), ['reward'], '다시 건넬 수 있어야 하므로 경품을 켠다');
  assert.equal((await world.run('manager', event, 'reward.fulfill', { id: handed })).status, 200);
});

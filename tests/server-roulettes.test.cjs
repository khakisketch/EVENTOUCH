'use strict';

// 룰렛 여러 개(owner 2026-12-29: 「룰렛을 많이 만들어도 된다」, 규칙: server/roulette-wheels.js).
// 한 사람은 룰렛마다 한 번 돌리고, 경품 개수·닫기·띄우기·지우기는 그 룰렛에만 닿는다. 모든 상태 변화는 실제 명령으로 일으킨다.

const { test: nodeTest, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { testDatabaseUrl } = require('./helpers/postgres-test.cjs');
const { requestJson } = require('./helpers/postgres-api-server.cjs');
const { startScreenHarness, createWorld, getScreen, person } = require('./helpers/screen-harness.cjs');
const { wheelsOf, wheelOf, wheelResults, madeWheels } = require('../server/roulette-wheels');

const databaseUrl = testDatabaseUrl();
const test = databaseUrl ? nodeTest : (name, fn) => nodeTest(name, { skip: 'set EVENTOUCH_TEST_DATABASE_URL to an isolated PostgreSQL test database' }, fn);

let harness;
let world;
before(async () => {
  if (!databaseUrl) return;
  harness = await startScreenHarness();
  world = createWorld(harness);
  await world.init();
});
after(async () => { if (harness) await harness.close(); });

const ok = (response) => { assert.ok(response.status >= 200 && response.status < 300, `${response.status} ${JSON.stringify(response.json)}`); return response.json; };
const people = (count) => Array.from({ length: count }, (_, index) => (id) => person(id, `참가자${index + 1}`));
const run = (event, command, payload, options) => world.run('manager', event, command, payload, options);
const guest = (event, who, command, payload = {}, id = `cmd-${crypto.randomUUID()}`) => requestJson(harness.baseUrl, `/api/events/${event.id}/commands`, { method: 'POST', bearer: who.ticket, body: { commandId: id, command, payload } });
const phone = async (event, who) => ok(await requestJson(harness.baseUrl, `/api/public/events/${event.slug}${who ? '/ticket' : ''}`, who ? { bearer: who.ticket } : {})).workspace;
const gift = (id, label, quantity) => ({ id, label, quantity });
const make = async (event, name, prizes, extra = {}) => {
  const made = ok(await run(event, 'roulette.config.save-reviewed', { create: true, expectedVersion: 0, name, status: 'DRAFT', prizes, ...extra }));
  return { id: made.rouletteId, version: made.rouletteConfigVersion };
};
const change = (event, wheel, payload) => run(event, 'roulette.config.save-reviewed', { ...(wheel.id ? { id: wheel.id } : {}), expectedVersion: wheel.version, ...payload });

nodeTest('어느 룰렛인지: 예전 자리의 것은 빈 id, 더 만든 것은 자기 id', () => {
  const workspace = {
    rouletteConfig: { prizes: [{ id: 'p' }], status: 'OPEN' }, roulettes: [{ id: 'b', name: ' 오후 룰렛 ', prizes: [], status: 'DRAFT' }, null, { name: 'id 없음' }],
    rouletteResults: [{ participantId: '1', prizeId: 'p' }, { participantId: '1', prizeId: 'q', rouletteId: 'b' }, null],
  };
  assert.deepEqual(wheelsOf(workspace).map((wheel) => [wheel.id, wheel.name]), [['', ''], ['b', '오후 룰렛']]);
  assert.equal(wheelOf(workspace, undefined).config, workspace.rouletteConfig);
  assert.equal(wheelOf(workspace, 'b').config, workspace.roulettes[0]);
  assert.equal(wheelOf(workspace, '없음'), null);
  assert.deepEqual(wheelResults(workspace, '').map((item) => item.prizeId), ['p']);
  assert.deepEqual(wheelResults(workspace, 'b').map((item) => item.prizeId), ['q']);
  assert.equal(madeWheels({ rouletteConfig: { prizes: [], status: 'CLOSED' } }).length, 0, '새 행사의 빈 자리는 만든 룰렛이 아니다');
  assert.deepEqual(wheelsOf(null), []);
});

test('룰렛마다 한 번씩 돌리고, 경품과 결과는 룰렛끼리 섞이지 않는다', async () => {
  const event = await world.event({ people: people(3) });
  const [one, two] = event.participants;
  // 예전부터 있던 룰렛(id 없음)과 새로 만든 둘.
  ok(await run(event, 'roulette.config.save-reviewed', { expectedVersion: 0, status: 'OPEN', prizes: [gift('p1', '커피', 5)] }));
  const morning = await make(event, '오전 룰렛', [gift('p1', '텀블러', 1)]);
  const evening = await make(event, '저녁 룰렛', [gift('p1', '우산', 5)]);
  assert.notEqual(morning.id, evening.id);
  assert.equal((await phone(event)).roulettes.length, 0, '아직 열지 않은 룰렛은 이름도 나가지 않는다');
  assert.equal((await guest(event, one, 'roulette.spin', { rouletteId: morning.id })).status, 409, '열기 전에는 돌릴 수 없다');
  assert.equal((await guest(event, one, 'roulette.spin', { rouletteId: '없는-룰렛' })).status, 404);
  morning.version = ok(await change(event, morning, { status: 'OPEN' })).rouletteConfigVersion;
  ok(await change(event, evening, { status: 'OPEN' }));

  const id = `cmd-${crypto.randomUUID()}`;
  const first = ok(await guest(event, one, 'roulette.spin', { rouletteId: morning.id }, id)).roulette;
  assert.deepEqual([first.label, first.rouletteId], ['텀블러', morning.id]);
  assert.deepEqual(ok(await guest(event, one, 'roulette.spin', { rouletteId: morning.id }, id)).roulette, first, '같은 요청은 같은 결과');
  assert.deepEqual(ok(await guest(event, one, 'roulette.spin', { rouletteId: morning.id })).roulette, first, '같은 룰렛은 한 번뿐이다');
  assert.equal(ok(await guest(event, one, 'roulette.spin', { rouletteId: evening.id })).roulette.label, '우산', '다른 룰렛은 따로 돌린다');
  const old = ok(await guest(event, one, 'roulette.spin')).roulette;
  assert.equal(old.label, '커피');
  assert.equal(Object.hasOwn(old, 'rouletteId'), false, '예전 룰렛의 응답은 그대로다');
  assert.equal((await guest(event, two, 'roulette.spin', { rouletteId: morning.id })).status, 409, '그 룰렛의 경품이 다 나갔다');
  assert.equal(ok(await guest(event, two, 'roulette.spin', { rouletteId: evening.id })).roulette.label, '우산');

  const stored = await world.workspace(event);
  assert.equal(stored.rouletteResults.length, 4);
  const mine = stored.rewards.filter((reward) => reward.participantId === one.id);
  assert.deepEqual(mine.map((reward) => [reward.name, reward.source.rouletteId ?? '']).sort(), [['우산', evening.id], ['커피', ''], ['텀블러', morning.id]].sort());

  // 휴대폰: 룰렛마다 이름·경품·내 결과. 남의 결과·개수·가중치는 나가지 않는다.
  const seen = (await phone(event, two)).roulettes;
  assert.deepEqual(seen.map((wheel) => [wheel.name, wheel.status, wheel.ended, wheel.open, wheel.result?.label ?? null]), [['오전 룰렛', 'OPEN', true, false, null], ['저녁 룰렛', 'OPEN', false, true, '우산']]);
  assert.doesNotMatch(JSON.stringify(seen), /quantity|weight|participantId|remaining/u);
  assert.equal((await phone(event)).roulettes[1].result, null);
});

test('같은 룰렛을 동시에 돌려도 경품이 넘치지 않고, 만들기를 다시 보내도 하나다', async () => {
  const event = await world.event({ people: people(5) });
  const id = `cmd-${crypto.randomUUID()}`;
  const payload = { create: true, expectedVersion: 0, name: '한 개뿐인 룰렛', status: 'OPEN', prizes: [gift('p1', '노트북', 1), { id: 'miss', label: '다음 기회에', quantity: null, weight: 1, noReward: true }] };
  const made = ok(await run(event, 'roulette.config.save-reviewed', payload, { id }));
  const again = ok(await run(event, 'roulette.config.save-reviewed', payload, { id }));
  assert.equal(again.rouletteId, made.rouletteId);
  assert.equal((await run(event, 'roulette.config.save-reviewed', { ...payload, name: '다른 이름' }, { id })).status, 409, '같은 요청 번호로 다른 룰렛을 만들지 않는다');
  assert.equal((await world.workspace(event)).roulettes.length, 1);
  const spins = await Promise.all(event.participants.map((who) => guest(event, who, 'roulette.spin', { rouletteId: made.rouletteId })));
  spins.forEach(ok);
  const stored = await world.workspace(event);
  assert.equal(stored.rouletteResults.length, 5);
  assert.ok(stored.rouletteResults.filter((item) => item.prizeId === 'p1').length <= 1);
  assert.equal(stored.rewards.length, stored.rouletteResults.filter((item) => item.prizeId === 'p1').length, '꽝은 경품이 되지 않는다');
});

test('고치기와 닫기는 그 룰렛에만 닿는다: 버전, 경품 고정, TV와 휴대폰', async () => {
  const event = await world.event({ features: [], people: people(2) });
  const [one] = event.participants;
  const { screen, token } = await world.screen(event, '무대 TV', { kind: 'timetable' });
  const shown = async () => (await getScreen(harness, token)).json;
  const a = await make(event, '가 룰렛', [gift('p1', '커피', 3)]);
  const b = await make(event, '나 룰렛', [gift('p1', '과자', 3)]);
  assert.equal((await run(event, 'roulette.config.save-reviewed', { create: true, expectedVersion: 0, status: 'DRAFT', prizes: [gift('p1', '커피', 1)] })).status, 400, '이름이 있어야 한다');
  assert.equal((await run(event, 'roulette.config.save-reviewed', { create: true, id: a.id, expectedVersion: 0, name: '둘 다', prizes: [gift('p1', '커피', 1)] })).status, 400);
  assert.equal((await run(event, 'roulette.config.save-reviewed', { id: '없는-룰렛', expectedVersion: 0, status: 'OPEN' })).status, 404);
  const program = (wheel) => ({ targets: [screen.id], expected: { [screen.id]: wheel.at }, content: { kind: 'program', display: { type: 'roulette', rouletteId: wheel.id } } });
  assert.equal((await run(event, 'screen.content.set', program({ id: b.id, at: 1 }))).status, 409, '연 뒤에 띄운다');
  a.version = ok(await change(event, a, { status: 'OPEN' })).rouletteConfigVersion;
  b.version = ok(await change(event, b, { status: 'OPEN' })).rouletteConfigVersion;
  assert.deepEqual([a.version, b.version], [2, 2], '버전은 룰렛마다 따로 오른다');
  assert.equal((await change(event, { ...a, version: 1 }, { status: 'CLOSED' })).json.code, 'ROULETTE_CONFIG_CHANGED');

  // TV에는 띄운 룰렛의 이름이 나온다. 다른 룰렛을 닫아도 그대로고, 그 룰렛을 닫으면 내려간다.
  ok(await run(event, 'screen.content.set', program({ id: b.id, at: 1 })));
  assert.deepEqual((await shown()).board.workspace.display, { type: 'roulette', moduleId: null, noticeId: null, rouletteId: b.id, name: '나 룰렛' });
  ok(await run(event, 'display.set', { type: 'roulette', rouletteId: a.id }));
  ok(await run(event, 'attendee.spotlight.set', { kind: 'roulette', rouletteId: b.id }));
  assert.deepEqual((({ kind, rouletteId, title }) => ({ kind, rouletteId, title }))((await phone(event)).spotlight), { kind: 'roulette', rouletteId: b.id, title: '나 룰렛' });
  a.version = ok(await change(event, a, { status: 'CLOSED' })).rouletteConfigVersion;
  assert.equal((await world.workspace(event)).display.type, 'idle', '닫은 룰렛은 행사 대형 화면에서 내려간다');
  assert.equal((await shown()).board.workspace.display.rouletteId, b.id, '다른 룰렛을 띄운 TV는 그대로다');
  const stale = ok(await run(event, 'attendee.spotlight.set', { kind: 'none', ifKind: 'roulette', ifRouletteId: a.id }));
  assert.equal(stale.cleared, false, '다른 룰렛을 내리는 요청은 휴대폰에 띄운 것을 지우지 않는다');
  assert.equal(ok(await run(event, 'attendee.spotlight.set', { kind: 'none', ifKind: 'roulette', ifRouletteId: '' })).cleared, false, '빈 글자는 예전 자리의 룰렛이다');

  // 돌린 사람이 있으면 그 룰렛의 경품 이름만 굳는다. 이름은 언제나 바꿀 수 있다.
  ok(await guest(event, one, 'roulette.spin', { rouletteId: b.id }));
  assert.equal((await change(event, b, { prizes: [gift('p1', '빵', 3)] })).status, 409);
  b.version = ok(await change(event, b, { name: '나중 룰렛' })).rouletteConfigVersion;
  a.version = ok(await change(event, a, { prizes: [gift('p9', '새 경품', 2)] })).rouletteConfigVersion;
  b.version = ok(await change(event, b, { status: 'CLOSED' })).rouletteConfigVersion;
  assert.equal((await shown()).screen.kind, 'timetable');
  assert.equal((await phone(event)).spotlight, null, '닫은 룰렛은 휴대폰에서도 내려간다');
  assert.deepEqual((await phone(event)).roulettes.map((wheel) => [wheel.name, wheel.ended]), [['나중 룰렛', true]], '돌린 사람이 있는 룰렛만 끝난 것으로 남는다');
});

test('만들기만 한 첫 룰렛은 이름도 경품도 시간도 참가자에게 가지 않고, 열면 나간다', async () => {
  const event = await world.event({ features: [], people: people(1) });
  const [one] = event.participants;
  const made = ok(await run(event, 'roulette.config.save-reviewed', { expectedVersion: 0, name: '깜짝 룰렛', status: 'DRAFT', startsAt: '2026-12-20T09:00:00+09:00', prizes: [gift('p1', '비밀 경품', 3)] }));
  const first = { id: '', version: made.rouletteConfigVersion };
  const unseen = async (who) => { const workspace = await phone(event, who); assert.doesNotMatch(JSON.stringify(workspace), /깜짝|비밀 경품|2026-12-20T09/); return workspace.rouletteView; };
  const nothing = { ended: false, startsAt: null, endsAt: null, scheduleNeedsReview: false, open: false, prizes: [] };
  for (const who of [one, null]) assert.deepEqual(await unseen(who), { status: 'DRAFT', ...nothing });
  first.version = ok(await change(event, first, { status: 'CLOSED' })).rouletteConfigVersion;
  assert.deepEqual(await unseen(one), { status: 'CLOSED', ...nothing }, '열지 않고 닫음으로 저장한 것도 같다');

  const seen = async () => { const view = (await phone(event)).rouletteView; return [view.name, view.open, view.ended, view.prizes.map((prize) => prize.label)]; };
  first.version = ok(await change(event, first, { status: 'OPEN' })).rouletteConfigVersion;
  assert.deepEqual(await seen(), ['깜짝 룰렛', true, false, ['비밀 경품']]);
  ok(await guest(event, one, 'roulette.spin'));
  ok(await change(event, first, { status: 'CLOSED' }));
  assert.deepEqual(await seen(), ['깜짝 룰렛', false, true, ['비밀 경품']], '돌린 사람이 있으면 닫은 뒤에도 보인다');
});

test('지우기: 돌린 기록은 함께 지우고 경품 지급 기록은 남긴다. 띄운 곳에서도 내린다', async () => {
  const event = await world.event({ features: [], people: people(2) });
  const [one] = event.participants;
  ok(await run(event, 'roulette.config.save-reviewed', { expectedVersion: 0, status: 'OPEN', prizes: [gift('p1', '커피', 5)] }));
  const wheel = await make(event, '지울 룰렛', [gift('p1', '우산', 5)], { status: 'OPEN' });
  ok(await guest(event, one, 'roulette.spin'));
  ok(await guest(event, one, 'roulette.spin', { rouletteId: wheel.id }));
  ok(await run(event, 'display.set', { type: 'roulette', rouletteId: wheel.id }));
  ok(await run(event, 'attendee.spotlight.set', { kind: 'roulette', rouletteId: wheel.id }));

  assert.equal((await run(event, 'roulette.delete', { id: wheel.id, expectedVersion: 7 })).json.code, 'ROULETTE_CONFIG_CHANGED');
  assert.equal((await run(event, 'roulette.delete', { id: wheel.id })).status, 400);
  assert.equal((await world.run('settings', event, 'roulette.delete', { id: wheel.id, expectedVersion: wheel.version })).status, 403, '프로그램 권한이 있어야 한다');
  assert.ok((await guest(event, one, 'roulette.delete', { id: wheel.id, expectedVersion: wheel.version })).status >= 400, '참가자는 지울 수 없다');
  assert.equal((await world.workspace(event)).roulettes.length, 1);

  const removed = ok(await run(event, 'roulette.delete', { id: wheel.id, expectedVersion: wheel.version }));
  assert.deepEqual(removed.removed, { id: wheel.id, spins: 1 });
  let stored = await world.workspace(event);
  assert.deepEqual([stored.roulettes.length, stored.rouletteResults.length, stored.display.type, stored.attendeeSpotlight], [0, 1, 'idle', undefined]);
  assert.deepEqual(stored.rewards.map((reward) => reward.name).sort(), ['우산', '커피'], '받을 경품은 남는다');
  assert.match(stored.audit[0].detail, /^지울 룰렛 삭제 \(화면에서 내림·진행 종료\)$/u);
  assert.equal((await guest(event, one, 'roulette.spin', { rouletteId: wheel.id })).status, 404);

  // 예전 자리의 룰렛도 지울 수 있고, 그 뒤의 낡은 저장은 되살리지 못한다.
  ok(await run(event, 'roulette.delete', { expectedVersion: 1 }));
  stored = await world.workspace(event);
  assert.deepEqual([stored.rouletteConfig.prizes.length, stored.rouletteResults.length, stored.rouletteConfigVersion], [0, 0, 2]);
  assert.equal((await run(event, 'roulette.config.save-reviewed', { expectedVersion: 1, status: 'OPEN' })).status, 409);
  assert.equal((await run(event, 'roulette.delete', { expectedVersion: 2 })).status, 404, '빈 자리는 지울 것이 아니다');
});

test('한 행사에 20개까지 만든다', async () => {
  const event = await world.event({ people: people(1) });
  for (let index = 0; index < 20; index += 1) await make(event, `룰렛 ${index + 1}`, [gift('p1', '커피', 1)]);
  const over = await run(event, 'roulette.config.save-reviewed', { create: true, expectedVersion: 0, name: '하나 더', status: 'DRAFT', prizes: [gift('p1', '커피', 1)] });
  assert.equal(over.status, 409);
  assert.equal(over.json.code, 'ROULETTE_LIMIT');
  assert.equal((await world.workspace(event)).roulettes.length, 20);
});

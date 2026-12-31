'use strict';

// TV 화면(/display/[token]) 앞에서 누르기(소유자 2026-12-30): 경품 추첨은 돌리고 멈추고, 룰렛은 그 화면에서 돌린다.
// 규칙: server/screen-press.js, 명령: server/commands/screen-press.js. 모든 상태 변화는 실제 명령과 실제 누르기로 일으킨다.
// 되는 것만큼 되면 안 되는 것을 본다: 해제된 주소, 끝난 행사, 그 TV에 없는 추첨, 두 번 누르기, TV 둘이 함께 누르기,
// 운영자·참가자의 길로 부르기, 결과가 답·영수증으로 새는 것.

const { test: nodeTest, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { startScreenHarness, createWorld, getScreen, person, requestJson } = require('./helpers/screen-harness.cjs');
const { databaseUrl } = require('./helpers/postgres-api-server.cjs');
const { pressOf, publicPress } = require('../server/screen-press');
const { WHEEL_TURN_MS } = require('../server/roulette-wheels');
const { nextTier } = require('../server/prize-tiers');

const test = databaseUrl ? nodeTest : (name, fn) => nodeTest(name, { skip: 'set EVENTOUCH_TEST_DATABASE_URL to an isolated PostgreSQL test database' }, fn);
const NAMES = ['홍길동', '김철', '이영희', '박민수', '최다은'];

let harness;
let world;
before(async () => {
  if (!databaseUrl) return;
  harness = await startScreenHarness({ rateLimit: false });
  world = createWorld(harness);
  await world.init();
});
after(async () => { if (harness) await harness.close(); });

const ok = (response) => { assert.ok(response.status >= 200 && response.status < 300, `${response.status} ${JSON.stringify(response.json)}`); return response.json; };
const run = async (event, command, payload) => ok(await world.run('manager', event, command, payload));
const newId = () => `tvpress-${crypto.randomUUID()}`;
const send = (token, body) => requestJson(harness.baseUrl, `/api/public/screens/${token}/press`, { method: 'POST', body });
const shown = async (token) => ok(await getScreen(harness, token));
/** TV가 보고 있는 그대로 한 번 누른다. */
async function press(token, id = newId()) {
  const { press: offer } = await shown(token);
  assert.ok(offer && offer.do, `누를 것이 있어야 한다: ${JSON.stringify(offer)}`);
  return { offer, id, ...(await send(token, { commandId: id, seen: offer.seen })) };
}
const program = (json, programId) => json.drawPrograms.find((item) => item.id === programId);

/** 참가자가 모두 들어와 있고, 추첨 하나가 있는 행사. tv는 그 추첨을 기다리는 TV다. */
async function stage({ people = NAMES, enter = true, ...extra } = {}) {
  const event = await world.event({ features: ['screen', 'draw'], people: people.map((name) => (id) => person(id, name)) });
  if (enter) for (const who of event.participants) await world.scan(event, 'in1', who);
  const moduleId = (await run(event, 'module.save', { type: 'draw', title: '무대', ...(extra.requireEntry ? { entryMode: 'ENTRY' } : {}) })).module.id;
  await run(event, 'module.status', { id: moduleId, status: 'OPEN' });
  const programId = (await run(event, 'draw.program.save', {
    name: '경품 추첨', quota: 2, moduleId, status: 'OPEN', published: true, eligibility: 'PERSON', overlap: 'PROGRAM', requireLuckyNumber: false, ...extra,
  })).program.id;
  const ready = { type: 'draw', moduleId, ready: true, programId };
  return { event, moduleId, programId, ready, tv: await world.screen(event, '무대 TV', { kind: 'program', display: ready }) };
}

nodeTest('다음 등수와 남은 자리: 이름이 같은 등수는 앞의 것부터 채운다', () => {
  const tiers = [{ name: '1등', prize: '노트북', count: 1 }, { name: '2등', prize: '', count: 2 }, { name: '2등', prize: '', count: 1 }];
  assert.deepEqual(nextTier(tiers, []), { label: '1등 노트북', left: 1 });
  assert.deepEqual(nextTier(tiers, [{ tier: '1등 노트북' }, { tier: '2등' }]), { label: '2등', left: 1 });
  assert.deepEqual(nextTier(tiers, [{ tier: '1등 노트북' }, { tier: '2등' }, { tier: '2등' }]), { label: '2등', left: 1 });
  assert.equal(nextTier(tiers, [{ tier: '1등 노트북' }, { tier: '2등' }, { tier: '2등' }, { tier: '2등' }]), null);
  assert.equal(nextTier([], []), null);
});

nodeTest('누를 것이 없는 장면에는 아무것도 싣지 않고, target은 밖으로 나가지 않는다', () => {
  const features = ['screen', 'draw'];
  for (const content of [{ kind: 'welcome' }, { kind: 'rotation' }, { kind: 'quiz' }, { kind: 'program', display: { type: 'notice' } }, { kind: 'program', display: { type: 'roulette', rouletteId: '없음' } }]) {
    assert.equal(pressOf({ display: { type: 'idle' } }, features, content, 0), null, JSON.stringify(content));
  }
  assert.equal(publicPress(null), null);
  assert.deepEqual(publicPress({ do: 'spin', seen: 's', target: { programId: 'p' } }), { do: 'spin', seen: 's' });
  assert.deepEqual(publicPress({ do: '', why: 'DONE' }), { do: '', why: 'DONE' });
});

test('추첨: 누르면 돌고, 다시 누르면 멈추며 한 명이 뽑히고, 다 뽑으면 누를 것이 없다', async () => {
  const { event, programId, tv } = await stage();
  const waiting = await shown(tv.token);
  assert.deepEqual(waiting.press, { do: 'spin', seen: `spin:${programId}:0` });
  assert.equal(waiting.board.workspace.drawSpin, null);

  const started = await press(tv.token);
  assert.equal(started.status, 200);
  assert.deepEqual(started.json, { did: 'spin' });
  const turning = await shown(tv.token);
  assert.equal(turning.board.workspace.drawSpin.programId, programId, '그 TV의 추첨이 돈다');
  assert.equal(turning.press.do, 'stop');
  assert.equal(program(await world.workspace(event), programId).winners?.length ?? 0, 0, '돌리기는 아무도 뽑지 않는다');

  const stopped = await press(tv.token);
  assert.deepEqual(stopped.json, { did: 'stop' });
  const landed = await shown(tv.token);
  const result = landed.board.workspace.modules.find((item) => item.type === 'draw').drawHistory[0];
  assert.equal(result.id, stopped.id);
  assert.equal(result.spun, true, '돌던 화면이 같은 순간에 멈춘다');
  assert.equal(landed.board.workspace.display.drawId, stopped.id, '기다리던 TV가 새 결과로 바뀐다');
  assert.deepEqual(landed.press, { do: 'spin', seen: `spin:${programId}:1` }, '한 자리가 남아 이어서 돌릴 수 있다');
  let stored = await world.workspace(event);
  assert.equal(program(stored, programId).winners.length, 1);
  assert.equal(stored.rewards.length, 1, '콘솔에서 뽑은 것과 같은 경품 기록이 생긴다');
  assert.equal(stored.drawSpin, undefined);

  assert.equal((await press(tv.token)).json.did, 'spin');
  assert.equal((await press(tv.token)).json.did, 'stop');
  assert.deepEqual((await shown(tv.token)).press, { do: '', why: 'DONE' });
  stored = await world.workspace(event);
  assert.equal(new Set(program(stored, programId).winners.map((item) => item.id)).size, 2, '두 번 다른 사람이 뽑힌다');
  assert.equal(program(stored, programId).status, 'CLOSED');

  // 활동 기록: TV 이름과 한 일. 답과 영수증에는 당첨자가 없다.
  const mine = stored.audit.filter((item) => item.type === 'screen.press');
  assert.deepEqual(mine.map((item) => item.detail), ['경품 추첨 멈추고 뽑기', '경품 추첨 돌리기', '경품 추첨 멈추고 뽑기', '경품 추첨 돌리기']);
  assert.ok(mine.every((item) => item.screenName === '무대 TV' && item.actor === `screen:${tv.screen.id}` && item.guest === undefined));
  const receipts = await harness.database.query(`SELECT actor_id, org_id, result FROM command_receipts WHERE event_id = $1 AND result->>'command' = 'screen.press'`, [event.id]);
  assert.equal(receipts.rows.length, 4);
  for (const row of receipts.rows) {
    assert.equal(row.actor_id, null);
    assert.equal(row.result.screenId, tv.screen.id);
    assert.ok(row.org_id);
    assert.doesNotMatch(JSON.stringify(row.result), new RegExp(NAMES.join('|'), 'u'), '영수증에 당첨자 이름이 없다');
    assert.equal(JSON.stringify(row.result).includes(tv.token), false, '영수증에 주소가 없다');
  }
});

test('같은 누르기를 다시 보내면 저장된 답이고, 본 것이 달라졌으면 아무것도 하지 않는다', async () => {
  const { event, programId, tv } = await stage();
  const first = await press(tv.token);
  const before = await world.workspace(event);
  assert.deepEqual((await send(tv.token, { commandId: first.id, seen: first.offer.seen })).json, { did: 'spin' }, '답을 잃고 다시 보낸 요청');
  assert.deepEqual((await world.workspace(event)).drawSpin, before.drawSpin, '새로 돌지 않는다');
  assert.equal((await send(tv.token, { commandId: first.id, seen: `stop:${programId}:다른것` })).status, 409, '같은 번호로 다른 것을 누를 수 없다');

  const stale = await send(tv.token, { commandId: newId(), seen: first.offer.seen });
  assert.equal(stale.status, 409);
  assert.equal(stale.json.code, 'SCREEN_PRESS_STALE');
  const stop = await press(tv.token);
  assert.equal(stop.json.did, 'stop');
  // 멈추기의 답을 잃고 다시 보내도 한 명뿐이다.
  assert.deepEqual((await send(tv.token, { commandId: stop.id, seen: stop.offer.seen })).json, { did: 'stop' });
  assert.equal((await send(tv.token, { commandId: newId(), seen: stop.offer.seen })).json.code, 'SCREEN_PRESS_STALE');
  assert.equal(program(await world.workspace(event), programId).winners.length, 1);
});

test('TV 둘이 함께 멈춰도, 콘솔과 겹쳐도 회전 하나에 당첨은 한 번이다', async () => {
  const { event, programId, ready, tv } = await stage();
  const second = await world.screen(event, '옆 TV', { kind: 'program', display: ready });
  assert.equal((await press(tv.token)).json.did, 'spin');
  const offer = (await shown(second.token)).press;
  assert.equal(offer.do, 'stop', '다른 TV에서 시작한 회전도 이 TV에서 멈춘다');
  const spin = (await world.workspace(event)).drawSpin;
  const answers = await Promise.all([
    send(tv.token, { commandId: newId(), seen: offer.seen }),
    send(second.token, { commandId: newId(), seen: offer.seen }),
    world.run('manager', event, 'draw.program.run', { id: programId, count: 1, expectedSpin: { programId, startedAt: spin.startedAt } }),
  ]);
  assert.equal(answers.filter((answer) => answer.status === 200).length, 1, JSON.stringify(answers.map((answer) => answer.json)));
  assert.equal(answers.filter((answer) => answer.status === 409).length, 2);
  assert.equal(program(await world.workspace(event), programId).winners.length, 1);
});

test('추첨 둘을 TV 두 대에 띄웠을 때, 한쪽이 도는 동안 다른 쪽을 눌러도 돌던 추첨이 멈추지 않는다', async () => {
  const { event, programId, ready, tv } = await stage();
  const lunch = (await run(event, 'draw.program.save', {
    name: '점심 추첨', quota: 1, moduleId: ready.moduleId, status: 'OPEN', published: true, eligibility: 'PERSON', overlap: 'PROGRAM', requireLuckyNumber: false,
  })).program.id;
  const other = await world.screen(event, '옆 TV', { kind: 'program', display: { ...ready, programId: lunch } });
  assert.equal((await press(tv.token)).json.did, 'spin');
  const { drawSpin } = await world.workspace(event);
  const refused = await press(other.token);
  assert.deepEqual([refused.status, refused.json.code], [409, 'DRAW_SPIN_BUSY']);
  assert.deepEqual((await world.workspace(event)).drawSpin, drawSpin, '먼저 돌던 추첨은 그대로 돈다');
  assert.equal((await press(tv.token)).json.did, 'stop');
  // 끝나면 옆 TV도 돌고, 이번에는 이쪽이 기다린다.
  assert.equal((await press(other.token)).json.did, 'spin');
  assert.equal((await press(tv.token)).json.code, 'DRAW_SPIN_BUSY');
  assert.equal((await press(other.token)).json.did, 'stop');
  const stored = await world.workspace(event);
  assert.deepEqual([programId, lunch].map((id) => program(stored, id).winners.length), [1, 1]);
});

test('콘솔에서 시작한 회전을 TV에서 멈추고, 행사 대형 화면을 따라가는 TV에서도 된다', async () => {
  const { event, programId, ready } = await stage();
  const follow = await world.screen(event, '따라가는 TV', { kind: 'follow' });
  assert.equal((await shown(follow.token)).press, undefined, '대형 화면에 추첨이 없으면 누를 것이 없다');
  await run(event, 'display.set', ready);
  await run(event, 'draw.spin.start', { programId });
  const stopped = await press(follow.token);
  assert.equal(stopped.json.did, 'stop');
  assert.equal((await world.workspace(event)).display.drawId, stopped.id, '대형 화면이 이 결과로 바뀐다');
  assert.equal((await shown(follow.token)).press.do, 'spin');

  // 가린 화면에서는 아무 일도 없다.
  const seen = (await shown(follow.token)).press.seen;
  const { display } = await world.workspace(event);
  await run(event, 'display.set', { hidden: true, expectedDisplay: { type: display.type, moduleId: display.moduleId, noticeId: display.noticeId, drawId: display.drawId, at: display.at, hidden: false } });
  assert.equal((await shown(follow.token)).press, undefined);
  assert.equal((await send(follow.token, { commandId: newId(), seen })).json.code, 'SCREEN_PRESS_STALE');
});

test('그 TV에 나오지 않는 추첨은 돌릴 수 없고, 결과 하나를 고정한 TV도 돌지 않는다', async () => {
  const { event, programId, moduleId, tv } = await stage();
  const other = await world.screen(event, '입구 TV', { kind: 'welcome' });
  const seen = (await shown(tv.token)).press.seen;
  assert.equal((await shown(other.token)).press, undefined);
  const refused = await send(other.token, { commandId: newId(), seen });
  assert.equal(refused.status, 409);
  assert.equal(refused.json.code, 'SCREEN_PRESS_STALE');
  assert.equal((await world.workspace(event)).drawSpin, undefined);

  await press(tv.token);
  const drawn = await press(tv.token);
  const pinned = await world.screen(event, '결과 TV', { kind: 'program', display: { type: 'draw', moduleId, drawId: drawn.id } });
  assert.equal((await shown(pinned.token)).press, undefined);
  assert.equal((await send(pinned.token, { commandId: newId(), seen: `spin:${programId}:1` })).status, 409);
});

test('주소가 권한이다: 없는·해제한·지운 주소는 같은 404, 끝난 행사는 410, 준비 중인 행사는 누를 것이 없다', async () => {
  const { event, ready, tv } = await stage();
  const revoked = await world.screen(event, '해제할 TV', { kind: 'program', display: ready });
  const deleted = await world.screen(event, '지울 TV', { kind: 'program', display: ready });
  const { seen } = (await shown(tv.token)).press;
  await run(event, 'screen.revoke', { id: revoked.screen.id, expectedGeneration: 1 });
  await run(event, 'screen.delete', { ids: [deleted.screen.id], expected: { [deleted.screen.id]: 1 } });
  const bodies = new Set();
  for (const token of ['short', 'x'.repeat(43), revoked.token, deleted.token]) {
    const answer = await send(token, { commandId: newId(), seen });
    assert.equal(answer.status, 404, token);
    bodies.add(JSON.stringify(answer.json));
  }
  assert.deepEqual([...bodies].map((body) => JSON.parse(body).code), ['SCREEN_NOT_FOUND']);
  assert.equal((await world.workspace(event)).drawSpin, undefined);

  // 해제가 확인과 실행 사이에 끼어들어도 행사 행을 잠근 뒤 다시 본다.
  const { createDomainCommands } = require('../server/commands/domain');
  const { tokenHashOf } = require('../server/screen-projection');
  const commands = createDomainCommands(harness.database);
  const direct = (screenTokenHash, extra = {}) => commands.execute({ eventId: event.id, commandId: newId(), command: 'screen.press', payload: { seen }, screenTokenHash, ...extra });
  await assert.rejects(direct(tokenHashOf(revoked.token)), { status: 404, code: 'SCREEN_NOT_FOUND' });
  // 다른 행사의 주소로 이 행사를 돌릴 수 없다.
  const elsewhere = await stage({ enter: false });
  await assert.rejects(direct(tokenHashOf(elsewhere.tv.token)), { status: 404, code: 'SCREEN_NOT_FOUND' });
  // 스크린의 이름으로 다른 명령을 부를 수 없다.
  await assert.rejects(direct(tokenHashOf(tv.token), { command: 'draw.program.run' }), { status: 400 });

  await run(event, 'event.stage', { stage: 'ENDED' });
  const ended = await send(tv.token, { commandId: newId(), seen });
  assert.equal(ended.status, 410);
  assert.equal(ended.json.code, 'SCREEN_EVENT_CLOSED');
  await assert.rejects(direct(tokenHashOf(tv.token)), { status: 410, code: 'SCREEN_EVENT_CLOSED' });
});

test('운영자나 참가자의 길로는 이 명령을 부를 수 없고, 다른 쓰기 길도 없다', async () => {
  const { event, tv } = await stage();
  const { seen } = (await shown(tv.token)).press;
  const operator = await world.run('manager', event, 'screen.press', { seen });
  assert.equal(operator.status, 400, JSON.stringify(operator.json));
  const guest = await requestJson(harness.baseUrl, `/api/events/${event.id}/commands`, { method: 'POST', bearer: event.participants[0].ticket, body: { commandId: newId(), command: 'screen.press', payload: { seen } } });
  assert.ok(guest.status >= 400 && guest.status < 500, `${guest.status}`);
  for (const body of [{}, { commandId: newId() }, { commandId: newId(), seen: 7 }, { seen }, { commandId: 'x', seen }, []]) {
    assert.equal((await send(tv.token, body)).status, 400, JSON.stringify(body));
  }
  const raw = (body, type = 'application/json') => fetch(`${harness.baseUrl}/api/public/screens/${tv.token}/press`, { method: 'POST', headers: { 'content-type': type, connection: 'close' }, body });
  for (const [response, status] of [[await raw('{'), 400], [await raw(JSON.stringify({ commandId: newId(), seen }), 'text/plain'), 400], [await raw('seen=1', 'application/x-www-form-urlencoded'), 415], [await raw(JSON.stringify({ commandId: newId(), seen, more: 'x'.repeat(4000) })), 413]]) {
    assert.equal(response.status, status);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.deepEqual(Object.keys(await response.json()), ['error'], '답에 주소나 안쪽 말이 없다');
  }
  assert.equal((await world.workspace(event)).drawSpin, undefined);
});

test('이어 누르는 만큼만 받고, 기록에는 주소가 남지 않는다', async () => {
  const limited = await startScreenHarness({ rateLimit: true });
  try {
    const tight = createWorld(limited);
    await tight.init();
    const event = await tight.event({ desks: false });
    const { token } = await tight.screen(event, '입구');
    const answers = [];
    for (let index = 0; index < 8; index += 1) answers.push((await requestJson(limited.baseUrl, `/api/public/screens/${token}/press`, { method: 'POST', body: { commandId: newId(), seen: 'spin:x:0' } })).status);
    assert.ok(answers.includes(429), answers.join());
    assert.equal(answers[0], 409);
    assert.equal((await getScreen(limited, token)).status, 200, '누르기를 막아도 화면은 계속 나온다');
  } finally { await limited.close(); }
  const { requestRoute } = require('../server/request-observability.ts');
  assert.equal(requestRoute(`/api/public/screens/${'a'.repeat(43)}/press`), '/api/public/screens/:token/press');
});

test('돌릴 수 없는 때: 응모를 받는 중, 뽑을 사람이 모자람, 끝낸 추첨', async () => {
  const { event, programId, moduleId, tv } = await stage({ requireEntry: true });
  assert.deepEqual((await shown(tv.token)).press, { do: '', why: 'ENTRY' });
  await run(event, 'module.status', { id: moduleId, status: 'CLOSED' });
  const nobody = await press(tv.token);
  assert.equal(nobody.status, 409);
  assert.equal(nobody.json.code, 'DRAW_POOL_EMPTY');
  assert.equal((await world.workspace(event)).drawSpin, undefined, '멈출 수 없는 추첨은 돌리지 않는다');
  // 한 사람이 응모한 뒤 마감하면 그 사람만 뽑힌다.
  await run(event, 'module.status', { id: moduleId, status: 'OPEN' });
  assert.deepEqual((await shown(tv.token)).press, { do: '', why: 'ENTRY' });
  const [, who] = event.participants;
  ok(await requestJson(harness.baseUrl, `/api/events/${event.id}/commands`, { method: 'POST', bearer: who.ticket, body: { commandId: newId(), command: 'draw.enter', payload: { moduleId } } }));
  await run(event, 'module.status', { id: moduleId, status: 'CLOSED' });
  assert.equal((await press(tv.token)).json.did, 'spin');
  assert.equal((await press(tv.token)).json.did, 'stop');
  assert.deepEqual(program(await world.workspace(event), programId).winners.map((item) => item.id), [who.id]);
  await run(event, 'draw.program.save', { id: programId, name: '경품 추첨', quota: 2, moduleId, status: 'CLOSED', published: true, eligibility: 'PERSON', overlap: 'PROGRAM', requireLuckyNumber: false, requireEntry: true });
  const over = (await shown(tv.token)).press;
  assert.ok(!over || !over.do, JSON.stringify(over));
});

test('한꺼번에 뽑는 추첨은 그 등수를 모두 뽑고, 도는 사이 사람이 모자라게 되면 뽑지 않고 멈춘다', async () => {
  const tiers = [{ name: '1등', prize: '노트북', count: 1 }, { name: '2등', prize: '', count: 3 }];
  const { event, programId, tv } = await stage({ quota: 4, atOnce: true, prizeTiers: tiers });
  await press(tv.token); await press(tv.token);
  assert.deepEqual(program(await world.workspace(event), programId).winners.map((item) => item.tier), ['1등 노트북']);
  assert.equal((await press(tv.token)).json.did, 'spin');
  // 네 명이 남았다가 둘이 나간다: 2등 세 자리를 채울 수 없다.
  const won = program(await world.workspace(event), programId).winners[0].id;
  const left = event.participants.filter((who) => who.id !== won);
  for (const who of left.slice(0, 2)) await world.scan(event, 'out', who);
  const short = await press(tv.token);
  assert.deepEqual(short.json, { did: 'cancel' });
  let stored = await world.workspace(event);
  assert.equal(stored.drawSpin, undefined, '무대가 도는 채로 남지 않는다');
  assert.equal(program(stored, programId).winners.length, 1);
  assert.equal((await press(tv.token)).json.code, 'DRAW_POOL_EMPTY');
  for (const who of left.slice(0, 2)) await world.scan(event, 'in1', who);
  await press(tv.token);
  assert.equal((await press(tv.token)).json.did, 'stop');
  stored = await world.workspace(event);
  assert.deepEqual(program(stored, programId).winners.map((item) => item.tier), ['1등 노트북', '2등', '2등', '2등']);
});

test('한 글자씩 보이는 추첨은 멈춘 뒤 누를 때마다 한 칸씩 열린다', async () => {
  const { event, programId, tv } = await stage({ quota: 1, revealBy: 'name', revealCells: 3 });
  await press(tv.token);
  const stopped = await press(tv.token);
  for (const opened of [0, 1, 2]) {
    const view = await shown(tv.token);
    assert.deepEqual(view.press, { do: 'cell', seen: `cell:${stopped.id}:${opened}` });
    assert.equal(JSON.stringify(view.board.workspace.modules).includes(program(await world.workspace(event), programId).winners[0].name), false, '다 열리기 전에는 이름이 나가지 않는다');
    assert.deepEqual((await press(tv.token)).json, { did: 'cell' });
  }
  const done = await shown(tv.token);
  assert.deepEqual(done.press, { do: '', why: 'DONE' });
  assert.equal(done.board.workspace.modules.find((item) => item.type === 'draw').drawHistory[0].reveal.cells.includes(null), false);
});

test('한 글자씩 여는 사이 같은 추첨을 띄운 다른 TV는 돌리라고 하지 않고, 다 열리면 돌린다', async () => {
  const { event, programId, ready, tv } = await stage({ quota: 2, revealBy: 'name', revealCells: 3 });
  await press(tv.token);
  await press(tv.token);
  const other = await world.screen(event, '옆 TV', { kind: 'program', display: ready });
  assert.deepEqual((await shown(other.token)).press, { do: '', why: 'REVEAL' }, '눌러도 서버가 받지 않는 돌리기를 권하지 않는다');
  for (let cell = 0; cell < 3; cell += 1) assert.equal((await press(tv.token)).json.did, 'cell');
  assert.deepEqual((await shown(other.token)).press, { do: 'spin', seen: `spin:${programId}:1` });
  assert.equal((await press(other.token)).json.did, 'spin');
});

// ── 룰렛 ──

const gift = (id, label, quantity) => ({ id, label, quantity });
async function wheelStage(prizes, extra = {}) {
  const event = await world.event({ features: ['screen', 'draw'], people: ['가', '나', '다'].map((name) => (id) => person(id, name)) });
  const made = await run(event, 'roulette.config.save-reviewed', { create: true, expectedVersion: 0, name: '점심 룰렛', status: 'OPEN', prizes, ...extra });
  const tv = await world.screen(event, '로비 TV', { kind: 'program', display: { type: 'roulette', rouletteId: made.rouletteId } });
  return { event, wheel: { id: made.rouletteId, version: made.rouletteConfigVersion }, tv };
}
/** 원시 SQL: 돌림판이 도는 5초를 기다리지 않으려고 마지막 결과의 시각만 앞당긴다. */
async function settleWheel(event) {
  const stored = await world.workspace(event);
  stored.rouletteResults = stored.rouletteResults.map((item) => (item.stage ? { ...item, at: new Date(Date.parse(item.at) - WHEEL_TURN_MS - 1000).toISOString() } : item));
  await harness.database.query('UPDATE event_workspaces SET payload = $2::jsonb, revision = revision + 1 WHERE event_id = $1', [event.id, JSON.stringify(stored)]);
}
const phoneSpin = (event, who, rouletteId) => requestJson(harness.baseUrl, `/api/events/${event.id}/commands`, { method: 'POST', bearer: who.ticket, body: { commandId: newId(), command: 'roulette.spin', payload: { rouletteId } } });

test('룰렛: TV에서 돌리면 돌림판과 결과가 그 화면에 나오고, 휴대폰과 같은 수량에서 줄어든다', async () => {
  const { event, wheel, tv } = await wheelStage([gift('p1', '커피 쿠폰', 2)]);
  const first = await shown(tv.token);
  const { stageWheel } = first.board.workspace;
  assert.deepEqual([stageWheel.name, stageWheel.open, stageWheel.last], ['점심 룰렛', true, null]);
  assert.deepEqual(stageWheel.prizes.map((prize) => prize.label), ['커피 쿠폰']);
  assert.doesNotMatch(JSON.stringify(stageWheel), /quantity|weight|participantId|remaining|screenId/u);
  assert.deepEqual(first.press, { do: 'wheel', seen: `wheel:${wheel.id}:0` });

  const spun = await press(tv.token);
  assert.deepEqual(spun.json, { did: 'wheel' });
  const { last } = (await shown(tv.token)).board.workspace.stageWheel;
  assert.equal(last.prizeId, 'p1');
  assert.equal(Date.parse(last.landAt) - Date.parse(last.at), WHEEL_TURN_MS);
  let stored = await world.workspace(event);
  assert.deepEqual(Object.keys(stored.rouletteResults[0]).sort(), ['at', 'label', 'participantId', 'prizeId', 'rouletteId', 'screenId', 'stage', 'tier']);
  assert.equal(stored.rouletteResults[0].participantId, null, '누가 돌렸는지는 남지 않는다');
  assert.equal(stored.rouletteResults[0].screenId, tv.screen.id);
  assert.equal((stored.rewards || []).length, 0, '받을 사람이 없으므로 지급 기록을 만들지 않는다');
  assert.equal(stored.audit[0].detail, '점심 룰렛 돌리기 · 커피 쿠폰');
  assert.equal(stored.audit[0].screenName, '로비 TV');

  // 도는 동안에는 다시 돌지 않는다.
  const early = await press(tv.token);
  assert.equal(early.status, 409);
  assert.equal(early.json.code, 'SCREEN_PRESS_STALE');
  // 휴대폰은 그대로 한 사람에 한 번씩이고, 남은 한 개가 나가면 TV에서도 더 돌릴 수 없다.
  assert.equal(ok(await phoneSpin(event, event.participants[0], wheel.id)).roulette.label, '커피 쿠폰');
  await settleWheel(event);
  const gone = await shown(tv.token);
  assert.equal(gone.press, undefined);
  assert.deepEqual([gone.board.workspace.stageWheel.open, gone.board.workspace.stageWheel.ended], [false, true]);
  assert.equal((await phoneSpin(event, event.participants[1], wheel.id)).status, 409);
  stored = await world.workspace(event);
  assert.equal(stored.rouletteResults.length, 2);
});

test('룰렛: 멈춘 뒤 이어서 몇 번이고 돌리고, 같은 누르기는 한 번이며, TV 둘이 함께 눌러도 한 번이다', async () => {
  const { event, wheel, tv } = await wheelStage([gift('p1', '과자', 100), { id: 'miss', label: '다음 기회에', quantity: null, weight: 1, noReward: true }]);
  const beside = await world.screen(event, '옆 TV', { kind: 'program', display: { type: 'roulette', rouletteId: wheel.id } });
  const one = await press(tv.token);
  assert.deepEqual((await send(tv.token, { commandId: one.id, seen: one.offer.seen })).json, { did: 'wheel' });
  assert.equal((await world.workspace(event)).rouletteResults.length, 1);
  await settleWheel(event);
  const { seen } = (await shown(tv.token)).press;
  assert.equal(seen, `wheel:${wheel.id}:1`);
  const both = await Promise.all([tv, beside].map((item) => send(item.token, { commandId: newId(), seen })));
  assert.deepEqual(both.map((answer) => answer.status).sort(), [200, 409]);
  assert.equal((await world.workspace(event)).rouletteResults.length, 2);
  assert.deepEqual((await shown(tv.token)).board.workspace.stageWheel, (await shown(beside.token)).board.workspace.stageWheel, '두 TV가 같은 결과로 멈춘다');
  // 휴대폰의 참가자는 TV에서 나온 결과를 자기 것으로 보지 않는다.
  const phone = ok(await requestJson(harness.baseUrl, `/api/public/events/${event.slug}`)).workspace.roulettes[0];
  assert.equal(phone.result, null);
  ok(await phoneSpin(event, event.participants[0], wheel.id));
});

test('룰렛: 시간이 되기 전과 닫은 뒤에는 돌지 않고, 시작하는 순간을 TV에 알린다', async () => {
  const startsAt = new Date(Date.now() + 3600000).toISOString();
  const { event, wheel, tv } = await wheelStage([gift('p1', '과자', 5)], { startsAt });
  const before = await shown(tv.token);
  assert.equal(before.press, undefined);
  assert.equal(before.board.workspace.stageWheel.open, false);
  assert.equal(before.nextEdgeAt, Date.parse(before.board.workspace.stageWheel.startsAt));
  assert.equal((await send(tv.token, { commandId: newId(), seen: `wheel:${wheel.id}:0` })).status, 409);
  const opened = await run(event, 'roulette.config.save-reviewed', { id: wheel.id, expectedVersion: wheel.version, startsAt: null });
  assert.equal((await shown(tv.token)).press.do, 'wheel');
  const { seen } = (await shown(tv.token)).press;
  await run(event, 'roulette.config.save-reviewed', { id: wheel.id, expectedVersion: opened.rouletteConfigVersion, status: 'CLOSED' });
  assert.equal((await send(tv.token, { commandId: newId(), seen })).status, 409);
  assert.equal((await world.workspace(event)).rouletteResults?.length ?? 0, 0);
});

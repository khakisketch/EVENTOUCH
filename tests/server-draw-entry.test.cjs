'use strict';

// 2026-12-21 간단 추첨 응모 방식: 응모 접수 → 응모 마감 → 추첨.
// 공정성 불변식: 마감 뒤 응모 불가 · 한 사람 한 번 · 응모한 사람만 당첨 · 권한 없는 사용자 추첨 불가 · 재전송 멱등 · 이전 당첨자 제외 · 남의 응모 비노출.

const { test: nodeTest, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { startScreenHarness, createWorld, requestJson, person } = require('./helpers/screen-harness.cjs');
const { databaseUrl } = require('./helpers/postgres-api-server.cjs');
const { publicWorkspace } = require('../server/public-events');

const test = databaseUrl ? nodeTest : (name, fn) => nodeTest(name, { skip: 'set EVENTOUCH_TEST_DATABASE_URL to an isolated PostgreSQL test database' }, fn);

nodeTest('projection: only the own entry and the entry mode reach a phone', () => {
  const module = { id: 'd1', type: 'draw', title: '기념품', status: 'OPEN', published: true, entryMode: 'ENTRY' };
  const plain = { id: 'd2', type: 'draw', title: '현장 추첨', status: 'OPEN', published: true };
  const source = { modules: [module, plain], drawEntries: [{ id: 'e1', moduleId: 'd1', participantId: 'p1', at: 't' }, { id: 'e2', moduleId: 'd1', participantId: 'p2', at: 't' }] };
  const view = publicWorkspace(source, { features: ['draw'] }, { id: 'p1' });
  assert.equal(view.modules.find((row) => row.id === 'd1').entryMode, 'ENTRY');
  assert.equal(view.modules.find((row) => row.id === 'd2').entryMode, undefined);
  assert.deepEqual(view.enteredModuleIds, ['d1']);
  assert.equal(JSON.stringify(view).includes('p2'), false, 'another attendee entry never projects');
  assert.deepEqual(publicWorkspace(source, { features: ['draw'] }).enteredModuleIds, []);
});

let harness;
let world;
before(async () => {
  if (!databaseUrl) return;
  harness = await startScreenHarness({});
  world = createWorld(harness);
  await world.init();
});
after(async () => { if (harness) await harness.close(); });

test('응모 추첨: 접수·마감·추첨 규칙과 음성 사례', async () => {
  const guest = (id) => person(id, '응모자');
  const pending = (id) => person(id, '대기자', { status: 'PENDING' });
  const event = await world.event({ features: ['screen', 'draw', 'poll'], people: [guest, guest, guest, pending] });
  const save = (payload, who = 'manager') => world.run(who, event, 'module.save', { type: 'draw', title: '포럼 기념품 추첨', ...payload });
  assert.equal((await save({ entryMode: 'ENTRY' }, 'staff')).status, 403);
  assert.equal((await save({ entryMode: 'BOGUS' })).status, 400);
  const plain = await save({});
  assert.equal(plain.status, 201);
  assert.equal(plain.json.module.entryMode, undefined, 'default stays the present-attendee draw');
  const created = await save({ entryMode: 'ENTRY' });
  assert.equal(created.status, 201, JSON.stringify(created.json));
  assert.equal(created.json.module.entryMode, 'ENTRY');
  const moduleId = created.json.module.id;
  assert.equal((await world.run('manager', event, 'module.save', { type: 'poll', title: 'x', options: ['a', 'b'], entryMode: 'ENTRY' })).status, 400, 'poll has no entry mode');

  const enter = (who, id = moduleId) => requestJson(harness.baseUrl, `/api/events/${event.id}/commands`, {
    method: 'POST', bearer: event.participants[who].ticket, body: { commandId: `ent-${who}-${crypto.randomUUID()}`, command: 'draw.enter', payload: { moduleId: id } },
  });
  assert.equal((await enter(0)).status, 409, 'DRAFT takes no entries');
  assert.equal((await world.run('manager', event, 'module.status', { id: moduleId, status: 'OPEN' })).status, 200);
  await world.run('manager', event, 'module.status', { id: plain.json.module.id, status: 'OPEN' });
  assert.equal((await enter(0, plain.json.module.id)).status, 400, 'a non-entry draw takes no entries');
  assert.ok((await enter(3)).status >= 400, 'unapproved attendee');
  const first = await enter(0);
  assert.equal(first.status, 201, JSON.stringify(first.json));
  assert.equal((await enter(0)).status, 409, 'one entry per person');
  assert.equal((await enter(1)).status, 201);
  assert.equal((await world.workspace(event)).drawEntries.length, 2);

  // 다른 참가자의 응모는 보이지 않는다.
  const view = (await requestJson(harness.baseUrl, `/api/public/events/${event.slug}`, { bearer: event.participants[0].ticket })).json.workspace;
  assert.equal(JSON.stringify(view).includes(event.participants[1].id), false);

  assert.equal((await world.run('manager', event, 'module.save', { type: 'draw', id: moduleId, title: '포럼 기념품 추첨' })).status, 409, 'entries lock the mode');

  // 마감 전 추첨 불가, 권한 없는 사용자 불가
  assert.equal((await world.run('manager', event, 'draw.run', { id: moduleId, count: 1 })).status, 409, 'entries still open');
  await world.run('manager', event, 'module.status', { id: moduleId, status: 'CLOSED' });
  assert.equal((await enter(2)).status, 409, 'no entry after close');
  assert.equal((await world.run('staff', event, 'draw.run', { id: moduleId, count: 1 })).status, 403);
  assert.equal((await world.run('manager', event, 'draw.run', { id: moduleId, count: 3 })).status, 409, 'only two entered');

  const id = 'draw-fixed-1';
  const run = await world.run('manager', event, 'draw.run', { id: moduleId, count: 1 }, { id });
  assert.equal(run.status, 200, JSON.stringify(run.json));
  assert.equal(run.json.poolCount, 2);
  const winner = run.json.winners[0].id;
  assert.ok([event.participants[0].id, event.participants[1].id].includes(winner), 'only an entrant can win');
  const replay = await world.run('manager', event, 'draw.run', { id: moduleId, count: 1 }, { id });
  assert.deepEqual(replay.json.winners, run.json.winners, 'same command id replays the same result');
  assert.equal((await world.workspace(event)).modules.find((row) => row.id === moduleId).drawHistory.length, 1, 'a replay never draws twice');

  // 다시 추첨하면 이전 당첨자는 제외되고, 남은 응모자만 뽑힌다.
  const again = await world.run('manager', event, 'draw.run', { id: moduleId, count: 1 });
  assert.equal(again.status, 200);
  assert.notEqual(again.json.winners[0].id, winner);
  assert.equal((await world.run('manager', event, 'draw.run', { id: moduleId, count: 1 })).status, 409, 'nobody left');
  assert.equal((await world.run('manager', event, 'module.status', { id: moduleId, status: 'OPEN' })).status, 409, 'cannot reopen entries after drawing');
  assert.equal((await enter(2)).status, 409);
});

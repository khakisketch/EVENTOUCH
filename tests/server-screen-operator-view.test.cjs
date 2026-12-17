'use strict';

// 운영자 화면 보기(GET /api/events/:id/screens/:screenId/view): 독립 스크린이 받는 봉투를 토큰 없이 읽는다.
// 권한은 목록 읽기와 같고, 해제·삭제된 스크린은 404이며, 응답에 토큰·해시가 없다.

const { test: nodeTest, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startScreenHarness, createWorld, getScreen, requestJson } = require('./helpers/screen-harness.cjs');
const { databaseUrl } = require('./helpers/postgres-api-server.cjs');
const { tokenHashOf } = require('../server/screen-projection');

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

const view = (event, screenId, actor) => requestJson(harness.baseUrl, `/api/events/${event.id}/screens/${screenId}/view`, actor ? { cookie: world.cookies[actor] } : {});

test('an operator reads the same envelope the screen receives, without any token or hash', async () => {
  const event = await world.event({ name: '운영자 보기 행사' });
  const { token, screen } = await world.screen(event, '입구 A');
  const seen = await view(event, screen.id, 'manager');
  assert.equal(seen.status, 200);
  const live = await getScreen(harness, token);
  assert.equal(seen.json.h, live.json.h);
  assert.deepEqual(seen.json.screen, live.json.screen);
  assert.deepEqual(seen.json.welcome, live.json.welcome);
  const text = JSON.stringify(seen.json);
  assert.equal(text.includes(token), false);
  assert.equal(text.includes(tokenHashOf(token)), false);
  assert.equal(/token/i.test(text), false);
});

test('only operators read it: anonymous 401, staff and unrelated managers denied', async () => {
  const event = await world.event({});
  const { screen } = await world.screen(event, '권한 확인');
  assert.equal((await view(event, screen.id)).status, 401);
  assert.equal((await view(event, screen.id, 'staff')).status >= 403, true);
  assert.equal((await view(event, screen.id, 'other')).status, 403);
  assert.equal((await view(event, screen.id, 'owner')).status, 200);
});

test('revoked, deleted and unknown screens answer 404', async () => {
  const event = await world.event({});
  const revoked = await world.screen(event, '해제됨');
  const deleted = await world.screen(event, '삭제됨');
  assert.equal((await world.run('manager', event, 'screen.revoke', { id: revoked.screen.id, expectedGeneration: 1 })).status, 200);
  assert.equal((await world.run('manager', event, 'screen.delete', { ids: [deleted.screen.id], expected: { [deleted.screen.id]: 1 } })).status, 200);
  assert.equal((await view(event, revoked.screen.id, 'manager')).status, 404);
  assert.equal((await view(event, deleted.screen.id, 'manager')).status, 404);
  assert.equal((await view(event, 'screen-nope', 'manager')).status, 404);
});

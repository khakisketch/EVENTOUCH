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

test('받은 판을 함께 보내면 행사가 그대로일 때 「그대로」라고만 답하고, 바뀌면 새 화면을 준다', async () => {
  const event = await world.event({ name: '그대로 행사' });
  const { screen } = await world.screen(event, '입구 A');
  const read = (query, actor = 'manager') => requestJson(harness.baseUrl, `/api/events/${event.id}/screens/${screen.id}/view${query}`, actor ? { cookie: world.cookies[actor] } : {});
  const first = await read('');
  assert.deepEqual((await read(`?ifVersion=${first.json.v}`)).json, { unchanged: true, v: first.json.v });
  for (const odd of ['?ifVersion=', '?ifVersion=0.0', '?ifVersion=%27%3B--', `?ifVersion=${first.json.v}0`]) assert.equal((await read(odd)).json.h, first.json.h, odd);
  assert.equal((await read(`?ifVersion=${first.json.v}`, 'other')).status, 403, '짧은 답도 같은 사람만 받는다');
  assert.equal((await read(`?ifVersion=${first.json.v}`, '')).status, 401);
  assert.equal((await world.run('manager', event, 'screen.content.set', { targets: [screen.id], expected: { [screen.id]: screen.revision }, content: { kind: 'attendance' } })).status, 200);
  const next = await read(`?ifVersion=${first.json.v}`);
  assert.equal(next.json.screen.kind, 'attendance');
  assert.notEqual(next.json.v, first.json.v);
  assert.equal((await world.run('manager', event, 'screen.delete', { ids: [screen.id], expected: { [screen.id]: screen.revision + 1 } })).status, 200);
  assert.equal((await read(`?ifVersion=${next.json.v}`)).status, 404, '지운 TV는 판이 바뀌어 바로 알 수 있다');
});

test('TV 목록은 행사 이름과, 화면에 띄운 것의 이름만 함께 준다', async () => {
  const event = await world.event({ name: '이름 행사' });
  const { screen } = await world.screen(event, '로비 TV');
  const list = async () => (await requestJson(harness.baseUrl, `/api/events/${event.id}/screens`, { cookie: world.cookies.manager })).json;
  const empty = await list();
  assert.equal(empty.event.name, '이름 행사');
  assert.equal(empty.event.slug, event.slug);
  assert.deepEqual(empty.names.notices, []);
  const save = (title) => world.run('manager', event, 'notice.save', { title, body: '본문은 싣지 않는다', pinned: false, color: '', textColor: '', published: true });
  const shown = (await save('점심 식사 안내')).json.notice.id;
  await save('띄우지 않은 공지');
  assert.equal((await world.run('manager', event, 'screen.content.set', { targets: [screen.id], expected: { [screen.id]: screen.revision }, content: { kind: 'program', display: { type: 'notice', noticeId: shown } } })).status, 200);
  const view = await list();
  assert.deepEqual(view.names.notices, [{ id: shown, title: '점심 식사 안내' }]);
  assert.equal(JSON.stringify(view).includes('띄우지 않은 공지'), false);
  assert.equal(JSON.stringify(view).includes('본문은'), false);
  // 진행 중인 퀴즈는 그 묶음의 이름으로 부른다. 문제나 정답은 싣지 않는다.
  assert.deepEqual([empty.names.quizSets, empty.names.quizLive], [[], { active: false, setId: '' }]);
  const made = await world.run('manager', event, 'quiz.bulk.save', { setTitle: '창립 기념 퀴즈', questions: [{ title: '창립한 해는?', quizKind: 'choice', options: ['2001', '2002'], answer: '2001' }] });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  const [set] = (await world.workspace(event)).quizSets;
  assert.deepEqual((await list()).names.quizSets, [], '진행하지 않는 퀴즈는 싣지 않는다');
  assert.equal((await world.run('manager', event, 'quiz.live.start', { setId: set.id, expectedRevision: 0 })).status, 200);
  const live = await list();
  assert.deepEqual([live.names.quizSets, live.names.quizLive], [[{ id: set.id, title: '창립 기념 퀴즈' }], { active: true, setId: set.id }]);
  assert.equal(JSON.stringify(live).includes('창립한 해는'), false);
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

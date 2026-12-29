'use strict';

// 사진·게시글(owner 2026-12-28): 콘솔의 「사진 받기」·「게시글 받기」를 끄면 서버도 새로 올리는 것을 받지 않는다.
// 승인과 숨기기는 화면에서 본 상태를 함께 보내 다른 운영자의 결정을 뒤집지 않는다.

const { test: nodeTest, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { startScreenHarness, createWorld, requestJson, person } = require('./helpers/screen-harness.cjs');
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

const send = (event, command, payload) => requestJson(harness.baseUrl, `/api/events/${event.id}/commands`, {
  method: 'POST', bearer: event.participants[0].ticket, body: { commandId: `cmd-${crypto.randomUUID()}`, command, payload },
});
const publicView = async (event) => (await requestJson(harness.baseUrl, `/api/public/events/${event.slug}`)).json;
const waiting = (id, name = '강수아') => ({ id, participantId: `person-${id}`, name, status: 'PENDING', at: new Date().toISOString() });

test('게시글 받기: 만들기만 하고 열지 않았거나 닫으면 거절하고, 열려 있을 때만 받는다', async () => {
  const event = await world.event({ features: [], people: [guest] });
  const made = await world.run('programs', event, 'module.save', { type: 'board', title: '참가자 한마디' });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  const id = made.json.module.id;
  const closed = async (label) => {
    const refused = await send(event, 'post.submit', { body: '안녕하세요' });
    assert.equal(refused.status, 409, label);
    assert.equal(refused.json.code, 'BOARD_CLOSED', label);
    assert.match(refused.json.error, /지금은 게시글을 받지 않습니다/);
  };
  await closed('아직 열지 않음');
  assert.equal((await world.run('programs', event, 'module.status', { id, status: 'OPEN' })).status, 200);
  const first = await send(event, 'post.submit', { body: '재미있어요' });
  assert.equal(first.status, 201, JSON.stringify(first.json));
  assert.equal(first.json.post.status, 'PENDING');
  assert.equal((await world.run('programs', event, 'module.status', { id, status: 'CLOSED' })).status, 200);
  await closed('그만 받음');
  assert.equal((await world.workspace(event)).posts.length, 1, '거절한 글은 남지 않는다');
  // 둘 중 하나라도 열려 있으면 받는다.
  const second = (await world.run('programs', event, 'module.save', { type: 'board', title: '응원 한마디' })).json.module.id;
  assert.equal((await world.run('programs', event, 'module.status', { id: second, status: 'OPEN' })).status, 200);
  assert.equal((await send(event, 'post.submit', { body: '또 왔어요' })).status, 201);
});

test('사진 받기: 닫혀 있으면 사진 파일을 보기 전에 거절한다', async () => {
  const event = await world.event({ features: ['photo'], people: [guest] });
  const id = (await world.run('programs', event, 'module.save', { type: 'photo', title: '행사 사진' })).json.module.id;
  const refused = await send(event, 'photo.submit', { image: { fileId: 'none' }, caption: '입구' });
  assert.equal(refused.status, 409);
  assert.equal(refused.json.code, 'PHOTO_CLOSED');
  assert.equal((await world.run('programs', event, 'module.status', { id, status: 'OPEN' })).status, 200);
  const open = await send(event, 'photo.submit', { image: { fileId: 'none' }, caption: '입구' });
  assert.notEqual(open.json.code, 'PHOTO_CLOSED', '열려 있으면 파일 확인으로 넘어간다');
});

test('닫아 둔 「사진 받기」를 지워도 다시 받지 않고, 새로 만들어 열면 받는다', async () => {
  const event = await world.event({ features: ['photo'], people: [guest] });
  const answer = async () => (await send(event, 'photo.submit', { image: { fileId: 'none' }, caption: '입구' })).json.code;
  assert.notEqual(await answer(), 'PHOTO_CLOSED', '만든 적 없는 예전 행사는 지금처럼 받는다');
  const make = async () => (await world.run('programs', event, 'module.save', { type: 'photo', title: '행사 사진' })).json.module.id;
  const first = await make();
  assert.equal(await answer(), 'PHOTO_CLOSED');
  assert.equal((await world.run('programs', event, 'module.remove', { id: first })).status, 200);
  assert.equal(await answer(), 'PHOTO_CLOSED', '지운 뒤에도 닫힌 그대로다');
  const second = await make();
  assert.equal((await world.run('programs', event, 'module.status', { id: second, status: 'OPEN' })).status, 200);
  assert.notEqual(await answer(), 'PHOTO_CLOSED');
});

test('승인·숨기기: 본 상태와 다르면 바꾸지 않고, 상태를 안 보내면 예전처럼 바꾼다', async () => {
  const event = await world.event({ features: ['board', 'photo'], people: [guest], extraWorkspace: { posts: [waiting('post-1')], photos: [waiting('photo-1')] } });
  for (const [command, id, kind] of [['post.moderate', 'post-1', 'posts'], ['photo.moderate', 'photo-1', 'photos']]) {
    const now = async () => (await world.workspace(event))[kind][0].status;
    assert.equal((await world.run('programs', event, command, { id, status: 'HIDDEN', expectedStatus: 'PENDING' })).status, 200);
    const late = await world.run('manager', event, command, { id, status: 'APPROVED', expectedStatus: 'PENDING' });
    assert.equal(late.status, 409);
    assert.equal(late.json.code, 'MODERATION_CHANGED');
    assert.equal(await now(), 'HIDDEN', '먼저 숨긴 것을 뒤집지 않는다');
    assert.equal((await world.run('manager', event, command, { id, status: 'APPROVED', expectedStatus: 'HIDDEN' })).status, 200);
    assert.equal((await world.run('manager', event, command, { id, status: 'HIDDEN' })).status, 200);
    assert.equal(await now(), 'HIDDEN');
    assert.equal((await world.run('settings', event, command, { id, status: 'APPROVED' })).status, 403, '프로그램 권한이 있어야 한다');
  }
});

test('기능을 꺼 둔 예전 행사: 숨기기는 그대로 되고, 승인하면 기능이 켜져 참가자에게 보인다', async () => {
  const event = await world.event({ features: ['screen'], people: [guest], extraWorkspace: { posts: [{ ...waiting('post-2'), body: '반가워요' }, { ...waiting('post-3'), body: '숨길 글' }] } });
  assert.equal((await world.run('programs', event, 'post.moderate', { id: 'post-3', status: 'HIDDEN' })).status, 200);
  assert.deepEqual((await publicView(event)).event.features.includes('board'), false);
  assert.equal((await world.run('programs', event, 'post.moderate', { id: 'post-2', status: 'APPROVED' })).status, 200);
  const view = await publicView(event);
  assert.equal(view.event.features.includes('board'), true);
  assert.deepEqual(view.workspace.posts.map((post) => post.id), ['post-2']);
});

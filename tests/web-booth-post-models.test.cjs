'use strict';

// 부스·부스 지도·완주 경품과 참가자 사진·게시글의 순수 모델.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadWebModule, EVENT } = require('./helpers/web-module.cjs');
const booths = loadWebModule(`${EVENT}/booths/booth-model.ts`);
const posts = loadWebModule(`${EVENT}/posts/post-model.ts`);
const plain = (value) => JSON.parse(JSON.stringify(value));

const NOW = Date.parse('2026-12-29T12:00:00+09:00');
const booth = (over = {}) => ({ id: 'b1', name: '체험존', zone: 'A1', status: 'OPEN', capacity: 0, limit: 1, used: 0, ticketKind: 'NONE', ticketQty: 1, startsAt: '', endsAt: '', mode: 'SELF', ...over });
const facts = (workspace = {}, event = {}) => booths.boothFactsOf({ stage: 'LIVE', date: '2026-12-29', start: '09:00', end: '18:00', features: ['stamp', 'reward'], ...event }, { booths: [booth()], ...workspace });

test('부스 상태는 사람 말로, 더 받지 못하는 까닭은 빨간 줄로', () => {
  const state = (over, stage = 'LIVE') => booths.boothState(facts({ booths: [booth(over)] }).booths[0], NOW, stage);
  assert.equal(state({}).word, '운영 중');
  assert.equal(state({}, 'READY').word, '준비됨', '시작 전에는 운영 중이라고 하지 않는다');
  assert.equal(state({}, 'ENDED').word, '끝남');
  assert.equal(state({ status: 'WAITING' }).word, '쉬는 중');
  assert.equal(state({ startsAt: '2026-12-29T15:00:00+09:00' }).word, '시작 전');
  assert.equal(state({ endsAt: '2026-12-29T10:00:00+09:00' }).word, '끝남');
  assert.match(state({ capacity: 20, used: 18 }).alert, /2개 남았습니다/);
  assert.equal(state({ capacity: 20, used: 10 }).alert, '');
  const out = state({ capacity: 20, used: 20 });
  assert.equal(out.word, '수량 없음');
  assert.match(out.alert, /늘려 주세요/);
});

test('방문 기록을 읽지 못하면 숫자를 지어내지 않는다', () => {
  assert.equal(facts({ boothVisitsAvailable: false, visits: [{ id: 'v1' }], boothVisitors: { total: 3 } }).visits, null);
  assert.equal(facts({ boothVisitsAvailable: false, boothVisitors: { total: 3 } }).visitors, null);
  assert.deepEqual(plain(facts({ visits: [{ id: 'v1', boothId: 'b1', name: '강수아', at: 'x', corrected: true, correction: { reason: '잘못 찍음' } }] }).visits),
    [{ id: 'v1', boothId: 'b1', name: '강수아', at: 'x', undone: true, reason: '잘못 찍음', delta: null, balance: null }]);
});

test('부스를 고치거나 지울 때 본 값을 함께 보낸다', () => {
  const now = facts();
  const save = plain(booths.saveBoothCall(now.booths[0], { ...now.booths[0], name: '새 이름' }));
  assert.equal(save.command, 'booth.save');
  assert.equal(save.payload.id, 'b1');
  assert.equal(save.payload.expectedBooth.name, '체험존');
  assert.equal(booths.saveBoothCall(null, { ...booths.newBooth(), name: '새 부스', mode: 'SELF' }).payload.expectedBooth, undefined);
  assert.equal(booths.statusCall(now.booths[0], 'WAITING').payload.status, 'WAITING');
  assert.deepEqual(plain(booths.removeBoothCall(now.booths[0])), { command: 'booth.delete', payload: { id: 'b1', expectedName: '체험존' } });
  assert.deepEqual(plain(booths.usingCall(now, false)).payload, { features: ['reward'], expectedFeatures: ['stamp', 'reward'] });
});

test('부스 지도: 점 하나를 옮겨도 다른 점은 그대로, 없어진 부스의 점은 버리고, 그림이 바뀌면 모두 비운다', () => {
  const map = { draft: { version: 3, image: { fileId: 'f1' }, points: [{ boothId: 'b1', x: 0.1, y: 0.2 }, { boothId: 'gone', x: 0.5, y: 0.5 }, { boothId: 'b2', x: 0.3, y: 0.4 }] } };
  const now = facts({ booths: [booth(), booth({ id: 'b2' })], boothMap: map });
  assert.deepEqual(plain(booths.placeCall(now, 'b1', { x: 0.6, y: 0.7 })).payload, { expectedDraftVersion: 3, fileId: 'f1', points: [{ boothId: 'b2', x: 0.3, y: 0.4 }, { boothId: 'b1', x: 0.6, y: 0.7 }] });
  assert.deepEqual(plain(booths.placeCall(now, 'b1', null)).payload.points, [{ boothId: 'b2', x: 0.3, y: 0.4 }]);
  assert.equal(booths.placeCall(now, 'gone', { x: 0, y: 0 }), null);
  assert.equal(booths.placeCall(facts(), 'b1', { x: 0, y: 0 }), null, '그림이 없으면 놓을 곳도 없다');
  assert.deepEqual(plain(booths.pictureCall(now, 'f2')).payload.points, []);
  assert.equal(booths.mapIsOut(now), false);
  assert.equal(booths.mapIsOut({ draft: now.draft, published: now.draft }), true);
  assert.deepEqual(plain(booths.publishMapCall(now)).payload, { expectedDraftVersion: 3 });
});

test('완주 경품: 바뀐 것만 보내고, 이용권만 바꿔도 지금의 완주 기준을 함께 보낸다', () => {
  const now = facts({ stampGoal: { count: 2, prize: '텀블러', enabled: true }, ticketInitial: 1 });
  const same = booths.goalAnswers(now);
  assert.deepEqual(plain(booths.goalChange(now, same)), { goal: null, initial: null });
  assert.match(booths.goalChange(now, { ...same, count: '0' }), /1곳에서 100곳/);
  assert.match(booths.goalChange(now, { ...same, prize: ' ' }), /경품을 적어/);
  assert.match(booths.goalChange(now, { ...same, initial: '1000' }), /0장에서 999장/);
  const tickets = booths.goalChange(now, { ...same, initial: '3' });
  assert.deepEqual(plain(booths.goalCall(now, tickets)).payload, { count: 2, prize: '텀블러', enabled: true, ticketInitial: 3 });
  const off = booths.goalChange(now, { ...same, on: false });
  assert.deepEqual(plain(booths.goalCall(now, off)).payload, { count: 2, prize: '텀블러', enabled: false }, '꺼도 적어 둔 경품은 남는다');
});

/* 참가자 사진·게시글 */
const gallery = (workspace = {}) => posts.postFactsOf({ stage: 'LIVE' }, workspace);
const photo = (id, status, at) => ({ id, status, at, name: '강수아', caption: ' 좋아요 ', image: { fileId: `f-${id}`, name: 'a.jpg' } });

test('사진·게시글은 새것부터, 모르는 상태는 공개로 보지 않는다', () => {
  const now = gallery({ photos: [photo('a', 'APPROVED', '2026-12-29T01:00:00Z'), photo('b', 'PENDING', '2026-12-29T02:00:00Z'), photo('c', 'ODD', '2026-12-29T00:00:00Z')] });
  assert.deepEqual(now.posts.photo.map((item) => [item.id, item.state]), [['b', 'wait'], ['a', 'open'], ['c', 'hidden']]);
  assert.equal(now.posts.photo[0].words, '좋아요');
});

test('받기 시작: 쓰던 것을 다시 열고, 하나도 없을 때만 새로 만든다. 멈추면 열린 것을 모두 닫는다', () => {
  const made = plain(posts.startCalls(gallery(), 'photo', '행사 사진'));
  assert.deepEqual(made.map((call) => call.command), ['module.save', 'module.status']);
  assert.equal(made[0].payload.id, made[1].payload.id);
  const old = gallery({ modules: [{ id: 'm1', type: 'photo', title: '행사 사진', status: 'CLOSED', published: true, contentVersion: 2 }] });
  assert.deepEqual(plain(posts.startCalls(old, 'photo', '행사 사진')), [{ command: 'module.status', payload: { id: 'm1', status: 'OPEN' } }]);
  assert.deepEqual(plain(posts.startCalls(old, 'photo', '새 제목'))[0].payload, { id: 'm1', type: 'photo', title: '새 제목', expectedContentVersion: 2 });
  const open = gallery({ modules: ['m1', 'm2'].map((id) => ({ id, type: 'board', title: '한마디', status: 'OPEN', published: true })) });
  assert.equal(posts.receiving(open, 'board'), true);
  assert.deepEqual(plain(posts.startCalls(open, 'board', '한마디')), []);
  assert.deepEqual(plain(posts.stopCalls(open, 'board')).map((call) => call.payload), [{ id: 'm1', status: 'CLOSED' }, { id: 'm2', status: 'CLOSED' }]);
});

test('공개·숨김은 본 상태를 함께 보내고, 하나를 정하면 다음 대기로 넘어간다', () => {
  const list = gallery({ photos: [photo('a', 'PENDING', '2026-12-29T03:00:00Z'), photo('b', 'PENDING', '2026-12-29T02:00:00Z'), photo('c', 'APPROVED', '2026-12-29T01:00:00Z')] }).posts.photo;
  assert.deepEqual(plain(posts.decideCall(list[0], 'hidden')), { command: 'photo.moderate', payload: { id: 'a', status: 'HIDDEN', expectedStatus: 'PENDING' } });
  assert.equal(posts.nextWaiting(list, 'a', new Set()).id, 'b');
  assert.equal(posts.nextWaiting(list, 'b', new Set(['a'])), null);
  assert.equal(posts.doneWords('photo', { open: 2, hidden: 1 }), '사진 2장을 공개하고 1장을 숨겼습니다.');
  assert.equal(posts.doneWords('board', { open: 0, hidden: 3 }), '게시글 3개를 숨겼습니다.');
});

'use strict';

// 독립 스크린 읽기(HT06·HT16): 로그인 없이 토큰만으로 읽고, 잘못된·해제된 주소는 모두 같은 404,
// 행사가 끝나면 410, 쓰기 길은 없다, 마지막 통신 기록과 콘솔 목록.

const { test: nodeTest, before, after } = require('node:test');
const assert = require('node:assert/strict');
const {
  startScreenHarness, createWorld, getScreen, rawGet, openStream, sleep, requestJson,
} = require('./helpers/screen-harness.cjs');
const { databaseUrl } = require('./helpers/postgres-api-server.cjs');
const { screenPresence, PRESENCE_CONNECTED_MS, isTokenShape } = require('../server/screen-projection');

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

test('HT06: a token alone reads the screen: no cookie, no login, no-store', async () => {
  const event = await world.event({ name: '독립 접속 행사' });
  const { token, screen } = await world.screen(event, '입구 A');
  const response = await rawGet(harness, `/api/public/screens/${token}`);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('set-cookie'), null, 'a screen read never starts a session');
  const body = JSON.parse(response.text);
  assert.equal(body.status, 'ok');
  assert.deepEqual(body.screen, { name: '입구 A', kind: 'welcome' });
  assert.deepEqual(Object.keys(body.welcome).sort(), ['date', 'eventName', 'venueName']);
  assert.equal(body.welcome.eventName, '독립 접속 행사');
  assert.match(body.v, /^\d+\.\d+$/);
  assert.match(body.h, /^[0-9a-f]{16}$/);
  assert.ok(Number.isFinite(body.t) && Math.abs(body.serverTimeMs - Date.now()) < 5000);
  assert.equal(body.nextEdgeAt, null);
  // 관리자 화면 정보나 다른 스크린 정보는 없다.
  assert.equal(JSON.stringify(body).includes(screen.id), false, 'the internal screen id is not sent');
  assert.equal(body.workspace, undefined);
  assert.equal(body.screens, undefined);
  // 같은 판·같은 내용이면 h는 같고, 이름만 바뀌면 판(v)만 바뀐다(h는 장면 내용의 해시).
  const same = await getScreen(harness, token);
  assert.equal(same.json.h, body.h);
  assert.equal((await world.run('manager', event, 'screen.update', { id: screen.id, name: '입구 AA', expectedRevision: 1 })).status, 200);
  const renamed = await getScreen(harness, token);
  assert.equal(renamed.json.h, body.h);
  assert.notEqual(renamed.json.v, body.v);
  assert.equal(renamed.json.screen.name, '입구 AA');
});

test('invalid, unknown, revoked and deleted tokens all answer the same 404', async () => {
  const event = await world.event({});
  const live = await world.screen(event, '살아 있음');
  const revoked = await world.screen(event, '해제됨');
  const deleted = await world.screen(event, '삭제됨');
  assert.equal((await world.run('manager', event, 'screen.revoke', { id: revoked.screen.id, expectedGeneration: 1 })).status, 200);
  assert.equal((await world.run('manager', event, 'screen.delete', { ids: [deleted.screen.id], expected: { [deleted.screen.id]: 1 } })).status, 200);
  const candidates = [
    'short', 'x'.repeat(43), `${live.token}0`, live.token.slice(1), '%2e%2e%2f%2e%2e%2fetc', `${live.token.slice(0, 42)}!`, '%E0%A4%A',
    revoked.token, deleted.token, live.token.replace(/^./, (c) => (c === 'A' ? 'B' : 'A')),
  ];
  const bodies = new Set();
  for (const candidate of candidates) {
    for (const suffix of ['', '/stream', '/alive']) {
      const response = await rawGet(harness, `/api/public/screens/${candidate}${suffix}`);
      assert.equal(response.status, 404, `${candidate}${suffix}`);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      bodies.add(response.text);
    }
  }
  assert.equal(bodies.size, 1, 'one uniform answer: the endpoint cannot be used to probe');
  const answer = JSON.parse([...bodies][0]);
  assert.equal(answer.code, 'SCREEN_NOT_FOUND');
  assert.equal(JSON.stringify(answer).includes(live.token), false);
  assert.equal((await getScreen(harness, live.token)).status, 200);
  // 다른 모양의 경로도 같은 404.
  assert.equal((await rawGet(harness, `/api/public/screens/${live.token}/other`)).status, 404);
  assert.equal((await rawGet(harness, '/api/public/screens/')).status, 404);
});

test('an ended event answers 410 (GET, stream, alive) while the legacy slug board keeps serving', async () => {
  const event = await world.event({});
  const { token } = await world.screen(event, '종료 예정');
  assert.equal((await getScreen(harness, token)).status, 200);
  assert.equal((await getScreen(harness, token, '/alive')).status, 204);
  const ended = await world.run('manager', event, 'event.stage', { stage: 'ENDED' });
  assert.equal(ended.status, 200, JSON.stringify(ended.json));
  for (const suffix of ['', '/alive']) {
    const response = await getScreen(harness, token, suffix);
    assert.equal(response.status, 410, `closed ${suffix}`);
    assert.equal(response.json.code, 'SCREEN_EVENT_CLOSED');
  }
  const stream = await openStream(harness, token);
  assert.equal(stream.status, 410);
  assert.equal(stream.json.code, 'SCREEN_EVENT_CLOSED');
  // 기존 슬러그 화면은 그대로 열린다(비대칭, 설계 결정).
  assert.equal((await requestJson(harness.baseUrl, `/api/public/events/${event.slug}`)).status, 200);
});

test('a draft event is a standby screen, and switching the screen feature off is a standby too', async () => {
  const draft = await world.event({ stage: 'DRAFT', desks: false });
  const { token } = await world.screen(draft, '준비 전');
  const waiting = await getScreen(harness, token);
  assert.equal(waiting.status, 200);
  assert.equal(waiting.json.status, 'standby');
  assert.equal(waiting.json.standby, 'not-ready');
  assert.deepEqual(waiting.json.screen, { name: '준비 전', kind: 'welcome' });
  assert.equal(waiting.json.welcome, undefined, 'a standby scene carries no content');

  const event = await world.event({});
  const live = await world.screen(event, '기능 끄기');
  assert.equal((await world.run('manager', event, 'event.features', { features: [] })).status, 200);
  const off = await getScreen(harness, live.token);
  assert.equal(off.status, 200);
  assert.equal(off.json.standby, 'feature-off');
  assert.equal(off.json.welcome, undefined);
});

test('a screen of a deleted desk is a desk-missing standby', async () => {
  const event = await world.event({});
  const { token } = await world.screen(event, '지워질 데스크', { kind: 'checkins', deskId: event.desks.in2, showSeconds: 10 });
  const before = await getScreen(harness, token);
  assert.equal(before.json.status, 'ok');
  assert.deepEqual(before.json.checkins, { desk: { name: '입구 B', action: 'IN' }, items: [] });
  const removed = await world.run('manager', event, 'desk.delete', { ids: [event.desks.in2] });
  assert.equal(removed.status, 200, JSON.stringify(removed.json));
  const standby = await getScreen(harness, token);
  assert.equal(standby.status, 200);
  assert.equal(standby.json.status, 'standby');
  assert.equal(standby.json.standby, 'desk-missing');
  assert.equal(standby.json.checkins, undefined);
});

test('no write route exists under /api/public/screens', async () => {
  const event = await world.event({ desks: false });
  const { token } = await world.screen(event, '쓰기 없음');
  const before = await world.workspace(event);
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    for (const suffix of ['', '/stream', '/alive', '/content']) {
      const response = await fetch(`${harness.baseUrl}/api/public/screens/${token}${suffix}`, {
        method, headers: { 'content-type': 'application/json', connection: 'close' }, body: JSON.stringify({ kind: 'attendance' }),
      });
      assert.ok(response.status >= 400 && response.status < 500, `${method} ${suffix} -> ${response.status}`);
    }
  }
  assert.deepEqual(await world.workspace(event), before, 'nothing changed');
  assert.equal((await getScreen(harness, token)).json.screen.kind, 'welcome');
});

test('calls closer than 800 ms per token are limited with 429, other tokens are not', async () => {
  const event = await world.event({ desks: false });
  const one = await world.screen(event, '하나');
  const two = await world.screen(event, '둘');
  const hub = harness.server.eventouchScreenHub;
  hub.settings.rateLimitMs = 800;
  try {
    assert.equal((await getScreen(harness, one.token)).status, 200);
    const fast = await getScreen(harness, one.token);
    assert.equal(fast.status, 429);
    assert.equal(fast.headers.get('retry-after'), '1');
    assert.equal((await getScreen(harness, one.token, '/alive')).status, 429, 'alive shares the limit');
    assert.equal((await getScreen(harness, two.token)).status, 200);
    await sleep(850);
    assert.equal((await getScreen(harness, one.token)).status, 200);
  } finally {
    hub.settings.rateLimitMs = 0;
  }
});

test('HT16: presence is written on connect, alive and poll, throttled to one write per 30 s, and classified by the pure function', async () => {
  const now = Date.parse('2026-12-20T09:00:00Z');
  assert.equal(screenPresence(null, now), 'never');
  assert.equal(screenPresence(undefined, now), 'never');
  assert.equal(screenPresence('not a date', now), 'never');
  assert.equal(screenPresence(new Date(now - 1000), now), 'connected');
  assert.equal(screenPresence(new Date(now - PRESENCE_CONNECTED_MS), now), 'connected');
  assert.equal(screenPresence(new Date(now - PRESENCE_CONNECTED_MS - 1), now), 'lost');
  assert.equal(PRESENCE_CONNECTED_MS, 75000);
  assert.equal(isTokenShape('A'.repeat(43)), true);
  assert.equal(isTokenShape('A'.repeat(42)), false);

  const event = await world.event({ desks: false });
  const { token, screen } = await world.screen(event, '통신 기록');
  const seen = async () => (await harness.database.query(
    'SELECT last_seen_at, last_transport FROM display_screen_tokens WHERE screen_id = $1 AND revoked_at IS NULL', [screen.id])).rows[0];
  assert.equal((await seen()).last_seen_at, null);
  const listed = await world.readScreens(event);
  assert.equal(listed.json.screens[0].presence.state, 'never');
  assert.equal(listed.json.screens[0].presence.connected, false);

  await getScreen(harness, token);
  await sleep(100);
  let row = await seen();
  assert.ok(row.last_seen_at);
  assert.equal(row.last_transport, 'poll');
  const firstSeen = row.last_seen_at.getTime();
  await sleep(30);
  assert.equal((await getScreen(harness, token, '/alive')).status, 204);
  await sleep(100);
  row = await seen();
  assert.equal(row.last_transport, 'sse', 'a changed transport is recorded at once');
  assert.ok(row.last_seen_at.getTime() > firstSeen);
  const stream = await openStream(harness, token);
  try {
    await stream.waitFor((frame) => frame.event === 'state');
    const listedAfter = await world.readScreens(event);
    const presence = listedAfter.json.screens[0].presence;
    assert.equal(presence.state, 'connected');
    assert.equal(presence.connected, true);
    assert.equal(presence.lastTransport, 'sse');
    assert.ok(Math.abs(Date.parse(presence.lastSeenAt) - listedAfter.json.serverTimeMs) < 5000);
  } finally {
    stream.close();
  }

  // 스로틀: 같은 전송 방식의 반복 호출은 30초에 한 번만 쓴다.
  const hub = harness.server.eventouchScreenHub;
  hub.settings.presenceThrottleMs = 30000;
  try {
    const writes = [];
    const original = harness.database.query.bind(harness.database);
    harness.database.query = (text, values) => {
      if (String(text).includes('UPDATE display_screen_tokens')) writes.push(values);
      return original(text, values);
    };
    try {
      await getScreen(harness, token, '/alive');
      await getScreen(harness, token, '/alive');
      await getScreen(harness, token, '/alive');
      await sleep(100);
    } finally {
      harness.database.query = original;
    }
    assert.ok(writes.length <= 1, `throttled, wrote ${writes.length}`);
  } finally {
    hub.settings.presenceThrottleMs = 0;
  }
  // 해제된 스크린은 연결됨으로 보이지 않는다.
  assert.equal((await world.run('manager', event, 'screen.revoke', { id: screen.id, expectedGeneration: 1 })).status, 200);
  const revoked = (await world.readScreens(event)).json.screens[0].presence;
  assert.equal(revoked.state, 'revoked');
  assert.equal(revoked.connected, false);
});

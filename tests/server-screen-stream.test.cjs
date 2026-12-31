'use strict';

// 독립 스크린 SSE(HT12·HT14·HT18, RT-01·03·04·08·09·10): 커밋 뒤에만 보내고, 끊긴 뒤 복구하고, 해제하면 1초 안에 닫는다.

const { test: nodeTest, before, after } = require('node:test');
const assert = require('node:assert/strict');
const {
  startScreenHarness, createWorld, getScreen, openStream, sleep, person, requestJson,
} = require('./helpers/screen-harness.cjs');
const { databaseUrl } = require('./helpers/postgres-api-server.cjs');
const { heartbeatFromEnv } = require('../server/screen-hub');

const test = databaseUrl ? nodeTest : (name, fn) => nodeTest(name, { skip: 'set EVENTOUCH_TEST_DATABASE_URL to an isolated PostgreSQL test database' }, fn);
let harness;
let world;
const extraHarnesses = [];

before(async () => {
  if (!databaseUrl) return;
  harness = await startScreenHarness({ heartbeatMs: 300, listenDownTickMs: 200, listenBackoff: { backoffMinMs: 50, backoffMaxMs: 200 } });
  world = createWorld(harness);
  await world.init();
});
after(async () => {
  for (const extra of extraHarnesses) await extra.close();
  if (harness) await harness.close();
});

const stateFrames = (stream, from = 0) => stream.frames.slice(from).filter((frame) => frame.event === 'state');
const people = () => ['홍길동', '김철', '이영희'].map((name) => (id) => person(id, name));

test('heartbeat interval comes from the environment, clamped to 5000-25000 ms (default 15000)', () => {
  assert.equal(heartbeatFromEnv({}), 15000);
  assert.equal(heartbeatFromEnv({ EVENTOUCH_SCREEN_HEARTBEAT_MS: '1000' }), 5000);
  assert.equal(heartbeatFromEnv({ EVENTOUCH_SCREEN_HEARTBEAT_MS: '60000' }), 25000);
  assert.equal(heartbeatFromEnv({ EVENTOUCH_SCREEN_HEARTBEAT_MS: '8000' }), 8000);
  assert.equal(heartbeatFromEnv({ EVENTOUCH_SCREEN_HEARTBEAT_MS: 'abc' }), 15000);
});

test('HT12: connecting sends retry, then the current snapshot; the stream headers match the contract', async () => {
  const event = await world.event({});
  const { token } = await world.screen(event, '연결');
  const stream = await openStream(harness, token);
  try {
    assert.equal(stream.status, 200);
    assert.match(stream.headers['content-type'], /^text\/event-stream/);
    assert.match(stream.headers['cache-control'], /no-store/);
    assert.match(stream.headers['cache-control'], /no-transform/);
    assert.equal(stream.headers['x-accel-buffering'], 'no');
    const first = await stream.waitFor((frame) => frame.event === 'state');
    assert.equal(stream.frames[0].retry, 3000, 'retry: 3000 comes first');
    const read = await getScreen(harness, token);
    assert.equal(first.data.h, read.json.h);
    assert.equal(first.data.v, read.json.v);
    assert.equal(first.data.welcome.eventName, event.id ? '스크린 시험 행사' : '');
    assert.match(first.id, /^\d+\.\d+\.\d+$/, 'id is er.wr.t');
    // 하트비트: 같은 스트림에 ping이 주기적으로 온다. 첫 `state`보다 먼저 온 ping에는 아직 판(v)이 없으므로 그 뒤의 것을 본다.
    const ping = await stream.waitFor((frame) => frame.event === 'ping', 2000, stream.frames.indexOf(first));
    assert.equal(ping.data.v, read.json.v);
    assert.ok(ping.data.t > 0);
  } finally {
    stream.close();
  }
});

test('RT-01: nothing is sent while a write is uncommitted; the event arrives right after COMMIT', async () => {
  const event = await world.event({});
  const { token } = await world.screen(event, '커밋 증명', { kind: 'follow' });
  const stream = await openStream(harness, token);
  const client = await harness.database.pool.connect();
  try {
    await stream.waitFor((frame) => frame.event === 'state');
    const mark = stream.frames.length;
    const before = (await getScreen(harness, token)).json;
    // 이 시험만 원시 트랜잭션을 쓴다: 커밋 전 상태가 밖으로 나가지 않음을 직접 증명해야 하기 때문이다.
    await client.query('BEGIN');
    await client.query(
      `UPDATE event_workspaces
          SET payload = jsonb_set(payload, '{display}', '{"type":"idle","moduleId":null,"hidden":true}'::jsonb), revision = revision + 1
        WHERE event_id = $1`,
      [event.id]
    );
    assert.equal(await stream.expectNone((frame) => frame.event === 'state', 400, mark), null, 'no state event before COMMIT');
    const during = (await getScreen(harness, token)).json;
    assert.equal(during.h, before.h, 'a read during the open transaction still sees the committed scene');
    assert.equal(during.board.workspace.display.hidden, undefined);
    const committedAt = Date.now();
    await client.query('COMMIT');
    const pushed = await stream.waitFor((frame) => frame.event === 'state', 1000, mark);
    assert.ok(Date.now() - committedAt < 1000, 'within 1 s of the commit');
    assert.equal(pushed.data.board.workspace.display.hidden, true);
    assert.notEqual(pushed.data.h, before.h);
  } finally {
    client.release();
    stream.close();
  }
});

test('a command reaches the stream within 1 s, and a write that changes nothing visible sends no state (h dedupe)', async () => {
  const event = await world.event({ people: people() });
  const { token, screen } = await world.screen(event, '실시간');
  const stream = await openStream(harness, token);
  try {
    await stream.waitFor((frame) => frame.event === 'state');
    const mark = stream.frames.length;
    // 환영 화면과 무관한 쓰기: 공지 임시 저장. 판은 바뀌지만 장면(h)이 같으므로 보내지 않는다.
    assert.equal((await world.run('manager', event, 'notice.save', { title: '참고', body: '내용', published: false })).status, 201);
    assert.equal(await stream.expectNone((frame) => frame.event === 'state', 600, mark), null);
    // 장면을 바꾸는 명령은 1초 안에 닿는다.
    const startedAt = Date.now();
    const set = await world.run('manager', event, 'screen.content.set', { targets: [screen.id], expected: { [screen.id]: 1 }, content: { kind: 'attendance' } });
    assert.equal(set.status, 200);
    const pushed = await stream.waitFor((frame) => frame.event === 'state' && frame.data.screen.kind === 'attendance', 1500, mark);
    assert.ok(Date.now() - startedAt < 1200);
    assert.equal(pushed.data.attendance.total, 3);
    // 이름만 바뀐 새 판도 한 번 보낸다.
    const renamed = await world.run('manager', event, 'screen.update', { id: screen.id, name: '새 이름', expectedRevision: 2 });
    assert.equal(renamed.status, 200);
    const afterRename = await stream.waitFor((frame) => frame.event === 'state' && frame.data.screen.name === '새 이름', 1500, mark);
    assert.equal(afterRename.data.h, pushed.data.h, 'same scene, same h');
    // 순서: 판과 시각은 줄어들지 않는다(클라이언트가 (er, wr, t)로 오래된 것을 버린다).
    const versions = stateFrames(stream).map((frame) => frame.data.v.split('.').map(Number));
    for (let i = 1; i < versions.length; i += 1) {
      assert.ok(versions[i][0] > versions[i - 1][0] || (versions[i][0] === versions[i - 1][0] && versions[i][1] >= versions[i - 1][1]));
    }
  } finally {
    stream.close();
  }
});

test('NOTIFY alone delivers within 1 s: with a long heartbeat the push cannot come from the version check', async () => {
  const slow = await startScreenHarness({ heartbeatMs: 60000 });
  extraHarnesses.push(slow);
  const other = createWorld(slow);
  await other.init();
  const event = await other.event({});
  const { token, screen } = await other.screen(event, 'NOTIFY 경로');
  const stream = await openStream(slow, token);
  try {
    await stream.waitFor((frame) => frame.event === 'state');
    assert.equal(slow.server.eventouchScreenHub.stats().listening, true);
    const mark = stream.frames.length;
    const startedAt = Date.now();
    assert.equal((await other.run('manager', event, 'screen.content.set', { targets: [screen.id], expected: { [screen.id]: 1 }, content: { kind: 'attendance' } })).status, 200);
    await stream.waitFor((frame) => frame.event === 'state' && frame.data.screen.kind === 'attendance', 1200, mark);
    assert.ok(Date.now() - startedAt < 1200);
    assert.equal(stream.frames.slice(mark).some((frame) => frame.event === 'ping'), false, 'no heartbeat was involved');
  } finally {
    stream.close();
  }
});

test('RT-03: a change committed between the first read and the stream is never lost', async () => {
  const event = await world.event({});
  const { token, screen } = await world.screen(event, '틈');
  const firstRead = (await getScreen(harness, token)).json;
  // 첫 조회 뒤, 스트림을 열기 전에 변경이 커밋된다.
  const set = await world.run('manager', event, 'screen.content.set', { targets: [screen.id], expected: { [screen.id]: 1 }, content: { kind: 'attendance' } });
  assert.equal(set.status, 200);
  const stream = await openStream(harness, token);
  try {
    const first = await stream.waitFor((frame) => frame.event === 'state');
    assert.equal(first.data.screen.kind, 'attendance', 'the stream starts from the latest snapshot, not the stale first read');
    assert.notEqual(first.data.v, firstRead.v);
  } finally {
    stream.close();
  }
});

test('HT18: revoke closes every open stream within 1 s; the old address is a 404; reissue does the same and the new address works', async () => {
  const event = await world.event({});
  const made = await world.screen(event, '해제 시험');
  const twin = await world.screen(event, '그대로');
  const streams = [await openStream(harness, made.token), await openStream(harness, made.token), await openStream(harness, twin.token)];
  try {
    for (const stream of streams) await stream.waitFor((frame) => frame.event === 'state');
    const startedAt = Date.now();
    const revoked = await world.run('manager', event, 'screen.revoke', { id: made.screen.id, expectedGeneration: 1 });
    assert.equal(revoked.status, 200);
    for (const stream of streams.slice(0, 2)) {
      const gone = await stream.waitFor((frame) => frame.event === 'gone', 1000);
      assert.equal(gone.data.code, 'SCREEN_NOT_FOUND');
      await stream.waitEnd(1000);
    }
    assert.ok(Date.now() - startedAt < 1500, 'closed within about a second of the commit');
    assert.equal(streams[2].ended, false, 'another screen of the same event stays open');
    assert.equal((await getScreen(harness, made.token)).status, 404);
    assert.equal((await openStream(harness, made.token)).status, 404, 'a new stream with the old address is refused');
    assert.equal((await getScreen(harness, made.token, '/alive')).status, 404);

    // 재발급: 해제된 스크린에 새 주소.
    const reissued = await world.run('manager', event, 'screen.reissue', { id: made.screen.id, expectedGeneration: 1 });
    assert.equal(reissued.status, 200);
    const fresh = await openStream(harness, reissued.json.access.token);
    try {
      await fresh.waitFor((frame) => frame.event === 'state');
      const second = await world.run('manager', event, 'screen.reissue', { id: made.screen.id, expectedGeneration: 2 });
      assert.equal(second.status, 200);
      const gone = await fresh.waitFor((frame) => frame.event === 'gone', 1000);
      assert.equal(gone.data.code, 'SCREEN_NOT_FOUND');
      await fresh.waitEnd(1000);
      assert.equal((await getScreen(harness, reissued.json.access.token)).status, 404);
      assert.equal((await getScreen(harness, second.json.access.token)).status, 200);
    } finally {
      fresh.close();
    }
  } finally {
    for (const stream of streams) stream.close();
  }
  // 변경 기록은 남고, 주소 행은 해제 시각과 함께 남는다.
  const audit = (await world.workspace(event)).audit.filter((entry) => ['screen.revoke', 'screen.reissue'].includes(entry.type));
  assert.deepEqual(audit.map((entry) => entry.type).reverse(), ['screen.revoke', 'screen.reissue', 'screen.reissue']);
  const rows = await harness.database.query(
    'SELECT generation, revoked_at FROM display_screen_tokens WHERE event_id = $1 AND screen_id = $2 ORDER BY created_at', [event.id, made.screen.id]);
  assert.equal(rows.rowCount, 3);
  assert.deepEqual(rows.rows.map((row) => row.revoked_at !== null), [true, true, false]);
});

test('RT-09: ending the event closes the open streams; deleting a screen does too', async () => {
  const event = await world.event({});
  const one = await world.screen(event, '종료');
  const two = await world.screen(event, '삭제');
  const a = await openStream(harness, one.token);
  const b = await openStream(harness, two.token);
  try {
    await a.waitFor((frame) => frame.event === 'state');
    await b.waitFor((frame) => frame.event === 'state');
    assert.equal((await world.run('manager', event, 'screen.delete', { ids: [two.screen.id], expected: { [two.screen.id]: 1 } })).status, 200);
    assert.equal((await b.waitFor((frame) => frame.event === 'gone', 1000)).data.code, 'SCREEN_NOT_FOUND');
    assert.equal((await world.run('manager', event, 'event.stage', { stage: 'ENDED' })).status, 200);
    const gone = await a.waitFor((frame) => frame.event === 'gone', 1000);
    assert.equal(gone.data.code, 'SCREEN_EVENT_CLOSED');
    await a.waitEnd(1000);
  } finally {
    a.close();
    b.close();
  }
});

test('turning the screen feature off leaves the stream open on a standby scene', async () => {
  const event = await world.event({});
  const { token } = await world.screen(event, '기능 끔');
  const stream = await openStream(harness, token);
  try {
    await stream.waitFor((frame) => frame.event === 'state');
    const mark = stream.frames.length;
    assert.equal((await world.run('manager', event, 'event.features', { features: [] })).status, 200);
    const standby = await stream.waitFor((frame) => frame.event === 'state', 1500, mark);
    assert.equal(standby.data.status, 'standby');
    assert.equal(standby.data.standby, 'feature-off');
    assert.equal(stream.ended, false);
  } finally {
    stream.close();
  }
});

test('HT14: after an HTTP restart a reconnect gets the full latest snapshot', async () => {
  const event = await world.event({});
  const { token, screen } = await world.screen(event, '재시작');
  const stream = await openStream(harness, token);
  await stream.waitFor((frame) => frame.event === 'state');
  assert.equal((await world.run('manager', event, 'screen.content.set', { targets: [screen.id], expected: { [screen.id]: 1 }, content: { kind: 'attendance' } })).status, 200);
  await stream.waitFor((frame) => frame.event === 'state' && frame.data.screen.kind === 'attendance', 1500);
  await harness.restartHttp();
  await stream.waitEnd(2000);
  stream.close();
  // 클라이언트는 3초 뒤 다시 붙는다(retry). 다시 붙으면 서버 상태 그대로 최신 장면을 준다.
  const again = await openStream(harness, token);
  try {
    const first = await again.waitFor((frame) => frame.event === 'state');
    assert.equal(first.data.screen.kind, 'attendance');
    assert.equal(first.data.attendance.total, 0);
    // 새 허브도 변경을 밀어 준다.
    assert.equal((await world.run('manager', event, 'screen.content.set', { targets: [screen.id], expected: { [screen.id]: 2 }, content: { kind: 'timetable' } })).status, 200);
    await again.waitFor((frame) => frame.event === 'state' && frame.data.screen.kind === 'timetable', 1500, 1);
  } finally {
    again.close();
  }
});

test('HT14/RT-10: after the LISTEN connection drops, a change committed meanwhile still reaches the stream', async () => {
  const event = await world.event({});
  const { token, screen } = await world.screen(event, '리슨 끊김');
  const stream = await openStream(harness, token);
  try {
    await stream.waitFor((frame) => frame.event === 'state');
    const hub = harness.server.eventouchScreenHub;
    const mark = stream.frames.length;
    hub.dropListener();
    // 끊긴 직후의 변경은 NOTIFY가 사라질 수 있다. 다시 붙은 뒤 전체 재조회 또는 하트비트 판 확인이 따라잡는다.
    const set = await world.run('manager', event, 'screen.content.set', { targets: [screen.id], expected: { [screen.id]: 1 }, content: { kind: 'attendance' } });
    assert.equal(set.status, 200);
    await stream.waitFor((frame) => frame.event === 'state' && frame.data.screen.kind === 'attendance', 3000, mark);
    // 다시 붙은 뒤에는 NOTIFY 경로로 돌아간다.
    for (let i = 0; i < 40 && !hub.stats().listening; i += 1) await sleep(50);
    assert.equal(hub.stats().listening, true);
    const mark2 = stream.frames.length;
    const next = await world.run('manager', event, 'screen.content.set', { targets: [screen.id], expected: { [screen.id]: 2 }, content: { kind: 'timetable' } });
    assert.equal(next.status, 200);
    await stream.waitFor((frame) => frame.event === 'state' && frame.data.screen.kind === 'timetable', 1500, mark2);
  } finally {
    stream.close();
  }
});

test('HT14/RT-10: with LISTEN stopped entirely, the heartbeat version check delivers the change', async () => {
  const quiet = await startScreenHarness({ listen: false, heartbeatMs: 300, listenDownTickMs: 200 });
  extraHarnesses.push(quiet);
  const other = createWorld(quiet);
  await other.init();
  const event = await other.event({});
  const { token, screen } = await other.screen(event, '폴링 확인');
  const stream = await openStream(quiet, token);
  try {
    await stream.waitFor((frame) => frame.event === 'state');
    assert.equal(quiet.server.eventouchScreenHub.stats().listening, false);
    const mark = stream.frames.length;
    const startedAt = Date.now();
    assert.equal((await other.run('manager', event, 'screen.content.set', { targets: [screen.id], expected: { [screen.id]: 1 }, content: { kind: 'attendance' } })).status, 200);
    await stream.waitFor((frame) => frame.event === 'state' && frame.data.screen.kind === 'attendance', 2500, mark);
    assert.ok(Date.now() - startedAt < 2000, 'caught up within a couple of ticks');
  } finally {
    stream.close();
  }
});

test('RT-08: three streams per token (the oldest is closed), and a process cap answers 503', async () => {
  const event = await world.event({});
  const { token } = await world.screen(event, '상한');
  const opened = [];
  try {
    for (let i = 0; i < 3; i += 1) {
      const stream = await openStream(harness, token);
      await stream.waitFor((frame) => frame.event === 'state');
      opened.push(stream);
    }
    const fourth = await openStream(harness, token);
    opened.push(fourth);
    await fourth.waitFor((frame) => frame.event === 'state');
    const bye = await opened[0].waitFor((frame) => frame.event === 'bye', 1000);
    assert.equal(bye.data.reason, 'replaced');
    await opened[0].waitEnd(1000);
    assert.equal(opened.slice(1).every((stream) => !stream.ended), true);

    const hub = harness.server.eventouchScreenHub;
    const limit = hub.settings.perProcessMax;
    const other = await world.screen(event, '다른 화면');
    hub.settings.perProcessMax = hub.stats().connections;
    try {
      // 프로세스가 가득 차도 같은 토큰의 새 연결은 가장 오래된 형제를 먼저 내보내고 자리를 얻는다(#12).
      const mark = opened.slice(1).map((stream) => stream.frames.length);
      const refreshed = await openStream(harness, token);
      opened.push(refreshed);
      assert.equal(refreshed.status, 200, 'a full token evicts its oldest sibling before the process cap is checked');
      await opened[1].waitFor((frame) => frame.event === 'bye', 1000, mark[0]);
      // 다른 토큰은 자리가 없어 503.
      const refused = await openStream(harness, other.token);
      assert.equal(refused.status, 503);
      assert.equal(refused.json.code, 'SCREEN_STREAM_LIMIT');
      // GET 폴백은 상한과 무관하게 열려 있다.
      assert.equal((await getScreen(harness, other.token)).status, 200);
    } finally {
      hub.settings.perProcessMax = limit;
    }
  } finally {
    for (const stream of opened) stream.close();
  }
});

test('drain sends bye to every stream and ends them so shutdown never waits on them', async () => {
  const event = await world.event({});
  const { token } = await world.screen(event, '종료 절차');
  const stream = await openStream(harness, token);
  try {
    await stream.waitFor((frame) => frame.event === 'state');
    harness.server.eventouchScreenHub.drain();
    const bye = await stream.waitFor((frame) => frame.event === 'bye', 1000);
    assert.equal(bye.data.reason, 'shutdown');
    await stream.waitEnd(1000);
    const refused = await openStream(harness, token);
    assert.equal(refused.status, 503, 'a draining server takes no new streams');
  } finally {
    stream.close();
    await harness.restartHttp();
  }
});

test('HT15: two screens on the same content carry the same scene hash; the unauthenticated stream has no write path', async () => {
  const event = await world.event({ people: people() });
  const a = await world.screen(event, '무대 왼쪽', { kind: 'rotation' });
  const b = await world.screen(event, '무대 오른쪽', { kind: 'rotation' });
  const [ra, rb] = [await getScreen(harness, a.token), await getScreen(harness, b.token)];
  assert.equal(ra.json.h, rb.json.h);
  assert.deepEqual(ra.json.board, rb.json.board);
  assert.notEqual(ra.json.screen.name, rb.json.screen.name);
  const before = await world.workspace(event);
  // 스트림 요청 본문이나 질의로 서버 상태를 바꿀 수 없다.
  const response = await requestJson(harness.baseUrl, `/api/public/screens/${a.token}?display=idle&set=quiz`, { method: 'GET' });
  assert.equal(response.status, 200);
  assert.deepEqual(await world.workspace(event), before);
});

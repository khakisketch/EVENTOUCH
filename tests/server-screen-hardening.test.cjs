'use strict';

// 슬라이스 A 검토 보강: 추첨 준비 스크린의 결과 따라가기(HT15), NOTIFY 필터·삭제·스키마, 느린 하트비트에서도 NOTIFY만으로
// 닫히는 해제·종료(HT18/RT-09), LISTEN 탐침, ping 독립, 첫 읽기 재시도, 보드 스로틀, 시각 경계(RT-06), 확인↔등록 사이 커밋(RT-03).
// 상태 변화는 실제 명령으로 일으킨다. 원시 SQL은 트리거·연결 자체를 시험하는 곳에만 쓴다(주석으로 표시).

const { test: nodeTest, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Client } = require('pg');
const {
  startScreenHarness, createWorld, getScreen, openStream, person, requestJson, until, sleep,
} = require('./helpers/screen-harness.cjs');
const { databaseUrl } = require('./helpers/postgres-api-server.cjs');
const { BOARD_KEYS } = require('../server/screen-projection');
const { requestRoute } = require('../server/request-observability.ts');

const test = databaseUrl ? nodeTest : (name, fn) => nodeTest(name, { skip: 'set EVENTOUCH_TEST_DATABASE_URL to an isolated PostgreSQL test database' }, fn);
const stateFrames = (stream, from = 0) => stream.frames.slice(from).filter((frame) => frame.event === 'state');
const names = ['홍길동', '김철', '이영희', '박민수', '최지우', '정다은'];
const people = () => names.map((name) => (id) => person(id, name));

let slow; // 하트비트 60초: 밀어 주기는 NOTIFY로만 가능하다
let slowWorld;
let fast; // 하트비트 250ms, 탐침 600ms
let fastWorld;

before(async () => {
  if (!databaseUrl) return;
  slow = await startScreenHarness({ heartbeatMs: 60000 });
  slowWorld = createWorld(slow);
  await slowWorld.init();
  fast = await startScreenHarness({ heartbeatMs: 250, probeTimeoutMs: 600, listenDownTickMs: 150, initialRetryMs: 100, listenBackoff: { backoffMinMs: 50, backoffMaxMs: 200 } });
  fastWorld = createWorld(fast);
  await fastWorld.init();
});
after(async () => {
  if (fast) await fast.close();
  if (slow) await slow.close();
});

// 추첨 프로그램 하나가 있는 행사: 참가자는 모두 입장 처리한다.
async function drawEvent(world, { quota = 3 } = {}) {
  const event = await world.event({ features: ['screen', 'draw'], people: people() });
  for (const who of event.participants) await world.scan(event, 'in1', who);
  const module = await world.run('manager', event, 'module.save', { type: 'draw', title: '무대 추첨' });
  assert.equal(module.status, 201, JSON.stringify(module.json));
  assert.equal((await world.run('manager', event, 'module.status', { id: module.json.module.id, status: 'OPEN' })).status, 200);
  const saved = await world.run('manager', event, 'draw.program.save', {
    name: '무대 프로그램', quota, moduleId: module.json.module.id, status: 'OPEN', eligibility: 'PERSON', overlap: 'PROGRAM', requireLuckyNumber: false,
    prizeTiers: [{ name: '일반', count: quota }],
  });
  assert.ok(saved.status >= 200 && saved.status < 300, JSON.stringify(saved.json));
  return { event, moduleId: module.json.module.id, programId: saved.json.program.id };
}

test('HT15/P1: two screens set to the same draw-ready program both show the result of one real draw.program.run, with identical h', async () => {
  const { event, moduleId, programId } = await drawEvent(fastWorld, { quota: 4 });
  const content = { kind: 'program', display: { type: 'draw', moduleId, ready: true, programId } };
  const a = await fastWorld.screen(event, '무대 왼쪽', content);
  const b = await fastWorld.screen(event, '무대 오른쪽', content);
  const [ra, rb] = [await getScreen(fast, a.token), await getScreen(fast, b.token)];
  assert.equal(ra.json.board.workspace.display.ready, true, 'before the draw the screen waits on the ready scene');
  assert.equal(ra.json.h, rb.json.h);
  const streams = [await openStream(fast, a.token), await openStream(fast, b.token)];
  try {
    for (const stream of streams) await stream.waitFor((frame) => frame.event === 'state');
    const displayBefore = (await fastWorld.workspace(event)).display;
    const run = await fastWorld.run('manager', event, 'draw.program.run', { id: programId, count: 2 });
    assert.equal(run.status, 200, JSON.stringify(run.json));
    assert.equal(run.json.display, undefined, 'no showOnScreen: the venue display is not touched');
    const winners = run.json.winners;
    const pushed = [];
    for (const stream of streams) {
      pushed.push(await stream.waitFor((frame) => frame.event === 'state' && frame.data.board.workspace.display.drawId, 3000));
    }
    for (const frame of pushed) {
      const display = frame.data.board.workspace.display;
      assert.equal(display.type, 'draw');
      assert.equal(display.moduleId, moduleId);
      assert.equal(display.ready, undefined);
    }
    assert.equal(pushed[0].data.h, pushed[1].data.h, 'both screens see the same scene');
    assert.deepEqual(pushed[0].data.board, pushed[1].data.board);
    const boardWorkspace = pushed[0].data.board.workspace;
    const result = boardWorkspace.modules.find((module) => module.id === moduleId).drawHistory.find((row) => row.id === boardWorkspace.display.drawId);
    assert.equal(result.winners.length, winners.length, 'the same winners the command returned');
    // 읽기(GET)도 같고, 이 투영은 작업공간의 display를 바꾸지 않으며 아무것도 시작하지 않는다(§6.3).
    assert.equal((await getScreen(fast, a.token)).json.h, pushed[0].data.h);
    assert.deepEqual((await fastWorld.workspace(event)).display, displayBefore);
    const listed = (await fastWorld.readScreens(event)).json.screens;
    assert.ok(listed.every((screen) => screen.content.display.ready === true), 'stored content stays "ready"');
    // 다음 추첨은 더 새 결과로 바뀐다. 내용을 다시 정하면(그 뒤의 결과만 따라간다) 이전 결과는 따라가지 않는다.
    const second = await fastWorld.run('manager', event, 'draw.program.run', { id: programId, count: 1 });
    assert.equal(second.status, 200, JSON.stringify(second.json));
    await streams[0].waitFor((frame) => frame.event === 'state' && frame.data.board.workspace.display.drawId !== boardWorkspace.display.drawId, 3000);
    const set = await fastWorld.run('manager', event, 'screen.content.set', {
      targets: [a.screen.id], expected: { [a.screen.id]: listed.find((screen) => screen.id === a.screen.id).revision }, content,
    });
    assert.equal(set.status, 200);
    assert.equal((await getScreen(fast, a.token)).json.board.workspace.display.ready, true, 'results older than the content are not followed');
  } finally {
    streams.forEach((stream) => stream.close());
  }
});

test('RT-06: a winner identity is revealed on the server clock: every screen gets the new scene without any commit', async () => {
  const { event, moduleId, programId } = await drawEvent(fastWorld, { quota: 2 });
  const screens = [await fastWorld.screen(event, '대형 1', { kind: 'follow' }), await fastWorld.screen(event, '대형 2', { kind: 'follow' })];
  const streams = [await openStream(fast, screens[0].token), await openStream(fast, screens[1].token)];
  try {
    for (const stream of streams) await stream.waitFor((frame) => frame.event === 'state');
    const mark = streams.map((stream) => stream.frames.length);
    const displayed = await fastWorld.run('manager', event, 'draw.program.run', { id: programId, count: 1, showOnScreen: true });
    assert.equal(displayed.status, 200, JSON.stringify(displayed.json));
    const winnerOf = (frame) => {
      const board = frame.data.board.workspace;
      return board.modules.find((module) => module.id === moduleId).drawHistory.find((row) => row.id === board.display.drawId).winners[0];
    };
    const hidden = [];
    for (let i = 0; i < streams.length; i += 1) hidden.push(await streams[i].waitFor((frame) => frame.event === 'state' && frame.data.board.workspace.display.drawId, 3000, mark[i]));
    assert.equal(winnerOf(hidden[0]).identityHidden, true);
    assert.equal(winnerOf(hidden[0]).name, '');
    assert.ok(hidden[0].data.nextEdgeAt > Date.now() - 500 && hidden[0].data.nextEdgeAt <= Date.now() + 3200, 'the next edge is the reveal time');
    const revealed = [];
    for (let i = 0; i < streams.length; i += 1) {
      revealed.push(await streams[i].waitFor((frame) => frame.event === 'state' && winnerOf(frame).identityHidden !== true, 6000, mark[i]));
    }
    assert.ok(names.includes(winnerOf(revealed[0]).name));
    assert.equal(revealed[0].data.h, revealed[1].data.h, 'the same decision for every screen');
    assert.equal(revealed[0].data.v, hidden[0].data.v, 'no commit was needed: same revision');
    assert.ok(revealed[0].data.t > hidden[0].data.t);
  } finally {
    streams.forEach((stream) => stream.close());
  }
});

test('follow mirrors the venue board exactly: its workspace deep-equals the BOARD_KEYS of the slug payload after a real display.set', async () => {
  const event = await fastWorld.event({ features: ['screen'] });
  const notice = await fastWorld.run('manager', event, 'notice.save', { title: '공지', body: '대형 화면 공지', published: true });
  assert.equal(notice.status, 201);
  const screen = await fastWorld.screen(event, '미러', { kind: 'follow' });
  const rotation = await fastWorld.screen(event, '순환', { kind: 'rotation' });
  const set = await fastWorld.run('manager', event, 'display.set', { type: 'notice', noticeId: notice.json.notice.id });
  assert.equal(set.status, 200, JSON.stringify(set.json));
  const slug = (await requestJson(fast.baseUrl, `/api/public/events/${event.slug}`)).json;
  const followed = (await getScreen(fast, screen.token)).json;
  const expected = {};
  for (const key of BOARD_KEYS) if (Object.hasOwn(slug.workspace, key)) expected[key] = slug.workspace[key];
  assert.deepEqual(followed.board.workspace, expected);
  assert.deepEqual(followed.board.event, slug.event);
  assert.equal(followed.board.workspace.display.type, 'notice');
  // 순환은 대형 화면을 따르지 않는다.
  const cycling = (await getScreen(fast, rotation.token)).json;
  assert.equal(cycling.board.workspace.display.type, 'idle');
  assert.deepEqual({ ...cycling.board.workspace, display: null }, { ...expected, display: null });
});

test('BOARD_KEYS covers every workspace key DisplayBoard.toBoard reads and only keys its workspace type declares', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'apps', 'web', 'app', 'screen', '[slug]', 'DisplayBoard.tsx'), 'utf8').replace(/\r\n/g, '\n');
  const start = source.indexOf('function toBoard(');
  assert.ok(start > 0);
  const end = source.indexOf('\n}\n', start);
  const body = source.slice(start, end);
  const read = new Set([...body.matchAll(/workspace\??\.(\w+)/g)].map((match) => match[1]));
  const typeStart = body.indexOf('workspace?: {');
  const typeEnd = body.indexOf('): BoardData');
  const declared = new Set([...body.slice(typeStart, typeEnd).matchAll(/^\s+(\w+)\?:/gm)].map((match) => match[1]));
  assert.ok(read.size >= 8 && declared.size >= 10, `scanned ${read.size} reads, ${declared.size} declared`);
  for (const key of read) assert.ok(BOARD_KEYS.includes(key), `toBoard reads workspace.${key}, so a pruned workspace must keep it`);
  for (const key of BOARD_KEYS) assert.ok(declared.has(key), `${key} is declared in toBoard's workspace type`);
});

test('request route templates never echo a token, whatever the shape', () => {
  const token = 'Tk0123456789_abcdefghijklmnopqrstuvwxyzABCDEF';
  for (const url of [
    `/api/public/screens/${token}`, `/api/public/screens/${token}/stream`, `/api/public/screens/${token}/alive?x=${token}`,
    `/api/public/screens/${token}/other`, `/api/public/screens/${token}/stream/extra`, `/api/public/screens/${token}%2F..`, '/api/public/screens/',
    `/api/public/screens/${token.slice(0, 20)}`,
  ]) {
    const route = requestRoute(url);
    assert.equal(route.includes(token.slice(0, 12)), false, `${url} -> ${route}`);
    assert.match(route, /^\/api\/public\/screens\/(:token(\/(stream|alive|:operation))?)?$/);
  }
  assert.equal(requestRoute(`/api/public/screens/${token}/stream`), '/api/public/screens/:token/stream');
});

// ---- NOTIFY 트리거 ----------------------------------------------------------------

async function listenOnChannel(schema) {
  const client = new Client({ connectionString: databaseUrl });
  await client.connect();
  const payloads = [];
  // 다른 시험 파일(다른 스키마)이 같은 채널로 보내는 알림은 모은다고 해도 이 시험과 무관하다.
  client.on('notification', (message) => { if (message.payload.startsWith(`${schema}:`)) payloads.push(message.payload); });
  await client.query('LISTEN eventouch_screen');
  return { client, payloads };
}

test('NOTIFY goes out only for events that have screens, only when the revision moved, and for a revoke made in the same transaction', async () => {
  const schema = (await fast.database.query('SELECT current_schema() AS schema')).rows[0].schema;
  const { client, payloads } = await listenOnChannel(schema);
  try {
    const plain = await fastWorld.event({ desks: false });
    const withScreen = await fastWorld.event({ desks: false });
    const made = await fastWorld.screen(withScreen, '알림', undefined);
    await until(() => payloads.some((payload) => payload === `${schema}:${withScreen.id}`), Boolean, { label: 'screen.create notify' });
    payloads.length = 0;
    // 스크린 없는 행사의 쓰기는 알리지 않는다. 있는 행사의 쓰기는 알린다.
    assert.equal((await fastWorld.run('manager', plain, 'notice.save', { title: '공지', body: '내용', published: false })).status, 201);
    assert.equal((await fastWorld.run('manager', withScreen, 'notice.save', { title: '공지', body: '내용', published: false })).status, 201);
    await until(() => payloads.length, (count) => count >= 1, { label: 'a notify for the event with a screen' });
    await sleep(150); // 알림이 오지 않음을 보이는 구간
    assert.ok(payloads.every((payload) => payload === `${schema}:${withScreen.id}`), `only the event with screens notifies: ${JSON.stringify(payloads)}`);
    assert.equal(payloads.some((payload) => payload.endsWith(`:${plain.id}`)), false);
    // 판이 바뀌지 않은 갱신(원시 SQL: 트리거의 WHEN 절을 직접 시험한다)은 알리지 않는다.
    payloads.length = 0;
    await fast.database.query('UPDATE event_workspaces SET updated_at = now() WHERE event_id = $1', [withScreen.id]);
    await fast.database.query('UPDATE events SET updated_at = now() WHERE id = $1', [withScreen.id]);
    await sleep(200);
    assert.deepEqual(payloads, [], 'no notify without a revision change');
    // 마지막 주소를 해제한 쓰기 자신도 알린다(같은 트랜잭션의 revoked_at).
    payloads.length = 0;
    assert.equal((await fastWorld.run('manager', withScreen, 'screen.revoke', { id: made.screen.id, expectedGeneration: 1 })).status, 200);
    await until(() => payloads.length, (count) => count >= 1, { label: 'revoke notify' });
    // 그 뒤(모든 주소가 이전 트랜잭션에서 해제됨)의 쓰기는 알리지 않는다.
    payloads.length = 0;
    assert.equal((await fastWorld.run('manager', withScreen, 'notice.save', { title: '또', body: '내용', published: false })).status, 201);
    await sleep(200);
    assert.deepEqual(payloads, []);
    // 삭제는 스크린이 없어도 항상 알린다(원시 SQL: 이 저장소에는 행사 삭제 명령이 없다).
    const doomed = await fastWorld.event({ desks: false });
    payloads.length = 0;
    await fast.database.query('DELETE FROM events WHERE id = $1', [doomed.id]);
    await until(() => payloads.some((payload) => payload === `${schema}:${doomed.id}`), Boolean, { label: 'delete notify' });
  } finally {
    await client.end();
  }
});

test('the trigger tags the table schema (TG_TABLE_SCHEMA), and the cheap guard is an index probe', async () => {
  const source = (await fast.database.query("SELECT prosrc FROM pg_proc WHERE proname = 'eventouch_screen_notify' AND pronamespace = current_schema()::regnamespace")).rows[0].prosrc;
  assert.match(source, /TG_TABLE_SCHEMA/);
  assert.equal(/current_schema\(\)/.test(source), false);
  assert.match(source, /transaction_timestamp\(\)/);
  const triggers = (await fast.database.query(
    `SELECT tgname, pg_get_triggerdef(oid) AS def FROM pg_trigger
      WHERE tgfoid = (SELECT oid FROM pg_proc WHERE proname = 'eventouch_screen_notify' AND pronamespace = current_schema()::regnamespace)
        AND NOT tgisinternal ORDER BY tgname`)).rows;
  assert.deepEqual(triggers.map((row) => row.tgname), ['event_workspaces_screen_notify', 'events_screen_notify', 'events_screen_notify_delete']);
  assert.ok(triggers.filter((row) => /UPDATE/.test(row.def)).every((row) => /revision IS DISTINCT FROM/.test(row.def)));
  assert.ok(/AFTER DELETE/.test(triggers[2].def));
  // 쓰기마다 치르는 값은 event_id 색인 탐색 하나다(작은 표에서도 계획이 색인을 고르도록 seqscan을 꺼서 본다).
  const client = await fast.database.pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL enable_seqscan = off');
    const plan = (await client.query(
      "EXPLAIN SELECT 1 FROM display_screen_tokens WHERE event_id = 'x' AND (revoked_at IS NULL OR revoked_at >= transaction_timestamp())")).rows.map((row) => row['QUERY PLAN']).join('\n');
    await client.query('ROLLBACK');
    assert.match(plan, /Index|Bitmap/, plan);
    assert.equal(/Seq Scan/.test(plan), false, plan);
  } finally {
    client.release();
  }
  const db = fs.readFileSync(path.join(__dirname, '..', 'server', 'db.js'), 'utf8');
  assert.match(db, /keepAliveInitialDelayMillis: LISTEN_KEEPALIVE_DELAY_MS/);
  assert.match(db, /LISTEN_KEEPALIVE_DELAY_MS = 10000/);
});

// ---- NOTIFY만으로 닫히는 스트림(하트비트 60초) -----------------------------------------

test('HT18/RT-09 on the NOTIFY path alone (heartbeat 60 s): revoke, reissue, delete and end close streams within 1 s', async () => {
  const event = await slowWorld.event({});
  const a = await slowWorld.screen(event, '해제');
  const b = await slowWorld.screen(event, '재발급');
  const c = await slowWorld.screen(event, '삭제');
  const d = await slowWorld.screen(event, '종료');
  const streams = {};
  for (const [key, screen] of Object.entries({ a, b, c, d })) {
    streams[key] = await openStream(slow, screen.token);
    await streams[key].waitFor((frame) => frame.event === 'state');
  }
  try {
    const within = async (stream, code, action) => {
      const answer = await action();
      const answeredAt = Date.now(); // 시간은 명령이 커밋돼 응답한 때부터 잰다(요청 처리 시간은 목표가 아니다)
      assert.equal(answer.status, 200, JSON.stringify(answer.json));
      const gone = await stream.waitFor((frame) => frame.event === 'gone', 3000);
      assert.equal(gone.data.code, code);
      assert.ok(gone.receivedAt - answeredAt < 1000, `closed within 1 s of the commit (${gone.receivedAt - answeredAt} ms)`);
      await stream.waitEnd(1000);
    };
    await within(streams.a, 'SCREEN_NOT_FOUND', () => slowWorld.run('manager', event, 'screen.revoke', { id: a.screen.id, expectedGeneration: 1 }));
    await within(streams.b, 'SCREEN_NOT_FOUND', () => slowWorld.run('manager', event, 'screen.reissue', { id: b.screen.id, expectedGeneration: 1 }));
    await within(streams.c, 'SCREEN_NOT_FOUND', () => slowWorld.run('manager', event, 'screen.delete', { ids: [c.screen.id], expected: { [c.screen.id]: 1 } }));
    assert.equal(streams.d.ended, false);
    await within(streams.d, 'SCREEN_EVENT_CLOSED', () => slowWorld.run('manager', event, 'event.stage', { stage: 'ENDED' }));
  } finally {
    Object.values(streams).forEach((stream) => stream.close());
  }
});

test('the events-only trigger closes streams (event row changes, workspace untouched) and an event DELETE does too', async () => {
  const ended = await slowWorld.event({ desks: false });
  const doomed = await slowWorld.event({ desks: false });
  const screens = [await slowWorld.screen(ended, '종료'), await slowWorld.screen(doomed, '삭제')];
  const [endedStream, doomedStream] = [await openStream(slow, screens[0].token), await openStream(slow, screens[1].token)];
  try {
    await endedStream.waitFor((frame) => frame.event === 'state');
    await doomedStream.waitFor((frame) => frame.event === 'state');
    // 원시 SQL: 행사 표만 바꾸는 쓰기 경로를 직접 시험한다(작업공간 표는 건드리지 않는다).
    const wsBefore = (await slow.database.query('SELECT revision FROM event_workspaces WHERE event_id = $1', [ended.id])).rows[0].revision;
    await slow.database.query(
      `UPDATE events SET payload = jsonb_set(payload, '{stage}', '"ENDED"'), revision = revision + 1 WHERE id = $1`, [ended.id]);
    assert.equal((await slow.database.query('SELECT revision FROM event_workspaces WHERE event_id = $1', [ended.id])).rows[0].revision, wsBefore);
    const gone = await endedStream.waitFor((frame) => frame.event === 'gone', 1500);
    assert.equal(gone.data.code, 'SCREEN_EVENT_CLOSED');
    await slow.database.query('DELETE FROM events WHERE id = $1', [doomed.id]);
    const deleted = await doomedStream.waitFor((frame) => frame.event === 'gone', 1500);
    assert.equal(deleted.data.code, 'SCREEN_NOT_FOUND');
  } finally {
    endedStream.close();
    doomedStream.close();
  }
});

// ---- 허브 동작 ------------------------------------------------------------------------

test('RT-03: a commit injected between the token check and the registration is in the first state the stream sends', async () => {
  const event = await fastWorld.event({});
  const { token, screen } = await fastWorld.screen(event, '틈');
  const hub = fast.server.eventouchScreenHub;
  let injected = null;
  hub.hooks.afterCheck = async () => {
    hub.hooks.afterCheck = null;
    injected = await fastWorld.run('manager', event, 'screen.content.set', { targets: [screen.id], expected: { [screen.id]: 1 }, content: { kind: 'attendance' } });
  };
  const stream = await openStream(fast, token);
  try {
    assert.equal(injected && injected.status, 200, 'the hook ran between the check and open');
    const first = await stream.waitFor((frame) => frame.event === 'state');
    assert.equal(first.data.screen.kind, 'attendance', 'the first frame already carries the injected commit');
    assert.equal(first.data.v, (await getScreen(fast, token)).json.v);
    assert.equal(await stream.expectNone((frame) => frame.event === 'state' && frame.data.screen.kind !== 'attendance', 300, 0), null);
  } finally {
    hub.hooks.afterCheck = null;
    stream.close();
  }
});

test('a failed first read does not leave the stream without state: it is retried on its own', async () => {
  const event = await fastWorld.event({});
  const { token } = await fastWorld.screen(event, '재시도');
  const original = fast.database.query.bind(fast.database);
  let failures = 0;
  fast.database.query = (text, values) => {
    if (failures < 2 && String(text).includes('array_agg(t.token_hash)')) { failures += 1; return Promise.reject(new Error('synthetic read failure')); }
    return original(text, values);
  };
  const realWrite = process.stderr.write.bind(process.stderr);
  process.stderr.write = (chunk, ...rest) => (String(chunk).includes('screen reload failed') ? true : realWrite(chunk, ...rest));
  let stream;
  try {
    stream = await openStream(fast, token);
    assert.equal(stream.status, 200);
    const first = await stream.waitFor((frame) => frame.event === 'state', 4000);
    assert.equal(first.data.screen.name, '재시도');
    assert.equal(failures, 2, 'the first two reads failed');
  } finally {
    fast.database.query = original;
    process.stderr.write = realWrite;
    if (stream) stream.close();
  }
});

test('event state is not kept for an event without streams', async () => {
  const event = await fastWorld.event({});
  const { token } = await fastWorld.screen(event, '정리');
  const hub = fast.server.eventouchScreenHub;
  const before = hub.stats().eventStates;
  const stream = await openStream(fast, token);
  await stream.waitFor((frame) => frame.event === 'state');
  assert.equal(hub.stats().eventStates, before + 1);
  stream.close();
  await until(() => hub.stats().eventStates, (count) => count === before, { label: 'event state released' });
  // 연결이 끝난 뒤 늦게 오는 NOTIFY·판 확인이 상태를 다시 만들지 않는다.
  assert.equal((await fastWorld.run('manager', event, 'notice.save', { title: '늦은 쓰기', body: '내용', published: false })).status, 201);
  await sleep(500); // 하트비트 두 번: 상태가 되살아나지 않음을 보이는 구간
  assert.equal(hub.stats().eventStates, before);
});

test('pings keep their own cadence while the version check is stuck on a slow database', async () => {
  const event = await fastWorld.event({});
  const { token } = await fastWorld.screen(event, '핑');
  const original = fast.database.query.bind(fast.database);
  fast.database.query = (text, values) => {
    if (String(text).includes('ANY($1::text[])') && String(text).includes('e.revision AS er')) return sleep(1500).then(() => original(text, values));
    return original(text, values);
  };
  const stream = await openStream(fast, token);
  try {
    await stream.waitFor((frame) => frame.event === 'state');
    const from = stream.frames.length;
    const startedAt = Date.now();
    await until(() => stream.frames.slice(from).filter((frame) => frame.event === 'ping').length, (count) => count >= 6, { timeoutMs: 4000, label: 'six pings' });
    // 판 확인이 1.5초씩 걸려도 ping은 하트비트(250ms) 간격으로 온다.
    assert.ok(Date.now() - startedAt < 2500, `six pings in ${Date.now() - startedAt} ms`);
    const stamps = stream.frames.slice(from).filter((frame) => frame.event === 'ping').map((frame) => frame.data.t);
    for (let i = 1; i < stamps.length; i += 1) assert.ok(stamps[i] - stamps[i - 1] < 600, `gap ${stamps[i] - stamps[i - 1]} ms`);
  } finally {
    fast.database.query = original;
    stream.close();
  }
});

test('a LISTEN connection that stays open but delivers nothing is found by the self-probe and replaced', async () => {
  const event = await fastWorld.event({});
  const { token, screen } = await fastWorld.screen(event, '탐침');
  const hub = fast.server.eventouchScreenHub;
  const stream = await openStream(fast, token);
  const originalQuery = fast.database.query.bind(fast.database);
  try {
    await stream.waitFor((frame) => frame.event === 'state');
    assert.equal(hub.stats().listening, true);
    const failuresBefore = hub.stats().probeFailures;
    const poolProbes = [];
    fast.database.query = (text, values) => { if (String(values && values[1] || '').startsWith('probe')) poolProbes.push(values); return originalQuery(text, values); };
    hub.hooks.swallowNotify = true; // 연결은 살아 있지만 알림이 오지 않는다
    await until(() => hub.stats().probeFailures, (count) => count > failuresBefore, { timeoutMs: 4000, label: 'probe failure' });
    // LISTEN이 끊긴 것으로 보는 동안에도 변경은 판 확인으로 도착한다.
    const mark = stream.frames.length;
    assert.equal((await fastWorld.run('manager', event, 'screen.content.set', { targets: [screen.id], expected: { [screen.id]: 1 }, content: { kind: 'attendance' } })).status, 200);
    await stream.waitFor((frame) => frame.event === 'state' && frame.data.screen.kind === 'attendance', 3000, mark);
    // 연결이 정상으로 돌아오면 탐침이 통과하고 다시 NOTIFY 경로가 쓰인다.
    hub.hooks.swallowNotify = false;
    await until(() => hub.stats().listening, Boolean, { timeoutMs: 4000, label: 'listening again' });
    // 알림을 삼키던 동안 보낸 탐침이 아직 시간 초과로 실패할 수 있다. 실패 수가 한 탐침 시간(600ms)보다 긴 동안 그대로가 되면 안정된 것이다.
    let settled = -1;
    await until(async () => {
      const seen = hub.stats().probeFailures;
      const stable = seen === settled;
      settled = seen;
      if (!stable) await sleep(800);
      return stable;
    }, Boolean, { timeoutMs: 8000, stepMs: 10, label: 'probe failures settle' });
    await sleep(900); // 탐침이 몇 번 더 통과해도 실패가 늘지 않음을 보이는 구간
    assert.equal(hub.stats().probeFailures, settled);
    assert.equal(hub.stats().listening, true);
    assert.deepEqual(poolProbes, [], 'the probe never goes through the shared pool');
  } finally {
    fast.database.query = originalQuery;
    hub.hooks.swallowNotify = false;
    stream.close();
  }
});

test('board scenes are throttled per connection (leading + trailing) while check-in and attendance scenes stay immediate', async () => {
  const event = await fastWorld.event({ people: people() });
  const board = await fastWorld.screen(event, '대형', { kind: 'follow' });
  const attendance = await fastWorld.screen(event, '현황', { kind: 'attendance' });
  const hub = fast.server.eventouchScreenHub;
  hub.settings.boardThrottleMs = 900;
  const boardStream = await openStream(fast, board.token);
  const attendanceStream = await openStream(fast, attendance.token);
  try {
    await boardStream.waitFor((frame) => frame.event === 'state');
    await attendanceStream.waitFor((frame) => frame.event === 'state');
    await sleep(950); // 연결 직후의 첫 전송이 스로틀 창을 벗어나게 한다
    const mark = boardStream.frames.length;
    const commits = [];
    for (let i = 1; i <= 4; i += 1) {
      assert.equal((await fastWorld.run('manager', event, 'notice.save', { title: `공지 ${i}`, body: '내용', published: true })).status, 201);
      commits.push(Date.now());
    }
    const leading = await boardStream.waitFor((frame) => frame.event === 'state', 2000, mark);
    assert.ok(leading.data.board.workspace.notices.length >= 1);
    const last = await boardStream.waitFor((frame) => frame.event === 'state' && frame.data.board.workspace.notices.length === 4, 4000, mark);
    const frames = stateFrames(boardStream, mark);
    assert.equal(last.data.board.workspace.notices.length, 4, 'the trailing frame carries the final state');
    // 명령이 느려도 성립하는 확인: 연속한 두 프레임은 스로틀 창(900ms, 타이머 오차 포함 800ms) 이상 떨어져 있고,
    // 프레임 수는 커밋이 걸쳐 있던 창의 수를 넘지 않는다.
    for (let i = 1; i < frames.length; i += 1) assert.ok(frames[i].receivedAt - frames[i - 1].receivedAt >= 800, `frames ${i - 1}/${i} are ${frames[i].receivedAt - frames[i - 1].receivedAt} ms apart`);
    const span = commits[commits.length - 1] - commits[0];
    assert.ok(frames.length <= Math.floor(span / 800) + 2, `${frames.length} frames for commits spanning ${span} ms`);
    // 현황 스크린은 스로틀이 없다: 직전 전송 직후의 변경도 바로 나간다.
    const aMark = attendanceStream.frames.length;
    await fastWorld.scan(event, 'in1', event.participants[0]);
    await attendanceStream.waitFor((frame) => frame.event === 'state' && frame.data.attendance.inside === 1, 700, aMark);
    const aMark2 = attendanceStream.frames.length;
    const scanAt = Date.now();
    await fastWorld.scan(event, 'in1', event.participants[1]);
    await attendanceStream.waitFor((frame) => frame.event === 'state' && frame.data.attendance.inside === 2, 700, aMark2);
    assert.ok(Date.now() - scanAt < 700, 'attendance is never held back by the board throttle');
  } finally {
    hub.settings.boardThrottleMs = 0;
    boardStream.close();
    attendanceStream.close();
  }
});

test('RT-06: the timed reveal is not held back by the board throttle: a screen that just got a frame reveals together with the others', async () => {
  const { event, programId } = await drawEvent(fastWorld, { quota: 2 });
  const [screenB, screenA] = [await fastWorld.screen(event, '대형 B', { kind: 'follow' }), await fastWorld.screen(event, '대형 A', { kind: 'follow' })];
  const hub = fast.server.eventouchScreenHub;
  hub.settings.boardThrottleMs = 1000;
  const streamB = await openStream(fast, screenB.token);
  let streamA = null;
  try {
    await streamB.waitFor((frame) => frame.event === 'state');
    await sleep(1050); // B의 첫 전송이 스로틀 창을 벗어난다
    const mark = streamB.frames.length;
    const displayed = await fastWorld.run('manager', event, 'draw.program.run', { id: programId, count: 1, showOnScreen: true });
    assert.equal(displayed.status, 200, JSON.stringify(displayed.json));
    const hidden = await streamB.waitFor((frame) => frame.event === 'state' && frame.data.board.workspace.display.drawId, 3000, mark);
    // A는 공개 시각 450ms 전에 붙는다: A만 직전에 프레임을 받은 연결이 된다(스로틀이 시각 경계를 늦추면 A만 늦게 공개된다).
    const wait = hidden.data.nextEdgeAt - 450 - Date.now();
    assert.ok(wait > 0, `the reveal is still ahead (${wait} ms)`);
    await sleep(wait);
    streamA = await openStream(fast, screenA.token);
    const revealedOf = (stream) => stream.waitFor((frame) => frame.event === 'state' && frame.data.board.workspace.display.drawId && !JSON.stringify(frame.data.board.workspace.modules).includes('"identityHidden":true'), 6000);
    const [revealedA, revealedB] = await Promise.all([revealedOf(streamA), revealedOf(streamB)]);
    const spread = Math.abs(revealedA.receivedAt - revealedB.receivedAt);
    assert.ok(spread < 200, `both screens reveal together (${spread} ms apart)`);
  } finally {
    hub.settings.boardThrottleMs = 0;
    streamB.close();
    if (streamA) streamA.close();
  }
});

test('draw-ready follow goes back to the ready scene when every winner of the newest result is cancelled', async () => {
  const { event, moduleId, programId } = await drawEvent(fastWorld, { quota: 3 });
  const screen = await fastWorld.screen(event, '취소', { kind: 'program', display: { type: 'draw', moduleId, ready: true, programId } });
  const stream = await openStream(fast, screen.token);
  try {
    await stream.waitFor((frame) => frame.event === 'state');
    const run = await fastWorld.run('manager', event, 'draw.program.run', { id: programId, count: 1 });
    assert.equal(run.status, 200, JSON.stringify(run.json));
    await stream.waitFor((frame) => frame.event === 'state' && frame.data.board.workspace.display.drawId, 3000);
    const cancelled = await fastWorld.run('manager', event, 'draw.program.cancel-winner', { id: programId, winnerIndex: 0 });
    assert.equal(cancelled.status, 200, JSON.stringify(cancelled.json));
    const back = await stream.waitFor((frame) => frame.event === 'state' && frame.data.board.workspace.display.ready === true && !frame.data.board.workspace.display.drawId, 3000);
    assert.equal(back.data.board.workspace.display.type, 'draw');
    assert.equal((await getScreen(fast, screen.token)).json.board.workspace.display.ready, true);
  } finally {
    stream.close();
  }
});

test('the trigger finds display_screen_tokens in its own schema, whatever search_path the writing session has', async () => {
  const schema = (await fast.database.query('SELECT current_schema() AS schema')).rows[0].schema;
  const event = await fastWorld.event({ desks: false });
  await fastWorld.screen(event, '경로');
  const { client: listener, payloads } = await listenOnChannel(schema);
  const writer = new Client({ connectionString: databaseUrl });
  await writer.connect();
  try {
    // 원시 SQL: 다른 search_path를 가진 세션의 쓰기(이 세션은 display_screen_tokens를 이름만으로 찾을 수 없다).
    await writer.query('SET search_path TO pg_catalog');
    await writer.query(`UPDATE "${schema}".events SET payload = payload, revision = revision + 1 WHERE id = $1`, [event.id]);
    await until(() => payloads.some((payload) => payload === `${schema}:${event.id}`), Boolean, { label: 'notify from a session with another search_path' });
  } finally {
    await writer.end();
    await listener.end();
  }
});

test('RT-03: a commit made while the first read is in flight is followed by a newer state', async () => {
  const event = await fastWorld.event({});
  const { token, screen } = await fastWorld.screen(event, '읽는 중');
  const original = fast.database.query.bind(fast.database);
  let injected = null;
  fast.database.query = async (text, values) => {
    const result = await original(text, values);
    if (!injected && String(text).includes('array_agg(t.token_hash)')) {
      // 읽기는 끝났지만 아직 허브에 닿기 전: 이 읽기가 본 것보다 새로운 커밋이 생긴다.
      injected = fastWorld.run('manager', event, 'screen.content.set', { targets: [screen.id], expected: { [screen.id]: 1 }, content: { kind: 'attendance' } });
      assert.equal((await injected).status, 200);
    }
    return result;
  };
  let stream;
  try {
    stream = await openStream(fast, token);
    const last = await stream.waitFor((frame) => frame.event === 'state' && frame.data.screen.kind === 'attendance', 4000);
    const versions = stateFrames(stream).map((frame) => frame.data.v);
    assert.ok(injected, 'the commit was injected during the first read');
    assert.deepEqual(versions, [...versions].sort((x, y) => x - y), 'versions never go backwards');
    assert.equal(last.data.v, (await getScreen(fast, token)).json.v, 'the stream ends on the latest version');
  } finally {
    fast.database.query = original;
    if (stream) stream.close();
  }
});

test('a probe that comes back clears probeDown on its own (no reconnect needed)', async () => {
  const event = await fastWorld.event({});
  const { token } = await fastWorld.screen(event, '탐침 복구');
  const hub = fast.server.eventouchScreenHub;
  const stream = await openStream(fast, token);
  try {
    await stream.waitFor((frame) => frame.event === 'state');
    hub.hooks.noDrop = true;
    hub.hooks.swallowNotify = true;
    await until(() => hub.stats().listening, (listening) => listening === false, { label: 'probe timeout marks LISTEN down', timeoutMs: 4000 });
    hub.hooks.swallowNotify = false;
    await until(() => hub.stats().listening, Boolean, { label: 'a returning probe clears probeDown', timeoutMs: 4000 });
  } finally {
    hub.hooks.noDrop = false;
    hub.hooks.swallowNotify = false;
    stream.close();
  }
});

'use strict';

// 데스크별 출력과 행사 공용 현황(HT07·HT08, RT-05): 스캔은 실제 check.scan 명령으로만 만든다.

const { test: nodeTest, before, after } = require('node:test');
const assert = require('node:assert/strict');
const {
  startScreenHarness, createWorld, getScreen, openStream, person, requestJson, checkKey,
} = require('./helpers/screen-harness.cjs');
const { databaseUrl } = require('./helpers/postgres-api-server.cjs');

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

const people = () => ['홍길동', '김철', '이영희', '박민수', '최지우', '정다은'].map((name) => (id) => person(id, name));

async function contentOf(event, screen, content) {
  const set = await world.run('manager', event, 'screen.content.set', {
    targets: [screen.screen.id], expected: { [screen.screen.id]: screen.screen.revision }, content,
  });
  assert.equal(set.status, 200, JSON.stringify(set.json));
}

test('HT07: scans at desk 1 show on screen 1 only; screen 2 gets no event and no row', async () => {
  const event = await world.event({ people: people() });
  const [p1, p2] = event.participants;
  const s1 = await world.screen(event, '입구 A', { kind: 'checkins', deskId: event.desks.in1, showSeconds: 30 });
  const s2 = await world.screen(event, '입구 B', { kind: 'checkins', deskId: event.desks.in2, showSeconds: 30 });
  const lobby = await world.screen(event, '퇴장', { kind: 'checkins', deskId: event.desks.out, showSeconds: 30 });

  const stream1 = await openStream(harness, s1.token);
  const stream2 = await openStream(harness, s2.token);
  try {
    await stream1.waitFor((frame) => frame.event === 'state');
    await stream2.waitFor((frame) => frame.event === 'state');
    const mark1 = stream1.frames.length;
    const mark2 = stream2.frames.length;

    const scanned = await world.scan(event, 'in1', p1);
    const checkId = scanned.json.checkId;
    const pushed = await stream1.waitFor((frame) => frame.event === 'state', 2000, mark1);
    assert.equal(pushed.data.checkins.items.length, 1);
    const [item] = pushed.data.checkins.items;
    assert.equal(item.key, checkKey(checkId), 'the item is the committed check, keyed by a hash of its id');
    assert.notEqual(item.key, checkId, 'the command id is never exposed');
    assert.equal(item.action, 'IN');
    assert.equal(item.expiresAt - item.at, 30000);
    assert.equal(item.name, undefined, 'default policy: no name');
    assert.equal(item.company, undefined);
    assert.equal(item.reentry, undefined);
    const stray = await stream2.expectNone((frame) => frame.event === 'state', 700, mark2);
    assert.equal(stray, null, 'desk 1 events never reach desk 2\'s screen');

    // 조회도 마찬가지.
    assert.equal((await getScreen(harness, s1.token)).json.checkins.items.length, 1);
    assert.deepEqual((await getScreen(harness, s2.token)).json.checkins.items, []);
    assert.deepEqual((await getScreen(harness, lobby.token)).json.checkins.items, []);
    assert.equal((await getScreen(harness, s2.token)).json.checkins.desk.name, '입구 B');

    // 데스크 2 스캔은 화면 2에만.
    const mark1b = stream1.frames.length;
    await world.scan(event, 'in2', p2);
    await stream2.waitFor((frame) => frame.event === 'state' && frame.data.checkins.items.length === 1, 2000, mark2);
    assert.equal(await stream1.expectNone((frame) => frame.event === 'state', 600, mark1b), null);
  } finally {
    stream1.close();
    stream2.close();
  }
});

test('모든 출입구: 들어온 사람과 나간 사람이 한 TV에 함께 나오고, 내리면 그 전에 나오던 화면이다', async () => {
  const event = await world.event({ people: people() });
  const [p1, p2] = event.participants;
  const lobby = await world.screen(event, '로비 TV', { kind: 'checkins', deskId: 'all', showSeconds: 30 });
  const waiting = (await getScreen(harness, lobby.token)).json.checkins;
  assert.deepEqual(waiting, { desk: { name: '', action: 'ALL' }, items: [] });
  await world.scan(event, 'in1', p1);
  await world.scan(event, 'in2', p2);
  await world.scan(event, 'out', p1);
  const shown = (await getScreen(harness, lobby.token)).json.checkins.items;
  assert.deepEqual(shown.map((item) => item.action), ['OUT', 'IN', 'IN'], 'newest first, both directions, both entrances');
  assert.equal(shown.some((item) => 'name' in item), false, 'default policy: no name');
  const revision = (await world.readScreens(event)).json.screens[0].revision;
  const drop = (expected, content) => world.run('manager', event, 'screen.content.set', { targets: [lobby.screen.id], expected: { [lobby.screen.id]: expected }, content });
  assert.equal((await drop(revision, { kind: 'base', of: 'welcome' })).status, 400);
  const lowered = await drop(revision, { kind: 'base', of: 'checkins' });
  assert.equal(lowered.status, 200, JSON.stringify(lowered.json));
  assert.equal((await getScreen(harness, lobby.token)).json.screen.kind, 'welcome');
  const again = await drop(lowered.json.results[0].revision, { kind: 'base', of: 'checkins' });
  assert.deepEqual(again.json.results, [{ id: lobby.screen.id, applied: true, revision: lowered.json.results[0].revision }], 'nothing left to take down is not an error and changes nothing');
});

test('RT-05: up to three items, newest first, re-entry marked; OUT shows on the exit desk only', async () => {
  const event = await world.event({ people: people() });
  const [p1, p2, p3, p4] = event.participants;
  const s1 = await world.screen(event, '입구 A', { kind: 'checkins', deskId: event.desks.in1, showSeconds: 30 });
  const exit = await world.screen(event, '퇴장', { kind: 'checkins', deskId: event.desks.out, showSeconds: 30 });
  const checkIds = [];
  for (const who of [p1, p2, p3, p4]) checkIds.push((await world.scan(event, 'in1', who)).json.checkId);
  const read = (await getScreen(harness, s1.token)).json.checkins.items;
  assert.equal(read.length, 3, 'three at most');
  assert.deepEqual(read.map((item) => item.key), checkIds.slice(1).reverse().map(checkKey), 'newest first; the oldest one dropped');
  for (let i = 1; i < read.length; i += 1) assert.ok(read[i - 1].at >= read[i].at);

  const out = (await world.scan(event, 'out', p1)).json.checkId;
  const exited = (await getScreen(harness, exit.token)).json.checkins.items;
  assert.deepEqual(exited.map((item) => [item.key, item.action]), [[checkKey(out), 'OUT']]);
  assert.equal(exited[0].reentry, undefined, 'only an entry can be a re-entry');
  // 같은 사람이 다시 들어오면 재입장 표시.
  const again = (await world.scan(event, 'in1', p1)).json.checkId;
  const after = (await getScreen(harness, s1.token)).json.checkins.items;
  assert.equal(after[0].key, checkKey(again));
  assert.equal(after[0].reentry, true);
  assert.equal(after.slice(1).every((item) => item.reentry === undefined), true);
});

test('an item expires after its display window and the stream clears it without any new commit', async () => {
  const event = await world.event({ people: people() });
  const screen = await world.screen(event, '짧은 표시', { kind: 'checkins', deskId: event.desks.in1, showSeconds: 5 });
  const stream = await openStream(harness, screen.token);
  try {
    await stream.waitFor((frame) => frame.event === 'state');
    const mark = stream.frames.length;
    const scannedAt = Date.now();
    await world.scan(event, 'in1', event.participants[0]);
    const shown = await stream.waitFor((frame) => frame.event === 'state' && frame.data.checkins.items.length === 1, 2000, mark);
    assert.ok(shown.data.nextEdgeAt > scannedAt && shown.data.nextEdgeAt - scannedAt <= 5500, 'the next edge is the item expiry');
    // 표시 시간이 지나면 서버가 같은 판으로 다시 계산해 빈 장면을 보낸다(만료는 숨김이지 누락이 아니다).
    const cleared = await stream.waitFor((frame) => frame.event === 'state' && frame.data.checkins.items.length === 0, 7000, mark + 1);
    assert.equal(cleared.data.v, shown.data.v, 'same revision, later time');
    assert.ok(cleared.data.t > shown.data.t);
    assert.notEqual(cleared.data.h, shown.data.h);
    assert.equal(cleared.data.nextEdgeAt, null);
    assert.deepEqual((await getScreen(harness, screen.token)).json.checkins.items, []);
  } finally {
    stream.close();
  }
});

test('HT08: attendance equals checkinStats and the console /checkin-stats; re-scans and cancelled people do not skew it', async () => {
  const event = await world.event({ people: people() });
  const [p1, p2, p3] = event.participants;
  const lobby = await world.screen(event, '로비', { kind: 'attendance' });
  const read = async () => (await getScreen(harness, lobby.token)).json.attendance;
  const stats = async () => (await requestJson(harness.baseUrl, `/api/events/${event.id}/checkin-stats`, { cookie: world.cookies.manager })).json;
  const same = async () => {
    const a = await read();
    const s = await stats();
    assert.deepEqual([a.inside, a.cumulative, a.exited, a.total], [s.inside, s.cumulative, s.exited, s.total]);
    return a;
  };
  let attendance = await same();
  assert.deepEqual([attendance.inside, attendance.cumulative, attendance.exited, attendance.total], [0, 0, 0, 6]);
  await world.scan(event, 'in1', p1);
  await world.scan(event, 'in2', p2);
  await world.scan(event, 'in1', p3);
  attendance = await same();
  assert.deepEqual([attendance.inside, attendance.cumulative, attendance.exited], [3, 3, 0]);
  await world.scan(event, 'out', p2);
  attendance = await same();
  assert.deepEqual([attendance.inside, attendance.cumulative, attendance.exited], [2, 3, 1]);
  await world.scan(event, 'in1', p2);
  attendance = await same();
  assert.deepEqual([attendance.inside, attendance.cumulative, attendance.exited], [3, 3, 0], 're-entry does not count twice');
  // 중복 스캔은 거절되고 집계는 그대로다.
  const dup = await world.run('manager', event, 'check.scan', { deskId: event.desks.in1, ticket: p1.ticket });
  assert.equal(dup.status, 409);
  attendance = await same();
  assert.equal(attendance.inside, 3);
  // 취소한 참가자는 전체 인원에서 빠진다.
  const cancelled = await world.run('manager', event, 'participant.status', { id: event.participants[5].id, status: 'CANCELLED' });
  assert.equal(cancelled.status, 200, JSON.stringify(cancelled.json));
  attendance = await same();
  assert.equal(attendance.total, 5);
  assert.deepEqual(Object.keys(attendance).sort(), ['cumulative', 'exited', 'inside', 'total', 'updatedAt']);
  assert.ok(Date.parse(attendance.updatedAt) > 0);
  // 같은 스크린이 데스크 화면으로 바뀌면 현황 값은 사라진다(장면 하나만 보낸다).
  await contentOf(event, { screen: (await world.readScreens(event)).json.screens[0] }, { kind: 'checkins', deskId: event.desks.in1 });
  const swapped = (await getScreen(harness, lobby.token)).json;
  assert.equal(swapped.attendance, undefined);
  assert.ok(swapped.checkins);
});

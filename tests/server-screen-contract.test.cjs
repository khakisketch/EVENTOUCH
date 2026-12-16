'use strict';

// 스냅샷 계약 고정(tests/fixtures/screen-snapshot.*.json): 독립 스크린이 받는 JSON의 모양(키와 값 종류)을 못박는다.
// 클라이언트(slice B)와 서버가 같은 계약을 보게 하는 기준이다. 키가 늘거나 줄면 이 시험이 깨진다.
// 고정 파일을 다시 만들 때만: SCREEN_SNAPSHOT_WRITE=1

const { test: nodeTest, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  startScreenHarness, createWorld, getScreen, shapeOf, person,
} = require('./helpers/screen-harness.cjs');
const { databaseUrl } = require('./helpers/postgres-api-server.cjs');
const { BOARD_KEYS } = require('../server/screen-projection');

const test = databaseUrl ? nodeTest : (name, fn) => nodeTest(name, { skip: 'set EVENTOUCH_TEST_DATABASE_URL to an isolated PostgreSQL test database' }, fn);
const FIXTURES = path.join(__dirname, 'fixtures');
let harness;
let world;

before(async () => {
  if (!databaseUrl) return;
  harness = await startScreenHarness();
  world = createWorld(harness);
  await world.init();
});
after(async () => { if (harness) await harness.close(); });

function frozen(name, body) {
  const file = path.join(FIXTURES, `screen-snapshot.${name}.json`);
  const shape = shapeOf(body);
  if (process.env.SCREEN_SNAPSHOT_WRITE === '1') {
    fs.mkdirSync(FIXTURES, { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify(shape, null, 2)}\n`);
  }
  assert.deepEqual(shape, JSON.parse(fs.readFileSync(file, 'utf8')), `snapshot shape: ${name}`);
}

const ENVELOPE = ['h', 'nextEdgeAt', 'screen', 'serverTimeMs', 't', 'v'];

test('the snapshot envelope and every scene shape are frozen', async () => {
  const event = await world.event({
    people: ['홍길동', '김철'].map((name) => (id) => person(id, name)),
    extraWorkspace: {
      program: [{ id: 'pg1', title: '개회사', date: '2026-12-20', start: '09:30', end: '10:00', place: '대강당', description: '', published: true, version: 1 }],
    },
  });
  const welcome = await world.screen(event, '환영', { kind: 'welcome' });
  const desk = await world.screen(event, '입구', { kind: 'checkins', deskId: event.desks.in1, showSeconds: 30 });
  const attendance = await world.screen(event, '현황', { kind: 'attendance' });
  const timetable = await world.screen(event, '시간표', { kind: 'timetable' });
  const follow = await world.screen(event, '대형', { kind: 'follow' });
  const rotation = await world.screen(event, '순환', { kind: 'rotation' });
  await world.scan(event, 'in1', event.participants[0]);
  assert.equal((await world.run('manager', event, 'notice.save', { title: '안내', body: '입장 안내', published: true })).status, 201);

  const bodies = {};
  for (const [key, screen] of Object.entries({ welcome, checkins: desk, attendance, timetable, follow, rotation })) {
    const read = await getScreen(harness, screen.token);
    assert.equal(read.status, 200, key);
    const { json } = read;
    for (const name of ENVELOPE) assert.ok(Object.hasOwn(json, name), `${key} has ${name}`);
    assert.equal(json.status, 'ok');
    bodies[key] = json;
  }
  assert.equal(bodies.checkins.checkins.items.length, 1);
  frozen('welcome', bodies.welcome);
  frozen('checkins', bodies.checkins);
  frozen('attendance', bodies.attendance);
  frozen('timetable', bodies.timetable);
  // 시간표 조각은 행사 날짜를 싣는다: 날짜 없는 세션의 '진행 중'과 다른 날 세션의 MM-DD를 화면이 가릴 수 있어야 한다.
  assert.equal(bodies.timetable.timetable.date, bodies.welcome.welcome.date);
  assert.match(bodies.timetable.timetable.date, /^\d{4}-\d{2}-\d{2}$/);
  frozen('follow', bodies.follow);
  frozen('rotation', bodies.rotation);

  // 대기 화면과 오류 응답.
  const draft = await world.event({ stage: 'DRAFT', desks: false });
  const standby = await world.screen(draft, '대기', { kind: 'welcome' });
  frozen('standby', (await getScreen(harness, standby.token)).json);
  const missing = await getScreen(harness, 'x'.repeat(43));
  frozen('error-not-found', missing.json);
  assert.equal(missing.status, 404);
  const ended = await world.event({});
  const closing = await world.screen(ended, '종료', { kind: 'welcome' });
  await world.run('manager', ended, 'event.stage', { stage: 'ENDED' });
  const closed = await getScreen(harness, closing.token);
  assert.equal(closed.status, 410);
  frozen('error-closed', closed.json);
});

test('the board scene carries only the keys the venue screen needs (BOARD_KEYS matches the source)', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'server', 'screen-projection.js'), 'utf8');
  assert.ok(Array.isArray(BOARD_KEYS) && BOARD_KEYS.length > 3 && Object.isFrozen(BOARD_KEYS));
  // 개인정보 키가 보드 키로 새 들어오지 않게 한다.
  for (const forbidden of ['participants', 'checks', 'payments', 'responses', 'audit', 'screens', 'screenPublic', 'assignments']) {
    assert.equal(BOARD_KEYS.includes(forbidden), false, `${forbidden} is not a board key`);
  }
  // toBoard는 BOARD_KEYS만 복사한다.
  assert.match(source, /for \(const key of BOARD_KEYS\)/);
});

'use strict';

// 공개 스크린 개인정보(HT17, H14): 기본 비공개, 마스킹·전체·소속 설정, 금지 필드는 어떤 응답에도 없다.
// GET 본문과 SSE 프레임을 모두 전수 검사한다. 상태는 실제 명령(스캔·정정·삭제·정책)으로 만든다.

const { test: nodeTest, before, after } = require('node:test');
const assert = require('node:assert/strict');
const {
  startScreenHarness, createWorld, getScreen, openStream, person, sleep, everyString, insertAssignment, requestJson, checkKey,
} = require('./helpers/screen-harness.cjs');
const { databaseUrl } = require('./helpers/postgres-api-server.cjs');
const { maskName } = require('../server/screen-projection');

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

test('maskName: Korean keeps first and last, Latin keeps the first letter', () => {
  assert.equal(maskName('홍길동'), '홍*동');
  assert.equal(maskName('김철'), '김*');
  assert.equal(maskName('남궁민수'), '남**수');
  assert.equal(maskName('Alice'), 'A***');
  assert.equal(maskName('John Smith'), 'J*** S***');
  assert.equal(maskName('김'), '*');
  assert.equal(maskName(''), '');
  assert.equal(maskName(undefined), '');
  assert.equal(maskName('  이  수 '), '* *');
});

// 전수 검사: 어떤 문자열(값과 키)에도 금지 값이 들어 있으면 안 된다.
function forbiddenValues(people) {
  const values = [];
  for (const p of people) {
    values.push(p.phone, p.phone.replace(/^010/, ''), p.email, p.ticket, p.ticket.split(':T-')[1], p.id, p.answers.secretnote);
  }
  values.push('secretnote');
  return values.filter(Boolean);
}

function assertClean(label, payload, forbidden) {
  const strings = everyString(payload);
  for (const value of forbidden) {
    assert.equal(strings.some((text) => text.includes(value)), false, `${label}: leaked ${value}`);
  }
}

test('HT17: default policy shows no name or company anywhere; masked and full are explicit; forbidden fields never appear', async () => {
  const event = await world.event({ people: [
    (id) => person(id, '홍길동'), (id) => person(id, '김철'), (id) => person(id, '이영희'), (id) => person(id, '박민수'),
    (id) => person(id, '최지우'), (id) => person(id, 'Alice'),
  ] });
  const [hong, kim, lee, park, choi, alice] = event.participants;
  const forbidden = forbiddenValues(event.participants);
  const kinds = {
    welcome: { kind: 'welcome' },
    attendance: { kind: 'attendance' },
    timetable: { kind: 'timetable' },
    follow: { kind: 'follow' },
    rotation: { kind: 'rotation' },
    in1: { kind: 'checkins', deskId: event.desks.in1, showSeconds: 30 },
    out: { kind: 'checkins', deskId: event.desks.out, showSeconds: 30 },
    short: { kind: 'checkins', deskId: event.desks.in1, showSeconds: 5 },
  };
  const screens = {};
  for (const [key, content] of Object.entries(kinds)) screens[key] = await world.screen(event, key, content);

  // 스캔: hong·kim·alice는 들어와 있다. lee는 들어왔다 나간 뒤 개인정보를 삭제했다. park은 입장을 정정했다. choi는 입퇴장 뒤 취소했다.
  const scanned = {};
  for (const [key, who] of Object.entries({ hong, kim, alice, lee, park, choi })) scanned[key] = (await world.scan(event, 'in1', who)).json.checkId;
  const scannedAt = Date.now();
  await world.scan(event, 'out', lee);
  await world.scan(event, 'out', choi);
  assert.equal((await world.run('manager', event, 'check.correct', { id: scanned.park, reason: '잘못 찍음' })).status, 200);
  assert.equal((await world.run('manager', event, 'participant.erase', { id: lee.id })).status, 200);
  const cancelled = await world.run('manager', event, 'participant.status', { id: choi.id, status: 'CANCELLED' });
  assert.equal(cancelled.status, 200, JSON.stringify(cancelled.json));

  forbidden.push(...Object.values(scanned)); // 체크인 명령 id(영수증 키)도 어디에도 나가지 않는다
  const captured = {};
  const streams = {};
  const collect = async (label) => {
    for (const [key, screen] of Object.entries(screens)) {
      const read = await getScreen(harness, screen.token);
      assert.equal(read.status, 200, `${label} ${key}`);
      assertClean(`${label} GET ${key}`, read.json, forbidden);
      captured[key] = read.json;
    }
  };
  await collect('default');
  for (const [key, screen] of Object.entries(screens)) {
    streams[key] = await openStream(harness, screen.token);
    const first = await streams[key].waitFor((frame) => frame.event === 'state');
    assertClean(`default SSE ${key}`, first.data, forbidden);
    assert.deepEqual(first.data.h, captured[key].h, `${key}: GET and SSE carry the same scene`);
  }
  try {
    // 기본값: 이름·소속은 어디에도 없다.
    const names = ['홍길동', '김철', '이영희', '박민수', '최지우', 'Alice', '컴퍼니'];
    for (const key of ['welcome', 'attendance', 'timetable', 'in1', 'out', 'short']) {
      const text = JSON.stringify(captured[key]);
      for (const name of names) assert.equal(text.includes(name), false, `${key} must not carry ${name} by default`);
    }
    // 정정한 기록·삭제한 사람·취소한 사람은 데스크 화면에 없고, 들어와 있는 사람은 이름 없이 줄만 있다.
    const keys = captured.in1.checkins.items.map((item) => item.key);
    assert.equal(keys.length, 3, 'three rows at most');
    assert.equal(keys.includes(checkKey(scanned.park)), false, 'a corrected row is absent');
    assert.equal(keys.includes(checkKey(scanned.lee)), false, 'an erased person is absent');
    assert.equal(keys.includes(checkKey(scanned.choi)), false, 'a cancelled person is absent');
    assert.deepEqual(keys, [scanned.alice, scanned.kim, scanned.hong].map(checkKey));
    assert.ok(captured.in1.checkins.items.every((item) => item.name === undefined && item.company === undefined));
    assert.deepEqual(captured.out.checkins.items, [], 'the only OUT rows were erased/cancelled people');

    // 마스킹.
    const mark = Object.fromEntries(Object.entries(streams).map(([key, stream]) => [key, stream.frames.length]));
    const masked = await world.run('manager', event, 'screen.publicFields', { name: 'masked', company: false, noticeConfirmed: true, expectedRevision: 0 });
    assert.equal(masked.status, 200);
    const pushed = await streams.in1.waitFor((frame) => frame.event === 'state', 3000, mark.in1);
    assert.deepEqual(pushed.data.checkins.items.map((item) => item.name), ['A***', '김*', '홍*동']);
    assert.equal(pushed.data.checkins.items.some((item) => item.company !== undefined), false);
    assertClean('masked SSE in1', pushed.data, forbidden);
    // 다른 장면(환영·현황)은 정책이 바뀌어도 같은 내용이라 다시 보내지 않는다.
    assert.equal(await streams.welcome.expectNone((frame) => frame.event === 'state', 500, mark.welcome), null);
    await collect('masked');
    assert.equal(JSON.stringify(captured.in1).includes('홍길동'), false, 'masked is not the full name');
    assert.equal(JSON.stringify(captured.in1).includes(maskName('홍길동')), true);

    // 전체 이름 + 소속.
    const full = await world.run('manager', event, 'screen.publicFields', { name: 'full', company: true, noticeConfirmed: true, expectedRevision: 1 });
    assert.equal(full.status, 200);
    const fullPush = await streams.in1.waitFor((frame) => frame.event === 'state' && frame.data.checkins.items[0]?.name === 'Alice', 3000, mark.in1);
    assert.deepEqual(fullPush.data.checkins.items.map((item) => [item.name, item.company]), [['Alice', 'Alice컴퍼니'], ['김철', '김철컴퍼니'], ['홍길동', '홍길동컴퍼니']]);
    assertClean('full SSE in1', fullPush.data, forbidden);
    await collect('full');
    // 전체 이름을 켜도 삭제·정정·취소한 사람은 나오지 않는다.
    const text = JSON.stringify(captured.in1);
    for (const gone of ['이영희', '박민수', '최지우']) assert.equal(text.includes(gone), false, `${gone} stays out`);

    // 이름은 none, 소속만 켜기.
    const companyOnly = await world.run('manager', event, 'screen.publicFields', { name: 'none', company: true, noticeConfirmed: true, expectedRevision: 2 });
    assert.equal(companyOnly.status, 200);
    await collect('company-only');
    assert.deepEqual(captured.in1.checkins.items.map((item) => [item.name, item.company]), [[undefined, 'Alice컴퍼니'], [undefined, '김철컴퍼니'], [undefined, '홍길동컴퍼니']]);
  } finally {
    for (const stream of Object.values(streams)) stream.close();
  }

  // 표시 시간이 지난 행은 어디에도 없다.
  const wait = 5300 - (Date.now() - scannedAt);
  if (wait > 0) await sleep(wait);
  assert.deepEqual((await getScreen(harness, screens.short.token)).json.checkins.items, []);
  assertClean('expired', (await getScreen(harness, screens.short.token)).json, forbidden);
});

test('the staff and public projections never carry screens or the screen policy; operators see them', async () => {
  const event = await world.event({ people: [(id) => person(id, '홍길동')] });
  await world.screen(event, '운영 전용');
  assert.equal((await world.run('manager', event, 'screen.publicFields', { name: 'masked', company: false, noticeConfirmed: true, expectedRevision: 0 })).status, 200);
  const staffAssignment = `assignment-${world.suffix}-${event.id}`;
  await insertAssignment(harness.database, { id: staffAssignment, accountId: world.ids.staff, eventId: event.id, type: 'DESK', targetId: event.desks.in1 });
  const publicRead = await requestJson(harness.baseUrl, `/api/public/events/${event.slug}`);
  assert.equal(publicRead.status, 200);
  const staffRead = await requestJson(harness.baseUrl, `/api/bootstrap`, { cookie: world.cookies.staff });
  assert.equal(staffRead.status, 200);
  const operatorRead = await requestJson(harness.baseUrl, `/api/bootstrap`, { cookie: world.cookies.manager });
  assert.equal(operatorRead.status, 200);
  for (const [label, body] of [['public', publicRead.json], ['staff', staffRead.json.state.workspaces[event.id]]]) {
    const keys = JSON.stringify(Object.keys(body.workspace || body));
    assert.equal(keys.includes('screens'), false, `${label} has no screens key`);
    assert.equal(keys.includes('screenPublic'), false, `${label} has no screenPublic key`);
    assert.equal(JSON.stringify(body).includes('display_screen'), false);
  }
  const operator = operatorRead.json.state.workspaces[event.id];
  assert.equal(operator.screens.length, 1);
  assert.equal(operator.screenPublic.name, 'masked');
  // 토큰(해시도)은 작업공간 어디에도 없다.
  const rows = await harness.database.query('SELECT token_hash FROM display_screen_tokens WHERE event_id = $1', [event.id]);
  assert.equal(JSON.stringify(operatorRead.json).includes(rows.rows[0].token_hash), false);
});

test('a duplicated event does not copy screens or the screen policy', async () => {
  const event = await world.event({ people: [(id) => person(id, '홍길동')] });
  await world.screen(event, '복제 안 됨');
  assert.equal((await world.run('manager', event, 'screen.publicFields', { name: 'full', company: true, noticeConfirmed: true, expectedRevision: 0 })).status, 200);
  const copied = await requestJson(harness.baseUrl, `/api/events/${event.id}/duplicate`, {
    method: 'POST', cookie: world.cookies.owner,
    body: { commandId: `dup-${world.suffix}-${event.id}`, name: '복제본', slug: `${event.slug}-copy`, date: '2027-02-20', start: '10:00', end: '18:00', capacity: 50 },
  });
  assert.equal(copied.status, 201, JSON.stringify(copied.json));
  const copyId = copied.json.event.id;
  assert.ok(copyId, 'the copy has an id');
  const workspace = (await harness.database.query('SELECT payload FROM event_workspaces WHERE event_id = $1', [copyId])).rows[0].payload;
  assert.equal(workspace.screens === undefined || workspace.screens.length === 0, true);
  assert.equal(workspace.screenPublic === undefined || workspace.screenPublic.name === 'none', true);
  assert.equal((await harness.database.query('SELECT 1 FROM display_screen_tokens WHERE event_id = $1', [copyId])).rowCount, 0);
});

'use strict';

// 하나씩 묻기 흐름의 서버 쪽(owner 2026-12-28): 추첨을 만들어 TV에 띄우고, 뽑고, 자리에 없는 사람을 다시 뽑고, 내린다.
// 모든 상태 변화는 실제 명령으로 일으킨다.

const { test: nodeTest, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { testDatabaseUrl } = require('./helpers/postgres-test.cjs');
const { requestJson } = require('./helpers/postgres-api-server.cjs');
const { startScreenHarness, createWorld, getScreen, person } = require('./helpers/screen-harness.cjs');
const { floorplanPng } = require('./helpers/floorplan-image.cjs');
const crypto = require('node:crypto');
const { createTvPairing, tvPairing, CODE_TTL_MS } = require('../server/tv-pairing');
const { createDomainCommands } = require('../server/commands/domain');
const { baseContentOf, usualContentOf, putScreenContent, returnToBase, dropCheckins } = require('../server/screen-content');

const databaseUrl = testDatabaseUrl();
const test = databaseUrl ? nodeTest : (name, fn) => nodeTest(name, { skip: 'set EVENTOUCH_TEST_DATABASE_URL to an isolated PostgreSQL test database' }, fn);
const NAMES = ['홍길동', '김철', '이영희', '박민수', '최지우', '정다은'];
const people = () => NAMES.map((name) => (id) => person(id, name));

let harness;
let world;
before(async () => {
  if (!databaseUrl) return;
  harness = await startScreenHarness();
  world = createWorld(harness);
  await world.init();
});
after(async () => { if (harness) await harness.close(); });

const ok = (response) => { assert.ok(response.status >= 200 && response.status < 300, `${response.status} ${JSON.stringify(response.json)}`); return response.json; };
const features = async (event) => (await harness.database.query('SELECT payload FROM events WHERE id = $1', [event.id])).rows[0].payload.features;
const screenOf = async (event, id) => (await world.workspace(event)).screens.find((item) => item.id === id);
const put = async (event, id, content) => ok(await world.run('manager', event, 'screen.content.set', {
  targets: [id], expected: { [id]: (await screenOf(event, id)).revision }, content,
}));

nodeTest('a TV number: one TV, one use, ten minutes, and ten wrong guesses per account', () => {
  let at = 1000;
  const codes = ['111111', '222222'];
  const pairing = createTvPairing({ now: () => at, randomCode: () => codes.shift() ?? '333333' });
  const tv = pairing.issue('10.0.0.1');
  assert.equal(tv.code, '111111');
  assert.match(tv.token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(tv.expiresInMs, CODE_TTL_MS);
  assert.deepEqual(pairing.check('111111', 'a'), { ok: true });
  assert.deepEqual(pairing.check('999999', 'a'), { ok: false, reason: 'UNKNOWN' });
  const claimed = pairing.claim('111111', 'a', 'cmd-1');
  assert.match(claimed.tokenHash, /^[0-9a-f]{64}$/);
  assert.notEqual(claimed.tokenHash, tv.token, 'only the hash is kept');
  assert.deepEqual(pairing.claim('111111', 'a', 'cmd-1'), claimed, 'a retry of the same command gets the same TV');
  assert.equal(pairing.claim('111111', 'b', 'cmd-2').reason, 'UNKNOWN', 'nobody else can take it');
  const second = pairing.issue('10.0.0.1');
  at += CODE_TTL_MS;
  assert.equal(pairing.claim(second.code, 'c', 'cmd-3').reason, 'UNKNOWN', 'expired');
  for (let i = 0; i < 9; i += 1) pairing.claim('000000', 'c', `cmd-w${i}`);
  assert.equal(pairing.claim('000000', 'c', 'cmd-x').reason, 'TOO_MANY');
  const flood = Array.from({ length: 40 }, () => pairing.issue('10.0.0.9'));
  assert.ok(flood.some((item) => item === null), 'one address cannot fill the list');
});

nodeTest('a TV that lost the connection asks with its own token: the same number while the server knows it, a new one after a restart', () => {
  let at = 1000;
  const codes = ['111111', '222222'];
  const pairing = createTvPairing({ now: () => at, randomCode: () => codes.shift() });
  const tv = pairing.issue('10.0.0.1');
  at += 60000;
  assert.deepEqual(pairing.issue('10.0.0.1', tv.token), { ...tv, expiresInMs: CODE_TTL_MS - 60000 });
  assert.equal(pairing.size(), 1);
  const restarted = createTvPairing({ now: () => at, randomCode: () => '333333' }).issue('10.0.0.1', tv.token);
  assert.equal(restarted.code, '333333');
  assert.notEqual(restarted.token, tv.token, 'a token the server never gave out is not taken over');
});

nodeTest('a full waiting list never turns a new TV away: the address that holds the most gives up its oldest number', () => {
  let next = 100000;
  const pairing = createTvPairing({ now: () => 1000, randomCode: () => String(next += 1), maxWaiting: 5 });
  const venue = pairing.issue('10.0.0.1');
  const hoard = Array.from({ length: 4 }, () => pairing.issue('10.0.0.9'));
  const late = pairing.issue('10.0.0.2');
  assert.match(late.code, /^\d{6}$/);
  assert.equal(pairing.size(), 5);
  assert.deepEqual(pairing.check(venue.code, 'a'), { ok: true }, 'a TV that was waiting before keeps its number');
  assert.deepEqual(pairing.check(hoard[0].code, 'a'), { ok: false, reason: 'UNKNOWN' });
  assert.deepEqual(pairing.check(hoard[1].code, 'a'), { ok: true });
});

nodeTest('a TV goes back to what it always shows, however many things went over it', () => {
  const screen = { content: { kind: 'checkins', deskId: 'd1', showSeconds: 10 }, revision: 1 };
  putScreenContent(screen, { kind: 'program', display: { type: 'notice', noticeId: 'n1' } }, 't1');
  putScreenContent(screen, { kind: 'quiz' }, 't2');
  assert.deepEqual(baseContentOf(screen), { kind: 'checkins', deskId: 'd1', showSeconds: 10 });
  returnToBase(screen, 't3');
  assert.deepEqual(screen.content, { kind: 'checkins', deskId: 'd1', showSeconds: 10 });
  assert.equal(screen.baseContent, undefined);
  assert.equal(screen.revision, 4);
  assert.deepEqual(baseContentOf({ content: { kind: 'quiz' }, contentBeforeQuiz: { kind: 'program' } }), { kind: 'welcome' });
});

nodeTest('입장·퇴장 고객 stays under an event, and taking it down gives back what was there before it', () => {
  const guests = { kind: 'checkins', deskId: 'all', showSeconds: 10 };
  const event = { kind: 'program', display: { type: 'notice', noticeId: 'n1' } };
  const screen = { content: { kind: 'rotation' }, revision: 1 };
  putScreenContent(screen, guests, 't1');
  assert.deepEqual(usualContentOf(screen), { kind: 'rotation' });
  putScreenContent(screen, event, 't2');
  assert.deepEqual(baseContentOf(screen), guests, 'the event goes over it');
  returnToBase(screen, 't3');
  assert.deepEqual(screen.content, guests, 'and comes back to it');
  dropCheckins(screen, 't4');
  assert.deepEqual(screen.content, { kind: 'rotation' });
  assert.equal(screen.usualContent, undefined);
  // 이벤트가 떠 있는 동안 내리면 이벤트는 그대로 두고, 이벤트를 내린 뒤에 나올 것만 바뀐다.
  putScreenContent(screen, guests, 't5');
  putScreenContent(screen, event, 't6');
  const before = screen.revision;
  dropCheckins(screen, 't7');
  assert.deepEqual(screen.content, event);
  assert.equal(screen.contentAt, 't6', 'the event itself was not touched');
  assert.equal(screen.revision, before + 1);
  assert.deepEqual(baseContentOf(screen), { kind: 'rotation' });
  assert.deepEqual(usualContentOf({ content: guests }), { kind: 'welcome' }, 'a TV set up before this rule goes back to 환영 화면');
});

test('TV 연결이 저장되지 않으면 번호를 돌려놓아, 같은 번호로 다시 할 수 있다', async () => {
  const event = await world.event({ features: ['screen'] });
  const tv = tvPairing.issue('10.0.0.77');
  const account = (await harness.database.query('SELECT * FROM accounts WHERE id = $1', [world.ids.manager])).rows[0];
  const failing = createDomainCommands({
    ...harness.database,
    transaction: (work) => harness.database.transaction(async (client) => { await work(client); throw new Error('synthetic commit failure'); }),
  }, { env: {} });
  await assert.rejects(failing.execute({
    eventId: event.id, commandId: `cmd-${crypto.randomUUID()}`, command: 'screen.create', payload: { name: '강의실 TV', pairCode: tv.code },
    account: { ...account, orgId: account.org_id },
  }), /synthetic commit failure/);
  assert.equal(((await world.workspace(event)).screens || []).length, 0);
  const again = await world.run('manager', event, 'screen.create', { name: '강의실 TV', pairCode: tv.code });
  ok(again);
  assert.equal((await getScreen(harness, tv.token)).json.screen.name, '강의실 TV');
});

test('TV 연결: 번호를 넣으면 그 TV가 가진 주소가 이 행사 화면이 되고, 콘솔에는 주소가 나오지 않는다', async () => {
  const event = await world.event({ features: [] });
  const tv = await requestJson(harness.baseUrl, '/api/public/tv', { method: 'POST', body: {} });
  assert.equal(tv.status, 200, JSON.stringify(tv.json));
  assert.match(tv.json.code, /^\d{6}$/);
  assert.equal((await getScreen(harness, tv.json.token)).status, 404, 'not connected yet');
  const ask = (code, actor = 'manager') => requestJson(harness.baseUrl, `/api/events/${event.id}/screens/tv-code`, { method: 'POST', cookie: world.cookies[actor], body: { code } });
  assert.equal((await ask(tv.json.code)).status, 200);
  assert.equal((await ask(tv.json.code, 'other')).status, 403, 'an outsider cannot even ask');
  const wrongCode = tv.json.code === '000000' ? '000001' : '000000';
  const wrong = await ask(wrongCode);
  assert.equal(wrong.status, 404);
  assert.match(wrong.json.error, /TV에 지금 나온 번호/u);
  const created = await world.run('manager', event, 'screen.create', { name: '강의실 TV', pairCode: tv.json.code });
  const body = ok(created);
  assert.equal(body.access, undefined, 'the console never sees the address');
  assert.equal(JSON.stringify(body).includes(tv.json.token), false);
  const shown = await getScreen(harness, tv.json.token);
  assert.equal(shown.status, 200);
  assert.equal(shown.json.screen.name, '강의실 TV');
  assert.equal(shown.json.screen.kind, 'welcome');
  assert.deepEqual(await features(event), ['screen'], '화면을 쓰면 화면 기능이 저절로 켜진다');
  const again = await world.run('manager', event, 'screen.create', { name: '식당 TV', pairCode: tv.json.code });
  assert.equal(again.status, 404);
  assert.equal(again.json.code, 'TV_CODE_UNKNOWN');
  const stored = JSON.stringify((await harness.database.query('SELECT result FROM command_receipts WHERE event_id = $1', [event.id])).rows);
  assert.equal(stored.includes(tv.json.token), false);
  // 끊긴 TV를 다시 연결: 이름과 내용은 그대로, 예전 주소는 끊긴다.
  const back = (await requestJson(harness.baseUrl, '/api/public/tv', { method: 'POST', body: {} })).json;
  const again2 = ok(await world.run('manager', event, 'screen.reissue', { id: body.screen.id, expectedGeneration: 1, pairCode: back.code }));
  assert.equal(again2.access, undefined);
  assert.equal((await getScreen(harness, tv.json.token)).status, 404);
  assert.equal((await getScreen(harness, back.token)).json.screen.name, '강의실 TV');
  assert.ok(tvPairing.size() >= 0);
});

test('추첨: 한 번에 만들고, TV에서만 돌리고, 자리에 없는 사람을 다시 뽑아도 등수가 밀리지 않고, 내리면 늘 나오던 화면이다', async () => {
  const event = await world.event({ features: [], people: people() });
  for (const who of event.participants) await world.scan(event, 'in1', who);
  const { screen, token } = await world.screen(event, '무대 TV', { kind: 'timetable' });
  const made = ok(await world.run('manager', event, 'draw.program.save', {
    name: '경품 추첨', quota: 3, newModule: true, status: 'OPEN', published: true, requireLuckyNumber: false, overlap: 'EVENT',
    // 화면에는 1등부터 적지만 무대에서는 2등부터 뽑는다: 저장 순서가 뽑는 순서다.
    prizeTiers: [{ name: '2등', prize: '텀블러', count: 2 }, { name: '1등', prize: '무선 이어폰', count: 1 }],
  }));
  const program = made.program;
  assert.deepEqual(await features(event), ['screen', 'draw', 'reward'], '추첨을 만들면 추첨과 경품 지급이 켜진다');
  ok(await world.run('manager', event, 'module.status', { id: program.moduleId, status: 'OPEN' }));
  const display = { type: 'draw', moduleId: program.moduleId, ready: true, programId: program.id };
  const early = await world.run('manager', event, 'draw.spin.start', { programId: program.id });
  assert.equal(early.json.code, 'DRAW_NOT_ON_BOARD');
  await put(event, screen.id, { kind: 'program', display });
  assert.deepEqual((await screenOf(event, screen.id)).baseContent, { kind: 'timetable' });
  const run = async (count = 1) => {
    const spin = ok(await world.run('manager', event, 'draw.spin.start', { programId: program.id })).spin;
    const turning = (await getScreen(harness, token)).json;
    assert.deepEqual(turning.board.workspace.drawSpin, { programId: program.id, startedAt: spin.startedAt }, 'the TV itself spins');
    return ok(await world.run('manager', event, 'draw.program.run', { id: program.id, count, expectedSpin: { programId: program.id, startedAt: spin.startedAt } }));
  };
  const first = await run();
  assert.equal(first.winners[0].tier, '2등 텀블러');
  const after = (await getScreen(harness, token)).json.board.workspace;
  assert.equal(after.display.drawId, after.modules.find((item) => item.id === program.moduleId).drawHistory[0].id, 'the TV follows the result by itself');
  const second = await run();
  assert.equal(second.winners[0].tier, '2등 텀블러');
  // 방금 뽑힌 사람이 자리에 없다.
  ok(await world.run('manager', event, 'draw.program.cancel-winner', { id: program.id, winnerIndex: 1 }));
  const redraw = await run();
  assert.equal(redraw.winners[0].tier, '2등 텀블러', 'the empty seat is a 2등 seat, not the next prize');
  const last = await run();
  assert.equal(last.winners[0].tier, '1등 무선 이어폰');
  assert.equal(last.remaining, 0);
  const rewards = (await world.workspace(event)).rewards.filter((item) => item.status === 'READY').map((item) => item.name).sort();
  assert.deepEqual(rewards, ['1등 무선 이어폰', '2등 텀블러', '2등 텀블러']);
  await put(event, screen.id, { kind: 'base' });
  assert.equal((await getScreen(harness, token)).json.screen.kind, 'timetable');
});

test('응모한 사람 중에서: 응모를 받는 동안은 뽑지 않고, 마감한 뒤 응모한 사람만 나온다', async () => {
  const event = await world.event({ features: [], people: people() });
  const { screen, token } = await world.screen(event, '무대 TV');
  const program = ok(await world.run('manager', event, 'draw.program.save', {
    name: '응모 추첨', quota: 2, newModule: true, requireEntry: true, status: 'OPEN', published: true, overlap: 'PROGRAM',
    prizeTiers: [{ name: '1등', prize: '머그컵', count: 2 }],
  })).program;
  assert.equal(program.requireEntry, true);
  const both = await world.run('manager', event, 'draw.program.save', { id: program.id, requireLuckyNumber: true });
  assert.equal(both.status, 400);
  ok(await world.run('manager', event, 'module.status', { id: program.moduleId, status: 'OPEN' }));
  await put(event, screen.id, { kind: 'program', display: { type: 'draw', moduleId: program.moduleId, ready: true, programId: program.id } });
  const chosen = event.participants.slice(0, 2);
  for (const who of chosen) {
    const entered = await requestJson(harness.baseUrl, `/api/events/${event.id}/commands`, {
      method: 'POST', headers: { authorization: `Bearer ${who.ticket}` },
      body: { commandId: `enter-${who.id}`, command: 'draw.enter', payload: { moduleId: program.moduleId } },
    });
    ok(entered);
  }
  const open = await world.run('manager', event, 'draw.program.run', { id: program.id, count: 1 });
  assert.equal(open.status, 409);
  assert.equal(open.json.code, 'DRAW_ENTRY_OPEN');
  ok(await world.run('manager', event, 'module.status', { id: program.moduleId, status: 'CLOSED' }));
  assert.equal((await getScreen(harness, token)).json.board.workspace.display.programId, program.id, 'the TV keeps waiting after the close');
  const state = (await requestJson(harness.baseUrl, `/api/events/${event.id}/bootstrap`, { cookie: world.cookies.manager })).json.state;
  assert.equal(state.workspaces[event.id].drawPrograms[0].eligibleCount, 2, 'nobody is inside; the two who entered count');
  const drawn = ok(await world.run('manager', event, 'draw.program.run', { id: program.id, count: 2 }));
  assert.deepEqual(drawn.winners.map((item) => item.id).sort(), chosen.map((item) => item.id).sort());
});

test('직접 꾸민 화면도 TV 한 대에 따로 띄우고, 지우면 늘 나오던 화면으로 돌아간다', async () => {
  const event = await world.event({ features: [] });
  const { screen, token } = await world.screen(event, '로비 TV', { kind: 'attendance' });
  const photo = async (name) => (await (await fetch(`${harness.baseUrl}/api/events/${event.id}/files?name=${name}&commandId=${crypto.randomUUID()}`, {
    method: 'POST', headers: { cookie: world.cookies.manager, 'content-type': 'image/png' }, body: floorplanPng() })).json()).file.fileId;
  const [placed, unused] = [await photo('placed.png'), await photo('unused.png')];
  const picture = async (file) => (await fetch(`${harness.baseUrl}/api/public/events/${event.slug}/files/${file}`)).status;
  const scene = ok(await world.run('manager', event, 'scene.save', { template: 'blank',
    elements: [{ id: 'p1', kind: 'image', x: 10, y: 10, w: 40, h: 30, z: 0, imageRef: { fileId: placed } }] })).scene;
  assert.equal(await picture(placed), 404, '아직 아무 데도 띄우지 않은 화면의 사진은 열리지 않는다');
  await put(event, screen.id, { kind: 'program', display: { type: 'scene', sceneId: scene.id } });
  const shown = (await getScreen(harness, token)).json;
  assert.equal(shown.board.workspace.display.sceneId, scene.id);
  assert.deepEqual(shown.board.workspace.scenes.map((item) => item.id), [scene.id]);
  const main = (await requestJson(harness.baseUrl, `/api/public/events/${event.slug}`)).json.workspace;
  assert.deepEqual(main.scenes, [], 'the event page never carries what one TV shows');
  // TV는 사진을 공개 주소로 받는다. 대형 화면에 올린 장면만 열어 주어, TV에만 띄우면 사진 자리가 비어 있었다.
  assert.deepEqual([await picture(placed), await picture(unused)], [200, 404]);
  ok(await world.run('manager', event, 'scene.delete', { id: scene.id, expectedRevision: 1 }));
  assert.equal((await getScreen(harness, token)).json.screen.kind, 'attendance');
  assert.equal(await picture(placed), 404, '내리면 다시 닫힌다');
});

test('만들면 그 기능이 저절로 켜지고, 이미 켜진 것은 그대로 두며, 실패한 저장은 켜지 않는다', async () => {
  const event = await world.event({ features: ['venue'], desks: false });
  assert.equal((await world.run('manager', event, 'module.save', { type: 'quiz', title: '' })).status, 400);
  assert.deepEqual(await features(event), ['venue']);
  ok(await world.run('manager', event, 'module.save', { type: 'qa', title: '무엇이든 물어보세요' }));
  assert.deepEqual(await features(event), ['venue', 'qa']);
  ok(await world.run('manager', event, 'module.save', { type: 'qa', title: '두 번째 Q&A' }));
  assert.deepEqual(await features(event), ['venue', 'qa']);
});

test('기능을 꺼 둔 예전 행사도 다시 열거나 휴대폰에 띄우거나 행사장 정보·완주 경품을 저장하면 켜진다', async () => {
  const event = await world.event({ features: [], desks: false });
  const poll = ok(await world.run('manager', event, 'module.save', { type: 'poll', title: '점심 메뉴', options: ['한식', '양식'] })).module;
  const off = async (from) => { ok(await world.run('manager', event, 'event.features', { features: [], expectedFeatures: from })); assert.deepEqual(await features(event), []); };
  await off(['poll']);
  ok(await world.run('manager', event, 'module.status', { id: poll.id, status: 'OPEN' }));
  assert.deepEqual(await features(event), ['poll']);
  await off(['poll']);
  ok(await world.run('manager', event, 'attendee.spotlight.set', { kind: 'module', moduleId: poll.id }));
  assert.deepEqual(await features(event), ['poll']);
  ok(await world.run('manager', event, 'venue.save', { name: '1층 대강당', address: '서울시 중구', directions: '', contact: '', description: '', mode: 'draft' }));
  assert.deepEqual(await features(event), ['poll', 'venue']);
  // 부스 사용은 부스 설정의 스위치가 켠다. 완주 경품을 켜면 지급에 필요한 경품만 저절로 켜진다.
  ok(await world.run('manager', event, 'event.features', { features: ['poll', 'venue', 'stamp'], expectedFeatures: ['poll', 'venue'] }));
  ok(await world.run('manager', event, 'stamp.goal.save', { prize: '머그컵', count: 3, enabled: false }));
  assert.deepEqual(await features(event), ['poll', 'venue', 'stamp']);
  const goal = ok(await world.run('manager', event, 'stamp.goal.save', { prize: '머그컵', count: 3 }));
  assert.equal(goal.rewardEnabled, true);
  assert.deepEqual(await features(event), ['poll', 'venue', 'stamp', 'reward']);
});

test('콘솔은 TV마다 내리면 돌아갈 화면을 알고, 추첨은 「한꺼번에」를 기억한다', async () => {
  const event = await world.event({ features: [] });
  const { screen } = await world.screen(event, '로비 TV', { kind: 'timetable' });
  const made = ok(await world.run('manager', event, 'draw.program.save', {
    name: '경품 추첨', quota: 2, newModule: true, status: 'OPEN', published: true, requireLuckyNumber: false, atOnce: true,
    prizeTiers: [{ name: '1등', prize: '텀블러', count: 2 }],
  })).program;
  assert.equal(made.atOnce, true);
  ok(await world.run('manager', event, 'module.status', { id: made.moduleId, status: 'OPEN' }));
  await put(event, screen.id, { kind: 'program', display: { type: 'draw', moduleId: made.moduleId, ready: true, programId: made.id } });
  const seen = (await world.readScreens(event)).json;
  assert.deepEqual(seen.screens.find((item) => item.id === screen.id).baseContent, { kind: 'timetable' });
  assert.ok(Object.hasOwn(seen, 'publicBase'));
  // 「라이브 화면」은 이 답만 읽고 버튼을 둔다: 행사가 끝났는지, 이 계정이 TV를 바꿀 수 있는지.
  assert.equal(typeof seen.event.stage, 'string');
  for (const [who, canEdit] of [['owner', true], ['manager', true], ['programs', true], ['settings', false]]) {
    const list = await world.readScreens(event, who);
    assert.equal(list.json.canEdit, canEdit, who);
    const tried = await world.run(who, event, 'screen.update', { id: screen.id, name: '로비 TV', expectedRevision: -1 });
    assert.equal(tried.status === 403, !canEdit, `${who}: 버튼이 보이는 계정만 명령이 통한다`);
  }
  // 한 글자씩 공개하는 방식은 한 명씩만 뽑는다.
  const both = await world.run('manager', event, 'draw.program.save', { id: made.id, revealBy: 'name' });
  assert.equal(both.status, 400);
  const letters = ok(await world.run('manager', event, 'draw.program.save', { id: made.id, revealBy: 'name', atOnce: false })).program;
  assert.equal(letters.atOnce, undefined);
  assert.equal(letters.revealBy, 'name');
});

test('만족도·룰렛·여러 개 고르는 투표도 TV에 참여 안내로 나오고, 닫으면 늘 나오던 화면이다', async () => {
  const event = await world.event({ features: [], people: people() });
  const { screen, token } = await world.screen(event, '무대 TV', { kind: 'timetable' });
  const shown = async () => (await getScreen(harness, token)).json;
  const survey = ok(await world.run('manager', event, 'module.save', { type: 'survey', title: '행사 만족도', questions: ['전체 만족도'] })).module;
  const early = await world.run('manager', event, 'screen.content.set', { targets: [screen.id], expected: { [screen.id]: 1 }, content: { kind: 'program', display: { type: 'survey', moduleId: survey.id } } });
  assert.equal(early.status, 409, '받기 전에는 띄우지 않는다');
  ok(await world.run('manager', event, 'module.status', { id: survey.id, status: 'OPEN' }));
  await put(event, screen.id, { kind: 'program', display: { type: 'survey', moduleId: survey.id } });
  assert.deepEqual((await shown()).board.workspace.display, { type: 'survey', moduleId: survey.id, noticeId: null });
  ok(await world.run('manager', event, 'module.status', { id: survey.id, status: 'CLOSED' }));
  assert.equal((await shown()).screen.kind, 'timetable');

  ok(await world.run('manager', event, 'roulette.config.save-reviewed', { expectedVersion: 0, status: 'OPEN', prizes: [{ id: 'p1', label: '커피', quantity: 3 }] }));
  await put(event, screen.id, { kind: 'program', display: { type: 'roulette' } });
  assert.equal((await shown()).board.workspace.display.type, 'roulette');
  ok(await world.run('manager', event, 'roulette.config.save-reviewed', { expectedVersion: 1, status: 'CLOSED' }));
  assert.equal((await shown()).screen.kind, 'timetable');

  for (const [index, name] of ['가 팀', '나 팀', '다 팀'].entries()) ok(await world.run('manager', event, 'team.save', { name, order: index + 1 }));
  ok(await world.run('manager', event, 'vote.config.save', { title: '가장 좋았던 팀', pickCount: 2, status: 'OPEN', resultsPublished: false }));
  await put(event, screen.id, { kind: 'program', display: { type: 'vote' } });
  const taking = (await shown()).board.workspace.voteBoard;
  assert.deepEqual(taking, { title: '가장 좋았던 팀', status: 'OPEN', pickCount: 2, resultsPublished: false, voters: 0, options: [{ name: '가 팀' }, { name: '나 팀' }, { name: '다 팀' }] });
  ok(await world.run('manager', event, 'vote.config.save', { status: 'CLOSED', resultsPublished: true }));
  const result = (await shown()).board.workspace.voteBoard;
  assert.equal(result.status, 'CLOSED');
  assert.deepEqual(result.options[0], { name: '가 팀', count: 0 });
  ok(await world.run('manager', event, 'vote.config.save', { resultsPublished: false }));
  assert.equal((await shown()).screen.kind, 'timetable', '결과를 다시 숨기면 내려간다');
});

test('예전 방식으로 연 행사 대형 화면은 열려 있을 때만 콘솔에 보인다', async () => {
  const event = await world.event({});
  assert.deepEqual((await world.readScreens(event)).json.main, { lastSeenAt: null, connected: false, display: {} });
  assert.equal((await requestJson(harness.baseUrl, `/api/public/events/${event.slug}`)).status, 200);
  assert.equal((await world.readScreens(event)).json.main.connected, false, 'a phone reading the event page is not a screen');
  assert.equal((await requestJson(harness.baseUrl, `/api/public/events/${event.slug}`, { headers: { 'x-eventouch-view': 'board' } })).status, 200);
  assert.equal((await world.readScreens(event)).json.main.connected, true);
});

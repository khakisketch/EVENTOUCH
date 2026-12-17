'use strict';

// 추첨 회전(무대 연출)을 서버 상태로 맞춘다(RT-06·RT-07·HT15): draw.spin.start/cancel의 권한·선행 조건·영수증,
// 행사당 회전 하나, 결과(draw.program.run)·화면 변경이 회전을 지우는 것, 만료, 공개 화면 투영(보이는 장면·가리기·h·nextEdgeAt).
// 상태 변화는 실제 명령으로 일으킨다. 원시 SQL은 시계를 앞당겨야 하는 만료 시험에만 쓴다(주석으로 표시).

const { test: nodeTest, before, after } = require('node:test');
const assert = require('node:assert/strict');
const {
  startScreenHarness, createWorld, getScreen, openStream, person, requestJson,
} = require('./helpers/screen-harness.cjs');
const { databaseUrl } = require('./helpers/postgres-api-server.cjs');
const {
  DRAW_SPIN_MAX_MS, activeDrawSpin, displayShowsProgramDraw, exposedDrawSpin, publicDrawSpin, operatorDrawSpin,
} = require('../server/draw-spin');

const test = databaseUrl ? nodeTest : (name, fn) => nodeTest(name, { skip: 'set EVENTOUCH_TEST_DATABASE_URL to an isolated PostgreSQL test database' }, fn);
const names = ['홍길동', '김철', '이영희', '박민수'];
const people = () => names.map((name) => (id) => person(id, name));

let harness;
let world;

before(async () => {
  if (!databaseUrl) return;
  harness = await startScreenHarness({ heartbeatMs: 250, probeTimeoutMs: 600, listenDownTickMs: 150, initialRetryMs: 100, listenBackoff: { backoffMinMs: 50, backoffMaxMs: 200 } });
  world = createWorld(harness);
  await world.init();
});
after(async () => {
  if (harness) await harness.close();
});

// 추첨 모듈 하나와 프로그램 둘(같은 무대)이 있는 행사. 참가자는 모두 입장 처리한다.
async function stageEvent({ features = ['screen', 'draw'], enter = true } = {}) {
  const event = await world.event({ features, people: people() });
  if (enter) for (const who of event.participants) await world.scan(event, 'in1', who);
  const module = await world.run('manager', event, 'module.save', { type: 'draw', title: '무대 추첨' });
  assert.equal(module.status, 201, JSON.stringify(module.json));
  const moduleId = module.json.module.id;
  assert.equal((await world.run('manager', event, 'module.status', { id: moduleId, status: 'OPEN' })).status, 200);
  const program = async (name) => {
    const saved = await world.run('manager', event, 'draw.program.save', {
      name, quota: 2, moduleId, status: 'OPEN', published: true, eligibility: 'PERSON', overlap: 'PROGRAM', requireLuckyNumber: false,
    });
    assert.ok(saved.status >= 200 && saved.status < 300, JSON.stringify(saved.json));
    return saved.json.program.id;
  };
  return { event, moduleId, programId: await program('경품 추첨'), otherProgramId: await program('특별상 추첨') };
}

const ready = (world, event, moduleId, programId) =>
  world.run('manager', event, 'display.set', { type: 'draw', moduleId, ready: true, programId });

const publicBoard = async (event) => (await requestJson(harness.baseUrl, `/api/public/events/${event.slug}`)).json.workspace;
const operatorWorkspace = async (event) =>
  (await requestJson(harness.baseUrl, `/api/events/${event.id}/bootstrap`, { cookie: world.cookies.manager })).json.state.workspaces[event.id];

// ── 규칙 자체(시각을 주입하는 순수 함수) ──

nodeTest('draw-spin rules: a stored spin is active until DRAW_SPIN_MAX_MS, and only on the exact draw scene it belongs to', () => {
  const startedAt = '2026-12-17T10:00:00.000Z';
  const startMs = Date.parse(startedAt);
  const modules = [{ id: 'm1', type: 'draw', published: true, status: 'OPEN', drawHistory: [
    { id: 'r2', programId: 'p2', published: true }, { id: 'r1', programId: 'p1', published: true },
  ] }];
  const programs = [
    { id: 'p1', moduleId: 'm1', status: 'OPEN', published: true, quota: 3, winners: [{ name: 'a' }] },
    { id: 'p2', moduleId: 'm1', status: 'OPEN', published: true, quota: 1, winners: [{ name: 'b' }] },
  ];
  const workspace = { modules, drawPrograms: programs, drawSpin: { programId: 'p1', moduleId: 'm1', startedAt, by: 'acct-1' } };
  const features = ['screen', 'draw'];
  assert.equal(DRAW_SPIN_MAX_MS, 120000);
  assert.ok(activeDrawSpin(workspace, startMs + DRAW_SPIN_MAX_MS - 1));
  assert.equal(activeDrawSpin(workspace, startMs + DRAW_SPIN_MAX_MS), null, 'expired at the edge');
  assert.equal(activeDrawSpin({ drawSpin: { programId: 'p1', moduleId: 'm1', startedAt: 'not a time' } }, startMs), null);
  const readyP1 = { type: 'draw', moduleId: 'm1', ready: true, programId: 'p1' };
  assert.equal(displayShowsProgramDraw(readyP1, programs[0], modules), true);
  assert.equal(displayShowsProgramDraw({ ...readyP1, hidden: true }, programs[0], modules), false, 'a masked board shows nothing');
  assert.equal(displayShowsProgramDraw({ ...readyP1, programId: 'p2' }, programs[0], modules), false, 'another program ready');
  assert.equal(displayShowsProgramDraw({ type: 'draw', moduleId: 'm1', drawId: 'r1' }, programs[0], modules), true, "this program's fixed result");
  assert.equal(displayShowsProgramDraw({ type: 'draw', moduleId: 'm1' }, programs[0], modules), false, "latest result is the other program's");
  assert.equal(displayShowsProgramDraw({ type: 'draw', moduleId: 'm1' }, programs[1], modules), true);
  assert.equal(displayShowsProgramDraw({ type: 'notice', moduleId: null }, programs[0], modules), false);
  const now = startMs + 1000;
  assert.deepEqual(publicDrawSpin(workspace, readyP1, now, features), { programId: 'p1', startedAt });
  assert.equal(exposedDrawSpin(workspace, readyP1, now, features).expiresMs, startMs + DRAW_SPIN_MAX_MS);
  assert.equal(publicDrawSpin(workspace, readyP1, now, ['draw']), null, 'screen feature off');
  assert.equal(publicDrawSpin(workspace, { ...readyP1, hidden: true }, now, features), null);
  assert.equal(publicDrawSpin(workspace, readyP1, startMs + DRAW_SPIN_MAX_MS, features), null);
  const full = { ...workspace, drawPrograms: [{ ...programs[0], quota: 1 }, programs[1]] };
  assert.equal(publicDrawSpin(full, readyP1, now, features), null, 'a program with no seat left never spins');
  assert.deepEqual(operatorDrawSpin(workspace, now), { programId: 'p1', moduleId: 'm1', startedAt, expiresAt: new Date(startMs + DRAW_SPIN_MAX_MS).toISOString() });
  assert.equal(JSON.stringify(publicDrawSpin(workspace, readyP1, now, features)).includes('acct-1'), false, 'who started it stays private');
});

// ── 명령 ──

test('draw.spin.start: the programs key may start it; STAFF, a settings-only manager and an outsider are refused without a trace', async () => {
  const { event, moduleId, programId } = await stageEvent();
  assert.equal((await ready(world, event, moduleId, programId)).status, 200);
  const before = await world.workspace(event);
  for (const actor of ['staff', 'settings', 'other']) {
    const refused = await world.run(actor, event, 'draw.spin.start', { programId });
    assert.equal(refused.status, 403, `${actor}: ${JSON.stringify(refused.json)}`);
  }
  const after = await world.workspace(event);
  assert.equal(after.drawSpin, undefined);
  assert.equal(after.audit.length, before.audit.length, 'refusals write nothing');
  const started = await world.run('programs', event, 'draw.spin.start', { programId });
  assert.equal(started.status, 200, JSON.stringify(started.json));
  assert.equal(started.json.spin.programId, programId);
  assert.equal(started.json.spin.moduleId, moduleId);
  assert.equal(Date.parse(started.json.spin.expiresAt) - Date.parse(started.json.spin.startedAt), DRAW_SPIN_MAX_MS);
  const stored = await world.workspace(event);
  assert.deepEqual(Object.keys(stored.drawSpin).sort(), ['by', 'moduleId', 'programId', 'startedAt']);
  assert.equal(stored.drawSpin.by, world.ids.programs);
  assert.equal(stored.audit[0].type, 'draw.spin.start');
  assert.equal(stored.audit[0].detail, '경품 추첨', 'the activity feed names the program');
  const cancelled = await world.run('staff', event, 'draw.spin.cancel', { programId });
  assert.equal(cancelled.status, 403, 'STAFF cannot stop it either');
});

test('draw.spin.start preconditions: on-board draw scene, not masked, running program with a seat, someone to draw', async () => {
  const { event, moduleId, programId, otherProgramId } = await stageEvent();
  const missing = await world.run('manager', event, 'draw.spin.start', {});
  assert.equal(missing.status, 400);
  assert.equal(missing.json.error, '추첨 프로그램을 선택하세요');
  assert.equal((await world.run('manager', event, 'draw.spin.start', { programId: 'nope' })).status, 404);
  // Not on the board yet.
  const offBoard = await world.run('manager', event, 'draw.spin.start', { programId });
  assert.equal(offBoard.status, 409);
  assert.equal(offBoard.json.code, 'DRAW_NOT_ON_BOARD');
  assert.match(offBoard.json.error, /먼저 전광판에 띄우세요/u);
  // The board shows the other program's ready scene.
  assert.equal((await ready(world, event, moduleId, otherProgramId)).status, 200);
  assert.equal((await world.run('manager', event, 'draw.spin.start', { programId })).json.code, 'DRAW_NOT_ON_BOARD');
  // Masked board: the message says why.
  assert.equal((await ready(world, event, moduleId, programId)).status, 200);
  const shown = (await world.workspace(event)).display;
  assert.equal((await world.run('manager', event, 'display.set', { hidden: true, expectedDisplay: shown })).status, 200);
  const masked = await world.run('manager', event, 'draw.spin.start', { programId });
  assert.equal(masked.status, 409);
  assert.equal(masked.json.code, 'DRAW_NOT_ON_BOARD');
  assert.match(masked.json.error, /가려져/u);
  const hiddenNow = (await world.workspace(event)).display;
  assert.equal((await world.run('manager', event, 'display.set', { hidden: false, expectedDisplay: hiddenNow })).status, 200);
  // A stale reviewed revision is the same refusal the run gives.
  const stale = await world.run('manager', event, 'draw.spin.start', { programId, expectedRevision: 99 });
  assert.equal(stale.status, 409);
  assert.equal(stale.json.code, 'DRAW_PROGRAM_CHANGED');
  // Closed program: same message as the run.
  const closedEvent = await stageEvent();
  const program = (await world.workspace(closedEvent.event)).drawPrograms.find((item) => item.id === closedEvent.programId);
  assert.equal((await ready(world, closedEvent.event, closedEvent.moduleId, closedEvent.programId)).status, 200);
  const closed = await world.run('manager', closedEvent.event, 'draw.program.save', { id: program.id, name: program.name, quota: 2, moduleId: closedEvent.moduleId, status: 'CLOSED', published: true });
  assert.ok(closed.status >= 200 && closed.status < 300, JSON.stringify(closed.json));
  const refused = await world.run('manager', closedEvent.event, 'draw.spin.start', { programId: closedEvent.programId });
  assert.equal(refused.status, 409);
  assert.equal(refused.json.error, '진행 중인 추첨 프로그램을 선택하세요');
  // Nobody inside: the stage never spins for a draw that cannot stop.
  const empty = await stageEvent({ enter: false });
  assert.equal((await ready(world, empty.event, empty.moduleId, empty.programId)).status, 200);
  const nobody = await world.run('manager', empty.event, 'draw.spin.start', { programId: empty.programId });
  assert.equal(nobody.status, 409);
  assert.equal(nobody.json.code, 'DRAW_POOL_EMPTY');
  assert.equal((await world.workspace(empty.event)).drawSpin, undefined);
  // Draw feature off.
  const plain = await world.event({ features: ['screen'] });
  assert.equal((await world.run('manager', plain, 'draw.spin.start', { programId })).status, 409);
});

test('one spin per event: a new start replaces the old one, and a replayed commandId returns the same receipt without a second write', async () => {
  const { event, moduleId, programId, otherProgramId } = await stageEvent();
  assert.equal((await ready(world, event, moduleId, programId)).status, 200);
  const commandId = `spin-${world.suffix}-replay`;
  const first = await world.run('manager', event, 'draw.spin.start', { programId }, { id: commandId });
  assert.equal(first.status, 200);
  const afterFirst = await world.workspace(event);
  const replay = await world.run('manager', event, 'draw.spin.start', { programId }, { id: commandId });
  assert.equal(replay.status, 200);
  assert.deepEqual(replay.json, first.json, 'the stored receipt answers the retry');
  const afterReplay = await world.workspace(event);
  assert.equal(afterReplay.audit.length, afterFirst.audit.length, 'one audit row');
  assert.deepEqual(afterReplay.drawSpin, afterFirst.drawSpin, 'the replay did not restart the spin');
  // A real second start (new command) on the same program restarts it.
  const again = await world.run('manager', event, 'draw.spin.start', { programId });
  assert.equal(again.status, 200);
  assert.ok(Date.parse(again.json.spin.startedAt) >= Date.parse(first.json.spin.startedAt));
  // Another program on the board takes the stage over.
  assert.equal((await ready(world, event, moduleId, otherProgramId)).status, 200);
  assert.equal((await world.workspace(event)).drawSpin, undefined, 'changing the scene ended the first spin');
  const other = await world.run('manager', event, 'draw.spin.start', { programId: otherProgramId });
  assert.equal(other.status, 200);
  assert.equal((await world.workspace(event)).drawSpin.programId, otherProgramId);
  // Cancel answers only for the spinning program.
  const wrong = await world.run('manager', event, 'draw.spin.cancel', { programId });
  assert.equal(wrong.status, 409);
  assert.equal(wrong.json.code, 'DRAW_SPIN_NOT_ACTIVE');
  const cancelled = await world.run('manager', event, 'draw.spin.cancel', { programId: otherProgramId });
  assert.equal(cancelled.status, 200, JSON.stringify(cancelled.json));
  assert.deepEqual(cancelled.json, { spin: null, cancelled: { programId: otherProgramId } });
  assert.equal((await world.workspace(event)).drawSpin, undefined);
  assert.equal((await world.workspace(event)).audit[0].type, 'draw.spin.cancel');
  assert.equal((await world.run('manager', event, 'draw.spin.cancel', { programId: otherProgramId })).status, 409, 'nothing left to stop');
});

test('the result ends the spin in the same transaction: draw.program.run with showOnScreen lands the winner and clears drawSpin', async () => {
  const { event, moduleId, programId } = await stageEvent();
  assert.equal((await ready(world, event, moduleId, programId)).status, 200);
  assert.equal((await world.run('manager', event, 'draw.spin.start', { programId })).status, 200);
  const shown = (await world.workspace(event)).display;
  const run = await world.run('manager', event, 'draw.program.run', { id: programId, count: 1, showOnScreen: true, expectedDisplay: shown });
  assert.equal(run.status, 200, JSON.stringify(run.json));
  const stored = await world.workspace(event);
  assert.equal(stored.drawSpin, undefined, 'no spin after the result');
  assert.equal(stored.display.drawId, run.json.display.drawId);
  const board = await publicBoard(event);
  assert.equal(board.drawSpin, null);
  // A run without showOnScreen (the console's direct path) also ends a spin of the same program.
  assert.equal((await ready(world, event, moduleId, programId)).status, 200);
  assert.equal((await world.run('manager', event, 'draw.spin.start', { programId })).status, 200);
  assert.equal((await world.run('manager', event, 'draw.program.run', { id: programId, count: 1 })).status, 200);
  assert.equal((await world.workspace(event)).drawSpin, undefined);
  // The quota is now full: the program cannot spin again.
  assert.equal((await ready(world, event, moduleId, programId)).status, 409, 'a finished program is no ready scene');
});

test('mask and restore keep the spin but hide it from every public surface; a different scene clears it', async () => {
  const { event, moduleId, programId } = await stageEvent();
  const follow = await world.screen(event, '대형 미러', { kind: 'follow' });
  assert.equal((await ready(world, event, moduleId, programId)).status, 200);
  const started = await world.run('manager', event, 'draw.spin.start', { programId });
  assert.equal(started.status, 200);
  assert.deepEqual((await publicBoard(event)).drawSpin, { programId, startedAt: started.json.spin.startedAt });
  assert.deepEqual((await getScreen(harness, follow.token)).json.board.workspace.drawSpin, { programId, startedAt: started.json.spin.startedAt });
  const shown = (await world.workspace(event)).display;
  assert.equal((await world.run('manager', event, 'display.set', { hidden: true, expectedDisplay: shown })).status, 200);
  assert.equal((await world.workspace(event)).drawSpin.programId, programId, 'the mask does not end the spin');
  assert.equal((await publicBoard(event)).drawSpin, null, 'a masked board never shows the spin');
  assert.equal((await getScreen(harness, follow.token)).json.board.workspace.drawSpin, null);
  const masked = (await world.workspace(event)).display;
  assert.equal((await world.run('manager', event, 'display.set', { hidden: false, expectedDisplay: masked })).status, 200);
  assert.deepEqual((await publicBoard(event)).drawSpin, { programId, startedAt: started.json.spin.startedAt }, 'restored: the same server moment');
  assert.equal((await world.run('manager', event, 'display.set', { type: 'idle' })).status, 200);
  assert.equal((await world.workspace(event)).drawSpin, undefined, 'another scene ends the spin');
  assert.equal((await publicBoard(event)).drawSpin, null);
});

test('expiry: an old spin is inactive everywhere, the next edge was its end, and a new start replaces it', async () => {
  const { event, moduleId, programId } = await stageEvent();
  const follow = await world.screen(event, '대형 미러', { kind: 'follow' });
  assert.equal((await ready(world, event, moduleId, programId)).status, 200);
  const started = await world.run('manager', event, 'draw.spin.start', { programId });
  const live = (await getScreen(harness, follow.token)).json;
  assert.equal(live.nextEdgeAt, Date.parse(started.json.spin.startedAt) + DRAW_SPIN_MAX_MS, 'the screen knows when the spin ends');
  assert.equal((await operatorWorkspace(event)).drawSpin.expiresAt, started.json.spin.expiresAt);
  // 원시 SQL: 시계를 앞당길 수 없으므로 저장된 시작 시각만 만료 너머로 옮긴다.
  const stored = await world.workspace(event);
  stored.drawSpin.startedAt = new Date(Date.now() - DRAW_SPIN_MAX_MS - 1000).toISOString();
  await harness.database.query('UPDATE event_workspaces SET payload = $2::jsonb WHERE event_id = $1', [event.id, JSON.stringify(stored)]);
  assert.equal((await publicBoard(event)).drawSpin, null);
  const expired = (await getScreen(harness, follow.token)).json;
  assert.equal(expired.board.workspace.drawSpin, null);
  assert.equal(expired.nextEdgeAt, null);
  assert.equal((await operatorWorkspace(event)).drawSpin, null, 'the console sees no spin either');
  const restart = await world.run('manager', event, 'draw.spin.start', { programId });
  assert.equal(restart.status, 200);
  assert.deepEqual((await publicBoard(event)).drawSpin, { programId, startedAt: restart.json.spin.startedAt });
});

test('screens: follow and a program screen on the same draw get the spin pushed at once with a new h; rotation and other scenes do not', async () => {
  const { event, moduleId, programId, otherProgramId } = await stageEvent();
  assert.equal((await ready(world, event, moduleId, programId)).status, 200);
  const follow = await world.screen(event, '대형 미러', { kind: 'follow' });
  const same = await world.screen(event, '무대 옆', { kind: 'program', display: { type: 'draw', moduleId, ready: true, programId } });
  const other = await world.screen(event, '다른 추첨', { kind: 'program', display: { type: 'draw', moduleId, ready: true, programId: otherProgramId } });
  const rotation = await world.screen(event, '순환', { kind: 'rotation' });
  const streams = await Promise.all([follow, same, other].map((screen) => openStream(harness, screen.token)));
  try {
    const first = [];
    for (const stream of streams) first.push(await stream.waitFor((frame) => frame.event === 'state'));
    for (const frame of first) assert.equal(frame.data.board.workspace.drawSpin, null);
    const marks = streams.map((stream) => stream.frames.length);
    const sentAt = Date.now();
    const started = await world.run('manager', event, 'draw.spin.start', { programId });
    assert.equal(started.status, 200);
    const expected = { programId, startedAt: started.json.spin.startedAt };
    for (const index of [0, 1]) {
      const frame = await streams[index].waitFor((item) => item.event === 'state' && item.data.board.workspace.drawSpin, 3000, marks[index]);
      assert.deepEqual(frame.data.board.workspace.drawSpin, expected);
      assert.notEqual(frame.data.h, first[index].data.h, 'the spin changes h');
      assert.ok(frame.receivedAt - sentAt < 2500, `pushed in ${frame.receivedAt - sentAt}ms`);
    }
    const unchanged = await streams[2].expectNone((item) => item.event === 'state' && item.data.board.workspace.drawSpin, 600, marks[2]);
    assert.equal(unchanged, null, 'a screen on another program never spins');
    assert.equal((await getScreen(harness, rotation.token)).json.board.workspace.drawSpin, null);
    // The result replaces the spin on both screens.
    const run = await world.run('manager', event, 'draw.program.run', { id: programId, count: 1, showOnScreen: true });
    assert.equal(run.status, 200, JSON.stringify(run.json));
    for (const index of [0, 1]) {
      const landed = await streams[index].waitFor((item) => item.event === 'state' && item.data.board.workspace.display.drawId && item.data.board.workspace.drawSpin === null, 3000, marks[index]);
      assert.equal(landed.data.board.workspace.display.type, 'draw');
    }
  } finally {
    streams.forEach((stream) => stream.close());
  }
});

test('contract: an event without the draw feature carries no drawSpin key; the operator never sees who started a spin', async () => {
  const plain = await world.event({ features: ['screen'] });
  const screen = await world.screen(plain, '로비', { kind: 'follow' });
  assert.equal(Object.hasOwn(await publicBoard(plain), 'drawSpin'), false);
  assert.equal(Object.hasOwn((await getScreen(harness, screen.token)).json.board.workspace, 'drawSpin'), false);
  const { event, moduleId, programId } = await stageEvent();
  assert.equal(Object.hasOwn(await operatorWorkspace(event), 'drawSpin'), false, 'never started: no key');
  assert.equal((await ready(world, event, moduleId, programId)).status, 200);
  assert.equal((await world.run('manager', event, 'draw.spin.start', { programId })).status, 200);
  const operator = (await operatorWorkspace(event)).drawSpin;
  assert.deepEqual(Object.keys(operator).sort(), ['expiresAt', 'moduleId', 'programId', 'startedAt']);
  const board = await publicBoard(event);
  assert.deepEqual(Object.keys(board.drawSpin).sort(), ['programId', 'startedAt']);
  assert.equal(JSON.stringify(board).includes(world.ids.manager), false);
});

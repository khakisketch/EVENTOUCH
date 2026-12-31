'use strict';

// 럭키번호·이름 한 칸씩 공개: 칸 나누기와 공개 순서(순수 규칙), 공개 투영이 안 연 칸을 내보내지 않는 것,
// 3칸 번호 범위 검증, 한 칸 공개 명령의 권한·개정 검사·영수증. 상태 변화는 실제 명령으로 만든다.

const { test: nodeTest, before, after } = require('node:test');
const assert = require('node:assert/strict');
const {
  revealOrder, splitNameCells, splitNumberCells, numberFitsCells, revealComplete, publicReveal,
} = require('../server/lucky-reveal');
const { publicWorkspace } = require('../server/public-events');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { startScreenHarness, createWorld, getScreen, person, requestJson } = require('./helpers/screen-harness.cjs');
const { databaseUrl } = require('./helpers/postgres-api-server.cjs');

const test = databaseUrl ? nodeTest : (name, fn) => nodeTest(name, { skip: 'set EVENTOUCH_TEST_DATABASE_URL to an isolated PostgreSQL test database' }, fn);

nodeTest('name split: 성, 마지막 글자, 가운데 글자 순서로 정해진 칸 수에 담는다', () => {
  assert.deepEqual(splitNameCells('홍길동', 3), ['홍', '길', '동']);
  assert.deepEqual(splitNameCells('남궁민수', 3), ['남', '궁', '민', '수'], '이름이 칸보다 길면 칸을 늘려 모든 글자를 한 칸씩');
  assert.deepEqual(splitNameCells('남궁민수', 4), ['남', '궁', '민', '수']);
  assert.deepEqual(splitNameCells('이산', 3), ['이', '', '산'], '모자라면 가운데를 비운다');
  assert.deepEqual(splitNameCells('김민수', 4), ['김', '민', '', '수']);
  assert.deepEqual(splitNameCells('이', 3), ['이', '', ''], '한 글자는 첫 칸');
  assert.deepEqual(splitNameCells('', 3), ['', '', '']);
  assert.deepEqual(splitNameCells('  김철수  ', 3), ['김', '철', '수'], '앞뒤 공백은 버린다');
  assert.deepEqual(splitNameCells('독고탁수아름', 4), ['독', '고', '탁', '수', '아', '름']);
  const long = 'ABCDEFGHIJKLMNOPQRST';
  assert.equal(splitNameCells(long, 3).length, 12, '칸은 12칸까지만 늘린다');
  assert.equal(splitNameCells(long, 3).join(''), long, '그보다 긴 이름은 가운데를 묶어 어떤 글자도 잃지 않는다');
  assert.deepEqual(revealOrder(splitNameCells('남궁민수', 3).length), [0, 3, 1, 2], '남 -> 수 -> 궁 -> 민');
  assert.deepEqual(splitNameCells('😀김수', 3), ['😀', '김', '수'], '한 글자 단위는 코드 포인트');
});

nodeTest('reveal order: 첫 칸, 마지막 칸, 가운데 왼쪽부터', () => {
  assert.deepEqual(revealOrder(3), [0, 2, 1]);
  assert.deepEqual(revealOrder(4), [0, 3, 1, 2]);
  assert.deepEqual(revealOrder(2), [0, 1]);
  assert.deepEqual(revealOrder(0), []);
});

nodeTest('number cells and range fit: 3칸은 999까지만', () => {
  assert.deepEqual(splitNumberCells(7, 3), ['0', '0', '7']);
  assert.deepEqual(splitNumberCells(437, 3), ['4', '3', '7']);
  assert.deepEqual(splitNumberCells(1234, 3), ['1', '2', '3', '4'], '칸보다 긴 번호는 칸을 늘린다');
  assert.equal(numberFitsCells(999, 3), true);
  assert.equal(numberFitsCells(1000, 3), false);
  assert.equal(numberFitsCells(900, 3), true);
  assert.equal(numberFitsCells(9999, 4), true);
  assert.equal(numberFitsCells(10000, 4), false);
});

nodeTest('public reveal view never carries an unrevealed cell; legacy outcomes are fully revealed', () => {
  const state = { by: 'name', values: ['남', '궁민', '수'], revealed: 0 };
  assert.deepEqual(publicReveal(state), { by: 'name', count: 3, revealed: 0, cells: [null, null, null] });
  assert.deepEqual(publicReveal({ ...state, revealed: 1 }).cells, ['남', null, null]);
  assert.deepEqual(publicReveal({ ...state, revealed: 2 }).cells, ['남', null, '수'], '두 번째는 마지막 칸');
  assert.deepEqual(publicReveal({ ...state, revealed: 3 }).cells, ['남', '궁민', '수']);
  assert.equal(JSON.stringify(publicReveal({ ...state, revealed: 1 })).includes('궁민'), false);
  assert.equal(revealComplete(undefined), true, '옛 결과(칸 상태 없음)는 모두 공개');
  assert.equal(revealComplete({}), true);
  assert.equal(revealComplete(state), false);
  assert.equal(revealComplete({ ...state, revealed: 3 }), true);
  assert.equal(publicReveal(undefined), null);
});

nodeTest('the console preview copy splits names and numbers exactly like the server', async () => {
  const preview = await import(pathToFileURL(path.join(__dirname, '..', 'apps/web/lib/lucky-reveal-cells.ts')).href);
  for (const cells of [3, 4]) {
    assert.deepEqual(preview.revealOrder(cells), revealOrder(cells));
    for (const name of ['홍길동', '남궁민수', '이산', '이', '김민수', '독고탁수아름', '']) {
      assert.deepEqual(preview.splitNameCells(name, cells), splitNameCells(name, cells), `${name}/${cells}`);
    }
    for (const number of [0, 7, 437, 999, 1234]) assert.deepEqual(preview.splitNumberCells(number, cells), splitNumberCells(number, cells));
  }
});

// 공개 투영(대형 화면·독립 스크린·참가자 휴대폰이 읽는 같은 투영)
function board({ revealed, legacy = false }) {
  const winner = { id: 'p1', name: '남궁민수', company: '이벤터치', kind: 'PERSON', luckyNumber: 437, outcomeId: 'r1', identityRevealAt: '2020-01-01T00:00:00.000Z' };
  const entry = { id: 'r1', programId: 'g1', programName: '경품', at: '2026-12-20T10:00:00.000Z', published: true, winners: [winner],
    ...(legacy ? {} : { reveal: { by: 'name', values: ['남', '궁민', '수'], revealed } }) };
  return {
    modules: [{ id: 'm1', type: 'draw', title: '추첨', status: 'OPEN', published: true, drawHistory: [entry] }],
    drawPrograms: [{ id: 'g1', name: '경품', quota: 1, moduleId: 'm1', status: 'CLOSED', published: true, winners: [winner] }],
    rewards: [{ id: 'dr1', participantId: 'p1', name: '경품', status: 'READY', at: 'x', source: { kind: 'draw', programId: 'g1', winnerIndex: 0 } }],
    participants: [{ id: 'p1', name: '남궁민수', status: 'APPROVED' }],
  };
}
const event = { features: ['draw'] };

nodeTest('projection: before the full reveal no name, number, 당첨 or mine leaves the server', () => {
  for (const revealed of [0, 1, 2]) {
    const projected = publicWorkspace(board({ revealed }), event, { id: 'p1' });
    const text = JSON.stringify(projected);
    for (const secret of ['남궁민수', '이벤터치', '437', '궁민']) assert.equal(text.includes(secret), false, `${secret} leaked at ${revealed}`);
    const result = projected.modules[0].drawHistory[0];
    assert.equal(result.reveal.revealed, revealed);
    assert.equal(result.winners[0].revealPending, true);
    assert.equal(result.winners[0].mine, undefined, 'phone: 당첨 not yet');
    assert.deepEqual(projected.rewards, [], 'phone: no prize before the full reveal');
    assert.equal(projected.drawPrograms[0].winners[0].name, '');
    assert.equal(projected.drawPrograms[0].winners[0].luckyNumber, undefined);
  }
  const first = publicWorkspace(board({ revealed: 1 }), event, null).modules[0].drawHistory[0].reveal.cells;
  assert.deepEqual(first, ['남', null, null]);
});

nodeTest('projection: after the full reveal the winner and prize appear; a legacy outcome is fully revealed', () => {
  for (const state of [{ revealed: 3 }, { revealed: 0, legacy: true }]) {
    const projected = publicWorkspace(board(state), event, { id: 'p1' });
    const result = projected.modules[0].drawHistory[0];
    assert.equal(result.winners[0].name, '남궁민수');
    assert.equal(result.winners[0].luckyNumber, 437);
    assert.equal(result.winners[0].mine, true);
    assert.equal(projected.rewards.length, 1);
    assert.equal(result.winners[0].revealPending, undefined);
  }
});

// ── 명령 ──

let harness;
let world;
before(async () => {
  if (!databaseUrl) return;
  harness = await startScreenHarness({});
  world = createWorld(harness);
  await world.init();
});
after(async () => { if (harness) await harness.close(); });

async function stage({ luckyConfig = { min: 1, max: 900 }, names = ['남궁민수'] } = {}) {
  const event = await world.event({ features: ['screen', 'draw'], people: names.map((name) => (id) => person(id, name)), extraWorkspace: { luckyConfig } });
  for (const who of event.participants) await world.scan(event, 'in1', who);
  const numbered = event.participants.map((who, index) => ({ participantId: who.id, number: 437 + index, at: new Date().toISOString() }));
  await harness.database.query(
    "UPDATE event_workspaces SET payload = jsonb_set(payload, '{luckyNumbers}', $2::jsonb) WHERE event_id = $1", [event.id, JSON.stringify(numbered)]); // fixture: issued numbers only
  const module = await world.run('manager', event, 'module.save', { type: 'draw', title: '무대 추첨' });
  const moduleId = module.json.module.id;
  assert.equal((await world.run('manager', event, 'module.status', { id: moduleId, status: 'OPEN' })).status, 200);
  return { event, moduleId };
}
const saveProgram = (ctx, extra = {}) => world.run('manager', ctx.event, 'draw.program.save', {
  name: '이름 공개 추첨', quota: 1, moduleId: ctx.moduleId, status: 'OPEN', published: true, eligibility: 'PERSON', overlap: 'PROGRAM',
  requireLuckyNumber: true, ...extra,
});
const publicBoard = async (event) => (await requestJson(harness.baseUrl, `/api/public/events/${event.slug}`)).json.workspace;

test('draw.program.save: revealBy/revealCells are validated; 3 cells need every possible number to fit', async () => {
  const ctx = await stage();
  assert.equal((await saveProgram(ctx, { revealBy: 'color' })).status, 400);
  assert.equal((await saveProgram(ctx, { revealBy: 'name', revealCells: 5 })).status, 400);
  const tooWide = await stage({ luckyConfig: { min: 1, max: 5000 } });
  const refused = await saveProgram(tooWide, { revealBy: 'number', revealCells: 3 });
  assert.equal(refused.status, 400);
  assert.match(refused.json.error || refused.json.message || JSON.stringify(refused.json), /3칸/);
  assert.equal((await saveProgram(tooWide, { revealBy: 'number', revealCells: 4 })).status, 200);
  assert.equal((await saveProgram(ctx, { revealBy: 'number', revealCells: 3 })).status, 200);
  const notLucky = await saveProgram(ctx, { revealBy: 'number', requireLuckyNumber: false });
  assert.equal(notLucky.status, 400, 'number reveal needs lucky-number holders');
  const none = await saveProgram(ctx);
  assert.equal(none.status, 200);
  assert.equal(none.json.program.revealBy, undefined, 'default keeps today\'s whole-number look');
});

test('draw.reveal.next walks first -> last -> middle, guards the revealed count, and gates every public read', async () => {
  const ctx = await stage();
  const saved = await saveProgram(ctx, { revealBy: 'name', revealCells: 3 });
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  const programId = saved.json.program.id;
  const run = await world.run('manager', ctx.event, 'draw.program.run', { id: programId, count: 1 });
  assert.equal(run.status, 200, JSON.stringify(run.json));
  const outcomeId = (await world.workspace(ctx.event)).modules[0].drawHistory[0].id;
  // 다음 추첨은 공개를 마친 뒤에
  let board0 = await publicBoard(ctx.event);
  let entry = board0.modules.find((module) => module.type === 'draw').drawHistory[0];
  assert.deepEqual(entry.reveal.cells, [null, null, null, null]);
  const allText = JSON.stringify(board0);
  for (const secret of ['남궁민수', '궁민']) assert.equal(allText.includes(secret), false, `${secret} leaked before reveal`);

  // 독립 스크린(대형 화면을 따라가는 화면)도 같은 투영: 공개 전에는 이름이 나가지 않는다.
  assert.equal((await world.run('manager', ctx.event, 'display.set', { type: 'draw', moduleId: ctx.moduleId, drawId: outcomeId })).status, 200);
  const follow = await world.screen(ctx.event, '대형 미러', { kind: 'follow' });
  const screenText = async () => JSON.stringify((await getScreen(harness, follow.token)).json);
  assert.equal((await screenText()).includes('남궁민수'), false, 'independent screen leaks nothing before the reveal');
  assert.equal((await screenText()).includes('"cells":[null,null,null,null]'), true);

  const base = { id: programId, outcomeId };
  assert.equal((await world.run('staff', ctx.event, 'draw.reveal.next', { ...base, expectedRevealed: 0 })).status, 403);
  assert.equal((await world.run('manager', ctx.event, 'draw.reveal.next', base)).status, 400, 'the revealed count is required');
  const stale = await world.run('manager', ctx.event, 'draw.reveal.next', { ...base, expectedRevealed: 2 });
  assert.equal(stale.status, 409);
  assert.equal(stale.json.code, 'DRAW_REVEAL_CHANGED');
  const step1 = await world.run('manager', ctx.event, 'draw.reveal.next', { ...base, expectedRevealed: 0 }, { id: 'reveal-1' });
  assert.equal(step1.status, 200, JSON.stringify(step1.json));
  assert.equal(step1.json.reveal.revealed, 1);
  const replay = await world.run('manager', ctx.event, 'draw.reveal.next', { ...base, expectedRevealed: 0 }, { id: 'reveal-1' });
  assert.equal(replay.status, 200, 'the same command id replays its receipt');
  assert.equal((await world.workspace(ctx.event)).modules[0].drawHistory[0].reveal.revealed, 1, 'a replay never advances twice');
  const doublePress = await world.run('manager', ctx.event, 'draw.reveal.next', { ...base, expectedRevealed: 0 });
  assert.equal(doublePress.status, 409, 'a second press that saw the old count is refused');

  entry = (await publicBoard(ctx.event)).modules.find((module) => module.type === 'draw').drawHistory[0];
  assert.deepEqual(entry.reveal.cells, ['남', null, null, null], '3칸 설정이어도 4글자 이름은 4칸');
  assert.equal(JSON.stringify(await publicBoard(ctx.event)).includes('남궁민수'), false);
  // 다음 추첨은 공개 중에는 막힌다
  const blocked = await world.run('manager', ctx.event, 'draw.program.run', { id: programId, count: 1 });
  assert.ok(blocked.status === 409, `${blocked.status} ${JSON.stringify(blocked.json)}`);

  assert.equal((await world.run('manager', ctx.event, 'draw.reveal.next', { ...base, expectedRevealed: 1 })).status, 200);
  entry = (await publicBoard(ctx.event)).modules.find((module) => module.type === 'draw').drawHistory[0];
  assert.deepEqual(entry.reveal.cells, ['남', null, null, '수'], 'second press reveals the last cell');
  assert.equal((await world.run('manager', ctx.event, 'draw.reveal.next', { ...base, expectedRevealed: 2 })).status, 200);
  entry = (await publicBoard(ctx.event)).modules.find((module) => module.type === 'draw').drawHistory[0];
  assert.deepEqual(entry.reveal.cells, ['남', '궁', null, '수'], 'then the middle letters, left first');
  assert.equal(JSON.stringify(await publicBoard(ctx.event)).includes('남궁민수'), false);
  const done = await world.run('manager', ctx.event, 'draw.reveal.next', { ...base, expectedRevealed: 3 });
  assert.equal(done.status, 200);
  assert.equal(done.json.reveal.complete, true);
  entry = (await publicBoard(ctx.event)).modules.find((module) => module.type === 'draw').drawHistory[0];
  assert.deepEqual(entry.reveal.cells, ['남', '궁', '민', '수']);
  assert.equal(entry.winners[0].name, '남궁민수');
  assert.equal((await screenText()).includes('남궁민수'), true, 'the screen shows the name once every cell is open');
  assert.equal((await world.run('manager', ctx.event, 'draw.reveal.next', { ...base, expectedRevealed: 4 })).status, 409, 'nothing left to reveal');
});

test('draw.reveal.all reveals the rest at once and a program without reveal settings stays whole (legacy)', async () => {
  const ctx = await stage({ names: ['홍길동'] });
  const saved = await saveProgram(ctx, { revealBy: 'number', revealCells: 3 });
  const programId = saved.json.program.id;
  assert.equal((await world.run('manager', ctx.event, 'draw.program.run', { id: programId, count: 1 })).status, 200);
  const outcomeId = (await world.workspace(ctx.event)).modules[0].drawHistory[0].id;
  let entry = (await publicBoard(ctx.event)).modules.find((module) => module.type === 'draw').drawHistory[0];
  assert.deepEqual(entry.reveal.cells, [null, null, null]);
  // Random ids and times can contain any three digits, so they are left out of the search.
  const shown = JSON.stringify(await publicBoard(ctx.event), (key, value) => (/^(id|at)$|(Id|At|Ms)$/u.test(key) ? undefined : value));
  assert.equal(shown.includes('437'), false, `the number is not in the public board: ${shown}`);
  assert.equal((await world.run('manager', ctx.event, 'draw.reveal.next', { id: programId, outcomeId, expectedRevealed: 0 })).status, 200);
  const all = await world.run('manager', ctx.event, 'draw.reveal.all', { id: programId, outcomeId, expectedRevealed: 1 });
  assert.equal(all.status, 200, JSON.stringify(all.json));
  assert.equal(all.json.reveal.complete, true);
  entry = (await publicBoard(ctx.event)).modules.find((module) => module.type === 'draw').drawHistory[0];
  assert.deepEqual(entry.reveal.cells, ['4', '3', '7']);

  const legacy = await stage({ names: ['김철'] });
  const plain = await saveProgram(legacy);
  assert.equal((await world.run('manager', legacy.event, 'draw.program.run', { id: plain.json.program.id, count: 1 })).status, 200);
  const row = (await publicBoard(legacy.event)).modules.find((module) => module.type === 'draw').drawHistory[0];
  assert.equal(row.reveal, undefined);
  assert.equal(row.winners[0].luckyNumber, 437);
});

// ── 리뷰 수정 회귀 ──

nodeTest('withdrawn reveal: no cells, no pending, nothing public', () => {
  const { withdrawReveal } = require('../server/lucky-reveal');
  const gone = withdrawReveal({ by: 'name', values: ['남', '궁민', '수'], revealed: 1 });
  assert.equal(revealComplete(gone), true);
  assert.equal(publicReveal(gone), null);
  assert.equal(JSON.stringify(gone).includes('궁민'), false);
});

test('a winner cancelled mid-reveal leaks nothing and unblocks the next draw; spin start is blocked while a reveal is pending', async () => {
  const ctx = await stage({ names: ['남궁민수'] });
  const programId = (await saveProgram(ctx, { revealBy: 'name', revealCells: 3, quota: 2 })).json.program.id;
  assert.equal((await world.run('manager', ctx.event, 'draw.program.run', { id: programId, count: 1 })).status, 200);
  const outcomeId = (await world.workspace(ctx.event)).modules[0].drawHistory[0].id;
  assert.equal((await world.run('manager', ctx.event, 'draw.reveal.next', { id: programId, outcomeId, expectedRevealed: 0 })).status, 200);
  // 공개 중에는 회전도 막힌다(전광판에 띄우지 않았어도 이 검사가 먼저다).
  const spin = await world.run('manager', ctx.event, 'draw.spin.start', { programId });
  assert.equal(spin.status, 409);
  assert.equal(spin.json.code, 'DRAW_REVEAL_PENDING');
  assert.match(spin.json.error, /현장 모드/);
  const cancelled = await world.run('manager', ctx.event, 'draw.program.cancel-winner', { id: programId, winnerIndex: 0 });
  assert.equal(cancelled.status, 200, JSON.stringify(cancelled.json));
  const text = JSON.stringify(await publicBoard(ctx.event));
  for (const secret of ['남궁민수', '궁민']) assert.equal(text.includes(secret), false, `${secret} leaked after the cancel`);
  const draw = (await publicBoard(ctx.event)).modules.find((module) => module.type === 'draw').drawHistory[0];
  assert.equal(draw.reveal, undefined);
  assert.equal(draw.winners.length, 0);
  // 다음 추첨이 더는 공개 대기에 막히지 않는다(남은 사람이 없어 후보 부족으로 거절되는 것은 별개).
  const next = await world.run('manager', ctx.event, 'draw.program.run', { id: programId, count: 1 });
  assert.notEqual(next.json.code, 'DRAW_REVEAL_PENDING');
  assert.equal((await world.workspace(ctx.event)).modules[0].drawHistory.find((row) => row.id === outcomeId).reveal.values.length, 0, 'the stored cells are gone too');
});

nodeTest('participant erasure drops the reveal cells that hold the name', () => {
  const { eraseWorkspaceCopies } = require('../server/participant-erasure');
  const workspace = {
    drawPrograms: [], audit: [],
    modules: [{ id: 'm', type: 'draw', drawHistory: [
      { id: 'r1', winners: [{ id: 'p1', name: '남궁민수', company: 'x', kind: 'PERSON' }], reveal: { by: 'name', values: ['남', '궁민', '수'], revealed: 1 } },
      { id: 'r2', winners: [{ id: 'p2', name: '이산', company: 'y', kind: 'PERSON' }], reveal: { by: 'name', values: ['이', '', '산'], revealed: 3 } },
    ] }],
  };
  eraseWorkspaceCopies(workspace, 'p1', '남궁민수');
  const rows = workspace.modules[0].drawHistory;
  assert.equal(JSON.stringify(rows[0]).includes('궁민'), false);
  assert.equal(JSON.stringify(rows[0]).includes('남궁민수'), false);
  assert.deepEqual(rows[1].reveal.values, ['이', '', '산'], "another person's cells stay");
});

test('a started program can still be closed after the number range widens past its cells', async () => {
  const ctx = await stage({ names: ['홍길동'] });
  const programId = (await saveProgram(ctx, { revealBy: 'number', revealCells: 3, quota: 2 })).json.program.id;
  assert.equal((await world.run('manager', ctx.event, 'draw.program.run', { id: programId, count: 1 })).status, 200);
  await harness.database.query("UPDATE event_workspaces SET payload = jsonb_set(payload, '{luckyConfig}', '{\"min\":1,\"max\":5000}'::jsonb) WHERE event_id = $1", [ctx.event.id]); // fixture: range widened later
  const closed = await world.run('manager', ctx.event, 'draw.program.save', { id: programId, status: 'CLOSED' });
  assert.equal(closed.status, 200, JSON.stringify(closed.json));
  const changed = await saveProgram(ctx, { id: programId, revealBy: 'number', revealCells: 3 });
  assert.equal(changed.status, 409, 'the cells themselves stay frozen after the first draw');
});

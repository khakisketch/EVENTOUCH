'use strict';

// 2026-12-22 owner: 「라이브 이벤트를 삭제할 수도 있어야 한다」.
// module.remove(모든 종류 하나씩)·draw.program.delete(무대 럭키드로우): 권한, 다른 행사, 이미 삭제,
// 함께 지우는 것(응답·질문·당첨 기록)과 남는 것(경품 지급), 라이브 진행 순서 정리, 영수증 재전송, 감사 기록.
// 2026-12-22 owner(뒤집음): 화면에 띄운 것·진행 중인 것도 지운다 — 같은 명령에서 행사 대형 화면은 대기 화면, 고정한 독립 스크린은
// 환영 화면으로 내리고(개정 번호 올림), 진행(OPEN·퀴즈 진행·추첨 회전)은 끝낸다. 권한 없는 계정·다른 행사는 여전히 거절한다.

const { test: nodeTest, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { startScreenHarness, createWorld, requestJson, person } = require('./helpers/screen-harness.cjs');
const { databaseUrl } = require('./helpers/postgres-api-server.cjs');
const { pruneLiveRun, liveRunKeyExists } = require('../server/live-run');

const test = databaseUrl ? nodeTest : (name, fn) => nodeTest(name, { skip: 'set EVENTOUCH_TEST_DATABASE_URL to an isolated PostgreSQL test database' }, fn);

nodeTest('pruneLiveRun drops keys that no longer point at anything and bumps the revision', () => {
  const workspace = { modules: [{ id: 'p1', type: 'poll' }], liveRun: { revision: 4, order: ['poll:p1', 'qa:gone', 'quizAll'], current: 'qa:gone', done: ['quizAll'] } };
  pruneLiveRun(workspace);
  assert.deepEqual(workspace.liveRun, { revision: 5, order: ['poll:p1'], current: null, done: [] });
  pruneLiveRun(workspace);
  assert.equal(workspace.liveRun.revision, 5, 'nothing to drop: unchanged');
  assert.equal(liveRunKeyExists(workspace, 'poll:p1'), true);
  assert.equal(liveRunKeyExists(workspace, 'pick:p1'), false, 'a poll is not a simple draw');
});

let harness;
let world;
before(async () => {
  if (!databaseUrl) return;
  harness = await startScreenHarness({});
  world = createWorld(harness);
  await world.init();
});
after(async () => { if (harness) await harness.close(); });

test('module.remove: any kind, lowers an on-screen open one in the same command, takes its answers and run keys with it', async () => {
  const guest = (id) => person(id, '참가자');
  const event = await world.event({ features: ['screen', 'poll', 'qa', 'survey'], people: [guest, guest] });
  const other = await world.event({ features: ['screen', 'poll'] });
  const poll = (await world.run('manager', event, 'module.save', { type: 'poll', title: '점심 메뉴', options: ['국밥', '냉면'] })).json.module;
  const qa = (await world.run('manager', event, 'module.save', { type: 'qa', title: '연사에게 질문' })).json.module;
  const kept = (await world.run('manager', event, 'module.save', { type: 'survey', title: '만족도', questions: ['좋았나요?'] })).json.module;
  assert.equal((await world.run('manager', event, 'module.status', { id: poll.id, status: 'OPEN' })).status, 200);
  const vote = (who) => requestJson(harness.baseUrl, `/api/events/${event.id}/commands`, {
    method: 'POST', bearer: event.participants[who].ticket, body: { commandId: crypto.randomUUID(), command: 'response.submit', payload: { moduleId: poll.id, answer: '국밥' } },
  });
  assert.equal((await vote(0)).status, 201);
  assert.equal((await vote(1)).status, 201);
  assert.equal((await world.run('manager', event, 'live.run.save', { expectedRevision: 0, order: [`poll:${poll.id}`, `qa:${qa.id}`], current: `poll:${poll.id}` })).status, 200);
  const remove = (who, id, target = event, commandId) => world.run(who, target, 'module.remove', { id }, commandId ? { id: commandId } : undefined);

  assert.equal((await remove('staff', poll.id)).status, 403);
  assert.equal((await remove('settings', poll.id)).status, 403, 'needs the programs key');
  assert.equal((await remove('other', poll.id)).status, 403, 'a manager of another event');
  assert.equal((await remove('manager', poll.id, other)).status, 404, 'the id is not in the other event');
  assert.equal((await world.workspace(event)).modules.length, 3, 'refusals write nothing');
  // 열려 있고(OPEN) 행사 대형 화면과 독립 스크린 한 대에 떠 있는 투표, 상관없는 스크린 한 대.
  assert.equal((await world.run('manager', event, 'display.set', { type: 'poll', moduleId: poll.id })).status, 200);
  const pinned = await world.screen(event, '로비 화면', { kind: 'program', display: { type: 'poll', moduleId: poll.id } });
  const bystander = await world.screen(event, '입구 화면', { kind: 'timetable' });

  const done = await remove('programs', poll.id, event, 'remove-poll-1');
  assert.equal(done.status, 200, JSON.stringify(done.json));
  assert.deepEqual(done.json.removed, { id: poll.id, type: 'poll', responses: 2, entries: 0, questions: 0, draws: 0 });
  assert.deepEqual(done.json.lowered, { main: true, screens: 1, quizEnded: false });
  const lowered = await world.workspace(event);
  assert.equal(lowered.display.type, 'idle', 'the board is back to idle in the same command');
  assert.equal(lowered.display.moduleId, null);
  const pinnedNow = lowered.screens.find((item) => item.id === pinned.screen.id);
  assert.deepEqual(pinnedNow.content, { kind: 'welcome' }, 'a screen pinned to it goes back to the welcome screen');
  assert.equal(pinnedNow.revision, pinned.screen.revision + 1, 'and its revision moves so a stale console write stops');
  assert.deepEqual(lowered.screens.find((item) => item.id === bystander.screen.id).content, { kind: 'timetable' }, 'other screens are untouched');
  assert.equal((await remove('programs', poll.id, event, 'remove-poll-1')).status, 200, 'same command id replays the receipt');
  const again = await remove('manager', poll.id);
  assert.equal(again.status, 404, 'already deleted');
  const stored = await world.workspace(event);
  assert.deepEqual(stored.modules.map((item) => item.id).sort(), [qa.id, kept.id].sort());
  assert.equal(stored.responses.filter((row) => row.moduleId === poll.id).length, 0, 'its answers go with it');
  assert.deepEqual(stored.liveRun.order, [`qa:${qa.id}`], 'the run order forgets it');
  assert.equal(stored.liveRun.current, null);
  assert.equal(stored.audit.filter((row) => row.type === 'module.remove').length, 1, 'one audit row, not two');
  assert.match(stored.audit.find((row) => row.type === 'module.remove').detail, /점심 메뉴 삭제 \(화면에서 내림·진행 종료\)/u);
  assert.equal((await world.run('manager', event, 'live.run.save', { expectedRevision: stored.liveRun.revision, done: [`qa:${qa.id}`] })).status, 200, 'the run still saves');

  assert.equal((await remove('manager', qa.id)).status, 200, 'a draft Q&A goes too');
});

test('draw.program.delete: lowers an open, on-screen draw in the same command, removes its winners and own module, keeps the rewards', async () => {
  const guest = (id) => person(id, '참가자');
  const event = await world.event({ features: ['screen', 'draw', 'reward'], people: [guest, guest, guest] });
  const other = await world.event({ features: ['screen', 'draw'] });
  for (const who of event.participants) await world.scan(event, 'in1', who);
  const module = (await world.run('manager', event, 'module.save', { type: 'draw', title: '경품 추첨' })).json.module;
  assert.equal((await world.run('manager', event, 'module.status', { id: module.id, status: 'OPEN' })).status, 200);
  const saved = await world.run('manager', event, 'draw.program.save', {
    name: '경품 추첨', quota: 2, moduleId: module.id, status: 'OPEN', published: true, eligibility: 'PERSON', overlap: 'PROGRAM', requireLuckyNumber: false,
    prizeTiers: [{ name: '커피 쿠폰', count: 2 }],
  });
  assert.ok(saved.status < 300, JSON.stringify(saved.json));
  const program = saved.json.program;
  const run = await world.run('manager', event, 'draw.program.run', { id: program.id, count: 1, expectedRevision: program.revision, showOnScreen: true });
  assert.equal(run.status, 200, JSON.stringify(run.json));
  const removeDraw = (who, id, target = event) => world.run(who, target, 'draw.program.delete', { id });
  assert.equal((await world.run('manager', event, 'live.run.save', { expectedRevision: 0, order: [`draw:${program.id}`], current: `draw:${program.id}` })).status, 200);

  assert.equal((await removeDraw('staff', program.id)).status, 403);
  assert.equal((await removeDraw('manager', program.id, other)).status, 404, 'another event');
  assert.equal((await removeDraw('settings', program.id)).status, 403, 'needs the programs key');
  const linked = await world.run('manager', event, 'module.remove', { id: module.id });
  assert.equal(linked.status, 409, 'the linked draw module goes through its stage draw');
  assert.equal(linked.json.code, 'MODULE_LINKED_PROGRAM');
  const before = await world.workspace(event);
  assert.equal(before.display.type, 'draw', 'the result is on the board');
  assert.equal(before.drawPrograms.find((item) => item.id === program.id).status, 'OPEN', 'and the draw is still open');

  const rewardsBefore = before.rewards || [];
  const done = await removeDraw('programs', program.id);
  assert.equal(done.status, 200, JSON.stringify(done.json));
  assert.equal(done.json.removed.winners, 1);
  assert.equal(done.json.removed.moduleRemoved, true, 'its own engine module goes too');
  assert.deepEqual(done.json.lowered, { main: true, screens: 0, spinStopped: false });
  assert.equal((await removeDraw('manager', program.id)).status, 404, 'already deleted');
  const stored = await world.workspace(event);
  assert.equal((stored.drawPrograms || []).length, 0);
  assert.equal(stored.modules.some((item) => item.id === module.id), false);
  assert.deepEqual(stored.rewards || [], rewardsBefore, 'rewards already made stay for 경품 지급');
  assert.deepEqual(stored.liveRun.order, []);
  assert.equal(stored.display.type, 'idle', 'the board went back to idle with the delete');
  assert.match(stored.audit.find((row) => row.type === 'draw.program.delete').detail, /경품 추첨 삭제 \(화면에서 내림·진행 종료\)/u);
  const board = (await requestJson(harness.baseUrl, `/api/public/events/${event.slug}`)).json.workspace;
  assert.equal(JSON.stringify(board).includes(program.id), false, 'nothing public points at it');
  const boot = await requestJson(harness.baseUrl, `/api/events/${event.id}/bootstrap`, { cookie: world.cookies.manager });
  assert.equal(boot.status, 200, 'the console still reads the event');
});

test('draw.program.delete: a draw that takes entries goes with its entries and stops asking for them', async () => {
  const guest = (id) => person(id, '참가자');
  const event = await world.event({ features: ['draw'], people: [guest, guest] });
  const saved = await world.run('manager', event, 'draw.program.save', {
    name: '커피 추첨', quota: 1, newModule: true, status: 'DRAFT', published: false, eligibility: 'PERSON', overlap: 'EVENT', requireEntry: true, requireLuckyNumber: false,
  });
  assert.ok(saved.status < 300, JSON.stringify(saved.json));
  const program = saved.json.program;
  assert.equal((await world.run('manager', event, 'module.status', { id: program.moduleId, status: 'OPEN' })).status, 200);
  const enter = (who) => requestJson(harness.baseUrl, `/api/events/${event.id}/commands`, {
    method: 'POST', bearer: event.participants[who].ticket, body: { commandId: crypto.randomUUID(), command: 'draw.enter', payload: { moduleId: program.moduleId } },
  });
  assert.equal((await enter(0)).status, 201);
  assert.equal((await world.run('manager', event, 'attendee.spotlight.set', { kind: 'module', moduleId: program.moduleId })).status, 200);

  const done = await world.run('manager', event, 'draw.program.delete', { id: program.id });
  assert.equal(done.status, 200, JSON.stringify(done.json));
  assert.deepEqual(done.json.removed, { id: program.id, winners: 0, entries: 1, moduleRemoved: true });
  const stored = await world.workspace(event);
  assert.deepEqual(stored.modules, [], 'nothing is left that still takes entries');
  assert.deepEqual(stored.drawEntries, []);
  assert.equal(stored.attendeeSpotlight, undefined, 'the phones no longer point at it');
  assert.equal((await enter(1)).status, 404);
});

test('module.remove: a question of the running quiz ends the quiz and takes it off the board', async () => {
  const event = await world.event({ features: ['screen', 'quiz'] });
  const other = await world.event({ features: ['screen', 'quiz'] });
  const first = (await world.run('manager', event, 'module.save', { type: 'quiz', title: '첫 문제', answer: '가' })).json.module;
  const second = (await world.run('manager', event, 'module.save', { type: 'quiz', title: '둘째 문제', answer: '나' })).json.module;
  const started = await world.run('manager', event, 'quiz.live.start', { expectedRevision: 0 });
  assert.equal(started.status, 200, JSON.stringify(started.json));
  const opened = await world.run('manager', event, 'quiz.live.next', { expectedRevision: (await world.workspace(event)).quizLive.revision });
  assert.equal(opened.status, 200, JSON.stringify(opened.json));
  assert.equal((await world.run('staff', event, 'module.remove', { id: first.id })).status, 403, 'no programs key, still refused');
  assert.equal((await world.run('manager', other, 'module.remove', { id: first.id })).status, 404, 'another event, still refused');
  const running = await world.workspace(event);
  assert.equal(running.quizLive.active, true);
  assert.equal(running.modules.find((item) => item.id === first.id).status, 'OPEN', 'the first question is open');

  const done = await world.run('manager', event, 'module.remove', { id: first.id });
  assert.equal(done.status, 200, JSON.stringify(done.json));
  assert.equal(done.json.lowered.quizEnded, true);
  const stored = await world.workspace(event);
  assert.equal(stored.quizLive.active, false, 'the quiz run is over');
  assert.equal(stored.quizLive.phase, 'END');
  assert.notEqual(stored.display.type, 'quiz', 'the quiz is off the board');
  assert.deepEqual(stored.modules.map((item) => item.id), [second.id]);
  assert.notEqual(stored.modules[0].status, 'OPEN', 'nothing is left open');
});

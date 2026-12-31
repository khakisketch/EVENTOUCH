'use strict';

// 라이브 진행(live.run.save): 순서·지금 항목·끝난 항목 저장. 권한, 키 검증, 개정(revision) 검사,
// 같은 commandId 재전송, 부분 저장, 공개 투영·스크린 투영에 싣지 않는 것.

const { test: nodeTest, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { storedLiveRun, isLiveRunKey } = require('../server/live-run');
const { publicWorkspace } = require('../server/public-events');
const { startScreenHarness, createWorld, requestJson } = require('./helpers/screen-harness.cjs');
const { databaseUrl } = require('./helpers/postgres-api-server.cjs');

const test = databaseUrl ? nodeTest : (name, fn) => nodeTest(name, { skip: 'set EVENTOUCH_TEST_DATABASE_URL to an isolated PostgreSQL test database' }, fn);

nodeTest('stored live run is normalized: broken JSON degrades to an empty run, bad and duplicate keys are dropped', () => {
  assert.deepEqual(storedLiveRun(undefined), { revision: 0, order: [], current: null, done: [] });
  assert.deepEqual(storedLiveRun('x'), { revision: 0, order: [], current: null, done: [] });
  const kept = storedLiveRun({ revision: 3, order: ['draw:a', 'draw:a', 'bad', 'quizAll', 'poll:'], current: 'nope', done: ['notice:n1', 7] });
  assert.deepEqual(kept, { revision: 3, order: ['draw:a', 'quizAll'], current: null, done: ['notice:n1'] });
  assert.equal(isLiveRunKey('quizSet:qset-1'), true);
  assert.equal(isLiveRunKey('quizSet: x'), false);
  assert.equal(isLiveRunKey('unknown:1'), false);
  // 2026-12-22: 간단 추첨·Q&A·만족도도 순서에 오른다. 같은 꼴(공백 없음, 120자 이하)만 받는다.
  for (const key of ['pick:module-1', 'qa:module-2', 'survey:module-3', 'quizRank']) assert.equal(isLiveRunKey(key), true, key);
  assert.equal(isLiveRunKey('quizRank:x'), false);
  for (const key of ['pick:', 'qa: x', 'survey:' + 'x'.repeat(121), 'picks:1', 'qaa:1']) assert.equal(isLiveRunKey(key), false, key);
});

nodeTest('public projection never carries the live run', () => {
  const workspace = { modules: [], liveRun: { revision: 2, order: ['draw:a'], current: 'draw:a', done: [] } };
  const text = JSON.stringify(publicWorkspace(workspace, { features: ['screen', 'draw'] }));
  assert.equal(text.includes('liveRun'), false);
  assert.equal(text.includes('draw:a'), false);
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

test('live.run.save: permission, key validation, revision guard, replay, partial saves and no public exposure', async () => {
  const event = await world.event({ features: ['screen', 'draw', 'quiz', 'poll'] });
  const other = await world.event({ features: ['screen', 'draw'] });
  const mod = await world.run('manager', event, 'module.save', { type: 'draw', title: '무대 추첨' });
  const moduleId = mod.json.module.id;
  const program = await world.run('manager', event, 'draw.program.save', { name: '경품', quota: 1, moduleId, status: 'OPEN', published: true, eligibility: 'PERSON', overlap: 'PROGRAM' });
  assert.equal(program.status, 200, JSON.stringify(program.json));
  const programId = program.json.program.id;
  const foreignMod = await world.run('manager', other, 'module.save', { type: 'draw', title: '다른 행사' });
  const foreignProgram = await world.run('manager', other, 'draw.program.save', { name: '남의 경품', quota: 1, moduleId: foreignMod.json.module.id, status: 'OPEN', published: true, eligibility: 'PERSON', overlap: 'PROGRAM' });
  const poll = await world.run('manager', event, 'module.save', { type: 'poll', title: '투표', options: ['가', '나'] });
  const quiz = await world.run('manager', event, 'module.save', { type: 'quiz', title: '문제', options: ['1', '2'], answer: '1' });
  assert.equal(quiz.status < 300, true, JSON.stringify(quiz.json));
  const save = (actor, payload, id) => world.run(actor, event, 'live.run.save', payload, id ? { id } : undefined);

  assert.equal((await save('staff', { expectedRevision: 0, order: [] })).status, 403);
  assert.equal((await save('settings', { expectedRevision: 0, order: [] })).status, 403, 'needs the programs key');
  assert.equal((await save('manager', { order: [] })).status, 400, 'revision required');
  assert.equal((await save('manager', { expectedRevision: 0, order: ['draw:nope'] })).status, 404, 'unknown item');
  assert.equal((await save('manager', { expectedRevision: 0, order: [`draw:${foreignProgram.json.program.id}`] })).status, 404, 'another event item');
  assert.equal((await save('manager', { expectedRevision: 0, order: ['bogus'] })).status, 400, 'malformed key');
  assert.equal((await save('manager', { expectedRevision: 0, order: [`draw:${programId}`, `draw:${programId}`] })).status, 400, 'duplicate');
  assert.equal((await save('manager', { expectedRevision: 0, current: 'quizSet:nope' })).status, 404);
  assert.equal((await save('manager', { expectedRevision: 0, order: [`poll:${quiz.json.module.id}`] })).status, 404, 'a quiz is not a poll');
  // 2026-12-22: pick:/qa:/survey:는 같은 종류의 프로그램만 가리킨다.
  assert.equal((await save('manager', { expectedRevision: 0, order: [`pick:${poll.json.module.id}`] })).status, 404, 'a poll is not a simple draw');
  assert.equal((await save('manager', { expectedRevision: 0, order: [`qa:${moduleId}`] })).status, 404, 'a draw is not a Q&A');
  assert.equal((await save('manager', { expectedRevision: 0, order: [`survey:${foreignMod.json.module.id}`] })).status, 404, 'another event item');
  assert.equal((await world.workspace(event)).liveRun, undefined, 'refusals write nothing');

  const order = [`poll:${poll.json.module.id}`, `draw:${programId}`, 'quizAll'];
  const first = await save('programs', { expectedRevision: 0, order, current: order[0] }, 'live-run-1');
  assert.equal(first.status, 200, JSON.stringify(first.json));
  assert.equal(first.json.liveRun.revision, 1);
  assert.deepEqual(first.json.liveRun.order, order);
  assert.equal((await save('programs', { expectedRevision: 0, order, current: order[0] }, 'live-run-1')).status, 200, 'same command id replays the receipt');
  assert.equal((await world.workspace(event)).liveRun.revision, 1, 'a replay never writes twice');
  const stale = await save('manager', { expectedRevision: 0, done: [order[0]] });
  assert.equal(stale.status, 409);
  assert.equal(stale.json.code, 'LIVE_RUN_CHANGED');

  const progressed = await save('manager', { expectedRevision: 1, done: [order[0]], current: order[1] });
  assert.equal(progressed.status, 200, JSON.stringify(progressed.json));
  assert.deepEqual(progressed.json.liveRun, { revision: 2, order, current: order[1], done: [order[0]] }, 'a partial save keeps the other fields');
  const cleared = await save('manager', { expectedRevision: 2, current: null });
  assert.equal(cleared.json.liveRun.current, null);
  const picked = await save('manager', { expectedRevision: 3, current: `pick:${moduleId}` });
  assert.equal(picked.status, 200, JSON.stringify(picked.json));
  assert.equal(picked.json.liveRun.current, `pick:${moduleId}`, 'a simple draw module is a run item');
  assert.equal((await save('manager', { expectedRevision: 4, current: null })).json.liveRun.current, null);

  const stored = (await world.workspace(event)).liveRun;
  assert.deepEqual(stored.order, order);
  const board = (await requestJson(harness.baseUrl, `/api/public/events/${event.slug}`)).json.workspace;
  assert.equal(JSON.stringify(board).includes('liveRun'), false, 'console-only');
  const boot = await requestJson(harness.baseUrl, `/api/events/${event.id}/bootstrap`, { cookie: world.cookies.manager });
  assert.equal(boot.json.state.workspaces[event.id].liveRun.revision, 5, 'the console read carries it');
});

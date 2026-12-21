'use strict';

// 2026-12-21 owner: 객관식 퀴즈 · 순위 투표 · 전광판 장면.
// 서버 규칙: 검증, 권한, 재전송 영수증, 정답 숨김, 순위 동점, 장면 노출, 라이브 진행 키.

const { test: nodeTest, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { startScreenHarness, createWorld, requestJson, person } = require('./helpers/screen-harness.cjs');
const { databaseUrl } = require('./helpers/postgres-api-server.cjs');
const { storedScene, storedScenes } = require('../server/screen-scenes');
const { publicWorkspace } = require('../server/public-events');

const test = databaseUrl ? nodeTest : (name, fn) => nodeTest(name, { skip: 'set EVENTOUCH_TEST_DATABASE_URL to an isolated PostgreSQL test database' }, fn);

nodeTest('stored scenes drop broken rows and cap the text', () => {
  assert.equal(storedScene(null), null);
  assert.equal(storedScene({ id: 'a', template: 'nope' }), null);
  const scene = storedScene({ id: 'a', template: 'welcome', title: 'x'.repeat(200), background: 'red', show: { qr: true, bad: true } });
  assert.equal(scene.title.length, 60);
  assert.equal(scene.background, '#1b2a4a');
  assert.deepEqual(scene.show, { logo: false, qr: true, clock: false, venue: false });
  assert.equal(storedScenes([scene, { id: 'b' }]).length, 1);
});

nodeTest('projection: a scene is public only while it is on the main board', () => {
  const scene = { id: 'scene-1', template: 'welcome', title: '환영합니다', body: '', background: '#112233', show: {}, revision: 1 };
  const hidden = { id: 'scene-2', template: 'notice', title: '아직 비밀', body: '', background: '#112233', show: {}, revision: 1 };
  const event = { features: ['screen'] };
  const base = { screenScenes: [scene, hidden], modules: [] };
  const off = publicWorkspace({ ...base, display: { type: 'idle' } }, event);
  assert.deepEqual(off.scenes, []);
  assert.equal(JSON.stringify(off).includes('아직 비밀'), false);
  const on = publicWorkspace({ ...base, display: { type: 'scene', sceneId: 'scene-1' } }, event);
  assert.equal(on.display.type, 'scene');
  assert.equal(on.display.sceneId, 'scene-1');
  assert.deepEqual(on.scenes.map((item) => item.id), ['scene-1']);
  assert.equal(JSON.stringify(on).includes('아직 비밀'), false);
  const gone = publicWorkspace({ ...base, display: { type: 'scene', sceneId: 'missing' } }, event);
  assert.equal(gone.display.type, 'idle');
});

nodeTest('projection: a choice quiz never carries the answer before reveal', () => {
  const quiz = (extra) => ({ id: 'q1', type: 'quiz', title: '수도는?', status: 'OPEN', published: true, quizKind: 'choice',
    options: ['서울', '부산', '대구'], answer: '서울', answers: ['서울'], ...extra });
  const event = { features: ['quiz'] };
  const responses = [{ moduleId: 'q1', participantId: 'p1', answer: '서울' }, { moduleId: 'q1', participantId: 'p2', answer: '부산' }];
  const before = publicWorkspace({ modules: [quiz({ revealed: false })], responses }, event).modules[0];
  assert.deepEqual(before.options, ['서울', '부산', '대구']);
  assert.equal(before.quizKind, 'choice');
  assert.equal(before.answer, undefined);
  assert.equal(before.answers, undefined);
  assert.equal(before.counts, undefined, 'no per-option tally before the answer is public');
  assert.equal(JSON.stringify(before).includes('"서울","answers"'), false);
  const after = publicWorkspace({ modules: [quiz({ status: 'CLOSED', revealed: true })], responses }, event).modules[0];
  assert.equal(after.answer, '서울');
  assert.deepEqual(after.counts, [1, 1, 0]);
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

test('객관식 퀴즈: 보기 검증, 정답 채점, 주관식 그대로, 응답 뒤 수정 거절', async () => {
  const guest = (id) => person(id, '참가자');
  const event = await world.event({ features: ['screen', 'quiz'], people: [guest, guest] });
  const save = (payload, who = 'manager', id) => world.run(who, event, 'module.save', { type: 'quiz', title: '수도는?', ...payload }, id ? { id } : undefined);
  const choice = { quizKind: 'choice', options: ['서울', '부산', '대구'], answer: '서울' };

  assert.equal((await save(choice, 'staff')).status, 403);
  assert.equal((await save({ ...choice, options: ['서울'] })).status, 400, 'at least two');
  assert.equal((await save({ ...choice, options: ['1', '2', '3', '4', '5', '6', '7'] , answer: '1' })).status, 400, 'at most six');
  assert.equal((await save({ ...choice, options: ['서울', '서울', '부산'] })).status, 400, 'duplicate option');
  assert.equal((await save({ ...choice, options: ['서울', '서 울'] })).status, 400, 'duplicate after normalization');
  assert.equal((await save({ ...choice, answer: '제주' })).status, 400, 'answer must be an option');
  assert.equal((await save({ ...choice, answer: '' })).status, 400);
  assert.equal((await save({ ...choice, quizKind: 'weird' })).status, 400);
  assert.equal(((await world.workspace(event)).modules || []).length, 0, 'refusals write nothing');

  const saved = await save(choice, 'manager', 'choice-save-1');
  assert.equal(saved.status, 201, JSON.stringify(saved.json));
  assert.equal(saved.json.module.quizKind, 'choice');
  assert.deepEqual(saved.json.module.answers, ['서울']);
  assert.equal((await save(choice, 'manager', 'choice-save-1')).status, 200, 'same command id replays the receipt');
  assert.equal((await world.workspace(event)).modules.length, 1, 'a replay never writes twice');

  const text = await save({ title: '주관식', answer: '정답' });
  assert.equal(text.status, 201);
  assert.equal(text.json.module.quizKind, undefined, 'a text quiz carries no kind');

  const moduleId = saved.json.module.id;
  assert.equal((await world.run('manager', event, 'module.status', { id: moduleId, status: 'OPEN' })).status, 200);
  const submit = (who, answer) => requestJson(harness.baseUrl, `/api/events/${event.id}/commands`, {
    method: 'POST', bearer: event.participants[who].ticket, body: { commandId: `sub-${who}-${crypto.randomUUID()}`, command: 'response.submit', payload: { moduleId, answer } },
  });
  assert.equal((await submit(0, '제주')).status, 400, 'not one of the options');
  const first = await submit(0, '서울');
  assert.equal(first.status, 201, JSON.stringify(first.json));
  assert.equal((await submit(1, '부산')).status, 201);
  const stored = await world.workspace(event);
  assert.deepEqual(stored.responses.map((row) => [row.answer, row.autoGrade]), [['서울', true], ['부산', false]]);
  const open = (await requestJson(harness.baseUrl, `/api/public/events/${event.slug}`)).json.workspace.modules.find((row) => row.id === moduleId);
  assert.equal(JSON.stringify(open).includes('answer'), false, 'the public projection hides the correct option');
  assert.equal((await save({ ...choice, answer: '부산' }, 'manager')).status, 201, 'a new quiz is fine');
  assert.equal((await world.run('manager', event, 'module.save', { type: 'quiz', id: moduleId, title: '수도는?', ...choice, answer: '부산' })).status, 409, 'responses lock the definition');
  const reveal = await world.run('manager', event, 'module.reveal', { id: moduleId });
  assert.equal(reveal.status, 200, JSON.stringify(reveal.json));
  const done = (await requestJson(harness.baseUrl, `/api/public/events/${event.slug}`)).json.workspace.modules.find((row) => row.id === moduleId);
  assert.equal(done.answer, '서울');
  assert.deepEqual(done.counts, [1, 1, 0]);
});

test('순위 투표: 방식 저장, 같은 투표 규칙, 공개 투영에 방식과 득표', async () => {
  const guest = (id) => person(id, '심사');
  const event = await world.event({ features: ['screen', 'poll'], people: [guest, guest, guest] });
  const save = (payload, who = 'manager') => world.run(who, event, 'module.save', { type: 'poll', title: '최고의 팀', options: ['A팀', 'B팀', 'C팀'], ...payload });
  assert.equal((await save({ pollStyle: 'ranking' }, 'staff')).status, 403);
  assert.equal((await save({ pollStyle: 'podium' })).status, 400);
  const plain = await save({});
  assert.equal(plain.status, 201);
  assert.equal(plain.json.module.pollStyle, undefined, 'default is a plain bar poll');
  const ranking = await save({ pollStyle: 'ranking' });
  assert.equal(ranking.status, 201, JSON.stringify(ranking.json));
  assert.equal(ranking.json.module.pollStyle, 'ranking');
  const moduleId = ranking.json.module.id;
  const switched = await world.run('manager', event, 'module.save', { type: 'poll', id: moduleId, title: '최고의 팀', options: ['A팀', 'B팀', 'C팀'] });
  assert.equal(switched.json.module.pollStyle, undefined, 'turning it off removes the flag');
  await world.run('manager', event, 'module.save', { type: 'poll', id: moduleId, title: '최고의 팀', options: ['A팀', 'B팀', 'C팀'], pollStyle: 'ranking' });
  assert.equal((await world.run('manager', event, 'module.status', { id: moduleId, status: 'OPEN' })).status, 200);
  const vote = (who, answer) => requestJson(harness.baseUrl, `/api/events/${event.id}/commands`, {
    method: 'POST', bearer: event.participants[who].ticket, body: { commandId: `vote-${who}-${crypto.randomUUID()}`, command: 'response.submit', payload: { moduleId, answer } },
  });
  const first = await vote(0, 'B팀');
  assert.equal(first.status, 201, JSON.stringify(first.json));
  assert.equal((await vote(0, 'A팀')).status, 409, 'one vote per person');
  assert.equal((await vote(1, 'B팀')).status, 201);
  assert.equal((await vote(2, '없는 팀')).status, 400);
  const board = (await requestJson(harness.baseUrl, `/api/public/events/${event.slug}`)).json.workspace.modules.find((row) => row.id === moduleId);
  assert.equal(board.pollStyle, 'ranking');
  assert.deepEqual(board.counts, [0, 2, 0]);
});

test('전광판 장면: 저장·수정·삭제 규칙, 영수증, 화면에 띄우기와 노출', async () => {
  const event = await world.event({ features: ['screen'] });
  const noScreen = await world.event({ features: ['quiz'] });
  const save = (payload, who = 'manager', id, target = event) => world.run(who, target, 'scene.save', payload, id ? { id } : undefined);
  const welcome = { template: 'welcome', title: '환영합니다', body: '오늘 하루 즐겁게\n보내세요', background: '#112233', show: { qr: true, clock: true } };

  assert.equal((await save(welcome, 'staff')).status, 403);
  assert.equal((await save(welcome, 'settings')).status, 403, 'needs the programs key');
  assert.equal((await save(welcome, 'manager', undefined, noScreen)).status, 409, 'screen feature off');
  assert.equal((await save({ ...welcome, template: 'x' })).status, 400);
  assert.equal((await save({ ...welcome, title: '' })).status, 400, 'title required');
  assert.equal((await save({ ...welcome, title: '가'.repeat(61) })).status, 400);
  assert.equal((await save({ ...welcome, body: '가'.repeat(301) })).status, 400);
  assert.equal((await save({ ...welcome, background: 'blue' })).status, 400);
  assert.equal((await save({ ...welcome, show: { qr: 'yes' } })).status, 400);
  assert.equal((await save({ ...welcome, show: { sun: true } })).status, 400);
  assert.equal((await save({ template: 'image', title: '' })).status, 400, 'image scene needs a picture');
  assert.equal((await save({ ...welcome, id: 'scene-missing', expectedRevision: 1 })).status, 404);
  assert.equal((await world.workspace(event)).screenScenes, undefined, 'refusals write nothing');

  const created = await save(welcome, 'programs', 'scene-save-1');
  assert.equal(created.status, 201, JSON.stringify(created.json));
  const scene = created.json.scene;
  assert.equal(scene.revision, 1);
  assert.deepEqual(scene.show, { logo: false, qr: true, clock: true, venue: false });
  assert.equal((await save(welcome, 'programs', 'scene-save-1')).status, 200, 'replay');
  assert.equal((await world.workspace(event)).screenScenes.length, 1, 'a replay never writes twice');

  assert.equal((await save({ ...welcome, id: scene.id })).status, 400, 'edit needs the revision');
  const stale = await save({ ...welcome, id: scene.id, expectedRevision: 0 });
  assert.equal(stale.status, 409);
  assert.equal(stale.json.code, 'SCENE_CHANGED');
  const edited = await save({ ...welcome, id: scene.id, expectedRevision: 1, title: '두 번째 제목' });
  assert.equal(edited.status, 200, JSON.stringify(edited.json));
  assert.equal(edited.json.scene.revision, 2);

  // 화면에 띄우기: 공개 투영에는 띄운 장면만 나간다.
  const second = await save({ template: 'notice', title: '비공개 안내', body: '', show: {} });
  const publicNow = async () => (await requestJson(harness.baseUrl, `/api/public/events/${event.slug}`)).json.workspace;
  assert.deepEqual((await publicNow()).scenes, []);
  assert.equal((await world.run('staff', event, 'display.set', { type: 'scene', sceneId: scene.id })).status, 403);
  assert.equal((await world.run('manager', event, 'display.set', { type: 'scene', sceneId: 'nope' })).status, 404);
  const shown = await world.run('manager', event, 'display.set', { type: 'scene', sceneId: scene.id });
  assert.equal(shown.status, 200, JSON.stringify(shown.json));
  assert.equal(shown.json.display.sceneId, scene.id);
  const board = await publicNow();
  assert.equal(board.display.type, 'scene');
  assert.deepEqual(board.scenes.map((item) => item.id), [scene.id]);
  assert.equal(JSON.stringify(board).includes('비공개 안내'), false, 'unshown scenes never leave the server');
  const stalePin = await world.run('manager', event, 'display.set', { type: 'idle', expectedDisplay: { type: 'idle', moduleId: '', noticeId: '', drawId: '', at: '', hidden: false } });
  assert.equal(stalePin.status, 409, 'the stale snapshot guard still compares the scene');

  // 독립 스크린에는 장면을 따로 고정하지 않는다(대형 화면을 따르는 스크린은 그대로 본다).
  const pinned = await world.run('manager', event, 'screen.create', { name: '로비', content: { kind: 'program', display: { type: 'scene', sceneId: scene.id } } });
  assert.equal(pinned.status, 400, JSON.stringify(pinned.json));

  // 삭제: 확인한 revision, 화면에서 내려가고, 진행 순서에서도 빠진다.
  const run = await world.run('manager', event, 'live.run.save', { expectedRevision: 0, order: [`scene:${scene.id}`, `scene:${second.json.scene.id}`], current: `scene:${scene.id}` });
  assert.equal(run.status, 200, 'live-run accepts scene keys: ' + JSON.stringify(run.json));
  assert.equal((await world.run('manager', event, 'live.run.save', { expectedRevision: 1, order: ['scene:ghost'] })).status, 404);
  assert.equal((await world.run('staff', event, 'scene.delete', { id: scene.id, expectedRevision: 2 })).status, 403);
  assert.equal((await world.run('manager', event, 'scene.delete', { id: scene.id, expectedRevision: 1 })).status, 409);
  assert.equal((await world.run('manager', event, 'scene.delete', { id: scene.id })).status, 400);
  const removed = await world.run('manager', event, 'scene.delete', { id: scene.id, expectedRevision: 2 }, { id: 'scene-del-1' });
  assert.equal(removed.status, 200, JSON.stringify(removed.json));
  const stored = await world.workspace(event);
  assert.deepEqual(stored.screenScenes.map((item) => item.id), [second.json.scene.id]);
  assert.equal(stored.display.type, 'idle', 'the board goes back when its scene is deleted');
  assert.deepEqual(stored.liveRun.order, [`scene:${second.json.scene.id}`]);
  assert.equal(stored.liveRun.current, null);
  assert.equal((await world.run('manager', event, 'scene.delete', { id: scene.id, expectedRevision: 2 })).status, 404);
  assert.equal((await publicNow()).display.type, 'idle');
});

test('전광판 장면: 장면은 30개까지', async () => {
  const event = await world.event({ features: ['screen'] });
  for (let index = 0; index < 30; index += 1) {
    const saved = await world.run('manager', event, 'scene.save', { template: 'notice', title: `안내 ${index}` });
    assert.equal(saved.status, 201, `${index}: ${JSON.stringify(saved.json)}`);
  }
  assert.equal((await world.run('manager', event, 'scene.save', { template: 'notice', title: '서른한 번째' })).status, 400);
});

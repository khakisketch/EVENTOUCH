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
  // 2026-12-28: 화면을 만들면 화면 기능이 같이 켜진다(콘솔에는 기능 목록이 없다). 잘못된 내용이면 아무것도 켜지지 않는다.
  const featuresOf = async (target) => (await harness.database.query('SELECT payload FROM events WHERE id = $1', [target.id])).rows[0].payload.features;
  assert.equal((await save({ ...welcome, title: '' }, 'manager', undefined, noScreen)).status, 400);
  assert.deepEqual(await featuresOf(noScreen), ['quiz'], 'a refused save switches nothing on');
  assert.equal((await save(welcome, 'manager', undefined, noScreen)).status, 201);
  assert.deepEqual(await featuresOf(noScreen), ['quiz', 'screen']);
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

  // 2026-12-28: 만든 자리에서 TV를 골라 띄우므로 장면도 TV 한 대에 따로 띄울 수 있다. 없는 장면은 거절한다.
  const pinned = await world.run('manager', event, 'screen.create', { name: '로비', content: { kind: 'program', display: { type: 'scene', sceneId: scene.id } } });
  assert.equal(pinned.status, 201, JSON.stringify(pinned.json));
  assert.equal((await world.run('manager', event, 'screen.create', { name: '무대', content: { kind: 'program', display: { type: 'scene', sceneId: 'scene-none' } } })).status, 404, 'an unknown scene is refused');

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

test('전광판 장면: 장면은 100개까지', async () => {
  const event = await world.event({ features: ['screen'] });
  for (let index = 0; index < 100; index += 1) {
    const saved = await world.run('manager', event, 'scene.save', { template: 'notice', title: `안내 ${index}` });
    assert.equal(saved.status, 201, `${index}: ${JSON.stringify(saved.json)}`);
  }
  assert.equal((await world.run('manager', event, 'scene.save', { template: 'notice', title: '백한 번째' })).status, 400);
});

// ---- 2026-12-22 owner: 전광판 장면을 PPT처럼 — 자유 요소 -----------------------------------------

const el = (id, extra = {}) => ({ id, kind: 'text', x: 10, y: 10, w: 40, h: 20, z: 0, text: '안내', ...extra });

nodeTest('scene elements: a fixed-slot scene reads as the same look in elements; a free scene keeps its own', () => {
  const welcome = storedScene({ id: 'w', template: 'welcome', title: '환영합니다', body: '즐거운 하루', background: '#1b2a4a', show: { logo: true, qr: true, clock: true, venue: true } });
  assert.equal(welcome.free, false);
  assert.deepEqual(welcome.elements.map((item) => item.live || item.kind), ['logo', 'clock', 'text', 'text', 'venue', 'qr']);
  assert.equal(welcome.elements.find((item) => item.kind === 'text').text, '환영합니다');
  assert.equal(welcome.elements.every((item) => item.x >= 0 && item.y >= 0 && item.x + item.w <= 100.01 && item.y + item.h <= 100.01), true, 'every legacy element sits on the slide');
  // a light background reads with dark ink
  assert.equal(storedScene({ id: 'l', template: 'notice', title: '안내', background: '#f8fafc' }).elements[0].style.color, '#262626');
  // a picture scene: photo + shade + text, the old look
  const picture = storedScene({ id: 'p', template: 'image', title: '', image: { fileId: 'f1', name: 'a.png' } });
  assert.deepEqual(picture.elements.map((item) => item.kind), ['image', 'shape']);
  assert.equal(picture.elements[0].imageRef.fileId, 'f1');
  const free = storedScene({ id: 'f', template: 'blank', elements: [el('a'), { id: 'bad', kind: 'nope', x: 0, y: 0, w: 1, h: 1 }, { id: 'live', kind: 'live', live: 'sun', x: 0, y: 0, w: 1, h: 1 }] });
  assert.equal(free.free, true);
  assert.deepEqual(free.elements.map((item) => item.id), ['a'], 'broken stored elements are dropped, not rendered');
  assert.equal(storedScene({ id: 'e', template: 'blank', elements: [] }).elements.length, 0, 'an empty free scene stays empty');
});

test('전광판 장면 요소: 저장 검증, 하위 호환, 다른 행사 이미지와 권한 거부', async () => {
  const event = await world.event({ features: ['screen'] });
  const other = await world.event({ features: ['screen'] });
  const noScreen = await world.event({ features: ['quiz'] });
  const putFile = async (target, id, createdBy = world.ids.manager) => harness.database.query(
    `INSERT INTO stored_files (id, event_id, storage_key, original_name, content_type, size_bytes, created_by) VALUES ($1, $2, $1, 'photo.jpg', 'image/jpeg', 1000, $3)`,
    [id, target.id, createdBy]);
  await putFile(event, `own-${world.suffix}`);
  await putFile(other, `foreign-${world.suffix}`);
  await putFile(event, `guest-${world.suffix}`, null);
  const save = (payload, who = 'manager', target = event) => world.run(who, target, 'scene.save', { template: 'blank', ...payload });
  const bad = async (payload, why) => assert.equal((await save(payload)).status, 400, why);

  assert.equal((await save({ elements: [el('a')] }, 'staff')).status, 403, 'staff cannot edit scenes');
  assert.equal((await save({ elements: [el('a')] }, 'settings')).status, 403, 'needs the programs key');
  assert.equal((await save({ elements: [el('a')] }, 'manager', noScreen)).status, 201, 'making a screen switches the screen feature on');
  assert.equal((await save({ elements: [el('a')] }, 'other')).status, 403, 'an account without a grant is refused');

  await bad({ elements: 'x' }, 'elements must be a list');
  await bad({ elements: Array.from({ length: 41 }, (_, index) => el(`e${index}`, { z: index })) }, 'at most 40 elements');
  await bad({ elements: [el('a', { text: '가'.repeat(501) })] }, 'text length');
  await bad({ elements: [el('a', { surprise: 1 })] }, 'unknown key');
  await bad({ elements: [el('a', { x: 80, w: 40 })] }, 'leaves the slide');
  await bad({ elements: [el('a', { w: 0 })] }, 'too small');
  await bad({ elements: [el('a'), el('a', { z: 1 })] }, 'duplicate id');
  await bad({ elements: [el('a', { id: 'a b' })] }, 'bad id');
  await bad({ elements: [el('a', { kind: 'video' })] }, 'unknown kind');
  await bad({ elements: [el('a', { z: -1 })] }, 'bad z');
  await bad({ elements: [el('a', { style: { color: 'red' } })] }, 'bad colour');
  await bad({ elements: [el('a', { style: { opacity: 2 } })] }, 'opacity range');
  await bad({ elements: [el('a', { style: { size: 4 } })] }, 'font size range');
  await bad({ elements: [{ id: 'l', kind: 'live', live: 'sun', x: 0, y: 0, w: 10, h: 10, z: 0 }] }, 'unknown live kind');
  await bad({ elements: [{ id: 'l', kind: 'live', live: 'qr', text: 'x', x: 0, y: 0, w: 10, h: 10, z: 0 }] }, 'live carries no text');
  await bad({ elements: [el('a')], background: 'blue' }, 'background colour');
  await bad({ elements: [el('a')], title: '가'.repeat(61) }, 'name length');
  await bad({ elements: [{ id: 'i', kind: 'image', imageRef: { fileId: `foreign-${world.suffix}` }, x: 0, y: 0, w: 50, h: 50, z: 0 }] }, 'a picture of another event is refused');
  await bad({ elements: [{ id: 'i', kind: 'image', imageRef: { fileId: `guest-${world.suffix}` }, x: 0, y: 0, w: 50, h: 50, z: 0 }] }, 'a guest upload is not an operator picture');
  await bad({ elements: [{ id: 'i', kind: 'image', imageRef: { fileId: 'nope' }, x: 0, y: 0, w: 50, h: 50, z: 0 }] }, 'a missing file');
  await bad({ elements: [{ id: 'i', kind: 'image', imageRef: { url: 'http://x/y.png' }, x: 0, y: 0, w: 50, h: 50, z: 0 }] }, 'no urls');
  await bad({ elements: [{ id: 'i', kind: 'image', imageRef: { fileId: `own-${world.suffix}` }, focus: { x: 50, y: 50, zoom: 9 }, x: 0, y: 0, w: 50, h: 50, z: 0 }] }, 'a photo is not enlarged without end');
  await bad({ elements: [el('a', { focus: { x: 50, y: 50, zoom: 1 } })] }, 'only a photo has a part to show');
  assert.equal((await world.workspace(event)).screenScenes, undefined, 'refusals write nothing');

  const elements = [
    el('a', { text: '환영합니다\r\n즐거운 하루', style: { size: 80, color: '#ffffff', align: 'center' } }),
    { id: 'i', kind: 'image', imageRef: { fileId: `own-${world.suffix}`, name: 'ignored-by-server' }, fit: 'cover', focus: { x: 20, y: 0, zoom: 2 }, alt: '무대 사진', x: 50, y: 10, w: 40, h: 40, z: 1 },
    { id: 'q', kind: 'live', live: 'qr', x: 80, y: 62, w: 14, h: 25, z: 2, style: { fill: '#FFFFFF', pad: 12 } },
    { id: 's', kind: 'shape', shape: 'ellipse', x: 0, y: 60, w: 30, h: 30, z: 3, style: { fill: '#111111', opacity: 0.5 } },
  ];
  const created = await save({ elements, background: '#112233', title: '' });
  assert.equal(created.status, 201, JSON.stringify(created.json));
  const scene = created.json.scene;
  assert.equal(scene.free, true);
  assert.equal(scene.title, '환영합니다 즐거운 하루', 'the name comes from the first text');
  assert.equal(scene.revision, 1);
  const stored = (await world.workspace(event)).screenScenes[0];
  assert.equal(stored.elements.length, 4);
  assert.equal(stored.elements[0].text, '환영합니다\n즐거운 하루');
  assert.equal(stored.elements[0].style.color, '#FFFFFF', 'colours are stored upper case like the report');
  assert.equal(stored.elements[1].imageRef.type, 'image/jpeg', 'the picture is the server-resolved file, not what the client sent');
  assert.equal(stored.elements[1].imageRef.name, 'photo.jpg');

  // the next save needs the revision; a stale one is a conflict
  assert.equal((await save({ id: scene.id, elements })).status, 400);
  assert.equal((await save({ id: scene.id, expectedRevision: 0, elements })).status, 409);
  const edited = await save({ id: scene.id, expectedRevision: 1, elements: elements.slice(0, 2), title: '내 이름' });
  assert.equal(edited.status, 200, JSON.stringify(edited.json));
  assert.equal(edited.json.scene.title, '내 이름');
  assert.equal(edited.json.scene.revision, 2);

  // 대형 화면: 띄운 장면만, 요소와 사진 정보만 공개한다.
  const shown = await world.run('manager', event, 'display.set', { type: 'scene', sceneId: scene.id });
  assert.equal(shown.status, 200, JSON.stringify(shown.json));
  const board = (await requestJson(harness.baseUrl, `/api/public/events/${event.slug}`)).json.workspace;
  const publicScene = board.scenes[0];
  assert.deepEqual(publicScene.elements.map((item) => item.id), ['a', 'i']);
  assert.equal(publicScene.elements[1].imageRef.fileId, `own-${world.suffix}`);
  assert.deepEqual(publicScene.elements[1].focus, { x: 20, y: 0, zoom: 2 }, 'the TV shows the part of the photo the operator chose');
  assert.equal(JSON.stringify(publicScene).includes('created_by'), false);

  // 하위 호환: 고정 칸으로 저장된 옛 장면은 그대로 읽히고, 요소 저장으로 이어서 고칠 수 있다.
  const old = await world.event({ features: ['screen'], extraWorkspace: {
    screenScenes: [{ id: 'old-1', template: 'welcome', title: '옛 장면', body: '안내 문구', background: '#14532d', image: null, show: { logo: false, qr: true, clock: false, venue: false }, revision: 3, updatedAt: '2026-12-21T00:00:00.000Z' }],
    display: { type: 'scene', sceneId: 'old-1' },
  } });
  const oldBoard = (await requestJson(harness.baseUrl, `/api/public/events/${old.slug}`)).json.workspace;
  assert.equal(oldBoard.display.type, 'scene');
  assert.deepEqual(oldBoard.scenes[0].elements.map((item) => item.live || item.text), ['옛 장면', '안내 문구', 'qr'], 'the old fixed slots arrive as elements');
  assert.equal(oldBoard.scenes[0].background, '#14532d');
  const upgraded = await world.run('manager', old, 'scene.save', { id: 'old-1', expectedRevision: 3, template: 'welcome', elements: [el('n', { text: '새 글' })] });
  assert.equal(upgraded.status, 200, JSON.stringify(upgraded.json));
  assert.equal(upgraded.json.scene.revision, 4);
  assert.equal((await world.workspace(old)).screenScenes[0].elements[0].text, '새 글');
});

test('전광판 장면 순서: 한 번씩 담은 목록만, 권한·기능·바뀐 목록 거부, 내용·revision은 그대로', async () => {
  const event = await world.event({ features: ['screen'] });
  const noScreen = await world.event({ features: ['quiz'] });
  const ids = [];
  for (const title of ['첫째', '둘째', '셋째']) {
    const saved = await world.run('manager', event, 'scene.save', { template: 'blank', title, elements: [el(`t-${ids.length}`, { text: title })] });
    assert.equal(saved.status, 201, JSON.stringify(saved.json));
    ids.push(saved.json.scene.id);
  }
  const reorder = (order, who = 'manager', target = event, id) => world.run(who, target, 'scene.reorder', { order }, id ? { id } : undefined);
  assert.equal((await reorder([ids[2], ids[0], ids[1]], 'staff')).status, 403);
  assert.equal((await reorder([ids[2], ids[0], ids[1]], 'settings')).status, 403, 'needs the programs key');
  assert.equal((await reorder([ids[2], ids[0], ids[1]], 'manager', noScreen)).status, 409, 'screen feature off');
  assert.equal((await reorder('x')).status, 400);
  assert.equal((await reorder([ids[0], ids[0], ids[1]])).status, 400, 'duplicates');
  assert.equal((await reorder([ids[0], ids[1]])).status, 409, 'a scene is missing');
  assert.equal((await reorder([ids[0], ids[1], ids[2], 'extra'])).status, 409, 'an unknown scene');
  assert.equal((await reorder([ids[0], ids[1], 'ghost'])).status, 409, 'a ghost instead of a scene');
  const before = (await world.workspace(event)).screenScenes;
  assert.deepEqual(before.map((item) => item.id), ids, 'refusals change nothing');
  const moved = await reorder([ids[2], ids[0], ids[1]], 'manager', event, 'reorder-1');
  assert.equal(moved.status, 200, JSON.stringify(moved.json));
  const after = (await world.workspace(event)).screenScenes;
  assert.deepEqual(after.map((item) => item.id), [ids[2], ids[0], ids[1]]);
  assert.deepEqual(after.map((item) => item.revision), [1, 1, 1], 'content and revision are untouched');
  assert.equal((await reorder([ids[2], ids[0], ids[1]], 'manager', event, 'reorder-1')).status, 200, 'replay');
  assert.deepEqual((await world.workspace(event)).screenScenes.map((item) => item.id), [ids[2], ids[0], ids[1]]);
});

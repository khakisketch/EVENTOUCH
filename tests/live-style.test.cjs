'use strict';

// 이벤트 라이브 화면 꾸미기(live.style.save): 길이·색·모양·파일 검증, 행사 기본 + 프로그램별 덮어쓰기,
// 개정(revision) 검사, 권한, 공개 투영이 허용한 값만 내보내는 것, 예전 럭키드로우 스타일·퀴즈 색으로의 대체.

const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { test: nodeTest, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { storedLiveStyle, storedStyle, styleIsEmpty } = require('../server/live-style');
const { publicWorkspace } = require('../server/public-events');
const { startScreenHarness, createWorld, requestJson } = require('./helpers/screen-harness.cjs');
const { databaseUrl } = require('./helpers/postgres-api-server.cjs');
const { floorplanPng } = require('./helpers/floorplan-image.cjs');

const test = databaseUrl ? nodeTest : (name, fn) => nodeTest(name, { skip: 'set EVENTOUCH_TEST_DATABASE_URL to an isolated PostgreSQL test database' }, fn);
const web = (file) => import(pathToFileURL(path.join(__dirname, '..', 'apps/web/lib', file)).href);

nodeTest('stored style is normalized: broken JSON degrades to empty fields, lengths and colors are bounded', () => {
  assert.equal(styleIsEmpty(storedStyle(undefined)), true);
  assert.equal(styleIsEmpty(storedStyle('x')), true);
  const kept = storedStyle({ title: 'a'.repeat(100), guide: 'b'.repeat(200), textColor: '#ABCDEF', bgColor: 'red', cellShape: 'triangle', logo: { fileId: '' } });
  assert.equal(kept.title.length, 40);
  assert.equal(kept.guide.length, 80);
  assert.equal(kept.textColor, '#abcdef');
  assert.equal(kept.bgColor, '');
  assert.equal(kept.cellShape, '');
  assert.equal(kept.logo, null);
  assert.deepEqual(storedLiveStyle(null).programs, {});
});

nodeTest('public projection: only allowed style values and public files; other modules and secrets never appear', () => {
  const workspace = {
    modules: [{ id: 'm1', type: 'draw', title: '추첨', status: 'OPEN', published: true, drawHistory: [] }, { id: 'm2', type: 'poll', title: '비공개', status: 'DRAFT', published: false }],
    liveStyle: {
      revision: 4, secret: 'no',
      default: { title: '환영', textColor: '#112233', cellShape: 'round', bgImage: { fileId: 'bg1', type: 'image/png', size: 100, name: 'bg.png', storageKey: 'private/key' }, logo: { fileId: '../bad', type: 'image/png', size: 5 }, internal: 1 },
      programs: { m1: { guide: '안내', accentColor: '#ff0000' }, m2: { title: '숨김' }, ghost: { title: '없는 프로그램' } },
    },
  };
  const projected = publicWorkspace(workspace, { features: ['screen', 'draw'] }).liveStyle;
  assert.deepEqual(Object.keys(projected.default).sort(), ['bgImage', 'cellShape', 'textColor', 'title']);
  assert.deepEqual(Object.keys(projected.default.bgImage).sort(), ['fileId', 'name', 'size', 'type']);
  assert.equal(projected.default.logo, undefined, 'a malformed file id is dropped');
  assert.deepEqual(Object.keys(projected.programs), ['m1']);
  const text = JSON.stringify(projected);
  for (const secret of ['revision', 'secret', 'storageKey', 'private/key', 'internal', '숨김', 'ghost']) assert.equal(text.includes(secret), false, secret);
  assert.equal(publicWorkspace(workspace, { features: ['draw'] }).liveStyle, null, 'screen feature off');
  assert.equal(publicWorkspace({ modules: [] }, { features: ['screen'] }).liveStyle, null, 'nothing stored');
});

nodeTest('client resolve: program override over event default over the older draw style and quiz colors', async () => {
  const live = await web('live-style.ts');
  const view = live.parseLiveStyle('slug', {
    default: { title: '기본 제목', textColor: '#111111', logo: { fileId: 'logo1' } },
    programs: { m1: { textColor: '#222222', cellShape: 'square' } },
  });
  const drawLegacy = { draw: { textColor: '#999999', bgColor: '#000001', bgImage: '/old.png' }, quiz: { menuTitle: '퀴즈', textColor: '#aaaaaa', bgColor: '#000002' } };
  const own = live.resolveLiveStyle(view, { kind: 'draw', moduleId: 'm1' }, drawLegacy);
  assert.equal(own.textColor, '#222222');
  assert.equal(own.cellShape, 'square');
  assert.equal(own.title, '기본 제목');
  assert.equal(own.bgColor, '#000001', 'a field nobody set in the new style keeps the older draw style');
  assert.equal(own.logo, '/api/public/events/slug/files/logo1');
  const other = live.resolveLiveStyle(view, { kind: 'draw', moduleId: 'm9' }, drawLegacy);
  assert.equal(other.textColor, '#111111');
  const quiz = live.resolveLiveStyle(null, { kind: 'quiz', moduleId: 'q1' }, drawLegacy);
  assert.equal(quiz.textColor, '#aaaaaa');
  assert.equal(quiz.bgColor, '#000002');
  assert.equal(quiz.title, '', 'the quiz menu title stays with the quiz opening scene');
  assert.equal(live.liveStyleIsEmpty(live.resolveLiveStyle(null, { kind: 'other', moduleId: null }, {})), true, 'nothing set: the original screen');
  const none = live.resolveLiveStyle(null, { kind: 'draw', moduleId: null }, drawLegacy);
  assert.equal(none.bgImage, '/old.png', 'old LD-03 style still works with no new style at all');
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

const upload = async (event, bytes) => {
  const response = await fetch(`${harness.baseUrl}/api/events/${event.id}/files?name=logo.png&commandId=live-style-up-${Math.random().toString(36).slice(2)}`, {
    method: 'POST', headers: { cookie: world.cookies.manager, 'content-type': 'image/png' }, body: bytes,
  });
  return { status: response.status, json: await response.json().catch(() => ({})) };
};

test('live.style.save: permission, validation, default + per-program override, revision guard, reset and file ownership', async () => {
  const event = await world.event({ features: ['screen', 'draw', 'quiz'] });
  const other = await world.event({ features: ['screen'] });
  const module = await world.run('manager', event, 'module.save', { type: 'draw', title: '무대 추첨' });
  const moduleId = module.json.module.id;
  const save = (actor, payload, id) => world.run(actor, event, 'live.style.save', payload, id ? { id } : undefined);

  assert.equal((await save('staff', { scope: 'default', style: { title: '환영' } })).status, 403);
  assert.equal((await save('settings', { scope: 'default', style: { title: '환영' } })).status, 403, 'needs the programs key');
  assert.equal((await save('manager', { style: { title: 'x' } })).status, 400, 'scope required');
  assert.equal((await save('manager', { scope: 'default', style: { title: 'a'.repeat(41) } })).status, 400);
  assert.equal((await save('manager', { scope: 'default', style: { guide: 'b'.repeat(81) } })).status, 400);
  assert.equal((await save('manager', { scope: 'default', style: { textColor: 'red' } })).status, 400);
  assert.equal((await save('manager', { scope: 'default', style: { cellShape: 'star' } })).status, 400);
  assert.equal((await save('manager', { scope: 'program', moduleId: 'nope', style: { title: 'x' } })).status, 404);
  assert.equal((await world.workspace(event)).liveStyle, undefined, 'refusals write nothing');

  const first = await save('manager', { scope: 'default', expectedRevision: 0, style: { title: '환영합니다', guide: '휴대폰으로 참여하세요', textColor: '#FFFFFF', bgColor: '#FFFFFE', cellShape: 'round' } }, 'live-style-1');
  assert.equal(first.status, 200, JSON.stringify(first.json));
  assert.equal(first.json.liveStyle.revision, 1);
  assert.equal(first.json.lowContrast, true, 'near-identical text and background colors warn');
  assert.equal((await save('manager', { scope: 'default', expectedRevision: 0, style: { title: '환영합니다', guide: '휴대폰으로 참여하세요', textColor: '#FFFFFF', bgColor: '#FFFFFE', cellShape: 'round' } }, 'live-style-1')).status, 200, 'same command id and payload replays the receipt');
  assert.equal((await world.workspace(event)).liveStyle.revision, 1, 'a replay never writes twice');
  const stale = await save('manager', { scope: 'default', expectedRevision: 0, style: { title: '늦은 저장' } });
  assert.equal(stale.status, 409);
  assert.equal(stale.json.code, 'LIVE_STYLE_CHANGED');

  const mine = await save('manager', { scope: 'program', moduleId, expectedRevision: 1, style: { title: '이 프로그램만', accentColor: '#E76D26' } });
  assert.equal(mine.status, 200, JSON.stringify(mine.json));
  assert.equal(mine.json.liveStyle.programs[moduleId].accentColor, '#e76d26');

  // 공개 투영(대형 화면·독립 스크린이 읽는 것): 허용한 값만.
  await world.run('manager', event, 'module.status', { id: moduleId, status: 'OPEN' });
  const board = (await requestJson(harness.baseUrl, `/api/public/events/${event.slug}`)).json.workspace;
  assert.equal(board.liveStyle.default.title, '환영합니다');
  assert.equal(board.liveStyle.programs[moduleId].title, '이 프로그램만');
  assert.equal(JSON.stringify(board.liveStyle).includes('revision'), false);

  // 로고: 이 행사의 그림만. 다른 행사 파일은 거절, 공개 파일 주소로 열린다.
  const own = await upload(event, floorplanPng());
  assert.equal(own.status, 201, JSON.stringify(own.json));
  const foreign = await upload(other, floorplanPng());
  assert.equal((await save('manager', { scope: 'default', style: { logo: { fileId: foreign.json.file.fileId } } })).status, 404, 'another event file');
  const withLogo = await save('manager', { scope: 'default', style: { logo: { fileId: own.json.file.fileId }, bgImage: { fileId: own.json.file.fileId } } });
  assert.equal(withLogo.status, 200, JSON.stringify(withLogo.json));
  assert.equal((await fetch(`${harness.baseUrl}/api/public/events/${event.slug}/files/${own.json.file.fileId}`)).status, 200);
  assert.equal((await fetch(`${harness.baseUrl}/api/public/events/${other.slug}/files/${own.json.file.fileId}`)).status, 404);

  // 되돌리기: 칸 비우기, 프로그램 범위 통째로, 기본 통째로.
  const cleared = await save('manager', { scope: 'default', style: { logo: null, title: '' } });
  assert.equal(cleared.json.liveStyle.default.logo, null);
  assert.equal((await save('manager', { scope: 'program', moduleId, reset: true })).status, 200);
  assert.equal((await world.workspace(event)).liveStyle.programs[moduleId], undefined);
  assert.equal((await save('manager', { scope: 'default', reset: true })).status, 200);
  const after = (await requestJson(harness.baseUrl, `/api/public/events/${event.slug}`)).json.workspace;
  assert.equal(after.liveStyle, null, 'reset: the original screen');

  // 2026-12-28: 콘솔에 기능 목록이 없다. 화면을 꾸미면 화면 기능이 같이 켜지고, 권한이 없는 계정은 아무것도 켜지 못한다.
  const noScreen = await world.event({ features: ['draw'] });
  const features = async () => (await harness.database.query('SELECT payload FROM events WHERE id = $1', [noScreen.id])).rows[0].payload.features;
  assert.equal((await world.run('staff', noScreen, 'live.style.save', { scope: 'default', style: { title: 'x' } })).status, 403);
  assert.deepEqual(await features(), ['draw'], 'a refused command switches nothing on');
  assert.equal((await world.run('manager', noScreen, 'live.style.save', { scope: 'default', style: { title: 'x' } })).status, 200);
  assert.deepEqual(await features(), ['draw', 'screen']);
});

test('old stored LD-03 draw style and quizConfig keep projecting untouched next to the new style', async () => {
  const event = await world.event({ features: ['screen', 'draw', 'quiz'] });
  assert.equal((await world.run('manager', event, 'draw.style.save', { textColor: '#102030', bgColor: '#405060' })).status, 200);
  assert.equal((await world.run('manager', event, 'quiz.config.save', { menuTitle: '퀴즈쇼', textColor: '#ffffff', bgColor: '#000000' })).status, 200);
  assert.equal((await world.run('manager', event, 'live.style.save', { scope: 'default', style: { cellShape: 'square' } })).status, 200);
  const board = (await requestJson(harness.baseUrl, `/api/public/events/${event.slug}`)).json.workspace;
  assert.equal(board.drawStyle.textColor, '#102030');
  assert.equal(board.quizConfig.menuTitle, '퀴즈쇼');
  assert.equal(board.liveStyle.default.cellShape, 'square');
});

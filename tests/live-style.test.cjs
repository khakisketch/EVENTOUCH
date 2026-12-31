'use strict';

// 이벤트 라이브 화면 꾸미기(live.style.save): 길이·색·모양·파일 검증, 행사 기본 + 이벤트별 덮어쓰기(룰렛·퀴즈 묶음·팀 투표 포함),
// 개정(revision) 검사, 권한, 공개 투영이 허용한 값만 내보내는 것, 예전 럭키드로우 스타일·퀴즈 색으로의 대체.

const { test: nodeTest, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { storedLiveStyle, storedStyle, styleIsEmpty, styleTargets, pruneLiveStyle } = require('../server/live-style');
const { publicWorkspace } = require('../server/public-events');
const { startScreenHarness, createWorld, requestJson } = require('./helpers/screen-harness.cjs');
const { databaseUrl } = require('./helpers/postgres-api-server.cjs');
const { floorplanPng } = require('./helpers/floorplan-image.cjs');
const { loadWebModule } = require('./helpers/web-module.cjs');

const test = databaseUrl ? nodeTest : (name, fn) => nodeTest(name, { skip: 'set EVENTOUCH_TEST_DATABASE_URL to an isolated PostgreSQL test database' }, fn);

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
  assert.deepEqual(storedStyle({ wheelColors: ['#AB1234', '#001122'], button: ' 돌리기 ' }).wheelColors, ['#ab1234', '#001122']);
  assert.equal(storedStyle({ button: ' 돌리기 ' }).button, '돌리기');
  for (const [key, max] of [['title', 40], ['guide', 80], ['button', 8]]) assert.equal(storedStyle({ [key]: '🎉'.repeat(max + 1) })[key], '🎉'.repeat(max), '저장이 받아 준 그림 글자를 읽을 때 반으로 자르지 않는다');
  for (const bad of [['#ab1234'], ['#ab1234', 'red'], Array(7).fill('#ab1234'), 'x', { length: 2 }]) assert.equal(storedStyle({ wheelColors: bad }).wheelColors, null, JSON.stringify(bad));
  assert.equal(styleIsEmpty(storedStyle({ wheelColors: ['#ab1234', '#001122'] })), false);
});

nodeTest('꾸밀 수 있는 이벤트: 만든 룰렛·퀴즈 묶음·팀 투표까지이고, 지운 이벤트의 꾸미기는 남지 않는다', () => {
  const workspace = {
    modules: [{ id: 'q1', type: 'quiz' }, { id: 'd1', type: 'draw' }, null], quizSets: [{ id: 's1', moduleIds: ['q1'] }], teams: [{ id: 't1', name: '한 팀' }],
    rouletteConfig: { prizes: [], status: 'CLOSED' }, roulettes: [{ id: 'w1', name: '점심', prizes: [{ id: 'p' }], status: 'OPEN' }],
    liveStyle: { revision: 3, default: { title: '행사' }, programs: { d1: { guide: 'ㄱ' }, 'roulette:w1': { button: '돌리기' }, 'quizSet:s1': { guide: 'ㄴ' }, quizAll: { guide: 'ㄷ' }, teamVote: { guide: 'ㄹ' }, roulette: { button: '옛것' }, gone: { guide: 'ㅁ' } } },
  };
  assert.deepEqual([...styleTargets(workspace)].sort(), ['d1', 'q1', 'quizAll', 'quizSet:s1', 'roulette:w1', 'teamVote'].sort(), '새 행사의 빈 룰렛 자리는 꾸밀 것이 아니다');
  pruneLiveStyle(workspace);
  assert.deepEqual(Object.keys(workspace.liveStyle.programs).sort(), ['d1', 'quizAll', 'quizSet:s1', 'roulette:w1', 'teamVote'].sort());
  assert.deepEqual([workspace.liveStyle.revision, workspace.liveStyle.default.title], [3, '행사'], '다른 값은 그대로다');
  Object.assign(workspace, { modules: [], quizSets: [], teams: [], roulettes: [] });
  pruneLiveStyle(workspace);
  assert.deepEqual(workspace.liveStyle.programs, {});
  for (const empty of [{}, null, { liveStyle: null }, { liveStyle: { programs: 'x' } }]) assert.doesNotThrow(() => pruneLiveStyle(empty));
});

nodeTest('아직 열지 않은 이벤트의 꾸민 제목은 참가자에게 먼저 나가지 않는다', () => {
  const wheel = (id, status) => ({ id, name: `${id} 룰렛`, status, prizes: [{ id: 'p', label: '커피', quantity: 3, weight: null }], version: 1 });
  const workspace = {
    modules: [{ id: 'q1', type: 'quiz', title: '첫 문제', status: 'DRAFT', published: false, answer: '하나' }], quizSets: [{ id: 's1', title: '오전 퀴즈', moduleIds: ['q1'] }],
    rouletteConfig: { prizes: [{ id: 'p', label: '우산', quantity: 1, weight: null }], status: 'CLOSED' }, roulettes: [wheel('open', 'OPEN'), wheel('soon', 'DRAFT')],
    liveStyle: { revision: 1, default: {}, programs: { roulette: { title: '깜짝 룰렛' }, 'roulette:open': { title: '점심 룰렛', button: '돌리기', wheelColors: ['#C2272D', '#fff4e6'] }, 'roulette:soon': { title: '비밀 룰렛' }, 'quizSet:s1': { guide: '정답은 하나' }, quizAll: { guide: '모두' }, teamVote: { guide: '투표' } } },
  };
  const shown = (extra = {}, features = ['screen', 'draw', 'quiz', 'vote']) => publicWorkspace({ ...workspace, ...extra }, { features }).liveStyle?.programs ?? {};
  assert.deepEqual(shown(), { 'roulette:open': { title: '점심 룰렛', button: '돌리기', wheelColors: ['#c2272d', '#fff4e6'] } });
  assert.deepEqual(Object.keys(shown({ rouletteConfig: { ...workspace.rouletteConfig, status: 'OPEN' } })).sort(), ['roulette', 'roulette:open']);
  assert.deepEqual(Object.keys(shown({ quizLive: { active: true, setId: 's1', moduleIds: ['q1'], index: 0, phase: 'INTRO', revision: 1 } })).sort(), ['quizAll', 'quizSet:s1', 'roulette:open'], '진행을 시작하면 첫 문제 전에도 보인다');
  assert.deepEqual(Object.keys(shown({ modules: [{ ...workspace.modules[0], status: 'OPEN', published: true }] })).sort(), ['quizAll', 'quizSet:s1', 'roulette:open']);
  assert.deepEqual(shown({}, ['screen', 'quiz']), {}, '추첨 기능이 꺼지면 룰렛의 꾸미기도 나가지 않는다');

  // 같은 문제를 쓰는 다음 퀴즈의 꾸미기는, 그 퀴즈를 시작하거나 순위를 화면에 띄울 때 나간다.
  const names = (extra, features) => Object.keys(shown({ rouletteConfig: undefined, roulettes: [], ...extra }, features)).sort();
  const two = { modules: [{ ...workspace.modules[0], status: 'CLOSED', published: true }], quizSets: [workspace.quizSets[0], { id: 's2', title: '깜짝 퀴즈', moduleIds: ['q1'] }],
    liveStyle: { ...workspace.liveStyle, programs: { 'quizSet:s1': { guide: 'ㄱ' }, 'quizSet:s2': { title: '깜짝 상품' } } } };
  const rank = { type: 'quizrank', setId: 's2' };
  assert.deepEqual(names(two), ['quizSet:s1']);
  assert.deepEqual(names({ ...two, quizLive: { active: false, phase: 'END', setId: 's2', moduleIds: ['q1'], index: 0, revision: 9 } }), ['quizSet:s1', 'quizSet:s2'], '끝난 퀴즈의 꾸미기는 남는다');
  assert.deepEqual(names({ ...two, display: rank }), ['quizSet:s1', 'quizSet:s2']);
  const tv = (display, extra = {}) => [{ id: 'tv', content: { kind: 'program', display }, ...extra }];
  assert.deepEqual(names({ ...two, screens: tv(rank) }), ['quizSet:s1', 'quizSet:s2']);
  assert.deepEqual(names({ ...two, screens: tv(rank, { revokedAt: '2026-12-29T00:00:00.000Z' }) }), ['quizSet:s1'], '끊은 TV는 띄운 것이 아니다');

  // 팀 투표: 만들기만 한 것은 나가지 않는다. 설정이 없던 예전 행사는 그대로 보인다.
  const vote = (extra) => names({ teams: [{ id: 't', name: '한 팀', order: 1 }], voteConfig: { pickCount: 1, status: 'CLOSED', resultsPublished: false }, liveStyle: { ...workspace.liveStyle, programs: { teamVote: { guide: '깜짝 투표' } } }, ...extra }, ['screen', 'poll']);
  assert.deepEqual(vote({}), []);
  for (const extra of [{ voteConfig: undefined }, { voteConfig: { pickCount: 1, status: 'OPEN' } }, { voteConfig: { pickCount: 1, status: 'CLOSED', resultsPublished: true } },
    { votes: [{ id: 'v', participantId: 'p', picks: [] }] }, { display: { type: 'vote' } }, { screens: tv({ type: 'vote' }) }]) assert.deepEqual(vote(extra), ['teamVote'], JSON.stringify(extra));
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

nodeTest('client resolve: program override over event default over the older draw style and quiz colors', () => {
  const live = loadWebModule('lib/live-style.ts');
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

test('이벤트마다의 꾸미기: 룰렛은 돌림판 색과 버튼 글까지, 지우면 꾸미기도 함께 지워진다', async () => {
  const event = await world.event({ features: ['screen', 'draw', 'quiz'] });
  const run = async (command, payload) => { const response = await world.run('manager', event, command, payload); assert.ok(response.status < 300, `${command} ${response.status} ${JSON.stringify(response.json)}`); return response.json; };
  const save = (moduleId, style, more = {}) => world.run('manager', event, 'live.style.save', { scope: 'program', moduleId, style, ...more });
  const programs = async () => (await world.workspace(event)).liveStyle.programs;
  const phone = async () => (await requestJson(harness.baseUrl, `/api/public/events/${event.slug}`)).json.workspace.liveStyle?.programs ?? {};

  assert.equal((await save('roulette', { button: '돌리기' })).status, 404, '만들지 않은 룰렛은 꾸밀 수 없다');
  const prizes = [{ id: 'p1', label: '커피', quantity: 5 }, { id: 'p2', label: '우산', quantity: 5 }];
  await run('roulette.config.save-reviewed', { expectedVersion: 0, status: 'OPEN', prizes });
  const made = await run('roulette.config.save-reviewed', { create: true, expectedVersion: 0, name: '점심 룰렛', status: 'DRAFT', prizes });
  const lunch = `roulette:${made.rouletteId}`;
  const poll = (await run('module.save', { type: 'poll', title: '점심 메뉴', options: ['밥', '국수'] })).module.id;
  const quiz = await run('quiz.bulk.save', { setTitle: '오전 퀴즈', questions: [{ title: '첫 문제', quizKind: 'text', answers: ['하나'] }] });
  const set = `quizSet:${quiz.quizSet.id}`;

  for (const [style, field] of [[{ button: '아홉 글자나 되는 말' }, 'button'], [{ button: 7 }, 'button'], [{ wheelColors: ['#c2272d'] }, 'wheelColors'], [{ wheelColors: Array(7).fill('#c2272d') }, 'wheelColors'], [{ wheelColors: ['#c2272d', 'red'] }, 'wheelColors'], [{ wheelColors: '#c2272d' }, 'wheelColors']]) {
    const refused = await save(lunch, style);
    assert.deepEqual([refused.status, refused.json.field], [400, field], JSON.stringify(style));
  }
  for (const id of [poll, set, 'quizAll']) assert.equal((await save(id, { wheelColors: ['#c2272d', '#fff4e6'] })).status, 400, '돌림판 색은 룰렛에만 있다');
  assert.equal((await save('teamVote', { guide: 'x' })).status, 404, '팀이 없으면 팀 투표도 없다');
  assert.equal((await world.run('manager', event, 'live.style.save', { scope: 'default', style: { button: '돌리기' } })).status, 400);
  assert.equal((await world.workspace(event)).liveStyle, undefined, '거절은 아무것도 남기지 않는다');

  const look = { title: '점심 한 판', guide: '한 사람에 한 번', button: '돌리기', bgColor: '#14234B', wheelColors: ['#C2272D', '#FFF4E6'] };
  const saved = await save(lunch, look, { expectedRevision: 0 });
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  assert.deepEqual(saved.json.liveStyle.programs[lunch].wheelColors, ['#c2272d', '#fff4e6']);
  for (const id of ['roulette', poll, set, 'quizAll']) assert.equal((await save(id, { guide: `${id} 안내` })).status, 200, id);
  assert.deepEqual(await phone(), { roulette: { guide: 'roulette 안내' } }, '열어 둔 룰렛의 것만 나간다');
  await run('roulette.config.save-reviewed', { id: made.rouletteId, expectedVersion: made.rouletteConfigVersion, status: 'OPEN' });
  assert.deepEqual((await phone())[lunch], { ...look, bgColor: '#14234b', wheelColors: ['#c2272d', '#fff4e6'] });

  // 색만 원래대로: 나머지는 남는다.
  assert.equal((await save(lunch, { wheelColors: null, bgColor: null })).status, 200);
  assert.deepEqual((await phone())[lunch], { title: '점심 한 판', guide: '한 사람에 한 번', button: '돌리기' });

  const version = (await world.workspace(event)).roulettes.find((wheel) => wheel.id === made.rouletteId).version;
  await run('roulette.delete', { id: made.rouletteId, expectedVersion: version });
  await run('module.remove', { id: poll });
  await run('quiz.set.delete', { id: quiz.quizSet.id });
  assert.deepEqual(Object.keys(await programs()).sort(), ['quizAll', 'roulette'], '남은 이벤트의 꾸미기만 남는다');
  await run('module.delete', { ids: [quiz.modules[0].id] });
  assert.deepEqual(Object.keys(await programs()), ['roulette'], '문제를 모두 지우면 퀴즈의 꾸미기도 지워진다');
  await run('roulette.delete', { expectedVersion: (await world.workspace(event)).rouletteConfigVersion });
  assert.deepEqual(await programs(), {});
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

'use strict';

// 2026-12-21 owner: 객관식 퀴즈 · 순위 투표 · 전광판 장면 — 웹 쪽 모델과 화면 계약.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const web = path.join(root, 'apps/web');
const read = (...parts) => fs.readFileSync(path.join(web, ...parts), 'utf8');
const runModel = require('../apps/web/app/console/events/[id]/run/live-run-model.ts');
const scenes = require('../apps/web/lib/screen-scenes.ts');
const ranking = require('../apps/web/lib/poll-ranking.ts');
const schedule = require('../apps/web/app/console/events/[id]/live/live-schedule.ts');
const nav = require('../apps/web/app/console/console-navigation.ts');

test('ranking: most votes first, ties share a rank (1, 1, 3), equal rows keep their order', () => {
  const rows = ranking.rankRows(['가', '나', '다', '라'], [2, 5, 5, 0]);
  assert.deepEqual(rows.map((row) => [row.name, row.rank]), [['나', 1], ['다', 1], ['가', 3], ['라', 4]]);
  assert.deepEqual(ranking.rankRows(['가', '나'], [0, 0]).map((row) => row.rank), [1, 1]);
  assert.deepEqual(ranking.rankRows(['가'], []).map((row) => row.count), [0]);
});

test('scene parsing keeps only known templates, colors and toggles; ink follows the background', () => {
  assert.equal(scenes.parseScene({ id: 'a', template: 'x' }), null);
  const scene = scenes.parseScene({ id: 'a', template: 'break', title: '쉬는 시간', background: 'nope', show: { clock: true, qr: 1 }, revision: 3 });
  assert.equal(scene.background, scenes.SCENE_DEFAULT_BACKGROUND);
  assert.deepEqual(scene.show, { logo: false, qr: false, clock: true, venue: false });
  assert.equal(scene.revision, 3);
  assert.equal(scenes.parseScenes([{ id: 'a', template: 'welcome' }, null, { id: 'b' }]).length, 1);
  assert.equal(scenes.sceneInkFor('#f8fafc'), 'dark');
  assert.equal(scenes.sceneInkFor('#1b2a4a'), 'light');
  assert.deepEqual(scenes.SCENE_TEMPLATES.map((item) => item.label), ['환영 인사', '안내 공지', '일정·휴식', '이미지 전체']);
  assert.equal(scenes.SCENES_MAX, 30);
});

const source = (extra = {}) => ({
  features: ['screen', 'poll'], quizSets: [], quizzes: [], drawPrograms: [],
  polls: [{ id: 'm1', title: '최고의 팀', ranking: true }, { id: 'm2', title: '일반 투표' }],
  scenes: [{ id: 's1', title: '환영합니다' }],
  notices: [],
  display: { type: 'idle', moduleId: '', noticeId: '' },
  displaySnapshot: { type: 'idle', moduleId: '', noticeId: '', drawId: '', at: '', hidden: false },
  quizLive: null, liveRun: { revision: 0, order: [], current: null, done: [] },
  ...extra,
});

test('live run: a ranking poll says 득표순 결과 보이기, a scene shows then moves on, scenes join 오늘 순서', () => {
  const keys = runModel.orderedItems(source()).map((item) => item.key);
  assert.deepEqual(keys, ['poll:m1', 'poll:m2', 'scene:s1']);
  assert.equal(runModel.planNext(source()).label, '득표순 결과 보이기');
  const plain = runModel.planNext(source({ liveRun: { revision: 1, order: [], current: 'poll:m2', done: ['poll:m1'] } }));
  assert.equal(plain.label, '투표 결과 보이기');
  const afterRanking = runModel.planNext(source({ display: { type: 'poll', moduleId: 'm1', noticeId: '' } }));
  assert.equal(afterRanking.label, '다음 순서로');
  const done = { liveRun: { revision: 2, order: [], current: 'scene:s1', done: ['poll:m1', 'poll:m2'] } };
  const show = runModel.planNext(source(done));
  assert.equal(show.label, '장면 보이기');
  assert.deepEqual(show.act, { t: 'show', display: { type: 'scene', sceneId: 's1' } });
  assert.equal(show.itemKey, 'scene:s1');
  const shown = runModel.planNext(source({ ...done, display: { type: 'scene', moduleId: '', noticeId: '' }, displaySnapshot: { type: 'scene', moduleId: '', noticeId: '', drawId: '', sceneId: 's1', at: '', hidden: false } }));
  assert.equal(shown.label, '다음 순서로');
  assert.deepEqual(shown.act, { t: 'finish' });
});

test('display model: a scene is a screen choice, its payload and on-air label', () => {
  const display = { type: 'scene', moduleId: '', noticeId: '', drawId: '', sceneId: 's1' };
  assert.equal(schedule.displayKey(display), 'scene|s1');
  assert.deepEqual(schedule.displayPayload('scene|s1'), { type: 'scene', sceneId: 's1' });
  const options = { notices: [], modules: [], approvedPhotos: 0, approvedQuestions: 0, scenes: [{ id: 's1', title: '환영합니다' }] };
  assert.equal(schedule.currentDisplayLabel(display, options), '장면 · 환영합니다');
});

test('the menu is unchanged: scenes live inside the 라이브 진행 page, no new rail row', () => {
  const group = nav.EVENT_MENU_GROUPS.find((item) => item.id === 'live');
  assert.deepEqual(group.items, ['programs', 'liveRun', 'programsDraw', 'programsPoll', 'programsQuiz', 'programsQa', 'programsSurvey', 'screensStatus']);
  assert.match(read('app/console/events/[id]/run/LiveRunWorkspace.tsx'), /<SceneStudio/);
});

test('scene studio: a thumbnail strip and 「장면 편집」; the full-window deck holds one primary 저장, a delete dialog, order and present', () => {
  const studio = read('app/console/events/[id]/run/SceneStudio.tsx');
  const deck = read('app/console/events/[id]/run/SceneDeck.tsx');
  const editor = read('app/console/events/[id]/run/SceneSlideEditor.tsx');
  // 2026-12-22 owner: 장면은 PPT처럼 — 라이브 진행에는 썸네일 줄과 「장면 편집」만, 편집은 창 전체 화면(SceneDeck).
  assert.equal((deck.match(/variant="primary"/g) ?? []).length, 1);
  assert.equal((studio.match(/variant="primary"/g) ?? []).length + (editor.match(/variant="primary"/g) ?? []).length, 0);
  assert.equal([studio, deck, editor].map((text) => (text.match(/variant="secondary"/g) ?? []).length).reduce((a, b) => a + b, 0), 0);
  assert.match(deck, /presentation="dialog"/);
  assert.match(studio, /아직 만든 장면이 없습니다/);
  assert.match(studio, /canEdit \? \(/, 'editing buttons only render for an account that may write');
  assert.match(studio, /장면 편집/);
  assert.match(studio, /<SceneDeck/);
  assert.match(studio, /<SceneStage/);
  assert.match(deck, /SCENE_CHANGED/);
  assert.match(deck, /<SceneSlideEditor/);
  assert.match(deck, /시작 틀/);
  assert.match(deck, /role="dialog" aria-modal="true"/, 'the deck covers the whole window like the report editor');
  assert.match(deck, /저장하지 않은 변경/, 'closing with unsaved changes asks first');
  assert.match(deck, /ArrowRight/, '화면으로 열기 pages with ←/→');
  assert.match(deck, /draggable/, 'the thumbnail list can be reordered by dragging');
  const sent = new Set([...[studio, deck].flatMap((text) => [...text.matchAll(/send\("([a-z.]+)"/g)].map((match) => match[1]))]);
  assert.deepEqual([...sent].sort(), ['display.set', 'scene.delete', 'scene.reorder', 'scene.save']);
  for (const file of ['scene-studio', 'scene-deck', 'scene-editor']) {
    const css = read(`app/console/events/[id]/run/${file}.module.css`);
    assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b/);
    assert.doesNotMatch(css, /font-size:\s*\d+px/);
  }
});

test('the board draws scenes, the ranking podium and the option grid from the public projection only', () => {
  const board = read('app/screen/[slug]/DisplayBoard.tsx');
  assert.match(board, /data\.display\.type === "scene"/);
  assert.match(board, /<SceneBoard/);
  assert.match(board, /RankingBoard/);
  assert.match(board, /QuizOptionGrid/);
  const keys = fs.readFileSync(path.join(root, 'server/screen-projection.js'), 'utf8');
  assert.match(keys, /'scenes'/, 'follow and independent screens receive the shown scene');
  const stage = read('app/screen/[slug]/scene-stage.module.css');
  assert.match(stage, /aspect-ratio: 16 \/ 9/);
  assert.match(stage, /word-break: keep-all/);
  const engage = read('app/screen/[slug]/engage-stage.module.css');
  assert.match(engage, /grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/);
  assert.match(engage, /word-break: keep-all/);
  const grid = read('app/screen/[slug]/board-engage.tsx');
  assert.match(grid, /아직 투표가 없습니다/);
});

test('phone: a choice quiz is large lettered buttons with one 제출 button, never a text input', () => {
  const client = read('app/event/[slug]/engage/EngageClient.tsx');
  assert.match(client, /module\.quizKind === "choice"/);
  assert.match(client, /styles\.optionButton/);
  assert.match(client, /String\.fromCharCode\(65 \+ index\)/);
  const css = read('app/event/[slug]/engage/engage.module.css');
  assert.match(css, /\.optionButton\s*\{[^}]*min-height: 56px/);
});

test('console editor: quiz kind and poll style are chosen, a choice quiz sends options and the correct one', () => {
  const programs = read('app/console/events/[id]/programs/ProgramsWorkspace.tsx');
  assert.match(programs, /payload\.quizKind = "choice"/);
  assert.match(programs, /payload\.answer = draft\.choiceOptions\[draft\.correctIndex\]\.trim\(\)/);
  assert.match(programs, /payload\.pollStyle = draft\.pollStyle/);
  const fields = require('../apps/web/lib/quiz-choice.ts');
  assert.equal(fields.choiceIssue(['서울'], 0), '보기를 2개 이상 쓰세요.');
  assert.equal(fields.choiceIssue(['서울', '서 울'], 0), '같은 보기가 있습니다. 서로 다르게 쓰세요.');
  assert.equal(fields.choiceIssue(['서울', ''], 1), '보기를 2개 이상 쓰세요.');
  assert.equal(fields.choiceIssue(['서울', '부산', '', ''], 2), '정답으로 고른 보기가 비어 있습니다.');
  assert.equal(fields.choiceIssue(['서울', '부산'], 1), null);
  const operator = read('lib/operator-context.ts');
  assert.match(operator, /Object\.hasOwn\(input, "quizKind"\)/, 'a lost reply is confirmed against the kind that was sent');
  assert.match(operator, /Object\.hasOwn\(input, "pollStyle"\)/);
});

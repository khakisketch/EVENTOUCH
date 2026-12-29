'use strict';

// 2026-12-21 owner: 객관식 퀴즈 · 순위 투표 · 전광판 장면 — 웹 쪽 모델과 화면 계약.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const web = path.join(root, 'apps/web');
const read = (...parts) => fs.readFileSync(path.join(web, ...parts), 'utf8');
const boardModel = require('../apps/web/app/console/events/[id]/live-board/live-board-model.ts');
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
  assert.equal(scenes.SCENES_MAX, 100);
});

const poll = (id, title, ranking) => ({ id, type: 'poll', title, status: 'CLOSED', published: true, entry: false, entries: 0, lastDraw: null, options: ['가', '나'], questions: [], received: 0, afterClose: true, version: 1, ranking });
const source = (extra = {}) => ({
  quizSets: [], quizzes: [], drawPrograms: [], quizRankCount: 0, questions: [], responses: [], roulette: null, vote: null, lucky: { min: 1, max: 900, given: 0 }, inside: 0,
  modules: [poll('m1', '최고의 팀', true), poll('m2', '일반 투표', false)],
  scenes: [{ id: 's1', title: '환영합니다' }], sceneRaw: [], logoFileId: '', venueName: '', closedModules: [],
  display: { type: 'idle', moduleId: '', noticeId: '', drawId: '', programId: '', sceneId: '', at: '', hidden: false },
  quizLive: null, spotlight: null,
  ...extra,
});

// 2026-12-22 owner: 라이브 진행 → 라이브 이벤트 현황. 득표순 투표와 장면은 현황의 카드로 실행한다.
test('live board: a closed poll opens its result, a scene card goes up on the big screen and reads as on air', () => {
  const cards = boardModel.boardCards(source());
  assert.deepEqual(cards.map((item) => item.key).sort(), ['poll:m1', 'poll:m2', 'scene:s1']);
  const cardOf = (key, from = cards) => from.find((item) => item.key === key);
  assert.equal(cardOf('poll:m1').state, 'done', 'a closed poll is finished: its card opens the result');
  assert.deepEqual(boardModel.launchSteps(cardOf('scene:s1'), source(), [{ kind: 'main' }]), [{ show: { type: 'scene', sceneId: 's1' } }]);
  const shown = source({ display: { type: 'scene', moduleId: '', noticeId: '', drawId: '', programId: '', sceneId: 's1', at: '', hidden: false } });
  assert.equal(cardOf('scene:s1', boardModel.boardCards(shown)).state, 'onAir');
});

test('display model: a scene is a screen choice, its payload and on-air label', () => {
  const display = { type: 'scene', moduleId: '', noticeId: '', drawId: '', sceneId: 's1' };
  assert.equal(schedule.displayKey(display), 'scene|s1');
  assert.deepEqual(schedule.displayPayload('scene|s1'), { type: 'scene', sceneId: 's1' });
  const options = { notices: [], modules: [], approvedPhotos: 0, approvedQuestions: 0, scenes: [{ id: 's1', title: '환영합니다' }] };
  assert.equal(schedule.currentDisplayLabel(display, options), '장면 · 환영합니다');
});

test('scenes are made on their 전광판 장면 setting page of 라이브 이벤트 and shown from 현황', () => {
  // 2026-12-22 owner (2차): 라이브 이벤트는 현황 한 화면 — 전광판 장면은 현황의 「설정」·「＋ 만들기」로 여는 설정 화면이다.
  const group = nav.EVENT_MENU_GROUPS.find((item) => item.id === 'live');
  assert.deepEqual(group.items, ['liveBoard', 'programsPhoto', 'rewards']);
  assert.ok(nav.LIVE_BOARD_SETTING_PAGE_IDS.includes('programsScene'));
  const tab = read('app/console/events/[id]/scenes/ScenesWorkspace.tsx');
  assert.match(tab, /<SceneStudio/);
  assert.match(tab, /canShow=\{false\}/, 'the making side only sets up; 띄우기 is on 현황');
});

test('scene studio: a thumbnail strip and 「장면 편집」; the full-window deck holds one primary 저장, a delete dialog, order and present', () => {
  const studio = read('app/console/events/[id]/scenes/SceneStudio.tsx');
  const deck = read('app/console/events/[id]/scenes/SceneDeck.tsx');
  const editor = read('app/console/events/[id]/scenes/SceneSlideEditor.tsx');
  // 2026-12-22 owner: 장면은 PPT처럼 — 전광판 장면 탭에는 썸네일 줄과 「장면 편집」만, 편집은 창 전체 화면(SceneDeck).
  // 2026-12-28: 저장하고 나면 같은 자리가 「화면에 띄우기」로 바뀐다. 두 버튼은 한 번에 하나만 보인다.
  assert.match(deck, /\{onShow && current && !dirty\s*\? <ProductButton type="button" variant="primary"[^\n]*>화면에 띄우기<\/ProductButton>\s*: <ProductButton type="button" variant="primary"[^\n]*>저장<\/ProductButton>\}/);
  assert.equal((deck.match(/variant="primary"/g) ?? []).length, 2);
  assert.equal((studio.match(/variant="primary"/g) ?? []).length + (editor.match(/variant="primary"/g) ?? []).length, 0);
  // 2026-12-29: 흰 단추는 하나 — 시작 틀과 나란한 다른 길 「파일 고르기」(PPT·PDF·그림).
  assert.equal([studio, deck, editor].map((text) => (text.match(/variant="secondary"/g) ?? []).length).reduce((a, b) => a + b, 0), 1);
  assert.match(deck, /variant="secondary"[^\n]*>파일 고르기<\/ProductButton>/);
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
  assert.deepEqual([...sent].sort(), ['display.set', 'live.style.save', 'scene.delete', 'scene.reorder', 'scene.save']);
  for (const file of ['scene-studio', 'scene-deck', 'scene-editor']) {
    const css = read(`app/console/events/[id]/scenes/${file}.module.css`);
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

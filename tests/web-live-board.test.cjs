'use strict';

// 라이브 이벤트 현황 (owner 2026-12-22: 라이브 진행을 걷어 내고 현황 → 「어느 화면에 띄울까요?」 → 실행 → 같은 팝업이 조작 패널).
// 메뉴·옛 주소, 팝업이 부르는 기존 명령, 카드·화면 고르기·실행 차례·조작 버튼·내리기의 순수 모델.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const events = path.join(root, 'apps/web/app/console/events/[id]');
const read = (file) => fs.readFileSync(path.join(events, file), 'utf8').replace(/\r\n/g, '\n');
const nav = require('../apps/web/app/console/console-navigation.ts');
const model = require('../apps/web/app/console/events/[id]/live-board/live-board-model.ts');

test('라이브 이벤트 opens on 현황; 라이브 진행 is gone and its old address redirects', () => {
  const group = nav.EVENT_MENU_GROUPS.find((item) => item.id === 'live');
  assert.deepEqual(group.items, ['liveBoard', 'programs', 'programsDraw', 'programsPoll', 'programsQuiz', 'programsQa', 'programsSurvey', 'programsScene', 'screensStatus']);
  assert.equal(nav.railLabel('liveBoard'), '라이브 이벤트 현황');
  assert.equal(nav.railLabel('programsScene'), '전광판 장면');
  assert.equal(nav.consolePageHref('liveBoard', 'e1'), '/console/events/e1/live-board');
  assert.deepEqual(nav.resolveConsolePage('/console/events/e1/live-board'), { pageId: 'liveBoard', eventId: 'e1' });
  assert.equal(nav.consolePageHref('programsScene', 'e1'), '/console/events/e1/scenes');
  assert.equal(nav.isMenuPageVisible('liveBoard', { features: [], canManageEvidencePhotos: false }), true);
  assert.equal(nav.isMenuPageVisible('programsScene', { features: ['poll'], canManageEvidencePhotos: false }), false, 'scenes need the screen feature');
  assert.equal('liveRun' in nav.CONSOLE_PAGES, false);
  const redirect = read('run/page.tsx');
  assert.match(redirect, /redirect\(`\/console\/events\/\$\{encodeURIComponent\(id\)\}\/live-board\$\{item\}`\)/);
  assert.deepEqual(fs.readdirSync(path.join(events, 'run')), ['page.tsx'], 'only the redirect is left of 라이브 진행');
  for (const gone of ['오늘 순서', '행사장 화면을 어떻게 연결하셨나요', '처음부터 다시', 'useAdvanceKeys']) {
    for (const file of ['live-board/LiveBoardWorkspace.tsx', 'live-board/LaunchDialog.tsx', 'live-board/ScreenConnection.tsx']) assert.equal(read(file).includes(gone), false, `${file}: ${gone}`);
  }
});

test('the board lists cards, the dialog asks where, runs existing commands and keeps a slot for 돌리기/멈추기', () => {
  const page = read('live-board/LiveBoardWorkspace.tsx');
  const dialog = read('live-board/LaunchDialog.tsx');
  assert.match(page, /지금 대형 화면/);
  assert.match(page, /라이브 이벤트에서 만들기/);
  assert.match(page, /searchParams\.get\("item"\)/, 'a create screen hands over the card to open');
  assert.match(page, /<summary>화면 연결/);
  assert.match(dialog, /어느 화면에 띄울까요\?/);
  assert.match(dialog, /eventouch:liveBoard:target:\$\{eventId\}/);
  assert.match(dialog, /발표 화면 \(HDMI\)/);
  assert.match(dialog, /참가자 휴대폰/);
  assert.match(dialog, /화면에서 내리기/);
  assert.match(dialog, /data-draw-run-slot/);
  assert.match(dialog, /export type DrawRunSlot/);
  const sent = new Set([...dialog.matchAll(/send\("([a-z.]+)"/g)].map((match) => match[1]));
  assert.deepEqual([...sent].sort(), ['display.set', 'screen.content.set']);
  const modelText = fs.readFileSync(path.join(events, 'live-board/live-board-model.ts'), 'utf8');
  const commands = new Set([...modelText.matchAll(/command: "([a-z.]+)"/g)].map((match) => match[1]));
  assert.deepEqual([...commands].sort(), ['display.set', 'draw.program.run', 'draw.program.save', 'draw.publish', 'draw.reveal.next', 'draw.run', 'module.status', 'quiz.live.end', 'quiz.live.next', 'quiz.live.start', 'screen.content.set']);
  assert.equal(modelText.includes('live.run.save'), false, 'the board keeps no run order');
});

const program = (extra = {}) => ({ id: 'p1', name: '경품', quota: 2, winners: 0, status: 'OPEN', revision: 3, reveal: null, ...extra });
const mod = (extra) => ({ id: 'm1', type: 'poll', title: '점심', status: 'DRAFT', published: false, entry: false, entries: 0, lastDraw: null, approved: 0, ranking: false, ...extra });
const idle = { type: 'idle', moduleId: '', noticeId: '', drawId: '', programId: '', sceneId: '', at: '', hidden: false };
const source = (extra = {}) => ({
  features: ['screen', 'quiz', 'draw', 'poll', 'qa', 'survey'], quizSets: [], quizzes: [], drawPrograms: [], quizRankCount: 0,
  scenes: [], sceneRaw: [], logoFileId: '', venueName: '', drawModuleOf: {}, closedModules: [], modules: [], stageItems: [],
  display: idle, quizLive: null, ...extra,
});

test('cards come in kind order with human states, and a switched-off kind is left out', () => {
  const s = source({
    drawPrograms: [program()], drawModuleOf: { p1: 'dm1' },
    modules: [mod({}), mod({ id: 'q9', type: 'qa', title: '질문', status: 'OPEN', published: true }), mod({ id: 's1', type: 'survey', title: '만족도', status: 'CLOSED', published: true })],
    quizzes: [{ id: 'z1', revealed: false, status: 'DRAFT' }], scenes: [{ id: 'sc1', title: '환영' }],
    stageItems: [{ key: 'roulette', title: '모바일 룰렛', detail: '룰렛', status: 'OPEN' }],
  });
  const cards = model.boardCards(s);
  assert.deepEqual(cards.map((card) => card.key), ['draw:p1', 'poll:m1', 'quizAll', 'quizRank', 'qa:q9', 'survey:s1', 'scene:sc1', 'roulette']);
  assert.deepEqual(cards.map((card) => model.CARD_STATE_LABEL[card.state]), ['진행 중', '준비됨', '준비됨', '준비됨', '진행 중', '끝남', '준비됨', '진행 중']);
  assert.equal(cards.find((card) => card.key === 'roulette').reach, 'stage');
  assert.deepEqual(model.boardCards({ ...s, features: ['screen'] }).map((card) => card.key), ['scene:sc1', 'roulette']);
  const onAir = model.boardCards({ ...s, display: { ...idle, type: 'poll', moduleId: 'm1' } });
  assert.equal(onAir.find((card) => card.key === 'poll:m1').state, 'onAir');
  assert.equal(model.onAirCard(onAir, { ...s, display: { ...idle, type: 'poll', moduleId: 'm1' } }).key, 'poll:m1');
  const pinned = model.boardCards(s, [{ id: 'x1', name: '로비', revision: 1, display: { type: 'scene', sceneId: 'sc1' }, quiz: false }]);
  assert.equal(pinned.find((card) => card.key === 'scene:sc1').state, 'onAir', 'an independent screen counts as on air');
});

test('targets: HDMI, the main screen, each screen, phones; scenes stay on the main screen and the last choice is the default', () => {
  const screens = [{ id: 'x1' }, { id: 'x2' }];
  const keys = (card, on = true) => model.allowedTargets(card, on, screens).map(model.targetKey);
  assert.deepEqual(keys({ kind: 'poll', reach: 'screen' }), ['hdmi', 'main', 'screen:x1', 'screen:x2', 'phones']);
  assert.deepEqual(keys({ kind: 'scene', reach: 'screen' }), ['hdmi', 'main']);
  assert.deepEqual(keys({ kind: 'rank', reach: 'screen' }), ['hdmi', 'main', 'screen:x1', 'screen:x2']);
  assert.deepEqual(keys({ kind: 'survey', reach: 'phones' }), ['phones']);
  assert.deepEqual(keys({ kind: 'poll', reach: 'screen' }, false), ['phones'], 'screen feature off: phones only');
  const allowed = model.allowedTargets({ kind: 'poll', reach: 'screen' }, true, screens);
  assert.deepEqual(model.defaultTarget({ kind: 'screen', id: 'x2' }, allowed), { kind: 'screen', id: 'x2' });
  assert.deepEqual(model.defaultTarget({ kind: 'screen', id: 'gone' }, allowed), { kind: 'hdmi' });
  assert.deepEqual(model.parseTargetKey('screen:x1'), { kind: 'screen', id: 'x1' });
  assert.equal(model.parseTargetKey('nope'), null);
});

test('실행 sends open + show in one go; phones only never touches the big screen', () => {
  const s = source({ modules: [mod({})], closedModules: ['m1'] });
  assert.deepEqual(model.launchSteps({ key: 'poll:m1', kind: 'poll' }, s, { kind: 'hdmi' }), [
    { command: 'module.status', payload: { id: 'm1', status: 'OPEN' } }, { show: { type: 'poll', moduleId: 'm1' } },
  ]);
  assert.deepEqual(model.launchSteps({ key: 'poll:m1', kind: 'poll' }, s, { kind: 'phones' }), [{ command: 'module.status', payload: { id: 'm1', status: 'OPEN' } }]);
  const draw = source({ drawPrograms: [program({ status: 'DRAFT' })], drawModuleOf: { p1: 'dm1' }, closedModules: ['dm1'] });
  assert.deepEqual(model.launchSteps({ key: 'draw:p1', kind: 'draw' }, draw, { kind: 'main' }), [
    { command: 'module.status', payload: { id: 'dm1', status: 'OPEN' } },
    { command: 'draw.program.save', payload: { id: 'p1', status: 'OPEN', published: true }, takesRevision: true },
    { show: { type: 'draw', moduleId: 'dm1', ready: true, programId: 'p1' } },
  ]);
  const quiz = source({ quizSets: [{ id: 'set1', title: 'OX', moduleIds: ['z1'] }], quizzes: [{ id: 'z1', revealed: false, status: 'DRAFT' }] });
  assert.deepEqual(model.launchSteps({ key: 'quizSet:set1', kind: 'quiz' }, quiz, { kind: 'screen', id: 'x1' }), [
    { command: 'quiz.live.start', payload: { expectedRevision: 0, setId: 'set1', screens: { main: false, screenIds: ['x1'] } } },
  ]);
  assert.deepEqual(model.launchSteps({ key: 'scene:sc1', kind: 'scene' }, source(), { kind: 'hdmi' }), [{ show: { type: 'scene', sceneId: 'sc1' } }]);
  const qa = source({ modules: [mod({ id: 'q1', type: 'qa', status: 'OPEN', published: true })] });
  assert.deepEqual(model.launchSteps({ key: 'qa:q1', kind: 'qa' }, qa, { kind: 'main' }), [], 'no approved question yet: nothing to show');
});

test('the control panel has one or two big buttons per kind', () => {
  const labels = (card, s, target = { kind: 'main' }) => model.controls(card, s, target).map((control) => control.label);
  assert.deepEqual(labels({ key: 'poll:m1', kind: 'poll' }, source({ modules: [mod({ status: 'OPEN', published: true })] })), ['투표 마감']);
  assert.deepEqual(labels({ key: 'poll:m1', kind: 'poll' }, source({ modules: [mod({ status: 'CLOSED', published: true })] })), ['결과 보이기']);
  const live = (phase, index = 0) => source({ quizzes: [{ id: 'z1', revealed: false, status: 'OPEN' }, { id: 'z2', revealed: false, status: 'DRAFT' }], quizLive: { active: true, moduleIds: ['z1', 'z2'], index, phase, revision: 4 }, quizRankCount: 2 });
  assert.deepEqual(labels({ key: 'quizAll', kind: 'quiz' }, live('INTRO')), ['첫 문제 보이기', '순위 보이기']);
  assert.deepEqual(labels({ key: 'quizAll', kind: 'quiz' }, live('QUESTION')), ['정답 공개', '순위 보이기']);
  assert.deepEqual(labels({ key: 'quizAll', kind: 'quiz' }, live('REVEAL')), ['다음 문제', '순위 보이기']);
  assert.deepEqual(labels({ key: 'quizAll', kind: 'quiz' }, live('REVEAL', 1)), ['퀴즈 마치기', '순위 보이기']);
  assert.deepEqual(model.controls({ key: 'quizAll', kind: 'quiz' }, live('QUESTION'), { kind: 'main' })[0].steps, [{ command: 'quiz.live.next', payload: { expectedRevision: 4 } }]);
  const done = source({ quizzes: [{ id: 'z1', revealed: true, status: 'CLOSED' }], quizRankCount: 3 });
  const finished = model.controls({ key: 'quizAll', kind: 'quiz' }, done, { kind: 'main' });
  assert.equal(finished[0].disabled, true, 'a finished quiz cannot start again');
  assert.equal(finished[1].primary, true, '순위 보이기 takes the lead');
  assert.deepEqual(labels({ key: 'qa:q1', kind: 'qa' }, source({ modules: [mod({ id: 'q1', type: 'qa', status: 'OPEN', published: true, approved: 1 })] })), ['승인한 질문 띄우기', '질문 받기 마감']);
  assert.deepEqual(labels({ key: 'survey:s1', kind: 'survey' }, source({ modules: [mod({ id: 's1', type: 'survey', status: 'OPEN', published: true })] })), ['응답 마감']);
  const scenes = source({ scenes: [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }] });
  const first = model.controls({ key: 'scene:a', kind: 'scene' }, scenes, { kind: 'hdmi' });
  assert.deepEqual(first.map((control) => [control.label, Boolean(control.disabled)]), [['← 이전 장면', true], ['다음 장면 →', false]]);
  assert.deepEqual(first[1].steps, [{ show: { type: 'scene', sceneId: 'b' } }]);
  const draw = source({ drawPrograms: [program({ winners: 1 })], drawModuleOf: { p1: 'dm1' } });
  assert.deepEqual(model.controls({ key: 'draw:p1', kind: 'draw' }, draw, { kind: 'main' }), [
    { id: 'run', label: '한 명 더 추첨', primary: true, steps: [{ command: 'draw.program.run', payload: { id: 'p1', count: 1, expectedRevision: 3, showOnScreen: true } }] },
  ]);
  const reveal = source({ drawPrograms: [program({ reveal: { outcomeId: 'o1', by: 'name', revealed: 0, values: ['김', '철', '수'] } })], drawModuleOf: { p1: 'dm1' } });
  assert.equal(model.controls({ key: 'draw:p1', kind: 'draw' }, reveal, { kind: 'main' })[0].label, '성 공개');
  const pick = source({ modules: [mod({ id: 'k1', type: 'draw', status: 'CLOSED', published: true, entry: true, lastDraw: { id: 'd1', published: false } })] });
  assert.deepEqual(model.controls({ key: 'pick:k1', kind: 'pick' }, pick, { kind: 'phones' })[0].steps, [
    { command: 'draw.publish', payload: { id: 'k1', expectedDrawId: 'd1' } }, { show: { type: 'draw', moduleId: 'k1', drawId: 'd1' } },
  ], 'a phones-only run still shows the result on the main screen');
});

test('화면에서 내리기 idles the main screen, sends pinned screens to welcome, and ends a running quiz', () => {
  const s = source({ modules: [mod({ status: 'OPEN', published: true })], display: { ...idle, type: 'poll', moduleId: 'm1' } });
  const screens = [{ id: 'x1', name: '로비', revision: 7, display: { type: 'poll', moduleId: 'm1' }, quiz: false }, { id: 'x2', name: '입구', revision: 2, display: null, quiz: false }];
  assert.deepEqual(model.lowerSteps({ key: 'poll:m1', kind: 'poll' }, s, screens), [
    { command: 'display.set', payload: { type: 'idle' } },
    { command: 'screen.content.set', payload: { targets: ['x1'], expected: { x1: 7 }, content: { kind: 'welcome' } } },
  ]);
  const quiz = source({ quizzes: [{ id: 'z1', revealed: false, status: 'OPEN' }], quizLive: { active: true, moduleIds: ['z1'], index: 0, phase: 'QUESTION', revision: 9 }, display: { ...idle, type: 'quiz', moduleId: 'z1' } });
  assert.deepEqual(model.lowerSteps({ key: 'quizAll', kind: 'quiz' }, quiz, []), [{ command: 'quiz.live.end', payload: { expectedRevision: 9 } }]);
  assert.deepEqual(model.lowerSteps({ key: 'poll:m1', kind: 'poll' }, source(), []), [], 'nothing on screen, nothing to send');
});

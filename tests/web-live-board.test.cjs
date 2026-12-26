'use strict';

// 라이브 이벤트 현황 (owner 2026-12-22: 라이브 진행을 걷어 내고 현황 → 「어느 화면에 띄울까요?」 → 실행 → 같은 팝업이 조작 패널;
// 「라이브 이벤트」 묶음은 현황 한 화면 — 탭 막대 없음, 카드에 실행·설정·삭제, 「＋ 만들기」, 화면은 여러 개를 함께 고른다).
// 메뉴·옛 주소, 팝업이 부르는 명령, 카드·화면 고르기(복수)·실행 차례·조작 버튼·내리기·설정·삭제의 순수 모델.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const events = path.join(root, 'apps/web/app/console/events/[id]');
const read = (file) => fs.readFileSync(path.join(events, file), 'utf8').replace(/\r\n/g, '\n');
const nav = require('../apps/web/app/console/console-navigation.ts');
const model = require('../apps/web/app/console/events/[id]/live-board/live-board-model.ts');

test('라이브 이벤트 is one screen (현황); its setting pages have no row or tab, light the 현황 row and keep their addresses', () => {
  const group = nav.EVENT_MENU_GROUPS.find((item) => item.id === 'live');
  assert.deepEqual(group.items, ['liveBoard'], 'one menu item, so no tab row');
  for (const pageId of nav.LIVE_BOARD_SETTING_PAGE_IDS) {
    assert.ok(nav.RAIL_HIDDEN_PAGE_IDS.includes(pageId) || !nav.EVENT_RAIL_PAGE_IDS.includes(pageId), `${pageId} has no row`);
    assert.equal(nav.railPageFor(pageId), 'liveBoard', `${pageId} lights 라이브 이벤트 현황`);
    assert.equal(nav.sectionOf(pageId, { features: ['draw', 'poll', 'quiz', 'qa', 'survey', 'screen', 'reward'], canManageEvidencePhotos: false }).id, 'live');
    assert.ok(nav.consolePageHref(pageId, 'e1'), `${pageId} keeps its address`);
  }
  assert.equal(nav.consolePageDescription('programsPoll'), nav.CONSOLE_PAGES.programsPoll.description, 'a setting page keeps its own line');
  const shortcuts = nav.eventMenuShortcuts('liveBoard', 'e1', '룰렛', { features: ['draw'], canManageEvidencePhotos: false });
  assert.ok(shortcuts.some((item) => item.pageId === 'drawsRoulette'), 'menu search still finds a setting page under the 현황 row');
  const page = fs.readFileSync(path.join(root, 'apps/web/app/console/console-ui/ConsolePage.tsx'), 'utf8');
  assert.match(page, /LIVE_BOARD_SETTING_PAGE_IDS\.includes\(pageId\) && eventId \? `\/console\/events\/\$\{encodeURIComponent\(eventId\)\}\/live-board`/, 'a setting page links back to 현황');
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
  assert.match(page, /data-live-board-create=""/, '＋ 만들기 opens the kind chooser');
  assert.match(page, /data-board-settings=""/);
  assert.match(page, /data-board-remove=""/);
  assert.match(page, /ConsoleConfirm presentation="dialog" tone="danger"/, 'delete asks in the console-wide confirm dialog');
  assert.match(page, /searchParams\.get\("item"\)/, 'a create screen hands over the card to open');
  assert.match(page, /<summary>화면 연결/);
  assert.match(dialog, /어느 화면에 띄울까요\?/);
  assert.match(dialog, /spread\(targets\)\.main && following > 0 \? <p[^>]*data-launch-follow="">\{followScreenText\(/, 'the launch popup says how many screens follow the main screen');
  assert.match(page, /following=\{screensRead\.read === "ready" && screensRead\.view \? followingCount\(/);
  assert.match(dialog, /eventouch:liveBoard:target:\$\{eventId\}/);
  assert.match(dialog, /type="checkbox" name="launch-target"/, 'screens are picked together');
  assert.match(dialog, /띄울 화면을 하나 이상 고르세요/);
  assert.match(dialog, /발표 화면 \(HDMI\)/);
  assert.match(dialog, /참가자 휴대폰/);
  assert.match(dialog, /화면에서 내리기/);
  assert.match(dialog, /data-draw-run-slot/);
  assert.match(dialog, /export type DrawRunSlot/);
  const sent = new Set([...dialog.matchAll(/send\("([a-z.]+)"/g)].map((match) => match[1]));
  assert.deepEqual([...sent].sort(), ['display.set', 'question.manage', 'screen.content.set'], 'Q&A answers and approval are handled in the control dialog');
  const modelText = fs.readFileSync(path.join(events, 'live-board/live-board-model.ts'), 'utf8');
  const commands = new Set([...modelText.matchAll(/command: "([a-z.-]+)"/g)].map((match) => match[1]));
  assert.deepEqual([...commands].sort(), ['attendee.spotlight.set', 'display.set', 'draw.program.delete', 'draw.program.run', 'draw.program.save', 'draw.publish', 'draw.reveal.next', 'draw.run', 'module.remove', 'module.status', 'quiz.live.end', 'quiz.live.next', 'quiz.live.start', 'quiz.set.delete', 'roulette.config.save-reviewed', 'scene.delete', 'screen.content.set', 'vote.config.save']);
  assert.equal(modelText.includes('live.run.save'), false, 'the board keeps no run order');
});

const P = { kind: 'poll', reach: 'screen', phones: true };
const program = (extra = {}) => ({ id: 'p1', name: '경품', quota: 2, winners: 0, status: 'OPEN', revision: 3, reveal: null, ...extra });
const mod = (extra) => ({ id: 'm1', type: 'poll', title: '점심', status: 'DRAFT', published: false, entry: false, entries: 0, lastDraw: null, approved: 0, ranking: false, ...extra });
const idle = { type: 'idle', moduleId: '', noticeId: '', drawId: '', programId: '', sceneId: '', at: '', hidden: false };
const source = (extra = {}) => ({
  features: ['screen', 'quiz', 'draw', 'poll', 'qa', 'survey'], quizSets: [], quizzes: [], drawPrograms: [], quizRankCount: 0,
  scenes: [], sceneRaw: [], logoFileId: '', venueName: '', drawModuleOf: {}, closedModules: [], modules: [], stageItems: [],
  display: idle, quizLive: null, spotlight: null, ...extra,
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
  assert.equal(cards.find((card) => card.key === 'roulette').reach, 'phones', 'the roulette runs on phones from the board');
  const lucky = model.boardCards({ ...s, luckyProgramIds: ['p1'], stageItems: [{ key: 'lucky', title: '럭키번호', detail: '', status: 'DRAFT' }] });
  assert.equal(lucky.find((card) => card.key === 'draw:p1').kind, 'lucky', 'a lucky-number draw is the 럭키번호 card');
  assert.equal(lucky.some((card) => card.key === 'lucky'), false, 'and replaces the plain 럭키번호 card');
  const pushed = model.boardCards({ ...s, spotlight: { kind: 'module', moduleId: 'q9' } });
  assert.equal(pushed.find((card) => card.key === 'qa:q9').state, 'onAir', 'pushed to phones counts as on air');
  assert.deepEqual(model.boardCards({ ...s, features: ['screen'] }).map((card) => card.key), ['scene:sc1', 'roulette']);
  const onAir = model.boardCards({ ...s, display: { ...idle, type: 'poll', moduleId: 'm1' } });
  assert.equal(onAir.find((card) => card.key === 'poll:m1').state, 'onAir');
  assert.equal(model.onAirCard(onAir, { ...s, display: { ...idle, type: 'poll', moduleId: 'm1' } }).key, 'poll:m1');
  const pinned = model.boardCards(s, [{ id: 'x1', name: '로비', revision: 1, display: { type: 'scene', sceneId: 'sc1' }, quiz: false }]);
  assert.equal(pinned.find((card) => card.key === 'scene:sc1').state, 'onAir', 'an independent screen counts as on air');
});

test('targets: HDMI, the main screen, each screen, phones, picked together; scenes stay on the main screen and the last choice is the default', () => {
  const screens = [{ id: 'x1' }, { id: 'x2' }];
  const keys = (card, on = true) => model.allowedTargets(card, on, screens).map(model.targetKey);
  assert.deepEqual(keys(P), ['hdmi', 'main', 'screen:x1', 'screen:x2', 'phones']);
  assert.deepEqual(keys({ kind: 'scene', reach: 'screen', phones: false }), ['hdmi', 'main']);
  assert.deepEqual(keys({ kind: 'rank', reach: 'screen', phones: false }), ['hdmi', 'main', 'screen:x1', 'screen:x2']);
  assert.deepEqual(keys({ kind: 'survey', reach: 'phones', phones: true }), ['phones']);
  assert.deepEqual(keys({ kind: 'roulette', reach: 'phones', phones: true }), ['phones']);
  assert.deepEqual(keys(P, false), ['phones'], 'screen feature off: phones only');
  const allowed = model.allowedTargets(P, true, screens);
  const remembered = model.parseTargetKeys('main,screen:x2,phones,screen:gone,nope');
  assert.deepEqual(model.defaultTargets(remembered, allowed).map(model.targetKey), ['main', 'screen:x2', 'phones'], 'the last choice, minus what is gone');
  assert.deepEqual(model.defaultTargets(model.parseTargetKeys('screen:gone'), allowed), [{ kind: 'hdmi' }]);
  assert.equal(model.targetKeys(model.defaultTargets(remembered, allowed)), 'main,screen:x2,phones');
  assert.deepEqual(model.spread([{ kind: 'hdmi' }, { kind: 'screen', id: 'x1' }, { kind: 'phones' }]), { main: true, screenIds: ['x1'], phones: true, big: true });
  assert.deepEqual(model.showWhere([{ kind: 'phones' }]), { main: true, screenIds: [] }, 'results go to the main screen when no big screen was picked');
});

test('실행 sends open + show + phones in one go; phones only never touches the big screen', () => {
  const s = source({ modules: [mod({})], closedModules: ['m1'] });
  assert.deepEqual(model.launchSteps({ key: 'poll:m1', kind: 'poll' }, s, [{ kind: 'hdmi' }]), [
    { command: 'module.status', payload: { id: 'm1', status: 'OPEN' } }, { show: { type: 'poll', moduleId: 'm1' } },
  ]);
  assert.deepEqual(model.launchSteps({ key: 'poll:m1', kind: 'poll' }, s, [{ kind: 'phones' }]), [
    { command: 'module.status', payload: { id: 'm1', status: 'OPEN' } }, { command: 'attendee.spotlight.set', payload: { kind: 'module', moduleId: 'm1' } },
  ]);
  assert.deepEqual(model.launchSteps({ key: 'poll:m1', kind: 'poll' }, s, [{ kind: 'main' }, { kind: 'screen', id: 'x1' }, { kind: 'phones' }]), [
    { command: 'module.status', payload: { id: 'm1', status: 'OPEN' } }, { show: { type: 'poll', moduleId: 'm1' } },
    { command: 'attendee.spotlight.set', payload: { kind: 'module', moduleId: 'm1' } },
  ], 'one show step for every picked big screen, then the phones');
  const draw = source({ drawPrograms: [program({ status: 'DRAFT' })], drawModuleOf: { p1: 'dm1' }, closedModules: ['dm1'] });
  assert.deepEqual(model.launchSteps({ key: 'draw:p1', kind: 'draw' }, draw, [{ kind: 'main' }]), [
    { command: 'module.status', payload: { id: 'dm1', status: 'OPEN' } },
    { command: 'draw.program.save', payload: { id: 'p1', status: 'OPEN', published: true }, takesRevision: true },
    { show: { type: 'draw', moduleId: 'dm1', ready: true, programId: 'p1' } },
  ]);
  const quiz = source({ quizSets: [{ id: 'set1', title: 'OX', moduleIds: ['z1'] }], quizzes: [{ id: 'z1', revealed: false, status: 'DRAFT' }] });
  assert.deepEqual(model.launchSteps({ key: 'quizSet:set1', kind: 'quiz' }, quiz, [{ kind: 'main' }, { kind: 'screen', id: 'x1' }, { kind: 'screen', id: 'x2' }]), [
    { command: 'quiz.live.start', payload: { expectedRevision: 0, setId: 'set1', screens: { main: true, screenIds: ['x1', 'x2'] } } },
  ]);
  assert.deepEqual(model.launchSteps({ key: 'scene:sc1', kind: 'scene' }, source(), [{ kind: 'hdmi' }]), [{ show: { type: 'scene', sceneId: 'sc1' } }]);
  const qa = source({ modules: [mod({ id: 'q1', type: 'qa', status: 'OPEN', published: true })] });
  // 2026-12-25: with no approved question the screen asks for questions, so launching a Q&A always shows it.
  assert.deepEqual(model.launchSteps({ key: 'qa:q1', kind: 'qa' }, qa, [{ kind: 'main' }]), [{ show: { type: 'qa', moduleId: 'q1' } }]);
  const roulette = source({ stageItems: [{ key: 'roulette', title: '모바일 룰렛', detail: '', status: 'DRAFT' }], rouletteVersion: 4 });
  assert.deepEqual(model.launchSteps({ key: 'roulette', kind: 'roulette' }, roulette, [{ kind: 'phones' }]), [
    { command: 'roulette.config.save-reviewed', payload: { expectedVersion: 4, status: 'OPEN' } }, { command: 'attendee.spotlight.set', payload: { kind: 'roulette' } },
  ], 'the roulette opens and appears on phones from the board');
  const team = source({ stageItems: [{ key: 'teamVote', title: '팀 투표', detail: '', status: 'DRAFT' }] });
  assert.deepEqual(model.launchSteps({ key: 'teamVote', kind: 'teamVote' }, team, [{ kind: 'phones' }]), [
    { command: 'vote.config.save', payload: { status: 'OPEN' } }, { command: 'attendee.spotlight.set', payload: { kind: 'vote' } },
  ]);
});

test('the control panel has one or two big buttons per kind', () => {
  const labels = (card, s, targets = [{ kind: 'main' }]) => model.controls(card, s, targets).map((control) => control.label);
  assert.deepEqual(labels({ key: 'poll:m1', kind: 'poll' }, source({ modules: [mod({ status: 'OPEN', published: true })] })), ['투표 마감']);
  assert.deepEqual(labels({ key: 'poll:m1', kind: 'poll' }, source({ modules: [mod({ status: 'CLOSED', published: true })] })), ['결과 보이기']);
  const live = (phase, index = 0) => source({ quizzes: [{ id: 'z1', revealed: false, status: 'OPEN' }, { id: 'z2', revealed: false, status: 'DRAFT' }], quizLive: { active: true, moduleIds: ['z1', 'z2'], index, phase, revision: 4 }, quizRankCount: 2 });
  assert.deepEqual(labels({ key: 'quizAll', kind: 'quiz' }, live('INTRO')), ['첫 문제 보이기', '순위 보이기']);
  assert.deepEqual(labels({ key: 'quizAll', kind: 'quiz' }, live('QUESTION')), ['정답 공개', '순위 보이기']);
  assert.deepEqual(labels({ key: 'quizAll', kind: 'quiz' }, live('REVEAL')), ['다음 문제', '순위 보이기']);
  assert.deepEqual(labels({ key: 'quizAll', kind: 'quiz' }, live('REVEAL', 1)), ['퀴즈 마치기', '순위 보이기']);
  assert.deepEqual(model.controls({ key: 'quizAll', kind: 'quiz' }, live('QUESTION'), [{ kind: 'main' }])[0].steps, [{ command: 'quiz.live.next', payload: { expectedRevision: 4 } }]);
  const done = source({ quizzes: [{ id: 'z1', revealed: true, status: 'CLOSED' }], quizRankCount: 3 });
  const finished = model.controls({ key: 'quizAll', kind: 'quiz' }, done, [{ kind: 'main' }]);
  assert.equal(finished[0].disabled, true, 'a finished quiz cannot start again');
  assert.equal(finished[1].primary, true, '순위 보이기 takes the lead');
  assert.deepEqual(labels({ key: 'qa:q1', kind: 'qa' }, source({ modules: [mod({ id: 'q1', type: 'qa', status: 'OPEN', published: true, approved: 1 })] })), ['승인한 질문 띄우기', '질문 받기 마감']);
  assert.deepEqual(labels({ key: 'survey:s1', kind: 'survey' }, source({ modules: [mod({ id: 's1', type: 'survey', status: 'OPEN', published: true })] })), ['응답 마감']);
  const scenes = source({ scenes: [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }] });
  const first = model.controls({ key: 'scene:a', kind: 'scene' }, scenes, [{ kind: 'hdmi' }]);
  assert.deepEqual(first.map((control) => [control.label, Boolean(control.disabled)]), [['← 이전 장면', true], ['다음 장면 →', false]]);
  assert.deepEqual(first[1].steps, [{ show: { type: 'scene', sceneId: 'b' } }]);
  const draw = source({ drawPrograms: [program({ winners: 1 })], drawModuleOf: { p1: 'dm1' } });
  assert.deepEqual(model.controls({ key: 'draw:p1', kind: 'draw' }, draw, [{ kind: 'main' }]), [
    { id: 'run', label: '한 명 더 추첨', primary: true, steps: [{ command: 'draw.program.run', payload: { id: 'p1', count: 1, expectedRevision: 3, showOnScreen: true } }] },
  ]);
  const reveal = source({ drawPrograms: [program({ reveal: { outcomeId: 'o1', by: 'name', revealed: 0, values: ['김', '철', '수'] } })], drawModuleOf: { p1: 'dm1' } });
  assert.equal(model.controls({ key: 'draw:p1', kind: 'lucky' }, reveal, [{ kind: 'main' }])[0].label, '성 공개');
  const pick = source({ modules: [mod({ id: 'k1', type: 'draw', status: 'CLOSED', published: true, entry: true, lastDraw: { id: 'd1', published: false } })] });
  assert.deepEqual(model.controls({ key: 'pick:k1', kind: 'pick' }, pick, [{ kind: 'phones' }])[0].steps, [
    { command: 'draw.publish', payload: { id: 'k1', expectedDrawId: 'd1' } }, { show: { type: 'draw', moduleId: 'k1', drawId: 'd1' } },
  ], 'a phones-only run still shows the result on the main screen');
  const roulette = (status) => source({ stageItems: [{ key: 'roulette', title: '모바일 룰렛', detail: '', status }] });
  assert.deepEqual(labels({ key: 'roulette', kind: 'roulette' }, roulette('OPEN'), [{ kind: 'phones' }]), ['룰렛 마감']);
  assert.deepEqual(labels({ key: 'roulette', kind: 'roulette' }, roulette('CLOSED'), [{ kind: 'phones' }]), ['룰렛 열기']);
  const team = (status, published = false) => source({ stageItems: [{ key: 'teamVote', title: '팀 투표', detail: '', status }], voteResultsPublished: published });
  assert.deepEqual(labels({ key: 'teamVote', kind: 'teamVote' }, team('OPEN')), ['투표 마감']);
  assert.deepEqual(labels({ key: 'teamVote', kind: 'teamVote' }, team('CLOSED')), ['결과 공개']);
  assert.equal(model.controls({ key: 'teamVote', kind: 'teamVote' }, team('CLOSED', true), [])[0].disabled, true);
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
  const phones = source({ modules: [mod({ status: 'OPEN', published: true })], display: { ...idle, type: 'poll', moduleId: 'm1' }, spotlight: { kind: 'module', moduleId: 'm1' } });
  assert.deepEqual(model.lowerSteps({ key: 'poll:m1', kind: 'poll' }, phones, []), [
    { command: 'display.set', payload: { type: 'idle' } },
    { command: 'attendee.spotlight.set', payload: { kind: 'none', ifKind: 'module', ifModuleId: 'm1' } },
  ], 'every screen it is on, phones included (only if the phones still show this one)');
});

test('the quiz on the phones is the one being run, never another quiz card or one that has ended', () => {
  const sets = { quizSets: [{ id: 'a', title: '끝난 퀴즈', moduleIds: ['z1'] }, { id: 'b', title: '지금 퀴즈', moduleIds: ['z2'] }], quizzes: [{ id: 'z1', revealed: true, status: 'CLOSED' }, { id: 'z2', revealed: false, status: 'OPEN' }], spotlight: { kind: 'quiz', moduleId: '' } };
  const running = source({ ...sets, quizLive: { active: true, setId: 'b', moduleIds: ['z2'], index: 0, phase: 'QUESTION', revision: 3 } });
  const cards = model.boardCards(running);
  assert.equal(model.phonesCard(cards, running).key, 'quizSet:b');
  assert.deepEqual(cards.filter((card) => card.kind === 'quiz').map((card) => card.state), ['done', 'onAir']);
  const over = source({ ...sets, quizLive: { active: false, setId: 'b', moduleIds: ['z2'], index: 0, phase: 'END', revision: 4 } });
  assert.equal(model.phonesCard(model.boardCards(over), over), null);
});

test('「순위 보이기」 of a quiz shows that quiz, and its card is the one on the screen', () => {
  const two = { quizSets: [{ id: 'a', title: '첫 퀴즈', moduleIds: ['z1'] }, { id: 'b', title: '둘째 퀴즈', moduleIds: ['z2'] }], quizzes: [{ id: 'z1', revealed: true, status: 'CLOSED' }, { id: 'z2', revealed: true, status: 'CLOSED' }], quizRankCount: 2, responseCounts: { z1: 2 } };
  const rankOf = (key, s) => model.controls({ key, kind: 'quiz' }, s, [{ kind: 'main' }]).find((control) => control.id === 'rank');
  assert.deepEqual(rankOf('quizSet:a', source(two)).steps, [{ show: { type: 'quizrank', setId: 'a' } }]);
  assert.equal(rankOf('quizSet:a', source(two)).disabled, false);
  assert.equal(rankOf('quizSet:b', source(two)).disabled, true, 'nobody answered this quiz yet, whatever the others got');
  assert.deepEqual(rankOf('quizAll', source({ ...two, quizSets: [] })).steps, [{ show: { type: 'quizrank' } }], 'without sets it is the whole event');
  const shown = source({ ...two, display: model.parseDisplay({ type: 'quizrank', setId: 'a' }) });
  const cards = model.boardCards(shown);
  assert.equal(model.onAirCard(cards, shown).key, 'quizSet:a');
  assert.equal(cards.find((card) => card.key === 'quizRank').state, 'ready', 'the event-wide ranking is another card');
  assert.equal(model.onAirCard(model.boardCards(source({ ...two, display: { ...idle, type: 'quizrank' } })), source({ ...two, display: { ...idle, type: 'quizrank' } })).key, 'quizRank');
  assert.deepEqual(model.lowerSteps({ key: 'quizSet:a', kind: 'quiz' }, shown, [{ id: 'x1', name: '로비', revision: 4, display: { type: 'quizrank', setId: 'a' }, quiz: false }]), [
    { command: 'display.set', payload: { type: 'idle' } },
    { command: 'screen.content.set', payload: { targets: ['x1'], expected: { x1: 4 }, content: { kind: 'welcome' } } },
  ]);
  const running = source({ ...two, quizLive: { active: true, setId: 'a', moduleIds: ['z1'], index: 0, phase: 'REVEAL', revision: 7 }, display: model.parseDisplay({ type: 'quizrank', setId: 'a' }) });
  assert.deepEqual(model.lowerSteps({ key: 'quizSet:a', kind: 'quiz' }, running, []).map((step) => step.command), ['quiz.live.end', 'display.set'], 'ending the run does not leave its ranking up');
});

test('카드의 「설정」 opens a popup on the board and 「삭제」 sends the existing delete with a plain-language confirm', () => {
  // 2026-12-22 owner: 「설정」·「만들기」는 다른 화면으로 보내지 않고 현황 위 팝업으로 연다.
  const page = read('live-board/LiveBoardWorkspace.tsx');
  const editor = read('live-board/EventEditor.tsx');
  assert.doesNotMatch(page, /href=\{`\$\{base\}\/\$\{(?:choice\.path|settingsPath)/, 'neither 설정 nor 만들기 leaves the board');
  assert.match(page, /onSettings=\{canManage && editorOf\(card\)/);
  assert.match(page, /data-create-kind=\{choice\.id\} onClick=/);
  for (const choice of model.CREATE_CHOICES) assert.match(editor, new RegExp(`(?:"${choice.id}"|\\b${choice.id}:)`), `${choice.id} has an editor popup`);
  assert.match(editor, /send\("quiz\.edit\.save"/, 'a quiz is edited in one command, never half saved');
  assert.match(editor, /expectedContentVersion: Number\(saved\.contentVersion\)/, 'another operator\'s edit is not overwritten');
  assert.match(editor, /disabled=\{Boolean\(blocked\) \|\| busy \|\| unsure\}/, 'an unconfirmed save locks the fields and only repeats the same request');
  const s = source({ modules: [mod({ status: 'OPEN', published: true })], drawPrograms: [program({ winners: 1 })], quizSets: [{ id: 'set1', title: 'OX', moduleIds: ['z1', 'z2'] }], scenes: [{ id: 'sc1', title: '환영', revision: 3 }] });
  const poll = model.removeSpec({ key: 'poll:m1', kind: 'poll', title: '점심', state: 'onAir' }, s);
  assert.deepEqual(poll.steps, [{ command: 'module.remove', payload: { id: 'm1' } }]);
  assert.match(poll.summary, /^지금 화면에 떠 있습니다\. 삭제하면 화면에서 내려지고 진행이 끝납니다\./u);
  assert.match(model.removeSpec({ key: 'draw:p1', kind: 'draw', title: '경품', state: 'live' }, s).summary, /당첨 기록 1건도 함께 지워집니다/u);
  assert.deepEqual(model.removeSpec({ key: 'quizSet:set1', kind: 'quiz', title: 'OX', state: 'ready' }, s).steps, [{ command: 'quiz.set.delete', payload: { id: 'set1' } }]);
  assert.deepEqual(model.removeSpec({ key: 'scene:sc1', kind: 'scene', title: '환영', state: 'ready' }, s).steps, [{ command: 'scene.delete', payload: { id: 'sc1', expectedRevision: 3 } }]);
  assert.equal(model.removeSpec({ key: 'quizAll', kind: 'quiz', title: 'x', state: 'ready' }, s), null, 'no questions, nothing to delete');
  assert.deepEqual(model.removeSpec({ key: 'quizAll', kind: 'quiz', title: 'x', state: 'ready' }, source({ quizzes: [{ id: 'z9' }], quizSets: [{ id: 'e1', title: '빈', moduleIds: [] }] })).steps.map((step) => step.command), ['module.remove', 'quiz.set.delete'], 'loose questions go together with the empty set they hide');
  for (const key of [['quizRank', 'rank'], ['roulette', 'roulette'], ['teamVote', 'teamVote'], ['lucky', 'lucky']]) {
    assert.equal(model.removeSpec({ key: key[0], kind: key[1], title: 'x', state: 'ready' }, s), null, `${key[0]} is managed in its settings`);
  }
  assert.ok(model.CREATE_CHOICES.every((choice) => choice.id && choice.label), '＋ 만들기 lists the kinds');
  assert.deepEqual(model.boardCards(source({ quizzes: [{ id: 'z9', revealed: false }], quizSets: [{ id: 'e1', title: '빈', moduleIds: [] }] })).map((card) => card.key), ['quizAll', 'quizRank'], 'questions left outside every set stay on the board');
});

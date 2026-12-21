'use strict';

// 라이브 진행 화면: 메뉴 맨 위 줄, 화면 한 개의 주 버튼, 리모컨 키, 연결 방법별 구성, 「다음」이 부르는 기존 명령,
// 그리고 순서·「다음」 계획의 순수 모델.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const dir = path.join(root, 'apps/web/app/console/events/[id]/run');
const read = (file) => fs.readFileSync(path.join(dir, file), 'utf8');
const nav = require('../apps/web/app/console/console-navigation.ts');
const model = require('../apps/web/app/console/events/[id]/run/live-run-model.ts');

test('the menu row sits at the top of 라이브 이벤트 and routes to /run; every older row stays', () => {
  const group = nav.EVENT_MENU_GROUPS.find((item) => item.id === 'live');
  assert.equal(group.items[0], 'programs'); // 2026-12-21 (A): the section opens on the full list
  assert.equal(group.items[1], 'liveRun');
  assert.equal(nav.railLabel('liveRun'), '라이브 진행');
  assert.deepEqual(group.items.slice(2), ['programsDraw', 'programsPoll', 'programsQuiz', 'programsQa', 'programsSurvey', 'screensStatus']);
  assert.equal(nav.consolePageHref('liveRun', 'e1'), '/console/events/e1/run');
  assert.deepEqual(nav.resolveConsolePage('/console/events/e1/run'), { pageId: 'liveRun', eventId: 'e1' });
  assert.equal(nav.isMenuPageVisible('liveRun', { features: [], canManageEvidencePhotos: false }), true, 'stays in the menu while the screen feature is off: the page explains it');
  assert.ok(fs.existsSync(path.join(dir, 'page.tsx')));
});

test('the page has exactly one primary button, reads the clicker keys and sends only existing commands', () => {
  const page = read('LiveRunWorkspace.tsx');
  const all = ['LiveRunWorkspace.tsx', 'LiveRunConnection.tsx'].map(read).join('\n');
  assert.equal((all.match(/variant="primary"/g) ?? []).length, 1);
  assert.equal((all.match(/variant="secondary"/g) ?? []).length, 0);
  assert.match(page, /useAdvanceKeys\(/);
  assert.match(page, /from "\.\.\/programs\/use-advance-keys"/);
  const sent = new Set([...page.matchAll(/send\("([a-z.]+)"/g)].map((match) => match[1]));
  assert.deepEqual([...sent].sort(), ['display.set', 'draw.program.run', 'draw.program.save', 'draw.publish', 'draw.reveal.next', 'draw.run', 'live.run.save', 'module.status', 'quiz.live.next', 'quiz.live.start']); // 2026-12-21 owner: 닫힌 무대·투표는 「다음」이 module.status로 먼저 연다; 2026-12-22: 준비 중 럭키드로우는 draw.program.save(OPEN)로 먼저 연다
  assert.match(page, /showOnScreen: true/);
  assert.match(page, /다른 곳에서 바뀌어 최신 상태로 다시 불러왔습니다/);
});

test('HDMI-only shows no URL list and URL-only shows no window controls', () => {
  const page = read('LiveRunWorkspace.tsx');
  assert.match(page, /showHdmi \? <HdmiPanel/);
  assert.match(page, /showUrl \? <UrlPanel/);
  assert.match(page, /const showHdmi = mode === "hdmi" \|\| mode === "both"/);
  assert.match(page, /const showUrl = mode === "url" \|\| mode === "both"/);
  const connection = read('LiveRunConnection.tsx');
  assert.match(connection, /eventouch:liveRun:connection:\$\{eventId\}/);
  assert.match(connection, /행사장 화면을 어떻게 연결하셨나요\?/);
  assert.match(connection, /getScreenDetails/);
  assert.match(connection, /브라우저가 새 창을 막았습니다/);
  assert.match(connection, /새 창을 HDMI 화면으로 옮기고 「전체화면」을 누르세요/);
});

const source = (extra = {}) => ({
  features: ['screen', 'quiz', 'draw', 'poll'],
  quizSets: [], quizzes: [{ id: 'q1', revealed: false }, { id: 'q2', revealed: false }],
  drawPrograms: [{ id: 'p1', name: '경품', quota: 2, winners: 0, status: 'OPEN', revision: 3, reveal: null }],
  polls: [{ id: 'm1', title: '투표' }],
  notices: [{ id: 'n1', title: '공지', published: true }, { id: 'n2', title: '비공개', published: false }],
  display: { type: 'idle', moduleId: '', noticeId: '' },
  displaySnapshot: { type: 'idle', moduleId: '', noticeId: '', drawId: '', at: '', hidden: false },
  quizLive: null,
  liveRun: { revision: 0, order: [], current: null, done: [] },
  ...extra,
});

test('items: all quizzes become one item without sets; stored order first, new items appended; unpublished notices are left out', () => {
  assert.deepEqual(model.orderedItems(source()).map((item) => item.key), ['quizAll', 'draw:p1', 'poll:m1', 'notice:n1', 'quizRank']);
  const withSets = source({ quizSets: [{ id: 's1', title: '1부', moduleIds: ['q1'] }] });
  assert.deepEqual(model.orderedItems(withSets).map((item) => item.key), ['quizSet:s1', 'draw:p1', 'poll:m1', 'notice:n1', 'quizRank']);
  const ordered = source({ liveRun: { revision: 1, order: ['notice:n1', 'gone:x', 'poll:m1'], current: null, done: [] } });
  assert.deepEqual(model.orderedItems(ordered).map((item) => item.key), ['notice:n1', 'poll:m1', 'quizAll', 'draw:p1', 'quizRank']);
  assert.deepEqual(model.orderedItems(source({ features: ['screen'] })).map((item) => item.key), ['notice:n1']);
});

test('quiz: start, then one press per step, last press ends and finishes; a run started elsewhere is adopted', () => {
  const live = (phase, index, more = {}) => ({ active: true, moduleIds: ['q1', 'q2'], index, phase, revision: 4, ...more });
  assert.deepEqual(model.planNext(source()), { label: '퀴즈 시작', act: { t: 'quizStart', setId: null }, itemKey: 'quizAll' });
  assert.equal(model.planNext(source({ quizLive: live('INTRO', 0) })).label, '첫 문제 보이기');
  assert.equal(model.planNext(source({ quizLive: live('QUESTION', 0) })).label, '정답 공개');
  assert.equal(model.planNext(source({ quizLive: live('REVEAL', 0) })).label, '다음 문제');
  assert.equal(model.planNext(source({ quizLive: live('REVEAL', 1) })).label, '퀴즈 마치기');
  const adopted = source({ quizLive: live('QUESTION', 0), liveRun: { revision: 2, order: [], current: 'poll:m1', done: [] } });
  assert.equal(model.currentKey(adopted, model.orderedItems(adopted)), 'quizAll', 'the running quiz wins over the stored current');
  const sets = source({ quizSets: [{ id: 's1', title: '1부', moduleIds: ['q1'] }] });
  assert.deepEqual(model.planNext(sets).act, { t: 'quizStart', setId: 's1' });
  assert.deepEqual(model.finishPatch(source(), 'quizAll'), { done: ['quizAll'], current: 'draw:p1' });
});

test('draw: run, reveal cells in the server order, one more while quota remains, then next', () => {
  const at = (keyDone, program) => source({ liveRun: { revision: 1, order: ['draw:p1'], current: 'draw:p1', done: keyDone }, drawPrograms: [{ id: 'p1', name: '경품', quota: 2, winners: 0, status: 'OPEN', revision: 3, reveal: null, ...program }] });
  assert.equal(model.planNext(at([], {})).label, '추첨하기');
  assert.deepEqual(model.planNext(at([], {})).act, { t: 'drawRun', programId: 'p1', revision: 3 });
  const reveal = (revealed) => ({ winners: 1, reveal: { outcomeId: 'o1', by: 'name', revealed, values: ['김', '철', '수'] } });
  assert.equal(model.planNext(at([], reveal(0))).label, '성 공개');
  assert.equal(model.planNext(at([], reveal(1))).label, '마지막 글자 공개');
  assert.equal(model.planNext(at([], reveal(2))).label, '다음 칸 공개');
  assert.deepEqual(model.planNext(at([], reveal(1))).act, { t: 'drawReveal', programId: 'p1', outcomeId: 'o1', expectedRevealed: 1 });
  assert.equal(model.planNext(at([], { winners: 1 })).label, '한 명 더 추첨');
  assert.deepEqual(model.planNext(at([], { winners: 2, status: 'CLOSED' })), { label: '다음 순서로', act: { t: 'finish' }, itemKey: 'draw:p1' });
});

test('poll and notice: show once, then move on; nothing left says so', () => {
  const only = (key, display) => source({ liveRun: { revision: 1, order: [key], current: key, done: ['quizAll', 'draw:p1', ...(key === 'notice:n1' ? ['poll:m1'] : [])] }, display });
  assert.deepEqual(model.planNext(only('poll:m1', { type: 'idle', moduleId: '', noticeId: '' })).act, { t: 'show', display: { type: 'poll', moduleId: 'm1' } });
  assert.equal(model.planNext(only('poll:m1', { type: 'poll', moduleId: 'm1', noticeId: '' })).label, '다음 순서로');
  assert.deepEqual(model.planNext(only('notice:n1', { type: 'idle', moduleId: '', noticeId: '' })).act, { t: 'show', display: { type: 'notice', noticeId: 'n1' } });
  const none = source({ liveRun: { revision: 2, order: [], current: null, done: ['quizAll', 'draw:p1', 'poll:m1', 'notice:n1', 'quizRank'] } });
  assert.equal(model.planNext(none).act, null);
  assert.equal(model.planNext(source({ features: ['screen'], notices: [] })).label, '진행할 항목이 없습니다');
});

test('reorder and friendly errors', () => {
  const items = model.orderedItems(source());
  assert.deepEqual(model.movedOrder(items, 'draw:p1', -1), ['draw:p1', 'quizAll', 'poll:m1', 'notice:n1', 'quizRank']);
  assert.equal(model.movedOrder(items, 'quizAll', -1), null);
  assert.match(model.friendlyRunError(409, 'DRAW_REVEAL_PENDING', 'x'), /칸 공개/);
  assert.match(model.friendlyRunError(409, '', '미당첨 입장 참가자가 부족합니다'), /추첨할 수 있는 참가자/);
});

// 2026-12-22 (라이브 이벤트 쉽게): 만들고 지금 진행 → 라이브 진행. 준비 중 럭키드로우도 순서에 오르고 「다음」이 먼저 연다;
// 방금 만든 항목(focus)은 다른 진행이 걸려 있지 않을 때만 「다음」 차례가 된다.
test('a draft draw is in the order and the press opens it first; a closed one is not reopened silently', () => {
  const draft = source({ drawPrograms: [{ id: 'p1', name: '경품', quota: 1, winners: 0, status: 'DRAFT', revision: 0, reveal: null }], quizzes: [], polls: [], notices: [] });
  assert.deepEqual(model.orderedItems(draft).map((item) => item.key), ['draw:p1']);
  assert.deepEqual(model.planNext(draft).act, { t: 'drawRun', programId: 'p1', revision: 0, openProgram: true });
  const closed = source({ drawPrograms: [{ id: 'p1', name: '경품', quota: 2, winners: 1, status: 'CLOSED', revision: 2, reveal: null }], quizzes: [], polls: [], notices: [] });
  assert.equal(model.planNext(closed).act.openProgram, undefined);
  assert.match(model.planNext(closed).hint, /종료되어 있습니다/);
});
test('focus picks the just-made item, but never over a running quiz, a pending reveal or a finished item', () => {
  assert.equal(model.planNext(source({ focus: 'poll:m1' })).itemKey, 'poll:m1');
  assert.equal(model.planNext(source({ focus: 'poll:gone' })).itemKey, 'quizAll', 'an unknown key is ignored');
  assert.equal(model.planNext(source({ focus: 'poll:m1', liveRun: { revision: 1, order: [], current: null, done: ['poll:m1'] } })).itemKey, 'quizAll');
  const running = source({ focus: 'poll:m1', quizLive: { active: true, moduleIds: ['q1', 'q2'], index: 0, phase: 'QUESTION', revision: 1 } });
  assert.equal(model.planNext(running).itemKey, 'quizAll');
  const revealing = source({ focus: 'poll:m1', drawPrograms: [{ id: 'p1', name: '경품', quota: 2, winners: 1, status: 'OPEN', revision: 3, reveal: { outcomeId: 'o1', by: 'name', revealed: 0, values: ['김', '철', '수'] } }], liveRun: { revision: 1, order: [], current: 'draw:p1', done: [] } });
  assert.equal(model.planNext(revealing).itemKey, 'draw:p1');
});
test('a poll that is not open yet says 투표 띄우기; an open one shows its results', () => {
  assert.equal(model.planNext(source({ focus: 'poll:m1', closedModules: ['m1'] })).label, '투표 띄우기');
  assert.equal(model.planNext(source({ focus: 'poll:m1' })).label, '투표 결과 보이기');
});

// 2026-12-22: 응모형 추첨(응모 받기 → 마감 → 추첨 → 공개), Q&A(질문 받기 → 승인한 질문 띄우기), 만족도(받기 → 마감)도 「다음」 하나로.
const mod = (extra) => ({ id: 'm9', type: 'draw', title: '응모', status: 'DRAFT', published: false, entry: true, entries: 0, lastDraw: null, approved: 0, ...extra });
const only = (module, display = { type: 'idle', moduleId: '', noticeId: '' }, drawId = '') => source({
  features: ['screen', 'draw', 'qa', 'survey'], quizzes: [], drawPrograms: [], polls: [], notices: [], modules: [module], display,
  displaySnapshot: { type: display.type, moduleId: display.moduleId, noticeId: '', drawId, at: '', hidden: false },
});
test('an entry draw walks open → close → draw → publish on screen, then finishes', () => {
  assert.deepEqual(model.orderedItems(only(mod())).map((item) => item.key), ['pick:m9']);
  assert.deepEqual(model.planNext(only(mod())).act, { t: 'status', moduleId: 'm9', status: 'OPEN' });
  const open = model.planNext(only(mod({ status: 'OPEN', published: true, entries: 3 })));
  assert.equal(open.label, '응모 마감 (3명)');
  assert.deepEqual(open.act, { t: 'status', moduleId: 'm9', status: 'CLOSED' });
  assert.deepEqual(model.planNext(only(mod({ status: 'CLOSED', published: true, entries: 3 }))).act, { t: 'pickRun', moduleId: 'm9' });
  const drawn = mod({ status: 'CLOSED', published: true, entries: 3, lastDraw: { id: 'd1', published: false } });
  assert.deepEqual(model.planNext(only(drawn)), { label: '결과 공개', act: { t: 'pickPublish', moduleId: 'm9', drawId: 'd1' }, itemKey: 'pick:m9' });
  const shown = mod({ status: 'CLOSED', published: true, lastDraw: { id: 'd1', published: true } });
  assert.equal(model.planNext(only(shown, { type: 'draw', moduleId: 'm9', noticeId: '' }, 'd1')).act.t, 'finish');
});
test('a switched-off kind is left out of the order', () => {
  assert.deepEqual(model.orderedItems({ ...only(mod()), features: ['screen'] }).map((item) => item.key), []);
});
test('Q&A opens, shows only with an approved question, and never blocks the order; a survey opens and closes', () => {
  const qa = (extra, display) => only(mod({ type: 'qa', entry: false, ...extra }), display);
  assert.equal(model.planNext(qa({})).label, '질문 받기 시작');
  const waiting = model.planNext(qa({ status: 'OPEN', published: true }));
  assert.equal(waiting.act.t, 'finish');
  assert.match(waiting.hint, /승인/);
  assert.deepEqual(model.planNext(qa({ status: 'OPEN', published: true, approved: 2 })).act, { t: 'show', display: { type: 'qa', moduleId: 'm9' } });
  assert.equal(model.planNext(qa({ status: 'OPEN', published: true, approved: 2 }, { type: 'qa', moduleId: 'm9', noticeId: '' })).act.t, 'finish');
  const survey = (extra) => only(mod({ type: 'survey', entry: false, ...extra }));
  assert.equal(model.planNext(survey({})).label, '참가자 폰에 만족도 띄우기');
  assert.deepEqual(model.planNext(survey({ status: 'OPEN', published: true })).act, { t: 'status', moduleId: 'm9', status: 'CLOSED' });
  assert.equal(model.planNext(survey({ status: 'CLOSED', published: true })).act.t, 'finish');
});

// 2026-12-22 owner: 순위는 퀴즈를 많이 맞힌 사람이 1순위 — 퀴즈가 있으면 오늘 순서 맨 끝에 「퀴즈 순위 공개」.
test('a quiz brings 퀴즈 순위 공개 to the end of the order; Next shows it, then moves on', () => {
  const run = (extra = {}) => source({
    features: ['screen', 'quiz', 'poll'], quizSets: [], quizzes: [{ id: 'q1', revealed: true }], drawPrograms: [], notices: [],
    polls: [{ id: 'p1', title: '투표' }], quizRankCount: 3,
    liveRun: { revision: 1, order: [], current: 'quizRank', done: ['quizAll', 'poll:p1'] }, ...extra,
  });
  assert.deepEqual(model.orderedItems(run()).map((item) => item.key), ['quizAll', 'poll:p1', 'quizRank']);
  const stored = run({ liveRun: { revision: 1, order: ['quizAll'], current: 'quizRank', done: ['quizAll', 'poll:p1'] } });
  assert.equal(model.orderedItems(stored).at(-1).key, 'quizRank', 'stays last when other new items join');
  assert.deepEqual(model.planNext(run()), { label: '퀴즈 순위 띄우기', act: { t: 'show', display: { type: 'quizrank' } }, itemKey: 'quizRank' });
  const onAir = run({ display: { type: 'quizrank', moduleId: '', noticeId: '' } });
  assert.equal(model.planNext(onAir).act.t, 'finish');
  const none = model.planNext(run({ quizRankCount: 0 }));
  assert.equal(none.act.t, 'finish');
  assert.match(none.hint, /아직 퀴즈 순위가 없습니다/);
  assert.deepEqual(model.orderedItems(run({ quizzes: [] })).map((item) => item.key).includes('quizRank'), false, 'no quiz, no rank step');
});

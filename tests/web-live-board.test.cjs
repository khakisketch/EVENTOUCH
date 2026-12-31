'use strict';

// 이벤트 진행(owner 2026-12-28: 토스처럼 한 화면에 하나씩 묻고, 만들면 「어느 화면에 띄울까요?」로 바로 이어지고,
// 띄운 뒤에는 같은 창에서 진행하고 내린다. TV 연결도 그 창 안에만 있다).
// 카드·화면 고르기·띄우기·진행·내리기·지우기와 만들기·고치기 질문의 순수 모델. 서버까지 잇는 흐름은 server-tv-flow가 본다.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const events = path.join(root, 'apps/web/app/console/events/[id]');
const read = (file) => fs.readFileSync(path.join(events, file), 'utf8').replace(/\r\n/g, '\n');
const nav = require('../apps/web/app/console/console-navigation.ts');
const model = require('../apps/web/app/console/events/[id]/live-board/live-board-model.ts');
const make = require('../apps/web/app/console/events/[id]/live-board/make-model.ts');
const { runView, resultRows } = require('../apps/web/app/console/events/[id]/live-board/run-view.ts');
const screen = require('../apps/web/app/console/events/[id]/to-screen/to-screen-model.ts');

test('「이벤트」는 탭 셋이고, 종류별로 나뉘어 있던 옛 화면은 메뉴에 없이 주소와 돌아가기만 남는다', () => {
  const group = nav.EVENT_MENU_GROUPS.find((item) => item.id === 'live');
  assert.deepEqual([group.label, ...group.items.map(nav.railLabel)], ['이벤트', '이벤트 진행', '사진·게시글', '경품 지급']);
  for (const pageId of nav.LIVE_BOARD_SETTING_PAGE_IDS) {
    assert.equal(nav.EVENT_RAIL_PAGE_IDS.includes(pageId), false, `${pageId} has no row or tab`);
    assert.deepEqual([nav.railPageFor(pageId), nav.pageBackOf(pageId)], ['liveBoard', 'liveBoard'], `${pageId} goes back to 이벤트 진행`);
    assert.ok(nav.consolePageHref(pageId, 'e1'), `${pageId} keeps its address`);
  }
  assert.equal(nav.consolePageHref('liveBoard', 'e1'), '/console/events/e1/live-board');
  assert.deepEqual(nav.resolveConsolePage('/console/events/e1/live-board'), { pageId: 'liveBoard', eventId: 'e1' });
  assert.equal(nav.isMenuPageVisible('liveBoard', { canManageEvidencePhotos: false }), true);
  const redirect = read('run/page.tsx');
  assert.match(redirect, /redirect\(`\/console\/events\/\$\{encodeURIComponent\(id\)\}\/live-board\$\{item\}`\)/);
  assert.deepEqual(fs.readdirSync(path.join(events, 'run')), ['page.tsx'], 'only the redirect is left of 라이브 진행');
});

const program = (extra = {}) => ({ id: 'p1', name: '경품', quota: 3, winners: 0, status: 'DRAFT', revision: 3, reveal: null, moduleId: 'dm1', pool: 'in', eligible: 8, company: false, atOnce: false, revealBy: null, overlap: 'EVENT', groups: [], firms: [], limit: '',
  tiers: [{ name: '2등', prize: '커피', count: 2 }, { name: '1등', prize: '이어폰', count: 1 }], picks: [], entryOpen: false, entries: 0, lastDrawId: '', ...extra });
const mod = (extra) => ({ id: 'm1', type: 'poll', title: '점심', status: 'DRAFT', published: false, entry: false, entries: 0, lastDraw: null, options: ['밥', '면'], questions: [], received: 0, ranking: false, afterClose: true, version: 1, ...extra });
const quiz = (id, extra = {}) => ({ id, title: `${id} 문제`, revealed: false, status: 'DRAFT', kind: 'choice', options: ['가', '나'], answers: ['가'], answered: 0, correct: 0, version: 2, written: [], ...extra });
const idle = { type: 'idle', moduleId: '', noticeId: '', drawId: '', programId: '', sceneId: '', at: '', hidden: false };
const source = (extra = {}) => ({
  drawPrograms: [], modules: [], quizSets: [], quizzes: [], quizRankCount: 0, questions: [], responses: [], scenes: [], roulettes: [], vote: null, lucky: { min: 1, max: 900, given: 0 }, inside: 8, groups: ['일반'], companies: [],
  sceneRaw: [], logoFileId: '', venueName: '', closedModules: [], display: idle, quizLive: null, spotlight: null, ...extra,
});
/** 룰렛 한 개. id가 없으면 예전부터 있던 룰렛이고 카드 키가 `roulette`다. */
const wheel = ({ id = '', version = 4, ...extra } = {}) => ({ key: id ? `roulette:${id}` : 'roulette', id, name: '', target: { ...(id ? { id } : {}), expectedVersion: version }, status: 'DRAFT', spins: 0, startsAt: '', endsAt: '', prizes: [], ...extra });
const tv = (id, extra = {}) => ({ id, name: `${id} TV`, revision: 1, display: null, quiz: false, follow: false, ...extra });
const cardOf = (s, key, screens = []) => { const card = model.boardCards(s, screens).find((item) => item.key === key); assert.ok(card, `${key} card`); return card; };
const facts = (extra = {}) => ({ shown: true, onTv: true, canSpin: true, spinning: false, armedAt: null, next: model.nextTier, over: false, quizIds: [], ...extra });

test('만든 이벤트는 나오는 것 → 진행 중 → 준비 → 끝난 것 차례로 한 장씩이고, 상태를 사람 말로 한다', () => {
  const s = source({
    drawPrograms: [program(), program({ id: 'p2', name: '끝난 추첨', status: 'CLOSED', winners: 3, quota: 3 })],
    modules: [mod({ id: 'done', status: 'CLOSED', published: true, received: 4 }), mod({ status: 'OPEN', published: true, received: 2 }), mod({ id: 'q9', type: 'qa', title: '질문', status: 'OPEN', published: true })],
    scenes: [{ id: 'sc1', title: '환영', revision: 3 }], display: { ...idle, type: 'qa', moduleId: 'q9' },
  });
  const cards = model.boardCards(s);
  assert.deepEqual(cards.map((card) => [card.key, card.state]), [['qa:q9', 'onAir'], ['poll:m1', 'live'], ['draw:p1', 'ready'], ['scene:sc1', 'ready'], ['draw:p2', 'done'], ['poll:done', 'done']]);
  assert.equal(cardOf(s, 'draw:p1').detail, '입장한 사람 중 3명');
  assert.equal(cardOf(s, 'draw:p2').detail, '끝남 · 3명 뽑음');
  assert.equal(cardOf(s, 'poll:m1').now, '2명 투표');
  assert.equal(cardOf(s, 'scene:sc1', [tv('x1', { display: { type: 'scene', sceneId: 'sc1' } })]).state, 'onAir', 'a TV of its own counts as on air');
  assert.equal(cardOf({ ...s, spotlight: { kind: 'module', moduleId: 'm1' } }, 'poll:m1').state, 'onAir', 'so do the phones');
  assert.equal(cardOf(s, 'draw:p1').phones, false, 'a stage draw is not sent to phones');
  assert.equal(cardOf(source({ drawPrograms: [program({ pool: 'enter' })] }), 'draw:p1').phones, true, 'one that takes entries is');
  const lone = source({ quizzes: [quiz('z9')], quizSets: [{ id: 'e1', title: '빈', moduleIds: [] }] });
  assert.deepEqual(model.boardCards(lone).map((card) => card.key), ['quizAll'], 'questions left outside every set stay on the board');
});

test('「어느 화면에 띄울까요?」: TV가 여러 대면 미리 골라 두지 않는다. 고른 TV에만 나온다', () => {
  // 소유자 2026-12-30: 지난번에 고른 TV를 미리 골라 두었더니, 새로 연결한 TV에 띄운 것이 그 TV에도 함께 나왔다.
  const [phones, main] = [{ kind: 'phones' }, { kind: 'main' }];
  const x = (id) => ({ kind: 'screen', id });
  const first = (open, lost) => model.defaultTargets(open, lost).map(model.targetKey);
  assert.deepEqual(first([phones, x('x1'), x('x2'), x('x3')]), ['phones'], 'several TVs: the operator picks');
  assert.deepEqual(first([phones, main, x('x1')]), ['phones'], 'the venue screen counts as one');
  assert.deepEqual(first([phones, x('x1')]), ['phones', 'screen:x1'], 'nothing else to choose');
  assert.deepEqual(first([x('x1')], ['x1']), [], 'a lost TV is never ticked for you');
  assert.deepEqual(first([x('x1'), x('x2')], ['x2']), [], 'and still counts as another TV');
  const where = read('to-screen/WhereStep.tsx');
  assert.match(where, /item\.kind === "phones" \|\| \(byHand\.current\.has\(targetKey\(item\)\)/, 'connecting a TV here keeps only the TVs ticked by hand');
  assert.equal(where.includes('HDMI'), false);
  assert.match(where, /<StepAdd [^>]*onPress=\{\(\) => setStage\(\{ at: "connect" \}\)\}>TV 연결<\/StepAdd>/, 'a TV is connected here and nowhere else');
  assert.match(where, /useFreshTvs\(tvs\)/);
  assert.match(read('to-screen/use-fresh-tvs.ts'), /「연결 끊김」이 아니라 「연결하는 중」/, 'the same wait as the live window');
});

test('띄우기는 열기 → 화면 → 휴대폰을 한 번에 보내고, 휴대폰만 고르면 TV를 건드리지 않는다', () => {
  const s = source({ modules: [mod({})], drawPrograms: [program()], closedModules: ['dm1'], scenes: [{ id: 'sc1', title: '환영', revision: 1 }] });
  const open = { command: 'module.status', payload: { id: 'm1', status: 'OPEN' } };
  const phones = { command: 'attendee.spotlight.set', payload: { kind: 'module', moduleId: 'm1' } };
  assert.deepEqual(model.launchSteps(cardOf(s, 'poll:m1'), s, [{ kind: 'phones' }]), [open, phones]);
  assert.deepEqual(model.launchSteps(cardOf(s, 'poll:m1'), s, [{ kind: 'main' }, { kind: 'screen', id: 'x1' }, { kind: 'phones' }]), [open, { show: { type: 'poll', moduleId: 'm1' } }, phones]);
  assert.deepEqual(model.launchSteps(cardOf(s, 'draw:p1'), s, [{ kind: 'screen', id: 'x1' }]), [
    { command: 'module.status', payload: { id: 'dm1', status: 'OPEN' } },
    { command: 'draw.program.save', payload: { id: 'p1', status: 'OPEN', published: true } },
    { show: { type: 'draw', moduleId: 'dm1', ready: true, programId: 'p1' } },
  ], 'a new draw opens only when it is put on a screen');
  assert.deepEqual(model.launchSteps(cardOf(s, 'scene:sc1'), s, [{ kind: 'main' }]), [{ show: { type: 'scene', sceneId: 'sc1' } }]);
  const q = source({ quizSets: [{ id: 'a', title: 'OX', moduleIds: ['z1'] }], quizzes: [quiz('z1')] });
  assert.deepEqual(model.launchSteps(cardOf(q, 'quizSet:a'), q, [{ kind: 'main' }, { kind: 'screen', id: 'x1' }]), [
    { command: 'quiz.live.start', payload: { expectedRevision: 0, setId: 'a', screens: { main: true, screenIds: ['x1'] } } },
  ]);
  for (const phase of ['INTRO', 'QUESTION', 'REVEAL']) {
    const going = source({ quizSets: q.quizSets, quizzes: q.quizzes, quizLive: { active: true, setId: 'a', moduleIds: ['z1'], index: 0, phase, revision: 2 } });
    assert.deepEqual(model.launchSteps(cardOf(going, 'quizSet:a'), going, [{ kind: 'main' }]), [{ command: 'display.set', payload: { type: 'quiz' } }], `${phase}: the server knows which question it is`);
  }
  const spin = source({ roulettes: [wheel()] });
  assert.deepEqual(model.launchSteps(cardOf(spin, 'roulette'), spin, [{ kind: 'phones' }]), [
    { command: 'roulette.config.save-reviewed', payload: { expectedVersion: 4, status: 'OPEN' } }, { command: 'attendee.spotlight.set', payload: { kind: 'roulette' } },
  ]);
});

test('룰렛은 몇 개든 만든다: 룰렛마다 카드 한 장이고, 띄우기·끝내기·내리기·지우기는 그 룰렛에만 닿는다', () => {
  // 소유자 2026-12-29 「룰렛을 많이 만들어도 된다」. 저장된 모양 그대로 읽는다: 예전부터 있던 하나와 새로 만든 둘.
  const prize = (id, label, quantity) => ({ id, label, quantity });
  const workspace = {
    rouletteConfig: { status: 'CLOSED', prizes: [prize('p', '커피', 3)] }, rouletteConfigVersion: 6,
    roulettes: [{ id: 'a', name: '점심 룰렛', version: 2, status: 'OPEN', prizes: [prize('p', '쿠폰', 5)] }, { id: 'b', name: '저녁 룰렛', version: 1, status: 'DRAFT', prizes: [prize('p', '우산', 1)] }, { name: 'id 없음', prizes: [prize('p', '-', 1)] }],
    rouletteResults: [{ participantId: '1', prizeId: 'p' }, { participantId: '1', prizeId: 'p', rouletteId: 'a' }, { participantId: '2', prizeId: 'p', rouletteId: 'a' }],
    display: { type: 'roulette', rouletteId: 'a' }, attendeeSpotlight: { kind: 'roulette', rouletteId: 'a' },
  };
  const s = model.parseBoardSource({ workspaces: { e1: workspace } }, 'e1');
  assert.deepEqual(s.roulettes.map((item) => [item.key, item.name, item.status, item.spins, item.prizes[0].won, item.target]), [
    ['roulette', '', 'CLOSED', 1, 1, { expectedVersion: 6 }], ['roulette:a', '점심 룰렛', 'OPEN', 2, 2, { id: 'a', expectedVersion: 2 }], ['roulette:b', '저녁 룰렛', 'DRAFT', 0, 0, { id: 'b', expectedVersion: 1 }],
  ]);
  assert.deepEqual(model.boardCards(s).map((card) => [card.key, card.title, card.state]), [['roulette:a', '점심 룰렛', 'onAir'], ['roulette:b', '저녁 룰렛', 'ready'], ['roulette', '룰렛', 'done']]);
  const b = cardOf(s, 'roulette:b');
  assert.deepEqual(model.launchSteps(b, s, [{ kind: 'screen', id: 'x1' }, { kind: 'phones' }]), [
    { command: 'roulette.config.save-reviewed', payload: { id: 'b', expectedVersion: 1, status: 'OPEN' } },
    { show: { type: 'roulette', rouletteId: 'b' } }, { command: 'attendee.spotlight.set', payload: { kind: 'roulette', rouletteId: 'b' } },
  ]);
  const screens = [tv('x1', { revision: 7, display: { type: 'roulette', rouletteId: 'a' } }), tv('x2', { revision: 3, display: { type: 'roulette' } })];
  assert.deepEqual(model.lowerSteps(cardOf(s, 'roulette:a', screens), s, screens), [
    { command: 'display.set', payload: { type: 'idle' } }, { command: 'screen.content.set', payload: { targets: ['x1'], expected: { x1: 7 }, content: { kind: 'base' } } },
    { command: 'attendee.spotlight.set', payload: { kind: 'none', ifKind: 'roulette', ifRouletteId: 'a' } },
  ], 'the TV with the other roulette keeps it');
  assert.deepEqual(model.lowerSteps(b, s, screens), []);
  const view = runView(cardOf(s, 'roulette:a'), s, facts());
  assert.equal(view.note, '2번 돌렸습니다. 경품이 3개 남았습니다.', 'its own prizes and spins');
  assert.deepEqual(view.second.act.steps, [{ command: 'roulette.config.save-reviewed', payload: { id: 'a', expectedVersion: 2, status: 'CLOSED' } }]);
  assert.deepEqual(resultRows(cardOf(s, 'roulette:a'), s, []).map((row) => row.title), ['쿠폰']);
  assert.deepEqual(model.removeSpec(cardOf(s, 'roulette:a'), s), { steps: [{ command: 'roulette.delete', payload: { id: 'a', expectedVersion: 2 } }], loses: '돌린 기록 2건도 지워집니다. 이미 만든 경품 지급 기록은 남습니다.' });
  assert.deepEqual(model.removeSpec(b, s), { steps: [{ command: 'roulette.delete', payload: { id: 'b', expectedVersion: 1 } }], loses: '' });
  assert.deepEqual(model.removeSpec(cardOf(s, 'roulette'), s).steps, [{ command: 'roulette.delete', payload: { expectedVersion: 6 } }], 'the first one can go too');
  // 화면에 띄운 것의 이름도 그 룰렛의 이름이다.
  assert.deepEqual([{ type: 'roulette', rouletteId: 'a' }, { type: 'roulette' }].map((display) => screen.displayTitle(display, workspace)), ['점심 룰렛', '룰렛']);
});

test('추첨 진행: 낮은 등수부터, 버튼은 늘 하나이고, 자리에 없으면 그 자리를 다시 뽑는다', () => {
  const view = (extra, more) => { const s = source({ drawPrograms: [program({ status: 'OPEN', ...extra })] }); return runView(cardOf(s, 'draw:p1'), s, facts(more)); };
  const first = view({});
  assert.equal(first.title, '2등을 뽑을 차례입니다');
  assert.equal(first.note, '입장한 사람 8명 중에서 2명을 한 명씩 뽑습니다. 스페이스 키로 돌리고 멈춥니다. TV 앞에서 눌러도 됩니다.');
  assert.match(view({ winners: 0, limit: '「VIP」 그룹에서 ' }).note, /^「VIP」 그룹에서 입장한 사람 8명 중에서/u, 'a narrowed draw says so before it runs');
  assert.deepEqual([first.primary.label, first.primary.act.do, first.link.label], ['돌리기', 'spin', '내리기']);
  assert.deepEqual([view({}, { spinning: true }).primary.label, view({}, { spinning: true }).primary.act], ['멈추기', { do: 'stop', count: 1 }]);
  // TV 없이 뽑는 것은 무대에서 이어 가는 일이 아니라서 먼저 묻고, 그 질문은 뽑힌 사람 수가 그대로일 때만 맞다.
  const quiet = view({}, { onTv: false }).primary;
  assert.deepEqual([quiet.label, quiet.act.do, quiet.act.question, quiet.act.go, quiet.act.of], ['화면 없이 뽑기', 'ask', '2등 당첨자 1명을 지금 뽑을까요?', '뽑기', '0']);
  assert.deepEqual(quiet.act.steps.map((step) => [step.command, step.payload.count]), [['draw.program.run', 1]]);
  assert.equal(view({ eligible: 0 }).primary.disabled, true, 'nobody to draw');
  const pick = (index, name, tier, cancelled = false) => ({ index, name, tier, cancelled });
  const one = view({ winners: 1, picks: [pick(0, '강수아', '2등 커피')] });
  assert.deepEqual([one.title, one.note, one.primary.label, one.aside.label], ['2등이 나왔습니다', '2등은 1명 더 뽑습니다.', '2등 한 명 더 뽑기', '자리에 없어요 · 다시 뽑기']);
  assert.deepEqual(one.aside.act.picks.map((item) => item.name), ['강수아']);
  const redo = view({ winners: 0, picks: [pick(0, '강수아', '2등 커피', true)] });
  assert.equal(redo.title, '2등을 뽑을 차례입니다', 'the freed seat is a 2등 seat again');
  const two = view({ winners: 2, picks: [pick(0, '강수아', '2등 커피'), pick(1, '김철', '2등 커피')] });
  assert.deepEqual([two.note, two.primary.label, two.primary.act.do], ['다음은 1등입니다.', '1등 뽑기', 'arm'], 'the screen turns to the next prize before the spin');
  const over = view({ winners: 3, status: 'CLOSED', picks: [pick(0, '강수아', '2등 커피'), pick(1, '김철', '2등 커피'), pick(2, '이영희', '1등 이어폰')] }, { over: true });
  assert.deepEqual([over.title, over.primary.label, over.link.label], ['1등이 나왔습니다', '내리기', '경품 지급하러 가기']);
  const entry = view({ pool: 'enter', entryOpen: true, entries: 5 });
  assert.deepEqual([entry.note, entry.primary.label, entry.primary.act.do], ['5명이 응모했습니다.', '응모 마감', 'ask'], 'closing entries cannot be undone, so it asks');
  assert.match(read('live-board/RunStep.tsx'), /이분도 다시 뽑힐 수 있습니다/, 'LD-09: a cancelled winner is a candidate again');
});

test('받기만 하는 이벤트: 큰 버튼은 창만 닫고, 끝내기는 그 옆에서 먼저 묻는다', () => {
  // 소유자 2026-12-29: 띄운 룰렛의 큰 버튼이 「룰렛 닫기」라서 창을 닫는 줄 알고 눌렀고, 룰렛이 7초 만에 끝나 휴대폰에서 사라졌다.
  const spun = (extra) => source({ roulettes: [wheel({ status: 'OPEN', spins: 3, prizes: [
    { id: 'a', label: '쿠폰', quantity: 5, weight: null, noReward: false, won: 2 }, { id: 'b', label: '다음 기회에', quantity: null, weight: 9, noReward: true, won: 1 }], ...extra })] });
  const run = (extra, more) => { const s = spun(extra); return runView(cardOf(s, 'roulette'), s, facts(more)); };
  const open = run();
  assert.deepEqual([open.title, open.note, open.primary.label, open.primary.act.do], ['룰렛이 열려 있습니다', '3번 돌렸습니다. 경품이 3개 남았습니다.', '확인', 'close']);
  assert.equal(open.hint, '참가자는 휴대폰의 「프로그램」에서 돌립니다. TV 앞에서는 「돌리기」나 스페이스 키로 돌립니다.', 'where it is played is said');
  assert.equal(run({}, { onTv: false }).hint, '참가자는 휴대폰의 「프로그램」에서 돌립니다.');
  assert.deepEqual([open.second.label, open.second.act.do, open.second.act.question, open.second.act.go], ['룰렛 끝내기', 'ask', '룰렛을 끝낼까요?', '끝내기']);
  assert.deepEqual(open.second.act.steps, [{ command: 'roulette.config.save-reviewed', payload: { expectedVersion: 4, status: 'CLOSED' } }]);
  const over = run({ status: 'CLOSED' }, { shown: false });
  assert.deepEqual([over.title, over.primary.act.do, over.link.label, over.link.act.do], ['룰렛을 끝냈습니다', 'close', '룰렛 다시 열기', 'where']);
  const s = source({ modules: [mod({ type: 'survey', status: 'OPEN', published: true, received: 4 })] });
  const survey = (more) => runView(cardOf(s, 'survey:m1'), s, facts(more));
  assert.deepEqual([survey().primary.act.do, survey().second.label, survey().second.act.do], ['close', '그만 받기', 'ask']);
  assert.deepEqual([survey({ over: true }).title, survey({ over: true }).primary.act.do], ['별점을 그만 받았습니다', 'close']);
});

test('퀴즈·투표·Q&A 진행: 지금 상태 한 문장과 다음 할 일 하나', () => {
  const live = (phase, index = 0, extra = {}) => source({ quizSets: [{ id: 'a', title: 'OX', moduleIds: ['z1', 'z2'] }], quizzes: [quiz('z1', { answered: 6, correct: 4 }), quiz('z2', { answered: 2, correct: 1 })], quizRankCount: 6, quizLive: { active: true, setId: 'a', moduleIds: ['z1', 'z2'], index, phase, revision: 4 }, ...extra });
  const run = (s, more) => runView(cardOf(s, 'quizSet:a'), s, facts({ quizIds: ['z1', 'z2'], ...more }));
  assert.equal(run(live('INTRO')).primary.label, '첫 번째 문제 내기');
  const asked = run(live('QUESTION'));
  assert.deepEqual([asked.title, asked.note, asked.hint, asked.primary.label], ['1번 문제가 나오고 있습니다', '6명이 답했습니다.', '정답은 「가」입니다.', '정답 공개']);
  assert.deepEqual(asked.primary.act.steps, [{ command: 'quiz.live.next', payload: { expectedRevision: 4 } }]);
  assert.equal(run(live('REVEAL')).primary.label, '다음 문제');
  const last = run(live('REVEAL', 1));
  assert.deepEqual([last.primary.label, last.primary.act.steps[0]], ['순위 보기', { show: { type: 'quizrank', setId: 'a' } }], 'the ranking goes up before the run ends');
  assert.equal(run(live('REVEAL', 1), { onTv: false }).primary.label, '퀴즈 끝내기', 'phones show no ranking');
  const poll = source({ modules: [mod({ status: 'OPEN', published: true, received: 6 })], display: { ...idle, type: 'poll', moduleId: 'm1' } });
  const voting = runView(cardOf(poll, 'poll:m1'), poll, facts());
  assert.deepEqual([voting.title, voting.note, voting.primary.label, voting.primary.act.do], ['투표를 받고 있습니다', '6명이 투표했습니다.', '투표 마감', 'ask']);
  assert.deepEqual(voting.primary.act.steps, [{ command: 'module.status', payload: { id: 'm1', status: 'CLOSED' } }]);
  const done = (shown) => runView(cardOf(poll, 'poll:m1'), poll, facts({ over: true, shown, onTv: shown }));
  assert.deepEqual([done(true).title, done(true).primary.label], ['투표 결과가 나오고 있습니다', '내리기']);
  assert.deepEqual([done(false).title, done(false).primary.label, done(false).link.label], ['투표를 마감했습니다', '닫기', '화면에 띄우기'], 'a window never says a result is showing when it is on no screen');
  const qa = source({ modules: [mod({ id: 'q1', type: 'qa', status: 'OPEN', published: true, received: 3 })], questions: [{ id: 'n1', moduleId: 'q1', text: '언제', name: '강', answer: '', approved: false, likes: 0, edit: null }] });
  assert.equal(runView(cardOf(qa, 'qa:q1'), qa, facts()).primary.act.do, 'questions');
});

test('내리기: 나오던 모든 화면에서 내리고, TV는 늘 나오던 화면으로 돌아가고, 퀴즈는 멈춘다', () => {
  const s = source({ modules: [mod({ status: 'OPEN', published: true })], display: { ...idle, type: 'poll', moduleId: 'm1' }, spotlight: { kind: 'module', moduleId: 'm1' } });
  const screens = [tv('x1', { revision: 7, display: { type: 'poll', moduleId: 'm1' } }), tv('x2')];
  const card = cardOf(s, 'poll:m1', screens);
  assert.deepEqual(model.lowerSteps(card, s, screens), [
    { command: 'display.set', payload: { type: 'idle' } },
    { command: 'screen.content.set', payload: { targets: ['x1'], expected: { x1: 7 }, content: { kind: 'base' } } },
    { command: 'attendee.spotlight.set', payload: { kind: 'none', ifKind: 'module', ifModuleId: 'm1' } },
  ], 'the phones only if they still show this one');
  assert.deepEqual(model.lowerSteps({ key: 'poll:m1', kind: 'poll' }, source({ modules: [mod({})] }), []), [], 'nothing on screen, nothing to send');
  const running = source({ quizSets: [{ id: 'a', title: 'OX', moduleIds: ['z1'] }], quizzes: [quiz('z1')], quizLive: { active: true, setId: 'a', moduleIds: ['z1'], index: 0, phase: 'QUESTION', revision: 9 }, display: { ...idle, type: 'quiz', moduleId: 'z1' } });
  assert.deepEqual(model.lowerSteps(cardOf(running, 'quizSet:a'), running, []), [{ command: 'quiz.live.end', payload: { expectedRevision: 9 } }]);
  assert.equal(screen.backSentence([{ name: '무대 TV', baseContent: { kind: 'timetable' } }], false, true), '무대 TV에는 일정표가 다시 나옵니다. 참가자 휴대폰에서는 사라집니다.');
});

test('내리기는 TV 한 대만 골라서도 한다: 나머지 화면에는 그대로 나오고, 진행 중인 퀴즈도 이어진다', () => {
  const s = source({ modules: [mod({ status: 'OPEN', published: true })], display: { ...idle, type: 'poll', moduleId: 'm1' }, spotlight: { kind: 'module', moduleId: 'm1' } });
  const poll = (id, revision) => tv(id, { revision, display: { type: 'poll', moduleId: 'm1' } });
  const screens = [poll('x1', 7), poll('x2', 3), tv('x3', { revision: 5 })];
  const card = cardOf(s, 'poll:m1', screens);
  const x = (id) => ({ kind: 'screen', id });
  const down = (targets, expected) => ({ command: 'screen.content.set', payload: { targets, expected, content: { kind: 'base' } } });
  assert.deepEqual(model.lowerSteps(card, s, screens, [x('x2')]), [down(['x2'], { x2: 3 })]);
  assert.deepEqual(model.lowerSteps(card, s, screens, [x('x3')]), [], 'a TV that shows something else is left alone');
  assert.deepEqual(model.lowerSteps(card, s, screens, [{ kind: 'main' }, x('x1'), { kind: 'phones' }]), [
    { command: 'display.set', payload: { type: 'idle' } }, down(['x1'], { x1: 7 }), { command: 'attendee.spotlight.set', payload: { kind: 'none', ifKind: 'module', ifModuleId: 'm1' } },
  ]);
  const running = source({ quizSets: [{ id: 'a', title: 'OX', moduleIds: ['z1'] }], quizzes: [quiz('z1')], quizLive: { active: true, setId: 'a', moduleIds: ['z1'], index: 0, phase: 'QUESTION', revision: 9 } });
  const stages = [tv('x1', { revision: 2, quiz: true }), tv('x2', { revision: 4, quiz: true })];
  assert.deepEqual(model.lowerSteps(cardOf(running, 'quizSet:a', stages), running, stages, [x('x1')]), [down(['x1'], { x1: 2 })], 'no quiz.live.end');
  const onMain = { ...running, display: { ...idle, type: 'quiz', moduleId: 'z1' } };
  assert.deepEqual(model.lowerSteps(cardOf(onMain, 'quizSet:a', stages), onMain, stages, [{ kind: 'main' }]), [{ command: 'display.set', payload: { type: 'idle' } }], 'the main screen alone, and the quiz goes on');
  const back = { baseContent: { kind: 'timetable' }, revokedAt: null, presence: { state: 'lost' }, id: 'x1', name: '무대 TV' };
  assert.deepEqual(screen.tvPlace(back), { target: x('x1'), name: '무대 TV', note: '내리면 일정표가 나옵니다', lost: true });
  assert.equal(screen.mainPlace().note, '내리면 기본 화면이 나옵니다');
  const ask = read('to-screen/LowerStep.tsx');
  assert.match(ask, /if \(here \|\| big\.length < 2\) \{/, 'one big screen is asked about as before; a TV picked first is pressed for real in web-tv-wall-press');
  assert.match(ask, /some \? `\$\{only\.length\}곳에서 내리기` : "모두 내리기"/);
});

test('지우기는 함께 사라지는 것을 말하고, 다른 퀴즈가 쓰는 문제는 남긴다', () => {
  const s = source({ modules: [mod({ received: 6 })], drawPrograms: [program({ winners: 1 })], scenes: [{ id: 'sc1', title: '환영', revision: 3 }], quizzes: [quiz('z1', { answered: 2 }), quiz('z2')], quizSets: [{ id: 'a', title: 'OX', moduleIds: ['z1', 'z2'] }, { id: 'b', title: '둘', moduleIds: ['z2'] }] });
  assert.deepEqual(model.removeSpec({ key: 'poll:m1', kind: 'poll' }, s), { steps: [{ command: 'module.remove', payload: { id: 'm1' } }], loses: '받은 답 6개도 지워집니다.' });
  assert.match(model.removeSpec({ key: 'draw:p1', kind: 'draw' }, s).loses, /당첨 기록 1건도 지워집니다/u);
  const losesOf = (extra) => model.removeSpec({ key: 'draw:p1', kind: 'draw' }, source({ drawPrograms: [program(extra)] })).loses;
  assert.equal(losesOf({ pool: 'enter', entries: 12 }), '응모 12건도 지워집니다.');
  assert.equal(losesOf({ pool: 'enter', entries: 12, winners: 2 }), '응모 12건과 당첨 기록 2건도 지워집니다. 이미 만든 경품 지급 기록은 남습니다.');
  assert.equal(losesOf({ entries: 12 }), '', 'entries of a simple draw it only borrows stay');
  assert.deepEqual(model.removeSpec({ key: 'quizSet:a', kind: 'quiz' }, s).steps.map((step) => [step.command, step.payload.id]), [['module.remove', 'z1'], ['quiz.set.delete', 'a']]);
  assert.deepEqual(model.removeSpec({ key: 'scene:sc1', kind: 'scene' }, s).steps, [{ command: 'scene.delete', payload: { id: 'sc1', expectedRevision: 3 } }]);
  assert.equal(model.removeSpec({ key: 'teamVote', kind: 'vote' }, s), null, 'the event has one team vote: it is changed, not deleted');
});

test('만들기: 한 화면에 하나씩 묻고, 답에 따라 필요한 질문만 끼어든다', () => {
  let n = 0;
  const blank = (kind) => make.blankDraft(kind, source(), () => `id${n += 1}`);
  const path = (draft, from) => { const list = []; for (let step = from; step !== 'save' && list.length < 20; step = make.nextStep(draft, step)) list.push(step); return list; };
  assert.deepEqual(path(blank('draw'), 'name'), ['name', 'pool', 'gifts']);
  assert.deepEqual(path({ ...blank('draw'), pool: 'lucky' }, 'name'), ['name', 'pool', 'range', 'gifts'], 'numbers are asked only when the draw uses them');
  assert.deepEqual(path(blank('wheel'), 'name'), ['name', 'prizes'], 'every roulette has a name of its own');
  assert.deepEqual(path(blank('vote'), 'ask'), ['ask', 'opts']);
  assert.deepEqual(path({ ...blank('vote'), picks: 2 }, 'ask'), ['ask', 'opts', 'many']);
  assert.deepEqual(path({ ...blank('quiz'), cur: { ...make.blankQuiz(), kind: 'text' } }, 'q1'), ['q1', 'q2', 'q3s', 'qmore']);
  assert.equal(make.backStep(blank('draw'), 'name'), 'kind');
  assert.equal(make.issueOf(blank('draw'), 'name'), '이름을 적어 주세요.');
  assert.equal(make.issueOf({ ...blank('vote'), options: [{ text: '밥' }, { text: '밥' }] }, 'opts'), '같은 보기가 있습니다.');
  assert.match(make.issueOf({ ...blank('draw'), range: ['1', '5'] }, 'range', { given: 2, missing: 8 }), /번호를 받을 사람이 10명입니다/u);
  assert.equal(make.touched(blank('qna')), false, 'a suggested title alone is not lost work');
  assert.equal(make.touched({ ...blank('draw'), name: '경품' }), true);
});

test('만들기 저장: 띄우기 전에는 참가자에게 보이지 않고, 1등부터 적어도 낮은 등수부터 뽑는다', () => {
  const base = make.blankDraft('draw', source(), () => 'id');
  const draft = { ...base, name: ' 커피 추첨 ', gifts: [{ name: '', prize: '이어폰', count: '1' }, { name: '', prize: '커피', count: '2' }] };
  const [save] = make.createCalls(draft, source(), { people: 10, missing: [] });
  assert.equal(save.command, 'draw.program.save');
  assert.deepEqual([save.payload.name, save.payload.status, save.payload.published, save.payload.quota], ['커피 추첨', 'DRAFT', false, 3]);
  assert.deepEqual(save.payload.prizeTiers, [{ name: '2등', prize: '커피', count: 2 }, { name: '1등', prize: '이어폰', count: 1 }]);
  assert.equal(make.madeKey(draft, { program: { id: 'p9' } }), 'draw:p9');
  const lucky = make.createCalls({ ...draft, pool: 'lucky', range: ['1', '50'] }, source(), { people: 10, missing: ['a', 'b'] });
  assert.deepEqual(lucky.map((call) => call.command), ['lucky.config.save-reviewed', 'lucky.preassign-range-reviewed', 'draw.program.save']);
  assert.equal(lucky[2].payload.requireLuckyNumber, true);
  const spin = { ...make.blankDraft('wheel', source(), () => 'w'), name: ' 점심 룰렛 ', prizes: [{ id: 'a', label: '쿠폰', count: '10', endless: false, weight: null, empty: false }] };
  const { prizes: rows, ...made } = make.createCalls(spin, source({ roulettes: [wheel()] }), { people: 100, missing: [] })[0].payload;
  assert.deepEqual(made, { create: true, expectedVersion: 0, name: '점심 룰렛', status: 'DRAFT' }, 'a new roulette beside the ones there are; only made, it is ready, not over');
  assert.equal(make.madeKey(spin, { rouletteId: 'w9' }), 'roulette:w9');
  assert.deepEqual(rows.map((row) => [row.label, row.quantity, row.noReward, row.weight]), [['쿠폰', 10, false, undefined], ['다음 기회에', null, true, 90]], '100 people and 10 prizes: about one in ten wins');
  const vote = { ...make.blankDraft('vote', source(), () => 'v'), ask: '점심', options: [{ text: '밥' }, { text: '' }, { text: '면' }] };
  assert.deepEqual(make.createCalls(vote, source(), { people: 1, missing: [] })[0].payload.options, ['밥', '면']);
});

test('고치기: 바꿀 것을 누르면 그 질문만 묻고, 이미 진행한 것은 까닭을 말하고 잠근다', () => {
  const s = source({ drawPrograms: [program()], modules: [mod({})], quizSets: [{ id: 'a', title: 'OX', moduleIds: ['z1', 'z2'] }], quizzes: [quiz('z1', { answered: 1 }), quiz('z2')] });
  const draw = { key: 'draw:p1', kind: 'draw' };
  const before = make.draftOf(draw, s, () => 'id');
  assert.deepEqual(before.gifts.map((gift) => gift.prize), ['이어폰', '커피'], '1등 is shown first');
  assert.deepEqual(make.editLines(draw, before).map((line) => line.label), ['이름', '누구 중에서', '상품', '업체별로 뽑기', '한 사람이 두 번 당첨', '당첨자 공개']);
  const wide = make.editLines(draw, before, { groups: ['일반', 'VIP'], companies: ['가', '나'] });
  assert.deepEqual(wide.filter((line) => line.step === 'groups' || line.step === 'firms').map((line) => [line.label, line.value]), [['뽑을 그룹', '모든 그룹'], ['뽑을 업체', '모든 업체']]);
  assert.equal(make.editLines(draw, { ...before, firms: ['가', '나', '다', '라', '마'] })[2].value, '가, 나, 다 외 2곳', 'a limit set earlier is shown even when there is nothing left to choose');
  assert.deepEqual(make.editCalls(draw, 'groups', { ...before, groups: ['VIP'] }, before, s, { people: 1, missing: [] }), [{ command: 'draw.program.save', payload: { id: 'p1', eligibleGroups: ['VIP'] } }]);
  assert.deepEqual(make.editCalls(draw, 'firms', { ...before, firms: [] }, before, s, { people: 1, missing: [] })[0].payload, { id: 'p1', eligibleCompanies: [] });
  assert.deepEqual(make.editCalls(draw, 'name', { ...before, name: '새 이름' }, before, s, { people: 1, missing: [] }), [{ command: 'draw.program.save', payload: { id: 'p1', name: '새 이름' } }]);
  assert.deepEqual(make.editCalls(draw, 'pool', { ...before, pool: 'enter' }, before, s, { people: 1, missing: [] }).map((call) => call.command), ['module.save', 'draw.program.save'], 'the stage takes entries before the draw asks for them');
  assert.equal(make.editLock(draw, s).why, '');
  assert.equal(make.editLock(draw, source({ drawPrograms: [program({ picks: [{ index: 0, name: '강', tier: '2등 커피', cancelled: false }] })] })).why, '이미 당첨자를 뽑아서 바꿀 수 없습니다.');
  const set = { key: 'quizSet:a', kind: 'quiz' };
  const old = make.draftOf(set, s, () => 'id');
  const [edit] = make.editCalls(set, 'name', { ...old, name: 'OX 퀴즈' }, old, s, { people: 1, missing: [] });
  assert.equal(edit.command, 'quiz.edit.save');
  assert.deepEqual(edit.payload.expected, { title: 'OX', modules: [{ id: 'z1', contentVersion: 2 }, { id: 'z2', contentVersion: 2 }] }, "another operator's edit is not overwritten");
  assert.deepEqual(edit.payload.questions, [{ id: 'z1', keep: true }, { id: 'z2', keep: true }]);
  assert.equal(make.editLines(set, old)[1].disabled, true, 'an answered question is kept as it is');
  // 룰렛: 고친 답 하나만, 그 룰렛에만 보낸다. 돌린 사람이 있어도 이름은 바꾼다.
  const two = source({ roulettes: [wheel(), wheel({ id: 'a', version: 2, name: '점심 룰렛', status: 'OPEN', spins: 1, prizes: [{ id: 'p', label: '쿠폰', quantity: 5, weight: null, noReward: false, won: 1 }] })] });
  const lunch = { key: 'roulette:a', kind: 'roulette' };
  const was = make.draftOf(lunch, two, () => 'id');
  assert.deepEqual(make.editLines(lunch, was).map((line) => [line.label, line.value]).slice(0, 1), [['이름', '점심 룰렛']]);
  assert.deepEqual(make.editLock(lunch, two), { why: '이미 돌린 사람이 있어서 이름, 개수, 시간만 바꿀 수 있습니다.', open: ['name', 'prizes', 'time'] });
  assert.deepEqual(make.editCalls(lunch, 'name', { ...was, name: ' 오후 룰렛 ' }, was, two, { people: 1, missing: [] }), [{ command: 'roulette.config.save-reviewed', payload: { id: 'a', expectedVersion: 2, name: '오후 룰렛' } }]);
  assert.equal(make.editCalls(lunch, 'prizes', was, was, two, { people: 1, missing: [] })[0].payload.id, 'a');
  assert.equal(make.draftOf({ key: 'roulette', kind: 'roulette' }, two, () => 'id').name, '룰렛', 'the first one had no name');
  // 꽝이 가운데 있던 예전 룰렛: 개수만 고쳐도 자리가 바뀌면 서버가 거절한다(이미 돌린 사람의 등수가 달라진다).
  const slot = (id, quantity, noReward = false) => ({ id, label: id, quantity, weight: null, noReward, won: 0 });
  const orderOf = (prizes, change = (draft) => draft) => {
    const spun = source({ roulettes: [wheel({ id: 'a', name: '예전 룰렛', status: 'OPEN', spins: 2, prizes })] });
    const draft = make.draftOf(lunch, spun, () => 'new');
    return make.editCalls(lunch, 'prizes', change(draft), draft, spun, { people: 9, missing: [] })[0].payload.prizes.map((prize) => `${prize.id}${prize.quantity ?? ''}`);
  };
  const more = (draft) => ({ ...draft, prizes: draft.prizes.map((prize, index) => (index ? prize : { ...prize, count: '7' })) });
  assert.deepEqual(orderOf([slot('커피', 5), slot('꽝', null, true), slot('우산', 2)], more), ['커피7', '꽝', '우산2']);
  assert.deepEqual(orderOf([slot('꽝', null, true), slot('커피', 5)], more), ['꽝', '커피7']);
  const added = (draft) => ({ ...draft, prizes: [...draft.prizes, { id: '새것', label: '새것', count: '1', endless: false, weight: null, empty: false }] });
  assert.deepEqual(orderOf([slot('커피', 5), slot('꽝', null, true)], added), ['커피5', '새것1', '꽝'], '맨 끝에 있던 꽝은 끝에 남는다');
});

test('결과 보기와 TV 이름·상태의 말', () => {
  const s = source({ modules: [mod({ status: 'CLOSED', published: true, received: 3 })], responses: [{ moduleId: 'm1', answer: '밥', ratings: {} }, { moduleId: 'm1', answer: '밥', ratings: {} }, { moduleId: 'm1', answer: '면', ratings: {} }] });
  assert.deepEqual(resultRows({ key: 'poll:m1', kind: 'poll' }, s, []).map((row) => [row.title, row.bar]), [['밥', 1], ['면', 0.5]], 'the longest bar is the leader');
  const state = (presence, revokedAt = null) => screen.tvState({ presence: { state: presence }, revokedAt });
  assert.deepEqual([state('connected'), state('lost'), state('waiting'), state('connected', '2026-12-28')], ['on', 'lost', 'never', 'cut']);
  assert.equal(screen.placeWords(['무대 TV', '참가자 휴대폰']), '무대 TV와 참가자 휴대폰');
  assert.equal(screen.placeWords(['가', '나', '다']), '3곳');
  assert.equal(screen.freeName('강의실 TV', ['강의실 TV']), '강의실 TV 2');
  assert.equal(screen.displayTitle({ type: 'notice', noticeId: 'n1' }, { notices: [{ id: 'n1', title: '점심 안내' }] }), '점심 안내');
});

test('다른 사람이 먼저 바꿔 거절되면 어느 명령이든 같은 말을 한다. 창이 다시 읽으므로 한 번 더 누르면 된다', () => {
  const again = '그사이 다른 곳에서 바뀌었습니다. 한 번 더 눌러 주세요.';
  assert.equal(model.friendlyError(409, 'SCREENS_CHANGED', '스크린 목록이 그사이 바뀌었습니다.'), again);
  for (const words of ['다른 운영자가 내용을 변경했습니다. 최신 내용을 불러온 뒤 다시 검토하세요', '신청 항목이 변경되었습니다. 최신 항목을 확인한 뒤 다시 저장하세요', '보고서가 변경됐습니다. 최신 내용을 확인하세요']) assert.equal(model.friendlyError(409, '', words), again);
  // 까닭이 따로 있는 거절과 이미 쉬운 말로 적힌 것은 그대로 보인다.
  for (const words of ['투표가 시작되어 팀을 변경할 수 없습니다', '그사이 질문이 바뀌었습니다. 바뀐 내용을 보고 다시 눌러 주세요']) assert.equal(model.friendlyError(409, '', words), words);
  assert.equal(model.friendlyError(400, '', '제목을 적어 주세요'), '제목을 적어 주세요');
});

test('화면 코드: 창 하나에 질문 하나, 카드에는 주된 버튼 하나와 ⋯', () => {
  const flow = read('live-board/EventFlow.tsx');
  const page = read('live-board/LiveBoardWorkspace.tsx');
  const run = read('live-board/RunStep.tsx');
  assert.match(flow, /onMade=\{\(\{ key: made, title, progress \}\) => \{ changed\(\); go\(\{ at: "where", key: made, fresh: \{ title, progress \} \}\); \}\}/, 'making something leads straight to where to show it');
  assert.match(flow, /if \(!result\.ok\) \{ setError\(result\.message\);[^\n]*return; \}\s+go\(\{ at: "run", key: card\.key \}\);/, 'and showing it leads to running it');
  assert.match(page, /<RowMenu name=\{card\.title\}/);
  assert.match(page, /searchParams\.get\("item"\)/);
  assert.match(run, /useAdvanceKeys\(/, '돌리기 and 멈추기 also answer the space bar and a clicker');
  const edit = read('live-board/EditSteps.tsx');
  assert.match(edit, /question=\{chosen\.length === 1 \? `\$\{quotedObject\(chosen\[0\]\.text\)\} 지울까요\?` : `문제 \$\{chosen\.length\}개를 지울까요\?`\}/, 'questions are erased only after a yes (QZ-02 선택 삭제)');
  assert.match(run, /expectedSpin/, 'a stop draws only while that very spin still turns');
  for (const gone of ['HDMI', '발표 화면', '「설정」']) for (const file of ['LiveBoardWorkspace', 'EventFlow', 'RunStep', 'MakeSteps', 'EditSteps']) assert.equal(read(`live-board/${file}.tsx`).includes(gone), false, `${file}: ${gone}`);
  for (const file of ['LaunchDialog.tsx', 'EventEditor.tsx', 'ScreenConnection.tsx', 'ScreenPreview.tsx']) assert.equal(fs.existsSync(path.join(events, 'live-board', file)), false, `${file} is replaced`);
});

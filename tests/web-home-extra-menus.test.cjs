'use strict';

// 2026-12-23 (소유자 그림): the home is the four tiles 모바일 티켓 · 행사 안내 · 공지사항 · 프로그램 and nothing repeated under them. 행사 안내 holds the
// date, place and timetable; 프로그램 holds the events this event runs.
// The rules read only what the operator already controls (event.features, the published modules, homeMenus.hidden/order).

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const { renderComponent } = require('./helpers/render-web-component.cjs');

const ROOT = path.join(__dirname, '..');
const WEB = path.join(ROOT, 'apps/web');
const webRequire = createRequire(path.join(WEB, 'package.json'));
const ts = webRequire('typescript');
const read = (file) => fs.readFileSync(path.join(WEB, file), 'utf8');
const server = require('../server/attendee-home-menus.js');

function load(file, mocks = {}) {
  const out = ts.transpileModule(read(file), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(out, { module, exports: module.exports, require: (name) => mocks[name] ?? webRequire(name) }, { filename: file });
  return module.exports;
}
const menus = load('lib/attendee-home-menus.ts');
const wheels = load('lib/attendee-wheels.ts');
const extras = load('lib/attendee-home-extras.ts', { './attendee-home-menus': menus, './attendee-wheels': wheels });
const plain = (value) => JSON.parse(JSON.stringify(value));

const HOME_STYLE = { heroTitle: '', heroSubtitle: '', heroLayout: 'centered', textAlign: 'center', textTone: 'light', overlay: 'none', titleScale: 'normal', imageFocus: 'center' };
const renderHome = (props) => renderComponent('../event/[slug]/home/AttendeeHomeLanding', { eventName: '검증 행사', hasTicket: true, keyvisual: null, defaultHomeBanner: 'neutral', slug: 'demo', onOpen() {}, ...props, homeStyle: { ...HOME_STYLE, ...props.homeStyle } });
const MODULES = [
  { id: 'p', type: 'poll', title: '투표 하나', status: 'OPEN' },
  { id: 'q', type: 'quiz', title: '퀴즈 하나', status: 'OPEN' },
  { id: 'a', type: 'qa', title: '질문 하나', status: 'OPEN' },
  { id: 's', type: 'survey', title: '만족도 하나', status: 'OPEN' },
  { id: 'f', type: 'photo', title: '사진 하나', status: 'OPEN' },
  { id: 'b', type: 'board', title: '게시판 하나', status: 'OPEN' },
];
const running = (input = {}) => plain(extras.eventRows({ slug: 'demo', ...input }));
const names = (input) => running(input).map((row) => row.title);

test('the home shows the four tiles and none of the lists that moved: no event rows, no 오시는 길, no 공지사항 card', () => {
  for (const hasTicket of [true, false]) {
    const document = renderHome({ hasTicket, hasPrograms: true, venue: '컨벤션홀', notices: [{ id: 'n', title: '이용 안내', body: '본문' }],
      homeMenus: { order: [], hidden: [], programs: [], blocks: { order: ['banner', 'info', 'program', 'venue', 'notice'], hidden: ['info'], custom: [{ id: 'c1', title: '주차 안내', body: '지하 2층' }] } } });
    assert.equal(document.querySelectorAll('nav[aria-label="참가 메뉴"] [data-home-tile]').length, 4);
    assert.equal(document.querySelector('nav[aria-label="추가 메뉴"]'), null, 'no event rows');
    assert.equal(document.querySelectorAll('[data-home-block]').length, 1, 'a page saved with the old blocks draws only the operator\'s own text');
    assert.equal(document.querySelector('[data-home-tabs]'), null, 'the tiles are the menu: no tab bar on the home');
    assert.doesNotMatch(document.body.textContent, /준비 중|티켓 필요/u);
  }
  assert.deepEqual(plain(menus.HOME_BLOCK_FIXED), ['banner', 'info']);
  assert.deepEqual(plain(menus.normalizeHomeBlocks({ hidden: ['info', 'banner'] }).hidden), ['banner'], 'the four tiles cannot be hidden');
});

test('the 프로그램 screen lists the events by their own title, each to its existing screen', () => {
  const rows = running({ programs: MODULES, roulettes: [{ id: '', name: '', state: 'open' }], teamVote: 'open', boothCount: 2 });
  // The lucky number waits until a draw of the event is open; the others are open and come first.
  assert.deepEqual(rows.map((row) => row.title), ['룰렛 이벤트', '투표 하나', '투표/설문', '퀴즈 하나', '질문 하나', '만족도 하나', '스탬프 투어', '사진 하나', '게시판 하나', '럭키드로우']);
  const href = (title) => rows.find((row) => row.title === title).href;
  // 2026-12-25: each says it was opened from this screen, so its arrow leads back here.
  assert.equal(href('투표 하나'), '/event/demo/engage?program=p&from=program');
  assert.equal(href('퀴즈 하나'), '/event/demo/engage?program=q&from=program', 'a question made outside any quiz is its own event');
  assert.equal(href('럭키드로우'), '/event/demo/home?view=lucky&from=program');
  assert.equal(href('룰렛 이벤트'), '/event/demo/home?view=roulette&from=program');
  assert.equal(href('스탬프 투어'), '/event/demo/home?view=stamp&from=program');
});

test('under each event stands what can be done there now, and nothing else (owner 2026-12-29)', () => {
  const lines = (input) => Object.fromEntries(running(input).map((row) => [row.title, row.meta]));
  assert.deepEqual(lines({ programs: MODULES, roulettes: [{ id: '', name: '', state: 'open' }], teamVote: 'open', boothCount: 2, photoCount: 12 }), {
    '룰렛 이벤트': '지금 돌릴 수 있습니다', '투표 하나': '지금 투표할 수 있습니다', '투표/설문': '지금 투표할 수 있습니다', '퀴즈 하나': '지금 풀 수 있습니다',
    '질문 하나': '지금 질문할 수 있습니다', '만족도 하나': '지금 답할 수 있습니다', '스탬프 투어': '부스를 돌며 도장 받기', '사진 하나': '사진 12장', '게시판 하나': '지금 글을 남길 수 있습니다',
    '럭키드로우': '준비 중',
  });
  const photo = (status, photoCount) => lines({ unavailable: ['lucky'], programs: [{ id: 'f', type: 'photo', title: '사진', status }], photoCount })['사진'];
  assert.deepEqual([photo('OPEN', 0), photo('CLOSED', 3), photo('CLOSED', 0), photo('DRAFT', 0)], ['아직 사진이 없습니다', '사진 3장', '종료', '준비 중'], 'the pictures can still be looked at after the sending ends');
  assert.equal(lines({ unavailable: ['lucky'], programs: [{ id: 'x', type: 'poll', title: '끝난 투표', status: 'CLOSED' }] })['끝난 투표'], '종료');
  const counted = plain(extras.publicEventRows('demo', ['photo'], { modules: [{ id: 'f', type: 'photo', title: '사진', status: 'OPEN' }], photos: [{ status: 'APPROVED' }, { status: 'PENDING' }, null] }));
  assert.equal(counted.find((row) => row.key === 'f').meta, '사진 1장', 'a photo still waiting for the operator is not counted');
  const page = read('app/event/[slug]/program/page.tsx'), list = read('app/event/[slug]/program/ProgramRows.tsx');
  assert.match(page, /events\.length \? <ProgramRows slug=\{slug\} events=\{events\} \/>/u);
  assert.match(list, /<AttendeeListRow key=\{event\.key\} large icon=\{event\.icon\} title=\{event\.title\} meta=\{mine \|\| event\.meta\} href=\{event\.href\} active=\{event\.state === "open" && !mine\} \/>/u);
  assert.doesNotMatch(page + list, /EventBanner|<h2\b|trailing=/u, 'the top is ← 프로그램 alone and the state stands under the name');
});

test('a person who has already turned the wheel, voted or answered is told so on that line, and only they are (owner 2026-12-29)', () => {
  const prizes = [{ id: 'a', tier: 1, label: '쿠폰' }], features = ['draw', 'poll', 'quiz', 'qa', 'survey', 'photo', 'board'];
  const shared = { rouletteView: { status: 'OPEN', open: true, prizes }, voteConfig: { status: 'OPEN' }, teams: [{ id: 't' }], modules: MODULES };
  const wheel = (result) => [{ id: 'w1', name: '점심 룰렛', status: 'OPEN', open: true, prizes, result }];
  const said = (workspace) => {
    const done = plain(extras.doneRowKeys(workspace));
    return Object.fromEntries(plain(extras.publicEventRows('demo', features, workspace)).flatMap((row) => (done.includes(row.key) && extras.doneWord(row) ? [[row.title, extras.doneWord(row)]] : [])));
  };
  assert.deepEqual(said({ ...shared, roulettes: wheel({ tier: 1, label: '쿠폰', at: 't' }), voteSubmitted: true, responses: [{ moduleId: 'p' }, { moduleId: 'q' }, { moduleId: 's' }, { moduleId: 'a' }, null, {}] }),
    { '점심 룰렛': '돌렸습니다', '투표 하나': '투표했습니다', '투표/설문': '투표했습니다', '퀴즈 하나': '풀었습니다', '만족도 하나': '답했습니다' }, 'a question can be asked again, and the wheel not turned yet still can be');
  assert.deepEqual(said({ ...shared, roulettes: wheel(null), voteSubmitted: false, responses: [] }), {});
  assert.deepEqual(said({ ...shared, roulette: { tier: 1, label: '쿠폰', at: 't' } }), { '룰렛 이벤트': '돌렸습니다' }, 'the first wheel, which may have no name');
  assert.deepEqual(plain(extras.doneRowKeys({ responses: 'broken' })), []);
  assert.deepEqual([extras.doneWord({ icon: 'wheel', state: 'ended' }), extras.doneWord({ icon: 'wheel', state: 'waiting' })], ['', ''], 'an ended event says 종료 to everyone');
  for (const icon of ['qa', 'photo', 'board', 'check', 'gift', 'draw']) assert.equal(extras.doneWord({ icon, state: 'open' }), '', `${icon} can be done again`);
  const list = read('app/event/[slug]/program/ProgramRows.tsx');
  assert.match(list, /events\.some\(\(event\) => doneWord\(event\)\) \? tabTicket\(slug\) : "";\s*if \(!ticket\) return;/u, 'without a ticket, or with nothing that could change, nothing is read');
  assert.doesNotMatch(list, /setInterval|setTimeout/u, 'read once, not watched');
});

test('open events come first, then the waiting and the ended; nothing hidden or switched off is listed; the operator order wins', () => {
  assert.deepEqual(names(), ['럭키드로우'], 'an event with no program lists only the lucky number an attendee can always take');
  assert.deepEqual(names({ unavailable: ['lucky'] }), []);
  assert.deepEqual(names({ unavailable: ['lucky'], programs: [{ id: 'a', type: 'qa', title: '대기', status: 'READY' }, { id: 'b', type: 'quiz', title: '끝', status: 'CLOSED' }, { id: 'c', type: 'board', title: '열림', status: 'OPEN' }] }), ['열림', '대기', '끝']);
  assert.deepEqual(running({ unavailable: ['lucky'], liveQuiz: { title: '나무 이름 맞히기', setId: 's' }, programs: [{ id: 'b', type: 'quiz', title: '끝', status: 'CLOSED' }] }).map((row) => [row.title, row.state]), [['나무 이름 맞히기', 'open'], ['끝', 'ended']]);
  assert.deepEqual(names({ programs: MODULES, unavailable: ['lucky', 'vote'], homeMenus: { order: ['board', 'quiz'], hidden: ['qa', 'survey'], programs: [] } }), ['게시판 하나', '퀴즈 하나', '사진 하나']);
  assert.deepEqual(names({ programs: [{ id: 'd', type: 'draw', title: '경품 추첨', status: 'OPEN' }] }), ['경품 추첨', '럭키드로우']);
  assert.deepEqual(names({ unavailable: ['lucky'], liveQuiz: { title: '퀴즈' } }), ['퀴즈'], 'a quiz running on the big screen is an event too');
  // The home's 「N개 진행 중」 and the screen read the public projection through one function.
  const open = (workspace, features = ['draw', 'poll', 'quiz', 'stamp']) => plain(extras.publicEventRows('demo', features, workspace)).filter((row) => row.state === 'open').map((row) => row.key);
  // 2026-12-25: an event with nothing made has nothing running; the home no longer says 「1개 진행 중」 for it.
  assert.deepEqual(open({}), []);
  assert.deepEqual(open({ modules: [{ id: 'd', type: 'draw', title: '경품 추첨', status: 'OPEN' }] }), ['d', 'lucky'], 'the lucky number is open with a draw');
  assert.deepEqual(open({ rouletteView: { open: true }, voteConfig: { status: 'OPEN' }, teams: [{ id: 't' }], booths: [{}], modules: [{ id: 'q', type: 'quiz', title: '퀴즈', status: 'OPEN' }, { title: '이름만' }] }), ['roulette', 'vote', 'q', 'stamp']);
  assert.deepEqual(open({ rouletteView: { open: false }, voteConfig: { status: 'OPEN' }, teams: [], modules: null }, 'broken'), []);
  assert.match(read('app/event/[slug]/program/page.tsx'), /publicEventRows\(slug, data\.event\?\.features, workspace\)/u);
  assert.match(read('app/event/[slug]/home/HomeShell.tsx'), /publicEventRows\(slug, event\.features, [^\n]*\.filter\(\(row\) => row\.state === "open"\)\.length;/u);
});

test('a roulette keeps its line after it ends, and one that was never opened is not there (owner 2026-12-29)', () => {
  const prizes = [{ id: 'a', tier: 1, label: '쿠폰' }];
  const rows = (workspace) => plain(extras.publicEventRows('demo', ['draw', 'poll'], workspace)).filter((row) => ['roulette', 'vote'].includes(row.key)).map((row) => [row.key, row.state]);
  const wheel = (view) => rows({ rouletteView: { open: false, ended: false, prizes, ...view } });
  assert.deepEqual(wheel({ status: 'DRAFT' }), []);
  assert.deepEqual(wheel({ status: 'CLOSED' }), [], 'closed before anybody spun: the console still calls it ready');
  assert.deepEqual(wheel({ status: 'OPEN', open: true }), [['roulette', 'open']]);
  assert.deepEqual(wheel({ status: 'OPEN' }), [['roulette', 'waiting']], 'its time has not come yet');
  assert.deepEqual(wheel({ status: 'CLOSED', ended: true }), [['roulette', 'ended']], 'the person who won still finds the result');
  // Several roulettes (owner 2026-12-29): a line each under its own name, each opening its own page.
  const many = (first, ...more) => plain(extras.publicEventRows('demo', ['draw'], { rouletteView: { prizes, ...first }, roulettes: more.map((view, index) => ({ id: `w${index + 1}`, prizes, ...view })) }))
    .filter((row) => row.key.startsWith('roulette')).map((row) => [row.key, row.title, row.state, row.href.replace('/event/demo/home', '')]);
  assert.deepEqual(many({ status: 'CLOSED', ended: true }, { name: '점심 룰렛', status: 'OPEN', open: true }, { name: '저녁 룰렛', status: 'OPEN' }), [
    ['roulette:w1', '점심 룰렛', 'open', '?view=roulette&wheel=w1&from=program'], ['roulette:w2', '저녁 룰렛', 'waiting', '?view=roulette&wheel=w2&from=program'], ['roulette', '룰렛 이벤트', 'ended', '?view=roulette&wheel=&from=program'],
  ], 'the first one is named in its address too, or the page would open the one that can be spun');
  assert.deepEqual(many({ status: 'DRAFT' }, { name: '점심 룰렛', status: 'OPEN', open: true }).map((row) => row[0]), ['roulette:w1']);
  const list = plain(wheels.attendeeWheels({ rouletteView: { status: 'OPEN', open: false, ended: true, prizes }, roulette: { tier: 1, label: '쿠폰', at: 't' }, roulettes: [{ id: 'w1', name: '점심', status: 'OPEN', open: true, prizes, result: null }, { name: 'id 없음' }, null] }));
  assert.deepEqual(list.map((wheel) => [wheel.id, wheel.name, wheel.result?.label ?? null]), [['', '', '쿠폰'], ['w1', '점심', null]]);
  const shown = (id) => wheels.wheelToShow(list, id)?.id ?? null;
  assert.deepEqual([shown(null), shown(''), shown('w1'), shown('지운 룰렛')], ['w1', '', 'w1', null], 'an address without a roulette opens the one that can be spun; one that is gone is not replaced by another');
  const vote = (voteConfig) => rows({ voteConfig, teams: [{ id: 't' }] });
  assert.deepEqual([vote({ status: 'OPEN' }), vote({ status: 'CLOSED', resultsPublished: true }), vote({ status: 'CLOSED' })], [[['vote', 'open']], [['vote', 'ended']], []]);
});

test('a quiz is one line under its own name from its first question to its end, however many questions it has', () => {
  const set = { id: 's1', title: '나무 이름 맞히기' };
  const question = (id, status, quizSet = set) => ({ id, type: 'quiz', title: `문제 ${id}`, status, ...(quizSet ? { quizSet } : {}) });
  const rows = (input) => running({ unavailable: ['lucky'], ...input }).map((row) => [row.title, row.meta, row.state, row.href.replace('/event/demo', '')]);
  const list = '/engage?type=quiz&from=program';
  const live = { title: set.title, setId: 's1' };
  assert.deepEqual(rows({ liveQuiz: live }), [[set.title, '지금 푸는 중', 'open', list]], 'before the first question');
  assert.deepEqual(rows({ liveQuiz: live, programs: [question('1', 'OPEN')] }), [[set.title, '지금 푸는 중', 'open', list]], 'the question does not take the line over');
  assert.deepEqual(rows({ liveQuiz: live, programs: [question('1', 'CLOSED'), question('2', 'OPEN')] }), [[set.title, '지금 푸는 중', 'open', list]]);
  assert.deepEqual(rows({ programs: [question('1', 'CLOSED'), question('2', 'CLOSED'), question('3', 'CLOSED')] }), [[set.title, '종료', 'ended', list]], 'one ended line, not three');
  const other = { id: 's2', title: '마무리 퀴즈' };
  assert.deepEqual(rows({ liveQuiz: { title: other.title, setId: 's2' }, programs: [question('1', 'CLOSED'), question('9', 'OPEN', other)] }), [[other.title, '지금 푸는 중', 'open', list], [set.title, '종료', 'ended', list]], 'two quizzes are two lines');
  // Questions outside any quiz: several are one line under the operator's quiz menu name; the public read carries it all.
  assert.deepEqual(rows({ quizName: '돌발 퀴즈', programs: [question('1', 'CLOSED', null), question('2', 'OPEN', null)] }), [['돌발 퀴즈', '지금 풀 수 있습니다', 'open', list]]);
  const read2 = plain(extras.publicEventRows('demo', ['quiz'], { quizConfig: { menuTitle: '돌발 퀴즈' }, quizLive: { active: true, phase: 'QUESTION', setId: 's1', setTitle: set.title }, modules: [question('1', 'CLOSED'), question('2', 'OPEN'), question('3', 'CLOSED', null)] }));
  assert.deepEqual(read2.map((row) => [row.title, row.state]), [[set.title, 'open'], ['문제 3', 'ended']]);
});

test('the console names the event list by the screen it is on and notes a kind that attendees do not see yet', () => {
  assert.deepEqual(plain(menus.HOME_CONFIGURABLE_KEYS), server.HOME_MENU_ORDER);
  const theme = read('app/console/events/[id]/page/ThemeWorkspace.tsx');
  assert.match(theme, /\{ label: "프로그램 화면의 이벤트 \(표시·순서\)", keys: \["lucky", "roulette", "vote", "quiz", "qa", "survey", "stamp", "photo", "board"\] \}/u);
  assert.match(theme, /const MENU_LABELS = HOME_MENU_LABELS;/u);
  assert.doesNotMatch(theme, /moduleOptions|moveHomeProgram|개별 프로그램|추가 메뉴/u);
  assert.match(read('app/console/events/[id]/settings/SetupPhone.tsx'), /unavailable: \[\.\.\.featureUnavailableMenus\(features\)/u, 'the phone beside 행사 설정 leaves the same kinds out');
  assert.deepEqual(plain(extras.homeRowState({ rouletteConfig: { status: 'CLOSED', prizes: [{}] }, booths: [{}], venue: { name: ' ', map: null } })), { roulette: { status: 'CLOSED', hasPrizes: true }, boothCount: 1, venueFilled: false });
  const ready = { status: 'DRAFT', prizes: [{}] };
  assert.equal(extras.homeRowState({ rouletteConfig: ready, roulettes: [ready, { status: 'OPEN', prizes: [{}] }] }).roulette.status, 'OPEN', 'one open roulette is enough for the row to show');
  assert.deepEqual(plain(extras.emptyExtraMenus([], MODULES, true, { roulette: null, boothCount: 0, venueFilled: false })).slice(0, 2), ['roulette', 'stamp']);
});

test('행사 안내 opens the date·place·timetable page and 프로그램 the event list, with how many are open now', () => {
  const document = renderHome({ running: 2 });
  const guide = document.querySelector('[data-home-tile="guide"]');
  assert.deepEqual([guide.tagName, guide.getAttribute('href')], ['A', '/event/demo']);
  assert.match(guide.textContent, /행사 안내.*일정 · 장소/u);
  const program = document.querySelector('[data-home-tile="program"]');
  assert.deepEqual([program.tagName, program.getAttribute('href')], ['A', '/event/demo/program']);
  assert.match(program.textContent, /2개 진행 중/u);
  assert.match(renderHome({}).querySelector('[data-home-tile="program"]').textContent, /라이브 이벤트/u, 'nothing open: the tile says what the screen holds');
  const over = renderHome({ running: 2, clock: { date: '2026-12-24', time: '10:00' }, event: { date: '2026-12-23', start: '09:00', end: '18:00' } });
  assert.doesNotMatch(over.querySelector('[data-home-tile="program"]').textContent, /진행 중/u, 'an event that is over runs nothing');
  assert.match(read('app/event/[slug]/home/HomeShell.tsx'), /const activeMenu = activeTab === "application" \? \{ label: "신청 정보" \}/u, 'an old ?view=application link still opens the application view');
});

test('the inner screens share one menu — 홈 · 행사 안내 · 프로그램 · 내 티켓 — and the bottom button sits above it', () => {
  const tabs = read('app/event/[slug]/EventBottomTabs.tsx');
  assert.deepEqual([...tabs.matchAll(/^ {4}\["\w+", "([^"]+)"/gmu)].map((match) => match[1]), ['홈', '행사 안내', '프로그램', '내 티켓']);
  assert.match(tabs, /if \(rest === "\/home" && !params\?\.get\("view"\)\) return null;/u, 'the home itself has none');
  assert.match(tabs, /gameView \|\| rest === "\/program" \|\| rest === "\/engage" \? "program"/u, 'an opened event stays under 프로그램, a game too');
  assert.match(tabs, /const gameView = \(PLAY_KEYS as readonly string\[\]\)\.includes\(view\);/u);
  assert.match(read('app/event/[slug]/ui/BottomAction.module.css'), /:global\(body:has\(\[data-home-tabs\]\)\) \.bar \{\s*bottom: calc\(57px/u);
  assert.match(read('app/event/[slug]/program/page.tsx'), /<AttendeeTopBar title="프로그램" href=\{`\/event\/\$\{encodeURIComponent\(slug\)\}\/home`\} backLabel="참가자 홈으로 돌아가기" \/>/u);
});

test('the engage screen opens the section the home asked for and every other entry (the hub, a program link) is unchanged', () => {
  const engage = read('app/event/[slug]/engage/EngageClient.tsx');
  assert.match(engage, /const known = \["poll", "quiz", "survey", "qa", "photo", "board"\]\.includes\(type\);\s*if \(known\) setActiveType\(type\);/u);
  assert.match(engage, /typeOrder\.includes\(activeType\) \? activeType : requestedType/u, 'a kind with no published program falls back to the first tab');
  assert.match(engage, /url\.searchParams\.has\("type"\)\) \{ url\.searchParams\.set\("type", type\); window\.history\.replaceState/u, 'switching tabs keeps ?type= in step');
  assert.match(engage, /const backHref = fromPlay \? hubHref : fromProgram \? programHref : `\/event\/\$\{encodeURIComponent\(slug\)\}\/home`;/u, 'its arrow goes back to the screen that opened it, and from a bare address to the home');
  const shell = read('app/event/[slug]/home/HomeShell.tsx');
  assert.match(shell, /<PlayHub/u, 'the hub stays a home tab');
  assert.match(shell, /engage\?program=\$\{encodeURIComponent\(program\.id\)\}&from=play/u);
});

test('one name per feature: the extra row, the 참여하기 row, the console and the screen header all read the same table', () => {
  const labels = plain(extras.HOME_MENU_LABELS);
  assert.deepEqual(['lucky', 'vote', 'quiz', 'qa', 'survey', 'stamp', 'photo', 'venue', 'board'].map((key) => labels[key]),
    ['럭키드로우', '투표/설문', '퀴즈', 'Q&A', '만족도 평가', '스탬프 투어', '포토 이벤트', '행사장 정보', '행사 게시판'], 'the quiz has choice and written questions: the label names neither');
  const rows = plain(extras.PLAY_ROWS);
  for (const key of ['lucky', 'roulette', 'vote', 'stamp']) assert.equal(rows[key].title, labels[key], `${key}: the hub row is named like the home row`);
  const kinds = plain(extras.PROGRAM_KINDS);
  for (const key of ['quiz', 'qa', 'survey', 'photo', 'board']) assert.equal(kinds[key].label, labels[key]);
  const landing = read('app/event/[slug]/home/AttendeeHomeLanding.tsx');
  for (const key of ['lucky', 'roulette', 'vote', 'stamp']) assert.ok(landing.includes(`label: HOME_MENU_LABELS.${key}`), `${key}: the screen header`);
});

test('an operator order legacy-saved without the new keys reads in the plan\'s order', () => {
  assert.deepEqual(plain(menus.normalizeHomeMenus({ order: ['notice', 'lucky', 'roulette', 'vote', 'stamp'] }).order), server.HOME_MENU_ORDER, 'the stored default reads in p107 order (the server reads it the same)');
  assert.deepEqual(plain(menus.normalizeHomeMenus({ order: ['stamp', 'notice', 'vote'] }).order), server.normalizeHomeMenus({ order: ['stamp', 'notice', 'vote'] }).order, 'web and server place missing keys alike');
});

test('the console says when a checked kind has nothing to open, and a group of one has no reorder buttons', () => {
  const none = plain(extras.emptyExtraMenus([], [{ id: 'q', type: 'quiz' }], false));
  assert.deepEqual(none, ['qa', 'survey', 'photo', 'board', 'vote']);
  assert.deepEqual(plain(extras.emptyExtraMenus(['qa', 'vote'], [], true)), ['quiz', 'survey', 'photo', 'board'], 'a switched-off feature is reported by its own note, not this one');
  const theme = read('app/console/events/[id]/page/ThemeWorkspace.tsx');
  assert.match(theme, /emptyKinds\.includes\(key\) \? <span className=\{styles\.menuNote\}>아직 연 것이 없어 안 보임/u);
  assert.match(theme, /\{ordered\.length > 1 \? <span className=\{styles\.menuMove\}>/u, 'one item has nothing to reorder');
  const operator = read('lib/operator-context.ts');
  assert.match(operator, /JSON\.stringify\(normalizeHomeMenus\(supplied\)\.order\) !== JSON\.stringify\(normalizeHomeMenus\(saved\)\.order\)/u, 'the page receipt compares the normalized order');
});

test('the home has no hub row and no remembered opener, and the ticket tile promises no lookup it cannot do', () => {
  assert.doesNotMatch(read('app/event/[slug]/home/AttendeeHomeLanding.tsx'), /참여 프로그램 모두 보기|playOpener|hubRow|HomeExtraMenus/u);
  assert.match(read('app/event/[slug]/home/HomeTiles.tsx'), /canApply \? "신청하기" : recoveryBlocked \? "신청 확인" : "내 티켓 찾기"/u);
});

test('the engage screen says 준비 중 per kind when the home opened a kind with nothing open', () => {
  const engage = read('app/event/[slug]/engage/EngageClient.tsx');
  assert.match(engage, /quiz: \{ label: HOME_MENU_LABELS\.quiz, none: "아직 열린 퀴즈가 없어요\." \}/u);
  assert.match(engage, /\$\{waitingKind\.label\} 준비 중/u);
  assert.match(engage, /운영자가 열면 여기서 참여할 수 있어요\./u);
  assert.match(read('app/event/[slug]/page.tsx'), /행사장 정보 준비 중/u, 'the guide page says so for a venue with nothing entered');
});

test('the landing has no story circle, the console keeps the saved per-program picks but no longer draws them', () => {
  const landing = read('app/event/[slug]/home/AttendeeHomeLanding.tsx');
  assert.doesNotMatch(landing, /playCircle|HomePlayCircle|remainingLabel/u);
  const theme = read('app/console/events/[id]/page/ThemeWorkspace.tsx');
  assert.doesNotMatch(theme, /개별 프로그램|프로그램 \$\{/u);
  assert.match(theme, /emptyExtraMenus\(state\.unavailableMenus, state\.availablePrograms, state\.rankedVote, state\.rowState\)/u);
  assert.match(read('lib/attendee-home-menus.ts'), /const programs = \[\.\.\.new Set/u, 'the saved value is still normalized and kept');
});

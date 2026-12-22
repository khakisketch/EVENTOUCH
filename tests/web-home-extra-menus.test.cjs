'use strict';

// 2026-12-23 (소유자): the home keeps the four basic tiles and no longer repeats 오시는 길, 공지사항 or a row per switched-on feature
// under them. What the event is running now is listed on the 프로그램 screen (「지금 하는 이벤트」), above 「행사 시간표」.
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
const extras = load('lib/attendee-home-extras.ts', { './attendee-home-menus': menus });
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
const running = (input = {}) => plain(extras.runningEvents({ slug: 'demo', ...input }));
const names = (input) => running(input).map((row) => row.title);

test('the home shows the four tiles and none of the lists that moved: no event rows, no 오시는 길, no 공지사항 card', () => {
  for (const hasTicket of [true, false]) {
    const document = renderHome({ hasTicket, hasPrograms: true, venue: '컨벤션홀', notices: [{ id: 'n', title: '이용 안내', body: '본문' }],
      homeMenus: { order: [], hidden: [], programs: [], blocks: { order: ['banner', 'info', 'program', 'venue', 'notice'], hidden: [], custom: [] } } });
    assert.equal(document.querySelectorAll('nav[aria-label="참가 메뉴"] [data-home-tile]').length, 4);
    assert.equal(document.querySelector('nav[aria-label="추가 메뉴"]'), null, 'no event rows');
    assert.equal(document.querySelector('[data-home-block="venue"], [data-home-block="notice"]'), null, 'a page saved with the two blocks no longer draws them');
    assert.doesNotMatch(document.body.textContent, /준비 중|티켓 필요/u);
  }
  assert.deepEqual(plain(menus.HOME_BLOCK_FIXED), ['banner', 'info', 'program']);
});

test('지금 하는 이벤트 lists what is open now by its own title, each to its existing screen', () => {
  const rows = running({ programs: MODULES, rouletteOpen: true, teamVoteOpen: true, boothCount: 2 });
  assert.deepEqual(rows.map((row) => row.title), ['럭키드로우', '룰렛 이벤트', '투표 하나', '투표/설문', '퀴즈 하나', '질문 하나', '만족도 하나', '스탬프 투어', '사진 하나', '게시판 하나']);
  const href = (title) => rows.find((row) => row.title === title).href;
  assert.equal(href('투표 하나'), '/event/demo/engage?program=p');
  assert.equal(href('럭키드로우'), '/event/demo/home?view=lucky');
  assert.equal(href('룰렛 이벤트'), '/event/demo/home?view=roulette');
  assert.equal(href('스탬프 투어'), '/event/demo/home?view=stamp');
  assert.equal(rows.find((row) => row.title === '투표 하나').meta, '투표/설문', 'the kind is said under the title');
});

test('nothing waiting, ended, hidden or switched off is listed; the operator order wins', () => {
  assert.deepEqual(names(), ['럭키드로우'], 'an event with nothing open lists only the lucky number an attendee can always take');
  assert.deepEqual(names({ unavailable: ['lucky'] }), []);
  assert.deepEqual(names({ unavailable: ['lucky'], programs: [{ id: 'a', type: 'qa', title: '대기', status: 'READY' }, { id: 'b', type: 'quiz', title: '끝', status: 'CLOSED' }] }), []);
  assert.deepEqual(names({ programs: MODULES, unavailable: ['lucky', 'vote'], homeMenus: { order: ['board', 'quiz'], hidden: ['qa', 'survey'], programs: [] } }), ['게시판 하나', '퀴즈 하나', '사진 하나']);
  assert.deepEqual(names({ programs: [{ id: 'd', type: 'draw', title: '경품 추첨', status: 'OPEN' }] }), ['경품 추첨', '럭키드로우']);
  assert.deepEqual(names({ unavailable: ['lucky'], liveQuiz: true }), ['퀴즈(주관식)'], 'a quiz running on the big screen is an event too');
  const page = read('app/event/[slug]/program/page.tsx');
  assert.match(page, /rouletteOpen: workspace\.rouletteView\?\.open === true/u);
  assert.match(page, /teamVoteOpen: workspace\.voteConfig\?\.status === "OPEN"/u);
  assert.match(page, /지금 하는 이벤트[\s\S]*행사 시간표/u, 'the events come first, then the timetable');
});

test('행사 시간표 reads in time order, one group per day', () => {
  const { timetableDays, timetableTime } = load('lib/program-timetable.ts');
  const item = (id, start, end, date = '', title = id) => ({ id, title, date, start, end, place: '' });
  const days = plain(timetableDays([item('늦은', '14:00', '15:00'), item('미정', '', ''), item('이튿날', '09:00', '10:00', '2027-01-17'), item('첫', '09:30', '10:00', '2027-01-16'), item('빈', '08:00', '', '', ' ')], '2027-01-16'));
  assert.deepEqual(days.map((day) => [day.date, day.items.map((entry) => entry.id)]), [['2027-01-16', ['첫', '늦은', '미정']], ['2027-01-17', ['이튿날']]]);
  assert.deepEqual(plain(timetableDays([], '2027-01-16')), []);
  assert.deepEqual([item('a', '09:00', '10:00'), item('b', '09:00', ''), item('c', '', '10:00'), item('d', '', '')].map(timetableTime), ['09:00 – 10:00', '09:00', '10:00까지', '시간 미정']);
});

test('the console names the event list by the screen it is on and notes a kind that attendees do not see yet', () => {
  assert.deepEqual(plain(menus.HOME_CONFIGURABLE_KEYS), server.HOME_MENU_ORDER);
  const theme = read('app/console/events/[id]/page/ThemeWorkspace.tsx');
  assert.match(theme, /\{ label: "프로그램 화면의 이벤트 \(표시·순서\)", keys: \["lucky", "roulette", "vote", "quiz", "qa", "survey", "stamp", "photo", "board"\] \}/u);
  assert.match(theme, /const MENU_LABELS = HOME_MENU_LABELS;/u);
  assert.doesNotMatch(theme, /moduleOptions|moveHomeProgram|개별 프로그램|추가 메뉴/u);
  assert.match(read('app/console/events/[id]/content/ContentWorkspace.tsx'), /unavailableMenus: featureUnavailableMenus\(new Set\(features\)\)/u);
  assert.deepEqual(plain(extras.homeRowState({ rouletteConfig: { status: 'CLOSED', prizes: [{}] }, booths: [{}], venue: { name: ' ', map: null } })), { roulette: { status: 'CLOSED', hasPrizes: true }, boothCount: 1, venueFilled: false });
  assert.deepEqual(plain(extras.emptyExtraMenus([], MODULES, true, { roulette: null, boothCount: 0, venueFilled: false })).slice(0, 2), ['roulette', 'stamp']);
});

test('the 프로그램 tile is the program page, resting when its switch is off; 신청 정보 opens the application view', () => {
  const document = renderHome({});
  const program = document.querySelector('[data-home-tile="program"]');
  assert.equal(program.tagName, 'A');
  assert.equal(program.getAttribute('href'), '/event/demo/program?from=home');
  assert.equal(document.querySelector('[data-home-tile="application"]').tagName, 'BUTTON');
  assert.match(program.textContent, /이벤트 · 시간표/u, 'the tile says what the screen holds');
  const off = renderHome({ programsOpen: false }).querySelector('[data-home-tile="program"]');
  assert.equal(off.tagName, 'DIV', 'switched off the tile is neither a link nor a button');
  assert.equal(off.hasAttribute('href') || off.hasAttribute('role') || off.hasAttribute('tabindex'), false);
  assert.ok(off.hasAttribute('data-rest'), 'dimmed through the data-rest attribute');
  assert.match(off.textContent, /공개 전/u);
  const shell = read('app/event/[slug]/home/HomeShell.tsx');
  assert.match(shell, /const activeMenu = activeTab === "application" \? \{ label: "신청 정보" \}/u, 'the opened application view is titled 신청 정보');
  assert.match(shell, /const programsOpen = publishedPage\?\.showPrograms !== false;/u, 'the tile follows the page builder\'s 프로그램 일정 switch, the one the program page reads');
  assert.match(read('app/event/[slug]/program/page.tsx'), /showPrograms === false\) notFound\(\)/u, 'the page stays absent while the switch is off');
});

test('the program page returns to the home when the home opened it and keeps the guide one quiet link away', () => {
  const page = read('app/event/[slug]/program/page.tsx');
  assert.match(page, /const fromHome = \(await searchParams\)\.from === "home";/u);
  assert.match(page, /const backHref = fromHome \? `\$\{guideHref\}\/home` : guideHref;/u);
  assert.match(page, /\{fromHome \? <p className=\{styles\.guideLink\}><ProductLink variant="ghost" href=\{guideHref\}>행사 안내 보기<\/ProductLink><\/p> : null\}/u);
  // The guide page's own link to the program page keeps working, with its arrow back to the guide.
  assert.match(read('app/event/[slug]/page.tsx'), /이벤트·시간표 보기/u);
});

test('the engage screen opens the section the home asked for and every other entry (the hub, a program link) is unchanged', () => {
  const engage = read('app/event/[slug]/engage/EngageClient.tsx');
  assert.match(engage, /\["poll", "quiz", "survey", "qa", "photo", "board"\]\.includes\(type\)\) setActiveType\(type\)/u);
  assert.match(engage, /typeOrder\.includes\(activeType\) \? activeType : requestedType/u, 'a kind with no published program falls back to the first tab');
  assert.match(engage, /url\.searchParams\.has\("type"\)\) \{ url\.searchParams\.set\("type", type\); window\.history\.replaceState/u, 'switching tabs keeps ?type= in step');
  assert.match(engage, /const backHref = fromPlay \? hubHref : `\/event\/\$\{encodeURIComponent\(slug\)\}\/home`;/u, 'its arrow goes back to the home unless the hub opened it');
  const shell = read('app/event/[slug]/home/HomeShell.tsx');
  assert.match(shell, /<PlayHub/u, 'the hub stays a home tab');
  assert.match(shell, /engage\?program=\$\{encodeURIComponent\(program\.id\)\}&from=play/u);
});

test('one name per feature: the extra row, the 참여하기 row, the console and the screen header all read the same table', () => {
  const labels = plain(extras.HOME_MENU_LABELS);
  assert.deepEqual(['lucky', 'vote', 'quiz', 'qa', 'survey', 'stamp', 'photo', 'venue', 'board'].map((key) => labels[key]),
    ['럭키드로우', '투표/설문', '퀴즈(주관식)', 'Q&A', '만족도 평가', '스탬프 투어', '포토 이벤트', '행사장 정보', '행사 게시판']);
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

test('the home has no hub row and no remembered opener, and the application tile promises no lookup it cannot do', () => {
  assert.doesNotMatch(read('app/event/[slug]/home/AttendeeHomeLanding.tsx'), /참여 프로그램 모두 보기|playOpener|hubRow|HomeExtraMenus/u);
  assert.match(read('app/event/[slug]/home/HomeTiles.tsx'), /canApply \? "신청하기" : recoveryBlocked \? "신청 확인" : "신청 내역 찾기"/u);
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

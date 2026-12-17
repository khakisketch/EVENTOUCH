'use strict';

// 기획안 p107·p112 (소유자 요청 2026-12-16, 2026-12-17): the home keeps four basic tiles and draws one row per feature the operator
// switched on under them, at once (nothing open behind a row says 준비 중), with no 「참여 프로그램 모두 보기」 row. Whether a row shows is read only from the switches that already exist (event.features, the
// published modules, the 장소 switch, homeMenus.hidden/order); where it goes is a screen that already exists. The browser
// side of this (real operator commands, 390 and 1440, reload after a switch) is scripts/web-home-extra-menus-audit.cjs.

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
const LABELS = ['럭키드로우', '룰렛 이벤트', '투표/설문', '퀴즈(주관식)', 'Q&A', '만족도 평가', '스탬프 투어', '포토 이벤트', '행사장 정보', '행사 게시판'];
const rowsOf = (document) => [...document.querySelectorAll('nav[aria-label="추가 메뉴"] a, nav[aria-label="추가 메뉴"] button')].map((node) => {
  const text = node.textContent.replace(/\s+/g, ' ').trim();
  return { text, label: LABELS.find((label) => text.startsWith(label)) ?? text, href: node.getAttribute('href'), disabled: node.hasAttribute('disabled'), tag: node.tagName };
});
const titles = (document) => rowsOf(document).map((row) => row.label);
const ALL = { programs: MODULES, hasPrograms: true, venueInfo: true };

test('the home lists one row per switched-on feature under the four tiles, in the plan\'s names and order', () => {
  const document = renderHome(ALL);
  const rows = rowsOf(document);
  assert.deepEqual(rows.map((row) => row.label), LABELS, 'p107 ⑤~⑭, the roulette right after the lucky draw, and no hub row');
  assert.equal(document.querySelectorAll('nav[aria-label="참가 메뉴"] [data-home-tile]').length, 4, 'the four basic tiles are unchanged');
  const href = (label) => rows.find((row) => row.text.startsWith(label)).href;
  assert.equal(href('투표/설문'), '/event/demo/engage?type=poll', 'a published poll sends 투표/설문 to the engage screen\'s section');
  assert.equal(href('퀴즈(주관식)'), '/event/demo/engage?type=quiz');
  assert.equal(href('Q&A'), '/event/demo/engage?type=qa');
  assert.equal(href('만족도 평가'), '/event/demo/engage?type=survey');
  assert.equal(href('포토 이벤트'), '/event/demo/engage?type=photo');
  assert.equal(href('행사 게시판'), '/event/demo/engage?type=board');
  assert.equal(href('행사장 정보'), '/event/demo?from=home#public-venue', 'the venue row opens the guide page\'s place');
  // The two home tabs are buttons that open the existing tab (no href).
  for (const label of ['럭키드로우', '룰렛 이벤트', '스탬프 투어']) assert.equal(rows.find((row) => row.text.startsWith(label)).tag, 'BUTTON', label);
  assert.equal(rows.some((row) => row.text.startsWith('참여 프로그램 모두 보기')), false, 'the hub row is gone');
  assert.equal(rows.some((row) => row.disabled), false, 'with a ticket nothing is locked');
});

test('a switched-off feature, a hidden key and a missing 장소 switch leave no row; an empty kind still has its row; the operator order wins', () => {
  // The feature switch: the home reads it through `unavailable` (추첨·투표·스탬프 and the module kinds).
  assert.deepEqual(titles(renderHome({ ...ALL, unavailable: ['lucky', 'roulette', 'vote', 'stamp'] })).slice(0, 2), ['퀴즈(주관식)', 'Q&A'], '추첨·투표·스탬프 off removes those rows');
  // Enabling is enough (p107): with nothing published the rows are there and say 준비 중.
  const empty = renderHome({ programs: [], hasPrograms: false, venueInfo: true });
  assert.deepEqual(titles(empty), LABELS, 'no published program: every row of a switched-on feature shows');
  for (const label of ['투표/설문', '퀴즈(주관식)', 'Q&A', '만족도 평가', '포토 이벤트', '행사 게시판']) {
    assert.match(rowsOf(empty).find((row) => row.text.startsWith(label)).text, /준비 중/u, `${label} says 준비 중`);
  }
  assert.equal(rowsOf(empty).find((row) => row.text.startsWith('퀴즈(주관식)')).href, '/event/demo/engage?type=quiz');
  // The venue row needs the 장소 switch (and the feature), not an entered place.
  assert.equal(rowsOf(renderHome({ ...ALL, venueInfo: false })).some((row) => row.text.startsWith('행사장 정보')), false);
  // homeMenus.hidden and order.
  const hidden = renderHome({ ...ALL, homeMenus: { order: [...menus.HOME_CONFIGURABLE_KEYS].reverse(), hidden: ['quiz', 'venue', 'lucky'], programs: [] } });
  const names = titles(hidden);
  assert.deepEqual(names.slice(0, 2), ['행사 게시판', '포토 이벤트'], 'the operator order comes first');
  for (const gone of ['퀴즈(주관식)', '행사장 정보', '럭키드로우']) assert.equal(names.includes(gone), false, `${gone} is hidden`);
  // Nothing on at all: no card, no empty hairline.
  assert.equal(renderHome({ programs: [], hasPrograms: false, unavailable: [...menus.HOME_CONFIGURABLE_KEYS] }).querySelector('[data-home-extras]'), null);
});

test('투표/설문 opens the one vote that exists, the hub when both do, and the 투표 section (준비 중) when neither does', () => {
  const vote = (input) => rowsOf(renderHome({ ...ALL, ...input })).find((row) => row.text.startsWith('투표/설문'));
  const poll = [{ id: 'p', type: 'poll', title: '투표', status: 'OPEN' }];
  assert.equal(vote({ programs: poll, rankedVote: false }).href, '/event/demo/engage?type=poll', 'only a published poll: its section of the engage screen');
  assert.equal(vote({ programs: [], rankedVote: true }).tag, 'BUTTON', 'only the ranked team vote: the home\'s vote tab');
  assert.equal(vote({ programs: poll, rankedVote: true }).tag, 'BUTTON', 'both: one row that opens the 참여하기 list, where both are');
  const neither = vote({ programs: [], rankedVote: false });
  assert.equal(neither.href, '/event/demo/engage?type=poll', 'neither: the row still shows and opens the 투표 section, which says 준비 중');
  assert.match(neither.text, /준비 중/u);
  // The hub does not offer a ranked vote with no teams.
  const hub = extras.playMenuKeys(undefined, [], false);
  assert.deepEqual(plain(hub), ['lucky', 'roulette', 'stamp']);
  assert.deepEqual(plain(extras.playMenuKeys(undefined, [], true)), ['lucky', 'roulette', 'vote', 'stamp']);
  assert.equal(plain(extras.homeExtraEntries({ programs: poll, rankedVote: true }).find((entry) => entry.key === 'vote').target).tab, 'play');
});

test('the roulette is its own row right under 럭키드로우 and opens the roulette tab; several photo events are one row each', () => {
  const entries = plain(extras.homeExtraEntries({ programs: [] }));
  assert.deepEqual(entries.slice(0, 2).map((entry) => entry.label), ['럭키드로우', '룰렛 이벤트']);
  assert.deepEqual(entries[1].target, { kind: 'tab', tab: 'roulette' });
  const photos = [{ id: 'f1', type: 'photo', title: '포토월', status: 'OPEN' }, { id: 'f2', type: 'photo', title: '셀카존', status: 'READY' }];
  const rows = rowsOf(renderHome({ ...ALL, programs: photos }));
  assert.deepEqual(rows.filter((row) => /^(포토월|셀카존|포토 이벤트)/.test(row.text)).map((row) => [row.text.startsWith('포토월') ? '포토월' : '셀카존', row.href]),
    [['포토월', '/event/demo/engage?program=f1'], ['셀카존', '/event/demo/engage?program=f2']], 'p120: one row per photo event, in place of the kind row');
  assert.equal(rowsOf(renderHome({ ...ALL, programs: photos.slice(0, 1) })).some((row) => row.text.startsWith('포토 이벤트')), true, 'one photo event keeps the kind row');
  assert.equal(rowsOf(renderHome({ ...ALL, programs: MODULES, homeMenus: { order: [], hidden: [], programs: ['q'] } })).length, LABELS.length, 'a ticked program is no longer a row of its own');
});

test('rows that take part need the ticket and say so; the venue page does not', () => {
  const rows = rowsOf(renderHome({ ...ALL, hasTicket: false }));
  for (const row of rows.filter((item) => !/^행사장 정보/.test(item.text))) {
    assert.ok(row.disabled && row.tag === 'BUTTON' && /티켓 필요/.test(row.text), `${row.text}: a locked button that names the ticket`);
    assert.equal(row.href, null, 'a locked row is no link');
  }
  assert.equal(rows.find((row) => row.text.startsWith('행사장 정보')).disabled, false, 'the guide page is public');
  // The console preview draws the same rows and goes nowhere.
  const preview = rowsOf(renderHome({ ...ALL, preview: true, onOpen: undefined }));
  assert.equal(preview.length, rowsOf(renderHome(ALL)).length, 'the preview shows the same rows');
  assert.ok(preview.every((row) => row.disabled && row.href === null), 'and none of them is a link');
});

test('the 프로그램 tile is the program page, resting when its switch is off; 신청 정보 opens the application view', () => {
  const document = renderHome({});
  const program = document.querySelector('[data-home-tile="program"]');
  assert.equal(program.tagName, 'A');
  assert.equal(program.getAttribute('href'), '/event/demo/program?from=home');
  assert.equal(document.querySelector('[data-home-tile="application"]').tagName, 'BUTTON');
  assert.match(program.textContent, /상세 프로그램/u, 'without a timetable picture the tile says only the detailed programs');
  assert.match(renderHome({ hasTimetable: true }).querySelector('[data-home-tile="program"]').textContent, /타임테이블 · 상세/u, 'with one it says the timetable too');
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
  assert.match(read('app/event/[slug]/page.tsx'), /타임테이블·전체 프로그램 보기/u);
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

test('extra rows are computed in one library and the console compares the same set', () => {
  const entries = (input) => plain(extras.homeExtraEntries(input)).map((entry) => entry.key);
  assert.deepEqual(entries({ programs: MODULES, venueInfo: true }), ['lucky', 'roulette', 'vote', 'quiz', 'qa', 'survey', 'stamp', 'photo', 'venue', 'board']);
  assert.deepEqual(entries({ venueInfo: true }), ['lucky', 'roulette', 'vote', 'quiz', 'qa', 'survey', 'stamp', 'photo', 'venue', 'board'], 'switched on is enough: nothing published, every row');
  assert.deepEqual(entries({ programs: MODULES, venueInfo: true, unavailable: ['lucky', 'roulette', 'stamp', 'qa', 'venue'] }), ['vote', 'quiz', 'survey', 'photo', 'board']);
  assert.deepEqual(entries({ programs: MODULES, venueInfo: true, homeMenus: { order: ['board', 'lucky'], hidden: ['lucky'], programs: [] } }).slice(0, 2), ['board', 'roulette']);
  // A program's own state is said in one word; ended and not yet open ones still show.
  const meta = (type, status) => plain(extras.homeExtraEntries({ programs: [{ id: 'x', type, title: 'x', status }] })).find((entry) => entry.key === type)?.meta;
  assert.equal(meta('qa', 'CLOSED'), '종료');
  assert.equal(meta('qa', 'READY'), '준비 중');
  assert.equal(meta('quiz', 'OPEN'), '퀴즈 풀기');
  // The venue row follows the 장소 안내 feature; an entered place is the guide page's concern (it says 준비 중 until then).
  assert.equal(extras.venueHasInfo(new Set(['venue']), { name: '', address: ' ', description: '' }), true);
  assert.equal(extras.venueHasInfo(new Set(), { address: '서울' }), false, 'the 장소 안내 feature gates it');
  assert.equal(extras.homeProgramEntries, undefined, 'there are no per-program rows any more');
  // The server and the web read one key list.
  assert.deepEqual(plain(menus.HOME_CONFIGURABLE_KEYS), server.HOME_MENU_ORDER);
  const theme = read('app/console/events/[id]/page/ThemeWorkspace.tsx');
  assert.match(theme, /\{ label: "홈 아래 추가 메뉴 \(표시·순서\)", keys: \["lucky", "roulette", "vote", "quiz", "qa", "survey", "stamp", "photo", "venue", "board"\] \}/u);
  assert.match(theme, /venueInfo=\{state\.venueFilled && \(showingPublished \? state\.publishedPageFields\.showVenue : state\.pageFields\.showVenue\)\}/u, 'the console phone draws the venue row by the same switch');
  assert.match(theme, /state\.venueFilled && fields\.showVenue, state\.rankedVote, state\.rowState\), fields\.showPrograms\]\);/u, 'a change of the extras or of the program switch counts as a change of the phone');
  // One copy of the module filter, the labels and the program kinds: the console and the content preview read the library's.
  const content = read('app/console/events/[id]/content/ContentWorkspace.tsx');
  assert.match(content, /unavailableMenus: featureUnavailableMenus\(new Set\(features\)\)/u, 'the content preview reads the same facts');
  assert.match(content, /programs: publishedPrograms\(workspace\.modules, new Set\(features\)\)/u);
  assert.doesNotMatch(theme, /moduleOptions|moveHomeProgram|개별 프로그램/u, 'the per-program picker and its leftovers are gone from the console');
  assert.match(theme, /const MENU_LABELS = HOME_MENU_LABELS;/u, 'the console 홈 메뉴 screen names the rows the way the phone does');
  const shell = read('app/event/[slug]/home/HomeShell.tsx');
  assert.doesNotMatch(shell, /const PLAY_ROWS|const PROGRAM_KINDS|const programState =/u, 'the hub reads the library\'s rows, kinds and state wording');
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
  assert.match(theme, /emptyKinds\.includes\(key\) \? <span className=\{styles\.menuNote\}>참가자에게는 준비 중으로 보임/u);
  assert.match(theme, /\{ordered\.length > 1 \? <span className=\{styles\.menuMove\}>/u, 'one item has nothing to reorder');
  const operator = read('lib/operator-context.ts');
  assert.match(operator, /JSON\.stringify\(normalizeHomeMenus\(supplied\)\.order\) !== JSON\.stringify\(normalizeHomeMenus\(saved\)\.order\)/u, 'the page receipt compares the normalized order');
});

test('the home has no hub row and no remembered opener, and the application tile promises no lookup it cannot do', () => {
  const extras = read('app/event/[slug]/home/HomeExtraMenus.tsx');
  assert.doesNotMatch(extras, /참여 프로그램 모두 보기|playOpener|hubRow/u);
  assert.match(extras, /buttonRef\?\.\(\(entry\.target as \{ tab: ExtraTab \}\)\.tab, node\)/u, 'each home-tab row hands its button over so ← returns the focus to it');
  assert.match(read('app/event/[slug]/home/HomeTiles.tsx'), /canApply \? "신청하기" : recoveryBlocked \? "신청 확인" : "신청 내역 찾기"/u);
});

test('the engage screen says 준비 중 per kind when the home opened a kind with nothing open', () => {
  const engage = read('app/event/[slug]/engage/EngageClient.tsx');
  assert.match(engage, /quiz: \{ label: HOME_MENU_LABELS\.quiz, none: "아직 열린 퀴즈가 없어요\." \}/u);
  assert.match(engage, /\$\{waitingKind\.label\} 준비 중/u);
  assert.match(engage, /운영자가 열면 여기서 참여할 수 있어요\./u);
  assert.match(read('app/event/[slug]/page.tsx'), /행사장 정보 준비 중/u, 'the guide page says so for a venue with nothing entered');
});

test('the fixed-copy rows say 준비 중 or 종료 from the state they are given, and keep their usual line when not told', () => {
  const meta = (input, key) => plain(extras.homeExtraEntries({ venueInfo: true, ...input })).find((entry) => entry.key === key).meta;
  // Not told: the usual line.
  assert.equal(meta({}, 'roulette'), '돌려서 경품 받기');
  assert.equal(meta({}, 'stamp'), '부스 인증으로 도장 받기');
  assert.equal(meta({}, 'venue'), '오시는 길 · 장소 안내');
  // Roulette: never set up, a draft, closed with no prize = 준비 중; closed after it ran = 종료; open = the usual line.
  assert.equal(meta({ roulette: null }, 'roulette'), '준비 중');
  assert.equal(meta({ roulette: { status: 'DRAFT', hasPrizes: true } }, 'roulette'), '준비 중');
  assert.equal(meta({ roulette: { status: 'CLOSED', hasPrizes: false } }, 'roulette'), '준비 중');
  assert.equal(meta({ roulette: { status: 'CLOSED', hasPrizes: true } }, 'roulette'), '종료');
  assert.equal(meta({ roulette: { status: 'OPEN', hasPrizes: true } }, 'roulette'), '돌려서 경품 받기');
  // Stamp: no booth. Venue: no place entered.
  assert.equal(meta({ boothCount: 0 }, 'stamp'), '준비 중');
  assert.equal(meta({ boothCount: 2 }, 'stamp'), '부스 인증으로 도장 받기');
  assert.equal(meta({ venueFilled: false }, 'venue'), '준비 중');
  assert.equal(meta({ venueFilled: true }, 'venue'), '오시는 길 · 장소 안내');
  // The state reaches the drawn home and the console's comparison signature.
  const row = (props, label) => rowsOf(renderHome({ ...ALL, ...props })).find((item) => item.text.startsWith(label)).text;
  assert.match(row({ roulette: null, boothCount: 0, venueFilled: false }, '룰렛 이벤트'), /준비 중/u);
  assert.match(row({ roulette: null, boothCount: 0, venueFilled: false }, '스탬프 투어'), /준비 중/u);
  assert.match(row({ roulette: null, boothCount: 0, venueFilled: false }, '행사장 정보'), /준비 중/u);
  assert.notEqual(JSON.stringify(extras.homeExtraSignature({ venueInfo: true, boothCount: 0 })), JSON.stringify(extras.homeExtraSignature({ venueInfo: true, boothCount: 1 })), 'a change of the line is a change of the phone');
  // The helpers read a workspace the way the console and the public read carry it.
  assert.deepEqual(plain(extras.homeRowState({ rouletteConfig: { status: 'CLOSED', prizes: [{}] }, booths: [{}], venue: { name: ' ', map: null } })), { roulette: { status: 'CLOSED', hasPrizes: true }, boothCount: 1, venueFilled: false });
  assert.deepEqual(plain(extras.homeRowState({})), { roulette: null, boothCount: 0, venueFilled: false });
  assert.equal(extras.venueEntered({ address: '서울' }), true);
  // The console notes the same rows.
  assert.deepEqual(plain(extras.emptyExtraMenus([], MODULES, true, { roulette: null, boothCount: 0, venueFilled: false })).slice(0, 3), ['roulette', 'stamp', 'venue']);
  assert.deepEqual(plain(extras.emptyExtraMenus(['stamp', 'venue'], MODULES, true, { roulette: null, boothCount: 0, venueFilled: false })), ['roulette']);
});

test('the landing has no story circle, the console keeps the saved per-program picks but no longer draws them', () => {
  const landing = read('app/event/[slug]/home/AttendeeHomeLanding.tsx');
  assert.doesNotMatch(landing, /playCircle|HomePlayCircle|remainingLabel/u);
  const theme = read('app/console/events/[id]/page/ThemeWorkspace.tsx');
  assert.doesNotMatch(theme, /개별 프로그램|프로그램 \$\{/u);
  assert.match(theme, /emptyExtraMenus\(state\.unavailableMenus, state\.availablePrograms, state\.rankedVote, state\.rowState\)/u);
  assert.match(read('lib/attendee-home-menus.ts'), /const programs = \[\.\.\.new Set/u, 'the saved value is still normalized and kept');
});

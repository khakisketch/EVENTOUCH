'use strict';

// 기획안 p107·p112 (소유자 요청 2026-12-16): the home keeps four basic tiles and draws one row per feature the operator
// switched on under them. Whether a row shows is read only from the switches that already exist (event.features, the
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
const LABELS = ['럭키드로우', '투표/설문', '주관식 퀴즈', 'Q&A', '만족도 평가', '스탬프 투어', '포토 이벤트', '행사장 정보', '행사 게시판', '참여 프로그램 모두 보기'];
const rowsOf = (document) => [...document.querySelectorAll('nav[aria-label="추가 메뉴"] a, nav[aria-label="추가 메뉴"] button')].map((node) => {
  const text = node.textContent.replace(/\s+/g, ' ').trim();
  return { text, label: LABELS.find((label) => text.startsWith(label)) ?? text, href: node.getAttribute('href'), disabled: node.hasAttribute('disabled'), tag: node.tagName };
});
const titles = (document) => rowsOf(document).map((row) => row.label);
const ALL = { programs: MODULES, hasPrograms: true, venueInfo: true };

test('the home lists one row per switched-on feature under the four tiles, in the plan\'s names and order', () => {
  const document = renderHome(ALL);
  const rows = rowsOf(document);
  assert.deepEqual(rows.map((row) => row.label), LABELS, 'p107 ⑤~⑭ then the hub row');
  assert.equal(document.querySelectorAll('nav[aria-label="참가 메뉴"] [data-home-tile]').length, 4, 'the four basic tiles are unchanged');
  const href = (label) => rows.find((row) => row.text.startsWith(label)).href;
  assert.equal(href('투표/설문'), '/event/demo/engage?type=poll', 'a published poll sends 투표/설문 to the engage screen\'s section');
  assert.equal(href('주관식 퀴즈'), '/event/demo/engage?type=quiz');
  assert.equal(href('Q&A'), '/event/demo/engage?type=qa');
  assert.equal(href('만족도 평가'), '/event/demo/engage?type=survey');
  assert.equal(href('포토 이벤트'), '/event/demo/engage?type=photo');
  assert.equal(href('행사 게시판'), '/event/demo/engage?type=board');
  assert.equal(href('행사장 정보'), '/event/demo#public-venue', 'the venue row opens the guide page\'s place');
  // The two home tabs are buttons that open the existing tab (no href).
  for (const label of ['럭키드로우', '스탬프 투어', '참여 프로그램 모두 보기']) assert.equal(rows.find((row) => row.text.startsWith(label)).tag, 'BUTTON', label);
  assert.equal(rows.some((row) => row.disabled), false, 'with a ticket nothing is locked');
});

test('a switched-off feature, an empty kind, a hidden key and a missing place leave no row; the operator order wins', () => {
  // The feature switch: the home reads it through `unavailable` (lucky/vote/stamp) and through the published modules (the rest).
  assert.deepEqual(titles(renderHome({ ...ALL, unavailable: ['lucky', 'roulette', 'vote', 'stamp'] })).slice(0, 2), ['주관식 퀴즈', 'Q&A'], '추첨·투표·스탬프 off removes those rows');
  const noQa = renderHome({ ...ALL, programs: MODULES.filter((module) => module.type !== 'qa') });
  assert.equal(rowsOf(noQa).some((row) => row.text.startsWith('Q&A')), false, 'no published Q&A program, no row');
  // A vote with no published poll program is the existing 순위 투표 tab.
  const vote = rowsOf(renderHome({ ...ALL, programs: [] })).find((row) => row.text.startsWith('투표/설문'));
  assert.equal(vote.tag, 'BUTTON', 'without a poll program 투표/설문 opens the vote tab');
  // The venue row needs a place to show.
  assert.equal(rowsOf(renderHome({ ...ALL, venueInfo: false })).some((row) => row.text.startsWith('행사장 정보')), false);
  // homeMenus.hidden and order.
  const hidden = renderHome({ ...ALL, homeMenus: { order: ['board', 'qa'], hidden: ['quiz', 'venue', 'lucky'], programs: [] } });
  const names = titles(hidden);
  assert.deepEqual(names.slice(0, 2), ['행사 게시판', 'Q&A'], 'the operator order comes first');
  for (const gone of ['주관식 퀴즈', '행사장 정보', '럭키드로우']) assert.equal(names.includes(gone), false, `${gone} is hidden`);
  // Nothing on at all: no card, no empty hairline.
  assert.equal(renderHome({ programs: [], hasPrograms: false, unavailable: ['lucky', 'roulette', 'vote', 'stamp'] }).querySelector('[data-home-extras]'), null);
});

test('rows that take part need the ticket and say so; the venue page and the hub do not', () => {
  const rows = rowsOf(renderHome({ ...ALL, hasTicket: false }));
  for (const row of rows.filter((item) => !/^(행사장 정보|참여 프로그램 모두 보기)/.test(item.text))) {
    assert.ok(row.disabled && row.tag === 'BUTTON' && /티켓 필요/.test(row.text), `${row.text}: a locked button that names the ticket`);
    assert.equal(row.href, null, 'a locked row is no link');
  }
  assert.equal(rows.find((row) => row.text.startsWith('행사장 정보')).disabled, false, 'the guide page is public');
  assert.equal(rows.find((row) => row.text.startsWith('참여 프로그램 모두 보기')).disabled, false, 'the hub explains the ticket itself');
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
  const off = renderHome({ programsOpen: false }).querySelector('[data-home-tile="program"]');
  assert.equal(off.getAttribute('aria-disabled'), 'true');
  assert.equal(off.getAttribute('href'), null);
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
  assert.match(engage, /const backHref = fromPlay \? hubHref : `\/event\/\$\{encodeURIComponent\(slug\)\}\/home`;/u, 'its arrow goes back to the home unless the hub opened it');
  const shell = read('app/event/[slug]/home/HomeShell.tsx');
  assert.match(shell, /<PlayHub/u, 'the hub stays a home tab');
  assert.match(shell, /engage\?program=\$\{encodeURIComponent\(program\.id\)\}&from=play/u);
});

test('extra rows are computed in one library and the console compares the same set', () => {
  const entries = (input) => plain(extras.homeExtraEntries(input)).map((entry) => entry.key);
  assert.deepEqual(entries({ programs: MODULES, venueInfo: true }), ['lucky', 'vote', 'quiz', 'qa', 'survey', 'stamp', 'photo', 'venue', 'board']);
  assert.deepEqual(entries({ programs: MODULES, venueInfo: true, unavailable: ['lucky', 'stamp', 'qa', 'venue'] }), ['vote', 'quiz', 'survey', 'photo', 'board']);
  assert.deepEqual(entries({ programs: MODULES, venueInfo: true, homeMenus: { order: ['board', 'lucky'], hidden: ['lucky'], programs: [] } }).slice(0, 2), ['board', 'vote']);
  // A program's own state is said in one word; ended and not yet open ones still show.
  const meta = (type, status) => plain(extras.homeExtraEntries({ programs: [{ id: 'x', type, title: 'x', status }] })).find((entry) => entry.key === type)?.meta;
  assert.equal(meta('qa', 'CLOSED'), '종료');
  assert.equal(meta('qa', 'READY'), '준비 중');
  assert.equal(meta('quiz', 'OPEN'), '퀴즈 풀기');
  // The individual programs the operator ticked become their own rows, in the stored order, and only while published.
  const picked = plain(extras.homeProgramEntries({ order: [], hidden: [], programs: ['b', 'gone', 'a'] }, MODULES));
  assert.deepEqual(picked.map((entry) => entry.id), ['b', 'a']);
  assert.equal(extras.venueHasInfo(new Set(['venue']), { name: '', address: ' ', description: '' }), false);
  assert.equal(extras.venueHasInfo(new Set(['venue']), { address: '서울' }), true);
  assert.equal(extras.venueHasInfo(new Set(), { address: '서울' }), false, 'the 장소 안내 feature gates it');
  // The server and the web read one key list.
  assert.deepEqual(plain(menus.HOME_CONFIGURABLE_KEYS), server.HOME_MENU_ORDER);
  const theme = read('app/console/events/[id]/page/ThemeWorkspace.tsx');
  assert.match(theme, /\{ label: "홈 아래 추가 메뉴 \(표시·순서\)", keys: \["lucky", "vote", "quiz", "qa", "survey", "stamp", "photo", "venue", "board"\] \}/u);
  assert.match(theme, /venueInfo=\{state\.venueFilled && \(showingPublished \? state\.publishedPageFields\.showVenue : state\.pageFields\.showVenue\)\}/u, 'the console phone draws the venue row by the same switch');
  assert.match(theme, /state\.venueFilled && fields\.showVenue\), fields\.showPrograms\]\);/u, 'a change of the extras or of the program switch counts as a change of the phone');
  assert.match(read('app/console/events/[id]/content/ContentWorkspace.tsx'), /unavailableMenus: featureUnavailableMenus\(new Set\(features\)\)/u, 'the content preview reads the same three facts');
});

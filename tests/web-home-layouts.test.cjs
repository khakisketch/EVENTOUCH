'use strict';

// Approved attendee page studio (2026-11-14): the home takes one of three
// compositions (tile, poster and, since 2026-11-18, the photo-first instagram
// feed of approved participant photos; the typography layout and the poster
// list menus were retired on 2026-11-19), the banner can be a picture,
// a gradient or a solid color, and the
// editor is a live phone beside a short settings list whose rows open in place.
// The server and the web read the same style keys with the same defaults; this
// file pins that contract and the studio's structure. Save, publish review,
// conflicts, uploads and permission locks are pinned by their own tests.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');

const ROOT = path.join(__dirname, '..');
const WEB = path.join(ROOT, 'apps/web');
const webRequire = createRequire(path.join(WEB, 'package.json'));
const ts = webRequire('typescript');
const read = (file) => fs.readFileSync(path.join(WEB, file), 'utf8');
const server = require('../server/attendee-home-style.js');
// Reopened 2026-12-16 (AD8–AD10): the fixed four-tile home is rendered for real where its entries are the contract.
const { renderComponent, React } = require('./helpers/render-web-component.cjs');
const HOME_STYLE = { heroTitle: '', heroSubtitle: '', heroLayout: 'centered', textAlign: 'center', textTone: 'light', overlay: 'none', titleScale: 'normal', imageFocus: 'center' };
const renderHome = (props) => renderComponent('../event/[slug]/home/AttendeeHomeLanding', { eventName: '검증 행사', hasTicket: false, keyvisual: null, defaultHomeBanner: 'neutral', slug: 'demo', onOpen() {}, ...props, homeStyle: { ...HOME_STYLE, ...props.homeStyle } });
const tileIds = (document) => [...document.querySelectorAll('nav[aria-label="참가 메뉴"] [data-home-tile]')].map((node) => node.getAttribute('data-home-tile'));

function loadLib() {
  const out = ts.transpileModule(read('lib/attendee-home.ts'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(out, { module, exports: module.exports, require: webRequire }, { filename: 'attendee-home.ts' });
  return module.exports;
}
const lib = loadLib();
const plain = (value) => JSON.parse(JSON.stringify(value));
const fail = (status, message, field) => Object.assign(new Error(message), { status, field });

test('server and web share one default for every layout and banner key', () => {
  for (const key of ['layout', 'bannerKind', 'bannerColor', 'bannerColor2', 'bannerAngle']) {
    assert.equal(plain(lib.DEFAULT_HOME_STYLE)[key], server.DEFAULT_HOME_STYLE[key], `${key} default matches`);
  }
  assert.equal(server.DEFAULT_HOME_STYLE.layout, 'tile', 'tile is the default composition');
  assert.equal(server.DEFAULT_HOME_STYLE.bannerKind, 'image', 'the picture banner stays the default');
});

test('stored styles read through the same allowlist on both sides, and an unknown layout never survives', () => {
  const stored = { layout: 'grid', bannerKind: 'gradient', bannerColor: '#2e3d5b', bannerColor2: 'red', bannerAngle: 'sideways' };
  const fromServer = server.normalizeHomeStyle(stored);
  const fromWeb = plain(lib.normalizeHomeStyle(stored));
  for (const key of ['layout', 'bannerKind', 'bannerColor', 'bannerColor2', 'bannerAngle']) {
    assert.equal(fromWeb[key], fromServer[key], `${key} reads the same`);
  }
  assert.equal(fromServer.layout, 'tile', 'an unknown layout falls back to the default composition');
  assert.equal(fromServer.bannerColor, '#2E3D5B', 'colors are stored uppercase');
  assert.equal(fromServer.bannerColor2, server.DEFAULT_HOME_STYLE.bannerColor2, 'a bad color falls back');
  assert.equal(fromServer.bannerAngle, 'diagonal');
});

test('saving validates the new keys strictly and leaves omitted ones alone', () => {
  const stored = server.defaultHomeStyle();
  const next = server.validateHomeStyleUpdate({ layout: 'poster', bannerKind: 'solid', bannerColor: '#c8441f' }, stored, fail);
  assert.equal(next.layout, 'poster');
  assert.equal(next.bannerColor, '#C8441F');
  assert.equal(next.bannerColor2, stored.bannerColor2, 'omitted keys merge from the stored style');
  for (const bad of [{ layout: 'grid' }, { layout: 'Instagram' }, { bannerKind: 'video' }, { bannerColor: 'blue' }, { bannerColor2: '#12345' }, { bannerAngle: 'diag' }]) {
    assert.throws(() => server.validateHomeStyleUpdate(bad, stored, fail), (error) => error.status === 400 && String(error.field).startsWith('homeStyle.'), JSON.stringify(bad));
  }
  assert.throws(() => server.assertPublishableHomeStyle({ layout: 'grid' }, fail), (error) => error.status === 400, 'a malformed stored draft never publishes');
  assert.equal(server.assertPublishableHomeStyle(undefined, fail).layout, 'tile', 'a legacy draft publishes the default composition');
});

test('retired choices read, save and publish as their replacements and are never an error', () => {
  const stored = { layout: 'typography', menuShape: 'list' };
  assert.equal(server.normalizeHomeStyle(stored).layout, 'tile', 'a stored typography page reads as the tile home');
  assert.equal(plain(lib.normalizeHomeStyle(stored)).layout, 'tile', 'and so does the web');
  assert.ok(!('menuShape' in server.normalizeHomeStyle(stored)) && !('menuShape' in plain(lib.normalizeHomeStyle(stored))), 'menuShape is no longer a style key');
  assert.equal(server.validateHomeStyleUpdate({ layout: 'typography', menuShape: 'list' }, server.defaultHomeStyle(), fail).layout, 'tile', 'an editor tab from before the retirement saves as tile');
  assert.equal(server.assertPublishableHomeStyle({ layout: 'typography', menuShape: 'list' }, fail).layout, 'tile', 'a stored typography draft still publishes');
});

test('the photo-first instagram layout saves, publishes and reads the same on both sides', () => {
  const stored = server.defaultHomeStyle();
  const next = server.validateHomeStyleUpdate({ layout: 'instagram' }, stored, fail);
  assert.equal(next.layout, 'instagram', 'save accepts it');
  assert.equal(server.assertPublishableHomeStyle({ layout: 'instagram' }, fail).layout, 'instagram', 'publish accepts it');
  assert.equal(server.normalizeHomeStyle({ layout: 'instagram' }).layout, 'instagram', 'the public projection keeps it');
  assert.equal(plain(lib.normalizeHomeStyle({ layout: 'instagram' })).layout, 'instagram', 'the web reads it the same');
  assert.equal(server.validateHomeStyleUpdate({ textAlign: 'left' }, next, fail).layout, 'instagram', 'an unrelated edit leaves it alone');
});

test('the home feed lists approved photos only, newest first, through the caller\'s own route', () => {
  const src = (fileId) => `/files/${fileId}`;
  const photo = (id, status, extra = {}) => ({ id, status, name: '감사 참가자', caption: `사진 ${id}`, at: '2026-11-18T05:00:00.000Z', image: { fileId: `file-${id}`, type: 'image/png', size: 10 }, ...extra });
  const parsed = plain(lib.parseHomePhotos([
    photo('old', 'APPROVED', { at: '2026-11-18T04:00:00.000Z' }),
    photo('pending', 'PENDING'),
    photo('hidden', 'HIDDEN'),
    photo('new', 'APPROVED', { at: '2026-11-18T06:30:00.000Z', caption: '  개막 키노트  ', name: '  홍길동 ' }),
    photo('noimage', 'APPROVED', { image: null }),
    photo('badid', 'APPROVED', { image: { fileId: '../etc/passwd' } }),
    photo('noid', 'APPROVED', { id: '' }),
    photo('notime', 'APPROVED', { at: 'not-a-time' }),
    null, 'text', 7, [],
  ], src));
  assert.deepEqual(parsed.map((item) => item.id), ['new', 'old', 'notime'], 'approved only, newest first, unreadable time last');
  assert.deepEqual(parsed[0], { id: 'new', src: '/files/file-new', caption: '개막 키노트', name: '홍길동', at: '2026-11-18T06:30:00.000Z' });
  assert.deepEqual(plain(lib.parseHomePhotos(undefined, src)), []);
  assert.deepEqual(plain(lib.parseHomePhotos('nope', src)), []);
  assert.equal(lib.HOME_FEED_LIMIT, 12);
});

test('a color banner derives its own CSS and a readable tone', () => {
  const base = plain(lib.DEFAULT_HOME_STYLE);
  assert.equal(lib.bannerFillCss(base), null, 'the picture banner has no fill');
  assert.equal(lib.bannerFillCss({ ...base, bannerKind: 'solid', bannerColor: '#2E3D5B' }), '#2E3D5B');
  assert.equal(lib.bannerFillCss({ ...base, bannerKind: 'gradient', bannerColor: '#2E3D5B', bannerColor2: '#E58A4B', bannerAngle: 'vertical' }), 'linear-gradient(180deg, #2E3D5B, #E58A4B)');
  assert.equal(lib.bannerFillTone({ ...base, bannerKind: 'solid', bannerColor: '#101114' }), 'light', 'dark fills take light text');
  assert.equal(lib.bannerFillTone({ ...base, bannerKind: 'solid', bannerColor: '#FDE3D5' }), 'dark', 'pale fills take dark text');
  assert.equal(lib.readableInk('#1E2026'), '#FFFFFF');
  assert.equal(lib.readableInk('#F3EEE6'), '#17252B');
});

test('the landing renders one of three compositions with the same entries; the feed needs approved photos', () => {
  const landing = read('app/event/[slug]/home/AttendeeHomeLanding.tsx');
  const css = read('app/event/[slug]/home/home-layouts.module.css');
  assert.match(landing, /const homeStyle = normalizeHomeStyle\(homeStyleInput\);/u, 'partial or stored styles read through the defaults');
  assert.doesNotMatch(landing + css, /typography|typoHead/u, 'the typography layout is retired');
  // Reopened 2026-12-16 (AD8–AD10, owner "이 UI 그대로 고정하자"): the layouts differ only in the banner and the photo
  // feed; every layout draws the same four tiles (the poster's round menus and the ticket card are gone).
  const photo = { id: 'photo-1', src: '/api/public/events/demo/files/photo-1', caption: '', name: '검증', at: '2026-12-16T01:00:00.000Z' };
  for (const layout of ['tile', 'poster', 'instagram']) {
    const document = renderHome({ homeStyle: { layout }, photos: [photo] });
    assert.equal(document.querySelector('[data-layout]').getAttribute('data-layout'), layout);
    assert.deepEqual(tileIds(document), ['qr', 'application', 'notice', 'program'], `${layout}: the same four entries`);
  }
  // The banner is shared with the event guide so both read the same published design.
  const heroSource = read('app/event/[slug]/home/HomeHero.tsx');
  assert.match(landing, /<HomeHero\b/u);
  // Reopened 2026-11-20: the fill, picture and tone rules are lib/banner-appearance, shared with the ticket / application banner.
  const appearance = read('lib/banner-appearance.ts');
  assert.match(heroSource, /useBannerAppearance\(homeStyle, keyvisual, defaultHomeBanner\)/u);
  assert.match(appearance, /const fill = bannerFillCss\(homeStyle\);/u);
  assert.match(appearance, /const tone = fill \? bannerFillTone\(homeStyle\) : neutral \? "light" : homeStyle\.textTone;/u, 'a color banner reads its own tone');
  // instagram: a feed of approved participant photos under a slim banner.
  assert.match(landing, /const layout = homeStyle\.layout === "instagram" && !photos\.length && !preview \? "tile" : homeStyle\.layout;/u, 'a public page with no approved photo reads as the tile home; the console preview keeps the layout');
  const empty = renderHome({ homeStyle: { layout: 'instagram' }, photos: [] });
  assert.equal(empty.querySelector('[data-layout]').getAttribute('data-layout'), 'tile');
  assert.equal(empty.querySelector('section[aria-label="현장 사진"]'), null, 'no empty feed on a public page');
  const previewed = renderHome({ homeStyle: { layout: 'instagram' }, photos: [], preview: true });
  assert.match(previewed.querySelector('section[aria-label="현장 사진"]').textContent, /승인된 참가자 사진이 여기에 표시됩니다/u, 'the preview says where the photos will go');
  assert.match(landing, /const feed = layout === "instagram" \? \(/u);
  // The photo feed stays right under the four tiles, as before, and the extra menus (2026-12-16) follow it; the tiles' landmark always holds the ticket and application entries, so it is never empty.
  assert.match(landing, /<HomeTiles\b[\s\S]*?\/>\r?\n\s+\{feed\}\r?\n[\s\S]*?<HomeExtraMenus\b[\s\S]*?\/>\r?\n\s+<footer className=\{L\.planFoot\}>/u, 'the feed sits between the tiles and the extra menus');
  // The console's 「첫 방문」 preview is a browser without a ticket: the extra menus and the tiles take the plain flag.
  assert.match(landing, /<HomeExtraMenus\b[\s\S]*?\r?\n\s+hasTicket=\{hasTicket\}\r?\n/u, 'the first-visit preview draws the locked-row layout');
  const feedFirst = renderHome({ homeStyle: { layout: 'instagram' }, photos: [photo], hasTicket: true, programs: [{ id: 'q', type: 'quiz', title: '퀴즈', status: 'OPEN' }] });
  assert.ok(feedFirst.querySelector('section[aria-label="현장 사진"]').compareDocumentPosition(feedFirst.querySelector('[data-home-extras]')) & 4, 'rendered: the photo feed comes before the extras card');
  const fed = renderHome({ homeStyle: { layout: 'instagram' }, photos: Array.from({ length: 14 }, (_, n) => ({ ...photo, id: `photo-${n}` })) });
  assert.equal(fed.querySelectorAll('[data-feed-photo]').length, 12, 'at most the latest HOME_FEED_LIMIT photos');
  assert.match(landing, /photos\.slice\(0, HOME_FEED_LIMIT\)/u);
  assert.match(landing, /data-feed-photo=\{photo\.id\}/u);
  assert.match(css, /\.instagram \.hero \{ height: clamp\(124px, 36cqi, 176px\); \}/u);
  // 2026-12-10 (AD8): the tile banner is the event keyvisual, about the top third of the phone.
  assert.match(css, /\.tile \.hero \{ height: clamp\(200px, 56cqi, 260px\); \}/u);
  assert.match(css, /\.poster \.hero \{ height: clamp\(300px, 88cqi, 460px\); justify-content: flex-end; \}/u);
  // Text drawn on the event color uses its on-accent ink (white fails contrast on light accents); the ticket card's
  // 열기 pill that carried this rule is gone, the unread-notice count is where text now sits on the accent.
  const tilesCss = read('app/event/[slug]/home/home-tiles.module.css');
  assert.match(tilesCss, /\.count \{[^}]*background: var\(--ev-accent, var\(--ink\)\);[^}]*color: var\(--ev-on-accent, var\(--paper\)\);/su);
  assert.doesNotMatch(landing, /ticketGo|ticketWrap/u, 'no ticket card on the home (the ticket is a tile)');
});

test('the studio is a live phone beside a short list; rows open in place; the photo layout is a real choice', () => {
  const theme = read('app/console/events/[id]/page/ThemeWorkspace.tsx');
  const picker = read('app/console/events/[id]/page/LayoutPicker.tsx');
  assert.match(theme, /<LayoutPicker[\s\S]{0,1100}onLayout=\{selectLayout\}/u);
  assert.doesNotMatch(theme + picker, /typography|menuShape|onMenuShape/u, 'the typography layout and the menu shape choice are retired');
  assert.match(theme, /<li>\{studioRow\("banner", "배너"/u, 'every layout has a banner');
  assert.deepEqual([...picker.matchAll(/\{ id: "(\w+)", name:/gu)].map((match) => match[1]), ['tile', 'poster', 'instagram'], 'the studio offers the tile, poster and photo layouts');
  assert.match(picker, /\{ id: "instagram", name: "인스타형", hint: "참가자 사진 피드" \}/u, 'the photo layout is a real card, no longer locked');
  assert.doesNotMatch(picker, /곧 제공|styles\.locked|aria-disabled="true"/u);
  assert.match(picker, /photos=\{photos\}/u, 'the card thumbnail is the real home with the real photos');
  assert.match(picker, /<AttendeeHomeLanding/u, 'cards are the real home, scaled');
  assert.match(picker, /inert>/u, 'a card thumbnail is not interactive');
  // Banner: picture / gradient / solid, with colors through the picker.
  for (const kind of ['image', 'gradient', 'solid']) assert.match(theme, new RegExp(`value: "${kind}", name:`), `${kind} banner kind`);
  assert.match(theme, /GRADIENT_PRESETS\.map/u);
  assert.match(theme, /<ColorField label="시작 색"/u);
  assert.match(theme, /<ColorField label="끝 색"/u);
  // The phone is the page's subject and has a full view; on narrow screens the inline phone yields to it.
  assert.match(theme, /<ConsoleDialog titleId="theme-stage-title" title="참가자 홈 미리보기" presentation="stage"/u);
  const css = read('app/console/events/[id]/page/studio.module.css');
  assert.match(css, /\.stage \{ position: sticky;/u);
  assert.match(css, /@media \(max-width: 900px\)[\s\S]*\.phoneSlot, \.stageBar \{ display: none; \}/u);
});

test('the color field is a real picker: swatches, field, hue, hex, eyedropper, recents, banner colors', () => {
  const field = read('app/console/events/[id]/page/ColorField.tsx');
  assert.match(field, /role="radiogroup" aria-label=\{label\}/u);
  assert.match(field, /role="slider"/u);
  assert.match(field, /aria-valuetext=\{`채도 \$\{Math\.round\(hsv\.s \* 100\)\}%, 밝기 \$\{Math\.round\(hsv\.v \* 100\)\}%`\}/u, 'the field names its value in words');
  assert.match(field, /onKeyDown=\{areaKey\}/u, 'the field works from the keyboard');
  assert.match(field, /type="range"/u, 'hue is a native slider');
  assert.match(field, /"EyeDropper" in window/u, 'the eyedropper only appears where the browser has one');
  assert.match(field, /paletteFromImage/u);
  assert.match(field, /eventouch\.recent-colors/u);
  assert.match(field, /\.toUpperCase\(\)/u, 'values are stored uppercase');
  const css = read('app/console/events/[id]/page/color-field.module.css');
  assert.match(css, /\.swatch \{[^}]*width: 44px;[^}]*height: 44px;/su, 'swatches are touch-sized');
});

test('a menu that needs a ticket never sits above one the attendee can use', () => {
  // Reopened 2026-12-16 (AD8–AD10, then 기획안 p107): the home is four fixed tiles and none of them needs a ticket to open — 모바일 티켓
  // and 신청 정보 open the ticket screen (which offers signup or the ticket search), 공지사항 is public and 프로그램 is the public
  // program page. The extra menus under them that take part need the ticket: without one they are locked rows that say so, and the
  // ticket-only games and programs of the 참여하기 hub still gather as locked rows after the open ones, below one explanation
  // (pinned in web-attendee-unified-20261208 'Y7 hub' and below).
  const document = renderHome({});
  assert.deepEqual(tileIds(document), ['qr', 'application', 'notice', 'program']);
  assert.equal(document.querySelectorAll('[data-home-tile][disabled], [data-home-tile][aria-disabled]').length, 0, 'no tile is locked for a browser without a ticket');
  assert.match(document.querySelector('[data-home-tile="qr"]').textContent, /신청 확인/u, 'without a ticket the ticket tile says it checks the application');
  assert.match(document.querySelector('[data-home-tile="application"]').textContent, /신청하기/u, 'and the application tile says what the ticket screen offers: apply while registration is open');
  assert.match(renderHome({ canApply: false }).querySelector('[data-home-tile="application"]').textContent, /신청 내역 찾기/u, 'or to find the application when it is not');
  assert.match(renderHome({ canApply: false, recoveryBlocked: true }).querySelector('[data-home-tile="application"]').textContent, /신청 확인/u, 'and promises no lookup when ticket recovery is unavailable');
  assert.doesNotMatch(renderHome({ canApply: false, recoveryBlocked: true }).querySelector('[data-home-tile="application"]').textContent, /신청 내역 찾기/u);
  // The console preview follows its 첫 방문 / 등록 후 choice: the tiles agree with the extra menus below them.
  const firstVisit = renderHome({ preview: true, hasTicket: false, onOpen: undefined });
  assert.doesNotMatch(firstVisit.querySelector('[data-home-tile="application"]').textContent, /참가 확정/u, 'first-visit preview: no confirmed application');
  assert.match(firstVisit.querySelector('[data-home-tile="application"]').textContent, /신청하기/u);
  assert.match(renderHome({ preview: true, hasTicket: true, onOpen: undefined }).querySelector('[data-home-tile="application"]').textContent, /참가 확정/u, 'registered preview: a confirmed holder');
  // The extra menus of a browser with no ticket: what it can use first, then one explanation with the hub's own ticket actions,
  // then the locked rows under 「티켓이 있으면 열려요」. A locked row never sits above a usable one.
  const modules = [{ id: 'q', type: 'quiz', title: '퀴즈', status: 'OPEN' }, { id: 'a', type: 'qa', title: '질문', status: 'OPEN' }, { id: 's', type: 'survey', title: '만족도', status: 'OPEN' }];
  const noTicket = renderHome({ programs: modules, hasPrograms: true, venueInfo: true, rankedVote: true, ticketPanel: React.createElement('p', { 'data-test-panel': '' }, '티켓 안내') });
  const rowsIn = (node) => [...node.querySelectorAll('a, button')].map((row) => ({ label: row.textContent.replace(/\s+/g, ' ').trim(), locked: row.hasAttribute('disabled') }));
  const extrasNav = noTicket.querySelector('nav[aria-label="추가 메뉴"]');
  const all = rowsIn(extrasNav);
  const firstLocked = all.findIndex((row) => row.locked);
  assert.ok(firstLocked > 0, 'the usable rows come first');
  assert.ok(all.slice(0, firstLocked).every((row) => !row.locked) && all.slice(firstLocked).every((row) => row.locked), 'a locked row never sits above a usable one');
  assert.deepEqual(all.slice(0, firstLocked).map((row) => row.label.split(' ')[0]), ['행사장', '참여'], 'the venue row and the hub are the usable ones');
  const open = extrasNav.querySelector('[data-home-extras-open]'), locked = extrasNav.querySelector('[data-home-extras-locked]'), panel = extrasNav.querySelector('[data-home-ticket-panel]');
  assert.ok(open && locked && panel, 'three parts: usable rows, the explanation, the locked rows');
  assert.ok((open.compareDocumentPosition(panel) & 4) && (panel.compareDocumentPosition(locked) & 4), 'in that order');
  assert.match(locked.querySelector('h2').textContent, /티켓이 있으면 열려요/u);
  assert.ok(all.slice(firstLocked).every((row) => /티켓 필요/u.test(row.label)));
  assert.equal(extrasNav.querySelectorAll('[data-home-ticket-panel] [data-test-panel]').length, 1, 'the one explanation (with the hub\'s ticket actions) is drawn once');
  // The hub's own explanation and ticket actions are one component, used here and inside the hub.
  const shell = read('app/event/[slug]/home/HomeShell.tsx');
  const hub = shell.slice(shell.indexOf('function PlayHub('), shell.indexOf('function PlayNeedTicket('));
  assert.ok(hub.indexOf('<AttendeeList label="참여할 수 있는 것">') >= 0 && hub.indexOf('<AttendeeList label="티켓이 있으면 열리는 것">') > hub.indexOf('<PlayNeedTicket '), 'in the hub the locked rows come after the one explanation');
  assert.match(shell, /ticketPanel=\{<PlayNeedTicket slug=\{slug\} recoveryBlocked=\{recoveryBlocked\} organizerContact=\{organizerContact\} \/>\}/u, 'the home hands the same block to its locked rows');
  // 2026-12-16 (기획안 p107 ②): 신청 정보 is a home tile again, but not a second implementation: it opens the existing application
  // view (?view=application, the 「내 신청 정보」 under the mobile ticket), so there is still no separate application screen or entry.
  const landing = read('app/event/[slug]/home/AttendeeHomeLanding.tsx');
  const tiles = read('app/event/[slug]/home/HomeTiles.tsx');
  assert.doesNotMatch(landing + tiles, /ApplicationEntry|내 신청 정보<\/span>/u, 'no separate application entry on the home');
  assert.match(tiles, /id="application"\s+label="신청 정보"[\s\S]*?onClick=\{\(\) => onOpen\?\.\("application"\)\}/u, 'the 신청 정보 tile opens the application view');
  // The ticket tile's line is the ticket's own state (입장 전 · 입장 중 · 퇴장); the 신청 정보 tile carries the application's status.
  assert.match(tiles, /note=\{entry \? <span className=\{T\.state\} data-state=\{entry\.state\}>\{entry\.label\}<\/span> : hasTicket \? "입장 QR" : "신청 확인"\}/u);
  assert.match(tiles, /note=\{application \?\? \(hasTicket \? "내 신청 내용" : canApply \? "신청하기" : recoveryBlocked \? "신청 확인" : "신청 내역 찾기"\)\}/u);
  const confirmed = renderHome({ hasTicket: true, attendee: { name: '검증', status: '승인 대기' } });
  assert.match(confirmed.querySelector('[data-home-tile="application"]').textContent, /승인 대기/u, 'the application tile says the status');
  assert.doesNotMatch(confirmed.querySelector('[data-home-tile="qr"]').textContent, /승인 대기/u, 'and the ticket tile does not repeat it');
});

test('tiles keep the square, center a larger icon, and the group titles stay for screen readers only (2026-12-01)', () => {
  // Reopened 2026-12-16 (AD8): the four tiles are the owner's plan — white rounded cards in two columns, icon over a
  // visible label and one live line. There are no groups any more (the visually hidden 행사 안내 / 행사 참여 headings
  // went with them): the one landmark is named 참가 메뉴 and every tile's name is its visible label and line.
  const css = read('app/event/[slug]/home/home-tiles.module.css');
  const tiles = read('app/event/[slug]/home/HomeTiles.tsx');
  assert.match(css, /\.grid \{[^}]*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\);/su, 'two columns');
  assert.match(css, /\.tile \{[^}]*justify-items: center;[^}]*align-content: center;/su, 'icon and label are centered');
  assert.match(css, /\.tile \{[^}]*min-height: 112px;/su, 'a tile is far above the 44px touch target');
  assert.match(css, /\.tile \{[^}]*word-break: keep-all;/su, 'Korean labels break between words');
  assert.match(css, /\.icon \{[^}]*width: calc\(var\(--s6\) \+ var\(--s2\)\);[^}]*height: calc\(var\(--s6\) \+ var\(--s2\)\);/su, 'the tile icon is large');
  assert.match(css, /\.tile:focus-visible \{ outline: 2px solid/u, 'keyboard focus is visible');
  assert.match(tiles, /<span className=\{T\.icon\} aria-hidden="true">\{icon\}<\/span>\s*<span className=\{T\.label\}>\{label\}<\/span>/u, 'the icon is decorative; the label is the visible name');
  assert.doesNotMatch(tiles + read('app/event/[slug]/home/AttendeeHomeLanding.tsx'), /L\.quietHead/u, 'no hidden group headings remain');
  const document = renderHome({});
  assert.equal(document.querySelectorAll('nav[aria-label="참가 메뉴"]').length, 1);
  for (const tile of document.querySelectorAll('[data-home-tile]')) assert.ok(tile.textContent.trim(), 'every tile has a visible name');
});

test('games gather in one 참여하기 hub, the detail header is a quiet bar, and the hub honors the operator settings (2026-12-01)', () => {
  const landing = read('app/event/[slug]/home/AttendeeHomeLanding.tsx');
  const tiles = read('app/event/[slug]/home/HomeTiles.tsx');
  const shell = read('app/event/[slug]/home/HomeShell.tsx');
  const css = read('app/event/[slug]/home/home.module.css');
  assert.match(landing, /\{ key: "play", label: "참여하기", category: "info" \}/u, 'one hub entry replaces the per-game tiles');
  // 2026-12-16: the hub's keys and the extra rows read one filter in lib/attendee-home-extras (visibleMenuKeys).
  const extras = read('lib/attendee-home-extras.ts');
  assert.match(extras, /export const PLAY_KEYS = \["lucky", "roulette", "vote", "stamp"\] as const;/u);
  assert.match(extras, /settings\.order\.filter\(\(key\): key is K => \(keys as readonly string\[\]\)\.includes\(key\) && !settings\.hidden\.includes\(key\) && !unavailable\.includes\(key\)\)/u, 'the hub keeps the operator order; hidden and disabled games never appear');
  assert.match(extras, /return visibleMenuKeys\(homeMenus, \[\.\.\.unavailable, \.\.\.\(rankedVote \? \[\] : \["vote"\]\)\], PLAY_KEYS\);/u, 'a ranked vote with no teams is not offered');
  assert.match(extras, /for \(const key of visibleMenuKeys\(homeMenus,/u, 'the extra rows read the same filter');
  // W56: the rule lives in homeEntries so the console compares what the home really draws.
  assert.match(landing, /play: playMenuKeys\(homeMenus, unavailable, rankedVote\)\.length > 0 \|\| hasPrograms,/u);
  // Reopened 2026-12-16 (기획안 p107·p112): the 프로그램 tile is the program page (timetable and detail), no longer the hub. The hub stays
  // the secondary path, as the last row under the tiles (「참여 프로그램 모두 보기」), with the same enabled set and live line.
  assert.match(landing, /const play = playCircle\(drawn\.play, programs, roulette,/u, 'the hub row line follows the same enabled set');
  assert.match(landing, /playListed=\{drawn\.play\}/u);
  assert.match(landing, /playNote=\{play\?\.note\}/u);
  assert.doesNotMatch(tiles, /onOpen\?\.\("(lucky|roulette|vote|stamp|play)"\)/u, 'no per-game tile and no hub tile');
  const hidden = renderHome({ unavailable: ['lucky', 'roulette', 'vote', 'stamp'], programs: [{ id: 'p1', title: '열린 투표', status: 'OPEN' }] });
  assert.equal(hidden.querySelector('[data-home-extras]'), null, 'with every game off and no published program the home draws no hub row');
  const open = renderHome({ hasPrograms: true, hasTicket: true, programs: [{ id: 'p1', title: '열린 투표', type: 'poll', status: 'OPEN' }] });
  const hubRow = [...open.querySelectorAll('[data-home-extras] button')].find((button) => /참여 프로그램 모두 보기/u.test(button.textContent));
  assert.match(hubRow.textContent, /1개 진행 중/u, 'the hub row says how many are open');
  assert.equal(hubRow.hasAttribute('disabled'), false, 'the hub is reachable without a ticket too: it explains what the ticket opens');
  assert.doesNotMatch(landing, /참여 콘텐츠 보기/u, 'the separate engage link is folded into the hub');
  assert.match(shell, /activeTab === "play" && \(\s*<PlayHub/su, 'the hub is a home tab, so back, focus and the unsaved-work guard behave like the others');
  // 2026-12-08 (Y7): each program is listed by its own title and opens its own work screen, still with the route back to the hub.
  assert.match(shell, /href=\{`\$\{base\}\/engage\?program=\$\{encodeURIComponent\(program\.id\)\}&from=play`\}/u, 'a program opens the existing engage screen with a route back to the hub, and without a ticket it is a locked row (the real screen needs one)');
  assert.match(shell, /<AttendeeList label="참여할 수 있는 것">\s*\{games\.map\(gameRow\)\}\s*\{programRows\}/u, 'what is open now comes first');
  assert.match(shell, /<AttendeeList label="티켓이 있으면 열리는 것">\s*\{games\.map\(gameRow\)\}\s*\{programRows\}\s*<\/AttendeeList>/u, 'ticket-only games gather below, after the one explanation');
  assert.match(shell, /href=\{`\$\{base\}\/ticket\/recover`\}/u, 'a ticketless attendee gets a way to find the ticket first');
  assert.doesNotMatch(shell, /🔒/u, 'no emoji lock');
  assert.match(shell, /aria-label=\{`\$\{backTarget\.moved\} 돌아가기`\}/u, 'the icon-only back button keeps a name (the destination is asserted in the navigation test)');
  assert.match(shell, /<h1 className=\{styles\.detailTitle\}>\{activeMenu\?\.label \?\? state\.eventName\}<\/h1>/u, 'the bar names the current screen and is the screen\'s one h1 (Y7)');
  assert.match(css, /\.menuBack \{[^}]*width: 44px;[^}]*height: 44px;[^}]*border: 0;/su, 'a 44px quiet arrow');
  assert.match(css, /\.menuBack:focus-visible \{ outline: 2px solid var\(--focus\); outline-offset: -2px; \}/u);
});

test('the hub keeps navigation honest: back names its real destination, focus returns to the game row, an empty hub says so (2026-12-01)', () => {
  const shell = read('app/event/[slug]/home/HomeShell.tsx');
  const row = read('app/event/[slug]/ui/AttendeeListRow.tsx');
  assert.match(shell, /eventouchFrom: from/u, 'opening a screen records where it came from');
  assert.match(shell, /activeTab === "play" \? "play" : activeTab === "qr" \|\| activeTab === "application" \? "ticket" : null/u, 'a game opened from the hub comes from "play", the hub opened from the ticket comes from "ticket"');
  assert.match(shell, /openedFrom === "play"/u, 'back only returns to the hub when it really came from there');
  assert.match(shell, /activeTab === "play" && openedFrom === "ticket"/u, 'the hub opened from the mobile ticket goes back to the ticket');
  assert.match(shell, /\{ name: "모바일 티켓", moved: "모바일 티켓으로" \}/u, 'the ticket destination is named with its own particle');
  assert.match(shell, /aria-label=\{`\$\{backTarget\.moved\} 돌아가기`\}/u, 'the arrow is named after where it goes');
  assert.match(shell, /\$\{backTarget\.moved\} 이동할까요\?/u, 'the unsaved-work prompt names the same destination');
  assert.match(shell, /menuButtonRefs\.current\[row as Tab\]/u, 'focus returns to the game row that was opened');
  assert.match(shell, /menuButtonRefs\.current\[previous\] \?\? \(wasGame \? menuButtonRefs\.current\.play : null\) \?\? menuButtonRefs\.current\.qr/u, 'back on the home focus returns to the tile or row that opened the screen (the hub row, then the ticket tile, when it is gone)');
  const landing = read('app/event/[slug]/home/AttendeeHomeLanding.tsx');
  assert.match(landing, /buttonRef=\{menuButtonRef\}/u, 'the tiles and the extra rows hand their buttons to the shell');
  assert.match(shell, /지금 참여할 수 있는 항목이 없습니다\./u, 'an empty hub explains itself instead of drawing an empty card');
  assert.match(row, /forwardRef<HTMLButtonElement, RowProps>/u, 'the list row forwards its button ref');
});

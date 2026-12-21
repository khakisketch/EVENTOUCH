'use strict';

// Mobile top-menu navigation: the persistent bottom 행사/고객사 bar is gone,
// replaced by a small top "메뉴" disclosure with only the existing permitted
// destinations. These tests pin the approved unit: no bottom-bar markup or
// styles, header disclosure semantics with permission gates, closing rules,
// 44px floors, and no draft-guard bypass.
//
// Older bottom-bar presentation assertions live in web-slice-contract.test.cjs
// and stay owned by main; this file must not duplicate or edit them.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const webRequire = createRequire(path.join(__dirname, '../apps/web/package.json'));
const postcss = webRequire('postcss');

const ROOT = path.join(__dirname, '..');
const WEB = path.join(ROOT, 'apps/web');

function read(rel) {
  return fs.readFileSync(path.join(WEB, rel), 'utf8');
}

const shell = () => read('app/console/ConsoleShell.tsx');
const globalStyles = () => read('app/globals.css');

// Match exact selectors in their actual media scope, never the first media block.
function cssDeclarations(css, selector, media = null) {
  const matches = [];
  postcss.parse(css).walkRules((rule) => {
    if (!rule.selectors.includes(selector)) return;
    const scopes = [];
    for (let parent = rule.parent; parent; parent = parent.parent) {
      if (parent.type === 'atrule') scopes.unshift(parent.name + ' ' + parent.params);
    }
    const expected = selector === '.console-main'
      ? media ? ['layer eventouch-legacy', 'media ' + media] : ['layer eventouch-legacy']
      : media ? ['media ' + media] : [];
    if (JSON.stringify(scopes) === JSON.stringify(expected)) matches.push(rule);
  });
  assert.equal(matches.length, 1, selector + ' has one rule in ' + (media ?? 'the base scope'));
  return Object.fromEntries(matches[0].nodes.filter((node) => node.type === 'decl').map((node) => [node.prop, node.value]));
}

test('bottom bar markup is gone from the shell', () => {
  const source = shell();
  assert.doesNotMatch(source, /mobile-primary-nav/u);
  assert.doesNotMatch(source, /side-nav-single-root/u);
  assert.doesNotMatch(source, /workspace-events-link-mobile/u);
  assert.doesNotMatch(source, /workspace-clients-link-mobile/u);
});

test('top trigger is an icon-only hamburger disclosure with a stable name, not unicode', () => {
  const source = shell();
  assert.match(source, /console-global-trigger/u);
  // User asked for a recognizable hamburger instead of the text+chevron
  // look: the trigger carries no visible text, so the familiar "메뉴"
  // accessible name stays on the button itself for screen readers and
  // voice control. One authored bars icon morphs into an X through the
  // existing disclosure state, so no second chevron competes with it.
  assert.match(source, /aria-label="메뉴"/u);
  assert.doesNotMatch(source, /<span>메뉴<\/span>/u);
  assert.match(source, /console-global-trigger-bars/u);
  assert.doesNotMatch(source, /console-global-trigger-chevron/u);
  assert.doesNotMatch(source, /console-global-trigger-icon/u);
  assert.match(source, /aria-expanded=\{globalMenuOpen\}/u);
  assert.match(source, /aria-controls="console-global-menu"/u);
  assert.doesNotMatch(source, /[☰≡▾▼]/u);
});

test('dropdown is a plain nav disclosure reusing the existing link gates', () => {
  const source = shell();
  assert.match(source, /id="console-global-menu"/u);
  assert.match(source, /aria-label="주요 메뉴"/u);
  assert.match(source, /hidden=\{!globalMenuOpen\}/u);
  // Disclosure semantics: links in a labelled nav, never a menu/modal role.
  assert.doesNotMatch(source, /id="console-global-menu"[^>]*role="menu"/u);
  assert.doesNotMatch(source, /createPortal\(\s*<nav/u);
  assert.match(source, /renderEventsLink\("workspace-events-link-global", true\)/u);
  assert.match(source, /renderOrgList\("workspace-events-link-global", "workspace-clients-link-global", "workspace-team-link-global"\)/u);
  assert.match(source, /\{renderRailOpenLinks\(\)\}\s*<\/nav>/u, 'event screens close the drawer with the two new-tab links');
  // Rail C1 (2026-12-01): the phone's first item is 행사 as on the desktop; every label comes from the registry.
  // V3.3: on an event screen the first row is 「← 전체 행사」; on organization screens it is 행사 in the list.
  assert.match(source, /const label = back \? "전체 행사" : CONSOLE_PAGES\.events\.label;/u);
  assert.match(source, /<span className="console-nav-label">\{label\}<\/span>/u);
  assert.match(source, /<span className="console-nav-label">\{CONSOLE_PAGES\.clients\.label\}<\/span>/u);
  assert.match(source, /<span className="console-nav-label">\{CONSOLE_PAGES\.team\.label\}<\/span>/u);
  assert.doesNotMatch(source, /"행사 목록"/u);
  assert.equal(require('../apps/web/app/console/console-navigation.ts').CONSOLE_PAGES.events.label, '행사');
  // Active states travel with the reused renderers, including the
  // in-event "행사" parent meaning.
  assert.match(source, /aria-current=\{isHome \? "page" : isEventPath \? "location" : undefined\}/u);
  assert.match(source, /aria-current=\{isClients \? "page" : undefined\}/u);
});

test('trigger only exists for permitted destinations, never as a fallback', () => {
  const source = shell();
  assert.match(source, /showGlobalTrigger\s*=\s*canSeeEvents \|\| canSeeClients \|\| canManageTeam \|\|/u);
  assert.match(source, /\{showGlobalTrigger \? \(/u);
});

test('menu closes on arrival, never on click, so a guard cancel keeps state', () => {
  const source = shell();
  assert.match(source, /closest\("#rail-event-menu-search, #rail-event-menu-results \[data-event-menu-shortcut\]"\)/u, 'every result link that arrival removes hands focus back');
  assert.match(
    source,
    /globalFocusPendingRef\.current = false;\s*setGlobalMenuOpen\(false\);\s*const searchHadFocus = [^;]+;\s*closeRailSearch\(searchHadFocus\);\s*\}, \[pathname, organization\.context\?\.organizationId\]/su
  );
  // Links stay plain client-side Links: no onClick closer that could run
  // before the draft guard answers.
  const eventsRenderer = source.slice(
    source.indexOf('function renderEventsLink'),
    source.indexOf('function renderClientsLink')
  );
  // W38: renderRailOpenLinks sits in this range and holds one button (대형 화면 drawer), not a navigation link.
  const clientsRenderer = source.slice(
    source.indexOf('function renderClientsLink'),
    source.indexOf('function renderEventBranch')
  ).replace(source.slice(source.indexOf('function renderRailOpenLinks'), source.indexOf('function pageHref')), '')
    // 2026-12-21 owner: 메뉴에 모든 기능을 여닫기로 — the section header is a button whose onClick only toggles open/closed (no navigation); the links stay plain.
    .replace(source.slice(source.indexOf('function renderSections'), source.indexOf('const searchingMenu')), '');
  assert.doesNotMatch(eventsRenderer, /onClick/u);
  assert.doesNotMatch(clientsRenderer, /onClick/u);
});

test('event menu searches operator terms inside the existing visible page list', () => {
  const { EVENT_RAIL_PAGE_IDS, matchesEventMenu } = require('../apps/web/app/console/console-navigation.ts');
  const matches = (query) => EVENT_RAIL_PAGE_IDS.filter(id => matchesEventMenu(id, query));
  // v1.2 (2026-12-17): the menu is the proposal's rows, so a work word finds every row that holds it (문자 → the three 알림 메시지 rows).
  // 2026-12-21 owner: 메뉴를 codex 시안 8개로 — the 문자·알림톡 tabs run 발송 · 안내 문자 관리 · 대기 목록.
  assert.deepEqual(matches('문자'), ['messageCompose', 'messages', 'messageTemplates', 'messageScheduled']); // (A) 작성 is the first tab
  assert.deepEqual(matches('체크인'), ['operations']);
  // 참가자 화면 work (안내 QR, 디자인) lives under the 행사 페이지 row (attendeePage); the 공지사항 row also answers to the words 참가자 화면.
  assert.deepEqual(matches('안내 qr'), ['attendeePage']);
  assert.deepEqual(matches('참가자 화면'), ['attendeePage', 'content']); // 2026-12-21 owner: 메뉴를 codex 시안 8개로 — 행사 안내 페이지 tabs lead with 행사 페이지.
  // 2026-12-21 owner: 메뉴를 codex 시안 8개로 — 입장·퇴장 현황 also answers to 운영 현황 (its words 행사 운영 + 현황).
  assert.deepEqual(matches('운영 현황'), ['overview', 'operations']);
  assert.deepEqual(matches('출입 관리'), ['operations']);
  // 참여 프로그램 is no row any more: its word finds the seven program-kind rows.
  assert.deepEqual(matches('참여 프로그램'), ['programs', 'programsDraw', 'programsPoll', 'programsQuiz', 'programsQa', 'programsSurvey', 'programsPhoto', 'programsBoard']);
  assert.deepEqual(matches('없는 메뉴 예시'), []);
  assert.match(shell(), /isPageVisible\(id\) && matchesEventMenu\(id, query\)/u);
});

test('event menu finds intake and application-field destinations by the names operators see', () => {
  // V3.3 (2026-12-02): 참가 접수 → 참가자 › 참가 접수, 신청 항목·신청 양식 → 행사 페이지 › 신청 양식. Neither is a 행사 설정 section any more.
  // v1.2 (2026-12-17): both are one row, 참가자 양식 설정 (form); 참가 접수 is its second tab and is reached from that row's search.
  const { eventMenuShortcuts, matchesEventMenu } = require('../apps/web/app/console/console-navigation.ts');
  const search = (parent, query) => eventMenuShortcuts(parent, 'demo event', query).map(({ label, href, pageId }) => [label, href, pageId]);
  const registration = [['참가 접수', '/console/events/demo%20event/participants/registration', 'participantRegistration']];
  for (const query of ['참가 접수', '접수 정책', '접수 마감', '접수 열기', '정원', '승인 방식']) assert.deepEqual(search('form', query), registration, `form finds ${query}`);
  assert.deepEqual(search('participants', '참가 접수'), [], 'the roster does not offer the intake tab');
  // The row itself answers to the form words (it is the row, not a shortcut under another one).
  for (const query of ['신청 항목 편집', '신청 양식', '동의 문구']) assert.equal(matchesEventMenu('form', query), true, `참가자 양식 설정 finds ${query}`);
  assert.deepEqual(search('content', '신청 양식'), [], 'the content row no longer holds the form');
  assert.deepEqual(search('settings', '신청 항목 편집'), [], 'settings no longer offers the application fields');
  assert.deepEqual(search('settings', '참가 접수'), [], 'settings no longer offers the intake section');
  assert.deepEqual(search('participants', '신청 항목'), [], 'the roster is not where the form is edited');
  assert.deepEqual(search('settings', ''), []);
  // Review L3: the stage and the 사용 기능 section are reachable by the names operators use.
  // Reopened 2026-12-16 (AF6, owner 2026-12-14): the stage is changed in the overview's 「진행 단계」 card, so its names find 개요
  // (where the card is the top block), and 행사 설정 neither offers a stage section nor answers to the stage words.
  assert.deepEqual(search('settings', '행사 단계'), [], 'settings no longer offers the stage section');
  for (const query of ['행사 단계', '진행 단계', '단계 전환']) {
    assert.equal(matchesEventMenu('overview', query), true, `${query} finds 개요`);
    assert.equal(matchesEventMenu('settings', query), false, `${query} does not lead to 행사 설정`);
  }
  assert.deepEqual(search('settings', '운영 기능'), [['운영 기능', '/console/events/demo%20event/settings#settings-features', undefined]]);
  assert.equal(matchesEventMenu('settings', '운영 기능'), true, 'the settings page itself matches 사용 기능');
  assert.equal(matchesEventMenu('settings', '접수'), false, 'the settings row no longer answers to intake words');
  assert.deepEqual(eventMenuShortcuts('participants', undefined, '참가 접수'), []);
});

test('current-destination link closes the menu; guarded leaves stay open', () => {
  const source = shell();
   // Capture precedes Link's bubble handler. Safety must not depend on
   // delegated/native listener ordering: only the same pathname is handled;
   // different destinations remain entirely with the shared draft guard.
  assert.match(source, /onClickCapture=\{handleGlobalMenuNavigate\}/u);
  assert.equal(source.match(/onClickCapture=\{handleGlobalMenuNavigate\}/gu)?.length ?? 0, 1);
  assert.doesNotMatch(source, /onClick=\{handleGlobalMenuNavigate\}/u);
  assert.match(source, /function handleGlobalMenuNavigate\(event: React\.MouseEvent<HTMLElement>\)/u);
  // Normal unmodified primary clicks only; cancelled events are respected.
  assert.match(source, /event\.defaultPrevented \|\| event\.button !== 0/u);
  assert.match(source, /event\.metaKey \|\| event\.ctrlKey \|\| event\.shiftKey \|\| event\.altKey/u);
  assert.match(source, /closest\("a\[href\]"\)/u);
  // Different destinations are left for the guard plus the pathname effect.
  assert.match(source, /if \(url\.pathname !== window\.location\.pathname\) return;/u);
  // Same destination: no navigation arrives, so close here with focus back
  // on the trigger and no same-page scroll reset.
  assert.match(
    source,
    /function handleGlobalMenuNavigate[\s\S]*?event\.preventDefault\(\);\s*closeGlobalMenu\(true\)/u
  );
});

test('Escape restores trigger focus; leaving never steals focus', () => {
  const source = shell();
  assert.match(source, /function closeGlobalMenu\(restoreFocus = false\)/u);
  assert.match(
    source,
    /if \(event\.key === "Escape"\) \{\s*event\.preventDefault\(\);\s*closeGlobalMenu\(true\)/su
  );
  // Outside pointer closes without a focus restore.
  assert.match(
    source,
    /!globalTriggerRef\.current\?\.contains\(target\)\s*\)\s*\{\s*globalFocusPendingRef\.current = false;\s*setGlobalMenuOpen\(false\);\s*\}/su
  );
  // Non-modal focus leave: Tab exits and the popup must not cover the form.
  assert.match(source, /addEventListener\("focusin", onFocusIn\)/u);
  assert.match(source, /removeEventListener\("focusin", onFocusIn\)/u);
  // No Tab trap anywhere in the shell.
  assert.doesNotMatch(source, /["']Tab["']/u);
});

test('opening focuses the first permitted link unless a menu control already has focus', () => {
  const source = shell();
  assert.match(
    source,
    /const menu = globalMenuRef\.current;\s*if \(!menu \|\| menu\.hidden \|\| menu\.contains\(document\.activeElement\)\) return;\s*menu\.querySelector<HTMLElement>\("a\[href\]"\)\?\.focus\(\)/su
  );
});

test('desktop width closes the phone menu silently', () => {
  const source = shell();
  assert.match(source, /min-width:\s*769px/u);
});

test('account and global menus are mutually exclusive without a focus race', () => {
  const source = shell();
  assert.match(source, /function handleGlobalMenuTrigger\(\) \{/u);
  assert.match(source, /function handleOperatorMenuTrigger\(event[\s\S]*?setGlobalMenuOpen\(false\)/u);
  assert.match(source, /function handleGlobalMenuTrigger\(\) \{[\s\S]*?setOperatorMenuOpen\(false\)/u);
  // Reaching for the global trigger while the account menu is open closes
  // it without restoring to the account trigger, so the global first link
  // ends focused.
  assert.match(source, /isGlobalTrigger \? false : true/u);
});

test('no guard bypass: shell keeps the shared leave check and native routing', () => {
  const source = shell();
  assert.match(source, /useConsoleLeaveConfirmation/u);
  assert.match(source, /confirmLeave\(\)/u);
  assert.doesNotMatch(source, /location\.(assign|replace)\(/u);
  assert.doesNotMatch(source, /window\.location\.href\s*=/u);
  assert.doesNotMatch(source, /location\.href\s*=/u);
  // The account popover keeps the single portal; the global menu is inline.
  assert.equal(source.match(/createPortal\(/gu)?.length ?? 0, 1);
});

test('event map carries its own section label in the phone menu', () => {
  const source = shell();
  // The horizontal strip is gone: the menu names the current event and its
  // hubs, so the map reads as labelled sections, not bare links.
  assert.match(source, /renderMobileEventMenu\(\)/u);
  assert.match(source, /console-menu-section-label/u);
  assert.match(source, /현재 행사/u);
});

test('the phone menu keeps 행사 (or the organization list) on top and the new-tab links at the bottom around one scrolling middle', () => {
  const source = shell();
  const menu = source.slice(source.indexOf('id="console-global-menu"'), source.indexOf('</nav>', source.indexOf('id="console-global-menu"')));
  const order = ['renderEventsLink(', 'className="console-menu-scroll"', 'renderMobileEventMenu()', 'console-menu-more-button', '{renderRailOpenLinks()}'].map((part) => menu.indexOf(part));
  assert.ok(order.every((at, index) => at > (index ? order[index - 1] : -1)), `order ${order}`);
  assert.ok(menu.indexOf('console-menu-more-button') < menu.indexOf('</div>\n              {renderRailOpenLinks()}'), 'the 더 보기 cue stays inside the scrolling middle');
  const event = source.slice(source.indexOf('function renderMobileEventMenu'), source.indexOf('function renderEventBranch'));
  const parts = ['variant="drawer"', 'renderEventCard()', '<EventMenuSearch', 'id="mobile-event-menu-results"', '<RailIcon />', '{railLabel(pageId)}'].map((part) => event.indexOf(part));
  assert.ok(parts.every((at, index) => at > (index ? parts[index - 1] : -1)), `card, search, then icon and name rows ${parts}`);
  assert.doesNotMatch(event, /onDismiss/u, 'the phone keeps its always-visible search field');
  const css = globalStyles();
  assert.match(css, /\.console-global-menu\s*\{[^}]*display:\s*flex;\s*flex-direction:\s*column/su);
  assert.match(css, /\.console-menu-scroll\s*\{[^}]*flex:\s*1 1 auto;[^}]*overflow-y:\s*auto/su);
  assert.match(css, /\.console-menu-subitem\s*\{[^}]*min-height:\s*46px/su);
  assert.match(css, /\.console-menu-scroll:empty\s*\{\s*display:\s*none/su, 'screens without an event show no empty middle');
  assert.match(css, /\.console-global-menu \.console-rail-org\s*\{[^}]*display:\s*grid;[^}]*flex:\s*none;[^}]*gap:\s*0;/su, 'organization screens: one vertical list');
  assert.match(css, /\.console-global-menu \.console-rail-foot\s*\{[^}]*flex:\s*none;[^}]*border-top:\s*1px solid var\(--line\)/su, 'event screens: the new-tab links under a hairline');
});

test('bottom-bar styles are gone; ordinary bottom spacing stays', () => {
  const css = globalStyles();
  assert.doesNotMatch(css, /\.mobile-primary-nav/u);
  assert.doesNotMatch(css, /side-nav-single-root/u);
  assert.doesNotMatch(css, /72px/u);
  const phone = cssDeclarations(css, '.console-main', '(max-width: 768px)');
  assert.equal(phone.padding, 'var(--s5) var(--s4) calc(var(--s7) + env(safe-area-inset-bottom, 0px))', 'the roomier workspace retains bottom safe-area spacing without a fixed bottom bar');
  assert.equal(cssDeclarations(css, '.console-main').background, 'var(--workspace-ground)');
  assert.match(
    css,
    /scroll-padding-bottom:\s*calc\(var\(--s4\) \+ env\(safe-area-inset-bottom, 0px\)\)/u
  );
  // The two-row header height is unchanged, so the top offset is retained.
  assert.match(css, /scroll-padding-top:\s*calc\(var\(--s7\) \* 2/u);
});

test('header grid puts menu, brand and account on one row', () => {
  const css = globalStyles();
  assert.match(css, /"menu brand profile"/u);
  // W9 (2026-12-02): equal 44px side tracks keep the brand centred now that the menu button has no box.
  assert.match(css, /grid-template-columns:\s*44px minmax\(0,\s*1fr\) 44px/u);
  assert.match(css, /\.console-brand \.console-wordmark\s*\{[^}]*white-space:\s*nowrap/su);
});

test('trigger and popup stay phone-only in the dark sidebar voice', () => {
  const css = globalStyles();
  assert.match(css, /\.console-global-nav\s*\{\s*display:\s*none;\s*\}/u);
  assert.match(css, /\.console-global-trigger\s*\{[^}]*min-height:\s*44px/su);
  // The hamburger is an authored stroke icon, not a unicode glyph: it stays
  // recognizable at phone widths and inherits the trigger color.
  assert.match(css, /\.console-global-trigger-bars\s*\{[^}]*stroke:\s*currentColor/su);
  // W9 (2026-12-02, owner): icon only, no border or fill, 44px target, a slightly heavier round-capped stroke.
  // L3 (review): the negative start margin is derived, not a magic number: (target - icon) / 2 + bar x minus half the stroke.
  assert.match(css, /--menu-icon:\s*22px;[\s\S]*margin-inline-start:\s*calc\(-1 \* \(\(var\(--control-min-size\) - var\(--menu-icon\)\) \/ 2 \+ var\(--menu-icon\) \* \(4 - 1\.2\) \/ 24\)\);/u);
  assert.match(css, /\.console-global-trigger\s*\{[^}]*border:\s*0;[^}]*background:\s*transparent/su);
  assert.doesNotMatch(css, /\.console-global-trigger\s*\{[^}]*border:\s*1px/su);
  assert.match(css, /svg\.console-global-trigger-bars\s*\{[^}]*stroke-width:\s*2\.4[^}]*stroke-linecap:\s*round/su);
  assert.match(css, /\.console-global-menu\s*\{[^}]*z-index:\s*30/su);
  assert.match(css, /\.console-global-menu\s*\{[^}]*width:\s*min\(320px,\s*calc\(100vw - var\(--s5\)\)\)/su);
  assert.match(css, /\.console-global-menu\s*\{[^}]*max-height:\s*calc\(100svh - var\(--s7\) - var\(--s5\) - var\(--s2\)\)/su); // Reopened 2026-11-21 (owner: 메뉴 서랍 시안 A+B): the drawer fits the screen height.
  assert.match(css, /\.console-global-menu\s*\{[^}]*overflow-y:\s*auto/su);
  assert.match(css, /\.console-global-menu\s*\{[^}]*background:\s*var\(--nav\)/su);
  assert.match(css, /\.console-global-menu\[hidden\]\s*\{\s*display:\s*none/su);
  // v1.2 (2026-12-17): 24 rows under 7 group labels are one-column list rows (the 2-column 92px tiles of 2026-12-02 were about
  // 15 tile rows tall); the badge sits at the right end of the row.
  assert.match(css, /\.console-global-menu \.console-menu-subnav\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/su);
  assert.match(css, /\.console-global-menu \.console-menu-subitem\s*\{[^}]*min-height:\s*46px[^}]*flex-direction:\s*row/su);
  assert.match(css, /\.console-global-menu \.console-menu-subitem \.nav-badge\s*\{[^}]*margin-left:\s*auto/su);
  // 2026-12-02 owner: the phone drawer rows are 50px (roomier than the shared 44px floor, short enough to fit without the 더 보기 cue).
  assert.match(css, /\.console-global-menu \.console-nav-item\s*\{[^}]*min-height:\s*50px/su);
  // The shared 44px row floor for all console menu rows is untouched.
  assert.match(css, /\.console-nav-item\s*\{[^}]*min-height:\s*44px/su);
});

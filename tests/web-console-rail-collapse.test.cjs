'use strict';

// Desktop console rail: expanded on ordinary pages, collapsed on the live stage (/live), and the
// collapsed rail keeps every page as a familiar icon link (not a blank strip). Source checks only;
// the rendered rail needs a browser (see the rail gate in the live-focus plan).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..', 'apps', 'web', 'app');
const shell = fs.readFileSync(path.join(root, 'console', 'ConsoleShell.tsx'), 'utf8');
const nav = fs.readFileSync(path.join(root, 'console', 'console-navigation.ts'), 'utf8');
const css = fs.readFileSync(path.join(root, 'globals.css'), 'utf8');

test('the default rail width comes from the route during render and a choice stays inside its mode', () => {
  assert.match(shell, /const railDefaultCollapsed = currentPageId === "live"/u);
  assert.match(shell, /const railCollapsed = railChoice && railChoice\.base === railDefaultCollapsed \? railChoice\.collapsed : railDefaultCollapsed/u);
  assert.match(shell, /useEffect\(\(\) => \{ setRailChoice\(null\); \}, \[railDefaultCollapsed\]\)/u);
  assert.match(shell, /data-rail=\{railCollapsed \? "collapsed" : "expanded"\}/u);
  // 2026-12-21 owner: 메뉴에 모든 기능을 여닫기로 — the only storage is the section open/closed list; the rail width itself stays React state.
  assert.doesNotMatch(shell.replaceAll('eventouch:rail:open', ''), /sessionStorage|document\.cookie/u, 'no cookie or session storage');
  assert.equal((shell.match(/localStorage\.(?:get|set)Item\("eventouch:rail:open"/gu) ?? []).length, 2, 'localStorage holds only the section open list');
});

test('the toggle is a named disclosure that controls the rail menu and returns to the default on a mode change', () => {
  const toggle = shell.slice(shell.indexOf('className="console-rail-toggle"') - 120, shell.indexOf('onClick={toggleRail}') + 30);
  assert.match(toggle, /aria-label="사이드 메뉴"/u);
  assert.match(toggle, /tooltip=\{railCollapsed \? "메뉴 펼치기" : "메뉴 접기"\}/u);
  assert.match(toggle, /icon=\{<span className="console-rail-handle" aria-hidden="true" \/>\}/u);
  assert.match(toggle, /aria-expanded=\{!railCollapsed\}/u);
  assert.match(toggle, /aria-controls="console-rail-nav"/u);
  assert.match(shell, /<nav ref=\{desktopNavRef\} className="side-nav desktop-side-nav" id="console-rail-nav"/u);
  assert.match(shell, /function toggleRail\(\) \{\s*setEventMenuQuery\(""\);\s*setRailSearchOpen\(false\);/u, 'a menu search never stays applied to a rail that hides its field');
});

test('the toggle is a round handle on the rail edge that the rail cannot clip and never raises over the page', () => {
  assert.equal((shell.match(/className="console-rail-toggle"/gu) ?? []).length, 1);
  assert.ok(shell.indexOf('className="console-rail-toggle"') < shell.indexOf('<aside'), 'outside the clipping rail, ahead of it in tab order');
  const handle = css.slice(css.indexOf('/* Console rail collapse'));
  const rule = /\.console-shell \.console-rail-toggle \{\s*position: fixed;([^}]*)\}/u.exec(handle)?.[1] ?? '';
  assert.match(rule, /z-index: 9;/u, 'above page sticky bars, below popovers (20+) and dialogs');
  assert.match(rule, /top: calc\(var\(--s2\) \+ var\(--rail-brand\) \/ 2 - 22px\);/u, 'centred on the logo row');
  assert.match(rule, /left: calc\(var\(--rail-width\) - 22px\);/u, 'centred on the rail edge in both widths');
  assert.match(rule, /width: 44px;[^}]*height: 44px;/u, '44px hit area');
  assert.match(handle, /\.console-rail-handle \{[^}]*width: 28px;\s*height: 28px;[^}]*border-radius: 50%;\s*background: var\(--paper\);/u, '28px visible circle');
  assert.match(handle, /\.console-shell\[data-rail="collapsed"\] \.console-rail-handle::before \{[^}]*rotate\(225deg\)/u, 'the chevron points the other way when collapsed');
  assert.match(handle, /\.console-shell \.console-rail-toggle:focus-visible \{\s*outline: 0 !important;/u, 'one focus ring, not a second one around the hit area');
  assert.match(handle, /\.console-rail-toggle:focus-visible \.console-rail-handle \{\s*outline: 3px solid var\(--focus\);/u);
  assert.match(handle, /body:has\(\.dialog-backdrop, dialog\[open\]\) \.console-rail-toggle \{\s*visibility: hidden;/u);
  assert.match(css, /\.console-shell \{\s*display: grid;[^}]*--rail-width: 240px;\s*grid-template-columns: var\(--rail-width\) minmax\(0, 1fr\);/u);
  assert.match(css, /\.console-sidebar,\s*\.console-rail-toggle,\s*\.console-topbar,\s*\.console-footer \{\s*display: none !important;/u, 'never printed');
});

test('every visible rail page has an icon and the collapsed rail renders the same links', () => {
  // v1.2 (2026-12-17): the rail rows are the proposal's seven groups (EVENT_MENU_GROUPS, read from the menu module); every row has an icon
  // in menu-icons.tsx, and the collapsed rail shows the same links, icon alone.
  const menu = require('../apps/web/app/console/console-navigation.ts');
  const icons = fs.readFileSync(path.join(root, 'console', 'menu-icons.tsx'), 'utf8');
  // 2026-12-21 owner: 메뉴를 codex 시안 8개로 — 행사 페이지 now opens the 행사 안내 페이지 section.
  assert.equal(menu.EVENT_MENU_GROUPS.find((group) => group.id === 'guide').items[0], 'attendeePage');
  assert.doesNotMatch(nav, /EVENT_PINNED_PAGE_IDS/u, 'no pinned row any more');
  assert.equal(menu.EVENT_RAIL_PAGE_IDS.length, 29); // 2026-12-21 owner: (A) 문자 작성·라이브 이벤트 전체 목록도 탭 (→ 28); 2026-12-22 라이브 진행 → 라이브 이벤트 현황, 전광판 장면 탭 (→ 29)
  for (const id of menu.EVENT_RAIL_PAGE_IDS) assert.match(icons, new RegExp(`\\b${id}:`, 'u'), `rail page ${id} needs an icon`);
  assert.match(shell, /\{RailIcon \? <RailIcon \/> : null\}<span className="console-nav-label">\{railLabel\(pageId\)\}<\/span>\{renderPageBadges\(pageId\)\}/u, 'icon, name and badge live in the one existing link');
  assert.equal((shell.match(/desktop-side-nav/gu) ?? []).length, 1, 'no second desktop link set for the collapsed rail');
  // The rail itself is never inert; only the route content being left after a confirmed draft leave is (2026-12-08).
  assert.doesNotMatch(shell.replace('className="console-route-content" inert={leaving}', ''), /\binert\b/u);
});

test('collapsed styles are desktop-only, keep labels for assistive technology and show the badge as a dot', () => {
  const block = css.slice(css.indexOf('/* Console rail collapse'));
  assert.match(css, /\.console-shell \.console-rail-toggle,\s*\.console-shell \.console-rail-search,\s*\.console-rail-tip \{\s*display: none;\s*\}\s*@media \(min-width: 769px\)/u, 'phone: no handle, no rail search button, no tip; the desktop rules come after');
  const desktop = block.slice(block.indexOf('@media (min-width: 769px)'));
  assert.match(desktop, /\.console-shell\[data-rail="collapsed"\] \{\s*grid-template-columns: 64px minmax\(0, 1fr\)/u);
  assert.match(desktop, /\.console-shell\[data-rail="collapsed"\] \.console-nav-label[^{]*\{[^}]*clip-path: inset\(50%\)/u);
  assert.match(desktop, /\.console-nav-item \.nav-badge,\s*\.console-shell\[data-rail="collapsed"\] \.console-event-count \{[^}]*width: var\(--s2\)[^}]*font-size: 0/u);
  assert.doesNotMatch(css, /\.console-workspace-link svg[^{]*\{[^}]*display: none/u, 'page icons show beside the names and alone on the collapsed rail');
  assert.match(shell, /\{railSearchOpen && !railCollapsed \? \(\s*<div id="rail-event-menu-search">/u, 'the collapsed rail renders no search field');
  assert.match(shell, /\{showCurrentEvent && !railCollapsed \? \(\s*<ProductButton\s*ref=\{railSearchTriggerRef\}/u, 'and no magnifier');
  assert.match(desktop, /\.console-brand \.console-wordmark \{\s*font-size: 0;/u, 'the logo collapses to its first letter without leaving the link name');
  assert.match(desktop, /\.console-wordmark::first-letter \{\s*font-size: 25px;/u);
  assert.match(desktop, /\.console-brand-row > \.console-brand \{\s*flex: 0 0 34px;/u, 'the logo link stops before the handle hit area (42px)');
  assert.match(desktop, /\.console-shell\[data-rail="collapsed"\] \.console-rail-open-mark \{\s*display: none;/u, 'the two new-tab links keep their icon alone');
  assert.doesNotMatch(desktop, /> span:not\(/u, 'ProductLink wraps children in a display: contents span');
  assert.doesNotMatch(desktop, /\.console-nav-item[^{]*\{[^}]*display: none/u, 'collapsed links stay visible');
  assert.doesNotMatch(desktop, /\.side-nav[^{]*\{[^}]*display: none/u);
  assert.equal(css.slice(0, css.indexOf('/* Console rail collapse')).includes('data-rail="collapsed"'), false, 'no collapsed rule outside the desktop block');
});

test('the reduced label shows beside the icon on hover and focus without becoming a second accessible name', () => {
  assert.match(shell, /data-rail-tip=\{railLabel\(pageId\)\}/u);
  assert.match(shell, /aside\.addEventListener\("focusin", show\)/u, 'keyboard focus shows the tip like hover');
  assert.match(shell, /aside\.addEventListener\("focusout", hide\)/u);
  assert.match(shell, /<span className="console-rail-tip" aria-hidden="true"/u);
  assert.match(shell, /if \(!aside \|\| !railCollapsed\) return;/u, 'the expanded rail never listens or shows a tip');
});

test('the collapsed rail ignores a stale menu search, drops its tip on scroll and resets the open switcher', () => {
  assert.match(shell, /const railItems = !railCollapsed && railSearchOpen \? matchingItems : itemsForQuery\(""\)/u);
  // 2026-12-21 owner: the rail lists the 8 sections (or, while searching, the matching pages) from railItems; the phone menu keeps its search.
  assert.match(shell, /renderSections\(railItems\.groups, "rail"\)/u);
  assert.match(shell, /aside\.addEventListener\("scroll", hide, true\)/u);
  // 2026-12-21 owner: the event card left the rail for the top bar (variant "bar"), so a width change has no card to remount.
  assert.doesNotMatch(shell, /className="nav-event-card"/u);
  assert.match(shell, /variant="bar"/u);
  assert.match(shell, /<\/div>\s*\{\/\*[^\n]*\*\/\}\s*\{railCollapsed && railTip \? \(\s*<span className="console-rail-tip"/u, 'the tip lives in the existing <body> portal, outside the sticky rail');
  assert.equal(shell.match(/createPortal\(/gu).length, 1);
});

test('행사 설정 is the last row of the one menu list: no pinned block and no group named like its only link', () => {
  assert.doesNotMatch(shell, /data-nav-pinned|console-rail-pinned|role="group" aria-label="행사 설정"/u);
  assert.equal((shell.match(/role="group" aria-label="행사 메뉴"/gu) || []).length, 1, 'one group holds every menu row, 행사 설정 included');
});

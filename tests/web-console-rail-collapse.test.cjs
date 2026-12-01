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
  assert.doesNotMatch(shell, /localStorage|sessionStorage|document\.cookie/u, 'no storage: the choice is React state only');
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
  // Reopened 2026-12-01 (메뉴 8개): one flat list of rail pages.
  const hubs = [...nav.match(/EVENT_RAIL_PAGE_IDS[^=]*= \[([^\]]*)\]/u)[1].matchAll(/"(\w+)"/gu)].map((id) => id[1]);
  const hidden = [...nav.match(/RAIL_HIDDEN_PAGE_IDS[^=]*= \[([^\]]*)\]/u)[1].matchAll(/"(\w+)"/gu)].map((id) => id[1]);
  const icons = shell.slice(shell.indexOf('const RAIL_ICONS'), shell.indexOf('// Menu intent'));
  // Reopened 2026-12-01: the pinned 행사 설정 row is a rail item too (collapsed rail shows its icon).
  const pinned = [...nav.match(/EVENT_PINNED_PAGE_IDS[^=]*= \[([^\]]*)\]/u)[1].matchAll(/"(\w+)"/gu)].map((id) => id[1]);
  assert.deepEqual(pinned, ['settings']);
  const visible = [...hubs, ...pinned].filter((id) => !hidden.includes(id));
  assert.equal(visible.length, 8, 'seven rail items and the pinned 행사 설정 make the eight menu items');
  for (const id of visible) assert.match(icons, new RegExp(`\\b${id}:`, 'u'), `rail page ${id} needs an icon`);
  assert.match(shell, /\{RailIcon \? <RailIcon \/> : null\}<span className="console-nav-label">\{railLabel\(pageId\)\}<\/span>\{renderPageBadges\(pageId\)\}/u, 'icon, name and badge live in the one existing link');
  assert.equal((shell.match(/desktop-side-nav/gu) ?? []).length, 1, 'no second desktop link set for the collapsed rail');
  assert.doesNotMatch(shell, /\binert\b/u);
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
  assert.match(desktop, /\.console-shell\[data-rail="collapsed"\] \.console-rail-org \{\s*grid-auto-flow: row;/u, 'organization links stack');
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
  assert.match(shell, /const railPinned = !railCollapsed && railSearchOpen \? matchingPinned : pinnedForQuery\(""\)/u, 'the pinned 행사 설정 row follows the same rule');
  assert.match(shell, /\{renderRailPages\(railItems\.pages\)\}/u, 'only the rail lists from railItems; the phone menu keeps its search');
  assert.match(shell, /aside\.addEventListener\("scroll", hide, true\)/u);
  assert.match(shell, /<div key=\{railCollapsed \? "collapsed" : "expanded"\} className="nav-event-card"/u, 'a width change remounts the card, closing its switcher panel');
  assert.match(shell, /<\/div>\s*\{\/\*[^\n]*\*\/\}\s*\{railCollapsed && railTip \? \(\s*<span className="console-rail-tip"/u, 'the tip lives in the existing <body> portal, outside the sticky rail');
  assert.equal(shell.match(/createPortal\(/gu).length, 1);
});

test('the pinned 행사 설정 row is a divider block, not a group named like its only link (review L2)', () => {
  const shell = fs.readFileSync(path.join(__dirname, '..', 'apps', 'web', 'app', 'console', 'ConsoleShell.tsx'), 'utf8');
  assert.equal((shell.match(/data-nav-pinned="settings"/gu) || []).length, 2, 'rail and phone menu keep a stable hook');
  assert.doesNotMatch(shell, /role="group" aria-label="행사 설정"/u);
});

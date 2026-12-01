'use strict';

// Console rail C1 (owner mockup 2026-12-01, design-review/console-rail-card-20261201.html):
// order, logo row with the on-demand menu search, window-height row rhythm, and the pinned
// 고객사 | 팀·권한 row. Source contracts; scripts/web-event-switcher-audit.cjs drives the browser.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const app = path.join(__dirname, '..', 'apps', 'web', 'app');
const read = (...parts) => fs.readFileSync(path.join(app, ...parts), 'utf8');
const shell = read('console', 'ConsoleShell.tsx');
const search = read('console', 'console-ui', 'EventMenuSearch.tsx');
const css = read('globals.css');
const tokens = read('tokens.css');
const switcherCss = read('console', 'console-ui', 'event-switcher.module.css');

const aside = shell.slice(shell.indexOf('<aside'), shell.indexOf('</aside>'));

test('top to bottom: logo row, 행사, the scrolling card and menu, the pinned organization row, the account', () => {
  const order = [
    'className="console-brand-row"', 'className="console-rail-search"', 'id="console-rail-nav"', 'renderEventsLink("workspace-events-link")',
    'className="console-rail-scroll">{renderEventBranch(', 'renderOrgLinks("workspace-clients-link", "workspace-team-link")', 'className="sidebar-bottom"',
  ].map((part) => aside.indexOf(part));
  assert.ok(order.every((at, index) => at > (index ? order[index - 1] : -1)), `order ${order}`);
  const branch = shell.slice(shell.indexOf('function renderEventBranch'), shell.indexOf('const organizationPermissionSummary'));
  const parts = ['className="nav-event-card"', '<EventMenuSearch', 'id="rail-event-menu-results"'].map((part) => branch.indexOf(part));
  assert.ok(parts.every((at, index) => at > (index ? parts[index - 1] : -1)), 'card, opened search, then the work groups');
});

test('the menu search opens from a magnifier on event screens only and Escape closes it back to the button', () => {
  const button = aside.slice(aside.indexOf('{showCurrentEvent && !railCollapsed ? ('), aside.indexOf('</div>', aside.indexOf('className="console-rail-search"')));
  assert.match(button, /aria-label="메뉴 찾기"/u);
  assert.match(button, /aria-expanded=\{railSearchOpen\}/u);
  assert.match(button, /aria-controls="rail-event-menu-search"/u);
  assert.match(button, /onClick=\{\(\) => \(railSearchOpen \? closeRailSearch\(\) : setRailSearchOpen\(true\)\)\}/u);
  assert.match(shell, /function closeRailSearch\(restoreFocus = false\) \{\s*setEventMenuQuery\(""\);\s*setRailSearchOpen\(false\);\s*if \(restoreFocus\) railSearchTriggerRef\.current\?\.focus\(\);/u);
  assert.match(shell, /onDismiss=\{\(\) => closeRailSearch\(true\)\}/u);
  assert.match(aside, /if \(event\.key !== "Escape" \|\| event\.defaultPrevented \|\| !railSearchOpen\) return;\s*event\.preventDefault\(\);\s*closeRailSearch\(true\);/u, 'Escape from a result or the card closes it too');
  assert.match(search, /if \(openedOnDemand\) input\.current\?\.focus\(\);/u, 'the opened field takes focus');
  assert.match(search, /if \(event\.key === "Escape" && \(query \|\| onDismiss\)\) \{\s*event\.preventDefault\(\);\s*event\.stopPropagation\(\);\s*onChange\(""\);\s*onDismiss\?\.\(\);/u);
  // The button keeps the 44px product action floor; the row's right padding keeps it off the handle.
  assert.doesNotMatch(css, /\.console-rail-search[^{]*\{[^}]*min-(?:width|height|inline-size|block-size)/u);
  assert.match(css, /\.console-brand-row \{[^}]*padding-inline: var\(--s3\) var\(--rail-space-roomy\); \}/u);
});

test('고객사 | 팀·권한 follow their permissions: both split the row, one fills it, none leaves no row', () => {
  const org = shell.slice(shell.indexOf('function renderOrgLinks'), shell.indexOf('function pageHref'));
  assert.match(org, /return canSeeClients \|\| canManageTeam \? \(\s*<div className="console-rail-org" role="group" aria-label="조직 메뉴">\s*\{renderClientsLink\(clientsLinkId\)\}\s*\{renderTeamLink\(teamLinkId\)\}\s*<\/div>\s*\) : null;/u);
  assert.match(shell, /function renderClientsLink\(id: string\) \{\s*return canSeeClients \? \(/u);
  assert.match(shell, /function renderTeamLink\(id: string\) \{\s*return canManageTeam \? \(/u);
  assert.match(shell, /aria-current=\{isTeam \? "page" : undefined\}/u);
  assert.match(css, /\.console-rail-org \{ display: grid; flex: none; grid-auto-columns: minmax\(0, 1fr\); grid-auto-flow: column;[^}]*border-top: 1px solid var\(--side-line\); \}/u);
});

test('행사 설정 shares one footer row with the organization links, icon above name', () => {
  assert.match(shell, /<div className="console-rail-foot">\s*\{showCurrentEvent && eventId && !pinnedInList \? renderRailPinned\(\) : null\}\s*\{renderOrgLinks\("workspace-clients-link", "workspace-team-link"\)\}\s*<\/div>/u);
  assert.match(css, /\.console-rail-foot \{ display: flex;[^}]*border-top: 1px solid var\(--side-line\); \}/u);
  assert.match(css, /\.console-rail-foot > \.console-rail-org:has\(> :only-child\) \{ flex-grow: 1; \}/u);
  assert.match(css, /\.console-rail-foot \.console-nav-item \{ flex-direction: column;[^}]*min-height: var\(--rail-org\);/u);
  assert.match(css, /\.console-shell\[data-rail="collapsed"\] \.console-rail-foot \{\s*flex-direction: column;/u);
});

test('a precise pointer gets 41, 37 or 32px rows by window height; touch keeps 44px', () => {
  assert.match(css, /\.console-shell \{ --rail-brand: 50px; --rail-row: 44px; --rail-org: 44px; \}/u);
  assert.match(css, /@media \(min-width: 769px\) and \(min-height: 900px\) \{\s*\.console-shell \{ --rail-brand: 56px; \}/u);
  assert.match(css, /@media \(min-width: 769px\) and \(pointer: fine\) \{\s*\.console-shell \{ --rail-row: 37px; --rail-org: 44px; \}/u);
  assert.match(css, /@media \(min-width: 769px\) and \(pointer: fine\) and \(min-height: 900px\) \{\s*\.console-shell \{ --rail-row: 41px; --rail-org: 48px; \}/u);
  assert.match(css, /@media \(min-width: 769px\) and \(pointer: fine\) and \(max-height: 789px\) \{\s*\.console-shell \{ --rail-row: 32px; \}/u);
  assert.match(css, /\.console-sidebar \.side-nav \.console-nav-item \{[^}]*min-height: var\(--rail-row\);/u);
});

test('mockup values: 25px logo on the icon line, brand-orange current icon, rounded event card, colours as tokens', () => {
  assert.match(css, /\.console-brand \.console-wordmark \{ font-size: 25px; font-weight: 800; letter-spacing: -0\.04em; line-height: 1; \}/u);
  assert.match(css, /\.console-brand-row \{[^}]*height: var\(--rail-brand\);[^}]*padding-inline: var\(--s3\)/u);
  assert.match(css, /\.console-sidebar \.side-nav \.console-nav-item\.active svg \{ color: var\(--brand\); \}/u);
  assert.doesNotMatch(css, /\.console-nav-item\.active::before/u, 'the selected row is a tint, without the old left bar');
  assert.match(switcherCss, /\.root\[data-variant="rail"\] \.trigger,\s*\.root\[data-variant="drawer"\] \.trigger \{[^}]*border-radius: var\(--r-event-card\);\s*background: var\(--side-card\);/u);
  for (const [name, value] of [['--side-card', '#1C1E23'], ['--side-item', '#C3C7CE'], ['--side-label', '#8B919B'], ['--r-event-card', '14px']]) {
    assert.match(tokens, new RegExp(`${name}: ${value};`, 'u'));
  }
});

'use strict';

// Console rail C1 (owner mockup 2026-12-01, design-review/console-rail-card-20261201.html; V3.3 2026-12-02):
// order, logo row with the on-demand menu search, window-height row rhythm, the organization list on organization
// screens and the two new-tab links closing event screens. Source contracts; scripts/web-event-switcher-audit.cjs
// drives the browser.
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

test('top to bottom: logo row, 행사, the scrolling card and menu, the two new-tab links, the account', () => {
  const order = [
    'className="console-brand-row"', 'className="console-rail-search"', 'id="console-rail-nav"', 'renderEventsLink("workspace-events-link", true)',
    'className="console-rail-scroll">{renderEventBranch(', '{renderRailOpenLinks()}', 'className="sidebar-bottom"',
  ].map((part) => aside.indexOf(part, part === 'className="console-brand-row"' || part === 'className="console-rail-search"' ? 0 : aside.indexOf('id="console-rail-nav"')));
  assert.ok(order.every((at, index) => at > (index ? order[index - 1] : -1)), `order ${order}`);
  const branch = shell.slice(shell.indexOf('function renderEventBranch'), shell.indexOf('const organizationPermissionSummary'));
  // 2026-12-21 owner: no event card in the rail (it is the top bar's event name now): the opened search, then the 8 sections.
  const parts = ['<EventMenuSearch', 'id="rail-event-menu-results"'].map((part) => branch.indexOf(part));
  assert.ok(parts.every((at, index) => at > (index ? parts[index - 1] : -1)), 'opened search, then the sections');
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

test('organization screens list 행사 · 고객사 · 팀·권한 vertically by permission; event screens draw no such foot', () => {
  const org = shell.slice(shell.indexOf('function renderOrgList'), shell.indexOf('function renderRailOpenLinks'));
  assert.match(org, /return canSeeEvents \|\| canSeeClients \|\| canManageTeam \? \(\s*<div className="console-nav-group console-rail-org" role="group" aria-label="조직 메뉴">\s*\{renderEventsLink\(eventsLinkId\)\}\s*\{renderClientsLink\(clientsLinkId\)\}\s*\{renderTeamLink\(teamLinkId\)\}\s*<\/div>\s*\) : null;/u);
  assert.match(shell, /function renderClientsLink\(id: string\) \{\s*return canSeeClients \? \(/u);
  assert.match(shell, /function renderTeamLink\(id: string\) \{\s*return canManageTeam \? \(/u);
  assert.match(shell, /aria-current=\{isTeam \? "page" : undefined\}/u);
  // Event screens keep the 행사 link alone on top; the org list stands in only where there is no event.
  assert.match(shell, /\{isEventPath \? renderEventsLink\("workspace-events-link", true\) : renderOrgList\("workspace-events-link", "workspace-clients-link", "workspace-team-link"\)\}/u);
  assert.doesNotMatch(shell, /renderOrgLinks|renderRailPinned|EVENT_PINNED_PAGE_IDS/u, 'no foot of 고객사 · 팀·권한 and no pinned 행사 설정 any more');
  assert.match(css, /\.console-rail-org \{ flex: none; \}/u);
  assert.doesNotMatch(css, /grid-auto-flow: column/u, 'the organization row of two cells is gone');
});

test('event screens end with 참가자 페이지 열기 (new tab) and 대형 화면 (control drawer), the second only while 대형 화면 is on', () => {
  const links = shell.slice(shell.indexOf('function renderRailOpenLinks'), shell.indexOf('function pageHref'));
  assert.match(links, /if \(!showCurrentEvent \|\| !eventId \|\| !slug\) return null;/u);
  assert.match(links, /const screenOn = eventFeatures\.includes\("screen"\);/u);
  assert.match(links, /row\("참가자 페이지 열기", <AttendeePageIcon \/>, `\/event\/\$\{encodeURIComponent\(slug\)\}`, "_blank", "noopener noreferrer"\)/u);
  // W38: 대형 화면은 새 탭 링크가 아니라 조작 드로어를 여는 한 줄이다(관객 창 링크는 드로어 안).
  assert.match(links, /\{screenOn \? <button type="button" className="console-nav-item console-rail-open" aria-haspopup="dialog" data-rail-tip="대형 화면"/u);
  assert.match(links, /eventouch:open-screen-control/u);
  assert.match(links, /\{label\}<span className="sr-only"> \(새 탭\)<\/span>/u);
  assert.match(links, /data-rail-tip=\{`\$\{label\} \(새 탭\)`\}/u, 'the collapsed rail tooltip says it opens a new tab');
  // Only READY, LIVE and ENDED events have public pages: before that each row is disabled with its reason, never a dead link.
  assert.match(links, /\["READY", "LIVE", "ENDED"\]\.includes\(eventMeta\?\.stage \?\? ""\)/u);
  assert.match(links, /<button type="button" className="console-nav-item console-rail-open" aria-disabled="true"[^>]*title=\{reason\}>/u);
  assert.match(links, /행사 준비를 마친 뒤 열 수 있습니다\./u);
  // L3a (C-11): an archived event gets its own reason instead of the 'prepare first' one.
  assert.match(links, /eventMeta\?\.stage === "ARCHIVED" \? "보관된 행사의 참가자 페이지는 열 수 없습니다\."/u);
  assert.doesNotMatch(links, /postCommand|display\.set|fetch\(/u, 'opening is navigation, not a broadcast command');
  assert.match(css, /\.console-rail-foot \{ display: grid; flex: none; gap: 0;[^}]*border-top: 1px solid var\(--side-line\); \}/u);
  assert.match(css, /\.console-sidebar \.side-nav \.console-rail-foot \.console-nav-item \{ min-height: var\(--rail-row\);/u);
  assert.match(css, /\.console-shell\[data-rail="collapsed"\] \.console-rail-open-mark \{\s*display: none;/u);
});

test('a precise pointer gets 52, 48, 44 or 36px rows by window height (2026-12-02: roomier, measured); touch keeps 44px', () => {
  assert.match(css, /\.console-shell \{ --rail-brand: 50px; --rail-row: 44px; \}/u);
  assert.match(css, /@media \(min-width: 769px\) and \(min-height: 900px\) \{\s*\.console-shell \{ --rail-brand: 56px; \}/u);
  assert.match(css, /@media \(min-width: 769px\) and \(pointer: fine\) \{\s*\.console-shell \{ --rail-row: 44px; \}/u);
  assert.match(css, /@media \(min-width: 769px\) and \(pointer: fine\) and \(min-height: 790px\) \{\s*\.console-shell \{ --rail-row: 48px; \}/u);
  assert.match(css, /@media \(min-width: 769px\) and \(pointer: fine\) and \(min-height: 900px\) \{\s*\.console-shell \{ --rail-row: 52px; \}/u);
  assert.match(css, /@media \(min-width: 769px\) and \(pointer: fine\) and \(max-height: 659px\) \{\s*\.console-shell \{ --rail-row: 36px; \}/u);
  assert.match(css, /\.console-sidebar \.side-nav \.console-nav-item \{[^}]*min-height: var\(--rail-row\);/u);
});

test('mockup values: a logo that clears the search button on the icon line, brand-orange current icon, rounded event card, colours as tokens', () => {
  assert.match(css, /\.console-brand \.console-wordmark \{ font-size: 19px; font-weight: 800; letter-spacing: -0\.04em; line-height: 1; \}/u);
  assert.match(css, /\.console-brand-row \{[^}]*height: var\(--rail-brand\);[^}]*padding-inline: var\(--s3\)/u);
  assert.match(css, /\.console-sidebar \.side-nav \.console-nav-item\.active svg \{ color: var\(--brand\); \}/u);
  assert.doesNotMatch(css, /\.console-nav-item\.active::before/u, 'the selected row is a tint, without the old left bar');
  assert.match(switcherCss, /\.root\[data-variant="rail"\] \.trigger,\s*\.root\[data-variant="drawer"\] \.trigger \{[^}]*border-radius: var\(--r-event-card\);\s*background: var\(--side-card\);/u);
  for (const [name, value] of [['--side-card', '#1C1E23'], ['--side-item', '#C3C7CE'], ['--side-label', '#8B919B'], ['--r-event-card', '14px']]) {
    assert.match(tokens, new RegExp(`${name}: ${value};`, 'u'));
  }
});

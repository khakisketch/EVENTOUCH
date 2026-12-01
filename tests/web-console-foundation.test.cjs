'use strict';

// Shared console foundation contract: the navigation registry and the
// reusable frame (page, toolbar, sections, actions, feedback, section nav,
// dialog) that parallel page migrations build on. These assertions pin the
// exact cross-page API; domain copy and workspace behavior stay in the
// page workspaces and their own tests.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const webRequire = createRequire(path.join(__dirname, '../apps/web/package.json'));
const postcss = webRequire('postcss');

const ROOT = path.join(__dirname, '..');
const WEB = path.join(ROOT, 'apps/web');
const UI = path.join(WEB, 'app/console/console-ui');

function readWeb(rel) {
  return fs.readFileSync(path.join(WEB, rel), 'utf8');
}

function readUi(name) {
  return fs.readFileSync(path.join(UI, name), 'utf8');
}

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

function quotedList(block) {
  return [...block.matchAll(/"([^"]+)"/gu)].map((match) => match[1]);
}

const HOOK_CALL = /\buse(?:State|Effect|Memo|Callback|Ref|Id)\s*\(/u;

test('navigation registry covers all seventeen menu pages as metadata only', () => {
  const nav = readWeb('app/console/console-navigation.ts');

  const unionBlock = nav.match(/export type ConsolePageId =([\s\S]*?);/u);
  assert.ok(unionBlock, 'ConsolePageId union is exported');
  assert.deepEqual(quotedList(unionBlock[1]), [
    'events', 'clients', 'team', 'overview', 'participants', 'participantImport',
    'messages', 'operations', 'live', 'programs', 'draws', 'photos', 'content',
    'attendeePage', 'rewards', 'settings', 'reports', 'analysis',
  ]);

  // Reopened 2026-12-01 (메뉴 8개): the menu, the page title and the links use one name per item;
  // 행사 페이지 is the name of both screens under that item (안내 내용 / 화면 디자인).
  const labels = {
    events: '행사', clients: '고객사', team: '팀·권한', overview: '개요',
    participants: '참가자', participantImport: '명단 가져오기', messages: '메시지',
    operations: '현장 관리', live: '현장 모드', programs: '참여 프로그램', draws: '추첨·투표',
    photos: '현장 사진', content: '행사 페이지', attendeePage: '행사 페이지',
    rewards: '경품 지급', settings: '행사 설정', reports: '결과 보고서', analysis: '기간 분석',
  };
  for (const [id, label] of Object.entries(labels)) {
    const scope = ['events', 'clients', 'team'].includes(id) ? 'organization' : 'event';
    assert.match(nav, new RegExp(`${id}: \\{ label: "${label}", title: "[^"]+", scope: "${scope}"`, 'u'), `${id} maps label/title/scope`);
  }

  assert.doesNotMatch(nav, /^import /mu, 'registry stays a pure module');
  assert.doesNotMatch(nav, /\/api\//u, 'registry holds routes, not data fetching');
});

test('navigation exposes rail order, root ids and existing routes', () => {
  const nav = readWeb('app/console/console-navigation.ts');

  // Reopened 2026-12-01 (MVP 운영 단순화, 메뉴 8개): one flat rail list with no group labels, 행사 설정 pinned below it.
  // The flat page list derives from the rail list and the pinned row.
  assert.match(nav, /export const EVENT_PAGE_IDS: readonly ConsolePageId\[\] = \[\.\.\.EVENT_RAIL_PAGE_IDS, \.\.\.EVENT_PINNED_PAGE_IDS\];/u, 'the rail list owns the order, the pinned row closes it');
  assert.ok(nav.includes('EVENT_PINNED_PAGE_IDS: readonly ConsolePageId[] = ["settings"]'), '행사 설정 is the one pinned page');
  assert.deepEqual(
    quotedList(nav.match(/EVENT_RAIL_PAGE_IDS: readonly ConsolePageId\[\] = \[([\s\S]*?)\];/u)[1]),
    ['overview', 'participants', 'messages', 'content', 'programs', 'operations', 'reports'],
    'seven rail items plus the pinned 행사 설정 make the eight menu items',
  );
  assert.doesNotMatch(nav, /EVENT_HUBS|ConsoleHub|consoleHubForPage/u, 'the group labels are gone');
  // Screens under a rail item have no item of their own; 현장 모드 keeps its route but is on no menu.
  assert.deepEqual(
    quotedList(nav.match(/RAIL_HIDDEN_PAGE_IDS: readonly ConsolePageId\[\] = \[([\s\S]*?)\];/u)[1]).sort(),
    ['analysis', 'attendeePage', 'draws', 'live', 'participantImport', 'photos', 'rewards'],
  );
  assert.doesNotMatch(nav, /pageId === "draws"/u);

  const mainIds = nav.match(/export const MAIN_PAGE_IDS: readonly ConsolePageId\[\] = \[([\s\S]*?)\];/u);
  assert.ok(mainIds, 'MAIN_PAGE_IDS is exported');
  assert.deepEqual(quotedList(mainIds[1]), ['events', 'clients']);

  assert.match(nav, /export function consolePageHref\(pageId: ConsolePageId, eventId\?: string\): string \| undefined/u);
  assert.match(nav, /if \(!id\) return undefined;/u, 'event pages without an id yield no link');
  assert.match(nav, /encodeURIComponent\(id\)/u);
  for (const route of [
    '"/console"', '"/console/clients"', '"/console/team"',
    '`${base}/participants/import`', '`${base}/messages`', '`${base}/operations`',
    '`${base}/programs`', '`${base}/draws`', '`${base}/photos`',
    '`${base}/content`', '`${base}/page`', '`${base}/rewards`',
    '`${base}/settings`', '`${base}/reports`',
  ]) {
    assert.ok(nav.includes(route), `href covers ${route}`);
  }
  assert.match(nav, /case "overview":\s*\n\s*return base;/u);

  assert.match(nav, /export function resolveConsolePage\(pathname: string\): ConsolePageResolution \| null/u);
  assert.match(nav, /split\(\/\[\?#\]\//u, 'query strings and hashes are ignored');
  assert.match(nav, /decodeURIComponent\(eventMatch\[1\]\)/u);
  assert.match(nav, /if \(segments\.length === 1\)/u, 'single-segment routes classify exactly');
  assert.match(nav, /segments\.length === 2 && segments\[0\] === "participants" && segments\[1\] === "import"/u, 'only the known import child classifies');
  assert.match(nav, /case "page":\s*\n\s*return \{ pageId: "attendeePage", eventId \};/u);
  assert.match(nav, /participantImport → participants/u, 'rail parent is caller-derived');
  assert.doesNotMatch(nav, /startsWith\("import\/"\)/u, 'no prefix matching like import-bogus');
});

test('console frame shares one title, context link and body rhythm', () => {
  const page = readUi('ConsolePage.tsx');

  for (const prop of [
    'pageId: ConsolePageId;', 'eventId?: string;', 'eventName?: string;',
    'back?: ConsolePageBack;', 'badges?: ReactNode;', 'headerActions?: ReactNode;', 'titleAddon?: ReactNode;', 'titleSwitch?: ReactNode;', 'toolbar?: ReactNode;',
    'feedback?: ReactNode;', 'sectionNav?: ReactNode;',
    'children: ReactNode;', 'className?: string;',
  ]) {
    assert.ok(page.includes(prop), `ConsolePage exposes ${prop}`);
  }
  assert.doesNotMatch(page, /width\?:/u, 'pages choose no arbitrary width');
  assert.doesNotMatch(page, HOOK_CALL, 'frame stays hook-free');
  assert.doesNotMatch(page, /meta\?: ReactNode|afterHeader/u, 'the frame takes no date meta and no slot under the header (2026-12-01)');
  // Reopened 2026-12-01 (공통 부분 일관성): only the entered screens pass one back link above the title; the rail owns all other navigation.
  assert.match(page, /\bback=\{back\}/u, 'the one back link of an entered screen reaches the header');

  assert.match(page, /CONSOLE_PAGES\[pageId\]/u, 'menu title comes from the registry');
  assert.match(page, /title=\{title \?\? page\.title\}/u, 'nested task title falls back to the registered menu title');
  assert.match(page, /badges=\{badges\}/u, 'shared header state passes through to the header badges slot');
  assert.doesNotMatch(page, /consolePageHref|contextLink|parentContext|행사 \//u, 'no breadcrumb row: the rail owns event navigation');
  assert.match(page, /eventName=\{trimmedName\}/u, 'the plain event name goes to the header for phones');
  assert.match(page, /<div className=\{styles\.pageFlow\}>\{children\}<\/div>/u, 'body shares one gap');
  assert.doesNotMatch(page, /ProductLink/u, 'the frame renders no links of its own');

  const css = readUi('console-ui.module.css');
  const frame = cssDeclarations(css, '.page');
  assert.equal(frame.width, '100%');
  assert.equal(frame['max-width'], 'var(--web-content-max)');
  assert.equal(frame['min-width'], '0');
  // Reopened 2026-12-01 (owner: 화면을 전체적으로 안 쓴다): the cap rose 1360 -> 1680px, and beyond it the page centers in the work surface instead of leaving a one-sided gap.
  assert.equal(frame['margin-inline'], 'auto', 'beyond the cap the workspace centers instead of leaving a one-sided gap');
  assert.match(readWeb('app/tokens.css'), /--workspace-max: 1680px;/u, 'the console content cap is 1680px');
  assert.equal(cssDeclarations(readWeb('app/globals.css'), '.console-main').background, 'var(--workspace-ground)');
});

test('toolbar, section nav and form actions render only what they are given', () => {
  const toolbar = readUi('ConsoleToolbar.tsx');
  for (const prop of ['filters?: ReactNode;', 'actions?: ReactNode;', 'selection?: ReactNode;', 'children?: ReactNode;']) {
    assert.ok(toolbar.includes(prop), `ConsoleToolbar exposes ${prop}`);
  }
  assert.match(toolbar, /if \(!filters && !actions && !selection && !children\) return null;/u, 'no placeholder rows');
  assert.match(toolbar, /\{selection \? <div className=\{styles\.toolbarSelection\}>/u, 'selection owns a conditional row');
  // Reopened 2026-11-21: the slots carry data-console-toolbar markers so a workbench can
  // flatten them into one grid row on phones (명단 시안 A).
  assert.match(toolbar, /<div className=\{styles\.toolbarFilters\}( data-console-toolbar="filters")?>/u);
  assert.match(toolbar, /<div className=\{styles\.toolbarActions\}( data-console-toolbar="actions")?>/u);
  assert.doesNotMatch(toolbar, HOOK_CALL);

  const nav = readUi('ConsoleSectionNav.tsx');
  assert.match(nav, /items: readonly ConsoleSectionNavItem\[\];/u);
  assert.match(nav, /if \(!items\.length\) return null;/u, 'empty nav keeps no dead space');
  assert.match(nav, /href=\{`#\$\{item\.id\}`\}/u, 'native anchors to existing heading ids');
  assert.match(nav, /aria-label=\{label \?\? "섹션 바로가기"\}/u);
  assert.match(nav, /mode === "tabs"/u);
  assert.match(nav, /role="tablist"/u);

  const actions = readUi('ConsoleFormActions.tsx');
  assert.match(actions, /children: ReactNode;/u);
  assert.match(actions, /note\?: ReactNode;/u);
  assert.match(actions, /align\?: "end" \| "between";/u);
  assert.match(actions, /align = "end"/u);
  assert.match(actions, /styles\.formActionsBetween/u);
  assert.doesNotMatch(actions, /onSubmit|fetch\(|commandId/u, 'layout only: no write semantics');
  assert.doesNotMatch(actions, HOOK_CALL);
});

test('feedback and section surfaces reuse tokens with stable semantics', () => {
  const feedback = readUi('ConsoleFeedback.tsx');
  assert.match(feedback, /"success" \| "error" \| "warning" \| "info"/u);
  assert.match(feedback, /<ProductNotice kind=\{kind\} id=\{id\}>\{children\}<\/ProductNotice>/u);
  assert.match(feedback, /id\?: string;/u);
  assert.doesNotMatch(feedback, HOOK_CALL);

  const css = readUi('console-ui.module.css');
  for (const [kind, token] of [
    ['Success', '--success-soft'], ['Error', '--danger-soft'],
    ['Warning', '--warning-soft'], ['Info', '--info-soft'],
  ]) {
    assert.match(css, new RegExp(`\\.feedback${kind}\\s*\\{[^}]*${token}`, 'su'), `feedback ${kind} reuses its token`);
  }

  const section = readUi('ConsoleSection.tsx');
  assert.match(section, /surface\?: "plain" \| "panel";/u);
  assert.match(section, /width\?: "full" \| "form";/u);
  assert.match(section, /surface = "plain"/u);
  assert.match(section, /width = "full"/u);
  assert.match(section, /<div className=\{styles\.sectionBody\}>\{children\}<\/div>/u);
  assert.doesNotMatch(section, HOOK_CALL);
  // Self-contained panels lift onto paper; a form caps the whole editing
  // unit, so its heading and controls share the same bounded workspace.
  const panel = cssDeclarations(css, '.sectionPanel');
  assert.equal(panel.padding, 'var(--s5)');
  assert.equal(panel.border, '1px solid var(--line)');
  assert.equal(panel['border-radius'], 'var(--radius-card)');
  assert.equal(panel.background, 'var(--paper)');
  const form = cssDeclarations(css, '.sectionForm');
  assert.equal(form.width, '100%');
  assert.equal(form['max-width'], 'var(--web-reading-max)');
  assert.equal(cssDeclarations(css, '.sectionForm > :global(.astryx-section) > .sectionBody')['max-width'], 'none');
  assert.equal(cssDeclarations(css, '.sectionPanel', '(max-width: 768px)').padding, 'var(--s4)');

  const header = readUi('ConsolePageHeader.tsx');
  assert.match(header, /eventName\?: string;/u);
  assert.doesNotMatch(header, /context\?: ReactNode|styles\.pageContext/u, 'no breadcrumb row above the title');
  // Reopened 2026-12-01: wide screens hide the title of a rail- or switch-named page (CSS only; the h1 stays in the DOM) and draw one top row with no rule under it.
  assert.match(header, /railNamed\?: boolean;/u);
  assert.match(header, /data-rail-named=\{railNamed \? "true" : undefined\}/u);
  assert.match(css, /@media \(min-width: 769px\)\s*\{[^@]*\.pageHeader\[data-rail-named\] h1\s*\{[^}]*clip-path: inset\(50%\)/u, 'the h1 is visually hidden, not removed');
  const topRow = cssDeclarations(css, '.pageHeader[data-rail-named]', '(min-width: 769px)');
  assert.equal(topRow['border-bottom'], '0', 'no rule under the one top row');
  assert.equal(topRow['min-height'], '44px', 'every top row starts at the same height');
  assert.equal(cssDeclarations(css, '.pageSubline', '(min-width: 769px)').display, 'none', 'no event line beside the rail');
  assert.match(css, /\.pageHeader\[data-rail-named\]:not\(\[data-title-addon\]\):not\(:has\(\.pageActions, \.pageBadges, \.pageSwitch:not\(:empty\)\)\)/u, 'a header with no chip, badges, switch or actions collapses');
  const visible = header.slice(header.indexOf('const classNames'));
  const order = [
    visible.indexOf('className={styles.backLink}'),
    visible.indexOf('<Heading level={1}>{title}</Heading>'),
    visible.indexOf('styles.pageMeta'),
  ];
  assert.ok(order.every((position) => position >= 0));
  assert.deepEqual(order, [...order].sort((a, b) => a - b), 'optional back stays first; the phone event name leads the meta line under the title');
  const frame = readUi('ConsolePage.tsx');
  // Reopened 2026-12-01 (공통 부분 일관성): every screen but the entered ones (and 현장 모드) is named by the rail or its view switch.
  assert.match(frame, /const ENTERED_PAGE_IDS: readonly ConsolePageId\[\] = \["participantImport", "draws", "live"\];/u);
  assert.match(frame, /const railNamed = !title && !ENTERED_PAGE_IDS\.includes\(pageId\);/u, 'screens named by the rail or a view switch hide their title on wide screens');
  assert.match(frame, /railNamed=\{railNamed\}/u);
  // Removed 2026-12-01 (review L7): the wide-screen "hide the whole header" switch (phoneHeaderOnly / data-phone-only) had no user left.
  assert.doesNotMatch(frame, /phoneHeaderOnly|phoneOnly/u);
  assert.doesNotMatch(header, /phoneOnly|data-phone-only/u);
  assert.doesNotMatch(readUi('console-ui.module.css'), /data-phone-only/u);
  assert.doesNotMatch(header, HOOK_CALL);
});

test('dialog owns chrome only, with safe focus handling and busy gating', () => {
  const dialog = readUi('ConsoleDialog.tsx');

  assert.match(dialog, /"use client";/u);
  for (const prop of [
    'title: string;', 'titleId?: string;', 'description?: ReactNode;',
    'descriptionId?: string;',
    'onClose: () => void;', 'busy?: boolean;', 'canClose?: () => boolean;',
    'initialFocusRef?: RefObject<HTMLElement | null>;',
    'children: ReactNode;', 'footer?: ReactNode;', 'wide?: boolean;',
  ]) {
    assert.ok(dialog.includes(prop), `ConsoleDialog exposes ${prop}`);
  }

  assert.match(dialog, /role="dialog"\s+aria-modal=\{docked \? undefined : true\}\s+aria-labelledby=\{headingId\}/u);
  assert.match(dialog, /aria-describedby=\{description \? descriptionElementId : undefined\}/u, 'safety copy stays associated');
  assert.match(dialog, /descriptionId \?\? `\$\{headingId\}-description`/u, 'deterministic description id');
  assert.match(dialog, /id=\{descriptionElementId\}/u);
  assert.match(dialog, /tabIndex=\{-1\}/u);
  assert.match(dialog, /isVisible\(/u, 'tab trap skips hidden controls');
  assert.match(dialog, /if \(!items\.length\) \{/u, 'empty tabbable set still traps');
  assert.match(dialog, /const outside = active === dialog \|\| !\(active instanceof Node && dialog\.contains\(active\)\);/u, 'container and outside focus wrap');
  assert.match(dialog, /function requestClose\(\) \{/u, 'one guarded close path');
  assert.match(dialog, /if \(busyRef\.current\) return;/u, 'Escape and backdrop wait while busy');
  assert.match(dialog, /if \(canCloseRef\.current && !canCloseRef\.current\(\)\) return;/u, 'synchronous dismissal gate');
  assert.match(dialog, /requestCloseRef\.current\(\);/u, 'Escape uses the guarded path');
  assert.match(dialog, /if \(!docked && event\.target === event\.currentTarget\) requestClose\(\);/u, 'backdrop uses the guarded path');
  assert.match(dialog, /!requested\.matches\(":disabled"\)/u, 'initial focus skips disabled controls');
  assert.match(dialog, /document\.body\.style\.overflow = "hidden";/u);
  assert.match(dialog, /document\.body\.style\.overflow = previousOverflow;/u);
  assert.match(dialog, /previouslyFocused && previouslyFocused\.isConnected/u, 'focus restores only when connected');
  assert.match(dialog, /className=\{docked \? styles\.inspectorPanel : drawer \? `dialog \$\{styles\.drawerPanel\}` : stage \? `dialog \$\{styles\.stagePanel\}` : wide \? `dialog \$\{styles\.dialogWide\}` : "dialog"\}/u);
  assert.match(dialog, /presentation\?: "modal" \| "inspector" \| "drawer" \| "stage";/u, 'drawer and stage are modal presentations: same trap, Escape and scroll lock');
  assert.match(dialog, /<div className="dialog-actions">\{footer\}<\/div>/u);
  assert.match(dialog, /useSyncExternalStore\(subscribeWideViewport/u, 'responsive presentation uses the current viewport snapshot');
  assert.doesNotMatch(dialog, /commandId/i, 'no idempotency ownership');
});

test('shared body patterns export stable classes without duplicating controls', () => {
  const css = readUi('console-ui.module.css');
  for (const name of [
    'formStack', 'formGrid', 'field', 'checkRow', 'collection',
    'recordRow', 'recordMain', 'recordMeta', 'recordActions',
    'empty', 'tableWrap',
  ]) {
    assert.match(css, new RegExp(`\\.${name}\\s*\\{`, 'u'), `.${name} is exported`);
  }

  assert.doesNotMatch(css, /^\.button[\s,{]/mu, 'no local .button class to mismatch the global one');
  assert.doesNotMatch(css, /(^|\s)(input|select|textarea|button)\s*\{/mu, 'controls keep their global height and color rules');

  for (const name of ['pageFlow', 'pageHeader', 'section', 'statePanel']) {
    assert.match(css, new RegExp(`\\.${name}\\s*\\{`, 'u'), `existing .${name} export stays compatible`);
  }
  const header = readUi('ConsolePageHeader.tsx');
  assert.match(header, /formatConsoleEventMeta/u);
  assert.match(header, /actions\?: ReactNode;/u);
  const section = readUi('ConsoleSection.tsx');
  assert.match(section, /density\?: "default" \| "compact";/u);
  assert.match(section, /divider\?: boolean;/u);

  assert.match(css, /@media \(max-width: 768px\)/u);
  assert.match(css, /@media \(max-width: 1024px\)/u);
  const mobileHeader = cssDeclarations(css, '.pageHeader', '(max-width: 768px)');
  assert.equal(mobileHeader['column-gap'], 'var(--s3)');
  assert.equal(mobileHeader['padding-bottom'], 'var(--s4)');
  // Phones: title, event name, view switch, badges, then buttons; two or more buttons (or the 참여 프로그램 group) drop under the rest.
  for (const selector of [
    '.pageHeader:has(.pageActions > :nth-child(n+2):not(:global(.sr-only), :global(.astryx-tooltip), template))',
    '.pageHeader:has(.pageActions > :global(.console-header-group))',
  ]) {
    const rule = cssDeclarations(css, selector, '(max-width: 768px)');
    assert.equal(rule['grid-template-columns'], 'minmax(0, 1fr)');
    assert.equal(rule['grid-template-areas'], '"back" "title" "meta" "switch" "badges" "actions"');
  }
  assert.equal(cssDeclarations(css, '.pageIdentity h1')['white-space'], 'nowrap', 'the title never wraps');
  assert.doesNotMatch(css, /\.pageContext|\.contextLink|"context"/u, 'the breadcrumb row and its grid area are gone');
  assert.equal(cssDeclarations(css, '.pageSubline', '(min-width: 769px)').display, 'none', 'the event name shows on phones only');
  assert.doesNotMatch(css, /max-width:\s*680px/u, 'no orphan 680px header breakpoint');

  for (const name of [
    'toolbar', 'sectionNav', 'formActions',
    'pageActions', 'sectionAction', 'recordActions',
  ]) {
    assert.match(css, new RegExp(`@media print\\s*\\{[\\s\\S]*?\\.${name}`, 'u'), `.${name} hides in print`);
  }
  assert.match(css, /@media print[\s\S]*?:global\(\.dialog-backdrop\)/u, 'mounted dialogs stay out of printed pages');
  assert.doesNotMatch(css, /\.sectionBody\s*\{[^}]*display:\s*none/su, 'section bodies always print');
  assert.doesNotMatch(css, /\.tableWrap\s*\{[^}]*display:\s*none/su, 'tables always print');
});

test('toolbar responsive composition keeps actions on the first control row', () => {
  const css = readUi('console-ui.module.css');

  assert.match(css, /\.toolbarMain\s*\{[^}]*align-items:\s*flex-start/su, 'actions ride the first row, never float centered');
  assert.match(css, /\.toolbarFilters\s*>\s*\*\s*\{[^}]*flex:\s*1 1 200px/su, 'filters wrap from a readable neutral basis');
  assert.doesNotMatch(css, /\.toolbarFilters\s*>\s*:first-child/u, 'a positional assumption must not squeeze a later search');
  assert.match(css, /@media \(max-width: 1024px\)\s*\{[^}]*\.toolbarFilters\s*\{[^}]*flex-basis:\s*100%/su, 'full-row filters kept at 1024');
  assert.match(css, /\.toolbarFilters\s*>\s*\[data-toolbar-span="full"\]\s*\{[^}]*flex-basis:\s*100%/su, 'callers explicitly identify full-row filters');
  assert.match(css, /\.toolbarSelection\s*\{[^}]*min-height:\s*44px/su, 'selection row keeps touch height');
  assert.doesNotMatch(css, /\.toolbar\w*\s*\{[^}]*[{;]\s*height:/su, 'no fixed control heights in toolbar rules');
  assert.doesNotMatch(css, /(^|[\s{;])width:\s*\d+px/um, 'no per-page magic pixel widths');
});

// Reopened 2026-12-01 (owner: 공통 부분 일관성; docs/design-decisions.md C6, C7, C9): the common-header contract that
// is easy to break by accident, pinned from source.
test('common header contract: entered screens, refresh hint, phone title row, chip placement', () => {
  const css = readUi('console-ui.module.css');
  const wsDir = 'app/console/events/[id]/';
  // C6: 명단 가져오기 and 신청 항목 carry one back link with the plain name; the old header-right buttons are gone.
  assert.match(readWeb(wsDir + 'participants/import/ImportWizard.tsx'), /label: "참가자"/u);
  const fields = readWeb(wsDir + 'settings/fields/FieldsWorkspace.tsx');
  assert.match(fields, /back=\{\{ href: `[^`]*\/settings#settings-intake`, label: "행사 설정" \}\}/u);
  for (const file of ['settings/fields/FieldsWorkspace.tsx', 'participants/import/ImportWizard.tsx', 'draws/DrawsWorkspace.tsx']) {
    assert.doesNotMatch(readWeb(wsDir + file), /참가 접수로|참여 프로그램 관리 →/u, `${file} has no header-right back button`);
  }
  assert.match(readUi('ConsolePageHeader.tsx'), /<span aria-hidden="true">‹<\/span>/u, 'the "‹" mark is decoration, not part of the link name');
  // C7: 기간 분석 draws no check-time text; the refresh button's tooltip says it.
  const analysis = readWeb(wsDir + 'analysis/PeriodAnalysisWorkspace.tsx');
  assert.doesNotMatch(analysis, /조회 <\/span>|updatedLabel|console-header-inline/u);
  assert.match(analysis, /<ConsoleRefreshButton label="새로고침" hint=\{`마지막 조회 /u);
  // C9: the 44px phone title row applies only to headers that have a view switch (행사 목록 keeps its first event on the first phone screen).
  const phone = [];
  postcss.parse(css).walkAtRules('media', (media) => {
    if (media.params !== '(max-width: 768px)') return;
    media.walkRules((rule) => { if (/min-height: 44px|line-height: 44px/u.test(rule.toString()) && /pageIdentity h1|pageTitleGroup/u.test(rule.selector)) phone.push(rule.selector); });
  });
  assert.ok(phone.length >= 1);
  for (const selector of phone) assert.match(selector, /^\.pageHeader:has\(\.pageSwitch:not\(:empty\)\) /u, `${selector} is scoped to headers with a view switch`);
  // The title is one line that ends in an ellipsis instead of running under the buttons.
  const h1 = cssDeclarations(css, '.pageIdentity h1');
  assert.equal(h1['white-space'], 'nowrap');
  assert.equal(h1['text-overflow'], 'ellipsis');
  assert.equal(h1.overflow, 'hidden');
  // Chip placement: tabs first on wide screens, with the chip drawn twice so keyboard order equals visual order; no order trick.
  assert.doesNotMatch(css, /\.pageSwitch\s*\{[^}]*order:\s*-1/u);
  assert.equal(cssDeclarations(css, '.pageChipAfter').display, 'none', 'phones hide the wide-screen copy');
  assert.equal(cssDeclarations(css, '.pageHeader[data-rail-named] .pageChipTitle', '(min-width: 769px)').display, 'none', 'wide screens hide the title-group copy');
  assert.equal(cssDeclarations(css, '.pageHeader[data-rail-named] .pageChipAfter', '(min-width: 769px)').display, 'flex');
  // The 36px switch segments are for precise pointers only (the rail's rule); touch keeps 44px.
  assert.match(readUi('console-view-switch.module.css'), /@media \(min-width: 769px\) and \(hover: hover\) and \(pointer: fine\)\s*\{\s*\.switch:not\(\[data-roomy="true"\]\) \.segment\s*\{[^}]*min-height: 36px/u);
  // 현장 관리 (the desk screens) opts out of the slim segment: 44px on every pointer.
  assert.match(readUi('ConsoleViewSwitch.tsx'), /ariaLabel="현장 관리 화면" roomy/u);
  assert.match(readUi('ConsoleViewSwitch.tsx'), /data-roomy=\{roomy \? "true" : undefined\}/u);
});

// Reopened 2026-12-02 (owner: 상태 알약·글자 링크 통일, docs/design-decisions.md D3): an action link on its own line is brand-text,
// bold, no resting underline, with an arrow (› or ↗). Pinned for the ones that used to be ink-underlined or grey.
test('stand-alone action links share one shape: brand-text, no resting underline, arrow', () => {
  const ws = 'app/console/events/[id]/';
  const decl = (file, selector) => cssDeclarations(readWeb(ws + file), selector);
  // Every link rule says `text-decoration: none` outright (a missing declaration would let a browser or a later rule
  // underline it) and spaces its arrow with the one --s1 gap.
  for (const [file, selector] of [
    ['content/content-preview.module.css', '.expand'],
    ['page/attendee-guide-qr.module.css', '.openLink'],
    ['content/content.module.css', '.crumb'],
    ['event-overview-board.module.css', '.stepLink'],
    ['event-overview-board.module.css', '.trendLink'],
  ]) {
    const rule = decl(file, selector);
    assert.equal(rule.color, 'var(--brand-text)', `${file} ${selector} is brand text`);
    assert.equal(rule['text-decoration'], 'none', `${file} ${selector} says no resting underline`);
    assert.equal(rule.gap, 'var(--s1)', `${file} ${selector} spaces its icon or arrow with --s1`);
  }
  assert.equal(decl('event-overview.module.css', '.rosterGo').gap, 'var(--s1)');
  assert.equal(decl('event-overview.module.css', '.rosterGo').color, 'var(--brand-text)');
  assert.match(readWeb(ws + 'programs/programs.module.css'), /\.stepLink \{ gap: var\(--s1\);/u);
  assert.match(readWeb(ws + 'operations/desk-poster.module.css'), /\.openLink \{[^}]*gap: var\(--s1\);[^}]*color: var\(--brand-text\);[^}]*text-decoration: none; \}/u);
  // The arrow is a bare decorative glyph: the space comes from the gap, not from a typed space.
  assert.match(readWeb(ws + 'content/ContentPhonePreview.tsx'), /크게 보기<span aria-hidden="true">›<\/span><\/button>/u, 'the arrow is decoration; the button name stays 크게 보기');
  assert.match(readWeb(ws + 'programs/EventLifecycle.tsx'), /<span aria-hidden="true">›<\/span><\/ProductLink>/u);
  assert.match(readWeb(ws + 'page/AttendeeGuideQr.tsx'), /행사 안내 페이지 열기<ExternalLinkIcon \/>/u);
  assert.match(readWeb(ws + 'operations/DeskPoster.tsx'), /접수 화면 열어 보기<ExternalLinkIcon \/>/u);
  const overview = readWeb(ws + 'EventOverview.tsx');
  for (const label of ['단계 설정', '기간 분석 보기', '명단 보기']) assert.ok(overview.includes(`${label}<span aria-hidden="true">›</span>`), `${label} ends in an arrow`);
  assert.doesNotMatch(overview + readWeb(ws + 'programs/EventLifecycle.tsx') + readWeb(ws + 'content/ContentPhonePreview.tsx'), /<span aria-hidden="true"> ›<\/span>/u, 'no typed space before an arrow');
});

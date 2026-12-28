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
// v1.2 (2026-12-17): the menu is one pure module; names, order and routes are read from it, not spelled again here.
const menu = require('../apps/web/app/console/console-navigation.ts');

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

test('navigation registry covers every menu page as metadata only', () => {
  const nav = readWeb('app/console/console-navigation.ts');

  const unionBlock = nav.match(/export type ConsolePageId =([\s\S]*?);/u);
  assert.ok(unionBlock, 'ConsolePageId union is exported');
  // v1.2 (2026-12-17): the union grew with the proposal rows and the thin routes; the registry must hold exactly the ids of the union.
  const unionIds = quotedList(unionBlock[1]);
  assert.deepEqual([...unionIds].sort(), Object.keys(menu.CONSOLE_PAGES).sort(), 'every page id has a registry entry and no entry is extra');
  for (const id of ['events', 'clients', 'team', 'overview', 'participants', 'participantRegistration', 'participantImport', 'messages', 'messageCompose', 'operations', 'live', 'programs', 'booths', 'draws', 'photos', 'content', 'attendeePage', 'form', 'rewards', 'settings', 'reports', 'analysis']) {
    assert.ok(unionIds.includes(id), `${id} keeps its page id`);
  }

  // v1.2 (2026-12-17): a menu row's name is its registry label (the oracle test spells the proposal's words), so the menu, the page
  // title and the links use one name per row. Pages that are not rows keep their own plain names, spelled here.
  const labels = {
    events: '행사', clients: '고객사', team: '팀·권한',
    // 2026-12-22 owner (2차): 라이브 이벤트의 하위 화면은 줄이 없는 설정 화면이다(이름은 그대로).
    programsScene: '전광판 장면', programsDraw: '럭키드로우', programsPoll: '투표/설문', programsQuiz: '퀴즈', programsQa: 'Q&A', programsSurvey: '만족도 평가', screensStatus: '실시간 화면 보기',
    participantRegistration: '참가 접수', participantImport: '명단 가져오기', messageCompose: '문자(알림톡) 발송',
    live: '현장 모드', programs: '라이브 이벤트', draws: '경품 추첨', drawsRoulette: '모바일 룰렛', drawsLucky: '럭키 번호', drawsVote: '팀 투표', rewards: '경품 지급', analysis: '기간 분석',
  };
  for (const pageId of menu.EVENT_RAIL_PAGE_IDS) labels[pageId] = menu.railLabel(pageId);
  for (const [id, label] of Object.entries(labels)) {
    const scope = ['events', 'clients', 'team'].includes(id) ? 'organization' : 'event';
    const escaped = label.replace(/[()/]/gu, '\\$&');
    assert.match(nav, new RegExp(`${id}: \\{ label: "${escaped}", title: "[^"]+", (?:description: "[^"]+", )?scope: "${scope}"`, 'u'), `${id} maps label/title/scope`);
  }

  assert.doesNotMatch(nav, /^import /mu, 'registry stays a pure module');
  assert.doesNotMatch(nav, /\/api\//u, 'registry holds routes, not data fetching');
});

test('navigation exposes rail order, root ids and existing routes', () => {
  const nav = readWeb('app/console/console-navigation.ts');

  // v1.2 (2026-12-17): the rail list is the proposal's seven groups flattened (EVENT_MENU_GROUPS owns names and order; the oracle
  // test spells them). The old flat 8-item list and its pinned page are gone; the flat page list is still the rail list.
  assert.match(nav, /export const EVENT_PAGE_IDS: readonly ConsolePageId\[\] = EVENT_RAIL_PAGE_IDS;/u, 'the rail list owns the order');
  assert.match(nav, /export const EVENT_RAIL_PAGE_IDS: readonly ConsolePageId\[\] = EVENT_MENU_GROUPS\.flatMap\(\(group\) => group\.items\);/u, 'the rows are the groups flattened');
  assert.doesNotMatch(nav, /EVENT_PINNED_PAGE_IDS/u, 'no pinned page any more');
  assert.equal(menu.EVENT_MENU_GROUPS.length, 8); // 2026-12-21 owner: 메뉴를 codex 시안 8개로
  assert.equal(menu.EVENT_RAIL_PAGE_IDS.length, 22); // 2026-12-25 owner: 스탬프 완주 경품·부스 지도 줄 (→ 22). 2026-12-22 owner (2차): 라이브 이벤트는 현황 한 줄, 하위 화면은 현황 카드의 「설정」
  assert.doesNotMatch(nav, /EVENT_HUBS|ConsoleHub|consoleHubForPage/u, 'the old hub groups are gone');
  // Pages that exist and resolve but have no menu row of their own: each lives under a row (railPageFor) or under none.
  assert.deepEqual(
    quotedList(nav.match(/RAIL_HIDDEN_PAGE_IDS: readonly ConsolePageId\[\] = \[([\s\S]*?)\];/u)[1]).sort(),
    // 2026-12-22 owner (2차): 라이브 이벤트의 설정 화면(목록·종류별·장면·실시간 화면 보기)도 줄이 없다.
    ['analysis', 'drawsVote', 'drawsRoulette', 'drawsLucky', 'draws', 'live', 'participantImport', 'participantRegistration', 'rewards',
      'programs', 'programsDraw', 'programsPoll', 'programsQuiz', 'programsQa', 'programsSurvey', 'programsScene', 'screensStatus', 'messageScheduled'].sort(),
  );

  const mainIds = nav.match(/export const MAIN_PAGE_IDS: readonly ConsolePageId\[\] = \[([\s\S]*?)\];/u);
  assert.ok(mainIds, 'MAIN_PAGE_IDS is exported');
  assert.deepEqual(quotedList(mainIds[1]), ['events', 'clients']);

  assert.match(nav, /export function consolePageHref\(pageId: ConsolePageId, eventId\?: string\): string \| undefined/u);
  assert.match(nav, /if \(!id\) return undefined;/u, 'event pages without an id yield no link');
  assert.match(nav, /encodeURIComponent\(id\)/u);
  // v1.2 (2026-12-17): the route table is EVENT_PAGE_PATHS, one entry per page; the thin routes were added and no old route
  // changed (the oracle test walks every row and old address). Here: the shape of the lookup, plus a sample of each kind.
  assert.equal(menu.consolePageHref('events'), '/console');
  assert.equal(menu.consolePageHref('clients'), '/console/clients');
  assert.equal(menu.consolePageHref('team'), '/console/team');
  for (const route of ['participants/registration', 'participants/import', 'participants/register', 'messages/compose', 'programs', 'draws', 'draws/vote', 'booths/staff', 'content/program', 'content/venue', 'photos', 'page', 'rewards']) {
    assert.ok(nav.includes(`"${route}"`), `the route table covers ${route}`);
  }
  assert.match(nav, /return rest \? `\$\{base\}\/\$\{rest\}` : base;/u, 'overview is the event base');
  assert.equal(menu.consolePageHref('overview', 'e1'), '/console/events/e1');

  assert.match(nav, /export function resolveConsolePage\(pathname: string\): ConsolePageResolution \| null/u);
  assert.match(nav, /split\(\/\[\?#\]\//u, 'query strings and hashes are ignored');
  assert.match(nav, /decodeURIComponent\(eventMatch\[1\]\)/u);
  // v1.2 (2026-12-17): the resolver reads the same route table (exact match only, no segment walk), plus the old fields address.
  assert.match(nav, /PAGE_BY_EVENT_PATH\.get\(rest\)/u, 'only exact known routes classify');
  assert.match(nav, /if \(rest === "settings\/fields"\) return \{ pageId: "form", eventId \};/u, 'the old fields route resolves to the form screen while it redirects');
  assert.deepEqual(menu.resolveConsolePage('/console/events/e1/participants/import'), { pageId: 'participantImport', eventId: 'e1' }, 'the known import child classifies');
  assert.deepEqual(menu.resolveConsolePage('/console/events/e1/participants/registration'), { pageId: 'participantRegistration', eventId: 'e1' }, 'so does the registration child');
  assert.deepEqual(menu.resolveConsolePage('/console/events/e1/form'), { pageId: 'form', eventId: 'e1' });
  assert.deepEqual(menu.resolveConsolePage('/console/events/e1/page'), { pageId: 'attendeePage', eventId: 'e1' });
  assert.equal(menu.resolveConsolePage('/console/events/e1/participants/import-bogus'), null);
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
  assert.match(page, /title=\{title \?\? headingTitle\}/u, 'nested task title falls back to the title of the menu row that holds the screen');
  assert.match(page, /const headingTitle = entered \? page\.title : CONSOLE_PAGES\[railPageFor\(pageId\)\]\.title;/u, 'one title per bundle; entered screens name themselves');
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
  // Reopened 2026-12-02 (V3.3 V1·V5): every screen draws its title (h1), one muted description line, the actions and the
  // underline tabs (행사 운영 too, without a description line); entered screens keep one hairline.
  assert.match(header, /description\?: ReactNode;/u);
  assert.doesNotMatch(header, /workFirst|data-work-first|railNamed|data-rail-named/u, 'no screen hides its title: the 행사 운영 bundle draws the ordinary header (V8)');
  assert.doesNotMatch(css, /data-rail-named/u);
  assert.doesNotMatch(css, /data-work-first|clip-path: inset\(50%\)/u, 'no header hides its h1');
  assert.equal(cssDeclarations(css, '.pageHeader[data-entered]')['border-bottom'], '1px solid var(--line)', 'entered screens keep one hairline under the header');
  assert.equal(cssDeclarations(css, '.pageHeader')['border-bottom'], undefined, 'a header has no rule of its own: the tabs close it');
  assert.equal(cssDeclarations(css, '.pageSubline', '(min-width: 769px)').display, 'none', 'no event line beside the rail');
  assert.equal(cssDeclarations(css, '.pageDescription').color, 'var(--muted)', 'the description is one muted line');
  const visible = header.slice(header.indexOf('const classNames'));
  const order = [
    visible.indexOf('className={styles.backLink}'),
    visible.indexOf('styles.pageMeta'),
    visible.indexOf('<Heading level={1}>{title}</Heading>'),
    visible.indexOf('styles.pageDescription'),
    visible.indexOf('styles.pageSwitch'),
  ];
  assert.ok(order.every((position) => position >= 0));
  assert.deepEqual(order, [...order].sort((a, b) => a - b), 'optional back stays first; the phone event name leads, then title, description and tabs');
  const frame = readUi('ConsolePage.tsx');
  // v1.2 (2026-12-17): 무대 진행 (draws) is no longer an entered screen: it is a thin screen under 럭키드로우. Reopened 2026-12-02 (V3.3): the entered screens keep a back link and a hairline; everything else shows a description
  // from its menu parent (행사 운영 has none: its registry entry carries no description).
  assert.match(frame, /const ENTERED_PAGE_IDS: readonly ConsolePageId\[\] = \["participantImport", "live"\];/u);
  assert.doesNotMatch(frame, /WORK_FIRST|workFirst/u);
  assert.match(frame, /const description = entered \|\| title \? undefined : consolePageDescription\(pageId\);/u);
  assert.doesNotMatch(frame, /railNamed/u);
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
    'title: ReactNode;', 'titleId?: string;', 'description?: ReactNode;',
    'descriptionId?: string;',
    'onClose: () => void;', 'busy?: boolean;', 'canClose?: () => boolean;',
    'initialFocusRef?: RefObject<HTMLElement | null>;',
    'children: ReactNode;', 'footer?: ReactNode;', 'wide?: boolean;',
  ]) {
    assert.ok(dialog.includes(prop), `ConsoleDialog exposes ${prop}`);
  }

  assert.match(dialog, /role="dialog"\s+aria-modal=\{docked \? undefined : true\}\s+aria-labelledby=\{headingId\}/u);
  assert.match(dialog, /aria-describedby=\{description \|\| \(steps && descriptionId\) \? descriptionElementId : undefined\}/u, 'safety copy stays associated');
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
  assert.match(dialog, /className=\{docked \? styles\.inspectorPanel : drawer \? `dialog \$\{styles\.drawerPanel\}` : stage \? `dialog \$\{styles\.stagePanel\}` : steps \? `dialog \$\{styles\.stepsPanel\}\$\{wide \? ` \$\{styles\.stepsWide\}` : ""\}` : wide \? `dialog \$\{styles\.dialogWide\}` : "dialog"\}/u);
  assert.match(dialog, /presentation\?: "modal" \| "inspector" \| "drawer" \| "stage" \| "steps";/u, 'drawer, stage and steps are modal presentations: same trap, Escape and scroll lock');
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
  assert.equal(cssDeclarations(css, '.pageHeader[data-entered]', '(max-width: 768px)')['padding-bottom'], 'var(--s4)');
  // Phones (W10, 2026-12-02; replaces V3.3 V6): event name, the TITLE ROW (title left, the one action right), description, tabs.
  const phoneDefault = cssDeclarations(css, '.pageHeader:not([data-actions="below"])', '(max-width: 768px)');
  assert.equal(phoneDefault['grid-template-columns'], 'minmax(0, 1fr) auto');
  assert.equal(phoneDefault['grid-template-areas'], '"back back" "meta meta" "title actions" "desc desc" "switch switch" "badges badges"');
  assert.equal(phoneDefault['grid-template-rows'], 'auto auto var(--control-min-size) auto auto auto', 'the title row is one 44px control high with or without an action');
  // Several header buttons (no menu can take them) and the entered screens keep the buttons as one line under the description.
  const phoneBelow = cssDeclarations(css, '.pageHeader[data-actions="below"]', '(max-width: 768px)');
  assert.equal(phoneBelow['grid-template-columns'], 'minmax(0, 1fr)');
  assert.equal(phoneBelow['grid-template-areas'], '"back" "meta" "title" "desc" "actions" "switch" "badges"');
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
  // C6 (V11): 명단 가져오기 carries one back link with the plain name; the old header-right buttons are gone. 신청 항목 is the
  // 행사 페이지 › 신청 양식 tab since 2026-12-02 (V26): a tab of the bundle, no back link.
  assert.match(readWeb(wsDir + 'participants/import/ImportWizard.tsx'), /label: "참가자"/u);
  const fields = readWeb(wsDir + 'settings/fields/FieldsWorkspace.tsx');
  assert.doesNotMatch(fields, /back=\{\{/u, 'the form tab has no back link');
  // v1.2 (2026-12-17): the EventPageSwitch bundle and the section sidebar are gone; 참가자 양식 설정 is one menu row whose second tab is 참가 접수.
  assert.match(fields, /pageId="form" titleSwitch=\{<FormViewSwitch eventId=\{eventId\} current="form" \/>\}/u);
  assert.doesNotMatch(fields, /EventPageSwitch|sectionLayout="sidebar"/u, 'no bundle switch or section sidebar');
  for (const file of ['settings/fields/FieldsWorkspace.tsx', 'participants/import/ImportWizard.tsx', 'draws/DrawsWorkspace.tsx']) {
    assert.doesNotMatch(readWeb(wsDir + file), /참가 접수로|참여 프로그램 관리 →/u, `${file} has no header-right back button`);
  }
  assert.match(readUi('ConsolePageHeader.tsx'), /className=\{styles.mobileBack\}[^>]*aria-label=/u, 'the mobile back control has an accessible name');
  // C7: 기간 분석 draws no check-time text; the refresh button's tooltip says it.
  const analysis = readWeb(wsDir + 'analysis/PeriodAnalysisWorkspace.tsx');
  assert.doesNotMatch(analysis, /조회 <\/span>|updatedLabel|console-header-inline/u);
  assert.match(analysis, /<ConsoleRefreshButton label="새로고침" hint=\{`마지막 조회 /u);
  // C9 (kept by V6): tabs keep one y within a bundle. The title row is 44px with or without buttons, and on phones the buttons
  // row is 44px, which a tab screen without buttons leaves empty above its tabs.
  assert.equal(cssDeclarations(css, '.pageIdentity h1')['line-height'], 'var(--control-min-size)', 'one 44px title row on every screen');
  assert.equal(cssDeclarations(css, '.pageHeader[data-actions="below"] .pageActions', '(max-width: 768px)')['min-height'], 'var(--control-min-size)');
  assert.equal(cssDeclarations(css, '.pageHeader:not([data-actions="below"]):not([data-event-line="off"]) .pageIdentity h1', '(max-width: 768px)')['line-height'], 'var(--control-min-size)', 'phones: the title line is the 44px row on every screen of the default order');
  assert.equal(cssDeclarations(css, '.pageHeader:not([data-actions="below"]) .pageActions', '(max-width: 768px)')['justify-content'], 'flex-end', 'phones: the action sits on the title row\'s right');
  // Neither the title row (desktop) nor the buttons row (phones, with tabs) takes its height from its content: one pixel of
  // difference between two screens of a bundle (a 45px button, a wrapped chip) would move their tabs.
  assert.equal(cssDeclarations(css, '.pageHeader')['grid-template-rows'], 'auto auto var(--control-min-size) auto auto auto');
  assert.equal(cssDeclarations(css, '.pageHeader:not([data-actions="below"]):not(:has(.pageActions))', '(max-width: 768px)')['grid-template-areas'], '"back" "meta" "title" "desc" "switch" "badges"', 'a title row without an action keeps its 44px row (the same rows, one column)');
  const tabsHeader = '.pageHeader[data-actions="below"]:has(.pageSwitch:not(:empty))';
  assert.equal(cssDeclarations(css, tabsHeader, '(max-width: 768px)')['grid-template-rows'], 'auto auto auto auto calc(var(--control-min-size) + var(--s3)) auto auto', 'the buttons row is a fixed track, with or without buttons');
  assert.equal(cssDeclarations(css, '.pageHeader[data-actions="below"]:has(.pageTitleGroup):has(.pageSwitch:not(:empty))', '(max-width: 768px)')['grid-template-rows'], 'auto auto var(--control-min-size) auto calc(var(--control-min-size) + var(--s3)) auto auto', 'with a chip beside the title the title row is the chip\'s 44px target, arrived or not');
  assert.equal(cssDeclarations(css, '.pageHeader[data-actions="below"]:has(.pageTitleGroup) .pageIdentity h1', '(max-width: 768px)')['line-height'], 'var(--control-min-size)');
  // The phone buttons row is exactly one line starting at one y: it never wraps (a screen that cannot fit moves buttons into a menu).
  const phoneActions = cssDeclarations(css, `${tabsHeader} .pageActions`, '(max-width: 768px)');
  assert.equal(phoneActions['align-self'], 'start');
  assert.equal(phoneActions['flex-wrap'], 'nowrap');
  assert.equal(phoneActions.height, 'var(--control-min-size)');
  assert.equal(cssDeclarations(css, `${tabsHeader} .pageTitleGroup`, '(max-width: 768px)')['flex-wrap'], 'nowrap');
  // W10: which screens keep the buttons under the description is one list in the shared frame (several buttons no menu can take).
  // v1.2 (2026-12-17): the list also names the thin content and program-kind screens.
  assert.match(readUi('ConsolePage.tsx'), /ACTIONS_BELOW_PAGE_IDS: readonly ConsolePageId\[\] = \[\s*"content", "contentProgram", "contentVenue", "attendeePage", "form", "reports",\s*"programs", "programsDraw", "programsPoll", "programsQuiz", "programsQa", "programsSurvey", "programsPhoto", "programsBoard", "screensStatus",\s*\];/u);
  // L1 (review): the skeleton's chip room is the same list, not a second copy.
  assert.match(readUi('ConsolePage.tsx'), /export const ACTIONS_BELOW_PAGE_IDS/u);
  assert.match(readUi('ConsoleRouteSkeleton.tsx'), /import ConsolePage, \{ ACTIONS_BELOW_PAGE_IDS \} from "\.\/ConsolePage";[\s\S]*const CHIP_PAGE_IDS: readonly ConsolePageId\[\] = ACTIONS_BELOW_PAGE_IDS;/u);
  assert.doesNotMatch(readUi('ConsoleRouteSkeleton.tsx'), /\["content", "attendeePage", "form", "programs"\]/u);
  assert.match(readUi('ConsolePageHeader.tsx'), /data-actions=\{actionsBelow \|\| entered \|\| back \? "below" : undefined\}/u);
  assert.match(readWeb('app/console/console-ui/use-phone-viewport.ts'), /\(max-width: 768px\)/u);
  const theme = readWeb('app/console/events/[id]/page/ThemeWorkspace.tsx');
  assert.match(theme, /\{saveButton\}\s*<AttendeeScreenMenu items=\{\[\.\.\.\(publicAvailable \? \[\{ key: "qr", label: "행사 안내 QR"[\s\S]*?\.\.\.revertItems\]\} \/>\s*\{review\}/u, 'every width: 초안 저장 + QR·되돌리기 buttons in view + the primary');
  assert.doesNotMatch(theme, /if \(phone\) \{/u, 'no separate phone branch for the header actions');
  // The entered screens' title keeps the compact line on phones; every other screen's title is the 44px row (W10).
  assert.equal(cssDeclarations(css, '.pageIdentity h1', '(max-width: 768px)')['line-height'], 'var(--lh-tight)');
  // The title is one line that ends in an ellipsis instead of running under the buttons.
  const h1 = cssDeclarations(css, '.pageIdentity h1');
  assert.equal(h1['white-space'], 'nowrap');
  assert.equal(h1['text-overflow'], 'ellipsis');
  assert.equal(h1.overflow, 'hidden');
  // The state chip is drawn once, right beside the title (no duplicate copies, no order trick).
  assert.doesNotMatch(css, /pageChipAfter|pageChipTitle|\.pageSwitch\s*\{[^}]*order:\s*-1/u);
  // The 36px switch segments are for precise pointers only (the rail's rule); touch keeps 44px.
  assert.match(readUi('console-view-switch.module.css'), /@media \(min-width: 769px\) and \(hover: hover\) and \(pointer: fine\)\s*\{\s*\.switch:not\(\[data-roomy="true"\]\) \.segment\s*\{[^}]*min-height: 36px/u);
  // v1.2 (2026-12-17): the 행사 운영 desk switch (OnsiteViewSwitch) is gone; the roomy opt-out stays in the shared switch for any screen that asks.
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
    ['page/attendee-guide-qr.module.css', '.openLink'],
    ['event-overview-board.module.css', '.stepLink'],
    ['event-overview-board.module.css', '.trendLink'],
  ]) {
    const rule = decl(file, selector);
    assert.equal(rule.color, 'var(--brand-text)', `${file} ${selector} is brand text`);
    assert.equal(rule['text-decoration'], 'none', `${file} ${selector} says no resting underline`);
    assert.equal(rule.gap, 'var(--s1)', `${file} ${selector} spaces its icon or arrow with --s1`);
  }
  // The common preview head's 「크게 보기」 (V3.3 U7) has the same shape.
  const expand = cssDeclarations(readWeb('app/console/console-ui/preview-head.module.css'), '.expand');
  assert.equal(expand.color, 'var(--brand-text)');
  assert.equal(expand['text-decoration'], 'none');
  assert.equal(expand.gap, 'var(--s1)');
  assert.equal(decl('event-overview.module.css', '.rosterGo').gap, 'var(--s1)');
  assert.equal(decl('event-overview.module.css', '.rosterGo').color, 'var(--brand-text)');
  assert.match(readWeb(ws + 'programs/programs.module.css'), /\.stepLink \{ gap: var\(--s1\);/u);
  assert.match(readWeb(ws + 'operations/desk-poster.module.css'), /\.openLink \{[^}]*gap: var\(--s1\);[^}]*color: var\(--brand-text\);[^}]*text-decoration: none; \}/u);
  // The arrow is a bare decorative glyph: the space comes from the gap, not from a typed space.
  assert.match(readWeb('app/console/console-ui/PreviewHead.tsx'), /크게 보기<span aria-hidden="true">›<\/span><\/button>/u, 'the arrow is decoration; the button name stays 크게 보기');
  assert.match(readWeb(ws + 'programs/EventLifecycle.tsx'), /<span aria-hidden="true">›<\/span><\/ProductLink>/u);
  assert.match(readWeb(ws + 'page/AttendeeGuideQr.tsx'), /행사 안내 페이지 열기<ExternalLinkIcon \/>/u);
  assert.match(readWeb(ws + 'operations/DeskPoster.tsx'), /접수 화면 열어 보기<ExternalLinkIcon \/>/u);
  const overview = readWeb(ws + 'EventOverview.tsx');
  for (const label of ['단계 설정', '기간 분석 보기', '명단 보기']) assert.ok(overview.includes(`${label}<span aria-hidden="true">›</span>`), `${label} ends in an arrow`);
  assert.doesNotMatch(overview + readWeb(ws + 'programs/EventLifecycle.tsx') + readWeb('app/console/console-ui/PreviewHead.tsx'), /<span aria-hidden="true"> ›<\/span>/u, 'no typed space before an arrow');
});

test('phones keep the event-name line while the event name loads, so bundle tabs do not jump (V12, V38)', () => {
  const page = fs.readFileSync(path.join(__dirname, '../apps/web/app/console/console-ui/ConsolePage.tsx'), 'utf8');
  const header = fs.readFileSync(path.join(__dirname, '../apps/web/app/console/console-ui/ConsolePageHeader.tsx'), 'utf8');
  assert.match(page, /reserveEventLine=\{page\.scope === "event" && Boolean\(eventId\?\.trim\(\)\)\}/u);
  assert.match(header, /\{eventName \|\| reserveEventLine \? \(/u);
  assert.match(header, /<p className=\{styles\.pageMeta\} aria-hidden=\{eventName \? undefined : "true"\}>\{eventName \|\| "\\u00a0"\}<\/p>/u);
  // The 행사 운영 receiving screen draws its own header and reserves the same line.
  const entry = fs.readFileSync(path.join(__dirname, '../apps/web/app/console/events/[id]/operations/EntryHome.tsx'), 'utf8');
  assert.match(entry, /eventName=\{snapshot\?\.name \|\| undefined\} reserveEventLine/u);
});

test('section tabs point at a panel only after it exists (loading/failure tabs have no dangling aria-controls)', () => {
  const nav = fs.readFileSync(path.join(__dirname, '../apps/web/app/console/console-ui/ConsoleSectionNav.tsx'), 'utf8');
  assert.match(nav, /setRegisteredPanels\(\[\.\.\.panels\.keys\(\)\]\.join\("\|"\)\);/u);
  assert.match(nav, /"aria-controls": registeredPanels\.split\("\|"\)\.includes\(item\.id\) \? `\$\{item\.id\}-panel` : undefined/u);
});

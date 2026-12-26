'use strict';

// Loading feel and motion (2026-11-23). Source contracts for the skeleton
// system; the real behaviour (skeleton shown while data is held, replaced when
// released, no overflow at 1440/390) is checked in the isolated browser run.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const APP = path.join(__dirname, '..', 'apps', 'web', 'app');
const read = (rel) => fs.readFileSync(path.join(APP, rel), 'utf8');
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const full = path.join(dir, e.name);
  return e.isDirectory() ? walk(full) : [full];
});

test('every console screen that shows the loading panel names the shape of its screen', () => {
  const files = walk(path.join(APP, 'console')).filter((f) => /\.tsx$/.test(f));
  let seen = 0;
  for (const file of files) {
    const source = fs.readFileSync(file, 'utf8');
    for (const match of source.matchAll(/<ConsoleStatePanel\b[^>]*kind="loading"[^>]*>/gu)) {
      seen += 1;
      assert.match(match[0], /shape="(overview|list|form|cards|split)"/u, `${path.relative(APP, file)} gives the skeleton a shape`);
    }
  }
  assert.ok(seen >= 19, `expected the 19 loading panels to stay on the shared state, saw ${seen}`);
});

test('skeleton is decorative, delayed, calm, and respects reduced motion', () => {
  const css = read('console/console-ui/console-skeleton.module.css');
  const tsx = read('console/console-ui/ConsoleSkeleton.tsx');
  // A fast response never flashes a skeleton: the group fades in after a delay.
  assert.match(css, /\.group\s*\{[^}]*animation:\s*skeleton-in var\(--enter\) var\(--ease-out\) 120ms both/su);
  // A slow load earns a plain sentence after 4s.
  assert.match(css, /\.hint\s*\{[^}]*4s both/su);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*\.block::after[\s\S]*display:\s*none/u);
  assert.match(css, /var\(--skeleton-base\)/u);
  assert.match(tsx, /aria-hidden="true"/u);
  assert.doesNotMatch(tsx, /use client|useState|useEffect/u, 'skeleton stays server-safe');
});

test('route changes keep the previous screen: no generic route-level fallback files (2026-12-08)', () => {
  // A loading.tsx under the console made every click paint a generic skeleton (after React's fallback throttle and the
  // skeleton's own 120ms delay) before the destination's skeleton: up to four different frames. Screens draw their own
  // shaped skeleton once they own their data, so the route itself must not have a fallback.
  const found = walk(path.join(APP, 'console')).filter((f) => path.basename(f) === 'loading.tsx');
  assert.deepEqual(found, [], 'no console route may bring back a generic loading.tsx');
  const skeleton = read('console/console-ui/ConsoleSkeleton.tsx');
  assert.match(skeleton, /role="status"/u, 'the page skeleton is still announced');
  // The first paint of a console address (account still unknown) is the one other generic place: it draws the screen's own header.
  const route = read('console/console-ui/ConsoleRouteSkeleton.tsx');
  assert.match(route, /<ConsoleSkeleton shape=\{ROUTE_SKELETON_SHAPES\[pageId\]\} \/>/u, 'the body is the screen\'s own shape by registry id');
});

test('the first-paint skeleton body is the shape each screen draws for itself, by registry id', () => {
  // Every registry page names the screen file that draws its loading panel and the shape it draws there.
  const SCREENS = {
    events: ['console/ConsoleHome.tsx', 'cards'],
    clients: ['console/clients/ClientsList.tsx', 'list'],
    team: ['console/team/TeamWorkspace.tsx', 'list'],
    overview: ['console/events/[id]/EventOverview.tsx', 'overview'],
    participants: ['console/events/[id]/participants/ParticipantList.tsx', 'list'],
    // v1.2 (2026-12-17): the thin menu routes reuse the work screen of their parent, so they name that screen and its loading shape.
    participantOnsite: ['console/events/[id]/participants/ParticipantList.tsx', 'list'],
    participantRegistration: ['console/events/[id]/participants/registration/RegistrationWorkspace.tsx', 'form'],
    participantImport: ['console/events/[id]/participants/import/ImportWizard.tsx', 'form'],
    messages: ['console/events/[id]/messages/MessagingWorkspace.tsx', 'list', '{listPageId}'], // v1.2: the list header's page id follows the row (messages, templates, scheduled)
    messageCompose: ['console/events/[id]/messages/MessagingWorkspace.tsx', 'form', 'messageCompose'],
    messageTemplates: ['console/events/[id]/messages/MessagingWorkspace.tsx', 'list'],
    messageScheduled: ['console/events/[id]/messages/MessagingWorkspace.tsx', 'list'],
    operations: ['console/events/[id]/operations/OperationsWorkspace.tsx', 'list'],
    live: ['console/events/[id]/live/LiveWorkspace.tsx', 'cards'],
    programs: ['console/events/[id]/programs/ProgramsWorkspace.tsx', 'list'],
    ...Object.fromEntries(['programsDraw', 'programsPoll', 'programsQuiz', 'programsQa', 'programsSurvey', 'programsPhoto', 'programsBoard'].map((id) => [id, ['console/events/[id]/programs/ProgramsWorkspace.tsx', 'list']])),
    booths: ['console/events/[id]/operations/OperationsWorkspace.tsx', 'list'],
    boothsStaff: ['console/events/[id]/operations/OperationsWorkspace.tsx', 'list'],
    // 2026-12-25 owner: 완주 경품과 지도는 같은 화면의 각자 메뉴 줄
    boothsGoal: ['console/events/[id]/operations/OperationsWorkspace.tsx', 'list'],
    boothsMap: ['console/events/[id]/operations/OperationsWorkspace.tsx', 'list'],
    draws: ['console/events/[id]/draws/DrawsWorkspace.tsx', 'list'],
    drawsVote: ['console/events/[id]/draws/DrawsWorkspace.tsx', 'list'],
    drawsRoulette: ['console/events/[id]/draws/DrawsWorkspace.tsx', 'list'],
    drawsLucky: ['console/events/[id]/draws/DrawsWorkspace.tsx', 'list'],
    photos: ['console/events/[id]/photos/EvidencePhotosWorkspace.tsx', 'cards'],
    content: ['console/events/[id]/content/ContentWorkspace.tsx', 'split'],
    contentProgram: ['console/events/[id]/content/ContentWorkspace.tsx', 'split'],
    contentVenue: ['console/events/[id]/content/ContentWorkspace.tsx', 'split'],
    attendeePage: ['console/events/[id]/page/ThemeWorkspace.tsx', 'split'],
    form: ['console/events/[id]/settings/fields/FieldsWorkspace.tsx', 'form'],
    rewards: ['console/events/[id]/rewards/RewardsWorkspace.tsx', 'list'],
    settings: ['console/events/[id]/settings/SettingsWorkspace.tsx', 'form'],
    reports: ['console/events/[id]/reports/ReportsWorkspace.tsx', 'overview'],
    analysis: ['console/events/[id]/analysis/PeriodAnalysisWorkspace.tsx', 'overview'],
    screensStatus: ['console/events/[id]/screens-status/ScreensStatusWorkspace.tsx', 'cards'],
    // 2026-12-22 owner: 라이브 진행 → 라이브 이벤트 현황, 전광판 장면 탭
    liveBoard: ['console/events/[id]/live-board/LiveBoardWorkspace.tsx', 'cards'],
    programsScene: ['console/events/[id]/scenes/ScenesWorkspace.tsx', 'cards'],
  };
  const navigation = read('console/console-navigation.ts');
  const union = navigation.slice(navigation.indexOf('export type ConsolePageId'), navigation.indexOf('export type ConsolePageScope'));
  const ids = [...union.matchAll(/\| "(\w+)"/gu)].map((m) => m[1]);
  assert.deepEqual(Object.keys(SCREENS).sort(), [...ids].sort(), 'a page added to the registry must be listed here with its screen');
  const route = read('console/console-ui/ConsoleRouteSkeleton.tsx');
  const block = route.match(/ROUTE_SKELETON_SHAPES: Record<ConsolePageId, ConsoleSkeletonShape> = \{([^}]*)\}/u)[1];
  const mapped = Object.fromEntries([...block.matchAll(/(\w+): "(\w+)"/gu)].map((m) => [m[1], m[2]]));
  assert.deepEqual(mapped, Object.fromEntries(Object.entries(SCREENS).map(([id, [, shape]]) => [id, shape])));
  for (const [id, [file, shape, header]] of Object.entries(SCREENS)) {
    const source = read(file);
    assert.match(source, new RegExp(`kind="loading"\\s+shape="${shape}"`, 'u'), `${id}: ${file} draws its loading panel as "${shape}"`);
    if (header) assert.match(source, new RegExp(`pageId=${header.startsWith('{') ? header.replace(/[{}]/g, '\\$&') : `"${header}"`}[\\s\\S]{0,400}?kind="loading"\\s+shape="${shape}"`, 'u'), `${id}: that panel sits under its own header`);
  }
});

test('a confirmed leave freezes the old screen until the address changes (2026-12-08)', () => {
  const guard = read('console/console-draft-guard.tsx');
  assert.match(guard, /const LEAVE_STALL_MS = 10_000;/u, 'a stalled move cannot freeze the screen for good');
  assert.match(guard, /useEffect\(\(\) => \{ endLeave\(\); \}, \[pathname, endLeave\]\);/u, 'an address change ends the freeze');
  // The freeze is derived from the address being left, so the first frame of the destination is never inert.
  assert.match(guard, /const leaving = leavingFrom !== null && leavingFrom === pathname;/u);
  // The timer only lifts the freeze; a newer press restarts it, and the limitation is written down (the move is not cancelled).
  assert.match(guard, /stallTimer\.current = window\.setTimeout\(endLeave, LEAVE_STALL_MS\);/u);
  assert.match(guard, /pending\s+\*?\s*navigation is NOT cancelled/u);
  assert.match(guard, /Remaining limitation:/u);
  assert.match(guard, /if \(leavingRef\.current\) \{ holdLeave\(window\.location\.pathname\); return; \}\s*if \(!confirmLeave\(\)\) \{[\s\S]*event\.preventDefault\(\);[\s\S]*event\.stopImmediatePropagation\(\);\s*return;\s*\}\s*holdLeave\(window\.location\.pathname\);/u,
    'a link pressed while frozen asks nothing; a declined leave cancels as before and never freezes; a confirmed one freezes');
  assert.match(guard, /export function useConsoleLeaving\(\): boolean/u);
  // confirmLeave itself (logout, organization switch, archive) is unchanged and freezes nothing.
  assert.match(guard, /const confirmLeave = useCallback\(\(\) => \{\s*if \(!drafts\.current\.size\) return true;\s*const reasons = \[\.\.\.new Set\(drafts\.current\.values\(\)\)\];\s*return window\.confirm\(`\$\{reasons\.join\("\\n\\n"\)\}\\n\\n이동할까요\?`\);\s*\}, \[\]\);/u);
  const shell = read('console/ConsoleShell.tsx');
  assert.match(shell, /className="console-route-content" inert=\{leaving\} aria-busy=\{leaving \|\| undefined\}>\{children\}<\/div>/u);
});

test('the event switcher stays open until the address changes, and hands focus back to its card', () => {
  const source = read('console/console-ui/EventSwitcher.tsx');
  assert.match(source, /onClick=\{current \? close : undefined\}/u, 'only the current event (no move) closes by itself');
  assert.match(source, /useEffect\(\(\) => \{\s*if \(panelRef\.current\?\.contains\(document\.activeElement\)\) trigger\.current\?\.focus\(\);\s*setOpen\(false\);\s*\}, \[resetKey\]\);/u);
  assert.match(read('console/ConsoleShell.tsx'), /variant="bar" pending=\{switcherPending\} resetKey=\{pathname\}>/u, 'the top bar list closes with the address like the drawer');
});

test('creating an event says it is opening while its screen is on the way', () => {
  const home = read('console/ConsoleHome.tsx');
  assert.match(home, /const \[opening, startOpening\] = useTransition\(\);/u);
  assert.match(home, /setReceiptNotice\("행사를 만들었습니다\."\);\s*startOpening\(\(\) => router\.push\(`\/console\/events\/\$\{encodeURIComponent\(eventId\)\}`\)\);/u);
  assert.match(home, /\{receiptNotice\}\{opening \? " 행사 화면을 여는 중입니다\." : ""\}/u);
});

test('a pressed console link shows a small, quiet, accessible pending cue', () => {
  const pending = read('console/NavLinkPending.tsx');
  assert.match(pending, /^"use client";/u);
  assert.match(pending, /useLinkStatus\(\)/u);
  assert.match(pending, /data-pending=\{shown \? "true" : undefined\}/u);
  assert.match(pending, /aria-hidden="true"/u, 'the bar is decoration');
  // The delay is script, not CSS: reduced motion turns every CSS animation and delay off, which made the bar flash at once.
  assert.match(pending, /const SHOW_AFTER_MS = 150;[\s\S]*window\.setTimeout\(\(\) => setShown\(true\), SHOW_AFTER_MS\)/u);
  // The sentence goes to the shell's one live region, so the link's own name never changes while pending.
  assert.match(pending, /document\.getElementById\(NAV_STATUS_ID\)[\s\S]*textContent = "화면을 불러오는 중"[\s\S]*textContent = ""/u);
  assert.doesNotMatch(pending, /role="status"/u, 'no live region inside the link');
  const shell = read('console/ConsoleShell.tsx');
  assert.match(shell, /<div id=\{NAV_STATUS_ID\} className="sr-only" role="status" \/>/u, 'one live region, always rendered');
  // Menu links (행사/전체 행사, 고객사, 팀·권한, shortcuts, rail pages, phone menu pages), the brand link and the account menu's three links.
  assert.equal((shell.match(/<NavLinkPending\b/gu) ?? []).length, 12); // 2026-12-21 owner: 메뉴를 codex 시안 8개로 (section links in the rail and the phone menu)
  // The links that are not menu rows carry it too: tab segments, event switcher items, task rows.
  // v1.2 (2026-12-17): the event-page index (EventPageSwitch) is gone with the old menu, so the tab segments are the one switch link.
  const view = read('console/console-ui/ConsoleViewSwitch.tsx');
  assert.equal((view.match(/<NavLinkPending edge \/>/gu) ?? []).length, 1, 'segments (the event-page index is gone)');
  assert.match(view, /\{inert \? null : <NavLinkPending edge \/>\}/u, 'the held tab row of a skeleton has no cue');
  assert.equal((read('console/console-ui/ConsoleTaskQueue.tsx').match(/<NavLinkPending edge \/>/gu) ?? []).length, 2, 'both task layouts');
  assert.equal((read('console/console-ui/EventSwitcher.tsx').match(/<NavLinkPending edge \/>/gu) ?? []).length, 2, 'event items and 전체 행사 목록');
  const globals = read('globals.css');
  assert.match(globals, /\.nav-link-pending\s*\{[^}]*position:\s*absolute[^}]*opacity:\s*0;/su, 'fixed size, hidden until pending: no layout shift');
  assert.match(globals, /\.nav-link-pending\[data-pending="true"\]\s*\{[^}]*opacity:\s*0\.7;/su);
  assert.doesNotMatch(globals, /nav-pending-in/u, 'no CSS delay to lose under reduced motion');
  // A descendant selector: ProductLink wraps its label in Astryx Text, so the bar is never a direct child of the anchor
  // (the browser audit measures the bar inside the pressed link).
  assert.match(globals, /:where\(a:has\(\.nav-link-pending\)\)\s*\{\s*position:\s*relative;/u, 'any link that carries the bar anchors it');
  assert.doesNotMatch(globals, /a:has\(> \.nav-link-pending\)/u);
});

test('moving the active menu item never lights two rows at once', () => {
  const globals = read('globals.css');
  const base = globals.match(/\n\.console-nav-item \{[^}]*\}/u)[0];
  assert.match(base, /transition: none;/u, 'the base rule says so outright (Astryx\'s link sets its own), so the old item turns off at once');
  assert.match(globals, /\.console-nav-item:hover \{[^}]*transition: background var\(--enter\) ease-out/su, 'hover still eases in');
});

test('the overview loading header already carries the shell\'s name for this event', () => {
  const view = read('console/console-ui/ConsoleViewSwitch.tsx');
  assert.match(view, /eventName: string \| null;/u);
  assert.match(view, /createContext<ConsoleViewContextValue & Partial<ConsoleEventView>>\(\{ eventFeatures: null, canManageEvidencePhotos: null, eventName: null, staffViewer: null, eventSlug: null, eventPublic: null \}\)/u);
  const shell = read('console/ConsoleShell.tsx');
  // Only the name of the event this address names, and only when the viewer may open it (the rail's own gate).
  assert.match(shell, /const shellEventName = showCurrentEvent \? shellData\?\.currentEventName \?\? null : null;/u);
  assert.match(shell, /const viewContext = useMemo\(\s*\(\) => \(\{ eventFeatures: scopedHere \? eventFeatures : null, canManageEvidencePhotos, eventName: shellEventName, staffViewer,[\s\S]*?eventSlug: scopedHere[\s\S]*?eventPublic: scopedHere[\s\S]*?\}\),\s*\[scopedHere, eventFeatures, canManageEvidencePhotos, shellEventName, staffViewer, shellData\?\.currentEventMeta\?\.slug, eventMeta\],/u, 'one context object per change');
  assert.match(shell, /<ConsoleViewContext\.Provider value=\{viewContext\}>/u);
  assert.match(shell, /const NO_EVENT_FEATURES: string\[\] = \[\];[\s\S]*shellData\?\.currentEventFeatures \?\? NO_EVENT_FEATURES/u, 'the fallback is one array, or the memo would never hold');
  assert.match(shell, /const showCurrentEvent = Boolean\(\s*isEventPath && shellData\?\.scopedEventId === eventId && shellData\?\.canAccessCurrentEvent && shellData\.currentEventName/u);
  const overview = read('console/events/[id]/EventOverview.tsx');
  // 2026-12-21 (A, codex 01): the overview's h1 is 「행사 홈」, so the loading header needs no event name; the shell's top bar carries it.
  assert.match(overview, /<ConsolePage pageId="overview" eventId=\{eventId\} titleSwitch=\{<OverviewViewSwitch eventId=\{eventId\} current="overview" \/>\} eventLine=\{false\} description=\{"\\u00a0"\}>\s*<ConsoleStatePanel\s*kind="loading" shape="overview"/u);
});

test('the most-used Pretendard subsets are fetched early, bounded, with the same font', () => {
  const preload = read('font-preload.tsx');
  const subsets = [...preload.matchAll(/PretendardVariable\.subset\.(\d+)\.woff2/gu)].map((m) => Number(m[1]));
  assert.deepEqual([...new Set(subsets)].sort((a, b) => a - b), [87, 88, 89, 90, 91], 'five subsets, not the 92 of the stylesheet');
  assert.match(preload, /rel="preload" as="font" type="font\/woff2" crossOrigin="anonymous"/u, 'a font preload needs crossorigin to be reused');
  const layout = read('layout.tsx');
  assert.match(layout, /pretendard\/dist\/web\/variable\/pretendardvariable-dynamic-subset\.css/u, 'the font itself is unchanged');
  assert.match(layout, /<body className="app-body">\s*<CommonFontPreloads \/>/u);
  // The subsets named here must be the stylesheet's own files, or the preload would fetch a font nothing uses.
  const css = fs.readFileSync(path.join(__dirname, '..', 'apps', 'web', 'node_modules', 'pretendard', 'dist', 'web', 'variable', 'pretendardvariable-dynamic-subset.css'), 'utf8');
  for (const n of subsets) assert.match(css, new RegExp(`subset\\.${n}\\.woff2`, 'u'));
  assert.equal((css.match(/@font-face/gu) ?? []).length, 92);
});

test('state panel keeps the failure path unchanged and announces loading', () => {
  const panel = read('console/console-ui/ConsoleStatePanel.tsx');
  assert.match(panel, /role="status"/u);
  assert.match(panel, /role="alert"/u);
  assert.match(panel, /다시 불러오기/u);
});

test('rail holds a placeholder for the event card while shell data loads', () => {
  const shell = read('console/ConsoleShell.tsx');
  assert.match(shell, /isEventPath && !shellData && !shellError/u);
  assert.match(shell, /nav-event-skeleton/u);
  const globals = read('globals.css');
  assert.match(globals, /\.nav-event-skeleton\s*\{/u);
  assert.match(globals, /@keyframes nav-skeleton-pulse/u);
});

test('motion curves and skeleton colours are tokens', () => {
  const tokens = read('tokens.css');
  for (const name of ['--ease-out', '--ease-in', '--skeleton-base', '--skeleton-shine']) {
    assert.match(tokens, new RegExp(`${name}:`), `${name} is defined`);
  }
});

test('dialogs, drawers, menus and popovers ease in; buttons settle on press', () => {
  const globals = read('globals.css');
  assert.match(globals, /@keyframes surface-rise/u);
  assert.match(globals, /\.dialog\s*\{\s*animation:\s*surface-rise var\(--enter\) var\(--ease-out\) backwards/u);
  assert.match(globals, /\.dialog-backdrop\s*\{\s*animation:\s*surface-fade/u);
  assert.match(globals, /\.operator-menu,\s*\.console-global-menu\s*\{\s*animation:\s*surface-drop/u);
  assert.match(globals, /\.console-nav-item:active[\s\S]*?background:\s*var\(--nav-active\)/u, 'tap highlight is off, so pressed state is drawn');
  const ui = read('console/console-ui/console-ui.module.css');
  assert.match(ui, /:global\(\.dialog\)\.drawerPanel\s*\{\s*animation:\s*drawer-in-right/u);
  assert.match(ui, /animation-name:\s*drawer-in-bottom/u, 'phones get a bottom sheet entrance');
  assert.match(read('console/console-ui/event-switcher.module.css'), /animation:\s*panel-in var\(--enter\) var\(--ease-out\)/u);
  assert.match(read('console/console-ui/event-switcher.module.css'), /\.chevron\s*\{[^}]*transition:\s*transform var\(--exit\)/su);
  assert.match(read('console/console-ui/list-row.module.css'), /\.summary \.chevron\s*\{\s*transition:\s*transform var\(--exit\)/u);
  const product = read('product-ui.css');
  assert.match(product, /transition:\s*transform var\(--exit\) var\(--ease-out\)/u);
  assert.match(product, /:active\s*\{\s*transform:\s*translateY\(1px\)/u);
});

test('participation screen refreshes quietly and only while idle', () => {
  const engage = read('event/[slug]/engage/EngageClient.tsx');
  assert.match(engage, /ENGAGE_REFRESH_INTERVAL_MS = 15000/u);
  // Same condition as the leave warning: typed input, drafts, conflicts, pending requests, submitting.
  assert.match(engage, /refreshBlockedRef\.current = hasInput \|\| Object\.keys\(previousResponseDrafts\)\.length > 0 \|\| Object\.keys\(contentConflicts\)\.length > 0 \|\| hasMemoryRequest \|\| submitting !== null/u);
  assert.match(engage, /document\.visibilityState !== "visible"/u);
  // A live quiz keeps reading while only a quiz answer is typed (the phase must not freeze behind a half-typed answer).
  assert.match(engage, /\(liveQuizOn \? refreshBlockedExceptQuizRef\.current : refreshBlockedRef\.current\) \|\| inFlightRef\.current\) return;/u);
  // A silent refresh never swaps a readable screen for an error.
  assert.match(engage, /const fail = \(next: EngageState\) => \{ if \(!silent\) setState\(next\); \}/u);
  assert.doesNotMatch(engage, /setState\(\{ kind: "failed"/u, 'every failure in the load goes through fail()');
});

test('home keeps quiet tabs fresh on a slow beat and keeps what is on screen if a refresh fails', () => {
  const home = read('event/[slug]/home/HomeShell.tsx');
  assert.match(home, /HOME_IDLE_REFRESH_INTERVAL_MS = 20000/u);
  assert.match(home, /live \? HOME_REFRESH_INTERVAL_MS : HOME_IDLE_REFRESH_INTERVAL_MS/u);
  assert.match(home, /if \(sameContext\) return current;/u);
});

test('the notice editor loads on demand with a placeholder', () => {
  const content = read('console/events/[id]/content/ContentWorkspace.tsx');
  assert.match(content, /dynamic\(\(\) => import\("\.\/RichEditor"\), \{\s*ssr: false/u);
  assert.doesNotMatch(content, /import RichEditor from/u);
  assert.match(read('event/[slug]/home/HomeHero.tsx'), /decoding="async" fetchPriority="high"/u);
});

test('shell does not show the choose-an-organization gate while the context is still loading', () => {
  const shell = read('console/ConsoleShell.tsx');
  assert.match(shell, /!organization\.context && organization\.loading && !organization\.error\s*\?\s*\(/u);
  // W2 (2026-12-02): the same loading branch draws the address's own header (ConsoleRouteSkeleton falls back to the generic list skeleton).
  assert.match(shell, /<ConsoleRouteSkeleton pageId=\{currentPage\?\.pageId\} eventId=\{eventId\} \/>(?:<\/>)?\s*\)\s*:\s*!organization\.context \?/u);
  // 2026-12-23: the 라이브 이벤트 screens also keep the place of the 「현재 송출」 strip meanwhile, in both loading steps.
  assert.equal(shell.match(/\{broadcastBarWaiting \? <BroadcastBarPlaceholder \/> : null\}/gu)?.length, 2);
  assert.match(read('../lib/use-operator-context.ts'), /loading: true/u, 'the snapshot starts as loading, so the first paint is never the gate');
});

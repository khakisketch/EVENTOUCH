'use strict';

// Reopened 2026-12-01 (owner: MVP 운영 단순화, 메뉴 8개): the event menu is one flat list,
// 현장 모드 is on no menu (route and code stay), the screens under an item light their parent item,
// and the hidden screens stay searchable. The switches above the multi-screen items are plain links.
// Reopened 2026-12-06 (owner: W66 행사 운영 연동): 참여 프로그램 is a screen under 행사 운영
// (was 현장 관리), so the rail is seven items; the bundle keeps the W66 workspace tabs.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, 'apps/web/app/console', rel), 'utf8');
const nav = require('../apps/web/app/console/console-navigation.ts');
const shell = read('ConsoleShell.tsx');

test('the event menu is seven flat items: six work items and 행사 설정 as the last row of the list', () => {
  assert.deepEqual([...nav.EVENT_RAIL_PAGE_IDS],
    ['overview', 'participants', 'messages', 'content', 'operations', 'reports', 'settings']);
  assert.equal(nav.EVENT_PINNED_PAGE_IDS, undefined, 'no pinned row any more (V3.3 V13)');
  assert.deepEqual([...nav.EVENT_RAIL_PAGE_IDS].map(nav.railLabel),
    ['개요', '참가자', '메시지', '행사 페이지', '행사 운영', '결과 보고서', '행사 설정']);
  // No group labels anywhere: the rail renders one untitled group, the phone menu one untitled group.
  assert.doesNotMatch(shell, /nav-section-label|console-menu-hub"|\{hub\.label\}|hubsForQuery/u);
  assert.match(shell, /<div key="items" className="console-nav-group" role="group" aria-label="행사 메뉴">/u);
});

test('every menu parent has one description line (V3.3 V10); entered screens and the overview draw none', () => {
  const expected = {
    events: '관리 중인 행사를 확인하고 운영합니다.',
    clients: '행사를 의뢰한 고객사 정보를 관리합니다.',
    team: '팀원과 행사별 운영 권한을 관리합니다.',
    participants: '신청 접수부터 티켓과 참가자 명단까지 관리합니다.',
    messages: '문자·알림톡을 작성하고 발송 및 예약 내역을 확인합니다.',
    content: '참가자가 휴대폰에서 보는 행사 안내와 디자인을 관리합니다.',
    reports: '행사 통계와 현장 기록을 정리하고 결과 보고서를 작성합니다.',
    settings: '행사 기본 정보, 운영 기능과 진행 단계를 관리합니다.',
  };
  for (const [page, line] of Object.entries(expected)) assert.equal(nav.consolePageDescription(page), line, `${page} description`);
  // A screen under a parent shares its parent's line.
  for (const [page, parent] of [['attendeePage', 'content'], ['photos', 'reports'], ['analysis', 'reports']]) {
    assert.equal(nav.consolePageDescription(page), expected[parent], `${page} shares ${parent}`);
  }
  // 행사 운영 (and the screens under it) has no description line (V8): the title and the 44px tabs only.
  for (const page of ['operations', 'programs', 'booths', 'draws', 'rewards', 'overview', 'participantImport', 'live']) assert.equal(nav.consolePageDescription(page), undefined, `${page} draws no description`);
});

test('현장 모드 is on no menu and in no search result, but its route and code stay', () => {
  assert.equal(nav.EVENT_RAIL_PAGE_IDS.includes('live'), false);
  for (const query of ['현장 모드', '관제', '큐시트', '전광판']) {
    const found = nav.EVENT_RAIL_PAGE_IDS.filter((id) => nav.matchesEventMenu(id, query));
    assert.equal(found.includes('live'), false, `${query} does not lead to 현장 모드`);
    assert.deepEqual(nav.EVENT_RAIL_PAGE_IDS.flatMap((id) => nav.eventMenuShortcuts(id, 'e1', query)).filter((item) => item.pageId === 'live'), []);
  }
  assert.deepEqual(nav.resolveConsolePage('/console/events/e1/live'), { pageId: 'live', eventId: 'e1' });
  assert.equal(nav.consolePageHref('live', 'e1'), '/console/events/e1/live');
  assert.ok(fs.existsSync(path.join(root, 'apps/web/app/console/events/[id]/live/LiveWorkspace.tsx')), 'the live screen is kept, not deleted');
  // Nothing in the menu, the overview or the shell links to it.
  assert.doesNotMatch(read('events/[id]/EventOverview.tsx'), /\/live`|"live"\)|현장 모드 열기/u);
  assert.doesNotMatch(shell, /consolePageHref\("live"/u);
});

test('the hidden screens stay searchable from the item that holds them', () => {
  const lead = (parent, query) => nav.eventMenuShortcuts(parent, 'demo event', query).map(({ label, href, pageId }) => [label, href, pageId]);
  assert.deepEqual(lead('participants', '명단 가져오기'), [['명단 가져오기', '/console/events/demo%20event/participants/import', 'participantImport']]);
  assert.deepEqual(lead('operations', '추첨'), [['프로그램', '/console/events/demo%20event/programs', 'programs'], ['추첨·투표', '/console/events/demo%20event/draws', 'draws']]);
  assert.deepEqual(lead('operations', '경품'), [['경품 지급', '/console/events/demo%20event/rewards', 'rewards']]);
  assert.deepEqual(lead('operations', '스탬프'), [['부스', '/console/events/demo%20event/booths', 'booths']]);
  assert.deepEqual(lead('operations', '지도'), [['부스', '/console/events/demo%20event/booths', 'booths']]);
  assert.deepEqual(lead('reports', '현장 사진'), [['현장 사진', '/console/events/demo%20event/photos', 'photos']]);
  assert.deepEqual(lead('reports', '기간 분석'), [['기간 분석', '/console/events/demo%20event/analysis', 'analysis']]);
  assert.deepEqual(lead('reports', ''), []);
  // The shell applies each screen's own visibility (경품 off, no photo permission) to its shortcut.
  assert.match(shell, /filter\(\(shortcut\) => !shortcut\.pageId \|\| isPageVisible\(shortcut\.pageId\)\)/u);
  // The old names still find the renamed items.
  const items = (query) => nav.EVENT_RAIL_PAGE_IDS.filter((id) => nav.matchesEventMenu(id, query));
  assert.deepEqual(items('운영 현황'), ['overview']);
  assert.deepEqual(items('참가자 명단'), ['participants']);
  assert.deepEqual(items('출입 관리'), ['operations']);
  assert.deepEqual(items('참여 프로그램'), ['operations']);
  assert.deepEqual(items('행사 안내'), ['content']);
  assert.deepEqual(items('참가자 화면'), ['content']);
});

test('a screen under an item lights its parent item', () => {
  const expected = {
    attendeePage: 'content', programs: 'operations', booths: 'operations', draws: 'operations', rewards: 'operations', photos: 'reports', analysis: 'reports',
    participantImport: 'participants',
    overview: 'overview', participants: 'participants', messages: 'messages', content: 'content',
    operations: 'operations', reports: 'reports', settings: 'settings',
  };
  for (const [page, parent] of Object.entries(expected)) assert.equal(nav.railPageFor(page), parent, `${page} lights ${parent}`);
  // Every screen that is not a rail item resolves to one that is (or, for 현장 모드, to itself and no item).
  for (const page of nav.RAIL_HIDDEN_PAGE_IDS) {
    if (page === 'live') assert.equal(nav.railPageFor(page), 'live');
    else assert.ok(nav.EVENT_RAIL_PAGE_IDS.includes(nav.railPageFor(page)), `${page} has a parent item`);
  }
  assert.match(shell, /const railPageId = currentPageId \? railPageFor\(currentPageId\) : undefined;/u);
  assert.match(shell, /aria-current=\{railPageId === pageId \? "page" : undefined\}/u);
});

test('the switches above the multi-screen items are plain links with aria-current', () => {
  const sw = read('console-ui/ConsoleViewSwitch.tsx');
  assert.match(sw, /import Link from "next\/link"/u);
  assert.match(sw, /aria-current=\{selected \? "page" : undefined\}/u);
  assert.doesNotMatch(sw.slice(sw.indexOf("function ConsoleViewSwitch("), sw.indexOf("export type EventContentTab")), /role="tab"|onClick|useState/u, 'the switch itself holds links, not a client-side tab state');
  // One tab rule (V3.3 V9): the switch is underline tabs (no radius, 2px rule, one hairline under the row); a capsule is for list filters.
  const swCss = read('console-ui/console-view-switch.module.css');
  assert.match(swCss, /\.segment \{[^}]*border-bottom: 2px solid transparent; border-radius: 0;/u);
  assert.match(swCss, /\.segment\[data-selected="true"\] \{ border-bottom-color: var\(--brand\);/u);
  assert.match(swCss, /\.switch \{[^}]*border-bottom: 1px solid var\(--line\);/u);
  assert.doesNotMatch(swCss.slice(0, swCss.indexOf("/* The event page has one page index")), /border-radius: var\(--r-pill\)/u, 'no capsule track or segment');
  assert.match(sw, /id: "home", label: "홈"[\s\S]*?notice: "공지", program: "일정", venue: "장소"[\s\S]*?id: "form", label: "신청 양식"/u);
  assert.match(sw, /\.\.\.\(tabs \? \[\] : \[\{ pageId: "reports" as const, label: "보고서" \}\]\),\s*\{ pageId: "photos", label: "현장 사진", show: canManageEvidencePhotos !== false \},\s*\{ pageId: "analysis", label: "기간 분석" \}/u);
  assert.match(sw, /ariaLabel="행사 운영 화면" roomy/u, 'the 행사 운영 switch keeps 44px segments on every pointer');
  // X1·X2 (2026-12-08): four tabs, each judged by its own feature; the old 「부스·경품」 override that sent a stamp-only event to the reception setup is gone.
  assert.match(sw, /\{ pageId: "operations", label: "접수·입장" \},\s*\{ pageId: "programs", label: "프로그램", show: eventFeatures === null \|\| eventFeatures\.some\(feature => PROGRAM_TAB_FEATURES\.includes\(feature\)\) \},\s*\{ pageId: "booths", label: "부스", show: eventFeatures === null \|\| eventFeatures\.includes\("stamp"\) \},\s*\{ pageId: "rewards", label: "경품 지급", show: eventFeatures === null \|\| eventFeatures\.includes\("reward"\) \},/u, "a segment that depends on a feature or permission is drawn while that is unknown, so tabs keep their final place while loading");
  assert.doesNotMatch(sw, /부스·경품|setup=1|#ops-/u, "no tab leads to the reception setup view or one of its anchors");
  assert.match(sw, /current: "operations" \| "programs" \| "booths" \| "rewards"/u);
  assert.match(sw, /if \(shown\.length \+ \(tabs \? 2 : 0\) < 2\) return null;/u, 'one segment draws no switch');
  // 결과 보고서 is one row: 행사 마감 | 보고서 are the report screen's own tabs drawn as the first two segments, so the
  // underlined tab row is gone and 보고서 appears once. Loading and failed states keep the plain 보고서 link.
  const reportsSrc = read('events/[id]/reports/ReportsWorkspace.tsx');
  assert.match(reportsSrc, /<ReportViewSwitch eventId=\{eventId\} current="reports" tabs=\{\s*<ConsoleSectionNav mode="tabs" variant="switch" initialId="reports-list"/u);
  assert.doesNotMatch(reportsSrc, /sectionNav=\{/u, 'no second tab row under the switch');
  assert.match(read('console-ui/ConsoleSectionNav.tsx'), /variant === "switch"/u);
  // Reopened 2026-12-01 (공통 부분 일관성): every bundle puts its switch in the header's one `titleSwitch` slot (no row of its own, no `compact` variant), loading and failed states included.
  assert.doesNotMatch(sw, /compact/u, 'one switch size: it always rides the header top row');
  for (const [file, current] of [['events/[id]/content/ContentWorkspace.tsx', 'content'], ['events/[id]/page/ThemeWorkspace.tsx', 'attendeePage']]) {
    assert.ok(read(file).includes(`sectionNav={<EventPageSwitch eventId={eventId} current="${current}"`), `${file} puts the switch in the header slot`);
  }
  for (const file of ['events/[id]/content/ContentWorkspace.tsx', 'events/[id]/page/ThemeWorkspace.tsx', 'events/[id]/reports/ReportsWorkspace.tsx', 'events/[id]/photos/EvidencePhotosWorkspace.tsx', 'events/[id]/analysis/PeriodAnalysisWorkspace.tsx', 'events/[id]/operations/OperationsWorkspace.tsx', 'events/[id]/rewards/RewardsWorkspace.tsx']) {
    assert.doesNotMatch(read(file), /afterHeader/u, `${file} no longer puts the switch under the header`);
  }
  // Each screen draws its own switch in the same slot, loading and failed states included.
  const wiring = [
    ['events/[id]/content/ContentWorkspace.tsx', 'EventPageSwitch', 'content'],
    ['events/[id]/page/ThemeWorkspace.tsx', 'EventPageSwitch', 'attendeePage'],
    ['events/[id]/reports/ReportsWorkspace.tsx', 'ReportViewSwitch', 'reports'],
    ['events/[id]/photos/EvidencePhotosWorkspace.tsx', 'ReportViewSwitch', 'photos'],
    ['events/[id]/analysis/PeriodAnalysisWorkspace.tsx', 'ReportViewSwitch', 'analysis'],
    ['events/[id]/operations/OperationsWorkspace.tsx', 'OnsiteViewSwitch', '{pageId}'], // reception setup view or 부스 tab (X3)
    ['events/[id]/operations/EntryHome.tsx', 'OnsiteViewSwitch', 'operations'],
    ['events/[id]/rewards/RewardsWorkspace.tsx', 'OnsiteViewSwitch', 'rewards'],
  ];
  for (const [file, component, current] of wiring) {
    const currentProp = current === '{pageId}' ? 'current={pageId}' : `current="${current}"`;
    assert.ok(read(file).includes(`<${component} eventId={eventId} ${currentProp}`), `${file} draws ${component}`);
  }
  // The shell hands the switch the event's features and the photo permission it already knows.
  assert.match(shell, /<ConsoleViewContext\.Provider value=\{viewContext\}>/u);
  assert.match(shell, /canManageEvidencePhotos = shellData\?\.canManageEvidencePhotos \?\? null;/u);
  assert.match(shell, /eventFeatures: scopedHere \? eventFeatures : null/u);
  assert.match(shell, /const scopedHere = shellData\?\.scopedEventId === eventId;/u);
});

test('the 행사 페이지 chip is one model on both screens, and the report card has no second 기간 분석 link', () => {
  // Both screens read the same bootstrap summary through one provider and render the same chip component.
  const hub = read('events/[id]/AttendeeScreenHub.tsx');
  assert.match(hub, /export function AttendeeScreenStatus\(\{ note \}: \{ note\?: string \} = \{\}\)/u);
  // The chip stays in front of the switch while the screen loads or fails, so the switch never slides: one chip wherever one switch is drawn.
  for (const file of ['events/[id]/content/ContentWorkspace.tsx', 'events/[id]/page/ThemeWorkspace.tsx']) {
    const source = read(file);
    const chips = (source.match(/titleAddon=\{<AttendeeScreenStatus\b/gu) ?? []).length;
    assert.equal(chips, (source.match(/sectionNav=\{<EventPageSwitch /gu) ?? []).length, `${file} shows the chip in the header of every state that shows the switch`);
    assert.ok(chips >= 1);
  }
  assert.doesNotMatch(read('events/[id]/reports/ReportsWorkspace.tsx'), /reports-open-analysis/u);
});

test('현장 사진·기간 분석 화면에도 행사 마감 칸이 있다: 보고서 화면의 행사 마감 구역으로 가는 링크, 선택되지 않는다', () => {
  const sw = read('console-ui/ConsoleViewSwitch.tsx');
  assert.match(sw, /const href = item\.href \?\? consolePageHref\(item\.pageId, eventId\);/u);
  assert.match(sw, /const selected = item\.pageId === current && !item\.href;/u, 'a part-of-page link is never the current screen');
  // W69: the 마감 entry lives in the report screen (title addon + in-page switch), not in the shared switch.
  const reportsSrc = read('events/[id]/reports/ReportsWorkspace.tsx');
  assert.match(reportsSrc, /eventCloseHref\(eventId, closeReportId\)/u);
  assert.match(reportsSrc, /\{ id: "event-close", label: "행사 마감"/u);
  assert.match(fs.readFileSync(path.join(root, 'UX-CONTRACT.md'), 'utf8').replace(/\\/g, ''), /결과 보고서 「행사 마감 \| 보고서 \| 현장 사진 \| 기간 분석」/u);
});

test('참여 프로그램 is found by the words for putting a program on the venue screen (L6)', () => {
  const nav = fs.readFileSync(path.join(root, 'apps/web/app/console/console-navigation.ts'), 'utf8');
  assert.match(nav, /programs: "[^"]*전광판 대형 화면 행사장 화면 송출[^"]*"/u);
});

test('the 현장 관리 receiving screen draws the console header once (visible title, 44px tabs); the work area gives the tab row back without 경품 (L11)', () => {
  const staff = fs.readFileSync(path.join(root, 'apps/web/app/staff/staff-event-work.module.css'), 'utf8');
  assert.match(staff, /\.consoleDesk\[data-wide="true"\] > \.fieldStage \{ grid-column: 1; min-height: max\(420px, calc\(100svh - 376px\)\); \}/u);
  assert.match(staff, /\[data-entry-head\]:not\(:has\(\[data-console-view-switch\]\)\) \+ \.consoleDesk\[data-wide="true"\] > \.fieldStage \{ min-height: max\(420px, calc\(100svh - 316px\)\); \}/u);
  const entry = fs.readFileSync(path.join(root, 'apps/web/app/console/events/[id]/operations/entry-home.module.css'), 'utf8');
  assert.match(entry, /\.head:not\(:has\(\[data-console-view-switch\]\)\) \+ \.panel \{ min-height: max\(420px, calc\(100svh - 208px\)\); \}/u);
  const source = fs.readFileSync(path.join(root, 'apps/web/app/console/events/[id]/operations/EntryHome.tsx'), 'utf8');
  assert.doesNotMatch(source, /sr-only|switchRow|data-switch-row/u, 'no hidden h1 and no bare switch row: the header is visible');
  assert.match(source, /<ConsolePageHeader title=\{CONSOLE_PAGES\.operations\.title\} eventName=\{snapshot\?\.name \|\| undefined\} reserveEventLine\s*titleSwitch=\{\(snapshot \? !snapshot\.staff : shellStaff === false\) \? <OnsiteViewSwitch eventId=\{eventId\} current="operations" \/> : !snapshot && shellStaff === null \? <OnsiteViewSwitchPlaceholder \/> : undefined\}[\s\S]*?\/>/u);
  assert.equal((source.match(/\{head\}/gu) || []).length, 4, 'loading, failed, running and idle states all start with the header (one h1 each)');
});

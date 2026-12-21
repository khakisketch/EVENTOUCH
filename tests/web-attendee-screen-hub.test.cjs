'use strict';

// 참가자 화면 게시 상태 (2026-11-21 C안 허브; 2026-12-01 메뉴 구조 1단계로 탭 줄을 없앴다):
// 행사 안내 · 참여 이벤트 · 참가자 화면은 각자 레일 항목이고, 게시 상태 칩 하나를 세 화면이 공유한다.
// 게시 상태 읽기는 읽기 전용이다. 화면 안쪽·주소·게시 동작은 바뀌지 않는다.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { attendeeScreenStatuses, firstPendingTab, hasParticipationFeature, isNeverPublished } = require('../apps/web/lib/attendee-screen-status.ts');

const web = (file) => fs.readFileSync(path.join(__dirname, '..', 'apps', 'web', file), 'utf8');

const publishedPage = { pageExperience: { publishedAt: '2026-11-20T00:00:00Z', draftVersion: 3, publishedVersion: 3 } };

test('design status follows the screen: never published, differs from published, published', () => {
  const never = attendeeScreenStatuses({}, { pageExperience: { publishedAt: null, draftVersion: 1 } });
  assert.deepEqual([never[0].label, never[0].tone, never[0].pending], ['페이지 꾸미기 · 게시 전 초안', 'wait', 1]);
  const differs = attendeeScreenStatuses({}, { pageExperience: { publishedAt: 'x', draftVersion: 4, publishedVersion: 3 } });
  assert.equal(differs[0].label, '페이지 꾸미기 · 게시본과 다름');
  const same = attendeeScreenStatuses({}, publishedPage);
  assert.deepEqual([same[0].label, same[0].tone, same[0].pending], ['페이지 꾸미기 · 게시됨', 'ok', 0]);
});

// Reopened 2026-11-24 (H1): a notice that was never published is saved work (임시 저장), and one
// that was published and then taken down (게시 내림) is a deliberate choice. Neither is "게시 전".
// What waits for a publish review is a published item whose saved draft differs.
test('content status counts only published items with an unpublished edit; 임시 저장 is shown apart', () => {
  const workspace = {
    ...publishedPage,
    notices: [
      { id: 'a', title: '입장', body: '동문', published: true, pinned: false, draft: { title: '입장', body: '동문', pinned: false } },
      { id: 'b', title: '주차', body: '', published: false, pinned: false },
      { id: 'c', title: '식사', body: '12시', published: true, pinned: false, draft: { title: '식사', body: '13시', pinned: false } },
      { id: 'd', title: '내린 공지', body: '', published: false, publishedAt: '2026-11-20T00:00:00Z', pinned: false, draft: { title: '내린 공지', body: '고침', pinned: false } },
    ],
    program: [{ id: 'p', title: '개회', date: '2027-01-16', start: '09:00', end: '10:00', place: '', description: '', published: true, draft: { title: '개회', date: '2027-01-16', start: '09:00', end: '10:00', place: '', description: '' } }],
  };
  const content = attendeeScreenStatuses({}, workspace)[1];
  assert.deepEqual([content.label, content.tone, content.pending, content.drafts], ['안내 내용 · 게시 전 1건 · 임시 저장 1건', 'wait', 1, 1]);
  assert.equal(isNeverPublished(workspace.notices[1]), true);
  assert.equal(isNeverPublished(workspace.notices[3]), false, 'a taken-down notice was published once');
  assert.equal(isNeverPublished(workspace.notices[0]), false);
  const onlyDrafts = attendeeScreenStatuses({}, { ...publishedPage, notices: [workspace.notices[1]], program: [] })[1];
  assert.deepEqual([onlyDrafts.label, onlyDrafts.tone, onlyDrafts.pending], ['안내 내용 · 임시 저장 1건', 'neutral', 0]);
  const takenDown = attendeeScreenStatuses({}, { ...publishedPage, notices: [workspace.notices[3]], program: [] })[1];
  assert.equal(takenDown.pending, 0, 'a deliberate 게시 내림 never waits');
  const clean = attendeeScreenStatuses({}, { ...publishedPage, notices: [workspace.notices[0]], program: [] })[1];
  assert.deepEqual([clean.label, clean.tone], ['안내 내용 · 게시됨', 'ok']);
  const empty = attendeeScreenStatuses({}, { ...publishedPage, notices: [], program: [] })[1];
  assert.deepEqual([empty.label, empty.tone, empty.pending], ['안내 내용 · 등록 없음', 'neutral', 0]);
});

test('programs status appears only for events with a participation feature and never counts as pending', () => {
  const withoutFeature = attendeeScreenStatuses({ features: ['screen'] }, publishedPage);
  assert.deepEqual(withoutFeature.map((item) => item.tab), ['design', 'content']);
  assert.equal(hasParticipationFeature({ features: ['draw'] }), true);
  assert.equal(hasParticipationFeature({ features: ['screen'] }), false);

  // Reopened 2026-11-22: the programs line counts only modules of features that are on, so a module carries its type.
  const workspace = { ...publishedPage, notices: [], program: [], modules: [{ type: 'poll', status: 'OPEN' }] };
  const programs = attendeeScreenStatuses({ features: ['poll', 'draw'] }, workspace, ['DRAFT', 'DRAFT'])[2];
  assert.deepEqual([programs.label, programs.tone, programs.pending], ['참여 프로그램 · 준비 중 2건', 'neutral', 0]);
  const running = attendeeScreenStatuses({ features: ['poll'] }, workspace)[2];
  assert.equal(running.label, '참여 프로그램 · 진행 중 1건');
  const none = attendeeScreenStatuses({ features: ['poll'] }, { ...publishedPage, modules: [] })[2];
  assert.equal(none.label, '참여 프로그램 · 없음');
});

test('the one-click review targets the first tab with something waiting', () => {
  const edited = { id: 'b', title: 't', body: '', published: true, draft: { title: 't', body: '고침', pinned: false } };
  const waiting = attendeeScreenStatuses({}, { pageExperience: { publishedAt: null }, notices: [edited], program: [] });
  // Reopened 2026-11-22: tabCount is what the linked tab itself holds (count stays the hub-wide total).
  assert.deepEqual(firstPendingTab(waiting), { tab: 'design', count: 2, tabCount: 1 });
  const onlyContent = attendeeScreenStatuses({}, { ...publishedPage, notices: [edited], program: [] });
  // source: the 행사 안내 sub-tab that holds it (the hub links straight to it).
  assert.deepEqual(firstPendingTab(onlyContent), { tab: 'content', count: 1, tabCount: 1, source: 'notice' });
  assert.equal(firstPendingTab(attendeeScreenStatuses({}, publishedPage)), null);
});

test('the three screens are plain rail pages that share one provider; the tab row is gone', () => {
  for (const [dir, tab, workspace] of [['page', 'design', 'ThemeWorkspace'], ['content', 'content', 'ContentWorkspace'], ['programs', 'programs', 'ProgramsWorkspace']]) {
    const page = web(`app/console/events/[id]/${dir}/page.tsx`);
    // Reopened 2026-12-01: no tab row under the title, and `afterHeader` is gone from the frame.
    assert.doesNotMatch(page, /AttendeeScreenHub\b(?!["'])|afterHeader/, `${dir} no longer renders the hub tab row`);
    assert.match(page, /import \{ AttendeeScreenProvider \} from "\.\.\/AttendeeScreenHub";/, `${dir} still shares the provider`);
    assert.match(page, new RegExp(`<${workspace} `), `${dir} keeps its own workspace`);
    const source = web(`app/console/events/[id]/${dir}/${workspace}.tsx`);
    // Reopened 2026-12-01 (메뉴 8개, 공통 부분 일관성): the two 행사 페이지 screens carry the ConsoleViewSwitch in the header's `titleSwitch` slot; no screen has the old tab row.
    assert.doesNotMatch(source, /hubStyles/, `${workspace} has no tab row`);
    // v1.2 (2026-12-17): the EventPageSwitch bundle is gone; each screen is its own menu row(s) and the sidebar is the index.
    assert.doesNotMatch(source, /EventPageSwitch/, `${workspace} no longer draws a 행사 페이지 switch`);
  }
  const hub = web('app/console/events/[id]/AttendeeScreenHub.tsx');
  assert.doesNotMatch(hub, /export default function AttendeeScreenHub|data-attendee-screen-hub|aria-current=\{tab === active/, 'the tab row component is gone');
  // Read-only: the hub reads bootstrap and links; it never sends a command.
  assert.match(hub, /\/bootstrap/);
  assert.doesNotMatch(hub, /\/commands|method: "(POST|PUT|PATCH|DELETE)"/u);
  // Plain same-tab links keep the console draft guard in charge of unsaved screens.
  assert.match(hub, /import Link from "next\/link"/);
  // The popover names the screens as the rail does and links to each one's own route.
  // Reopened 2026-12-01 (메뉴 8개): the popover uses the switch's names (화면 디자인 / 안내 내용) and the menu's 참여 프로그램.
  assert.match(hub, /\{ tab: "design", label: "페이지 꾸미기", pageId: "attendeePage" \}/);
  assert.match(hub, /\{ tab: "content", label: "안내 내용", pageId: "content" \}/);
  assert.match(hub, /\{ tab: "programs", label: "참여 프로그램", pageId: "programs" \}/);
  // v1.2: the 안내 내용 review link opens the menu row (공지사항 · 타임테이블 · 행사장 정보) that holds the waiting item.
  assert.match(hub, /notice: "content", program: "contentProgram", venue: "contentVenue"/);
  assert.match(hub, /aria-label="화면별 게시 상태"/);
});

// v1.2 (owner, 2026-12-17): the menu is the proposal's seven groups. The attendee screens are rows of their own: 공지사항 · 타임테이블 · 행사장 정보
// (content tabs), 행사 페이지 (the design, last row of 행사 설정) and the program rows; 참여 프로그램 전체 is a screen without a row.
test('the attendee screens are menu rows of their own; 라이브 이벤트 전체 목록 is a 현황 setting page; 행사 페이지 closes 행사 설정', () => {
  const nav = require('../apps/web/app/console/console-navigation.ts');
  const rows = nav.EVENT_RAIL_PAGE_IDS;
  for (const pageId of ['content', 'contentProgram', 'contentVenue', 'attendeePage']) assert.ok(rows.includes(pageId), `${pageId} is a menu row`);
  // 2026-12-22 owner (2차): 라이브 이벤트는 현황 한 화면 — 목록·종류별 화면은 현황 카드의 「설정」으로 여는 줄 없는 설정 화면.
  assert.equal(rows.includes('programs'), false);
  assert.equal(nav.railPageFor('programs'), 'liveBoard');
  assert.ok(!nav.RAIL_HIDDEN_PAGE_IDS.includes('attendeePage'));
  assert.equal(nav.menuGroupOf('attendeePage').id, 'guide'); // 2026-12-21 owner: 메뉴를 codex 시안 8개로 — 행사 페이지 opens 행사 안내 페이지;
  // 2026-12-21 owner: 메뉴를 codex 시안 8개로 — 행사 페이지 opens the 행사 안내 페이지 section; 행사 게시판 closes it.
  assert.equal(nav.menuGroupOf('attendeePage').items[0], 'attendeePage', '행사 페이지 is the first tab of 행사 안내 페이지');
  assert.equal(nav.EVENT_PINNED_PAGE_IDS, undefined, 'no pinned row any more (V3.3 V13)');
  // Rows light themselves; screens without a row light none (programs) or their parent (analysis).
  for (const pageId of ['content', 'contentProgram', 'contentVenue', 'attendeePage', 'settings']) assert.equal(nav.railPageFor(pageId), pageId);
  assert.equal(nav.railPageFor('analysis'), 'overview');
  assert.equal(nav.consolePageHref('content', 'e1'), '/console/events/e1/content');
  assert.equal(nav.consolePageHref('contentProgram', 'e1'), '/console/events/e1/content/program');
  assert.equal(nav.consolePageHref('contentVenue', 'e1'), '/console/events/e1/content/venue');
  assert.equal(nav.consolePageHref('programs', 'e1'), '/console/events/e1/programs');
  assert.equal(nav.consolePageHref('attendeePage', 'e1'), '/console/events/e1/page');
  // Search finds each row by its old words (일정 → 타임테이블, 장소 → 행사장 정보 ...); 참가자 화면 work leads to 행사 페이지.
  for (const [query, pageId] of [['공지', 'content'], ['공지·안내', 'content'], ['일정', 'contentProgram'], ['장소', 'contentVenue'], ['퀴즈', 'programsQuiz'], ['참가자 화면', 'content'], ['참가자 화면', 'attendeePage'], ['디자인', 'attendeePage'], ['설정', 'settings']]) {
    assert.equal(nav.matchesEventMenu(pageId, query), true, `${query} finds ${pageId}`);
  }
  assert.deepEqual(nav.eventMenuShortcuts('content', 'e1', '공지'), [], 'no shortcut detour: 공지사항 is a menu row');
});

// v1.2 (2026-12-17): the shared editing index (EventPageSwitch) is gone with the bundle; the screens still share one provider and one publish chip.
test('the 행사 페이지 screens share one provider and one publish chip', () => {
  const sw = web('app/console/console-ui/ConsoleViewSwitch.tsx');
  assert.doesNotMatch(sw, /EventPageSwitch/u, 'the 행사 페이지 bundle switch is retired');
  assert.match(sw, /aria-current=\{selected \? "page" : undefined\}/u, 'the current screen is aria-current');
  assert.match(sw, /import Link from "next\/link"/u, 'segments are plain same-tab links, so the draft guard and keyboard work');
  for (const file of ['content/ContentWorkspace.tsx', 'page/ThemeWorkspace.tsx']) {
    const source = web(`app/console/events/[id]/${file}`);
    assert.match(source, /titleAddon=\{<AttendeeScreenStatus \/>\}/u, `${file} shows the one shared chip beside its title`);
  }
  for (const page of ['content/page.tsx', 'content/program/page.tsx', 'content/venue/page.tsx', 'page/page.tsx']) {
    assert.match(web(`app/console/events/[id]/${page}`), /<AttendeeScreenProvider /u, `${page} shares the provider`);
  }
});

test('reopened 2026-11-24: the review link works on the screen that is already open, and says where the waiting items are', () => {
  const hub = web('app/console/events/[id]/AttendeeScreenHub.tsx');
  // Same address means no navigation: the hub tells the open screen instead.
  assert.match(hub, /export const HUB_REVIEW_EVENT = "eventouch:attendee-hub-review";/);
  assert.match(hub, /function dispatchReview\(tab: ScreenTab, source\?: ContentSource, origin\?: HTMLElement \| null\) \{\s*window\.dispatchEvent\(new CustomEvent<HubReviewDetail>\(HUB_REVIEW_EVENT/);
  assert.match(hub, /if \(here\) \{ event\.preventDefault\(\); dispatchReview\(status\.tab, status\.source, event\.currentTarget\); \}/, 'a popover link to the open tab dispatches instead of navigating');
  assert.match(hub, /onClick=\{\(event\) => dispatchReview\(pending\.tab, pending\.source, event\.currentTarget\)\}/, 'the header review on the tab that holds the item dispatches');
  // From another tab the text names the tab, so 참여 이벤트 never reads "nothing to review" beside "게시 전 1건".
  assert.match(hub, /\$\{target\?\.label\}에 게시 전 \$\{pending\.tabCount\}건/);
  const content = web('app/console/events/[id]/content/ContentWorkspace.tsx');
  assert.match(content, /window\.addEventListener\(HUB_REVIEW_EVENT, fromHub\)/);
  assert.match(content, /data-highlight=\{highlight \? "true" : undefined\}/);
  const theme = web('app/console/events/[id]/page/ThemeWorkspace.tsx');
  assert.match(theme, /window\.addEventListener\(HUB_REVIEW_EVENT, onHubReview\)/);
  const programs = web('app/console/events/[id]/programs/ProgramsWorkspace.tsx');
  assert.match(programs, /참가자가 올린 질문·사진·글 중 검토할 항목이 없습니다/, 'the moderation line speaks only for this tab');
});

// Reopened 2026-12-01 (owner picked option A of design-review/structure-pass-20261201.html): the publish
// state is said once. One chip beside the title with a popover, one "게시 검토" at the header right,
// 초안 저장 and 되돌리기 in the design header; the 게시 상태 bar, the 저장된 초안 card and the old pill are gone.
test('reopened 2026-12-01: publish state is one chip beside the title and one 게시 검토 in the header', () => {
  const hub = web('app/console/events/[id]/AttendeeScreenHub.tsx');
  const css = web('app/console/events/[id]/attendee-screen-hub.module.css');
  // The removed bar: no 게시 상태 group, no phone summary line, no orange review link, no tab dot.
  assert.doesNotMatch(hub, /aria-label="게시 상태"|게시 상태 ·|styles\.status\b|styles\.review\b|styles\.summary\b|styles\.dot\b|게시 전 항목 있음/u);
  assert.doesNotMatch(css, /\.status\s*\{|\.statusLabel|\.chips|\.review\b|\.summary\b|\.dot\s*\{/u);
  // The chip is a real button with aria-expanded; the popover closes with Esc and gives focus back.
  assert.match(hub, /export function AttendeeScreenStatus\(\{ note \}: \{ note\?: string \} = \{\}\)/);
  assert.match(hub, /<button\s+ref=\{triggerRef\}\s+type="button"\s+className=\{styles\.statusChip\}\s+data-attendee-status-chip=""\s+aria-expanded=\{open\}\s+aria-controls=\{open \? popoverId : undefined\}/);
  assert.match(hub, /event\.key === "Escape"[\s\S]*?setOpen\(false\);\s*triggerRef\.current\?\.focus\(\);/, 'Esc closes the popover and returns focus to the chip');
  assert.match(hub, /document\.addEventListener\("pointerdown", onPointerDown, true\)/, 'a click outside closes it');
  assert.match(hub, /게시 전 \$\{waiting\}건/);
  assert.match(hub, /"게시됨"/);
  assert.match(css, /\.statusChip\s*\{[^}]*min-height:\s*44px/s, 'the chip is a 44px target');
  assert.match(css, /\.popoverLink\s*\{[^}]*min-height:\s*44px/s);
  // The review button: same on every screen, never publishes by itself, only the design tab owns the orange.
  assert.match(hub, /export function AttendeeScreenReview\(\{ own, primary = false \}/);
  assert.match(hub, /const variant = primary \? "primary" : "secondary";/);
  assert.doesNotMatch(hub, /\/commands|method: "(POST|PUT|PATCH|DELETE)"/u, 'read-only: no command from the hub');
  // The tab row and its count badge are gone; the chip alone says how many wait.
  assert.doesNotMatch(css, /\.tabs?\b|\.count\b/u);
  assert.doesNotMatch(hub, /styles\.count|styles\.tabs?\b/u);
  // Every workspace shows the chip beside the title and the review in its header; the provider wraps each screen.
  for (const [dir, tab, workspace, primary] of [['page', 'design', 'ThemeWorkspace', true], ['content', 'content', 'ContentWorkspace', false], ['programs', 'programs', 'ProgramsWorkspace', null]]) {
    const page = web(`app/console/events/[id]/${dir}/page.tsx`);
    assert.match(page, new RegExp(`<AttendeeScreenProvider eventId=\\{id\\} active="${tab}">\\s*(?:\\{creating \\? <NewEventWorkspace eventId=\\{id\\} kind=\\{kind\\} \\/> : )?<${workspace} `), `${dir} is wrapped by the provider`);
    const source = web(`app/console/events/[id]/${dir}/${workspace}.tsx`);
    assert.match(source, /titleAddon=\{<AttendeeScreenStatus\b/, `${workspace} puts the chip at the start of the top row`);
    // W58: 참여 프로그램 has nothing to publish, so it carries the chip only.
    if (primary === null) { assert.doesNotMatch(source, /<AttendeeScreenReview/, `${workspace} offers no 게시 검토`); continue; }
    assert.match(source, /<AttendeeScreenReview/, `${workspace} has the one 게시 검토`);
    assert.equal(/<AttendeeScreenReview\s+primary/.test(source), primary, `${workspace}: only the design screen makes 게시 검토 the orange action`);
  }
  // The design header: ghost 초안 저장, ⋯ 되돌리기 menu, and the old save card, 되돌리기 block and pill are gone.
  const theme = web('app/console/events/[id]/page/ThemeWorkspace.tsx');
  assert.match(theme, /id="theme-save-draft" variant=\{dirty \? "secondary" : "ghost"\}/, 'save is secondary with unsaved changes, ghost otherwise: the one orange stays the 게시 검토');
  assert.match(theme, /<AttendeeScreenMenu\s+label="더 보기"/);
  assert.doesNotMatch(theme, /<AttendeeScreenMenu\s+label="되돌리기"/, 'no second menu or QR button in the wide header: one primary, 초안 저장 and one 더 보기');
  assert.doesNotMatch(theme, /page-recovery-heading|recoveryGroup|저장된 초안 → 편집 중|workflowHelp|disabledReason|saveBar/u);
  assert.match(theme, /<div className="sr-only">\s*\{saveReason \? <p id="theme-save-reason">[\s\S]*?\{publishReason && !publishNeeds \? <p id="theme-publish-reason">/, 'the everyday reasons (nothing to save or publish) are screen-reader text; the one needed step is visible');
  // 공지·안내: the editor carries its own 게시 검토, so the header one stands down while an editor is on screen.
  const content = web('app/console/events/[id]/content/ContentWorkspace.tsx');
  assert.match(content, /const editorOnScreen = activeNoticeEditor \|\| activeProgramEditor \|\| activeTab === "venue";/);
  assert.match(content, /const headerReview = !editorOnScreen && /);
  // The existing server calls and receipts are untouched.
  assert.match(theme, /command: "attendee\.page\.publish-reviewed"/);
  assert.match(theme, /command: "attendee\.page\.save"/);
});

// Review fix 2026-12-01: focus never drops to <body> when a hub control unmounts, and the design header's
// 게시 검토 stays truthful while the user has unsaved work.
test('polish 2026-12-02: the design tab puts the phone on the right, like the 안내 내용 tab', () => {
  const css = web('app/console/events/[id]/page/studio.module.css');
  assert.match(css, /\.studio \{\s*display: grid;\s*grid-template-columns: minmax\(0, 1fr\) 300px;/u);
  assert.match(css, /\.studio > \.panel \{ grid-column: 1; grid-row: 1; \}\s*\.studio > \.stage \{ grid-column: 2; grid-row: 1; \}/u);
  assert.match(css.slice(css.indexOf('@media (max-width: 900px)')), /\.studio > \.panel, \.studio > \.stage \{ grid-column: auto; grid-row: auto; \}/u, 'below 900px the phone leaves the page and the stack keeps its DOM order');
});

test('reopened 2026-12-01: a review request on the open screen always leaves focus on something', () => {
  const hub = web('app/console/events/[id]/AttendeeScreenHub.tsx');
  // The fallback chain: waiting row, 장소 form heading, enabled 게시 검토, save region, then the chip itself.
  assert.match(hub, /REVIEW_FOCUS_TARGETS = \['\[data-highlight="true"\]', "#content-venue-heading", "#theme-publish-review", "#theme-save", "\[data-attendee-status-chip\]"\]/);
  assert.match(hub, /window\.requestAnimationFrame\(\(\) => window\.requestAnimationFrame\(\(\) => \{[\s\S]*?active !== document\.body && active !== origin && active\.isConnected\) return;/, 'a screen that already moved focus keeps it');
  assert.match(hub, /target\.matches\(":disabled"\)\) continue;[\s\S]*?target\.focus\(\{ preventScroll: true \}\);\s*if \(document\.activeElement === target\) return;/, 'a disabled or unfocusable candidate is skipped');
  assert.match(hub, /data-attendee-status-chip=""/);
  const theme = web('app/console/events/[id]/page/ThemeWorkspace.tsx');
  assert.match(theme, /review && !review\.matches\(":disabled"\) \? review : document\.getElementById\("theme-save"\)/, 'a disabled 게시 검토 cannot take the focus, so the save region does');
  const content = web('app/console/events/[id]/content/ContentWorkspace.tsx');
  assert.match(content, /row\?\.focus\(\{ preventScroll: true \}\);/, 'the waiting row takes focus');
  assert.match(content, /data-highlight=\{highlight \? "true" : undefined\} tabIndex=\{highlight \? -1 : undefined\}/, 'the waiting row can take it');
  assert.match(content, /<h3 className=\{styles\.groupTitle\} id="content-venue-heading" tabIndex=\{-1\}>장소 기본<\/h3>/, 'the 장소 form heading catches focus when the header review stands down');
});

test('reopened 2026-12-01: the header review follows permissions and leaves no empty actions slot', () => {
  const content = web('app/console/events/[id]/content/ContentWorkspace.tsx');
  assert.match(content, /const headerReview = !editorOnScreen && \(activeTab === "program" \? canWritePrograms : canWritePage\) \? <AttendeeScreenReview \/> : null;/, 'no review button for someone who cannot write that tab');
  assert.match(content, /className=\{styles\.tabActions\}>\{headerReview\}\{headerAdd\}/, 'actions sit next to the current editor');
  const programs = web('app/console/events/[id]/programs/ProgramsWorkspace.tsx');
  assert.doesNotMatch(programs, /<AttendeeScreenReview/, 'no publish review on a screen with nothing to publish (W58)');
  const row = web('app/console/events/[id]/programs/DrawEventRow.tsx');
  assert.match(row, /href=\{stageHref\} aria-describedby=\{id\}>[\s\S]{0,160}button\.label\}<\/ProductLink>/, 'each repeated stage link names its row (2026-12-08: one button at the top of the opened row)');
});

test('reopened 2026-12-01: the design header never says "nothing to publish" while there is local work, and says the one needed step', () => {
  const theme = web('app/console/events/[id]/page/ThemeWorkspace.tsx');
  assert.match(theme, /own=\{alreadyPublished && !dirty && !upload \? undefined : \{/, 'unsaved changes or an upload keep the design screen\'s own button');
  assert.match(theme, /alreadyPublished && !dirty && !upload \? "게시된 내용과 같아 게시할 변경이 없습니다\."/, 'the "same as published" reason is only given with no local work');
  assert.match(theme, /const publishDescribedBy = canPublish \? undefined : publishReason \? "theme-publish-reason" : dirty \|\| uploadBlocked \? \(uploadBlocked \? "theme-upload-help" : "theme-publish-help"\)/);
  // The one action-needed reason is a visible muted line (not only sr-only or a title).
  // W57: the reason moved onto the docked button bar, beside the buttons it explains.
  assert.match(theme, /\{publishNeeds \? <p id=\{publishNeeds\.id\} className=\{styles\.help\} data-bar-help>\{publishNeeds\.text\}<\/p> : null\}/u);
  assert.match(theme, /const publishNeeds = publishReason && \(state\.archived \|\| conflict\) \? \{ id: "theme-publish-reason", text: `게시 검토: \$\{publishReason\}` \}\s*: publishNeedsSave \? \{ id: "theme-publish-help", text: "초안을 저장하면 게시 검토를 할 수 있습니다\." \}/);
  const barAt = theme.indexOf('headerActions={');
  const lineAt = theme.indexOf('{publishNeeds ? <p');
  assert.ok(barAt > 0 && lineAt > barAt && lineAt < theme.indexOf('{saveButton}', barAt) && lineAt < theme.indexOf('feedback={', barAt), 'the line sits with the header buttons, before 초안 저장');
  assert.doesNotMatch(theme, /id="theme-publish-help"/, 'the help id exists only once, on the visible line');
});

// The 되돌리기 ⋯ menu follows the WAI-ARIA menu-button pattern, tested at the same strictness as the chip.
test('reopened 2026-12-01: the header ⋯ menu is a keyboard-complete menu button', () => {
  const hub = web('app/console/events/[id]/AttendeeScreenHub.tsx');
  const menu = hub.slice(hub.indexOf('export function AttendeeScreenMenu'));
  const css = web('app/console/events/[id]/attendee-screen-hub.module.css');
  // Roles and state.
  assert.match(menu, /aria-haspopup="menu" aria-expanded=\{open\}\s*aria-controls=\{open \? menuId : undefined\}/);
  assert.match(menu, /role="menu" aria-labelledby=\{triggerId\}/);
  assert.match(menu, /role="menuitem" tabIndex=\{-1\}/, 'items are roving-focus targets, not tab stops');
  // Closed trigger: ArrowDown/ArrowUp open on the first/last enabled item.
  assert.match(menu, /\(event\.key === "ArrowDown" \|\| event\.key === "ArrowUp"\) && event\.target === triggerRef\.current[\s\S]*?startAtRef\.current = event\.key === "ArrowUp" \? "last" : "first";\s*setOpen\(true\);/);
  assert.match(menu, /list\[startAtRef\.current === "last" \? list\.length - 1 : 0\] \?\? menuRef\.current\)\?\.focus\(\)/, 'opening moves focus into the menu');
  // Open menu: Arrow/Home/End among enabled items only, wrapping.
  assert.match(menu, /\[role="menuitem"\]:not\(:disabled\)/);
  assert.match(menu, /\["ArrowDown", "ArrowUp", "Home", "End"\]\.includes\(event\.key\)/);
  assert.match(menu, /event\.key === "ArrowDown"\) next = current < 0 \? 0 : \(current \+ 1\) % list\.length;/);
  assert.match(menu, /event\.key === "ArrowUp"\) next = current <= 0 \? list\.length - 1 : current - 1;/);
  assert.match(menu, /event\.key === "End"\) next = list\.length - 1;/);
  // Esc returns focus to the trigger; Tab closes; an outside pointer closes.
  assert.match(menu, /event\.key === "Escape"\) \{\s*event\.preventDefault\(\);\s*event\.stopPropagation\(\);\s*close\(true\);/);
  assert.match(menu, /event\.key === "Tab"\) \{ close\(true\); return; \}/);
  assert.match(menu, /document\.addEventListener\("pointerdown", onPointerDown, true\)/);
  assert.match(menu, /if \(restoreFocus\) triggerRef\.current\?\.focus\(\);/);
  // Choosing an item closes the menu (focus back on the trigger) before running it; a click on the trigger toggles.
  assert.match(menu, /onClick=\{\(\) => \{\s*close\(true\);\s*item\.onSelect\(\);/);
  assert.match(menu, /if \(open\) \{ close\(true\); return; \}/);
  // A menu with nothing to do is not offered.
  assert.match(menu, /const allDisabled = items\.every\(\(item\) => item\.disabled\);/);
  assert.match(menu, /endContent=\{<MoreIcon \/>\} disabled=\{allDisabled\}/);
  assert.match(css, /\.menuItem\s*\{[^}]*min-height:\s*44px/s, 'items are 44px targets');
});

test('reopened 2026-11-24: the editor says what is true about reaching attendees; a status says why an item is not live', () => {
  const content = web('app/console/events/[id]/content/ContentWorkspace.tsx');
  assert.doesNotMatch(content, /게시 전까지 참가자에게는 보이지 않습니다\./, 'the old line was also shown for an item that is already published');
  assert.match(content, /게시 중입니다\. 수정하면 다시 게시해야 반영됩니다\./u);
  assert.match(content, /live: "게시 중", edit: "게시 대기", draft: "임시 저장", off: "게시 내림"/);
  assert.match(content, /function contentStatusOf/);
  // v1.2 (2026-12-17): a tab is a menu row with its own address, so a success banner (component state) cannot cross to another tab; the switch navigates.
  assert.match(content, /const href = consolePageHref\(CONTENT_TAB_PAGE\[next\], eventId\);\s*if \(href && confirmLeave\(\)\) router\.push\(`\$\{href\}\$\{typeof window === "undefined" \? "" : window\.location\.search\}`\);/);
});

test('reopened 2026-12-01: no tab row left to keep still, so the shared header frame is gone; day labels are M월 D일 (요일)', () => {
  const css = web('app/console/events/[id]/attendee-screen-hub.module.css');
  assert.doesNotMatch(css, /\.frame\b/);
  for (const file of ['page/ThemeWorkspace.tsx', 'content/ContentWorkspace.tsx', 'programs/ProgramsWorkspace.tsx']) {
    assert.doesNotMatch(web(`app/console/events/[id]/${file}`), /hubStyles\.frame/, `${file} no longer uses the header frame`);
  }
  const { formatDay, formatDayTime } = require('../apps/web/lib/screen-hub-date.ts');
  const now = new Date(2026, 10, 24, 12);
  assert.equal(formatDay('2026-11-28', now), '11월 28일 (토)');
  assert.equal(formatDay('2027-01-16', now), '2027년 1월 16일 (토)');
  assert.equal(formatDay('not a date', now), 'not a date');
  assert.equal(formatDay('2027-02-30', now), '2027-02-30', 'an impossible day is shown as typed');
  assert.equal(formatDayTime(new Date(2026, 10, 24, 15, 7).toISOString(), now), '11월 24일 (화) 오후 3:07');
  assert.equal(formatDayTime(new Date(2026, 10, 24, 0, 5).toISOString(), now), '11월 24일 (화) 오전 12:05');
});

test('reopened 2026-11-24: banner pictures are shrunk in the browser instead of refused at 600KB', () => {
  const theme = web('app/console/events/[id]/page/ThemeWorkspace.tsx');
  assert.match(theme, /import \{ fitImage \} from "\.\.\/\.\.\/\.\.\/\.\.\/\.\.\/lib\/image-fit";/);
  assert.match(theme, /fitted = await fitImage\(file\);/);
  assert.doesNotMatch(theme, /배너 이미지는 600KB 이하로 올려주세요/);
  assert.match(theme, /사진을 자동으로 줄여 올렸습니다/);
});

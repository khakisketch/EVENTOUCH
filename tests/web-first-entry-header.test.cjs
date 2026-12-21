'use strict';

// W2 (2026-12-02, docs/design-decisions.md V12/V38/W2): on a direct visit or a reload the shell draws a skeleton while the
// account and its role are unknown. It must hold the address's own header (title, description, tab row) at its final place,
// so nothing moves when the screen takes over. Source contracts here; the measured positions (h1, description, tab row and
// header height, same before and after the role arrives, 1440 and 390) come from the isolated browser run.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { WORK_TABS } = require('./helpers/work-tabs.cjs');

const APP = path.join(__dirname, '..', 'apps', 'web', 'app', 'console');
const read = (rel) => fs.readFileSync(path.join(APP, rel), 'utf8');

test('the shell skeleton is the route skeleton, built from the real page header', () => {
  const shell = read('ConsoleShell.tsx');
  assert.match(shell, /<ConsoleRouteSkeleton pageId=\{currentPage\?\.pageId\} eventId=\{eventId\} \/>/u);
  const skeleton = read('console-ui/ConsoleRouteSkeleton.tsx');
  assert.match(skeleton, /<ConsolePage\b[\s\S]*<ConsoleSkeleton shape=\{ROUTE_SKELETON_SHAPES\[pageId\]\} \/>/u, 'the header is ConsolePage itself, only the body is placeholder blocks');
  assert.match(skeleton, /<ConsoleRouteTabs pageId=\{pageId\} eventId=\{id\} \/>/u);
  assert.match(skeleton, /role="status"/u, 'the load is still announced');
  assert.match(skeleton, /^"use client";/u, 'it uses the event-close hook, so it is a client component');
  // The overview and the entered screens draw what their own loading state draws.
  assert.match(skeleton, /eventLine=\{pageId === "overview" \? false : undefined\}/u);
  assert.match(skeleton, /description=\{pageId === "overview" \? "\\u00a0" : undefined\}/u);
  // v1.2 (2026-12-17): 무대 진행 is a tab of 럭키드로우 (and 순위 투표 of 투표/설문), no longer an entered screen, so only
  // participantImport and messageCompose keep a back link to their parents.
  assert.match(skeleton, /ENTERED_PARENT[^=]*= \{[^}]*participantImport: "participants"[^}]*\}/u, 'participantImport keeps its parent (2026-12-21: 작성 is a tab of 문자·알림톡, no back link)');
  assert.doesNotMatch(skeleton, /ENTERED_PARENT[^=]*= \{[^}]*draws:/u, 'the stage screens are tabs now, not entered screens');
  // The back link is drawn in place but inert.
  assert.match(skeleton, /label: CONSOLE_PAGES\[parent\]\.label, inert: true/u);
  assert.doesNotMatch(read('events/[id]/draws/DrawsWorkspace.tsx'), /back=\{\{/u, 'the stage screen has no back link to draw ahead');
  const header = read('console-ui/ConsolePageHeader.tsx');
  assert.match(header, /inert=\{back\.inert\} aria-hidden=\{back\.inert \? "true" : undefined\} tabIndex=\{back\.inert \? -1 : undefined\}/u);
  // An address or an event id it cannot place keeps the generic skeleton.
  assert.match(skeleton, /<ConsolePageSkeleton shape="list" \/>/u);
});

test('the tab row of a loading address is inert and cannot be pressed before the account is known', () => {
  const sw = read('console-ui/ConsoleViewSwitch.tsx');
  assert.match(sw, /inert=\{inert\} aria-hidden=\{inert \? "true" : undefined\}/u, 'bundle switches take the inert flag');
  // v1.2 (2026-12-17): the switches are the ones the menu rows need (one row, more than one screen); pageViewSwitch hands each its inert flag.
  // 2026-12-22 owner (2차): 라이브 이벤트 설정 화면의 막대(LuckyDrawViewSwitch·PollViewSwitch)는 없다.
  assert.doesNotMatch(sw, /LuckyDrawViewSwitch|PollViewSwitch/u);
  for (const name of ['FormViewSwitch', 'OverviewViewSwitch', 'ReportViewSwitch']) {
    assert.match(sw, new RegExp(`<${name} eventId=\\{eventId\\} current=\\{pageId\\} inert=\\{inert\\} />`, 'u'), `${name} is drawn inert for its address`);
  }
  assert.match(sw, /const bundle = pageViewSwitch\(pageId, eventId, true\);/u, 'the skeleton asks for every switch inert');
  // The 행사 페이지 sidebar index (EventPageSwitch, W73) and the old bundle switches are gone with the old menu.
  const skeleton = read('console-ui/ConsoleRouteSkeleton.tsx');
  assert.doesNotMatch(skeleton, /sectionNav|EventPageSwitch/u);
  assert.doesNotMatch(sw, /ParticipantsViewSwitch|OnsiteViewSwitch|EventPageSwitch/u);
  assert.match(sw, /<nav className=\{styles\.switch\} aria-label=\{work\.ariaLabel\} data-console-view-switch="" inert aria-hidden="true">/u);
  assert.match(sw, /tabIndex=\{inert \? -1 : undefined\}/u, 'where inert is not supported the links still stay out of the tab order');
});

test('the work tabs drawn ahead of their workspace come from the same constants as the workspace', () => {
  const sw = read('console-ui/ConsoleViewSwitch.tsx');
  // The skeleton owns no tab text: it reads the shared definitions.
  // v1.2 (2026-12-17): the in-screen tab rows left are 기본 설정 and 안내 문자 관리; the programs and the send history hold no tab row of their own.
  assert.match(sw, /import \{ MESSAGE_TEMPLATE_WORK_TABS, SETTINGS_WORK_TABS, type WorkTabsSpec \} from "\.\/console-work-tabs";/u);
  assert.match(sw, /PENDING_WORK_TABS[^=]*= \{\s*settings: SETTINGS_WORK_TABS,\s*messageTemplates: MESSAGE_TEMPLATE_WORK_TABS,\s*\};/u);
  for (const label of ['기본 정보', '운영 기능', '진행 단계', '전체 프로그램', '응답·검토', '대형 화면 관리', '발송 내역', '예약 발송', '자동 안내', '템플릿']) {
    assert.ok(!sw.includes(`"${label}"`), `ConsoleViewSwitch does not repeat the tab "${label}"`);
  }
  assert.match(sw, /work\.tabs\.map\(\(tab, index\) => \(\s*<span key=\{tab\.id\}[^>]*>\{tab\.label\}<\/span>/u, 'the skeleton draws the base label of every tab');
  // Each workspace draws its tab row from the same constants.
  const workspaces = {
    SETTINGS_WORK_TABS: 'events/[id]/settings/SettingsWorkspace.tsx',
    PROGRAMS_WORK_TABS: 'events/[id]/programs/ProgramsWorkspace.tsx',
    MESSAGE_TEMPLATE_WORK_TABS: 'events/[id]/messages/MessagingWorkspace.tsx',
  };
  for (const [name, file] of Object.entries(workspaces)) {
    const source = read(file);
    assert.ok(source.includes(`ariaLabel={${name}.ariaLabel}`), `${file}: the row is named from ${name}`);
    assert.ok(source.includes(`label={${name}.navLabel}`), `${file}: the tablist is named from ${name}`);
    assert.match(source, new RegExp(`items=\\{${name}\\.tabs[.}]`, 'u'), `${file}: the items are ${name}.tabs`);
    assert.match(source, /console-ui\/console-work-tabs";/u, `${file} imports the shared definition`);
    for (const stale of [/ariaLabel="(행사 설정|참여 프로그램|메시지) 화면"/u, /label="(행사 설정|참여 프로그램|메시지) 업무"/u]) assert.doesNotMatch(source, stale, `${file} keeps no private copy of the names`);
  }
  // The definitions: names, order, and what the skeleton cannot know yet (marked where it applies).
  assert.match(WORK_TABS, /SETTINGS_WORK_TABS: WorkTabsSpec = \{\s*ariaLabel: "행사 설정 화면",\s*navLabel: "행사 설정 업무",\s*tabs: \[SETTINGS_TABS\.basics, SETTINGS_TABS\.features\],\s*\};/u);
  assert.match(WORK_TABS, /PROGRAMS_WORK_TABS: WorkTabsSpec = \{\s*ariaLabel: "참여 프로그램 화면",\s*navLabel: "참여 프로그램 업무",\s*tabs: \[PROGRAMS_TABS\.all, PROGRAMS_TABS\.review\],\s*rowWhen: /u, 'the programs row is conditional and says so');
  assert.match(WORK_TABS, /label: "템플릿", attentionLabel: "템플릿 · 확인 필요"/u, 'the templates tab marks its alternative label');
  assert.match(WORK_TABS, /id: "history-heading", label: "발송 관리" \}/u, 'message tabs keep their own names');
  assert.match(read('events/[id]/programs/ReviewDrawer.tsx'), /REVIEW_TAB_ID = PROGRAMS_TABS\.review\.id;/u);
  assert.match(read('events/[id]/programs/ProgramsWorkspace.tsx'), /ALL_TAB_ID = PROGRAMS_TABS\.all\.id;/u);
  // The two known limits are written down where the decision lives.
  const decisions = fs.readFileSync(path.join(__dirname, '..', 'docs', 'design-decisions.md'), 'utf8');
  assert.match(decisions, /- W2\..*알려진 한계: 경품이 꺼진 행사의 현장 관리.*관리 권한 없는 참여 프로그램/u);
});

test('screens that keep a chip or a spacing class in their ready header keep it while loading too', () => {
  // v1.2 (2026-12-17): the programs screen is one work screen behind seven menu rows; its page id and its switch (럭키드로우, 투표/설문 only) depend on the row.
  const programs = read('events/[id]/programs/ProgramsWorkspace.tsx');
  assert.equal(programs.match(/<ConsolePage pageId=\{listPageId\} eventId=\{eventId\} titleSwitch=\{kindSwitch\} titleAddon=\{<AttendeeScreenStatus \/>\}>/gu)?.length, 2, 'loading and failed');
  const roster = read('events/[id]/participants/ParticipantList.tsx');
  assert.equal(roster.match(/eventId=\{eventId\} className=\{styles\.workbenchPage\}>/gu)?.length, 2, 'loading and failed');
  const css = read('console-ui/console-ui.module.css');
  assert.match(css, /\.pageHeader\[data-event-line="off"\]:not\(\[data-actions="below"\]\):not\(:has\(\.pageActions\)\) \{ grid-template-rows: auto auto minmax\(var\(--control-min-size\), auto\) auto auto auto; \}/u);
});

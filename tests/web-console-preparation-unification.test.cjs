'use strict';

// Preparation/operations/communications unification: the four workspaces
// below render inside the shared ConsolePage frame with shared sections,
// feedback, actions, nav and dialogs. Per-page header/back rows, outer
// widths, card chrome and modal focus traps are gone; domain logic,
// safeguards and pinned operational copy stay. Source-only assertions;
// rendering is verified against live builds outside the suite.

const { test } = require('node:test');
const { readMessageWorkspaceSource } = require('./helpers/message-sources.cjs');
const { WORK_TABS } = require('./helpers/work-tabs.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const WEB = path.join(__dirname, '..', 'apps', 'web');

function read(rel) {
  return fs.readFileSync(path.join(WEB, rel), 'utf8');
}

const PAGES = {
  messages: readMessageWorkspaceSource(),
  settings: read('app/console/events/[id]/settings/SettingsWorkspace.tsx'),
  content: read('app/console/events/[id]/content/ContentWorkspace.tsx'),
  operations: read('app/console/events/[id]/operations/OperationsWorkspace.tsx'),
};

test('preparation pages render inside the shared ConsolePage frame', () => {
  for (const [pageId, source] of Object.entries(PAGES)) {
    // 행사 운영 (X3, 2026-12-08): the one operations workspace draws both the reception setup view and the 부스 tab, so its frame takes the page id of its view.
    if (pageId === 'operations') {
      // v1.2 (2026-12-17): the 부스 view is two menu rows, picked by the mode hint.
      assert.match(source, /const pageId = boothsView \? \(modeHint === "STAFF" \? "boothsStaff" : "booths"\) : "operations";/u, 'operations names its view page once');
      assert.match(source, /<ConsolePage\s+pageId=\{pageId\}/u, 'operations uses the shared frame');
    } else if (pageId === 'content') {
      // v1.2 (2026-12-17): the content workspace serves three menu rows (공지사항, 타임테이블, 행사장 정보), so its frame takes the page id of its tab.
      assert.match(source, /const pageId = CONTENT_TAB_PAGE\[tab\];/u, 'content names its tab page once');
      assert.match(source, /<ConsolePage\s+pageId=\{pageId\}/u, 'content uses the shared frame');
    } else if (pageId === 'messages') {
      // v1.2 (2026-12-17): the message screens are three menu rows (발송, 안내 문자 관리, 발송 대기 목록): the frame takes the row of its view, or the compose page.
      assert.match(source, /<ConsolePage pageId=\{listPageId\}/u, 'messages uses the shared frame for its list views');
      assert.match(source, /<ConsolePage pageId="messageCompose"/u, 'and for the compose page');
    } else {
      assert.match(source, new RegExp(`<ConsolePage pageId="${pageId}"`), `${pageId} uses the shared frame`);
    }
    assert.match(source, /eventId=\{eventId\}/, `${pageId} scopes the frame to the event`);
    assert.match(source, /from "\.\.\/\.\.\/\.\.\/console-ui\/console-ui\.module\.css"/, `${pageId} uses shared layout classes`);
  }
});

test('preparation pages no longer invent their own header chrome', () => {
  for (const [pageId, source] of Object.entries(PAGES)) {
    assert.doesNotMatch(source, /import ConsolePageHeader,/, `${pageId} does not render a private header`);
    assert.doesNotMatch(source, /label: "← 운영 현황"/u, `${pageId} has no per-page back row; the rail owns event navigation`);
  }
});

test('settings exposes its zones on one workbench page', () => {
  assert.doesNotMatch(PAGES.settings, /role="tablist"/u);
  assert.doesNotMatch(PAGES.settings, /role="tabpanel"/u);
  // Reopened 2026-12-02 (V3.3 V35): 행사 설정 is three underline tabs 「기본 정보 | 운영 기능 | 진행 단계」 in the page header (the shared
  // ConsoleSectionNav tabs frame); the old #settings-* anchors and closeStep still land on their section by opening its tab.
  assert.match(PAGES.settings, /<ConsoleSectionNav mode="tabs" variant="switch"/u);
  for (const label of ['label: "기본 정보"', 'label: "운영 기능"', 'label: "진행 단계"']) assert.ok(WORK_TABS.includes(label), `settings tab ${label} (shared definition)`);
  assert.match(PAGES.settings, /SETTINGS_WORK_TABS\.tabs\.map\(\(tab\) => \(\{\s*\.\.\.tab,\s*mark:/u, 'the tabs come from the shared definition, with the unsaved marks');
  assert.match(PAGES.settings, /titleSwitch=\{settingsTabs\}/u, 'the tabs are drawn while loading and failed too');
  for (const label of ['기본 정보', '참가 접수', '운영 기능', '진행 단계']) {
    assert.ok(PAGES.settings.includes(label), `settings zone reaches ${label}`);
  }
  for (const id of ['settings-basics', 'settings-intake', 'settings-features', 'settings-stage']) {
    assert.ok(PAGES.settings.includes(id), `settings keeps deep-link anchor ${id}`);
  }
  // The attendee-page supporting block is content, never a zone of its own.
  assert.doesNotMatch(PAGES.settings, /label: "참가자 페이지"/u);
  assert.doesNotMatch(PAGES.content, /<ConsoleSectionNav/u);
  // Reopened 2026-12-06 (owner: W73 공통 편집 목록): one body index across 홈·공지·일정·장소·신청 양식.
  // v1.2 (2026-12-17): the EventPageSwitch bundle is gone; 공지사항·타임테이블·행사장 정보 are menu rows that open this workspace on one tab.
  assert.doesNotMatch(PAGES.content, /EventPageSwitch|sectionNav=/u);
  for (const id of ['notice', 'program', 'venue']) {
    assert.match(PAGES.content, new RegExp(`contentTab=\\{[^}]*\\}|"${id}": "${id}"|activeTab === "${id}"|case "${id}"`), `content index reaches ${id}`);
  }
  // Field operations reads as one page; its anchors stay for deep links.
  assert.doesNotMatch(PAGES.operations, /<ConsoleSectionNav/u);
  for (const id of ['ops-desks', 'ops-booths']) {
    assert.match(PAGES.operations, new RegExp(`headingId="${id}"`), `operations keeps the ${id} anchor`);
  }
  assert.doesNotMatch(PAGES.operations, /headingId="ops-staff"/u, 'the staff step is hidden since 2026-12-02');
});

test('preparation tabs keep stable anchors and form reading width', () => {
  for (const id of ['templates-heading', 'history-heading']) {
    // V3.3: 발송 내역 and 예약 발송 share one renderer, so the history heading id is a branch of it.
    assert.match(PAGES.messages, new RegExp(`headingId="${id}"|"${id}"`), `messages keeps ${id}`);
  }
  // W14: composing is its own page; its three sections keep stable anchors.
  for (const id of ['campaign-recipients-title', 'campaign-content-title', 'campaign-delivery-title']) {
    assert.ok(PAGES.messages.includes(`id="${id}"`), `compose keeps ${id}`);
  }
  assert.match(PAGES.messages, /className=\{styles\.composeContentLayout\}/u, 'composition and its preview share one workbench');
  for (const id of ['settings-basics', 'settings-intake', 'settings-features', 'settings-stage']) {
    assert.ok(PAGES.settings.includes(id), `settings keeps deep-link anchor ${id}`);
  }
  // The attendee-page supporting block is not a fifth tab label.
  assert.doesNotMatch(PAGES.settings, /label: "참가자 페이지"/u);
  // Reopened 2026-12-01: the 참가자 화면 disclosure is gone (rail item of its own).
  assert.ok(!PAGES.settings.includes('id="settings-page"'), 'the attendee-page disclosure is gone');
  assert.doesNotMatch(PAGES.settings, /headingId="settings-page"/u);
  // The old section anchors still deep-link: settings links to them and the
  // workspace maps each hash to its section (basics opens the drawer).
  for (const id of ['content-notices', 'content-program', 'content-venue']) {
    assert.ok(PAGES.content.includes(`"#${id}"`), `content keeps the ${id} deep link`);
  }
  // Reopened 2026-11-20: ops-display left for 현장 모드; ops-scan (step 3) joined.
  for (const id of ['ops-desks', 'ops-booths', 'ops-booth-mode', 'ops-booth-map', 'ops-scan']) {
    assert.match(PAGES.operations, new RegExp(`headingId="${id}"`), `operations keeps ${id}`);
  }
  assert.match(PAGES.content, /className=\{styles\.venuePanel\}/u, 'venue keeps its form reading width');
});

test('preparation feedback and editing-unit actions use the shared components', () => {
  for (const [pageId, source] of Object.entries(PAGES)) {
    if (pageId === 'messages') {
      // Reopened 2026-12-06 (owner: W14-W20 메시지 재설계, W18 알림 통합): messages reports through the unified notice, not the feedback box.
      assert.match(source, /<ConsoleNotice /u, 'messages reports through the shared notice');
      // The separate compose page shows the same send result (the draft resets, so the notice is the only trace).
      assert.match(source, /feedback=\{mode === "compose" \? \(\s*<>\s*\{campaignError \? <ConsoleNotice tone="danger" role="alert">\{campaignError\}<\/ConsoleNotice> : null\}\s*\{campaignNotice \? <ConsoleNotice tone=\{campaignNotice\.kind\} role="status">\{campaignNotice\.message\}<\/ConsoleNotice> : null\}/u, 'compose keeps the send-result notice');
      // The close hub lives on the writing screen during a handoff, so its archive result surfaces there too.
      assert.match(source, /\{archiveError \? <ConsoleNotice tone="danger" role="alert">\{archiveError\}<\/ConsoleNotice> : null\}\s*\{archiveNotice && !archived \? <ConsoleNotice tone="success" role="status">\{archiveNotice\}<\/ConsoleNotice> : null\}\s*<\/>\s*\) : \(/u, 'compose surfaces the archive result');
      continue;
    }
    assert.match(source, /<ConsoleFeedback kind="/u, `${pageId} reports through shared feedback`);
    assert.match(source, /<ConsoleFormActions/u, `${pageId} closes editing units with shared actions`);
  }
  assert.match(read('app/console/events/[id]/messages/templates/TemplateEditorDrawer.tsx'), /<ConsoleFormActions/u, 'messages closes editing units with shared actions');
  // Reopened 2026-12-02 (owner: V3.3 반영, 결정 3): the target/mode summary sits in step 2's footer, beside the submit it describes and
  // bound to it by aria-describedby; the review step that follows repeats every sentence in full.
  assert.match(PAGES.messages, /className=\{styles\.stepFooter\}/u, 'compose keeps its target/mode safeguard in the footer');
  assert.match(PAGES.messages, /className=\{styles\.reviewSummary\} id="campaign-submit-warning"/u);
  assert.ok(PAGES.messages.indexOf('id="campaign-submit-warning"') < PAGES.messages.indexOf('id="campaign-submit"'), 'the summary precedes the submit it describes in the same footer');
  assert.match(PAGES.messages, /aria-describedby=\{campaignError && !uncertainCreate \? "campaign-submit-warning campaign-compose-error" : "campaign-submit-warning"\}/u, 'the submit still names its summary');
  assert.match(PAGES.messages, /id="campaign-submit-warning"/u);
  // The review dialog title is h2, so the recipient list title is h3 (axe heading-order).
  assert.match(PAGES.messages, /<h3 className=\{styles\.reviewListTitle\}>수신자 \{reviewView\.reviewedIds\.length\}명<\/h3>/u, 'the review recipient title keeps heading order');
  // A compose-route send remounts the ledger: the ?created= landing restores the result banner and, on a close handoff, the hub basis.
  assert.match(PAGES.messages, /createdStatus === 'SIMULATED'\s*\? '모의 발송을 기록했습니다\. 수신자에게 전달되지 않았습니다\.'/u, 'the landing banner names a simulated send');
  assert.match(PAGES.messages, /get\('closeReturn'\)\) \{\s*setCloseNoticeStatus\(createdStatus \|\| undefined\);\s*\}/u, 'the close handoff survives the compose-to-list hop');
  // Reopened 2026-12-06 (owner: W14 별도 작성 화면, 마감 여정): the writing screen keeps the close hub during a handoff,
  // so a dirty draft and the archive guard meet on one screen.
  assert.match(PAGES.messages, /closeSnapshot=\{state\.closeSnapshot\}/u, 'compose keeps the close snapshot');
  assert.match(PAGES.messages, /closeArchiveOpen=\{archiveConfirm\}/u, 'compose keeps the archive confirm state');
  assert.doesNotMatch(PAGES.messages, /closeArchiveControl=\{mode === "compose" \? undefined/u, 'compose no longer drops the archive control');
});

test('preparation dialogs use the shared shell with dismissal gates', () => {
  // Editors are inline beside the phone (not modal); the phone sheet is the
  // only dialog. Dismissal still asks before dropping a dirty or unconfirmed draft.
  assert.match(PAGES.content, /<ConsoleDialog titleId="content-phone-title"[^>]*presentation="stage"/u);
  assert.match(PAGES.content, /id="content-notice-dialog-title"/u);
  assert.match(PAGES.content, /id="content-program-dialog-title"/u);
  assert.match(PAGES.content, /function closeNoticeEditor\(\) \{ if \(canCloseNoticeDialog\(\)\)/u);
  assert.match(PAGES.content, /function closeProgramEditor\(\) \{ if \(canCloseProgramDialog\(\)\)/u);
  assert.doesNotMatch(PAGES.content, /function Modal\(/u, 'content drops its private focus trap');
  assert.match(PAGES.operations, /<ConsoleDialog title=\{initial \? "데스크 편집" : "데스크 추가"\}/u);
  assert.match(PAGES.operations, /<ConsoleDialog title=\{initial \? "부스 편집" : "부스 추가"\}/u);
  assert.match(PAGES.operations, /<ConsoleDialog title="스태프 배정"/u);
  assert.match(PAGES.operations, /DialogError/u, 'operations keeps dialog field errors');
  assert.doesNotMatch(PAGES.operations, /function Dialog\(\{/u, 'operations drops its private focus trap');
});

test('preparation lists use shared record layout without nested cards', () => {
  assert.match(PAGES.content, /styles\.ledger\b/u, 'content rows are one flat ledger');
  assert.match(PAGES.content, /<LedgerRow/u);
  assert.doesNotMatch(PAGES.content, /uiStyles\.recordRow/u, 'no nested record cards');
  assert.match(PAGES.operations, /uiStyles\.collection/u);
  assert.match(PAGES.operations, /uiStyles\.recordRow/u);
});

test('archived events read as read-only with the reason on every write control', () => {
  for (const [pageId, source] of Object.entries(PAGES)) {
    assert.match(source, /=== "ARCHIVED"/u, `${pageId} derives the archived gate from server stage`);
    assert.match(source, /보관된 행사는 읽기 전용입니다/u, `${pageId} names the reason`);
  }
  assert.match(PAGES.settings, /disabled=\{settingsLocked \|\| Boolean\(featuresConflict\) \|\| archived \|\| !canWriteSettings\}/u);
  assert.match(PAGES.settings, /disabled=\{settingsLocked \|\| Boolean\(basicsConflict\) \|\| archived \|\| !canWriteSettings\}/u);
  // V3.3: the intake write controls moved to 참가자 › 참가 접수 (tests/web-registration-workspace.test.cjs holds their gates).
  assert.match(PAGES.settings, /const settingsLocked = Boolean\(pendingSettings\) \|\| otherSettingsReceipt \|\| busy \|\| checkingSettings \|\| refreshingAfterWrite/u);
  assert.match(PAGES.settings, /<fieldset disabled=\{!canWriteSettings \|\| archived \|\| settingsLocked\}/u);
  assert.match(PAGES.messages, /const messagesLocked = archived \|\| !state\.canWriteMessages/u);
  // V3.3: the submit also waits for a pending request and refuses an immediate real send without a known connection (결정 2).
  assert.match(PAGES.messages, /disabled=\{selectedCount === 0 \|\| busyAction !== null \|\| uploadingImage \|\| messagesLocked \|\| otherCreateReceipt \|\| uncertainMmsUpload \|\| compositionPending \|\| immediateRealBlocked\}/u);
  assert.match(PAGES.content, /const gated = busy !== null \|\| archived \|\| Boolean\(pendingContent\) \|\| otherContentReceipt;/u);
  assert.match(PAGES.content, /disabled=\{gated\}/u);
  for (const [section, permission] of [['onsite', 'Onsite'], ['booth', 'Booth']]) {
    assert.match(PAGES.operations, new RegExp(`const ${section}Blocked = archived \\|\\| !canWrite${permission}`, 'u'));
    {
      // 2026-12-02 staff freeze: the onsite 배정 buttons are hidden, so the onsite gate is read on the desk add button.
      const gate = section === 'onsite' ? `disabled=\\{onsiteBlocked \\|\\| Boolean\\(deskConflict\\)\\}` : `disabled=\\{busy \\|\\| boothBlocked\\}`;
      assert.match(PAGES.operations, new RegExp(gate, 'u'));
      assert.match(PAGES.operations, new RegExp(`title=\\{${section}Blocked \\? ${section}NoWriteReason : undefined\\}`, 'u'));
    }
  }
  assert.match(PAGES.operations, /function commandBlocked\(command: string\): boolean \{\s*if \(archived\) return true;\s*return !canWriteEvent\(capabilities, command\)/u);
});

test('settings gates on the signed-in actor, not the account directory', () => {
  assert.match(PAGES.settings, /\/api\/auth\/me/u);
  assert.match(PAGES.settings, /const user = record\(record\(meData\)\?\.user\)/u);
  assert.match(PAGES.settings, /const role = text\(user\.role\)/u);
  assert.match(PAGES.settings, /const myId = text\(user\.id\)/u);
  assert.match(PAGES.settings, /const capabilities = \{ role: state\.role, userId: state\.userId, memberships: state\.memberships, eventId \}/u);
  assert.match(PAGES.settings, /canWriteEvent\(capabilities, "event\.basics\.save"\)/u);
  assert.doesNotMatch(PAGES.settings, /canWriteEvent\(capabilities, "form\.publish"\)/u, 'publishing and closing intake moved to 참가 접수');
  const capabilities = read('lib/event-capabilities.ts');
  assert.match(capabilities, /if \(role === "AGENCY"\) return true/u);
  assert.match(capabilities, /if \(role !== "MANAGER"\) return false/u);
  assert.match(capabilities, /item\.accountId === userId && item\.eventId === eventId/u);
  assert.match(capabilities, /if \(grants === null\) return false/u);
  assert.doesNotMatch(PAGES.settings, /canManageEvent = accounts\.some/u);
});

test('render corrections: warning spacing and truthful draft guard', () => {
  // Reopened 2026-11-25 (owner: 접고 펴기 불편): one visible connection row; the non-delivery limit
  // stays visible before sending without opening anything.
  assert.match(PAGES.messages, /이 조직은 문자를 실제로 발송합니다/u, 'the connection line names the organization scope');
  assert.match(PAGES.messages, /발송 연결을 확인할 수 없습니다\. 지금 참가자에게 전송할 수 없으며 모의 기록이나 예약만 가능합니다/u, 'the non-delivery limit stays visible');
  assert.match(PAGES.messages, /<ConsoleNotice\s+className=\{styles\.connectionBar\}/u, 'provider state is a visible row, not a disclosure');
  assert.match(
    PAGES.operations,
    /commandBusyRef\.current \|\|/u,
    'operations guard tracks in-flight commands'
  );
  assert.match(
    PAGES.operations,
    /commandIdCache\.current\.size > 0/u,
    'operations guard tracks receipts kept after ambiguous responses'
  );
  assert.doesNotMatch(
    PAGES.operations,
    /deskOpen \|\|\n {6}boothOpen/u,
    'operations guard no longer warns on merely open pristine dialogs'
  );
  assert.match(
    PAGES.operations,
    /const uncertain = Boolean\(retry\) \|\| res\.status >= 500 \|\| \[408, 425, 429\]\.includes\(res\.status\)/u,
    'an earlier ambiguous request remains unresolved even after a later rejection'
  );
});

test('ux-case fixes: booth edit, booth-only assignment, masked phones, true selected review', () => {
  const messages = readMessageWorkspaceSource();
  const ops = read('app/console/events/[id]/operations/OperationsWorkspace.tsx');
  // Booth rows edit through the same booth.save with the row id.
  assert.match(ops, /setEditingBooth\(booth\)/u);
  assert.match(ops, /initial\?: Booth \| null/u);
  assert.match(ops, /title=\{initial \? "부스 편집" : "부스 추가"\}/u);
  assert.match(ops, /\.\.\.\(initial \? \{ id: initial\.id \} : null\)/u);
  // Assignment works with booths only and defaults to booth without desks.
  // 2026-12-02 freeze: the generic assignment entry is hidden, so the target count that gated it is gone.
  assert.doesNotMatch(ops, /assignableTargets/u);
  // Contextual row opens may override the type; the generic entry must keep
  // the original booth-only fallback when no desk exists.
  assert.match(ops, /initialType=\{assignPreset\?\.type \?\? \(desks\.length \? "DESK" : "BOOTH"\)\}/u);
  assert.doesNotMatch(ops, /배정하려면 먼저 데스크나 부스를 만드세요/u, 'the generic assignment entry is hidden since 2026-12-02');
  // Recipient rows show the same masked phone participants show.
  assert.match(messages, /function maskPhone\(phone: string\)/u);
  assert.match(messages, /\$\{digits\.slice\(0, 3\)\}-[*]{4}-\$\{digits\.slice\(-4\)\}/u);
  assert.match(messages, /maskPhone\(person\.phone\)/u);
  // Selected-only review bypasses status/search instead of intersecting them.
  assert.doesNotMatch(messages, /\? searchedRecipients\.filter\(\(person\) => selectedIds/u);
  assert.match(messages, /선택한 대상이 없습니다/u);
});
test('message safeguards survive the migration untouched', () => {
  assert.match(PAGES.messages, /fingerprintFor\(/u);
  assert.match(PAGES.messages, /inFlightRef/u);
  assert.match(PAGES.messages, /simulate: item\.simulate === true/u);
  assert.match(PAGES.messages, /storedSimulate/u);
  assert.match(PAGES.messages, /cancelRefs/u);
  assert.match(PAGES.messages, /내용을 바꾸지 않고 같은 요청으로 다시 시도하세요/u);
  assert.match(PAGES.messages, /모의 예약·전달 없음/u);
});

test('settings dirty sections and command receipts survive the migration', () => {
  assert.match(PAGES.settings, /liveRef/u);
  assert.match(PAGES.settings, /commandIdCache/u);
  assert.match(PAGES.settings, /isProvenResponse/u);
  assert.match(PAGES.settings, /operationsBusyRef/u);
  assert.doesNotMatch(PAGES.settings, /stageCommandIdRef/u, 'the stage executor moved to the 개요 (StageTransition, 2026-12-14)');
});

test('content keeps venue-draft protection and idempotent writes', () => {
  assert.match(PAGES.content, /venueBaselineRef/u);
  assert.match(PAGES.content, /commandIdCache/u);
  assert.match(PAGES.content, /attachmentDirty/u);
  assert.match(PAGES.content, /게시 전까지 현재 내용이 유지됩니다/u);
});

test('messages applies the roster ?to= handoff once and pages long history', () => {
  const messages = readMessageWorkspaceSource();
  // Param contract: /console/events/:id/messages?to=<comma-separated ids>,
  // read once on load, stripped with history.replaceState (no navigation).
  assert.match(messages, /params\.get\("to"\)/u, 'handoff reads ?to= on load');
  assert.match(messages, /history\.replaceState/u, 'handoff removes ?to= without navigation');
  assert.match(messages, /handoffAppliedRef/u, 'handoff applies once per event');
  assert.match(messages, /handoffNotice/u);
  assert.match(messages, /인계받았습니다/u, 'handoff reports the inherited count');
  assert.match(messages, /제외.*\(취소·삭제\)/u, 'handoff reports missing/cancelled/duplicate exclusions');
  assert.match(messages, /CANCELLED/u, 'cancelled ids stay excluded from the handoff');
  assert.match(messages, /setShowSelectedOnly\(true\)/u, 'handoff opens the selected-only review mode');
  assert.match(messages, /id="handoff-notice"/u, 'handoff notice has a stable selector');
  // Long history reveals every campaign incrementally: first 10, +10 per click.
  assert.match(messages, /shownCampaigns/u);
  assert.match(messages, /slice\(0, historyLimit\)/u, 'history reveals the first page');
  assert.match(messages, /setHistoryLimit\(\(current\) => current \+ 10\)/u, 'history grows 10 per click');
  assert.match(messages, /이전 발송 더 보기/u);
  assert.match(messages, /id="campaign-history-more"/u, 'history overflow has a stable selector');
});

test('message history reveal moves focus to the first new row', () => {
  const messages = readMessageWorkspaceSource();
  // Rows insert before the focused 더 보기, so focus must follow the new
  // rows — including the final reveal where the button unmounts. Counts and
  // the attention anchor semantics stay untouched.
  assert.match(messages, /pendingHistoryFocusRef/u, 'reveal records the first new row index');
  assert.match(messages, /pendingHistoryFocusRef\.current = shownCampaigns\.length/u, 'pending index is the pre-reveal window end');
  assert.match(messages, /historyListRef\.current\?\.querySelectorAll<HTMLElement>\("\[data-history-row\]"\)\[target\]/u, 'focus lands on the first newly revealed record, not its optional detail row');
  assert.match(messages, /data-history-row/u, 'revealed rows carry a stable marker');
  assert.match(messages, /attentionParam === "1"/u, 'attention anchor semantics stay');
});

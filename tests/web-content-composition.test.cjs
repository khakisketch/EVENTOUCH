'use strict';

// Reopened 2026-11-19: the tabs are an ink-filled segmented control with count chips and
// ledger rows carry a tinted state circle plus a status pill. Everything else below still holds.
// Approved 공지·안내 composition (2026-11-14, option C): ink tabs over one flat
// ledger per type, editors that open in place beside an always-on attendee
// phone, and a phone that reads the published 참가자 페이지 design. Behavior
// (save, publish review, unpublish, 전광판 출력, delete, recovery, permission
// gates) is pinned by the content contract tests; this file locks the
// composition and the phone's links to the real attendee pages.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const DIR = path.join(__dirname, '..', 'apps/web/app/console/events/[id]/content');
const read = (name) => fs.readFileSync(path.join(DIR, name), 'utf8');
const workspace = read('ContentWorkspace.tsx');
const preview = read('ContentPhonePreview.tsx');
const css = read('content.module.css');
const previewCss = read('content-preview.module.css');

test('content screen uses the unified page index over flat ledgers with one orange add action', () => {
  // v1.2 (2026-12-17): the EventPageSwitch index is gone; 공지사항·타임테이블·행사장 정보 are three menu rows, so the workspace takes its tab from the row's route (initialTab).
  assert.doesNotMatch(workspace, /EventPageSwitch|sectionNav=/u);
  assert.match(workspace, /const activeTab = tab;/u);
  assert.match(workspace, /role="region" aria-labelledby=\{`content-tab-\$\{activeTab\}`\}/u);
  assert.doesNotMatch(workspace, /<CountTabs/u);
  assert.doesNotMatch(workspace, /프로그램 일정<\/|label: "프로그램 일정"/u);
  assert.doesNotMatch(workspace, /ConsoleSection\b|ConsoleSectionNav/u, 'no section panels or jump nav');
  assert.match(workspace, /function LedgerRow\(/u);
  // Reopened 2026-11-20 (디자인 시스템 적용): rows are the shared ListRow; state is a tile dot plus one StatusPill whose text carries the meaning.
  assert.match(workspace, /<ListRow\s/u);
  assert.match(workspace, /<span className=\{styles\.dot\} data-status=\{status\} aria-hidden="true" \/>/u, 'state tile is decoration; the pill text carries the meaning');
  assert.match(workspace, /function ContentStatusPill\(/u);
  // Polish 2026-12-02: the state pill sits beside the title; the name is one line with an ellipsis, so the chevron and the ⋯ menu never squeeze it.
  assert.match(workspace, /<span className=\{styles\.ledgerTitle\}>\s*<span className=\{styles\.ledgerName\}>\{title \|\| "제목 없음"\}<\/span>[\s\S]*?<ContentStatusPill status=\{status\} size="sm" \/>/u);
  assert.match(css, /\.ledgerName \{[^}]*white-space: nowrap[^}]*\}/u);
  assert.match(css, /\.ledgerTitle > :not\(\.ledgerName\) \{ flex: none; \}/u);
  assert.match(workspace, /<ConsoleEmptyState title="등록된 공지가 없습니다\."/u);
  // Reopened 2026-12-01 (owner: 불필요한 머리·중복 문구 제거): the "참가자 폰에는 게시 중 N개만 보입니다" line repeated the header chip and the row pills.
  assert.doesNotMatch(workspace, /LedgerNote|참가자 폰에는/u, 'no standing ledger sentence under the tabs');
  assert.doesNotMatch(workspace, /styles\.badge\b/u, 'no state chips');
  // Reopened 2026-11-20 (shared gaps): the ink-filled chosen tab is the shared CountTabs' look, not a local .tab rule.
  const countTabsCss = fs.readFileSync(path.join(__dirname, '../apps/web/app/console/console-ui/count-tabs.module.css'), 'utf8');
  assert.match(countTabsCss, /\.tab\[data-selected="true"\][^{]*\{[^}]*background:\s*var\(--ink\)/su);
  assert.doesNotMatch(css, /\.tab\b/u, 'no local tab styles');
  assert.doesNotMatch(css, /font-weight:\s*(?:6[0-9]{2}|7[0-9]{2})\b/u, 'weights are the three tokens only');
  // One orange action at a time: the header add action hides while an editor
  // is open, and the editor's primary moves between 저장 and 게시 검토.
  // The third is the 「게시 완료」 popup's 확인: a modal, so it is the only action on screen while open (owner 2026-12-15).
  assert.equal((workspace.match(/variant="primary"/gu) ?? [] ).length, 3, 'only the two header add buttons and the published popup are fixed orange');
  // 게시 검토 is the editor's one orange action; 초안 저장 stays secondary (owner 2026-12-15 「초안 저장을 안 하고 게시 검토」).
  assert.match(workspace, /variant=\{noticeDirty \|\| !editingNotice \|\| hasChanges\(noticeChanges\(editingNotice\)\) \? "primary" : "secondary"\}/u);
});

test('editors open in place, publish review needs a saved draft, and the editor follows the saved record', () => {
  assert.match(workspace, /noticeDialogOpen \? \(\s*<div className=\{styles\.editor\}>/u);
  assert.match(workspace, /programDialogOpen \? \(\s*<div className=\{styles\.editor\}>/u);
  // An unsaved draft is saved first, and the review opens on that saved version (never on unsaved text).
  assert.match(workspace, /if \(noticeDirty \|\| !editingNotice\) \{ if \(event\.currentTarget\.closest\("form"\)\?\.reportValidity\(\) !== false\) void saveNotice\(undefined, true\); \}/u);
  assert.match(workspace, /if \(!item \|\| item\.version !== reviewAfterSave\.version\) return;/u);
  // Saving keeps the editor on the saved item at its new version.
  assert.match(workspace, /const saved = parseNotice\(data\.notice\);/u);
  assert.match(workspace, /const saved = parseProgram\(data\.program\);/u);
  assert.match(workspace, /A clean open editor follows the saved record/u);
  // Deleting the edited item closes its editor; focus returns to the tab.
  assert.match(workspace, /if \(noticeDraft\.id === item\.id\) setNoticeDialogOpen\(false\)/u);
  assert.match(workspace, /if \(programDraft\.id === item\.id\) setProgramDialogOpen\(false\)/u);
  assert.match(workspace, /document\.getElementById\("content-notice-title"\)\?\.focus\(\)/u);
  assert.match(workspace, /"content-tab-notice" : "content-tab-program"/u);
  // Old section anchors keep working as tab deep links.
  assert.match(workspace, /"#content-notices": "notice", "#content-program": "program", "#content-venue": "venue"/u);
});

test('the phone shows published items plus the edited draft, outlined, with no copy of attendee rules', () => {
  assert.match(workspace, /previewNotices: PreviewNotice\[\]/u);
  assert.match(workspace, /showDraft && noticeDialogOpen && noticeDraft\.id === item\.id/u);
  assert.match(workspace, /return item\.published \?/u, 'unpublished items stay off the phone unless being edited');
  assert.match(workspace, /eventDate=\{state\.eventMeta\.date \?\? ""\}/u, 'the event date supplies dates missing from program entries');
  assert.match(workspace, /showSchedule: publishedDesign\.showSchedule !== false/u, 'the preview follows published event date visibility');
  assert.match(workspace, /date: programDraft\.date, start: programDraft\.start, end: programDraft\.end, place: programDraft\.place/u, 'the preview receives timeline fields rather than a flattened meta string');
  assert.match(workspace, /const venueEditing = showDraft && venueDraft !== null && \(venueDirty \|\| Boolean\(venueFile\) \|\| hasChanges\(venueChanges\(state\.venue\)\)\)/u);
  // The common head (V3.3 U7): 지금 참가자 화면 draws only what attendees see, with no draft outline; 첫 방문 | 등록 후 is the home's ticket.
  // W56: the switch is offered only while the two differ, and the edited screen is what shows otherwise.
  assert.match(workspace, /const phoneContent = \(showDraft: boolean\) =>/u);
  assert.match(workspace, /const canCompare = readable\(draftContent\) !== readable\(publishedContent\)/u);
  assert.match(workspace, /canCompare && previewSource === "published" \? publishedContent : draftContent/u);
  assert.match(preview, /<PreviewHead/u);
  assert.match(preview, /hasTicket=\{audience === "registered"\}/u);
  // Reopened 2026-11-20: the notice list and the venue card are the guide's own components; the preview feeds them the item being edited.
  assert.match(preview, /editing: item\.editing,/u);
  assert.match(read('../../../../event/[slug]/GuideNoticeList.tsx'), /data-editing=\{notice\.editing \|\| undefined\}/u);
  assert.match(preview, /scrollIntoView\(\{ block: "nearest" \}\)/u, 'the edited item scrolls into view');
  assert.match(preview, /게시 전 · 초안 미리보기/u, 'an unpublished edit says it is not live yet');
  // The 홈 screen is the real attendee landing; 공지·일정·장소 reuse public attendee components and classes.
  assert.match(preview, /<AttendeeHomeLanding/u);
  assert.match(preview, /<GuideNoticeList\b/u);
  assert.match(preview, /<PublicProgramSchedule key=\{editingKey\} program=\{programs\}/u, 'opening another draft clears the previous preview date selection');
  assert.match(preview, /eventDate=\{design\.showSchedule \? eventDate : ""\} preview/u);
  assert.match(preview, /<GuideVenueCard\b/u);
  assert.match(read('../../../../event/[slug]/GuideVenueCard.tsx'), /styles\.venueText/u);
  // Theme link: the published 참가자 페이지 design feeds the phone.
  assert.match(workspace, /normalizeHomeStyle\(publishedDesign\.homeStyle\)/u);
  assert.match(workspace, /normalizeHomeMenus\(publishedDesign\.homeMenus\)/u);
  assert.match(workspace, /showVenue: publishedDesign\.showVenue !== false && features\.includes\("venue"\)/u);
  assert.match(workspace, /designHref = `\/console\/events\/\$\{encodeURIComponent\(eventId\)\}\/page`/u);
  assert.match(preview, /참가자 화면 디자인 반영 중/u);
  // Hidden sections say so instead of looking empty.
  assert.match(preview, /참가자 페이지에서 숨겨져 있어/u);
});

test('the phone is sticky on wide screens and a full view elsewhere, at real phone width', () => {
  assert.match(css, /\.railHost\s*\{[^}]*position:\s*sticky/su);
  assert.match(css, /@media \(max-width: 1080px\)[\s\S]*?\.railHost\s*\{\s*display:\s*none/su);
  assert.match(css, /\.phoneToggle\s*\{\s*display:\s*none/su);
  // No bottom sheet: "크게 보기" / "폰으로 보기" open one full-view stage; on a
  // real phone the screen fills the viewport edge to edge with no frame.
  assert.match(workspace, /<ConsoleDialog titleId="content-phone-title" title="참가자 폰 미리보기" presentation="stage"/u);
  assert.doesNotMatch(workspace, /presentation="drawer"/u);
  assert.match(workspace, /onExpand=\{mode === "rail" \? \(\) => setPreviewStageOpen\(true\) : undefined\}/u);
  assert.match(read('../../../console-ui/PreviewHead.tsx'), /크게 보기/u);
  assert.match(preview, /onExpand=\{onExpand\}/u);
  assert.match(preview, /window\.innerWidth <= 768/u);
  assert.match(preview, /new ResizeObserver\(measure\)/u, 'the stage fits the phone to the room it has');
  assert.match(previewCss, /\.stageBare \.phone\s*\{[^}]*padding:\s*0/su);
  assert.match(previewCss, /--phone-width:\s*390px/u, 'laid out at a real phone width and scaled as a whole');
  assert.match(previewCss, /transform:\s*scale\(var\(--phone-scale\)\)/u);
  assert.match(previewCss, /\.screenTab\s*\{[^}]*min-height:\s*44px/su);
  assert.match(preview, /role="group" aria-label="미리볼 화면"/u);
  assert.match(preview, /aria-pressed=\{screen === item\.id\}/u);
});

test('the way back from an editor is an explicit quiet crumb', () => {
  assert.match(workspace, /<button type="button" className=\{styles\.crumb\}[^>]*onClick=\{closeNoticeEditor\}><CrumbChevron \/>공지 목록으로<\/button>/u); // Reopened 2026-11-24 (H2): the way back says where it goes.
  assert.match(workspace, /<button type="button" className=\{styles\.crumb\}[^>]*onClick=\{closeProgramEditor\}><CrumbChevron \/>일정 목록으로<\/button>/u);
  assert.match(workspace, /if \(next === activeTab\) \{ setPreviewScreen\(next\); return; \}/u);
  assert.match(css, /\.crumb\s*\{[^}]*min-height:\s*44px/su);
  // The editor names the item it edits as a heading; the state is a dot plus text.
  assert.match(workspace, /className=\{styles\.editorTitle\}><span className="sr-only">/u);
  // Reopened 2026-11-20: the state is a StatusPill (plus a 저장 전 변경 pill while dirty) and the editor says it is mirrored on the phone.
  assert.match(workspace, /<span className=\{styles\.editorState\}>\s*\{noticeDraft\.id \? <ContentStatusPill status=/u);
  assert.match(workspace, /data-preview-tie/u);
});

test('the notice body is a rich editor on a small schema, stored as Markdown with pictures as event files', () => {
  const editor = read('RichEditor.tsx');
  assert.match(workspace, /<RichEditor[\s\S]{0,400}value=\{noticeDraft\.body\}/u);
  assert.doesNotMatch(workspace, /<textarea[^>]*content-notice-body/u, 'the plain textarea is gone');
  assert.match(editor, /heading: false, blockquote: false, code: false, codeBlock: false, horizontalRule: false, strike: false, underline: false/u, 'only the stored subset can be typed or pasted');
  assert.match(editor, /Markdown\.configure\(\{ markedOptions: \{ gfm: true, breaks: true \} \}\)/u, 'old plain-text line breaks survive');
  assert.match(editor, /!\[\$\{[^`]*\}\]\(file:\$\{String\(node\.attrs\?\.fileId \?\? ""\)\}\)/u, 'a picture is written as ![alt](file:id)');
  assert.match(editor, /isAllowedUri: \(url: string\) => Boolean\(safeHref\(url\)\)/u);
  assert.match(editor, /handlePaste[\s\S]*handleDrop/u, 'pasted and dropped pictures upload instead of embedding');
  assert.match(editor, /role: "textbox"[\s\S]*"aria-multiline": "true"[\s\S]*"aria-labelledby": labelledBy/u);
  assert.match(editor, /aria-label=\{label\} title=\{label\} aria-pressed=\{active\}/u);
  assert.match(read('rich-editor.module.css'), /\.tool\s*\{[^}]*min-height:\s*44px/su);
  // Pictures shrink in the browser to the server limit before upload.
  assert.match(editor, /fitImage\(original\)/u);
  assert.match(workspace, /uploadImage=\{uploadNoticeImage\}/u);
  assert.match(workspace, /\/files\?name=\$\{encodeURIComponent\(file\.name\)\}&commandId=/u);
  // The editor is not a native field: its limits are checked before posting.
  assert.match(workspace, /noticeDraft\.body\.length > NOTICE_BODY_MAX/u);
  // Ledger rows and the phone read the same Markdown the attendees do.
  assert.match(workspace, /summary=\{richSummary\(item\.draft\.body\)\}/u);
  assert.match(read('../../../../event/[slug]/GuideNoticeList.tsx'), /<RichText source=\{notice\.body\} imageSrc=\{imageSrc\} \/>/u);
  assert.match(preview, /imageSrc=\{imageSrc\}/u);
});

test("the tabs are menu rows: another tab opens at its own address, the same tab restores its preview", () => {
  // v1.2 (2026-12-17): replaces the unified editing index (EventPageSwitch's 편집할 페이지 buttons and links); that component is gone from the switch module.
  const nav = fs.readFileSync(path.join(__dirname, '../apps/web/app/console/console-ui/ConsoleViewSwitch.tsx'), 'utf8');
  assert.doesNotMatch(nav, /편집할 페이지|onContentTab|EventPageSwitch/u);
  assert.match(workspace, /if \(next === activeTab\) \{ setPreviewScreen\(next\); return; \}/u, 'the same tab restores its preview, never discards the editor');
  assert.match(workspace, /const href = consolePageHref\(CONTENT_TAB_PAGE\[next\], eventId\);\s*if \(href && confirmLeave\(\)\) router\.push\(`\$\{href\}\$\{typeof window === "undefined" \? "" : window\.location\.search\}`\);/, 'another tab is another menu row at its own address, behind the console draft guard (useConsoleLeaveConfirmation)');
  assert.match(workspace, /useConsoleLeaveConfirmation/u);
  assert.match(workspace, /confirmLeaveRef\.current\(\)\) router\.replace\(`\$\{href\}\$\{window\.location\.search\}`\)/u, 'the hash/hub tab move asks the guard too and keeps the query');
  assert.match(workspace, /window.history.replaceState\(null, ""/u);
  assert.match(preview, /<select aria-label="미리볼 화면" value=\{screen\}/u);
});

// Reopened 2026-11-20 (owner: previews should be device simulators)
test('Reopened 2026-11-20: the phone is the shared DeviceFrame and the guide screens wear the real page structure', () => {
  assert.match(preview, /<DeviceFrame\s+variant="phone"/u);
  assert.match(preview, /scrollLabel=\{screenLabel\}/u, 'the scrolling screen keeps its labelled region');
  assert.match(preview, /className=\{publicStyles\.guideBody\}/u);
  assert.doesNotMatch(preview, /<HomeHero/u);
  assert.match(preview, /publicStyles\.card/u, 'sections are the guide page cards');
});

test('W71 phone navigation does not silently change the editing target', () => {
 assert.match(workspace, /onScreen=\{setPreviewScreen\}/);
 assert.match(workspace, /editingScreen=\{activeTab\}/);
 assert.match(preview, /홈 디자인 편집/);
 assert.match(preview, /screen !== editingScreen/);
 assert.match(workspace, /const activeNoticeEditor = activeTab === "notice" && noticeDialogOpen/);
});

test('the phone says which content it draws and why an empty screen is empty (U9)', () => {
  assert.match(preview, /basisLabel = source === "draft" && canCompare \? "작성 중인 내용 기준 미리보기" : "게시본 기준 미리보기"/u);
  assert.match(preview, /data-preview-basis/u);
  assert.match(preview, /`공지 \$\{notPublished\.notice\}건은 아직 게시 전입니다\.`/u);
  assert.match(preview, /폰에 보일 화면/u, 'the screen switch names the phone it controls');
  assert.match(workspace, /notPublished=\{\{ notice: state\.notices\.filter\(\(item\) => !item\.published\)\.length/u);
});

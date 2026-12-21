'use strict';

// Engagement slice contract (console programs + attendee engage): pins the
// guest command path, the ticket-bearer handling, the response-locked edit
// rule, and the dialog modal behavior as static source assertions. Live
// rendering is verified against the demo servers outside the suite.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const WEB = path.join(__dirname, '..', 'apps', 'web');

function read(rel) {
  return fs.readFileSync(path.join(WEB, rel), 'utf8');
}

test('web-console-programs-uses-the-engagement-operator-commands', () => {
  const workspace = read('app/console/events/[id]/programs/ProgramsWorkspace.tsx');
  for (const command of [
    'module.save',
    'module.status',
    'module.reveal',
    'question.manage',
    'photo.moderate',
    'post.moderate',
    'draw.run',
    'draw.publish',
  ]) {
    assert.match(workspace, new RegExp(command.replace('.', '\\.')));
  }
  assert.match(workspace, /\/api\/events\/\$\{encodeURIComponent\(eventId\)\}\/commands/);
  // Reads go through the shared transport; the event read is the scoped
  // event bootstrap, never the full directory.
  assert.match(workspace, /consoleFetch\(`\/api\/events\/\$\{encodeURIComponent\(eventId\)\}\/bootstrap`/);
  assert.doesNotMatch(workspace, /consoleFetch\("\/api\/bootstrap"/);
  assert.match(workspace, /commandId/);
  assert.match(workspace, /eventouch:shell-reload/);
  assert.match(workspace, /다시 불러오기/);
  assert.doesNotMatch(workspace, /localStorage/);
  assert.doesNotMatch(workspace, /sessionStorage/);
  // No ticket bearer on the operator path.
  assert.doesNotMatch(workspace, /Bearer /);
});

test('web-console-programs-gates-on-the-same-management-membership', () => {
  const workspace = read('app/console/events/[id]/programs/ProgramsWorkspace.tsx');
  assert.match(workspace, /canManage/);
  assert.match(workspace, /memberships\.some/);
  assert.match(workspace, /참여 프로그램을 관리할 운영 권한이 없습니다/);
  const page = read('app/console/events/[id]/programs/page.tsx');
  assert.match(page, /ProgramsWorkspace/);
});

test('web-console-programs-locks-edits-once-attendees-respond', () => {
  const workspace = read('app/console/events/[id]/programs/ProgramsWorkspace.tsx');
  // The reason and the next step are on screen beside the disabled button and described to it, not only in a tooltip.
  assert.match(workspace, /받은 응답이 있어 설정을 바꿀 수 없습니다\. 새 콘텐츠로 만드세요\./);
  assert.match(workspace, /\{lockReason \? <span className=\{styles\.lockHint\} id=\{`module-lock-\$\{module\.id\}`\}>\{lockReason\}<\/span> : null\}/);
  assert.doesNotMatch(workspace, /title=\{lockReason/);
  assert.match(workspace, /질문과 답변은 아래에서 관리하세요/);
  assert.match(workspace, /editLockReason/);
  assert.match(workspace, /lockReason !== null/);
  assert.match(workspace, /DRAFT/);
  assert.match(workspace, /OPEN/);
  assert.match(workspace, /CLOSED/);
});

test('web-console-programs-covers-status-reveal-draw-and-moderation', () => {
  const workspace = read('app/console/events/[id]/programs/ProgramsWorkspace.tsx');
  // Status moves both ways through module.status only.
  assert.match(workspace, /시작/);
  assert.match(workspace, /종료/);
  assert.match(workspace, /다시 열기/);
  // Quiz reveal, draw count limits, latest-result publish.
  assert.match(workspace, /퀴즈 정답 공개/);
  assert.match(workspace, /당첨 인원은 1~20명으로 입력하세요/);
  assert.match(workspace, /최신 결과 공개/);
  // Moderation approves or rejects; Q&A shows the like count.
  assert.match(workspace, /승인/);
  assert.match(workspace, /반려/);
  assert.match(workspace, /좋아요/);
  // Type counts: votes/quizzes/surveys by response, Q&A by question.
  assert.match(workspace, /unit: "응답"/);
  assert.match(workspace, /unit: "질문"/);
  // Feature-flagged-off types point at settings instead of failing silently.
  assert.match(workspace, /기능을 먼저 켜세요/);
  assert.match(workspace, /행사 설정/);
});

test('web-console-programs-dialog-is-modal-and-wires-field-errors', () => {
  const workspace = read('app/console/events/[id]/programs/ProgramsWorkspace.tsx');
  // The dialog mounts the shared shell: workspace owns usage, title id,
  // caller focus and dismissal gates; the shell owns modal mechanics.
  assert.match(workspace, /<ConsoleDialog/);
  assert.match(workspace, /titleId="program-dialog-title"/);
  assert.match(workspace, /initialFocusRef=\{titleInputRef\}/);
  assert.match(workspace, /canClose=\{confirmDialogClose\}/);
  assert.match(workspace, /if \(!busy && canClose\(\)\) onClose\(\)/);
  const dialog = read('app/console/console-ui/ConsoleDialog.tsx');
  assert.match(dialog, /role="dialog"/);
  assert.match(dialog, /aria-modal=\{docked \? undefined : true\}/);
  assert.match(dialog, /previouslyFocused/);
  assert.match(dialog, /event\.key === "Escape"/);
  assert.match(dialog, /event\.key !== "Tab"/);
  assert.match(workspace, /투표 선택지/);
  assert.match(workspace, /퀴즈 정답/);
  // Reopened 2026-11-24 (H3): 만족도 조사 and 설문 were one thing under two names; it is 설문 everywhere.
  assert.match(workspace, /설문 질문 · 한 줄에 하나씩/);
  assert.match(workspace, /data\?\.field/);
  assert.match(workspace, /aria-describedby/);
});

test('web-console-shell-links-programs-between-operations-and-settings', () => {
  const shell = read('app/console/ConsoleShell.tsx');
  // The rail renders the menu groups with registry labels and hrefs, not
  // literal duplicate routes; badges and feature gates stay in the shell.
  // v1.2 (2026-12-17): the rail lists the proposal's seven groups (EVENT_MENU_GROUPS). 참여 프로그램 is no row: each program kind is its own
  // row (럭키드로우, 투표/설문, 퀴즈, Q&A, 만족도 평가, 포토 이벤트, 행사 게시판) with a thin `/programs/{kind}` route, and 참여 프로그램 전체 keeps `/programs`.
  assert.match(shell, /EVENT_MENU_GROUPS\.flatMap\(\(group\) => group\.items\)\.filter\(\(id\) => isPageVisible\(id\)/);
  assert.match(shell, /railLabel\(pageId\)/);
  assert.match(shell, /pageHref\(pageId\)/);
  assert.match(shell, /nav-badge/);
  const navigation = read('app/console/console-navigation.ts');
  assert.match(navigation, /programs: \{ label: "라이브 이벤트"/); // 2026-12-21 (A): the all-programs list is the first tab of 라이브 이벤트
  assert.match(navigation, /programs: "programs",/);
  assert.match(navigation, /rewards: \["reward"\]/, "the 경품 지급 screen follows the 경품 feature");
  // Menu order is the proposal's: 대시보드, 참가자 관리, 라이브 이벤트 (the program rows), 알림 메시지, 모바일 인터렉션, 행사 설정, 리포트; the oracle test pins every row.
  assert.doesNotMatch(navigation, /EVENT_PINNED_PAGE_IDS/);
  const nav = require('../apps/web/app/console/console-navigation.ts');
  assert.deepEqual(nav.EVENT_MENU_GROUPS.map((group) => group.id), ['home', 'participants', 'messages', 'live', 'booths', 'guide', 'report', 'settings']); // 2026-12-21 owner: 메뉴를 codex 시안 8개로;
  // The all-kinds programs screen keeps its route; 2026-12-22 owner (2차): 라이브 이벤트는 현황 한 화면 — 목록·종류별 화면은 현황 카드의 「설정」으로 여는 줄 없는 설정 화면.
  assert.equal(nav.EVENT_RAIL_PAGE_IDS.includes('programs'), false);
  assert.equal(nav.railPageFor('programs'), 'liveBoard');
  assert.equal(nav.consolePageHref('programs', 'e1'), '/console/events/e1/programs');
});

test('web-engage-reads-the-public-projection-and-reuses-the-ticket-key', () => {
  const client = read('app/event/[slug]/engage/EngageClient.tsx');
  assert.match(client, /\/api\/public\/events\/\$\{encodeURIComponent\(slug\)\}/);
  assert.match(client, /\/ticket/);
  assert.match(client, /published/);
  assert.match(client, /DRAFT/);
  // The tab-kept ticket key is the one TicketView owns; no new keys.
  // Reopened 2026-11-20: the key and its sessionStorage calls live in lib/attendee-ticket-storage, shared with home and ticket.
  // Reopened 2026-11-30: engage reaches that storage through lib/attendee-ticket-intake (shared with home).
  assert.match(client, /from "\.\.\/\.\.\/\.\.\/\.\.\/lib\/attendee-ticket-intake"/);
  assert.doesNotMatch(client, /lib\/attendee-ticket-storage"/);
  assert.match(read('lib/attendee-ticket-intake.ts'), /from "\.\/attendee-ticket-storage"/);
  assert.doesNotMatch(read('lib/attendee-ticket-intake.ts'), /localStorage|window\.sessionStorage/);
  assert.match(read('lib/attendee-ticket-storage.ts'), /"eventouch\.ticket\."/);
  assert.doesNotMatch(client, /window\.(?:local|session)Storage/);
  assert.doesNotMatch(read('lib/attendee-ticket-storage.ts'), /localStorage/);
  assert.equal((read('lib/attendee-ticket-storage.ts').match(/window\.sessionStorage/g) ?? []).length, 3);
  const page = read('app/event/[slug]/engage/page.tsx');
  assert.match(page, /EngageClient/);
});

test('web-engage-submits-through-the-guest-command-path-only', () => {
  const client = read('app/event/[slug]/engage/EngageClient.tsx');
  for (const command of [
    'response.submit',
    'question.submit',
    'question.like',
    'photo.submit',
    'post.submit',
  ]) {
    assert.match(client, new RegExp(command.replace('.', '\\.')));
  }
  assert.match(client, /\/api\/events\/\$\{encodeURIComponent\(eventId\)\}\/commands/);
  assert.match(client, /authorization:\s*`Bearer /);
  // Photo bytes ride the guest upload route, never the command path.
  assert.match(client, /\/api\/public\/events\/\$\{encodeURIComponent\(slug\)\}\/files/);
  assert.match(client, /600000/);
  // One in-flight submission and one command id per form: retries replay.
  assert.match(client, /submitting/);
  assert.match(client, /commandIdsRef/);
  // Server field rejections land on their inputs.
  assert.match(client, /aria-describedby/);
  assert.match(client, /모든 만족도 항목을 1~5점으로 선택하세요|ratings/);
});

test('web-engage-keeps-the-bearer-off-the-screen-and-explains-without-a-ticket', () => {
  const client = read('app/event/[slug]/engage/EngageClient.tsx');
  assert.match(client, /티켓이 확인되지 않습니다/);
  assert.match(client, /내 티켓 찾기/);
  // Reopened 2026-11-24: said once, inside the card (no page-top notice besides it).
  assert.match(client, /제출을 마쳤습니다/);
  assert.match(client, /pending\.command === "response\.submit" \? null : successMessage/);
  assert.match(client, /참가 확정 후/);
  assert.doesNotMatch(client, /localStorage/);
  assert.doesNotMatch(client, /console\.log/);
  assert.doesNotMatch(client, /TicketView/);
});

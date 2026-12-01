// Contracts for the operator console evaluation round: irreversible actions
// ask first, counts name their basis, and control names match what they do.
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..", "apps", "web", "app");
const read = (relative) => fs.readFileSync(path.join(root, relative), "utf8");

test("a prize payout asks before an irreversible step", () => {
  const rewards = read("console/events/[id]/rewards/RewardsWorkspace.tsx");
  // A received prize can no longer be cancelled; since 2026-11-30 a manager can
  // undo the handoff with a reason, and the payout confirm says so before it runs.
  assert.match(rewards, /잘못 처리했다면 상세에서 사유를 적고 수령을 취소할 수 있습니다/u);
  assert.match(rewards, /ConsoleConfirm/u);
  assert.doesNotMatch(rewards, /window\.confirm/u);
});

test("the roster count names that it includes cancellations", () => {
  const list = read("console/events/[id]/participants/ParticipantList.tsx");
  // The overview and the report count "취소 제외 등록"; the roster said
  // "전체 N명" for a different set, so the two numbers looked inconsistent.
  // Reopened 2026-12-01: the standing count line is gone (the 전체 tab carries the number); the scope stays in the tab's
  // tooltip and accessible name, and a filtered result still says "N명 / 전체 M명(취소 포함)".
  assert.match(list, /title: preset\.key === "all" \? "취소된 신청을 포함한 전체"/u);
  assert.match(list, /\(취소 포함\)/u);
  assert.match(list, /`\$\{visiblePeople\.length\}명 \/ 전체 \$\{state\.people\.length\}명\(취소 포함\)\$\{refreshing \? " · 새로고침 중…" : ""\}`/u);
  // The live region is always in the DOM (only its text is conditional), so a count that appears later is announced.
  assert.match(list, /aside=\{\s*(?:\/\/[^\n]*\n\s*)?<span className="participant-count" role="status">\s*\{statusFilter \|\| groupFilter \|\| attendanceFilter \|\| ticketFilter \|\| search\s*\?/u);
  assert.match(list, /hint=\{fetchedAt \? `마지막 조회 \$\{formatClock\(fetchedAt\)\}`/u, 'the check time is only the refresh tooltip');
});

test("the roster search is named for what it actually searches", () => {
  const list = read("console/events/[id]/participants/ParticipantList.tsx");
  assert.match(list, /id="roster-search-label">이름·소속·연락처 검색</u);
  assert.doesNotMatch(list, /id="roster-search-label">참가자 이름 검색/u);
});

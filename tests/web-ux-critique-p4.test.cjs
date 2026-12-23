"use strict";

// 2026-12-07 UI/UX critique (docs/design-decisions.md U1, U2, U4, U7): program list head, 종료 role, draws <-> programs links, reward row meta, phone desk bar.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const eventDir = path.join(__dirname, "../apps/web/app/console/events/[id]");
const read = (...parts) => fs.readFileSync(path.join(...parts), "utf8");
const programs = read(eventDir, "programs/ProgramsWorkspace.tsx");
const programsCss = read(eventDir, "programs/programs.module.css");
const draws = read(eventDir, "draws/DrawsWorkspace.tsx");
const drawsCss = read(eventDir, "draws/draws.module.css");
const rewardsCss = read(eventDir, "rewards/rewards.module.css");
const staffCss = read(__dirname, "../apps/web/app/staff/staff-event-work.module.css");

test("U1: 종료 is the destructive role and still asks first", () => {
  assert.match(programs, /data-detail-status=\{rowAction\.to\}/u);
  assert.match(programs, /tone=\{props\.statusPending\.status === "CLOSED" \? "danger" : "default"\}/u);
});

test("U2: 받은 응답 N건 stays on one line and the row wraps instead of squeezing it", () => {
  assert.match(programs, /<span className=\{styles\.responseCount\}>받은 응답 <b>\{state\.responses\.length\}<\/b>건<\/span>/u);
  assert.match(programsCss, /\.responseCount\s*\{[^}]*white-space:\s*nowrap/u);
  assert.match(programsCss, /\.listTools \[data-count-tabs\]\s*\{\s*flex-wrap:\s*wrap/u);
});

test("U4: programs and draws link to each other and use the same names", () => {
  // 2026-12-08 (Phase B): the list head no longer carries a 럭키드로우·투표 link; a draw-type row opens the stage from its own primary button.
  assert.doesNotMatch(programs, /styles\.drawsLink|럭키드로우·투표 화면 열기/u);
  // X14 keeps the way back above 「무대 선택」; 2026-12-08 only the name changed to the menu's own (← 프로그램 목록). Header vs body is a structure call left open.
  assert.match(draws, /<p className=\{styles\.programsLink\}>[\s\S]{0,200}variant="ghost" href=\{programsHref\}>← 전체 이벤트 목록[\s\S]{0,120}\{rows\.length > 1 \? <h2 className=\{styles\.pickerTitle\}>경품 추첨 고르기/u);
  assert.match(drawsCss, /\.programsLink\s*\{/u);
  assert.match(draws, /name: "럭키번호", line: `사전 배정/u);
  assert.match(draws, /line: `무대 럭키드로우 · /u);
  assert.match(programs, /간단 추첨은 응답자 중에서 바로 뽑습니다\./u);
});

test("U1: the draws tally refresh is a real disabled control, not a lookalike", () => {
  assert.match(draws, /onClick=\{refreshVoteTally\} disabled=\{tallyLoading \|\| writeLocked \|\| state\.teams\.length === 0\}/u);
});

test("U1: a reward row keeps one meta line on desktop, the code gets its own line on phones", () => {
  assert.match(rewardsCss, /@media \(min-width: 769px\)\s*\{[^}]*\.rowLine\s*\{\s*flex-wrap:\s*nowrap/su);
  assert.match(rewardsCss, /\.rowLine > \.codeLine\s*\{\s*flex-basis:\s*100%/u);
});

test("U7: the badge auto-print toggle and its hint are hidden at phone width", () => {
  assert.match(staffCss, /@media \(max-width: 768px\)\s*\{\s*\.barToggle,\s*\.barHint\s*\{\s*display:\s*none/u);
});

test("U7: a saved auto-print preference does not keep printing from the console bar at phone width", () => {
  const staff = read(__dirname, "../apps/web/app/staff/StaffEventWork.tsx");
  assert.match(staff, /window\.matchMedia\("\(max-width: 768px\)"\)/u);
  assert.match(staff, /arrival=\{autoPrint && !\(embedded && phoneWidth\) \? \(waiting\?\.id \?\? ""\) : ""\}/u);
});

test("U1: the program detail's only footer action, 편집, reads as a button (secondary), not plain text", () => {
  assert.match(programs, /variant="secondary"\s+disabled=\{lockReason !== null \|\| props\.locked \|\| !props\.featureOn\}\s+aria-describedby=\{lockReason \? `module-lock-\$\{module\.id\}` : undefined\}\s+onClick=\{props\.onEdit\}\s*>\s*편집/u);
});

// 2026-12-08 console behavior pass (L3b): defects found by the full-screen audit.
test("C-17: with no photo anywhere the section tiles carry no 비어 있음 chip and one sentence says so", () => {
  const photos = read(eventDir, "photos/EvidencePhotosWorkspace.tsx");
  assert.match(photos, /section\.count > 0 \? `\$\{section\.count\}장` : state\.photos\.length \? <StatusPill tone="wait" size="sm">비어 있음<\/StatusPill> : null/u, "the chip only tells the empty sections apart once some section has photos");
  assert.match(photos, /title=\{state\.photos\.length \? "이 구간에는 아직 등록된 사진이 없습니다\." : "아직 등록된 사진이 없습니다\."\}/u);
});

test("B4: a switched-off program type keeps its 「기능 켜기」 link at full opacity (the disabled rule must not win)", () => {
  assert.match(programsCss, /\.templateTile\.templateTileOff\[aria-disabled="true"\]\s*\{\s*opacity:\s*1;/u, "same specificity as the disabled rule and later in the sheet");
  assert.match(programsCss, /\.templateEnable\s*\{[^}]*min-height:\s*44px/u);
});

test("B8: the header draws the one line under the work tabs; the tab strip's own line is transparent", () => {
  const consoleCss = read(__dirname, "../apps/web/app/console/console-ui/console-ui.module.css");
  assert.match(consoleCss, /\.pageHeader:has\(\.pageActions\):has\(\.pageSwitch:not\(:empty\)\) \.pageSwitch > \* \{ border-bottom-color: transparent; \}/u);
});

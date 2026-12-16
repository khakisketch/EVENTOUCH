"use strict";

// 기획서 6.3 「의도하지 않은 일괄 전환 방지」: 띄우기를 보내는 화면이 같은 한 줄로 따라가는 독립 스크린 수를 알린다.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const base = "apps/web/app/console/events/[id]/";
const read = (file) => fs.readFileSync(path.join(root, base, file), "utf8");

test("the shared hook reuses the screens read and shows nothing unless there is at least one follower", () => {
  const source = read("programs/follow-screens.tsx");
  assert.match(source, /useScreensView\(eventId, true, false\)/u, "one read, no polling, the same GET as the screens panel");
  assert.match(source, /read !== "ready" \|\| !view\) return null;/u, "forbidden, loading and failed read show nothing");
  assert.match(source, /followingCount\(view\.screens\)/u);
  assert.match(source, /count > 0 \? count : null/u, "zero followers show nothing");
  assert.match(source, /따라가는 독립 스크린 \$\{count\}대도 함께 바뀝니다/u);
  assert.match(source, /role="note"/u);
  assert.match(source, /styles\.screenManageNote/u, "the muted secondary text token of the programs screen");
  assert.match(source, /count === null \? null/u);
  const css = fs.readFileSync(path.join(root, base, "programs/programs.module.css"), "utf8");
  assert.match(css, /\.screenManageNote \{[^}]*color: var\(--muted\);[^}]*word-break: keep-all;/u);
});

test("each screen that sends display.set reads the count once and shows the line", () => {
  const programs = read("programs/ProgramsWorkspace.tsx");
  assert.equal((programs.match(/useFollowScreenCount\(eventId\)/gu) ?? []).length, 1, "one read per workspace, not per row");
  assert.match(programs, /<ConsoleConfirm summary=\{screenConfirmSummary\} detail=\{<FollowScreenNote count=\{followScreens\} \/>\}/u);
  assert.match(programs, /followScreens=\{followScreens\}/u);
  assert.match(programs, /props\.statusPending\.screen && followScreenText\(props\.followScreens \?\? null\)/u);

  const content = read("content/ContentWorkspace.tsx");
  assert.equal((content.match(/useFollowScreenCount\(eventId\)/gu) ?? []).length, 1);
  assert.match(content, /detail=\{<FollowScreenNote count=\{followScreens\} \/>\}/u);

  const draws = read("draws/DrawsWorkspace.tsx");
  assert.equal((draws.match(/useFollowScreenCount\(eventId\)/gu) ?? []).length, 1);
  assert.match(draws, /canWriteEvent\(capabilities, "display\.set"\) \? <FollowScreenNote count=\{followScreens\} \/> : null/u);
  assert.match(draws, /followScreenText\(followScreens\)/u, "the success line carries the count");

  const live = read("live/LiveWorkspace.tsx");
  assert.equal((live.match(/useFollowScreenCount\(eventId\)/gu) ?? []).length, 1);
  assert.match(live, /followScreens=\{followScreens\}/u);
  assert.match(live, /followScreenText\(followScreens\)/u);
  const panes = read("live/LivePanes.tsx");
  assert.match(panes, /<FollowScreenNote count=\{props\.followScreens \?\? null\} className=\{styles\.hintLine\} \/>/u);
});

test("the existing follower line on the event screen tab keeps its words", () => {
  const control = fs.readFileSync(path.join(root, "apps/web/app/console/EventScreenControl.tsx"), "utf8");
  assert.match(control, /이 화면을 따라가는 독립 스크린 \{followingCount/u);
});

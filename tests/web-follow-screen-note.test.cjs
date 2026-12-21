"use strict";

// 기획서 6.3 「의도하지 않은 일괄 전환 방지」: 띄우기를 보내는 화면이 같은 한 줄로 따라가는 독립 스크린 수를 알린다.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const base = "apps/web/app/console/events/[id]/";
const read = (file) => fs.readFileSync(path.join(root, base, file), "utf8");

test("the shared hook reuses the screens read, can re-read on demand, and tells unknown from zero", () => {
  const source = read("programs/follow-screens.tsx");
  assert.match(source, /useScreensView\(eventId, true, false\)/u, "one read per workspace, no polling, the same GET as the screens panel");
  assert.match(source, /const \{ view, read, reload \} = useScreensView/u);
  assert.match(source, /read === "ready" && view \? followingCount\(view\.screens\) \|\| null : null/u, "forbidden, loading and zero show nothing");
  assert.match(source, /const failed = read === "error";/u, "a failed read other than 403 is its own state");
  assert.match(source, /refresh: \(\) => Promise</u);
  // A slow screens read must not hold back the display command it precedes.
  assert.match(source, /export const REFRESH_WAIT_MS = 1500;/u);
  assert.match(source, /await Promise\.race\(\[reload\(\), late\]\)/u);
  assert.match(source, /따라가는 독립 스크린 \$\{state\.count\}대도 함께 바뀝니다/u);
  assert.match(source, /따라가는 독립 스크린 수를 확인하지 못했습니다/u);
  assert.match(source, /role="note"/u);
  assert.match(source, /styles\.screenManageNote/u, "the muted secondary text token of the programs screen");
  assert.match(source, /마운트할 때 한 번, 콘솔 신선도 신호/u, "the comment states when it reads");
  const css = fs.readFileSync(path.join(root, base, "programs/programs.module.css"), "utf8");
  assert.match(css, /\.screenManageNote \{[^}]*color: var\(--muted\);[^}]*word-break: keep-all;/u);
});

test("each screen that sends display.set reads the count and re-reads when a confirm opens or just before sending", () => {
  const programs = read("programs/ProgramsWorkspace.tsx");
  assert.equal((programs.match(/useFollowScreenCount\(eventId\)/gu) ?? []).length, 1, "one read per workspace, not per row");
  assert.match(programs, /const askScreen = \(pending: [^)]*\) => \{ void followScreens\.refresh\(\); setScreenPending\(pending\); \};/u);
  assert.equal((programs.match(/askScreen\(\{/gu) ?? []).length, 4, "every way to open the screen confirm goes through askScreen (2026-12-22: 퀴즈 순위 띄우기)");
  assert.equal((programs.match(/setScreenPending\(\{/gu) ?? []).length, 0);
  assert.match(programs, /\$\{followScreenSuffix\(followScreens\)\}`;/u, "the screen confirm carries it in its sentence");
  assert.doesNotMatch(programs, /<ConsoleConfirm summary=\{screenConfirmSummary\} detail=/u, "the line lives in the summary, which the confirm announces");
  assert.match(programs, /followScreenSuffix\(props\.followScreens, "대형 화면에 띄우면 "\)/u, "the start-with-screen path says it applies to putting it on the screen");
  assert.match(programs, /followScreenSuffix\(props\.followScreens, "화면을 내리면 "\)/u, "the take-down path is covered too");
  assert.match(programs, /if \(onAir\) void followScreens\.refresh\(\);/u);

  const content = read("content/ContentWorkspace.tsx");
  assert.equal((content.match(/useFollowScreenCount\(eventId\)/gu) ?? []).length, 1);
  assert.match(content, /void followScreens\.refresh\(\);\s*setNoticeDisplayPending\(\{ id: item\.id, mode \}\);/u);
  assert.match(content, /\+ followScreenSuffix\(followScreens\)\}/u);

  const draws = read("draws/DrawsWorkspace.tsx");
  assert.equal((draws.match(/useFollowScreenCount\(eventId\)/gu) ?? []).length, 1);
  assert.match(draws, /const follow = await followScreens\.refresh\(\);\s*await postCommand\("display\.set"/u);
  assert.match(draws, /canWriteEvent\(capabilities, "display\.set"\) \? <FollowScreenNote follow=\{followScreens\} \/> : null/u);
  assert.match(draws, /followScreenSuffix\(follow\)/u, "the success line carries the fresh count");

  const live = read("live/LiveWorkspace.tsx");
  assert.equal((live.match(/useFollowScreenCount\(eventId\)/gu) ?? []).length, 1);
  assert.equal((live.match(/const follow = await followScreens\.refresh\(\);/gu) ?? []).length, 2, "output apply and show-results both re-read first");
  assert.equal((live.match(/followScreenSuffix\(follow\)/gu) ?? []).length, 2);
  assert.match(live, /followScreens=\{followScreens\}/u);
  const panes = read("live/LivePanes.tsx");
  assert.match(panes, /<FollowScreenNote follow=\{props\.followScreens \?\? \{ count: null, failed: false \}\} className=\{styles\.hintLine\} \/>/u);
});

test("the existing follower line on the event screen tab keeps its words", () => {
  const control = fs.readFileSync(path.join(root, "apps/web/app/console/EventScreenControl.tsx"), "utf8");
  assert.match(control, /이 화면을 따라가는 독립 스크린 \{followingCount/u);
});

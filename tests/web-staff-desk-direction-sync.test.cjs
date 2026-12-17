"use strict";

// 같은 데스크를 두 화면에서 열었을 때 방향 변경이 따라온다 (docs/design-decisions.md HD8).
// 화면 연결은 소스로 확인한다. 실제 두 화면 흐름은 scripts/web-desk-direction-sync-audit.cjs.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const work = fs.readFileSync(path.join(__dirname, "..", "apps/web/app/staff/StaffEventWork.tsx"), "utf8").replace(/\r\n/g, "\n");
const slice = (start, end) => { const at = work.indexOf(start); assert.ok(at >= 0, start); return work.slice(at, work.indexOf(end, at)); };

test("HD8: an idle visible desk screen re-reads the scope on a timer, on focus and when it becomes visible", () => {
  assert.match(work, /const DESK_POLL_MS = 15000;/);
  const effect = slice("const quietReloadRef", "// eslint-disable-next-line", );
  assert.match(effect, /window\.setInterval\(tick, DESK_POLL_MS\)/);
  assert.match(effect, /addEventListener\("focus", tick\)/);
  assert.match(effect, /addEventListener\("visibilitychange", onVisible\)/);
  assert.match(effect, /clearInterval\(timer\)/);
  assert.match(effect, /removeEventListener\("focus", tick\)/);
  assert.match(effect, /removeEventListener\("visibilitychange", onVisible\)/);
  assert.match(effect, /void load\(true, undefined, true\)/, "the poll is a quiet silent load");
});

test("HD8: the quiet read gives way to scans, commands, running loads and hidden tabs; only a lost login raises the existing session band", () => {
  const blocked = slice("function quietBlocked()", "async function load(");
  for (const guard of ["visibilityState", "loadRequestRef.current", "scanBusyRef.current", "pendingScanRef.current", "pendingCorrectRef.current", "receiptRefreshRef.current", "directionConfirmRef.current", "pendingRewardCommandsRef"]) {
    assert.ok(blocked.includes(guard), `blocked while ${guard}`);
  }
  const poll = slice("quietReloadRef.current = () =>", "useEffect(");
  for (const state of ["loading", "refreshing", "switching", "submitting", "correcting", "confirmingDirection"]) assert.ok(poll.includes(state), state);
  const body = slice("async function load(", "useEffect(() => {\n    confirmedDeskDirectionsRef");
  assert.match(body, /setRefreshing\(silent && !quiet\)/, "no refreshing state, so buttons never flicker disabled");
  assert.match(body, /if \(quiet\) return false;\n\s+lastLoadedScopeRef\.current = null;\n\s+setLoadError\(staffReadErrorMessage/, "a failed quiet read keeps the screen");
  assert.match(body, /if \(quiet && \(scanBusyRef\.current/, "a scan that started while the read was in the air wins");
});

test("HD8: a changed direction goes through the existing review, which keeps the held result and typed input", () => {
  assert.match(work, /noteDeskDirections\(next, !silent, start\)/, "a silent read compares against the confirmed direction");
  const body = slice("async function load(", "useEffect(() => {\n    confirmedDeskDirectionsRef");
  assert.doesNotMatch(body.slice(0, body.indexOf("if (!silent) {\n        // A single assigned desk")), /setResult\(|setTicket\(|setManualQuery\(/, "the silent part of a read never resets the result or the input");
});

test("HD8: pressing the shown direction re-reads; a conflict re-reads and shows the server message", () => {
  const body = slice("async function switchDirection(", "// Every desk command shares");
  assert.doesNotMatch(body, /desk\.action === next \|\| switching/, "a stale equal press is no longer a silent return");
  assert.match(body, /if \(desk\.action === next\) \{[\s\S]*?await load\(true\)/);
  assert.match(body, /sent\.status === 409 \|\| sent\.code === "DESK_CHANGED"\) await load\(true\)/);
  assert.match(body, /setSwitchError\(sent\.message \|\|/);
  assert.match(work, /switchError \? <p className="staff-direction-hint" role="alert">/, "the message has a place on screen");
});

test("HD8: staff accounts keep no toggle", () => {
  assert.match(slice("async function switchDirection(", "setSwitching(true)"), /!operatorViewer\) return;/);
});

test("HD8: the quiet read is event-scoped, at most once per 15 s, and skips the roster sheet, arrivals and reward commands", () => {
  const poll = slice("quietReloadRef.current = () =>", "useEffect(");
  for (const guard of ['entryMode === "roster"', "arrivalBusy", "rewardCollectingId !== null", "lastQuietLoadOkRef.current < DESK_POLL_MS"]) assert.ok(poll.includes(guard), guard);
  assert.match(work, /readStaffBootstrap\(controller, signal, quiet \? requestedEvent : undefined\)/, "only the quiet read uses the one-event endpoint");
  const boot = fs.readFileSync(path.join(__dirname, "..", "apps/web/app/staff/staff-bootstrap.ts"), "utf8");
  assert.match(boot, /\/api\/events\/\$\{encodeURIComponent\(eventId\)\}\/bootstrap/);
  assert.match(boot, /: await operatorFetch\("\/api\/bootstrap"/, "every other read keeps the full bootstrap");
});

test("HD8: a press that matches the fresh screen says so without implying a change", () => {
  const body = slice("async function switchDirection(", "// Every desk command shares");
  assert.match(body, /이미 \$\{next === "IN" \? "입장" : "퇴장"\} 업무입니다\./);
  assert.doesNotMatch(body, /최신 상태로 맞췄습니다/);
});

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

test("HD9: the switch reads the real state, then moves this screen to another desk and never turns the shared desk around", () => {
  const body = slice("async function switchDirection(", "// Every desk command shares");
  assert.match(body, /const fresh = await load\(true\);/);
  assert.match(body, /if \(desk\.action === next \|\| now === next\)/);
  assert.match(body, /deskForDirection\(desks, next, readDeviceDesk\(targetEventId\)\[next\], mode\)/);
  assert.doesNotMatch(body, /confirmDirectionChange|expectedDesk|id: desk\.id, name/, "the shared desk is never saved with a new direction");
  assert.match(body, /setSwitchError\(\(!sent\.ok && sent\.message\) \|\|/);
  assert.match(work, /switchError \? <p className="staff-direction-hint" role="alert">/, "the message has a place on screen");
});

test("HD9: this computer remembers its own desk and checks as ids only, and works without storage", () => {
  const source = fs.readFileSync(path.join(__dirname, "..", "apps/web/app/staff/device-desk.ts"), "utf8");
  const js = require("../apps/web/node_modules/typescript").transpileModule(source, { compilerOptions: { module: "commonjs", target: "es2022" } }).outputText;
  const boot = (window) => { const sandbox = { exports: {}, window }; require("node:vm").runInNewContext(js, sandbox); return sandbox.exports; };
  const stored = {};
  const device = boot({ localStorage: { getItem: (key) => stored[key] ?? null, setItem: (key, value) => { stored[key] = value; } } });
  device.rememberDeviceDesk("e1", "north", "IN");
  device.rememberDeviceDesk("e1", "exit-b", "OUT");
  assert.deepEqual({ ...device.readDeviceDesk("e1") }, { as: "OUT", IN: "north", OUT: "exit-b" });
  assert.deepEqual({ ...device.readDeviceDesk("e2") }, { as: "", IN: "", OUT: "" }, "one event never leaks into another");
  const desks = [{ id: "main", action: "IN" }, { id: "north", action: "IN" }, { id: "kiosk-out", action: "OUT", mode: "kiosk" }, { id: "exit-a", action: "OUT", open: false }, { id: "exit-c", action: "OUT", mode: "desk" }];
  assert.equal(device.deskForDirection(desks, "IN", "north", "desk").id, "north", "back to the desk this computer used");
  assert.equal(device.deskForDirection(desks, "OUT", "exit-a", "desk").id, "exit-c", "a stopped desk or another kind of screen is not chosen");
  assert.equal(device.deskForDirection([desks[0]], "OUT", "", "desk"), undefined);
  for (let i = 0; i < 310; i += 1) device.addDeviceCheck("e1", `c${i}`);
  assert.equal(device.readDeviceChecks("e1").length, 300);
  assert.equal(device.readDeviceChecks("e1")[0], "c309");
  const blocked = boot({ get localStorage() { throw new Error("blocked"); } });
  blocked.rememberDeviceDesk("e1", "north", "IN");
  assert.equal(blocked.readDeviceDesk("e1").as, "");
  assert.equal(blocked.readDeviceChecks("e1").length, 0);
});

test("HD9: 최근 처리 lists what this computer scanned; the desk count stays the desk's", () => {
  assert.match(work, /deviceChecks\.includes\(check\.id\) \|\| \(check\.deskId === deskId && check\.actor === check\.participantId\)/);
  assert.match(work, /handled: deskChecks\.filter\(/);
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
  assert.match(body, /이미 \$\{next === "IN" \? "입장" : "퇴장"\} 받는 화면입니다\./);
  assert.doesNotMatch(body, /최신 상태로 맞췄습니다/);
});

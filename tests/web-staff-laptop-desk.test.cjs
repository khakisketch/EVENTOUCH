"use strict";

// Laptop desk (owner decision 2026-11-25: "복잡한 과정은 벗기고 쓰기 좋은 화면"): an operator
// opens a desk from the console without being assigned to it, a USB scanner works with no field
// focused, the wide screen keeps a result until the next ticket, and the name tag can print on
// entry. The scanner and scope rules run the real modules.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("../apps/web/node_modules/typescript");
const { React, mountWeb } = require("./helpers/mount-web.cjs");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
function load(file, requires = {}) {
  const js = ts.transpileModule(read(file), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
  const sandbox = { exports: {}, require: (name) => { assert.ok(name in requires, `unexpected import ${name}`); return requires[name]; } };
  vm.runInNewContext(js, sandbox);
  return sandbox.exports;
}
const scanner = load("apps/web/app/staff/scanner-input.ts");
// Values built inside the vm context have their own prototypes; compare plain copies.
const plain = (value) => JSON.parse(JSON.stringify(value));
const capabilities = load("apps/web/lib/event-capabilities.ts");
const { buildStaffScopes } = load("apps/web/app/staff/staff-scope.ts", { "../../lib/event-capabilities": capabilities });
const work = read("apps/web/app/staff/StaffEventWork.tsx");

const CODES = { ":": ["Semicolon", true], "-": ["Minus", false], "_": ["Minus", true], "/": ["Slash", false], "?": ["Slash", true], "=": ["Equal", false], ".": ["Period", false] };
function keys(text, { start = 1000, gap = 10, terminator = "Enter" } = {}) {
  const list = [...text].map((char) => {
    if (/[a-z]/.test(char)) return [`Key${char.toUpperCase()}`, false];
    if (/[A-Z]/.test(char)) return [`Key${char}`, true];
    if (/[0-9]/.test(char)) return [`Digit${char}`, false];
    return CODES[char];
  });
  const typed = [...text];
  if (terminator) { list.push([terminator, false]); typed.push(terminator); }
  return list.map(([code, shiftKey], index) => ({ key: typed[index], code, shiftKey, ctrlKey: false, metaKey: false, altKey: false, timeStamp: start + index * gap }));
}
const feed = (read_, events) => plain(events.map(read_).filter((value) => value !== null));

test("a scanner burst becomes the exact ticket, also with a Korean input method or Caps Lock", () => {
  const ticket = "ET:event-1:T-aB3_x9";
  assert.deepEqual(feed(scanner.createScanBuffer(), keys(ticket)), [ticket]);
  assert.deepEqual(feed(scanner.createScanBuffer(), keys(ticket, { terminator: "Tab" })), [ticket]);
  const url = "http://host/e/x/ticket?ticket=T-abc123";
  assert.deepEqual(feed(scanner.createScanBuffer(), keys(url)), [url]);
  const hangul = keys(ticket).map((key) => key.code === "Enter" ? key : { ...key, key: key.code.startsWith("Key") ? "ㄷ" : "Process" });
  assert.deepEqual(feed(scanner.createScanBuffer(), hangul), [ticket], "rebuilt from the physical keys");
  const capsed = keys(ticket).map((key) => ({ ...key, key: /^[a-z]$/i.test(key.key) ? (key.shiftKey ? key.key.toLowerCase() : key.key.toUpperCase()) : key.key, getModifierState: () => true }));
  assert.deepEqual(feed(scanner.createScanBuffer(), capsed), [ticket]);
  // Shift keys arrive between characters and must not end the burst.
  const withShift = keys(ticket).flatMap((key) => key.shiftKey ? [{ ...key, code: "ShiftLeft" }, key] : [key]);
  assert.deepEqual(feed(scanner.createScanBuffer(), withShift), [ticket]);
});

test("ordinary typing, shortcuts and stale bursts never submit", () => {
  assert.deepEqual(feed(scanner.createScanBuffer(), keys("hong")), []);
  assert.deepEqual(feed(scanner.createScanBuffer(), keys("T-1")), [], "too short to be a ticket");
  const read_ = scanner.createScanBuffer(100);
  const half = keys("ET:event", { terminator: null });
  const rest = keys(":T-abcdef", { start: 5000 });
  assert.deepEqual(feed(read_, [...half, ...rest]), [], "a pause starts over");
  const shortcut = keys("ET:event-1:T-abc");
  shortcut[3] = { ...shortcut[3], ctrlKey: true };
  assert.deepEqual(feed(scanner.createScanBuffer(), shortcut), []);
});

const events = [{ id: "e1", name: "행사", stage: "LIVE", features: ["stamp"] }, { id: "e2", name: "끝난 행사", stage: "ENDED" }];
const workspace = { desks: [{ id: "d1", name: "정문", action: "IN", open: true }, { id: "d2", name: "후문", action: "OUT", open: false }], booths: [], assignments: [] };
const workspaces = { e1: workspace, e2: workspace };

test("an operator opens every desk without an assignment; permission and stage still limit it", () => {
  const owner = buildStaffScopes(events, workspaces, { viewer: { id: "a", role: "AGENCY" }, memberships: [] });
  assert.deepEqual(plain(owner.map((scope) => scope.eventId)), ["e1"], "ended events are not field work");
  assert.deepEqual(plain(owner[0].desks.map((desk) => desk.id)), ["d1", "d2"]);
  assert.equal(owner[0].operator, true);
  assert.deepEqual(plain(owner[0].assignments.map((item) => item.targetId)), ["d1", "d2"]);
  const manager = (write) => buildStaffScopes(events, workspaces, { viewer: { id: "m", role: "MANAGER" }, memberships: [{ accountId: "m", eventId: "e1", write }] });
  assert.equal(manager(["onsite"])[0].desks.length, 2);
  assert.equal(manager(["messages"]).length, 0, "no field permission, no desks");
});

test("a staff account still sees only what it was assigned", () => {
  const staff = { viewer: { id: "s", role: "STAFF" } };
  assert.equal(buildStaffScopes(events, workspaces, staff).length, 0);
  const assigned = { e1: { ...workspace, assignments: [{ id: "as1", type: "DESK", targetId: "d1" }] } };
  const scope = buildStaffScopes([events[0]], assigned, staff)[0];
  assert.deepEqual(plain(scope.desks.map((desk) => desk.id)), ["d1"]);
  assert.equal(scope.operator, false);
});

const check = (id, participantId, action, deskId, extra = {}) => ({ id, participantId, name: participantId, action, deskId, at: "2026-12-29T06:43:04.304Z", corrected: false, ...extra });
// Newest first, as the server keeps them. d9 was removed after the scan.
const checks = [check("c5", "kim", "IN", "d9", { deskName: "지운 출입구" }), check("c4", "lee", "IN", "d1"), check("c3", "kim", "OUT", "d2"), check("c2", "park", "OUT", "d2", { corrected: true }), check("c1", "kim", "IN", "d1"), check("c0", "park", "IN", "d1")];

test("HD12: a laptop knows every laptop's records, a staff account those of its assigned desk", () => {
  const full = { e1: { ...workspace, checksAvailable: true, checks } };
  const owner = buildStaffScopes([events[0]], full, { viewer: { id: "a", role: "AGENCY" }, memberships: [] })[0];
  assert.deepEqual(plain(owner.checks.map((item) => item.id)), ["c5", "c4", "c3", "c2", "c1", "c0"], "a removed desk's record stays in the list");
  const staff = buildStaffScopes([events[0]], { e1: { ...full.e1, assignments: [{ id: "as1", type: "DESK", targetId: "d1" }] } }, { viewer: { id: "s", role: "STAFF" } })[0];
  assert.deepEqual(plain(staff.checks.map((item) => item.id)), ["c4", "c1", "c0"], "a staff account keeps to its assigned desk");
});

const panelProps = (props) => ({
  eventId: "e1", deskId: "d1", assignmentId: "", eventName: "데브콘", checks, exit: false, placeName: () => "", counts: { inside: 1, everIn: 3, handled: 3 },
  canPrint: true, busy: false, refreshing: false, onRefresh() {}, resolvePrint: async () => ({}), look: "plain", ...props,
});
const openPanel = (props) => mountWeb("app/staff/DeskRecentPanel.tsx", panelProps(props), {
  "./use-desk-participant": { registrationTypeLabel: String, useDeskParticipant: () => ({ status: "loading" }) },
  "../../lib/participant-export": { csvPhone: String },
  "../ui/NameTagPrint": { __esModule: true, default: ({ identity }) => React.createElement("p", { "data-printing": identity.name }) },
  "../console/console-ui/ConsoleDialog": { __esModule: true, default: ({ title, footer, children }) => React.createElement("div", { "data-window": title }, children, footer) },
});
const lines = (app) => [...app.box.querySelectorAll('ul[aria-label="최근 처리 목록"] > li')].map((row) => [row.querySelector("strong").textContent, row.querySelector("[data-recent-result]")?.textContent ?? row.querySelector("span").textContent]);

test("HD13, HD14: a screen taking 퇴장 lists the 퇴장 records and one taking 입장 the 입장 records, a line for each", async () => {
  for (const look of ["plain", "card", "bare"]) {
    const app = await openPanel({ look });
    try {
      assert.deepEqual(lines(app).map(([name]) => name), ["kim", "lee", "kim", "park"], `${look}: 입장, the same person twice`);
      assert.ok(lines(app).every(([, word]) => word === "입장"));
      await app.draw(panelProps({ look, exit: true }));
      assert.deepEqual(lines(app).map(([name]) => name), ["kim", "park"], `${look}: 퇴장`);
      assert.match(app.says(), /정정됨/, "a corrected record says so");
      await app.draw(panelProps({ look, exit: true, checks: checks.filter((item) => item.action === "IN") }));
      assert.match(app.says(), /아직 퇴장한 사람이 없습니다\./);
      await app.draw(panelProps({ look, checks: checks.filter((item) => item.action === "OUT") }));
      assert.match(app.says(), /아직 입장한 사람이 없습니다\./);
    } finally { await app.close(); }
  }
  assert.match(work, /const sheetChecks = checksTaken\(recentChecks, isExitDesk\);/, "the sheet of the staff screen follows the same rule");
  assert.match(work, /checks=\{recentChecks\} exit=\{isExitDesk\}/);
});

test("HD12: a name on the 퇴장 list opens every record of that person and prints the name tag of the last 입장", async () => {
  const app = await openPanel({ exit: true });
  try {
    await app.press(app.box.querySelector('ul[aria-label="최근 처리 목록"] button'));
    const records = [...app.box.querySelectorAll('[data-window] section[aria-label="입장·퇴장 기록"] li')].map((row) => row.querySelector("[data-recent-result]").textContent);
    assert.deepEqual(records, ["입장", "퇴장", "입장"], "the 입장 records too, the newest first");
    await app.press("명찰 인쇄");
    assert.equal(app.box.querySelector("[data-printing]")?.getAttribute("data-printing"), "kim");
  } finally { await app.close(); }
});

test("the 최근 처리 list goes on by twenty and counts only its own side", async () => {
  const many = Array.from({ length: 50 }, (_, index) => check(`m${index}`, `p${index}`, index % 2 ? "OUT" : "IN", "d1"));
  const app = await openPanel({ checks: many });
  try {
    assert.equal(lines(app).length, 20);
    await app.press("5건 더 보기");
    assert.equal(lines(app).length, 25);
  } finally { await app.close(); }
});

test("the desk screen: scanner without focus, result held on wide screens, auto print on entry", () => {
  assert.match(work, /window\.addEventListener\("keydown", onKey, true\)/u);
  assert.match(work, /<ScannerKeys onScan=\{onScannerCode\} onFieldScan=\{onFieldScan\} \/>/u);
  // A held result (unconfirmed, locked or needing a decision) refuses the next scan.
  const handler = work.slice(work.indexOf("function scanRefused"), work.indexOf("const resultPerson"));
  for (const hold of ["result.uncertain", "writeLocked", "pendingScanRef.current", "printPending", "rewardHold", "!ready", "deskHold"]) assert.ok(handler.includes(hold), `scanner waits on ${hold}`);  // deskHold: 2026-12-16 HD1
  // Reopened 2026-11-25: the console screen returns to waiting by itself; a laptop offers no camera.
  // Superseded for a desk-mode desk by 2026-12-16 HD1 (docs/design-decisions.md): its result stays until 「다음 참가자」 (see web-staff-desk-hold). The flag below still serves kiosk, tablet and the camera band.
  assert.match(work, /const deskHold = !deskAuto && deskHoldActive\(\{/u);
  assert.match(work, /const holdForNextScan = wide && !cameraMounted && !embedded;/u);
  assert.match(work, /const laptop = wide && finePointer;/u);
  assert.match(work, /const cameraOffered = !laptop && !selfBooth && !noCamera;/u);
  assert.match(work, /\{autoMs && !holdForNextScan && !printPending \? <AutoAdvance/u);
  assert.match(work, /setPrintJob\(autoPrintRef\.current && isDesk && !recordStatus && scanAction === "IN" && participantId && !okResult\.reentry &&/u, "only a fresh entry prints by itself: a re-entry (server-reported) never auto-prints, even when this tab did not print it");
  assert.match(work, /autoPrintRef\.current = autoPrint && wide;/u);
  assert.match(work, /--kiosk-printing/u, "silent printing is explained as a browser start option");
  assert.match(work, /const deskCameraTile = \(wide && activeTask === "desk"\) \|\| Boolean\(arrivalCard\.arrival\);/u, "on a laptop desk, or with a person on the card, the camera is a quiet fallback");
  assert.match(work, /\) : !deskCameraTile && !cameraMounted && cameraOffered \? \(\s*<ProductButton/u);
  assert.doesNotMatch(work, /sessionStorage|localStorage/u, "the field screen keeps nothing in device storage");
});

test("automatic name tag printing starts off and only a saved choice turns it on", () => {
  const source = read("apps/web/app/ui/NameTagPrint.tsx");
  const start = source.indexOf("export function readNameTagPreferences");
  const body = source.slice(start, source.indexOf("export function saveNameTagPreference"));
  const js = ts.transpileModule(`const PAPER = { a4: 1, label: 2 }; const PAPER_PREFERENCE = "p"; const AUTO_PREFERENCE = "a";
    function isPaper(value) { return value !== null && Object.hasOwn(PAPER, value); }\n${body.replace("export function", "function")}\nexports.read = readNameTagPreferences;`,
  { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
  const readWith = (stored) => {
    const sandbox = { exports: {}, window: { localStorage: { getItem: (key) => stored[key] ?? null } } };
    vm.runInNewContext(js, sandbox);
    return sandbox.exports.read().auto;
  };
  assert.equal(readWith({}), false, "no printer is assumed on a computer that never chose");
  assert.equal(readWith({ a: "off" }), false);
  assert.equal(readWith({ a: "on" }), true, "a saved choice is respected");
  const work = read("apps/web/app/staff/StaffEventWork.tsx");
  assert.match(work, /AUTO_PRINT_OFF_HINT = "명찰 프린터가 연결된 컴퓨터에서만 켜세요\."/u);
  assert.match(work, /AUTO_PRINT_ON_HINT = "[^"]*프린터가 없으면 끄세요\."/u, "a line says why it must be off without a printer");
  assert.equal((work.match(/aria-describedby="nametag-auto-hint(-bar)?"/gu) ?? []).length, 2, "both toggles point at the hint");
});

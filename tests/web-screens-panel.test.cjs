"use strict";

// 독립 스크린 콘솔(2026-12-16 현장 장비 기획서 6.1~6.3·9.1): 순수 모델(연결 상태 분류, 화면 내용 선택지·명령 본문, 결과 매핑,
// 공개 정보 규칙), 영수증 확인 술어, 그리고 화면 구성의 소스 약속(영수증·불확실 잠금·파괴 동작 확인·주 버튼 하나·QR 이름·저장소 금지).
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const WEB = path.join(__dirname, "..", "apps", "web");
const APP = path.join(WEB, "app", "console");
const PROGRAMS = path.join(APP, "events", "[id]", "programs");
const readFile = (...parts) => fs.readFileSync(path.join(...parts), "utf8");
const programs = (name) => readFile(PROGRAMS, name);
const ts = require(require.resolve("typescript", { paths: [WEB] }));
const transpile = (source) => ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
const plain = (value) => JSON.parse(JSON.stringify(value));

function loadModel() {
  const schedule = {};
  const globals = { Intl, Date, Number, String, Array, Math, RegExp, Object, JSON, Set, URL };
  vm.runInNewContext(transpile(readFile(APP, "events", "[id]", "live", "live-schedule.ts")), { exports: schedule, ...globals }, { filename: "live-schedule.ts" });
  const model = {};
  const requireStub = (name) => {
    assert.equal(name, "../live/live-schedule", "the model depends only on the picker's pure helpers");
    return schedule;
  };
  vm.runInNewContext(transpile(programs("screens-model.ts")), { exports: model, require: requireStub, ...globals }, { filename: "screens-model.ts" });
  return model;
}

const screen = (id, extra = {}) => ({
  id, name: `스크린 ${id}`, content: { kind: "welcome" }, revision: 1, generation: 1, revokedAt: null,
  presence: { state: "never", connected: false, lastSeenAt: null, lastTransport: null }, ...extra,
});

test("the console list answer is read strictly, and anything off the contract is refused", () => {
  const model = loadModel();
  assert.equal(model.parseScreensView(null), null);
  assert.equal(model.parseScreensView({ screens: [{ id: "a", revision: "1", generation: 1 }] }), null, "a revision that is not an integer is not the contract");
  const view = model.parseScreensView({
    screens: [{ id: "a", name: "로비", content: { kind: "checkins", deskId: "desk-in", showSeconds: 15 }, revision: 3, generation: 2, revokedAt: null,
      presence: { state: "connected", connected: true, lastSeenAt: "2026-12-16T01:00:00.000Z", lastTransport: "sse" }, token: "must-not-survive" }],
    screenPublic: { name: "masked", company: true, confirmedAt: "2026-12-16T00:00:00Z", revision: 4 },
    event: { name: "행사", slug: "s", stage: "ready" }, canEdit: true,
  });
  assert.equal(view.screens[0].revision, 3);
  assert.deepEqual([view.event.stage, view.canEdit], ["READY", true]);
  assert.deepEqual(plain(view.screens[0].content), { kind: "checkins", deskId: "desk-in", showSeconds: 15 });
  assert.equal(Object.hasOwn(view.screens[0], "token"), false, "only known fields are kept");
  assert.deepEqual(plain(view.screenPublic), { name: "masked", company: true, confirmedAt: "2026-12-16T00:00:00Z", revision: 4 });
  const bare = model.parseScreensView({ screens: [] });
  assert.deepEqual(plain(bare.screenPublic), { name: "none", company: false, confirmedAt: null, revision: 0 }, "no policy means nothing is shown");
  assert.equal(bare.canEdit, false, "no word about changing means no buttons");
});

// ── 영수증 확인 술어: operator-context.ts의 confirmsScreenCommand를 실제 코드 그대로 실행한다 ──
function loadPredicate() {
  const source = readFile(WEB, "lib", "operator-context.ts");
  const record = source.slice(source.indexOf("function asRecord("), source.indexOf("}\n", source.indexOf("function asRecord(")) + 2);
  const start = source.indexOf("export const SCREEN_COMMANDS");
  const end = source.indexOf("export function confirmsOperationsCommand(");
  assert.ok(start > 0 && end > start, "the screen predicates sit just before confirmsOperationsCommand");
  const sandbox = { exports: {}, Number, Array, JSON, Object, Set };
  vm.runInNewContext(transpile(`${record.replace(/\r\n/g, "\n")}\n${source.slice(start, end).replace(/\r\n/g, "\n")}\nexports.confirmsScreenCommand = confirmsScreenCommand; exports.SCREEN_COMMANDS = SCREEN_COMMANDS;`), sandbox, { filename: "screen-predicates.ts" });
  return sandbox.exports;
}

test("receipt predicates: each of the seven screen commands is confirmed only by an answer that matches its own request", () => {
  const { confirmsScreenCommand: confirms, SCREEN_COMMANDS } = loadPredicate();
  assert.deepEqual([...SCREEN_COMMANDS].sort(), ["screen.content.set", "screen.create", "screen.delete", "screen.publicFields", "screen.reissue", "screen.revoke", "screen.update"]);
  const row = (extra = {}) => ({ id: "s1", name: "입구 A", revision: 2, generation: 1, revokedAt: null, ...extra });
  assert.equal(confirms("screen.create", { name: " 입구 A " }, { screen: row({ revision: 1 }) }), true);
  assert.equal(confirms("screen.create", { name: "입구 B" }, { screen: row({ revision: 1 }) }), false, "another name is another request");
  assert.equal(confirms("screen.create", { name: "입구 A" }, {}), false);
  assert.equal(confirms("screen.update", { id: "s1", name: "로비", expectedRevision: 1 }, { screen: row({ name: "로비", revision: 2 }) }), true);
  assert.equal(confirms("screen.update", { id: "s1", name: "로비", expectedRevision: 1 }, { screen: row({ name: "로비", revision: 5 }) }), false);
  assert.equal(confirms("screen.reissue", { id: "s1", expectedGeneration: 1 }, { screen: row({ generation: 2 }) }), true);
  assert.equal(confirms("screen.reissue", { id: "s1", expectedGeneration: 1 }, { screen: row({ generation: 1 }) }), false);
  assert.equal(confirms("screen.revoke", { id: "s1", expectedGeneration: 1 }, { screen: row({ revokedAt: "2026-12-16T00:00:00Z" }) }), true);
  assert.equal(confirms("screen.revoke", { id: "s1", expectedGeneration: 1 }, { screen: row() }), false, "a screen that is not revoked did not answer a revoke");
  assert.equal(confirms("screen.delete", { ids: ["s1", "s2"], expected: {} }, { results: [{ id: "s1", applied: true }, { id: "s2", applied: false, code: "GONE" }] }), true, "a skipped target is still a settled answer");
  assert.equal(confirms("screen.delete", { ids: ["s1", "s2"], expected: {} }, { results: [{ id: "s1", applied: true }] }), false, "a missing target is not");
  assert.equal(confirms("screen.content.set", { targets: ["a"], expected: { a: 1 }, content: { kind: "welcome" } }, { results: [{ id: "a", applied: false, code: "CHANGED" }] }), true);
  assert.equal(confirms("screen.content.set", { targets: "all", expected: { a: 1, b: 1 }, content: { kind: "welcome" } }, { results: [{ id: "a", applied: true }, { id: "b", applied: true }] }), true);
  assert.equal(confirms("screen.content.set", { targets: "all", expected: { a: 1, b: 1 }, content: { kind: "welcome" } }, { results: [{ id: "a", applied: true }] }), false);
  assert.equal(confirms("screen.publicFields", { name: "masked", company: true, noticeConfirmed: true, expectedRevision: 0 }, { screenPublic: { name: "masked", company: true, revision: 1 } }), true);
  assert.equal(confirms("screen.publicFields", { name: "full", company: true, noticeConfirmed: true, expectedRevision: 0 }, { screenPublic: { name: "masked", company: true, revision: 1 } }), false);
});

// ── 화면 구성과 약속(소스) ──
test("every write goes through one receipt path: a fresh command id, the answer check, then release or lock", () => {
  const hook = programs("use-screens.ts");
  assert.match(hook, /randomCommandId\(\)/u);
  assert.match(hook, /confirmsOperationsCommand\(item\.command, item\.payload, data\)/u);
  assert.match(hook, /waitForOperatorReceiptIdle\(commandId\)[\s\S]*?acknowledgeOperatorReceipt\(commandId\)[\s\S]*?forgetOperatorReceipt\(commandId\)/u);
  assert.match(hook, /abandonOperatorAttempt\(commandId\)/u, "a definite refusal releases the attempt");
  assert.match(hook, /item\.command\.startsWith\("screen\."\)/u, "an unsettled screen receipt holds the controls");
  assert.match(hook, /setUncertain\(true\)/u);
  assert.equal(hook.split("consoleFetch(`/api/events/${encodeURIComponent(eventId)}/commands`").length - 1, 1, "one write path");
  assert.match(hook, /SCREENS_POLL_MS = 10000/u);
  assert.match(hook, /subscribeConsoleFreshness/u);
  assert.match(hook, /처리 결과가 불확실합니다/u);
});

test("the answer to a screen command is confirmed by one predicate, also after a reload", () => {
  const context = readFile(WEB, "lib", "operator-context.ts");
  assert.match(context, /SCREEN_COMMANDS\.includes\(command\)\) return confirmsScreenCommand\(command, input, result\)/u, "confirmsOperationsCommand covers them");
  assert.match(context, /SCREEN_COMMANDS\.includes\(pointer\.command\)\)[\s\S]*?confirmsScreenCommand\(pointer\.command,/u, "a reloaded receipt is confirmed by the same predicate");
});

test("the recovery wording for a lost address says it cannot be shown again and how to get a new one", () => {
  for (const source of [readFile(WEB, "app", "ui", "OperatorReceiptRecovery.tsx"), readFile(WEB, "app", "OrganizationSwitcher.tsx")]) {
    assert.match(source, /screen\.create[\s\S]{0,80}screen\.reissue/u);
  }
});

test("a TV address lives only in the open window: no storage, cookie, history or log anywhere in the screen code", () => {
  const files = [["screens-model.ts", programs("screens-model.ts")], ["use-screens.ts", programs("use-screens.ts")],
    ...["ConnectTv.tsx", "TvEdit.tsx", "WhereStep.tsx", "PutStep.tsx", "LowerStep.tsx", "TvPreview.tsx", "to-screen-model.ts", "use-tvs.ts", "use-fresh-tvs.ts", "use-settling.ts"].map((name) => [name, readFile(WEB, "app", "console", "events", "[id]", "to-screen", name)])];
  for (const [name, source] of files) {
    assert.doesNotMatch(source, /localStorage|sessionStorage|indexedDB|document\.cookie|history\.(push|replace)State|BroadcastChannel|caches\./u, `${name} uses no storage API`);
    assert.doesNotMatch(source, /console\.(log|info|warn|error)/u, `${name} never logs`);
  }
});

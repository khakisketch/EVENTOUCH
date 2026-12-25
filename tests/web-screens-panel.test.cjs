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

const options = {
  notices: [{ id: "n1", title: "입장 안내", published: true }, { id: "n2", title: "초안 공지", published: false }],
  modules: [
    { id: "p1", type: "poll", title: "만족도", published: true, enabled: true, revealed: false, status: "OPEN", draws: [] },
    { id: "q1", type: "quiz", title: "OX 퀴즈", published: true, enabled: true, revealed: false, status: "OPEN", draws: [] },
    { id: "d1", type: "draw", title: "럭키 드로우", published: true, enabled: true, revealed: false, status: "CLOSED", draws: [{ id: "r1", name: "경품", at: "2026-12-16T01:00:00Z" }] },
  ],
  approvedPhotos: 2,
  approvedQuestions: 0,
};
const desks = [{ id: "desk-in", name: "입구 데스크", action: "IN" }, { id: "desk-out", name: "퇴장 데스크", action: "OUT" }];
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
  });
  assert.equal(view.screens[0].revision, 3);
  assert.deepEqual(plain(view.screens[0].content), { kind: "checkins", deskId: "desk-in", showSeconds: 15 });
  assert.equal(Object.hasOwn(view.screens[0], "token"), false, "only known fields are kept");
  assert.deepEqual(plain(view.screenPublic), { name: "masked", company: true, confirmedAt: "2026-12-16T00:00:00Z", revision: 4 });
  const bare = model.parseScreensView({ screens: [] });
  assert.deepEqual(plain(bare.screenPublic), { name: "none", company: false, confirmedAt: null, revision: 0 }, "no policy means nothing is shown");
});

test("presence chips: 연결됨 / 끊김 · 마지막 통신 HH:MM:SS / 미접속 / 접근 해제됨, and never a claim about power", () => {
  const model = loadModel();
  const connected = model.presenceChip(screen("a", { presence: { state: "connected", connected: true, lastSeenAt: "2026-12-16T01:00:00Z", lastTransport: "sse" } }));
  assert.equal(connected.label, "연결됨");
  assert.match(connected.hint, /전원·화면 상태는 아닙니다/);
  const lost = model.presenceChip(screen("a", { presence: { state: "lost", connected: false, lastSeenAt: "2026-12-16T01:02:03Z", lastTransport: "poll" } }));
  assert.equal(lost.label, "끊김 · 마지막 통신 10:02:03", "the clock is Asia/Seoul");
  assert.equal(lost.tone, "wait");
  assert.equal(model.presenceChip(screen("a")).label, "미접속");
  const revoked = model.presenceChip(screen("a", { revokedAt: "2026-12-16T02:00:00Z", presence: { state: "connected", connected: true, lastSeenAt: null, lastTransport: null } }));
  assert.equal(revoked.label, "접근 해제됨", "a revoked screen is never shown as connected");
  assert.equal(model.connectedCount([screen("a", { presence: { state: "connected", connected: true, lastSeenAt: "x", lastTransport: "sse" } }), screen("b"), screen("c", { revokedAt: "x", presence: { state: "connected", connected: true, lastSeenAt: "x", lastTransport: "sse" } })]), 1);
  assert.equal(model.followingCount([screen("a", { content: { kind: "follow" } }), screen("b"), screen("c", { content: { kind: "follow" } })]), 2);
  assert.equal(model.followingCount([screen("a", { content: { kind: "follow" } }), screen("b", { content: { kind: "follow" }, revokedAt: "2026-12-16T02:00:00Z" })]), 1, "an access-revoked screen follows nothing");
});

test("the picker offers the fixed scenes, one desk result per live desk, then the existing program choices", () => {
  const model = loadModel();
  const choices = plain(model.contentChoices(options, desks));
  assert.deepEqual(choices.slice(0, 5).map((choice) => choice.label), ["행사 대형 화면과 같게", "환영·대기", "자동 순환", "타임테이블", "입장 현황"]);
  assert.deepEqual(choices.filter((choice) => choice.group === "desk").map((choice) => choice.label), ["데스크 체크인 결과 · 입구 데스크", "데스크 체크인 결과 · 퇴장 데스크"]);
  const program = choices.filter((choice) => choice.group === "program").map((choice) => choice.value);
  assert.ok(program.includes("notice|n1") && program.includes("poll|p1") && program.includes("quiz|q1") && program.includes("draw|d1|r1") && program.includes("photo|"));
  assert.ok(!program.includes("idle|") && !program.includes("notice|n2"), "자동 순환은 독립 스크린의 고정 선택지이고, 게시하지 않은 공지는 나오지 않는다");
  const withScene = plain(model.contentChoices({ ...options, scenes: [{ id: "sc1", title: "환영 장면" }] }, desks));
  assert.ok(!withScene.some((choice) => choice.value.startsWith("scene|")), "장면은 행사 대형 화면에만 띄운다: 서버가 늘 거절하는 선택지는 없다");
  assert.match(programs("ScreensPanel.tsx"), /data-screens-policy="" open>/u, "공개 정보는 접혀 있지 않다");
});

test("a picked value becomes the content body the server validates; a draw or photo uses the display.set body shape", () => {
  const model = loadModel();
  assert.deepEqual(plain(model.contentPayload("welcome|")), { kind: "welcome" });
  assert.deepEqual(plain(model.contentPayload("follow|")), { kind: "follow" });
  assert.deepEqual(plain(model.contentPayload("checkins|desk-in")), { kind: "checkins", deskId: "desk-in", showSeconds: 10 }, "the show-seconds default is 10");
  assert.deepEqual(plain(model.contentPayload("checkins|desk-in", 30)), { kind: "checkins", deskId: "desk-in", showSeconds: 30 });
  assert.deepEqual(plain(model.contentPayload("checkins|desk-in", 7)), { kind: "checkins", deskId: "desk-in", showSeconds: 10 }, "only 5-second steps from 5 to 30 can be sent");
  assert.deepEqual(plain(model.contentPayload("poll|p1")), { kind: "program", display: { type: "poll", moduleId: "p1" } });
  assert.deepEqual(plain(model.contentPayload("notice|n1")), { kind: "program", display: { type: "notice", noticeId: "n1" } });
  assert.deepEqual(plain(model.contentPayload("draw|d1|r1")), { kind: "program", display: { type: "draw", moduleId: "d1", drawId: "r1" } });
  assert.deepEqual(plain(model.contentPayload("photo|")), { kind: "program", display: { type: "photo" } });
  assert.equal(model.contentPayload("idle|"), null, "the old idle choice is the 자동 순환 kind, never a program body");
  assert.equal(model.contentPayload("checkins|"), null);
  assert.deepEqual(plain(model.CHECKIN_SECONDS), [5, 10, 15, 20, 25, 30]);
});

test("content labels name what a screen shows, including a desk that is gone", () => {
  const model = loadModel();
  assert.equal(model.contentLabel({ kind: "follow" }, options, desks), "행사 대형 화면과 같게");
  assert.equal(model.contentLabel({ kind: "checkins", deskId: "desk-in", showSeconds: 10 }, options, desks), "데스크 체크인 결과 · 입구 데스크 · 10초");
  assert.match(model.contentLabel({ kind: "checkins", deskId: "zz", showSeconds: 5 }, options, desks), /없는 데스크/);
  assert.equal(model.contentLabel({ kind: "program", display: { type: "poll", moduleId: "p1", noticeId: null } }, options, desks), "투표 · 만족도");
  assert.equal(model.contentLabel({ kind: "program", display: { type: "notice", noticeId: "n1", moduleId: null } }, options, desks), "공지 · 입장 안내");
  assert.equal(model.liveDesks({ desks: [{ id: "a", name: "A", action: "in" }, { id: "b", name: "B", action: "IN", deletedAt: "x" }, { id: "c", name: "C", action: "BOOTH" }] }).length, 1, "only live IN/OUT desks can show check-in results");
});

test("a bulk write carries the revisions the operator saw; 'all' names every screen, so a changed set is refused by the server", () => {
  const model = loadModel();
  const list = [screen("a", { revision: 4 }), screen("b", { revision: 7 }), screen("c", { revision: 2 })];
  const selection = plain(model.contentSetWrite(["a", "c"], list, { kind: "timetable" }));
  assert.deepEqual(selection, { command: "screen.content.set", payload: { targets: ["a", "c"], expected: { a: 4, c: 2 }, content: { kind: "timetable" } } });
  const all = plain(model.contentSetWrite("all", list, { kind: "attendance" }));
  assert.equal(all.payload.targets, "all");
  assert.deepEqual(all.payload.expected, { a: 4, b: 7, c: 2 });
  // 서버는 expected에 없는 대상이 있으면 명령 전체를 400으로 거절한다: 모든 대상에 확인한 revision을 싣는다.
  assert.deepEqual(Object.keys(selection.payload.expected).sort(), [...selection.payload.targets].sort());
  assert.deepEqual(Object.keys(all.payload.expected).sort(), list.map((item) => item.id).sort());
});

test("per-screen results read applied / changed / gone and keep the names the operator confirmed", () => {
  const model = loadModel();
  const rows = plain(model.resultRows({ results: [{ id: "a", applied: true, revision: 5 }, { id: "b", applied: false, code: "CHANGED" }, { id: "c", applied: false, code: "GONE" }] }, { a: "입구 A", b: "입구 B", c: "로비" }));
  assert.deepEqual(rows.map((row) => [row.name, row.label]), [["입구 A", "적용됨"], ["입구 B", "바뀌어 건너뜀"], ["로비", "삭제되어 건너뜀"]]);
  assert.equal(model.resultSummary(rows), "3대 중 1대에 적용했습니다.");
  assert.deepEqual(plain(model.resultRows({ nope: true }, {})), []);
});

test("an address exists only in the answer that issued it; a replayed answer has none", () => {
  const model = loadModel();
  const token = "a".repeat(43);
  assert.equal(model.issuedAddress({ screen: { id: "a" }, access: { token, publicBase: "https://eventouch.example" } }, "http://localhost:3000").url, `https://eventouch.example/display/${token}`);
  assert.equal(model.issuedAddress({ access: { token } }, "http://localhost:3000").url, `http://localhost:3000/display/${token}`, "without a configured public base the console's own origin is used");
  assert.equal(model.issuedAddress({ screen: { id: "a" } }, "http://localhost:3000"), null, "a replay gives no address");
  assert.equal(model.issuedAddress({ access: { token: "short" } }, "http://localhost:3000"), null);
});

test("공개 정보: a name or company needs the notice check; hiding again does not, and the body carries the revision seen", () => {
  const model = loadModel();
  const policy = { name: "none", company: false, confirmedAt: null, revision: 3 };
  const form = model.policyForm(policy);
  assert.equal(form.notified, false, "the check never starts ticked");
  assert.equal(model.policyDirty(policy, form), false);
  const masked = { ...form, name: "masked" };
  assert.equal(model.policyDiscloses(masked), true);
  assert.equal(model.policyWrite(policy, masked), null, "no write without the notice check");
  assert.deepEqual(plain(model.policyWrite(policy, { ...masked, notified: true })), { command: "screen.publicFields", payload: { name: "masked", company: false, noticeConfirmed: true, expectedRevision: 3 } });
  assert.equal(model.policyDiscloses({ name: "none", company: true }), true, "a company alone also discloses");
  const shown = { name: "full", company: true, confirmedAt: "x", revision: 5 };
  assert.deepEqual(plain(model.policyWrite(shown, { name: "none", company: false, notified: false }).payload), { name: "none", company: false, noticeConfirmed: false, expectedRevision: 5 });
  assert.match(model.policySummary({ name: "masked", company: true }), /가린 이름 · 소속 표시/);
  assert.deepEqual(plain(model.NAME_POLICY_CHOICES.map((choice) => choice.label)), ["이름 표시 안 함", "가린 이름", "전체 이름"]);
});

test("a new screen name follows the server's rule (1-40 characters) and a free default is offered", () => {
  const model = loadModel();
  assert.equal(model.screenNameIssue("  "), "스크린 이름을 입력하세요.");
  assert.equal(model.screenNameIssue("가".repeat(41)).includes("40자"), true);
  assert.equal(model.screenNameIssue("입구 A"), null);
  assert.equal(model.nextScreenName([screen("a", { name: "스크린 2" }), screen("b")]), "스크린 3");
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
  const panel = programs("ScreensPanel.tsx");
  assert.equal(panel.split("{UNCERTAIN_NOTE}").length - 1, 1, "the uncertain note is rendered once, at the top, and run() does not add a second copy");
  assert.match(hook, /처리 결과가 불확실합니다/u);
  assert.match(panel, /const writeBlocked = writer\.locked \|\| stale;/u, "an uncertain or unread panel blocks every write");
  assert.match(panel, /const locked = writeBlocked \|\| !canManage;/u, "screen management also needs the programs capability");
  assert.match(panel, /const policyLocked = writeBlocked \|\| !canPolicy;/u, "공개 정보 needs the settings capability and not the programs one");
  assert.equal(panel.split("writer.write(").length - 1, 1, "the panel sends only through run()");
});

test("receipt routing, labels and the settings gate for the 7 commands are wired", () => {
  const context = readFile(WEB, "lib", "operator-context.ts");
  assert.match(context, /SCREEN_COMMANDS\.includes\(command\)\) return confirmsScreenCommand\(command, input, result\)/u, "confirmsOperationsCommand covers them");
  assert.match(context, /SCREEN_COMMANDS\.includes\(pointer\.command\)\)[\s\S]*?confirmsScreenCommand\(pointer\.command,/u, "a reloaded receipt is confirmed by the same predicate");
  const labels = [readFile(WEB, "app", "ui", "OperatorReceiptRecovery.tsx"), readFile(APP, "team", "activity-labels.ts"), readFile(WEB, "app", "OrganizationSwitcher.tsx")];
  for (const command of ["screen.create", "screen.update", "screen.delete", "screen.reissue", "screen.revoke", "screen.content.set", "screen.publicFields"]) {
    for (const source of labels) assert.ok(source.includes(`"${command}"`), `${command} has a label`);
  }
  const shell = readFile(APP, "ConsoleShell.tsx");
  assert.match(shell, /canScreenPolicy: canWriteEvent\(\{role, userId, memberships, eventId\}, "screen\.publicFields"\)/u, "settings capability, computed next to canDisplay");
  assert.match(shell, /canScreenPolicy=\{Boolean\(shellData\?\.canScreenPolicy && eventMeta\?\.stage !== "ARCHIVED"\)\}/u);
});

test("the drawer keeps today's panel and adds a two-segment tab; the rail and the old panel are untouched", () => {
  const control = readFile(APP, "EventScreenControl.tsx");
  assert.match(control, /<Seg label="대형 화면 종류"/u);
  assert.match(control, /name: "행사 화면"/u);
  assert.match(control, /`독립 스크린 \(\$\{screens\.view\.screens\.length\}\)`/u);
  assert.match(control, /이 화면을 따라가는 독립 스크린 \{followingCount\(screens\.view\.screens\)\}대/u);
  assert.match(control, /<ScreenManagementPanel screen=\{screen\}/u, "the first tab is the existing panel");
  assert.doesNotMatch(programs("ScreenManagementPanel.tsx"), /독립 스크린|ScreensPanel/u, "the existing panel is unchanged");
  assert.doesNotMatch(readFile(PROGRAMS, "ProgramsWorkspace.tsx"), /ScreensPanel/u, "ProgramsWorkspace does not host it");
  assert.doesNotMatch(readFile(APP, "console-navigation.ts"), /독립 스크린/u, "no new rail menu");
});

test("the panel: one primary, ghosts otherwise, every destructive step inside a confirm that names its targets", () => {
  for (const name of ["ScreensPanel.tsx", "ScreenIssueDialog.tsx"]) {
    const source = programs(name);
    const buttons = source.match(/<ProductButton\b[^>]*>/gu) ?? [];
    assert.ok(buttons.length > 0);
    for (const tag of buttons) assert.match(tag, /variant="(ghost|primary)"/u, `${name}: ${tag}`);
    assert.doesNotMatch(source, /variant="secondary"|button-secondary/u, "a new file keeps a secondary ceiling of 0");
  }
  const panel = programs("ScreensPanel.tsx");
  assert.equal((panel.match(/variant="primary"/gu) ?? []).length, 1, "스크린 추가 is the one primary");
  assert.match(panel, /variant="primary" disabled=\{locked \|\| eventEnded\} title=\{eventEnded \? ENDED_REASON : undefined\}>스크린 추가</u);
  for (const label of ["주소 재발급", "접근 해제", "삭제"]) assert.match(panel, new RegExp(`onAskDanger\\("(reissue|revoke|delete)"\\)\\}>${label}<`, "u"), `${label} only asks`);
  // 파괴 동작은 ask → ConsoleConfirm → confirmAsk 하나로만 나간다.
  assert.equal(panel.split("function confirmAsk(").length - 1, 1);
  assert.equal(panel.split("run(current.write").length - 1, 1, "the only send is the confirmation's");
  assert.match(panel, /tone=\{ask\.danger \? "danger" : "default"\}/u);
  assert.equal((panel.match(/danger: true/gu) ?? []).length, 3, "reissue, revoke and delete all use the danger confirm");
  assert.match(panel, /summary: `\$\{subject\}의 화면을 ‘\$\{contentName\}’\$\{roParticle\(contentName\)\} 바꿀까요\?/u, "the confirm names every target");
  assert.match(panel, /const subject = targets === "all" \? `전체 \$\{ids\.length\}대\(\$\{list\}\)`/u, "전체 confirm names n and each screen");
  assert.match(panel, /선택 \{liveSelected\.length\}대에 같은 화면/u);
  assert.match(panel, /전체 \{screens\.length\}대에 적용/u);
  assert.match(panel, /outcome\.code === "SCREENS_CHANGED"[\s\S]*?아무것도 적용하지 않았습니다/u);
  assert.match(panel, /await reload\(\)/u);
  assert.match(panel, /독립 스크린 \{screens\.length\}대 · 연결 \{connected\}대/u);
});

test("공개 정보 block: radios, 소속, the required notice check, the draw-policy sentence, and the settings gate", () => {
  const panel = programs("ScreensPanel.tsx");
  assert.match(panel, /<ConsoleChoiceGroup id=\{`\$\{uid\}-policy-name`\} label="이름" value=\{form\.name\} options=\{NAME_POLICY_CHOICES\} disabled=\{policyLocked \|\| policyAsking\}/u);
  assert.match(panel, /참가자에게 공개 사실을 알렸습니다/u);
  assert.match(panel, /required=\{policyDiscloses\(form\)\}/u);
  assert.match(panel, /럭키드로우 당첨자 이름은 럭키드로우 공개 설정을 따릅니다/u);
  assert.match(panel, /disabled=\{policyLocked \|\| !policyDirty\(policy, form\) \|\| !policyWrite\(policy, form\)\}/u);
  assert.match(panel, /행사 설정 권한이 있는 운영자만 바꿀 수 있습니다/u);
  assert.match(readFile(APP, "EventScreenControl.tsx"), /canPolicy=\{canScreenPolicy\}/u, "a settings-only manager can change 공개 정보 even without programs");
  assert.doesNotMatch(readFile(APP, "EventScreenControl.tsx"), /canPolicy=\{canScreenPolicy && canDisplay\}/u);
});

test("the issue dialog: the address once, copy and open as ghosts, a QR that says it is not for attendees, and no storage of the address", () => {
  const dialog = programs("ScreenIssueDialog.tsx");
  assert.match(dialog, /QR_LABEL = "스크린 접속 · 참가자용 아님"/u);
  assert.match(dialog, /SHOW_ONCE_NOTE = "이 주소는 지금만 보입니다\. 다시 받으려면 재발급하세요\(기존 주소는 해제\)"/u);
  assert.match(dialog, /NO_ADDRESS_NOTE = "주소를 다시 표시할 수 없습니다\. 재발급하세요"/u);
  assert.match(dialog, /variant="ghost" onClick=\{\(\) => void copyAddress\(\)\}>주소 복사</u);
  assert.match(dialog, /<ProductLink variant="ghost" href=\{url\} target="_blank" rel="noopener noreferrer" prefetch=\{false\}>\s*새 창에서 열기/u);
  assert.match(dialog, /<QRCode value=\{url\}/u);
  assert.match(dialog, /<figcaption className=\{styles\.screenQrBand\}>\{QR_LABEL\}/u);
  const css = programs("screens-panel.module.css");
  assert.match(css, /\.screenQr \{[^}]*border: 2px dashed/u, "framed unlike the attendee ticket QR");
});

test("공개 정보 입력은 시작할 때 본 revision으로 저장하고, 그사이 바뀌면 버린다", () => {
  const model = loadModel();
  const seen = { name: "full", company: true, confirmedAt: "x", revision: 5 };
  const draft = model.startPolicyDraft(seen, { name: "none", company: false, notified: false });
  assert.equal(draft.baseRevision, 5);
  assert.equal(model.policyDraftStale(seen, draft), false);
  const after = { ...seen, name: "none", company: false, revision: 6 };
  assert.equal(model.policyDraftStale(after, draft), true, "another operator saved in between");
  assert.equal(model.policyDraftStale(after, null), false);
  // 최신 revision이 아니라 입력을 시작할 때 본 revision이 간다.
  assert.equal(plain(model.policyWrite(after, draft.form, draft.baseRevision)).payload.expectedRevision, 5);
  assert.equal(plain(model.policyWrite(after, draft.form)).payload.expectedRevision, 6, "without a base the latest one is used");
  assert.equal(model.POLICY_CHANGED_NOTE, "다른 운영자가 공개 정보를 바꿨습니다. 다시 확인해 주세요.");
  const panel = programs("ScreensPanel.tsx");
  assert.match(panel, /policyDraftStale\(policy, formDraft\)/u);
  assert.match(panel, /policyWrite\(policy, form, draftLive\.baseRevision\)/u, "the save sends the draft's own base revision");
  assert.match(panel, /\{draftStale \? <ConsoleNotice tone="warning" role="status">\{POLICY_CHANGED_NOTE\}/u);
  assert.match(panel, /code !== "SCREEN_CHANGED"[\s\S]*?POLICY_CHANGED_NOTE/u, "a server conflict says the same thing");
  // 이름 입력도 같다.
  assert.match(panel, /draft\.base === screen\.revision/u);
  assert.match(panel, /draft\.base === screen\.revision \|\| draft\.baseName === screen\.name/u, "a revision bump that left the name alone keeps the typed draft");
  assert.match(panel, /setDraft\(\{ text: event\.target\.value, base: screen\.revision, baseName: screen\.name \}\)/u);
  assert.match(panel, /\{NAME_CHANGED_NOTE\}/u);
  assert.match(panel, /onRename\(nameValue\.trim\(\), \(\) => setDraft\(null\)\)/u, "the typed name is cleared only when the write is confirmed");
});

test("an open confirm obeys the locks; the notes sit beside their action", () => {
  const panel = programs("ScreensPanel.tsx");
  assert.match(panel, /busy=\{writer\.busy\}/u, "the confirm's own buttons are not locked by a panel lock (that would leave no way out)");
  assert.doesNotMatch(panel, /busy=\{writer\.busy \|\|/u);
  assert.match(panel, /if \(!ask \|\| !\(ask\.kind === "policy" \? policyLocked : locked\)\) return;\s*setAsk\(null\);/u, "a lock that engages while a confirm is open closes it with a note");
  assert.match(panel, /disabled=\{policyLocked \|\| policyAsking\}/u, "the policy inputs are frozen while its confirm is open");
  assert.equal((panel.match(/policyAsking/gu) ?? []).length >= 4, true);
  assert.match(panel, /:not\(:disabled\)/u, "focus goes only to an enabled control");
  assert.match(panel, /data-screens-heading/u, "with the section heading as the last resort");
  assert.match(panel, /function cancelAsk\(\) \{\s*setAsk\(null\);\s*\}/u, "cancel leaves focus to the confirm's own restore");
  assert.match(panel, /if \(message && baseScope\(message\.scope\) === screen\.id\) setMessage\(null\);/u, "a collapsed row drops its stale note");
  assert.match(panel, /context === "error" && read !== "forbidden"/u, "only a failed read says it failed; loading does not");
  assert.match(panel, /if \(current\.kind === "policy" \? policyLocked : locked\) return;/u);
  assert.doesNotMatch(panel, /\{message \? <ConsoleNotice/u, "no free-floating message at the top of the panel");
  for (const scope of ["SCOPE_ADD", "SCOPE_LIST", "SCOPE_SELECTION", "SCOPE_ALL", "SCOPE_POLICY"]) assert.match(panel, new RegExp(`renderNotes\\(${scope}\\)`, "u"), `${scope} has a place for its note`);
  assert.match(panel, /renderNotes\(screen\.id\)/u);
  assert.match(panel, /renderNotes\(`\$\{screen\.id\}:name`\)/u);
  assert.match(panel, /renderNotes\(`\$\{screen\.id\}:danger`\)/u);
  // 한 줄에 적용하면 다른 줄의 선택은 그대로다.
  assert.match(panel, /if \(bulkScope\) \{ setBulk\(null\); setSelected\(\[\]\); \}/u);
  // 데스크·프로그램 목록을 못 읽으면 그렇다고 말한다.
  assert.match(panel, /데스크와 프로그램 목록을 불러오지 못했습니다/u);
  assert.match(panel, /data-screen-manage=\{screen\.id\}/u, "focus returns to the row's 관리 button");
});

test("the recovery wording for a lost address says it cannot be shown again and how to get a new one", () => {
  const want = "주소는 다시 볼 수 없습니다. 대형 화면 → 독립 스크린에서 해당 스크린 주소를 재발급하세요(재발급이었다면 기존 주소는 이미 해제됨)";
  for (const source of [readFile(WEB, "app", "ui", "OperatorReceiptRecovery.tsx"), readFile(WEB, "app", "OrganizationSwitcher.tsx")]) {
    assert.ok(source.includes(want));
    assert.match(source, /screen\.create[\s\S]{0,80}screen\.reissue/u);
  }
});

test("럭키드로우 준비 choices: only open draw programs that still have places, shipped in the display.set ready shape", () => {
  const model = loadModel();
  const mods = { ...options, modules: [...options.modules, { id: "d2", type: "draw", title: "경품", published: true, enabled: true, revealed: false, status: "OPEN", draws: [] }, { id: "d3", type: "draw", title: "꺼짐", published: true, enabled: false, revealed: false, status: "OPEN", draws: [] }] };
  const workspace = { drawPrograms: [
    { id: "g1", moduleId: "d2", name: "1부 추첨", status: "OPEN", quota: 3, winners: [{ cancelled: false }, { cancelled: true }] },
    { id: "g2", moduleId: "d2", name: "가득 참", status: "OPEN", quota: 1, winners: [{ cancelled: false }] },
    { id: "g3", moduleId: "d2", name: "닫힘", status: "CLOSED", quota: 5, winners: [] },
    { id: "g4", moduleId: "d1", name: "모듈이 닫힘", status: "OPEN", quota: 5, winners: [] },
    { id: "g5", moduleId: "d3", name: "기능 꺼짐", status: "OPEN", quota: 5, winners: [] },
  ] };
  const ready = plain(model.liveDrawPrograms(workspace, mods));
  assert.deepEqual(ready.filter((item) => item.offerable).map((item) => item.id), ["g1"], "a cancelled winner frees a place; full, closed and switched-off programs are not offered");
  assert.deepEqual(ready.map((item) => item.name), ["1부 추첨", "가득 참", "닫힘", "모듈이 닫힘", "기능 꺼짐"], "every program keeps its name, so a stored ready scene is named even when it is no longer offered");
  const choices = plain(model.contentChoices(mods, desks, ready));
  assert.equal(choices.find((choice) => choice.value === "drawready|d2|g1").label, "럭키드로우 준비 · 1부 추첨");
  assert.deepEqual(plain(model.contentPayload("drawready|d2|g1")), { kind: "program", display: { type: "draw", moduleId: "d2", ready: true, programId: "g1" } });
  assert.equal(model.contentPayload("drawready|d2|"), null);
  assert.equal(model.contentLabel({ kind: "program", display: { type: "draw", moduleId: "d2", ready: true, programId: "g1" } }, mods, desks, ready), "럭키드로우 준비 · 1부 추첨");
  assert.equal(model.contentLabel({ kind: "program", display: { type: "draw", moduleId: "d2", ready: true, programId: "zz" } }, mods, desks, ready), "럭키드로우 준비 화면");
  assert.equal(model.contentLabel({ kind: "program", display: { type: "draw", moduleId: "d2", ready: true, programId: "g2" } }, mods, desks, ready), "럭키드로우 준비 · 가득 참", "a program that is no longer offerable is still named");
  const finished = [{ id: "g1", moduleId: "d2", name: "1부 추첨", offerable: true, resultAt: "2026-12-16T03:00:00Z" }];
  const readyContent = { kind: "program", display: { type: "draw", moduleId: "d2", ready: true, programId: "g1" } };
  assert.equal(model.contentLabel(readyContent, mods, desks, finished, true, "2026-12-16T02:00:00Z"), "럭키드로우 준비 · 1부 추첨 · 결과 표시 중", "a result published after the content was set is what the screen shows");
  assert.equal(model.contentLabel(readyContent, mods, desks, finished, true, "2026-12-16T04:00:00Z"), "럭키드로우 준비 · 1부 추첨", "an older result is not followed");
  assert.equal(model.parseScreensView({ screens: [{ id: "a", revision: 1, generation: 1, contentAt: "2026-12-16T02:00:00Z" }] }).screens[0].contentAt, "2026-12-16T02:00:00Z");
  assert.equal(model.contentLabel({ kind: "checkins", deskId: "zz", showSeconds: 5 }, options, desks, [], false), "데스크 체크인 결과 · 데스크 확인 중 · 5초", "an unread desk list is not called a missing desk");
  const control = readFile(APP, "EventScreenControl.tsx");
  assert.match(control, /liveDrawPrograms\(result\.workspace, result\.screen\.options\)/u);
  assert.match(control, /programs=\{drawPrograms\}/u);
  assert.match(control, /context=\{readError \? "error" : screen \? "ready" : "loading"\}/u);
  assert.match(control, /followingCount\(screens\.view\.screens\) > 0/u, "the following line is hidden at zero");
});

test("confirm sentences stay short with many targets, and the policy sentence reads as Korean", () => {
  const model = loadModel();
  const names = Array.from({ length: 12 }, (_, index) => `스크린 ${index + 1}`);
  const text = model.quoteNames(names);
  assert.ok(text.startsWith("‘스크린 1’, ‘스크린 2’") && text.includes("‘스크린 8’") && !text.includes("‘스크린 9’"));
  assert.ok(text.endsWith(" 외 4대"));
  assert.equal(model.quoteNames(["가", "나"]), "‘가’, ‘나’");
  assert.equal(model.policySentence({ name: "none", company: false }), "이름은 보이지 않게, 소속은 보이지 않게");
  assert.equal(model.policySentence({ name: "full", company: true }), "이름은 전체 이름으로, 소속은 보이게");
  assert.doesNotMatch(programs("ScreensPanel.tsx"), /\$\{policySummary\(form\)\}\(으\)로/u);
});

test("the raw token lives only in the dialog: no storage API, cookie, history or URL write anywhere in the screen console", () => {
  const files = ["ScreensPanel.tsx", "ScreenIssueDialog.tsx", "screens-model.ts", "use-screens.ts"].map((name) => [name, programs(name)]);
  for (const [name, source] of files) {
    assert.doesNotMatch(source, /localStorage|sessionStorage|indexedDB|document\.cookie|history\.(push|replace)State|BroadcastChannel|caches\./u, `${name} uses no storage API`);
    assert.doesNotMatch(source, /console\.(log|info|warn|error)/u, `${name} never logs`);
  }
  // 주소는 응답에서 한 번 만들어 대화상자 상태(issued)로만 들고, 닫으면 지운다.
  const panel = programs("ScreensPanel.tsx");
  assert.match(panel, /const \[issued, setIssued\] = useState<IssuedScreen \| null>\(null\)/u);
  assert.match(panel, /onClose=\{\(\) => \{\s*const target = issued;\s*setIssued\(null\);/u, "closing the dialog clears the address");
  assert.equal((panel.match(/issuedAddress\(/gu) ?? []).length, 2, "create and reissue are the only places that read an address");
  const model = programs("screens-model.ts");
  assert.doesNotMatch(model, /token\s*:/u, "the parsed list type carries no token field");
});

"use strict";

// 2026-12-01 (MVP 운영 단순화, 1단계): 대형 화면 송출은 참여 프로그램에서 한다. Each row sends the SAME
// display.set body the 현장 모드 picker sends, through the programs screen's own postCommand (one
// idempotent id, response check, receipt and recovery). No new server command or data shape.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const WEB = path.join(__dirname, "..", "apps", "web");
const EVENT = path.join(WEB, "app", "console", "events", "[id]");
const read = (...parts) => fs.readFileSync(path.join(EVENT, ...parts), "utf8");
const ts = require(require.resolve("typescript", { paths: [WEB] }));

function transpile(source) {
  return ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
}

// program-display.ts imports live-schedule.ts: run both, the import resolving to the real live module.
function loadDisplay() {
  const schedule = {};
  vm.runInNewContext(transpile(read("live", "live-schedule.ts")), { exports: schedule, Intl, Date, Number, String, Array, Math, RegExp }, { filename: "live-schedule.ts" });
  const display = {};
  const requireStub = (name) => {
    assert.equal(name, "../live/live-schedule", "program-display only depends on the live picker's pure helpers");
    return schedule;
  };
  vm.runInNewContext(transpile(read("programs", "program-display.ts")), { exports: display, require: requireStub, Intl, Date, Number, String, Array, Math, RegExp, Object }, { filename: "program-display.ts" });
  return { schedule, display };
}

// Objects built inside the vm carry another realm's prototypes; compare their JSON.
const plain = (value) => JSON.parse(JSON.stringify(value));
const event = (features = ["poll", "quiz", "qa", "draw", "photo", "screen"]) => ({ id: "e1", slug: "demo", features });
const moduleRow = (id, type, extra = {}) => ({ id, type, title: `${type}-${id}`, status: "OPEN", published: true, revealed: false, drawHistory: [], ...extra });

test("a row sends the very display.set body the 현장 모드 picker sends for the same output", () => {
  const { schedule, display } = loadDisplay();
  const workspace = {
    display: { type: "idle" },
    modules: [
      moduleRow("p1", "poll"),
      moduleRow("q1", "quiz"),
      moduleRow("a1", "qa"),
      moduleRow("d1", "draw", { status: "CLOSED", drawHistory: [{ id: "r2", published: true, programName: "B", at: "2026-12-01T01:00:00Z" }, { id: "r1", published: true, programName: "A", at: "2026-12-01T00:00:00Z" }] }),
      moduleRow("ph", "photo"),
    ],
    questions: [{ id: "x", moduleId: "a1", approved: true }],
    photos: [{ id: "f", status: "APPROVED" }],
  };
  const screen = display.parseProgramScreen(event(), workspace);
  const choices = schedule.displayChoices(screen.options).map((choice) => choice.value);
  for (const module of workspace.modules) {
    const target = display.moduleScreenTarget(screen, { id: module.id, type: module.type, title: module.title });
    assert.ok(target, `${module.type} is offered`);
    assert.ok(choices.includes(target.key), `${target.key} is one of the picker's own choices`);
    assert.deepEqual(plain(target.payload), plain(schedule.displayPayload(target.key)), "same body as the picker");
  }
  assert.deepEqual(plain(display.moduleScreenTarget(screen, { id: "p1", type: "poll", title: "t" }).payload), { type: "poll", moduleId: "p1" });
  assert.deepEqual(plain(display.moduleScreenTarget(screen, { id: "d1", type: "draw", title: "t" }).payload), { type: "draw", moduleId: "d1", drawId: "r2" }, "newest published result");
  assert.deepEqual(plain(display.moduleScreenTarget(screen, { id: "ph", type: "photo", title: "t" }).payload), { type: "photo" });
  assert.deepEqual(JSON.parse(JSON.stringify(display.SCREEN_IDLE_PAYLOAD)), { type: "idle" }, "taking a row off is the picker's idle output");
});

test("what the picker would not offer is not offered on a row", () => {
  const { display } = loadDisplay();
  const target = (workspace, module, features) => display.moduleScreenTarget(display.parseProgramScreen(event(features), workspace), module);
  const base = { display: { type: "idle" }, questions: [], photos: [] };
  // A quiz is on the screen while it takes answers or once revealed, never closed and hidden.
  assert.equal(target({ ...base, modules: [moduleRow("q", "quiz", { status: "CLOSED" })] }, { id: "q", type: "quiz", title: "q" }), null);
  assert.ok(target({ ...base, modules: [moduleRow("q", "quiz", { status: "CLOSED", revealed: true })] }, { id: "q", type: "quiz", title: "q" }));
  assert.ok(target({ ...base, modules: [moduleRow("q", "quiz")] }, { id: "q", type: "quiz", title: "q" }));
  // Unpublished, a Q&A without its own approved question, a draw without a published result, no approved photo.
  assert.equal(target({ ...base, modules: [moduleRow("p", "poll", { published: false, status: "DRAFT" })] }, { id: "p", type: "poll", title: "p" }), null);
  assert.equal(target({ ...base, modules: [moduleRow("a", "qa")], questions: [{ id: "x", moduleId: "other", approved: true }] }, { id: "a", type: "qa", title: "a" }), null);
  assert.equal(target({ ...base, modules: [moduleRow("d", "draw", { drawHistory: [{ id: "r", published: false }] })] }, { id: "d", type: "draw", title: "d" }), null);
  assert.equal(target({ ...base, modules: [moduleRow("ph", "photo")] }, { id: "ph", type: "photo", title: "ph" }), null);
  // A survey or board has no screen scene; a switched-off 대형 화면 offers nothing at all.
  assert.equal(target({ ...base, modules: [moduleRow("s", "survey")] }, { id: "s", type: "survey", title: "s" }), null);
  assert.equal(target({ ...base, modules: [moduleRow("p", "poll")] }, { id: "p", type: "poll", title: "p" }, ["poll"]), null, "no screen feature");
  assert.equal(display.parseProgramScreen(event(["poll"]), { modules: [] }).screenOn, false);
});

test("a stage draw row puts its own newest published result on the screen, not a sibling's", () => {
  const { display } = loadDisplay();
  const workspace = {
    display: { type: "idle" },
    modules: [moduleRow("dm", "draw", { drawHistory: [
      { id: "b2", programId: "B", published: true, programName: "B", at: "2026-12-01T03:00:00Z" },
      { id: "a2", programId: "A", published: true, programName: "A", at: "2026-12-01T02:00:00Z" },
      { id: "a1", programId: "A", published: true, programName: "A", at: "2026-12-01T01:00:00Z" },
    ] })],
    drawPrograms: [{ id: "A", moduleId: "dm" }, { id: "B", moduleId: "dm" }, { id: "C", moduleId: "dm" }],
  };
  const screen = display.parseProgramScreen(event(), workspace);
  assert.deepEqual(plain(display.stageScreenTarget(screen, "A", "A").payload), { type: "draw", moduleId: "dm", drawId: "a2" });
  assert.deepEqual(plain(display.stageScreenTarget(screen, "B", "B").payload), { type: "draw", moduleId: "dm", drawId: "b2" });
  assert.equal(display.stageScreenTarget(screen, "C", "C"), null, "no result yet, nothing to put on the screen");
  assert.equal(display.stageScreenTarget(display.parseProgramScreen(event(["draw"]), workspace), "A", "A"), null, "no screen feature");
});

test("on air means the stored output names the row; the line says what is on", () => {
  const { display } = loadDisplay();
  const workspace = (shown) => ({
    display: shown,
    modules: [moduleRow("p1", "poll", { title: "점심 투표" }), moduleRow("p2", "poll")],
    questions: [], photos: [],
  });
  const idle = display.parseProgramScreen(event(), workspace({ type: "idle" }));
  const poll = display.moduleScreenTarget(idle, { id: "p1", type: "poll", title: "점심 투표" });
  assert.equal(display.targetOnAir(idle, poll), false);
  assert.equal(display.screenNowLabel(idle), "기본 안내", "one word for the idle output on the programs screen (chip, label, buttons)");
  const shown = display.parseProgramScreen(event(), workspace({ type: "poll", moduleId: "p1" }));
  assert.equal(display.targetOnAir(shown, poll), true);
  assert.equal(display.targetOnAir(shown, display.moduleScreenTarget(shown, { id: "p2", type: "poll", title: "p2" })), false, "another poll is not on air");
  assert.equal(display.screenNowLabel(shown), "투표 · 점심 투표");
});

test("the programs screen sends display.set only through its own postCommand, behind the display.set capability", () => {
  const workspace = read("programs", "ProgramsWorkspace.tsx");
  // One call site, the id/receipt/recovery path every other write of this screen uses.
  assert.equal((workspace.match(/postCommand\("display\.set"/gu) || []).length, 1);
  // W59: ending an on-air program takes it off only after the end succeeded and the screen was read again.
  const ending = workspace.slice(workspace.indexOf("async function changeStatus("), workspace.indexOf("function requestQuizReveal("));
  assert.match(ending, /postCommand\("module\.status", payload\);[\s\S]*?await load\(true\)[\s\S]*?if \(!targetOnAir\(fresh, onAir\)\)[\s\S]*?sendScreen\(\{ \.\.\.SCREEN_IDLE_PAYLOAD, expectedDisplay: reviewedDisplaySnapshot\(fresh\) \}\)/u);
  assert.match(ending, /const onAir = !pending\.screen && takeDown \? pending\.onAir : undefined;/u, "keeping the screen is the default");
  assert.doesNotMatch(workspace, /commands`[^;]*display\.set/u, "display.set is never sent with a hand-rolled fetch");
  assert.match(workspace, /"display\.set": "대형 화면 출력 변경"/u, "an unconfirmed answer freezes the request in the shared recovery notice");
  assert.match(workspace, /command === "display\.set"\s*\?\s*confirmsOperationsCommand\(command, payload, data\) : confirmsProgramOperation/u, "the answer is checked by the output it set, as 현장 모드 does");
  // The gate is the one 현장 모드 uses; archived events and an unfinished earlier write lock it.
  assert.match(workspace, /canDisplay = canWriteEvent\(\{ role, userId: myId, memberships, eventId \}, "display\.set"\)/u);
  assert.match(workspace, /canDisplay: canDisplay && text\(event\.stage\)\.toUpperCase\(\) !== "ARCHIVED"/u);
  assert.match(workspace, /if \(writeLocked \|\| state\.kind !== "ready" \|\| !state\.canDisplay \|\| !state\.screen\.screenOn\) return;/u);
  assert.match(workspace, /if \(!target \|\| !state\.canDisplay \|\| !state\.screen\.screenOn\) return null;/u, "no button for a read-only account or a screen that is off");
  assert.match(workspace, /disabled: writeLocked \|\| busy !== null/u);
  // Taking a row off is the picker's idle output.
  assert.match(workspace, /const payload = options\.hidden !== undefined \? \{ hidden: options\.hidden \} : target \? target\.payload : SCREEN_IDLE_PAYLOAD;/u);
  // 현장 모드 and the programs rows share one payload builder.
  const live = read("live", "LiveWorkspace.tsx");
  assert.match(live, /import \{[^}]*\bdisplayPayload\b[^}]*\} from "\.\/live-schedule"/u);
  assert.doesNotMatch(live, /function displayPayload/u);
  assert.match(read("live", "live-schedule.ts"), /export function displayPayload\(choice: string\)/u);
});

test("rows carry a quiet 띄우기 / 내리기, the head line names what is on and links to the screen", () => {
  const workspace = read("programs", "ProgramsWorkspace.tsx");
  const controls = read("programs", "ScreenControls.tsx");
  const row = read("programs", "DrawEventRow.tsx");
  const css = read("programs", "programs.module.css");
  // Ghost, never another white bordered button and never a second orange: 프로그램 만들기 stays the one primary.
  assert.match(controls, /variant=\{primary \? "primary" : "ghost"\}[\s\S]{0,200}rowActionQuiet/u);
  assert.doesNotMatch(controls, /variant="(primary|secondary)"/u);
  assert.match(controls, /action\.onAir \? "화면에서 내리기" : namedLabel \?\? screenActionLabel\(action\.title, action\.replacing === true\)/u, "the visible label names the program it puts up");
  assert.match(controls, /aria-label=\{action\.busy \? `처리 중: \$\{label\}` : namedLabel && !action\.onAir \? `\$\{action\.title\}: \$\{label\}` : undefined\}/u, "the visible name is the accessible name; only the working state is spoken differently");
  // 2026-12-22 owner (2차): rows put nothing on the screen (라이브 이벤트 현황's launch popup does) — only the photo row, which has no 현황 card.
  assert.match(workspace, /screenAction=\{module\.type === "photo" \? moduleScreenAction\(module\) : null\}/u);
  assert.match(workspace, /screenAction=\{null\}/u, "stage rows put nothing on the screen");
  assert.match(row, /const screenButton = screenAction && !screenAction\.onAir \? <ScreenAction action=\{screenAction\} primary=\{!button\.primary\} \/> : null;/u, "on air the row offers 기본 안내로 전환 instead of a second way to take it off");
  // The line: what is on, the way to the screen in a new window, and the settings way when the feature is off.
  // The code in use is the selected row's board in ProgramsWorkspace.
  assert.match(workspace, /<strong>\{line\.name\}<\/strong>/u);
  assert.doesNotMatch(workspace, />대형 화면 열기<\/ProductLink>/u, "2026-12-22 owner (2차): the screen opens from 라이브 이벤트 현황's 「화면 연결」 box");
  assert.match(workspace, /대형 화면 꺼짐<\/StatusPill>\s*<ProductLink variant="ghost" href=\{settingsHref\}>행사 설정에서 켜기/u);
  // 통합 작업판 (AA7): the old separate 대형 화면 column is gone; its preview and label sit in the selected row.
  assert.doesNotMatch(workspace, /aria-label="지금 대형 화면"|styles\.studioScreen/u);
  assert.doesNotMatch(css, /\.studioScreen/u);
  assert.match(css, /\.rowActions\s*\{[^}]*position:\s*absolute/su);
  assert.match(css, /@media \(min-width: 1360px\)\s*\{\s*\.moduleCard\[data-screen-action\] \.moduleSummary \{ padding-right: 300px; \}/u, "a wide row leaves room for the cluster");
  assert.match(css, /@media \(min-width: 769px\) and \(max-width: 1359px\)\s*\{[^@]*\.rowActions \{ position: static;/u, "a laptop row drops the cluster under the name instead of squeezing it");
  assert.doesNotMatch(css, /#[0-9A-Fa-f]{3,8}\b/u);
});

test("the programs screen is named 참여 프로그램 and no longer points at 현장 모드", () => {
  const workspace = read("programs", "ProgramsWorkspace.tsx");
  assert.match(workspace, /aria-label="참여 프로그램 목록"/u);
  assert.match(workspace, /참여 프로그램 정보를 불러오고 있습니다/u);
  assert.doesNotMatch(workspace, /참여 이벤트/u);
  assert.doesNotMatch(workspace, /현장 모드로|현장 모드에서/u);
  // The default way back from a handoff is the event overview; one that named its origin keeps its label.
  // v1.2 (2026-12-17): the overview row is named 참가자 현황, and the way back says so.
  assert.match(workspace, /label: "행사 홈으로", href: `\/console\/events\/\$\{encodeURIComponent\(eventId\)\}`/u);
  const row = read("programs", "DrawEventRow.tsx");
  assert.doesNotMatch(row, /당일 무대 열기/u);
  assert.match(row, /RUN_LABEL: Record<DrawEvent\["kind"\], string> = \{ stage: "추첨 실행", lucky: "추첨 실행", vote: "투표 진행", roulette: "룰렛 진행" \}/u);
  assert.match(row, /const stageHref = closeHref\(event\.kind === "vote" \? `\$\{base\}\/draws\/vote` : `\$\{base\}\/draws\$\{event\.hash\}`\);/u, "the way to the draws stage is unchanged, except the ranked vote, which has its own address (v1.2)");
});

test("the programs section of the design decision record keeps the 2026-12-01 reopening", () => {
  const design = fs.readFileSync(path.join(__dirname, "..", "docs", "design-decisions.md"), "utf8");
  const programs = design.slice(design.indexOf("## 참여 콘텐츠 확정 구성"));
  assert.match(programs, /Reopened 2026-12-01 \(owner: 별도 현장 모드 보류, 대형 화면 송출은 참여 프로그램에서\)/u);
});

test("a screen change reads the screen again first and sends nothing when it moved (M1)", () => {
  const workspace = read("programs", "ProgramsWorkspace.tsx");
  const fn = workspace.slice(workspace.indexOf("async function changeScreen("), workspace.indexOf("function requestDraw("));
  assert.match(fn, /if \(busy !== null \|\| sendingRef\.current\) return;/u, "no second change while one is running");
  const reread = fn.indexOf("await load(true)");
  const send = fn.indexOf("await sendScreen({ ...payload, expectedDisplay: reviewedDisplaySnapshot(seen) })");
  assert.ok(reread > 0 && send > reread, "the fresh read comes before the send");
  assert.match(fn, /sameScreenOutput\(seen, fresh\) && \(!options\.takeDown \|\| targetOnAir\(fresh, options\.takeDown\)\)/u, "a row is taken off only while it is still on; a put-up or head-line take-down only while the output is the one the operator saw");
  assert.match(fn, /대형 화면이 그사이 바뀌었습니다/u);
  assert.match(fn, /다시 시도하세요\./u, "an unreadable screen sends nothing either");
  assert.match(workspace, /askScreen\(\{ target: null, seen: state\.screen \}\)/u);
});

test("the output comparison notices a screen someone else changed", () => {
  const { display } = loadDisplay();
  const at = (shown) => display.parseProgramScreen(event(), { display: shown, modules: [moduleRow("p1", "poll"), moduleRow("p2", "poll")], questions: [], photos: [] });
  assert.equal(display.sameScreenOutput(at({ type: "poll", moduleId: "p1" }), at({ type: "poll", moduleId: "p1" })), true);
  assert.equal(display.sameScreenOutput(at({ type: "poll", moduleId: "p1" }), at({ type: "poll", moduleId: "p2" })), false, "another poll was put on");
  assert.equal(display.sameScreenOutput(at({ type: "poll", moduleId: "p1" }), at({ type: "idle" })), false, "it was already taken off");
});

test("focus goes to the screen status line when the button that was pressed disappears (M2) and the work is announced (L5)", () => {
  const workspace = read("programs", "ProgramsWorkspace.tsx");
  const controls = read("programs", "ScreenControls.tsx");
  assert.match(workspace, /<p id="program-screen-status" role="status" tabIndex=\{-1\} className=\{styles\.screenLabel\} data-screen-line=\{line\.kind\}>/u, "the programs screen's own status line is the board's label");
  // Rows without that line (survey, board, a phone's list view) hand focus to the program's name, then to its row.
  assert.match(workspace, /const status = document\.getElementById\("program-screen-status"\);\s*const target = shown\(status\) \? status\s*: \[\.\.\.\(selectedSectionRef\.current\?\.querySelectorAll<HTMLElement>\("h3"\) \?\? \[\]\)\]\.find\(shown\)\s*\?\? document\.querySelector<HTMLElement>\('\[data-program-row\]\[aria-pressed="true"\]'\);\s*target\?\.focus\(/u);
  assert.match(workspace, /if \(busy !== null \|\| !screenFocusRef\.current\) return;/u, "focus moves after the work ends, success or not");
  assert.match(workspace, /photoScreenAction\.onToggle\(true\)/u, "the photo-approval button asks for it");
  assert.match(controls, /aria-busy=\{action\.busy \|\| undefined\}/u);
});

test("with several photo programs only the first photo row carries 띄우기 / 내리기 (L4)", () => {
  const workspace = read("programs", "ProgramsWorkspace.tsx");
  assert.match(workspace, /const moduleScreenAction = \(module: Module\) => module\.type === "photo" && module\.id !== photoModule\?\.id \? null : screenActionFor\(moduleScreenTarget\(state\.screen, module\)\);/u);
});

test("a draft quiz or poll opens one inline choice without requiring a published output", () => {
  const source = read("programs", "ProgramsWorkspace.tsx");
  const review = source.slice(source.indexOf("function requestStatusChange("), source.indexOf("async function changeStatus("));
  assert.match(review, /\(module.type === "quiz" \|\| module.type === "poll"\) && module.status === "DRAFT" && status === "OPEN" && state.canDisplay && state.screen.screenOn/u);
  assert.doesNotMatch(review, /postCommand|moduleScreenTarget/u);
  assert.match(review, /expectedDisplay: reviewedDisplaySnapshot\(state.screen\)/u);
  const submit = source.slice(source.indexOf("async function changeStatus("), source.indexOf("function requestQuizReveal("));
  assert.equal(submit.split('postCommand("module.status"').length - 1, 1, "no automatic plain-start retry");
  assert.match(submit, /showOnScreen: true, expectedDisplay: pending.expectedDisplay/u);
  assert.match(source, /지금 대형 화면: \$\{props.statusPending.previousLabel\}/u);
});

test("W27: no venue-screen tab lives on this page; the doorway dispatches the global screen-control event", () => {
  const workspace = read("programs", "ProgramsWorkspace.tsx");
  const css = read("programs", "programs.module.css");
  assert.doesNotMatch(workspace, /showScreenTab|screenShown|SCREEN_TAB_ID|<ScreenManagementPanel/u);
  assert.doesNotMatch(workspace, /대형 화면 관리 열기|대형 화면 관리 탭으로 이동/u, "the old third-tab wording is gone");
  assert.doesNotMatch(workspace, /eventouch:open-screen-control/u);
  assert.doesNotMatch(read("programs", "ScreenControls.tsx"), /ScreenLine|onPickOther|다른 화면 보여주기/u, "the unused status line with its doorway is gone; the programs screen does not offer a second way to change what is shown");
  assert.doesNotMatch(workspace, /송출 설정/u);
  assert.match(css, /\.screenSteps \{ flex-basis: 100%;/u, "the order of use sits on its own line");
  assert.match(workspace, /기본 안내로 전환/u);
  const panel = read("programs", "ScreenManagementPanel.tsx");
  assert.equal(panel.split("onSend(").length - 1, 1, "one send, from the confirmation");
  assert.match(panel, /onClick=\{\(\) => \{ setWithdrawn\(false\); setAsked\(\{[^}]*\}\); \}\}>보여주기/u, "보여주기 only asks");
  assert.match(panel, /<ConsoleConfirm[\s\S]*?onConfirm=\{[\s\S]*?onSend\(target, asked\.expected\);[\s\S]*?onCancel=/u);
});

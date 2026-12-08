// 통합 작업판 (2026-12-09, AA7/AA8): the selected program's board is name line -> "지금 화면" label -> centered
// preview -> one action line; a survey-like type has no preview, and the old 대형 화면 column is gone.
// Behavior tests run the real code (program-display.ts, the address helpers of ProgramsWorkspace.tsx);
// the source pins only fix where things sit.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const WEB = path.join(__dirname, "..", "apps", "web");
const dir = path.join(WEB, "app", "console", "events", "[id]", "programs");
const read = (name) => fs.readFileSync(path.join(dir, name), "utf8");
const ts = require(require.resolve("typescript", { paths: [WEB] }));
const transpile = (source) => ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
const plain = (value) => JSON.parse(JSON.stringify(value));

function loadDisplay() {
  const schedule = {};
  vm.runInNewContext(transpile(fs.readFileSync(path.join(dir, "..", "live", "live-schedule.ts"), "utf8")), { exports: schedule, Intl, Date, Number, String, Array, Math, RegExp }, { filename: "live-schedule.ts" });
  const display = {};
  vm.runInNewContext(transpile(read("program-display.ts")), { exports: display, require: () => schedule, Intl, Date, Number, String, Array, Math, RegExp, Object }, { filename: "program-display.ts" });
  return display;
}
const event = (features = ["poll", "quiz", "qa", "draw", "photo", "screen"]) => ({ id: "e1", slug: "demo", features });
const row = (id, type, extra = {}) => ({ id, type, title: `${type}-${id}`, status: "OPEN", published: true, revealed: false, drawHistory: [], ...extra });
const screenOf = (display, workspace, features) => display.parseProgramScreen(event(features), { questions: [], photos: [], ...workspace });

test("AA7: the on-air chip is read from the stored output, not from permission or the picker's choices", () => {
  const d = loadDisplay();
  const modules = [row("p", "poll"), row("q", "quiz", { status: "CLOSED" }), row("ph1", "photo"), row("ph2", "photo"), row("d", "draw", { status: "CLOSED", drawHistory: [{ id: "r1", published: true, programName: "A", programId: "prog", at: "2026-12-01T00:00:00Z" }] })];
  const air = (display, subject, features) => d.screenAirKind(screenOf(d, { display, modules, drawPrograms: [{ id: "prog", moduleId: "d" }] }, features), subject);
  const poll = { kind: "module", id: "p", type: "poll" };
  assert.equal(air({ type: "idle" }, poll), "idle");
  assert.equal(air({ type: "notice", noticeId: "n" }, poll), "notice");
  assert.equal(air({ type: "poll", moduleId: "p" }, poll), "this");
  assert.equal(air({ type: "poll", moduleId: "other" }, poll), "other");
  assert.equal(air({ type: "quiz", moduleId: "q" }, poll), "other", "another type's output is another program");
  // An unrevealed closed quiz is not offered by the picker (no target), yet it is what the screen shows.
  const quiz = { kind: "module", id: "q", type: "quiz" };
  assert.equal(d.moduleScreenTarget(screenOf(d, { display: { type: "quiz", moduleId: "q" }, modules }), { id: "q", type: "quiz", title: "q" }), null, "not a choice");
  assert.equal(air({ type: "quiz", moduleId: "q" }, quiz), "this", "but still on air");
  // A type that was switched off while on air still names its program.
  assert.equal(air({ type: "poll", moduleId: "p" }, poll, ["screen"]), "this");
  // One photo output: only the first photo row stands for it.
  assert.equal(air({ type: "photo" }, { kind: "module", id: "ph1", type: "photo", firstPhotoId: "ph1" }), "this");
  assert.equal(air({ type: "photo" }, { kind: "module", id: "ph2", type: "photo", firstPhotoId: "ph1" }), "other");
  // A stage draw is on air only with its own program's module and result.
  const stage = { kind: "stage", programId: "prog" };
  assert.equal(air({ type: "draw", moduleId: "d", drawId: "r1" }, stage), "this");
  assert.equal(air({ type: "draw", moduleId: "d" }, stage), "this", "a stored output without a result id follows the newest result");
  assert.equal(air({ type: "draw", moduleId: "d", drawId: "r9" }, stage), "other");
  assert.equal(air({ type: "draw", moduleId: "x", drawId: "r1" }, stage), "other");
  assert.equal(air({ type: "draw", moduleId: "d", drawId: "r1" }, { kind: "stage", programId: "none" }), "other", "no published result for that program");
  assert.equal(air({ type: "poll", moduleId: "p" }, { kind: "none" }), "other", "rows the screen never shows through display.set");
  assert.equal(air({ type: "idle" }, { kind: "none" }), "idle");
});

test("AA7: stage programs sharing one draw module: only the owner of the newest result is on air when the output has no result id", () => {
  const d = loadDisplay();
  const modules = [row("d", "draw", { status: "CLOSED", drawHistory: [
    { id: "r2", published: true, programName: "B", programId: "progB", at: "2026-12-01T02:00:00Z" },
    { id: "r1", published: true, programName: "A", programId: "progA", at: "2026-12-01T01:00:00Z" }] })];
  const programs = [{ id: "progA", moduleId: "d" }, { id: "progB", moduleId: "d" }];
  const air = (display, programId, features) => d.screenAirKind(screenOf(d, { display, modules, drawPrograms: programs }, features), { kind: "stage", programId });
  assert.equal(air({ type: "draw", moduleId: "d" }, "progB"), "this", "newest result's program");
  assert.equal(air({ type: "draw", moduleId: "d" }, "progA"), "other", "the other program of the same module is not on air");
  assert.equal(air({ type: "draw", moduleId: "d", drawId: "r1" }, "progA"), "this");
  assert.equal(air({ type: "draw", moduleId: "d", drawId: "r1" }, "progB"), "other");
  // Known limit: with the draw feature off no result is visible, so a stage row cannot be matched (the module row still can).
  assert.equal(air({ type: "draw", moduleId: "d" }, "progB", ["poll", "screen"]), "other");
  assert.equal(d.screenAirKind(screenOf(d, { display: { type: "draw", moduleId: "d" }, modules, drawPrograms: programs }, ["poll", "screen"]), { kind: "module", id: "d", type: "draw" }), "this");
});

test("AA8: the ?program= helpers mark only a pushed entry and ignore anything that is not a program id", () => {
  const source = read("ProgramsWorkspace.tsx");
  const start = source.indexOf("const PROGRAM_PARAM");
  const end = source.indexOf("\n// Operator screen for the engagement bundle");
  const code = source.slice(start, end);
  const calls = [];
  const go = (url) => { const next = new URL(url, "http://x"); win.location.pathname = next.pathname; win.location.search = next.search; win.location.hash = next.hash; win.location.href = next.href; };
  const win = { location: { pathname: "/console/events/e/programs", search: "", hash: "", href: "http://x/console/events/e/programs" }, history: { state: { __NA: true },
    pushState(state, _t, url) { calls.push(["push", state, url]); go(url); }, replaceState(state, _t, url) { calls.push(["replace", state, url]); go(url); } } };
  const sandbox = { window: win, URL, URLSearchParams, RegExp };
  vm.runInNewContext(`${transpile(code)}; this.readProgramParam = readProgramParam; this.writeProgramParam = writeProgramParam;`, sandbox);
  sandbox.writeProgramParam("p-1", "push");
  sandbox.writeProgramParam("p-1", "replace"); // same address: nothing happens
  sandbox.writeProgramParam(null, "replace");
  assert.deepEqual(plain(calls), [
    ["push", { __NA: true, programPush: true }, "/console/events/e/programs?program=p-1"],
    ["replace", { __NA: true }, "/console/events/e/programs"],
  ], "push marks the entry; replace keeps the entry's own state");
  win.location.search = "?program=stage:abc"; win.location.href = "http://x/console/events/e/programs?program=stage:abc"; assert.equal(sandbox.readProgramParam(), "stage:abc");
  win.location.search = "?program=" + "x".repeat(201); assert.equal(sandbox.readProgramParam(), null);
  win.location.search = "?program=a/b%20c"; assert.equal(sandbox.readProgramParam(), null);
  win.location.search = ""; assert.equal(sandbox.readProgramParam(), null);
  // Writing the address that is already shown does nothing.
  go("/console/events/e/programs?program=p-1"); calls.length = 0; sandbox.writeProgramParam("p-1", "push"); assert.equal(calls.length, 0);
});

test("AA7: the preview and the 지금 화면 label belong to the selected row, with a chip that tells selected from on air", () => {
  const workspace = read("ProgramsWorkspace.tsx");
  assert.match(workspace, /const selectedShownOnScreen = selectedModule \? \["poll", "quiz", "qa", "draw", "photo"\]\.includes\(selectedModule\.type\) : selectedDraw !== null;/u,
    "survey and board never get a preview; every draw-type row does");
  assert.match(workspace, /id="program-screen-status" role="status" tabIndex=\{-1\} className=\{styles\.screenLabel\}/u, "the status element the screen commands focus is the label line");
  assert.match(workspace, /const airKind = screenAirKind\(state\.screen, selectedModule/u, "the chip never goes through moduleScreenAction (permission and picker choices)");
  assert.doesNotMatch(workspace, /selectedOnAir|moduleScreenAction\(module\)\?\.onAir/u, "neither the chip nor the list's 화면 표시 중 goes through the permission-gated action");
  assert.match(workspace, /onAir: screenAirKind\(state\.screen, \{ kind: "module"/u, "the list row reads the same function");
  assert.match(workspace, /const shown = \(element: HTMLElement \| null\) => element !== null && element\.getClientRects\(\)\.length > 0;/u, "focus never lands on a hidden status line");
  assert.match(workspace, /if \(place >= moduleLimit\) setModuleLimit\(Number\.MAX_SAFE_INTEGER\);/u, "the list opens up only for a program beyond the first page");
  assert.match(workspace, /이 프로그램" : airKind === "idle" \? "기본 안내" : airKind === "notice" \? "공지" : "다른 프로그램"/u);
  assert.match(workspace, /dot=\{!state\.screen\.hidden && \(airKind === "this" \|\| airKind === "other"\)\}/u, "a hidden screen has no live dot");
  assert.match(workspace, /state\.screen\.hidden \? <StatusPill tone="wait" size="sm">화면 가림<\/StatusPill> : null/u);
  assert.match(workspace, /<span>지금 화면 · \{screenNowLabel\(state\.screen\)\}<\/span>/u);
  assert.match(workspace, /<DeviceFrame variant="screen" fixed maxDisplayWidth=\{960\}/u);
  assert.doesNotMatch(workspace, /선택한 것과 송출 중인 것은 다릅니다|띄우지 않습니다/u, "no explanatory sentences about selected vs on air");
  assert.match(workspace, /previewSlot=\{selectedId === module\.id \? screenPreviewSlot : null\}/u);
  assert.match(workspace, /screenControls=\{selectedId === module\.id \? screenExtraControls : null\}/u);
  assert.match(workspace, /previewSlot=\{selectedId === event\.key \? screenPreviewSlot : null\}/u);
  assert.match(workspace, /screenControls=\{selectedId === event\.key \? screenExtraControls : null\}/u);
});

test("AA7: the extra screen controls keep their commands and join the one action line after the primary button", () => {
  const workspace = read("ProgramsWorkspace.tsx");
  const row = read("DrawEventRow.tsx");
  assert.match(workspace, /setScreenPending\(\{ target: null, hidden: !state\.screen\.hidden, seen: state\.screen \}\)\}>\{state\.screen\.hidden \? "다시 보이기" : "화면 가리기"\}/u);
  assert.match(workspace, /state\.canDisplay && !screenIdle \? <ProductButton[\s\S]{0,160}setScreenPending\(\{ target: null, seen: state\.screen \}\)\}>기본 안내로 전환/u);
  assert.match(workspace, /\{props\.previewSlot\}\s*\{rowAction \|\| props\.screenAction \|\| props\.screenControls \? \(\s*<div className=\{styles\.rowActions\}>/u, "the preview sits right above the action line");
  assert.match(workspace, /\{props\.screenControls\}\s*<\/div>/u);
  assert.match(row, /\{previewSlot\}\s*<div className=\{styles\.rowActions\}>[\s\S]{0,400}\{screenControls\}\s*<\/div>/u, "draw rows use the same order");
});

test("AA7: screen-off and the edit lock are a chip and short helper text, not boxed sentences", () => {
  const workspace = read("ProgramsWorkspace.tsx");
  const css = read("programs.module.css");
  assert.match(workspace, /<StatusPill tone="wait" size="sm">대형 화면 꺼짐<\/StatusPill>\s*<ProductLink variant="ghost" href=\{settingsHref\}>행사 설정에서 켜기/u);
  assert.doesNotMatch(workspace, /styles\.lockNote/u);
  assert.match(workspace, /접수된 질문이 있어 설정을 바꿀 수 없습니다\. 질문과 답변은 아래에서 관리하세요\./u);
  assert.match(workspace, /추첨 기록이 있어 설정을 바꿀 수 없습니다\. 새 콘텐츠로 만드세요\./u);
  assert.match(css, /\.screenFit \{ width: min\(100%, 960px, max\(480px, calc\(\(100dvh - 480px\) \* 1\.611\)\)\); margin-inline: auto; \}/u, "the preview is centered and shrinks with the window height, 960px at most");
  assert.match(css, /\.studioGrid \{ display: grid; grid-template-columns: minmax\(240px, \.9fr\) minmax\(0, 2\.3fr\)/u, "two columns: list and board");
  assert.match(css, /\.studioSelected \.rowActions > button:only-child:not\(\[data-product-variant="destructive"\]\) \{ flex: 1; \}/u, "a lone 종료 is not stretched into a full-width bar");
  assert.doesNotMatch(css, /#[0-9A-Fa-f]{3,8}\b/u);
});

test("AA8: a phone opens one program on its own view; confirmations, filters and history behave", () => {
  const workspace = read("ProgramsWorkspace.tsx");
  const css = read("programs.module.css");
  assert.match(workspace, /const PROGRAM_PARAM = "program";/u);
  assert.match(workspace, /writeProgramParam\(id, phone && fromRow && programParam !== id \? "push" : "replace"\);/u, "only the operator's tap on a row pushes a history entry");
  assert.match(workspace, /const detailOpen = phone && programParam !== null && selectedId === programParam;/u);
  assert.match(workspace, /const pinnedId = phone && programParam !== null \? programParam : null;[\s\S]{0,200}if \(module\.id === pinnedId\) return true;/u, "a filter never throws the open program back to the list");
  assert.match(workspace, /if \(event\.key === pinnedId\) return true;/u);
  assert.match(workspace, /id="moderation-status" tabIndex=\{-1\} role="status" hidden=\{detailOpen\}/u);
  // Back drops unsent confirmations and waits for a running write.
  assert.match(workspace, /function backToProgramList\(\) \{\s*if \(busy !== null\) return;\s*cancelUnconfirmedChoices\(\);/u);
  assert.match(workspace, /function cancelUnconfirmedChoices\(\) \{\s*setStatusPending\(null\); setScreenPending\(null\); setRevealPendingId\(null\); setDrawPending\(null\); setPublishPending\(null\);\s*setPhotoPending\(null\); setPostPending\(null\);/u);
  assert.match(workspace, /window\.history\.state\?\.programPush === true\) \{ window\.history\.back\(\); return; \}/u);
  assert.match(workspace, /const onPop = \(\) => \{[\s\S]{0,200}if \(id !== programParamRef\.current\) \{\s*setStatusPending\(null\);/u, "the system back button drops them too");
  // Focus and scroll move only for the operator's own tap or back.
  assert.match(workspace, /if \(was && !detailActive && backFromDetailRef\.current\)/u);
  assert.doesNotMatch(workspace, /\[aria-label="프로그램 선택"\] button\[aria-pressed="true"\]/u, "the filter tabs are pressed buttons too: a row is found by its own marker");
  assert.match(workspace, /<button type="button" data-program-row="" aria-pressed=\{selectedId === item\.key\}/u);
  assert.match(workspace, /if \(!was && detailActive && openedFromRowRef\.current\)/u);
  assert.match(workspace, /setSelectedProgram\(fromAddress\); setProgramParam\(fromAddress\); return;/u, "an address selects that program");
  assert.match(workspace, /handoff\.kind === "module"[\s\S]{0,700}chooseProgram\(handoff\.id\);/u, "?module= still opens that program");
  assert.match(workspace, /\["review", "module", "status", "from"\]\.forEach\(key => url\.searchParams\.delete\(key\)\)/u, "?review= ?module= ?status= ?from= are still consumed and cleared");
  assert.doesNotMatch(workspace, /revealSelectedOnPhone|pushedRef/u);
  assert.match(css, /\.studioGrid\[data-view="detail"\] \.studioSelected \{ padding: 0; border: 0; \}/u);
  assert.match(css, /\.studioSelected > h2 \{ position: absolute;/u);
  assert.match(css, /\.screenStage \{ display: grid; grid-template-columns: minmax\(0, 1fr\);/u, "a long label can never widen the page");
});

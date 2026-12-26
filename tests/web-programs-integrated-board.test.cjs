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

test("AA9: the 현재 송출 line reads the stored output; hidden, idle and an output the screen cannot draw each say so", () => {
  const d = loadDisplay();
  const modules = [
    row("p", "poll", { title: "가장 기대되는 세션은?" }),
    row("q", "quiz", { title: "오프닝 OX 퀴즈" }),
    row("qc", "quiz", { title: "마감 퀴즈", status: "CLOSED" }),
    row("qd", "quiz", { title: "초안 퀴즈", published: false, status: "DRAFT" }),
    row("qa", "qa", { title: "세션 질문" }),
    row("d", "draw", { title: "럭키", status: "CLOSED", drawHistory: [{ id: "r2", published: true, programName: "B", at: "2026-12-01T02:00:00Z" }, { id: "r1", published: true, programName: "A", at: "2026-12-01T01:00:00Z" }] }),
  ];
  const line = (display, workspace = {}, features) => plain(d.screenLine(screenOf(d, { display, modules, ...workspace }, features)));
  assert.deepEqual(line({ type: "poll", moduleId: "p" }), { kind: "on", tag: "현재 송출", name: "투표 · 가장 기대되는 세션은?", was: "지금 대형 화면: 투표 · 가장 기대되는 세션은?" });
  assert.deepEqual(line({ type: "idle" }), { kind: "idle", tag: "현재 송출", name: "기본 안내", was: "지금 대형 화면: 기본 안내" });
  assert.equal(line({ type: "quiz", moduleId: "q" }).kind, "on", "a running quiz");
  assert.deepEqual(line({ type: "quiz", moduleId: "qc" }), { kind: "on", tag: "현재 송출", name: "퀴즈 · 마감 퀴즈 · 응답 마감", was: "지금 대형 화면: 퀴즈 · 마감 퀴즈 · 응답 마감" }, "a closed quiz keeps showing its public count");
  assert.equal(line({ type: "draw", moduleId: "d", drawId: "r1" }).kind, "on", "an older published result is still what the screen draws");
  assert.equal(line({ type: "draw", moduleId: "d" }).kind, "on", "a stored draw without a result id follows the newest");
  // A masked screen does not claim to be on air; it names the set output behind the mask (idle included).
  assert.deepEqual(line({ type: "quiz", moduleId: "q", hidden: true }), { kind: "hidden", tag: "화면 가림", name: "설정된 화면 · 퀴즈 문제 · 오프닝 OX 퀴즈 (참여 중)", was: "지금 대형 화면: 화면 가림 · 설정된 화면 · 퀴즈 문제 · 오프닝 OX 퀴즈 (참여 중)" });
  assert.deepEqual(line({ type: "idle", hidden: true }), { kind: "hidden", tag: "화면 가림", name: "설정된 화면 · 기본 안내", was: "지금 대형 화면: 화면 가림 · 설정된 화면 · 기본 안내" });
  // With the screen feature off nothing is on air, whatever is stored.
  assert.deepEqual(line({ type: "poll", moduleId: "p" }, {}, ["poll"]), { kind: "off", tag: "대형 화면 꺼짐", name: "투표 · 가장 기대되는 세션은?", was: "대형 화면 꺼짐: 투표 · 가장 기대되는 세션은?" });
  // Outputs the audience screen cannot draw read 송출 설정, never 현재 송출 (nothing is guessed as the selected program).
  const unverified = (display, workspace, features) => { const result = line(display, workspace, features); assert.equal(result.kind, "unverified"); assert.equal(result.tag, "송출 설정"); assert.equal(result.was, `송출 설정: ${result.name}`, "a confirmation does not call it the current screen"); return result.name; };
  assert.equal(unverified({ type: "poll", moduleId: "gone" }), "출력 확인 필요", "an unknown output");
  assert.match(unverified({ type: "poll", moduleId: "p" }, {}, ["screen"]), /기능 꺼짐$/u, "its feature is switched off");
  assert.equal(unverified({ type: "qa", moduleId: "qa" }), "Q&A · 세션 질문", "a Q&A without an approved question");
  assert.equal(line({ type: "qa", moduleId: "qa" }, { questions: [{ id: "x", moduleId: "qa", approved: true }] }).kind, "on", "with one approved question it is drawn");
  assert.equal(unverified({ type: "photo" }), "사진", "no approved photo yet");
  assert.equal(line({ type: "photo" }, { photos: [{ id: "f", status: "APPROVED" }] }).kind, "on");
  unverified({ type: "quiz", moduleId: "qd" });
  unverified({ type: "draw", moduleId: "d", drawId: "r9" });
  assert.equal(unverified({ type: "draw", moduleId: "d" }, {}, ["poll", "quiz", "qa", "photo", "screen"]).includes("출력"), true, "the draw feature is off");
  assert.equal(unverified({ type: "notice", noticeId: "n9" }), "출력 확인 필요", "a notice that is not published");
  assert.equal(line({ type: "notice", noticeId: "n1" }, { notices: [{ id: "n1", title: "입장 안내", published: true }] }).kind, "on");
});

test("AA9: the named primary button says which program it puts up, with the right particle for any last letter", () => {
  const d = loadDisplay();
  assert.equal(d.screenActionLabel("오프닝 OX 퀴즈", true), "‘오프닝 OX 퀴즈’ 화면으로 교체");
  assert.equal(d.screenActionLabel("가장 기대되는 세션은?", true), "‘가장 기대되는 세션은?’ 화면으로 교체");
  assert.equal(d.screenActionLabel("현장 경품 추첨", false), "‘현장 경품 추첨’ 화면 띄우기");
  // Titles ending in a consonant (ㄹ, ㄱ, ㅁ) and a vowel read the same way: the noun after the quote carries the particle.
  for (const title of ["럭키 드로우", "행사 퀴즈", "경품 럭키드로우 결과", "Q&A", "세션 1 · 질문 답변"]) {
    const label = d.screenActionLabel(title, true);
    assert.ok(label.startsWith(`‘${title}’ 화면으로`) && !/[로으]교체$/u.test(label), label);
  }
});

test("AA9: the board keeps the preview under a status line with 대형 화면 열기 at its end, the actions under the preview and the utilities as their own group", () => {
  const workspace = read("ProgramsWorkspace.tsx");
  assert.match(workspace, /const selectedShownOnScreen = selectedModule \? \["poll", "quiz", "qa", "draw", "photo"\]\.includes\(selectedModule\.type\) : selectedDraw !== null;/u,
    "survey and board never get a preview; every draw-type row does");
  assert.match(workspace, /<p id="program-screen-status" role="status" tabIndex=\{-1\} className=\{styles\.screenLabel\} data-screen-line=\{line\.kind\}>\s*<span className=\{styles\.screenTag\} data-tone=\{line\.kind === "on" && !otherOnAir \? "live" : "quiet"\}>\{otherOnAir \? "다른 화면 송출 중" : line\.tag\}<\/span>\s*<span aria-hidden="true">·<\/span>\s*<strong>\{line\.name\}<\/strong>\s*<\/p>\s*<\/div>/u,
    "the status element the screen commands focus is the label line; the open link sits at its end, once");
  // 2026-12-22 owner (2차): 「대형 화면 열기」 is gone — 라이브 이벤트 현황's 「화면 연결」 box opens the screen.
  assert.equal((workspace.match(/대형 화면 열기<\/ProductLink>/gu) || []).length, 0, "no open link on the setting page");
  assert.doesNotMatch(workspace, /지금 화면 ·|"이 프로그램" : airKind/u, "no second chip beside the line");
  // 2026-12-18 (owner: 퀴즈 화면에 추첨 룰렛이 보인다): a different program on air is named and its big preview is not drawn.
  assert.match(workspace, /const otherOnAir = line\.kind === "on" && selectedAirKind === "other";/u);
  assert.match(workspace, /\{screenHref && !otherOnAir \? <div className=\{styles\.screenFit\}>/u, "another program's preview is not drawn under this one");
  assert.match(workspace, /지금 대형 화면에는 다른 프로그램\(\{line\.name\}\)이 나가고 있습니다/u);
  // 2026-12-21 owner: 라이브 이벤트 화면을 codex 시안대로 - the row items are ProgramRowItem objects (module rows, then draw rows), same air check.
  assert.match(workspace, /onAir: screenAirKind\(state\.screen, \{ kind: "module"[^\n]*=== "this" && line\.kind === "on",[\s\S]{0,600}onAir: screenAirKind\(state\.screen, event\.kind === "stage"[^\n]*=== "this" && line\.kind === "on",/u, "the list row reads the permission-free air check, and only while the line says 현재 송출 (not masked, off or unverifiable)");
  assert.doesNotMatch(workspace, /selectedOnAir|moduleScreenAction\(module\)\?\.onAir/u, "the list's 화면 표시 중 does not go through the permission-gated action");
  assert.match(workspace, /const shown = \(element: HTMLElement \| null\) => element !== null && element\.getClientRects\(\)\.length > 0;/u, "focus never lands on a hidden status line");
  assert.match(workspace, /if \(place >= moduleLimit\) setModuleLimit\(Number\.MAX_SAFE_INTEGER\);/u, "the list opens up only for a program beyond the first page");
  assert.match(workspace, /<DeviceFrame variant="screen" fixed maxDisplayWidth=\{960\}/u);
  assert.doesNotMatch(workspace, /선택한 것과 송출 중인 것은 다릅니다|띄우지 않습니다/u, "no explanatory sentences about selected vs on air");
  assert.match(workspace, /previewSlot=\{selectedId === module\.id && module\.type !== "quiz" && selectedAirKind === "this" \? screenPreviewSlot : null\}/u);
  assert.match(workspace, /screenControls=\{selectedId === module\.id && module\.type !== "quiz" \? screenExtraControls : null\}/u);
  assert.match(workspace, /previewSlot=\{selectedId === event\.key \? screenPreviewSlot : null\}/u);
  assert.match(workspace, /screenControls=\{selectedId === event\.key \? screenExtraControls : null\}/u);
});

test("AA9: the utility group keeps its commands, appears only for an account that can write display.set, and sits after the action line and its confirmation", () => {
  const workspace = read("ProgramsWorkspace.tsx");
  const row = read("DrawEventRow.tsx");
  assert.match(workspace, /const screenExtraControls = selectedShownOnScreen && state\.screen\.screenOn && state\.canDisplay \? \(\s*<div role="group" aria-labelledby="program-screen-controls" className=\{styles\.screenUtilities\}>\s*<span id="program-screen-controls" className=\{styles\.screenUtilityLabel\}>대형 화면 조작<\/span>/u,
    "no empty labelled group for a read-only account or a screen that is off");
  assert.match(workspace, /askScreen\(\{ target: null, hidden: !screenHiddenNow, seen: state\.screen \}\)\}>\{screenHiddenNow \? "다시 보이기" : "화면 가리기"\}/u);
  assert.match(workspace, /\{!screenIdle \? <ProductButton[\s\S]{0,160}askScreen\(\{ target: null, seen: state\.screen \}\)\}>기본 안내로 전환/u);
  assert.doesNotMatch(workspace.slice(workspace.indexOf("const screenExtraControls"), workspace.indexOf("return (\n    <ConsolePage")), /variant="(primary|secondary|destructive)"/u, "utilities are ghost");
  // 2026-12-21 owner: 라이브 이벤트 화면을 codex 시안대로 - the preview heads the left column, the action line heads the right column (aside) of the opened program.
  assert.match(workspace, /<div className=\{styles\.opMain\}>\s*\{stageInMain \? stageBlock : null\}[\s\S]{0,40000}<aside className=\{styles\.opSide\}[\s\S]{0,6000}\{props\.screenAction && module\.type !== "quiz" \? \(\s*<div className=\{styles\.rowActions\}>/u, "the preview sits in the main column, the action line in the side column");
  assert.match(workspace, /<ScreenAction action=\{props\.screenAction\} primary=\{!props\.screenAction\.onAir\}[\s\S]{0,700}<\/div>\s*\) : null\}[\s\S]{0,900}\{props\.screenControls \? <details className=\{styles\.moreMenu\} open>\s*<summary>대형 화면<\/summary>\s*\{props\.screenControls\}/u, "the named screen button, then the screen utilities, open from the start (owner 2026-12-22: no hidden buttons); the program's own start/end and its confirmation moved up under the detail head");
  assert.match(workspace, /\{ label: "프로그램 종료", to: "CLOSED" as const \}/u);
  assert.match(workspace, /data-detail-status=\{rowAction\.to\}/u, "ending is the head's bordered action (시안 14: 투표 마감)");
  assert.match(row, /\{screenButton && !button\.primary \? screenButton : null\}\s*<ProductLink variant=\{button\.primary \? "primary" : "secondary"\}[^>]*>\{button\.label\}<\/ProductLink>\s*\{screenButton && button\.primary \? screenButton : null\}\s*(?:\{event\.key\.startsWith\("stage:"\) \? <ProductLink variant="ghost"[^>]*>화면 꾸미기<\/ProductLink> : null\}\s*)?(?:\{onRemove \? <ProductButton type="button" variant="ghost"[^>]*>삭제<\/ProductButton> : null\}\s*)?<\/div>\s*\{screenControls\}/u, "draw rows use the same order, and only one orange per row (화면 꾸미기 and 삭제 stay ghost)");
  assert.match(row, /<ScreenAction action=\{screenAction\} primary=\{!button\.primary\} \/>/u);
});

test("AA9: a screen change confirmation names what goes up and what the screen was set to, from the same line the board shows", () => {
  const workspace = read("ProgramsWorkspace.tsx");
  assert.match(workspace, /const seenLine = screenPending \? screenLine\(screenPending\.seen\) : null;/u, "the before phrase is the reviewed read's line, not the live one");
  assert.match(workspace, /`\$\{screenPending\.target \? `‘\$\{screenPending\.target\.title\}’ 화면으로 바꿀까요\?` : "기본 안내로 전환할까요\?"\} \$\{seenLine\.was\}\. 진행 중인 프로그램은 종료되지 않습니다\.\$\{screenPending\.seen\.hidden \? " 화면 가림은 유지됩니다\." : ""\}\$\{followScreenSuffix\(followScreens\)\}`/u);
  assert.match(workspace, /<ConsoleConfirm dialogTitle="대형 화면 확인" summary=\{screenConfirmSummary\} confirmLabel="확인"/u);
  assert.doesNotMatch(workspace, /screenNowLabel\(screenPending/u, "no second label next to the line");
  assert.match(workspace, /if \(sameScreenOutput\(pending\.seen, state\.screen\)\) void changeScreen\(pending\.target, \{ seen: pending\.seen, hidden: pending\.hidden, focusStatus: true \}\);/u, "the confirmed request still carries the reviewed output and the focus return");
});

test("AA7: screen-off and the edit lock are a chip and short helper text, not boxed sentences", () => {
  const workspace = read("ProgramsWorkspace.tsx");
  const css = read("programs.module.css");
  assert.match(workspace, /<StatusPill tone="wait" size="sm">대형 화면 꺼짐<\/StatusPill>\s*<ProductLink variant="ghost" href=\{settingsHref\}>행사 설정에서 켜기/u);
  assert.doesNotMatch(workspace, /styles\.lockNote/u);
  assert.match(workspace, /접수된 질문이 있어 설정을 바꿀 수 없습니다\. 질문과 답변은 아래에서 관리하세요\./u);
  assert.match(workspace, /럭키드로우 기록이 있어 설정을 바꿀 수 없습니다\. 새 콘텐츠로 만드세요\./u);
  assert.match(css, /\.screenFit \{ width: min\(100%, 960px, max\(480px, calc\(\(100dvh - 500px\) \* 1\.611\)\)\); margin-inline: auto; \}/u, "the preview is centered and shrinks with the window height, 960px at most");
  assert.match(css, /\.studioGrid \{ display: grid; grid-template-columns: minmax\(240px, \.9fr\) minmax\(0, 2\.3fr\)/u, "two columns: list and board");
  assert.match(css, /\.studioSelected \.rowActions > button:only-child:not\(\[data-product-variant="destructive"\]\) \{ flex: 1; \}/u, "a lone 종료 is not stretched into a full-width bar");
  assert.doesNotMatch(css, /#[0-9A-Fa-f]{3,8}\b/u);
});

test("AA8: a phone opens one program on its own view; confirmations, filters and history behave", () => {
  const workspace = read("ProgramsWorkspace.tsx");
  const css = read("programs.module.css");
  assert.match(workspace, /const PROGRAM_PARAM = "program";/u);
  assert.match(workspace, /writeProgramParam\(id, listDetail && fromRow && programParam !== id \? "push" : "replace"\);/u, "only the operator's tap on a row pushes a history entry");
  assert.match(workspace, /const detailOpen = listDetail && programParam !== null && selectedId === programParam;/u);
  assert.match(workspace, /const pinnedId = listDetail && programParam !== null \? programParam : null;[\s\S]{0,200}if \(module\.id === pinnedId\) return true;/u, "a filter never throws the open program back to the list");
  assert.match(workspace, /if \(event\.key === pinnedId\) return true;/u);
  assert.match(workspace, /<span role="status" className=\{styles\.reviewStatus\}><button type="button" className=\{styles\.reviewChip\} id="moderation-status" data-review-chip/u, "the live region wraps the button, so the button keeps its own role and name");
  // Back drops unsent confirmations and waits for a running write.
  assert.match(workspace, /function backToProgramList\(\) \{\s*if \(busy !== null\) return;\s*cancelUnconfirmedChoices\(\);/u);
  assert.match(workspace, /function cancelUnconfirmedChoices\(\) \{\s*setStatusPending\(null\); setScreenPending\(null\); setRevealPendingId\(null\); setDrawPending\(null\); setPublishPending\(null\);\s*setPhotoPending\(null\); setPostPending\(null\);/u);
  assert.match(workspace, /window\.history\.state\?\.programPush === true\) \{ window\.history\.back\(\); return; \}/u);
  assert.match(workspace, /const onPop = \(\) => \{[\s\S]{0,200}if \(id !== programParamRef\.current\) \{\s*setStatusPending\(null\);/u, "the system back button drops them too");
  // Focus and scroll move only for the operator's own tap or back.
  assert.match(workspace, /if \(was && !detailActive && backFromDetailRef\.current\)/u);
  assert.doesNotMatch(workspace, /\[aria-label="프로그램 선택"\] button\[aria-pressed="true"\]/u, "the filter tabs are pressed buttons too: a row is found by its own marker");
  // 2026-12-21 owner: 라이브 이벤트 화면을 codex 시안대로 - the row button moved to ProgramListRow.
  assert.match(read("ProgramListRow.tsx"), /<button type="button" className=\{styles\.programRow\} data-program-row="" aria-pressed=\{selected\}/u);
  assert.match(workspace, /if \(!was && detailActive && openedFromRowRef\.current\)/u);
  assert.match(workspace, /setSelectedProgram\(fromAddress\); setProgramParam\(fromAddress\); return;/u, "an address selects that program");
  assert.match(workspace, /handoff\.kind === "module"[\s\S]{0,700}chooseProgram\(handoff\.id\);/u, "?module= still opens that program");
  assert.match(workspace, /\["review", "module", "status", "from"\]\.forEach\(key => url\.searchParams\.delete\(key\)\)/u, "?review= ?module= ?status= ?from= are still consumed and cleared");
  assert.doesNotMatch(workspace, /revealSelectedOnPhone|pushedRef/u);
  assert.match(css, /\.studioGrid\[data-view="detail"\] \.studioSelected \{ padding: 0; border: 0; \}/u);
  assert.match(css, /\.studioSelected > h2 \{ position: absolute;/u);
  assert.match(css, /\.screenStage \{ display: grid; grid-template-columns: minmax\(0, 1fr\);/u, "a long label can never widen the page");
});

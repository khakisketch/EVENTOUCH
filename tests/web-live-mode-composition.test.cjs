"use strict";

// 현장 모드 (the day-of control room), owner decision 2026-11-20, proposal C
// (design-review/onsite-ux-proposal.html). Source contracts only: rendering rides
// the real browser check (scripts/web-live-mode-audit.cjs). The screen is a view
// and control surface over EXISTING commands; it adds no server command.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const WEB = path.join(__dirname, "..", "apps", "web");
const DIR = path.join(WEB, "app", "console", "events", "[id]", "live");
const read = (name) => fs.readFileSync(path.join(DIR, name), "utf8");
const ts = require(require.resolve("typescript", { paths: [WEB] }));

function load(name) {
  const code = ts.transpileModule(read(name), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const exports = {};
  vm.runInNewContext(code, { exports, Intl, Date, Number, String, Array, Math, RegExp }, { filename: name });
  return exports;
}

test("the live room has three panes, a top bar and keeps its stack order", () => {
  const workspace = read("LiveWorkspace.tsx");
  const panes = read("LivePanes.tsx");
  const css = read("live.module.css");
  const page = read("page.tsx");

  assert.match(page, /<LiveWorkspace eventId=\{id\} \/>/u);
  assert.match(workspace, /pageId="live"/u, "ConsolePage keeps data-console-page=\"live\"");
  for (const pane of ["cues", "stage", "side"]) assert.match(panes, new RegExp(`data-live-pane="${pane}"`, "u"));
  // Top bar (reopened 2026-12-01): event name, clock, venue-display pill, way back. Entry figures
  // and the freshness line moved to the folded 입장 section and the screen block.
  assert.match(workspace, /eventName/u);
  const header = workspace.slice(workspace.indexOf("<header className={styles.top}>"), workspace.indexOf("</header>"));
  assert.doesNotMatch(header, /누적 입장|마지막 갱신|명단 보기/u, "the dark header stays minimal");
  assert.match(workspace, /entry=\{entry\}/u);
  assert.match(workspace, /fresh=\{fresh\}/u);
  for (const fold of ["events", "programs", "more"]) assert.match(panes, new RegExp(`data-live-fold="${fold}"`, "u"), `${fold} is behind a disclosure`);
  assert.match(panes, /<summary className=\{styles\.foldSummary\} onClick=\{\(event\) => \{ if \(programConfirm\) event\.preventDefault\(\); \}\}>/u, "an open draw confirmation is never folded away");
  assert.match(workspace, /입장 <b>/u);
  assert.match(workspace, /행사장 화면 송출 중/u);
  assert.match(workspace, />관리 화면으로</u);
  // Source order is cues, stage, side; narrower rooms show the cues last through CSS order only
  // (the DOM and the wide layout are unchanged), and fold them so the workbench comes first.
  const order = ["<LiveCuesPane", "<LiveStagePane", "<LiveSidePane"].map((tag) => workspace.indexOf(tag));
  assert.ok(order[0] > 0 && order[0] < order[1] && order[1] < order[2], "cues, stage, side in DOM order");
  // Reopened 2026-12-01 (workbench first): below 1080px of room width the stage and the venue screen
  // sit side by side (a 1024 window with the console menu open) and the order folds under them.
  assert.match(css, /@container \(min-width: 640px\)\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1\.5fr\) minmax\(0, 1fr\)/su, "stage beside the venue screen from 640px of room width");
  assert.match(css, /@container \(min-width: 1080px\)\s*\{[^}]*grid-template-columns:\s*280px minmax\(0, 1fr\) 320px/su, "three panes from 1080px of room width");
  assert.match(css, /\.paneCues \{ order: 3; \}/u, "narrower rooms put the order after the workbench, without moving the DOM");
  assert.match(css, /\.paneCues \{ grid-column: auto; order: 0; \}/u, "wide rooms keep the order on the left");
  // Short laptop windows (1024x660): one step smaller preview keeps the output apply button clear of the fold.
  assert.match(css, /@media \(min-width: 641px\) and \(max-height: 760px\)\s*\{[^}]*\.tvGlass \{ width: min\(100%, 220px\)/u);
  assert.match(css, /\.confirmOption \{[^}]*color: var\(--room-ink\)/u, "the screen choice reads on the dark confirm panel");
  assert.match(panes, /<details className=\{styles\.cuesFold\} open=\{open\}/u, "the schedule folds on narrow rooms");
  assert.match(panes, /LIVE_THREE_PANES = 1080/u, "the fold follows the room width used by the layout");
  // The left pane names today's order with done/current/next; the center shows the venue screen in a TV frame.
  assert.match(panes, /aria-current=\{cue\.status === "current" \? "step" : undefined\}/u);
  assert.match(panes, /<DeviceFrame variant="screen"/u);
  assert.match(panes, /\/screen\/\$\{encodeURIComponent\(model\.eventSlug\)\}/u);
  assert.match(panes, /data-live-tv/u);
  // Reopened 2026-11-30 (1월 무대 진행): the venue screen block is small at the top of the
  // right pane, so the output choice stays in view beside the stage controls without scrolling.
  const stage = panes.slice(panes.indexOf("export function LiveStagePane"), panes.indexOf("export function LiveScreenBlock"));
  assert.doesNotMatch(stage, /data-live-tv|live-display-pick/u, "the stage pane no longer carries the screen preview");
  const side = panes.slice(panes.indexOf("export function LiveSidePane"));
  assert.ok(side.indexOf("{screen}") > 0 && side.indexOf("{screen}") < side.indexOf("다음에 할 일"), "screen block comes first in the right pane");
  assert.match(workspace, /screen=\{\(\s*<LiveScreenBlock/u);
  assert.match(panes, /송출 창 열기<ExternalLinkIcon \/>/u);
  // Right pane: response count, next, reviews, rewards waiting.
  for (const heading of ["실시간 응답", "다음에 할 일", "검토 대기", "경품 지급 대기"]) assert.match(panes, new RegExp(heading, "u"));
});

test("every write is an existing command with its existing confirmation and recovery", () => {
  const hook = read("useLiveCommand.ts");
  const workspace = read("LiveWorkspace.tsx");
  const panes = read("LivePanes.tsx");

  // 2026-12-21: 칸 공개(draw.reveal.next/all)가 같은 확인 경로(confirmsDrawOperation)로 더해졌다.
  // 2026-12-17 (RT-06): the stage spin of the draws screen (draw.spin.start/cancel) is the only addition, with its draws-screen confirmation.
  assert.match(hook, /LIVE_COMMANDS = \["display\.set", "module\.status", "module\.reveal", "draw\.run", "draw\.publish", "draw\.program\.run", "draw\.spin\.start", "draw\.spin\.cancel", "draw\.reveal\.next", "draw\.reveal\.all", "reward\.fulfill"\]/u, "no new command names");
  assert.match(hook, /case "draw\.reveal\.all": return confirmsDrawOperation\(attempt\.command, attempt\.payload, data\)/u);
  assert.match(hook, /`\/api\/events\/\$\{encodeURIComponent\(attempt\.eventId\)\}\/commands`/u);
  assert.match(hook, /command-receipts\//u, "server check without resending");
  for (const confirm of ["confirmsOperationsCommand", "confirmsProgramOperation", "confirmsDrawRun"]) assert.match(hook, new RegExp(confirm, "u"));
  assert.match(hook, /issued\.current\.get\(fingerprint\)/u, "the same request keeps its command id");
  assert.match(hook, /manageOperatorReceipt/u);
  assert.match(hook, /await waitForOperatorReceiptIdle\(commandId\)/u, "a confirmed result releases its pointer only after the response observer is idle");
  assert.match(workspace, /서버 처리 확인/u);
  assert.match(workspace, /같은 요청 다시 시도/u);
  assert.match(workspace, /확인 전 그만두기/u);
  // The operator confirms the irreversible ones in place, as the source screens do.
  assert.match(panes, /<ConsoleConfirm/u);
  for (const copy of ["eulParticle\\(module\\?\\.title\\)\\} 열까요\\?", "eulParticle\\(module\\?\\.title\\)\\} 마감할까요\\?", "퀴즈 정답을 공개할까요\\?", "추첨을 \\$\\{next\\.count\\}명으로 실행할까요\\?", "의 결과를 참가자에게 공개할까요\\?"]) {
    assert.match(panes, new RegExp(copy, "u"));
  }
  assert.match(workspace, /payload: \{ id: target\.id, status: next\.to \}/u);
  assert.match(workspace, /expectedRevision: program\.revision/u);
  assert.match(workspace, /showOnScreen: true/u);
  assert.match(workspace, /payload: \{ id: target\.id, expectedDrawId: next\.drawId \}/u);
  assert.match(workspace, /command: "reward\.fulfill", payload: \{ id: rewardId \}/u);
  // Event controls: one primary at a time (열기 or 마감); the rest are supporting.
  // Reopened 2026-11-28: 마감 stays primary for 투표·Q&A·퀴즈; only the draw module hands the primary to 추첨 실행 / 결과 공개.
  assert.match(panes, /variant=\{type === "draw" \? "secondary" : "primary"\} size="lg" disabled=\{locked\} onClick=\{\(\) => props\.onConfirm\(\{ kind: "status", moduleId: selected\.id, to: "CLOSED" \}\)\}/u);
});

// Owner decision 2026-11-28 (review pass item 5): in the draw module the next thing to press is the orange one.
test("draw module: 추첨 실행 is primary until a result waits, then 결과 공개 takes over; order and confirmations stay", () => {
  const panes = read("LivePanes.tsx");
  assert.match(panes, /variant=\{selected\.pendingDrawId \? "secondary" : "primary"\} size="lg" disabled=\{locked \|\| selected\.status !== "OPEN"\}/u);
  assert.match(panes, /variant="primary" size="lg" disabled=\{locked\} onClick=\{\(\) => props\.onConfirm\(\{ kind: "draw-publish"/u);
  const order = ["to: \"CLOSED\"", "live-count-", "kind: \"draw-run\"", "kind: \"draw-publish\""].map((needle) => panes.indexOf(needle, panes.indexOf("data-live-event")));
  assert.deepEqual(order, order.slice().sort((a, b) => a - b), "DOM order 마감 → 인원 → 추첨 실행 → 결과 공개 is unchanged");
  assert.ok(order.every((at) => at > 0));
  assert.match(panes, /props\.onConfirm\(make\(count\)\)/u, "the confirmation still gates the run");
});

// Reopened 2026-11-29 (운영 흐름): 마감 직후 패널이 다음 진행 중 이벤트로 튀어
// 「결과 공개 · 정답」이 시야에서 사라지던 문제. 선택 상태만 고친다.
// Reopened 2026-12-01 (퀴즈 무대): while the quiz takes responses the one primary is
// 마감하고 정답 공개 (the existing atomic reveal); 응답만 마감 is the alternative.
test("closing a quiz keeps the panel in place; the primary is 정답 공개 and 응답만 마감 is the alternative", () => {
  const workspace = read("LiveWorkspace.tsx");
  const panes = read("LivePanes.tsx");
  assert.match(workspace, /if \(target\) setSelectedId\(target\.id\)/u, "the acted-on module is pinned before the status changes");
  assert.match(panes, /const quizReveal = type === "quiz" && Boolean\(selected\?\.published\) && !selected\?\.revealed && \(selected\?\.status === "OPEN" \|\| selected\?\.status === "CLOSED"\)/u);
  assert.match(panes, /<ProductButton type="button" variant="primary" size="lg" disabled=\{locked\} onClick=\{\(\) => props\.onConfirm\(revealConfirm\(selected, quizPin\(selected, model\.display, screenOn, props\.canDisplay\)\)\)\}>\s*\{selected\.status === "OPEN" \? "마감하고 정답 공개" : "결과 공개 · 정답"\}/u,
    "one primary: 마감하고 정답 공개 while open, 결과 공개 · 정답 once closed");
  assert.match(panes, /askStatus\(selected, selected\.status === "OPEN" \? "CLOSED" : "OPEN"\)\}>\s*\{selected\.status === "OPEN" \? "응답만 마감" : "다시 열기"\}/u, "응답만 마감 while open, 다시 열기 once closed and unrevealed");
  assert.match(panes, /selected\.status === "OPEN" && props\.canDisplay && screenOn && !selectedPicked \? \([\s\S]{0,260}variant="ghost"[\s\S]{0,160}문제를 화면에 표시/u, "putting the problem on the screen is an explicit, quiet button, never a side effect of selecting");
  // Selecting never writes: only the buttons above call a command.
  assert.doesNotMatch(panes, /onClick=\{\(\) => props\.onSelect\([^)]*\)\}[^>]*>[\s\S]{0,40}display\.set/u);
  assert.match(workspace, /문제를 행사장 화면에 표시했습니다\./u);
  assert.match(workspace, /payload: \{ type: module\.type, moduleId: module\.id \}/u, "the problem output is the existing display.set payload");
});

// 2026-11-29 (공개 순간 2-1): 정답 공개 확인창 하나로 전광판까지 같은 단계로.
// Reopened 2026-12-01: where the stored output already is this quiz there is nothing to choose, so no checkbox.
test("revealing a quiz says what the venue screen will do; a checkbox only where unchecking changes something", () => {
  const workspace = read("LiveWorkspace.tsx");
  const panes = read("LivePanes.tsx");
  assert.match(panes, /if \(mode === "same"\) return <p className=\{styles\.screenNote\}>이 퀴즈가 행사장 화면의 출력으로 저장돼 있어, 공개하면 화면이 정답 장면으로 바뀝니다\.<\/p>;/u);
  assert.match(panes, /if \(mode !== "replace" && mode !== "idle"\) return null;/u, "no screen control without the screen feature or the display permission");
  // 2026-12-01: 마감·미게시 퀴즈를 가리키는 출력은 화면에 나가지 않는다. 그때는 순환이라고 적는다.
  assert.match(panes, /\$\{quizRotates\(model\.display, model\.displayOptions\) \? "지금 도는 자동 순환 대신 나갑니다" : `지금 나가는 “\$\{currentDisplayLabel\(model\.display, model\.displayOptions\)\}”\$\{eulParticle\(currentDisplayLabel\(model\.display, model\.displayOptions\)\)\} 바꿉니다`\}/u, "a replacement names what it replaces, unless the pointer draws nothing");
  assert.match(panes, /showOnScreen: event\.target\.checked/u, "the checkbox edits the same pending confirmation");
  assert.match(panes, /showOnScreen: quizRevealShow\(pin, previous\), pin/u, "default on only where a replacement is offered; a re-confirmation keeps the operator's choice");
  assert.match(panes, /revealConfirm\(module, current, next\)/u, "the changed-state re-confirmation hands over the old choice");
  assert.match(workspace, /payload: \{ id: target\.id, \.\.\.\(next\.showOnScreen \? \{ showOnScreen: true \} : \{\}\) \}/u, "the same module.reveal payload");
  assert.match(workspace, /퀴즈 정답을 공개하고 행사장 화면에 표시했습니다\./u);
  assert.match(panes, /응답 접수도 함께 마감됩니다\./u, "revealing an open quiz says it also closes responses");
  assert.match(panes, /행사장 화면은 자동 순환으로 돌아가고, 정답은 아직 공개되지 않습니다\./u, "응답만 마감 says what the screen does");
});

test("quiz screen words keep the stored output apart from the scene the screen really draws", () => {
  const { quizRotates, quizScene, quizScreenMode, quizPin, quizPinsMatch, quizGuard, quizRevealShow, currentDisplayLabel, QUIZ_STALE_MS } = load("live-schedule.ts");
  const quiz = (id, status, revealed) => ({ id, title: `퀴즈 ${id}`, type: "quiz", published: true, revealed, status, draws: [] });
  const options = { notices: [], modules: [quiz("open", "OPEN", false), quiz("closed", "CLOSED", false), quiz("done", "CLOSED", true), { id: "p", title: "투표", type: "poll", published: true, revealed: false, status: "OPEN", draws: [] }], approvedPhotos: 0, approvedQuestions: 0 };
  const on = (id, type = "quiz") => ({ type, moduleId: id, noticeId: "", drawId: "" });
  const idle = { type: "idle", moduleId: "", noticeId: "", drawId: "" };
  assert.equal(quizScene({ id: "x", status: "OPEN", revealed: false }), "problem");
  assert.equal(quizScene({ id: "x", status: "CLOSED", revealed: false }), "closed", "a closed quiz holds its public count");
  assert.equal(quizScene({ id: "x", status: "CLOSED", revealed: true }), "answer");
  assert.equal(quizRotates(on("closed"), options), false, "the closed quiz remains on screen");
  assert.equal(quizRotates(on("open"), options), false);
  assert.equal(quizRotates(on("done"), options), false);
  assert.equal(quizRotates(on("p", "poll"), options), false);
  assert.equal(currentDisplayLabel(on("closed"), options), "퀴즈 · 퀴즈 closed · 응답 마감");
  assert.equal(currentDisplayLabel(on("open"), options), "퀴즈 문제 · 퀴즈 open (참여 중)");
  assert.equal(currentDisplayLabel(on("done"), options), "퀴즈 정답 · 퀴즈 done");
  const open = { id: "open", status: "OPEN", revealed: false };
  assert.equal(quizScreenMode(open, on("open"), true, true), "same");
  assert.equal(quizScreenMode(open, on("open"), true, false), "same", "the screen changes with the quiz whatever the operator may do");
  assert.equal(quizScreenMode(open, on("p", "poll"), true, true), "replace");
  assert.equal(quizScreenMode(open, idle, true, true), "idle");
  assert.equal(quizScreenMode(open, idle, true, false), "locked");
  assert.equal(quizScreenMode(open, on("open"), false, true), "off");
  // The guard: any change in what the words described blocks the send; a re-read decides what shows.
  const pinned = quizPin(open, on("open"), true, true);
  assert.equal(quizPinsMatch(pinned, quizPin(open, on("open"), true, true)), true);
  for (const changed of [quizPin({ ...open, status: "CLOSED" }, on("open"), true, true), quizPin({ ...open, revealed: true }, on("open"), true, true), quizPin(open, on("p", "poll"), true, true), quizPin(open, on("open"), false, true)]) {
    assert.equal(quizPinsMatch(pinned, changed), false);
    assert.equal(quizGuard(pinned, changed, "none"), "changed");
  }
  assert.equal(quizPinsMatch(quizPin(open, idle, true, true), quizPin(open, idle, true, false)), false, "losing the display permission changes what the words may offer");
  // A re-confirmation never turns a replacement on by itself.
  const swap = quizPin(open, on("p", "poll"), true, true);
  const swapOther = quizPin(open, on("closed"), true, true);
  assert.equal(quizRevealShow(swap), true, "first open: on where a replacement is offered");
  assert.equal(quizRevealShow(pinned), false, "this quiz is already the output: nothing to replace");
  assert.equal(quizRevealShow(swapOther, { pin: swap, showOnScreen: false }), false, "explicit OFF stays OFF after the output changed");
  assert.equal(quizRevealShow(swapOther, { pin: swap, showOnScreen: true }), true, "explicit ON stays ON while a replacement is still offered");
  assert.equal(quizRevealShow(quizPin(open, idle, true, true), { pin: swap, showOnScreen: false }), false, "replace to idle keeps OFF");
  assert.equal(quizRevealShow(swap, { pin: pinned, showOnScreen: false }), false, "a replacement that was not offered before starts OFF");
  assert.equal(quizRevealShow(swap, { pin: quizPin(open, idle, true, false), showOnScreen: true }), false, "not offered before (no display permission) starts OFF");
  assert.equal(quizGuard(pinned, pinned, "none"), "ok");
  assert.equal(quizGuard(pinned, pinned, "reading"), "reading");
  assert.equal(quizGuard(pinned, pinned, "failed"), "failed");
  assert.equal(quizGuard(pinned, pinned, "done"), "reread", "a stale-only re-read still asks for a fresh click");
  assert.ok(QUIZ_STALE_MS > 10000 + 8000, "longer than one poll plus one read timeout");
});

test("quiz confirmations never send from old data or a changed state, and never auto-send after a re-read", () => {
  const workspace = read("LiveWorkspace.tsx");
  const panes = read("LivePanes.tsx");
  assert.match(workspace, /\(next\.kind === "status" \|\| next\.kind === "reveal"\) && !can\.programs\) \{[^}]*changeConfirm\(null\);[^}]*cmd\.setFailure\([^)]*\);\s*return;/u, "a permission lost after the confirmation opened sends nothing");
  // Click time: changed state sends nothing (the panel shows why); old data asks for one read and sends nothing.
  assert.match(workspace, /if \(!current \|\| !quizPinsMatch\(next\.pin, current\)\) return;\s*if \(refreshError \|\| Date\.now\(\) - readAt\.getTime\(\) > QUIZ_STALE_MS\) \{ startRecheck\(\); return; \}/u);
  assert.match(workspace, /function startRecheck\(\) \{\s*setRecheck\(\{ seq: readDone \}\);\s*forceFullRef\.current = true;\s*setReloadTick/u);
  assert.doesNotMatch(workspace.slice(workspace.indexOf("function startRecheck"), workspace.indexOf("async function applyDisplay")), /cmd\.send/u, "re-reading never sends");
  assert.match(workspace, /const reread: QuizReread = !recheck \? "none" : readDone <= recheck\.seq \? "reading" : refreshError \? "failed" : "done"/u);
  assert.match(workspace, /setReadDone\(\(count\) => count \+ 1\)/u, "every finished read answers a pending re-read");
  assert.match(workspace, /function changeConfirm\(next: LiveConfirm \| null\) \{\s*setConfirm\(next\);\s*setRecheck\(null\);/u);
  // The panel: the guard notice, the re-confirm and retry buttons, and a closed-off state when the action no longer applies.
  for (const note of ["최신 내용을 확인하는 중입니다. 아직 보내지 않았습니다.", "최신 내용을 확인하지 못해 보내지 않았습니다. 다시 시도하세요.", "그 사이 상태가 바뀌어 보내지 않았습니다. 바뀐 내용으로 다시 확인하세요.", "최신 내용을 다시 읽었습니다. 바뀐 것은 없습니다. 내용을 확인하고 한 번 더 누르세요."]) {
    assert.ok(panes.includes(note), note);
  }
  assert.match(panes, /guard === "changed" \? "바뀐 내용으로 다시 확인" : guard === "failed" \? "다시 시도" : confirmLabel\(next\)/u);
  assert.match(panes, /busy=\{props\.busy \|\| guard === "reading"\}/u);
  assert.match(panes, /else if \(guard === "failed"\) props\.onRecheck\(\);\s*else props\.onRun\(next\);/u);
  assert.match(panes, /function quizActionValid/u);
  assert.match(panes, /그 사이 이 퀴즈의 상태가 바뀌어 이 작업은 보내지 않았습니다\./u);
  // This is a UI guard only: the hook, the command list and the receipt grammar are untouched.
  assert.doesNotMatch(read("useLiveCommand.ts"), /quizPin|recheck/u);
});

test("draw module: why 추첨 실행 will not run is one status line beside the buttons", () => {  const panes = read("LivePanes.tsx");
  assert.match(panes, /<p id="live-draw-hint" className=\{styles\.hintLine\} role="status">/u);
  assert.match(panes, /aria-describedby="live-draw-hint"/u, "the button and the input point at the line");
  const { drawCountIssue } = load("live-schedule.ts");
  assert.equal(drawCountIssue("1", 128), null);
  assert.equal(drawCountIssue("20", 128), null);
  assert.equal(drawCountIssue("", 128), "당첨 인원을 숫자로 입력하세요.");
  assert.match(drawCountIssue("0", 128), /1명 이상/u);
  assert.match(drawCountIssue("-3", 128), /1명 이상/u);
  assert.match(drawCountIssue("1.5", 128), /정수/u);
  assert.match(drawCountIssue("21", 128), /최대 20명/u);
  assert.match(drawCountIssue("5", 3), /받은 응답 3건보다 많이/u, "more winners than responses");
  assert.equal(drawCountIssue("5", 0), null, "no responses yet: the server decides, the line does not guess");
  // The send path, permission and receipt are untouched: still the same command with the same payload.
  const workspace = read("LiveWorkspace.tsx");
  assert.match(workspace, /command: "draw\.run", payload: \{ id: target\.id, count: next\.count \}/u);
  assert.match(workspace, /className=\{styles\.fail\} role="alert">\{cmd\.failure\}/u, "a failed run is announced");
  assert.match(workspace, /className=\{styles\.status\} aria-live="polite" aria-atomic="true"><p className=\{styles\.noticeLine\}>\{cmd\.notice\}/u, "a finished run is announced");
});

test("gates: stage, permission and feature decide what can be pressed", () => {
  const workspace = read("LiveWorkspace.tsx");
  const panes = read("LivePanes.tsx");
  assert.match(workspace, /model\.stage === "DRAFT" \|\| model\.stage === "READY"/u);
  assert.match(workspace, /행사를 진행 중 단계로 바꾸면 사용할 수 있습니다/u);
  // Reopened 2026-12-16 (AF6, owner 2026-12-14): the stage is changed in the overview's 「진행 단계」 card, not in 행사 설정.
  assert.match(workspace, /<ProductLink variant="primary" href=\{`\$\{base\}#event-stage`\}>행사 홈에서 단계 바꾸기<\/ProductLink>/u);
  assert.match(workspace, /const live = model\.stage === "LIVE"/u, "ended and archived are read-only");
  for (const [key, command] of [["display", "display.set"], ["programs", "module.status"], ["draws", "draw.program.run"], ["rewards", "reward.fulfill"]]) {
    assert.match(workspace, new RegExp(`${key}: live && .*canWriteEvent\\(capabilities, "${command.replace(".", "\\.")}"\\)`, "u"), `${key} gate mirrors ${command}`);
  }
  assert.match(workspace, /screenOn && canWriteEvent/u, "the display control needs the screen feature");
  // Read-only operators get no controls at all (not disabled ones).
  assert.match(panes, /\{props\.canDisplay \? \(/u);
  assert.match(panes, /\{writable \? \(/u);
  assert.match(panes, /\{canRewards \? \(/u);
  assert.match(workspace, /현장 진행 권한이 없어 조회만 할 수 있습니다/u);
});

test("refresh follows the console pattern and never wipes a good read", () => {
  const workspace = read("LiveWorkspace.tsx");
  assert.match(workspace, /subscribeConsoleFreshness/u);
  assert.match(workspace, /document\.visibilityState !== "visible"/u);
  assert.match(workspace, /visibilitychange/u);
  assert.match(workspace, /ifVersion=/u);
  assert.match(workspace, /POLL_VISIBLE_MS = 10000/u);
  assert.match(workspace, /마지막 갱신/u);
  assert.match(workspace, /data-live-refresh-error/u);
  assert.match(workspace, /setState\(\(current\) => current\.kind === "ready" \? current :/u, "a failed refresh keeps the previous data");
  assert.match(workspace, /aria-live="polite"/u);
  assert.match(workspace, /useConsoleDraftGuard/u);
});

test("dark stage uses tokens and local custom properties, 48px targets, reduced motion", () => {
  const css = read("live.module.css");
  assert.match(css, /--room-ground:\s*var\(--stage\)/u);
  assert.doesNotMatch(css, /#[0-9A-Fa-f]{3,8}\b/u, "no raw colors");
  assert.match(css, /min-block-size:\s*48px/u);
  assert.match(css, /prefers-reduced-motion: reduce/u);
  assert.match(css, /word-break:\s*keep-all/u);
  assert.doesNotMatch(read("LivePanes.tsx") + read("LiveWorkspace.tsx"), /<ProductButton[^>]*className="button button-/u, "buttons state their role with variant");
});

test("cue states follow the clock; a title ties a participation event to its cue", () => {
  const { liveCues, titlesMatch, displayChoices, currentDisplayLabel } = load("live-schedule.ts");
  const program = (id, title, start, end) => ({ id, title, date: "2027-01-16", start, end, place: "" });
  const programs = [program("a", "개회", "13:00", "13:20"), program("b", "오프닝 OX 퀴즈", "13:20", "13:35"), program("c", "세션 1", "13:35", "14:20"), program("d", "럭키 드로우", "16:40", "17:00")];
  const at = (hh, mm) => new Date(2027, 0, 16, hh, mm);
  const status = (now) => liveCues(programs, "2027-01-16", now).cues.map((cue) => cue.status).join(",");
  assert.equal(status(at(13, 24)), "done,current,next,upcoming");
  assert.equal(status(at(12, 0)), "next,upcoming,upcoming,upcoming");
  assert.equal(status(at(18, 0)), "done,done,done,done");
  // A past day is all done and a future day all upcoming (one is "next").
  const onDay = (date) => programs.map((item) => ({ ...item, date }));
  assert.equal(liveCues(onDay("2027-01-15"), "2027-01-15", at(13, 24)).cues.every((cue) => cue.status === "done"), true);
  assert.equal(liveCues(onDay("2027-01-17"), "2027-01-17", at(13, 24)).cues.map((cue) => cue.status).join(","), "next,upcoming,upcoming,upcoming");
  // No cue on the event date but some today: today's order is shown.
  assert.equal(liveCues(programs, "2026-12-01", at(13, 24)).date, "2027-01-16");
  // An open-ended cue runs until the next one starts.
  const open = [program("x", "A", "10:00", ""), program("y", "B", "11:00", "")];
  assert.equal(liveCues(open, "2027-01-16", at(10, 30)).cues.map((cue) => cue.status).join(","), "current,next");
  assert.equal(liveCues(open, "2027-01-16", at(11, 30)).cues.map((cue) => cue.status).join(","), "done,current");

  assert.equal(titlesMatch("오프닝 OX 퀴즈", "OX 퀴즈"), true);
  assert.equal(titlesMatch("세션 1 · Q&A", "세션 1 Q&A"), true);
  assert.equal(titlesMatch("개회", "럭키 드로우"), false);

  // The output picker mirrors the server contract: unpublished things are not offered;
  // a quiz offers its problem scene while open, its answer scene once revealed.
  const options = {
    notices: [{ id: "n1", title: "공지", published: true }, { id: "n2", title: "초안", published: false }],
    modules: [
      { id: "p1", title: "투표", type: "poll", published: true, revealed: false, draws: [] },
      { id: "q1", title: "퀴즈", type: "quiz", published: true, revealed: false, status: "OPEN", draws: [] },
      { id: "q0", title: "닫힌 퀴즈", type: "quiz", published: true, revealed: false, status: "CLOSED", draws: [] },
      { id: "q2", title: "공개 퀴즈", type: "quiz", published: true, revealed: true, status: "CLOSED", draws: [] },
    ],
    approvedPhotos: 2, approvedQuestions: 0,
  };
  assert.equal(displayChoices(options).map((choice) => choice.value).join(" "), "idle| notice|n1 poll|p1 quiz|q1 quiz|q2 photo|");
  assert.equal(displayChoices(options)[0].label, "자동 순환 (공지 · 프로그램)", "the first choice is named for the rotation it really runs");
  assert.equal(displayChoices(options).find((choice) => choice.value === "quiz|q1")?.label, "퀴즈 문제 · 퀴즈 (참여 중)");
  assert.equal(displayChoices(options).find((choice) => choice.value === "quiz|q2")?.label, "퀴즈 정답 · 공개 퀴즈");
  assert.equal(currentDisplayLabel({ type: "idle", moduleId: "", noticeId: "", drawId: "" }, options), "유휴 화면");
  assert.equal(currentDisplayLabel({ type: "poll", moduleId: "p1", noticeId: "", drawId: "" }, options), "투표 · 투표");
  assert.equal(currentDisplayLabel({ type: "quiz", moduleId: "q1", noticeId: "", drawId: "" }, options), "퀴즈 문제 · 퀴즈 (참여 중)");
  assert.equal(currentDisplayLabel({ type: "quiz", moduleId: "q2", noticeId: "", drawId: "" }, options), "퀴즈 정답 · 공개 퀴즈");
});

// Reopened 2026-11-20 (shared gaps): the stage's status pill is the shared StatusPill's on-dark tones, not a local LivePill,
// and the room's CSS no longer needs !important or a global .product-action override.
test("the stage status pill is the shared StatusPill with on-dark tones", () => {
  const panes = read("LivePanes.tsx");
  const css = read("live.module.css");
  assert.ok(!fs.existsSync(path.join(DIR, "LivePill.tsx")), "the local LivePill is gone");
  assert.doesNotMatch(panes, /LivePill/u);
  assert.match(panes, /import StatusPill, \{ type StatusPillTone \} from "\.\.\/\.\.\/\.\.\/console-ui\/StatusPill"/u);
  assert.match(panes, /module\.status === "OPEN" \? "on-dark-ok" : module\.status === "DRAFT" \? "on-dark-wait" : "on-dark"/u);
  assert.equal((panes.match(/<StatusPill tone=\{statusTone\((?:module|selected)\)\} size="sm" dot>/gu) || []).length, 3, "all three status labels use it");
  assert.doesNotMatch(css, /\.pill\b|\.pillDot/u, "no local pill styles");
  assert.match(css, /\[data-status-pill\^="on-dark"\]/u, "a picked chip lifts the pill from the room's own CSS");
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, "");
  assert.doesNotMatch(bare, /!important/u, "margins use a zero-specificity reset instead");
  assert.doesNotMatch(bare, /:global\(\.product-action\)/u);
});

// Reopened 2026-11-26 (door-day audit): the top bar names the cumulative figure, shows who is
// inside, measures both against approved people, and counts the same waiting people as the desks.
test("entry figures use the desk's rules for approved, inside and waiting", () => {
  const code = ts.transpileModule(read("live-model.ts"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const exports = {};
  const stubs = {
    "../../../../../lib/participation-work": { PARTICIPATION_TYPES: [], participationSnapshot: () => ({}) },
    "../../../../../lib/reward-status": { rewardBucket: () => "waiting", rewardParticipantIssue: () => null },
    "./live-schedule": { readStageDraw: () => ({ shownProgramId: "", spin: null }) },
  };
  vm.runInNewContext(code, { exports, require: (name) => stubs[name] }, { filename: "live-model.ts" });
  const person = (id, extra = {}) => ({ id, status: "APPROVED", inside: false, everIn: false, ...extra });
  const participants = [
    person("inside", { inside: true, everIn: true }),
    person("left", { everIn: true }),
    person("coming"),
    person("pending", { status: "PENDING" }),
    person("waitlist", { status: "WAITLIST" }),
    person("pending-inside", { status: "PENDING", inside: true, everIn: true }),
    person("cancelled", { status: "CANCELLED", everIn: true }),
    person("revoked", { revoked: true, inside: true, everIn: true }),
    person("withdrawn", { cancelled: true }),
    person("erased", { erased: true }),
    person("closed-desk"),
    person("exit-desk"),
  ];
  const open = (participantId, deskId = "in", extra = {}) => ({ id: `a-${participantId}-${deskId}`, participantId, deskId, handedAt: null, cancelledAt: null, ...extra });
  const workspace = {
    participants,
    desks: [{ id: "in", action: "IN", open: true }, { id: "side", action: "IN" }, { id: "stopped", action: "IN", open: false }, { id: "out", action: "OUT", open: true }],
    arrivals: [
      open("coming"), open("left", "side"), open("pending"), open("waitlist"),
      open("inside"), open("cancelled"), open("revoked"), open("withdrawn"), open("erased"), open("nobody"),
      open("closed-desk", "stopped"), open("exit-desk", "out"),
      open("exit-desk", "in", { handedAt: "2026-11-26T00:00:00Z" }), open("closed-desk", "in", { cancelledAt: "2026-11-26T00:00:00Z" }),
    ],
  };
  const model = exports.parseLiveModel({ events: [{ id: "e", stage: "LIVE", features: [] }], workspaces: { e: workspace } }, "e", { role: "AGENCY", userId: "u" });
  assert.deepEqual([model.approved, model.everIn, model.inside, model.waiting], [5, 2, 1, 4]);
  const unread = exports.parseLiveModel({ events: [{ id: "e" }], workspaces: { e: {} } }, "e", { role: "AGENCY", userId: "u" });
  assert.deepEqual([unread.approved, unread.inside, unread.waiting], [null, null, 0]);
  const workspaceSource = read("LiveWorkspace.tsx");
  assert.match(workspaceSource, /누적 입장 <b>\{model\.everIn \?\? 0\}<\/b>/u);
  assert.match(workspaceSource, /· 지금 안에 \{model\.inside\}/u);
  assert.match(workspaceSource, /const entryPct = model\.approved \?/u);
});

test("the guests' screen offers full screen to the operator only, outside the console preview", () => {
  const screenDir = path.join(WEB, "app", "screen", "[slug]");
  const page = fs.readFileSync(path.join(screenDir, "page.tsx"), "utf8");
  const toggle = fs.readFileSync(path.join(screenDir, "FullscreenToggle.tsx"), "utf8");
  const css = fs.readFileSync(path.join(screenDir, "fullscreen-toggle.module.css"), "utf8");
  assert.match(page, /<FullscreenToggle \/>/u);
  assert.match(toggle, /window\.self !== window\.top/u, "never inside the 현장 모드 preview iframe");
  assert.match(toggle, /document\.fullscreenEnabled/u);
  assert.match(toggle, /if \(!available \|\| full\) return null;/u, "gone while full screen");
  assert.match(toggle, /requestFullscreen/u);
  assert.match(toggle, /aria-keyshortcuts="F"/u);
  assert.match(css, /\.toggle\[data-hidden="true"\] \{ opacity: 0; pointer-events: none; \}/u, "hidden while the mouse rests");
});

test("approving a photo offers 대형 화면에 띄우기 in place, because approval alone does not change the venue screen", () => {
  // 2026-12-01: 현장 모드 is parked; the programs screen sends the same display.set itself.
  const programs = fs.readFileSync(path.join(WEB, "app", "console", "events", "[id]", "programs", "ProgramsWorkspace.tsx"), "utf8");
  assert.match(programs, /setNotice\(status === "APPROVED" \? PHOTO_APPROVED_NOTICE : /u);
  assert.match(programs, /notice === PHOTO_APPROVED_NOTICE && photoScreenAction && !photoScreenAction\.onAir/u);
  assert.match(programs, /onClick=\{\(\) => photoScreenAction\.onToggle\(true\)\}>대형 화면에 띄우기<\/ProductButton>/u);
  assert.doesNotMatch(programs, /현장 모드에서 화면에 띄우기/u);
});

test('the live stage names what the screen really shows and keeps focus when a guard fires', () => {
  // 2026-12-01 리뷰 후속: 미게시 퀴즈는 화면에 나가지 않으므로 순환이다. 확인을 대신하는
  // 안내는 포커스를 받아야 하고, 다른 무대 이벤트 목록에는 지금 고른 이벤트도 들어 있다.
  const { quizRotates } = load("live-schedule.ts");
  const quiz = (id, published) => ({ id, title: id, type: "quiz", published, revealed: false, status: "CLOSED", draws: [] });
  const options = (published, status = "CLOSED", revealed = false) => ({ notices: [], modules: [{ ...quiz("q", published), status, revealed }], approvedPhotos: 0, approvedQuestions: 0 });
  const pointer = { type: "quiz", moduleId: "q", noticeId: "", drawId: "" };
  assert.equal(quizRotates(pointer, options(true)), false, "a published closed quiz retains its last public scene");
  // 변경 전 코드가 이미 true를 주던 경우(닫힘)만 재면 새 분기를 검증하지 못한다.
  assert.equal(quizRotates(pointer, options(false, "OPEN")), true, "an unpublished quiz never reaches the screen, even while it takes responses");
  assert.equal(quizRotates(pointer, options(false, "CLOSED", true)), true, "an unpublished quiz draws no answer either");
  assert.equal(quizRotates({ type: "quiz", moduleId: "missing", noticeId: "", drawId: "" }, options(true)), false, "a pointer we cannot resolve keeps the old reading");
  const panes = fs.readFileSync(path.join(__dirname, '..', 'apps/web/app/console/events/[id]/live/LivePanes.tsx'), 'utf8');
  assert.match(panes, /function GuardGone\(\{ onClose \}: \{ onClose: \(\) => void \}\)/u);
  assert.match(panes, /closeRef\.current\?\.focus\(\)/u, 'the replacement notice moves focus to 닫기');
  assert.match(panes, /return <GuardGone onClose=\{closeGuard\} \/>;/u);
  assert.match(panes, /document\.querySelector<HTMLElement>\('\[data-live-pane="stage"\]'\)/u, 'closing hands focus back to the stage');
  assert.match(panes, /quizRotates\(model\.display, model\.displayOptions\) \? "지금 도는 자동 순환 대신 나갑니다"/u, 'a rotating pointer is not named as what is on air');
  assert.match(panes, /const active = document\.activeElement;[\s\S]{0,200}closeRef\.current\?\.focus\(\)/u, 'the notice never steals focus from someone already typing');
  assert.match(panes, /id="live-events-heading">무대 이벤트</u, 'the list includes the selected event, so it is not "다른"');
});

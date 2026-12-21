// One grammar for irreversible console commands: the screen states the
// effect and the operator confirms in place (deletes: in a modal dialog since
// 2026-12-17, DC1). Dialog dismissal gates keep the
// shared ConsoleDialog/canClose contract and stay native.
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const appRoot = path.resolve(__dirname, "..", "apps", "web", "app");
const read = (relative) => fs.readFileSync(path.join(appRoot, relative), "utf8");
const consoleRoot = path.join(appRoot, "console");

function consoleFiles(dir = consoleRoot, found = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) consoleFiles(full, found);
    else if (entry.name.endsWith(".tsx")) found.push(full);
  }
  return found;
}

const GATE = /canClose|dirty|UNCONFIRMED_WRITE_CLOSE_MESSAGE|작성 중|확인하지 못했|이동할까요|열어두|유실|입력한 행사 정보|입력 내용이 바뀝|확인만 닫습니다/;

test("the shared confirmation announces itself and takes focus", () => {
  const component = read("console/console-ui/ConsoleConfirm.tsx");
  assert.match(component, /aria-label="실행 확인"/u);
  assert.match(component, /role="group"/u);
  assert.match(component, /confirmRef\.current\?\.focus\(\)/u);
  assert.match(component, /onCancel/u);
  assert.match(component, /disabled=\{busy\}/u);
});

test("no console command still confirms through a native dialog", () => {
  const offenders = [];
  const dirtyDismissals = [];
  for (const file of consoleFiles()) {
    const relative = path.relative(appRoot, file);
    const lines = read(relative).split("\n");
    let scope = "";
    lines.forEach((line, index) => {
      const fn = line.match(/^\s*function (\w+)\s*\(/);
      if (fn) scope = fn[1];
      if (!line.includes("window.confirm")) return;
      const trimmed = line.trim();
      if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) return;
      if (GATE.test(line)) return;
      // Dirty-dismissal guards only abandon unsaved input; they never run an
      // effectful operation. Allowed in the team permission editor, where the
      // same DIRTY_CLOSE_MESSAGE constant names the discarded scope draft —
      // and only inside the three switch paths that would drop it.
      if (
        relative === "console/team/TeamWorkspace.tsx" &&
        /window\.confirm\(DIRTY_CLOSE_MESSAGE\)/.test(line) &&
        ["openEditor", "changeEvent", "cancelEdit"].includes(scope)
      ) {
        dirtyDismissals.push(`${relative}:${index + 1} ${scope}`);
        return;
      }
      offenders.push(`${relative}:${index + 1} ${line.trim().slice(0, 90)}`);
    });
  }
  assert.deepEqual(offenders, [], "effectful commands must confirm in place");
  assert.deepEqual(
    [...new Set(dirtyDismissals.map((entry) => entry.split(" ").pop()))].sort(),
    ["cancelEdit", "changeEvent", "openEditor"],
    "the team editor guards every dirty scope switch, and only those"
  );
});

test("every screen that changes something irreversible uses the shared confirmation", () => {
  const cases = [
    ["console/events/[id]/messages/MessagingWorkspace.tsx", /발송 요청|실제 발송 시도/u],
    // 2026-11-30: a handoff can be undone by a manager with a reason, and the confirm says how.
    ["console/events/[id]/rewards/RewardsWorkspace.tsx", /잘못 처리했다면 상세에서 사유를 적고 수령을 취소할 수 있습니다/u],
    ["console/events/[id]/participants/ParticipantList.tsx", /취소하면 발급된 티켓은 무효화/u],
    ["console/events/[id]/draws/DrawsWorkspace.tsx", /추첨하고 전광판에 표시/u],
    // 2026-12-20: 퀴즈는 버튼 한 번에 한 단계(질문→정답→다음)로 넘어가고, 되돌릴 수 없는 진행 끝내기만 확인한다.
    ["console/events/[id]/programs/QuizLivePanel.tsx", /퀴즈 진행을 끝낼까요/u],
    ["console/events/[id]/content/ContentWorkspace.tsx", /공지를 삭제할까요/u],
    ["console/events/[id]/operations/OperationsWorkspace.tsx", /인증 방식을/u],
    ["console/events/[id]/photos/EvidencePhotosWorkspace.tsx", /보관함 분류를/u],
    ["console/events/[id]/page/ThemeWorkspace.tsx", /게시하기/u],
    ["console/team/TeamWorkspace.tsx", /ISSUED_LINK_LOSS_MESSAGE/u],
    ["console/clients/ClientsList.tsx", /removeSummary/u],
  ];
  for (const [file, pattern] of cases) {
    const source = read(file);
    assert.match(source, /ConsoleConfirm/u, `${file} must use the shared confirmation`);
    assert.match(source, pattern, `${file} must state its effect before confirming`);
  }
});

test("the stage-draw picker and card come first and setup forms fold away", () => {
  const draws = read("console/events/[id]/draws/DrawsWorkspace.tsx");
  assert.ok(
    // Reopened 2026-11-19: the picker cards lead, the stage card with the live preview follows.
    draws.indexOf('<h2 className={styles.pickerTitle}>') < draws.indexOf('<StagePreview'),
    "the picker cards come before the stage card with the live preview"
  );
  assert.match(draws, /setupDetails/u);
  assert.match(draws, /추첨 프로그램 만들기/u, "program settings open from a dialog");
  assert.match(draws, /룰렛 운영 설정/u);
  assert.match(draws, /럭키번호 범위 설정/u);
  assert.match(draws, /투표 설정 · /u, "vote settings fold away under the stage card");
});

test("the roster keeps one-tap approval and folds the rest of the row tools", () => {
  const list = read("console/events/[id]/participants/ParticipantList.tsx");
  const css = read("console/events/[id]/participants/participants.module.css");
  assert.match(list, /승인/u);
  // The toggle says what it opens, and names the participant for a screen
  // reader: the row list is read one row at a time.
  assert.match(list, /상세/u);
  // The accessible name has to contain the visible label (WCAG label in name).
  assert.match(list, /aria-label=\{`\$\{person\.name\} 참가자 상세`\}/u);
  assert.match(list, /const detailsOpen = toolsOpenId === person\.id/u);
  assert.match(list, /aria-expanded=\{detailsOpen\}/u);
  // The row no longer grows a card; details open in the roster inspector.
  // The toggle keeps its aria-expanded/id contract and the inspector owns
  // the same status/reward gates and cancel confirm.
  assert.match(list, /showRowActions \? \(/u);
  // Reopened 2026-11-20: details are an overlay sheet (rosterSheet), no docked inspector.
  assert.match(list, /rosterSheet/u);
  assert.match(css, /\.participantActions \.rowToolsToggle \{\s*display: inline-flex;/u);
  assert.match(css, /\.sheetBody \{/u, 'the sheet body is the one scrolling column');
  assert.match(css, /\.rowConfirm \{\s*grid-column: 1 \/ -1;/u);
});

test("the import wizard has no step line: pick a file, then one review screen", () => {
  const wizard = read("console/events/[id]/participants/import/ImportWizard.tsx");
  assert.doesNotMatch(wizard, /importSteps|modalStep/u);
  assert.match(wizard, /headingId="participant-import-file-heading"/u);
  assert.match(wizard, /headingId="participant-import-review-heading"/u);
});

test("danger tone draws the destructive button and starts on the safe choice", () => {
  const source = read("console/console-ui/ConsoleConfirm.tsx");
  assert.match(source, /tone\?: "default" \| "danger"/u);
  assert.match(source, /initialFocus \?\? \(tone === "danger" \? "cancel" : "confirm"\)/u);
  assert.match(source, /variant=\{tone === "danger" \? "destructive" : undefined\}/u);
  assert.match(source, /if \(focusTarget === "cancel"\) cancelRef\.current\?\.focus\(\)/u);
});

test("confirm and cancel both swallow held activation keys, and the group names its summary", () => {
  const source = read("console/console-ui/ConsoleConfirm.tsx");
  const guard = source.match(/function swallowRepeat[\s\S]*?\n {2}\}\n/u)?.[0] ?? "";
  assert.match(guard, /event\.repeat && \(event\.key === "Enter" \|\| event\.key === " "\)/u);
  assert.equal(source.match(/onKeyDown=\{swallowRepeat\}/gu)?.length, 2, "both buttons carry the repeat guard");
  assert.match(source, /<ProductButton ref=\{cancelRef\}[^>]*onKeyDown=\{swallowRepeat\}/u);
  assert.match(source, /aria-describedby=\{summaryId\}/u);
  assert.match(source, /<p id=\{summaryId\}/u);
  assert.match(source, /aria-label="실행 확인"/u);
});

test("an unset tone renders the unchanged primary confirm", () => {
  const React = require("../apps/web/node_modules/react");
  const ts = require("../apps/web/node_modules/typescript");
  const vm = require("node:vm");
  const { renderToStaticMarkup } = require("../apps/web/node_modules/react-dom/server");
  const module_ = { exports: {} };
  vm.runInNewContext(ts.transpileModule(read("console/console-ui/ConsoleConfirm.tsx"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX } }).outputText, {
    exports: module_.exports, module: module_,
    require(name) {
      if (name === "react") return React;
      if (name === "react/jsx-runtime") return require("../apps/web/node_modules/react/jsx-runtime");
      if (name === "../../ui/ProductButton") return { default: React.forwardRef(({ variant, ...props }, ref) => React.createElement("button", { ...props, ref, "data-variant": variant }, props.children)) };
      if (name === "./ConsoleDialog") return { default: ({ title, description, footer, children }) => React.createElement("div", { role: "dialog", "aria-label": title }, description, children, footer) };
      if (name.endsWith(".module.css")) return { default: new Proxy({}, { get: (_, key) => String(key) }) };
      throw new Error(`Unexpected dependency ${name}`);
    },
  });
  const Confirm = module_.exports.default;
  const plain = renderToStaticMarkup(React.createElement(Confirm, { summary: "요약", confirmLabel: "확인", onConfirm() {}, onCancel() {} }));
  assert.match(plain, /class="button button-primary"/u);
  assert.doesNotMatch(plain, /data-variant/u);
  assert.match(plain, /role="group"[^>]*aria-describedby="([^"]+)"[\s\S]*<p id="\1"/u);
  const danger = renderToStaticMarkup(React.createElement(Confirm, { summary: "요약", confirmLabel: "삭제", tone: "danger", onConfirm() {}, onCancel() {} }));
  assert.match(danger, /data-variant="destructive"/u);
  assert.match(danger, /role="group"/u, "inline stays the default presentation");
  const dialog = renderToStaticMarkup(React.createElement(Confirm, { summary: "요약", confirmLabel: "삭제", tone: "danger", presentation: "dialog", onConfirm() {}, onCancel() {} }));
  assert.match(dialog, /role="dialog" aria-label="삭제 확인"/u, "a delete confirm in dialog presentation is a titled modal");
  assert.doesNotMatch(dialog, /role="group"/u);
  assert.match(dialog, /data-variant="destructive"/u);
});

// Every <ConsoleConfirm ...> element, found by scanning to its closing "/>" at JSX depth 0
// (attributes hold arrow functions and template strings, so a regex on ">" is not enough).
function confirmBlocks(source) {
  const blocks = [];
  let from = 0;
  for (;;) {
    const start = source.indexOf("<ConsoleConfirm", from);
    if (start < 0) return blocks;
    let depth = 0;
    let i = start + "<ConsoleConfirm".length;
    const stack = []; // "{" depth markers and template-literal states
    let end = -1;
    while (i < source.length && end < 0) {
      const ch = source[i];
      const top = stack[stack.length - 1];
      if (top === "`") {
        if (ch === "\\") i += 1;
        else if (ch === "`") stack.pop();
        else if (ch === "$" && source[i + 1] === "{") { stack.push("{"); i += 1; }
      } else if (ch === '"' || ch === "'") {
        const close = source.indexOf(ch, i + 1);
        i = close < 0 ? source.length : close;
      } else if (ch === "`") stack.push("`");
      else if (ch === "{") stack.push("{");
      else if (ch === "}") stack.pop();
      else if (ch === "/" && source[i + 1] === ">" && stack.length === 0) end = i + 2;
      i += 1;
    }
    blocks.push(source.slice(start, end < 0 ? source.length : end));
    from = start + 1;
    void depth;
  }
}

const DELETE_LABEL = /confirmLabel=\{?["`][^"`]*(삭제|제거|제외)/u;
const DELETE_SUMMARY = /(삭제할까요|제거할까요|제외할까요)/u;

test("every danger delete/remove/exclude confirm opens as a dialog and every other confirm stays inline", () => {
  let dialogs = 0;
  for (const file of consoleFiles()) {
    const source = fs.readFileSync(file, "utf8");
    for (const block of confirmBlocks(source)) {
      const where = `${path.relative(appRoot, file)}: ${block.slice(0, 90).replace(/\s+/g, " ")}`;
      const dynamicDelete = /presentation=\{[^}]*"delete"[^}]*"dialog"/u.test(block) || /presentation=\{[^}]*kind === "delete"/u.test(block);
      const isDialog = /presentation="dialog"/u.test(block) || dynamicDelete;
      const danger = /tone="danger"/u.test(block) || /tone=\{[^}]*danger/u.test(block);
      const wantsDialog = dynamicDelete || (danger && (DELETE_LABEL.test(block) || DELETE_SUMMARY.test(block)));
      assert.equal(isDialog, wantsDialog, `${where}: ${wantsDialog ? "a delete confirm must use presentation=\"dialog\"" : "only delete confirms may use the dialog presentation"}`);
      if (isDialog) dialogs += 1;
    }
  }
  assert.ok(dialogs >= 8, `expected the known delete confirms, found ${dialogs}`);
});

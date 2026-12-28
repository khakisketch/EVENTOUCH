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

const GATE = /canClose|dirty|UNCONFIRMED_WRITE_CLOSE_MESSAGE|작성 중|확인하지 못했|이동할까요|열어두|유실|입력한 행사 정보|입력 내용이 바뀝|확인만 닫습니다|DIRTY_CLOSE_MESSAGE/;

test("no console command still confirms through a native dialog", () => {
  const offenders = [];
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
      // Dirty-dismissal guards only abandon unsaved input; they never run an effectful operation.
      if (scope === "mayCancel") return;
      offenders.push(`${relative}:${index + 1} ${line.trim().slice(0, 90)}`);
    });
  }
  assert.deepEqual(offenders, [], "effectful commands must confirm in place");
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

test("the import wizard has no step line: pick a file, then one review screen", () => {
  const wizard = read("console/events/[id]/participants/import/ImportWizard.tsx");
  assert.doesNotMatch(wizard, /importSteps|modalStep/u);
  assert.match(wizard, /headingId="participant-import-file-heading"/u);
  assert.match(wizard, /headingId="participant-import-review-heading"/u);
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

// Owner 2026-12-22: every confirmation is a popup. "inline" is left only where the popup's whole content is already this confirmation.
// MessagingWorkspace has two: 템플릿으로 바꿀까요 · 문구를 바꿀까요.
const INLINE_IN_OWN_POPUP = ["TicketReissue.tsx", "MessagingWorkspace.tsx", "MessagingWorkspace.tsx"];
test("every confirm is the one small window, and no caller can ask for another shape", () => {
  let total = 0;
  for (const file of consoleFiles()) {
    for (const block of confirmBlocks(fs.readFileSync(file, "utf8"))) {
      total += 1;
      assert.doesNotMatch(block, /presentation=/u, path.basename(file));
    }
  }
  assert.ok(total >= 40, `expected the known confirms, found ${total}`);
  assert.match(read("console/console-ui/ConsoleConfirm.tsx"), /<StepDialog\s+stepKey="confirm"\s+small\s+alert/u);
});

test("every screen that changes something irreversible says what will change before it asks", () => {
  const cases = [
    ["rewards/RewardSteps.tsx", /되돌릴 수 없습니다/u],
    ["participants/BulkCancelDialog.tsx", /받은 티켓은 쓸 수 없게 됩니다/u],
    ["live-board/RunStep.tsx", /님의 당첨을 취소할까요\?/u],
    ["live-board/EventFlow.tsx", /지우면 되돌릴 수 없습니다/u],
    ["notices/NoticeFlow.tsx", /휴대폰에서 내릴까요\?/u],
    ["photos/PhotoSteps.tsx", /이 사진을 지울까요\?/u],
    ["booths/BoothSteps.tsx", /되돌릴 수 없습니다\. 참가자 스탬프판과 부스 지도에서도 사라집/u],
    ["operations/GateFlow.tsx", /이제 나간 사람은 다시 들어올 수 없습니다/u],
    ["form/QuestionSteps.tsx", /지울까요\?/u],
    ["close/CloseSteps.tsx", /마감한 행사는 다시 시작할 수 없습니다/u],
    ["home/StageSteps.tsx", /준비 단계로 되돌릴 수 없습니다/u],
    ["messages/templates/TemplateSteps.tsx", /되돌릴 수 없습니다\. 보낸 내역과 이미 해 둔 예약은 그대로 남습/u],
    ["messages/MessagingWorkspace.tsx", /<ConsoleConfirm/u],
    ["page/ThemeWorkspace.tsx", /이대로 게시할까요\?/u],
  ];
  for (const [file, pattern] of cases) {
    const source = read(`console/events/[id]/${file}`);
    assert.match(source, /<StepDialog|<ConsoleConfirm|<EventAsk|useActionConfirm\(/u, `${file} asks in the shared window`);
    assert.match(source, pattern, `${file} says what will change`);
  }
});

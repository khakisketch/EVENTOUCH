"use strict";

// 데스크 한 명씩 처리 (현장 장비 기획서 H03, HT03~HT05; docs/design-decisions.md HD1~HD4).
// 순수 규칙(desk-hold.ts)은 진리표로, 화면 연결은 소스로 확인한다. 실제 키 입력·인쇄 창 흐름은 scripts/web-desk-hold-audit.cjs.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("../apps/web/node_modules/typescript");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
function load(file) {
  const js = ts.transpileModule(read(file), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
  const sandbox = { exports: {}, require: (name) => { throw new Error(`unexpected import ${name}`); } };
  vm.runInNewContext(js, sandbox);
  return sandbox.exports;
}
const hold = load("apps/web/app/staff/desk-hold.ts");
const scanner = load("apps/web/app/staff/scanner-input.ts");
const work = read("apps/web/app/staff/StaffEventWork.tsx");
const printSource = read("apps/web/app/ui/NameTagPrint.tsx");

const base = { deskMode: "desk", kiosk: false, activeTask: "desk", cameraMounted: false, resultKind: "ok", action: "IN", historicalScan: false, correctionChanged: false };

test("HD1: the hold applies to a desk-mode result with no camera, for IN and OUT only", () => {
  assert.equal(hold.deskHoldActive(base), true);
  assert.equal(hold.deskHoldActive({ ...base, action: "OUT" }), true);
  // 지금 동작을 유지하는 것: 키오스크·태블릿, 세션 키오스크 전환, 휴대폰 카메라 띠, 부스 인증·스탬프, 이전 기록, 정정 충돌.
  assert.equal(hold.deskHoldActive({ ...base, deskMode: "kiosk" }), false);
  assert.equal(hold.deskHoldActive({ ...base, deskMode: "tablet" }), false);
  assert.equal(hold.deskHoldActive({ ...base, kiosk: true }), false);
  assert.equal(hold.deskHoldActive({ ...base, cameraMounted: true }), false);
  assert.equal(hold.deskHoldActive({ ...base, activeTask: "booth" }), false);
  assert.equal(hold.deskHoldActive({ ...base, action: "STAMP" }), false);
  assert.equal(hold.deskHoldActive({ ...base, action: undefined }), false);
  assert.equal(hold.deskHoldActive({ ...base, historicalScan: true }), false);
  assert.equal(hold.deskHoldActive({ ...base, correctionChanged: true }), false);
  assert.equal(hold.deskHoldActive({ ...base, resultKind: "failed" }), false);
  assert.equal(hold.deskHoldActive({ ...base, resultKind: "idle" }), false);
});

test("HD2: IN with a name tag starts at 네임택 인쇄; OUT, reentry and tag-less desks go straight to 다음 참가자", () => {
  const step = (input) => hold.deskHoldStep({ action: "IN", nametag: true, printed: false, reentry: false, ...input });
  assert.equal(step({}), "print");
  assert.equal(step({ nametag: undefined }), "print", "a desk that never set 명찰 prints (only false turns it off)");
  assert.equal(step({ nametag: false }), "done");
  assert.equal(step({ action: "OUT" }), "done");
  assert.equal(step({ reentry: true }), "done");
  // 인쇄를 시도했거나 이미 뽑았으면 「다음 참가자」가 주 동작이다. 인쇄 창은 종이의 증거가 아니라서 문구가 확인을 맡긴다.
  assert.equal(step({ printed: true }), "done");
});

test("HD2: the wording leaves the paper check to the operator", () => {
  const note = (input) => hold.deskHoldNote({ action: "IN", nametag: true, printed: false, reentry: false, ...input });
  assert.equal(note({ printed: true }), "명찰이 나왔는지 확인하고 전달한 뒤 「다음 참가자」를 누르세요.");
  assert.match(note({}), /「네임택 인쇄」/u);
  assert.match(note({}), /「인쇄 없이 다음」/u);
  assert.doesNotMatch(note({ action: "OUT" }), /명찰/u, "an exit has no name tag wording");
  assert.doesNotMatch(note({ nametag: false }), /명찰/u);
  assert.match(note({ action: "OUT" }), /「다음 참가자」/u);
  assert.equal(hold.DESK_HOLD_REFUSED_NOTICE, "지금 참가자 처리가 끝나지 않아 방금 찍은 티켓은 처리하지 않았습니다. 「다음 참가자」를 누른 뒤 다시 찍어 주세요.");
});

test("HD1: StaffEventWork turns off plainSuccess while held and adds no timer or advance path", () => {
  const plain = work.slice(work.indexOf("const plainSuccess ="), work.indexOf("const infoFailure"));
  assert.match(plain, /&& !deskHold;/u);
  assert.match(work, /const deskHold = deskHoldActive\(\{/u);
  // 같은 autoMs 식과 같은 AutoAdvance: 한 명씩 처리 때는 plainSuccess가 false라 0이 된다.
  assert.match(work, /const autoMs = autoNext \? \(plainSuccess \? \(showDeskInfo \? 5000 : successBand \? 3000 : 1500\) : infoAuto \? 3000 : 0\) : 0/u);
  assert.equal((work.match(/<AutoAdvance /gu) ?? []).length, 1, "no second timer");
  assert.equal((work.match(/prepareNextParticipant\(\)/gu) ?? []).length >= 1, true);
  // 결과는 그대로 확정된 뒤다(IO-D02): 보류는 submitTicket을 건드리지 않는다.
  const submit = work.slice(work.indexOf("async function submitTicket"), work.indexOf("function retryFailedScan") > 0 ? work.indexOf("function retryFailedScan") : undefined);
  assert.doesNotMatch(submit, /deskHold/u);
});

test("HD3: a scan during the hold is refused with the notice, never queued; Enter and 입장 처리 stay off", () => {
  const handler = work.slice(work.indexOf("function onScannerCode"), work.indexOf("const waiting = arrivalCard.arrival"));
  assert.match(handler, /if \(deskHold\) \{\s*setScannerNotice\(DESK_HOLD_REFUSED_NOTICE\);\s*return;\s*\}/u);
  assert.ok(handler.indexOf("if (deskHold)") < handler.indexOf("void submitTicket(code)"), "the refusal comes before the submit");
  assert.doesNotMatch(handler, /queue|pending.*push|setTimeout/iu, "nothing is kept for later");
  assert.match(work, /const deskKeys = laptop && activeTask === "desk" && !sheet && !phoneLinkOpen && !deskHold;/u);
  assert.match(work, /function arrivalActionable\(\): boolean \{\s*\/\/[^\n]*\r?\n\s*if \(deskHold\) return false;/u, "the arrival card cannot act during the hold");
});

test("HD2: the print step has one primary and a ghost, the done step keeps 다음 참가자 as the primary", () => {
  const panel = work.slice(work.indexOf("{holdPrint ? ("), work.indexOf("{rewardHold ? rewardPanel : null}"));
  assert.match(panel, /variant="primary" disabled=\{printPending\}[^>]*onClick=\{\(\) => setNametagResult\(result\)\}>\s*네임택 인쇄/u);
  assert.match(panel, /variant="ghost"[^>]*onClick=\{prepareNextParticipant\}>인쇄 없이 다음/u);
  assert.match(panel, /variant="primary" disabled=\{writeLocked \|\| Boolean\(directionReview\) \|\| confirmingDirection\} onClick=\{prepareNextParticipant\}>\s*다음 참가자/u);
  assert.equal((panel.match(/variant="primary"/gu) ?? []).length, 2, "two branches, one rendered at a time");
  // 인쇄 단계에서 같은 이름의 유령 「네임택 인쇄」는 숨긴다.
  assert.match(work, /\{walkIn && !holdPrint && \(!successBand/u);
  assert.match(work, /const holdPrint = deskHold && !holdOtherDecision && deskHoldStep\(holdInput\) === "print";/u);
});

test("HD2/HT05: the print dialog only records an attempt; it sends no command and never counts as paper", () => {
  assert.match(printSource, /onPrintAttempt\?\.\(\);/u);
  const attempt = printSource.slice(printSource.indexOf("window.print();"), printSource.indexOf("window.print();") + 120);
  assert.match(attempt, /onPrintAttempt\?\.\(\)/u);
  assert.doesNotMatch(printSource, /fetch\(|sendDesk|operatorFetch|consoleFetch/u, "the name tag dialog never sends a command");
  assert.match(work, /onPrintAttempt=\{\(\) => setPrintAttemptResult\(result\)\}/u);
  const handlerLine = work.slice(work.indexOf("onPrintAttempt={"), work.indexOf("onPrintAttempt={") + 90);
  assert.doesNotMatch(handlerLine, /sendDesk|submitTicket|fetch/u);
  // 인쇄를 시도했어도 확인 문구가 남고, 직원이 「다음 참가자」를 누를 때까지 넘어가지 않는다.
  assert.match(work, /printAttemptResult === result/u);
  // 대화상자를 닫으면 한 명씩 처리 중에는 그 참가자의 주 동작으로, 아니면 티켓 칸으로 포커스가 돌아간다.
  assert.match(work, /const hold = deskHoldRef\.current \? nextParticipantRef\.current : null;\s*if \(hold\) \{ hold\.focus\(\{ preventScroll: true \}\); return; \}/u);
  // 결과가 스테이지보다 길어도 이름이 위에서 밀려나지 않고 주 동작 패널이 아래에 붙어 있다.
  const css = read("apps/web/app/staff/staff-event-work.module.css");
  assert.match(css, /\.overlayPanel\[data-hold\]\s*\{\s*position:\s*sticky;\s*bottom:\s*0;/u);
  assert.match(work, /node\.focus\(\{ preventScroll: deskHoldRef\.current \}\)/u);
});

test("HD4: a non-ticket burst of four or more characters is reported so its Enter cannot click the focused button", () => {
  const CODES = { ":": ["Semicolon", true], "-": ["Minus", false] };
  function keys(text, { start = 1000, gap = 10, terminator = "Enter" } = {}) {
    const list = [...text].map((char) => {
      if (/[a-z]/.test(char)) return [`Key${char.toUpperCase()}`, false];
      if (/[A-Z]/.test(char)) return [`Key${char}`, true];
      if (/[0-9]/.test(char)) return [`Digit${char}`, false];
      return CODES[char];
    });
    const typed = [...text];
    list.push([terminator, false]); typed.push(terminator);
    return list.map(([code, shiftKey], index) => ({ key: typed[index], code, shiftKey, ctrlKey: false, metaKey: false, altKey: false, timeStamp: start + index * gap }));
  }
  const run = (text, options) => {
    const seen = [];
    const read = scanner.createScanBuffer(500, (value) => seen.push(value));
    const codes = keys(text, options).map(read).filter((value) => value !== null);
    return { seen, codes };
  };
  assert.deepEqual(JSON.parse(JSON.stringify(run("abcd"))), { seen: ["abcd"], codes: [] }, "four characters are a misread");
  assert.deepEqual(JSON.parse(JSON.stringify(run("abc"))), { seen: [], codes: [] }, "three characters are ordinary typing");
  assert.deepEqual(JSON.parse(JSON.stringify(run("ET:event-1:T-abcdef"))), { seen: [], codes: ["ET:event-1:T-abcdef"] }, "a real ticket is a scan, not a misread");
  assert.deepEqual(JSON.parse(JSON.stringify(run("hongilgong", { terminator: "Tab" }))), { seen: ["hongilgong"], codes: [] });
  // 인자 없이 쓰던 기존 호출은 그대로다.
  const plainRead = scanner.createScanBuffer();
  assert.deepEqual(keys("abcdef").map(plainRead).filter((value) => value !== null), []);
  // 화면 연결: 오독 Enter만 막고, 글 입력 칸의 Enter는 그대로 둔다.
  assert.match(work, /createScanBuffer\(500, \(\) => \{ misread = true; \}\)/u);
  assert.match(work, /if \(misread && !\(target instanceof HTMLInputElement \|\| target instanceof HTMLSelectElement/u);
});

test("DESK-04: an address naming a missing desk shows the notice and never picks another desk", () => {
  const initial = work.slice(work.indexOf("function initialDesk"), work.indexOf("function identityKey"));
  assert.match(initial, /if \(address\.id && !scope\.desks\.some\(\(desk\) => desk\.id === address\.id\)\) return undefined;/u);
  assert.match(work, /주소의 데스크를 찾을 수 없습니다\. 데스크를 선택하세요\./u);
  assert.match(work, /\{missingDeskId && !deskId \? <StaffNote tone="warn" role="alert">/u);
  assert.doesNotMatch(work, /sessionStorage|localStorage/u, "the field screen keeps nothing in device storage");
});

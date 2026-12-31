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
  assert.match(note({}), /「명찰 인쇄」/u);
  assert.match(note({}), /「인쇄 없이 다음」/u);
  assert.doesNotMatch(note({ action: "OUT" }), /명찰/u, "an exit has no name tag wording");
  assert.doesNotMatch(note({ nametag: false }), /명찰/u);
  // 앞서 명찰을 뽑은 사람의 퇴장·재입장 결과는 printed 기록이 남아 있어도 명찰 문구를 말하지 않는다(리뷰 4).
  assert.equal(note({ action: "OUT", printed: true }), hold.DESK_HOLD_DONE_NOTE);
  assert.equal(note({ reentry: true, printed: true }), hold.DESK_HOLD_DONE_NOTE);
  assert.equal(note({ nametag: false, printed: true }), hold.DESK_HOLD_DONE_NOTE);
  assert.match(note({ action: "OUT" }), /「다음 참가자」/u);
  assert.equal(hold.DESK_HOLD_REFUSED_NOTICE, "지금 참가자 처리가 끝나지 않아 방금 찍은 티켓은 처리하지 않았습니다. 「다음 참가자」를 누른 뒤 다시 찍어 주세요.");
});

test("HD1: StaffEventWork turns off plainSuccess while held and adds no timer or advance path", () => {
  const plain = work.slice(work.indexOf("const plainSuccess ="), work.indexOf("const infoFailure"));
  assert.match(plain, /&& !deskHold;/u);
  assert.match(work, /const deskHold = !deskAuto && deskHoldActive\(\{/u);
  // 같은 autoMs 식과 같은 AutoAdvance: 한 명씩 처리 때는 plainSuccess가 false라 0이 된다.
  assert.match(work, /const autoMs = autoNext \? \(plainSuccess \? \(showDeskInfo \? 5000 : successBand \? 3000 : 1500\) : infoAuto \? 3000 : 0\) : 0/u);
  assert.equal((work.match(/<AutoAdvance /gu) ?? []).length, 1, "no second timer");
  assert.equal((work.match(/prepareNextParticipant\(\)/gu) ?? []).length >= 1, true);
  // 결과는 그대로 확정된 뒤다(IO-D02): 보류는 submitTicket을 건드리지 않는다.
  const submit = work.slice(work.indexOf("async function submitTicket"), work.indexOf("function retryFailedScan") > 0 ? work.indexOf("function retryFailedScan") : undefined);
  assert.doesNotMatch(submit, /deskHold/u);
});

test("HD3: a scan during the hold is refused with the notice, never queued; Enter and 입장 처리 stay off", () => {
  const handler = work.slice(work.indexOf("function scanRefused"), work.indexOf("const waiting = arrivalCard.arrival"));
  assert.match(handler, /if \(deskHold\) \{\s*refuseHeld\(\);\s*return true;\s*\}/u);
  assert.ok(handler.indexOf("if (scanRefused()) return;") < handler.indexOf("void submitTicket(code)", handler.indexOf("function onScannerCode")), "the refusal comes before the submit");
  assert.doesNotMatch(handler, /queue|pending.*push|setTimeout/iu, "nothing is kept for later");
  assert.match(work, /const deskKeys = laptop && activeTask === "desk" && !sheet && !phoneLinkOpen && !posterOpen && !deskHold;/u);
  assert.match(work, /function arrivalActionable\(\): boolean \{\s*\/\/[^\n]*\r?\n\s*if \(deskHold\) return false;/u, "the arrival card cannot act during the hold");
});

test("HD2: the print step has one primary and a ghost, the done step keeps 다음 참가자 as the primary", () => {
  const panel = work.slice(work.indexOf("{holdPrint ? ("), work.indexOf("{rewardHold && !prizeWindowOpen ? rewardPanel : null}"));
  assert.match(panel, /variant="primary" disabled=\{printPending\}[^>]*onClick=\{\(\) => setNametagResult\(result\)\}>\s*명찰 인쇄/u);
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
  assert.match(work, /const hold = deskHoldRef\.current \? nextParticipantRef\.current : null;\s*(?:\/\/[^\n]*\n\s*)?if \(hold\) \{ showHeld\(overlayInnerRef\.current\); hold\.focus\(\{ preventScroll: true \}\); return; \}/u);
  // 결과가 스테이지보다 길어도 이름이 위에서 밀려나지 않고 주 동작 패널이 아래에 붙어 있다.
  const css = read("apps/web/app/staff/staff-event-work.module.css");
  assert.match(css, /\.overlayPanel\[data-hold\]\s*\{\s*position:\s*sticky;\s*bottom:\s*0;/u);
  assert.match(work, /node\.focus\(\{ preventScroll: deskHoldRef\.current \}\)/u);
  // 휴대폰에서는 스테이지가 스크롤 칸이 되면 안 된다: hidden이면 버튼 줄이 화면 아래에 붙지 못한다. 이름과 버튼이 함께 보이는지는 web-desk-hold-audit가 360px에서 잰다.
  assert.match(css, /@media \(max-width: 1023px\) \{\s*\.consoleDesk \.fieldStage:not\(\[data-camera\]\) \{ overflow: clip; \}/u);
  assert.match(work, /showHeld\(panel\.current\);\s*if \(node && !node\.disabled\) node\.focus\(\{ preventScroll: true \}\);/u);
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
  assert.deepEqual(JSON.parse(JSON.stringify(run("abc", { gap: 200 }))), { seen: [], codes: [] }, "three characters typed at human speed are ordinary typing");
  // 리뷰 6: 1~3자라도 스캐너 속도(키 사이 수 ms)로 Enter까지 들어오면 오독 버스트다.
  assert.deepEqual(JSON.parse(JSON.stringify(run("abc", { gap: 5 }))), { seen: ["abc"], codes: [] }, "a fast three-character burst is a misread");
  assert.deepEqual(JSON.parse(JSON.stringify(run("7", { gap: 5 }))), { seen: ["7"], codes: [] }, "a fast single character is a misread");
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
  assert.match(work, /주소의 출입구를 찾을 수 없습니다\. 출입구를 선택하세요\./u);
  assert.match(work, /\{missingDeskId && !deskId \? <StaffNote tone="warn" role="alert">/u);
  assert.doesNotMatch(work, /sessionStorage|localStorage/u, "the field screen keeps nothing in device storage");
});

test("HD4: a bare Enter or Tab right after a scan's terminator (CR+LF, Enter twice) belongs to the same burst", () => {
  const key = (code, timeStamp, char) => ({ key: char ?? code, code, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, timeStamp });
  const seen = [];
  const read = scanner.createScanBuffer(500, (value) => seen.push(value));
  const ticket = "ET:event-1:T-abcdef";
  const CODES = { ":": "Semicolon", "-": "Minus" };
  let at = 1000;
  for (const char of ticket) {
    const code = /[A-Za-z]/.test(char) ? `Key${char.toUpperCase()}` : /[0-9]/.test(char) ? `Digit${char}` : CODES[char];
    read({ ...key(code, at, char), shiftKey: /[A-Z:]/.test(char) });
    at += 5;
  }
  assert.equal(read(key("Enter", at)), ticket, "the scan itself still ends at the first Enter");
  assert.equal(read(key("Enter", at + 8)), null);
  assert.deepEqual(seen, [""], "the suffix Enter is reported so the screen swallows it");
  assert.equal(read(key("Tab", at + 40)), null);
  assert.equal(seen.length, 2, "a suffix Tab is swallowed too");
  // 사람이 한참 뒤에 누른 Enter는 건드리지 않는다.
  assert.equal(read(key("Enter", at + 5000)), null);
  assert.equal(seen.length, 2, "an Enter long after the burst is an ordinary key press");
  assert.match(work, /let misread = false;\s*const read = createScanBuffer\(500, \(\) => \{ misread = true; \}\);/u);
});

test("HD3: every way in is held — name search, code entry, roster rows, waiting arrivals and the camera button", () => {
  // submitTicket로 가는 길마다 막는다: 스캐너 핸들러, 코드 칸 제출, 명단 행. 재시도(retrySame)는 같은 요청을 되풀이할 뿐이라 막지 않는다.
  assert.match(work, /async function onScan\(event: React\.FormEvent\) \{\s*event\.preventDefault\(\);\s*[^\n]*\n\s*if \(deskHoldRef\.current\) \{ refuseHeld\(\); return; \}\s*await submitTicket\(ticket\);/u);
  assert.match(work, /person\.status !== "APPROVED" \|\| deskHold\}\s*aria-label=\{`\$\{person\.name\}[^\n]*\n\s*onClick=\{\(\) => void submitTicket\("", false, person\)\}>/u, "the roster row is off while held (the camera is never mounted during a hold)");
  assert.match(work, /function chooseEntryMode\(next: "scan" \| "roster"\) \{\s*if \(deskHoldRef\.current\) \{ refuseHeld\(\); return; \}/u);
  for (const label of ["코드 입력", "코드 직접 입력", "이름으로 찾기", "명단 찾기", "명단에서 찾기", "카메라 켜기"]) {
    const index = work.indexOf(label);
    assert.ok(index > 0, label);
  }
  assert.match(work, /disabled=\{writeLocked \|\| submitting \|\| deskHold\} onClick=\{\(\) => setSheet\("code"\)\}>코드 직접 입력/u);
  assert.match(work, /disabled=\{scanControlsLocked \|\| submitting \|\| !selectedDesk \|\| deskHold\}[^\n]*onClick=\{\(\) => chooseEntryMode\("roster"\)\}>이름으로 찾기/u);
  assert.match(work, /variant=\{arrivalCard\.arrival \|\| deskHold \? "ghost" : "primary"\}/u, "while held the camera button is never a second orange primary");
  assert.equal((work.match(/onSelect=\{\(id\) => \{ if \(deskHold\) \{ refuseHeld\(\); return; \}/gu) ?? []).length, 3, "all three waiting-arrival lists");
});

test("HD3: a repeated refusal is announced again and plays the bad tone", () => {
  assert.match(work, /setRefusalSeq\(\(value\) => value \+ 1\)/u);
  assert.match(work, /<StaffNote key=\{`notice-\$\{refusalSeq\}`\} tone="warn" role="alert">\{scannerNotice\}<\/StaffNote>/u);
  assert.match(work, /<ScanFeedback key=\{`refused-\$\{refusalSeq\}`\} tone="bad" enabled=\{soundOn\} \/>/u);
});

test("HD2: the primary action takes focus when an automatic print moves the hold step along", () => {
  assert.match(work, /const holdStepKey = deskHold \? `\$\{holdPrint \? "print" : "done"\}\$\{printPending \? "-pending" : ""\}\$\{rewardHold && !prizeWindowOpen \? "-prizes" : ""\}` : "";/u);
  // 안내(거절·단계 문구)는 주 동작 위, 붙어 있는 패널 안에 있다: 스크롤 영역에 두면 패널 밑으로 가려진다.
  assert.match(work, /\{holdRefusalInPanel \? <p key=\{`refusal-\$\{refusalSeq\}`\} className=\{prizeStyles\.holdRefusal\} role="alert">\{scannerNotice\}<\/p> : null\}\s*\{holdNoteInPanel \? <p className=\{prizeStyles\.holdNote\}>\{deskHoldNote\(holdInput\)\}<\/p> : null\}/u);
  assert.match(work, /\{scannerNotice && !holdRefusalInPanel && !prizeWindowOpen \? <StaffNote key=/u, "the page-top notice steps aside so it never pushes the stage down");
  assert.match(work, /<HoldFocus stepKey=\{holdStepKey\} result=\{result\} panel=\{overlayInnerRef\} target=\{nextParticipantRef\} onRelease=\{\(\) => setScannerNotice\(\(current\) => \(current === DESK_HOLD_REFUSED_NOTICE \? "" : current\)\)\} \/>/u, "a child component: hooks after the early returns would change the hook count");
  // 보류 중 보이는 인쇄 상태 줄과 보류 안내 줄이 같은 말을 되풀이하지 않는다.
  assert.match(work, /\{printCurrent && !\(deskHold && printCurrent\.status === "sent"\) \? \(/u);
});

test("DESK-04: a stale ?desk= leaves the desk select visible so the notice has something to act on", () => {
  assert.match(work, /hidden=\{embedded \? Boolean\(selectedDesk\) : activeScope\.desks\.length === 1 && operatorViewer && Boolean\(selectedDesk\)\}/u);
});

test("HD4: a human's quick Tab,Tab or Tab,Enter is never swallowed; only a suffix right after a scan burst is", () => {
  const key = (code, timeStamp, extra = {}) => ({ key: code, code, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, timeStamp, ...extra });
  const run = (events) => {
    const seen = [];
    const read = scanner.createScanBuffer(500, (value) => seen.push(value));
    for (const event of events) read(event);
    return seen;
  };
  assert.deepEqual(run([key("Tab", 1000), key("Tab", 1100)]), [], "Tab,Tab at 100 ms with no burst before it");
  assert.deepEqual(run([key("Tab", 1000), key("Enter", 1120)]), [], "Tab,Enter at 120 ms with no burst before it");
  assert.deepEqual(run([key("Enter", 1000), key("Enter", 1100), key("Enter", 1200)]), [], "a bare Enter never opens the window");
  // 4자 이상 버스트(또는 티켓) 뒤의 접미사는 막고, 접미사 Enter가 창을 늘리지는 않는다.
  const burst = [...("abcd")].map((char, index) => key(`Key${char.toUpperCase()}`, 2000 + index * 5, { key: char }));
  assert.deepEqual(run([...burst, key("Enter", 2030), key("Enter", 2040)]), ["abcd", ""], "CR+LF right after the burst");
  assert.deepEqual(run([...burst, key("Enter", 2030), key("Enter", 2200), key("Enter", 2400)]), ["abcd", ""], "the suffix Enter at 2200 is inside 250 ms of 2030; 2400 is not (a bare Enter does not extend the window)");
  assert.deepEqual(run([...burst, key("Enter", 2030), key("Enter", 2500)]), ["abcd"], "after 250 ms it is an ordinary key");
  // 키를 누르고 있어 생기는 되풀이는 무시한다.
  assert.deepEqual(run([...burst, key("Enter", 2030), key("Enter", 2040, { repeat: true })]), ["abcd"], "auto-repeat is not a suffix");
});

test("HD3: every refusal during a hold uses the panel notice, and a stale one is cleared when the hold ends another way", () => {
  assert.match(work, /if \(deskHold\) refuseHeld\(\);\s*else setScannerNotice\(scanResendWait !== null\s*\? "방금 찍은 티켓은 처리하지 않았습니다\. 앞 사람 처리가 끝나면 다시 찍어 주세요\."\s*: "방금 찍은 티켓은 처리하지 않았습니다\. 화면의 안내를 먼저 끝낸 뒤 다시 찍어 주세요\."\);/u);
  assert.match(work, /useEffect\(\(\) => \{ if \(!stepKey\) onRelease\(\); \}, \[stepKey\]\);/u);
  assert.match(work, /variant=\{deskHold \? "ghost" : "primary"\}\s*className=\{prizeStyles\.scanPrimary\}/u, "the phone camera button is not a second primary while held");
});

test("HD4: auto-repeated Enter/Tab is swallowed while a participant is held, so holding the key cannot click through the steps", () => {
  assert.match(work, /const DESK_HOLD_PANEL = '\[aria-label="스캔 결과 상세"\]\[data-hold\]';/u);
  assert.match(work, /if \(event\.repeat && \(event\.key === "Enter" \|\| event\.key === "Tab"\) && document\.querySelector\(DESK_HOLD_PANEL\)\) \{ event\.preventDefault\(\); return; \}/u);
  assert.match(work, /data-hold=\{deskHold \|\| undefined\}>/u, "the hold panel carries the attribute the key guard looks for");
  assert.match(work, /role="region" aria-label="스캔 결과 상세"/u);
});

// HD7: 한글 입력기가 켜진 채 코드 칸에 찍힌 스캔. 물리 키에서 코드를 되살려 칸의 값과 견준다.
function imeKeys(text, { start = 1000, gap = 8, terminator = "Enter", imeEnter = true } = {}) {
  const symbols = { ":": ["Semicolon", true], "-": ["Minus", false], "_": ["Minus", true], "/": ["Slash", false] };
  const out = [...text].map((char) => {
    const [code, shiftKey] = /[a-z]/i.test(char) ? [`Key${char.toUpperCase()}`, char !== char.toLowerCase()]
      : /[0-9]/.test(char) ? [`Digit${char}`, false] : symbols[char];
    return { key: "Process", code, shiftKey, keyCode: 229, isComposing: true };
  });
  if (terminator) out.push({ key: imeEnter ? "Process" : "Enter", code: terminator, shiftKey: false, keyCode: imeEnter ? 229 : 13, isComposing: imeEnter });
  return out.map((key, index) => ({ ...key, ctrlKey: false, metaKey: false, altKey: false, timeStamp: start + index * gap }));
}
const imeTicket = "ET:event-0ffd:T-aB3_x9";

// 코드 칸 스캔: 버퍼가 알려 주는 속도(maxGap·avgGap)·바로 앞의 느린 입력(stale)과 함께 판단한다.
function fieldScans(events, gapMs = 500) {
  const meta = { maxGap: Infinity, avgGap: Infinity, stale: false };
  const read_ = scanner.createScanBuffer(gapMs, undefined, meta);
  const out = [];
  for (const event of events) {
    const scan = read_(event);
    if (scan !== null) out.push({ scan, meta: { ...meta } });
  }
  return out;
}
const actionOf = (got, value, freeText = false) => scanner.fieldScanAction(got.scan, value, got.meta, freeText);
// 키 사이 간격을 직접 정한 버스트(앞쪽 키 번호부터 간격 배열).
function gapped(text, gaps, { start = 1000, terminator = "Enter" } = {}) {
  const base = imeKeys(text, { terminator });
  let at = start;
  return base.map((key, index) => { if (index > 0) at += gaps[(index - 1) % gaps.length]; return { ...key, timeStamp: at }; });
}

test("HD7: a Hangul-mode scan in a focused code field is rebuilt from the keys and differs from the field value", () => {
  const got = fieldScans(imeKeys(imeTicket));
  assert.equal(got.length, 1, "one scan, uppercase and symbols intact");
  assert.equal(got[0].scan, imeTicket);
  assert.ok(got[0].meta.avgGap <= scanner.FAST_KEY_GAP_MS && got[0].meta.maxGap <= scanner.SCAN_MAX_GAP_MS && !got[0].meta.stale);
  assert.equal(actionOf(got[0], "ㄸㅆ:ㄷㅍ둣-0ㄹㄹㅇ"), "intercept");
  assert.equal(actionOf(got[0], ""), "intercept");
  assert.equal(actionOf(got[0], imeTicket), "native", "English mode: the normal form submit stays, no double submit");
  assert.equal(scanner.fieldScanAction(null, "anything", got[0].meta), "none");
  // 이름 검색은 자유 입력이라 영문 상태(값이 코드와 같음)에서도 가로채 검색어를 비운다.
  assert.equal(actionOf(got[0], imeTicket, true), "intercept");
});

test("HD7: an English-mode Tab-terminated scan also ends the burst and is left to the field when the value already matches", () => {
  const got = fieldScans(imeKeys(imeTicket, { terminator: "Tab" }).map((key) => ({ ...key, key: key.code === "Tab" ? "Tab" : key.key })));
  assert.equal(got.length, 1);
  assert.equal(actionOf(got[0], imeTicket), "native", "English mode: the field holds the ticket, so Tab is not intercepted");
  assert.equal(actionOf(got[0], "ㄸㅆ"), "intercept", "Hangul mode: Tab is intercepted and the ticket is sent once");
});

test("HD7: Enter that is IME-composing (229) still ends the burst; a second Enter after it does not make a second scan", () => {
  const events = imeKeys(imeTicket);
  const last = events[events.length - 1];
  const second = { ...last, key: "Enter", keyCode: 13, isComposing: false, timeStamp: last.timeStamp + 5 };
  assert.equal(fieldScans([...events, second]).length, 1);
});

test("HD7: scanner speed means a fast average with a tolerated outlier; steady human typing is left to the field", () => {
  // 블루투스 스캐너·타임스탬프 흔들림: 대부분 8ms인데 한두 번 60~120ms가 끼어도 스캐너다.
  for (const gaps of [[8, 8, 8, 8, 8, 8, 8, 60], [8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 120], [8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 100, 8, 8, 70]]) {
    const got = fieldScans(gapped(imeTicket, gaps));
    assert.equal(got.length, 1);
    assert.equal(actionOf(got[0], "ㅁㅁㅁ"), "intercept", `outliers ${gaps.filter((g) => g > 40)} still count as a scanner`);
  }
  // 사람: 키당 100ms 안팎이 계속되면 평균이 느리다. 150ms 넘는 한 번의 멈춤도 사람이다.
  for (const gaps of [[100], [150], [60], [8, 8, 8, 200]]) {
    const got = fieldScans(gapped(imeTicket, gaps));
    assert.equal(got.length, 1, "the buffer still reads it as a burst");
    assert.equal(actionOf(got[0], "ㅁㅁㅁ"), "native", `${gaps} ms is a person`);
  }
  assert.deepEqual(fieldScans(imeKeys("hong", { gap: 700 })), []);
  assert.deepEqual(fieldScans(imeKeys("T-12", { gap: 8 })), [], "too short");
});

test("HD7: typing that was interrupted just before the burst is protected, older leftovers are not", () => {
  // 사람이 `ET:event-…:`를 치다 0.5초 넘게 멈추고, 이어서 `T-…`를 빠르게 쳐도 앞부분이 바로 앞에 버려졌으므로 스캔으로 보지 않는다.
  const head = imeKeys("ET:event-0ffd:", { terminator: null });
  const tail = imeKeys("T-aB3_x9", { start: 2400 });
  const partial = fieldScans([...head, ...tail]);
  assert.equal(partial.length, 1);
  assert.equal(partial[0].scan, "T-aB3_x9");
  assert.equal(partial[0].meta.stale, true);
  assert.equal(actionOf(partial[0], "ET:event-0ffd:T-aB3_x9"), "native");
  assert.equal(actionOf(partial[0], "ET:event-0ffd:T-aB3_x9", true), "intercept", "the name search ignores stale: a fast ticket-shaped burst there is always a scan");
  // 한글 이름을 치고(Enter·Backspace 없이) 1분 뒤 같은 칸에서 진짜 스캔: 이름은 오래전 일이라 막지 않는다.
  const name = imeKeys("honggildong", { terminator: null }).map((key, index) => ({ ...key, timeStamp: 1000 + index * 150 }));
  const later = fieldScans([...name, ...imeKeys(imeTicket, { start: 61000 })]);
  assert.equal(later.length, 1);
  assert.equal(later[0].meta.stale, false, "typed a minute earlier, so not stale");
  assert.equal(actionOf(later[0], "ㅎㅗㅇ"), "intercept");
  // 다음 스캔은 다시 정상이고, 칸이 바뀌면(reset) 남은 글자는 버려진다.
  const next = fieldScans([...head, ...tail, ...imeKeys(imeTicket, { start: 9000 })]);
  assert.equal(next[1].scan, imeTicket);
  assert.equal(next[1].meta.stale, false);
  const meta = { maxGap: Infinity, avgGap: Infinity, stale: false };
  const read_ = scanner.createScanBuffer(500, undefined, meta);
  for (const key of head) read_(key);
  read_.reset();
  const after = imeKeys(imeTicket, { start: 1200 }).map(read_).filter((v) => v !== null);
  assert.deepEqual([...after], [imeTicket]);
  assert.equal(meta.stale, false, "reset forgets the half-typed text");
});

test("HD7: the screen feeds the code fields and the name search to the buffer, guards like the global scan, and swallows the IME tail", () => {
  assert.match(work, /SCAN_FIELDS = new Set\(\["staff-ticket", "reward-lookup-ticket", "staff-manual-search"\]\)/u);
  assert.match(work, /fieldScanAction\(scan, target\.value, fieldMeta, target\.id === "staff-manual-search"\)/u);
  assert.match(work, /SUFFIX_GAP_MS\) \{ event\.preventDefault\(\)/u, "the second Enter of the same scan is swallowed");
  assert.match(work, /target\.blur\(\);\s*target\.focus\(\);/u, "composition is committed first, and focus returns so the result moves it to the primary button");
  assert.match(work, /addEventListener\("focusin", onFocusIn, true\)[\s\S]*?readField\.reset\(\)|readField\.reset\(\)[\s\S]*?"focusin"/u, "the buffer is emptied when focus enters a field");
  // 늦게 확정되는 한글: 가로챈 직후 세 칸의 onChange는 무시한다.
  assert.equal((work.match(/lateImeInput\(\)/gu) ?? []).length, 4, "the definition plus one guard in each of the three field onChange handlers");
  // 전역 스캔과 같은 거절(스캐너 처리·보류·준비 안 됨·영수증 확인·경품 요청)을 쓴다.
  assert.match(work, /function onScannerCode\(code: string\) \{\s*if \(selfBooth\) return;\s*if \(scanRefused\(\)\) return;/u);
  const refused = work.slice(work.indexOf("function scanRefused"), work.indexOf("function onFieldScan"));
  for (const guard of ["receiptRefreshRef.current", "rewardRequestRef.current", "pendingScanRef.current", "scanBusyRef.current", "deskHold", "!ready"]) assert.ok(refused.includes(guard), `refused while ${guard}`);
  assert.match(work, /function onFieldScan[\s\S]*?if \(scanRefused\(\)\) \{[\s\S]*?setTicket\(""\)[\s\S]*?return;\s*\}[\s\S]*?setTicket\(code\);\s*void submitTicket\(code\)/u, "the field only shows the ticket when a submit really starts");
  assert.match(work, /fieldId === "staff-manual-search"\) \{[\s\S]*?onScannerCode\(code\);\s*setManualQuery\(""\)/u);
  assert.match(work, /rewardLookupRefused\(\)\) \{\s*setScannerNotice[\s\S]*?setRewardLookupTicket\(""\)[\s\S]*?loadRewards\(\{ ticket: code\.trim\(\) \}\)/u);
  // 사유 칸은 그대로 자기 입력을 지킨다.
  assert.match(work, /target\.id === "staff-reentry-reason" \|\| target\.id === "correct-reason"/u);
});

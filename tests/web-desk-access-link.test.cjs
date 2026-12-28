"use strict";

// 데스크 전용 접속 주소 (현장 장비 기획서 DESK-01·02, HT01; docs/design-decisions.md HD5).
// 주소 모양, 스태프 동결 경계(/staff·enterHref 금지), 참가자 QR과 구분되는 접속 QR 틀을 확인한다.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("../apps/web/node_modules/typescript");

const root = path.join(__dirname, "..");
const dir = "apps/web/app/console/events/[id]/operations";
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
function load(file) {
  const js = ts.transpileModule(read(file), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
  const sandbox = { exports: {}, URL, require: (name) => { throw new Error(`unexpected import ${name}`); } };
  vm.runInNewContext(js, sandbox);
  return sandbox.exports;
}
const access = load(`${dir}/desk-access.ts`);
const flow = read(`${dir}/GateFlow.tsx`);
const home = read(`${dir}/GateHome.tsx`);
const link = flow.slice(flow.indexOf("function OtherDevice("), flow.indexOf("type Step ="));
const qr = read("apps/web/app/console/console-ui/StepLink.tsx");

test("HD5: the address is the console operations page with ?desk= and the confirmed direction", () => {
  assert.equal(access.deskAccessUrl("https://app.example.test", "ev-1", { id: "desk-9", action: "IN" }),
    "https://app.example.test/console/events/ev-1/operations?desk=desk-9&as=IN");
  assert.equal(access.deskAccessUrl("https://app.example.test/", "ev-1", { id: "desk-9", action: "OUT" }),
    "https://app.example.test/console/events/ev-1/operations?desk=desk-9&as=OUT", "a trailing slash on the base is dropped");
  // 특수문자가 든 id도 한 값으로 들어간다.
  const odd = new URL(access.deskAccessUrl("https://x.test", "e v", { id: "a&b=c", action: "IN" }));
  assert.equal(odd.searchParams.get("desk"), "a&b=c");
  assert.equal(odd.pathname, "/console/events/e%20v/operations");
  assert.throws(() => access.deskAccessUrl("https://x.test", "ev", { id: "d" }), /direction/u, "no address without a confirmed direction");
  for (const url of [access.deskAccessUrl("https://x.test", "ev", { id: "d", action: "IN" })]) {
    assert.doesNotMatch(url, /\/staff|enterHref|ticket=|ET:|\/arrive/u, "never a staff, ticket or attendee link");
  }
});

test("HD5: only a running IN or OUT desk offers the address", () => {
  const eligible = access.deskAccessEligible;
  assert.equal(eligible({ id: "d", action: "IN", open: true }), true);
  assert.equal(eligible({ id: "d", action: "OUT" }), true);
  assert.equal(eligible({ id: "d", action: "IN", open: false }), false, "a stopped desk shows none");
  assert.equal(eligible({ id: "d", action: "IN", open: true, deletedAt: "2026-12-16T00:00:00Z" }), false);
  assert.equal(eligible({ id: "d", action: "", open: true }), false);
  assert.equal(eligible({ id: "d", action: "STAMP", open: true }), false);
});

test("HD5: the window says it is operators only, so it is not mistaken for the attendee poster", () => {
  assert.equal(access.DESK_ACCESS_BANNER, "운영자 전용 · 로그인 필요 · 참가자 티켓 아님");
  assert.match(link, /\{DESK_ACCESS_BANNER\}/u);
  assert.match(link, /이 주소를 열고 로그인하면/u);
  assert.match(link, /useCopyAction\(url, "주소 복사", setError\)/u);
  assert.match(link, /운영자 접속 QR/u);
  assert.match(qr, /<QRCode value=\{url\}[^>]*bgColor="#ffffff"/u, "the QR sits on white so a phone camera can read it");
});

test("DESK-01/H2: the setup screen links the desk only through the console path (staff freeze stays)", () => {
  // v1.2 (2026-12-17): /booths/staff is a console route that comments may name; the frozen /staff screen is what stays unlinked, so comments are not code.
  const code = (source) => source.split("\n").filter((line) => !/^\s*(\/\/|\*|\/\*)/u.test(line)).join("\n");
  for (const [name, source] of [["GateFlow", flow], ["desk-access", read(`${dir}/desk-access.ts`)], ["GateHome", home]]) {
    assert.doesNotMatch(code(source), /\/staff[`"/]/u, `${name} has no /staff link`);
    assert.doesNotMatch(source, /enterHref=/u, `${name} has no enterHref`);
    assert.doesNotMatch(source, /로그인 주소/u, `${name} has no login address copy`);
  }
  // 받는 중인 출입구에서, 행사 준비·진행 중에만, 받을 권한이 있는 사람에게만 보인다.
  assert.match(home, /add\(can\("check\.scan"\) && !problem && \(facts\.stage === "READY" \|\| facts\.stage === "LIVE"\) && deskAccessEligible\(gate\), "device", "다른 기기에서 열기"/u);
  // 참가자 안내판과 달리 인쇄하지 않는다: 접속 주소는 종이로 붙이는 물건이 아니다.
  assert.doesNotMatch(link, /window\.print|createPortal/u);
});

test("DESK-03: the address carries no secret and no device identity", () => {
  assert.doesNotMatch(link, /localStorage|sessionStorage|document\.cookie/u);
  assert.doesNotMatch(link, /token|password|secret/iu);
});

test("DESK-03: a STAFF viewer runs the embedded desk only for desks assigned to it, and cannot switch direction", () => {
  const entry = read(`${dir}/EntryHome.tsx`);
  assert.match(entry, /const staffViewer = viewer\.role === "STAFF";/u);
  assert.match(entry, /item\.type === "DESK" && item\.accountId === viewer\.id/u);
  assert.match(entry, /\(!staffViewer \|\| assignedDeskIds\.has\(text\(desk\.id\)\)\)/u, "a staff account sees only its assigned desks");
  assert.match(entry, /canRun: staffViewer \? desks\.some\(\(desk\) => desk\.open && \(desk\.action === "IN" \|\| desk\.action === "OUT"\)\) : may\("check\.scan"\)/u);
  // 이 변경은 설정 권한을 주지 않는다: 데스크·행사 설정과 현장 등록은 여전히 운영자 권한(canWriteEvent)으로만 열린다.
  assert.match(entry, /canStart: may\("event\.stage"\), canPrepare: may\("desk\.save"\), canRegister: may\("participant\.create"\)/u);
  const work = read("apps/web/app/staff/StaffEventWork.tsx");
  assert.match(work, /if \(!desk \|\| switching \|\| writeLocked \|\| !operatorViewer\) return;/u);
  assert.match(work, /\{activeTask === "desk" && selectedDesk && !directionReview && operatorViewer \? \(\s*<div className=\{prizeStyles\.modeSwitch\}/u, "only an operator account is offered the direction switch");
  // v1.2 (2026-12-17): the 현장 관리 tab row (OnsiteViewSwitch and its placeholder, HD5) is gone: the other 현장 screens are menu rows of their own, so the
  // 입장·퇴장 현황 header draws no tab row for any role and a staff account never sees a tab that leads past its desk.
  assert.doesNotMatch(entry, /OnsiteViewSwitch|titleSwitch=/u, "the desk header has no tab row");
  assert.doesNotMatch(read("apps/web/app/console/console-ui/ConsoleViewSwitch.tsx"), /OnsiteViewSwitch/u);
  assert.doesNotMatch(entry, /enterHref|href=[{"`]\/staff/u, "the console path never links the frozen /staff screen");
});

test("DESK-03: when copying fails the address stays on screen and the window says to pick it by hand", () => {
  assert.match(qr, /<p className=\{styles\.url\}>\{url \|\|/u);
  assert.match(qr, /복사하지 못했습니다\. 주소를 직접 골라 복사해 주세요\./u);
});

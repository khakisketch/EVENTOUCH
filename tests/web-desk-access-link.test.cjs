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
const link = read(`${dir}/DeskAccessLink.tsx`);
const css = read(`${dir}/desk-access-link.module.css`);
const ops = read(`${dir}/OperationsWorkspace.tsx`);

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

test("HD5: the QR dialog says it is operators only and is framed unlike the attendee QRs", () => {
  assert.equal(access.DESK_ACCESS_BANNER, "운영자 전용 · 로그인 필요 · 참가자 티켓 아님");
  assert.match(link, /DESK_ACCESS_BANNER/u);
  assert.match(link, /주소 복사/u);
  assert.match(link, />접속 QR</u);
  assert.match(css, /\.frame\s*\{[^}]*border:\s*2px dashed/su, "a dashed frame, unlike the solid attendee poster");
  assert.match(css, /\.banner\s*\{[^}]*border:\s*1px dashed/su);
  assert.match(css, /word-break:\s*keep-all/u);
  // 색은 토큰만. QR 바탕도 색상 코드 대신 흰 종이 토큰(--paper)을 쓴다(web-design-tokens-guard).
  const hex = [...css.matchAll(/#[0-9a-fA-F]{3,8}\b/gu)].map((match) => match[0].toLowerCase());
  assert.deepEqual(hex, []);
  assert.match(css, /\.qr\s*\{[^}]*background:\s*var\(--paper\)/su, "the QR sits on the white paper token so a phone camera can read it");
});

test("DESK-01/H2: the setup screen links the desk only through the console path (staff freeze stays)", () => {
  for (const [name, source] of [["DeskAccessLink", link], ["desk-access", read(`${dir}/desk-access.ts`)], ["OperationsWorkspace", ops]]) {
    assert.doesNotMatch(source, /\/staff[`"/]/u, `${name} has no /staff link`);
    assert.doesNotMatch(source, /enterHref=/u, `${name} has no enterHref`);
    assert.doesNotMatch(source, /로그인 주소/u, `${name} has no login address copy`);
  }
  // 슬롯은 가동 중인 입장·퇴장 데스크에만 채워진다.
  assert.match(ops, /access=\{desk && \(state\.stage === "READY" \|\| state\.stage === "LIVE"\) && deskAccessEligible\(desk\) && \(desk\.action === "IN" \|\| desk\.action === "OUT"\) \? \(/u);
  assert.match(ops, /<DeskAccessLink eventId=\{eventId\} deskId=\{desk\.id\}/u);
  assert.match(ops, /\{poster\}\s*\{access\}/u, "it sits right under the attendee poster, in its own box");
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
  assert.match(work, /if \(!desk \|\| desk\.action === next \|\| switching \|\| writeLocked \|\| !operatorViewer\) return;/u);
  assert.match(work, /!operatorViewer \? \(\s*\/\/[^\n]*\n\s*<span \/>\s*\) : \(/u, "one direction line only: the staff hint sentence");
  assert.match(entry, /titleSwitch=\{\(snapshot \? !snapshot\.staff : shellStaff === false\) \? <OnsiteViewSwitch/u, "the tabs show only to a viewer known to be a non-staff role: the snapshot first, else the shell's account role (operators keep them while loading or failed)");
  assert.match(entry, /const \{ staffViewer: shellStaff \} = useContext\(ConsoleViewContext\);/u);
  assert.match(entry, /!snapshot && shellStaff === null \? <OnsiteViewSwitchPlaceholder \/>/u, "HD5: a label-free placeholder holds the tab row's place while the role is unknown, so nothing moves when the operator's tabs arrive");
  assert.match(read("apps/web/app/console/console-ui/ConsoleViewSwitch.tsx"), /export function OnsiteViewSwitchPlaceholder\(\) \{[\s\S]*?data-console-view-switch=""[\s\S]*?inert aria-hidden="true"[\s\S]*?&nbsp;/u);
  assert.match(read("apps/web/app/console/ConsoleShell.tsx"), /const staffViewer = shellData \? shellData\.role === "STAFF" : null;/u);
  assert.doesNotMatch(entry, /enterHref|href=[{"`]\/staff/u, "the console path never links the frozen /staff screen");
});

test("DESK-03: the access link keeps its copy fallback inside the QR drawer and names who can sign in", () => {
  assert.match(link, /\{manual && !qrOpen \? manualField :/u);
  assert.match(link, /\{manual \? manualField : null\}/u, "the selectable address also shows inside the drawer");
  assert.match(link, /현장 운영 권한이 있는 운영자 계정이나 이 데스크에 배정된 스태프 계정/u);
});

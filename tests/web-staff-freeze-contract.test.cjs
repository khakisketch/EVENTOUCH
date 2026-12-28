'use strict';

// 2026-12-02 staff-scope freeze (docs/design-decisions.md H1 to H7).
//
// The staff-only scope is frozen, not deleted: the ways to START staff work
// from the console are hidden, while the server rules, the /staff screens,
// the shared 현장 관리 receiving screen, existing STAFF accounts and the
// login routing stay exactly as they were. This file pins both halves.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');
const APP = 'apps/web/app';
const TEAM = () => read(`${APP}/console/team/TeamWorkspace.tsx`);
const OPS = () => read(`${APP}/console/events/[id]/operations/OperationsWorkspace.tsx`);
const PARTS = () => read(`${APP}/console/events/[id]/operations/LocationParts.tsx`);

test('H1: team no longer offers 현장 스태프 for new people or filters, and keeps existing STAFF rows', () => {
  const team = TEAM();
  // The invitation role list: owner and member only.
  const invite = team.slice(team.indexOf('<option value="AGENCY">조직 소유자</option>'));
  assert.match(invite.slice(0, 200), /<option value="MANAGER">조직 구성원<\/option>\s*<\/select>/u, 'the invite role list ends after 조직 구성원');
  assert.doesNotMatch(team, /<option value="STAFF">/u);
  assert.doesNotMatch(team, /현장 스태프는 배정된 행사의 입장 확인 화면만 사용합니다/u, 'no invite note for the hidden role');
  assert.doesNotMatch(team, /\{role === "STAFF" \?/u);
  // The filter pills: owner and member roles only.
  assert.match(team, /\(\["AGENCY", "MANAGER"\] as const\)\.map\(\(role\) => \{/u, 'no 현장 스태프 filter pill');
  assert.doesNotMatch(team, /\(\["AGENCY", "MANAGER", "STAFF"\] as const\)\.map\(\(role\) => \{/u);
  // The drawer has no 현장 배정 section and the panel is never rendered.
  assert.doesNotMatch(team, /<StaffAssignmentPanel /u);
  assert.doesNotMatch(team, /member-assign-heading|현장 배정<\/h3>/u);
  // Role change: 현장 스태프 only as the current role of an existing STAFF account; no hint towards the hidden assignment.
  assert.match(team, /\.filter\(\(scope\) => scope !== "STAFF" \|\| account\.role === "STAFF"\)/u);
  assert.doesNotMatch(team, /roleDraft === "STAFF"|‘현장 배정’/u);
  // Existing STAFF accounts are still listed under 전체, named and coloured as before.
  assert.match(team, /if \(role === "STAFF"\) return "현장 스태프";/u, 'the role keeps its name');
  assert.match(team, /peopleFilter === "all" \? true/u, '전체 lists every account, STAFF included');
  assert.match(team, /STAFF: "ok" \}/u, 'the staff pill keeps its green tone');
  assert.match(team, /STAFF: "현장에서 스캔·경품 지급만 합니다\.",/u, 'an existing staff member keeps a role note, without the assignment pointer');
  assert.doesNotMatch(team, /행사 배정이 필요합니다/u);
});

test('H2/H4: the setup screen hides staff entries, /staff links and the login address', () => {
  const ops = OPS();
  const parts = PARTS();
  for (const gone of [/id="ops-staff-assign"/u, /headingId="ops-staff"/u, /휴대폰 스태프/u, /스태프 로그인/u, /스태프 초대하기/u, /로그인 주소/u,
    /(?<!booths)\/staff[`"/]/u, /enterHref=/u, /copyStaffLink|staffLinkCopied/u, /에 스태프 배정/u, /데스크·스태프 배정 변경/u, /배정된 스태프 없음|담당 없음/u]) {
    assert.doesNotMatch(ops, gone, `hidden in the setup screen: ${gone}`);
  }
  assert.doesNotMatch(parts, /휴대폰 스태프 없음/u);
  assert.doesNotMatch(ops, /설정 3단계/u, 'the setup fold counts the two visible steps');
  assert.doesNotMatch(ops, /이 기기에서 열기/u, 'no copy points to the hidden desk-card link');
  assert.match(ops, /<b>이 기기<\/b>: 위쪽 &lsquo;접수 화면으로&rsquo;를 눌러 데스크를 열고 처리합니다\./u, 'the scan step sends operators to the receiving screen');
  assert.match(ops, /<b>설정 2단계<\/b>/u);
  assert.match(ops, / · 데스크 만들기, 입장 처리/u, 'the folded description no longer names 휴대폰 스태프');
  // What stays: the desk and booth setup, the receiving-screen link, the retained dialog code and command path.
  for (const id of ['ops-desks', 'ops-scan', 'ops-booths', 'ops-booth-mode', 'ops-booth-map']) assert.match(ops, new RegExp(`headingId="${id}"`, 'u'));
  assert.match(ops, /function AssignDialog|<AssignDialog/u, 'the assignment dialog code is kept');
  assert.match(ops, /"staff\.assign", "staff\.unassign"/u, 'the staff commands stay registered');
  // An existing assignment is shown on rows and in the dialog; H9 keeps only the 해제 control there.
  assert.match(ops, /<StaffFaces staff=\{\[person\]\} \/>/u);
  assert.match(ops, /aria-label=\{`\$\{person\.name\} 배정 해제`\}[\s\S]{0,120}onClick=\{\(\) => onRelease\(person\.assignmentId\)\}[\s\S]{0,40}>\s*해제\s*</u, 'release stays for an existing assignment');
  assert.match(ops, /onRelease=\{\(assignmentId\) => confirmAction\.ask\(\{[^\n]*run: \(\) => \{ void runCommand\("staff\.unassign", \{ id: assignmentId \}, "배정을 해제했습니다\."\); \} \}\)\}/u, 'release asks in a popup first' );
  assert.doesNotMatch(ops, /담당 추가|onAdd=|assignableTargets/u, 'no way to add an assignment');
  assert.doesNotMatch(ops, /setAssignPreset\(\{/u, 'nothing opens the dialog with a preset any more');
  assert.doesNotMatch(ops, /<>\s*\{receiveLink\}\s*<\/>/u, 'a lone link needs no fragment');
});

test('H4: the /staff screens, shared receiving components and login routing are untouched', () => {
  assert.ok(fs.existsSync(path.join(ROOT, APP, 'staff', 'StaffEventWork.tsx')), '/staff work screen stays');
  assert.ok(fs.existsSync(path.join(ROOT, APP, 'staff', 'DeskArrivals.tsx')), 'DeskArrivals stays');
  assert.ok(fs.existsSync(path.join(ROOT, APP, 'staff', 'page.tsx')), '/staff route stays');
  const entry = read(`${APP}/console/events/[id]/operations/EntryHome.tsx`);
  assert.match(entry, /import StaffEventWork from "..\/..\/..\/..\/staff\/StaffEventWork";/u, 'the console receiving screen still shares the staff work screen');
  assert.match(entry, /import \{ sendDeskCommand \} from "..\/..\/..\/..\/staff\/DeskArrivals";/u);
  assert.match(entry, /접수 설정/u, 'the setup link no longer names staff');
  assert.doesNotMatch(entry, /스태프 설정/u);
  assert.doesNotMatch(read(`${APP}/staff/StaffEventWork.tsx`), /스태프 설정/u, 'H10: the embedded setup links name no staff');
  // Login keeps routing STAFF accounts to /staff.
  const redirect = read(`${APP}/auth-redirect.ts`);
  assert.match(redirect, /\/staff/u);
  assert.match(read(`${APP}/login/LoginForm.tsx`), /STAFF/u);
  assert.match(read(`${APP}/page.tsx`), /STAFF[\s\S]{0,200}\/staff/u);
  assert.match(read(`${APP}/console/ConsoleShell.tsx`), /workingContext\.role === "STAFF" && !eventId\) \{ router\.replace\("\/staff"\)/u);
});

test('H5: menu search words, help text and the design contracts carry the freeze', () => {
  const nav = read(`${APP}/console/console-navigation.ts`);
  const line = nav.split('\n').find((entry) => entry.includes('출입 관리 체크인')) ?? '';
  assert.ok(line, 'the 현장 관리 search words are present');
  assert.doesNotMatch(line, /스태프/u);
  // v1.2 (2026-12-17): the booths are their own menu rows, so this row's search words keep the desk words only.
  assert.match(line, /데스크 현장 운영/u);
  const help = read(`${APP}/help/page.tsx`);
  assert.doesNotMatch(help, /스태프/u, 'help names no staff entry');
  for (const doc of ['DESIGN.md', 'UX-CONTRACT.md']) {
    assert.match(read(doc), /2026-12-02 보류: 스태프 전용 입구는 MVP 밖, 입퇴장은 콘솔 현장 관리로/u, `${doc} carries the deferral paragraph`);
  }
  assert.doesNotMatch(read('UX-CONTRACT.md'), /휴대폰 스태프를 따로 둘 때만 배정/u);
});

test('H3: the booth default is a creation-template change only', () => {
  const state = read('server/state.js');
  assert.match(state, /JSON\.stringify\(\{ \.\.\.emptyWorkspace\(\), defaultHomeBanner: 'neutral', stampMode: 'SELF' \}\)/u, 'new events store SELF');
  const base = state.slice(state.indexOf('function emptyWorkspace()'), state.indexOf('function normalizeEvent('));
  assert.match(base, /stampMode: 'STAFF'/u, 'the shared default stays STAFF, so old rows without a stored mode do not change');
  assert.equal((state.match(/stampMode: 'SELF'/g) ?? []).length, 1, 'SELF appears only in the creation template');
  // The attendee-facing reader keeps the historical reading as well.
  assert.match(read('server/public-events.js'), /source\.stampMode === 'SELF' \? 'SELF' : 'STAFF'/u);
  // The mode screen keeps both choices and both explanations.
  const ops = OPS();
  assert.match(ops, /참가자가 부스 QR을 직접 스캔합니다\. 부스마다 QR을 붙여 주세요\./u);
  assert.match(ops, /스태프가 참가자 티켓을 확인해 처리합니다\. 운영자는 접수 화면에서 직접 처리합니다\./u, 'H8: the STAFF hint no longer promises an assignment screen');
  assert.doesNotMatch(ops, /부스 배정이 필요합니다/u);
  assert.match(ops, /requestStampMode\("STAFF"\)/u);
  assert.match(ops, /requestStampMode\("SELF"\)/u);
});

test('H8: the console receiving screen offers 부스 only for STAFF-mode booths; /staff and SELF events keep their behavior', () => {
  const work = read(`${APP}/staff/StaffEventWork.tsx`);
  const css = read(`${APP}/staff/staff-event-work.module.css`);
  // The choice exists only in the embedded (console) branch, with desks and booths both present and STAFF mode.
  assert.match(work, /const embeddedBoothChoice = Boolean\(embedded\) && hasDeskWork && hasBoothWork && activeScope\.stampMode === "STAFF";/u);
  assert.match(work, /const activeTask: "desk" \| "booth" = embedded && hasDeskWork && !\(embeddedBoothChoice && task === "booth"\) \? "desk" :\n\s+task === "booth" && hasBoothWork \? "booth" : hasDeskWork \? "desk" : "booth";/u,
    'embedded stays on the desk unless the operator picked 부스 in a STAFF event; the non-embedded expression is the old one');
  // The embedded switch is its own control; the staff-screen switch keeps its exact condition.
  assert.match(work, /\{embeddedBoothChoice \? \(\s*<div className=\{prizeStyles\.consoleTask\} role="group" aria-label="업무 종류">/u);
  assert.match(work, /\{hasDeskWork && hasBoothWork && !embedded \? \(\s*<div className=\{`staff-task-switch \$\{prizeStyles\.taskSwitch\}`\} role="group" aria-label="업무 종류">/u);
  assert.match(css, /\.consoleTask \{[^}]*grid-template-columns: 1fr 1fr/u);
  // A refresh that ends the choice (SELF now, or no booths) sends the work back to the desk, so exits and arrivals follow it.
  assert.match(work, /if \(scope\.stampMode !== "STAFF" \|\| !scope\.booths\.length\) setTask\("desk"\);/u);
  // Desk-only console controls do not show while 부스 is active.
  for (const desk of [
    /\{activeTask === "desk" && selectedDesk && !directionReview \? \(/u,
    /\{activeTask === "desk" && multiPlace && selectedDesk \?/u,
    /\{activeTask === "desk" \? \(\s*<ProductButton[\s\S]{0,320}이름으로 찾기/u,
    /\{activeTask === "desk" && selectedDesk \? \(\s*<DeskPoster/u,
    /\{activeTask === "desk" && !isExitDesk && selectedDesk && selectedDesk\.nametag !== false \? \(\s*<label className=\{prizeStyles\.barToggle\}>/u,
    /\{activeTask === "desk" && activeScope\.desks\.length > 1 \? \(/u,
  ]) assert.match(work, desk, `desk-only control is gated: ${desk}`);
  // The desk-only machinery keys off the desk task: exits/arrivals use `task`, the F2/F3 shortcuts use deskKeys, the draft guard is generic.
  // Arrival P0 (2026-12-03): the mounted DeskKeys also wait for the arrival gate and an operator-confirmed card.
  assert.match(work, /const exitsOn = Boolean\(embedded\) && task === "desk" &&/u);
  // 2026-12-16 HD1 (docs/design-decisions.md): the shortcuts also stay off while a desk-mode result is held.
  assert.match(work, /const deskKeys = laptop && activeTask === "desk" && !sheet && !phoneLinkOpen && !deskHold;/u);
  assert.match(work, /<DeskKeys enabled=\{deskKeys && arrivalActionable\(\) && !switchedUnconfirmed\} handlers=\{\{/u);
  assert.match(work, /F3: canSwitchDirection && !arrivalBusy \? \(\) => void switchDirection\(selectedDesk\?\.action === "OUT" \? "IN" : "OUT"\) : undefined/u,
    "F3 keeps the desk direction switch while only the arrival move is gated");
  assert.match(work, /useConsoleDraftGuard\(Boolean\(embedded\) && \(\(result\.kind === "failed" && Boolean\(result\.uncertain\)\) \|\| correctUnknown\)/u, 'an unconfirmed booth write also blocks leaving');
});

test('H6/H8: a console operator gets every booth in scope without any assignment, for booth.visit only', () => {
  const scope = read(`${APP}/staff/staff-scope.ts`);
  assert.match(scope, /places\.map\(\(place\) => \(\{ id: `operator:\$\{place\.id\}`, type, targetId: place\.id \}\)\)/u);
  assert.match(scope, /\? \(may\("booth\.visit"\) && stampOn \? asOperator\("BOOTH", booths\) : \[\]\)/u, 'booths need the booth grant and the stamp feature');
  assert.match(scope, /\? \(may\("check\.scan"\) \? asOperator\("DESK", desks\) : \[\]\)/u);
  assert.match(scope, /stampMode: workspace\.stampMode === "SELF" \? "SELF" : "STAFF",/u);
  // The server side (a booth.visit from an operator with no assignment) is pinned by tests/server-booth-default-mode.test.cjs (DB).
  assert.match(read('tests/server-booth-default-mode.test.cjs'), /booth\.visit[\s\S]{0,400}no assignment was created or needed/u);
});

test('H9: a stale ?assignAccount= address opens no dialog, writes nothing and only says so', () => {
  const ops = OPS();
  const start = ops.indexOf('// Team -> operations handoff (frozen 2026-12-02, H9)');
  assert.ok(start > 0, 'the hand-off effect carries the freeze note');
  const effect = ops.slice(start, ops.indexOf('// Draft-guard dirty state', start));
  assert.match(effect, /window\.history\.replaceState\(null, "", next\);/u, 'the param is still removed from the address');
  assert.match(effect, /setAssignHandoffNotice\("지금은 현장 스태프 배정을 제공하지 않습니다\."\);/u);
  assert.doesNotMatch(effect, /setAssignOpen|setAssignPreset|\.focus\(|runCommand/u, 'no dialog, no focus move, no write');
  // The setup view still opens for that address, so the notice is on screen.
  assert.match(read(`${APP}/console/events/[id]/operations/EntryHome.tsx`), /query\.has\("assignAccount"\)/u);
  // The audit that drives the real address expects the notice, not the dialog.
  const audit = read('scripts/web-round-next-handoff-audit.cjs');
  assert.match(audit, /지금은 현장 스태프 배정을 제공하지 않습니다\./u);
  assert.doesNotMatch(audit, /getByRole\('dialog', \{ name: '스태프 배정'/u);
});

test('H10: the live (보류) screen hides its /staff link, and the row chevron keeps the last column', () => {
  assert.doesNotMatch(read(`${APP}/console/events/[id]/live/LiveWorkspace.tsx`), /href="\/staff"/u);
  assert.match(read(`${APP}/console/events/[id]/operations/operations.module.css`), /\.locationChevron \{ grid-column: 4;/u);
});

// v1.2 (2026-12-17): the 행사 운영 switch (접수·입장 | 프로그램 | 부스 | 경품 지급) is gone, so no switch is `roomy` today; the 44px option and the
// 36px rule for every other switch stay, and DESIGN.md keeps the exception for a desk switch that may return.
test('H11: the view switch keeps its 44px (roomy) option and DESIGN.md says a roomy header row is taller', () => {
  assert.match(read(`${APP}/console/console-ui/ConsoleViewSwitch.tsx`), /data-roomy=\{roomy \? "true" : undefined\}/u);
  assert.doesNotMatch(read(`${APP}/console/console-ui/ConsoleViewSwitch.tsx`), /OnsiteViewSwitch/u, 'the desk switch is not drawn any more');
  assert.match(read(`${APP}/console/console-ui/console-view-switch.module.css`), /\.switch:not\(\[data-roomy="true"\]\) \.segment \{ min-height: 36px;/u);
  assert.match(read('docs/design-decisions.md'), /현장 관리 switch \(입퇴장·데스크 \| 경품 지급\) is the one exception to the 36px segment/u);
});

test('H0/H8: a STAFF-mode booth opens the receiving screen without a running desk, starting on 부스 인증', () => {
  const home = read(`${APP}/console/events/[id]/operations/EntryHome.tsx`);
  // Same reading as staff-scope: no stored mode is STAFF; the stamp feature must be on and booths must exist.
  assert.match(home, /staffBooths: stampOn && boothCount > 0 && workspace\.stampMode !== "SELF", canBooth: may\("booth\.visit"\)/u);
  assert.match(home, /const boothWork = snapshot\.staffBooths && snapshot\.canBooth;/u);
  // Booth permission alone is enough to receive (no desk permission → booth work only).
  assert.match(home, /if \(!snapshot\.canRun && !boothWork && !over\) return <OperationsWorkspace/u);
  assert.match(home, /const running = \(snapshot\.canRun && snapshot\.desks\.some\([^\n]+\)\) \|\| boothWork;/u);
  const work = read(`${APP}/staff/StaffEventWork.tsx`);
  // Only the console starts on 부스 when no desk is running; /staff keeps "desk when there are desks".
  assert.match(work, /const consoleBoothFirst = Boolean\(embedded\) && next\.stampMode === "STAFF" && next\.booths\.length > 0 && !next\.desks\.some\(\(desk\) => desk\.open !== false\);/u);
  assert.match(work, /setTask\(next\.desks\.length && !consoleBoothFirst \? "desk" : "booth"\);/u);
});

test('H9: 「해제」 follows the 현장 운영 permission (staff.unassign), not the booth permission', () => {
  const ops = OPS();
  assert.match(ops, /releaseBlocked=\{onsiteBlocked\}\s*releaseReason=\{onsiteBlocked \? onsiteNoWriteReason : undefined\}/u);
  assert.match(ops, /disabled=\{busy \|\| releaseBlocked\}\s*title=\{releaseBlocked \? releaseReason : undefined\}\s*aria-label=\{`\$\{person\.name\} 배정 해제`\}/u);
});

test('H8: the console booth idle line is readable on the light console stage', () => {
  const css = read(`${APP}/staff/staff-event-work.module.css`);
  assert.match(css, /\.consoleDesk \.idleText \{ color: var\(--ink\); \}/u);
});

test('console entry reopens only the reviewed desk snapshot', () => {
  const entry = read(`${APP}/console/events/[id]/operations/EntryHome.tsx`);
  assert.match(entry, /sendDeskCommand\(eventId, "desk\.set-open", "", \{\s*id: current\.id, open: true, expectedOpen: false,\s*expectedDesk: \{ name: current\.name, action: current\.action, mode: current\.mode, open: current\.open \}/u);
});

test('console entry keeps an unconfirmed step visible until a fresh read settles it', () => {
  const entry = read(`${APP}/console/events/[id]/operations/EntryHome.tsx`);
  // Ambiguous outcomes (lost response, 408/425/429, 5xx) never auto-advance: the
  // stage is sent only when its own fresh read still requires it, and a missing
  // entry desk is recreated only when the fresh snapshot still has none.
  assert.match(entry, /entryDesk\(desks\)/u);
  assert.match(entry, /if \(!current\) \{/u);
  assert.match(entry, /const staged = await sendDeskCommand\(eventId, "event\.stage", "", \{ stage: "LIVE" \}\);/u);
  assert.match(entry, /처리 결과를 확인하지 못했습니다\. 같은 요청을 다시 보내지 않았습니다\./u);
  assert.match(entry, /최신 내용 확인/u);
  assert.match(entry, /확인 그만두기/u);
  assert.match(entry, /void attempt\("prepare", prepareDesk\)/u);
  // No second desk arrives from a lost create response: creation requires an
  // IN desk to still be absent, and a reopen names the reviewed snapshot.
  assert.match(entry, /desks\.some\(\(item\) => item\.action === "IN"\)/u);
  assert.match(entry, /expectedOpen: false/u);
});

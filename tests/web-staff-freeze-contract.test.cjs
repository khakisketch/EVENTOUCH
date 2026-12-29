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
const EVENT = `${APP}/console/events/[id]`;
// 출입구 설정과 부스 화면 전부. 예전 「접수 설정」 한 화면이 하던 일을 나눠 맡는다.
const PLACES = () => ['operations/GateHome.tsx', 'operations/GateFlow.tsx', 'operations/gate-model.ts', 'operations/EntryHome.tsx', 'booths/BoothFrame.tsx', 'booths/BoothHome.tsx', 'booths/BoothSteps.tsx', 'booths/BoothMap.tsx', 'booths/booth-model.ts']
  .map((file) => read(`${EVENT}/${file}`)).join('\n');

test('H1: team no longer offers 현장 스태프 for new people or filters, and keeps existing STAFF rows', () => {
  const team = TEAM();
  // The invitation role list: owner and member only.
  const invite = read(`${APP}/console/team/InviteSteps.tsx`);
  assert.deepEqual([...invite.matchAll(/\{ role: "([A-Z]+)", title:/gu)].map((match) => match[1]), ['MANAGER', 'AGENCY']);
  assert.doesNotMatch(invite, /STAFF|현장 스태프/u, 'the invitation never offers the hidden role');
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

test('H2/H4/H9: gates and booths show an existing assignment and can only release it', () => {
  const places = PLACES();
  for (const gone of [/휴대폰 스태프/u, /스태프 로그인/u, /스태프 초대하기/u, /로그인 주소/u, /배정된 스태프 없음|담당 없음/u, /담당 추가/u]) {
    assert.doesNotMatch(places, gone, `hidden on 출입구 설정 and 부스: ${gone}`);
  }
  assert.doesNotMatch(places, /"staff\.assign"/u, 'nothing on these pages can start an assignment');
  assert.match(read(`${EVENT}/operations/gate-model.ts`), /releaseCall = \(assignmentId: string\): Call => \(\{ command: "staff\.unassign", payload: \{ id: assignmentId \} \}\)/u);
  // 담당이 있는 줄에만, ⋯ 안의 「담당 해제」로. 누르면 먼저 묻는다.
  assert.match(read(`${EVENT}/operations/GateHome.tsx`), /add\(canEdit && Boolean\(facts\.keepers\[gate\.id\]\?\.length\), "release", "담당 해제", \(\) => ask\(\{ do: "release", id: gate\.id \}\)\)/u);
  assert.match(read(`${EVENT}/booths/BoothHome.tsx`), /add\(can\("staff\.unassign"\) && Boolean\(facts\.keepers\[booth\.id\]\?\.length\), "release", "담당 해제"/u, 'on a booth it follows the 현장 운영 permission, not the booth permission');
  assert.match(read(`${EVENT}/operations/GateFlow.tsx`), /if \(at\.do === "release" && gate\) return <ReleaseKeeper /u);
  assert.match(read(`${EVENT}/booths/BoothSteps.tsx`), /if \(at\.do === "release"\) \{/u);
  // The commands stay registered on the server for the day the freeze ends.
  for (const command of ['staff.assign', 'staff.unassign']) assert.ok(read('server/commands/operations.js').includes(`'${command}'`), `${command} stays`);
});

test('H4: the /staff screens, shared receiving components and login routing are untouched', () => {
  assert.ok(fs.existsSync(path.join(ROOT, APP, 'staff', 'StaffEventWork.tsx')), '/staff work screen stays');
  assert.ok(fs.existsSync(path.join(ROOT, APP, 'staff', 'DeskArrivals.tsx')), 'DeskArrivals stays');
  assert.ok(fs.existsSync(path.join(ROOT, APP, 'staff', 'page.tsx')), '/staff route stays');
  const entry = read(`${EVENT}/operations/EntryHome.tsx`);
  assert.match(entry, /<StaffEventWork\b/u, 'the console receiving screen still shares the staff work screen');
  assert.match(entry, /출입구 설정/u, 'the setup link names the gates, not staff');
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
    assert.match(read(doc), /2026-12-02 보류: 스태프 전용 입구는 MVP 밖, 입장·퇴장은 콘솔 「입장·퇴장」으로/u, `${doc} carries the deferral paragraph`);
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
  // 부스마다 두 방식 가운데 하나를 고른다. 「스탭이 확인」도 담당을 지정하라고 하지 않는다.
  const booths = read(`${EVENT}/booths/booth-model.ts`);
  assert.match(booths, /\{ mode: "SELF", title: "참가자가 QR 스캔"/u);
  assert.match(booths, /\{ mode: "STAFF", title: "스탭이 확인", note: "스탭이 「입장·퇴장」 화면에서 참가자 티켓을 찍습니다" \}/u);
  assert.doesNotMatch(booths, /배정이 필요합니다/u);
});

test('H8: the console receiving screen offers 부스 only for STAFF-mode booths; /staff and SELF events keep their behavior', () => {
  const work = read(`${APP}/staff/StaffEventWork.tsx`);
  const css = read(`${APP}/staff/staff-event-work.module.css`);
  // The choice exists only in the embedded (console) branch, with gates and staff-checked booths both present.
  assert.match(work, /const embeddedBoothChoice = Boolean\(embedded\) && hasDeskWork && hasBoothWork;/u);
  assert.match(read(`${APP}/staff/staff-scope.ts`), /const booths = scope\.booths\.filter\(\(booth\) => boothModeOf\(booth, scope\.stampMode\) === "STAFF"\);/u, 'the console works only the booths a person checks');
  assert.match(work, /const activeTask: "desk" \| "booth" = embedded && hasDeskWork && !\(embeddedBoothChoice && task === "booth"\) \? "desk" :\n\s+task === "booth" && hasBoothWork \? "booth" : hasDeskWork \? "desk" : "booth";/u,
    'embedded stays on the desk unless the operator picked 부스 in a STAFF event; the non-embedded expression is the old one');
  // The embedded switch is its own control; the staff-screen switch keeps its exact condition.
  assert.match(work, /\{embeddedBoothChoice \? \(\s*<div className=\{prizeStyles\.consoleTask\} role="group" aria-label="업무 종류">/u);
  assert.match(work, /\{hasDeskWork && hasBoothWork && !embedded \? \(\s*<div className=\{`staff-task-switch \$\{prizeStyles\.taskSwitch\}`\} role="group" aria-label="업무 종류">/u);
  assert.match(css, /\.consoleTask \{[^}]*grid-template-columns: 1fr 1fr/u);
  // A refresh that ends the choice (SELF now, or no booths) sends the work back to the desk, so exits and arrivals follow it.
  assert.match(work, /if \(!scope\.booths\.length\) setTask\("desk"\);/u);
  // Desk-only console controls do not show while 부스 is active.
  for (const desk of [
    /\{activeTask === "desk" && selectedDesk && !directionReview && operatorViewer \? \(/u,
    /\{activeTask === "desk" && multiPlace && selectedDesk \?/u,
    /\{activeTask === "desk" \? \(\s*<ProductButton[\s\S]{0,420}이름으로 찾기/u,
    /\.\.\.\(activeTask === "desk" && selectedDesk \? \[\{ key: "poster", label: "안내판 인쇄"/u,
    /\{activeTask === "desk" && !isExitDesk && selectedDesk && selectedDesk\.nametag !== false \? \(\s*<label className=\{prizeStyles\.barToggle\}>/u,
    /\{activeTask === "desk" && activeScope\.desks\.length > 1 \? \(/u,
  ]) assert.match(work, desk, `desk-only control is gated: ${desk}`);
  // The desk-only machinery keys off the desk task: exits/arrivals use `task`, the F2/F3 shortcuts use deskKeys, the draft guard is generic.
  // Arrival P0 (2026-12-03): the mounted DeskKeys also wait for the arrival gate and an operator-confirmed card.
  assert.match(work, /const exitsOn = Boolean\(embedded\) && task === "desk" &&/u);
  // 2026-12-16 HD1 (docs/design-decisions.md): the shortcuts also stay off while a desk-mode result is held.
  assert.match(work, /const deskKeys = laptop && activeTask === "desk" && !sheet && !phoneLinkOpen && !posterOpen && !deskHold;/u);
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
  const home = read(`${EVENT}/operations/GateHome.tsx`);
  const effect = home.slice(home.indexOf('if (!readAssignAccountParam(window.location.search)) return;'), home.indexOf('const can = (command: string)'));
  assert.match(effect, /url\.searchParams\.delete\("assignAccount"\);/u, 'the param is removed from the address');
  assert.match(effect, /window\.history\.replaceState\(null, "", url\);/u);
  assert.match(effect, /setNoAssign\(true\);/u);
  assert.doesNotMatch(effect, /setAt\(|\.focus\(|command:/u, 'no window, no focus move, no write');
  assert.match(home, /\{noAssign \? <ConsoleNotice [^\n]*지금은 현장 스태프 배정을 제공하지 않습니다\./u);
  // 그 주소로 오면 출입구 설정이 열려 알림이 화면에 보인다.
  assert.match(read(`${EVENT}/operations/EntryHome.tsx`), /query\.has\("assignAccount"\)/u);
  // The audit that drives the real address expects the notice, not the dialog.
  const audit = read('scripts/web-round-next-handoff-audit.cjs');
  assert.match(audit, /지금은 현장 스태프 배정을 제공하지 않습니다\./u);
  assert.doesNotMatch(audit, /getByRole\('dialog', \{ name: '스태프 배정'/u);
});

test('H10: the live (보류) screen hides its /staff link', () => {
  assert.doesNotMatch(read(`${EVENT}/live/LiveWorkspace.tsx`), /href="\/staff"/u);
});

test('H0/H8: a staff-checked booth opens the receiving screen without a running gate, starting on 부스 인증', () => {
  const home = read(`${EVENT}/operations/EntryHome.tsx`);
  // Same reading as staff-scope: the booth's own way of checking first, then the event's.
  assert.match(home, /staffBooths: stampOn && booths\.some\(\(booth\) => boothModeOf\(booth, workspace\.stampMode\) === "STAFF"\), canBooth: may\("booth\.visit"\)/u);
  assert.match(home, /const boothWork = snapshot\.staffBooths && snapshot\.canBooth;/u);
  // Booth permission alone is enough to receive (no gate permission → booth work only).
  assert.match(home, /if \(!snapshot\.canRun && !boothWork && !over && !snapshot\.staff\) return <GateHome/u);
  assert.match(home, /const running = \(snapshot\.canRun && snapshot\.desks\.some\([^\n]+\)\) \|\| boothWork;/u);
  const work = read(`${APP}/staff/StaffEventWork.tsx`);
  // Only the console starts on 부스 when no gate is running; /staff keeps "gate when there are gates".
  assert.match(work, /const consoleBoothFirst = Boolean\(embedded\) && next\.booths\.length > 0 && !next\.desks\.some\(\(desk\) => desk\.open !== false\);/u);
  assert.match(work, /setTask\(!openBooth && next\.desks\.length && !consoleBoothFirst \? "desk" : "booth"\);/u);
});

test('H8: the console booth idle line is readable on the light console stage', () => {
  const css = read(`${APP}/staff/staff-event-work.module.css`);
  assert.match(css, /\.consoleDesk \.idleText \{ color: var\(--ink\); \}/u);
});

test('a gate is opened, stopped and deleted only as the operator last saw it', () => {
  const model = read(`${EVENT}/operations/gate-model.ts`);
  assert.match(model, /openGateCall = \(gate: Gate, open: boolean\): Call => \(\{ command: "desk\.set-open", payload: \{ id: gate\.id, open, expectedOpen: gate\.open, expectedDesk: gate\.stored \} \}\);/u);
  assert.match(model, /command: "desk\.delete", payload: \{ ids: gates\.map\(\(gate\) => gate\.id\), expectedDesks: /u);
  assert.match(model, /\{ id: gate\.id, expectedDesk: gate\.stored \}/u);
});

test('「행사 시작」 and 「다시 받기」 ask first, read the event again before writing, and an unconfirmed answer keeps the window open', () => {
  const entry = read(`${EVENT}/operations/EntryHome.tsx`);
  assert.match(entry, /<StageSteps\b/u);
  assert.match(entry, /<GateSteps\b/u);
  const steps = read(`${EVENT}/home/StageSteps.tsx`);
  assert.match(steps, /question="행사를 시작할까요\?"/u);
  assert.match(steps, /입장을 다시 받을까요\?/u);
  // 이미 된 일은 다시 하지 않는다: 새로 읽은 행사가 벌써 그 단계면 알리기만 한다.
  assert.match(steps, /if \(reached\(first\.stage, to\)\)/u);
  const runner = read(`${EVENT}/use-event-steps.ts`);
  assert.ok(runner.indexOf('const latest = await read();') < runner.indexOf('const calls = callsOf(latest, '), 'the commands come from what was just read');
  assert.match(runner, /if \(index > 0 \|\| outcome\.uncertain\) await refresh\(\);\s*return null;/u, 'a lost answer reads again and never moves on by itself');
});

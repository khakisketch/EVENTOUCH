// Task-first final journeys: event-create inline customer, invitation
// role-aware next step, frozen-report archive bridge.
// Source contracts only: views, receipts, gates, copy and links are pinned.
// Copy, commands, permissions and server behavior stay unchanged; the
// browser proof lives in scripts/web-task-first-final-journeys.cjs.
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const appRoot = path.join(__dirname, "..", "apps", "web", "app");
const read = (relative) => fs.readFileSync(path.join(appRoot, relative), "utf8");
const rootRead = (relative) => fs.readFileSync(path.join(__dirname, "..", relative), "utf8");

function noNewHex(source, file) {
  const found = source.match(/#[0-9a-fA-F]{3,8}\b/g) || [];
  assert.deepEqual(found, [], `${file} must use tokens, found literals: ${found.join(", ")}`);
}

function functionBody(source, name) {
  const start = source.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `missing function ${name}`);
  const open = source.indexOf("{", start);
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(start, index + 1);
    }
  }
  throw new Error(`unbalanced braces in ${name}`);
}

// --- 2. Invitation accept: role-aware next step on the existing login rail ---

test("invite page surfaces the stored event scope and status", () => {
  const page = read("invite/[token]/page.tsx");
  assert.match(page, /eventId\?: unknown/);
  assert.match(page, /status\?: unknown/);
  assert.match(page, /eventId: typeof invitation\.eventId === "string" \? invitation\.eventId : null/);
});

test("invite accept routes each role through the existing login next redirect", () => {
  const accept = read("invite/[token]/InviteAccept.tsx");
  assert.match(accept, /from "\.\.\/\.\.\/auth-redirect"/);
  assert.match(accept, /loginHref\(loginNextForRole\(invitation\.role, invitation\.eventId\)\)/);
  assert.match(accept, /if \(role === "STAFF"\) return "\/staff"/);
  assert.match(accept, /\/console\/events\/\$\{eventId\}/);
  assert.match(accept, /return "\/console"/);
  assert.doesNotMatch(accept, /href="\/login"/);
});

test("staff invites never fabricate an event assignment", () => {
  const accept = read("invite/[token]/InviteAccept.tsx");
  const routing = functionBody(accept, "loginNextForRole");
  const staffLine = routing.split("\n").find((line) => line.includes('"/staff"'));
  assert.ok(staffLine, "STAFF branch must return the hub path");
  assert.doesNotMatch(staffLine, /eventId/);
  assert.doesNotMatch(staffLine, /\$\{/);
  assert.match(accept, /수락 후 로그인하면 운영자가 배정한 업무 목록으로 이동합니다/);
  assert.match(accept, /아직 배정되지 않았다면 대기 상태/);
});

test("invite copy and roles stay as written", () => {
  const accept = read("invite/[token]/InviteAccept.tsx");
  assert.match(accept, /초대를 수락했습니다/);
  assert.match(accept, /팀 초대 수락/);
  assert.match(accept, /비밀번호가 일치하지 않습니다/);
  assert.match(accept, /수락 후 로그인하면 담당 행사로 이동합니다/);
  assert.match(accept, /수락 후 로그인하면 운영 콘솔로 이동합니다/);
});

// --- 4. Team accepted STAFF -> event assignment connection ----------------

test("team offers no staff event picker on member rows while the staff scope is frozen (2026-12-02)", () => {
  const team = read("console/team/TeamWorkspace.tsx");
  assert.doesNotMatch(team, /memberRow\.role === "STAFF" && memberRow\.active/, "no staff-only drawer section");
  assert.doesNotMatch(team, /<StaffAssignmentPanel /, "the panel is not rendered anywhere");
  assert.doesNotMatch(team, /현장 배정<\/h3>/, "no 현장 배정 heading");
  assert.match(team, /function StaffAssignmentPanel\(/, "the retained panel code stays for a later unfreeze");
});

test("team assignment hands the person off per event and never writes", () => {
  const team = read("console/team/TeamWorkspace.tsx");
  assert.match(team, /events\.length === 1 && events\[0\] \? events\[0\]\.id : ""/);
  assert.match(team, /배정할 행사를 선택하세요/);
  assert.match(team, /배정할 행사를 선택하면 이동 링크가 나타납니다/);
  // Per-event person handoff: the link carries the staff account id as a
  // query before the staff anchor, and options name the server stage.
  assert.match(team, /buildStaffAssignHandoffHref\(chosen\.id, accountId\)/);
  assert.match(team, /sortTeamEventsForAssign\(events\)/);
  assert.match(team, /teamEventOptionLabel\(item\)/);
  // The query key and anchor live in the shared helper the link calls.
  const handoffHelper = read("console/console-handoff.ts");
  assert.match(handoffHelper, /assignAccount/);
  assert.match(handoffHelper, /#ops-staff/);
  assert.doesNotMatch(team, /staff\.assign/);
  assert.doesNotMatch(team, /\/commands/);
});

test("team assignment link appears only for the chosen event (generic otherwise)", () => {
  const team = read("console/team/TeamWorkspace.tsx");
  const panel = team.slice(team.indexOf("function StaffAssignmentPanel("));
  // The handoff link renders only after an event is chosen; otherwise the
  // panel keeps its generic guidance and close path instead of forcing a
  // destination.
  const chosenAt = panel.indexOf("{chosen ? (");
  assert.ok(chosenAt >= 0, "link renders only after a choice");
  const fallbackAt = panel.indexOf("배정할 행사를 선택하면 이동 링크가 나타납니다");
  assert.ok(fallbackAt > chosenAt, "unchosen state keeps the generic guidance");
  assert.match(panel, /선택하세요<\/option>/);
  assert.match(panel, />\s*닫기\s*</);
});

test("team assignment styles use tokens with full touch targets", () => {
  const css = read("console/team/team.module.css");
  const found = css.match(/#[0-9a-fA-F]{3,8}\b/g) || [];
  assert.deepEqual(found, [], `team.module.css must use tokens, found literals: ${found.join(", ")}`);
  assert.match(css, /\.assignField select\s*\{[^}]*min-height:\s*var\(--control-min-size\)/s);
  assert.match(css, /\.assignLink\s*\{[^}]*min-height:\s*var\(--control-min-size\)/s);
});

// --- 5. Response-loss fault routing + journey script coverage ---------------

test("gateway can lose a committed client.save REST response outside the command log", () => {
  const gateway = rootRead("tests/helpers/web-api-gateway.cjs");
  assert.match(gateway, /requestURL\.pathname === '\/api\/clients'/);
  assert.match(gateway, /command: 'client\.save'/);
  assert.match(gateway, /const faultTarget = command \|\| restFault/);
  // REST faults never join the command-path write log other audits count:
  // the /api/clients branch builds its identity without pushing.
  const branchStart = gateway.indexOf("requestURL.pathname === '/api/clients'");
  assert.ok(branchStart >= 0, "missing /api/clients fault branch");
  const branch = gateway.slice(branchStart, gateway.indexOf("}", branchStart) + 1);
  assert.match(branch, /restFault = \{/);
  assert.doesNotMatch(branch, /commands\.push/);
});

test("journey script injects the customer loss and replays the same receipt", () => {
  const script = rootRead("scripts/web-task-first-final-journeys.cjs");
  assert.match(script, /loseFirstResponseFor: 'client\.save'/);
  assert.match(script, /waitForResponseLoss\('client\.save'\)/);
  assert.match(script, /같은 요청 다시 시도/);
  assert.match(script, /exactly one customer record expected/);
});

test("journey script keeps the accepted STAFF member listed and asserts the staff-assignment entries are hidden (2026-12-02 freeze)", () => {
  const script = rootRead("scripts/web-task-first-final-journeys.cjs");
  assert.match(script, /team-staff-assignment/);
  assert.match(script, /locator\(`#staff-assign-panel-\$\{journeyStaffId\}`\)\.count\(\), 0/, "no assignment panel in the member drawer");
  assert.match(script, /getByRole\('link', \{ name: '스태프 배정으로 이동'[^)]*\)\.count\(\), 0/, "no hand-off link");
  assert.match(script, /getByRole\('button', \{ name: \/스태프 배정\/ \}\)\.count\(\), 0/, "no assignment button on the setup screen");
  assert.match(script, /getByRole\('heading', \{ name: \/휴대폰 스태프\/ \}\)\.count\(\), 0/, "no phone-staff step");
  assert.match(script, /assignments\.length, 0, 'viewing the hidden entry writes no assignment'/);
  assert.doesNotMatch(script, /#assign-account|배정 저장/, "the script no longer drives the hidden dialog");
});

test("journey script expects only the anonymous session-probe 401", () => {
  const script = rootRead("scripts/web-task-first-final-journeys.cjs");
  assert.match(script, /anonymousWindow = !cookie/);
  assert.match(script, /anonymousWindow && status === 401 && pathname === '\/api\/auth\/me'/);
  assert.match(script, /signedIn\(\)/);
  assert.doesNotMatch(script, /errors\.length = 0/);
});

test("journey script captures the new surfaces at both widths", () => {
  const script = rootRead("scripts/web-task-first-final-journeys.cjs");
  for (const name of ["final-event-client-subview", "final-report-archive-checklist", "final-team-assign-panel"]) {
    assert.match(script, new RegExp(`shotBoth\\('${name}'\\)`));
  }
});

test("workflow touch-ups use tokens only", () => {
  noNewHex(read("console/events/[id]/reports/reports.module.css"), "reports.module.css");
  const dialog = read("console/CreateEventDialog.tsx");
  assert.doesNotMatch(dialog, /#[0-9a-fA-F]{3,8}\b/, "CreateEventDialog adds no color literals");
  const accept = read("invite/[token]/InviteAccept.tsx");
  assert.doesNotMatch(accept, /#[0-9a-fA-F]{3,8}\b/, "InviteAccept adds no color literals");
});

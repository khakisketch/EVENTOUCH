'use strict';

// 행사 운영 재구성 Phase A (2026-12-08, X1~X5·X7·X8): the booth work is its own tab at /booths. This file pins the registry,
// the four-tab rule judged per feature, the old setup addresses (#ops-booth*) that must land on the new tab without
// bypassing the draft guard, and the one-workspace reuse that keeps commands, receipts and recovery in a single place.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, 'apps/web/app/console', rel), 'utf8');
const nav = require('../apps/web/app/console/console-navigation.ts');

// v1.2 (2026-12-17): the booth work is two menu rows of the 모바일 인터렉션 group (부스 이용 인증형 `/booths`, 스탭 인증형 `/booths/staff`)
// that render the one operations workspace; the four-tab OnsiteViewSwitch is gone, so the tab-order assertions became row/visibility ones.
test('/booths is a menu row of its own (부스 이용 인증형) and /booths/staff is the second', () => {
  assert.deepEqual(nav.resolveConsolePage('/console/events/e1/booths'), { pageId: 'booths', eventId: 'e1' });
  assert.deepEqual(nav.resolveConsolePage('/console/events/e1/booths/'), { pageId: 'booths', eventId: 'e1' });
  assert.deepEqual(nav.resolveConsolePage('/console/events/e1/booths/staff'), { pageId: 'boothsStaff', eventId: 'e1' });
  assert.equal(nav.resolveConsolePage('/console/events/e1/booths/extra'), null, 'only the exact route classifies');
  assert.equal(nav.consolePageHref('booths', 'e1'), '/console/events/e1/booths');
  assert.equal(nav.consolePageHref('boothsStaff', 'e1'), '/console/events/e1/booths/staff');
  assert.equal(nav.consolePageHref('booths', ' '), undefined);
  assert.equal(nav.railPageFor('booths'), 'booths', 'the row lights itself, no longer 행사 운영');
  assert.ok(!nav.RAIL_HIDDEN_PAGE_IDS.includes('booths'));
  assert.ok(nav.EVENT_RAIL_PAGE_IDS.includes('booths') && nav.EVENT_RAIL_PAGE_IDS.includes('boothsStaff'), 'both rows are in the menu');
  const group = nav.EVENT_MENU_GROUPS.find((entry) => entry.items.includes('booths'));
  assert.deepEqual(group.items.slice(0, 2), ['booths', 'boothsStaff'], 'the two booth rows lead their group');
  assert.equal(nav.CONSOLE_PAGES.booths.scope, 'event');
  assert.equal(nav.railLabel('booths'), nav.CONSOLE_PAGES.booths.label);
  assert.notEqual(nav.consolePageDescription('booths'), undefined, 'the row draws its own description line');
  assert.equal(nav.eventSwitchPageFor('booths'), 'booths', 'an event switch keeps the work screen');
});

test('the program rows ignore `stamp`: the server accepts no stamp program, so a booth-only event has nothing to manage there', () => {
  assert.deepEqual([...nav.PROGRAM_TAB_FEATURES], ['poll', 'quiz', 'qa', 'draw', 'survey', 'photo', 'board']);
  assert.ok(!nav.PROGRAM_TAB_FEATURES.includes('stamp'));
  const engagement = fs.readFileSync(path.join(root, 'server/commands/engagement.js'), 'utf8');
  assert.match(engagement, /MODULE_TYPES = new Set\(\['poll', 'quiz', 'qa', 'draw', 'survey', 'photo', 'board'\]\)/u, 'the server list the tab rule rests on');
  // The shell asks the one pure rule (it used to spell one `if` per page).
  assert.match(read('ConsoleShell.tsx'), /isMenuPageVisible\(pageId, menuContext\)/u);
  const stampOnly = { features: ['stamp'], canManageEvidencePhotos: false };
  const none = { features: [], canManageEvidencePhotos: false };
  for (const pageId of ['booths', 'boothsStaff']) {
    assert.equal(nav.isMenuPageVisible(pageId, stampOnly), true, `${pageId} follows stamp`);
    assert.equal(nav.isMenuPageVisible(pageId, none), true, `${pageId} stays in the menu without stamp (its screen carries the 사용함/사용안함 switch)`);
  }
  for (const pageId of ['programsDraw', 'programsPoll', 'programsQuiz', 'programsQa', 'programsSurvey', 'programsPhoto', 'programsBoard', 'programs']) {
    assert.equal(nav.isMenuPageVisible(pageId, stampOnly), pageId !== 'programs', `${pageId}: the rows are always there; only the 참여 프로그램 tab page follows its kinds`);
  }
  assert.equal(nav.isMenuPageVisible('rewards', { features: ['reward'], canManageEvidencePhotos: false }), true);
  assert.equal(nav.isMenuPageVisible('rewards', stampOnly), false);
  assert.equal(nav.isMenuPageVisible('programs', { features: ['quiz'], canManageEvidencePhotos: false }), true);
});

test('each booth and onsite screen is its own row, with no view switch and a skeleton of its own', () => {
  const sw = read('console-ui/ConsoleViewSwitch.tsx');
  assert.doesNotMatch(sw, /OnsiteViewSwitch/u, 'v1.2: the 접수·입장 | 프로그램 | 부스 | 경품 지급 bundle is gone');
  // The route skeleton names the screen's own loading shape (the contract in web-loading-and-motion ties it to the workspace).
  const skeleton = read('console-ui/ConsoleRouteSkeleton.tsx');
  assert.match(skeleton, /booths: "list",/u);
  assert.match(skeleton, /boothsStaff: "list",/u);
});

test('the 부스 routes render the one operations workspace in its booth view, with no second command path', () => {
  const page = read('events/[id]/booths/page.tsx');
  assert.match(page, /import OperationsWorkspace from "\.\.\/operations\/OperationsWorkspace";/u);
  assert.match(page, /<OperationsWorkspace eventId=\{id\} view="booths" modeHint="SELF" \/>/u);
  assert.doesNotMatch(page, /runCommand|consoleFetch|sendDeskCommand/u, 'the route holds no command code of its own');
  const staffPage = read('events/[id]/booths/staff/page.tsx');
  assert.match(staffPage, /import OperationsWorkspace from "\.\.\/\.\.\/operations\/OperationsWorkspace";/u);
  assert.match(staffPage, /<OperationsWorkspace eventId=\{id\} view="booths" modeHint="STAFF" \/>/u);
  assert.doesNotMatch(staffPage, /runCommand|consoleFetch|sendDeskCommand/u, 'the staff route holds no command code of its own');
  // 2026-12-25: 완주 경품 and 지도 are menu rows of the same workspace, with no command code of their own.
  for (const part of ['goal', 'map']) {
    const partPage = read(`events/[id]/booths/${part}/page.tsx`);
    assert.match(partPage, new RegExp(`<OperationsWorkspace eventId=\\{id\\} view="booths" part="${part}" />`, 'u'));
    assert.doesNotMatch(partPage, /runCommand|consoleFetch|sendDeskCommand/u, `the ${part} route holds no command code of its own`);
  }
  const ops = read('events/[id]/operations/OperationsWorkspace.tsx');
  assert.match(ops, /const pageId = boothsView \? \(part === "goal" \? "boothsGoal" : part === "map" \? "boothsMap" : modeHint === "STAFF" \? "boothsStaff" : "booths"\) : "operations";/u);
  // Every booth write still goes through the workspace's one runCommand (receipts, conflict and recovery live there).
  for (const command of ['booth.save', 'booth.mode-reviewed', 'stamp.goal.save', 'booth.map.unpublish', 'booth.visit-correct']) {
    assert.ok(ops.includes(`"${command}"`), `${command} keeps its single call site in the workspace`);
  }
  // The pending-operation panel is drawn above both views, so a recovery is reachable wherever the operator is.
  assert.match(ops, /\{pendingOperation && !\(\(deskOpen && pendingOperation\.command === "desk\.save"\)[\s\S]*?\? operationRecovery\(\) : null\}/u);
  // The staff-mode path stays: STAFF booths are worked on the reception screen (입장·퇴장 현황); the view says so and links to it.
  assert.match(ops, /stampMode !== "SELF" && booths\.length \? \([\s\S]*?\/operations`\}>입장·퇴장 현황에서 처리/u);
  const entry = read('events/[id]/operations/EntryHome.tsx');
  assert.match(entry, /const boothWork = snapshot\.staffBooths && snapshot\.canBooth;/u, 'H8: the reception screen still works a STAFF booth');
});

test('old booth setup addresses land on the booth tab with their hash and queries, through the draft guard (X5)', () => {
  const entry = read('events/[id]/operations/EntryHome.tsx');
  assert.match(entry, /const BOOTH_ANCHORS = new Set\(\["#ops-booths", "#ops-booth-mode", "#ops-stamp-goal", "#ops-booth-map"\]\);/u);
  assert.match(entry, /if \(BOOTH_ANCHORS\.has\(window\.location\.hash\)\) \{(?:\s*\/\/[^\n]*\n)+\s*if \(!confirmLeave\(\)\) \{ setSetup\(\(current\) => current \?\? true\); return; \}\s*now\.delete\("setup"\);[\s\S]*?router\.replace\(`\$\{base\}\/booths\$\{rest \? `\?\$\{rest\}` : ""\}\$\{window\.location\.hash\}`\);\s*return;/u,
    'the redirect asks the draft guard, drops only `setup` and keeps every other query and the hash');
  assert.match(entry, /useConsoleLeaveConfirmation/u);
  // Desk anchors and the team handoff stay on the setup view.
  assert.match(entry, /query\.has\("setup"\) \|\| query\.has\("assignAccount"\) \|\| hash\.startsWith\("#ops-"\)/u);
  const ops = read('events/[id]/operations/OperationsWorkspace.tsx');
  for (const id of ['ops-booths', 'ops-booth-mode', 'ops-stamp-goal', 'ops-booth-map']) {
    assert.ok(ops.includes(`headingId="${id}"`), `${id} keeps its anchor on the booth tab`);
  }
  // 경품 지급 leads to the tab, not to the reception setup.
  const rewards = read('events/[id]/rewards/RewardsWorkspace.tsx');
  assert.match(rewards, /\/booths`\}>부스 관리</u);
  assert.match(rewards, /\/booths\/goal`/u);
  // An old #ops- address on the booth list is carried to the part's own page.
  assert.match(ops, /part === "list" && \(anchor === "ops-stamp-goal" \|\| anchor === "ops-booth-map"\)\) \{(?:\s*\/\/[^\n]*\n)+\s*router\.replace\(consolePageHref\(anchor === "ops-stamp-goal" \? "boothsGoal" : "boothsMap", eventId\) \?\? ""\);/u);
});

test('review fixes: view-aware permission warnings, one stuck-state guard, honest labels and links (2026-12-08)', () => {
  const ops = read('events/[id]/operations/OperationsWorkspace.tsx');
  // The desk warning belongs to the desk view and points a booth-only operator to the 부스 tab; the booth warning to the booth view.
  assert.match(ops, /\{!boothsView && canWriteBooth && !canWriteOnsite \? \([\s\S]*?데스크 변경은 현장 운영 권한이 없습니다\.[\s\S]*?\{stampEnabled \? <> 부스는 <ProductLink className=\{styles\.inlineLink\} href=\{`\/console\/events\/\$\{encodeURIComponent\(eventId\)\}\/booths`\}>부스 이용 인증형<\/ProductLink>에서 변경할 수 있습니다\.<\/> : null\}/u);
  assert.match(ops, /\{boothsView && canWriteOnsite && !canWriteBooth \? \([\s\S]*?부스·스탬프 지도 변경은 부스 권한이 없습니다\./u);
  assert.doesNotMatch(ops, /다른 구역은 그대로 변경할 수 있습니다/u, 'the untrue sentence is gone');
  assert.doesNotMatch(ops, /title="부스 \(선택\)"/u);
  assert.match(ops, /title="부스"/u);
  assert.match(ops, /stampMode !== "SELF" && booths\.length \? \(/u, 'the STAFF hint reads like EntryHome: a workspace without a stored mode is STAFF');
  // A declined leave on the first read must not leave the loading line up for good.
  const entry = read('events/[id]/operations/EntryHome.tsx');
  assert.match(entry, /if \(!confirmLeave\(\)\) \{ setSetup\(\(current\) => current \?\? true\); return; \}/u);
  // 경품 지급 offers 「부스 관리」 only when the event has the stamp feature.
  const rewards = read('events/[id]/rewards/RewardsWorkspace.tsx');
  assert.match(rewards, /stampOn: Array\.isArray\(event\.features\) && event\.features\.includes\("stamp"\),\s*role,/u);
  assert.match(rewards, /\{state\.stampOn \? <ProductLink variant="ghost" href=\{`[^`]*\/booths`\}>부스 관리<\/ProductLink> : null\}/u);
  // The console-only embedded branch of the reception screen says what its link opens (desk setup), once in the header; /staff is untouched.
  const staff = fs.readFileSync(path.join(root, 'apps/web/app/staff/StaffEventWork.tsx'), 'utf8');
  assert.equal((staff.match(/<ProductLink variant="ghost" href=\{embedded\.setupHref\}>접수 설정<\/ProductLink>/gu) ?? []).length, 1);
  assert.doesNotMatch(staff, /여러 곳 · 부스 설정/u);
  assert.match(entry, /const setupHref = `\$\{base\}\/operations\?setup=1`;/u, 'the embedded link still opens the desk setup');
  // Stale audits no longer expect booth sections on the reception setup.
  for (const [file, text] of [['web-booth-conflict-audit.cjs', '/booths`'], ['web-booth-schedule-audit.cjs', '/booths`'], ['web-booth-mode-review-audit.cjs', '/booths#ops-booth-mode'], ['web-console-audit.cjs', '/booths#ops-booth-map'], ['web-workbench-audit.cjs', "'/booths#ops-booth-mode'"]]) {
    const audit = fs.readFileSync(path.join(root, 'scripts', file), 'utf8');
    assert.ok(audit.includes(text), `${file} opens the booth tab directly`);
    assert.doesNotMatch(audit, /operations(\?setup=1)?#ops-booth|\/operations\?setup=1`, \{ waitUntil: 'networkidle' \}\);\s*\/\/ Reopened 2026-11-20: 부스/u, `${file} does not rely on the old address`);
  }
  // 2026-12-25: 부스 지도 has its own menu row, so each of the two screens has one preset.
  const workbench = fs.readFileSync(path.join(root, 'scripts/web-workbench-audit.cjs'), 'utf8');
  for (const name of ['desktop presets start open', 'desktop map preset starts open']) {
    assert.match(workbench, new RegExp(`check\\('${name}',[^\\n]*nodes\\.length === 1 && nodes\\.every\\(e => e\\.open\\)`, 'u'), `${name}: open from the start (owner: no hidden buttons)`);
  }
});

// 2026-12-25 owner: a new booth picks its 인증 방식 on a step of its own; editing keeps one form.
test('부스 추가 is two steps: 인증 방식 first, then the booth, with the choice restated', () => {
  const ops = read('events/[id]/operations/OperationsWorkspace.tsx');
  assert.match(ops, /useState<1 \| 2>\(initial \? 2 : 1\)/u, 'only a new booth starts on step 1');
  assert.match(ops, /pickStep \? "부스 추가 · 1\/2 인증 방식" : "부스 추가 · 2\/2 부스 정보"/u);
  assert.match(ops, /if \(pickStep\) return;/u, 'step 1 never saves');
  assert.match(ops, /data-booth-step-summary=""/u);
  assert.match(ops, /onClick=\{\(\) => setStep\(1\)\} disabled=\{busy\}>이전<\/ProductButton>/u);
  assert.match(ops, /onClick=\{\(\) => \{ setStep\(2\);[^\n]*>다음<\/ProductButton>/u);
});

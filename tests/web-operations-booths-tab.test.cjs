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

test('/booths is a registered event page that lights 행사 운영 and keeps the shared title', () => {
  assert.deepEqual(nav.resolveConsolePage('/console/events/e1/booths'), { pageId: 'booths', eventId: 'e1' });
  assert.deepEqual(nav.resolveConsolePage('/console/events/e1/booths/'), { pageId: 'booths', eventId: 'e1' });
  assert.equal(nav.resolveConsolePage('/console/events/e1/booths/extra'), null, 'only the exact route classifies');
  assert.equal(nav.consolePageHref('booths', 'e1'), '/console/events/e1/booths');
  assert.equal(nav.consolePageHref('booths', ' '), undefined);
  assert.equal(nav.railPageFor('booths'), 'operations');
  assert.ok(nav.RAIL_HIDDEN_PAGE_IDS.includes('booths'));
  assert.ok(!nav.EVENT_RAIL_PAGE_IDS.includes('booths'), 'the rail keeps seven items');
  assert.equal(nav.CONSOLE_PAGES.booths.scope, 'event');
  assert.equal(nav.consolePageDescription('booths'), undefined, '행사 운영 draws no description line');
  assert.equal(nav.eventSwitchPageFor('booths'), 'booths', 'an event switch keeps the work screen');
});

test('the program tab ignores `stamp`: the server accepts no stamp program, so a booth-only event has nothing to manage there', () => {
  assert.deepEqual([...nav.PROGRAM_TAB_FEATURES], ['poll', 'quiz', 'qa', 'draw', 'survey', 'photo', 'board']);
  assert.ok(!nav.PROGRAM_TAB_FEATURES.includes('stamp'));
  const engagement = fs.readFileSync(path.join(root, 'server/commands/engagement.js'), 'utf8');
  assert.match(engagement, /MODULE_TYPES = new Set\(\['poll', 'quiz', 'qa', 'draw', 'survey', 'photo', 'board'\]\)/u, 'the server list the tab rule rests on');
  const shell = read('ConsoleShell.tsx');
  assert.match(shell, /if \(pageId === "booths" && !eventFeatures\.includes\("stamp"\)\) return false;/u);
  assert.match(shell, /if \(pageId === "rewards" && !eventFeatures\.includes\("reward"\)\) return false;/u);
  assert.match(shell, /if \(pageId === "programs" && !eventFeatures\.some\(\(feature\) => PROGRAM_TAB_FEATURES\.includes\(feature\)\)\) return false;/u);
  // Search leads to the booth tab from 행사 운영, with the shell applying the same visibility.
  assert.deepEqual(nav.eventMenuShortcuts('operations', 'e1', '부스 지도').map(({ pageId }) => pageId), ['booths']);
});

test('four tabs in order, each by its own feature, the stamp-only override is gone and loading keeps every tab', () => {
  const sw = read('console-ui/ConsoleViewSwitch.tsx');
  const body = sw.slice(sw.indexOf('export function OnsiteViewSwitch'), sw.indexOf('/** In-screen work tabs'));
  const labels = [...body.matchAll(/label: "([^"]+)"/gu)].map((m) => m[1]);
  assert.deepEqual(labels, ['접수·입장', '프로그램', '부스', '경품 지급']);
  assert.doesNotMatch(body, /href:/u, 'no tab carries an address override');
  assert.doesNotMatch(body.split('\n').find((line) => line.includes('label: "경품 지급"')), /stamp/u, 'the reward tab is not shown by `stamp`');
  // The tab for the screen being shown always stays (a direct address to a feature that is off still reads under its own tab).
  assert.match(sw, /const shown = items\.filter\(\(item\) => item\.pageId === current \|\| item\.show !== false\);/u);
  // While the address is not yet known, the inert row draws the same four tabs in the same place.
  const routeTabs = sw.slice(sw.indexOf('export function ConsoleRouteTabs'));
  assert.match(routeTabs, /case "operations":\s*case "programs":\s*case "booths":\s*case "rewards":\s*return <OnsiteViewSwitch eventId=\{eventId\} current=\{pageId\} inert \/>;/u);
  // The route skeleton names the screen's own loading shape (the contract in web-loading-and-motion ties it to the workspace).
  assert.match(read('console-ui/ConsoleRouteSkeleton.tsx'), /booths: "list",/u);
});

test('the 부스 route renders the one operations workspace in its booth view, with no second command path', () => {
  const page = read('events/[id]/booths/page.tsx');
  assert.match(page, /import OperationsWorkspace from "\.\.\/operations\/OperationsWorkspace";/u);
  assert.match(page, /<OperationsWorkspace eventId=\{id\} view="booths" \/>/u);
  assert.doesNotMatch(page, /runCommand|consoleFetch|sendDeskCommand/u, 'the route holds no command code of its own');
  const ops = read('events/[id]/operations/OperationsWorkspace.tsx');
  // Every booth write still goes through the workspace's one runCommand (receipts, conflict and recovery live there).
  for (const command of ['booth.save', 'booth.mode-reviewed', 'stamp.goal.save', 'booth.map.unpublish', 'booth.visit-correct']) {
    assert.ok(ops.includes(`"${command}"`), `${command} keeps its single call site in the workspace`);
  }
  // The pending-operation panel is drawn above both views, so a recovery is reachable wherever the operator is.
  assert.match(ops, /\{pendingOperation && !\(\(deskOpen && pendingOperation\.command === "desk\.save"\)[\s\S]*?\? operationRecovery\(\) : null\}/u);
  // The staff-mode path stays: STAFF booths are worked on the reception screen; the tab says so and links to it.
  assert.match(ops, /stampMode !== "SELF" && booths\.length \? \([\s\S]*?\/operations`\}>접수·입장에서 처리/u);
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
  assert.match(rewards, /\/booths#ops-stamp-goal`/u);
});

test('review fixes: view-aware permission warnings, one stuck-state guard, honest labels and links (2026-12-08)', () => {
  const ops = read('events/[id]/operations/OperationsWorkspace.tsx');
  // The desk warning belongs to the desk view and points a booth-only operator to the 부스 tab; the booth warning to the booth view.
  assert.match(ops, /\{!boothsView && canWriteBooth && !canWriteOnsite \? \([\s\S]*?데스크 변경은 현장 운영 권한이 없습니다\.[\s\S]*?\{stampEnabled \? <> 부스는 <ProductLink variant="ghost" href=\{`\/console\/events\/\$\{encodeURIComponent\(eventId\)\}\/booths`\}>부스 탭<\/ProductLink>에서 변경할 수 있습니다\.<\/> : null\}/u);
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
  // The console-only embedded branch of the reception screen says what its link opens (desk setup), in both places; /staff is untouched.
  const staff = fs.readFileSync(path.join(root, 'apps/web/app/staff/StaffEventWork.tsx'), 'utf8');
  assert.equal((staff.match(/<ProductLink variant="ghost" href=\{embedded\.setupHref\}>접수 설정<\/ProductLink>/gu) ?? []).length, 2);
  assert.doesNotMatch(staff, /여러 곳 · 부스 설정/u);
  assert.match(entry, /const setupHref = `\$\{base\}\/operations\?setup=1`;/u, 'the embedded link still opens the desk setup');
  // Stale audits no longer expect booth sections on the reception setup.
  for (const [file, text] of [['web-booth-conflict-audit.cjs', '/booths`'], ['web-booth-schedule-audit.cjs', '/booths`'], ['web-booth-mode-review-audit.cjs', '/booths#ops-booth-mode'], ['web-console-audit.cjs', '/booths#ops-booth-map'], ['web-workbench-audit.cjs', "'/booths#ops-booth-mode'"]]) {
    const audit = fs.readFileSync(path.join(root, 'scripts', file), 'utf8');
    assert.ok(audit.includes(text), `${file} opens the booth tab directly`);
    assert.doesNotMatch(audit, /operations(\?setup=1)?#ops-booth|\/operations\?setup=1`, \{ waitUntil: 'networkidle' \}\);\s*\/\/ Reopened 2026-11-20: 부스/u, `${file} does not rely on the old address`);
  }
  assert.match(fs.readFileSync(path.join(root, 'scripts/web-workbench-audit.cjs'), 'utf8'), /nodes\.length === 2 && nodes\.every\(e => !e\.open\)/u, 'the two presets are the booth tab\'s only disclosures');
});

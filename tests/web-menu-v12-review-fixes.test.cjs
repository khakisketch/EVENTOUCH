'use strict';

// v1.2 (2026-12-17) review fixes of the console menu: the scheduled list keeps its capsule, 경품 지급 stays reachable when 추첨 is
// off, content tab moves ask the draft guard, old #hash moves keep the query, and the vote can be closed from the close flow.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const web = path.join(root, 'apps/web');
const read = (rel) => fs.readFileSync(path.join(web, 'app/console', rel), 'utf8');
const nav = require('../apps/web/app/console/console-navigation.ts');
const ts = require(require.resolve('typescript', { paths: [web] }));

function loadTs(rel) {
  const code = ts.transpileModule(fs.readFileSync(path.join(web, 'app/console', rel), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const exports = {};
  vm.runInNewContext(code, { exports });
  return exports;
}

test('the scheduled list view starts on, and returns to, the 발송 예정 capsule (executed, not a regex)', () => {
  const { viewHistoryBucket } = loadTs('events/[id]/messages/history-bucket.ts');
  assert.equal(viewHistoryBucket('scheduled'), 'scheduled');
  assert.equal(viewHistoryBucket('send'), 'all');
  assert.equal(viewHistoryBucket('templates'), 'all');
  // Both the first state and the per-event reset effect read it (the reset used to set "all" on mount and lose the capsule).
  const workspace = read('events/[id]/messages/MessagingWorkspace.tsx');
  assert.equal((workspace.match(/viewHistoryBucket\(view\)/g) || []).length, 2);
  assert.doesNotMatch(workspace, /setHistoryBucket\(view === "scheduled"/u);
  // The 확인 badge of the manual-due reservation opens that list.
  assert.equal(nav.consolePageHref('messageScheduled', 'e1'), '/console/events/e1/messages/scheduled');
  assert.match(read('ConsoleShell.tsx'), /if \(pageId === "messages"\) \{\s*if \(showManualDueBadge\)/u);
});

test('경품 지급 stays reachable and lit when 추첨 is off: it hangs under a visible row and search finds it there', () => {
  const ctx = (features) => ({ features, canManageEvidencePhotos: true });
  // 추첨 on: under 라이브 이벤트 현황 (2026-12-22 owner 2차: 럭키드로우 화면은 현황의 설정 화면이라 줄이 없다).
  assert.equal(nav.railPageFor('rewards', ctx(['draw', 'reward'])), 'liveBoard');
  // 추첨 off, 스탬프 + 경품 on: under the booth rows (stamp-goal rewards).
  assert.equal(nav.railPageFor('rewards', ctx(['stamp', 'reward'])), 'booths');
  // 추첨 and 스탬프 off, 경품 on (exit-scan rewards): under 입장·퇴장 현황.
  assert.equal(nav.railPageFor('rewards', ctx(['reward'])), 'operations');
  // Without a context the fixed parent stays.
  assert.equal(nav.railPageFor('rewards'), 'liveBoard');
  const find = (features, parent, query) => nav.eventMenuShortcuts(parent, 'e1', query, ctx(features)).map((item) => item.pageId);
  // 2026-12-22: 경품 추첨 and 모바일 룰렛 are screens of their own now, so the word 경품 finds them too.
  // 2026-12-22 owner (2차): they hang under 라이브 이벤트 현황 now.
  const found = find(['draw', 'reward'], 'liveBoard', '경품');
  for (const pageId of ['draws', 'drawsRoulette', 'rewards']) assert.ok(found.includes(pageId), `경품 finds ${pageId}`);
  assert.deepEqual(find(['stamp', 'reward'], 'booths', '경품 지급'), ['rewards']);
  assert.deepEqual(find(['stamp', 'reward'], 'programsDraw', '경품 지급'), []);
  assert.deepEqual(find(['reward'], 'operations', '경품 지급'), ['rewards']);
  assert.equal(nav.isMenuPageVisible('rewards', ctx(['reward'])), true, 'the screen itself needs only the 경품 feature');
  // A poll-only event: 경품 추첨 (/draws) and 순위 투표 light the 라이브 이벤트 현황 row (2026-12-22 owner 2차).
  assert.equal(nav.railPageFor('draws', ctx(['poll'])), 'liveBoard');
  assert.equal(nav.railPageFor('drawsVote', ctx(['poll'])), 'liveBoard');
  // The shell hands the same context to the rail highlight and to search.
  const shell = read('ConsoleShell.tsx');
  assert.match(shell, /railPageFor\(currentPageId, menuContext\)/u);
  assert.match(shell, /eventMenuShortcuts\(id, eventId \?\? undefined, query, menuContext\)/u);
  // The booth screen links to 경품 지급 too (a visible route in, without search).
  assert.match(read('events/[id]/operations/OperationsWorkspace.tsx'), /consolePageHref\("rewards", eventId\)/u);
  // 2026-12-22 owner (2차): 럭키드로우 화면에는 탭 막대가 없다 — 「＋ 만들기」 목록이 켜진 기능만 보인다.
  assert.doesNotMatch(read('console-ui/ConsoleViewSwitch.tsx'), /럭키드로우 목록/u);
});

test('content tab moves go through the console draft guard and keep the query', () => {
  const content = read('events/[id]/content/ContentWorkspace.tsx');
  assert.match(content, /useConsoleLeaveConfirmation\(\)/u);
  assert.match(content, /if \(href && confirmLeave\(\)\) router\.push\(/u);
  assert.match(content, /confirmLeaveRef\.current\(\)\) router\.replace\(`\$\{href\}\$\{window\.location\.search\}`\)/u);
  // The 「… 편집 ↗」 buttons of the phone preview go through selectTab.
  assert.match(content, /onEditScreen=\{\(next\) => \{ selectTab\(next\);/u);
});

test('old #hash moves keep the query string, before any fragment of the target', () => {
  const redirect = read('LegacyHashRedirect.tsx');
  assert.match(redirect, /const \[path, fragment = ""\] = target\.split\("#"\)/u);
  assert.match(redirect, /router\.replace\(`\$\{joined\}\$\{fragment \? `#\$\{fragment\}` : ""\}`\)/u);
  const draws = read('events/[id]/draws/DrawsWorkspace.tsx');
  // 2026-12-22: one generic move for every screen (vote, roulette, lucky numbers, programs): the target's own path, the query, and the fragment only for programs.
  assert.match(draws, /\$\{FOCUS_PATH\[target\]\}\$\{window\.location\.search\}\$\{target === "draw" \? window\.location\.hash : ""\}`/u);
  assert.match(draws, /const FOCUS_PATH: Record<DrawsFocus, string> = \{ draw: "draws", roulette: "draws\/roulette", lucky: "draws\/lucky", vote: "draws\/vote" \};/u);
});

test('the close flow can close both the stage and the rank vote, under the new menu names', () => {
  const flow = read('events/[id]/reports/EventCloseFlow.tsx');
  assert.match(flow, /\/draws`\)\}>경품 추첨에서 닫기</u);
  assert.match(flow, /\/draws\/vote`\)\}>팀 투표에서 닫기</u);
  assert.doesNotMatch(flow, /럭키드로우·투표에서 닫기/u);
});

test('the dashboard keeps its first screen short on phones: the tab row is a link there, not a row', () => {
  const sw = read('console-ui/ConsoleViewSwitch.tsx');
  assert.match(sw, /hideOnPhone=\{current === "overview"\}/u);
  assert.match(read('console-ui/console-view-switch.module.css'), /@media \(max-width: 480px\) \{ \.switch\[data-phone-hidden="true"\] \{ display: none; \} \}/u);
  const overview = read('events/[id]/EventOverview.tsx');
  assert.match(overview, /className=\{styles\.phoneAnalysisLink\} href=\{`\$\{base\}\/analysis`\}>기간 분석 열기</u);
  assert.match(read('events/[id]/event-overview.module.css'), /\.phoneAnalysisLink \{ display: none; \}/u);
});

test('schedule links open the 타임테이블 row', () => {
  const overview = read('events/[id]/EventOverview.tsx');
  assert.equal((overview.match(/\$\{base\}\/content\/program`/g) || []).length, 4);
  assert.match(read('events/[id]/live/LivePanes.tsx'), /\$\{base\}\/content\/program`\}>일정 추가/u);
});

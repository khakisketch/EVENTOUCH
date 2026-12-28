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

test('old #hash moves keep the query string, before any fragment of the target', () => {
  const redirect = read('LegacyHashRedirect.tsx');
  assert.match(redirect, /const \[path, fragment = ""\] = target\.split\("#"\)/u);
  assert.match(redirect, /router\.replace\(`\$\{joined\}\$\{fragment \? `#\$\{fragment\}` : ""\}`\)/u);
  const draws = read('events/[id]/draws/DrawsWorkspace.tsx');
  // 2026-12-22: one generic move for every screen (vote, roulette, lucky numbers, programs): the target's own path, the query, and the fragment only for programs.
  assert.match(draws, /\$\{FOCUS_PATH\[target\]\}\$\{window\.location\.search\}\$\{target === "draw" \? window\.location\.hash : ""\}`/u);
  assert.match(draws, /const FOCUS_PATH: Record<DrawsFocus, string> = \{ draw: "draws", roulette: "draws\/roulette", lucky: "draws\/lucky", vote: "draws\/vote" \};/u);
});


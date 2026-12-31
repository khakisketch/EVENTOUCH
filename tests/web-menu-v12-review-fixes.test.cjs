'use strict';

// v1.2 (2026-12-17) review fixes of the console menu: the scheduled list is part of the history, 경품 지급 stays reachable when 추첨 is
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

test('the old scheduled list is the 「보낼 예정」 group of the one history, and the badge of a due reservation opens it', () => {
  assert.deepEqual(nav.resolveConsolePage('/console/events/e1/messages/scheduled'), { pageId: 'messages', eventId: 'e1' });
  assert.match(read('events/[id]/messages/scheduled/page.tsx'), /redirect\(consolePageHref\("messages", id\)/u);
  assert.match(read('events/[id]/messages/list/SentHistory.tsx'), /title="보낼 예정">\{waiting\.map\(row\)\}/u);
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


'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

test('period analysis browser regression is an executable blocking CI gate with collected evidence', () => {
  const scripts = JSON.parse(read('package.json')).scripts;
  assert.equal(scripts['web:period-analysis:audit'], 'node scripts/web-period-analysis-audit.cjs');
  const ci = read('.github/workflows/ci.yml');
  assert.match(ci, /for log in[^\n]*\bweb-period-analysis-audit\b/);
  assert.equal(ci.split('run_gate "web-period-analysis-audit" npm run web:period-analysis:audit').length, 2);
  assert.doesNotMatch(ci, /run_gate "web-period-analysis-audit" pending/);
});

test('period analysis audit owns an isolated real fixture and does not mock successful data or reuse its calculation', () => {
  const audit = read('scripts/web-period-analysis-audit.cjs');
  assert.match(audit, /prepareCaptureDir/);
  assert.match(audit, /ensureRunTmpDir/);
  assert.match(audit, /await startAuditFixture\(\)/);
  assert.match(audit, /f\.harness\.database/);
  assert.match(audit, /await f\?\.close\(\)/);
  assert.match(audit, /clock\.setFixedTime/);
  assert.equal((audit.match(/\.fulfill\(/g) || []).length, 1);
  assert.match(audit, /route\.fulfill\(\{ status: 403/);
  assert.match(audit, /timezoneId: 'Asia\/Seoul'/);
  assert.match(audit, /assertNumbers\(page, \[4, 6, 5\], LAST7\)/);
  assert.doesNotMatch(audit, /analyzePeriod|require\([^\n]*period-analysis|\.skip\(|\/Users\//);
});

// Reopened 2026-11-20: 기간 분석 has no rail item.
// v1.2 (2026-12-17): it is a tab of 참가자 현황 (현황 | 기간 분석) and that rail row stays active; 결과 보고서 no longer holds it.
test('workbench navigation keeps the analysis destination reachable from the dashboard', () => {
  const nav = require('../apps/web/app/console/console-navigation.ts');
  assert.equal(nav.railPageFor('analysis'), 'overview');
  assert.ok(read('scripts/web-workbench-audit.cjs').includes('menuGroups'), 'the workbench audit reads the menu module');
  const overview = read('apps/web/app/console/events/[id]/EventOverview.tsx');
  assert.match(overview, /<OverviewViewSwitch eventId=\{eventId\} current="overview" \/>/);
  assert.doesNotMatch(read('apps/web/app/console/events/[id]/reports/ReportsWorkspace.tsx'), /reports-open-analysis/, 'the duplicate card link is gone');
  assert.match(read('apps/web/app/console/console-ui/ConsoleViewSwitch.tsx'), /\{ pageId: "analysis", label: "기간 분석" \}/);
});

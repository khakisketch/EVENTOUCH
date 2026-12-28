'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

test('통계 화면 브라우저 감사는 CI를 막는 검사이고 증거를 남긴다', () => {
  const scripts = JSON.parse(read('package.json')).scripts;
  assert.equal(scripts['web:period-analysis:audit'], 'node scripts/web-period-analysis-audit.cjs');
  const ci = read('.github/workflows/ci.yml');
  assert.match(ci, /for log in[^\n]*\bweb-period-analysis-audit\b/);
  assert.equal(ci.split('run_gate "web-period-analysis-audit" npm run web:period-analysis:audit').length, 2);
  assert.doesNotMatch(ci, /run_gate "web-period-analysis-audit" pending/);
});

test('감사는 격리된 실제 자료를 쓰고, 화면의 셈을 빌려 쓰거나 성공한 답을 지어내지 않는다', () => {
  const audit = read('scripts/web-period-analysis-audit.cjs');
  for (const own of [/prepareCaptureDir/, /ensureRunTmpDir/, /await startAuditFixture\(\)/, /f\.harness\.database/, /await f\?\.close\(\)/, /clock\.setFixedTime/, /timezoneId: 'Asia\/Seoul'/]) assert.match(audit, own);
  assert.equal((audit.match(/\.fulfill\(/g) || []).length, 1);
  assert.match(audit, /route\.fulfill\(\{ status: 403/);
  assert.doesNotMatch(audit, /stats-model|\.skip\(|\/Users\//);
});

test('통계는 「결과 보고서」 메뉴 안의 탭이다', () => {
  const nav = require('../apps/web/app/console/console-navigation.ts');
  assert.equal(nav.railPageFor('analysis'), 'analysis');
  const menu = nav.EVENT_MENU_GROUPS.find((section) => section.items.includes('analysis'));
  assert.equal(menu.label, '결과 보고서');
  assert.deepEqual([...menu.items], ['reports', 'photos', 'analysis']);
});

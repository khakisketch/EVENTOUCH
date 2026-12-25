'use strict';

// Frozen-report archive checklist: each prerequisite reads the live runtime
// state next to its own fix, so the operator never leaves the report detail
// to act. The open report id survives the round-trip in the hash. Print
// hygiene: the print clone drops inner ids and cleans up past afterprint.
// Source contracts pin the wiring; the console audit walks the real flow.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const WEB = path.join(__dirname, '..', 'apps', 'web');
const read = (rel) => fs.readFileSync(path.join(WEB, rel), 'utf8');
const REPORTS = 'app/console/events/[id]/reports/ReportsWorkspace.tsx';

test('each archive prerequisite links to its own fix', () => {
  const workspace = read('app/console/events/[id]/reports/EventCloseFlow.tsx');
  // 2026-12-17: 행사 설정의 「진행 단계」는 없어졌고 단계 전환은 개요의 「진행 단계」 카드(#event-stage)에서 한다.
  assert.match(workspace, /#event-stage/u, 'stage item jumps to the overview stage card');
  assert.doesNotMatch(workspace, /settings#settings-stage/u, 'no step points at the removed settings stage section');
  // V3.3 (2026-12-02): closing intake is on 참가자 › 참가 접수.
  assert.match(workspace, /participants\/registration/u, 'open intake jumps to the intake screen');
  assert.doesNotMatch(workspace, /settings#settings-intake|settings\?closeStep=intake/u, 'no step points at the removed settings section');
  assert.match(workspace, /participants\?status=PENDING/u, 'pending approvals jump to the filtered roster');
  assert.match(workspace, /승인 대기 \{inputs\.pending\}명/u, 'pending count reads the same parent bootstrap state');
  assert.match(read(REPORTS), /pending: state\.metrics\.pending/u, 'hub receives the current pending count, not a second copy');
  assert.match(workspace, /\/programs`/u, 'open programs jump to the program screen');
  assert.match(workspace, /\/draws`/u, 'draw-side opens jump to the draws screen');
  // 2026-12-25: a finished step names its state only; its 「…에서 닫기」 shows while there is something to close.
  assert.match(workspace, /\{inputs\.openModules\.length \? <ProductLink[^>]*>참여 프로그램에서 닫기/u);
  assert.match(workspace, /\{openDrawWork \? <> 럭키드로우·투표·룰렛 진행 중 \{openDrawWork\}개 <ProductLink/u);
  assert.match(workspace, /\{inputs\.registrationOpen \? <ProductLink[^>]*>참가 접수에서 닫기/u);
  assert.match(read(REPORTS), /openDrawWork: readCloseSnapshot\(event, workspace\)\.openDrawWork/u, 'the same count the 마감 bar of the other screens warns with');
});

test('the open report survives a checklist round-trip in the hash', () => {
  const workspace = read(REPORTS);
  assert.match(workspace, /#report-\(\[\^#\]\+\)/u, 'detail id has a hash grammar');
  assert.match(workspace, /const id = decodeURIComponent\(match\[1\]\);[\s\S]*?setDetailId\(id\)/u, 'a copied URL restores the open report');
  assert.match(workspace, /window\.history\.replaceState/u, 'hash sync never pushes history entries');
  assert.doesNotMatch(workspace, /행사 설정 · 진행 단계에서 확인·전환/u, 'the context-losing single link is gone; each item owns its link');
});

test('the report PDF is a separate slide tab: no cloned DOM, no leftover print cleanup', () => {
  const workspace = read(REPORTS);
  assert.doesNotMatch(workspace, /eventouch-report-print|querySelectorAll\("\[id\]"\)|afterprint|pagehide/u);
  assert.match(workspace, /window\.open\(url, "_blank", "noopener"\)/u, 'the slide view opens in its own tab');
});

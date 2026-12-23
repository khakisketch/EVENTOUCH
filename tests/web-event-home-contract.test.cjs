'use strict';

// Static UI contract for the event operator's situation board. Data and writes
// remain server-authoritative; these assertions pin the derived presentation
// rules without booting Next.js or mutating the demo workspace.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const overview = fs.readFileSync(
  path.join(ROOT, 'apps/web/app/console/events/[id]/EventOverview.tsx'),
  'utf8'
);

function between(source, start, end) {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from + start.length);
  assert.notEqual(from, -1, `missing section start: ${start}`);
  assert.notEqual(to, -1, `missing section end: ${end}`);
  return source.slice(from, to);
}

test('event-home-pre-event-metrics-are-compact-and-data-backed', () => {
  const metrics = between(overview, 'function metricsForStage', 'export default function EventOverview');
  assert.match(metrics, /case "DRAFT":\s*case "READY":/);
  for (const label of ['신청', '참가 확정', '승인 대기']) {
    assert.ok(metrics.includes(label), `DRAFT/READY metric missing: ${label}`);
  }
  // Exactly three metric cards: capacity and waitlist survive as metadata,
  // never as a fourth card.
  assert.doesNotMatch(metrics, /대기 명단 \/ 정원/u);
  assert.equal((metrics.match(/label: "신청"|label: overview\.cancellationReview \? "승인 상태" : "참가 확정"|label: "승인 대기"/g) || []).length, 3, 'exactly 3 pre-event metrics');
  assert.match(overview, /capacity|정원/u);
  assert.match(overview, /waitlist|대기/u);
  assert.match(metrics, /return \[\];/);
});

test('event-home-removes-redundant-advisory-and-readiness-blocks', () => {
  assert.doesNotMatch(overview, /problemsForStage|problemList|event-problems-heading/);
  assert.doesNotMatch(overview, /event-operations-heading|운영 준비·가동|operationsGrid/);
  assert.doesNotMatch(overview, /event-stage-heading|submitStageTransition|stageCommandIdRef/);
});

test('event-home-leads-with-action-and-keeps-stage-metrics-and-optional-design-copy', () => {
  // Reading order leads with the work queue, while desktop shows metrics in
  // a separate adjacent column. The basic design remains explicitly optional.
  // 2026-11-19 redesign: preparing opens with the readiness board (ring, counts, check cards) and
  // live opens with the entry board; both come before the work queue, then the schedule.
  const render = overview.slice(overview.indexOf('return (\n    <ConsolePage'));
  // V3.3 V17·V22 (2026-12-02): the stage board (prep cards or the live entry card) leads; 지금 할 일 and the schedule are the two columns
  // of one grid under it (no orange exception strip above the prep board); finished stages keep queue, summary, schedule in order.
  // 2026-12-21 owner: 행사 홈을 codex 시안대로 — the home board (입장 카드 + 4칸) leads on every stage; the stage card and readiness sit below the work grid.
  const heroAt = render.indexOf('{homeBoard}');
  const liveAt = heroAt;
  const gridAt = render.indexOf('<div className={board.workGrid}>');
  const boardQueueAt = render.indexOf('{nowSection}', gridAt);
  const scheduleAt = render.lastIndexOf('headingId="event-runbook-heading"');
  const queueAt = render.indexOf('currentStage !== "ARCHIVED" ? nowSection : null');
  const finishedMetricsAt = render.indexOf('headingId="event-summary-heading"');
  assert.ok(heroAt >= 0 && liveAt < gridAt && gridAt < boardQueueAt, 'the stage board leads, then the work queue');
  assert.doesNotMatch(render, /preparing && nowItems\.length \? nowSection : null/u, 'no exception strip above the prep board');
  assert.ok(boardQueueAt < queueAt && queueAt < finishedMetricsAt && finishedMetricsAt < scheduleAt, 'finished stages keep their summary between the queue and the schedule');
  assert.ok(overview.indexOf('id="event-readiness-heading"') >= 0, 'preparation keeps its readiness checklist');
  assert.match(overview, /\) : currentStage !== "ARCHIVED" \? nowSection : null/u, 'archived events omit the queue while retaining metrics and close status');
  assert.ok(overview.indexOf('{stageCard}') >= 0 && overview.indexOf('{stageCard}') < overview.indexOf('{prepHero}'), 'the 진행 단계 card (steps) tops the board above the counts (2026-12-14)');
  assert.ok(render.indexOf('headingId="event-close-status-heading"') < finishedMetricsAt, 'finished events keep close status ahead of metrics');
  assert.match(overview, /href=\{`\$\{base\}\/analysis`\}/u, '기간 분석은 전용 화면으로 연결하는 한 줄만 둔다');
  assert.doesNotMatch(overview, /analysisDetails|<summary>기간 분석<\/summary>/u, '운영 현황에는 기간 분석 접이식을 두지 않는다');
  assert.match(overview, /recentCompact/u);
  assert.match(overview, /기본 디자인 사용 중/u);
  assert.match(overview, /꾸미기는 선택 사항/u);
  assert.doesNotMatch(overview, /아직 게시하지 않았습니다/u);
});

test('event-home-entry-rate-matches-the-report-definition', () => {
  assert.match(overview, /records\(workspace\.participants\)\.filter\(\s*\(person\) => String\(person\.status \|\| ""\)\.toUpperCase\(\) !== "CANCELLED"\s*\)/);
  assert.match(overview, /const everIn = participantRows\.filter\(\(person\) => person\.everIn === true\)\.length/);
  // 완료 요약과 보고서는 신청 기준을 유지한다(보고서 계약).
  assert.match(overview, /entryRate: registered \? Math\.round\(\(everIn \/ registered\) \* 100\) : 0/);
  assert.match(overview, /"취소 제외"\} 등록 대비/);
  assert.doesNotMatch(overview, /승인된 참가자[^\n]*입장률/);
});

test('event-home-live-board-uses-the-field-mode-denominator', () => {
  // 2026-11-29 선택 A: 진행 중 카드는 현장 모드와 같은 참가 확정 분모를 쓴다.
  assert.match(overview, /const everInApproved = approved\.filter\(\(person\) => person\.everIn === true\)\.length/);
  assert.match(overview, /const liveEntryRate = overview\.approved \? Math\.round\(\(overview\.everInApproved \/ overview\.approved\) \* 100\) : 0/);
  const liveBoard = between(overview, 'const liveBoard = live ? (', '// 기록이 0건이면 최근 출입은');
  assert.match(liveBoard, /<strong>\{overview\.everInApproved\}<span>명<\/span><\/strong>/);
  assert.match(liveBoard, /\/ 참가 확정 \{overview\.approved\}명/u);
  assert.match(liveBoard, /입장 진행 \$\{overview\.everInApproved\}\/\$\{overview\.approved\}명, 참가 확정 대비 \$\{liveEntryRate\}%/u);
  // Reopened 2026-12-02 (E3): the card names its own basis; the foot only explains the count basis during a cancellation review.
  // Waiting approvals stay in 「지금 할 일」; no waitlist, desk count or last-entry line fills the foot.
  assert.match(overview, /const liveEntryBasis = overview\.cancellationReview \? <p className=\{styles\.entryBasis\}>취소 기록 확인 필요 인원 포함<\/p> : null;/u);
  assert.doesNotMatch(overview, /liveFootParts/u);
  assert.doesNotMatch(between(overview, 'const liveEntryBasis', 'One legend ties'), /pendingApproval|waitlist|openEntryDeskCount/u, 'the live foot carries nothing but the count basis');
  assert.match(overview, /\{liveEntryBasis \? <div className=\{board\.liveFoot\}>\{liveEntryBasis\}<\/div> : null\}/u, 'no foot when there is nothing to say');
});

test('event-home-refresh-stamps-a-successful-read-and-wakes-the-shell', () => {
  assert.match(overview, /updatedAt: now\.toISOString\(\)/);
  assert.match(overview, /<time dateTime=\{overview\.updatedAt\}>마지막 갱신/);
  // Focus still refreshes the page. The timer is scoped to the live
  // operator overview and manual refresh still wakes the shell.
  // 2026-12-02 (G5): the empty recent-entries line no longer explains the refresh policy; the policy itself is the subscription below.
  assert.doesNotMatch(overview, /다른 화면에서 돌아오면 갱신/);
  assert.match(overview, /subscribeConsoleFreshness/);
  assert.match(overview, /const endpoint = `\/api\/events\/\$\{encodeURIComponent\(eventId\)\}\/bootstrap`/);
  assert.match(overview, /consoleFetch\(version \? `\$\{endpoint\}\?ifVersion=\$\{encodeURIComponent\(version\)\}&messageRecipientReview=1` : `\$\{endpoint\}\?messageRecipientReview=1`, \{\s*cache: "no-store", signal: controller\.signal/);
  assert.match(overview, /setReloadRequest\(\(\{ sequence \}\) => \(\{ sequence: sequence \+ 1, automatic: false \}\)\)/);
  assert.match(overview, /eventouch:shell-reload/);
  assert.match(overview, /formatCheckTime\(check\.at\)/);
  assert.match(overview, /<time className=\{styles\.checkTime\} dateTime=\{check\.at \|\| undefined\}>/);
});

test('event-home-keeps-permission-and-stage-transition-contracts', () => {
  assert.match(overview, /loginHrefForLocation\(window\.location\.pathname, window\.location\.search\)/);
  // 2026-12-14 (owner): the transition runs from the 개요 card; StageTransition is the one executor.
  const settings = fs.readFileSync(path.join(ROOT, 'apps/web/app/console/events/[id]/StageTransition.tsx'), 'utf8');
  assert.match(settings, /\/api\/events\/\$\{encodeURIComponent\(eventId\)\}\/commands/);
  assert.match(settings, /command: "event\.stage"/);
  assert.match(settings, /commandIdRef\.current \?\?= randomCommandId\(\)/);
  assert.match(settings, /const payload = \{ stage: attempt\.stage \}/);
  assert.match(settings, /setConfirming\(true\)/);
  const confirmation = fs.readFileSync(path.join(ROOT, 'apps/web/app/console/console-ui/StageTransitionConfirmation.tsx'), 'utf8');
  assert.match(settings, /<StageTransitionConfirmation/);
  assert.match(confirmation, /단계로 전환할까요/);
  assert.match(confirmation, /취소/);
  assert.match(overview, /"단계 미정"|단계 미정/);
  assert.doesNotMatch(overview, /stage:\s*"(?:LIVE|ARCHIVED)"\s*\}/);
  assert.doesNotMatch(overview, /submitStageTransition|setStageConfirm|stageCommandIdRef/);
  assert.doesNotMatch(overview, /window\.confirm/);
  assert.doesNotMatch(overview, /localStorage|sessionStorage/);
  assert.doesNotMatch(overview, /className="notice"/);
});

test('event-home-page-remains-a-thin-wrapper', () => {
  const page = fs.readFileSync(
    path.join(ROOT, 'apps/web/app/console/events/[id]/page.tsx'),
    'utf8'
  );
  assert.match(page, /<EventOverview eventId=\{id\} \/>/);
  assert.doesNotMatch(page, /fetch\(|\/commands|useState/);
});

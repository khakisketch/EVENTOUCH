'use strict';

const { test } = require('node:test');
const { readMessageWorkspaceSource } = require('./helpers/message-sources.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');

function read(relativePath) {
  return fs.readFileSync(path.join(ROOT, relativePath), 'utf8');
}

function between(source, start, end) {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from + start.length);
  assert.notEqual(from, -1, `missing section start: ${start}`);
  assert.notEqual(to, -1, `missing section end: ${end}`);
  return source.slice(from, to);
}

test('event navigation badges count only operator follow-up and link pending approvals directly', () => {
  const shell = read('apps/web/app/console/ConsoleShell.tsx');
  // Hub rail: hrefs resolve in pageHref and badges render in
  // renderPageBadges, while the badge booleans stay hoisted display gates.
  const subnav = between(shell, 'function pageHref(', 'function renderEventHubs(');
  // The attention badge also covers manually-due sends; the deep link still
  // lands on the attention history, never a bare list.
  // v1.2 (2026-12-17): the manually-due badge moved from the messages row to its own row, 문자 발송 대기 목록 (messageScheduled).
  assert.match(subnav, /if \(pageId === "messages"\) \{\s*if \(showManualDueBadge\)/u);
  assert.match(subnav, /pageId === "messages"[\s\S]*showMessageAttentionBadge/u);

  // Badge counts come from the directory event summaries (server-counted
  // pending approvals and attention campaigns), never from a client-side
  // participant scan: the shell holds no roster.
  assert.match(shell, /const pendingOf = \(eventId: string\): number =>/);
  assert.match(shell, /typeof event\?\.pending === "number" \? event\.pending : 0/);
  assert.doesNotMatch(shell, /person\.status === "PENDING"/, "no client-side roster scan for badges");
  assert.match(shell, /const messageAttentionOf = \(eventId: string\): number =>/);
  // The attention statuses are defined where campaigns are read (the
  // messages screen); the shell consumes server-counted directory and
  // server-evaluated reservation summaries, without a client status list.
  assert.match(shell, /typeof event\?\.messageAttention === "number" \? event\.messageAttention : 0/);
  assert.doesNotMatch(shell, /\["FAILED", "PARTIAL", "NEEDS_CONNECTION"\]/, "shell holds no status list");
  assert.match(shell, /function isApprovalQueueRelevant\(stage: string\)/);
  // Rail C1 (2026-12-01): one per-event count feeds both the card badge (other events)
  // and the switch list; ended and archived queues are left out of both.
  const waiting = between(shell, 'const pendingByEvent = Object.fromEntries(events', 'const roleLabel');
  assert.match(waiting, /pending: pendingOf\(text\(item\.id\)\)/);
  assert.match(waiting, /item\.pending > 0 && isApprovalQueueRelevant\(item\.stage\)/);
  assert.match(shell, /\["AGENCY", "MANAGER"\]\.includes\(shellData\.role\)/);
  assert.match(shell, /This is a display gate only; server reads and command authorization remain authoritative/);
  assert.match(shell, /isApprovalQueueRelevant\(eventMeta\.stage\)/);
  assert.match(shell, /eventMeta\.messageAttention > 0/);
  assert.match(shell, /messageSummary\.status === "blocked"/);
  assert.match(shell, /messageSummary\.status === "unknown"/);
  assert.match(subnav, /messages\?attention=1/);
  assert.match(subnav, /showPendingApprovalBadge/);
  assert.match(subnav, /participants\?status=PENDING/);
  assert.match(subnav, /nav-badge" role="img" aria-label=\{`승인 대기/);
  assert.match(subnav, /nav-badge" role="img" aria-label="발송 기록에 확인할 항목이 있습니다"/);
  assert.match(shell, /const switcherPending = showOperatorNavBadges \? shellData\?\.pendingByEvent : undefined;/, 'the same display gate as the menu badges');
  assert.match(shell, /const otherEventsPending = Object\.entries\(switcherPending \?\? \{\}\)\s*\.reduce\(\(sum, \[id, count\]\) => \(id === eventId \? sum : sum \+ count\), 0\);/, 'the current event is not counted on its own card');
  assert.match(shell, /\{otherEventsPending > 0 \? \(\s*<span className="console-event-count" role="img" aria-label=\{`다른 행사 승인 대기 \$\{otherEventsPending\}건`\} title=\{`다른 행사 승인 대기 \$\{otherEventsPending\}건`\}>/);
  assert.doesNotMatch(shell, /triage/);
});

test('message badge opens the attention campaign history with a clear path back to all campaigns', () => {
  const messages = readMessageWorkspaceSource();

  assert.match(messages, /useSearchParams/);
  assert.match(messages, /const ATTENTION_STATUSES = \["FAILED", "PARTIAL", "NEEDS_CONNECTION"\]/);
  assert.match(messages, /setAttentionOnly\(attentionParam === "1"\)/);
  // Reopened 2026-12-06 (owner: W17 작업 탭 정리): 발송 관리는 상태 버킷(발송 예정·완료·실패취소) + 확인 필요 겹침 플래그의 단일 목록이다.
  assert.match(messages, /const listFilter: ListFilter = \{ bucket: historyBucket, attentionOnly, channel: historyChannel, query: historyQuery \}/u);
  assert.match(messages, /visibleCampaigns = sortListCampaigns\(\s*applyListFilter\(state\.campaigns, listFilter,/u);
  assert.match(messages, /history-heading[\s\S]*scrollIntoView/);
  // The attention toggle carries no custom accessible name: it reads from the visible label plus badge
  // (axe label-content-name-mismatch); the filter group names the purpose.
  assert.doesNotMatch(messages, /toggle=\{[^}]*ariaLabel/u);
});

test('the 개요 stage card owns forward-only stage confirmation and reuses the command id after an uncertain response', () => {
  // 2026-12-14 (owner): the transition moved from 행사 설정 to the 개요; StageTransition is the one executor.
  const stage = read('apps/web/app/console/events/[id]/StageTransition.tsx');
  const confirmation = read('apps/web/app/console/console-ui/StageTransitionConfirmation.tsx');
  assert.match(stage, /<StageTransitionConfirmation[^>]+label=\{label\}/);
  assert.match(stage, /retry=\{Boolean\(commandIdRef\.current && error\)\}/);
  assert.match(confirmation, /<ConsoleDialog title=\{`「\$\{label\}」 단계로 전환할까요\?`\} alert/);
  assert.match(confirmation, /aria-label=\{`\$\{actionText\} · \$\{label\} 단계로`\}/, 'accessible name includes the complete visible action plus its stage target');
  assert.match(confirmation, /같은 요청 다시 시도/);
  assert.match(confirmation, />\s*취소\s*</);
  assert.match(stage, /commandIdRef\.current \?\?= randomCommandId\(\)/);
  assert.match(stage, /command: "event\.stage"/);
  assert.match(stage, /setPending\(attempt\)/);
  assert.match(stage, /void send\(pending, true\)/);
  assert.match(stage, /command-receipts/);
  assert.match(stage, /confirmsSettingsCommand\("event\.stage"/);
  const overview = read('apps/web/app/console/events/[id]/EventOverview.tsx');
  assert.match(overview, /입장 데스크를 하나 이상 가동하세요/);
  assert.match(overview, /접수를 닫고, 진행 중인 참여 프로그램도 모두 닫아야/);
  assert.match(overview, /stageTransitionGuard\(/);
});

test('overview uses a labeled entry progress visualization and removes action/problem/readiness blocks', () => {
  const overview = read('apps/web/app/console/events/[id]/EventOverview.tsx');

  assert.match(overview, /role="progressbar"/);
  assert.match(overview, /aria-label=\{`입장 진행/);
  assert.match(overview, /"취소 제외"\} 등록 대비/);
  assert.match(overview, /확정자 중 미입장/);
  assert.match(overview, /surveyResponseCount !== null/);
  assert.match(overview, /getReportStatus\(overview\)/);
  assert.match(overview, /const registered = participantRows\.length/);
  assert.match(overview, /overview\.canManageEvent \? \(/);
  assert.match(overview, /행사 지표는 행사 운영자에게 표시됩니다/);
  // Exactly three pre-event metric cards; capacity/waitlist stay as metadata.
  assert.equal((overview.match(/label: "신청"|label: overview\.cancellationReview \? "승인 상태" : "참가 확정"|label: "승인 대기"/g) || []).length, 3);
  assert.doesNotMatch(overview, /label: "대기 명단 \/ 정원"/u);
  assert.match(overview, /정원/u);
  assert.doesNotMatch(overview, /event-problems-heading|problemsForStage|problemList/);
  assert.doesNotMatch(overview, /event-operations-heading|운영 준비·가동|operationsGrid/);
  assert.doesNotMatch(overview, /event-stage-heading|submitStageTransition|stageCommandIdRef/);
});

test('recent activity refresh stays icon-only, accessible and reduced-motion aware', () => {
  const overview = read('apps/web/app/console/events/[id]/EventOverview.tsx');
  const css = read('apps/web/app/console/events/[id]/event-overview.module.css');

  assert.match(overview, /<ConsoleRefreshButton label="새로고침"/);
  assert.match(overview, /title="출입 기록 새로고침"/);
  assert.match(overview, /busy=\{refreshing\}/);
  assert.match(overview, /<time dateTime=\{overview\.updatedAt\}>마지막 갱신/);
  assert.match(overview, /<time className=\{styles\.checkTime\} dateTime=\{check\.at \|\| undefined\}>/);
  assert.match(overview, /formatCheckTime\(check\.at\)/);
  assert.match(css, /\.refreshButton\s*\{[\s\S]*?width: 44px/);
  assert.match(css, /\.refreshButton svg[\s\S]*?width: 20px/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  // Reopened 2026-11-20 (디자인 시스템 적용): the feed rows are the shared ListRow with a ConsoleAvatar and a StatusPill.
  assert.match(overview, /<ListRow[\s\S]*?<ConsoleAvatar[\s\S]*?<StatusPill/u);
});

// W13 (2026-12-02, owner chose card option B; replaces W3's brand-coloured number): the other-events count on the rail's event
// card is a small brand dot at the card's top right. The number is not drawn (it is in the event list); the accessible
// name and title keep "다른 행사 승인 대기 N건".
test('W13: the other-events approval count is a small brand dot at the card corner, never a number on the card face', () => {
  const css = read('apps/web/app/globals.css');
  const rule = between(css, '.console-event-count {', '}');
  assert.match(rule, /position: absolute;/);
  assert.match(rule, /width: 9px;\s*height: 9px;\s*border-radius: 50%;\s*background: var\(--brand\);/);
  assert.match(rule, /font-size: 0;/, 'the digit is not drawn');
  const trigger = read('apps/web/app/console/console-ui/event-switcher.module.css');
  assert.match(trigger, /\.root\[data-variant="rail"\] \.trigger,\s*\.root\[data-variant="drawer"\] \.trigger \{\s*position: relative;/, 'the dot is anchored to the card button');
});

test('2026-12-25 owner: the top bar shows the other-events approvals dot beside the event name', () => {
  const fs = require('node:fs'), path = require('node:path');
  const shellSource = fs.readFileSync(path.join(__dirname, '..', 'apps/web/app/console/ConsoleShell.tsx'), 'utf8');
  const bar = fs.readFileSync(path.join(__dirname, '..', 'apps/web/app/console/console-ui/console-eventbar.module.css'), 'utf8');
  assert.match(shellSource, /\{otherEventsPending > 0 \? <span className=\{barStyles\.pending\} role="img" aria-label=\{`다른 행사 승인 대기 \$\{otherEventsPending\}건`\}/u);
  assert.match(bar, /\.pending \{[^}]*width: 9px;[^}]*background: var\(--brand\);[^}]*font-size: 0;/su);
});

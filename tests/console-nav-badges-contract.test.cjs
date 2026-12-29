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
  assert.match(subnav, /nav-badge" role="img" aria-label="보낸 내역에 확인할 것이 있습니다"/);
  assert.match(shell, /const switcherPending = showOperatorNavBadges \? shellData\?\.pendingByEvent : undefined;/, 'the same display gate as the menu badges');
  assert.match(shell, /const otherEventsPending = Object\.entries\(switcherPending \?\? \{\}\)\s*\.reduce\(\(sum, \[id, count\]\) => \(id === eventId \? sum : sum \+ count\), 0\);/, 'the current event is not counted on its own card');
  assert.match(shell, /\{otherEventsPending > 0 \? \(\s*<span className="console-event-count" role="img" aria-label=\{`다른 행사 승인 대기 \$\{otherEventsPending\}건`\} title=\{`다른 행사 승인 대기 \$\{otherEventsPending\}건`\}>/);
  assert.doesNotMatch(shell, /triage/);
});

test('message badge opens the messages to check, with a clear path back to all of them', () => {
  const messages = readMessageWorkspaceSource();
  // Which messages these are is run in web-sent-history: the badge and the list read the same rule (lib/message-attention).
  assert.match(messages, /const attentionParam = new URLSearchParams\(search\)\.get\("attention"\) === "1";/u);
  assert.match(messages, /current\.attention === attentionParam \? current : \{ \.\.\.SENT_VIEW, attention: attentionParam \}/u, 'pressing the badge on this screen only changes the address');
  assert.match(messages, /<button id="message-history-all" type="button" onClick=\{\(\) => change\(\{ attention: false \}\)\}>모두 보기<\/button>/u);
  assert.match(messages, /url\.searchParams\.delete\("attention"\); window\.history\.replaceState\(window\.history\.state,/u, 'the address does not bring the filter back');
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

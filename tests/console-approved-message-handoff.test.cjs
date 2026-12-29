'use strict';

// Bulk approval -> message follow-up. The approval success copy stays, and only a proven approval offers the follow-up link,
// with exactly the approved ids. The link opens the 「메시지 보내기」 popup with those people chosen; nothing is sent by it.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadWebModule, readWeb: read, EVENT } = require('./helpers/web-module.cjs');

const LIST = `${EVENT}/participants/ParticipantList.tsx`;
const { buildMessageHandoffHref } = loadWebModule('app/console/console-handoff.ts');
const { sendStartFrom } = loadWebModule(`${EVENT}/messages/send/send-model.ts`);

test('the link carries exactly the chosen people, and the popup reads back the same people', () => {
  assert.equal(buildMessageHandoffHref('event-1', ['p1', 'p2']), '/console/events/event-1/messages?send=1&to=p1%2Cp2');
  assert.equal(buildMessageHandoffHref('event-1', ['p1', ' p1 ', '', 'p2']), '/console/events/event-1/messages?send=1&to=p1%2Cp2', 'dedupes and drops blanks; never invents ids');
  assert.equal(buildMessageHandoffHref('event 1', []), '/console/events/event%201/messages?send=1&to=');
  const opened = (ids) => sendStartFrom(new URL(buildMessageHandoffHref('event 1', ids), 'https://eventouch.invalid').search);
  assert.deepEqual(opened(['p1', 'p2']), { kind: 'people', ids: ['p1', 'p2'] });
  assert.deepEqual(opened([]), { kind: 'new' }, 'nobody named: the popup asks who');
  assert.deepEqual(sendStartFrom('?to=p1,p2&status=APPROVED'), { kind: 'people', ids: ['p1', 'p2'] }, 'an old shared link still names the same people');
});

// --- roster wiring --------------------------------------------------------------

test('bulk approval keeps its success copy and links only proven approvals', () => {
  const list = read(LIST);
  assert.match(list, /명의 참가를 승인했습니다\./u);
  assert.match(list, /대기 명단 \$\{applied\}명의 참가를 확정했습니다\./u);
  // The people just approved stay in view: a filter that would hide them goes back to 전체.
  assert.match(list, /if \(statusFilter === attempt\.sourceStatus\) setStatusFilter\(""\);/u);
  // The follow-up is the notice's own button and names its destination and filter.
  assert.match(list, /label: "메시지 보내기", id: "roster-approved-message", href: buildMessageHandoffHref\(eventId, approvedHandoffIds\)/u, 'stable selector for the follow-up; only the approved ids travel');
  // Lifecycle: cleared on every new attempt, set only on proven success,
  // cleared by every other success notice and on event switch.
  assert.match(list, /const \[approvedHandoffIds, setApprovedHandoffIds\] = useState<string\[\] \| null>\(null\)/u);
  const approveAt = list.indexOf('async function approveSelected(retry = false,');
  assert.ok(approveAt >= 0, 'bulk approval and explicit retry exist');
  const approveBody = list.slice(approveAt, list.indexOf('async function createParticipant()', approveAt));
  assert.match(approveBody, /setApprovedHandoffIds\(null\)/u, 'a new attempt drops the old link first');
  assert.match(approveBody, /setApprovedHandoffIds\(ids\)/u, 'proven success arms exactly this approval');
  assert.equal(approveBody.match(/setApprovedHandoffIds\(ids\)/g)?.length ?? 0, 1, 'one arming point');
  const failureAt = approveBody.indexOf('if (!res.ok)');
  const failureBody = approveBody.slice(failureAt, approveBody.indexOf('// Proven success only:', failureAt));
  assert.doesNotMatch(failureBody, /setApprovedHandoffIds\(ids\)/u, 'failure never arms the link');
  assert.match(failureBody, /participantRecordMatches\(entry, id, "APPROVED"\)/u, 'every original target must be confirmed before follow-up');
  assert.match(list, /setApprovedHandoffIds\(null\);\s*\n\s*setNotice\(`\$\{added\}님을 등록했습니다\./u, 'other notices clear it');
});

test('bulk approval still validates and recovers exactly as before', () => {
  const list = read(LIST);
  assert.match(list, /command: "participant\.status"/u);
  assert.match(list, /payload: \{ ids, status: "APPROVED", expectedStatus: attempt\.sourceStatus \}/u, 'bulk approval requires the frozen reviewed status');
  assert.match(list, /sourceStatus: "PENDING" \| "WAITLIST"/u, 'each attempt freezes whether it approves pending or waitlisted participants');
  assert.match(list, /선택한 참가자 중 승인 대기 중인 사람이 없습니다\./u, 'empty attempt still explains itself');
  assert.match(list, /같은 내용으로 다시 시도하세요\./u, 'lost responses still retry the same request');
  assert.match(list, /pendingBulkRef = useRef<BulkApprovalAttempt \| null>/u, 'unconfirmed bulk request retains a frozen attempt');
  assert.match(list, /if \(pendingBulkRef\.current\) return;/u, 'a changed selection cannot replace an unresolved attempt');
  assert.match(list, /id="roster-bulk-retry-message" action=\{\{[^\n]*onClick: \(\) => void approveSelected\(true\) \}\}/u, 'unresolved attempt has its own retry');
});

// --- messaging wiring --------------------------------------------------------------

test('the address opens the popup once and never sends', () => {
  const source = read(`${EVENT}/messages/MessagingWorkspace.tsx`);
  const start = source.indexOf('// 주소로 부른 창은 한 번만 연다'), effect = source.slice(start, source.indexOf('  }, [wanted, state]);', start));
  assert.ok(start > 0 && effect.length > 0);
  assert.match(effect, /for \(const key of \["send", "copy", "edit", "template", "to", "status"\]\) url\.searchParams\.delete\(key\)/u, 'a reload or a step back does not open it again');
  assert.match(effect, /window\.history\.replaceState\(window\.history\.state,/u, 'the router state stays');
  assert.match(effect, /if \(!state\.canManage \|\| !state\.canWriteMessages \|\| state\.stage === "ARCHIVED"\) return;/u, 'never on a locked screen');
  assert.match(effect, /wanted\.ids\.includes\(person\.id\) && recipientEligible\(person\)/u, 'people who cannot receive are said, not silently sent to');
  assert.doesNotMatch(effect, /work\.run|post\(|consoleFetch|message\.create/u, 'the handoff never sends');
});

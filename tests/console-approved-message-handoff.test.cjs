'use strict';

// Bulk-approval -> message follow-up (candidate 6). The approval success
// copy stays, and only a proven approval offers the follow-up link with
// exactly the approved ids plus an explicit approved filter. Messaging
// reuses its existing handoff selection; the status param only names the
// filter. Source-only wiring plus behavioral checks of the real helper.

const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const WEB = path.join(__dirname, '..', 'apps', 'web');
const read = (rel) => fs.readFileSync(path.join(WEB, rel), 'utf8');
const LIST = 'app/console/events/[id]/participants/ParticipantList.tsx';
const MESSAGES = 'app/console/events/[id]/messages/MessagingWorkspace.tsx';

let handoff = null;
before(async () => {
  const web = path.join(WEB, 'app');
  const dir = '/tmp/opencode/eventouch-handoff-under-test';
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'event-stage.ts'),
    fs.readFileSync(path.join(web, 'event-stage.ts'), 'utf8')
  );
  const source = fs.readFileSync(path.join(web, 'console', 'console-handoff.ts'), 'utf8');
  const rewritten = source.replace(
    /from\s+["']\.\.\/event-stage["']/,
    'from "./event-stage.ts"'
  );
  assert.notEqual(rewritten, source, 'helper must reuse eventStageLabel, not a copy');
  const helperPath = path.join(dir, 'console-handoff.under-test.ts');
  fs.writeFileSync(helperPath, rewritten);
  handoff = await import(`file://${helperPath}`);
});

// --- helper behavior ----------------------------------------------------------

test('recipient status reader: explicit allowlist, absent leaves the filter, bad is safe', () => {
  assert.equal(handoff.readRecipientStatusHandoff('?to=a&status=APPROVED'), 'APPROVED');
  assert.equal(handoff.readRecipientStatusHandoff('?to=a&status=pending'), 'PENDING');
  assert.equal(handoff.readRecipientStatusHandoff('?to=a&status=Waitlist'), 'WAITLIST');
  assert.equal(handoff.readRecipientStatusHandoff('?to=a&status=ALL'), 'ALL');
  assert.equal(handoff.readRecipientStatusHandoff('?to=a'), null);
  assert.equal(handoff.readRecipientStatusHandoff('?status=BOGUS&to=a'), 'APPROVED');
  assert.equal(handoff.readRecipientStatusHandoff('?status=CANCELLED&to=a'), 'APPROVED');
  assert.equal(handoff.readRecipientStatusHandoff('?status=&to=a'), 'APPROVED');
  assert.equal(handoff.readRecipientStatusHandoff(''), null);
});

test('approved handoff href carries exactly the approved ids plus the filter', () => {
  assert.equal(
    handoff.buildApprovedMessageHandoffHref('event-1', ['p1', 'p2']),
    '/console/events/event-1/messages/compose?to=p1%2Cp2&status=APPROVED'
  );
  // Dedupes and drops blanks; never invents ids.
  assert.equal(
    handoff.buildApprovedMessageHandoffHref('event-1', ['p1', ' p1 ', '', 'p2']),
    '/console/events/event-1/messages/compose?to=p1%2Cp2&status=APPROVED'
  );
  assert.equal(
    handoff.buildApprovedMessageHandoffHref('event 1', []),
    '/console/events/event%201/messages/compose?to=&status=APPROVED'
  );
});

// V3.3 U4: 참가자 상세의 「메시지 작성」 names the person's own status when the composer accepts it.
test('single-person message handoff names the status the composer accepts, otherwise ?to= only', () => {
  assert.equal(handoff.buildMessageHandoffHref('e1', ['p1'], 'PENDING'), '/console/events/e1/messages/compose?to=p1&status=PENDING');
  assert.equal(handoff.buildMessageHandoffHref('e1', ['p1'], 'waitlist'), '/console/events/e1/messages/compose?to=p1&status=WAITLIST');
  assert.equal(handoff.buildMessageHandoffHref('e1', ['p1'], 'APPROVED'), handoff.buildApprovedMessageHandoffHref('e1', ['p1']));
  assert.equal(handoff.buildMessageHandoffHref('e1', ['p1'], 'CANCELLED'), '/console/events/e1/messages/compose?to=p1');
  assert.equal(handoff.buildMessageHandoffHref('e1', ['p1']), '/console/events/e1/messages/compose?to=p1');
});

// --- roster wiring --------------------------------------------------------------

test('bulk approval keeps its success copy and links only proven approvals', () => {
  const list = read(LIST);
  assert.match(list, /명의 참가를 승인했습니다\./u);
  assert.match(list, /대기 명단 \$\{applied\}명의 참가를 확정했습니다\./u);
  // The people just approved stay in view: a filter that would hide them goes back to 전체.
  assert.match(list, /if \(statusFilter === attempt\.sourceStatus\) setStatusFilter\(""\);/u);
  // The follow-up is the notice's own button and names its destination and filter.
  assert.match(list, /label: "메시지 보내기", id: "roster-approved-message", href: buildApprovedMessageHandoffHref/u, 'stable selector for the follow-up');
  assert.match(list, /buildApprovedMessageHandoffHref\(eventId, approvedHandoffIds\)/u, 'only the approved ids travel');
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

test('messaging applies the handoff status to the filter only, selection untouched', () => {
  const source = read(MESSAGES);
  assert.match(source, /readRecipientStatusHandoff\(window\.location\.search\)/u);
  assert.match(source, /if \(handoffStatus !== null\) setRecipientStatus\(handoffStatus\)/u, 'absent leaves the filter alone');
  assert.match(source, /url\.searchParams\.delete\("status"\)/u, 'the consumed filter does not linger in the URL');
  assert.match(source, /url\.searchParams\.delete\("to"\)/u, 'the existing consume stays');
  assert.match(source, /window\.history\.replaceState/u, 'no navigation on consume');
  // Existing handoff mechanics are untouched.
  assert.match(source, /params\.get\("to"\)/u);
  assert.match(source, /handoffAppliedRef/u);
  assert.match(source, /인계받았습니다/u);
  assert.match(source, /setShowSelectedOnly\(true\)/u);
  const handoffAt = source.indexOf('Roster→message handoff');
  const handoffBody = source.slice(handoffAt, source.indexOf('}, [state, eventId, mode]);', handoffAt));
  // The handoff prepares selection/notice only; routing it to the dedicated
  // compose screen is the entry link's job (page.tsx redirect), never a
  // command from this effect. Bound the check to the list branch so the
  // compose-entry loader below (which shares the effect) is not blamed.
  const toBranch = handoffBody.slice(handoffBody.indexOf('let raw: string[]'));
  assert.ok(toBranch.includes('params.get("to")'), 'the checked slice is the real ?to= branch');
  assert.doesNotMatch(toBranch, /router\.(push|replace)/u, 'the handoff never navigates by itself');
  assert.doesNotMatch(handoffBody, /postCommand|executeCampaignCreate|message\.create/u, 'the handoff never sends');
});


test('legacy recipient links redirect with first values and nothing else', () => {
  const href = handoff.legacyMessageComposeHref('event 1', {
    to: ['p1,p2', 'p3'], status: ['PENDING', 'APPROVED'], unrelated: 'ignored',
  });
  const url = new URL(href, 'https://eventouch.invalid');
  assert.equal(url.pathname, '/console/events/event%201/messages/compose');
  assert.equal(url.searchParams.get('to'), 'p1,p2');
  assert.equal(url.searchParams.get('status'), 'PENDING');
  assert.equal(url.searchParams.has('unrelated'), false);
  for (const query of [{}, {to: ''}, {to: [ '', 'p1' ]}, {to: ' , , '}, {to: []}]) {
    assert.equal(handoff.legacyMessageComposeHref('e', query), null);
  }
  const route = read('app/console/events/[id]/messages/page.tsx');
  assert.match(route, /const composeHref = legacyMessageComposeHref\(id, await searchParams\);\s*if \(composeHref\) redirect\(composeHref\);/u);
});

test('the roster ?to= handoff also applies on the compose route (browser path: scripts/web-message-handoff-audit.cjs)', () => {
  const source = read(MESSAGES);
  const start = source.indexOf('Roster→message handoff');
  const effect = source.slice(start, source.indexOf('}, [state, eventId, mode]);', start));
  assert.doesNotMatch(effect, /if \(!entry\) return;/u, 'compose without an entry falls through to the ?to= handoff');
  assert.match(effect, /if \(entry\) \{\s*handoffAppliedRef\.current = eventId;/u, 'a compose entry still wins and is applied once');
  const strip = effect.slice(effect.indexOf('const stripEntryParams'), effect.indexOf('if (entry) {'));
  for (const param of ['copy', 'edit', 'template', 'to', 'status']) assert.ok(strip.includes(`searchParams.delete("${param}")`), `entry clean-up removes ?${param}=`);
  assert.match(source, /\{handoffNotice && !messagesLocked \? <ConsoleNotice tone="info" role="status" id="handoff-notice">/u, 'the notice never shows on a locked screen');
});

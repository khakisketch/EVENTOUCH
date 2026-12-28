'use strict';

// Scoped roster + create-retry contract for the participant systematic pass:
// compact row-style roster with URL-synced filters and fingerprint-based
// same-request retries. Static source assertions on purpose: they pin the
// seam without booting Next.js. Rendered verification happens outside the
// suite (main owns DB/browser/servers).

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const WEB = path.join(__dirname, '..', 'apps', 'web');

function read(rel) {
  return fs.readFileSync(path.join(WEB, rel), 'utf8');
}

test('web-participant-row-reuse-prefills-name-company-only-and-guards-dirty-forms', () => {
  const list = read('app/console/events/[id]/participants/ParticipantList.tsx');
  // One explicit per-row action, gated by the existing roster write gate.
  assert.match(list, /이 정보로 새 참가자 등록/);
  // The inspector owns the action now; the same selected participant is
  // passed and the function's copy/guard contract is unchanged.
  assert.match(list, /reuseForNewRegistration\(selectedPerson\)/);
  assert.match(list, /if \(!canMutateStatus\) return;/);
  // Only name + company travel; contact/consent/ticket/attendance/reward
  // history/results/files are never copied from the row.
  const reuseStart = list.indexOf('function reuseForNewRegistration');
  const reuseEnd = list.indexOf('const [addBusy, setAddBusy]', reuseStart);
  const reuse = list.slice(reuseStart, reuseEnd === -1 ? undefined : reuseEnd);
  assert.match(reuse, /name: person\.name, phone: "", company: person\.company, email: "", registrationType: addDefaultType/);
  assert.doesNotMatch(reuse, /person\.phone|person\.email|consent|ticket|everIn|reward/i);
  // Dirty or outcome-unknown forms are never overwritten: the guard reopens
  // the pending work with its receipt intact instead of replacing it.
  assert.match(reuse, /addBusy \|\| pendingAddRef\.current !== null/);
  assert.match(reuse, /if \(addDirty\) \{/);
  assert.match(reuse, /결과 미확인인 등록이 있습니다/);
  assert.match(reuse, /작성 중인 새 등록 내용이 있습니다/);
  // New-registration marking and exact focus on the first empty input.
  assert.match(reuse, /setReuseFrom\(person\.name\)/);
  assert.match(reuse, /getElementById\("participant-add-phone"\)\?\.focus/);
  // Scoped bootstrap denials name the permission problem (an unassigned
  // identity sees this, not a blind retry promise): 403/404 read as
  // missing-or-forbidden while other failures keep the retryable copy.
  assert.match(list, /bootRes\.status === 404 \|\| bootRes\.status === 403/);
  assert.match(list, /행사를 찾을 수 없거나 접근 권한이 없습니다/);
  // The frozen create command, receipt, duplicate validation and selection
  // scope travel untouched through the same createParticipant path.
  assert.match(list, /"participant\.create"/);
  assert.match(list, /pendingAddRef\.current\?\.fingerprint === fingerprint/);
  // Ambiguous outcomes keep the frozen id with retry guidance; a later
  // rejection cannot prove whether the earlier attempt committed.
  assert.match(list, /const ambiguous = res\.status >= 500 \|\| \[408, 425, 429\]\.includes\(res\.status\)/);
  assert.match(list, /응답을 확인하지 못했습니다\. 같은 내용으로 다시 시도하세요\./);
  assert.match(list, /const stillUnconfirmed = addUnconfirmed \|\| ambiguous/);
  assert.match(list, /if \(!stillUnconfirmed\) pendingAddRef\.current = null/);
});

test('web-participant-filters-sync-bidirectionally-without-router-refresh', () => {
  const list = read('app/console/events/[id]/participants/ParticipantList.tsx');
  // Init from URL: allowlisted status plus group/query.
  assert.match(list, /URLSearchParams\(window\.location\.search\)/);
  assert.match(list, /params\.get\("group"\)/);
  assert.match(list, /params\.get\("query"\)/);
  // Display-only attendance filter over existing check-in data: the
  // overview deep-links ?status=APPROVED&attendance=NOT_ENTERED for
  // confirmed non-entered people. Allowlisted values sync like the other
  // filters; invalid values are scrubbed; unrelated params are preserved.
  assert.match(list, /params\.get\("attendance"\)/);
  assert.match(list, /params\.set\("attendance", attendanceFilter\)/);
  assert.match(list, /NOT_ENTERED/);
  assert.match(list, /미입장/);
  assert.match(list, /matchesAttendance\(person, attendanceFilter\)/);
  assert.match(require('node:fs').readFileSync(require('node:path').join(__dirname, '../apps/web/lib/participant-attendance.ts'), 'utf8'), /person\.everIn !== true/, 'the shared attendance predicate keeps the never-entered rule');
  // Sync back uses native history so keystrokes never trigger a route
  // refresh/refetch; back/forward restores the view via popstate.
  assert.match(list, /history\.replaceState/);
  assert.match(list, /popstate/);
  assert.doesNotMatch(list, /router\.replace/);
  assert.doesNotMatch(list, /router\.refresh/);
  // Selection survives filter changes with a hidden count and an explicit
  // full deselect; back navigation never reselects.
  assert.match(list, /hiddenSelectedCount/);
});

test('web-participant-writes-reuse-one-command-id-per-request', () => {
  const list = read('app/console/events/[id]/participants/ParticipantList.tsx');
  // Fingerprint + command-id refs for all three write paths.
  assert.match(list, /pendingStatusRef/);
  assert.match(list, /pendingGroupRef/);
  assert.match(list, /pendingRewardRef/);
  assert.match(list, /fingerprint/);
  // Definitive 4xx (not 408/425/429) clears the id; 5xx/408/425/429/network/malformed
  // success keep it for a same-request replay.
  assert.match(list, /408/);
  assert.match(list, /isDefinitiveClientError/);
  assert.match(list, /participants\?: unknown/);
  assert.match(list, /participantIds\?: unknown/);
  assert.match(list, /reward\?: unknown/);
  // Failed inputs/selections are preserved with an actionable same-request
  // retry (status retry button, group/reward dialogs stay open).
  assert.match(list, /statusRetry/);
  assert.doesNotMatch(list, /localStorage/);
  assert.doesNotMatch(list, /sessionStorage/);
});

test('web-participant-roster-is-compact-with-coherent-columns', () => {
  const list = read('app/console/events/[id]/participants/ParticipantList.tsx');
  const css = read('app/console/events/[id]/participants/participants.module.css');
  assert.match(list, /aria-sort=\{nameSort/);
  assert.doesNotMatch(list, /목록 요약|inspectorSummary/, 'closed details do not reserve a summary column');
  assert.doesNotMatch(css, /min-height:\s*40px/);
  assert.match(list, /maskPhone/);
  assert.match(list, /\*\*\*\*/);
  assert.match(list, /participantExportFilename\(state\.eventName, "csv"\)/);
  // Permission-specific actions are preserved, not cut.
  assert.match(list, /"승인"/);
  assert.match(list, /승인 중/);
  assert.match(list, /group\.assign/);
  assert.match(list, /reward\.create/);
  assert.match(list, /경품 등록/);
  assert.match(list, /effectiveSelection/);
});

test('the shared dialog traps Tab, closes with Escape and gives focus back; the new-event window adds no listener of its own', () => {
  const dialog = read('app/console/CreateEventDialog.tsx');
  assert.match(dialog, /commandId/);
  const shell = read('app/console/console-ui/ConsoleDialog.tsx');
  assert.match(shell, /role="dialog"/);
  assert.match(shell, /event\.key === "Escape"/);
  assert.match(shell, /event\.key !== "Tab"/);
  assert.match(shell, /previouslyFocused/);
  assert.match(shell, /initialFocusRef/);
  assert.doesNotMatch(dialog, /addEventListener\("keydown"/);
  assert.doesNotMatch(dialog, /document\.body\.style\.overflow/);
  assert.doesNotMatch(dialog, /localStorage|sessionStorage/);
});

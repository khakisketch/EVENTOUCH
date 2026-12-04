'use strict';

// FAILED / proven-unsent reload contracts (W20: drawer confirm routes to the
// dedicated compose screen via ?copy=, applied content-only on arrival):
// a failed or proven-unsent send must be reusable without retyping, while
// never auto-sending, never replaying a stale reservation, and never
// carrying recipients/schedule/confirm state across routes.
// Source-only assertions; rendering and browser exercise belong to main.

const { test } = require('node:test');
const { readMessageWorkspaceSource } = require('./helpers/message-sources.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const SOURCE = readMessageWorkspaceSource();
const CSS = fs.readFileSync(
  path.join(ROOT, 'apps/web/app/console/events/[id]/messages/MessagingWorkspace.module.css'),
  'utf8'
);

test('campaign parser keeps the persisted compose snapshot for reload', () => {
  assert.match(SOURCE, /body: string;/u);
  assert.match(SOURCE, /templateId: string;/u);
  assert.match(SOURCE, /imageFileId: string;/u);
  assert.match(SOURCE, /body: text\(item\.body\)/u);
  assert.match(SOURCE, /templateId: text\(item\.templateId\)/u);
  assert.match(SOURCE, /asRecord\(item\.image\)\?\.fileId/u);
  assert.match(SOURCE, /asRecord\(item\.image\)\?\.name/u);
});

test('reload resolves recipients against the live roster, excluding cancelled and missing', () => {
  // Proven-unsent copy (?copy=) applies content-only on the compose screen;
  // ordinary copy clears recipients, the safe reservation edit (?edit=)
  // carries only currently eligible ones.
  assert.match(SOURCE, /function loadComposeEntry\(/u);
  assert.match(SOURCE, /person\.status\.toUpperCase\(\) !== "CANCELLED" && person\.ticketReview !== "cancelled"/u);
  assert.match(SOURCE, /!person \|\| !recipientEligible\(person\)/u);
  assert.match(SOURCE, /제외 \$\{excluded\}명\(취소·삭제\)/u);
  assert.match(SOURCE, /setSelectedIds\(eligible\)/u);
  assert.match(SOURCE, /setSelectedIds\(\[\]\)/u, 'ordinary copy clears recipients (Q5)');
});

test('reload clears the old reservation and never auto-sends or reuses the old command id', () => {
  // Both reload paths route to compose?copy=: the compose entry clears
  // schedule/confirm state on arrival and never posts by itself.
  const applyStart = SOURCE.indexOf('function applyFailedReload(campaign: Campaign)');
  assert.ok(applyStart !== -1, 'expected applyFailedReload');
  const applyEnd = SOURCE.indexOf('function loadComposeEntry', applyStart);
  assert.ok(applyEnd > applyStart, 'expected loadComposeEntry after applyFailedReload');
  const applyBody = SOURCE.slice(applyStart, applyEnd);
  assert.match(applyBody, /messages\/compose\?copy=/u, 'reload routes to the dedicated compose screen');
  assert.doesNotMatch(applyBody, /message\.create/u);
  assert.doesNotMatch(applyBody, /executeCampaignCreate/u);
  assert.doesNotMatch(applyBody, /postCommand/u);
  assert.doesNotMatch(applyBody, /campaignCreateRef/u);
  assert.match(SOURCE, /scheduled: ""/u, 'compose entry clears the stale reservation');
  assert.doesNotMatch(SOURCE, /scheduled: campaign\.scheduled/u, 'no stale reservation copy anywhere in the reload path');
});

test('reload never overwrites in place: it routes to a fresh compose screen', () => {
  // The drawer confirm (ConsoleConfirm) only stages the copy intent; the
  // actual draft application happens on the compose route from a fresh
  // draft, so a typed draft on some other screen can never be silently
  // replaced. Compose entry clears confirm state and strips its params.
  assert.match(SOURCE, /messages\/compose\?copy=/u, 'reload routes instead of overwriting');
  assert.match(SOURCE, /setSendPending\(null\);\s*setAckedPending\(null\);/u, 'confirm state is cleared on arrival');
  assert.match(SOURCE, /url\.searchParams\.delete\("copy"\)/u, 'the entry param does not linger');
  assert.doesNotMatch(SOURCE, /reloadPending/u, 'no in-place overwrite slot remains');
});

test('unconfirmed receipts block the reload until they resolve', () => {
  assert.match(SOURCE, /function failedReloadBlocked\(\): boolean/u);
  // The create slot blocks only after a real transmission: the guard keys
  // on the attempted marker, never on mere slot presence, so an unsent
  // staged id or a cancelled confirmation does not read as ambiguous.
  const blockedStart = SOURCE.indexOf('function failedReloadBlocked(): boolean');
  assert.ok(blockedStart !== -1, 'expected failedReloadBlocked');
  const blockedEnd = SOURCE.indexOf('function applyFailedReload', blockedStart);
  const blockedBody = SOURCE.slice(blockedStart, blockedEnd);
  assert.match(blockedBody, /campaignCreateRef\.current\?\.attempted === true/u);
  assert.doesNotMatch(blockedBody, /campaignCreateRef\.current !== null/u);
  assert.match(blockedBody, /retryRefs\.current\.size > 0/u);
  assert.match(SOURCE, /syncRefs\.current\.size > 0/u);
  assert.match(SOURCE, /cancelRefs\.current\.size > 0/u);
  assert.match(SOURCE, /ambiguousRetryIds\.length > 0/u);
  assert.match(SOURCE, /ambiguousSyncIds\.length > 0/u);
  assert.match(SOURCE, /ambiguousCancelIds\.length > 0/u);
  assert.match(SOURCE, /응답을 확인하지 못한 발송 요청이 있습니다\. 결과를 먼저 확인한 뒤 내용을 불러오세요\./u);
  // The template draft is independent: the reload path never touches it.
  const applyStart = SOURCE.indexOf('function applyFailedReload(campaign: Campaign)');
  const applyEnd = SOURCE.indexOf('function requestFailedReload', applyStart);
  const applyBody = SOURCE.slice(applyStart, applyEnd);
  assert.doesNotMatch(applyBody, /setTemplateDraft/u);
  assert.doesNotMatch(applyBody, /templateSaveRef/u);
});

test('create marker lifecycle: staged unsent, marked on post, cleared on settlement', () => {
  // Staging mints an unattempted id; the same fingerprint reuses it.
  assert.match(SOURCE, /const next = \{ fingerprint, commandId: commandId\(\), attempted: false \};/u);
  // The marker flips only when the executor actually posts, keyed on our
  // own commandId identity, after the in-flight gate passes.
  const execStart = SOURCE.indexOf('async function executeCampaignCreate(pending: SendPending)');
  assert.ok(execStart !== -1, 'expected executeCampaignCreate');
  const execHead = SOURCE.slice(execStart, SOURCE.indexOf('try {', execStart));
  assert.match(execHead, /if \(!beginAction\("campaign"\)\) return;/u);
  assert.match(execHead, /if \(campaignCreateRef\.current\?\.commandId === pending\.id\)/u);
  assert.match(execHead, /campaignCreateRef\.current\.attempted = true;/u);
  // Proven success and settled 4xx clear the whole slot (marker with it);
  // ambiguous outcomes keep the attempted slot for a same-request retry.
  assert.match(SOURCE, /created\.id !== pending\.id/u);
  const execBody = SOURCE.slice(execStart, SOURCE.indexOf('async function checkCampaignCreate', execStart));
  assert.match(execBody, /const wasUnconfirmed = uncertainCreateRef\.current\?\.id === pending\.id/u);
  assert.match(execBody, /!wasUnconfirmed && isOrganizationContextBlock\(error\)/u);
  assert.match(execBody, /!wasUnconfirmed && error instanceof CommandFailure && typeof status === "number" && !isAmbiguousStatus\(status\)/u);
  assert.match(execBody, /markUnconfirmed\(\)/u);
});

test('unsent staged confirmation still routes without an ambiguous block', () => {
  // requestFailedReload reaches the route without an ambiguous block when
  // only a staged id exists: failedReloadBlocked ignores unattempted slots.
  // The navigation draft guard still treats a staged id as pending intent
  // (leaving the page warns); only the reload block distinguishes unsent.
  assert.match(SOURCE, /campaignCreateRef\.current\?\.attempted === true/u);
  assert.match(SOURCE, /campaignCreateRef\.current !== null \|\|/u);
  assert.match(SOURCE, /messages\/compose\?copy=/u, 'routing replaces the overwrite confirm');
});
test('reload requires no acceptance trace and a proven safe charset cancellation, behind permission and pending-work gates', () => {
  assert.match(SOURCE, /내용·대상 불러오기/u);
  const reloadStart = SOURCE.indexOf('function canReloadCampaign(');
  assert.ok(reloadStart !== -1, 'expected canReloadCampaign');
  const guard = SOURCE.slice(reloadStart, SOURCE.indexOf('\n}\n', reloadStart));
  assert.match(guard, /!campaign\.submissionUnconfirmed && !campaign\.genericSubmissionUnconfirmed/u);
  assert.match(guard, /!campaign\.deliveryUnconfirmed && !campaign\.providerGroupId/u);
  assert.match(guard, /campaign\.acceptedCount === null \|\| campaign\.acceptedCount === 0/u);
  assert.match(guard, /campaign\.status === "FAILED" && noAcceptanceTrace/u);
  assert.match(guard, /campaign\.status === "CANCELLED" && campaign\.recipientChangeCount > 0 && noAcceptanceTrace/u);
  assert.match(guard, /campaign\.status === "CANCELLED" && campaign\.smsTextReloadSafe/u);
  assert.match(guard, /campaign\.smsTextProblemCount > 0 \|\| campaign\.smsTextProblemUnknown/u);
  assert.match(guard, /\|\| safeCharsetCancellation/u);
  assert.match(SOURCE, /const reloadable = canReloadCampaign\(campaign\)/u);
  // The drawer buttons lock on the write capability (messagesLocked covers
  // archived plus the missing messages grant) plus the other-receipt gate,
  // so a scoped-out manager gets the reason, not a silent act. Routing
  // itself re-checks role/stage/capability/receipts on arrival.
  assert.match(SOURCE, /disabled=\{writeDisabled \|\| otherHistoryReceipt\}/u);
  assert.match(SOURCE, /title=\{messagesLocked \? messagesLockReason : undefined\}/u);
  assert.match(SOURCE, /메시지 쓰기 권한이 없습니다\. 기록은 볼 수 있습니다/u);
  assert.match(SOURCE, /function requestFailedReload/u);
  assert.match(SOURCE, /if \(state\.kind !== "ready" \|\| !state\.canManage \|\| !state\.canWriteMessages \|\| state\.stage === "ARCHIVED"\) return;/u);
  assert.match(SOURCE, /if \(inFlightRef\.current \|\| uploadingImage\) return;/u);
  assert.match(SOURCE, /function applyFailedReload/u);
  // No content-copy affordance leaks onto rows the copy entry refuses;
  // the compose screen re-validates the live row and explains the refusal.
  assert.match(SOURCE, /reloadable \? \(/u);
});

// Compose-route reload (W20): ?copy= applies content-only on arrival
// (recipients/schedule/confirm cleared); ?edit= carries only currently
// eligible recipients behind the reservation marker. The compose screen
// owns the confirmation summary and its focus.
test('reload preloads content, reveals any retained selection, and focuses the relevant field', () => {
  assert.match(SOURCE, /setCampaignDraft\(\{/u);
  assert.match(SOURCE, /body: campaign\.body/u, 'copy carries content');
  assert.match(SOURCE, /simulate: campaign\.simulate === true/u);
  assert.match(SOURCE, /setSelectedTemplateId\(templateUsable/u);
  assert.match(SOURCE, /templateUsable/u, 'stale bindings stay unbound for reselection');
  assert.match(SOURCE, /setSelectedIds\(\[\]\)/u, 'ordinary copy clears recipients (Q5)');
  assert.match(SOURCE, /setSelectedIds\(eligible\)/u, 'safe reservation edit carries eligible recipients');
  assert.match(SOURCE, /setShowSelectedOnly\(eligible\.length > 0\)/u);
  assert.match(SOURCE, /setSendPending\(null\);\s*setAckedPending\(null\);/u, 'confirm state is cleared on arrival');
  // Image references survive only for MMS; other channels drop them.
  assert.match(SOURCE, /imageFileId: isMms \? campaign\.imageFileId : ""/u);
  assert.match(SOURCE, /imageName: isMms \? campaign\.imageName : ""/u);
});

test('empty live roster stays explicit and unsendable until the operator picks again', () => {
  assert.match(SOURCE, /선택 가능한 대상이 없습니다/u);
  assert.match(SOURCE, /수신자를 새로 선택하세요\./u);
  // The existing submit guard still owns the block: empty selection returns
  // before any command with the server's own wording.
  assert.match(SOURCE, /if \(!selectedIds\.length\)/u);
  assert.match(SOURCE, /발송 대상을 선택하세요\./u);
});

test('overwrite confirm re-validates at confirm time because it is nonmodal', () => {
  const applyStart = SOURCE.indexOf('function applyFailedReload(campaign: Campaign)');
  assert.ok(applyStart !== -1, 'expected applyFailedReload');
  const applyEnd = SOURCE.indexOf('function requestFailedReload', applyStart);
  assert.ok(applyEnd > applyStart, 'expected requestFailedReload after applyFailedReload');
  const applyBody = SOURCE.slice(applyStart, applyEnd);
  // Role/stage, capability, in-flight/uploading, and ambiguous receipts are
  // rechecked inside apply: the request-time guard cannot cover edits,
  // submits, uploads, or a lost grant made while the confirm stayed open.
  assert.match(applyBody, /if \(!state\.canManage \|\| !state\.canWriteMessages \|\| state\.stage === "ARCHIVED"\) return;/u);
  assert.match(applyBody, /if \(inFlightRef\.current \|\| uploadingImage\) return;/u);
  assert.match(applyBody, /if \(failedReloadBlocked\(\)\)/u);
  // A background refresh may have changed the row under the open confirm,
  // so the reload resolves the live row and checks its terminal state.
  assert.match(applyBody, /state\.campaigns\.find\(\(item\) => item\.id === campaign\.id\)/u);
  assert.match(applyBody, /if \(!source \|\| !canReloadCampaign\(source\)\)/u);
  assert.match(applyBody, /발송 기록이 바뀌었습니다\. 상태를 새로고침한 뒤 다시 시도하세요\./u);
});

test('drawer copy actions stay disabled while work is unresolved', () => {
  // ConsoleConfirm in the drawer stays busy-gated; the copy buttons lock on
  // writeDisabled (busy/upload/lock) plus the other-receipt gate.
  assert.match(SOURCE, /busy=\{staged\.confirm\.busy\}/u, 'confirm stays busy-gated');
  assert.match(SOURCE, /disabled=\{writeDisabled \|\| otherHistoryReceipt\}/u, 'copy actions lock while work is unresolved');
  assert.match(SOURCE, /이전 작업 처리 확인 필요/u, 'ambiguous receipts stay visible');
});

test('compose entry summary renders once as info, never as global success', () => {
  assert.match(SOURCE, /const \[reloadSummary, setReloadSummary\]/u);
  // Compose mode renders the entry summary once at the top of its sections,
  // ahead of the recipient zone and the body field.
  const COMPOSE = SOURCE.slice(SOURCE.indexOf('function renderComposeSections'));
  const summaryRender = COMPOSE.indexOf('id="campaign-reload-summary"');
  assert.ok(summaryRender !== -1, 'expected the entry summary element');
  assert.ok(summaryRender < COMPOSE.indexOf('id="campaign-body"'), 'summary precedes the body field');
  assert.ok(summaryRender < COMPOSE.indexOf('id="campaign-recipients"'), 'summary precedes the zones');
  assert.match(SOURCE, /<ConsoleNotice tone="info" role="status" id="campaign-reload-summary">\{reloadSummary\}<\/ConsoleNotice>/u);
  assert.equal(COMPOSE.split('id="campaign-reload-summary"').length - 1, 1, 'one compose-mode summary render');
  // No duplicate global notice: entry sets the summary for the fresh screen.
  const entryStart = SOURCE.indexOf('function loadComposeEntry');
  const entryEnd = SOURCE.indexOf('function requestFailedReload', entryStart);
  assert.match(SOURCE.slice(entryStart, entryEnd), /setReloadSummary\(/u);
});

test('compose entry summary names the source and states what was cleared', () => {
  // Copy path (ordinary + proven-unsent): content only, recipients cleared.
  assert.match(SOURCE, /내용을 불러왔습니다 · 받는 사람은 비워 두었습니다\. 새로 고르세요\. 바로 발송되지 않습니다\./u);
  assert.match(SOURCE, /예약 시각은 다시 지정하세요\./u, 'stale reservations are never carried over');
  // Reservation-edit path: eligible recipients carry, missing ones are counted.
  assert.match(SOURCE, /예약을 불러왔습니다/u);
  assert.match(SOURCE, /수신자를 새로 선택하세요\./u, 'empty eligible set stays explicit');
  assert.match(SOURCE, /새 발송 전 내용·대상을 확인하세요\./u, 'nothing auto-sends');
  assert.match(SOURCE, /제외 \$\{excluded\}명\(취소·삭제\)/u);
});

test('reload summary clears on proven send and on event change only', () => {
  // Proven create consumes the source; the next blank composer shows no summary.
  const createAt = SOURCE.indexOf('async function executeCampaignCreate(');
  const successAt = SOURCE.indexOf('setCampaignDraft(EMPTY_CAMPAIGN)', createAt);
  assert.ok(successAt !== -1, 'expected the proven-create reset');
  assert.match(SOURCE.slice(successAt, successAt + 600), /setReloadSummary\(null\)/u);
  // Event switch resets the workspace slice including the summary.
  const eventReset = SOURCE.slice(SOURCE.indexOf('handoffAppliedRef.current = null;'), SOURCE.indexOf('setHistoryLimit(10);'));
  assert.match(eventReset, /setReloadSummary\(null\)/u);
  // The template draft stays independent throughout the reload path.
  const applyStart = SOURCE.indexOf('function applyFailedReload(campaign: Campaign)');
  const applyEnd = SOURCE.indexOf('function requestFailedReload', applyStart);
  assert.doesNotMatch(SOURCE.slice(applyStart, applyEnd), /setTemplateDraft/u);
});

test('entry summary anchor keeps token-only offset for in-page jumps', () => {
  // The summary renders once in the compose screen with a stable anchor;
  // routing restores top on navigation, so the anchor only needs a
  // token-spaced landing offset when jumped to from in-page links.
  assert.match(SOURCE, /id="campaign-reload-summary"/u);
  assert.match(CSS, /#campaign-reload-summary/u);
  // New spacing is tokens-only: s8 + s7 + s5 = 120, no px literal.
  assert.match(CSS, /scroll-margin-top: calc\(var\(--s8\) \+ var\(--s7\) \+ var\(--s5\)\)/u);
});
test('duplicate ids never inflate the 취소·삭제 exclusion count', () => {
  // Parser dedupes by contract so strays cannot reach the counter.
  assert.match(SOURCE, /const ids = Array\.isArray\(item\.recipientIds\) \? item\.recipientIds\.filter\(\(id\): id is string => typeof id === "string"\) : \[\]/u);
  assert.match(SOURCE, /recipientIds: \[\.\.\.new Set\(ids\)\]/u);
  // The reservation-edit entry iterates the already-deduped ids: only
  // missing or ineligible recipients count as excluded.
  const entryStart = SOURCE.indexOf('function loadComposeEntry');
  assert.ok(entryStart !== -1, 'expected loadComposeEntry');
  const entryBody = SOURCE.slice(entryStart, SOURCE.indexOf('function requestFailedReload', entryStart));
  assert.match(entryBody, /if \(!person \|\| !recipientEligible\(person\)\) excluded \+= 1;/u);
});

test('blocked reload recovers focus onto the real submit next to the inline error', () => {
  const helperStart = SOURCE.indexOf('function reportBlockedReload()');
  assert.ok(helperStart !== -1, 'expected reportBlockedReload');
  const helperEnd = SOURCE.indexOf('function applyFailedReload', helperStart);
  const helperBody = SOURCE.slice(helperStart, helperEnd);
  // Same existing error copy, no in-place overwrite slot, then the
  // recovery action: instant scroll onto the submit plus focus, no submit.
  assert.doesNotMatch(helperBody, /setReloadPending/u, 'no in-place overwrite slot remains');
  assert.match(helperBody, /응답을 확인하지 못한 발송 요청이 있습니다\. 결과를 먼저 확인한 뒤 내용을 불러오세요\./u);
  assert.match(helperBody, /document\.getElementById\("campaign-submit"\)/u);
  assert.match(helperBody, /target\?\.scrollIntoView\(\{ behavior: "instant" as ScrollBehavior, block: "center" \}\)/u);
  assert.match(helperBody, /target\?\.focus\(\{ preventScroll: true \}\)/u);
  // No new send action: no post, no executor, no smooth global motion.
  assert.doesNotMatch(helperBody, /postCommand|executeCampaignCreate|requestCampaignCreate/u);
  assert.doesNotMatch(helperBody, /behavior: "smooth"/u);
  // Both blocked paths (request-time and confirm-time) share the helper.
  const applyStart = SOURCE.indexOf('function applyFailedReload(campaign: Campaign)');
  const requestStart = SOURCE.indexOf('function requestFailedReload', applyStart);
  const applyBody = SOURCE.slice(applyStart, requestStart);
  assert.match(applyBody, /reportBlockedReload\(\);/u);
  const requestBody = SOURCE.slice(requestStart, SOURCE.indexOf('if (state.kind === "loading" ||', requestStart));
  assert.match(requestBody, /reportBlockedReload\(\);/u);
});

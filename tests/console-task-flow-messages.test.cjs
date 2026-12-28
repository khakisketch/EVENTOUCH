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

const SOURCE = readMessageWorkspaceSource();
const CSS = require('./helpers/message-sources.cjs').readMessageStyles();
const { readWeb, EVENT } = require('./helpers/web-module.cjs');
const DETAIL = readWeb(`${EVENT}/messages/list/SentDetail.tsx`);
const ACTIONS = readWeb(`${EVENT}/messages/shared/campaign-actions.ts`);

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
  assert.match(SOURCE, /setSelectedIds\(eligible\)/u);
  assert.match(SOURCE, /setSelectedIds\(\[\]\)/u, 'ordinary copy clears recipients (Q5)');
});

test('reload clears the old reservation and never auto-sends or reuses the old command id', () => {
  // 「이 내용으로 새로 쓰기」는 쓰기 화면으로 옮겨 가기만 한다: the compose entry clears
  // schedule/confirm state on arrival and never posts by itself.
  assert.match(SOURCE, /scheduled: ""/u, 'compose entry clears the stale reservation');
  assert.doesNotMatch(SOURCE, /scheduled: campaign\.scheduled/u, 'no stale reservation copy anywhere in the reload path');
});

test('reload never overwrites in place: it routes to a fresh compose screen', () => {
  // The drawer confirm (ConsoleConfirm) only stages the copy intent; the
  // actual draft application happens on the compose route from a fresh
  // draft, so a typed draft on some other screen can never be silently
  // replaced. Compose entry clears confirm state and strips its params.
  assert.match(SOURCE, /messages\/compose\?copy=/u, 'reload routes instead of overwriting');
  assert.match(SOURCE, /setSendPending\(null\);/u, 'confirm state is cleared on arrival');
  assert.match(SOURCE, /url\.searchParams\.delete\("copy"\)/u, 'the entry param does not linger');
  assert.doesNotMatch(SOURCE, /reloadPending/u, 'no in-place overwrite slot remains');
});

test('a send keeps one command id: the same words reuse it, only a proven result clears it', () => {
  // Staging mints an id; the same fingerprint reuses it.
  assert.match(SOURCE, /if \(slot\.current && slot\.current\.fingerprint === fingerprint\) return slot\.current\.commandId;/u);
  const execStart = SOURCE.indexOf('async function executeCampaignCreate(pending: SendPending)');
  assert.ok(execStart !== -1, 'expected executeCampaignCreate');
  const execHead = SOURCE.slice(execStart, SOURCE.indexOf('try {', execStart));
  assert.match(execHead, /if \(!beginAction\("campaign"\)\) return;/u);
  // Proven success and settled 4xx clear the slot; ambiguous outcomes keep it for a same-request retry.
  assert.match(SOURCE, /created\.id !== pending\.id/u);
  const execBody = SOURCE.slice(execStart, SOURCE.indexOf('async function checkCampaignCreate', execStart));
  assert.match(execBody, /const wasUnconfirmed = uncertainCreateRef\.current\?\.id === pending\.id/u);
  assert.match(execBody, /!wasUnconfirmed && isOrganizationContextBlock\(error\)/u);
  assert.match(execBody, /!wasUnconfirmed && error instanceof CommandFailure && typeof status === "number" && !isAmbiguousStatus\(status\)/u);
  assert.match(execBody, /markUnconfirmed\(\)/u);
});

test('reload requires no acceptance trace and a proven safe charset cancellation, behind permission and pending-work gates', () => {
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
  assert.match(DETAIL, /disabled=\{actions\.writeDisabled\} onClick=\{\(\) => onCopy\(campaign\)\}>이 내용으로 새로 쓰기/u);
  assert.match(ACTIONS, /otherHistoryReceipt/u);
  assert.match(SOURCE, /title=\{messagesLocked \? messagesLockReason : undefined\}/u);
  assert.match(SOURCE, /메시지 쓰기 권한이 없습니다\. 기록은 볼 수 있습니다/u);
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
  assert.match(SOURCE, /setSendPending\(null\);/u, 'confirm state is cleared on arrival');
  // Image references survive only for MMS; other channels drop them.
  assert.match(SOURCE, /imageFileId: isMms \? campaign\.imageFileId : ""/u);
  assert.match(SOURCE, /imageName: isMms \? campaign\.imageName : ""/u);
});

test('empty live roster stays explicit and unsendable until the operator picks again', () => {
  assert.match(SOURCE, /빼니 받는 사람이 없습니다\. 받는 사람과 보낼 시각을 다시 정하세요\./u);
  // The existing submit guard still owns the block: empty selection returns
  // before any command with the server's own wording.
  assert.match(SOURCE, /if \(!selectedIds\.length\)/u);
  assert.match(SOURCE, /받는 사람을 먼저 고르세요\./u);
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
  const entryEnd = SOURCE.indexOf('if (state.kind === "loading"', entryStart);
  assert.match(SOURCE.slice(entryStart, entryEnd), /setReloadSummary\(/u);
});

test('compose entry summary names the source and states what was cleared', () => {
  // Copy path (ordinary + proven-unsent): content only, recipients cleared.
  assert.match(SOURCE, /내용을 불러왔습니다 · 받는 사람은 비워 두었습니다\. 새로 고르세요\. 바로 발송되지 않습니다\./u);
  // Reservation-edit path: eligible recipients carry, missing ones are counted.
  assert.match(SOURCE, /예약을 불러왔습니다/u);
  assert.match(SOURCE, /신청이 취소되거나 지워진 \$\{excluded\}명은 뺐습니다/u);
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

test('unconfirmed receipts block the reload until they resolve', () => {
  assert.match(SOURCE, /syncRefs\.current\.size > 0/u);
  assert.match(SOURCE, /cancelRefs\.current\.size > 0/u);
  assert.match(SOURCE, /ambiguousRetryIds\.length > 0/u);
  assert.match(SOURCE, /ambiguousSyncIds\.length > 0/u);
  assert.match(SOURCE, /ambiguousCancelIds\.length > 0/u);
});

test('unsent staged confirmation still routes without an ambiguous block', () => {
  assert.match(SOURCE, /campaignCreateRef\.current !== null \|\|/u);
  assert.match(SOURCE, /messages\/compose\?copy=/u, 'routing replaces the overwrite confirm');
});

'use strict';

// FAILED campaign reload contracts: a failed send must be reusable without
// retyping or reselecting, while never auto-sending, never replaying a stale
// reservation, and never silently overwriting operator input.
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
  assert.match(SOURCE, /function applyFailedReload\(campaign: Campaign\)/u);
  assert.match(SOURCE, /person\.status\.toUpperCase\(\) !== "CANCELLED" && person\.ticketReview !== "cancelled"/u);
  assert.match(SOURCE, /!person \|\| !recipientEligible\(person\)/u);
  assert.match(SOURCE, /제외 \$\{excluded\}명\(취소·삭제\)/u);
  assert.match(SOURCE, /setSelectedIds\(eligible\)/u);
});

test('reload clears the old reservation and never auto-sends or reuses the old command id', () => {
  const applyStart = SOURCE.indexOf('function applyFailedReload(campaign: Campaign)');
  assert.ok(applyStart !== -1, 'expected applyFailedReload');
  const applyEnd = SOURCE.indexOf('function requestFailedReload', applyStart);
  assert.ok(applyEnd > applyStart, 'expected requestFailedReload after applyFailedReload');
  const applyBody = SOURCE.slice(applyStart, applyEnd);
  assert.match(applyBody, /scheduled: ""/u);
  assert.doesNotMatch(applyBody, /message\.create/u);
  assert.doesNotMatch(applyBody, /executeCampaignCreate/u);
  assert.doesNotMatch(applyBody, /postCommand/u);
  assert.doesNotMatch(applyBody, /campaignCreateRef/u);
  assert.doesNotMatch(applyBody, /commandId\(\)/u);
  // No stale reservation copy anywhere in the reload path.
  assert.doesNotMatch(applyBody, /scheduled: campaign\.scheduled/u);
});

test('nonempty composer input requires an in-place overwrite confirm first', () => {
  assert.match(SOURCE, /const \[reloadPending, setReloadPending\]/u);
  assert.match(SOURCE, /if \(composeDirty \|\| sendPending !== null\)/u);
  assert.match(SOURCE, /setReloadPending\(\{ id: campaign\.id \}\)/u);
  assert.match(SOURCE, /작성 중인 발송 내용·선택이 교체됩니다/u);
  assert.match(SOURCE, /바로 발송되지 않습니다/u);
  assert.match(SOURCE, /confirmLabel="불러오기"/u);
  assert.match(SOURCE, /<ConsoleConfirm/u);
  assert.match(SOURCE, /onConfirm=\{\(\) => applyFailedReload\(campaign\)\}/u);
  assert.match(SOURCE, /onCancel=\{\(\) => setReloadPending\(null\)\}/u);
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

test('unsent staged confirmation allows the reload overwrite confirm', () => {
  // requestFailedReload reaches the dirty check without an ambiguous
  // block when only a staged id exists: failedReloadBlocked ignores
  // unattempted slots, and the overwrite confirm path stays intact.
  assert.match(SOURCE, /if \(composeDirty \|\| sendPending !== null\)/u);
  assert.match(SOURCE, /setReloadPending\(\{ id: campaign\.id \}\)/u);
  // The navigation draft guard still treats a staged id as pending intent
  // (leaving the page warns); only the reload block distinguishes unsent.
  assert.match(SOURCE, /campaignCreateRef\.current !== null \|\|/u);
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
  // The reload button locks on the messages capability (messagesLocked covers
  // archived plus the missing messages grant) with the membership existence
  // kept alongside, so a scoped-out manager gets the reason, not a silent act.
  assert.match(SOURCE, /disabled=\{busyAction !== null \|\| uploadingImage \|\| messagesLocked \|\| !state\.canManage \|\| otherHistoryReceipt \|\| otherCreateReceipt \|\| uncertainMmsUpload\}/u);
  assert.match(SOURCE, /title=\{messagesLocked \? messagesLockReason : undefined\}/u);
  assert.match(SOURCE, /메시지 쓰기 권한이 없습니다\. 기록은 볼 수 있습니다/u);
  assert.match(SOURCE, /if \(state\.kind !== "ready" \|\| !state\.canManage \|\| !state\.canWriteMessages \|\| state\.stage === "ARCHIVED"\) return;/u);
  assert.match(SOURCE, /if \(inFlightRef\.current \|\| uploadingImage\) return;/u);
  // Existing FAILED explanation stays verbatim; only a next-action sentence is added.
  assert.match(SOURCE, /발송이 실패했습니다\. 행의 내용·대상 불러오기로 새 발송을 준비하세요\./u);
  // No reload affordance leaks onto other terminal/transient rows.
  assert.match(SOURCE, /\{reloadable \? <ProductButton[^\n]+내용·대상 불러오기/u);
});

// Reopened 2026-12-02 (owner: V3.3 반영, 결정 3): the reload opens step 1 when the set needs a second look (someone was left
// out or changed) and lands focus on the recipient search, otherwise it opens step 2 on the message body.
test('reload preloads content, reveals any retained selection, and focuses the relevant field', () => {
  assert.match(SOURCE, /setCampaignDraft\(\{/u);
  assert.match(SOURCE, /body: source\.body/u);
  assert.match(SOURCE, /simulate: source\.simulate === true/u);
  assert.match(SOURCE, /setSelectedTemplateId\(templateUsable/u);
  assert.match(SOURCE, /승인된 알림톡 템플릿을 다시 선택하세요\./u);
  assert.match(SOURCE, /setRecipientQuery\(""\)/u);
  assert.match(SOURCE, /setRecipientStatus\("ALL"\)/u);
  assert.match(SOURCE, /setShowSelectedOnly\(eligible\.length > 0\)/u);
  assert.match(SOURCE, /새 발송 전 내용·대상을 확인하세요\./u);
  // Context lands on the in-form summary, then focuses the title without
  // moving the viewport again (title focus contract preserved).
  assert.match(SOURCE, /getElementById\("campaign-reload-summary"\)\?\.scrollIntoView/u);
  assert.match(SOURCE, /const nextStep = eligible\.length && !excluded && !source\.recipientChangeCount \? 2 : 1;\s*setComposerOpen\(true\)/u);
  assert.match(SOURCE, /setSendPending\(null\);\s*setAckedPending\(null\);\s*setComposeStep\(nextStep\);/u, 'a set that needs a decision opens step 1; a clean one opens step 2; any staged review is dropped');
  assert.match(SOURCE, /getElementById\(nextStep === 1 \? "recipient-search" : "campaign-body"\)\?\.focus/u);
  assert.doesNotMatch(SOURCE, /getElementById\("campaign-(?:title|body)"\)\?\.scrollIntoView/u);
  // Image references survive only for MMS; other channels drop them.
  assert.match(SOURCE, /imageFileId: isMms \? source\.imageFileId : ""/u);
  assert.match(SOURCE, /imageName: isMms \? source\.imageName : ""/u);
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

test('overwrite confirm stays disabled while any action or upload runs', () => {
  const failedBlockStart = SOURCE.indexOf('{reloadable ? (');
  assert.ok(failedBlockStart !== -1, 'expected the reloadable details');
  const failedBlock = SOURCE.slice(failedBlockStart, failedBlockStart + 2400);
  assert.match(failedBlock, /confirmLabel="불러오기"/u);
  assert.match(failedBlock, /busy=\{busyAction !== null \|\| uploadingImage\}/u);
  assert.doesNotMatch(failedBlock, /busy=\{false\}/u);
});

test('reloaded-source summary renders as info above the sentence panels, never as global success', () => {
  assert.match(SOURCE, /const \[reloadSummary, setReloadSummary\]/u);
  // In-form placement directly under the step bar, ahead of every step panel and field.
  // Compose mode mounts the same summary at the top of its own stacked sections;
  // order below is the list-mode step region (the only data-step region).
  const LIST_ORDER = SOURCE.slice(SOURCE.indexOf('aria-label="메시지 작성 단계"'));
  const summaryRender = LIST_ORDER.indexOf('id="campaign-reload-summary"');
  const titleField = LIST_ORDER.indexOf('id="campaign-body"'); // the first field of step 2, below the summary
  assert.ok(summaryRender !== -1, 'expected the reload summary element');
  assert.ok(titleField !== -1, 'expected the message body');
  assert.ok(summaryRender < titleField, 'summary must precede the message body');
  assert.ok(LIST_ORDER.indexOf('aria-label="메시지 작성 단계"') !== -1 && summaryRender > LIST_ORDER.indexOf('aria-label="메시지 작성 단계"'), 'summary sits under the step bar');
  assert.ok(summaryRender < LIST_ORDER.indexOf('id="campaign-recipients"'), 'summary precedes the zones');
  assert.match(SOURCE, /<ConsoleNotice tone="info" role="status" id="campaign-reload-summary">\{reloadSummary\}<\/ConsoleNotice>/u);
  // Reopened 2026-11-24 (시안 A): the summary renders once directly under the sentence
  // (no per-step copy, never inside a foldable panel) and is read before every field.
  // Compose mode (mode="compose") renders the same summary once at the top of its
  // own stacked sections; runtime mounts only one branch (mode gate). Count and
  // order below are the list-mode step region (the only data-step region).
  const LIST_RELOAD = SOURCE.slice(SOURCE.indexOf('aria-label="메시지 작성 단계"'));
  assert.equal(LIST_RELOAD.split('id="campaign-reload-summary"').length - 1, 1, 'one list-mode summary render');
  assert.ok(summaryRender < SOURCE.indexOf('id="campaign-body"'), 'summary precedes the body field');
  // No duplicate global notice: reload clears it and sets the summary.
  const applyStart = SOURCE.indexOf('function applyFailedReload(campaign: Campaign)');
  const applyEnd = SOURCE.indexOf('function requestFailedReload', applyStart);
  const applyBody = SOURCE.slice(applyStart, applyEnd);
  assert.match(applyBody, /setCampaignNotice\(null\)/u);
  assert.match(applyBody, /setReloadSummary\(/u);
  assert.doesNotMatch(applyBody, /setCampaignNotice\(\s*`/u);
});

test('reload summary keeps source and actionable counts, with reservation copy only for reservations', () => {
  assert.match(SOURCE, /const reservationLine = source\.scheduled \? " 예약 시각은 다시 지정하세요\." : ""/u);
  assert.match(SOURCE, /const exclusionLine = conflictExcluded \? ` · 제외 \$\{excluded\}명\(취소·삭제·상태 확인 필요\)` : excluded \? ` · 제외 \$\{excluded\}명\(취소·삭제\)` : ""/u);
  assert.match(SOURCE, /내용을 불러왔습니다 · 선택 \$\{eligible\.length\}명\$\{exclusionLine\}\. 바로 발송되지 않습니다\. 새 발송 전 내용·대상을 확인하세요\.\$\{reservationLine\}/u);
  assert.match(SOURCE, /선택 가능한 대상이 없습니다 · 제외 \$\{excluded\}명\(취소·삭제\)\. 수신자를 새로 선택하세요\. 바로 발송되지 않습니다/u);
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

test('summary scroll uses the margin for navigation and moves focus to the relevant field', () => {
  assert.match(SOURCE, /getElementById\("campaign-reload-summary"\)\?\.scrollIntoView\(\{ behavior: "instant" as ScrollBehavior, block: "start" \}\)/u);
  assert.match(SOURCE, /getElementById\(nextStep === 1 \? "recipient-search" : "campaign-body"\)\?\.focus\(\{ preventScroll: true \}\)/u);
  assert.match(CSS, /#campaign-reload-summary/u);
  // New spacing is tokens-only: s8 + s7 + s5 = 120, no px literal.
  assert.match(CSS, /scroll-margin-top: calc\(var\(--s8\) \+ var\(--s7\) \+ var\(--s5\)\)/u);
});
test('duplicate ids never inflate the 취소·삭제 exclusion count', () => {
  // Parser dedupes by contract so strays cannot reach the counter.
  assert.match(SOURCE, /const ids = Array\.isArray\(item\.recipientIds\) \? item\.recipientIds\.filter\(\(id\): id is string => typeof id === "string"\) : \[\]/u);
  assert.match(SOURCE, /recipientIds: \[\.\.\.new Set\(ids\)\]/u);
  const applyStart = SOURCE.indexOf('function applyFailedReload(campaign: Campaign)');
  const applyEnd = SOURCE.indexOf('function requestFailedReload', applyStart);
  const applyBody = SOURCE.slice(applyStart, applyEnd);
  // The seen guard only skips; only missing/cancelled count as excluded.
  assert.match(applyBody, /if \(seen\.has\(id\)\) continue;/u);
  assert.doesNotMatch(applyBody, /seen\.has\(id\)\) \{\s*\n?\s*excluded \+= 1/u);
});

test('blocked reload recovers focus onto the real submit next to the inline error', () => {
  const helperStart = SOURCE.indexOf('function reportBlockedReload()');
  assert.ok(helperStart !== -1, 'expected reportBlockedReload');
  const helperEnd = SOURCE.indexOf('function applyFailedReload', helperStart);
  const helperBody = SOURCE.slice(helperStart, helperEnd);
  // Same existing error copy, overwrite confirm dropped, then the existing
  // recovery action: instant scroll onto the submit plus focus, no submit.
  assert.match(helperBody, /setReloadPending\(null\)/u);
  assert.match(helperBody, /응답을 확인하지 못한 발송 요청이 있습니다\. 결과를 먼저 확인한 뒤 내용을 불러오세요\./u);
  // The submit lives in step 2's footer: show step 2 (step 1 without a selection) and land on the submit, or on the step heading.
  assert.match(helperBody, /setComposeStep\(selectedIds\.length \? 2 : 1\)/u);
  assert.match(helperBody, /document\.getElementById\("campaign-submit"\) \?\? document\.getElementById\("campaign-step-heading"\)/u);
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

'use strict';

// Message review: the field-level prerequisites, the review reason surface and the recipient-list keyboard escape must stay
// operable by keyboard with many recipients, including the empty/disabled case. Source-only assertions; rendered keyboard
// behavior belongs to main's browser audit.
// W20: the compose screen renders recipients, content and delivery together.
// 발송 검토 (the submit ending the screen) names the missing prerequisite, then
// focuses its field.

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

// The submit (발송 검토) names a missing prerequisite and focuses its field. An
// empty record title is filled automatically instead of being asked for.
test('review navigation shows the relevant input panel when prerequisites are missing', () => {
  const fn = SOURCE.slice(SOURCE.indexOf('function requestCampaignCreate'), SOURCE.indexOf('const fingerprint = fingerprintFor("message.create-charset-reviewed"'));
  assert.match(fn, /!selectedIds\.length/u);
  assert.match(fn, /field: "ids"/u);
  assert.match(fn, /autoCampaignTitle\(/u);
  assert.match(fn, /field: campaignDraft\.channel === "ALIMTALK" \? "templateId" : "body"/u);
  assert.match(fn, /messageContentIssue\(campaignDraft, boundTemplate\)/u);
  assert.doesNotMatch(fn, /postCommand|executeCampaignCreate|requestSubmit|\.submit\(/u);
  // A field error flags the pending focus and (2026-12-21, one step at a time) shows the step that holds the field first.
  assert.doesNotMatch(SOURCE, /setOpenPanel/u);
  assert.match(SOURCE, /setComposeStep\(COMPOSE_FIELD_STEP\[campaignFieldError\.field\] \?\? 2\)/u, 'the error shows the step of its field');
  assert.match(SOURCE, /campaignFieldError\.field === "title"\) setTitleOpen\(true\)/u);
  assert.match(SOURCE, /errorFocusPendingRef\.current = true/u, 'focus moves after the error renders');
  assert.match(SOURCE, /document\.getElementById\(ids\[campaignFieldError\.field\]/u);
});

test('the disabled submit still describes its blocking reason before activation', () => {
  const submitAt = SOURCE.indexOf('id="campaign-submit"');
  assert.ok(submitAt !== -1, 'expected the submit control');
  const submitWindow = SOURCE.slice(submitAt, submitAt + 900);
  assert.match(submitWindow, /aria-describedby=\{[^}]*"campaign-submit-warning/u, 'the submit describes the blocking reason');
  assert.match(submitWindow, /disabled=\{selectedCount === 0 \|\|/u);
  // V3.3 결정 2: an immediate real send without a known connection is one more blocking reason, named in the title.
  assert.match(submitWindow, /immediateRealBlocked/u);
  assert.match(submitWindow, /title=\{messagesLocked \? messagesLockReason : selectedCount === 0 \? "수신자를 먼저 고르세요\." : immediateRealBlocked \? IMMEDIATE_SEND_NEEDS_CONNECTION : undefined\}/u);
});

test('review summary is a focusable reason surface, never a tab stop', () => {
  const summaryAt = SOURCE.indexOf('id="campaign-submit-warning"');
  assert.ok(summaryAt !== -1, 'expected the review summary');
  const summaryWindow = SOURCE.slice(Math.max(0, summaryAt - 200), summaryAt + 900);
  assert.match(summaryWindow, /tabIndex=\{-1\}/u, 'summary accepts jump focus without joining the tab order');
  assert.match(summaryWindow, /selectedCount === 0 \? " 수신자를 먼저 고르세요\." : ""/u, 'zero-recipient reason stays');
  assert.match(summaryWindow, /messagesLocked \? ` \$\{messagesLockReason\}` : ""/u, 'locked reason reads next to the control');
  assert.match(CSS, /#campaign-submit-warning\)?:focus/u, 'programmatic landing draws visible focus');
});

test('the 이름 확인 link reaches the picker, never sends', () => {
  // The name-review link focuses the status filter directly; every section is
  // already on screen, so no step needs showing first.
  const fnAt = SOURCE.indexOf('function jumpToRecipientFilter()');
  assert.ok(fnAt !== -1, 'expected the picker jump handler');
  const fnWindow = SOURCE.slice(fnAt, fnAt + 600);
  assert.match(fnWindow, /getElementById\("campaign-recipients"\)\?\.scrollIntoView/u, 'sighted operators follow the return');
  assert.match(fnWindow, /getElementById\("recipient-status-filter"\)/u, 'landing returns to the picker');
  assert.match(fnWindow, /\.focus\(/u, 'the jump moves focus');
  assert.doesNotMatch(fnWindow, /postCommand|executeCampaignCreate|requestSubmit|\.submit\(|message\.create/u, 'the return never sends');
  assert.doesNotMatch(SOURCE, /revealComposer/u, 'no step-era reveal helper remains');
});

test('new jump controls keep native semantics and the 44px floor', () => {
  assert.doesNotMatch(SOURCE, /role="(button|link|checkbox|listbox|option)"/u, 'no invented widget roles in the workspace');
  assert.match(CSS, /\.textButton \{[^}]*min-height: 44px/u, 'jump controls keep the 44px floor');
  assert.doesNotMatch(CSS, /#[0-9a-fA-F]{3,8}\b/u, 'tokens only, no hex colors');
});

// The recipient list is inline on the compose screen: closing nothing, so there is no dialog to dismiss and Enter in the search never sends.
test('the inline recipient list changes the selection only through its own controls', () => {
  // The recipient picker is inline; drawers exist only for detail/template
  // editing, never for choosing recipients.
  assert.match(SOURCE, /id="campaign-recipients"/u, 'the picker renders inline');
  assert.doesNotMatch(SOURCE, /title="직접 고르기"/u, 'no picker dialog remains');
  assert.match(SOURCE, /if \(event\.key === "Enter"\) event\.preventDefault\(\)/u, 'Enter in the search never submits the send review');
  assert.match(SOURCE, /onChange=\{\(\) => toggleRecipient\(person\.id\)\}/u);
  // 2026-12-21: the steps only show or hide sections; they never change the selection.
  assert.doesNotMatch(SOURCE.slice(SOURCE.indexOf('function goComposeStep'), SOURCE.indexOf('function composeCancelReview')), /setSelectedIds|toggleRecipient/u, 'step navigation alters no recipients');
});

test('a staged message cannot be confirmed after its recipients or draft change', () => {
  assert.match(SOURCE, /reviewedDraft: campaignDraft/u, 'the review binds the draft it described');
  assert.match(SOURCE, /reviewedIds: selectedIds/u, 'the review binds the exact selected recipients');
  assert.match(SOURCE, /reviewedTemplateId: selectedTemplateId/u, 'the review binds the selected template');
  assert.match(SOURCE, /reviewedAttachmentRevision: attachmentRevision/u, 'a later file selection invalidates the review');
  assert.match(SOURCE, /sendPending\.reviewedDraft === campaignDraft/u);
  assert.match(SOURCE, /sendPending\.reviewedIds === selectedIds/u);
  assert.match(SOURCE, /sendPending\.reviewedTemplateId === selectedTemplateId/u);
  assert.match(SOURCE, /sendPending\.reviewedAttachmentRevision === attachmentRevision/u);
  assert.match(SOURCE, /sendPending && reviewIsCurrent \? \(\s*<label className=\{styles\.ackOption\}>/u, 'only the current review offers the confirm checkbox');
  assert.match(SOURCE, /const reviewAcknowledged = reviewIsCurrent && sendPending !== null && ackedPending === sendPending;/u, 'the checkbox derives from reviewIsCurrent, not from a separate flag');
  assert.match(SOURCE, /if \(!sendPending \|\| !reviewIsCurrent \|\| !reviewAcknowledged \|\| compositionPending\) return;/u, 'the final action re-checks every guard');
  assert.match(SOURCE, /발송 전 확인을 다시 눌러 주세요/u, 'a changed review names the recovery action');
});

'use strict';

// Message review: the field-level prerequisites, the review reason surface and the recipient-list keyboard escape must stay
// operable by keyboard with many recipients, including the empty/disabled case. Source-only assertions; rendered keyboard
// behavior belongs to main's browser audit.
// Reopened 2026-12-02 (owner: V3.3 반영, 결정 3): composing is three steps. 발송 검토 (the submit of step 2) names the missing
// prerequisite, shows the step that owns the field and focuses it.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const SOURCE = fs.readFileSync(
  path.join(ROOT, 'apps/web/app/console/events/[id]/messages/MessagingWorkspace.tsx'),
  'utf8'
);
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
  // A field error shows the step that owns the field (step 1 for the recipient, step 2 for the rest) and then focuses it.
  assert.doesNotMatch(SOURCE, /setOpenPanel/u);
  assert.match(SOURCE, /campaignFieldError\.field === "title"\) setTitleOpen\(true\)/u);
  assert.match(SOURCE, /setComposeStep\(campaignFieldError\.field === "ids" \? 1 : 2\)/u);
  assert.match(SOURCE, /ids: "recipient-status-filter", title: "campaign-title", body: "campaign-body", channel: "campaign-channel", smsFallback: "campaign-sms-fallback", templateId: campaignDraft\.channel === "ALIMTALK" \? "campaign-template-cards" : "campaign-template", imageFileId: "campaign-image", scheduled: "campaign-scheduled"/u);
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

test('the step bar and the 이름 확인 link reach the picker, never send', () => {
  // The step bar moves between steps; the name-review link shows step 1, then focuses the status filter.
  assert.match(SOURCE, /function goComposeStep\(next: 1 \| 2 \| 3\) \{/u);
  const fnAt = SOURCE.indexOf('function jumpToRecipientFilter()');
  assert.ok(fnAt !== -1, 'expected the picker jump handler');
  const fnWindow = SOURCE.slice(fnAt, fnAt + 600);
  assert.match(fnWindow, /setComposeStep\(1\)/u, 'the jump shows step 1');
  assert.match(fnWindow, /getElementById\("recipient-status-filter"\)/u, 'landing returns to the picker');
  assert.match(fnWindow, /\.focus\(/u, 'the jump moves focus');
  assert.match(fnWindow, /scrollIntoView/u, 'sighted operators follow the return');
  assert.doesNotMatch(fnWindow, /postCommand|executeCampaignCreate|requestSubmit|\.submit\(|message\.create/u, 'the return never sends');
  // The step bar buttons are plain buttons (not links or invented widgets).
  assert.match(SOURCE, /<button type="button" id=\{`campaign-step-\$\{step\}`\} className=\{styles\.stepTab\}/u);
});

test('new jump controls keep native semantics and the 44px floor', () => {
  assert.doesNotMatch(SOURCE, /role="(button|link|checkbox|listbox|option)"/u, 'no invented widget roles in the workspace');
  assert.match(CSS, /\.textButton \{[^}]*min-height: 44px/u, 'jump controls keep the 44px floor');
  assert.doesNotMatch(CSS, /#[0-9a-fA-F]{3,8}\b/u, 'tokens only, no hex colors');
});

// The recipient list is inline in step 1 now: closing nothing, so there is no dialog to dismiss and Enter in the search never sends.
test('the inline recipient list changes the selection only through its own controls', () => {
  assert.doesNotMatch(SOURCE, /title="직접 고르기"|presentation="drawer"/u, 'the list is not a dialog any more');
  assert.match(SOURCE, /if \(event\.key === "Enter"\) event\.preventDefault\(\)/u, 'Enter in the search never submits the send review');
  assert.match(SOURCE, /onChange=\{\(\) => toggleRecipient\(person\.id\)\}/u);
  assert.doesNotMatch(SOURCE.slice(SOURCE.indexOf('function goComposeStep('), SOURCE.indexOf('function goComposeStep(') + 500), /setSelectedIds|clearAllRecipients/u, 'moving between steps cannot alter recipients');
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
  assert.match(SOURCE, /발송 검토를 다시 눌러 주세요/u, 'a changed review names the recovery action');
});

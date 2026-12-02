'use strict';

// Dedicated compose mode (W14, 2-2~2-4 slice): mode="compose" renders the same
// three sections together with the review in a ConsoleDialog modal and no
// step state. List mode (default) keeps every existing contract. Source-only
// assertions; rendering and browser exercise belong to main.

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

test('compose mode is an explicit opt-in prop, list stays the default', () => {
  assert.match(SOURCE, /export type MessagingWorkspaceMode = "list" \| "compose";/u);
  assert.match(SOURCE, /mode = "list"/u, 'list default preserves existing behavior until activation');
  // The route branch: compose renders the standalone node, list keeps the workbench.
  assert.match(SOURCE, /\{mode === "compose" \? composeNode : \(/u);
  assert.match(SOURCE, /<MessageWorkbench composerOpen=\{composerOpen\} composer=\{\(/u, 'list mode keeps the step workbench');
});

test('compose renders all three sections together with the practical anchors', () => {
  // One screen under the other: recipients, content, delivery — no hidden, no step gating.
  assert.match(SOURCE, /data-mode="compose"/u);
  assert.match(SOURCE, /id="campaign-recipients-title"/u);
  assert.match(SOURCE, /id="campaign-content-title"/u);
  assert.match(SOURCE, /id="campaign-delivery-title"/u);
  // Coordinator audit-compat ids, wherever practical.
  for (const id of ['id="campaign-recipients"', 'id="campaign-content"', 'id="campaign-delivery"', 'id="campaign-submit"', 'id="message-draft-preview"']) {
    assert.ok(SOURCE.includes(id), `compose keeps ${id}`);
  }
  // The preview renders in the content flow (CSS moves it beside the sections on desktop).
  assert.match(SOURCE, /composePreviewFlow/u);
  assert.match(SOURCE, /\{renderPreview\(campaignDraft, selectedTemplateId, selectedPeople\)\}/u, 'same live preview, shared handler');
  assert.match(CSS, /\.composePreviewFlow/u);
  assert.match(CSS, /\.composeSections \.previewPane \{[^}]*position: sticky/u, 'desktop sticky preview');
});

test('compose bottom bar carries review/cancel with the shared footer styles', () => {
  assert.match(SOURCE, /data-compose="true"/u);
  assert.match(SOURCE, /id="campaign-compose-cancel"/u, 'cancel keeps the closeReturn href');
  assert.match(SOURCE, /composeReturnHref/u);
  assert.match(SOURCE, /id="campaign-submit"/u);
  assert.match(CSS, /\.stepFooter\[data-compose="true"\]/u, 'bottom bar reuses the step footer');
  assert.match(CSS, /\.composeSectionTitle/u);
});

test('compose review is the existing V31 surface inside a ConsoleDialog modal', () => {
  // The modal opens only from the staged review; closing returns to the same screen.
  assert.match(SOURCE, /const \[composeDialogOpen, setComposeDialogOpen\] = useState\(false\)/u);
  assert.match(SOURCE, /\{composeDialogOpen \|\| reviewView \? \(/u);
  assert.match(SOURCE, /<ConsoleDialog/u);
  assert.match(SOURCE, /title=\{campaignDraft\.scheduled \? "예약 발송 검토" : "발송 검토"\}/u);
  assert.match(SOURCE, /footer=\{\(/u, 'checkbox + final share the modal footer');
  assert.match(SOURCE, /id="campaign-review-ack"/u);
  assert.match(SOURCE, /id="campaign-final"/u);
  assert.match(SOURCE, /onClick=\{confirmSend\}/u, 'final uses the existing executor, same id and receipts');
  assert.match(SOURCE, /id="campaign-review-lines"/u, 'confirmLines whole sentences stay');
  // Unconfirmed recovery stays in the modal too.
  assert.match(SOURCE, /id="message-recovery-heading"/u);
  // Focus/copy guards of the shared surface are untouched.
  assert.match(SOURCE, /발송 검토를 다시 눌러 주세요/u);
});

test('compose shares every live handler: validation, dirty guard, locks, handoff', () => {
  // No second workspace: the same request/confirm/execute path.
  assert.match(SOURCE, /function composeRequestReview\(event\?: React\.FormEvent<HTMLFormElement>\)/u);
  assert.match(SOURCE, /requestCampaignCreate\(event\)/u, 'same validation, error focus and staging');
  assert.match(SOURCE, /function composeFooterCancel/u);
  assert.match(SOURCE, /function composeCancelReview/u);
  // Dirty guard, locks and handoff live above the mode branch (shared).
  assert.match(SOURCE, /useConsoleDraftGuard\(/u);
  assert.match(SOURCE, /composeDirty/u);
  assert.match(SOURCE, /messagesLocked/u);
  assert.match(SOURCE, /readRecipientStatusHandoff/u, '?to= handoff preserved');
  assert.match(SOURCE, /IMMEDIATE_SEND_NEEDS_CONNECTION/u, 'unconnected rule preserved');
  assert.match(SOURCE, /simulateTouchedRef/u, 'MMS/simulate paths shared');
});

test('compose keeps template editing usable without changing its save logic', () => {
  assert.match(SOURCE, /\{templateUseDialogNode\}/u);
  assert.match(SOURCE, /function useTemplate\(template: Template\)/u, 'existing template apply path reused');
  assert.match(SOURCE, /setPendingTemplateUse\(null\)/u);
});

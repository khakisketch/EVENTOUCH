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
  // The route branch: compose renders the standalone sections, list keeps the workbench.
  // Compose sections are a plain render function (not a component identity):
  // calling it keeps hooks in the single workspace owner, so no remount.
  assert.match(SOURCE, /\{renderComposeSections\(\)\}/u);
  assert.match(SOURCE, /function renderComposeSections\(\) \{/u);
  // v1.2 (2026-12-17): the workbench shows the send history, or (view "templates", 안내 문자 관리) the templates and auto notices; never an inline composer.
  assert.match(SOURCE, /<MessageWorkbench history=\{view === "templates" \? null : renderHistory\(\)\} templates=\{/u, 'list mode keeps the workbench (no inline composer)');
});

test('compose owns its standalone header: messageCompose, back, description, no list chrome', () => {
  // v1.2 (2026-12-17): the list page id follows the menu row (listPageId: messages, messageTemplates, messageScheduled); the back label is the 문자(알림톡) 발송 row name.
  assert.match(SOURCE, /pageId=\{mode === "compose" \? "messageCompose" : listPageId\}/u);
  // 2026-12-21 (codex 03): 작성 is the first tab of 문자·알림톡, so there is no back link; 발송 내역 is the header's one action.
  assert.doesNotMatch(SOURCE, /back: \{ href: composeReturnHref/u, 'compose is a tab of its section, not an entered screen');
  assert.match(SOURCE, /description: "받는 사람과 내용을 검토한 뒤 발송합니다\."/u);
  assert.match(SOURCE, /id="message-history-open"[^>]*href=\{composeReturnHref\}/u, 'the header links to 발송 내역');
  assert.match(SOURCE, /titleSwitch: state\.canManage && view === "templates" \? workTabs : undefined/u, 'the templates view keeps the work tabs');
  assert.match(SOURCE, /headerActions=\{mode === "compose" \? \(\s*<ProductLink id="message-history-open"/u, 'compose draws 발송 내역 only'); 
  assert.match(SOURCE, /closeSnapshot=\{state\.closeSnapshot\}/u, 'compose keeps the close hub wiring during a handoff (the hub itself stays hidden without ?closeReturn=)');
  assert.doesNotMatch(SOURCE, /closeSnapshot=\{mode === "compose" \? undefined/u, 'compose no longer drops the close snapshot');
});

test('compose locks the whole form while sending, keeps the footer landings', () => {
  assert.match(SOURCE, /<fieldset className=\{styles\.composeLock\} disabled=\{messagesLocked \|\| compositionPending\}>/u, 'full-form lock mirrors the list step fieldsets');
  assert.match(SOURCE, /id="campaign-compose-status"/u, 'footer status is compose-local');
  assert.match(SOURCE, /id="campaign-compose-error"/u, 'footer error is compose-local');
  assert.match(SOURCE, /id="campaign-compose-mms-heading"/u, 'MMS recovery is compose-local');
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
  // The preview aside sits beside the content fields on desktop, in flow on phones.
  assert.match(SOURCE, /composeContentLayout/u);
  assert.match(SOURCE, /composeContentMain/u);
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
  // The modal opens only from a newly staged review; closing returns to the same screen.
  assert.match(SOURCE, /const \[composeDialogOpen, setComposeDialogOpen\] = useState\(false\)/u);
  assert.match(SOURCE, /\{composeDialogOpen \? \(/u, 'no reviewView fallback: an unstaged dialog shows no stale review');
  assert.match(SOURCE, /<ConsoleDialog/u);
  assert.match(SOURCE, /title=\{campaignDraft\.scheduled \? "예약 전 확인" : "발송 전 확인"\}/u);
  assert.match(SOURCE, /footer=\{\(/u, 'checkbox + final share the modal footer');
  assert.match(SOURCE, /id="campaign-review-ack"/u);
  assert.match(SOURCE, /id="campaign-final"/u);
  assert.match(SOURCE, /onClick=\{confirmSend\}/u, 'final uses the existing executor, same id and receipts');
  assert.match(SOURCE, /id="campaign-review-lines"/u, 'confirmLines whole sentences stay');
  // The empty-review branch closes the failure definitely: no stale summary.
  assert.match(SOURCE, /발송 검토할 내용이 없습니다/u);
  // Unconfirmed recovery stays in the modal too, under a compose-local id.
  assert.match(SOURCE, /id="campaign-review-recovery-heading"/u);
  // Focus/copy guards of the shared surface are untouched.
  assert.match(SOURCE, /발송 전 확인을 다시 눌러 주세요/u);
});

test('compose shares every live handler: validation, dirty guard, locks, handoff', () => {
  // No second workspace: the same request/confirm/execute path.
  assert.match(SOURCE, /function composeRequestReview\(event\?: React\.FormEvent<HTMLFormElement>\)/u);
  assert.match(SOURCE, /requestCampaignCreate\(event\)/u, 'same validation, error focus and staging');
  assert.match(SOURCE, /const staged = requestCampaignCreate\(event\);/u, 'compose opens on the explicit staging result');
  assert.match(SOURCE, /if \(staged\) \{/u, 'dialog opens only on a newly staged review');
  assert.match(SOURCE, /reuses the staged commandId/u, 'identical re-submit reuses the id and never reopens');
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

test('cancelled review reopens fresh: cancel clears the staged slot', () => {
  // Cancel discards the staged confirmation and the staged slot: returning
  // with an unchanged draft stages a fresh commandId and reopens, while the
  // acknowledgement stays cleared. Nothing was transmitted (attempted stays
  // false until the executor posts), so no ambiguity is created.
  const cancel = SOURCE.slice(SOURCE.indexOf('function composeCancelReview'), SOURCE.indexOf('function renderComposeSections'));
  assert.match(cancel, /campaignCreateRef\.current = null/u, 'cancel clears the staged slot for a fresh reopen');
  assert.match(cancel, /setSendPending\(null\)/u);
  assert.match(cancel, /setAckedPending\(null\)/u);
  assert.match(cancel, /setComposeDialogOpen\(false\)/u);
  const caller = SOURCE.slice(SOURCE.indexOf('function composeRequestReview'), SOURCE.indexOf('function composeCancelReview'));
  assert.match(caller, /const staged = requestCampaignCreate\(event\);/u);
  assert.doesNotMatch(caller, /beforeId|afterId/u, 'no id-snapshot open logic remains');
});

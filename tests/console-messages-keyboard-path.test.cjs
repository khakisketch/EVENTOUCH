'use strict';

// Keyboard path from confirmed recipients to the send request button.
// Reopened 2026-12-02 (owner: V3.3 반영, 결정 3): the composer is three steps inside the page. The review button 「발송 검토」
// ends step 2 in its sticky footer; the recipient list, schedule inputs and channel options are the step's own fields ahead
// of it. Source-only assertions; rendering and browser exercise belong to main.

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

test('each step shows only its own fields and the submit is reachable without a jump control', () => {
  assert.doesNotMatch(SOURCE, /campaign-send-skip|jumpToCampaignSubmit|jumpToCampaignTitle|발송 검토로 이동/u, 'the old step-era jump buttons are gone');
  // Steps are one screen each of the same form: the step state only decides what is shown, never the draft.
  assert.match(SOURCE, /const \[composeStep, setComposeStep\] = useState<1 \| 2 \| 3>\(1\)/u);
  assert.match(SOURCE, /function goComposeStep\(next: 1 \| 2 \| 3\)/u);
  assert.match(SOURCE, /\{composeStep === 1 \? \([\s\S]*?\) : composeStep === 2 \? \([\s\S]*?\) : \(/u, 'one panel per step');
  const guard = SOURCE.slice(SOURCE.indexOf('function goComposeStep('), SOURCE.indexOf('function goComposeStep(') + 700);
  assert.match(guard, /next >= 2 && selectedIds\.length === 0\) return/u, 'a later step needs an earlier one filled');
  assert.match(guard, /next === 3 && sendPending === null\) return/u, 'the review step needs a staged review');
  assert.doesNotMatch(guard, /postCommand|executeCampaignCreate|requestCampaignCreate/u, 'moving between steps never sends');
  // The submit follows the schedule, the body, the photo field and the title in DOM order.
  // Compose mode (mode="compose") mounts one more submit/final pair with the
  // same audit ids; runtime mounts only one branch (mode gate). Order and
  // counts below are the list-mode region (the only data-step region).
  const LIST_SUBMIT = SOURCE.slice(SOURCE.indexOf('data-step="recipients"'));
  const submitAt = LIST_SUBMIT.indexOf('id="campaign-submit"');
  for (const id of ['id="campaign-recipients"', 'id="campaign-schedule"', 'id="campaign-body"', 'id="campaign-image"', 'id="campaign-title"']) {
    assert.ok(LIST_SUBMIT.indexOf(id) < submitAt, `${id} precedes the submit`);
  }
  assert.equal((LIST_SUBMIT.match(/id="campaign-submit"/gu) ?? []).length, 1, 'one list-mode submit remains');
  assert.equal((LIST_SUBMIT.match(/id="campaign-final"/gu) ?? []).length, 1, 'one list-mode final button remains');
});

test('the dock lands on the review summary or the submit without sending', () => {
  // The review summary stays a programmatic focus landing (tabIndex -1) for flows that must
  // surface the blocking reason; the submit validates only when pressed.
  assert.match(SOURCE, /<h3 className="sr-only" id="campaign-review-heading" tabIndex=\{-1\}>/u);
  assert.match(SOURCE, /id="campaign-submit-warning" tabIndex=\{-1\}/u);
  const submit = SOURCE.slice(SOURCE.indexOf('function requestCampaignCreate'), SOURCE.indexOf('const fingerprint = fingerprintFor("message.create-charset-reviewed"'));
  assert.match(submit, /!selectedIds\.length/u);
  assert.match(submit, /!campaignDraft\.body\.trim\(\)/u);
  assert.match(submit, /event\?\.preventDefault\(\)/u);
  // A field error belongs to one step: show that step, then focus the field. Nothing is sent by the move.
  const reveal = SOURCE.slice(SOURCE.indexOf('const errorFocusPendingRef'), SOURCE.indexOf('if (recipientReviewRequired && busyAction === null)'));
  assert.match(reveal, /field === "title"\) setTitleOpen\(true\)/u);
  assert.match(reveal, /setComposeStep\(campaignFieldError\.field === "ids" \? 1 : 2\)/u, 'the recipient error shows step 1, every other field step 2');
  assert.doesNotMatch(reveal, /setOpenPanel/u);
  assert.doesNotMatch(reveal, /postCommand|executeCampaignCreate|requestSubmit|\.click\(/u);
});

test('submit button id and labelling are preserved', () => {
  assert.match(SOURCE, /id="campaign-submit"/u);
  const submitAt = SOURCE.indexOf('id="campaign-submit"');
  const submitEnd = SOURCE.indexOf('</ProductButton>', submitAt);
  assert.ok(submitEnd > submitAt, 'submit button must close');
  const submitWindow = SOURCE.slice(submitAt, submitEnd);
  assert.match(submitWindow, /type="submit"/u);
  assert.match(submitWindow, /발송 검토/u);
  // The submit ends step 2 in the sticky footer, next to 이전.
  assert.match(SOURCE, /<div className=\{styles\.stepFooter\}>[\s\S]*?id="campaign-step-back"[\s\S]*?id="campaign-submit"/u);
  assert.match(CSS, /\.stepFooter \{[^}]*position: sticky; bottom: 0/u, 'the footer sticks to the bottom on every width');
  // Scroll target stays reachable for sighted operators.
  assert.match(CSS, /#campaign-submit/u);
  assert.match(CSS, /scroll-margin-top/u);
});

test('existing send, mock and cancel wording plus API surface are intact', () => {
  assert.match(SOURCE, /발송 요청/u);
  assert.match(SOURCE, /모의 발송/u);
  assert.match(SOURCE, /예약 등록/u);
  assert.match(SOURCE, /발송 요청을 취소할까요/u);
  assert.match(SOURCE, /이미 공급사가 접수한 발송은 취소할 수 없습니다/u);
  assert.match(SOURCE, /postCommand\("message\.create-charset-reviewed", pending\.payload, pending\.id\)/u);
  assert.match(SOURCE, /confirmsCharsetReviewedMessageCreate\(pending\.id, pending\.payload, result\)/u);
  assert.match(SOURCE, /\/api\/events\/\$\{encodeURIComponent\(eventId\)\}\/commands/u);
  assert.match(SOURCE, /message\.retry/u);
  assert.match(SOURCE, /message\.sync/u);
  assert.match(SOURCE, /message\.cancel/u);
});

test('touch target and token-only styling hold', () => {
  // The step tabs, the preview pager and the text buttons reuse 44px/token-only controls.
  assert.match(CSS, /\.stepTab \{[^}]*min-height: var\(--control-min-size\)/u);
  assert.match(CSS, /\.previewPager > button \{[^}]*min-height: var\(--control-min-size\)/u);
  assert.match(CSS, /\.textButton \{[^}]*min-height: 44px/u);
  assert.doesNotMatch(CSS, /#[0-9a-fA-F]{3,8}\b/u);
  // The footer is deliberately sticky so the step's primary action stays in reach; it clears the home indicator and keeps a
  // top rule instead of covering fields blindly.
  assert.match(CSS, /\.stepFooter \{[^}]*env\(safe-area-inset-bottom/u, 'the footer clears the device inset');
  assert.match(CSS, /\.stepFooter \{[^}]*border-top: 1px solid var\(--line\)/u, 'the footer is separated from the fields it floats over');
});

test("the skip control carries the product-wide hook the audit measures", () => {
  // The usability audit recognises an in-form skip by this hook, so the
  // shortest keyboard path stays measurable instead of being counted as a
  // long tab walk. Reopened 2026-11-24: the skip lands on the message body
  // (the review button is a few Tab stops later, no jump to it is needed).
  assert.match(SOURCE, /data-skip-to="campaign-body"/u);
  assert.match(SOURCE, /id="campaign-submit"/u);
});

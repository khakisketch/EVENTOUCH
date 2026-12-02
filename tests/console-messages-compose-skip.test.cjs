'use strict';

// Message compose skip. Reopened 2026-12-02 (owner: V3.3 반영, 결정 3): composing is three steps inside the page, so each long
// step carries one focus-only skip at its front: step 1 jumps past the recipient list to the step's 다음 button, step 2 jumps
// straight into the message body. Source-only assertions; rendered keyboard behavior belongs to main's browser audit.

const { test } = require('node:test');
const { readMessageWorkspaceSource } = require('./helpers/message-sources.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const SOURCE = readMessageWorkspaceSource();

test('a focus-only skip leads into the draft before the recipient list', () => {
  assert.match(SOURCE, /className="skip-link"/u, 'skip uses the shared focus-only pattern');
  // The record title is optional (auto-filled), so the step 2 skip lands in the message body, the first thing the operator writes.
  assert.match(SOURCE, /data-skip-to="campaign-body"/u, 'skip carries the audit hook');
  assert.match(SOURCE, /메시지 작성으로 건너뛰기/u, 'skip names the draft');
  assert.match(SOURCE, /href="#campaign-body"/u, 'skip targets the message body');
  const skipAt = SOURCE.indexOf('data-skip-to="campaign-body"');
  assert.ok(skipAt !== -1, 'expected the compose skip');
  const skipWindow = SOURCE.slice(Math.max(0, skipAt - 600), skipAt + 600);
  assert.match(skipWindow, /document\.getElementById\("campaign-body"\)\?\.focus\(\)/u, 'skip focuses the body of its own step');
  assert.match(skipWindow, /event\.preventDefault\(\)/u, 'no navigation side effects');
  assert.doesNotMatch(skipWindow, /postCommand|message\.create|requestSubmit/u, 'the skip never sends');
  // Order: the skip is the first thing of its step, ahead of the step heading and every field.
  // Compose mode reuses the same fields without the step skip links; scope to
  // the list-mode step (the only data-step region).
  const LIST_SKIP = SOURCE.slice(SOURCE.indexOf('data-step="recipients"'));
  const skipAt2 = LIST_SKIP.indexOf('data-skip-to="campaign-body"');
  const stepAt = LIST_SKIP.lastIndexOf('<div className={styles.stepLayout} data-step="content">', skipAt2);
  assert.ok(stepAt !== -1 && stepAt < skipAt2 && skipAt2 < LIST_SKIP.indexOf('id="campaign-how-panel"'), 'skip leads step 2');
  assert.ok(skipAt2 < LIST_SKIP.indexOf('id="campaign-schedule"'), 'skip precedes the schedule fields');
  // The body it targets exists in the same step.
  assert.ok(LIST_SKIP.indexOf('id="campaign-body"') > LIST_SKIP.indexOf('id="campaign-schedule"') || LIST_SKIP.indexOf('id="campaign-body"') > skipAt2, 'the body follows the skip');
});

test('step 1 skips the long recipient list to its next button without choosing anyone', () => {
  // The step-1 skip lives only in the list-mode step (compose has no step skip links).
  const LIST_SKIP1 = SOURCE.slice(SOURCE.indexOf('data-step="recipients"'));
  const skipAt = LIST_SKIP1.indexOf('data-skip-to="campaign-step-next"');
  assert.ok(skipAt !== -1, 'step 1 skip exists');
  const win = LIST_SKIP1.slice(Math.max(0, skipAt - 300), skipAt + 500);
  assert.match(win, /href="#campaign-step-next"/u);
  assert.match(win, /다음 단계로 건너뛰기/u);
  assert.match(win, /document\.getElementById\("campaign-step-next"\)\?\.focus\(\)/u);
  assert.match(win, /event\.preventDefault\(\)/u);
  assert.doesNotMatch(win, /setSelectedIds|postCommand|requestSubmit/u, 'skipping never selects or sends');
  assert.ok(skipAt < LIST_SKIP1.indexOf('id="campaign-recipients"'), 'the skip precedes the recipient picker');
});

// The step bar and 이전/다음 are the return paths between steps; selected-only avoids a duplicate count.
test('the step bar is the return path while selected-only avoids a duplicate count', () => {
  assert.doesNotMatch(SOURCE, /내용 작성으로 계속|수신자 다시 확인|발송 검토로 이동|campaign-send-skip|recipientTopBar|campaign-who-pill/u, 'no sentence pills or step-era jump buttons remain');
  assert.match(SOURCE, /id=\{`campaign-step-\$\{step\}`\}/u, 'the step bar names each step');
  assert.match(SOURCE, /onClick=\{jumpToRecipientFilter\}|jumpToRecipientFilter\(\)/u, 'the 이름 확인 return still shows step 1 and focuses the picker');
  assert.match(SOURCE, /id="recipient-selected-only"/u, 'selected-only toggle stays');
  assert.match(SOURCE, /선택 대상만 보기/u);
  assert.doesNotMatch(SOURCE, /선택 대상만 보기\(/u, 'no duplicated count on the toggle');
  // Counts concentrate in the representative summary and the final review.
  assert.match(SOURCE, /id="recipient-summary"/u);
  assert.match(SOURCE, /선택 \{selectedCount\}명/u);
  assert.match(SOURCE, /id="campaign-submit-warning"/u);
});

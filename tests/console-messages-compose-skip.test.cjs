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

// W20: composing moved to the dedicated compose route where all three
// sections render together, so the step-era focus-only skip links (which
// lived in the removed inline composer) have no target anymore. 2026-12-17:
// the usability audit's 40-Tab budget could not reach the review button on
// the single screen, so exactly ONE new bypass (campaign-submit-bypass) was
// added; the step-era names stay banned. What stays:
// the compose screen leads with recipients before content, and section
// headings are focusable landings for in-page moves. Source-only
// assertions; rendered keyboard behavior belongs to main's browser audit.

test('compose orders recipients before content with focusable section landings', () => {
  const PAGE = SOURCE.slice(SOURCE.indexOf('function renderComposeSections'));
  const people = PAGE.indexOf('id="campaign-recipients-title"');
  const content = PAGE.indexOf('id="campaign-content-title"');
  const delivery = PAGE.indexOf('id="campaign-delivery-title"');
  assert.ok(people !== -1 && people < content && content < delivery, '발송 대상, then 발송 내용, then 발송 시간');
  for (const id of ['id="campaign-recipients-title" tabIndex={-1}', 'id="campaign-content-title" tabIndex={-1}', 'id="campaign-delivery-title" tabIndex={-1}']) {
    assert.ok(PAGE.includes(id), `focusable landing: ${id}`);
  }
  assert.doesNotMatch(SOURCE, /campaign-send-skip|jumpToCampaignSubmit|jumpToCampaignTitle|발송 검토로 이동/u, 'no orphaned step-era jump names remain');
  // One focus-only bypass (2026-12-17): the usability audit's 40-Tab budget could not reach 「발송 검토」 on the single screen, so the
  // screen leads with exactly one bypass link to the review button (or its summary when the button is disabled).
  assert.equal((SOURCE.match(/data-skip-to/gu) ?? []).length, 1, 'exactly one data-skip-to: the review bypass');
  assert.equal((SOURCE.match(/skip-link/gu) ?? []).length, 1, 'exactly one skip-link: the review bypass');
  assert.match(SOURCE, /<a id="campaign-submit-bypass" className="skip-link" href="#campaign-submit" data-skip-to="campaign-submit"/u, 'the bypass targets the review button');
  assert.ok(SOURCE.indexOf('id="campaign-submit-bypass"') < SOURCE.indexOf('id="campaign-recipients-title"'), 'the bypass leads the compose screen');
});

// The recipient filter and the submit warning are the return paths on the one
// screen; selected-only avoids a duplicate count.
test('the filter and the submit warning are the return paths while selected-only avoids a duplicate count', () => {
  assert.doesNotMatch(SOURCE, /내용 작성으로 계속|수신자 다시 확인|발송 검토로 이동|campaign-send-skip|recipientTopBar|campaign-who-pill/u, 'no sentence pills or step-era jump buttons remain');
  assert.match(SOURCE, /jumpToRecipientFilter\(\)/u, 'the 이름 확인 return focuses the picker');
  assert.match(SOURCE, /id="recipient-selected-only"/u, 'selected-only toggle stays');
  assert.match(SOURCE, /선택 대상만 보기/u);
  assert.doesNotMatch(SOURCE, /선택 대상만 보기\(/u, 'no duplicated count on the toggle');
  // Counts concentrate in the representative summary and the final review.
  assert.match(SOURCE, /id="recipient-summary"/u);
  assert.match(SOURCE, /선택 \{selectedCount\}명/u);
  assert.match(SOURCE, /id="campaign-submit-warning"/u);
});

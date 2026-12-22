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

// Keyboard path from recipients to the review button on the compose screen.
// W20: all three sections render together in DOM order (recipients, content,
// delivery); the review button 「발송 검토」 ends the one screen in its bottom
// bar. 2026-12-17: the usability audit's 40-Tab budget could not reach that
// button on the single screen, so exactly one focus-only bypass
// (campaign-submit-bypass, WCAG 2.4.1) leads the screen; the step-era jump
// names stay banned. Source-only assertions; rendering and browser exercise
// belong to main.

test('compose orders the fields so the submit is reachable in one pass', () => {
  assert.doesNotMatch(SOURCE, /campaign-send-skip|jumpToCampaignSubmit|jumpToCampaignTitle|발송 검토로 이동/u, 'the old step-era jump buttons are gone');
  assert.equal((SOURCE.match(/data-skip-to/gu) ?? []).length, 1, 'exactly one data-skip-to: the review bypass');
  assert.equal((SOURCE.match(/skip-link/gu) ?? []).length, 1, 'exactly one skip-link: the review bypass');
  assert.match(SOURCE, /<a id="campaign-submit-bypass" className="skip-link" href="#campaign-submit" data-skip-to="campaign-submit"/u, 'the bypass targets the review button');
  assert.match(SOURCE, /document\.getElementById\("campaign-submit-warning"\)\)\?\.focus\(\)/u, 'a disabled review button falls back to the summary that states why');
  assert.doesNotMatch(SOURCE, /composeStep|data-compose-step|campaign-step-(?:next|back)/u, '2026-12-22 owner: every section is on one page again, nothing is hidden behind a step');
  // The one screen renders recipients, content, delivery in order; the submit
  // ends it in the sticky bottom bar.
  const PAGE = SOURCE.slice(SOURCE.indexOf('function renderComposeSections'));
  const method = PAGE.indexOf('id="campaign-method-title"');
  const people = PAGE.indexOf('id="campaign-recipients-title"');
  assert.ok(method !== -1 && method < people, '2026-12-22 owner: 발송 방법 comes first');
  assert.match(SOURCE, /value: "ALIMTALK", label: "카카오 알림톡"/u);
  const content = PAGE.indexOf('id="campaign-content-title"');
  const delivery = PAGE.indexOf('id="campaign-delivery"');
  const submit = PAGE.indexOf('id="campaign-submit"');
  for (const [name, at] of [['recipients', people], ['content', content], ['delivery', delivery], ['submit', submit]]) {
    assert.ok(at !== -1, `${name} exists on the compose screen`);
  }
  assert.ok(people < content && content < delivery && delivery < submit, 'recipients, content, schedule, then submit');
});

test('the compose dialog opens on the staged review and closes without sending', () => {
  // The modal opens only on an explicit staging result; closing discards the
  // staged confirmation without transmitting anything.
  assert.match(SOURCE, /const staged = requestCampaignCreate\(event\);/u);
  assert.match(SOURCE, /if \(staged\) \{/u);
  assert.match(SOURCE, /setComposeDialogOpen\(true\)/u);
  assert.match(SOURCE, /campaignCreateRef\.current = null/u, 'cancel clears the staged slot for a fresh reopen');
  assert.doesNotMatch(SOURCE, /\.click\(/u, 'no programmatic clicks');
  // Field-error focus keeps its landings: section titles and filter are focusable.
  assert.match(SOURCE, /getElementById\("recipient-status-filter"\)\?\.focus/u);
});

test('submit button id and labelling are preserved', () => {
  assert.match(SOURCE, /id="campaign-submit"/u);
  const submitAt = SOURCE.indexOf('id="campaign-submit"');
  const submitEnd = SOURCE.indexOf('</ProductButton>', submitAt);
  assert.ok(submitEnd > submitAt, 'submit button must close');
  const submitWindow = SOURCE.slice(submitAt, submitEnd);
  assert.match(submitWindow, /type="submit"/u);
  assert.match(submitWindow, /발송 전 확인/u);
  // The submit ends the one compose screen in the sticky bottom bar.
  assert.match(SOURCE, /<div className=\{styles\.stepFooter\} data-compose="true">/u);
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

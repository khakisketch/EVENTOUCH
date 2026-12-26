'use strict';

// Recipient-flow placement contracts: on a long mobile compose form the
// operator must see who the message goes to before writing, reach the picker
// in one move, and read the zero-recipient block next to the submit button.
// Source-only assertions; rendering and browser exercise belong to main.

const { test } = require('node:test');
const { readMessageWorkspaceSource } = require('./helpers/message-sources.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const SOURCE = readMessageWorkspaceSource();
const CSS = require('./helpers/message-sources.cjs').readMessageStyles();

// Recipient section leads the compose screen: quick presets, filters,
// 「필터 결과 N명 모두 선택」 and the list inline (no dialog); the selection
// summary sits beside the fields on desktop, in flow on phones.
test('compose shows the recipient picker first with the selection summary beside it', () => {
  assert.doesNotMatch(SOURCE, /recipientTopBar|수신자 다시 확인|recipient-heading|campaign-who-pill|recipientListOpen|recipient-direct-open/u);
  // The 이름 확인 return lands on the filter.
  assert.match(SOURCE, /getElementById\("recipient-pick-open"\)\?\.focus/u);
  // Recipients precede content and delivery on the one compose screen.
  const PAGE = SOURCE.slice(SOURCE.indexOf('function renderComposeSections'));
  const people = PAGE.indexOf('id="campaign-recipients-title"');
  const content = PAGE.indexOf('id="campaign-content-title"');
  const delivery = PAGE.indexOf('id="campaign-delivery-title"');
  assert.ok(people !== -1 && people < content && content < delivery, '발송 대상, then 발송 내용, then 발송 시간');
  assert.ok(PAGE.indexOf('id="campaign-recipients"') < PAGE.indexOf('id="recipient-status-filter"'), 'the filters sit inside the recipient picker');
  assert.match(SOURCE, /보이는 \{visibleRecipients\.length\}명 모두 고르기/u, 'one select-all for the filter result (the list is not paginated)');
});

test('zero-recipient block is stated next to the submit button, UI-only', () => {
  // Existing count + no-undo wording near the button stays.
  assert.match(SOURCE, /id="campaign-submit-warning"/u);
  assert.match(SOURCE, /\{selectedCount\}명/u);
  assert.match(SOURCE, /보낸 뒤에는 취소할 수 없습니다/u);
  // Zero state names the block reason right there.
  // The block itself is unchanged: the submit handler returns before any
  // command with the server's own wording. The approved workbench also
  // disables review while zero recipients; its visible reason remains above.
  assert.match(SOURCE, /if \(!selectedIds\.length\)/u);
  assert.match(SOURCE, /받는 사람을 먼저 고르세요\./u);
  assert.match(SOURCE, /id="campaign-submit"/u);
  assert.match(SOURCE, /disabled=\{selectedCount === 0 \|\|/u);
  assert.match(SOURCE, /aria-describedby=\{campaignError && !uncertainCreate \? "campaign-submit-warning campaign-compose-error" : "campaign-submit-warning"\}/u, 'compose error id; the review copy stays campaign-request-error');
});

test('send request command and mock-send wording are preserved', () => {
  assert.match(SOURCE, /message\.create/u);
  assert.match(SOURCE, /postCommand\("message\.create-charset-reviewed", pending\.payload, pending\.id\)/u);
  assert.match(SOURCE, /confirmsCharsetReviewedMessageCreate\(pending\.id, pending\.payload, result\)/u);
  assert.match(SOURCE, /발송 요청/u);
  assert.match(SOURCE, /연습 기록/u);
  assert.match(SOURCE, /참가자에게는 가지 않습니다/u);
  assert.match(SOURCE, /이미 발송이 시작된 메시지는 취소할 수 없습니다/u);
});

test('API surface is unchanged and styling uses tokens only', () => {
  assert.match(SOURCE, /\/api\/events\/\$\{encodeURIComponent\(eventId\)\}\/commands/u);
  // Reads go through the shared transport; the event read is the scoped
  // event bootstrap, never the full directory.
  assert.match(SOURCE, /consoleFetch\("\/api\/auth\/me"/u);
  assert.match(SOURCE, /consoleFetch\(`\/api\/events\/\$\{encodeURIComponent\(eventId\)\}\/bootstrap\?messageRecipientReview=1`/u);
  assert.doesNotMatch(SOURCE, /consoleFetch\("\/api\/bootstrap"/u, "no full bootstrap read remains");
  assert.match(SOURCE, /message\.retry/u);
  assert.match(SOURCE, /message\.sync/u);
  assert.match(SOURCE, /message\.cancel/u);
  assert.match(SOURCE, /template\.save/u);
  assert.match(CSS, /scroll-margin-top/u);
  assert.match(CSS, /var\(--surface-muted\)/u);
  assert.doesNotMatch(CSS, /#[0-9a-fA-F]{3,8}\b/u);
});

test('recipient meta wraps Korean status at phrase boundaries, never mid-syllable', () => {
  // The composer meta reads `소속 · 마스킹 번호 · 상태`: anywhere tore the
  // status itself (참가 확/정). keep-all holds whole syllables while
  // break-word still contains long emails and masked numbers.
  const metaAt = CSS.indexOf('.recipientMeta {');
  assert.ok(metaAt !== -1, 'expected the recipient meta style');
  const metaWindow = CSS.slice(metaAt, CSS.indexOf('}', metaAt) + 1);
  assert.match(metaWindow, /word-break:\s*keep-all/u, 'Korean status keeps whole syllables');
  assert.match(SOURCE, /data-recipient-meta/u, 'the audit measures the drawn meta lines');
});

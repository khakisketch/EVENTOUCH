'use strict';

// 문자·알림톡의 지켜야 할 것들: 보내기 바로 앞의 요약과 버튼이 이어져 있고, 보관했거나 권한이 없으면 막히고,
// 명단에서 고른 사람을 넘겨받을 때 취소·삭제한 사람을 빼고, 연락처는 가려서 보인다.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readMessageWorkspaceSource } = require('./helpers/message-sources.cjs');

const messages = readMessageWorkspaceSource();

test('the summary of who gets what sits right before the send button it describes', () => {
  assert.match(messages, /className=\{look\.reviewSummary\} id="campaign-submit-warning"/u);
  assert.ok(messages.indexOf('id="campaign-submit-warning"') < messages.indexOf('id="campaign-submit"'), 'the summary precedes the submit in the same footer');
  assert.match(messages, /aria-describedby=\{campaignError && !uncertainCreate \? "campaign-submit-warning campaign-compose-error" : "campaign-submit-warning"\}/u, 'the submit names its summary');
});

test('sending is locked when archived, without permission, while a request is open or a picture is still uploading', () => {
  assert.match(messages, /const messagesLocked = archived \|\| !state\.canWriteMessages/u);
  assert.match(messages, /disabled=\{selectedCount === 0 \|\| busyAction !== null \|\| uploadingImage \|\| messagesLocked \|\| otherCreateReceipt \|\| uncertainMmsUpload \|\| compositionPending\}/u);
  assert.match(messages, /발송 연결을 확인할 수 없습니다\. 지금은 연습 기록이나 예약만 할 수 있습니다/u, 'the non-delivery limit stays visible');
  assert.match(messages, /simulate: item\.simulate === true/u, 'a practice record stays a practice record');
});

test('recipients show a masked phone number', () => {
  assert.match(messages, /function maskPhone\(phone: string\)/u);
  assert.match(messages, /\$\{digits\.slice\(0, 3\)\}-[*]{4}-\$\{digits\.slice\(-4\)\}/u);
  assert.match(messages, /maskPhone\(person\.phone\)/u);
});

test('people chosen on the roster arrive once, without the cancelled and the deleted', () => {
  // /messages/compose?to=<참가자 id, …>: 한 번 읽고 주소에서 지운다.
  assert.match(messages, /params\.get\("to"\)/u);
  assert.match(messages, /history\.replaceState/u, 'the address is cleaned without a navigation');
  // 2026-12-30: 자료를 읽은 뒤 주소를 정리하는 순간에 Next가 진행 중인 이동을 취소해, 그 전에 누른 메뉴가 사라졌다.
  assert.doesNotMatch(messages, /replaceState\(null/u, 'cleaning the address keeps a menu press that is already on its way');
  assert.match(messages, /handoffAppliedRef/u, 'applied once per event');
  assert.match(messages, /인계받았습니다/u, 'says how many arrived');
  assert.match(messages, /제외.*\(취소·삭제\)/u, 'and how many were left out');
  assert.match(messages, /setShowSelectedOnly\(true\)/u, 'the chosen people are shown first');
  assert.match(messages, /id="handoff-notice"/u);
});

test('the sent list grows on request and focus follows to the first new row; an old #scheduled address still opens it', () => {
  assert.match(messages, /pendingHistoryFocusRef/u);
  assert.match(messages, /historyListRef\.current\?\.querySelectorAll<HTMLElement>\("\[data-history-row\]"\)\[target\]/u);
  assert.match(messages, /id="campaign-history-more"/u);
  assert.match(messages, /function absorbScheduledHash\(\)/u);
  assert.ok(messages.indexOf('// Event switch resets') < messages.indexOf('function absorbScheduledHash()'), 'the old address applies after the event reset');
  assert.match(messages, /if \(typeof window === "undefined" \|\| attentionParam === "1"\) return;/u, 'a link to what needs attention wins');
});

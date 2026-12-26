'use strict';

// Messages composer UX contracts: safe repeat requests, explicit recipient
// selection state, quiet template management, and honest manual scheduling.
// Source-only assertions; rendering and browser exercise belong to main.

const { test } = require('node:test');
const { readMessageWorkspaceSource } = require('./helpers/message-sources.cjs');
const { WORK_TABS } = require('./helpers/work-tabs.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const SOURCE = readMessageWorkspaceSource();
const CSS = require('./helpers/message-sources.cjs').readMessageStyles();

test('message commands reuse one id per command+payload fingerprint', () => {
  assert.match(SOURCE, /fingerprintFor\(/u);
  assert.match(SOURCE, /campaignCreateRef/u);
  assert.match(SOURCE, /templateSaveRef/u);
  assert.match(SOURCE, /retryRefs/u);
  assert.match(SOURCE, /syncRefs/u);
  assert.match(SOURCE, /fingerprint: string; commandId: string/u);
  assert.match(SOURCE, /inFlightRef/u);
  assert.match(SOURCE, /beginAction\(/u);
  assert.match(SOURCE, /endAction\(\)/u);
  assert.match(SOURCE, /isAmbiguousStatus/u);
  assert.match(SOURCE, /status >= 500 \|\| \[408, 425, 429\]\.includes\(status\)/u);
  assert.match(SOURCE, /내용을 바꾸지 않고 같은 요청으로 다시 시도하세요/u);
  assert.doesNotMatch(SOURCE, /중복 발송되지 않습니다/u);
  assert.doesNotMatch(SOURCE, /중복 저장되지 않습니다/u);
  assert.match(SOURCE, /created\.id !== pending\.id/u);
  assert.match(SOURCE, /message\.id !== campaign\.id/u);
  assert.match(SOURCE, /if \(inFlightRef\.current\) return/u);
});

test('recipient picker filters by status, searches contact fields, and reports selection', () => {
  assert.match(SOURCE, /id="recipient-status-filter"/u);
  assert.match(SOURCE, /useState\("APPROVED"\)/u);
  assert.match(SOURCE, /person\.phone/u);
  assert.match(SOURCE, /이름·소속·연락처로 찾기/u);
  assert.match(SOURCE, /화면 밖 선택/u);
  assert.match(SOURCE, /id="recipient-clear-all"[\s\S]*?모두 해제/u);
  // Visible-set bulk selection is one tri-state native checkbox (check adds
  // the visible recipients, uncheck removes only them); the union helper
  // and the explicit full clear below are unchanged.
  assert.match(SOURCE, /보이는 \{visibleRecipients\.length\}명 모두 고르기/u);
  assert.match(SOURCE, /setAllRecipients\(event\.target\.checked, visibleRecipients\)/u);
  assert.match(SOURCE, /선택 대상만 보기/u);
  assert.match(SOURCE, /id="recipient-risk-warning"/u);
  assert.match(SOURCE, /승인 대기·대기 명단/u);
});

test('scheduling names the chosen execution mode and a separate simulated path', () => {
  assert.match(SOURCE, /예약 실행 방식/u);
  assert.match(SOURCE, /「지금 보내기」를 눌러야 나갑니다/u);
  assert.match(SOURCE, /나중에 설정을 켜면 발송될 수 있습니다/u);
  assert.match(SOURCE, /연습 예약입니다\. 시각이 되어 「보낸 내역」에서 눌러도 참가자에게는 가지 않습니다/u);
  assert.doesNotMatch(SOURCE, /자동 발송은 지원하지 않습니다/u);
  assert.match(SOURCE, /발송 실행/u);
  assert.doesNotMatch(SOURCE, /예약 시각에 발송을 시도합니다/u);
  assert.match(SOURCE, /id="campaign-submit-warning"/u);
  assert.match(SOURCE, /보낸 뒤에는 취소할 수 없습니다/u);
  assert.match(SOURCE, /연습 기록/u);
  assert.match(SOURCE, /연습 예약/u);
  assert.match(SOURCE, /참가자에게는 가지 않습니다/u);
  assert.match(SOURCE, /createdStatus/u);
  // V3.3 결정 2: no known connection means no immediate real send; mock records and real reservations stay possible.
  assert.match(SOURCE, /발송 연결을 확인할 수 없습니다. 지금은 연습 기록이나 예약만 할 수 있습니다/u);
  assert.match(SOURCE, /그 전에 발송 연결을 해 두세요/u);
  assert.match(SOURCE, /공급사 승인 ID/u);
});

test('scheduled and blocked sends can be cancelled, accepted sends cannot', () => {
  assert.match(SOURCE, /message\.cancel/u);
  assert.match(SOURCE, /cancelRefs/u);
  assert.match(SOURCE, /예약 취소/u);
  assert.match(SOURCE, /발송 취소/u);
  assert.match(SOURCE, /이미 발송이 시작된 메시지는 취소할 수 없습니다/u);
  assert.match(SOURCE, /!message \|\| message\.id !== campaign\.id \|\| text\(message\?\.status\) !== "CANCELLED"/u);
  assert.match(SOURCE, /hasFutureScheduled/u);
  assert.match(SOURCE, /setInterval/u);
  assert.match(SOURCE, /30_000/u);
});

test('stored simulate mode drives history and retry copy', () => {
  assert.match(SOURCE, /simulate: item\.simulate === true/u);
  assert.match(SOURCE, /연습 예약입니다\. 참가자에게는 가지 않습니다/u);
  assert.match(SOURCE, /storedSimulate/u);
  assert.match(SOURCE, /연습 기록으로 남고 참가자에게는 가지 않습니다/u);
  assert.match(SOURCE, /연습 기록을 남겼습니다/u);
  assert.match(SOURCE, /사진 문자는 별도 요금이 듭니다/u);
});

test('user-facing copy reads 발송 while command and anchor names stay internal', () => {
  assert.match(SOURCE, /발송 관리/u, 'the one list names its work');
  assert.match(SOURCE, /확인 필요/u, 'the attention capsule keeps its name');
  assert.match(SOURCE, /message\.create/u);
  assert.match(SOURCE, /message\.retry/u);
  assert.match(SOURCE, /message\.sync/u);
  assert.match(SOURCE, /template\.save/u);
  assert.match(SOURCE, /`campaign-\$\{pending\.id\}/u);
  assert.match(SOURCE, /attentionParam === "1"/u);
  assert.match(SOURCE, /id=\{`campaign-\$\{campaign\.id\}`\}/u);
});

test('approved messages design stays locked', () => {
  // DESIGN.md 메시지 구성 (W20): the compose screen renders recipients,
  // content and delivery together.
  assert.match(SOURCE, /id="campaign-recipients-title"/u, 'recipients lead the compose screen');
  assert.match(SOURCE, /id="campaign-content-title"/u, 'content follows');
  assert.match(SOURCE, /id="campaign-delivery-title"/u, 'delivery closes the sections');
  assert.match(SOURCE, /data-compose="true"/u, 'compose owns the one bottom bar');
  assert.doesNotMatch(SOURCE, /openPanel|togglePanel|closePanel/u, 'no folded panels remain');
  // History status is the shared StatusPill (always a visible label, never colour alone).
  assert.match(SOURCE, /<StatusPill tone=\{resultMatchUnconfirmed \? "wait" : statusTone\(campaign\.status\)\}>/u, 'history status is a StatusPill');
  assert.doesNotMatch(SOURCE, /styles\.status\b/u, 'the local status pill classes are gone');
  // The history filters are count capsules: 전체 · 발송 예정 · 발송 완료 ·
  // 실패·취소, plus the overlapping 확인 필요 toggle. Buckets partition,
  // attention overlaps — one list, no reservation tab.
  for (const key of ['all', 'scheduled', 'sent', 'failed']) assert.match(SOURCE, new RegExp(`\\{ key: "${key}", label: `, 'u'), `${key} history capsule`);
  assert.doesNotMatch(CSS, /\.inkTabs/u, 'no local segmented tab rule remains');
  // One primary ends the screen (발송 검토); the modal review ends in the final button.
  assert.match(SOURCE, /id="campaign-submit"/u, 'the screen ends in the send review button');
  assert.match(SOURCE, /id="campaign-final" type="button" variant="primary"/u, 'the review ends in the final button');
  assert.match(SOURCE, /<ProductLink className=\{styles\.guideAction\} variant="ghost"[^>]*>참가자 명단에서 확인/u, '참가자 명단에서 확인 stays an ink ghost link');
});

// W5 (2026-12-02, V3.3 최종 검수): the 미연동 notice and the first content below it are spaced by the page flow alone (the 24px gap
// every screen uses); the notice adds no margin of its own (it was 16 + 24 + 12 = 52px).
test('W5: the connection notice adds no spacing on top of the page flow', () => {
  assert.doesNotMatch(CSS, /\.(?:connectionBar|historyTabs)\b/u, 'the strip and the tab row are gone');
  assert.match(SOURCE, /\{!state\.integrations\.connected \? <ConsoleNotice/u, 'the notice shows only while sending is not connected');
});

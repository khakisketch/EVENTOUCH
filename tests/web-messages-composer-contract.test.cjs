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
const CSS = fs.readFileSync(
  path.join(ROOT, 'apps/web/app/console/events/[id]/messages/MessagingWorkspace.module.css'),
  'utf8'
);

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
  assert.match(SOURCE, /이름·소속·연락처 검색/u);
  assert.match(SOURCE, /id="recipient-summary"/u);
  assert.match(SOURCE, /화면 밖 선택/u);
  assert.match(SOURCE, /id="recipient-clear-all"[\s\S]*?전체 선택 해제/u);
  // Visible-set bulk selection is one tri-state native checkbox (check adds
  // the visible recipients, uncheck removes only them); the union helper
  // and the explicit full clear below are unchanged.
  assert.match(SOURCE, /필터 결과 \{visibleRecipients\.length\}명 모두 선택/u);
  assert.match(SOURCE, /setAllRecipients\(event\.target\.checked, visibleRecipients\)/u);
  assert.match(SOURCE, /id="recipient-selected-only"/u);
  assert.match(SOURCE, /선택 대상만 보기/u);
  assert.match(SOURCE, /id="recipient-risk-warning"/u);
  assert.match(SOURCE, /승인 대기·대기 명단/u);
});

test('template management uses its own persistent task while compose keeps template choice', () => {
  // v1.2 (2026-12-17): the send history rows (문자(알림톡) 발송, 문자 발송 대기 목록) hold one list and no tabs; the two underline
  // work tabs (템플릿 | 자동 안내) belong to the 안내 문자 관리 row, and templates keep their own persistent panel.
  assert.match(SOURCE, /<ConsoleSectionNav mode="tabs" variant="switch" label=\{MESSAGE_TEMPLATE_WORK_TABS\.navLabel\} initialId=\{MESSAGE_TEMPLATE_WORK_TABS\.tabs\[0\]\.id\}/u);
  const templateTabs = WORK_TABS.slice(WORK_TABS.indexOf('MESSAGE_TEMPLATE_WORK_TABS'), WORK_TABS.indexOf('export const MESSAGE_WORK_TABS'));
  for (const id of ['templates-heading', 'auto-notify-heading']) assert.match(templateTabs, new RegExp(`id: "${id}", label:`, 'u'), `${id} is a work tab`);
  for (const label of ['템플릿', '자동 안내']) assert.match(templateTabs, new RegExp(`label: "${label}"`, 'u'), label);
  assert.doesNotMatch(WORK_TABS, /scheduled-heading/u, 'the removed 예약 발송 tab leaves no trace');
  assert.match(SOURCE, /id="campaign-template"/u);
  assert.match(SOURCE, /headingId="templates-heading"/u);
  assert.match(SOURCE, /<TemplateLibraryList/u, 'templates render through the shared flat list');
  assert.doesNotMatch(SOURCE, /templateManager/u, 'no legacy manager markup remains');
});

test('scheduling names the chosen execution mode and a separate simulated path', () => {
  assert.match(SOURCE, /예약 실행 방식/u);
  assert.match(SOURCE, /자동 실행 설정을 켜도 이 예약은 자동 발송되지 않습니다/u);
  assert.match(SOURCE, /나중에 설정을 켜면 발송될 수 있습니다/u);
  assert.match(SOURCE, /모의 예약은 시각 이후 직접 실행하며, 실행해도 수신자에게 전달되지 않습니다/u);
  assert.doesNotMatch(SOURCE, /자동 발송은 지원하지 않습니다/u);
  assert.match(SOURCE, /발송 실행/u);
  assert.doesNotMatch(SOURCE, /예약 시각에 발송을 시도합니다/u);
  assert.match(SOURCE, /id="campaign-submit-warning"/u);
  assert.match(SOURCE, /발송은 되돌릴 수 없습니다/u);
  assert.match(SOURCE, /모의 발송/u);
  assert.match(SOURCE, /모의 예약/u);
  assert.match(SOURCE, /실행해도 수신자에게 전달되지 않습니다/u);
  assert.match(SOURCE, /createdStatus/u);
  // V3.3 결정 2: no known connection means no immediate real send; mock records and real reservations stay possible.
  assert.match(SOURCE, /발송 연결을 확인할 수 없습니다. 지금 참가자에게 전송할 수 없으며 모의 기록이나 예약만 가능합니다/u);
  assert.match(SOURCE, /발송 연결이 없어 지금은 직접 실행이 기본이며, 실행 시점에 서버가 연결을 다시 확인합니다/u);
  assert.match(SOURCE, /공급사 승인 ID/u);
});

test('scheduled and blocked sends can be cancelled, accepted sends cannot', () => {
  assert.match(SOURCE, /message\.cancel/u);
  assert.match(SOURCE, /cancelRefs/u);
  assert.match(SOURCE, /const canCancel = campaign\.status === "SCHEDULED" \|\| campaign\.status === "NEEDS_CONNECTION"/u);
  assert.match(SOURCE, /예약 취소/u);
  assert.match(SOURCE, /발송 취소/u);
  assert.match(SOURCE, /이미 공급사가 접수한 발송은 취소할 수 없습니다/u);
  assert.match(SOURCE, /!message \|\| message\.id !== campaign\.id \|\| text\(message\?\.status\) !== "CANCELLED"/u);
  assert.match(SOURCE, /hasFutureScheduled/u);
  assert.match(SOURCE, /setInterval/u);
  assert.match(SOURCE, /30_000/u);
});

test('stored simulate mode drives history and retry copy', () => {
  assert.match(SOURCE, /simulate: item\.simulate === true/u);
  assert.match(SOURCE, /모의 예약·전달 없음/u);
  assert.match(SOURCE, /storedSimulate/u);
  assert.match(SOURCE, /모의 예약을 실행할까요/u);
  assert.match(SOURCE, /모의 실행 결과/u);
  assert.match(SOURCE, /MMS 사진 문자로 발송되며 별도 요금이 발생합니다/u);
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
  // content and delivery together; the list keeps 발송 관리 · 자동 안내 ·
  // 템플릿 tabs; a chosen card is ink.
  assert.match(SOURCE, /id="campaign-recipients-title"/u, 'recipients lead the compose screen');
  assert.match(SOURCE, /id="campaign-content-title"/u, 'content follows');
  assert.match(SOURCE, /id="campaign-delivery-title"/u, 'delivery closes the sections');
  assert.match(SOURCE, /data-compose="true"/u, 'compose owns the one bottom bar');
  assert.doesNotMatch(SOURCE, /openPanel|togglePanel|closePanel/u, 'no folded panels remain');
  assert.match(SOURCE, /className=\{styles\.audiencePresets\} role="group" aria-labelledby="recipient-preset-label"/u, 'quick presets lead the recipient section');
  assert.match(SOURCE, /PURPOSE_TEMPLATES\.map\(purpose =>/u, 'purpose templates load starting text');
  // History status is the shared StatusPill (always a visible label, never colour alone).
  assert.match(SOURCE, /<StatusPill tone=\{resultMatchUnconfirmed \? "wait" : statusTone\(campaign\.status\)\}>/u, 'history status is a StatusPill');
  assert.doesNotMatch(SOURCE, /styles\.status\b/u, 'the local status pill classes are gone');
  // The history filters are count capsules: 전체 · 발송 예정 · 발송 완료 ·
  // 실패·취소, plus the overlapping 확인 필요 toggle. Buckets partition,
  // attention overlaps — one list, no reservation tab.
  assert.match(SOURCE, /<CountTabs\s+className=\{styles\.historyTabs\}\s+fit="wrap"\s+ariaLabel="발송 상태 필터"/u, 'history filters are count tabs');
  for (const key of ['all', 'scheduled', 'sent', 'failed']) assert.match(SOURCE, new RegExp(`\\{ key: "${key}", label: `, 'u'), `${key} history capsule`);
  assert.match(SOURCE, /key: "attention", label: "확인 필요", count: bucketCounts\.attention, tone: "wait"/u, 'only the waiting work is amber');
  // The work tabs are the shared underline tabs of the header, not a local ink segment.
  assert.doesNotMatch(CSS, /\.inkTabs/u, 'no local segmented tab rule remains');
  // v1.2 (2026-12-17): only the 안내 문자 관리 view (templates) carries the work tabs.
  assert.match(SOURCE, /titleSwitch: state\.canManage && view === "templates" \? workTabs : undefined/u, 'the templates view keeps the shared underline work tabs');
  assert.match(CSS, /\.inkLink\s*\{\s*color:\s*var\(--ink\)/u, 'utility links are ink, not orange');
  const personalization = CSS.match(/\.personalizationTools > button\s*\{[^}]*\}/u);
  assert.ok(personalization, 'variable chips keep one neutral rule');
  assert.doesNotMatch(personalization[0], /--brand|--soft/u, 'variable chips are never orange');
  for (const id of ['campaign-compose-cancel']) {
    assert.match(SOURCE, new RegExp(`id="${id}"[^>]*variant="ghost"`, 'u'), `${id} stays ghost`);
  }
  // One primary ends the screen (발송 검토); the modal review ends in the final button.
  assert.match(SOURCE, /id="campaign-submit"/u, 'the screen ends in the send review button');
  assert.match(SOURCE, /id="campaign-final" type="button" variant="primary"/u, 'the review ends in the final button');
  assert.match(SOURCE, /<ProductLink className=\{styles\.guideAction\} variant="ghost"[^>]*>참가자 명단에서 확인/u, '참가자 명단에서 확인 stays an ink ghost link');
});

// W5 (2026-12-02, V3.3 최종 검수): the 미연동 strip and the first content below it are spaced by the page flow alone (the 24px gap
// every screen uses); the strip and the history tabs add no margin of their own (it was 16 + 24 + 12 = 52px).
test('W5: the connection strip and the history tabs add no spacing on top of the page flow', () => {
  assert.doesNotMatch(CSS.match(/\.connectionBar \{[^}]*\}/u)[0], /margin/u);
  assert.doesNotMatch(CSS.match(/\.historyTabs \{[^}]*\}/u)[0], /margin/u);
});

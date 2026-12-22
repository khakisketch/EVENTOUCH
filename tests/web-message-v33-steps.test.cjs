'use strict';

// V3.3 U6 (2026-12-02, owner: 같은 페이지 3단계, 결정 2 미연동 규칙): new contracts of the three-step composer and the provider rule.
// Pure-function checks load the real functions out of the workspace source; the rest are source assertions (browser audits own
// rendering). Existing send safety (single state owner, receipts, lost-response recovery, duplicate-request prevention) is pinned by
// the older message suites and is deliberately not weakened here.

const { test } = require('node:test');
const { readMessageWorkspaceSource } = require('./helpers/message-sources.cjs');
const { WORK_TABS } = require('./helpers/work-tabs.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { stripTypeScriptTypes } = require('node:module');

const DIR = path.join(__dirname, '..', 'apps/web/app/console/events/[id]/messages');
const SOURCE = readMessageWorkspaceSource();
const CSS = fs.readFileSync(path.join(DIR, 'MessagingWorkspace.module.css'), 'utf8');

function load(...names) {
  const extract = (name) => {
    const start = SOURCE.indexOf(`export function ${name}(`);
    assert.ok(start !== -1, `expected ${name}`);
    return SOURCE.slice(start, SOURCE.indexOf('\n}\n', start) + 3).replace(/^export /u, '');
  };
  const code = `${names.map(extract).join('\n')}\nmodule.exports = { ${names.join(', ')} };`;
  const mod = { exports: {} };
  new Function('module', 'exports', stripTypeScriptTypes(code))(mod, mod.exports);
  return mod.exports;
}

test('결정 2: without a connection an immediate real send is blocked; mock records and real reservations are not', () => {
  const { immediateRealSendBlocked } = load('immediateRealSendBlocked');
  // connected: nothing is blocked
  for (const [simulate, scheduled] of [[false, false], [true, false], [false, true], [true, true]]) {
    assert.equal(immediateRealSendBlocked({ connected: true, simulate, scheduled }), false, `connected simulate=${simulate} scheduled=${scheduled}`);
  }
  // not connected: only the immediate real send is blocked
  assert.equal(immediateRealSendBlocked({ connected: false, simulate: false, scheduled: false }), true, '미연동 즉시 실제 발송 차단');
  assert.equal(immediateRealSendBlocked({ connected: false, simulate: true, scheduled: false }), false, '모의 발송은 가능');
  assert.equal(immediateRealSendBlocked({ connected: false, simulate: false, scheduled: true }), false, '미연동 실제 예약 등록은 허용');
  assert.equal(immediateRealSendBlocked({ connected: false, simulate: true, scheduled: true }), false, '모의 예약은 가능');
  // 연결 상태 불명 = 미연동: an unknown value never counts as connected, and the projection never reports one as connected
  for (const unknown of [undefined, null, 'true', 1, 'solapi']) {
    assert.equal(immediateRealSendBlocked({ connected: unknown, simulate: false, scheduled: false }), true, `unknown ${String(unknown)} is not connected`);
  }
  const { parseOrgIntegrations } = load('parseOrgIntegrations');
  for (const unknown of [null, undefined, 'solapi', [], { connected: 'yes' }, { connected: 1 }, {}]) {
    assert.equal(parseOrgIntegrations(unknown).connected, false, `unknown shape ${JSON.stringify(unknown)} reads as disconnected`);
  }
  assert.equal(parseOrgIntegrations({ connected: true }).connected, true);
});

test('결정 2: the button, the review request and the summary all follow the same rule', () => {
  // The 발송 검토 button is disabled with the reason, the request refuses it too (a stale or scripted click cannot pass), and the
  // review step states the manual-run default for a real reservation without a connection.
  assert.match(SOURCE, /const immediateRealBlocked = immediateRealSendBlocked\(\{ connected: state\.integrations\.connected, simulate: simulateDraft, scheduled: scheduledDraft \|\| scheduleBadInput \}\);/u);
  assert.match(SOURCE, /disabled=\{selectedCount === 0 \|\| busyAction !== null \|\| uploadingImage \|\| messagesLocked \|\| otherCreateReceipt \|\| uncertainMmsUpload \|\| compositionPending \|\| immediateRealBlocked\}/u);
  assert.match(SOURCE, /\{immediateRealBlocked && !messagesLocked \? <p className=\{styles\.stepReason\} id="campaign-submit-reason">\{IMMEDIATE_SEND_NEEDS_CONNECTION\}<\/p> : null\}/u, 'the reason is shown, not only a tooltip');
  const request = SOURCE.slice(SOURCE.indexOf('function requestCampaignCreate'), SOURCE.indexOf('function requireRecipientReview'));
  assert.match(request, /immediateRealSendBlocked\(\{ connected: state\.integrations\.connected, simulate: campaignDraft\.simulate, scheduled: scheduledCampaign \}\)\) \{\s*setCampaignError\(IMMEDIATE_SEND_NEEDS_CONNECTION\);\s*return false;\s*\}/u);
  // the guard sits before the payload is built, so a blocked request never stages a command id
  assert.ok(request.indexOf('immediateRealSendBlocked(') < request.indexOf('const payload: Record<string, unknown>'), 'the rule runs before a command is staged');
  assert.ok(request.indexOf('immediateRealSendBlocked(') < request.indexOf('takeCommandId(campaignCreateRef'), 'and before an id is taken');
  assert.match(SOURCE, /발송 연결이 없어 지금은 직접 실행이 기본이며, 실행 시점에 서버가 연결을 다시 확인합니다/u, 'the reservation review states the manual default');
  assert.match(SOURCE, /connected: state\.kind === "ready" && state\.integrations\.connected === true,/u, 'the summary is told whether the connection is known');
  // The mock default is unchanged: an unconnected draft starts as a mock record.
  assert.match(SOURCE, /const simulateByDefault = scopedIntegrations\.connected !== true;/u);
  // a reservation made without a connection defaults to MANUAL (the server re-checks at run time)
  assert.match(SOURCE, /return Boolean\(schedule\?\.eligibleForAuto && schedule\.autoConfigured && schedule\.workerStarted && connected\) \? "AUTO" : "MANUAL";/u);
});

test('the confirm checkbox has no state of its own: it derives from the staged review and reviewIsCurrent', () => {
  // One owner of "is this review current": the identity compare of the staged review with the live draft, targets, template and photo.
  assert.match(SOURCE, /const reviewIsCurrent = sendPending !== null &&\s*sendPending\.reviewedDraft === campaignDraft &&\s*sendPending\.reviewedIds === selectedIds &&\s*sendPending\.reviewedTemplateId === selectedTemplateId &&\s*sendPending\.reviewedAttachmentRevision === attachmentRevision/u);
  // What is stored is WHICH review was ticked, never a free boolean.
  assert.match(SOURCE, /const \[ackedPending, setAckedPending\] = useState<SendPending \| null>\(null\);/u);
  assert.match(SOURCE, /const reviewAcknowledged = reviewIsCurrent && sendPending !== null && ackedPending === sendPending;/u);
  assert.doesNotMatch(SOURCE, /useState<boolean>|useState\(false\)\s*;\s*\n\s*\/\/ (?:confirm|ack)/u);
  assert.doesNotMatch(SOURCE, /const \[(?:confirmed|acknowledged|reviewChecked|ackChecked)\b/u, 'no separate boolean for the checkbox');
  // the checkbox can only tick the review that is on screen, and only while it is current
  assert.match(SOURCE, /\{sendPending && reviewIsCurrent \? \(\s*<label className=\{styles\.ackOption\}>\s*<input\s+id="campaign-review-ack"\s+type="checkbox"\s+checked=\{reviewAcknowledged\}/u);
  assert.match(SOURCE, /onChange=\{\(event\) => setAckedPending\(event\.target\.checked \? sendPending : null\)\}/u);
  // a stale review offers neither the checkbox nor the final button, only a fresh review
  assert.match(SOURCE, /sendPending && !reviewIsCurrent \? \(\s*<ProductButton id="campaign-rereview"/u);
  assert.match(SOURCE, /수신자·발송 내용이나 발송 가능 상태가 바뀌었습니다\. 발송 전 확인을 다시 눌러 주세요\./u);
  // a new review request, a failed one and a recipient re-check all drop the earlier tick
  const request = SOURCE.slice(SOURCE.indexOf('function requestCampaignCreate'), SOURCE.indexOf('function requireRecipientReview'));
  assert.match(request, /setSendPending\(null\);\s*setAckedPending\(null\);/u);
  assert.match(SOURCE, /function requireRecipientReview\([^)]*\) \{\s*setSendPending\(null\);\s*setAckedPending\(null\);/u);
});

test('the final button is the one existing executor: same id, receipt, and lost-response recovery', () => {
  const confirm = SOURCE.slice(SOURCE.indexOf('function confirmSend()'), SOURCE.indexOf('// 수신자별 미리보기'));
  assert.match(confirm, /if \(!sendPending \|\| !reviewIsCurrent \|\| !reviewAcknowledged \|\| compositionPending\) return;/u);
  // re-checked at the moment of confirming, each keeping the review on screen with a reason
  assert.match(confirm, /immediateRealSendBlocked\(\{ connected: state\.kind === "ready" && state\.integrations\.connected, simulate: sendPending\.payload\.simulate === true, scheduled: typeof sendPending\.payload\.scheduled === "string" \}\)\) \{\s*setCampaignError\(IMMEDIATE_SEND_NEEDS_CONNECTION\);\s*return;/u);
  assert.match(confirm, /uncertainCreateRef\.current \|\| otherCreateReceipt\) \{\s*setCampaignError\("이전 발송 요청의 서버 처리 결과를 먼저 확인하세요\."\);\s*return;/u);
  assert.match(confirm, /inFlightRef\.current\) \{\s*setCampaignError\("다른 요청을 처리하는 중입니다/u);
  assert.match(confirm, /const pending = sendPending;\s*setSendPending\(null\);\s*setAckedPending\(null\);\s*void executeCampaignCreate\(pending\);/u);
  assert.match(SOURCE, /<ProductButton id="campaign-final" type="button" variant="primary" disabled=\{!reviewAcknowledged \|\| busyAction !== null \|\| compositionPending\} onClick=\{confirmSend\}>/u);
  // exactly one place posts the create command, with the id staged at review time
  assert.equal((SOURCE.match(/postCommand\("message\.create-charset-reviewed"/gu) ?? []).length, 1);
  assert.match(SOURCE, /postCommand\("message\.create-charset-reviewed", pending\.payload, pending\.id\)/u);
  assert.equal((SOURCE.match(/void executeCampaignCreate\(pending\)/gu) ?? []).length, 1, 'only the final button starts a create from the review');
  assert.match(SOURCE, /onClick=\{\(\) => void executeCampaignCreate\(uncertainCreate\)\}/u, 'the recovery button replays the same request');
  // the double-submit gate and the lost-response states are untouched
  assert.match(SOURCE, /if \(!beginAction\("campaign"\)\) return;/u);
  assert.match(SOURCE, /서버 처리 확인/u);
  assert.match(SOURCE, /같은 요청 다시 시도/u);
  assert.match(SOURCE, /확인 전 그만두기/u);
  // while a request is in flight or unconfirmed the review stays on screen read-only (never an empty step)
  assert.match(SOURCE, /const reviewView = sendPending \?\? executingPending \?\? uncertainCreate;/u);
  assert.match(SOURCE, /setExecutingPending\(pending\);/u);
  assert.match(SOURCE, /setExecutingPending\(null\);\s*endAction\(\);/u);
});

test('the review step shows every confirmation sentence, the whole recipient list, and one sticky bottom area', () => {
  // confirmLines carries the risk, fallback, run-mode and MMS cost sentences from campaignCreateSummary; the step renders them all.
  assert.match(SOURCE, /<p className=\{styles\.reviewLines\} id="campaign-review-lines">\{confirmLines\(reviewView\.summary\)\}<\/p>/u);
  const summary = SOURCE.slice(SOURCE.indexOf('function campaignCreateSummary('), SOURCE.indexOf('function retrySummary('));
  for (const part of ['args.riskLine', 'fallbackLine', 'MMS 사진 문자로 발송되며 별도 요금이 발생합니다', '발송 후에는 되돌릴 수 없습니다', '예약됨 · 직접 실행 필요', 'ALIMTALK_FALLBACK_NOTICE', 'ALIMTALK_NO_FALLBACK_NOTICE', '발송 연결이 없어 지금은 직접 실행이 기본이며']) {
    assert.ok(summary.includes(part), `the review summary keeps: ${part}`);
  }
  // every reviewed recipient is listed (the list scrolls, it is never truncated or paged)
  assert.match(SOURCE, /reviewView\.reviewedIds\.map\(\(id\) => \{\s*const person = participantsById\.get\(id\);/u);
  assert.doesNotMatch(SOURCE.slice(SOURCE.indexOf('className={styles.reviewRecipients}'), SOURCE.indexOf('className={styles.reviewRecipients}') + 500), /slice\(|\.length > \d+/u);
  assert.match(CSS, /\.reviewRecipients \{[^}]*max-height: min\(40dvh, 320px\); overflow: auto;/u);
  // the modal review footer carries the shared sentence id; the compose
  // bottom bar keeps the checkbox and the final button together
  assert.match(SOURCE, /aria-describedby="campaign-review-lines"/u);
  assert.match(SOURCE, /<div className=\{styles\.stepFooter\} data-compose="true">/u);
  assert.match(CSS, /\.stepFooter \{ position: sticky; bottom: 0;/u);
  // the review reads the snapshot that was staged, not the live draft
  assert.match(SOURCE, /text\(reviewView\.payload\.title\)/u);
  assert.match(SOURCE, /reviewedDraft: campaignDraft,/u, 'the staged review snapshots the draft it reviewed');
  assert.match(SOURCE, /reviewedTemplateId: selectedTemplateId,/u);
  assert.match(SOURCE, /renderPreview\(campaignDraft, selectedTemplateId, selectedPeople\)/u, 'compose keeps the shared live preview');
});

test('compose shows every section together: reads work while writes are locked', () => {
  // W14: three sections render together on the compose screen — no step
  // gating, no back/next. The whole form (recipients + content + schedule)
  // sits in one write-locked fieldset; the bottom review bar carries the
  // reason while locked.
  assert.match(SOURCE, /<fieldset className=\{styles\.composeLock\} disabled=\{messagesLocked \|\| compositionPending\}>/u);
  assert.match(SOURCE, /id="campaign-submit"/u);
  assert.match(SOURCE, /title=\{messagesLocked \? messagesLockReason : selectedCount === 0 \? "수신자를 먼저 고르세요\." : immediateRealBlocked \? IMMEDIATE_SEND_NEEDS_CONNECTION : undefined\}/u);
  // A required recipient reload lands on the refresh button instead of doing nothing.
  assert.match(SOURCE, /document\.getElementById\("recipient-review-refresh"\)\?\.focus/u);
  // A success clears the draft and the confirm slot for the next compose.
  assert.match(SOURCE, /setCampaignDraft\(EMPTY_CAMPAIGN\)/u);
  assert.match(SOURCE, /setAckedPending\(null\)/u);
  assert.doesNotMatch(SOURCE, /composeStep|data-compose-step|campaign-step-(?:next|back)/u, '2026-12-22 owner: every section is on one page again, nothing is hidden behind a step');
});

test('the per-recipient preview substitutes only what is on screen and never carries a ticket token', () => {
  const { previewMessageExample } = (() => {
    const start = SOURCE.indexOf('function previewMessageExample(');
    const code = `${SOURCE.slice(start, SOURCE.indexOf('\n}\n', start) + 3)}\nmodule.exports = { previewMessageExample };`;
    const mod = { exports: {} };
    new Function('module', 'exports', stripTypeScriptTypes(code))(mod, mod.exports);
    return mod.exports;
  })();
  const out = previewMessageExample('{{이름}}님 {{티켓링크}} {{럭키번호}}', '행사', '2030-01-01');
  assert.match(out, /\[개별 티켓 링크\]/u);
  assert.match(out, /\[배정된 번호\]/u);
  // the recipient record has no field that could hold a ticket token, so nothing token-shaped can reach the DOM
  const participantType = SOURCE.match(/type Participant = \{[^}]*\};/u)[0];
  assert.doesNotMatch(participantType, /token|bearer|ticketUrl|ticketLink|url/iu);
  const parser = SOURCE.slice(SOURCE.indexOf('function parseParticipant('), SOURCE.indexOf('function parseDelivery('));
  assert.doesNotMatch(parser, /token|bearer/iu, 'the parser never reads a ticket token');
  assert.match(SOURCE, /function previewMessageParts\(body: string, eventName: string, eventDate: string, personName = "홍길동", extra: Record<string, string> = \{\}\)/u);
  assert.match(SOURCE, /티켓링크: "\[개별 티켓 링크\]"/u);
});

test('work tabs: 안내 문자 관리 holds two underline tabs in the header, the send list holds the one list with buckets', () => {
  // W16/W17 -> v1.2 (2026-12-17): the three tabs (발송 관리 · 자동 안내 · 템플릿) became menu rows: 문자(알림톡) 발송 (the one list with
  // buckets), 문자 발송 대기 목록 (the same list on 발송 예정) and 안내 문자 관리, whose two tabs are 템플릿 | 자동 안내 in the shared
  // definition. The removed 예약 발송 tab leaves a quiet redirect: a stale #scheduled-heading hash lands on the list with the
  // 발송 예정 capsule pressed.
  assert.match(WORK_TABS, /MESSAGE_TEMPLATE_WORK_TABS: WorkTabsSpec = \{[^}]*tabs: \[\s*\{ id: "templates-heading", label: "템플릿", attentionLabel: "템플릿 · 확인 필요" \},\s*\{ id: "auto-notify-heading", label: "자동 안내" \},\s*\],/u, 'two tabs in order, in the shared definition');
  assert.match(SOURCE, /label: templateAttention && tab\.attentionLabel \? tab\.attentionLabel : tab\.label/u, 'the templates tab asks for attention in place');
  assert.match(SOURCE, /<ConsoleWorkTabs ariaLabel=\{MESSAGE_TEMPLATE_WORK_TABS\.ariaLabel\}>/u);
  assert.match(SOURCE, /stale `#scheduled-heading`/u, 'the old reservation address is documented');
  assert.match(SOURCE, /setAttentionOnly\(false\);/u, 'the old hash lands on the plain list');
  // the count capsules are 전체 · 확인 필요 · 발송 예정: buckets partition, attention overlaps
  assert.match(SOURCE, /key: "attention", label: "확인 필요", count: bucketCounts\.attention, tone: "wait"/u);
  // cancel / copy and the 보류 reasons are the same code as before: the shared drawer confirms
  for (const part of ['"발송 실행"', '"예약 취소"', '내용·대상 불러오기']) assert.ok(SOURCE.includes(part), `${part} stays`);
  // the shared tab component reports every activation (not only clicks) so a hash or a task move picks the right panel
  const nav = fs.readFileSync(path.join(DIR, '../../../console-ui/ConsoleSectionNav.tsx'), 'utf8');
  assert.match(nav, /onActivate\?: \(id: string\) => void;/u);
  assert.match(nav, /setSelected\(id\);\s*activeRef\.current\?\.\(id\);/u);
  // header: refresh -> primary 「메시지 작성」 link to the compose route, keeping closeReturn
  assert.match(SOURCE, /id="message-compose-open"/u);
  assert.match(SOURCE, /messages\/compose/u, 'the entry is a route link, not an inline open');
});

test('보안 M1: nothing is scheduled to run by itself without a known connection', () => {
  const choose = SOURCE.slice(SOURCE.indexOf('function chooseScheduleMode('), SOURCE.indexOf('// 보내는 방법 cards.'));
  assert.match(choose, /if \(mode === "AUTO" && \(state\.kind !== "ready" \|\| state\.integrations\.connected !== true\)\) return;/u);
  assert.match(SOURCE, /campaignDraft\.scheduleMode !== "AUTO" && !\(state\.kind === "ready" && state\.integrations\.connected\) \? \(\s*<small className=\{styles\.stepReason\} id="campaign-auto-blocked-reason">발송 연결이 없어 자동 발송은 쓸 수 없습니다\./u, "the auto-blocked reason shows only when the connection is known-absent");
  const request = SOURCE.slice(SOURCE.indexOf('function requestCampaignCreate'), SOURCE.indexOf('function requireRecipientReview'));
  assert.match(request, /scheduledCampaign && !campaignDraft\.simulate && campaignDraft\.scheduleMode === "AUTO" && state\.kind === "ready" && state\.integrations\.connected !== true\) \{\s*setCampaignFieldError\(\{ field: "scheduled", message: "발송 연결이 없어 자동 실행 예약을 등록할 수 없습니다\. 직접 실행으로 등록하세요\." \}\);\s*return false;/u);
  assert.ok(request.indexOf('자동 실행 예약을 등록할 수 없습니다') < request.indexOf('takeCommandId(campaignCreateRef'));
  assert.match(SOURCE, /\$\{args\.connected \|\| args\.scheduleMode === "AUTO" \? "" : " 발송 연결이 없어 지금은 직접 실행이 기본이며/u);
});

test('보안 L1 · M4: the provider state and the schedule card are part of what was reviewed', () => {
  assert.match(SOURCE, /reviewedConnected: state\.kind === "ready" && state\.integrations\.connected === true,\s*reviewedScheduleChoice: effectiveScheduleChoice,\s*reviewedEventOffset: eventOffset,/u);
  assert.match(SOURCE, /sendPending\.reviewedConnected === \(state\.integrations\.connected === true\) &&\s*sendPending\.reviewedScheduleChoice === effectiveScheduleChoice &&\s*sendPending\.reviewedEventOffset === eventOffset &&/u);
  assert.ok(SOURCE.indexOf('const effectiveScheduleChoice') < SOURCE.indexOf('const reviewIsCurrent'));
  assert.match(SOURCE, /예약 기준: \$\{eventOffsetLabel\(eventOffset\)\} · 행사 날짜가 바뀌면 함께 이동/u);
  assert.match(SOURCE, /예약 기준: 지정한 날짜·시각\(행사 날짜가 바뀌어도 그대로\)/u);
});

test('M1: a required recipient reload lands on the refresh button instead of doing nothing', () => {
  const request = SOURCE.slice(SOURCE.indexOf('function requestCampaignCreate'), SOURCE.indexOf('function requireRecipientReview'));
  assert.match(request, /if \(recipientReviewRequired\) \{/u);
  assert.match(SOURCE, /document\.getElementById\("recipient-review-refresh"\)\?\.focus/u, 'the reload control gets focus');
  assert.match(SOURCE, /검토 후 수신자 정보가 바뀌었습니다/u, 'the operator learns why review is required');
});

test('M2 and LOW: overdue reservations surface on the one list, and a send returns there', () => {
  // The one 발송 관리 list carries the overdue/manual rules in the schedule
  // zone; a proven send lands back on the list via ?created= (history
  // highlight), never on a removed 예약 발송 view.
  assert.match(SOURCE, /직접 실행 필요/u, 'manual reservations stay explicit');
  assert.match(SOURCE, /\?created=/u, 'a proven send returns to the list with its row marked');
  assert.match(SOURCE, /requestConsoleTask\("history-heading"\)/u);
});

test('LOWs: refresh stays locked during a template recovery, compose submit explains itself, the review lists ticket-invalid recipients', () => {
  assert.match(SOURCE, /label="상태 새로고침" disabled=\{busyAction !== null \|\| refreshingOtherTemplate\}/u);
  assert.match(SOURCE, /수신자를 먼저 고르세요\./u, 'empty selection stays explained on the submit');
  assert.match(SOURCE, /발송 전 확인을 다시 눌러 주세요/u, 'a stale review stays explained');
  assert.match(SOURCE, /\{showSelectedOnly \|\| charsetCandidatesOnly \? <span className=\{styles\.help\}>/u);
  assert.match(SOURCE, /\{reviewTicketInvalid > 0 \? <p className=\{styles\.help\} role="note">/u);
});

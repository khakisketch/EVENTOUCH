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
const CSS = require('./helpers/message-sources.cjs').readMessageStyles();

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
  assert.match(SOURCE, /disabled=\{selectedCount === 0 \|\| busyAction !== null \|\| uploadingImage \|\| messagesLocked \|\| otherCreateReceipt \|\| uncertainMmsUpload \|\| compositionPending\}/u);
  const request = SOURCE.slice(SOURCE.indexOf('function requestCampaignCreate'), SOURCE.indexOf('function requireRecipientReview'));
  assert.match(request, /immediateRealSendBlocked\(\{ connected: state\.integrations\.connected, simulate: draft\.simulate, scheduled: scheduledCampaign \}\)\) \{\s*setCampaignError\(IMMEDIATE_SEND_NEEDS_CONNECTION\);\s*return false;\s*\}/u);
  // the guard sits before the payload is built, so a blocked request never stages a command id
  assert.ok(request.indexOf('immediateRealSendBlocked(') < request.indexOf('const payload: Record<string, unknown>'), 'the rule runs before a command is staged');
  assert.ok(request.indexOf('immediateRealSendBlocked(') < request.indexOf('takeCommandId(campaignCreateRef'), 'and before an id is taken');
  assert.match(SOURCE, /그 전에 발송 연결을 해 두세요/u, 'the reservation review states the manual default');
  assert.match(SOURCE, /connected: state\.kind === "ready" && state\.integrations\.connected === true,/u, 'the summary is told whether the connection is known');
  // The mock default is unchanged: an unconnected draft starts as a mock record.
  assert.match(SOURCE, /const simulateByDefault = scopedIntegrations\.connected !== true;/u);
  // a reservation made without a connection defaults to MANUAL (the server re-checks at run time)
  assert.match(SOURCE, /return Boolean\(schedule\?\.eligibleForAuto && schedule\.autoConfigured && schedule\.workerStarted && connected\) \? "AUTO" : "MANUAL";/u);
});

test('the final button is the one existing executor: same id, receipt, and lost-response recovery', () => {
  const confirm = SOURCE.slice(SOURCE.indexOf('function confirmSend()'), SOURCE.indexOf('// 수신자별 미리보기'));
  assert.match(confirm, /if \(!sendPending \|\| !reviewIsCurrent \|\| compositionPending\) return;/u);
  // re-checked at the moment of confirming, each keeping the review on screen with a reason
  assert.match(confirm, /immediateRealSendBlocked\(\{ connected: state\.kind === "ready" && state\.integrations\.connected, simulate: sendPending\.payload\.simulate === true, scheduled: typeof sendPending\.payload\.scheduled === "string" \}\)\) \{\s*setCampaignError\(IMMEDIATE_SEND_NEEDS_CONNECTION\);\s*return;/u);
  assert.match(confirm, /uncertainCreateRef\.current \|\| otherCreateReceipt\) \{\s*setCampaignError\("이전 발송 요청의 서버 처리 결과를 먼저 확인하세요\."\);\s*return;/u);
  assert.match(confirm, /inFlightRef\.current\) \{\s*setCampaignError\("다른 요청을 처리하는 중입니다/u);
  assert.match(confirm, /const pending = sendPending;\s*setSendPending\(null\);\s*void executeCampaignCreate\(pending\);/u);
  assert.match(SOURCE, /<ProductButton id="campaign-final" type="button" variant="primary" size="lg" disabled=\{!reviewIsCurrent \|\| busyAction !== null \|\| compositionPending\} onClick=\{confirmSend\}>/u);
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

test('the review step shows every confirmation sentence', () => {
  // confirmLines carries the risk, fallback, run-mode and MMS cost sentences from campaignCreateSummary; the step renders them all.
  assert.match(SOURCE, /<p className=\{look\.reviewLines\} id="campaign-review-lines">\{confirmLines\(reviewView\.summary\)\}<\/p>/u);
  const summary = SOURCE.slice(SOURCE.indexOf('function campaignCreateSummary('), SOURCE.indexOf('function retrySummary('));
  for (const part of ['args.riskLine', '사진 문자는 별도 요금이 듭니다', '보낸 뒤에는 취소할 수 없습니다', '「지금 보내기」를 눌러야 나갑니다', 'ALIMTALK_FALLBACK_NOTICE', 'ALIMTALK_NO_FALLBACK_NOTICE', '그 전에 발송 연결을 해 두세요']) {
    assert.ok(summary.includes(part), `the review summary keeps: ${part}`);
  }
  // the modal review footer carries the shared sentence id; the compose
  // bottom bar keeps the checkbox and the final button together
  assert.match(SOURCE, /aria-describedby="campaign-review-lines"/u);
  assert.match(SOURCE, /<div className=\{look\.stepFooter\}/u);
  assert.match(CSS, /\.stepFooter \{ position: sticky; bottom: 0;/u);
  // the review reads the snapshot that was staged, not the live draft
  assert.match(SOURCE, /text\(reviewView\.payload\.title\)/u);
  assert.match(SOURCE, /reviewedDraft: draft,/u, 'the staged review snapshots the draft it reviewed');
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
  // A required recipient reload lands on the refresh button instead of doing nothing.
  assert.match(SOURCE, /document\.getElementById\("recipient-review-refresh"\)\?\.focus/u);
  // A success clears the draft and the confirm slot for the next compose.
  assert.match(SOURCE, /setCampaignDraft\(EMPTY_CAMPAIGN\)/u);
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

test('보안 M1: nothing is scheduled to run by itself without a known connection', () => {
  const choose = SOURCE.slice(SOURCE.indexOf('function chooseScheduleMode('), SOURCE.indexOf('// 보내는 방법 cards.'));
  assert.match(choose, /if \(mode === "AUTO" && \(state\.kind !== "ready" \|\| state\.integrations\.connected !== true\)\) return;/u);
  assert.match(SOURCE, /campaignDraft\.scheduleMode !== "AUTO" && !\(state\.kind === "ready" && state\.integrations\.connected\) \? \(\s*<small className=\{styles\.stepReason\} id="campaign-auto-blocked-reason">발송 연결이 없어 자동 발송은 쓸 수 없습니다\./u, "the auto-blocked reason shows only when the connection is known-absent");
  const request = SOURCE.slice(SOURCE.indexOf('function requestCampaignCreate'), SOURCE.indexOf('function requireRecipientReview'));
  assert.match(request, /scheduledCampaign && !draft\.simulate && draft\.scheduleMode === "AUTO" && state\.kind === "ready" && state\.integrations\.connected !== true\) \{\s*setCampaignFieldError\(\{ field: "scheduled", message: "발송 연결이 없어 자동으로 보내는 예약은 할 수 없습니다\. 직접 보내기로 바꿔 주세요\." \}\);\s*return false;/u);
  assert.ok(request.indexOf('자동 실행 예약을 등록할 수 없습니다') < request.indexOf('takeCommandId(campaignCreateRef'));
});

test('보안 L1 · M4: the provider state and the schedule card are part of what was reviewed', () => {
  assert.match(SOURCE, /reviewedConnected: state\.kind === "ready" && state\.integrations\.connected === true,\s*reviewedScheduleChoice: effectiveScheduleChoice,\s*reviewedEventOffset: eventOffset,/u);
  assert.match(SOURCE, /sendPending\.reviewedConnected === \(state\.integrations\.connected === true\) &&\s*sendPending\.reviewedScheduleChoice === effectiveScheduleChoice &&\s*sendPending\.reviewedEventOffset === eventOffset &&/u);
  assert.ok(SOURCE.indexOf('const effectiveScheduleChoice') < SOURCE.indexOf('const reviewIsCurrent'));
});

test('M1: a required recipient reload lands on the refresh button instead of doing nothing', () => {
  const request = SOURCE.slice(SOURCE.indexOf('function requestCampaignCreate'), SOURCE.indexOf('function requireRecipientReview'));
  assert.match(request, /if \(recipientReviewRequired\) \{/u);
  assert.match(SOURCE, /document\.getElementById\("recipient-review-refresh"\)\?\.focus/u, 'the reload control gets focus');
  assert.match(SOURCE, /그 사이 참가자 정보가 바뀌었습니다/u, 'the operator learns why review is required');
});

test('M2 and LOW: overdue reservations surface on the one list, and a send returns there', () => {
  // The one 발송 관리 list carries the overdue/manual rules in the schedule
  // zone; a proven send lands back on the list via ?created= (history
  // highlight), never on a removed 예약 발송 view.
  assert.match(SOURCE, /직접 실행 필요/u, 'manual reservations stay explicit');
  assert.match(SOURCE, /\?created=/u, 'a proven send returns to the list with its row marked');
});

test('LOWs: refresh stays locked during a template recovery, compose submit explains itself, the review lists ticket-invalid recipients', () => {
  assert.match(SOURCE, /label="상태 새로고침" disabled=\{busyAction !== null \|\| refreshingOtherTemplate\}/u);
  assert.match(SOURCE, /받는 사람을 먼저 고르세요\./u, 'empty selection stays explained on the submit');
  assert.match(SOURCE, /「다시 확인하기」를 눌러 주세요/u, 'a stale review stays explained');
  assert.match(SOURCE, /\{reviewTicketInvalid > 0 \? <p className=\{styles\.help\} role="note">/u);
});

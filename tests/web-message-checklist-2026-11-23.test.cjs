'use strict';
// Reopened 2026-11-24 (owner: 시안 A): the checklist below became one sentence with panels (see the
// last two tests); the pure-function and handler tests still describe the same behaviour.
// Reopened 2026-11-23 (owner decision): the message composer is a one-screen
// checklist. Audience presets come first, purpose templates load starting
// text, 보낼 때 offers 지금 / 행사 기준 / 날짜·시각, and an empty record title
// is filled automatically. Nothing here may send: the existing review and
// confirmation remain the only path to message.create.
const test = require('node:test');
const { readMessageWorkspaceSource } = require('./helpers/message-sources.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { stripTypeScriptTypes } = require('node:module');

const ROOT = path.join(__dirname, '..');
const SOURCE = readMessageWorkspaceSource();

function extract(name) {
  const start = SOURCE.indexOf(`export function ${name}(`);
  assert.ok(start !== -1, `expected ${name}`);
  const end = SOURCE.indexOf('\n}\n', start);
  return SOURCE.slice(start, end + 3).replace(/^export /u, '');
}
function load() {
  const code = `${extract('eventRelativeSchedule')}\n${extract('autoCampaignTitle')}\nmodule.exports = { eventRelativeSchedule, autoCampaignTitle };`;
  const js = stripTypeScriptTypes(code);
  const mod = { exports: {} };
  new Function('module', 'exports', js)(mod, mod.exports);
  return mod.exports;
}

test('event-relative schedule computes one Korea-time value from the event date', () => {
  const { eventRelativeSchedule } = load();
  assert.equal(eventRelativeSchedule('2026-12-12', { days: 1, time: '18:00' }), '2026-12-11T18:00');
  assert.equal(eventRelativeSchedule('2026-12-12', { days: 0, time: '09:30' }), '2026-12-12T09:30');
  assert.equal(eventRelativeSchedule('2026-12-31', { days: -1, time: '10:00' }), '2027-01-01T10:00', 'next day crosses the year');
  assert.equal(eventRelativeSchedule('2026-03-01', { days: 3, time: '18:00' }), '2026-02-26T18:00', 'month boundary');
  assert.equal(eventRelativeSchedule('', { days: 1, time: '18:00' }), '', 'no event date, no reservation');
  assert.equal(eventRelativeSchedule('2026-12-12', { days: 1, time: '25:00' }), '', 'invalid time is refused');
});

test('an empty record title becomes purpose · M/D, never asked for', () => {
  const { autoCampaignTitle } = load();
  assert.equal(autoCampaignTitle('전날 리마인드', '2026-12-11T18:00', '2026-11-23'), '전날 리마인드 · 12/11');
  assert.equal(autoCampaignTitle('', '', '2026-11-23'), '안내 메시지 · 11/23');
  const submit = SOURCE.slice(SOURCE.indexOf('function requestCampaignCreate'), SOURCE.indexOf('const fingerprint = fingerprintFor("message.create-charset-reviewed"'));
  assert.match(submit, /const campaignTitle = campaignDraft\.title\.trim\(\) \? campaignDraft\.title : autoCampaignTitle\(/u);
  assert.match(submit, /title: campaignTitle,/u);
  assert.doesNotMatch(submit, /발송 제목을 입력하세요/u);
});

test('audience presets select whole groups and count only known non-entry', () => {
  assert.match(SOURCE, /notEntered: item\.inside === false && item\.everIn !== true && item\.attendanceReview !== true/u);
  const ids = SOURCE.slice(SOURCE.indexOf('function audienceIds('), SOURCE.indexOf('function selectAudience('));
  assert.match(ids, /recipientEligible\(person\)/u, 'cancelled people are never in a preset');
  assert.match(ids, /preset === "pending" \? person\.status === "PENDING"/u);
  const select = SOURCE.slice(SOURCE.indexOf('function selectAudience('), SOURCE.indexOf('function applyPurpose('));
  assert.match(select, /setSelectedIds\(ids\)/u);
  assert.doesNotMatch(select, /postCommand|executeCampaignCreate|requestCampaignCreate/u);
  assert.match(SOURCE, /disabled=\{preset\.count === 0 \|\| messagesLocked\}/u, 'empty or locked presets cannot be chosen');
});

test('purpose templates replace text only after confirmation and never send', () => {
  const request = SOURCE.slice(SOURCE.indexOf('function requestPurpose('), SOURCE.indexOf('function chooseSchedule('));
  assert.match(request, /campaignDraft\.body\.trim\(\) && campaignDraft\.body !== purpose\.body\) \{ setPendingPurpose\(purpose\)/u);
  const apply = SOURCE.slice(SOURCE.indexOf('function applyPurpose('), SOURCE.indexOf('function requestPurpose('));
  assert.match(apply, /if \(!selectedIds\.length && purpose\.audience\)/u, 'an existing selection is kept');
  assert.match(apply, /if \(!campaignDraft\.scheduled && purpose\.schedule/u, 'an existing reservation is kept');
  assert.match(apply, /Date\.parse\(instant\) > messageNow\(\)/u, 'a past suggested time is not applied');
  assert.match(apply, /setSelectedTemplateId\(""\)/u, 'no server template is bound');
  assert.doesNotMatch(apply + request, /postCommand|executeCampaignCreate|requestCampaignCreate/u);
  const tokens = [...SOURCE.slice(SOURCE.indexOf('const PURPOSE_TEMPLATES'), SOURCE.indexOf('const EVENT_OFFSET_CHOICES')).matchAll(/\{\{([^{}]+)\}\}/gu)].map(match => match[1]);
  assert.ok(tokens.length > 0);
  for (const token of tokens) assert.ok(['이름', '행사명', '행사일', '티켓링크', '럭키번호'].includes(token), `${token} is a supported personalization`);
});

// Reopened 2026-11-24 (owner: "그렇게 다 해줘"): 행사 기준 예약은 규칙(scheduleAnchor)을 함께 보내
// 서버가 행사 날짜 변경을 따라가므로, 예전의 "옮겨지지 않습니다" 문구는 반대 계약으로 바뀐다.
test('보낼 때 sends the event-relative rule and states that it follows later date changes', () => {
  assert.doesNotMatch(SOURCE, /자동으로 옮겨지지 않습니다/u);
  assert.match(SOURCE, /행사 날짜가 바뀌면 이 예약도 같은 기준으로 함께 옮겨집니다\. 옮긴 시각이 이미 지났다면 발송하지 않고 예약을 취소합니다\./u);
  assert.match(SOURCE, /effectiveScheduleChoice === "EVENT"\) payload\.scheduleAnchor = \{ kind: "EVENT_DATE", days: eventOffset\.days, time: eventOffset\.time \}/u);
  const choose = SOURCE.slice(SOURCE.indexOf('function chooseSchedule('), SOURCE.indexOf('function changeEventOffset('));
  assert.match(choose, /choice === "NOW"\) \{ scheduleModeTouchedRef\.current = false; setCampaignDraft\(current => \(\{ \.\.\.current, scheduled: "", scheduleMode: "MANUAL" \}\)\); \}/u);
  assert.match(SOURCE, /id="campaign-scheduled"/u, 'the exact date input and its validation stay');
  assert.match(SOURCE, /예약 시각은 현재 이후로 설정하세요\./u);
});

// W14 (2026-12-02, supersedes V3): composing is its own page with three sections (대상 · 내용 · 시간) and a review modal.
// Every field of a section is still there, in the function that renders that section.
test('compose page: three sections in order, each holding its fields, then the review', () => {
  assert.doesNotMatch(SOURCE, /campaign-sentence|campaign-who-pill|campaign-how-pill|campaign-when-pill|jumpToSection|sentenceRef|aria-haspopup="dialog"/u, 'no sentence, pills or dialog remain');
  assert.doesNotMatch(SOURCE, /styles\.stepBar|campaignDraftStep|data-step="/u, 'the in-page steps are gone');
  const cut = (from, to) => {
    const start = SOURCE.indexOf(from);
    const stop = to ? SOURCE.indexOf(to, start + from.length) : SOURCE.length;
    assert.ok(start !== -1 && stop > start, `${from} comes before ${to}`);
    return SOURCE.slice(start, stop);
  };
  const page = cut('function renderComposeSections()', 'function renderComposeRecipientFields()');
  const order = ['id="campaign-method-title"', 'id="campaign-recipients-title"', 'id="campaign-content-title"', 'id="campaign-delivery-title"', 'id="campaign-submit"'].map((id) => page.indexOf(id));
  assert.ok(order.every((at, i) => at !== -1 && (i === 0 || order[i - 1] < at)), 'sections follow method, recipients, content, delivery, then submit');
  const who = page + cut('function renderComposeRecipientFields()', 'function renderComposeMethodFields()');
  for (const id of ['recipient-preset-', 'recipient-summary', 'recipient-status-filter', 'recipient-group-filter', 'recipient-search', 'recipient-selected-only', 'recipient-clear-all']) assert.ok(who.includes(id), `recipient section holds ${id}`);
  const content = cut('function renderComposeMethodFields()', 'function renderComposeScheduleFields()');
  for (const id of ['campaign-channel', 'campaign-sms-fallback', 'campaign-image', 'campaign-content', 'campaign-body', 'campaign-template-cards']) assert.ok(content.includes(id), `content section holds ${id}`);
  const when = cut('function renderComposeScheduleFields()', 'function renderPreview(');
  for (const id of ['campaign-schedule-choice', 'campaign-event-offset', 'campaign-event-time', 'campaign-scheduled', 'campaign-schedule-mode', 'campaign-title']) assert.ok(when.includes(id) || content.includes(id), `delivery section holds ${id}`);
  assert.match(SOURCE, /effectiveScheduleChoice === "DATE" \? <div className=\{styles\.dateField\}>[\s\S]*?id="campaign-scheduled"/u, 'the exact date input appears only when 날짜·시각 지정 is chosen');
  assert.match(content, /id="campaign-template-cards"/u, 'alimtalk shows the approved templates as cards');
  // The review reads the staged request, the full recipient list, and ends in the confirm checkbox + the final button.
  for (const id of ['campaign-review-lines', 'campaign-review-ack', 'campaign-final', 'aria-label="수신자 목록"']) assert.ok(page.includes(id), `review holds ${id}`);
  assert.match(page, /confirmLines\(reviewView\.summary\)/u, 'every confirmLines sentence is shown in the review');
});

test('the preview stays beside the writing, steps through the recipients and never shows a real ticket token', () => {
  const start = SOURCE.indexOf('<aside className={styles.previewPane}');
  const preview = SOURCE.slice(start, SOURCE.indexOf('</aside>', start));
  assert.match(preview, /id="message-preview-heading"/u);
  assert.match(preview, /id="message-draft-preview"/u);
  assert.match(preview, /id="message-preview-prev"[^>]*aria-label="이전 수신자"/u, 'one recipient back');
  assert.match(preview, /id="message-preview-next"[^>]*aria-label="다음 수신자"/u, 'one recipient forward');
  assert.match(preview, /\{at \+ 1\}\/\{people\.length\}/u, 'the position reads i/N');
  // Only values already on screen are substituted: the recipient's name. The ticket link and number stay placeholders.
  assert.match(preview, /previewMessageParts\(draft\.body, state\.eventName, state\.eventDate, person\?\.name, draft\.variables\)/u);
  assert.match(SOURCE, /티켓링크: "\[개별 티켓 링크\]"/u);
  assert.match(SOURCE, /type Participant = \{[^}]*\};/u);
  assert.doesNotMatch(SOURCE.match(/type Participant = \{[^}]*\};/u)[0], /token|bearer|ticketUrl|ticketLink/iu, 'the recipient record never carries a ticket token, so none can reach the DOM');
  // Paging only changes which person is shown; it never sends and never touches the draft.
  assert.match(preview, /onClick=\{\(\) => setPreviewIndex\(at - 1\)\}/u);
  assert.doesNotMatch(preview, /postCommand|executeCampaignCreate|setCampaignDraft|setSelectedIds/u);
  const CSS = fs.readFileSync(path.join(ROOT, 'apps/web/app/console/events/[id]/messages/MessagingWorkspace.module.css'), 'utf8');
  assert.match(CSS, /\.stepLayout:not\(\[data-step="recipients"\]\) > \.stepAside \{ position: sticky;/u, 'the preview stays in view beside the writing on wide screens');
  assert.match(CSS, /@media \(max-width: 1024px\) \{[\s\S]*?\.stepLayout \{ grid-template-columns: minmax\(0, 1fr\); \}/u, 'on small screens the preview follows the fields in one column');
});

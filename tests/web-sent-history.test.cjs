'use strict';

// 보낸 내역(시안 8)의 규칙을 실제 모듈로 돌려 본다: 나누기와 좁히기, 줄에 보일 말과 버튼 하나, 「자세히」 창의 한 문장·까닭·사람별 결과.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadWebModule, readWeb, EVENT } = require('./helpers/web-module.cjs');

const messages = loadWebModule(`${EVENT}/messages/shared/message-model.ts`);
const sent = loadWebModule(`${EVENT}/messages/shared/sent-model.ts`);
const words = loadWebModule(`${EVENT}/messages/shared/slot-words.ts`);

const NOW = Date.parse('2026-12-29T03:00:00.000Z'); // 한국 시각 12월 29일 낮 12시
const event = { name: '데브콘', date: '2026-12-29' };
const people = ['강수아', '임도윤', '황다은'];
/** 서버가 준 기록 하나를 화면이 읽는 그대로 읽는다. */
const record = (id, status, more = {}) => messages.parseCampaign({
  id, title: id, channel: 'SMS', body: '{{이름}}님, 안내입니다.', status, at: '2026-12-28T00:00:00.000Z', scheduled: '', simulate: false, smsFallback: true, attempts: 1, recipientRoutingReviewVersion: 1,
  recipientIds: people.map((_, index) => `p${index}`), providerKind: 'solapi',
  deliveries: people.map((name, index) => ({ participantId: `p${index}`, name, status, at: '2026-12-28T00:01:00.000Z' })), ...more,
});
const input = (more = {}) => ({ nowMs: NOW, blocked: undefined, busy: false, messagesLocked: false, otherHistoryReceipt: false, retryAmbiguous: false, syncAmbiguous: false, cancelAmbiguous: false, ...more });
const row = (campaign, more) => sent.sentRow(campaign, input(more), event);
const story = (campaign, more = {}) => sent.sentStory(campaign, { nowMs: NOW, blocked: undefined, autoReady: true, ...more });
const notes = (campaign, more = {}) => sent.sentNotes(campaign, { nowMs: NOW, blocked: undefined, reloadable: true, ...more });
const view = (more = {}) => ({ pick: 'all', channel: 'ALL', query: '', limit: 10, ...more });

const LATER = record('later', 'SCHEDULED', { scheduled: '2026-12-30T01:13:00.000Z' });
const SOON = record('soon', 'SCHEDULED', { scheduled: '2026-12-29T09:00:00.000Z' });
const DUE = record('due', 'SCHEDULED', { scheduled: '2026-12-29T02:00:00.000Z' });
const AUTO = record('auto', 'SCHEDULED', { channel: 'ALIMTALK', scheduled: '2026-12-30T01:00:00.000Z', scheduleMode: 'AUTO', autoScheduleIntent: 'confirmed-v1' });
const DONE = record('done', 'SENT', { dispatchedAt: '2026-12-28T05:00:00.000Z' });
const HALF = record('half', 'PARTIAL', { deliveries: [{ participantId: 'p0', name: '강수아', status: 'SENT' }, { participantId: 'p1', name: '임도윤', status: 'FAILED', error: '없는 번호' }, { participantId: 'p2', name: '황다은', status: 'SENDING' }] });

test('알림톡과 문자를 나누고, 보이는 시각이 늦은 것부터 놓는다', () => {
  const list = sent.sentListing([DONE, AUTO, SOON, LATER, HALF], view(), NOW, new Map());
  assert.equal(list.family, 'TEXT', '처음에는 맨 위 기록이 있는 쪽을 연다');
  assert.deepEqual(list.families.map((one) => [one.value, one.count]), [['ALIMTALK', 1], ['TEXT', 4]]);
  assert.deepEqual(list.shown.map((one) => one.id), ['later', 'soon', 'done', 'half']);
  assert.deepEqual(list.counts, { all: 4, scheduled: 2, sent: 1, failed: 1, attention: 1 });
  assert.deepEqual(sent.sentListing([DONE, AUTO], view({ channel: 'ALIMTALK' }), NOW, new Map()).shown.map((one) => one.id), ['auto']);
  assert.equal(sent.sentListing([], view(), NOW, new Map()).family, 'ALIMTALK');
});

test('상태로 좁히고, 제목으로 찾고, 열 줄씩 더 본다', () => {
  const many = Array.from({ length: 13 }, (_, index) => record(`준비 ${index}`, 'SENT'));
  const first = sent.sentListing([...many, SOON, LATER], view({ channel: 'TEXT' }), NOW, new Map());
  assert.deepEqual([first.found, first.shown.length, first.rest], [15, 10, 5]);
  assert.equal(sent.sentListing([...many, SOON], view({ channel: 'TEXT', limit: 20 }), NOW, new Map()).rest, 0);
  assert.deepEqual(sent.sentListing([...many, LATER, SOON], view({ pick: 'scheduled' }), NOW, new Map()).shown.map((one) => one.id), ['soon', 'later'], '예약만 보면 먼저 나갈 것이 위');
  assert.deepEqual(sent.sentListing(many, view({ channel: 'TEXT', query: ' 준비 12 ' }), NOW, new Map()).shown.map((one) => one.id), ['준비 12']);
  assert.deepEqual(sent.sentListing([DONE, DUE, LATER], view({ pick: 'attention' }), NOW, new Map([['later', {}]])).shown.map((one) => one.id), ['due', 'later'], '서버가 막은 예약도 확인할 것이다');
});

test('줄마다 버튼은 하나, 눌러야 나가는 예약만 「지금 보내기」와 ⋯를 둔다', () => {
  const brief = (campaign, more) => { const { pill, main, menu } = row(campaign, more); return [pill.label, main, menu.join()]; };
  assert.deepEqual(brief(DUE), ['아직 안 보냄', 'send', 'look,cancel']);
  assert.deepEqual(brief(DUE, { messagesLocked: true }), ['아직 안 보냄', 'why', ''], '볼 수만 있는 계정에는 보내기가 없다');
  assert.deepEqual(brief(DUE, { blocked: { reason: 'NO_PUBLIC_ORIGIN', missing: 0 } }), ['확인 필요', 'why', '']);
  assert.deepEqual(brief(SOON), ['예약', 'look', '']);
  assert.deepEqual(brief(AUTO), ['예약', 'look', '']);
  assert.deepEqual(brief(DONE), ['도착 완료', 'look', '']);
  assert.deepEqual(brief(HALF), ['일부 실패', 'why', '']);
  assert.deepEqual(brief(record('x', 'SIMULATED')), ['연습 · 보내지 않음', 'look', '']);
  assert.deepEqual(brief(record('x', 'SENT', { providerKind: '' })), ['도착 확인 안 됨', 'look', ''], '도착을 알 수 없으면 도착이라고 하지 않는다');
  const on = row(record('x', 'SENDING'));
  assert.deepEqual([on.pill.label, on.more, on.main], ['발송 완료', '도착 확인 중', 'look']);
  assert.deepEqual([row(DUE, { retryAmbiguous: true }).unsure, row(DUE, { busy: true }).sendDisabled], [true, true]);
});

test('문구는 사람 말로 보인다: 모두에게 같은 값은 채우고, 사람마다 다른 자리만 표시한다', () => {
  const guide = record('x', 'SENT', { channel: 'ALIMTALK', body: '{{이름}}님, {{행사명}} 안내\n장소 {{장소}} · 준비물 {{준비물}} · {{행사일}}', campaignVariables: { 장소: '코엑스' } });
  assert.equal(row(guide).line, '이름님, 데브콘 안내');
  assert.equal(words.readable(guide.body, sent.filledWords(guide, event)).split('\n')[1], '장소 코엑스 · 준비물 [준비물] · 2026년 12월 29일(화)');
  assert.deepEqual(words.slotParts(guide.body, sent.filledWords(guide, event)).filter((part) => part.slot).map((part) => part.text), ['이름', '[준비물]']);
  assert.doesNotMatch(row(guide).line, /\{\{/);
});

test('시각은 예약이면 보낼 때, 보낸 것은 실제로 나간 때다', () => {
  assert.equal(row(LATER).when, '12월 30일 오전 10:13');
  assert.equal(row(DONE).when, '12월 28일 오후 2:00');
  assert.deepEqual([row(record('x', 'SCHEDULED', { scheduled: '2026-12-30T10:00' })).when, row(record('x', 'SCHEDULED', { scheduled: '2026-12-30T10:00' })).broken], ['시각 확인 필요', true]);
  assert.deepEqual(sent.sentFacts(LATER)[0], { label: '보낼 때', value: messages.formatDate(LATER.scheduled) });
  assert.equal(sent.sentFacts(record('x', 'CANCELLED', { scheduled: '2026-12-30T01:00:00.000Z' }))[0].label, '보내려던 때');
  assert.equal(sent.sentFacts(AUTO)[1].value, '카카오 알림톡 · 안 가면 문자로 대신 보냄');
});

test('지금 어떻게 됐는지 한 문장으로 말한다', () => {
  assert.equal(story(DUE), '예약 시각이 지났습니다. 「지금 보내기」를 눌러야 나갑니다.');
  assert.equal(story(AUTO), '정한 시각에 자동으로 나갑니다.');
  assert.match(story(AUTO, { autoReady: false }), /자동 발송이 꺼져 있습니다/);
  assert.equal(story(DONE), '3명 모두에게 도착했습니다.');
  assert.equal(story(HALF), '3명 중 1명 도착, 1명 실패, 1명 확인 중. 까닭은 아래 이름마다 적혀 있습니다.');
  assert.match(story(record('x', 'SENDING', { submissionUnconfirmed: true })), /다시 보내지 말고 「도착 결과 확인」/);
  // 「도착 결과 확인」 버튼이 없는 기록에서는 없는 버튼을 누르라고 하지 않는다.
  for (const status of ['CANCELLED', 'FAILED']) assert.match(story(record('x', status, { submissionUnconfirmed: true })), /다시 보내지 말고 발송 업체의 발송 내역에서 확인해 주세요\.$/);
  assert.match(story(record('x', 'SENT', { providerKind: '' })), /실제로 도착했는지 알 수 없습니다/);
  assert.equal(story(record('x', 'FAILED', { recipientChangeCount: 1 })), '아무에게도 보내지 않았습니다.');
  const http = record('x', 'SENDING', { genericTransport: true, providerKind: 'http', deliveries: [{ participantId: 'p0', name: '강수아', status: 'ACCEPTED' }, { participantId: 'p1', name: '임도윤', status: 'FAILED' }] });
  assert.equal(story(http), '1명 접수, 1명 미접수. 이 연결에서는 실제로 도착했는지 알 수 없습니다.');
});

test('보낼 수 없는 까닭과 할 일을 덧붙인다', () => {
  const [changed] = notes(DUE, { blocked: { reason: 'RECIPIENT_CHANGED', missing: 0 } });
  assert.match(changed.text, /받는 사람의 이름·상태·그룹·연락처가 바뀌었거나.*예약을 취소하고 받는 사람을 다시 골라/);
  assert.deepEqual(notes(DUE, { blocked: { reason: 'TICKET_UNAVAILABLE', missing: 2 } }).map((note) => [note.text.slice(0, 2), note.link]), [['2명', 'tickets']]);
  assert.deepEqual(notes(DONE), []);
  assert.deepEqual(notes(record('x', 'SCHEDULED', { scheduled: LATER.scheduled, recipientRoutingReviewVersion: 0 })).map((note) => [note.key, note.link]), [['legacy', 'roster']]);
  const letters = record('x', 'FAILED', { smsTextProblemCount: 1 });
  assert.match(notes(letters)[0].text, /「이 내용으로 새로 쓰기」를 눌러 고친 뒤/, '받는 사람은 가져오지 않으므로 가져온다고 하지 않는다');
  assert.match(notes(letters, { reloadable: false })[0].text, /발송 업체에서 먼저 확인/);
});

test('실패한 사람이 먼저 나오고, 서버가 멈춘 것은 실패라고 하지 않는다', () => {
  assert.deepEqual(sent.sentPeople(HALF).map((one) => [one.name, one.pill.label, one.why]), [['임도윤', '실패', '없는 번호'], ['황다은', '도착 확인 중', ''], ['강수아', '도착 완료', '']]);
  assert.deepEqual(sent.sentPeople(SOON).map((one) => one.pill), [null, null, null], '아직 보내지 않은 예약은 이름만');
  assert.equal(sent.sentPeople(record('x', 'FAILED', { recipientChangeCount: 1 }))[0].pill.label, '보내지 않음');
  assert.equal(sent.sentPeople(record('x', 'SENT', { providerKind: '' }))[0].pill.label, '도착 확인 안 됨');
});

test('누른 뒤의 말: 받았다는 답을 도착이라고 하지 않는다', () => {
  assert.deepEqual(sent.sentAnswer(record('x', 'SENDING')), { text: '보냈습니다. 도착했는지는 잠시 뒤에 알 수 있습니다.', ok: true });
  assert.deepEqual([sent.sentAnswer(record('x', 'SENT')).ok, sent.sentAnswer(AUTO).text, sent.sentAnswer(SOON).text], [true, '예약했습니다. 정한 시각에 자동으로 나갑니다.', '예약했습니다. 정한 시각이 지나면 「지금 보내기」를 눌러야 나갑니다.']);
  for (const status of ['PARTIAL', 'FAILED', 'NEEDS_CONNECTION']) assert.equal(sent.sentAnswer(record('x', status)).ok, false, status);
  assert.match(sent.sentAnswer(record('x', 'SENDING', { providerSubmission: { id: 's1', kind: 'HTTP' } })).text, /다시 보내지 말고/);
  assert.match(sent.sentAnswer(record('x', 'FAILED', { recipientChangeCount: 1 })).text, /정보가 바뀌어 보내지 않았습니다/);
  assert.equal(sent.sentAnswer(record('x', 'SCHEDULED', { simulate: true, scheduled: SOON.scheduled })).text, '연습 예약을 남겼습니다. 참가자에게는 가지 않습니다.');
});

test('목록과 창은 같은 규칙을 쓰고, 창을 여닫을 때 앞 메시지의 결과를 지운다', () => {
  const page = readWeb(`${EVENT}/messages/MessagingWorkspace.tsx`);
  assert.match(page, /const showDetail = \(id: string \| null\) => \{ setStagedConfirm\(null\); setCampaignError\(null\); setCampaignNotice\(null\); setDetailCampaignId\(id\); \};/);
  assert.match(page, /<SentHistory [^\n]*event=/);
  assert.equal(page.match(/actionInput\(detailCampaign\)/g).length, 1);
  assert.doesNotMatch(page, /CampaignDetailDrawer|history-tab-|history-chip-/);
  const detail = readWeb(`${EVENT}/messages/list/SentDetail.tsx`);
  assert.match(detail, /onSync\(campaign, true\)/, '창을 열 때 저절로 묻는 것은 조용히 한다');
  assert.doesNotMatch(detail, /불러오기/);
});

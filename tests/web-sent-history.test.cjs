'use strict';

// 보낸 내역(owner 2026-12-30, 시안 1안)의 규칙을 실제 모듈로 돌려 본다: 두 묶음과 차례, 줄에 보일 말, 줄을 눌렀을 때의 한 문장·이유·사람별 결과.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadWebModule, readWeb, EVENT } = require('./helpers/web-module.cjs');
const { readMessageStyles } = require('./helpers/message-sources.cjs');

const messages = loadWebModule(`${EVENT}/messages/shared/message-model.ts`);
const sent = loadWebModule(`${EVENT}/messages/shared/sent-model.ts`);
const words = loadWebModule(`${EVENT}/messages/shared/slot-words.ts`);
const { campaignActions } = loadWebModule(`${EVENT}/messages/shared/campaign-actions.ts`);
const { retrySummary, cancelSummary } = loadWebModule(`${EVENT}/messages/shared/message-summary.tsx`, { 'react/jsx-runtime': {} });

const NOW = Date.parse('2026-12-29T03:00:00.000Z'); // 한국 시각 12월 29일 낮 12시
const event = { name: '데브콘', date: '2026-12-29', start: '09:00', end: '18:00', venue: '코엑스' };
const people = ['강수아', '임도윤', '황다은'];
const ALL = new Set(['p0', 'p1', 'p2']);
/** 서버가 준 기록 하나를 화면이 읽는 그대로 읽는다. */
const record = (id, status, more = {}) => messages.parseCampaign({
  id, title: id, channel: 'SMS', body: '{{이름}}님, 안내입니다.', status, at: '2026-12-28T00:00:00.000Z', scheduled: '', simulate: false, smsFallback: true, attempts: 1, recipientRoutingReviewVersion: 1,
  recipientIds: people.map((_, index) => `p${index}`), providerKind: 'solapi',
  deliveries: people.map((name, index) => ({ participantId: `p${index}`, name, status, at: '2026-12-28T00:01:00.000Z' })), ...more,
});
const input = (more = {}) => ({ nowMs: NOW, blocked: undefined, busy: false, messagesLocked: false, otherHistoryReceipt: false, retryAmbiguous: false, syncAmbiguous: false, cancelAmbiguous: false, ...more });
const row = (campaign, more, everyone = ALL) => sent.sentRow(campaign, input(more), everyone);
const label = (campaign, more) => row(campaign, more).pill.label;
const look = (more = {}) => ({ nowMs: NOW, blocked: undefined, autoReady: true, everyone: ALL, editable: true, ...more });
const story = (campaign, more) => sent.sentStory(campaign, look(more));
const notes = (campaign, more = {}) => sent.sentNotes(campaign, { nowMs: NOW, blocked: undefined, reloadable: true, alimtalkReady: true, ...more });
const list = (campaigns, view = {}, blocked = new Map()) => sent.sentListing(campaigns, { ...sent.SENT_VIEW, ...view }, NOW, blocked);
const ids = (campaigns) => campaigns.map((one) => one.id);

const LATER = record('later', 'SCHEDULED', { scheduled: '2026-12-30T01:13:00.000Z', scheduleMode: 'AUTO', autoScheduleIntent: 'confirmed-v1' });
const SOON = record('soon', 'SCHEDULED', { scheduled: '2026-12-29T09:00:00.000Z' });
const DUE = record('due', 'SCHEDULED', { scheduled: '2026-12-29T02:00:00.000Z' });
const AUTO = record('auto', 'SCHEDULED', { channel: 'ALIMTALK', scheduled: '2026-12-30T01:00:00.000Z', scheduleMode: 'AUTO', autoScheduleIntent: 'confirmed-v1' });
const DONE = record('done', 'SENT', { dispatchedAt: '2026-12-28T05:00:00.000Z' });
const HALF = record('half', 'PARTIAL', { deliveries: [{ participantId: 'p0', name: '강수아', status: 'SENT' }, { participantId: 'p1', name: '임도윤', status: 'FAILED', error: '없는 번호' }, { participantId: 'p2', name: '황다은', status: 'SENDING' }] });

test('「알림톡 | 문자」로 나누고 「보낼 예정」과 「보냄」으로 묶는다', () => {
  const all = list([DONE, AUTO, LATER, DUE, SOON, HALF]);
  assert.deepEqual([all.family, all.families.map((one) => [one.value, one.count, one.attention])], ['TEXT', [['ALIMTALK', 1, 0], ['TEXT', 5, 2]]], '맨 위에 보일 것이 있는 쪽을 연다');
  assert.deepEqual(ids(all.waiting), ['due', 'soon', 'later'], '확인할 것이 먼저, 그다음 먼저 나갈 것이 위');
  assert.deepEqual(ids(all.sent), ['done', 'half'], '실제로 나간 때가 늦은 것이 위');
  assert.deepEqual(ids(list([DONE, AUTO], { channel: 'ALIMTALK' }).waiting), ['auto']);
  assert.equal(list([]).family, 'ALIMTALK');
});

test('어떤 상태도 두 묶음에서 빠지거나 겹치지 않고, 모르는 채널은 문자에 남는다', () => {
  const every = ['SCHEDULED', 'NEEDS_CONNECTION', 'SENDING', 'ACCEPTED', 'SENT', 'SIMULATED', 'PARTIAL', 'FAILED', 'CANCELLED', '???'].map((status) => record(status, status));
  const both = list(every);
  assert.deepEqual([ids(both.waiting).sort(), both.waiting.length + both.sent.length], [['NEEDS_CONNECTION', 'SCHEDULED'], every.length]);
  assert.equal(label(record('x', '???')), '확인 필요');
  assert.deepEqual(ids(list(['SMS', 'LMS', 'MMS', 'PIGEON'].map((channel) => record(channel, 'SENT', { channel }))).sent), ['SMS', 'LMS', 'MMS', 'PIGEON']);
});

test('시각을 모르는 예약은 끝에 놓고, 서버가 막은 예약은 확인할 것으로 앞에 놓는다', () => {
  const broken = record('broken', 'SCHEDULED', { scheduled: '2026-12-30T10:00' });
  assert.deepEqual(ids(list([broken, LATER, SOON]).waiting), ['broken', 'soon', 'later'], '읽을 수 없는 시각은 확인할 것이다');
  assert.deepEqual(ids(list([SOON, LATER], {}, new Map([['later', {}]])).waiting), ['later', 'soon']);
  assert.deepEqual([row(broken).when, row(broken).instant, row(LATER).when], ['시각 확인 필요', '', messages.formatDate(LATER.scheduled)]);
  assert.equal(row({ ...LATER, scheduled: '' }).when, '시각 확인 필요', '시각이 남지 않은 예약에 만든 때를 적지 않는다');
});

test('제목으로 찾는 칸은 보낸 것이 열 건을 넘을 때만 나온다', () => {
  const many = Array.from({ length: 11 }, (_, index) => record(`준비 ${index}`, 'SENT'));
  assert.deepEqual([list(many.slice(1)).searchable, list(many).searchable], [false, true]);
  assert.deepEqual(ids(list(many, { query: ' 준비 10 ' }).sent), ['준비 10']);
  assert.equal(list(many, { query: '준비 10' }).searchable, true, '찾아서 하나만 남아도 칸은 그대로 있다');
});

test('왼쪽 메뉴의 숫자를 누르고 오면 확인할 것만 보이고, 메뉴와 같은 규칙으로 센다', () => {
  const { messageNeedsAttention } = loadWebModule('lib/message-attention.ts');
  const all = [DONE, DUE, LATER, HALF, record('off', 'NEEDS_CONNECTION'), record('sure', 'SENDING', { submissionUnconfirmed: true })];
  const only = list(all, { attention: true });
  assert.deepEqual([...ids(only.waiting), ...ids(only.sent)].sort(), ids(all.filter((one) => messageNeedsAttention(one, NOW))).sort());
  assert.deepEqual(only.families.map((one) => one.count), [0, 6], '「문자 6」은 거르기 전의 수다');
});

test('줄에는 이름·받는 사람·때·상태 하나만 보인다', () => {
  assert.deepEqual([label(DUE), label(SOON), label(LATER), label(DONE), label(HALF)], ['아직 안 보냄', '예약', '예약', '모두 도착', '1명 실패']);
  assert.equal(label(DUE, { blocked: { reason: 'NO_PUBLIC_ORIGIN', missing: 0 } }), '확인 필요');
  assert.deepEqual([label(record('x', 'SENDING')), label(record('x', 'ACCEPTED', { genericTransport: true, providerKind: 'http' }))], ['도착 확인 중', '보냄'], '받았다는 답을 도착이라고 하지 않는다');
  assert.equal(label(record('x', 'SENT', { providerKind: '' })), '도착 확인 안 됨');
  assert.deepEqual([label(record('x', 'SIMULATED')), label(record('x', 'SCHEDULED', { simulate: true, scheduled: LATER.scheduled })), label(record('x', 'CANCELLED'))], ['연습', '연습 예약', '취소함']);
  assert.equal(label(record('x', 'SENDING', { submissionUnconfirmed: true })), '보냈는지 확인 필요');
  assert.deepEqual([row(DUE, { retryAmbiguous: true }).unsure, label(DUE, { cancelAmbiguous: true })], [true, '처리됐는지 확인 필요']);
  assert.deepEqual([row(DONE).people, row(DONE, {}, new Set(['p0', 'p1'])).people, row(record('x', 'SENT', { recipientIds: ['p1'], deliveries: [{ participantId: 'p1', name: '임도윤', status: 'SENT' }] })).people], ['참가 확정 전원 3명', '3명', '임도윤']);
  assert.deepEqual([row(record('전날 안내 · 12/28', 'SENT')).title, row(record('', 'SENT')).title], ['전날 안내', '제목 없음'], '때는 옆에 따로 있다');
});

test('「지금 보내기」와 취소는 목록과 창이 같은 규칙을 쓴다', () => {
  assert.deepEqual([DUE, SOON].map((one) => campaignActions(one, input()).canExecute), [true, false], '예약 시각 전에는 보낼 수 없다');
  assert.deepEqual(['SCHEDULED', 'NEEDS_CONNECTION', 'SENT', 'ACCEPTED', 'SENDING', 'CANCELLED', 'SIMULATED', 'FAILED', 'PARTIAL'].filter((status) => campaignActions(record('x', status), input()).canCancel), ['SCHEDULED', 'NEEDS_CONNECTION']);
  const off = (more) => { const { executeDisabled, cancelDisabled } = campaignActions(DUE, input(more)); return [executeDisabled, cancelDisabled]; };
  for (const lock of ['busy', 'messagesLocked', 'otherHistoryReceipt']) assert.deepEqual(off({ [lock]: true }), [true, true], lock);
  assert.deepEqual([off({ cancelAmbiguous: true }), off({ retryAmbiguous: true })], [[true, false], [false, true]], '결과를 모르는 일이 있으면 그 일만 다시 할 수 있다');
  assert.deepEqual([off({ blocked: { reason: 'RECIPIENT_CHANGED' } }), off({ blocked: { reason: 'AUDIT_UNAVAILABLE' } })], [[true, false], [true, true]]);
});

test('지금 어떻게 됐는지 한 문장으로 말한다', () => {
  assert.equal(story(DUE), '예약 시각이 지났습니다. 「지금 보내기」를 눌러야 나갑니다.');
  assert.equal(story(SOON), '예약 시각이 지나면 「지금 보내기」를 눌러야 나갑니다.');
  assert.equal(story(AUTO), '아직 보내지 않았습니다. 정한 시각에 저절로 나갑니다.');
  assert.match(story(AUTO, { autoReady: false }), /자동 발송이 꺼져 있습니다/);
  assert.match(story(record('x', 'SCHEDULED', { ...AUTO, scheduled: DUE.scheduled, scheduleMode: 'AUTO', autoScheduleIntent: 'confirmed-v1' })), /지났는데 아직 나가지 않았습니다/);
  assert.match(story(record('x', 'SCHEDULED', { simulate: true, scheduled: DUE.scheduled })), /참가자에게는 가지 않습니다/);
  assert.equal(story(DONE), '3명 모두에게 도착했습니다.');
  assert.equal(story(HALF), '3명 중 1명 도착, 1명 실패, 1명 확인 중.');
  assert.equal(story(record('x', 'SENDING')), '3명에게 보냈고, 도착했는지 확인하고 있습니다.');
  assert.match(story(record('x', 'SENDING', { submissionUnconfirmed: true })), /다시 보내지 말고 「도착 결과 확인」/);
  // 「도착 결과 확인」 버튼이 없는 기록에서는 없는 버튼을 누르라고 하지 않는다.
  for (const status of ['CANCELLED', 'FAILED']) assert.match(story(record('x', status, { submissionUnconfirmed: true })), /다시 보내지 말고 발송 업체의 발송 내역에서 확인해 주세요\.$/);
  assert.match(story(record('x', 'SENT', { providerKind: '' })), /실제로 도착했는지 알 수 없습니다/);
  assert.equal(story(record('x', 'FAILED', { recipientChangeCount: 1 })), '아무에게도 보내지 않았습니다.');
  const http = record('x', 'SENDING', { genericTransport: true, providerKind: 'http', deliveries: [{ participantId: 'p0', name: '강수아', status: 'ACCEPTED' }, { participantId: 'p1', name: '임도윤', status: 'FAILED' }] });
  assert.equal(story(http), '1명 접수, 1명 미접수. 이 연결에서는 실제로 도착했는지 알 수 없습니다.');
});

test('창에는 받는 사람·때·결과가 있고, 예약만 줄을 눌러 고칠 수 있다', () => {
  const facts = (campaign, more) => { const { sub, facts: rows } = sent.sentWords(campaign, look(more)); return [sub, rows.map((one) => `${one.label}: ${one.value}`)]; };
  assert.deepEqual(facts(AUTO), ['아직 보내지 않았습니다. 바꿀 것을 누르세요.', ['받는 사람: 참가 확정 전원 3명', `보낼 때: ${messages.formatDate(AUTO.scheduled)}`, '알림톡이 안 가면: 문자로 대신 보냅니다']]);
  assert.equal(facts(AUTO, { editable: false })[0], '아직 보내지 않았습니다. 정한 시각에 저절로 나갑니다.', '볼 수만 있으면 누르라고 하지 않는다');
  const day = record('x', 'SCHEDULED', { ...LATER, scheduleAnchor: { kind: 'EVENT_DATE', days: 1, time: '18:00' } });
  assert.match(facts(day)[1][1], /^보낼 때 · 행사 하루 전: /);
  assert.deepEqual(facts(DONE), [`${messages.formatDate('2026-12-28T05:00:00.000Z')}에 문자로 보냈습니다.`, ['받는 사람: 참가 확정 전원 3명', '결과: 3명 모두에게 도착했습니다.']]);
  assert.match(facts(record('x', 'FAILED', { dispatchedAt: '2026-12-28T05:00:00.000Z' }))[0], /문자로 보내려 했습니다\.$/, '모두 실패한 것을 보냈다고 하지 않는다');
  assert.match(facts(record('x', 'CANCELLED', { scheduled: LATER.scheduled }))[1][1], /^보내려던 때: /);
  assert.match(facts(record('x', 'SIMULATED'))[1][1], /^연습한 때: /);
  assert.equal(facts(record('x', 'SENT', { attempts: 2, dispatchedAt: '2026-12-28T05:00:00.000Z' }))[1].at(-1), '보내 본 횟수: 2번');
});

test('보낼 수 없는 까닭과 할 일을 덧붙인다', () => {
  const [changed] = notes(DUE, { blocked: { reason: 'RECIPIENT_CHANGED', missing: 0 } });
  assert.match(changed.text, /받는 사람의 이름·상태·그룹·연락처가 바뀌었거나.*「받는 사람」을 눌러 다시 골라/);
  assert.match(notes(record('x', 'NEEDS_CONNECTION'), { blocked: { reason: 'RECIPIENT_CHANGED', missing: 0 } })[0].text, /보내기를 취소하고 받는 사람을 다시 골라/, '누를 줄이 없는 기록에서는 누르라고 하지 않는다');
  assert.deepEqual(notes(DUE, { blocked: { reason: 'TICKET_UNAVAILABLE', missing: 2 } }).map((note) => [note.text.slice(0, 2), note.link]), [['2명', 'tickets']]);
  assert.match(notes(DUE, { blocked: { reason: '처음 보는 까닭', missing: 0 } })[0].text, /담당 운영자에게 알려/);
  assert.deepEqual(notes(DUE, { blocked: { reason: 'ALIMTALK_CHANNEL_CHANGED', missing: 0 } }).map((note) => [note.link, /승인을 다시 받아야/.test(note.text)]), [['templates', true]]);
  assert.deepEqual(notes(DONE), []);
  assert.deepEqual(notes(record('x', 'SCHEDULED', { scheduled: SOON.scheduled, recipientRoutingReviewVersion: 0 })).map((note) => [note.key, note.link]), [['legacy', 'roster']]);
  const letters = record('x', 'FAILED', { smsTextProblemCount: 1 });
  assert.match(notes(letters)[0].text, /「이 내용으로 새로 보내기」를 눌러 고친 뒤/);
  assert.match(notes(letters, { reloadable: false })[0].text, /발송 업체에서 먼저 확인/);
});

test('못 보낸 이유가 하나면 결과 바로 아래에 적고, 무엇을 하면 되는지 말한다', () => {
  const all = (error, more = {}) => record('x', 'FAILED', { dispatchedAt: '2026-12-28T05:00:00.000Z', deliveries: people.map((name, index) => ({ participantId: `p${index}`, name, status: 'FAILED', error: Array.isArray(error) ? error[index] : error })), ...more });
  const facts = (campaign) => sent.sentWords(campaign, look()).facts.map((one) => `${one.label}: ${one.value}`);
  const answer = (campaign) => sent.sentAnswer(campaign).text;
  const gone = all('없는 번호입니다');
  assert.deepEqual([facts(gone).slice(1), answer(gone)], [['결과: 3명 모두에게 도착하지 못했습니다.', '이유: 없는 번호입니다'], '없는 번호입니다.']);
  const mixed = all(['없는 번호입니다', '차단한 번호입니다', '없는 번호입니다']);
  assert.deepEqual([facts(mixed).length, answer(mixed)], [2, '누구에게 왜 못 보냈는지 확인해 주세요.'], '사람마다 다르면 이름 옆에 적는다');
  assert.deepEqual([facts(all('')).length, facts(HALF).length], [2, 2], '모르는 이유와 일부의 이유를 모두의 이유처럼 말하지 않는다');
  // 카카오 채널이 없어 서버가 멈춘 것. 2026-12-30 전의 기록에는 「접수가 거부되었습니다」만 남아 있다.
  const old = all('접수가 거부되었습니다', { channel: 'ALIMTALK', acceptedCount: 0 });
  for (const one of [old, record('x', 'FAILED', { channel: 'ALIMTALK', alimtalkChannelMissing: true })]) {
    assert.deepEqual([story(one), facts(one)[2], answer(one)], ['아무에게도 보내지 않았습니다.', '이유: 카카오 채널이 연결되지 않았습니다', '카카오 채널이 연결되지 않았습니다.']);
    assert.match(facts(one)[1], /^보내려고 한 때: /);
    assert.deepEqual(notes(one).map((note) => [note.link, note.text]), [[undefined, '지금은 카카오 채널이 연결되어 있습니다. 「이 내용으로 새로 보내기」를 눌러 주세요.']]);
    assert.deepEqual(notes(one, { alimtalkReady: false }).map((note) => note.link), ['connect']);
  }
  assert.equal(all('접수가 거부되었습니다').alimtalkChannelMissing, false, '문자는 카카오 채널과 상관없다');
  // 업체에 넘기기 직전에 서버가 스스로 멈춘 것(server/message-outbox.js): 보냈는데 도착하지 못한 것처럼 말하지 않는다.
  for (const [dispatchBlockedReason, why] of [['TOO_LATE', '서버가 멈춘 사이 보낼 때를 놓쳤습니다'], ['EVENT_ARCHIVED', '보관한 행사에서는 보낼 수 없습니다'], ['DISPATCH_CHANGED', '보내는 사이에 보낼 내용이 바뀌었습니다']]) {
    const one = all('서버가 멈춘 사이 때를 놓쳐 보내지 않았습니다', { dispatchBlockedReason, acceptedCount: 0 });
    assert.deepEqual([story(one), facts(one)[2], answer(one), sent.sentPeople(one, NOW)[0].pill.label], ['아무에게도 보내지 않았습니다.', `이유: ${why}`, `${why}.`, '보내지 않음']);
  }
  assert.deepEqual(notes(AUTO, { blocked: { reason: 'ALIMTALK_NOT_CONNECTED', missing: 0 } }).map((note) => [note.link, /카카오 채널이 연결되지 않아/.test(note.text)]), [['connect', true]]);
});

test('실패한 사람이 먼저 나오고, 서버가 멈춘 것은 실패라고 하지 않는다', () => {
  assert.deepEqual(sent.sentPeople(HALF, NOW).map((one) => [one.name, one.pill.label, one.why]), [['임도윤', '실패', '없는 번호'], ['황다은', '도착 확인 중', ''], ['강수아', '도착', '']]);
  assert.deepEqual(sent.sentPeople(SOON, NOW).map((one) => one.pill), [null, null, null], '아직 보내지 않은 예약은 이름만');
  assert.equal(sent.sentPeople(record('x', 'FAILED', { recipientChangeCount: 1 }), NOW)[0].pill.label, '보내지 않음');
  assert.equal(sent.sentPeople(record('x', 'SENT', { providerKind: '' }), NOW)[0].pill.label, '도착 확인 안 됨');
  // 업체가 받아 간 지 사흘이 지나도 답이 없으면 며칠째 「확인 중」이라고 하지 않는다.
  const took = (dispatchedAt) => record('x', 'SENDING', { dispatchedAt }), days = (n) => new Date(NOW - n * 86_400_000).toISOString();
  const said = (one) => [label(one), story(one), sent.sentPeople(one, NOW)[0].pill.label];
  assert.deepEqual([said(took(days(2.9))), said(took(''))], Array(2).fill(['도착 확인 중', '3명에게 보냈고, 도착했는지 확인하고 있습니다.', '도착 확인 중']));
  assert.deepEqual(said(took(days(8))), ['도착 확인 안 됨', '3명에게 보냈지만, 도착했다는 답을 아직 받지 못했습니다.', '도착 확인 안 됨']);
  assert.equal(story({ ...HALF, sentAt: days(8) }), '3명 중 1명 도착, 1명 실패, 1명 도착 확인 안 됨.');
  const why = (error, statusCode) => sent.sentPeople(record('x', 'FAILED', { deliveries: [{ participantId: 'p0', name: '강수아', status: 'FAILED', error, statusCode }] }), NOW)[0].why;
  assert.deepEqual([why('차단', '3113'), why('등록되지 않은 발신번호입니다', ''), why('', '')], ['번호도용문자차단서비스', '발신번호 미등록', '사유 미확인'], '실패는 까닭을 사람 말로');
  assert.deepEqual([why('Forbidden', ''), why('허용되지 않은 IP입니다 (Forbidden)', '')], ['발송 업체가 받지 않았습니다 (Forbidden)', '허용되지 않은 IP입니다 (Forbidden)'], '영어 부호만 보이지 않는다');
  // 2026-12-30 실제로 받은 답: 키에서 꺼져 있는 것은 무엇을 어디서 켜는지 말한다.
  assert.match(why('이 API Key 에는 storage:write 권한이 없습니다.', ''), /^솔라피 키에 사진을 올리는 권한이 꺼져 있습니다\..*「storage:write」를 켜 주세요$/u);
  assert.match(why('이 API Key · 토큰으로는 보낼 수 없는 메시지 타입입니다', ''), /^솔라피 키가 이 종류의 메시지를 보낼 수 없게 되어 있습니다\..*켜 주세요$/u);
});

test('누른 뒤의 말: 받았다는 답을 도착이라고 하지 않는다', () => {
  const said = (campaign) => { const { head, text, ok } = sent.sentAnswer(campaign); return `${ok ? 'O' : 'X'} ${head}. ${text}`; };
  assert.equal(said(record('x', 'SENDING')), 'O 보내고 있습니다. 도착했는지는 「보낸 내역」에 나옵니다.');
  assert.equal(said(record('x', 'SENT')), 'O 보냈습니다. 모두 도착했습니다.');
  assert.equal(said(AUTO), 'O 예약했습니다. 정한 시각에 저절로 나갑니다.');
  assert.equal(said(SOON), 'O 예약했습니다. 정한 시각이 지나면 「지금 보내기」를 눌러야 나갑니다.');
  assert.equal(said(record('x', 'SIMULATED')), 'O 연습 기록을 남겼습니다. 참가자에게는 가지 않았습니다.');
  assert.equal(said(record('x', 'SCHEDULED', { simulate: true, scheduled: SOON.scheduled })), 'O 연습을 예약했습니다. 참가자에게는 가지 않습니다.');
  for (const status of ['PARTIAL', 'FAILED', 'NEEDS_CONNECTION']) assert.match(said(record('x', status)), /^X /, status);
  assert.match(said(record('x', 'SENDING', { providerSubmission: { id: 's1', kind: 'HTTP' } })), /^X .*다시 보내지 말고/);
  assert.match(said(record('x', 'FAILED', { recipientChangeCount: 1 })), /^X 보내지 않았습니다\. 받는 사람의 정보가 바뀌었습니다/);
});

test('보내거나 취소하기 전에 무엇이 어떻게 되는지 묻는다', () => {
  assert.equal(retrySummary(DUE, 'execute'), '〈due〉를 3명에게 바로 보냅니다. 보낸 뒤에는 취소할 수 없습니다.');
  assert.match(retrySummary(record('x', 'NEEDS_CONNECTION'), 'retry'), /발송 연결이 없으면 나가지 않고.*취소할 수 없습니다/);
  assert.match(retrySummary({ ...AUTO, title: '행사 안내 · 12/30' }, 'execute'), /^〈행사 안내〉를 .*\n.*알림톡이 안 가면 문자로 대신 보냅니다/s, '알림톡은 안 갔을 때 어떻게 되는지도');
  const practice = retrySummary(record('x', 'SCHEDULED', { simulate: true, scheduled: DUE.scheduled }), 'execute');
  assert.match(practice, /참가자에게는 가지 않습니다/);
  assert.doesNotMatch(practice, /취소할 수 없습니다|요금/, '연습에 진짜 보내기의 말을 붙이지 않는다');
  assert.deepEqual([cancelSummary({ ...SOON, title: '전날 안내 · 12/29' }), cancelSummary(record('x', 'NEEDS_CONNECTION'))], ['〈전날 안내〉를 보내지 않습니다.', '〈x〉를 다시 보내지 않습니다.']);
});

test('다시 써도 두 번 받을 사람이 없는 기록만 「새로 보내기」로 고쳐 쓰라고 한다', () => {
  const safe = (status, more) => messages.canReloadCampaign(record('x', status, more));
  assert.equal(safe('FAILED'), true);
  assert.equal(safe('CANCELLED', { recipientChangeCount: 1 }), true);
  assert.equal(safe('CANCELLED', { smsTextProblemCount: 1, smsTextReloadSafe: true }), true);
  assert.equal(safe('CANCELLED', { smsTextProblemCount: 1 }), false, '나가지 않은 것이 확실하다고 서버가 말하지 않았다');
  assert.equal(safe('CANCELLED'), false);
  for (const trace of [{ acceptedCount: 1 }, { providerGroupId: 'G1' }, { deliveryUnconfirmed: true }, { providerSubmission: { id: 's1', kind: 'HTTP' } }]) assert.equal(safe('FAILED', trace), false, JSON.stringify(trace));
  for (const status of ['SENDING', 'PARTIAL', 'SENT', 'SCHEDULED']) assert.equal(safe(status), false, status);
});

test('바뀐 사람을 견줄 때 연락처는 가려서 보인다', () => {
  assert.equal(messages.maskPhone('010-1234-5678'), '010-****-5678');
  assert.equal(messages.maskPhone('12'), '연락처 확인 필요');
});

test('문구는 사람 말로 보인다: 첫 사람의 이름과 모두에게 같은 값은 채우고, 모르는 자리만 괄호로 둔다', () => {
  const guide = record('x', 'SENT', { channel: 'ALIMTALK', body: '{{이름}}님, {{행사명}} 안내\n장소 {{장소}} · 준비물 {{준비물}} · {{행사일}}', campaignVariables: { 장소: '코엑스 A홀' } });
  const [first, second] = words.readable(guide.body, sent.filledWords(guide, event)).split('\n');
  assert.deepEqual([first, second], ['강수아님, 데브콘 안내', '장소 코엑스 A홀 · 준비물 [준비물] · 2026년 12월 29일(화)']);
  assert.equal(sent.filledWords(record('x', 'SENT', { body: '{{행사일}} {{장소}}' }), event).장소, undefined, '이미 나간 글을 지금 행사 설정으로 다시 채우지 않는다');
  assert.equal(sent.filledWords(record('x', 'SCHEDULED', { ...LATER, body: '{{행사일}} {{장소}}' }), event).장소, '코엑스');
  assert.equal(sent.filledWords(record('x', 'SCHEDULED', { ...LATER, body: '{{행사일}}' }), event).행사일, '2026년 12월 29일(화)', '문자의 날짜도 알림톡과 같은 모양이다');
});

test('열린 창에서 「지금 보내기」를 누른 답은 결과가 바뀐 뒤에도 맞는 말이다', () => {
  const press = (more) => sent.pressedAnswer(record('x', 'SENDING', more));
  assert.deepEqual(press({}), { text: '보냈습니다. 도착했는지는 아래 「결과」에 나옵니다.', ok: true });
  assert.deepEqual(press({ genericTransport: true }), { text: '보냈습니다. 이 연결에서는 실제로 도착했는지 알 수 없습니다.', ok: true });
  assert.deepEqual(press({ status: 'SIMULATED', simulate: true }), { text: '연습 기록을 남겼습니다. 참가자에게는 가지 않았습니다.', ok: true });
  assert.equal(press({ submissionUnconfirmed: true }).ok, false, '업체가 받았는지 모르면 보냈다고 하지 않는다');
  assert.equal(press({ status: 'FAILED' }).ok, false);
});

test('「더 보기」는 열 건씩 늘리고, 새로 나온 첫 줄로 초점을 옮긴다', () => {
  let limit, drawn, focused = -1;
  const list = { current: { children: Array.from({ length: 12 }, (_, index) => ({ querySelector: () => ({ focus: () => { focused = index; } }) })) } }, from = { current: -1 };
  const refs = [list, from];
  const { useMore } = loadWebModule(`${EVENT}/use-more.ts`, { react: { useState: (first) => { limit ??= first; return [limit, (next) => { limit = next; }]; }, useRef: () => refs.shift(), useLayoutEffect: (run) => { drawn = run; } } });
  const draw = () => { refs.splice(0, 2, list, from); const now = useMore(10); drawn(); return now; };
  const first = draw();
  assert.deepEqual([first.limit, focused], [10, -1]);
  first.more();
  assert.deepEqual([draw().limit, focused], [20, 10]);
});

test('창은 하나만 뜨고, 다른 메시지로 옮기면 앞 메시지의 결과를 지운다', () => {
  const page = readWeb(`${EVENT}/messages/MessagingWorkspace.tsx`);
  assert.match(page, /const show = \(id: string\) => \{\s+setTold\(null\); setAsking\(null\); setFreshId\(""\); setOpenId\(id\);/);
  assert.match(page, /\{open && !sending \? \(\s*<SentDetail /);
  const detail = readWeb(`${EVENT}/messages/list/SentDetail.tsx`);
  assert.match(detail, /onSync\(campaign, true\)/, '창을 열 때 저절로 묻는 것은 조용히 한다');
  assert.doesNotMatch(readMessageStyles(), /(?:^|[\s,>])h1\b/m, '제목은 다른 화면과 같은 것을 쓴다');
});

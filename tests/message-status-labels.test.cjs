'use strict';

// 통신사의 답이 결과 새로고침(message.sync → resolveDelivery)을 거쳐 보낸 내역의 말이 되기까지: 접수는 도착이 아니고, 실패는 까닭을 사람 말로 보인다.
// 모든 공급사 호출은 가짜다. 실제 솔라피 호출·실발송 없음.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadWebModule, EVENT } = require('./helpers/web-module.cjs');
const { resolveDelivery } = require('../server/messaging');
const { interpretStatus } = require('../server/messaging-solapi');
const { managerWriteAllowed } = require('../server/event-permissions');

const { parseCampaign } = loadWebModule(`${EVENT}/messages/shared/message-model.ts`);
const { sentRow, sentPeople, sentStory } = loadWebModule(`${EVENT}/messages/shared/sent-model.ts`);
const INPUT = { nowMs: Date.now(), blocked: undefined, busy: false, messagesLocked: false, otherHistoryReceipt: false, retryAmbiguous: false, syncAmbiguous: false, cancelAmbiguous: false };
/** 서버에 남은 기록을 화면이 읽는 그대로: 줄의 상태, 한 사람의 결과와 까닭, 한 문장. */
const shown = (message) => {
  const campaign = parseCampaign(message);
  const [person] = sentPeople(campaign, INPUT.nowMs);
  return { row: sentRow(campaign, INPUT, new Set()).pill.label, person: person.pill.label, why: person.why, story: sentStory(campaign, { nowMs: INPUT.nowMs, blocked: undefined, autoReady: true, everyone: new Set(), editable: true }) };
};

function memoryDb(message) {
  const state = { payload: { messages: [message] }, writes: 0 };
  return {
    state,
    async query(sql) {
      if (/SELECT org_id/.test(sql)) return { rows: [] };
      if (/SELECT payload FROM event_workspaces/.test(sql)) return { rows: [{ payload: structuredClone(state.payload) }] };
      throw new Error(`unemulated ${sql}`);
    },
    async transaction(fn) {
      return fn({ async query(sql, params) {
        if (/SELECT payload FROM event_workspaces/.test(sql)) return { rows: [{ payload: structuredClone(state.payload) }] };
        if (/UPDATE event_workspaces/.test(sql)) { state.payload = JSON.parse(params[1]); state.writes += 1; return { rowCount: 1 }; }
        throw new Error(`unemulated ${sql}`);
      } });
    },
  };
}
function accepted() {
  return {
    id: 'msg-1', title: '안내', body: '안내입니다.', status: 'SENDING', channel: 'SMS', providerKind: 'solapi', recipientIds: ['p1'], providerGroupId: 'G1', deliveryUnconfirmed: true, attempts: 1,
    recipientSnapshot: [{ id: 'p1', name: '가', phone: '010-1111-2222' }],
    deliveries: [{ participantId: 'p1', name: '가', status: 'SENDING', solapiMessageId: 'M1' }],
  };
}
const providerFor = (entry) => ({ state: { provider: 'solapi' }, calls: [], async pollResults(ids) {
  this.calls.push(ids);
  return { ok: true, results: { M1: interpretStatus(entry) } };
} });

test('결과 새로고침: 접수 뒤 통신사 실패 3113이 사유와 함께 반영된다(가짜 공급사)', async () => {
  const db = memoryDb(accepted());
  const provider = providerFor({ messageId: 'M1', status: 'COMPLETE', statusCode: '3113', reason: '번호도용 차단' });
  const result = await resolveDelivery(db, provider, 'e-1', { campaignId: 'msg-1' });
  assert.equal(result.resolved, 1);
  assert.deepEqual(provider.calls, [['M1']]);
  const message = db.state.payload.messages[0];
  assert.equal(message.status, 'FAILED');
  assert.equal(message.deliveries[0].statusCode, '3113');
  const { row, person, why } = shown(message);
  assert.deepEqual([row, person, why], ['실패', '실패', '번호도용문자차단서비스']);
});

test('결과 새로고침: 도착 확인(4000)만 「도착」이고, 아직이면 도착을 확인하는 중이다', async () => {
  const done = memoryDb(accepted());
  await resolveDelivery(done, providerFor({ messageId: 'M1', status: 'COMPLETE', statusCode: '4000' }), 'e-1', { campaignId: 'msg-1' });
  assert.equal(done.state.payload.messages[0].status, 'SENT');
  assert.deepEqual([shown(done.state.payload.messages[0]).row, shown(done.state.payload.messages[0]).person], ['도착', '도착']);
  const waiting = memoryDb(accepted());
  await resolveDelivery(waiting, providerFor({ messageId: 'M1', status: 'SENDING' }), 'e-1', { campaignId: 'msg-1' });
  assert.equal(waiting.state.payload.messages[0].status, 'SENDING');
  assert.deepEqual([shown(waiting.state.payload.messages[0]).row, shown(waiting.state.payload.messages[0]).person], ['도착 확인 중', '도착 확인 중']);
});

test('결과 새로고침: 다른 캠페인은 조회하지 않고, 공급사 미연결이면 아무것도 바꾸지 않는다', async () => {
  const db = memoryDb(accepted());
  const provider = providerFor({ messageId: 'M1', status: 'COMPLETE', statusCode: '4000' });
  const other = await resolveDelivery(db, provider, 'e-1', { campaignId: 'other' });
  assert.deepEqual(other, { resolved: 0, pending: 0 });
  assert.deepEqual(provider.calls, []);
  assert.deepEqual(await resolveDelivery(db, null, 'e-1', { campaignId: 'msg-1' }), { skipped: true });
  assert.equal(db.state.writes, 0);
});

test('결과 새로고침(message.sync)은 문자 권한이 있는 담당자만 쓴다', () => {
  assert.equal(managerWriteAllowed(['messages'], 'message.sync'), true);
  assert.equal(managerWriteAllowed(['all'], 'message.sync'), true);
  assert.equal(managerWriteAllowed(['participants'], 'message.sync'), false);
  assert.equal(managerWriteAllowed([], 'message.sync'), false);
});

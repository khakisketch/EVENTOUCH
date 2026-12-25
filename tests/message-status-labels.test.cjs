'use strict';

// 상태 문구 SSOT(접수=발송 완료·도착 완료·실패 사유·확인 필요)와 결과 새로고침(message.sync → resolveDelivery) 계약.
// 모든 공급사 호출은 가짜다. 실제 솔라피 호출·실발송 없음.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('../apps/web/node_modules/typescript');
const { resolveDelivery } = require('../server/messaging');
const { interpretStatus } = require('../server/messaging-solapi');
const { managerWriteAllowed } = require('../server/event-permissions');

const SHARED = path.join(__dirname, '..', 'apps', 'web', 'app', 'console', 'events', '[id]', 'messages', 'shared');
const attention = (() => {
  const file = 'apps/web/lib/message-attention.ts';
  const out = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const module = { exports: {} };
  vm.runInContext(out, vm.createContext({ module, exports: module.exports, require() { throw new Error('no imports'); }, Map, Set, Date, Intl, console }));
  return module.exports;
})();
const model = (() => {
  const file = path.join(SHARED, 'message-model.ts');
  const out = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const module = { exports: {} };
  const req = (name) => {
    if (name.includes('message-attention')) return attention;
    if (name.includes('sms-text-validation')) return { findSmsTextIssue: () => null };
    if (name.includes('basic-templates')) return require('../apps/web/lib/basic-templates.cjs');
    throw new Error(`unexpected import ${name}`);
  };
  vm.runInContext(out, vm.createContext({ module, exports: module.exports, require: req, Map, Set, Date, Intl, console }));
  return module.exports;
})();

test('캠페인 상태: 접수는 발송 완료, 도착 확인은 도착 완료로 구분한다', () => {
  assert.equal(model.messageStatusLabel('SENDING'), '발송 완료');
  assert.equal(model.messageStatusLabel('ACCEPTED'), '발송 완료');
  assert.equal(model.campaignStatusView('SENDING').sub, '도착 확인 중');
  assert.equal(model.messageStatusLabel('SENT'), '도착 완료');
  assert.equal(model.campaignStatusView('SENT').sub, '');
  assert.equal(model.messageStatusLabel('PARTIAL'), '일부 실패');
  assert.equal(model.messageStatusLabel('???'), '확인 필요');
  assert.equal(model.statusTone('SENDING'), 'ok');
  assert.equal(model.statusTone('FAILED'), 'danger');
});

test('수신자 상태: 실패는 사유를 사람 말로 보여 준다', () => {
  assert.equal(model.deliveryStatusLabel('SENDING'), '발송 완료');
  assert.equal(model.deliveryStatusView('SENDING').sub, '도착 확인 중');
  assert.equal(model.deliveryStatusLabel('SENT'), '도착 완료');
  assert.equal(model.deliveryStatusLabel('FAILED', '', '3113'), '실패 · 번호도용문자차단서비스');
  assert.equal(model.deliveryStatusLabel('FAILED', '등록되지 않은 발신번호입니다', ''), '실패 · 발신번호 미등록');
  assert.equal(model.deliveryStatusLabel('FAILED', '단말기 전원 꺼짐', '3000'), '실패 · 단말기 전원 꺼짐');
  assert.equal(model.deliveryStatusLabel('FAILED', '', ''), '실패 · 사유 미확인');
  assert.equal(model.deliveryStatusLabel('???'), '확인 필요');
});

test('서버가 보낸 error·statusCode를 수신자 모델이 읽는다', () => {
  const parsed = model.parseDelivery({ participantId: 'p1', name: '가', status: 'FAILED', error: '차단', statusCode: '3113' });
  assert.equal(parsed.statusCode, '3113');
  assert.equal(model.deliveryStatusLabel(parsed.status, parsed.error, parsed.statusCode), '실패 · 번호도용문자차단서비스');
});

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
    id: 'msg-1', status: 'SENDING', channel: 'SMS', providerGroupId: 'G1', deliveryUnconfirmed: true, attempts: 1,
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
  const view = model.parseDelivery(message.deliveries[0]);
  assert.equal(model.deliveryStatusLabel(view.status, view.error, view.statusCode), '실패 · 번호도용문자차단서비스');
});

test('결과 새로고침: 도착 확인(4000)은 도착 완료로 반영되고, 아직이면 발송 완료로 남는다', async () => {
  const done = memoryDb(accepted());
  await resolveDelivery(done, providerFor({ messageId: 'M1', status: 'COMPLETE', statusCode: '4000' }), 'e-1', { campaignId: 'msg-1' });
  assert.equal(done.state.payload.messages[0].status, 'SENT');
  assert.equal(model.messageStatusLabel('SENT'), '도착 완료');
  const waiting = memoryDb(accepted());
  await resolveDelivery(waiting, providerFor({ messageId: 'M1', status: 'SENDING' }), 'e-1', { campaignId: 'msg-1' });
  assert.equal(waiting.state.payload.messages[0].status, 'SENDING');
  assert.equal(model.messageStatusLabel('SENDING'), '발송 완료');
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

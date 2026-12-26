'use strict';

// W20 compose entry + reservation edit gate (plan messages-flow-20261202 §5 3-3, §6.1 Q1).
// Pure-function tests via transpile+vm in the style of
// web-message-status-buckets.test.cjs: no browser, no sends, no network.

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('../apps/web/node_modules/typescript');

const MODEL = path.join(__dirname, '..', 'apps', 'web', 'app', 'console', 'events', '[id]', 'messages', 'shared', 'message-model.ts');

function loadModel() {
  const source = ts.transpileModule(fs.readFileSync(MODEL, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const mod = { exports: {} };
  const attention = { hasValidScheduledInstant: () => true, isOverdueManualMessage: () => false, messageNeedsAttention: () => false };
  const context = vm.createContext({
    module: mod,
    exports: mod.exports,
    require: (name) => {
      if (String(name).includes('message-attention')) return attention;
      if (String(name).includes('sms-text-validation')) return { findSmsTextIssue: () => null };
      if (String(name).includes('basic-templates')) return require('../apps/web/lib/basic-templates.cjs');
      throw new Error(`unexpected import ${name}`);
    },
    Map, Set, Date, Intl, JSON, console, URLSearchParams,
  });
  vm.runInContext(source, context, { filename: MODEL });
  return mod.exports;
}

const model = loadModel();

function cancelled(overrides = {}) {
  return {
    id: 'm-1', title: '제목', channel: 'SMS', body: '본문', templateId: '', recipientIds: ['p-1'],
    status: 'CANCELLED', reservationReloadSafe: true, scheduled: '', scheduleMode: 'MANUAL',
    simulate: false, smsFallback: true, at: '2026-10-24T10:00:00+09:00', attempts: 0, acceptedCount: 0,
    submissionUnconfirmed: false, recipientChangeCount: 0, recipientRoutingReviewed: true,
    ticketLinkProblemCount: 0, ticketLinkProblemUnknown: false, alimtalkUnsupported: false, mmsUnsupported: false,
    personalizedTextTooLongCount: 0, smsTextProblemCount: 0, smsTextProblemField: '', smsTextProblemUnknown: false,
    smsTextReloadSafe: false, deliveryUnconfirmed: false, providerGroupId: '',
    genericTransport: false, genericAttemptActive: null, genericSubmissionUnconfirmed: false,
    submissionId: null, providerKind: '', imageFileId: '', imageName: '', deliveries: [],
    ...overrides,
  };
}

test('parse keeps the reservation marker affirmative-only', () => {
  assert.strictEqual(model.parseCampaign({ id: 'a', status: 'CANCELLED', reservationReloadSafe: true }).reservationReloadSafe, true);
  assert.strictEqual(model.parseCampaign({ id: 'a', status: 'CANCELLED' }).reservationReloadSafe, false, 'legacy rows miss the field');
  assert.strictEqual(model.parseCampaign({ id: 'a', status: 'CANCELLED', reservationReloadSafe: 1 }).reservationReloadSafe, false, 'only === true counts');
  assert.strictEqual(model.parseCampaign({ id: 'a', status: 'CANCELLED', reservationReloadSafe: 'true' }).reservationReloadSafe, false);
  assert.strictEqual(model.parseCampaign({ id: 'a', status: 'CANCELLED', reservationReloadSafe: false }).reservationReloadSafe, false);
});

test('reservation edit gate: cancelled + marker + recipients + no acceptance trace', () => {
  assert.strictEqual(model.canReloadReservationEdit(cancelled()), true);
  assert.strictEqual(model.canReloadReservationEdit(cancelled({ status: 'SCHEDULED' })), false, 'live rows never edit');
  assert.strictEqual(model.canReloadReservationEdit(cancelled({ status: 'FAILED' })), false);
  assert.strictEqual(model.canReloadReservationEdit(cancelled({ reservationReloadSafe: false })), false, 'marker refuses');
  assert.strictEqual(model.canReloadReservationEdit(cancelled({ recipientIds: [] })), false, 'nothing to carry');
  assert.strictEqual(model.canReloadReservationEdit(cancelled({ submissionUnconfirmed: true })), false, 'trace refuses');
  assert.strictEqual(model.canReloadReservationEdit(cancelled({ genericSubmissionUnconfirmed: true })), false);
  assert.strictEqual(model.canReloadReservationEdit(cancelled({ deliveryUnconfirmed: true })), false);
  assert.strictEqual(model.canReloadReservationEdit(cancelled({ providerGroupId: 'g-1' })), false);
  assert.strictEqual(model.canReloadReservationEdit(cancelled({ acceptedCount: 3 })), false);
  assert.strictEqual(model.canReloadReservationEdit(cancelled({ acceptedCount: null })), true, 'null stays eligible');
});

test('compose entry params: ?edit wins, ?copy and ?template read singly', () => {
  assert.deepEqual(model.readComposeEntryParams('?edit=x1'), { kind: 'edit', id: 'x1' });
  assert.deepEqual(model.readComposeEntryParams('?copy=y2'), { kind: 'copy', id: 'y2' });
  assert.deepEqual(model.readComposeEntryParams('?template=t3'), { kind: 'template', id: 't3' });
  assert.deepEqual(model.readComposeEntryParams('?edit=e&copy=c'), { kind: 'edit', id: 'e' }, 'an edit link never silently becomes copy');
  assert.deepEqual(model.readComposeEntryParams('?copy=c&closeReturn=%2Fconsole'), { kind: 'copy', id: 'c' });
  assert.strictEqual(model.readComposeEntryParams('?to=a,b'), null, 'roster handoff is list-only');
  assert.strictEqual(model.readComposeEntryParams('?created=m-9'), null);
  assert.strictEqual(model.readComposeEntryParams(''), null);
});

'use strict';

// List filter/count/sort helpers for the message list (pure, no UI).
// Plan .omc/plans/messages-flow-20261202.md §1 b10-b13, §3, §5 3-1:
// the nine server statuses split into non-overlapping buckets, attention is
// an independent overlapping flag that reuses message-attention's rules, and
// delivery is never inferred (a record's status is reported as-is).
// Manual overdue/attention rules stay identical to the existing needsAttention.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('../apps/web/node_modules/typescript');

const SHARED = path.join(__dirname, '..', 'apps', 'web', 'app', 'console', 'events', '[id]', 'messages', 'shared');

function moduleAt(file, extraRequire) {
  const source = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const module = { exports: {} };
  const context = vm.createContext({
    module, exports: module.exports, require: extraRequire, Map, Set, Date, Intl,
    console: { warn() {}, error() {} },
  });
  vm.runInContext(source, context, { filename: file });
  return module.exports;
}

const attention = moduleAt('apps/web/lib/message-attention.ts', () => {
  throw new Error('message-attention has no imports');
});
const list = moduleAt(path.join(SHARED, 'message-list-model.ts'), (name) => {
  if (name.endsWith('lib/message-attention') || name.endsWith('lib/message-attention.ts')) return attention;
  throw new Error(`unexpected import ${name}`);
});
const model = moduleAt(path.join(SHARED, 'message-model.ts'), (name) => {
  if (name.includes('message-attention')) return attention;
  if (name.includes('sms-text-validation')) return { findSmsTextIssue: () => null };
  throw new Error(`unexpected import ${name}`);
});

const NOW = Date.parse('2026-10-24T12:00:00Z');

function base(overrides = {}) {
  return {
    id: 'm-1', title: '제목', channel: 'SMS', body: '', templateId: '', recipientIds: ['p-1'],
    status: 'SENT', scheduled: '', scheduleMode: 'MANUAL', scheduleAnchor: null, scheduleFollow: null,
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

const ALL_FILTER = { bucket: 'all', attentionOnly: false, channel: 'ALL', query: '' };

test('nine statuses split into non-overlapping buckets with no status lost', () => {
  const kinds = Object.keys(list.LIST_STATUS_BUCKETS);
  assert.deepEqual([...kinds].sort(), ['failed', 'scheduled', 'sent']);
  const flat = [...list.LIST_STATUS_BUCKETS.scheduled, ...list.LIST_STATUS_BUCKETS.sent, ...list.LIST_STATUS_BUCKETS.failed];
  assert.deepEqual([...flat].sort(), ['ACCEPTED', 'CANCELLED', 'FAILED', 'NEEDS_CONNECTION', 'PARTIAL', 'SCHEDULED', 'SENDING', 'SENT', 'SIMULATED']);
  const counts = list.countListBuckets(flat.map((status, i) => base({ id: `m-${i}`, status })), NOW);
  assert.equal(counts.scheduled + counts.sent + counts.failed, 9);
  for (const status of flat) {
    const buckets = ['scheduled', 'sent', 'failed'].filter((bucket) =>
      list.applyListFilter([base({ id: 'one', status })], { ...ALL_FILTER, bucket }, NOW).length === 1);
    assert.deepEqual(buckets, [status === 'SCHEDULED' ? 'scheduled'
      : ['SENDING', 'ACCEPTED', 'SENT', 'SIMULATED'].includes(status) ? 'sent' : 'failed'], status);
  }
});

test('attention overlaps the bucket: it flags and never moves a record', () => {
  for (const status of ['SCHEDULED', 'SENDING', 'ACCEPTED', 'SENT', 'SIMULATED', 'FAILED', 'PARTIAL', 'CANCELLED', 'NEEDS_CONNECTION']) {
    const calms = status === 'SCHEDULED'
      ? base({ id: 'calm', status, scheduled: '2999-01-01T00:00:00+09:00', scheduleMode: 'AUTO' })
      : base({ id: 'calm', status });
    const hot = status === 'SCHEDULED'
      ? base({ id: 'hot', status, scheduled: '2020-01-01T00:00:00+09:00', scheduleMode: 'MANUAL' })
      : status === 'SENDING'
        ? base({ id: 'hot', status, deliveries: [{ resultMatchUnconfirmed: true }] })
        : status === 'ACCEPTED'
          ? base({ id: 'hot', status, at: '2026-10-24T10:00:00+09:00', deliveries: [{ status: 'FAILED' }] })
          : base({ id: 'hot', status, submissionUnconfirmed: true });
    const bucket = status === 'SCHEDULED' ? 'scheduled'
      : ['SENDING', 'ACCEPTED', 'SENT', 'SIMULATED'].includes(status) ? 'sent' : 'failed';
    assert.equal(list.applyListFilter([calms], { ...ALL_FILTER, bucket }, NOW).length, 1, `${status} calm record stays in ${bucket}`);
    assert.equal(list.applyListFilter([hot], { ...ALL_FILTER, bucket, attentionOnly: true }, NOW).length, 1, `${status} hot record stays in ${bucket} under attention`);
    assert.equal(list.applyListFilter([calms], { ...ALL_FILTER, attentionOnly: true }, NOW).length,
      status === 'SCHEDULED' && calms.scheduleMode === 'AUTO' ? 0 : model.needsAttention(calms, NOW) ? 1 : 0, `${status} calm record follows the shared rule`);
  }
  const counts = list.countListBuckets([
    base({ id: 'a', status: 'SCHEDULED', scheduled: '2020-01-01T00:00:00+09:00', scheduleMode: 'MANUAL' }),
    base({ id: 'b', status: 'SENT' }),
  ], NOW);
  assert.equal(counts.scheduled, 1);
  assert.equal(counts.sent, 1);
  assert.equal(counts.failed, 0);
  assert.equal(counts.attention, 1);
});

test('manual overdue follows the same rule as the existing needsAttention', () => {
  const due = base({ id: 'due', status: 'SCHEDULED', scheduled: '2026-10-24T11:00:00+09:00', scheduleMode: 'MANUAL' });
  const future = base({ id: 'future', status: 'SCHEDULED', scheduled: '2999-01-01T00:00:00+09:00', scheduleMode: 'MANUAL' });
  const malformed = base({ id: 'bad', status: 'SCHEDULED', scheduled: '2020-01-01T09:00', scheduleMode: 'MANUAL' });
  assert.equal(list.listNeedsAttention(due, NOW), true);
  assert.equal(list.listNeedsAttention(future, NOW), model.needsAttention(future, NOW));
  assert.equal(list.listNeedsAttention(malformed, NOW), model.needsAttention(malformed, NOW));
  assert.equal(model.needsAttention(due, NOW), true, 'helper and record rule agree on a due manual reservation');
});

test('channel groups keep SMS/LMS together and never drop an unknown channel', () => {
  assert.equal(list.listChannelGroup('SMS'), 'SMS');
  assert.equal(list.listChannelGroup('LMS'), 'SMS');
  assert.equal(list.listChannelGroup('MMS'), 'MMS');
  assert.equal(list.listChannelGroup('ALIMTALK'), 'ALIMTALK');
  assert.equal(list.listChannelGroup('PIGEON'), 'OTHER');
  const rows = [
    base({ id: 'sms', channel: 'SMS' }),
    base({ id: 'lms', channel: 'LMS' }),
    base({ id: 'mms', channel: 'MMS' }),
    base({ id: 'alim', channel: 'ALIMTALK' }),
    base({ id: 'mystery', channel: 'PIGEON' }),
  ];
  assert.deepEqual(list.applyListFilter(rows, { ...ALL_FILTER, channel: 'SMS' }, NOW).map((row) => row.id), ['sms', 'lms']);
  assert.deepEqual(list.applyListFilter(rows, { ...ALL_FILTER, channel: 'MMS' }, NOW).map((row) => row.id), ['mms']);
  assert.deepEqual(list.applyListFilter(rows, { ...ALL_FILTER, channel: 'ALIMTALK' }, NOW).map((row) => row.id), ['alim']);
  assert.deepEqual(list.applyListFilter(rows, ALL_FILTER, NOW).map((row) => row.id), ['sms', 'lms', 'mms', 'alim', 'mystery']);
});

test('query is an empty-safe case-insensitive title match', () => {
  const rows = [base({ id: 'a', title: '전날 리마인드 · 12/20' }), base({ id: 'b', title: '당첨 안내' })];
  assert.equal(list.applyListFilter(rows, { ...ALL_FILTER, query: '' }, NOW).length, 2);
  assert.equal(list.applyListFilter(rows, { ...ALL_FILTER, query: '   ' }, NOW).length, 2);
  assert.deepEqual(list.applyListFilter(rows, { ...ALL_FILTER, query: '리마인드' }, NOW).map((row) => row.id), ['a']);
  assert.deepEqual(list.applyListFilter(rows, { ...ALL_FILTER, query: '당첨' }, NOW).map((row) => row.id), ['b']);
  assert.equal(list.applyListFilter(rows, { ...ALL_FILTER, query: '없음' }, NOW).length, 0);
});

test('sorting: reservations nearest-valid-first, the rest latest-first', () => {
  const rows = [
    base({ id: 'recent', status: 'SENT', at: '2026-10-24T11:00:00+09:00' }),
    base({ id: 'old', status: 'SENT', at: '2026-10-20T11:00:00+09:00' }),
    base({ id: 'far', status: 'SCHEDULED', scheduled: '2999-01-01T00:00:00+09:00', at: '2026-10-24T12:00:00+09:00' }),
    base({ id: 'near', status: 'SCHEDULED', scheduled: '2026-10-25T00:00:00+09:00', at: '2026-10-20T12:00:00+09:00' }),
    base({ id: 'broken', status: 'SCHEDULED', scheduled: 'not-a-date', at: '2026-10-23T12:00:00+09:00' }),
    base({ id: 'dateless', status: 'SCHEDULED', scheduled: '', at: '2026-10-22T12:00:00+09:00' }),
  ];
  const scheduled = list.sortListCampaigns(list.applyListFilter(rows, { ...ALL_FILTER, bucket: 'scheduled' }, NOW), 'scheduled-first');
  assert.deepEqual(scheduled.map((row) => row.id), ['near', 'far', 'broken', 'dateless']);
  const recent = list.sortListCampaigns(rows, 'recent-first');
  assert.equal(recent[0].id, 'far', 'the tie on the latest at keeps input order');
  assert.equal(recent[recent.length - 1].id, 'old');
});

test('reloadable reservations admit only cancelled reservations without an acceptance trace', () => {
  assert.equal(list.reloadableReservation(base({ id: 'live', status: 'SCHEDULED', scheduled: '2999-01-01T00:00:00+09:00' })).ok, false);
  assert.equal(list.reloadableReservation(base({ id: 'plain', status: 'CANCELLED' })).ok, false);
  assert.equal(list.reloadableReservation(base({ id: 'good', status: 'CANCELLED', scheduled: '2999-01-01T00:00:00+09:00' })).ok, true);
  for (const trace of [
    // Any hint of a prior submission attempt blocks the preload (fail
    // closed): the parsed row cannot prove the server's definitelyUnsent
    // evidence (providerSubmission, dispatchedAt, snapshot/delivery
    // consistency), so attempts, submission ids and active generic
    // attempts refuse alongside the unconfirmed receipts.
    { attempts: 1 },
    { submissionId: 'sub-1' },
    { submissionUnconfirmed: true },
    { genericSubmissionUnconfirmed: true },
    { deliveryUnconfirmed: true },
    { providerGroupId: 'grp-1' },
    { genericAttemptActive: true },
    { acceptedCount: 2 },
  ]) {
    const blocked = list.reloadableReservation(base({ id: 'x', status: 'CANCELLED', scheduled: '2999-01-01T00:00:00+09:00', ...trace }));
    assert.equal(blocked.ok, false, `acceptance trace blocks: ${Object.keys(trace)[0]}`);
  }
  assert.equal(list.reloadableReservation(base({ id: 'idle', status: 'CANCELLED', scheduled: '2999-01-01T00:00:00+09:00', genericAttemptActive: null })).ok, true, 'an inactive generic attempt is not a trace');
  assert.equal(list.reloadableReservation(base({ id: 'settled', status: 'CANCELLED', scheduled: '2999-01-01T00:00:00+09:00', genericAttemptActive: false })).ok, true, 'a settled generic attempt is not a trace');
});

test('auto notice comes only from an explicit marker, never from a guess', () => {
  assert.equal(list.autoNoticeKind({ autoNotice: { kind: 'confirmed' } }), 'confirmed');
  assert.equal(list.autoNoticeKind({ autoNotice: { kind: 'reminder', slot: 'd-1' } }), 'reminder');
  for (const raw of [{}, { autoNotice: null }, { autoNotice: 'confirmed' }, { autoNotice: { kind: 'AUTO' } }, { autoNotice: { kind: 'confirmed-v1' } }, null, 'scheduleMode:AUTO']) {
    assert.equal(list.autoNoticeKind(raw), null, `no marker means no auto notice: ${JSON.stringify(raw)}`);
  }
  const title = base({ id: 'manual', status: 'SCHEDULED', scheduleMode: 'AUTO', title: '리마인드 (자동)' });
  assert.equal(list.autoNoticeKind(title), null, 'an automatic-looking title is still a plain reservation');
});

test('the list reports delivery exactly as the record says, like the shared labels', () => {
  const statusToLabel = { SENDING: '발송 중', ACCEPTED: '공급사 접수 · 전달 미확인', SENT: '전달 확인', SIMULATED: '모의 발송 · 전달 없음' };
  for (const [status, label] of Object.entries(statusToLabel)) {
    assert.equal(model.messageStatusLabel(status), label, `${status} reads as ${label}`);
    assert.equal(list.applyListFilter([base({ id: 'one', status })], { ...ALL_FILTER, bucket: 'sent' }, NOW).length, 1, `${status} stays in the sent bucket`);
    assert.equal(list.applyListFilter([base({ id: 'one', status })], { ...ALL_FILTER, bucket: 'failed' }, NOW).length, 0, `${status} is never a failure`);
  }
  assert.equal(list.applyListFilter([base({ id: 'one', status: 'ACCEPTED' })], { ...ALL_FILTER, attentionOnly: true }, NOW).length,
    model.needsAttention(base({ id: 'one', status: 'ACCEPTED' }), NOW) ? 1 : 0, 'a plain accepted record carries no extra attention');
});

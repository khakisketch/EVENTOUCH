'use strict';

// W20: a reservation cancelled before any provider handoff carries
// reservationReloadSafe=true so the composer may reload it as-is.
// The flag is affirmative only — any other cancellation carries false,
// and stored history is never reinterpreted. Pure unit tests with
// synthetic fixtures: no live send, no network, no database.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { apply } = require('../server/commands/content-results');
const { clean, failure } = require('../server/commands/shared.ts');
const { operatorMessageLookup } = require('../server/message-provider-lookup');
const { followEventDate } = require('../server/message-schedule-anchor');

function reservation(overrides = {}) {
  return {
    id: 'msg-1',
    status: 'SCHEDULED',
    attempts: 0,
    scheduled: new Date(Date.now() + 3600000).toISOString(),
    body: 'plain ascii body',
    channel: 'SMS',
    recipientIds: ['p1'],
    recipientSnapshot: [{ id: 'p1', name: 'kim', phone: '01000000001' }],
    deliveries: [{ participantId: 'p1', name: 'kim', status: 'WAITING' }],
    ...overrides,
  };
}

function ctxFor(message, { messaging } = {}) {
  return {
    command: 'message.cancel',
    input: { id: message.id },
    event: { id: 'event-1' },
    workspace: { messages: [message], participants: [] },
    messaging: messaging || {},
    clean,
    fail: failure,
  };
}

async function cancel(message, options) {
  const ctx = ctxFor(message, options);
  const result = await apply(ctx);
  return { result, stored: ctx.workspace.messages[0] };
}

test('a-definitely-unsent-reservation-cancels-as-reload-safe', async () => {
  const { result, stored } = await cancel(reservation());
  assert.equal(stored.status, 'CANCELLED');
  assert.equal(stored.reservationReloadSafe, true);
  assert.equal(result.body.message.reservationReloadSafe, true, 'response preserves the field');
});

test('a-newly-created-scheduled-record-qualifies', async () => {
  // createMessage stores only these fields on a fresh reservation (see
  // createMessage): no evidence fields, deliveries at WAITING created now.
  // Initialized counters stay null on a normal record; explicit zeros
  // (from a partially-initialized writer) must not disqualify either.
  const fresh = {
    id: 'msg-fresh',
    title: 'title',
    body: 'plain ascii body',
    channel: 'SMS',
    recipientIds: ['p1'],
    recipientRoutingReviewVersion: 1,
    recipientSnapshot: [{ id: 'p1', name: 'kim', phone: '01000000001', routingVersion: 'v', routingStatus: 'APPROVED', routingGroup: '일반' }],
    scheduled: new Date(Date.now() + 3600000).toISOString(),
    status: 'SCHEDULED',
    simulate: false,
    templateId: null,
    solapiTemplateId: null,
    at: new Date().toISOString(),
    cost: null,
    attempts: 0,
    deliveries: [{ participantId: 'p1', name: 'kim', status: 'WAITING', at: new Date().toISOString() }],
  };
  for (const extra of [{}, { deliveredCount: 0 }, { failedCount: 0 }, { acceptedCount: 0 },
    { providerKind: null }, { dispatchBlockedReason: null }, { resolvedAt: null }]) {
    const { stored } = await cancel({ ...structuredClone(fresh), id: `msg-fresh-${Math.random()}`, ...extra });
    assert.equal(stored.reservationReloadSafe, true, JSON.stringify(extra));
  }
  // The SMS safe-reload path still only fires on an actual text problem.
  const { stored } = await cancel(reservation());
  assert.equal(stored.smsTextReloadSafe, undefined, 'plain ascii body keeps the SMS predicate quiet');
});

test('a-draft-cancellation-is-not-reload-safe', async () => {
  const { stored } = await cancel(reservation({ status: 'DRAFT', scheduled: '' }));
  assert.equal(stored.status, 'CANCELLED');
  assert.equal(stored.reservationReloadSafe, false);
});

test('prior-submission-signals-are-never-reload-safe', async () => {
  const delivery = (overrides = {}) => ({ participantId: 'p1', name: 'kim', status: 'WAITING', ...overrides });
  const cases = [
    // Core submission signals (original shared predicate — smsTextReloadSafe
    // still uses exactly this set, unchanged).
    { attempts: 1 },
    { providerSubmission: { id: 'prior' } },
    { providerGroupId: 'prior' },
    { deliveryUnconfirmed: true },
    { genericSubmissionUnconfirmed: true },
    { genericAttemptActive: true },
    { dispatchedAt: new Date().toISOString() },
    { acceptedCount: 1 },
    { deliveries: [delivery({ status: 'SENT' })] },
    { deliveries: [delivery({ solapiMessageId: 'supplier-1' })] },
    { deliveries: [delivery({ providerMessageId: 'supplier-1' })] },
    { deliveries: [delivery({ sentType: 'SMS' })] },
    { deliveries: [delivery({ resultMatchUnconfirmed: true })] },
    { recipientIds: ['p1', 'p1'] },
    // Reservation-only additional evidence: the server writes these on real
    // sends, so a record carrying any of them is ineligible for the composer
    // shortcut even when the core submission flags were lost. The SMS
    // safe-reload path ignores this layer entirely.
    { genericTransport: true },
    { genericStopRequested: true },
    { dispatchBlockedReason: 'EVENT_ARCHIVED' },
    { providerKind: 'solapi' },
    { deliveredCount: 1 },
    { failedCount: 1 },
    { resolvedAt: new Date().toISOString() },
    { deliveries: [delivery({ providerId: 'supplier-1' })] },
    { deliveries: [delivery({ genericProviderResult: 'ACCEPTED' })] },
    { deliveries: [delivery({ genericProviderResult: 'UNKNOWN' })] },
    { deliveries: [delivery({ manualProviderReview: { outcome: 'ACCEPTED' } })] },
    { deliveries: [delivery({ error: null })] },
    { deliveries: [delivery({ error: 'earlier failure' })] },
    { deliveries: [delivery({ replacedFallback: true })] },
    { deliveries: [delivery({ receivedAt: new Date().toISOString() })] },
    { deliveries: [delivery({ statusCode: 200 })] },
  ];
  for (const change of cases) {
    const { stored } = await cancel(reservation(change));
    assert.equal(stored.status, 'CANCELLED', JSON.stringify(change));
    assert.equal(stored.reservationReloadSafe, false, JSON.stringify(change));
    assert.notEqual(stored.smsTextReloadSafe, true, 'smsText contract unchanged on ineligible cancellations');
  }
});

// A contradictory record passes the original SMS predicate yet is still
// denied the composer shortcut: separation of the two predicates. The SMS
// guard only inspects recipient/text consistency (providerKind:'solapi' is
// unrelated to the stored contradiction), so the reservation layer alone
// decides the shortcut.
test('sms-predicate-fires-while-reservation-marker-denied', async () => {
  const { stored } = await cancel(reservation({
    body: '{{이름}}님 안내 🎉',
    genericTransport: true,
  }), { messaging: { provider: 'solapi' } });
  assert.equal(stored.reservationReloadSafe, false, 'reservation layer denies contradictory evidence');
  assert.equal(stored.smsTextReloadSafe, true, 'original SMS predicate unchanged');
  assert.equal(stored.smsTextProblemCount, 1);
  assert.equal(stored.smsTextProblemField, 'body');
});

test('persisted-cancel-receipt-carries-the-field', async () => {
  // domain.execute persists result.body as the command receipt and replays
  // it verbatim; simulate that persistence round-trip with JSON.
  const { stored } = await cancel(reservation());
  assert.equal(stored.reservationReloadSafe, true);
  const persisted = JSON.parse(JSON.stringify({ command: 'message.cancel', response: { message: stored } }));
  assert.equal(persisted.response.message.reservationReloadSafe, true, 'persisted receipt keeps the field');
  assert.deepEqual(JSON.parse(JSON.stringify(persisted)).response.message, persisted.response.message, 'receipt replays verbatim');
});

test('existing-cancelled-history-gains-no-flag', async () => {
  const old = reservation({ status: 'CANCELLED' });
  assert.equal('reservationReloadSafe' in old, false);
  // followEventDate is the other path that cancels without operator review.
  const workspace = { messages: [reservation({ scheduleAnchor: { kind: 'EVENT_DATE', days: 1, time: '18:00' } })] };
  const moved = followEventDate(workspace, '2020-01-01', { now: Date.now() });
  assert.equal(moved.cancelled, 1);
  assert.equal('reservationReloadSafe' in workspace.messages[0], false, 'no historical inference');
});

test('historical-projection-leaves-legacy-records-untouched', () => {
  // Legacy stored rows carry no flag; the read projection must not invent
  // one. operatorMessageLookup is the exact mapper server/state.js applies
  // to stored messages on every operator read.
  const legacy = reservation({ status: 'SENT' });
  delete legacy.reservationReloadSafe;
  const projected = operatorMessageLookup(structuredClone(legacy));
  assert.equal('reservationReloadSafe' in projected, false, 'projection never adds the field');
  const cancelledLegacy = reservation({ status: 'CANCELLED' });
  assert.equal('reservationReloadSafe' in operatorMessageLookup(structuredClone(cancelledLegacy)), false);
});

test('projection-preserves-the-field', () => {
  const stored = reservation({ status: 'CANCELLED', reservationReloadSafe: true });
  assert.equal(operatorMessageLookup(stored).reservationReloadSafe, true);
  const negative = reservation({ status: 'CANCELLED', reservationReloadSafe: false });
  assert.equal(operatorMessageLookup(negative).reservationReloadSafe, false);
});

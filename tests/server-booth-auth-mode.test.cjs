'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { boothAuthMode, parseAuthModeInput, boothVisitorStats } = require('../server/booth-modes');
const { boothHooksForTest } = require('../server/commands/operations');
const { normalizeWorkspace } = require('../server/state');

const { updateBooth, visitBooth } = boothHooksForTest;
const EVENT = { id: 'ev-a', stage: 'LIVE', features: ['stamp'] };

function workspaceOf(extra = {}) {
  return {
    stampMode: 'STAFF',
    booths: [
      { id: 'b-self', name: '셀프 부스', zone: 'A', status: 'OPEN', capacity: 0, limit: 1, used: 0, authMode: 'SELF', ticketKind: 'NONE', ticketQty: 1 },
      { id: 'b-default', name: '기본 부스', zone: 'B', status: 'OPEN', capacity: 0, limit: 1, used: 0, ticketKind: 'NONE', ticketQty: 1 },
    ],
    participants: [{
      id: 'p1', name: '가', ticket: 'ET:ev-a:T-ticketone', status: 'APPROVED', paymentStatus: 'FREE', inside: true,
      ticketExpiresAt: new Date(Date.now() + 86400000).toISOString(),
    }],
    visits: [],
    ...extra,
  };
}

function status(fn) {
  try { fn(); } catch (error) { return error.status ?? error.statusCode ?? String(error.message); }
  return 0;
}

test('booth auth mode: own value wins, otherwise the event default', () => {
  const ws = workspaceOf();
  assert.equal(boothAuthMode(ws, ws.booths[0]), 'SELF');
  assert.equal(boothAuthMode(ws, ws.booths[1]), 'STAFF');
  assert.equal(parseAuthModeInput('inherit'), '');
  assert.equal(parseAuthModeInput('staff'), 'STAFF');
  assert.equal(parseAuthModeInput('QR'), null);
});

test('staff visit is refused on a SELF booth and guest scan is refused on a STAFF booth', () => {
  const ws = workspaceOf();
  assert.equal(status(() => visitBooth(ws, EVENT, { id: 'op' }, { boothId: 'b-self', ticket: 'ET:ev-a:T-ticketone' }, null, 'now', 'c1', '')), 409);
  assert.equal(status(() => visitBooth(ws, EVENT, { id: 'p1' }, { code: 'ET:BOOTH:ev-a:b-default' }, null, 'now', 'c2', 'ET:ev-a:T-ticketone')), 409);
  const ok = visitBooth(ws, EVENT, { id: 'op' }, { boothId: 'b-default', ticket: 'ET:ev-a:T-ticketone' }, null, 'now', 'c3', '');
  assert.equal(ok.status, 201);
  assert.equal(ws.visits[0].mode, 'STAFF');
});

test('negative: another event booth code and an unknown booth never record a visit', () => {
  const ws = workspaceOf();
  assert.equal(status(() => visitBooth(ws, EVENT, { id: 'p1' }, { code: 'ET:BOOTH:ev-other:b-self' }, null, 'now', 'c4', 'ET:ev-a:T-ticketone')), 400);
  assert.equal(status(() => visitBooth(ws, EVENT, { id: 'p1' }, { code: 'ET:BOOTH:ev-a:nope' }, null, 'now', 'c5', 'ET:ev-a:T-ticketone')), 404);
  assert.equal(ws.visits.length, 0);
});

test('updateBooth sets, clears and rejects the per-booth mode, and locks it once visited', () => {
  const ws = workspaceOf();
  const base = { id: 'b-default', name: '기본 부스', zone: 'B', status: 'OPEN', capacity: 0, limit: 1 };
  assert.equal(updateBooth(ws, EVENT, { ...base, authMode: 'SELF' }).body.booth.authMode, 'SELF');
  assert.equal(updateBooth(ws, EVENT, { ...base, authMode: '' }).body.booth.authMode, undefined);
  assert.equal(status(() => updateBooth(ws, EVENT, { ...base, authMode: 'QR' })), 400);
  ws.booths[1].authMode = 'STAFF';
  visitBooth(ws, EVENT, { id: 'op' }, { boothId: 'b-default', ticket: 'ET:ev-a:T-ticketone' }, null, 'now', 'c6', '');
  assert.equal(status(() => updateBooth(ws, EVENT, { ...base, authMode: 'SELF' })), 409);
  // Omitting the field keeps the stored value.
  assert.equal(updateBooth(ws, EVENT, { ...base, name: '이름 변경' }).body.booth.authMode, 'STAFF');
});

test('visitor stats count distinct participants and ignore corrected or foreign-booth visits', () => {
  const ws = workspaceOf({ visits: [
    { id: 'v1', boothId: 'b-self', participantId: 'p1' },
    { id: 'v2', boothId: 'b-default', participantId: 'p1' },
    { id: 'v3', boothId: 'b-default', participantId: 'p2' },
    { id: 'v4', boothId: 'b-default', participantId: 'p3', corrected: true },
    { id: 'v5', boothId: 'b-elsewhere', participantId: 'p9' },
  ] });
  const stats = boothVisitorStats(ws);
  assert.equal(stats.total, 2);
  assert.deepEqual(stats.byBooth, { 'b-self': 1, 'b-default': 2 });
  assert.equal(typeof normalizeWorkspace, 'function');
});

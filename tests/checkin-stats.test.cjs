'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { checkinStats, parseBoundary } = require('../apps/web/lib/checkin-stats.cjs');

const workspace = (checks) => ({
  participants: [{ id: 'a', status: 'APPROVED', inside: true, everIn: true }, { id: 'b', status: 'APPROVED', inside: true, everIn: true }],
  desks: [{ id: 'in', name: '입구', action: 'IN' }],
  checks,
});
const check = (id, participantId, at) => ({ id, participantId, action: 'IN', deskId: 'in', at, corrected: false });

test('hour buckets follow Korea time: 23:59 and 00:00 KST are different hours and days', () => {
  // 14:59Z = 23:59 KST (day 1); 15:00Z = 00:00 KST (day 2).
  const stats = checkinStats(workspace([check('1', 'a', '2026-12-01T14:59:59.000Z'), check('2', 'b', '2026-12-01T15:00:00.000Z')]));
  assert.deepEqual(stats.hourly.map((h) => h.hour), ['2026-12-01T23:00+09:00', '2026-12-02T00:00+09:00']);
  const second = checkinStats(workspace([check('1', 'a', '2026-12-01T14:59:59.000Z'), check('2', 'b', '2026-12-01T15:00:00.000Z')]), { from: '2026-12-02', to: '2026-12-02' });
  assert.equal(second.inCount, 1, 'a date-only boundary is a KST day');
});

test('a check without a readable time is counted and shown in its own hourly row', () => {
  const stats = checkinStats(workspace([check('1', 'a', ''), check('2', 'b', '2026-12-01T01:00:00.000Z')]));
  assert.equal(stats.inCount, 2);
  assert.deepEqual(stats.hourly.map((h) => [h.hour, h.in]), [['2026-12-01T10:00+09:00', 1], ['unknown', 1]]);
});

test('boundaries are strict', () => {
  for (const bad of ['2026-02-30', '2026-13-01', '2026-1-1', '20261201', '2026-12-01T10:00', '2026-12-01 10:00:00+09:00', 'x']) {
    assert.ok(Number.isNaN(parseBoundary(bad, false)), bad);
  }
  assert.equal(parseBoundary('', false), null);
  assert.equal(parseBoundary('2026-12-01', false), Date.parse('2026-12-01T00:00:00+09:00'));
  assert.equal(parseBoundary('2026-12-01', true), Date.parse('2026-12-02T00:00:00+09:00') - 1);
  assert.equal(parseBoundary('2026-12-01T10:00:00Z', false), Date.parse('2026-12-01T10:00:00Z'));
});

test('population excludes revoked, erased and cancelled approved registrations', () => {
  const people = ['ok', 'rev', 'era', 'can'].map((id) => ({ id, status: 'APPROVED', inside: false, everIn: false }));
  people[1].revoked = true; people[2].erased = true; people[3].cancelled = true;
  assert.equal(checkinStats({ participants: people, desks: [], checks: [] }).total, 1);
});

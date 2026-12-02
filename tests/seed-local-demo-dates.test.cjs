'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const seed = require('../scripts/seed-local-demo.cjs');

const DAY_MS = 86400000;

test('target dates follow today: A today, B +11 days, C the 8th of next month, D -17 days', () => {
  assert.deepEqual(seed.targetDates('2026-12-01'), { a: '2026-12-01', b: '2026-12-12', c: '2027-01-08', d: '2026-11-14' });
  assert.deepEqual(seed.targetDates('2026-12-02'), { a: '2026-12-02', b: '2026-12-13', c: '2027-01-08', d: '2026-11-15' });
  assert.deepEqual(seed.targetDates('2027-01-31'), { a: '2027-01-31', b: '2027-02-11', c: '2027-02-08', d: '2027-01-14' });
  assert.deepEqual(seed.targetDates('2028-02-20'), { a: '2028-02-20', b: '2028-03-02', c: '2028-03-08', d: '2028-02-03' });
});

test('the demo events stay at their first-seeded dates when today is the seed day', () => {
  const dates = seed.targetDates('2026-12-01');
  for (const key of ['a', 'b', 'c', 'd']) assert.equal(dates[key], seed.DEMO_EVENTS[key].date, key);
});

test('a live session is always running at the given minute, and the sessions never overlap', () => {
  for (let minute = 15; minute <= 23 * 60 + 14; minute += 1) {
    const plan = seed.planLiveSessions(minute);
    assert.ok(plan, `a plan exists at minute ${minute}`);
    const mark = `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
    const live = plan.slots.filter((slot) => slot.start <= mark && mark < slot.end);
    assert.equal(live.length, 1, `exactly one live session at ${mark}`);
    assert.equal(plan.slots.indexOf(live[0]), plan.liveIndex);
    assert.ok(plan.window.start <= '09:00' && plan.window.end >= '23:30', `${mark} the event time is at least 09:00-23:30`);
    plan.slots.forEach((slot, i) => {
      assert.ok(plan.window.start <= slot.start && slot.end <= plan.window.end, `${mark} slot ${i} inside the event time ${plan.window.start}-${plan.window.end}`);
      assert.ok(slot.start < slot.end && slot.end <= '23:59', `${mark} slot ${i} inside the day`);
      if (i > 0) assert.ok(plan.slots[i - 1].end < slot.start, `${mark} slot ${i} starts after the previous one ends`);
    });
  }
});

test('no plan only in the first minutes after midnight and the last of the day', () => {
  assert.equal(seed.planLiveSessions(5), null);
  assert.equal(seed.planLiveSessions(23 * 60 + 40), null);
});

test('shiftWorkspace moves story timestamps inside the window and nothing else', () => {
  const from = Date.parse('2026-11-10T00:00:00+09:00');
  const to = Date.parse('2026-12-02T00:00:00+09:00');
  const workspace = {
    checks: [{ id: 'c1', at: '2026-12-01T01:00:00.000Z' }],
    messages: [{ scheduled: '2026-12-01T10:00:00+09:00', deliveries: [{ at: '2026-11-30T07:00:00.000Z' }] }],
    participants: [{ createdAt: '2026-11-12T00:00:00.000Z', ticketExpiresAt: '2026-12-01T00:00:00.000Z' }],
    audit: [{ at: '2026-12-05T00:00:00.000Z' }, { at: '2026-11-09T14:59:59.000Z' }],
    program: [{ date: '2026-12-01' }],
    reports: [{ snapshot: { event: { date: '2026-11-20' }, capturedAt: '2026-12-01T11:00:00.000Z' } }],
  };
  const moved = seed.shiftWorkspace(workspace, { shiftMs: 2 * DAY_MS, fromMs: from, toMs: to });
  assert.equal(moved, 6);
  assert.equal(workspace.checks[0].at, '2026-12-03T01:00:00.000Z');
  assert.equal(workspace.messages[0].scheduled, '2026-12-03T10:00:00+09:00');
  assert.equal(workspace.messages[0].deliveries[0].at, '2026-12-02T07:00:00.000Z');
  assert.equal(workspace.participants[0].createdAt, '2026-11-14T00:00:00.000Z');
  assert.equal(workspace.participants[0].ticketExpiresAt, '2026-12-01T00:00:00.000Z', 'ticket expiry belongs to the API');
  assert.equal(workspace.audit[0].at, '2026-12-05T00:00:00.000Z', 'after the window');
  assert.equal(workspace.audit[1].at, '2026-11-09T14:59:59.000Z', 'before the window');
  assert.equal(workspace.program[0].date, '2026-12-01', 'the schedule is moved by program.save');
  assert.equal(workspace.reports[0].snapshot.event.date, '2026-11-22', 'plain dates move inside a report snapshot');
  assert.equal(workspace.reports[0].snapshot.capturedAt, '2026-12-03T11:00:00.000Z');
});

test('shifting forward and back restores the original timestamps', () => {
  const make = () => ({ checks: [{ at: '2026-12-01T01:00:00.000Z' }], messages: [{ scheduled: '2026-12-11T10:00:00+09:00' }] });
  const workspace = make();
  const window = { fromMs: Date.parse('2026-11-01T00:00:00+09:00'), toMs: Date.parse('2026-12-20T00:00:00+09:00') };
  seed.shiftWorkspace(workspace, { shiftMs: 3 * DAY_MS, ...window });
  seed.shiftWorkspace(workspace, { shiftMs: -3 * DAY_MS, fromMs: window.fromMs + 3 * DAY_MS, toMs: window.toMs + 3 * DAY_MS });
  assert.deepEqual(workspace, make());
});

test('the script refuses a database or API that is not on this machine', () => {
  const script = path.join(__dirname, '..', 'scripts', 'seed-local-demo.cjs');
  for (const env of [
    { DATABASE_URL: 'postgresql://u:p@db.example.com:5432/x', SEED_API: 'http://127.0.0.1:8776' },
    { DATABASE_URL: 'postgresql://u:p@127.0.0.1:5432/x', SEED_API: 'https://eventouch.example.com' },
  ]) {
    const result = spawnSync(process.execPath, [script, '--refresh-dates'], {
      env: { PATH: process.env.PATH, SEED_EMAIL: 'a@example.com', SEED_PASSWORD: 'x', ...env }, encoding: 'utf8',
    });
    assert.equal(result.status, 2);
    assert.match(result.stderr, /must point at 127\.0\.0\.1 or localhost/);
  }
});

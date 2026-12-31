'use strict';

// V3.3 U5 (2026-12-02): 행사 설정 and 참가자 › 참가 접수 both send event.basics.save, so one lib reads the basics and builds the
// payload (apps/web/lib/event-basics-payload.ts), and one lib names 양식 게시 (apps/web/lib/form-publish-label.ts).
// Pure functions: node loads the .ts modules directly.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readBasics } = require('../apps/web/lib/event-basics-payload.ts');
const { countFormChanges } = require('../apps/web/lib/form-publish-label.ts');

const event = { id: 'e1', name: '합성 행사', slug: 'synthetic-event', clientId: 'client-1', date: '2027-01-16', start: '10:00', end: '17:30', capacity: 200, format: 'hybrid', stage: 'READY' };
const workspace = { price: 5000, approvalRequired: false, allowReentry: true, verificationRequired: true };

test('readBasics mirrors the stored values and defaults', () => {
  assert.deepEqual(readBasics(event, workspace), {
    name: '합성 행사', slug: 'synthetic-event', clientId: 'client-1', date: '2027-01-16', start: '10:00', end: '17:30', capacity: '200',
    price: '5000', format: 'hybrid', approvalRequired: false, allowReentry: true, verificationRequired: true,
  });
  const bare = readBasics({}, {});
  assert.equal(bare.start, '09:00'); assert.equal(bare.end, '18:00'); assert.equal(bare.capacity, '0');
  assert.equal(bare.allowReentry, true, 'reentry is on unless stored off');
  assert.equal(bare.approvalRequired, false, 'a new event starts with automatic confirmation');
  assert.equal(bare.verificationRequired, false);
  assert.equal(readBasics({ format: 'carrier-pigeon' }, {}).format, '', 'an unknown format is unspecified');
});

test('countFormChanges: added, removed, edited and reordered fields against the published form', () => {
  const f = (id, label = id, extra = {}) => ({ id, label, type: 'text', required: false, options: [], ...extra });
  const published = [f('name'), f('phone'), f('company')];
  assert.equal(countFormChanges(published, published), 0, 'no change');
  assert.equal(countFormChanges([...published, f('meal')], published), 1, 'one added');
  assert.equal(countFormChanges([f('name'), f('phone')], published), 1, 'one removed');
  assert.equal(countFormChanges([f('name'), f('phone'), f('company', '소속 기관')], published), 1, 'one edited');
  assert.equal(countFormChanges([f('name'), f('phone'), f('company', 'company', { required: true })], published), 1, 'required flag counts');
  assert.equal(countFormChanges([f('name'), f('company'), f('phone')], published), 1, 'a reorder counts once');
  assert.equal(countFormChanges([f('name', '이름'), f('phone'), f('meal'), f('company')], published), 2, 'one edited + one added, the shared order is unchanged');
  assert.equal(countFormChanges(published, null), null, 'unknown published form');
  assert.equal(countFormChanges([f('a', 'a', { options: ['x'] })], [f('a', 'a', { options: ['y'] })]), 1, 'options count');
});


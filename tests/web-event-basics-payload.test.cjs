'use strict';

// V3.3 U5 (2026-12-02): 행사 설정 and 참가자 › 신청 및 접수 both send event.basics.save, so one lib reads the basics and builds the
// payload (apps/web/lib/event-basics-payload.ts), and one lib names 양식 게시 (apps/web/lib/form-publish-label.ts).
// Pure functions: node loads the .ts modules directly.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readBasics, capacityToSave, basicsPayload, basicsSavePayload, intakePolicySavePayload, CAPACITY_MESSAGE } = require('../apps/web/lib/event-basics-payload.ts');
const { formPublishLabel, countFormChanges, ENDED_PUBLISH_REASON } = require('../apps/web/lib/form-publish-label.ts');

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

test('the policy payload changes only the policy: every other value is the loaded one, there is no stage key', () => {
  const saved = readBasics(event, workspace);
  const payload = intakePolicySavePayload(saved, { capacity: '50', approvalRequired: true, allowReentry: false, verificationRequired: true });
  assert.ok(payload);
  for (const key of ['name', 'slug', 'clientId', 'date', 'start', 'end', 'format']) assert.equal(payload[key], saved[key], `${key} is sent as loaded`);
  assert.equal(payload.price, 5000, 'the stored price travels verbatim');
  assert.equal(payload.capacity, 50);
  assert.equal(payload.approvalRequired, true);
  assert.equal(payload.allowReentry, false);
  assert.equal(payload.verificationRequired, true, '연락처 인증 is kept (it is not lost when another policy part changes)');
  assert.equal(Object.hasOwn(payload, 'stage'), false, 'a policy save never carries a stage');
  assert.deepEqual(payload.expectedBasics, basicsPayload(saved), 'the concurrency baseline is the saved basics');
  assert.equal(payload.expectedBasics.capacity, 200);
  assert.equal(payload.expectedBasics.approvalRequired, false);
  assert.equal(Object.hasOwn(payload.expectedBasics, 'stage'), false);
});

test('an unchanged policy sends the saved policy and an untouched odd capacity never blocks the save', () => {
  const saved = readBasics({ ...event, capacity: 12.5 }, workspace);
  const same = intakePolicySavePayload(saved, { capacity: saved.capacity, approvalRequired: saved.approvalRequired, allowReentry: saved.allowReentry, verificationRequired: saved.verificationRequired });
  assert.equal(same.capacity, 12.5);
  assert.deepEqual({ ...same, expectedBasics: undefined }, { ...basicsSavePayload(saved, saved, 12.5), expectedBasics: undefined });
});

test('a bad capacity box yields no payload (0 is 제한 없음, never the stand-in for a typo)', () => {
  const saved = readBasics(event, workspace);
  const policy = { capacity: '', approvalRequired: false, allowReentry: true, verificationRequired: true };
  for (const capacity of ['', '  ', 'abc', '-1', '1.5', '10000001', '9'.repeat(30)]) assert.equal(intakePolicySavePayload(saved, { ...policy, capacity }), null, `"${capacity}"`);
  assert.equal(intakePolicySavePayload(saved, { ...policy, capacity: '0' }).capacity, 0);
  assert.equal(capacityToSave('0', '200'), 0);
  assert.match(CAPACITY_MESSAGE, /1천만/);
});

test('form publish label table: five rows, per stage, intake state and change', () => {
  const label = (stage, registrationOpen, hasChanges) => formPublishLabel({ stage, registrationOpen, hasChanges });
  // DRAFT, intake not waiting: the label is 양식 게시 with or without a change.
  for (const hasChanges of [false, true]) assert.deepEqual(label('DRAFT', false, hasChanges), { label: '양식 게시', disabled: false, reason: null });
  // DRAFT, published and waiting: 양식 게시 / 변경 게시.
  assert.equal(label('DRAFT', true, false).label, '양식 게시');
  assert.equal(label('DRAFT', true, true).label, '변경 게시');
  // READY/LIVE, intake open: 양식 다시 게시 / 변경 게시.
  for (const stage of ['READY', 'LIVE']) {
    assert.equal(label(stage, true, false).label, '양식 다시 게시');
    assert.equal(label(stage, true, true).label, '변경 게시');
    // READY/LIVE, intake closed: publishing opens it again, with or without a change.
    for (const hasChanges of [false, true]) assert.equal(label(stage, false, hasChanges).label, '양식 게시·접수 열기');
  }
  // ENDED: disabled with the reason, whatever else is true.
  for (const open of [false, true]) for (const hasChanges of [false, true]) {
    const ended = label('ENDED', open, hasChanges);
    assert.equal(ended.disabled, true);
    assert.equal(ended.reason, '종료된 행사에서는 양식을 게시할 수 없습니다. 접수를 닫은 뒤 보관하세요.');
    assert.equal(ended.reason, ENDED_PUBLISH_REASON);
  }
  assert.equal(label('ready', false, false).label, '양식 게시·접수 열기', 'the stage is read case-insensitively');
  for (const stage of ['DRAFT', 'READY', 'LIVE']) assert.equal(label(stage, true, true).disabled, false);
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

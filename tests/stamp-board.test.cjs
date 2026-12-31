'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require(path.join(__dirname, '../apps/web/node_modules/typescript'));

const source = fs.readFileSync(path.join(__dirname, '../apps/web/lib/stamp-board.ts'), 'utf8');
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
const exportsObject = {};
vm.runInNewContext(js, { exports: exportsObject, Math, Number });
const { stampChipFor, stampSlotLabel, stampAlertFor, stampUnavailableMessage, MAX_SLOTS_PER_BOOTH } = exportsObject;
// vm arrays belong to another realm; compare plain copies.
const buildStampBoard = (...args) => JSON.parse(JSON.stringify(exportsObject.buildStampBoard(...args)));

const booth = (id, limit, extra = {}) => ({ id, name: `부스 ${id}`, limit, ticketKind: 'NONE', ...extra });

test('slots follow booth order with one slot per per-person stamp', () => {
  const slots = buildStampBoard([booth('a', 2), booth('b', 1), booth('c', 3)], { a: 1, c: 3 }, () => '운영 중');
  assert.deepEqual(slots.map((s) => s.key), ['a:1', 'a:2', 'b:1', 'c:1', 'c:2', 'c:3']);
  assert.deepEqual(slots.map((s) => s.earned), [true, false, false, true, true, true]);
  assert.deepEqual(slots.filter((s) => s.first).map((s) => s.boothId), ['a', 'b', 'c']);
});

test('visits fill a booth in order and never beyond its limit', () => {
  const slots = buildStampBoard([booth('a', 2)], { a: 9 }, () => '운영 중');
  assert.deepEqual(slots.map((s) => s.earned), [true, true]);
  assert.deepEqual(buildStampBoard([booth('a', 2)], { a: -1 }, () => '운영 중').map((s) => s.earned), [false, false]);
});

test('a booth that takes tickets has its 1인 횟수 of slots like any other; no booths means an empty board', () => {
  const slots = buildStampBoard([booth('g', 3, { ticketKind: 'DECREASE' }), booth('a', 1, { ticketKind: 'INCREASE' })], { g: 2 }, () => '운영 중');
  assert.deepEqual(slots.map((s) => [s.boothId, s.earned]), [['g', true], ['g', true], ['g', false], ['a', false]]);
  assert.deepEqual(buildStampBoard([], {}, () => '운영 중'), []);
  assert.equal(buildStampBoard([booth('a', 0)], {}, () => '운영 중').length, 1);
});

test('only unearned slots carry a chip and it follows the operating status', () => {
  const status = { a: '운영 중', b: '운영 예정', c: '수량 소진' };
  const slots = buildStampBoard([booth('a', 2), booth('b', 1), booth('c', 1)], { a: 1 }, (b) => status[b.id]);
  assert.equal(slots[0].chip, null);
  assert.deepEqual(slots.map((s) => s.chip && s.chip.label), [null, '진행중', '대기중', '종료']);
});

test('chip mapping covers every operating status', () => {
  const label = (s) => stampChipFor(s).label;
  for (const s of ['운영 중', '인증 시 시간 확인']) assert.equal(label(s), '진행중');
  for (const s of ['운영 예정', '운영 대기']) assert.equal(label(s), '대기중');
  for (const s of ['운영 종료', '수량 소진']) assert.equal(label(s), '종료');
  for (const s of ['상태 확인 필요', '운영 시간 확인 필요', '']) assert.equal(label(s), '확인중');
});

test('image id and spoken label travel with the slot', () => {
  const [first, second] = buildStampBoard([booth('a', 2, { stampImageId: 'f1', name: '긴 이름 부스' })], { a: 1 }, () => '운영 중');
  assert.equal(first.imageId, 'f1');
  assert.equal(stampSlotLabel(first), '긴 이름 부스 스탬프 1/2, 획득함');
  assert.equal(stampSlotLabel(second), '긴 이름 부스 스탬프 2/2, 미획득, 진행중');
});

test('server refusals map to the alert modals by the server reason, not by a guess', () => {
  assert.equal(stampAlertFor('BOOTH_LIMIT_REACHED'), 'limit');
  for (const reason of ['CLOSED', 'ENDED', 'SOLD_OUT']) assert.equal(stampAlertFor('BOOTH_UNAVAILABLE', reason), 'ended', reason);
  for (const reason of ['WAITING', 'NOT_STARTED', 'INVALID_HOURS', undefined, 'OTHER']) assert.equal(stampAlertFor('BOOTH_UNAVAILABLE', reason), null, String(reason));
  assert.equal(stampAlertFor('TICKET_INSUFFICIENT'), null);
  assert.equal(stampAlertFor(undefined, 'CLOSED'), null);
});

test('inline copy for a booth that has not started or has unreadable hours', () => {
  assert.equal(stampUnavailableMessage('BOOTH_UNAVAILABLE', 'WAITING'), '지금은 운영 대기 중인 부스입니다.');
  assert.equal(stampUnavailableMessage('BOOTH_UNAVAILABLE', 'WAITING', '운영 준비 중'), '아직 운영 전인 부스입니다.');
  assert.equal(stampUnavailableMessage('BOOTH_UNAVAILABLE', 'NOT_STARTED'), '아직 운영 전인 부스입니다.');
  assert.equal(stampUnavailableMessage('BOOTH_UNAVAILABLE', 'INVALID_HOURS'), '운영 시간을 확인할 수 없습니다. 현장 스태프에게 문의하세요.');
  assert.equal(stampUnavailableMessage('BOOTH_UNAVAILABLE', 'CLOSED'), null);
  assert.equal(stampUnavailableMessage('BOOTH_LIMIT_REACHED', 'WAITING'), null);
});

test('a huge per-person count renders one compact slot, never thousands', () => {
  for (const limit of [MAX_SLOTS_PER_BOOTH + 1, 999, 100000]) {
    const slots = buildStampBoard([booth('a', limit), booth('b', 2)], { a: 7 }, () => '운영 중');
    assert.equal(slots.length, 3, `limit ${limit}`);
    assert.deepEqual(slots[0].compact, { count: 7, limit });
    assert.equal(slots[0].earned, true);
    assert.equal(slots[0].first, true);
    assert.equal(stampSlotLabel(slots[0]), `부스 a 스탬프 7/${limit}, 획득 7개, 진행중`);
  }
  assert.equal(buildStampBoard([booth('a', 100000)], { a: 0 }, () => '운영 중')[0].earned, false);
  assert.equal(buildStampBoard([booth('a', 100000)], { a: 5e9 }, () => '운영 중')[0].compact.count, 100000);
  assert.equal(buildStampBoard([booth('a', MAX_SLOTS_PER_BOOTH)], {}, () => '운영 중').length, MAX_SLOTS_PER_BOOTH);
});

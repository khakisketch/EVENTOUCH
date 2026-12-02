'use strict';

// W11 (2026-12-02): one verdict for how the saved draft stands against the published form, and what each screen offers for it.
// 참가 접수 (summary link, 「접수 열기」) and 행사 페이지 › 신청 양식 (pill, publish button) read the same pure functions.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const lib = require('../apps/web/lib/form-publish-label.ts');

const f = (id, label = id, extra = {}) => ({ id, label, type: 'text', required: false, ...extra });
const NAME = f('name', '이름'), PHONE = f('phone', '연락처'), MEAL = f('meal', '식사');
const draft = [NAME, PHONE];

function sync(over) {
  return lib.formSyncState({ fields: draft, publishedFields: draft, formVersion: 3, publishedVersion: 3, ...over });
}

test('verdict: unpublished, unreadable, changed (items or version only) and same', () => {
  assert.deepEqual(sync({ publishedVersion: 0, publishedFields: [], formVersion: 1 }), { state: 'unpublished', changes: null });
  assert.deepEqual(sync({ publishedFields: null }), { state: 'unreadable', changes: null });
  assert.deepEqual(sync({ fields: [...draft, MEAL] }), { state: 'changed', changes: 1 });
  assert.deepEqual(sync({ formVersion: 4 }), { state: 'changed', changes: null }, 'a newer draft version with identical items is still a change');
  assert.deepEqual(sync({}), { state: 'same', changes: 0 });
  // An old record with published items [] and a published version: the items count as added on both screens.
  assert.deepEqual(sync({ publishedFields: [] }), { state: 'changed', changes: 2 });
});

test('summary link words and the 신청 양식 pill follow the verdict', () => {
  assert.equal(lib.formSummaryLink(sync({}), 2), '신청 양식 2개 항목 · 게시본과 같음 ›');
  assert.equal(lib.formSummaryLink(sync({ fields: [...draft, MEAL] }), 3), '신청 양식 3개 항목 · 변경 1건 (게시 전) ›');
  assert.equal(lib.formSummaryLink(sync({ formVersion: 4 }), 2), '신청 양식 2개 항목 · 변경 있음 (게시 전) ›');
  assert.equal(lib.formSummaryLink(sync({ publishedVersion: 0, publishedFields: [] }), 2), '신청 양식 2개 항목 · 아직 게시 전 ›');
  assert.equal(lib.formSummaryLink(sync({ publishedFields: null }), 2), '신청 양식 2개 항목 · 게시본 확인 필요 ›');
  assert.deepEqual(lib.formSyncPill(sync({}), false), { tone: 'ok', text: '게시된 양식과 같음' });
  assert.deepEqual(lib.formSyncPill(sync({}), true), { tone: 'wait', text: '게시 안 된 변경 있음' }, 'an edited consent notice is a pending change');
  assert.deepEqual(lib.formSyncPill(sync({ fields: [...draft, MEAL] }), false), { tone: 'wait', text: '게시 안 된 변경 있음' });
  assert.deepEqual(lib.formSyncPill(sync({ publishedFields: null }), false), { tone: 'wait', text: '게시본 확인 필요' }, 'an unreadable copy is never 「같음」');
  assert.deepEqual(lib.formSyncPill(sync({ publishedVersion: 0, publishedFields: [] }), false), { tone: 'wait', text: '아직 게시 전' });
});

// stage x intake x verdict: what 신청 양식 offers (publishing lives only there) and what 참가 접수 offers (the open).
const CASES = [
  // [stage, registrationOpen, verdict override, publish offered on 신청 양식, 「접수 열기」 on 참가 접수]
  ['LIVE', true, {}, false, false],
  ['LIVE', true, { fields: [...draft, MEAL] }, true, false],
  ['LIVE', true, { publishedFields: null }, true, false],
  ['LIVE', false, {}, false, true],
  ['LIVE', false, { fields: [...draft, MEAL] }, true, true],
  ['READY', false, { publishedFields: null }, true, true],
  ['READY', true, {}, false, false],
  ['DRAFT', true, {}, false, false],
  ['DRAFT', true, { fields: [...draft, MEAL] }, true, false],
  // 기획 단계, published, no change, intake closed (행사 복제, 「게시 후 접수 닫기」): the publish still sets 접수 대기.
  ['DRAFT', false, {}, true, false],
  ['DRAFT', false, { publishedVersion: 0, publishedFields: [], formVersion: 1 }, true, false],
  ['ENDED', true, {}, false, false],
  ['ENDED', false, { fields: [...draft, MEAL] }, true, false],
];

test('what each screen offers by stage, intake state and verdict', () => {
  for (const [stage, registrationOpen, over, publishOffered, openOffered] of CASES) {
    const verdict = sync(over);
    const name = `${stage} open=${registrationOpen} ${JSON.stringify(over).slice(0, 40)}`;
    assert.equal(lib.formPublishOffered({ stage, registrationOpen, sync: verdict, consentDirty: false }), publishOffered, `publish on 신청 양식: ${name}`);
    assert.equal(lib.canOpenIntake({ stage, registrationOpen }), openOffered, `접수 열기 on 참가 접수: ${name}`);
  }
  assert.equal(lib.formPublishOffered({ stage: 'LIVE', registrationOpen: true, sync: sync({}), consentDirty: true }), true, 'an edited consent notice is something to publish');
});

test('ENDED keeps its lock and sentence in the label table, whatever the verdict', () => {
  for (const hasChanges of [false, true]) {
    const label = lib.formPublishLabel({ stage: 'ENDED', registrationOpen: true, hasChanges });
    assert.equal(label.disabled, true);
    assert.equal(label.reason, lib.ENDED_PUBLISH_REASON);
  }
});

test('success sentences by what the publish did', () => {
  assert.equal(lib.formPublishSuccessMessage({ stage: 'DRAFT', registrationOpen: false }), '양식을 게시했습니다. 진행 단계에서 운영 준비 단계로 전환하면 접수가 열립니다.');
  assert.equal(lib.formPublishSuccessMessage({ stage: 'DRAFT', registrationOpen: true }), '양식을 게시했습니다. 진행 단계에서 운영 준비 단계로 전환하면 접수가 열립니다.');
  assert.equal(lib.formPublishSuccessMessage({ stage: 'LIVE', registrationOpen: false }), '양식을 게시하고 접수를 열었습니다.');
  assert.equal(lib.formPublishSuccessMessage({ stage: 'READY', registrationOpen: false }), '양식을 게시하고 접수를 열었습니다.');
  assert.equal(lib.formPublishSuccessMessage({ stage: 'LIVE', registrationOpen: true }), '양식을 게시했습니다. 참가자 신청서에 적용됩니다.');
});

test('the label of the M1 state (기획, closed, published, unchanged) is 「양식 게시」', () => {
  assert.deepEqual(lib.formPublishLabel({ stage: 'DRAFT', registrationOpen: false, hasChanges: false }), { label: '양식 게시', disabled: false, reason: null });
});

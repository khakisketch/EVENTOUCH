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


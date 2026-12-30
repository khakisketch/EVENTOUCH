'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeHomeBlocks, validateHomeBlocks } = require('../server/attendee-home-blocks');

function fail(status, message, field) { const error = new Error(message); error.status = status; error.field = field; return error; }
const status = (fn) => { try { fn(); } catch (error) { return error.status; } return 0; };

test('nothing stored reads as the plan order with nothing hidden', () => {
  assert.deepEqual(normalizeHomeBlocks(undefined), { order: ['banner', 'info', 'program', 'venue', 'notice'], hidden: [], custom: [] });
  assert.deepEqual(normalizeHomeBlocks({ order: ['notice', 'banner'] }).order, ['notice', 'banner', 'info', 'program', 'venue']);
});

test('custom items join the order, junk keys and duplicate ids are dropped', () => {
  const value = normalizeHomeBlocks({
    order: ['custom:a', 'banner', 'bogus', 'custom:gone'],
    hidden: ['venue', 'custom:zzz'],
    custom: [{ id: 'a', title: '  주차   안내 ', body: '지하 2층' }, { id: 'a', title: '중복' }, { id: 'b!', title: '나쁜 id' }, { id: 'c', title: '' }],
  });
  assert.deepEqual(value.custom, [{ id: 'a', title: '주차 안내', body: '지하 2층' }]);
  assert.deepEqual(value.order, ['custom:a', 'banner', 'info', 'program', 'venue', 'notice']);
  assert.deepEqual(value.hidden, ['venue']);
});

test('validation: null resets, wrong shapes and oversize input are 400', () => {
  assert.deepEqual(validateHomeBlocks(null, fail).hidden, []);
  assert.equal(status(() => validateHomeBlocks('x', fail)), 400);
  assert.equal(status(() => validateHomeBlocks({ order: [], hidden: [] }, fail)), 400);
  const base = { order: ['banner', 'info', 'program', 'venue', 'notice'], hidden: [], custom: [] };
  assert.equal(status(() => validateHomeBlocks({ ...base, order: ['banner', 'banner'] }, fail)), 400);
  assert.equal(status(() => validateHomeBlocks({ ...base, order: ['custom:nope'] }, fail)), 400);
  assert.equal(status(() => validateHomeBlocks({ ...base, custom: [{ id: 'a', title: '' }] }, fail)), 400);
  assert.equal(status(() => validateHomeBlocks({ ...base, custom: [{ id: 'a', title: 'x'.repeat(41) }] }, fail)), 400);
  assert.equal(status(() => validateHomeBlocks({ ...base, custom: [{ id: 'a', title: 't', body: 'x'.repeat(301) }] }, fail)), 400);
  const many = Array.from({ length: 6 }, (_, i) => ({ id: `i${i}`, title: `t${i}` }));
  assert.equal(status(() => validateHomeBlocks({ ...base, custom: many }, fail)), 400);
  const ok = validateHomeBlocks({ ...base, order: ['custom:a', ...base.order], custom: [{ id: 'a', title: '안내', body: '' }] }, fail);
  assert.equal(ok.order[0], 'custom:a');
});

test('an item the operator wrote and switched off never leaves the server', () => {
  const { publicWorkspace } = require('../server/public-events');
  const { emptyWorkspace } = require('../server/state');
  const blocks = { order: ['custom:memo', 'banner', 'custom:park'], hidden: ['venue', 'custom:memo'], custom: [{ id: 'memo', title: '내부 메모', body: '대표님 도착 12시' }, { id: 'park', title: '주차 안내', body: '지하 2층' }] };
  const homeMenus = { order: [], hidden: [], programs: [], blocks };
  const shown = publicWorkspace({ ...emptyWorkspace(), pageExperience: { published: { homeMenus } } }, { id: 'e', features: [] }).pageExperience.published.homeMenus.blocks;
  assert.equal(JSON.stringify(shown).includes('memo') || JSON.stringify(shown).includes('대표님'), false);
  assert.deepEqual([shown.hidden, shown.custom.map((item) => item.id), shown.order.includes('custom:park')], [['venue'], ['park'], true]);
});

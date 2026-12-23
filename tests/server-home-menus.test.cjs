'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { startApiHarness, insertAccount, insertEvent, sessionCookie, requestJson, LEGACY_ORG } = require('./helpers/postgres-api-server.cjs');
const { emptyWorkspace } = require('../server/state');
let h, cookie;
const id = 'home-menu-fixture';
const idempotency = () => `menu-${randomUUID()}`;
const pageFields = { intro: '합성 행사 소개', showAnnouncements: true, showSchedule: true, showVenue: true, showPrograms: true, accent: '#E76D26' };
const command = (name, payload) => requestJson(h.baseUrl, `/api/events/${id}/commands`, { method: 'POST', cookie, body: { commandId: idempotency(), command: name, payload } });
before(async () => {
  h = await startApiHarness();
  await insertAccount(h.database, { id: 'menu-owner', role: 'AGENCY', name: '검증', email: 'menu@fixture.invalid', orgId: LEGACY_ORG });
  const workspace = emptyWorkspace();
  workspace.modules = [
    { id: 'public-module', type: 'qa', title: '공개 질문', status: 'OPEN', published: true },
    { id: 'private-module', type: 'qa', title: '비공개 질문', status: 'DRAFT', published: false },
    { id: 'disabled-module', type: 'survey', title: '꺼진 기능', status: 'OPEN', published: true },
  ];
  workspace.pageExperience = { draft: { ...pageFields, homeStyle: { backgroundColor: '#B9DEF0' } }, published: { ...pageFields }, draftVersion: 2, publishedVersion: 1 };
  await insertEvent(h.database, { id, slug: id, orgId: LEGACY_ORG, payload: { id, slug: id, name: '검증 행사', date: '2027-01-16', stage: 'LIVE', features: ['qa'] }, workspace });
  cookie = await sessionCookie(h, 'menu-owner');
});
after(async () => { if (h) await h.close(); });

// 2026-12-22: the block order, hidden blocks and text items of the home travel with the menus; a page that never saved them reads the default.
const DEFAULT_BLOCKS = { order: ['banner', 'info', 'program', 'venue', 'notice'], hidden: [], custom: [] };

test('menu settings are draft-only until publication and expose published enabled program IDs only', async () => {
  // 2026-12-16: a saved five-key order (from before the extra menus) keeps its sequence and each new key joins at its
  // canonical place beside its neighbours: quiz, qa and survey right after vote, photo, venue and board right after stamp.
  const menu = { order: ['lucky', 'notice', 'stamp', 'vote', 'roulette'], hidden: ['vote'], programs: ['public-module', 'private-module', 'disabled-module'] };
  const saved = await command('attendee.page.save', { ...pageFields, homeMenus: menu, expectedDraftVersion: 2 });
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  assert.deepEqual(saved.json.draft.homeMenus, { ...menu, order: ['lucky', 'notice', 'stamp', 'photo', 'venue', 'board', 'vote', 'quiz', 'qa', 'survey', 'roulette'], blocks: DEFAULT_BLOCKS });
  let publicRead = await requestJson(h.baseUrl, `/api/public/events/${id}`);
  assert.deepEqual(publicRead.json.workspace.pageExperience.published.homeMenus.hidden, [], 'draft changes do not change the published home');
  assert.equal((await command('attendee.page.publish', { expectedDraftVersion: 2 })).status, 409);
  assert.equal((await command('attendee.page.publish', { expectedDraftVersion: 3 })).status, 200);
  publicRead = await requestJson(h.baseUrl, `/api/public/events/${id}`);
  assert.deepEqual(publicRead.json.workspace.pageExperience.published.homeMenus.programs, ['public-module']);
  assert.deepEqual(publicRead.json.workspace.pageExperience.published.homeMenus.hidden, ['vote']);
  assert.equal(JSON.stringify(publicRead.json).includes('private-module'), false, 'unpublished program ids never project');
  const legacy = await command('attendee.page.save', { ...pageFields, expectedDraftVersion: 3 });
  assert.equal(legacy.status, 200);
  assert.deepEqual(legacy.json.draft.homeMenus, saved.json.draft.homeMenus, 'older clients that omit the field preserve it');
  assert.equal(legacy.json.draft.homeStyle.backgroundColor, '#B9DEF0', 'existing style is preserved');
});

test('invalid or duplicate menu IDs cannot hide ticket or application entries', async () => {
  for (const bad of [
    { order: ['notice', 'notice'], hidden: [], programs: [] },
    { order: ['notice'], hidden: ['qr'], programs: [] },
    { order: ['notice'], hidden: [], programs: ['https://outside.invalid'] },
    { order: ['notice'], hidden: ['program'], programs: [] },
    { order: ['qa', 'qa'], hidden: [], programs: [] },
    { order: ['notice'], hidden: [], programs: [], blocks: { order: ['outside'], hidden: [], custom: [] } },
  ]) assert.equal((await command('attendee.page.save', { ...pageFields, homeMenus: bad, expectedDraftVersion: 4 })).status, 400);
});

// 2026-12-16 (기획안 p107): the extra menus under the four tiles are the new keys of this same list, shown or hidden here.
test('the extra menus are homeMenus keys: hidden and ordered like lucky, vote and stamp, and unknown keys stay refused', async () => {
  const { normalizeHomeMenus, validateHomeMenus, HOME_MENU_ORDER } = require('../server/attendee-home-menus');
  const fail = (status, message, field) => Object.assign(new Error(message), { status, field });
  assert.deepEqual(HOME_MENU_ORDER, ['notice', 'lucky', 'roulette', 'vote', 'quiz', 'qa', 'survey', 'stamp', 'photo', 'venue', 'board']);
  assert.deepEqual(normalizeHomeMenus(null), { order: HOME_MENU_ORDER, hidden: [], programs: [], blocks: DEFAULT_BLOCKS }, 'a fresh event draws every extra in the plan order');
  const mine = { order: [...HOME_MENU_ORDER].reverse(), hidden: ['qa', 'venue'], programs: [] };
  const read = validateHomeMenus(mine, fail);
  assert.deepEqual(read.order, [...HOME_MENU_ORDER].reverse(), 'a complete operator order wins as it is');
  assert.equal(new Set(read.order).size, HOME_MENU_ORDER.length);
  assert.deepEqual(read.hidden, ['qa', 'venue']);
  assert.deepEqual(normalizeHomeMenus({ order: ['notice', 'lucky', 'roulette', 'vote', 'stamp'], hidden: [], programs: [] }).order,
    HOME_MENU_ORDER, 'the stored default five-key order reads in the plan\'s p107 order, the new keys beside their neighbours');
  assert.deepEqual(normalizeHomeMenus({ order: ['stamp', 'notice', 'vote'], hidden: [], programs: [] }).order,
    ['stamp', 'photo', 'venue', 'board', 'notice', 'lucky', 'roulette', 'vote', 'quiz', 'qa', 'survey'],
    'a reordered legacy order keeps its sequence; each missing key joins after its nearest earlier neighbour (before the nearest later one when it has none)');
  for (const bad of [{ order: ['qa'], hidden: ['ticket'], programs: [] }, { order: ['photo', 'photo'], hidden: [], programs: [] }, { order: ['guide'], hidden: [], programs: [] }, { order: [...HOME_MENU_ORDER, 'notice'], hidden: [], programs: [] }]) {
    assert.throws(() => validateHomeMenus(bad, fail), (error) => error.status === 400 && error.field === 'homeMenus', JSON.stringify(bad));
  }
  // Through the real command: the published read carries the hidden extra and the order, and a hidden key is just data (nothing is deleted).
  // The earlier tests left the draft at version 4 (a refused save does not advance it).
  const page = { ...pageFields, homeMenus: { order: ['venue', 'board'], hidden: ['quiz', 'survey'], programs: [] } };
  const saved = await command('attendee.page.save', { ...page, expectedDraftVersion: 4 });
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  assert.deepEqual(saved.json.draft.homeMenus.hidden, ['quiz', 'survey']);
  assert.ok(saved.json.draft.homeMenus.order.indexOf('venue') < saved.json.draft.homeMenus.order.indexOf('board'), 'the operator\'s relative order is kept');
  assert.equal(new Set(saved.json.draft.homeMenus.order).size, HOME_MENU_ORDER.length, 'and every key is there');
  assert.equal((await command('attendee.page.publish', { expectedDraftVersion: 5 })).status, 200);
  const publicRead = await requestJson(h.baseUrl, `/api/public/events/${id}`);
  assert.deepEqual(publicRead.json.workspace.pageExperience.published.homeMenus.hidden, ['quiz', 'survey'], 'the public projection carries the hidden extras');
});

'use strict';

// W06 LD-07: 첫 추첨 전에도 운영자가 전광판을 추첨 프로그램의 준비 화면에 올릴 수 있다.
// 준비 화면은 결과 없이 display.set(type draw, ready, programId)로만 만든다.
// 기존 가드(expectedDisplay, 공개 결과 분리)는 그대로이고, 낡은/타 행사/타 프로그램 요청은 거절된다.

const { test: nodeTest, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const {
  databaseUrl, startApiHarness, insertAccount, insertEvent, insertMembership, sessionCookie, requestJson, LEGACY_ORG,
} = require('./helpers/postgres-api-server.cjs');
const { admitPeople } = require('./helpers/admit-people.cjs');

const test = databaseUrl
  ? nodeTest
  : (name, fn) => nodeTest(name, { skip: 'set EVENTOUCH_TEST_DATABASE_URL to an isolated PostgreSQL test database' }, fn);

const suffix = crypto.randomUUID().replace(/-/g, '');
const manager = `dr-manager-${suffix}`;
let harness;
let cookie;
let counter = 0;
const cid = () => `dr-${crypto.randomUUID()}`;

async function createEvent(features = ['draw', 'screen']) {
  counter += 1;
  const id = `dr-${counter}-${suffix}`;
  const fields = [
    { id: 'name', label: '이름', type: 'text', required: true, options: [] },
    { id: 'phone', label: '연락처', type: 'text', required: true, options: [] },
  ];
  await insertEvent(harness.database, {
    orgId: LEGACY_ORG, id, slug: id,
    payload: { id, slug: id, name: '준비 화면', date: '2026-12-01', start: '09:00', end: '17:00', capacity: 100, stage: 'LIVE', features },
    workspace: {
      participants: [], fields, publishedFields: fields, formVersion: 1, publishedVersion: 1, registrationOpen: true,
      approvalRequired: false, consentText: '', consentVersion: 1, notices: [], program: [],
      venue: { name: '', address: '', directions: '', contact: '', description: '' }, groups: ['일반'], desks: [],
      booths: [], assignments: [], checks: [], visits: [], modules: [], responses: [], questions: [], photos: [],
      posts: [], messages: [], reports: [], payments: [], rewards: [], audit: [], display: { type: 'idle', moduleId: null },
      branding: { tagline: '', logo: null, keyvisual: null }, stampMode: 'STAFF', allowReentry: true, price: 0,
      luckyNumbers: [], rouletteResults: [], teams: [], votes: [], voteConfig: null, rouletteConfig: null,
      luckyConfig: { min: 1, max: 900 }, drawPrograms: [],
    },
  });
  await insertMembership(harness.database, manager, id, ['all']);
  return { id, slug: id };
}

const run = (event, command, payload) => requestJson(harness.baseUrl, `/api/events/${event.id}/commands`, {
  method: 'POST', cookie, body: { commandId: cid(), command, payload },
});

async function seed(event, quota = 2) {
  const module = await run(event, 'module.save', { type: 'draw', title: '무대 추첨', options: '' });
  assert.ok([200, 201].includes(module.status), JSON.stringify(module.json));
  const opened = await run(event, 'module.status', { id: module.json.module.id, status: 'OPEN' });
  assert.equal(opened.status, 200, JSON.stringify(opened.json));
  const program = await run(event, 'draw.program.save', { name: '추첨', quota, moduleId: module.json.module.id, status: 'OPEN' });
  assert.equal(program.status, 200, JSON.stringify(program.json));
  return { module: opened.json.module, program: program.json.program };
}

const publicDisplay = async (event) => (await requestJson(harness.baseUrl, `/api/public/events/${event.slug}`)).json.workspace.display;

before(async () => {
  if (!databaseUrl) return;
  harness = await startApiHarness();
  await insertAccount(harness.database, { orgId: LEGACY_ORG, id: manager, role: 'MANAGER', name: '매니저', email: `${manager}@example.test` });
  cookie = await sessionCookie(harness, manager);
});
after(async () => { if (harness) await harness.close(); });

test('ready-scene-needs-no-result-and-first-run-replaces-it', async () => {
  const event = await createEvent();
  const { module, program } = await seed(event);
  // Before: the old rule still refuses a draw scene without any result.
  const refused = await run(event, 'display.set', { type: 'draw', moduleId: module.id });
  assert.equal(refused.status, 409);
  const ready = await run(event, 'display.set', { type: 'draw', moduleId: module.id, ready: true, programId: program.id });
  assert.equal(ready.status, 200, JSON.stringify(ready.json));
  assert.equal(ready.json.display.ready, true);
  const shown = await publicDisplay(event);
  assert.equal(shown.type, 'draw');
  assert.equal(shown.ready, true);
  assert.equal(shown.programId, program.id);
  assert.equal(shown.drawId, undefined);
  // Hide and restore keep the ready scene (mask-only change).
  const hidden = await run(event, 'display.set', { hidden: true, expectedDisplay: { type: 'draw', moduleId: module.id, noticeId: '', drawId: '', at: ready.json.display.at, hidden: false } });
  assert.equal(hidden.status, 200, JSON.stringify(hidden.json));
  assert.equal(hidden.json.display.ready, true);
  // A real first draw from the board replaces the ready scene by its own result.
  const created = await run(event, 'participant.create', { name: '입장자', phone: '01011112222' });
  assert.equal(created.status, 201, JSON.stringify(created.json));
  await admitPeople(harness, event.id, [created.json.participant]);
  const drawn = await run(event, 'draw.program.run', { id: program.id, count: 1, showOnScreen: true });
  assert.equal(drawn.status, 200, JSON.stringify(drawn.json));
  const after = await publicDisplay(event);
  assert.equal(after.type, 'draw');
  assert.ok(after.drawId);
  assert.equal(after.ready, undefined);
});

test('ready-scene-negatives-stale-other-event-other-module-closed-or-full', async () => {
  const event = await createEvent();
  const other = await createEvent();
  const mine = await seed(event);
  const theirs = await seed(other);
  const body = (module, program) => ({ type: 'draw', moduleId: module.id, ready: true, programId: program.id });
  // Another event's program id on this event's module: not found.
  assert.equal((await run(event, 'display.set', body(mine.module, theirs.program))).status, 404);
  // A program of a different module of the same event: not found.
  const second = await seed(event);
  assert.equal((await run(event, 'display.set', body(mine.module, second.program))).status, 404);
  // Other event's module through this event's endpoint is unknown.
  assert.ok([404, 409].includes((await run(event, 'display.set', body(theirs.module, theirs.program))).status));
  // ready on a non-draw scene and a forged ready+drawId are rejected.
  assert.equal((await run(event, 'display.set', { type: 'notice', ready: true, programId: mine.program.id })).status, 400);
  assert.equal((await run(event, 'display.set', { ...body(mine.module, mine.program), drawId: 'x' })).status, 400);
  assert.equal((await run(event, 'display.set', { ...body(mine.module, mine.program), ready: 'yes' })).status, 400);
  // Stale expectedDisplay answers 409 and changes nothing.
  const stale = await run(event, 'display.set', { ...body(mine.module, mine.program), expectedDisplay: { type: 'notice', moduleId: '', noticeId: 'nope', drawId: '', at: '', hidden: false } });
  assert.equal(stale.status, 409, JSON.stringify(stale.json));
  assert.equal((await publicDisplay(event)).type, 'idle');
  // A closed program cannot be put on the board.
  const closed = await run(event, 'draw.program.save', { id: mine.program.id, status: 'CLOSED' });
  assert.equal(closed.status, 200, JSON.stringify(closed.json));
  assert.equal((await run(event, 'display.set', body(mine.module, mine.program))).status, 409);
  // The draw feature off refuses the scene.
  const off = await createEvent(['screen']);
  const offModule = await run(off, 'module.save', { type: 'draw', title: '꺼짐', options: '' });
  assert.ok(offModule.status >= 400 || (await run(off, 'display.set', { type: 'draw', moduleId: offModule.json.module?.id, ready: true, programId: 'x' })).status >= 400);
});

// 명령 ID는 전역 영수증 키다. 공개 값(행사·프로그램·회차)으로 만들면 남이 미리 선점해 스페이스가 영구 409가 된다.
test('board-key-and-ready-scene-command-ids-are-random-not-derived-from-public-fields', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const keys = fs.readFileSync(path.join(__dirname, '..', 'apps/web/app/screen/[slug]/draw-board-keys.ts'), 'utf8');
  const mint = keys.match(/function randomCommandId\(\)[\s\S]*?\r?\n\}/);
  assert.ok(mint, 'the board mints its own id');
  assert.match(mint[0], /crypto\.(getRandomValues|randomUUID)/);
  assert.doesNotMatch(mint[0], /eventId|program|winnerCount|revision|slug/);
  for (const line of keys.split(/\r?\n/).filter((row) => /commandId\s*=/.test(row))) {
    assert.doesNotMatch(line, /eventId|program|winnerCount|revision|slug/, line);
  }
  const draws = fs.readFileSync(path.join(__dirname, '..', 'apps/web/app/console/events/[id]/draws/DrawsWorkspace.tsx'), 'utf8');
  assert.match(draws, /function randomCommandId\(\)[\s\S]*?crypto\.randomUUID/);
  assert.match(draws, /pending = \{ id: randomCommandId\(\)/);
});

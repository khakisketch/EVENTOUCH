'use strict';

// W06 리뷰 보완: 자동 발급 감사 중복·일괄 할당, 범위 변경, 신규 프로그램 기본값,
// 당첨자 신원 공개 전 숨김, 후보 제외 규칙, 권한과 음성 케이스.
// 상태는 실제 명령으로 만든다(참가자 등록 -> 입장 스캔 -> 추첨).

const { test: nodeTest, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const {
  databaseUrl, startApiHarness, insertAccount, insertEvent, insertMembership, insertAssignment, sessionCookie, requestJson, LEGACY_ORG,
} = require('./helpers/postgres-api-server.cjs');
const { luckyDigits, autoIssueLuckyNumbers } = require('../server/lucky-numbers.js');
const { indexLatestChecks } = require('../apps/web/lib/attendance-state.cjs');
const { isPresentDrawCandidate } = require('../server/draw-eligibility.js');
const { publicWorkspace } = require('../server/public-events.js');

const test = databaseUrl
  ? nodeTest
  : (name, fn) => nodeTest(name, { skip: 'set EVENTOUCH_TEST_DATABASE_URL to an isolated PostgreSQL test database' }, fn);

const suffix = crypto.randomUUID().replace(/-/g, '');
const accounts = { manager: `rf-manager-${suffix}`, staff: `rf-staff-${suffix}`, limited: `rf-limited-${suffix}` };
let harness;
const cookies = {};
let counter = 0;
const cid = () => `rf-${crypto.randomUUID()}`;

function workspaceBase(overrides = {}) {
  const fields = [
    { id: 'name', label: '이름', type: 'text', required: true, options: [] },
    { id: 'phone', label: '연락처', type: 'text', required: true, options: [] },
    { id: 'company', label: '소속', type: 'text', required: false, options: [] },
  ];
  return {
    participants: [], fields, publishedFields: fields, formVersion: 1, publishedVersion: 3,
    registrationOpen: true, approvalRequired: false, consentText: '', consentVersion: 1,
    notices: [], program: [], venue: { name: '', address: '', directions: '', contact: '', description: '' },
    groups: ['일반'], desks: [], booths: [], assignments: [], checks: [], visits: [], modules: [], responses: [],
    questions: [], photos: [], posts: [], messages: [], reports: [], payments: [], rewards: [], audit: [],
    display: { type: 'idle', moduleId: null }, branding: { tagline: '', logo: null, keyvisual: null },
    stampMode: 'STAFF', allowReentry: true, price: 0, luckyNumbers: [], rouletteResults: [], teams: [], votes: [],
    voteConfig: null, rouletteConfig: null, luckyConfig: { min: 1, max: 900 }, drawPrograms: [],
    ...overrides,
  };
}

async function createEvent(workspace = {}, features = ['draw', 'screen']) {
  counter += 1;
  const id = `rf-${counter}-${suffix}`;
  await insertEvent(harness.database, {
    orgId: LEGACY_ORG, id, slug: id,
    payload: { id, slug: id, name: '리뷰 보완', date: '2026-12-01', start: '09:00', end: '17:00', capacity: 500, stage: 'LIVE', features },
    workspace: workspaceBase(workspace),
  });
  await insertMembership(harness.database, accounts.manager, id, ['all']);
  return { id, slug: id };
}

const as = (who) => (event, command, payload, id = cid()) => requestJson(harness.baseUrl, `/api/events/${event.id}/commands`, {
  method: 'POST', cookie: cookies[who], body: { commandId: id, command, payload },
});
const operator = as('manager');

const readWorkspace = async (eventId) => (await harness.database.query('SELECT payload FROM event_workspaces WHERE event_id = $1', [eventId])).rows[0].payload;

async function seedDesk(event) {
  const saved = await operator(event, 'desk.save', { name: '입구', action: 'IN', mode: 'desk', open: true });
  assert.equal(saved.status, 201, JSON.stringify(saved.json));
  const assignmentId = `assignment-${crypto.randomUUID()}`;
  await insertAssignment(harness.database, { id: assignmentId, accountId: accounts.staff, eventId: event.id, type: 'DESK', targetId: saved.json.desk.id });
  return { id: saved.json.desk.id, assignmentId, event };
}
async function scanIn(desk, person, command = 'check.scan') {
  const result = await requestJson(harness.baseUrl, `/api/events/${desk.event.id}/commands`, {
    method: 'POST', cookie: cookies.staff, body: { commandId: cid(), command, assignmentId: desk.assignmentId, payload: { deskId: desk.id, ticket: person.ticket } },
  });
  assert.equal(result.status, 200, JSON.stringify(result.json));
}
async function register(event, name) {
  const created = await operator(event, 'participant.create', { name, phone: `010${crypto.randomInt(10000000, 99999999)}`, company: '한울' });
  assert.equal(created.status, 201, JSON.stringify(created.json));
  return created.json.participant;
}
async function seedDrawModule(event) {
  const module = await operator(event, 'module.save', { type: 'draw', title: '무대 추첨', options: '' });
  assert.ok([200, 201].includes(module.status), JSON.stringify(module.json));
  const opened = await operator(event, 'module.status', { id: module.json.module.id, status: 'OPEN' });
  assert.equal(opened.status, 200);
  return opened.json.module;
}
async function seedProgram(event, extra = {}) {
  const module = await seedDrawModule(event);
  const program = await operator(event, 'draw.program.save', { name: '추첨', quota: 3, moduleId: module.id, status: 'OPEN', ...extra });
  assert.equal(program.status, 200, JSON.stringify(program.json));
  return { module, program: program.json.program };
}
const importRows = (n) => Array.from({ length: n }, (_, i) => ({ name: `가져옴${i}`, phone: `0107${String(1000000 + i)}` }));

before(async () => {
  if (!databaseUrl) return;
  harness = await startApiHarness();
  for (const [key, role] of [['manager', 'MANAGER'], ['staff', 'STAFF'], ['limited', 'MANAGER']]) {
    await insertAccount(harness.database, { orgId: LEGACY_ORG, id: accounts[key], role, name: key, email: `${accounts[key]}@example.test` });
    cookies[key] = await sessionCookie(harness, accounts[key]);
  }
});
after(async () => { if (harness) await harness.close(); });

test('import-allocates-unique-numbers-in-one-pass-and-logs-exhaustion-once-per-person', async () => {
  const roomy = await createEvent();
  const imported = await operator(roomy, 'participant.import', { rows: importRows(5) });
  assert.equal(imported.status, 200, JSON.stringify(imported.json));
  const ws = await readWorkspace(roomy.id);
  assert.equal(ws.luckyNumbers.length, 5);
  assert.equal(new Set(ws.luckyNumbers.map((n) => n.number)).size, 5, 'all imported people get distinct numbers');
  assert.ok(ws.luckyNumbers.every((n) => n.number >= 1 && n.number <= 900));

  // Range of 1 number, 3 imported: 1 number issued, 2 skips, each logged exactly once.
  const tight = await createEvent({ luckyConfig: { min: 1, max: 1 } });
  const result = await operator(tight, 'participant.import', { rows: importRows(3) });
  assert.equal(result.status, 200, JSON.stringify(result.json));
  const tws = await readWorkspace(tight.id);
  assert.equal(tws.luckyNumbers.length, 1);
  const skips = tws.audit.filter((row) => row.type === 'lucky.autoissue-skipped');
  assert.equal(skips.length, 2, 'one audit row per skipped person, not per attempt');
  assert.ok(skips.every((row) => row.eventId === tight.id && row.detail && row.actor === 'system'));
  // Status round trips never append the same audit id again.
  const skipped = tws.participants.find((p) => skips.some((row) => row.participantId === p.id));
  for (const status of ['PENDING', 'APPROVED', 'PENDING', 'APPROVED']) {
    const moved = await operator(tight, 'participant.status', { id: skipped.id, status });
    assert.ok([200, 201].includes(moved.status), JSON.stringify(moved.json));
  }
  const after = (await readWorkspace(tight.id)).audit.filter((row) => row.type === 'lucky.autoissue-skipped');
  assert.equal(after.length, 2);
  assert.equal(new Set(after.map((row) => row.id)).size, 2);
});

test('lucky-range-change-succeeds-when-all-issued-numbers-fit-and-fails-without-change-otherwise', async () => {
  const event = await createEvent();
  const imported = await operator(event, 'participant.import', { rows: importRows(4) });
  assert.equal(imported.status, 200);
  const numbers = (await readWorkspace(event.id)).luckyNumbers.map((n) => n.number).sort((a, b) => a - b);
  const lo = numbers[0]; const hi = numbers[numbers.length - 1];
  const fits = await operator(event, 'lucky.config.save', { min: lo, max: hi + 50 });
  assert.equal(fits.status, 200, JSON.stringify(fits.json));
  assert.deepEqual((await readWorkspace(event.id)).luckyConfig, { min: lo, max: hi + 50 });
  const widen = await operator(event, 'lucky.config.save', { min: 1, max: 5000 });
  assert.equal(widen.status, 200);
  // Excluding exactly one issued number fails, names the count, and changes nothing.
  const before = (await readWorkspace(event.id)).luckyConfig;
  const narrowed = await operator(event, 'lucky.config.save', { min: lo + 1, max: 5000 });
  assert.equal(narrowed.status, 409, JSON.stringify(narrowed.json));
  assert.match(narrowed.json.error, /1개/);
  assert.deepEqual((await readWorkspace(event.id)).luckyConfig, before);
});

test('new-programs-default-to-numbered-holders-only-when-lucky-numbers-are-on', async () => {
  const on = await createEvent();
  const first = await seedProgram(on);
  assert.equal(first.program.requireLuckyNumber, true);
  // An explicit choice wins; an existing program keeps its stored value on a later save.
  const explicitOff = await operator(on, 'draw.program.save', { name: '다른 추첨', quota: 2, moduleId: first.module.id, status: 'OPEN', requireLuckyNumber: false });
  assert.notEqual(explicitOff.json.program.requireLuckyNumber, true);
  const resave = await operator(on, 'draw.program.save', { id: explicitOff.json.program.id, name: '다른 추첨', quota: 2, moduleId: first.module.id, status: 'OPEN' });
  assert.notEqual(resave.json.program.requireLuckyNumber, true);
  const off = await createEvent({ luckyConfig: null });
  assert.notEqual((await seedProgram(off)).program.requireLuckyNumber, true);
});

test('draw-digits-follow-the-largest-issued-number-and-stay-out-of-public-output-when-draw-is-off', () => {
  const people = Array.from({ length: 5 }, (_, i) => ({ id: `p${i}`, status: 'APPROVED' }));
  assert.equal(luckyDigits({ participants: people, luckyNumbers: [{ participantId: 'p0', number: 7 }] }), 2);
  assert.equal(luckyDigits({ participants: people, luckyNumbers: [{ participantId: 'p0', number: 437 }] }), 3, '07 and 437 never mix');
  const event = { id: 'e', slug: 'e', features: ['poll'] };
  assert.equal(Object.hasOwn(publicWorkspace({ participants: people, luckyNumbers: [] }, event), 'luckyDigits'), false);
  assert.equal(publicWorkspace({ participants: people, luckyNumbers: [] }, { ...event, features: ['draw'] }).luckyDigits, 2);
  const needy = people.slice(0, 3);
  const ws = { participants: people, luckyNumbers: [], luckyConfig: { min: 1, max: 2 }, audit: [] };
  assert.equal(autoIssueLuckyNumbers({ id: 'e', features: ['draw'] }, ws, needy, 'now'), 2);
});

test('candidate-rule-excludes-erased-and-any-non-false-revoked-or-cancelled', () => {
  const base = { id: 'x', status: 'APPROVED', inside: true, everIn: true, paymentStatus: 'FREE', revoked: false };
  const checks = indexLatestChecks([]);
  assert.equal(isPresentDrawCandidate(base, checks), true);
  assert.equal(isPresentDrawCandidate({ ...base, erased: true }, checks), false);
  assert.equal(isPresentDrawCandidate({ ...base, revoked: 'yes' }, checks), false);
  assert.equal(isPresentDrawCandidate({ ...base, cancelled: 1 }, checks), false);
});

test('public-projection-hides-cancelled-program-winners-mine-and-the-draw-reward-until-reveal', () => {
  const event = { id: 'e', slug: 'e', features: ['draw'] };
  const future = new Date(Date.now() + 60000).toISOString();
  const past = new Date(Date.now() - 60000).toISOString();
  const winners = (revealAt) => [
    { id: 'me', name: '나', company: '한울', kind: 'PERSON', identityRevealAt: revealAt, luckyNumber: 12 },
    { id: 'gone', name: '취소', company: '한울', kind: 'PERSON', identityRevealAt: revealAt, cancelled: { at: past } },
  ];
  const workspace = (revealAt) => ({
    participants: [{ id: 'me', status: 'APPROVED' }],
    modules: [{ id: 'm', type: 'draw', title: '추첨', published: true, status: 'OPEN', drawHistory: [{ id: 'd', published: true, at: past, winners: winners(revealAt) }] }],
    drawPrograms: [{ id: 'p', name: '추첨', quota: 3, moduleId: 'm', status: 'OPEN', published: true, winners: winners(revealAt) }],
    rewards: [{ id: 'r1', participantId: 'me', name: '상품', status: 'PENDING', at: past, source: { kind: 'draw', programId: 'p', winnerIndex: 0 } },
      { id: 'r2', participantId: 'me', name: '다른 상품', status: 'PENDING', at: past, source: { kind: 'manual' } }],
    luckyNumbers: [],
  });
  const early = publicWorkspace(workspace(future), event, { id: 'me' });
  assert.equal(early.drawPrograms[0].winners.length, 1, 'cancelled winner dropped from program winners');
  assert.equal(early.drawPrograms[0].winnerCount, 1);
  assert.equal(early.drawPrograms[0].winners[0].name, '');
  assert.equal(early.modules[0].drawHistory[0].winners[0].mine, undefined, 'no greeting before the reveal');
  assert.deepEqual(early.rewards.map((r) => r.id), ['r2'], 'the draw reward is withheld until the reveal');
  const late = publicWorkspace(workspace(past), event, { id: 'me' });
  assert.equal(late.modules[0].drawHistory[0].winners[0].mine, true);
  assert.equal(late.modules[0].drawHistory[0].winners[0].name, '나');
  assert.deepEqual(late.rewards.map((r) => r.id).sort(), ['r1', 'r2']);
});

test('legacy-draw-run-excludes-people-who-left', async () => {
  const event = await createEvent();
  const desk = await seedDesk(event);
  const outDesk = await operator(event, 'desk.save', { name: '출구', action: 'OUT', mode: 'desk', open: true });
  const outAssignment = `assignment-${crypto.randomUUID()}`;
  await insertAssignment(harness.database, { id: outAssignment, accountId: accounts.staff, eventId: event.id, type: 'DESK', targetId: outDesk.json.desk.id });
  const stay = await register(event, '남은사람');
  const left = await register(event, '떠난사람');
  await scanIn(desk, stay); await scanIn(desk, left);
  await scanIn({ id: outDesk.json.desk.id, assignmentId: outAssignment, event }, left);
  const module = await seedDrawModule(event);
  const two = await operator(event, 'draw.run', { id: module.id, count: 2 });
  assert.equal(two.status, 409, 'only one person is inside');
  const one = await operator(event, 'draw.run', { id: module.id, count: 1 });
  assert.equal(one.status, 200, JSON.stringify(one.json));
  assert.equal(one.json.winners[0].id, stay.id);
});

test('zero-candidate-run-answers-409-and-leaves-winners-rewards-and-history-unchanged', async () => {
  const event = await createEvent();
  await register(event, '입장전');
  const { program } = await seedProgram(event, { requireLuckyNumber: false });
  const before = await readWorkspace(event.id);
  const run = await operator(event, 'draw.program.run', { id: program.id, count: 1 });
  assert.equal(run.status, 409, JSON.stringify(run.json));
  const after = await readWorkspace(event.id);
  assert.deepEqual(after.drawPrograms[0].winners, before.drawPrograms[0].winners);
  assert.equal(after.rewards.length, before.rewards.length);
  assert.deepEqual(after.modules[0].drawHistory || [], before.modules[0].drawHistory || []);
});

test('draw-style-save-is-refused-for-a-manager-without-programs-scope', async () => {
  const event = await createEvent();
  await insertMembership(harness.database, accounts.limited, event.id, ['onsite']);
  const refused = await as('limited')(event, 'draw.style.save', { textColor: '#ffffff' });
  assert.equal(refused.status, 403, JSON.stringify(refused.json));
  assert.equal((await readWorkspace(event.id)).drawStyle, undefined);
  assert.equal((await operator(event, 'draw.style.save', { textColor: '#ffffff' })).status, 200);
});

test('anonymous-public-route-hides-the-winner-name-before-the-reveal', async () => {
  const event = await createEvent();
  const desk = await seedDesk(event);
  await scanIn(desk, await register(event, '비공개이름'));
  const { program } = await seedProgram(event, { quota: 1, requireLuckyNumber: false });
  const run = await operator(event, 'draw.program.run', { id: program.id, count: 1 });
  assert.equal(run.status, 200, JSON.stringify(run.json));
  const text = JSON.stringify((await requestJson(harness.baseUrl, `/api/public/events/${event.slug}`)).json);
  assert.ok(!text.includes('비공개이름'), 'the name is absent from the anonymous response');
  assert.ok(text.includes('identityHidden'));
});

'use strict';

// Operator roster registration against the reviewed PUBLISHED form: the roster
// dialog names the published form version it showed (expectedPublishedVersion)
// and the write validates against the published fields under the event lock.
// Callers that omit the version keep the draft-form behaviour.

const { test: nodeTest, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const {
  databaseUrl,
  startApiHarness,
  insertAccount,
  insertEvent,
  insertMembership,
  sessionCookie,
  requestJson,
  deleteFixtureRows,
  LEGACY_ORG,
} = require('./helpers/postgres-api-server.cjs');

const test = databaseUrl
  ? nodeTest
  : (name, fn) => nodeTest(name, { skip: 'set EVENTOUCH_TEST_DATABASE_URL to an isolated PostgreSQL test database' }, fn);

const suffix = crypto.randomUUID().replace(/-/g, '');
const ids = Object.fromEntries(['published', 'unpublished', 'broken', 'company', 'legacy', 'extras'].map((name) => [name, `reviewed-form-${name}-${suffix}`]));
const managerId = `reviewed-form-manager-${suffix}`;
let harness;
let cookie = '';

const base = [
  { id: 'name', label: '이름', type: 'text', required: true, options: [] },
  { id: 'phone', label: '연락처', type: 'text', required: true, options: [] },
  { id: 'email', label: '이메일', type: 'email', required: false, options: [] },
  { id: 'company', label: '소속', type: 'text', required: false, options: [] },
];
const publishedExtra = [
  { id: 'meal', label: '식사 선택', type: 'select', required: true, options: ['일반식', '채식'] },
  { id: 'notes', label: '요청 사항', type: 'text', required: false, options: [] },
  { id: 'agree', label: '안내 수신', type: 'checkbox', required: true, options: [] },
];
// Customer-neutral draft-only question: never published.
const draftOnly = { id: 'draft-only', label: '초안 질문', type: 'select', required: true, options: ['가', '나'] };

function workspace(overrides) {
  return {
    participants: [],
    payments: [],
    registrationOpen: true,
    approvalRequired: false,
    formVersion: 7,
    publishedVersion: 3,
    fields: [...base, ...publishedExtra, draftOnly],
    publishedFields: [...base, ...publishedExtra],
    consentText: '행사 신청을 위해 정보를 사용합니다.',
    consentVersion: 2,
    ...overrides,
  };
}

function eventPayload(id) {
  return { id, slug: id, name: '게시본 등록 검증', date: '2026-12-01', start: '09:00', end: '17:00', capacity: 50, stage: 'READY', features: [] };
}

function create(eventId, payload, id = `cmd-${crypto.randomUUID()}`) {
  return requestJson(harness.baseUrl, `/api/events/${eventId}/commands`, {
    method: 'POST', cookie, body: { commandId: id, command: 'participant.create', payload },
  });
}

async function people(eventId) {
  const row = await harness.database.query('SELECT payload FROM event_workspaces WHERE event_id = $1', [eventId]);
  return row.rows[0].payload.participants;
}

const ok = { name: '게시본 참가자', phone: '01011112222', expectedPublishedVersion: 3, answers: { meal: '채식', agree: true } };

before(async () => {
  if (!databaseUrl) return;
  harness = await startApiHarness();
  await insertAccount(harness.database, { orgId: LEGACY_ORG, id: managerId, role: 'MANAGER', name: '행사 매니저', email: `${managerId}@example.test` });
  const events = {
    published: workspace(),
    // Never published: the draft carries a required question but publishedVersion is 0.
    unpublished: workspace({ publishedVersion: 0, publishedFields: [], registrationOpen: false }),
    // Published list the server cannot read as a complete form.
    broken: workspace({ publishedFields: 'not-a-list' }),
    // Legacy published phone type, then rewritten per test.
    legacy: workspace({ publishedVersion: 2, publishedFields: [
      { id: 'name', label: '이름', type: 'text', required: true, options: [] },
      { id: 'phone', label: '연락처', type: 'tel', required: true, options: [] },
      publishedExtra[0],
    ] }),
    extras: workspace({ publishedFields: [...base.filter((f) => f.id !== 'email'),
      { id: 'email', label: '이메일', type: 'email', required: true, options: [] },
      { id: 'group', label: '참가 구분', type: 'text', required: true, options: [] },
      { id: 'memo', label: '필수 메모', type: 'text', required: true, options: [] },
      { id: 'tag', label: '선택 태그', type: 'text', required: false, options: [] }] }),
    company: workspace({ publishedFields: [...base.filter((f) => f.id !== 'company'),
      { id: 'company', label: '소속 기관', type: 'text', required: true, options: [] }, ...publishedExtra] }),
  };
  for (const [name, content] of Object.entries(events)) {
    await insertEvent(harness.database, { orgId: LEGACY_ORG, id: ids[name], slug: ids[name], payload: eventPayload(ids[name]), workspace: content });
    await insertMembership(harness.database, managerId, ids[name], ['all']);
  }
  cookie = await sessionCookie(harness, managerId);
});

after(async () => {
  if (!harness) return;
  try {
    await deleteFixtureRows(harness.database, { eventIds: Object.values(ids), accountIds: [managerId] });
  } finally {
    await harness.close();
  }
});

test('a published required answer is enforced and stored, and a draft-only question never blocks', async () => {
  const missing = await create(ids.published, { ...ok, answers: { agree: true } });
  assert.equal(missing.status, 400);
  assert.equal(missing.json.field, 'meal');
  const unchecked = await create(ids.published, { ...ok, answers: { meal: '일반식' } });
  assert.equal(unchecked.status, 400);
  assert.equal(unchecked.json.field, 'agree');
  const badChoice = await create(ids.published, { ...ok, answers: { meal: '없는 선택', agree: true } });
  assert.equal(badChoice.status, 400);
  assert.equal(badChoice.json.field, 'meal');
  assert.deepEqual(await people(ids.published), []);

  const created = await create(ids.published, { ...ok, registrationType: 'ONSITE', company: '합성 회사', email: 'a@example.test',
    // A draft-only value, sent anyway, is not a published question and is dropped.
    answers: { meal: '채식', agree: true, notes: '문 앞', 'draft-only': '가' } });
  assert.equal(created.status, 201);
  assert.equal(created.json.participant.status, 'APPROVED');
  const [stored] = await people(ids.published);
  assert.equal(stored.registrationType, 'ONSITE');
  assert.equal(stored.company, '합성 회사');
  assert.equal(stored.consent, null);
  // The published email question mirrors the participant's email, as on the public form.
  assert.deepEqual({ ...stored.answers }, { meal: '채식', notes: '문 앞', agree: true, email: 'a@example.test' });
});

test('a stale published version is refused under the lock and writes nothing', async () => {
  const before = (await people(ids.published)).length;
  const stale = await create(ids.published, { ...ok, phone: '01022223333', expectedPublishedVersion: 2 });
  assert.equal(stale.status, 409);
  assert.equal(stale.json.code, 'PARTICIPANT_FORM_CHANGED');
  assert.equal(stale.json.field, 'expectedPublishedVersion');
  const ahead = await create(ids.published, { ...ok, phone: '01022223333', expectedPublishedVersion: 4 });
  assert.equal(ahead.json.code, 'PARTICIPANT_FORM_CHANGED');
  assert.equal((await people(ids.published)).length, before);
});

test('a malformed expectedPublishedVersion is a request error, not a stale form', async () => {
  for (const value of ['3', -1, 1.5, null, Number.MAX_SAFE_INTEGER + 2]) {
    const response = await create(ids.published, { ...ok, phone: '01033334444', expectedPublishedVersion: value });
    assert.equal(response.status, 400, String(value));
    assert.equal(response.json.field, 'expectedPublishedVersion');
  }
});

test('omitting the version keeps the draft-form contract for existing callers', async () => {
  const blocked = await create(ids.published, { name: '기존 호출', phone: '01044445555', meal: '일반식', agree: true });
  assert.equal(blocked.status, 400);
  assert.equal(blocked.json.field, 'draft-only');
  const allowed = await create(ids.published, { name: '기존 호출', phone: '01044445555', meal: '일반식', agree: true, 'draft-only': '가' });
  assert.equal(allowed.status, 201);
});

test('the same command id replays the stored result even after the form changed', async () => {
  const id = `cmd-${crypto.randomUUID()}`;
  const payload = { ...ok, name: '재전송 참가자', phone: '01055556666' };
  const first = await create(ids.published, payload, id);
  assert.equal(first.status, 201);
  const count = (await people(ids.published)).length;
  await harness.database.query(
    "UPDATE event_workspaces SET payload = jsonb_set(payload, '{publishedVersion}', '4') WHERE event_id = $1", [ids.published]);
  const replay = await create(ids.published, payload, id);
  assert.equal(replay.status, 200);
  assert.equal(replay.json.participant.id, first.json.participant.id);
  assert.equal((await people(ids.published)).length, count);
  // A new command against the old version is now stale.
  const fresh = await create(ids.published, { ...payload, phone: '01077778888' });
  assert.equal(fresh.json.code, 'PARTICIPANT_FORM_CHANGED');
  await harness.database.query(
    "UPDATE event_workspaces SET payload = jsonb_set(payload, '{publishedVersion}', '3') WHERE event_id = $1", [ids.published]);
});

test('duplicate phone numbers are still refused with the reviewed version', async () => {
  const duplicate = await create(ids.published, { ...ok, name: '중복', phone: '01055556666' });
  assert.equal(duplicate.status, 409);
  assert.equal(duplicate.json.field, 'phone');
});

test('a never-published form asks only the base fields at version 0', async () => {
  const draftBlocked = await create(ids.unpublished, { name: '초안 호출', phone: '01012120001' });
  assert.equal(draftBlocked.status, 400, 'omitted version still validates the draft form');
  const created = await create(ids.unpublished, { name: '게시 전', phone: '01012120002', expectedPublishedVersion: 0 });
  assert.equal(created.status, 201);
  assert.deepEqual({ ...(await people(ids.unpublished))[0].answers }, {});
  const stale = await create(ids.unpublished, { name: '게시 전', phone: '01012120003', expectedPublishedVersion: 1 });
  assert.equal(stale.json.code, 'PARTICIPANT_FORM_CHANGED');
});

test('an absent published list at version 0 is the unpublished base form; malformed or positive-version absence is still refused', async () => {
  await harness.database.query("UPDATE event_workspaces SET payload = payload - 'publishedFields' WHERE event_id = $1", [ids.unpublished]);
  const absent = await create(ids.unpublished, { name: '목록 키 없음', phone: '01012120004', expectedPublishedVersion: 0, answers: { meal: '일반식' } });
  assert.equal(absent.status, 201);
  assert.deepEqual({ ...(await people(ids.unpublished)).at(-1).answers }, {});
  for (const value of [null, {}, 'x', 0]) {
    await setPublished(ids.unpublished, { publishedFields: value });
    const response = await create(ids.unpublished, { name: '목록 오류', phone: '01012120005', expectedPublishedVersion: 0 });
    assert.equal(response.json.code, 'PARTICIPANT_FORM_UNAVAILABLE', JSON.stringify(value));
  }
  await setPublished(ids.unpublished, { publishedFields: [] });
});

test('an unreadable published form fails closed instead of reading as empty', async () => {
  const broken = await create(ids.broken, { name: '확인 불가', phone: '01099990001', expectedPublishedVersion: 3 });
  assert.equal(broken.status, 409);
  assert.equal(broken.json.code, 'PARTICIPANT_FORM_UNAVAILABLE');
  const cases = [
    { publishedVersion: 'x', publishedFields: [] },
    { publishedVersion: 0, publishedFields: base },
    { publishedVersion: 2, publishedFields: [{ id: 'meal', label: '식사', type: 'select', required: true, options: [] }] },
    { publishedVersion: 2, publishedFields: [{ id: 'x', label: '항목', type: 'secret', required: true }] },
    { publishedVersion: 2, publishedFields: [base[0], base[0]] },
  ];
  for (const patch of cases) {
    await harness.database.query(
      'UPDATE event_workspaces SET payload = payload || $2::jsonb WHERE event_id = $1', [ids.broken, JSON.stringify(patch)]);
    const version = typeof patch.publishedVersion === 'number' ? patch.publishedVersion : 0;
    const response = await create(ids.broken, { name: '확인 불가', phone: '01099990002', expectedPublishedVersion: version });
    assert.equal(response.json.code, 'PARTICIPANT_FORM_UNAVAILABLE', JSON.stringify(patch));
  }
  assert.deepEqual(await people(ids.broken), []);
});

test('a required published company is enforced for the reviewed registration', async () => {
  const missing = await create(ids.company, { ...ok });
  assert.equal(missing.status, 400);
  assert.equal(missing.json.field, 'company');
  const created = await create(ids.company, { ...ok, company: '합성 회사' });
  assert.equal(created.status, 201);
});

async function setPublished(eventId, patch) {
  await harness.database.query(
    'UPDATE event_workspaces SET payload = payload || $2::jsonb WHERE event_id = $1', [eventId, JSON.stringify(patch)]);
}

test('a legacy tel phone and an explicitly empty positive-version list are accepted as base forms', async () => {
  const withMeal = await create(ids.legacy, { name: '레거시 전화', phone: '01070000001', expectedPublishedVersion: 2, answers: { meal: '일반식' } });
  assert.equal(withMeal.status, 201);
  const [stored] = await people(ids.legacy);
  assert.deepEqual({ ...stored.answers }, { meal: '일반식' });
  await setPublished(ids.legacy, { publishedFields: [] });
  const empty = await create(ids.legacy, { name: '빈 목록', phone: '01070000002', expectedPublishedVersion: 2, answers: { meal: '채식' } });
  assert.equal(empty.status, 201);
  assert.deepEqual({ ...(await people(ids.legacy))[1].answers }, {}, 'an empty published list asks and stores no extras');
});

test('a missing or non-array published list at a positive version fails closed', async () => {
  await harness.database.query("UPDATE event_workspaces SET payload = payload - 'publishedFields' WHERE event_id = $1", [ids.legacy]);
  const before = (await people(ids.legacy)).length;
  const missing = await create(ids.legacy, { name: '목록 없음', phone: '01070000003', expectedPublishedVersion: 2 });
  assert.equal(missing.json.code, 'PARTICIPANT_FORM_UNAVAILABLE');
  for (const value of [null, {}, 'x', 0]) {
    await setPublished(ids.legacy, { publishedFields: value });
    const response = await create(ids.legacy, { name: '목록 오류', phone: '01070000003', expectedPublishedVersion: 2 });
    assert.equal(response.json.code, 'PARTICIPANT_FORM_UNAVAILABLE', JSON.stringify(value));
  }
  assert.equal((await people(ids.legacy)).length, before);
});

test('unsupported base projections are refused while the supported ones pass', async () => {
  const bad = [
    { id: 'name', type: 'select' }, { id: 'name', type: 'email' }, { id: 'name', type: 'tel' }, { id: 'name', type: 'checkbox' },
    { id: 'phone', type: 'select' }, { id: 'phone', type: 'email' }, { id: 'phone', type: 'checkbox' },
    { id: 'company', type: 'tel' }, { id: 'company', type: 'select' }, { id: 'company', type: 'email' },
    { id: 'email', type: 'tel' }, { id: 'email', type: 'select' }, { id: 'email', type: 'checkbox' },
  ];
  for (const projection of bad) {
    const fields = base.map((field) => field.id === projection.id ? { ...field, type: projection.type, options: ['가'] } : field);
    await setPublished(ids.legacy, { publishedFields: fields });
    const response = await create(ids.legacy, { name: '기본 항목', phone: '01070000004', expectedPublishedVersion: 2 });
    assert.equal(response.json.code, 'PARTICIPANT_FORM_UNAVAILABLE', JSON.stringify(projection));
  }
  const good = base.map((field) => field.id === 'phone' ? { ...field, type: 'tel' } : field.id === 'email' ? { ...field, type: 'text' } : field);
  await setPublished(ids.legacy, { publishedFields: good });
  assert.equal((await create(ids.legacy, { name: '기본 항목', phone: '01070000004', expectedPublishedVersion: 2 })).status, 201);
});

test('reserved object keys can never be a reviewed question id', async () => {
  for (const id of ['__proto__', 'constructor', 'prototype']) {
    await setPublished(ids.legacy, { publishedFields: [...base, { id, label: '예약어', type: 'text', required: false, options: [] }] });
    const send = (answers) => create(ids.legacy, { name: '예약어', phone: '01070000005', expectedPublishedVersion: 2, answers });
    assert.equal((await send({})).json.code, 'PARTICIPANT_FORM_UNAVAILABLE', id);
    // A request that carries 「__proto__」 is refused as a whole, before any form is read.
    const named = await send({ [id]: 'x' });
    assert.deepEqual([named.status >= 400, named.json.code], [true, id === '__proto__' ? undefined : 'PARTICIPANT_FORM_UNAVAILABLE'], id);
  }
});

test('a reviewed request reads extras from answers only; only email is read directly, and group stays separate', async () => {
  const base2 = { name: '추가 항목', phone: '01080000001', expectedPublishedVersion: 3, email: 'x@example.test' };
  // Direct extras (including a direct group) do not satisfy the published questions.
  const direct = await create(ids.extras, { ...base2, memo: '직접', group: 'VIP', answers: {} });
  assert.equal(direct.status, 400);
  assert.equal(direct.json.field, 'group');
  const noMemo = await create(ids.extras, { ...base2, group: 'VIP', answers: { group: '일반석' } });
  assert.equal(noMemo.json.field, 'memo');
  const created = await create(ids.extras, { ...base2, group: 'VIP', memo: '직접', tag: '직접',
    answers: { group: '일반석', memo: '답변 메모', tag: ' 태그 ' } });
  assert.equal(created.status, 201);
  const stored = (await people(ids.extras))[0];
  assert.equal(stored.group, 'VIP', 'the participant group column keeps its own direct input');
  assert.deepEqual({ ...stored.answers }, { email: 'x@example.test', group: '일반석', memo: '답변 메모', tag: '태그' });
});

test('whitespace-only required text or email does not satisfy a reviewed request', async () => {
  const base2 = { name: '공백 항목', phone: '01080000002', expectedPublishedVersion: 3, email: 'y@example.test', answers: { group: '구분', memo: '메모' } };
  const memo = await create(ids.extras, { ...base2, answers: { ...base2.answers, memo: '   ' } });
  assert.equal(memo.status, 400);
  assert.equal(memo.json.field, 'memo');
  const email = await create(ids.extras, { ...base2, email: '   ' });
  assert.equal(email.status, 400);
  assert.equal(email.json.field, 'email');
  const optional = await create(ids.extras, { ...base2, answers: { ...base2.answers, tag: '   ' } });
  assert.equal(optional.status, 201);
  assert.equal((await people(ids.extras)).at(-1).answers.tag, '');
});

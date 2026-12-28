'use strict';
// T01 / REG: custom registration items travel through the real commands
// (field.save -> form.publish -> create / import / public signup) and show the
// same values everywhere; item ids are validated; showAtDesk is stored,
// published and duplicated.
const { test: nodeTest, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('../apps/web/node_modules/typescript');
const { emptyWorkspace } = require('../server/state');
const { databaseUrl, startApiHarness, insertAccount, insertEvent, insertMembership, sessionCookie, requestJson, deleteFixtureRows, LEGACY_ORG } = require('./helpers/postgres-api-server.cjs');
const test = databaseUrl ? nodeTest : (name, fn) => nodeTest(name, { skip: 'set EVENTOUCH_TEST_DATABASE_URL' }, fn);

const source = fs.readFileSync(path.join(__dirname, '../apps/web/lib/participant-export.ts'), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const exportModule = { exports: {} };
vm.runInThisContext(`(function(exports, module) { ${compiled} })`)(exportModule.exports, exportModule);
const { exportFields, exportAnswers, participantExportRows } = exportModule.exports;
const columnsSource = fs.readFileSync(path.join(__dirname, '../apps/web/lib/import-columns.ts'), 'utf8');
const columnsModule = { exports: {} };
vm.runInThisContext(`(function(exports, module) { ${ts.transpileModule(columnsSource, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText} })`)(columnsModule.exports, columnsModule);
const { detectExtraColumns } = columnsModule.exports;

const suffix = crypto.randomUUID().replace(/-/g, '');
const eventA = `reg-a-${suffix}`;
const eventB = `reg-b-${suffix}`;
const manager = `reg-manager-${suffix}`;
const agency = `reg-agency-${suffix}`;
let harness; let cookie; let agencyCookie;

const cmd = (eventId, command, payload) => requestJson(harness.baseUrl, `/api/events/${eventId}/commands`, {
  method: 'POST', cookie, body: { commandId: `cmd-${crypto.randomUUID()}`, command, payload },
});
const stored = async (eventId) => (await harness.database.query('SELECT payload FROM event_workspaces WHERE event_id = $1', [eventId])).rows[0].payload;
const eventPayload = (id) => ({ id, slug: id, name: '항목 행사', date: '2026-12-30', start: '09:00', end: '17:00', capacity: 50, stage: 'READY', features: [] });

before(async () => {
  if (!databaseUrl) return;
  harness = await startApiHarness();
  await insertAccount(harness.database, { orgId: LEGACY_ORG, id: manager, role: 'MANAGER', name: '매니저', email: `${manager}@example.test` });
  await insertAccount(harness.database, { orgId: LEGACY_ORG, id: agency, role: 'AGENCY', name: '운영사', email: `${agency}@example.test` });
  agencyCookie = await sessionCookie(harness, agency);
  for (const id of [eventA, eventB]) {
    await insertEvent(harness.database, { orgId: LEGACY_ORG, id, slug: id, payload: eventPayload(id), workspace: emptyWorkspace() });
    await insertMembership(harness.database, manager, id, ['all']);
  }
  cookie = await sessionCookie(harness, manager);
});
after(async () => {
  if (!harness) return;
  try { await deleteFixtureRows(harness.database, { eventIds: [eventA, eventB], accountIds: [manager, agency] }); } finally { await harness.close(); }
});

test('REG-02 reserved or malformed item ids are rejected, normal ones accepted', async () => {
  const long = `field-${'a'.repeat(95)}`;
  for (const id of ['__proto__', 'constructor', 'prototype', 'Email', 'GROUP', 'ID', 'Status', 'answers', 'has space', 'a/b', '가나다', 'meal',
    'commandId', 'formVersion', 'consent', 'verificationGrant', 'deskId', 'COMMANDID', 'field-', 'field-가', long]) {
    const response = await cmd(eventB, 'field.save', { id, label: '나쁜 항목', type: 'text' });
    assert.equal(response.status, 400, `${id}: ${JSON.stringify(response.json)}`);
  }
  // 이메일은 참가자 정보에 제 칸이 있어 제 이름으로 더하고 지울 수 있다. 이메일이 아닌 형식은 될 수 없다.
  for (const type of ['checkbox', 'select', 'text']) assert.equal((await cmd(eventB, 'field.save', { id: 'email', label: '이메일', type, options: ['가', '나'] })).status, 400, type);
  assert.equal((await cmd(eventB, 'field.save', { id: 'email', label: '이메일', type: 'email' })).status, 200);
  assert.equal((await cmd(eventB, 'field.save', { id: 'email', label: '직급', type: 'text' })).status, 400, '다른 답이 이메일 칸에 들어가지 않는다');
  assert.equal((await cmd(eventB, 'field.delete', { id: 'email' })).status, 200);
  const ok = await cmd(eventB, 'field.save', { id: 'field-ok', label: '정상', type: 'text' });
  assert.equal(ok.status, 200, JSON.stringify(ok.json));
  const ws = await stored(eventB);
  assert.deepEqual(ws.fields.map((f) => f.id), ['name', 'phone', 'company', 'field-ok']);
  assert.equal(ws.fields[3].showAtDesk, false, 'omitted flag defaults to hidden');
  const bad = await cmd(eventB, 'field.save', { id: 'field-ok', label: '정상', type: 'text', showAtDesk: 'yes' });
  assert.equal(bad.status, 400);
});

test('REG-07 showAtDesk is stored, kept on resave, published and duplicated', async () => {
  const saved = await cmd(eventB, 'field.save', { id: 'field-desk', label: '직무', type: 'text', showAtDesk: true });
  assert.equal(saved.status, 200);
  const resave = await cmd(eventB, 'field.save', { id: 'field-desk', label: '직무명', type: 'text' });
  assert.equal(resave.status, 200);
  assert.equal((await stored(eventB)).fields.find((f) => f.id === 'field-desk').showAtDesk, true, 'omitted flag keeps stored value');
  const published = await cmd(eventB, 'form.publish', { consentText: '정보 수집에 동의합니다.' });
  assert.equal(published.status, 200, JSON.stringify(published.json));
  const ws = await stored(eventB);
  assert.equal(ws.publishedFields.find((f) => f.id === 'field-desk').showAtDesk, true);
  assert.equal(ws.publishedFields.find((f) => f.id === 'field-ok').showAtDesk, false);
  const bootstrap = await requestJson(harness.baseUrl, `/api/events/${eventB}/bootstrap`, { cookie });
  assert.equal(bootstrap.json.state.workspaces[eventB].publishedFields.find((f) => f.id === 'field-desk').showAtDesk, true, 'operator projection');
  const dup = await requestJson(harness.baseUrl, `/api/events/${eventB}/duplicate`, { method: 'POST', cookie: agencyCookie,
    body: { commandId: `cmd-${crypto.randomUUID()}`, name: '복제 행사', date: '2027-01-10', start: '09:00', end: '17:00' } });
  assert.ok(dup.status < 300, JSON.stringify(dup.json));
  const copyId = dup.json.event ? dup.json.event.id : dup.json.id;
  assert.ok(copyId, JSON.stringify(dup.json));
  try {
    const copy = await stored(copyId);
    assert.equal(copy.fields.find((f) => f.id === 'field-desk').showAtDesk, true);
    assert.equal(copy.publishedFields.find((f) => f.id === 'field-desk').showAtDesk, true);
    assert.equal(copy.publishedFields.find((f) => f.id === 'field-ok').showAtDesk, false);
  } finally { await deleteFixtureRows(harness.database, { eventIds: [copyId] }); }
});

test('T01 added items reach admin create, import and public signup identically; other events stay clean', async () => {
  const job = await cmd(eventA, 'field.save', { id: 'field-job', label: '직급', type: 'text' });
  const emp = await cmd(eventA, 'field.save', { id: 'field-emp', label: '사번', type: 'text' });
  assert.equal(job.status, 200); assert.equal(emp.status, 200);
  const published = await cmd(eventA, 'form.publish', { consentText: '정보 수집에 동의합니다.' });
  assert.equal(published.status, 200, JSON.stringify(published.json));
  const version = (await stored(eventA)).publishedVersion;

  const created = await cmd(eventA, 'participant.create', { name: '관리자 등록', phone: '01011110001', answers: { 'field-job': '과장', 'field-emp': '000123' } });
  assert.equal(created.status, 201, JSON.stringify(created.json));
  const imported = await cmd(eventA, 'participant.import', { rows: [{ name: '가져오기', phone: '01011110002', line: 2, answers: { 'field-job': '과장', 'field-emp': '000123' } }] });
  assert.equal(imported.status, 200, JSON.stringify(imported.json));
  const signup = await requestJson(harness.baseUrl, `/api/events/${eventA}/signup`, { method: 'POST', body: {
    commandId: `cmd-${crypto.randomUUID()}`, formVersion: version, consent: true, name: '공개 신청', phone: '01011110003', email: '', company: '',
    'field-job': '과장', 'field-emp': '000123' } });
  assert.equal(signup.status, 201, JSON.stringify(signup.json));

  const ws = await stored(eventA);
  assert.equal(ws.participants.length, 3);
  for (const person of ws.participants) assert.deepEqual(person.answers, { 'field-job': '과장', 'field-emp': '000123' }, person.name);

  const boot = (await requestJson(harness.baseUrl, `/api/events/${eventA}/bootstrap`, { cookie })).json.state.workspaces[eventA];
  const fields = exportFields(boot.publishedFields);
  const rows = participantExportRows(boot.participants.map((p) => ({ ...p, answers: exportAnswers(p.answers) })), fields, (s) => s);
  assert.deepEqual(rows[0].slice(-2), ['직급', '사번']);
  for (const row of rows.slice(1)) assert.deepEqual(row.slice(-2), ['과장', '000123']);

  // Event B never saw these items.
  assert.equal((await stored(eventB)).fields.some((f) => f.id === 'field-job'), false);

  // Renaming keeps the stored values.
  const rename = await cmd(eventA, 'field.save', { id: 'field-job', label: '직위', type: 'text', protectExistingAnswers: true });
  assert.equal(rename.status, 200);
  const after = await stored(eventA);
  assert.equal(after.fields.find((f) => f.id === 'field-job').label, '직위');
  for (const person of after.participants) assert.equal(person.answers['field-job'], '과장');
  // Export reads the published snapshot until the form is published again.
  assert.equal(after.publishedFields.find((f) => f.id === 'field-job').label, '직급');

  // Same command id replays the receipt without a second change.
  const id = `cmd-${crypto.randomUUID()}`;
  const send = () => requestJson(harness.baseUrl, `/api/events/${eventA}/commands`, { method: 'POST', cookie, body: { commandId: id, command: 'field.save', payload: { id: 'field-new', label: '첫째', type: 'text' } } });
  assert.equal((await send()).status, 200);
  const versionBefore = (await stored(eventA)).formVersion;
  assert.equal((await send()).status, 200);
  assert.equal((await stored(eventA)).formVersion, versionBefore);
});

test('REG-02 forbidden id never reaches stored fields', async () => {
  const response = await cmd(eventA, 'field.save', { id: '__proto__', label: '위험', type: 'text' });
  assert.equal(response.status, 400);
  assert.equal((await stored(eventA)).fields.some((f) => f.id === '__proto__'), false);
});

test('REG-02 an envelope-key item id can never be created, so a signup cannot replay another attendee', async () => {
  for (const id of ['commandId', 'formVersion', 'consent', 'verificationGrant', 'deskId']) {
    assert.equal((await cmd(eventA, 'field.save', { id, label: '충돌', type: 'text' })).status, 400, id);
  }
  const ws = await stored(eventA);
  assert.equal(ws.fields.some((f) => /^(commandid|formversion|consent|verificationgrant|deskid)$/i.test(f.id)), false);
  // Truncation is not a way in: a 101-char id is refused, not cut to 100.
  assert.equal((await cmd(eventA, 'field.save', { id: `field-${'b'.repeat(96)}`, label: '길다', type: 'text' })).status, 400);
  // The default company item can be re-added, nothing else outside the field-<uuid> shape.
  assert.equal((await cmd(eventB, 'field.delete', { id: 'company' })).status, 200);
  assert.equal((await cmd(eventB, 'field.save', { id: 'company', label: '소속', type: 'checkbox' })).status, 400);
  assert.equal((await cmd(eventB, 'field.save', { id: 'company', label: '소속', type: 'text', protectExistingAnswers: true })).status, 200);
});

test('REG-07 hiding a field at the desk updates the published copy without reopening registration', async () => {
  const live = `reg-live-${suffix}`;
  await insertEvent(harness.database, { orgId: LEGACY_ORG, id: live, slug: live, payload: { ...eventPayload(live), stage: 'LIVE' }, workspace: emptyWorkspace() });
  await insertMembership(harness.database, manager, live, ['all']);
  try {
    assert.equal((await cmd(live, 'field.save', { id: 'field-secret', label: '민감 정보', type: 'text', showAtDesk: true })).status, 200);
    assert.equal((await cmd(live, 'form.publish', { consentText: '동의' })).status, 200);
    assert.equal((await cmd(live, 'form.close', {})).status, 200);
    const before = await stored(live);
    assert.equal(before.registrationOpen, false);
    assert.equal(before.publishedFields.find((f) => f.id === 'field-secret').showAtDesk, true);
    assert.equal((await cmd(live, 'field.save', { id: 'field-secret', label: '민감 정보', type: 'text', showAtDesk: false })).status, 200);
    const after = await stored(live);
    assert.equal(after.publishedFields.find((f) => f.id === 'field-secret').showAtDesk, false);
    assert.equal(after.registrationOpen, false, 'toggling the desk flag does not reopen registration');
    assert.equal(after.publishedVersion, before.publishedVersion);
    assert.equal(after.publishedFields.find((f) => f.id === 'field-secret').label, '민감 정보');
  } finally { await deleteFixtureRows(harness.database, { eventIds: [live] }); }
});

test('REG-02 answers outlive a deleted item: re-adding the id under another kind is refused', async () => {
  assert.equal((await cmd(eventA, 'field.save', { id: 'field-keep', label: '보존', type: 'text' })).status, 200);
  assert.equal((await cmd(eventA, 'form.publish', { consentText: '동의' })).status, 200);
  const made = await cmd(eventA, 'participant.create', { name: '보존 참가자', phone: '01022220001', answers: { 'field-keep': '값' } });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  assert.equal((await cmd(eventA, 'field.delete', { id: 'field-keep' })).status, 200);
  const again = await cmd(eventA, 'field.save', { id: 'field-keep', label: '보존', type: 'checkbox', protectExistingAnswers: true });
  assert.equal(again.status, 409, JSON.stringify(again.json));
  assert.equal((await cmd(eventA, 'field.save', { id: 'field-keep', label: '보존', type: 'text', protectExistingAnswers: true })).status, 200);
});

test('REG-06 export headers map back to their own fields (repeated, renamed-unpublished and case-differing labels)', () => {
  const none = new Set();
  // "직급 (field-b)" is the second item with the same label.
  assert.deepEqual(detectExtraColumns(['직급', '직급 (field-b)'], [{ id: 'field-a', label: '직급' }, { id: 'field-b', label: '직급' }], none), { 'field-a': '0', 'field-b': '1' });
  // The id suffix wins even when the columns are reordered or the draft label changed.
  assert.deepEqual(detectExtraColumns(['직급 (field-b)', '직급'], [{ id: 'field-a', label: '직급' }, { id: 'field-b', label: '직책' }], none), { 'field-b': '0', 'field-a': '1' });
  // Renamed in the draft but not published yet: the file still carries the published label.
  assert.deepEqual(detectExtraColumns(['사번', '직급'], [{ id: 'field-job', label: '직위' }, { id: 'field-emp', label: '사번' }], none, { 'field-job': '직급' }), { 'field-emp': '0', 'field-job': '1' });
  // Dept / dept stay two fields, and the id suffix is case-sensitive.
  assert.deepEqual(detectExtraColumns(['Dept', 'dept'], [{ id: 'field-d2', label: 'dept' }, { id: 'field-d1', label: 'Dept' }], none), { 'field-d1': '0', 'field-d2': '1' });
  assert.deepEqual(detectExtraColumns(['이름 (FIELD-X)'], [{ id: 'field-x', label: '다른' }], none), {});
  // Columns the standard fields took are not reused.
  assert.deepEqual(detectExtraColumns(['직급'], [{ id: 'field-a', label: '직급' }], new Set(['0'])), {});
});

test('REG-03 the roster source carries extra items, clamps long values and keeps the action column', () => {
  const read = (rel) => fs.readFileSync(path.join(__dirname, '../apps/web', rel), 'utf8');
  const list = read('app/console/events/[id]/participants/ParticipantList.tsx');
  assert.match(list, /listFields\.map\(\(field\) => <th/);
  const css = read('app/console/events/[id]/participants/participants.module.css');
  assert.match(css, /\.answerColumn > span \{[^}]*-webkit-line-clamp: 2/);
  assert.match(css, /\.cardMore \{[^}]*-webkit-line-clamp: 2/, 'a phone card keeps long answers to two lines');
  assert.match(css, /\.table \.actionColumn \{[^}]*position: sticky;[^}]*inset-inline-end: 0/);
});

test('REG-02 the public signup request sets its envelope keys after the answers', () => {
  const form = fs.readFileSync(path.join(__dirname, '../apps/web/app/event/[slug]/register/use-application.ts'), 'utf8');
  const loop = form.indexOf('body[field.id] = value === true');
  const envelope = form.indexOf('body.commandId = randomCommandId()');
  assert.ok(loop > 0 && envelope > loop, 'an answer can never overwrite commandId/formVersion/consent');
});

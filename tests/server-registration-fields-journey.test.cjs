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
  for (const id of ['__proto__', 'constructor', 'prototype', 'email', 'group', 'answers', 'has space', 'a/b', '가나다']) {
    const response = await cmd(eventB, 'field.save', { id, label: '나쁜 항목', type: 'text' });
    assert.equal(response.status, 400, `${id}: ${JSON.stringify(response.json)}`);
  }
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
    assert.equal((await stored(copyId)).fields.find((f) => f.id === 'field-desk').showAtDesk, true);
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

test('REG-06 import maps an export header "라벨 (항목 ID)" to its own field and the list shows extra items', () => {
  const wizard = fs.readFileSync(path.join(__dirname, '../apps/web/app/console/events/[id]/participants/import/ImportWizard.tsx'), 'utf8');
  assert.match(wizard, /`\$\{field\.label\} \(\$\{field\.id\}\)`/, 'exact export header form is recognised');
  const list = fs.readFileSync(path.join(__dirname, '../apps/web/app/console/events/[id]/participants/ParticipantList.tsx'), 'utf8');
  assert.match(list, /listFields\.map\(\(field\) => <th/);
  assert.match(list, /"아니요"/);
});

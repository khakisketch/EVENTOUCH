'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { startApiHarness, insertAccount, insertEvent, insertMembership, sessionCookie, requestJson, LEGACY_ORG } = require('./helpers/postgres-api-server.cjs');
const { floorplanPng } = require('./helpers/floorplan-image.cjs');
const { emptyWorkspace } = require('../server/state');

let harness, cookie, managerCookie, image, second, foreign, large, pdf;
const id = 'timetable-event';
const otherId = 'timetable-other';
const commandId = () => `tt-${randomUUID()}`;
const eventPayload = (eventId) => ({ id: eventId, slug: eventId, name: '합성 타임테이블 행사', date: '2027-01-16', stage: 'LIVE', features: [] });
const command = (name, payload, who = cookie, eventId = id) => requestJson(harness.baseUrl, `/api/events/${eventId}/commands`, { method: 'POST', cookie: who, body: { commandId: commandId(), command: name, payload } });
const save = (payload, who) => command('timetable.save', payload, who);
async function upload(eventId, bytes, type = 'image/png', name = 'table.png') {
  const response = await fetch(`${harness.baseUrl}/api/events/${eventId}/files?name=${name}&commandId=${commandId()}`, { method: 'POST', headers: { cookie, 'content-type': type }, body: bytes });
  assert.equal(response.status, 201);
  return (await response.json()).file;
}
const publicRead = () => requestJson(harness.baseUrl, `/api/public/events/${id}`);
const publicFile = (fileId) => fetch(`${harness.baseUrl}/api/public/events/${id}/files/${fileId}`);
const empty = { fileId: '', alt: '' };

before(async () => {
  harness = await startApiHarness();
  await insertAccount(harness.database, { id: 'tt-owner', role: 'AGENCY', name: '운영자', email: 'tt-owner@fixture.invalid', orgId: LEGACY_ORG });
  await insertAccount(harness.database, { id: 'tt-manager', role: 'MANAGER', name: '매니저', email: 'tt-manager@fixture.invalid', orgId: LEGACY_ORG });
  await insertEvent(harness.database, { id, slug: id, orgId: LEGACY_ORG, payload: eventPayload(id), workspace: emptyWorkspace() });
  await insertEvent(harness.database, { id: otherId, slug: otherId, orgId: LEGACY_ORG, payload: eventPayload(otherId), workspace: emptyWorkspace() });
  await insertMembership(harness.database, 'tt-manager', id, ['page']);
  cookie = await sessionCookie(harness, 'tt-owner');
  managerCookie = await sessionCookie(harness, 'tt-manager');
  const png = floorplanPng();
  image = await upload(id, png);
  second = await upload(id, png, 'image/png', 'second.png');
  foreign = await upload(otherId, png);
  large = await upload(id, Buffer.concat([png, Buffer.alloc(500000 - png.length)]));
  pdf = await upload(id, Buffer.from('%PDF-1.4\n%%EOF\n'), 'application/pdf', 'x.pdf');
});
after(async () => { if (harness) await harness.close(); });

test('timetable saves, is served publicly only through the projection, and can be replaced and removed', async () => {
  assert.equal((await publicRead()).json.workspace.timetable, undefined, 'nothing public before it is set');
  assert.equal((await publicFile(image.fileId)).status, 404);
  const saved = await save({ timetable: { image: { fileId: image.fileId }, alt: ' 1층과 지하 1층 시간표 ' }, expected: empty });
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  assert.equal(saved.json.timetable.alt, '1층과 지하 1층 시간표');
  assert.deepEqual((await publicRead()).json.workspace.timetable, { image: { fileId: image.fileId }, alt: '1층과 지하 1층 시간표' });
  assert.equal((await publicFile(image.fileId)).status, 200);
  assert.equal((await publicFile(second.fileId)).status, 404, 'unrelated uploads stay private');
  const replaced = await save({ timetable: { image: { fileId: second.fileId }, alt: '새 시간표' }, expected: { fileId: image.fileId, alt: '1층과 지하 1층 시간표' } });
  assert.equal(replaced.status, 200, JSON.stringify(replaced.json));
  assert.equal((await publicFile(second.fileId)).status, 200);
  assert.equal((await publicFile(image.fileId)).status, 404, 'a replaced image is no longer served');
  const removed = await save({ timetable: null, expected: { fileId: second.fileId, alt: '새 시간표' } });
  assert.equal(removed.status, 200);
  assert.equal((await publicRead()).json.workspace.timetable, undefined);
  assert.equal((await publicFile(second.fileId)).status, 404);
  const audit = (await harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [id])).rows[0].payload;
  assert.equal(audit.timetable, undefined);
  assert.ok(audit.audit.some((entry) => JSON.stringify(entry).includes('timetable.save')));
});

test('validation rejects foreign, oversized, wrong-type, missing alt and stale guards', async () => {
  const ok = await save({ timetable: { image: { fileId: image.fileId }, alt: '시간표' }, expected: empty });
  assert.equal(ok.status, 200);
  const current = { fileId: image.fileId, alt: '시간표' };
  assert.equal((await save({ timetable: { image: { fileId: second.fileId }, alt: '변경' }, expected: empty })).status, 409, 'stale guard');
  assert.equal((await save({ timetable: { image: { fileId: foreign.fileId }, alt: '다른 행사' }, expected: current })).status, 404);
  assert.equal((await save({ timetable: { image: { fileId: large.fileId }, alt: '크기' }, expected: current })).status, 400);
  assert.equal((await save({ timetable: { image: { fileId: pdf.fileId }, alt: '형식' }, expected: current })).status, 400);
  assert.equal((await save({ timetable: { image: { fileId: image.fileId }, alt: '  ' }, expected: current })).status, 400);
  assert.equal((await save({ timetable: { image: { fileId: image.fileId }, alt: 'x'.repeat(241) }, expected: current })).status, 400);
  assert.equal((await save({ timetable: { image: { fileId: image.fileId }, alt: '시간표' } })).status, 400, 'expected is required');
  assert.equal((await save({ expected: current })).status, 400, 'omitting timetable is not a removal');
  const kept = (await harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [id])).rows[0].payload;
  assert.equal(kept.timetable.image.fileId, image.fileId);
});

test('permission follows program.save and the page switch hides the image', async () => {
  const denied = await save({ timetable: null, expected: { fileId: image.fileId, alt: '시간표' } }, managerCookie);
  assert.equal(denied.status, 403, JSON.stringify(denied.json));
  await insertMembership(harness.database, 'tt-manager', otherId, ['programs']);
  const row = (await harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [id])).rows[0];
  row.payload.pageExperience = { published: { showPrograms: false } };
  await harness.database.query('UPDATE event_workspaces SET payload=$2::jsonb WHERE event_id=$1', [id, JSON.stringify(row.payload)]);
  assert.equal((await publicRead()).json.workspace.timetable, undefined);
  assert.equal((await publicFile(image.fileId)).status, 404);
  row.payload.pageExperience.published.showPrograms = true;
  await harness.database.query('UPDATE event_workspaces SET payload=$2::jsonb WHERE event_id=$1', [id, JSON.stringify(row.payload)]);
  assert.equal((await publicFile(image.fileId)).status, 200);
});

test('public payload carries only published programs next to the timetable', async () => {
  const base = { date: '2027-01-16', start: '10:00', end: '11:00' };
  assert.equal((await command('program.save', { ...base, title: '공개 프로그램', place: '메인 무대', published: true })).status, 201);
  assert.equal((await command('program.save', { ...base, title: '숨김 프로그램', place: '비공개실', published: false })).status, 201);
  const workspace = (await publicRead()).json.workspace;
  assert.deepEqual(workspace.program.map((item) => item.title), ['공개 프로그램']);
  assert.ok(workspace.timetable);
});

test('a copied event never reuses the timetable file', async () => {
  const duplicate = await requestJson(harness.baseUrl, `/api/events/${id}/duplicate`, { method: 'POST', cookie, body: { commandId: commandId(), name: '복제 합성 행사', slug: 'timetable-copy' } });
  assert.equal(duplicate.status, 201, JSON.stringify(duplicate.json));
  const copied = (await harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [duplicate.json.event.id])).rows[0].payload;
  assert.equal(copied.timetable, undefined);
});

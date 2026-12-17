'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { startApiHarness, insertAccount, insertEvent, insertMembership, sessionCookie, requestJson, LEGACY_ORG } = require('./helpers/postgres-api-server.cjs');
const { floorplanPng } = require('./helpers/floorplan-image.cjs');
const { emptyWorkspace } = require('../server/state');

let harness, cookie, staffCookie, image, second, foreign, large, pdf;
const id = 'program-image-event';
const otherId = 'program-image-other';
const commandId = () => `pi-${randomUUID()}`;
const eventPayload = (eventId) => ({ id: eventId, slug: eventId, name: '합성 일정 이미지 행사', date: '2027-01-16', stage: 'LIVE', features: [] });
const command = (name, payload, who = cookie, eventId = id, cid = commandId()) => requestJson(harness.baseUrl, `/api/events/${eventId}/commands`, { method: 'POST', cookie: who, body: { commandId: cid, command: name, payload } });
const base = { date: '2027-01-16', start: '10:00', end: '11:00' };
async function upload(eventId, bytes, type = 'image/png', name = 'session.png') {
  const response = await fetch(`${harness.baseUrl}/api/events/${eventId}/files?name=${name}&commandId=${commandId()}`, { method: 'POST', headers: { cookie, 'content-type': type }, body: bytes });
  assert.equal(response.status, 201);
  return (await response.json()).file;
}
const publicRead = () => requestJson(harness.baseUrl, `/api/public/events/${id}`);
const publicFile = (fileId) => fetch(`${harness.baseUrl}/api/public/events/${id}/files/${fileId}`);
const stored = async () => (await harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [id])).rows[0].payload;

before(async () => {
  harness = await startApiHarness();
  await insertAccount(harness.database, { id: 'pi-owner', role: 'AGENCY', name: '운영자', email: 'pi-owner@fixture.invalid', orgId: LEGACY_ORG });
  await insertAccount(harness.database, { id: 'pi-staff', role: 'STAFF', name: '스태프', email: 'pi-staff@fixture.invalid', orgId: LEGACY_ORG });
  await insertEvent(harness.database, { id, slug: id, orgId: LEGACY_ORG, payload: eventPayload(id), workspace: emptyWorkspace() });
  await insertEvent(harness.database, { id: otherId, slug: otherId, orgId: LEGACY_ORG, payload: eventPayload(otherId), workspace: emptyWorkspace() });
  await insertMembership(harness.database, 'pi-staff', id, ['checkin']);
  cookie = await sessionCookie(harness, 'pi-owner');
  staffCookie = await sessionCookie(harness, 'pi-staff');
  const png = floorplanPng();
  image = await upload(id, png);
  second = await upload(id, png, 'image/png', 'second.png');
  foreign = await upload(otherId, png);
  large = await upload(id, Buffer.concat([png, Buffer.alloc(500000 - png.length)]));
  pdf = await upload(id, Buffer.from('%PDF-1.4\n%%EOF\n'), 'application/pdf', 'x.pdf');
});
after(async () => { if (harness) await harness.close(); });

test('a session image saves with a description, stays out of the public payload until published, then is served only while referenced', async () => {
  const draft = await command('program.save', { ...base, title: '이미지 일정', mode: 'draft', image: { fileId: image.fileId, alt: ' 무대 배치도 ' } });
  assert.equal(draft.status, 201, JSON.stringify(draft.json));
  assert.equal(draft.json.program.draft.image.alt, '무대 배치도');
  assert.equal(draft.json.program.published, false, 'a new draft is not public');
  const programId = draft.json.program.id;
  assert.equal((await publicRead()).json.workspace.program.length, 0);
  assert.equal((await publicFile(image.fileId)).status, 404, 'a draft image is not served');

  const published = await command('program.publish', { id: programId, published: true, expectedVersion: draft.json.program.version });
  assert.equal(published.status, 200, JSON.stringify(published.json));
  const item = (await publicRead()).json.workspace.program[0];
  assert.deepEqual(item.image, { fileId: image.fileId, alt: '무대 배치도' }, 'only the id and the description are public');
  assert.equal((await publicFile(image.fileId)).status, 200);
  assert.equal((await publicFile(second.fileId)).status, 404, 'an unreferenced upload stays private');

  const swapped = await command('program.save', { id: programId, ...base, title: '이미지 일정', mode: 'draft', expectedVersion: published.json.program.version, image: { fileId: second.fileId, alt: '새 배치도' } });
  assert.equal(swapped.status, 200, JSON.stringify(swapped.json));
  assert.equal((await publicFile(image.fileId)).status, 200, 'the published image stays until the new draft is published');
  assert.equal((await publicFile(second.fileId)).status, 404);
  const republished = await command('program.publish', { id: programId, published: true, expectedVersion: swapped.json.program.version });
  assert.equal(republished.status, 200);
  assert.equal((await publicFile(second.fileId)).status, 200);
  assert.equal((await publicFile(image.fileId)).status, 404, 'a replaced image is no longer served');

  const kept = await command('program.save', { id: programId, ...base, title: '이미지 일정', mode: 'draft', expectedVersion: republished.json.program.version });
  assert.equal(kept.json.program.draft.image.fileId, second.fileId, 'omitting image keeps it');

  const cleared = await command('program.save', { id: programId, ...base, title: '이미지 일정', mode: 'draft', expectedVersion: kept.json.program.version, image: null });
  assert.equal(cleared.json.program.draft.image, null);
  const clearedPublish = await command('program.publish', { id: programId, published: true, expectedVersion: cleared.json.program.version });
  assert.equal(clearedPublish.status, 200);
  assert.equal((await publicRead()).json.workspace.program[0].image, undefined);
  assert.equal((await publicFile(second.fileId)).status, 404);
});

test('an unpublished session never exposes its image', async () => {
  const hidden = await command('program.save', { ...base, title: '숨김 일정', published: false, image: { fileId: image.fileId, alt: '숨김 그림' } });
  assert.equal(hidden.status, 201, JSON.stringify(hidden.json));
  const workspace = (await publicRead()).json.workspace;
  assert.equal(workspace.program.some((item) => item.title === '숨김 일정'), false);
  assert.equal((await publicFile(image.fileId)).status, 404);
  assert.equal(JSON.stringify(workspace).includes(image.fileId), false);
});

test('validation rejects a foreign, oversized, wrong-type or undescribed image and keeps the saved one', async () => {
  const saved = await command('program.save', { ...base, title: '검증 일정', published: true, image: { fileId: image.fileId, alt: '검증 그림' } });
  assert.equal(saved.status, 201, JSON.stringify(saved.json));
  const programId = saved.json.program.id;
  const attempt = (picture) => command('program.save', { id: programId, ...base, title: '검증 일정', published: true, image: picture });
  assert.equal((await attempt({ fileId: foreign.fileId, alt: '다른 행사' })).status, 404);
  assert.equal((await attempt({ fileId: large.fileId, alt: '크기' })).status, 400);
  assert.equal((await attempt({ fileId: pdf.fileId, alt: '형식' })).status, 400);
  const noAlt = await attempt({ fileId: image.fileId, alt: '   ' });
  assert.equal(noAlt.status, 400);
  assert.equal(noAlt.json.field, 'imageAlt');
  assert.equal((await attempt({ fileId: image.fileId, alt: 'x'.repeat(241) })).status, 400);
  assert.equal((await attempt({ fileId: image.fileId })).status, 400);
  assert.equal((await attempt('image')).status, 400);
  const workspace = await stored();
  assert.equal(workspace.program.find((item) => item.id === programId).image.fileId, image.fileId);
});

test('a repeated save with the same command id is one write (idempotent receipt)', async () => {
  const cid = commandId();
  const payload = { ...base, id: 'idem-session', title: '멱등 일정', published: true, image: { fileId: image.fileId, alt: '멱등 그림' } };
  const first = await command('program.save', payload, cookie, id, cid);
  const again = await command('program.save', payload, cookie, id, cid);
  assert.equal(first.status, 201, JSON.stringify(first.json));
  assert.equal(again.status, 200, 'a replay answers from the receipt');
  assert.deepEqual(again.json.program, first.json.program);
  assert.equal((await stored()).program.filter((item) => item.id === 'idem-session').length, 1);
});

test('STAFF cannot save or remove a session image', async () => {
  const denied = await command('program.save', { ...base, title: '권한 일정', image: { fileId: image.fileId, alt: '권한' } }, staffCookie);
  assert.equal(denied.status, 403, JSON.stringify(denied.json));
  const before = await stored();
  const target = before.program.find((item) => item.image);
  const removal = await command('program.save', { id: target.id, ...base, title: target.title, published: true, image: null }, staffCookie);
  assert.equal(removal.status, 403);
  assert.ok((await stored()).program.find((item) => item.id === target.id).image, 'the image is still there');
});

test('a copied event never reuses a session image file', async () => {
  const duplicate = await requestJson(harness.baseUrl, `/api/events/${id}/duplicate`, { method: 'POST', cookie, body: { commandId: commandId(), name: '복제 합성 일정', slug: 'program-image-copy' } });
  assert.equal(duplicate.status, 201, JSON.stringify(duplicate.json));
  const copied = (await harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [duplicate.json.event.id])).rows[0].payload;
  assert.ok(copied.program.length > 0);
  for (const item of copied.program) {
    assert.ok(!item.image, 'live copy has no image');
    assert.ok(!item.draft || !item.draft.image, 'draft copy has no image');
  }
});

test('a guest-uploaded file cannot become a session image (save), and a file deleted after save blocks publication', async () => {
  const guestFile = `file-${randomUUID()}`;
  await harness.database.query(
    `INSERT INTO stored_files (id, event_id, storage_key, original_name, content_type, size_bytes, created_by)
     VALUES ($1, $2, $3, 'g.png', 'image/png', 4, NULL)`, [guestFile, id, `eventouch/${id}/${guestFile}`]);
  const refused = await command('program.save', { ...base, title: '게스트 파일', image: { fileId: guestFile, alt: '게스트' } });
  assert.equal(refused.status, 400, JSON.stringify(refused.json));
  const draft = await command('program.save', { ...base, title: '삭제될 파일', mode: 'draft', image: { fileId: second.fileId, alt: '곧 삭제' } });
  assert.equal(draft.status, 201, JSON.stringify(draft.json));
  await harness.database.query('UPDATE stored_files SET deleted_at = now() WHERE id = $1', [second.fileId]);
  const publish = await command('program.publish', { id: draft.json.program.id, published: true, expectedVersion: draft.json.program.version });
  assert.equal(publish.status, 404, JSON.stringify(publish.json));
  assert.equal((await stored()).program.find((item) => item.id === draft.json.program.id).published, false);
});

test('the programs permission lets a MANAGER save a session image, while the STAFF role stays refused even with that grant', async () => {
  await insertAccount(harness.database, { id: 'pi-manager-programs', role: 'MANAGER', name: '프로그램 매니저', email: 'pi-manager-programs@fixture.invalid', orgId: LEGACY_ORG });
  await insertMembership(harness.database, 'pi-manager-programs', id, ['programs']);
  const manager = await sessionCookie(harness, 'pi-manager-programs');
  const fresh = await upload(id, floorplanPng(), 'image/png', 'manager.png');
  const saved = await command('program.save', { ...base, title: '프로그램 권한 매니저', image: { fileId: fresh.fileId, alt: '매니저 그림' } }, manager);
  assert.equal(saved.status, 201, JSON.stringify(saved.json));
  assert.equal(saved.json.program.image.fileId, fresh.fileId);
  await insertAccount(harness.database, { id: 'pi-staff-programs', role: 'STAFF', name: '프로그램 스태프', email: 'pi-staff-programs@fixture.invalid', orgId: LEGACY_ORG });
  await insertMembership(harness.database, 'pi-staff-programs', id, ['programs']);
  const staff = await sessionCookie(harness, 'pi-staff-programs');
  const refused = await command('program.save', { ...base, title: '스태프 시도', image: { fileId: fresh.fileId, alt: '스태프 그림' } }, staff);
  assert.equal(refused.status, 403, JSON.stringify(refused.json));
});

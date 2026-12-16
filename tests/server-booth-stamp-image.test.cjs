'use strict';
const { test: nodeTest, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { databaseUrl, startApiHarness, insertAccount, insertEvent, sessionCookie, requestJson, LEGACY_ORG } = require('./helpers/postgres-api-server.cjs');
const { floorplanPng } = require('./helpers/floorplan-image.cjs');

const test = databaseUrl ? nodeTest : (name, fn) => nodeTest(name, { skip: 'isolated PostgreSQL required' }, fn);
let h, cookie, dir, imageA, imageB, foreign, text;

before(async () => {
  if (!databaseUrl) return;
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eventouch-stamp-'));
  h = await startApiHarness({ storageDir: dir });
  await insertAccount(h.database, { orgId: LEGACY_ORG, id: 'agency', role: 'AGENCY', name: 'agency', email: 'agency@example.test' });
  cookie = await sessionCookie(h, 'agency');
  for (const id of ['stamp-event', 'stamp-foreign']) {
    await insertEvent(h.database, { orgId: LEGACY_ORG, id, slug: id,
      payload: { id, slug: id, stage: 'LIVE', features: ['stamp'] },
      workspace: { booths: [], visits: [] } });
  }
  async function upload(eventId, name, type = 'image/png', body = floorplanPng()) {
    const r = await fetch(`${h.baseUrl}/api/events/${eventId}/files?name=${name}&commandId=${crypto.randomUUID()}`,
      { method: 'POST', headers: { cookie, 'content-type': type }, body });
    assert.equal(r.status, 201);
    return (await r.json()).file;
  }
  imageA = await upload('stamp-event', 'a.png');
  imageB = await upload('stamp-event', 'b.png');
  foreign = await upload('stamp-foreign', 'f.png');
  // A stored non-image row proves the content-type allow-list without a second upload route.
  text = `file-${crypto.randomUUID()}`;
  await h.database.query(
    `INSERT INTO stored_files (id, event_id, storage_key, original_name, content_type, size_bytes)
     VALUES ($1, 'stamp-event', $2, 'x.pdf', 'application/pdf', 4)`, [text, `eventouch/stamp-event/${text}`]);
});
after(async () => { if (h) await h.close(); if (dir) fs.rmSync(dir, { recursive: true, force: true }); });

const save = (payload) => requestJson(h.baseUrl, '/api/events/stamp-event/commands', {
  method: 'POST', cookie, body: { command: 'booth.save', commandId: crypto.randomUUID(), payload },
});
const publicFile = (id) => requestJson(h.baseUrl, `/api/public/events/stamp-event/files/${id}`);
const base = { name: '부스', zone: '', status: 'OPEN', capacity: 0, limit: 2 };
async function stored() {
  return (await h.database.query("SELECT payload FROM event_workspaces WHERE event_id='stamp-event'")).rows[0].payload.booths;
}

test('stampImage is accepted, replaced, kept when omitted and removed with null', async () => {
  const created = await save({ ...base, stampImage: { fileId: imageA.fileId } });
  assert.equal(created.status, 201);
  assert.equal(created.json.booth.stampImage.fileId, imageA.fileId);
  const id = created.json.booth.id;
  const kept = await save({ ...base, id, name: '이름만 변경' });
  assert.equal(kept.status, 200);
  assert.equal(kept.json.booth.stampImage.fileId, imageA.fileId);
  const replaced = await save({ ...base, id, stampImage: { fileId: imageB.fileId } });
  assert.equal(replaced.json.booth.stampImage.fileId, imageB.fileId);
  const removed = await save({ ...base, id, stampImage: null });
  assert.equal(removed.status, 200);
  assert.equal(Object.hasOwn(removed.json.booth, 'stampImage'), false);
  assert.equal(Object.hasOwn((await stored())[0], 'stampImage'), false);
});

test('older guarded editors without stampImage keep working and keep the image', async () => {
  const created = await save({ ...base, name: '가드', stampImage: { fileId: imageA.fileId } });
  const b = created.json.booth;
  const expectedBooth = { name: b.name, zone: b.zone, status: b.status, capacity: b.capacity, limit: b.limit, startsAt: '', endsAt: '' };
  const res = await save({ ...base, name: '가드', id: b.id, limit: 3, expectedBooth });
  assert.equal(res.status, 200);
  assert.equal(res.json.booth.stampImage.fileId, imageA.fileId);
});

test('another event file, a wrong content type and unknown files are rejected without a change', async () => {
  const before = JSON.stringify(await stored());
  assert.equal((await save({ ...base, name: '외부', stampImage: { fileId: foreign.fileId } })).status, 404);
  assert.equal((await save({ ...base, name: '형식', stampImage: { fileId: text } })).status, 400);
  assert.equal((await save({ ...base, name: '없음', stampImage: { fileId: 'nope' } })).status, 404);
  assert.equal((await save({ ...base, name: '주소', stampImage: { url: 'https://example.test/a.png' } })).status, 400);
  assert.equal(JSON.stringify(await stored()), before);
});

test('public read serves only a stamp image referenced by a booth', async () => {
  const spare = await h.database.query("SELECT payload FROM event_workspaces WHERE event_id='stamp-event'");
  const referenced = new Set(spare.rows[0].payload.booths.map((b) => b.stampImage && b.stampImage.fileId));
  const unreferenced = [imageA, imageB].find((f) => !referenced.has(f.fileId));
  assert.ok(unreferenced);
  assert.equal((await publicFile(unreferenced.fileId)).status, 404);
  const created = await save({ ...base, name: '공개', stampImage: { fileId: unreferenced.fileId } });
  assert.equal(created.status, 201);
  assert.equal((await publicFile(unreferenced.fileId)).status, 200);
  const projected = (await requestJson(h.baseUrl, '/api/public/events/stamp-event')).json.workspace.booths
    .find((b) => b.id === created.json.booth.id);
  assert.deepEqual(projected.stampImage, { fileId: unreferenced.fileId });
  await save({ ...base, id: created.json.booth.id, name: '공개', stampImage: null });
  assert.equal((await publicFile(unreferenced.fileId)).status, 404);
});

test('the per-person count is capped at 99 on new or changed values; older stored values stay saveable', async () => {
  assert.equal((await save({ ...base, name: '많음', limit: 100 })).status, 400);
  assert.equal((await save({ ...base, name: '많음', limit: 1000000 })).status, 400);
  const ok = await save({ ...base, name: '최대', limit: 99 });
  assert.equal(ok.status, 201);
  // Simulate data stored before the cap, then edit without touching the count.
  const row = await h.database.query("SELECT payload FROM event_workspaces WHERE event_id='stamp-event'");
  const ws = row.rows[0].payload;
  ws.booths.find((b) => b.id === ok.json.booth.id).limit = 150;
  await h.database.query("UPDATE event_workspaces SET payload=$1::jsonb WHERE event_id='stamp-event'", [JSON.stringify(ws)]);
  assert.equal((await save({ ...base, id: ok.json.booth.id, name: '최대', limit: 150 })).status, 200);
  const raised = await save({ ...base, id: ok.json.booth.id, name: '최대', limit: 151 });
  assert.equal(raised.status, 400);
  assert.equal((await save({ ...base, id: ok.json.booth.id, name: '최대', limit: 5 })).status, 200);
});

test('a guest-uploaded file and a deleted file cannot become a stamp image', async () => {
  const guestFile = `file-${crypto.randomUUID()}`;
  await h.database.query(
    `INSERT INTO stored_files (id, event_id, storage_key, original_name, content_type, size_bytes, created_by)
     VALUES ($1, 'stamp-event', $2, 'g.png', 'image/png', 4, NULL)`, [guestFile, `eventouch/stamp-event/${guestFile}`]);
  const deletedFile = `file-${crypto.randomUUID()}`;
  await h.database.query(
    `INSERT INTO stored_files (id, event_id, storage_key, original_name, content_type, size_bytes, created_by, deleted_at)
     VALUES ($1, 'stamp-event', $2, 'd.png', 'image/png', 4, 'agency', now())`, [deletedFile, `eventouch/stamp-event/${deletedFile}`]);
  assert.equal((await save({ ...base, name: '게스트', stampImage: { fileId: guestFile } })).status, 400);
  assert.equal((await save({ ...base, name: '삭제', stampImage: { fileId: deletedFile } })).status, 404);
});

test('the stamp image is part of the edit guard: a concurrent change conflicts, an unchanged image does not', async () => {
  const created = await save({ ...base, name: '가드 이미지', stampImage: { fileId: imageA.fileId } });
  const b = created.json.booth;
  const guard = (stampImage) => ({ name: b.name, zone: b.zone, status: b.status, capacity: b.capacity, limit: b.limit, startsAt: '', endsAt: '', stampImage });
  assert.equal((await save({ ...base, name: '가드 이미지', id: b.id, expectedBooth: guard(imageA.fileId) })).status, 200);
  const stale = await save({ ...base, name: '가드 이미지', id: b.id, expectedBooth: guard(null) });
  assert.equal(stale.status, 409);
  assert.equal(stale.json.code, 'BOOTH_CHANGED');
  assert.equal((await save({ ...base, name: '가드 이미지', id: b.id, expectedBooth: guard(5) })).status, 400);
});

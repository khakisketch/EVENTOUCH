'use strict';

// 결과 보고서 slide deck: default deck at creation (frozen snapshot only),
// strict slide validation on update, successor copy, and the privacy of the
// frozen aggregates. Evidence photos enter through the real evidence.photo.add
// command; uploaded files are operator rows in stored_files.

const { test: nodeTest, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { databaseUrl, startApiHarness, insertAccount, insertEvent, sessionCookie, requestJson, LEGACY_ORG } = require('./helpers/postgres-api-server.cjs');
const { emptyWorkspace } = require('../server/state');
const slides = require('../apps/web/lib/report-slides.cjs');

const test = databaseUrl
  ? nodeTest
  : (name, fn) => nodeTest(name, { skip: 'set EVENTOUCH_TEST_DATABASE_URL to an isolated PostgreSQL test database' }, fn);

const EVENT = 'slides-event';
const OTHER_EVENT = 'slides-other';
let harness;
let storageDir;
let cookie;

function send(command, payload, id = `slides-${crypto.randomUUID()}`, eventId = EVENT) {
  return requestJson(harness.baseUrl, `/api/events/${eventId}/commands`, { method: 'POST', cookie, body: { commandId: id, command, payload } });
}

async function addFile(eventId, { createdBy = 'slides-agency', type = 'image/png', name = 'slide.png' } = {}) {
  const id = `file-${crypto.randomUUID()}`;
  const bytes = Buffer.from(`slide-bytes-${id}`);
  await harness.database.query(
    `INSERT INTO stored_files (id, event_id, storage_key, original_name, content_type, size_bytes, created_by, width_px, height_px)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 800, 600)`,
    [id, eventId, id, name, type, bytes.length, createdBy]
  );
  fs.writeFileSync(path.join(storageDir, id), bytes);
  return id;
}

async function addEvidence(section, count) {
  const ids = [];
  for (let i = 0; i < count; i += 1) {
    const fileId = await addFile(EVENT, { name: `${section}-${i}.png` });
    const added = await send('evidence.photo.add', { section, image: { fileId } });
    assert.equal(added.status, 201, JSON.stringify(added.json));
    ids.push(fileId);
  }
  return ids;
}

async function workspace(eventId = EVENT) {
  return (await harness.database.query('SELECT payload FROM event_workspaces WHERE event_id = $1', [eventId])).rows[0].payload;
}

async function setWorkspace(next, eventId = EVENT) {
  await harness.database.query('UPDATE event_workspaces SET payload = $2::jsonb WHERE event_id = $1', [eventId, JSON.stringify(next)]);
}

function seedWorkspace() {
  const base = emptyWorkspace();
  base.venue = { name: '코엑스 그랜드볼룸' };
  base.participants = [
    { id: 'p1', name: '김비밀', phone: '01011112222', email: 'secret1@example.test', company: '비밀회사', status: 'APPROVED', registrationType: 'PRE', group: '일반', everIn: true, inside: false },
    { id: 'p2', name: '이은밀', phone: '01033334444', email: 'secret2@example.test', company: '은밀회사', status: 'APPROVED', registrationType: 'ONSITE', group: '일반', everIn: true, inside: true },
    { id: 'p3', name: '박기밀', phone: '01055556666', email: 'secret3@example.test', company: '기밀회사', status: 'APPROVED', registrationType: 'PRE', group: '일반', everIn: false, inside: false },
  ];
  base.checks = [
    // Newest first, like workspace.checks.unshift().
    { id: 'c4', participantId: 'p3', name: '박기밀', action: 'OUT', deskId: 'd2', corrected: true },
    { id: 'c3', participantId: 'p2', name: '이은밀', action: 'IN', deskId: 'd1' },
    { id: 'c2', participantId: 'p1', name: '김비밀', action: 'OUT', deskId: 'd2' },
    { id: 'c1', participantId: 'p1', name: '김비밀', action: 'IN', deskId: 'd1' },
  ];
  base.modules = [{ id: 'survey-1', type: 'survey', title: '현장 만족도', status: 'CLOSED', questions: ['운영', '프로그램'] }];
  base.responses = [
    { id: 'r1', moduleId: 'survey-1', participantId: 'p1', ratings: { 운영: 5, 프로그램: 5 } },
    { id: 'r2', moduleId: 'survey-1', participantId: 'p2', ratings: { 운영: 4, 프로그램: 3 } },
    { id: 'r3', moduleId: 'survey-1', participantId: 'p3', ratings: { 운영: 1, 프로그램: 2 } },
  ];
  base.booths = [{ id: 'b1', name: '체험 부스', used: 2, capacity: 10 }];
  base.program = [
    { id: 'g1', title: '개회식', date: '2026-12-18', start: '10:00', end: '10:30' },
    { id: 'g2', title: '기조연설', date: '2026-12-18', start: '10:30', end: '11:30' },
  ];
  return base;
}

before(async () => {
  if (!databaseUrl) return;
  storageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eventouch-slides-'));
  harness = await startApiHarness({ storageDir });
  await insertAccount(harness.database, { orgId: LEGACY_ORG, id: 'slides-agency', role: 'AGENCY', name: '합성 운영자', email: 'slides-agency@example.test' });
  cookie = await sessionCookie(harness, 'slides-agency');
  for (const id of [EVENT, OTHER_EVENT]) {
    await insertEvent(harness.database, {
      orgId: LEGACY_ORG, id, slug: id,
      payload: { id, slug: id, name: '슬라이드 검증 행사', date: '2026-12-18', start: '10:00', end: '17:30', capacity: 100, stage: 'ENDED', features: ['survey'] },
      workspace: seedWorkspace(),
    });
  }
});

after(async () => {
  if (harness) await harness.close();
  if (storageDir) fs.rmSync(storageDir, { recursive: true, force: true });
});

const EXPECTED = { total: 3, approved: 3, checked: 2, inside: 1, attendanceReview: 0, cancellationReview: 0 };

async function createReport(title = '슬라이드 보고서') {
  const created = await send('report.create', { title, expectedAttendance: EXPECTED });
  assert.equal(created.status, 201, JSON.stringify(created.json));
  return created.json.report;
}

test('creating a report builds the default 16-slide deck from the frozen snapshot', async () => {
  const spaceIds = await addEvidence('SPACE', 5);
  const stageIds = await addEvidence('STAGE', 1);
  const report = await createReport();

  assert.equal(report.ratio, '16:9');
  assert.equal(report.color, '#E76D26');
  assert.deepEqual(report.slides.map((slide) => slide.kind), [...slides.DEFAULT_ORDER]);
  assert.equal(report.slides.length, 16);
  const byKind = Object.fromEntries(report.slides.map((slide) => [slide.kind, slide]));
  // Auto images: first N evidence photos of the mapped section, capped by the slot count.
  const spaceFiles = byKind.space.images.filter(Boolean).map((image) => image.fileId);
  assert.equal(spaceFiles.length, 3);
  assert.deepEqual(spaceFiles, report.snapshot.evidence.SPACE.slice(0, 3).map((ref) => ref.fileId));
  assert.ok(spaceFiles.every((id) => spaceIds.includes(id)));
  assert.equal(report.snapshot.evidence.SPACE.length, 5, 'every photo is frozen as a ref');
  assert.equal(byKind.stage.images.filter(Boolean).length, 1);
  assert.equal(byKind.stage.images[0].fileId, stageIds[0]);
  assert.equal(byKind.stage.images.length, 4);
  assert.equal(byKind.booth.images.filter(Boolean).length, 0);
  assert.equal(byKind.stage.texts.ops, '[무대]\n- \n\n[음향 / 특효]\n- ');
  assert.equal(byKind.booth.texts.ops, '[부스]\n- \n\n[제작물]\n- ');
  assert.equal(byKind.prepSetup.rows.length, 7);
  // Auto text.
  assert.equal(byKind.cover.texts.title, '슬라이드 검증 행사');
  assert.match(byKind.cover.texts.date, /^\d{4}\.\d{2}\.\d{2}$/);
  assert.equal(byKind.overview.texts.infoDate, '2026년 12월 18일(금)');
  assert.equal(byKind.overview.texts.infoTime, '10:00~17:30');
  assert.equal(byKind.overview.texts.infoVenue, '코엑스 그랜드볼룸');
  assert.equal(byKind.overview.texts.infoParticipant, '3명');
  assert.equal(byKind.overview.texts.infoProgram, '개회식\n기조연설');
  assert.equal(new Set(report.slides.map((slide) => slide.id)).size, 16);
});

test('the snapshot freezes registration, check-out and satisfaction aggregates only', async () => {
  const report = await createReport('집계 보고서');
  const snapshot = report.snapshot;
  assert.deepEqual(snapshot.registration, { preRegistered: 2, onsite: 1 });
  assert.equal(snapshot.checkouts, 1, 'a corrected OUT record does not count');
  // Respondent means 5.0 / 3.5 / 1.5 round to 5 / 4 / 2 -> 매우 만족 / 다소 만족 / 다소 불만족.
  assert.deepEqual(snapshot.satisfaction, { veryGood: 1, good: 1, neutral: 0, bad: 1, veryBad: 0, respondents: 3 });
  assert.deepEqual(snapshot.programList, ['개회식', '기조연설']);
  const figures = slides.dataSlideFigures(snapshot);
  assert.deepEqual(figures.satisfaction.map((level) => level.dots), [2, 2, 0, 2, 0], 'one third of 3 respondents rounds to 2 of 5 dots; none stay empty');
  const text = JSON.stringify(snapshot);
  for (const secret of ['김비밀', '이은밀', '박기밀', '01011112222', 'secret1@example.test', '비밀회사']) {
    assert.ok(!text.includes(secret), `snapshot must not carry ${secret}`);
  }
  assert.ok(!('participants' in snapshot));
});

test('a report with no survey module records no satisfaction instead of inventing one', async () => {
  const noSurvey = seedWorkspace();
  noSurvey.modules = [];
  noSurvey.responses = [];
  await insertEvent(harness.database, {
    orgId: LEGACY_ORG, id: 'slides-nosurvey', slug: 'slides-nosurvey',
    payload: { id: 'slides-nosurvey', slug: 'slides-nosurvey', name: '설문 없는 행사', date: '2026-12-18', start: '10:00', end: '11:00', capacity: 10, stage: 'ENDED', features: [] },
    workspace: noSurvey,
  });
  const created = await send('report.create', { title: '설문 없음', expectedAttendance: EXPECTED }, undefined, 'slides-nosurvey');
  assert.equal(created.status, 201, JSON.stringify(created.json));
  assert.equal(created.json.report.snapshot.satisfaction, null);
});

test('update stores valid slides and ratio; leaving them out changes nothing', async () => {
  const report = await createReport('수정 보고서');
  const own = await addFile(EVENT, { name: 'upload.png' });
  const next = structuredClone(report.slides);
  const stage = next.find((slide) => slide.kind === 'stage');
  stage.texts.ops = '[무대]\n- 메인 무대 설치';
  stage.images[1] = { fileId: own, name: 'ignored-client-name.png' };
  next.find((slide) => slide.kind === 'arrival').captions[0] = '등록 데스크';
  const updated = await send('report.update', { id: report.id, title: '수정 보고서', slides: next, ratio: '4:3', expectedVersion: 1 });
  assert.equal(updated.status, 200, JSON.stringify(updated.json));
  assert.equal(updated.json.report.version, 2);
  assert.equal(updated.json.report.ratio, '4:3');
  const saved = updated.json.report.slides.find((slide) => slide.kind === 'stage');
  assert.equal(saved.texts.ops, '[무대]\n- 메인 무대 설치');
  assert.equal(saved.images[1].fileId, own);
  assert.equal(saved.images[1].name, 'upload.png', 'the stored file record is authoritative, not the client name');
  assert.equal(updated.json.report.slides.find((slide) => slide.kind === 'arrival').captions[0], '등록 데스크');

  const titleOnly = await send('report.update', { id: report.id, title: '새 제목', expectedVersion: 2 });
  assert.equal(titleOnly.status, 200, JSON.stringify(titleOnly.json));
  assert.equal(titleOnly.json.report.title, '새 제목');
  assert.equal(titleOnly.json.report.ratio, '4:3');
  assert.deepEqual(titleOnly.json.report.slides, updated.json.report.slides);
});

test('invalid slides are rejected with the field and leave the stored report untouched', async () => {
  const report = await createReport('거부 보고서');
  const other = await addFile(OTHER_EVENT);
  const guest = await addFile(EVENT, { createdBy: null, name: 'guest.png' });
  const base = () => structuredClone(report.slides);
  const attempt = async (mutate, expectField, ratio) => {
    const next = base();
    mutate(next);
    const rejected = await send('report.update', { id: report.id, title: '거부 보고서', slides: next, ...(ratio ? { ratio } : {}) });
    assert.equal(rejected.status, 400, `${expectField}: ${JSON.stringify(rejected.json)}`);
    assert.ok(String(rejected.json.field || '').startsWith(expectField), `field ${rejected.json.field} should start with ${expectField}`);
  };
  await attempt((next) => { next[2].kind = 'freeform'; }, 'slides[2].kind');
  await attempt((next) => { next[0].texts.title = 'x'.repeat(201); }, 'slides[0].texts.title');
  await attempt((next) => { next[4].texts.notes = 'y'.repeat(2001); }, 'slides[4].texts.notes');
  await attempt((next) => { next[0].texts.surprise = 'x'; }, 'slides[0].texts');
  await attempt((next) => { next[3].images = [null, null, null, null]; }, 'slides[3].images');
  await attempt((next) => { next[4].images = Array.from({ length: 5 }, () => null); }, 'slides[4].images');
  await attempt((next) => { next[4].images[0] = { fileId: other }; }, 'slides[4].images[0]');
  await attempt((next) => { next[4].images[0] = { fileId: 'no-such-file' }; }, 'slides[4].images[0]');
  await attempt((next) => { next[4].images[0] = { fileId: guest }; }, 'slides[4].images[0]');
  await attempt((next) => { next[4].images[0] = { data: 'data:image/png;base64,AAAA' }; }, 'slides[4].images[0]');
  await attempt((next) => { next[1].id = next[0].id; }, 'slides[1].id');
  await attempt((next) => { next[1].id = 'z'.repeat(41); }, 'slides[1].id');
  await attempt((next) => { next[8].rows.pop(); }, 'slides[8].rows');
  await attempt((next) => { next[8].rows[0][0] = 'c'.repeat(301); }, 'slides[8].rows[0][0]');
  await attempt((next) => { next[4].captions = ['a']; }, 'slides[4].captions');
  await attempt((next) => {}, 'ratio', '5:4');
  const tooMany = await send('report.update', { id: report.id, title: '거부 보고서', slides: Array.from({ length: 61 }, (_, i) => ({ ...slides.blankSlide('timetable'), id: `s${i}` })) });
  assert.equal(tooMany.status, 400);
  assert.equal(tooMany.json.field, 'slides');
  const empty = await send('report.update', { id: report.id, title: '거부 보고서', slides: [] });
  assert.equal(empty.status, 400);
  const stored = (await workspace()).reports.find((item) => item.id === report.id);
  assert.equal(stored.version, 1, 'rejected requests never bump the version');
  assert.deepEqual(stored.slides, report.slides);
});

test('a published report cannot be updated, but a successor copies its slides', async () => {
  const report = await createReport('공유 보고서');
  const edited = structuredClone(report.slides);
  edited.find((slide) => slide.kind === 'review').texts.summary = '운영진의 총평';
  const saved = await send('report.update', { id: report.id, title: '공유 보고서', slides: edited, ratio: '4:3', expectedVersion: 1 });
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  assert.equal((await send('report.publish', { id: report.id })).status, 200);
  const locked = await send('report.update', { id: report.id, title: '공유 보고서', slides: edited });
  assert.equal(locked.status, 409);

  const copy = await send('report.successor', { id: report.id, source: 'snapshot' });
  assert.equal(copy.status, 201, JSON.stringify(copy.json));
  assert.equal(copy.json.report.ratio, '4:3');
  assert.deepEqual(copy.json.report.slides, saved.json.report.slides);
  assert.equal(copy.json.report.status, 'DRAFT');

  const current = await send('report.successor', { id: report.id, source: 'current', expectedAttendance: EXPECTED });
  assert.equal(current.status, 201, JSON.stringify(current.json));
  assert.equal(current.json.report.slides.find((slide) => slide.kind === 'review').texts.summary, '운영진의 총평', 'operator text survives a current-aggregate successor');
  assert.equal(current.json.report.ratio, '4:3');
});

test('a report saved before slides existed still updates and gets a default deck on its successor', async () => {
  const report = await createReport('옛 보고서');
  const stored = await workspace();
  const legacy = stored.reports.find((item) => item.id === report.id);
  delete legacy.slides;
  delete legacy.ratio;
  await setWorkspace(stored);

  const renamed = await send('report.update', { id: report.id, title: '옛 보고서 이름', expectedVersion: 1 });
  assert.equal(renamed.status, 200, JSON.stringify(renamed.json));
  assert.equal(renamed.json.report.ratio, '16:9');
  assert.equal((await send('report.publish', { id: report.id })).status, 200);
  const successor = await send('report.successor', { id: report.id, source: 'snapshot' });
  assert.equal(successor.status, 201, JSON.stringify(successor.json));
  assert.equal(successor.json.report.slides.length, 16);
});

test('a slide image may be one of the report frozen evidence refs', async () => {
  const [fileId] = await addEvidence('PROGRAM', 1);
  const report = await createReport('증빙 슬라이드');
  const next = structuredClone(report.slides);
  const awards = next.find((slide) => slide.kind === 'awards');
  awards.images[0] = { fileId };
  const updated = await send('report.update', { id: report.id, title: '증빙 슬라이드', slides: next });
  assert.equal(updated.status, 200, JSON.stringify(updated.json));
  assert.equal(updated.json.report.slides.find((slide) => slide.kind === 'awards').images[0].fileId, fileId);
});

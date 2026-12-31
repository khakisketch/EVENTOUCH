'use strict';

// 결과 보고서 slide deck: default deck at creation (frozen snapshot only),
// strict element validation on update, successor copy, and the privacy of the
// frozen aggregates. 2026-12-21 owner: 보고서 전체 자유 편집 — slides are free element
// lists now; the fixed-slot shape is only the lazy-migration input. Evidence photos enter through the real evidence.photo.add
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

const textOf = (slide) => slide.elements.filter((element) => element.kind === 'text').map((element) => element.text);
const imagesOf = (slide) => slide.elements.filter((element) => element.kind === 'image' && element.imageRef).map((element) => element.imageRef);
const byKindOf = (report) => Object.fromEntries(report.slides.map((slide) => [slide.kind, slide]));

test('creating a report builds the default 16-slide deck as free elements from the frozen snapshot', async () => {
  const spaceIds = await addEvidence('SPACE', 5);
  const stageIds = await addEvidence('STAGE', 1);
  const report = await createReport();

  assert.equal(report.ratio, '16:9');
  assert.equal(report.color, '#E76D26');
  assert.deepEqual(report.slides.map((slide) => slide.kind), [...slides.DEFAULT_ORDER]);
  assert.equal(report.slides.length, 16);
  // 2026-12-21 owner: 보고서 전체 자유 편집 — every slide is a list of elements, no fixed slots.
  for (const slide of report.slides) {
    assert.ok(Array.isArray(slide.elements) && slide.elements.length > 0, `${slide.kind} has elements`);
    assert.equal(slide.texts, undefined);
    assert.equal(slide.images, undefined);
    assert.ok(slide.elements.length <= slides.MAX_ELEMENTS);
  }
  const byKind = byKindOf(report);
  // 2026-12-28 owner: every site photo of the section is on its slide (it used to stop at the old slot count).
  const spaceFiles = imagesOf(byKind.space).map((image) => image.fileId);
  assert.equal(spaceFiles.length, 5);
  assert.deepEqual(spaceFiles, report.snapshot.evidence.SPACE.map((ref) => ref.fileId));
  assert.ok(spaceFiles.every((id) => spaceIds.includes(id)));
  assert.equal(report.snapshot.evidence.SPACE.length, 5, 'every photo is frozen as a ref');
  assert.deepEqual(imagesOf(byKind.stage).map((image) => image.fileId), [stageIds[0]]);
  assert.equal(imagesOf(byKind.booth).length, 0);
  assert.ok(textOf(byKind.stage).includes('[무대]\n- \n\n[음향 / 특효]\n- '));
  assert.ok(textOf(byKind.booth).includes('[부스]\n- \n\n[제작물]\n- '));
  // Auto text.
  assert.ok(textOf(byKind.cover).includes('슬라이드 검증 행사'));
  assert.ok(textOf(byKind.cover).some((text) => /^\d{4}\.\d{2}\.\d{2}$/.test(text)));
  assert.ok(textOf(byKind.overview).includes('2026년 12월 18일(금)'));
  assert.ok(textOf(byKind.overview).includes('10:00~17:30'));
  assert.ok(textOf(byKind.overview).includes('코엑스 그랜드볼룸'));
  assert.ok(textOf(byKind.overview).includes('3명'));
  assert.ok(textOf(byKind.overview).includes('개회식\n기조연설'));
  // Brand defaults stay: orange cover, MAI logo asset, closing line.
  assert.equal(byKind.cover.background, '#E76D26');
  assert.ok(byKind.cover.elements.some((element) => element.asset === 'mai-white'));
  assert.ok(textOf(byKind.back).includes('Thanks for Leading'));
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
  const deck = JSON.stringify(report.slides);
  for (const secret of ['김비밀', '이은밀', '박기밀', '01011112222', 'secret1@example.test', '비밀회사']) {
    assert.ok(!deck.includes(secret), `the deck must not carry ${secret}`);
  }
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

test('update stores edited elements (move, resize, text, photo, new shape) and ratio; leaving slides out changes nothing', async () => {
  const report = await createReport('수정 보고서');
  const own = await addFile(EVENT, { name: 'upload.png' });
  const next = structuredClone(report.slides);
  const stage = next.find((slide) => slide.kind === 'stage');
  const ops = stage.elements.find((element) => element.kind === 'text' && element.text.startsWith('[무대]'));
  ops.text = '[무대]\n- 메인 무대 설치';
  ops.x = 10; ops.y = 20.5; ops.w = 60; ops.h = 25; ops.style = { ...ops.style, size: 18, weight: 700, align: 'center', color: '#E76D26', leading: 1.2 };
  stage.elements.push({ id: 'photo-own', kind: 'image', x: 5, y: 60, w: 30, h: 30, z: stage.elements.length, imageRef: { fileId: own, name: 'ignored-client-name.png' }, fit: 'contain' });
  stage.elements.push({ id: 'photo-moved', kind: 'image', x: 40, y: 60, w: 30, h: 30, z: stage.elements.length, imageRef: { fileId: own }, fit: 'cover', focus: { x: 12.345, y: 100, zoom: 1.5 } });
  stage.elements.push({ id: 'badge', kind: 'shape', shape: 'ellipse', x: 80, y: 5, w: 10, h: 10, z: stage.elements.length + 1, style: { fill: '#1F5FA8', line: 'none' } });
  stage.background = '#F5F5F5';
  const updated = await send('report.update', { id: report.id, title: '수정 보고서', slides: next, ratio: '4:3', expectedVersion: 1 });
  assert.equal(updated.status, 200, JSON.stringify(updated.json));
  assert.equal(updated.json.report.version, 2);
  assert.equal(updated.json.report.ratio, '4:3');
  const saved = updated.json.report.slides.find((slide) => slide.kind === 'stage');
  assert.equal(saved.background, '#F5F5F5');
  const savedOps = saved.elements.find((element) => element.text === '[무대]\n- 메인 무대 설치');
  assert.deepEqual([savedOps.x, savedOps.y, savedOps.w, savedOps.h], [10, 20.5, 60, 25]);
  assert.deepEqual(savedOps.style.align, 'center');
  assert.equal(savedOps.style.leading, 1.2);
  const photo = saved.elements.find((element) => element.id === 'photo-own');
  assert.equal(photo.imageRef.fileId, own);
  assert.equal(photo.imageRef.name, 'upload.png', 'the stored file record is authoritative, not the client name');
  assert.equal('focus' in photo, false, 'a photo nobody moved stays in the middle');
  assert.deepEqual(saved.elements.find((element) => element.id === 'photo-moved').focus, { x: 12.35, y: 100, zoom: 1.5 }, '2026-12-30 owner: the part of the photo to show is kept with the photo');
  assert.equal(saved.elements.find((element) => element.id === 'badge').shape, 'ellipse');

  const titleOnly = await send('report.update', { id: report.id, title: '새 제목', expectedVersion: 2 });
  assert.equal(titleOnly.status, 200, JSON.stringify(titleOnly.json));
  assert.equal(titleOnly.json.report.title, '새 제목');
  assert.equal(titleOnly.json.report.ratio, '4:3');
  assert.deepEqual(titleOnly.json.report.slides, updated.json.report.slides);
});

test('a blank slide, an element-less slide and a deleted element are valid edits', async () => {
  const report = await createReport('빈 슬라이드 보고서');
  const next = structuredClone(report.slides);
  next.splice(1, 0, { id: 'blank-1', kind: 'blank', background: '#FFFFFF', elements: [] });
  next[3].elements = next[3].elements.slice(1);
  const updated = await send('report.update', { id: report.id, title: '빈 슬라이드 보고서', slides: next, expectedVersion: 1 });
  assert.equal(updated.status, 200, JSON.stringify(updated.json));
  assert.equal(updated.json.report.slides.length, 17);
  assert.deepEqual(updated.json.report.slides[1], { id: 'blank-1', kind: 'blank', background: '#FFFFFF', elements: [] });
});

test('the four added templates (photoText, photoOne, photoTwo, closing) and a photo alt text are stored', async () => {
  const report = await createReport('새 틀 보고서');
  const own = await addFile(EVENT, { name: 'alt.png' });
  const layout = require('../apps/web/lib/report-slide-layout.cjs');
  const next = structuredClone(report.slides);
  for (const kind of ['photoText', 'photoOne', 'photoTwo', 'closing']) next.push(layout.buildDefaultSlide(kind, null, { id: `new-${kind}`, ratio: '16:9' }));
  const photoOne = next.find((slide) => slide.id === 'new-photoOne');
  const frame = photoOne.elements.find((element) => element.kind === 'image');
  frame.imageRef = { fileId: own, name: 'x.png' };
  frame.alt = '무대 앞에서 찍은 단체 사진';
  const updated = await send('report.update', { id: report.id, title: '새 틀 보고서', slides: next, expectedVersion: 1 });
  assert.equal(updated.status, 200, JSON.stringify(updated.json));
  const saved = updated.json.report.slides;
  assert.deepEqual(saved.slice(-4).map((slide) => slide.kind), ['photoText', 'photoOne', 'photoTwo', 'closing']);
  assert.equal(saved.find((slide) => slide.id === 'new-photoOne').elements.find((element) => element.kind === 'image').alt, '무대 앞에서 찍은 단체 사진');
  const tooLong = structuredClone(saved);
  tooLong.find((slide) => slide.id === 'new-photoOne').elements.find((element) => element.kind === 'image').alt = '가'.repeat(slides.ALT_MAX + 1);
  const rejected = await send('report.update', { id: report.id, title: '새 틀 보고서', slides: tooLong, expectedVersion: 2 });
  assert.equal(rejected.status, 400);
  assert.ok(String(rejected.json.field).endsWith('.alt'));
  const onText = structuredClone(saved);
  onText.find((slide) => slide.id === 'new-photoText').elements.find((element) => element.kind === 'text').alt = '글에는 설명을 달 수 없습니다';
  assert.equal((await send('report.update', { id: report.id, title: '새 틀 보고서', slides: onText, expectedVersion: 2 })).status, 400);
});

// 2026-12-30 owner: 가지고 있는 PPT를 올려 고친다. 60쪽짜리의 글이 모두 글상자가 되어도 한 번에 저장된다.
test('a deck as large as an uploaded 60-page PPT is saved whole, and one element more is refused', async () => {
  const report = await createReport('올린 PPT 보고서');
  const own = await addFile(EVENT, { name: 'page.png' });
  const each = slides.MAX_DECK_ELEMENTS / slides.MAX_SLIDES;
  const next = Array.from({ length: slides.MAX_SLIDES }, (_, page) => ({
    id: `page-${page}`, kind: 'blank', background: '#FFFFFF',
    elements: Array.from({ length: each }, (_, z) => (z
      ? { id: `el-${z + 1}`, kind: 'text', x: 5.25, y: z * 3.01, w: 40.5, h: 3.63, z, text: `${page + 1}쪽 ${z}째 글: 신청 482명 가운데 431명`, style: { size: 18, weight: 700, color: '#1B2B4B', align: 'center', valign: 'middle', leading: 1.27 } }
      : { id: 'el-1', kind: 'image', x: 0, y: 0, w: 100, h: 100, z: 0, fit: 'cover', imageRef: { fileId: own }, label: `${page + 1}쪽` })),
  }));
  const saved = await send('report.update', { id: report.id, title: '올린 PPT 보고서', slides: next, expectedVersion: 1 });
  assert.equal(saved.status, 200, JSON.stringify(saved.json).slice(0, 300));
  assert.deepEqual(saved.json.report.slides[59].elements[3], next[59].elements[3]);
  next[0].elements.push({ id: 'one-more', kind: 'text', x: 1, y: 1, w: 10, h: 3, z: 99, text: '하나 더' });
  const refused = await send('report.update', { id: report.id, title: '올린 PPT 보고서', slides: next, expectedVersion: 2 });
  assert.equal(refused.status, 400);
  assert.equal(refused.json.field, 'slides');
});

test('invalid elements are rejected with the field and leave the stored report untouched', async () => {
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
  const text = (next, at = 4) => next[at].elements.findIndex((element) => element.kind === 'text');
  const photo = (next, at = 4) => {
    next[at].elements.push({ id: 'p-new', kind: 'image', x: 1, y: 1, w: 10, h: 10, z: 99, imageRef: null, fit: 'cover' });
    return next[at].elements.length - 1;
  };
  await attempt((next) => { next[2].kind = 'freeform'; }, 'slides[2].kind');
  await attempt((next) => { next[0].elements = Array.from({ length: slides.MAX_ELEMENTS + 1 }, (_, i) => ({ id: `e${i}`, kind: 'shape', x: 0, y: 0, w: 1, h: 1, z: i })); }, 'slides[0].elements');
  await attempt((next) => { next[4].elements[text(next)].text = 'y'.repeat(2001); }, 'slides[4].elements[');
  await attempt((next) => { next[4].elements[text(next)].x = -1; }, 'slides[4].elements[');
  await attempt((next) => { next[4].elements[text(next)].w = 100.5; }, 'slides[4].elements[');
  await attempt((next) => { const e = next[4].elements[text(next)]; e.x = 60; e.w = 50; }, 'slides[4].elements[');
  await attempt((next) => { next[4].elements[text(next)].h = 0; }, 'slides[4].elements[');
  await attempt((next) => { next[4].elements[text(next)].y = Number.NaN; }, 'slides[4].elements[');
  await attempt((next) => { next[4].elements[text(next)].w = '10'; }, 'slides[4].elements[');
  await attempt((next) => { next[4].elements[text(next)].z = 1.5; }, 'slides[4].elements[');
  await attempt((next) => { next[4].elements[text(next)].style = { size: 5 }; }, 'slides[4].elements[');
  await attempt((next) => { next[4].elements[text(next)].style = { size: 201 }; }, 'slides[4].elements[');
  await attempt((next) => { next[4].elements[text(next)].style = { color: 'red' }; }, 'slides[4].elements[');
  await attempt((next) => { next[4].elements[text(next)].style = { fill: 'url(javascript:1)' }; }, 'slides[4].elements[');
  await attempt((next) => { next[4].elements[text(next)].style = { weight: 600 }; }, 'slides[4].elements[');
  await attempt((next) => { next[4].elements[text(next)].style = { fontFamily: 'x' }; }, 'slides[4].elements[');
  for (const leading of [slides.LEADING.min - 0.1, slides.LEADING.max + 0.1, '1.4', null]) await attempt((next) => { next[4].elements[text(next)].style = { leading }; }, 'slides[4].elements[');
  await attempt((next) => { next[4].elements[text(next)].onclick = 'x'; }, 'slides[4].elements[');
  await attempt((next) => { next[4].elements[text(next)].kind = 'video'; }, 'slides[4].elements[');
  await attempt((next) => { next[4].elements[1].id = next[4].elements[0].id; }, 'slides[4].elements[1].id');
  await attempt((next) => { next[4].background = 'white'; }, 'slides[4].background');
  await attempt((next) => { next[4].texts = { ops: 'mixed' }; }, 'slides[4]');
  await attempt((next) => { const i = photo(next); next[4].elements[i].imageRef = { fileId: other }; }, 'slides[4].elements[');
  for (const focus of [null, 'top', [], {}, { x: 50, y: 50 }, { x: -1, y: 50, zoom: 1 }, { x: 50, y: 101, zoom: 1 }, { x: 50, y: 50, zoom: 0.9 }, { x: 50, y: 50, zoom: slides.PHOTO_ZOOM_MAX + 0.1 }, { x: '50', y: 50, zoom: 1 }, { x: 50, y: 50, zoom: 1, url: 'x' }]) {
    await attempt((next) => { const i = photo(next); next[4].elements[i].focus = focus; }, `slides[4].elements[`);
  }
  await attempt((next) => { next[4].elements[text(next)].focus = { x: 50, y: 50, zoom: 1 }; }, 'slides[4].elements[');
  await attempt((next) => { const i = photo(next); next[4].elements[i].imageRef = { fileId: 'no-such-file' }; }, 'slides[4].elements[');
  await attempt((next) => { const i = photo(next); next[4].elements[i].imageRef = { fileId: guest }; }, 'slides[4].elements[');
  await attempt((next) => { const i = photo(next); next[4].elements[i].imageRef = { data: 'data:image/png;base64,AAAA' }; }, 'slides[4].elements[');
  await attempt((next) => { const i = photo(next); next[4].elements[i].asset = 'evil'; }, 'slides[4].elements[');
  await attempt((next) => { const i = photo(next); next[4].elements[i].fit = 'stretch'; }, 'slides[4].elements[');
  await attempt((next) => { next[1].id = next[0].id; }, 'slides[1].id');
  await attempt((next) => { next[1].id = 'z'.repeat(41); }, 'slides[1].id');
  await attempt((next) => {}, 'ratio', '5:4');
  const tooMany = await send('report.update', { id: report.id, title: '거부 보고서', slides: Array.from({ length: 61 }, (_, i) => ({ id: `s${i}`, kind: 'blank', elements: [] })) });
  assert.equal(tooMany.status, 400);
  assert.equal(tooMany.json.field, 'slides');
  const empty = await send('report.update', { id: report.id, title: '거부 보고서', slides: [] });
  assert.equal(empty.status, 400);
  const stored = (await workspace()).reports.find((item) => item.id === report.id);
  assert.equal(stored.version, 1, 'rejected requests never bump the version');
  assert.deepEqual(stored.slides, report.slides);
});

test('the revision guard answers 409, and a replayed command returns the same receipt without a second write', async () => {
  const report = await createReport('버전 보고서');
  const next = structuredClone(report.slides);
  next[0].elements[1].text = '첫 저장';
  const id = `slides-${crypto.randomUUID()}`;
  const first = await send('report.update', { id: report.id, title: '버전 보고서', slides: next, expectedVersion: 1 }, id);
  assert.equal(first.status, 200, JSON.stringify(first.json));
  assert.equal(first.json.report.version, 2);

  const replay = await send('report.update', { id: report.id, title: '버전 보고서', slides: next, expectedVersion: 1 }, id);
  assert.equal(replay.status, 200, JSON.stringify(replay.json));
  assert.equal(replay.json.report.version, 2, 'the same command id is a replay, not a second edit');
  assert.equal((await workspace()).reports.find((item) => item.id === report.id).version, 2);

  const stale = await send('report.update', { id: report.id, title: '버전 보고서', slides: next, expectedVersion: 1 });
  assert.equal(stale.status, 409, JSON.stringify(stale.json));
  assert.equal(stale.json.field, 'expectedVersion');
  assert.equal((await workspace()).reports.find((item) => item.id === report.id).version, 2);

  // The command receipt is the audit record: one row for the replayed id, none for the stale 409.
  const receipts = await harness.database.query('SELECT command_id, actor_id FROM command_receipts WHERE command_id = $1', [id]);
  assert.equal(receipts.rows.length, 1);
  assert.equal(receipts.rows[0].actor_id, 'slides-agency');
});

test('a published report cannot be updated, but a successor copies its slides', async () => {
  const report = await createReport('공유 보고서');
  const edited = structuredClone(report.slides);
  const review = edited.find((slide) => slide.kind === 'review');
  review.elements.find((element) => element.kind === 'text' && element.h > 20).text = '운영진의 총평';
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
  assert.ok(textOf(current.json.report.slides.find((slide) => slide.kind === 'review')).includes('운영진의 총평'), 'operator text survives a current-aggregate successor');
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
  assert.ok(successor.json.report.slides.every((slide) => Array.isArray(slide.elements)));
});

test('lazy migration: a deck saved with fixed slots becomes the same elements the template builds', async () => {
  const report = await createReport('옛 슬롯 보고서');
  // The fixed-slot deck exactly as it was stored before 2026-12-21.
  const legacy = slides.buildTemplateSlides(report.snapshot, { createdAt: report.createdAt, eventName: '슬라이드 검증 행사' });
  assert.ok(legacy.every((slide) => slide.texts && Array.isArray(slide.images)));
  const stored = await workspace();
  stored.reports.find((item) => item.id === report.id).slides = legacy;
  await setWorkspace(stored);

  // Client side: reading converts without touching the stored report.
  const layout = require('../apps/web/lib/report-slide-layout.cjs');
  const migrated = layout.ensureElements(legacy, report.snapshot, { ratio: '16:9' });
  const built = layout.buildDefaultSlides(report.snapshot, { createdAt: report.createdAt, eventName: '슬라이드 검증 행사', ratio: '16:9' });
  assert.deepEqual(migrated.map(({ id, kind, background, elements }) => ({ id, kind, background, elements })),
    built.map(({ id, kind, background, elements }) => ({ id, kind, background, elements })),
    'the converted deck equals the template deck');

  // Server side: the first save of the legacy shape stores elements.
  const edited = structuredClone(legacy);
  edited.find((slide) => slide.kind === 'stage').texts.ops = '[무대]\n- 옛 슬롯에서 고침';
  const updated = await send('report.update', { id: report.id, title: '옛 슬롯 보고서', slides: edited, expectedVersion: 1 });
  assert.equal(updated.status, 200, JSON.stringify(updated.json));
  assert.ok(updated.json.report.slides.every((slide) => Array.isArray(slide.elements) && slide.texts === undefined));
  const stage = updated.json.report.slides.find((slide) => slide.kind === 'stage');
  assert.ok(textOf(stage).includes('[무대]\n- 옛 슬롯에서 고침'));
  // Everything else is the template's arrangement.
  const rest = (list) => list.filter((slide) => slide.kind !== 'stage').map((slide) => slide.elements);
  assert.deepEqual(rest(updated.json.report.slides), rest(built));
});

test('a slide image may be one of the report frozen evidence refs', async () => {
  const [fileId] = await addEvidence('PROGRAM', 1);
  const report = await createReport('증빙 슬라이드');
  const next = structuredClone(report.slides);
  const awards = next.find((slide) => slide.kind === 'awards');
  awards.elements.push({ id: 'ev-1', kind: 'image', x: 5, y: 50, w: 20, h: 30, z: awards.elements.length, imageRef: { fileId }, fit: 'cover' });
  const updated = await send('report.update', { id: report.id, title: '증빙 슬라이드', slides: next });
  assert.equal(updated.status, 200, JSON.stringify(updated.json));
  assert.equal(updated.json.report.slides.find((slide) => slide.kind === 'awards').elements.find((element) => element.id === 'ev-1').imageRef.fileId, fileId);
});

// 2026-12-28 owner: 현장 사진은 자기 구역 슬라이드에 기본으로 올라간다.
const stagePhotos = (report) => report.slides.filter((slide) => slide.kind === 'stage')
  .flatMap((slide) => slide.elements.filter((el) => el.kind === 'image' && el.imageRef).map((el) => el.imageRef.fileId));

test('site photos: every 메인 무대 photo is on the 메인 무대 slides at creation, later ones when it is shared, removed ones stay off', async () => {
  const before = await addEvidence('STAGE', 5);
  const report = (await send('report.create', { title: '현장 사진 보고서' })).json.report;
  const first = stagePhotos(report);
  assert.ok(first.length >= 5 && before.every((id) => first.includes(id)));
  for (const id of first) assert.equal(report.sitePhotos[id], 'STAGE');

  const slidesWithout = report.slides.map((slide) => ({ ...slide, elements: slide.elements.filter((el) => el.imageRef?.fileId !== before[0]) }));
  for (const bad of [[], { x: 'NOWHERE' }, 'x']) {
    const refused = await send('report.update', { id: report.id, title: report.title, slides: slidesWithout, sitePhotos: bad });
    assert.equal(refused.status, 400); assert.equal(refused.json.field, 'sitePhotos');
  }
  const saved = await send('report.update', { id: report.id, title: report.title, slides: slidesWithout, sitePhotos: report.sitePhotos });
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  const [later] = await addEvidence('STAGE', 1);
  const shared = await send('report.publish', { id: report.id });
  assert.equal(shared.status, 200, JSON.stringify(shared.json));
  assert.ok(stagePhotos(shared.json.report).includes(later));
  assert.equal(stagePhotos(shared.json.report).includes(before[0]), false);

  const next = (await send('report.successor', { id: report.id })).json.report;
  assert.equal(next.sitePhotos[before[0]], 'STAGE', 'the new version still knows which photo was taken off');
});

test('site photos: an attendee photo filed under 현장 사진 may be used on a slide', async () => {
  const fileId = await addFile(EVENT, { createdBy: null });
  const next = await workspace();
  next.evidencePhotos.unshift({ id: 'imported-1', section: 'AWARDS', image: { fileId, name: 'guest.png' }, source: 'ATTENDEE_PHOTO', sourcePhotoId: 'wall-1' });
  const report = (await send('report.create', { title: '가져온 사진' })).json.report;
  await setWorkspace({ ...(await workspace()), evidencePhotos: next.evidencePhotos });
  const slides = report.slides.map((slide) => (slide.kind !== 'awards' ? slide : { ...slide, elements: slide.elements.map((el) => (el.kind === 'image' && !el.asset ? { ...el, imageRef: { fileId, name: '' } } : el)) }));
  assert.equal((await send('report.update', { id: report.id, title: report.title, slides })).status, 200);
});

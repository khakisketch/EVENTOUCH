'use strict';

// 현장 사진의 셈(photos/photo-model.ts)과 구역 이름을 실제 모듈로 돌려 본다. 화면은 이 값을 그대로 그린다.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadWebModule, readWeb, EVENT } = require('./helpers/web-module.cjs');
const { EVIDENCE_SECTIONS, EVIDENCE_MAX_BYTES } = require('../server/commands/event-evidence.js');

const model = loadWebModule(`${EVENT}/photos/photo-model.ts`);
const plain = (value) => JSON.parse(JSON.stringify(value));
const photo = (id, section, more = {}) => ({ id, section, image: { fileId: `file-${id}`, name: `${id}.jpg` }, uploadedAt: '2026-12-28T01:00:00.000Z', ...more });
const facts = (...evidencePhotos) => model.fieldFactsOf({ stage: 'live' }, { evidencePhotos });

test('화면의 여덟 구역은 서버와 이름·순서가 같다', () => {
  assert.deepEqual(plain(model.SECTIONS).map(({ key, name }) => [key, name]), Object.entries(EVIDENCE_SECTIONS));
  assert.equal(model.FILE_MAX, EVIDENCE_MAX_BYTES);
});

test('사진은 올린 순서(새것 먼저)대로, 읽을 수 없는 기록은 빼고 구역에 놓는다', () => {
  const read = facts(photo('c', 'STAGE'), photo('b', 'STAGE'), photo('x', 'OLD_SECTION'), { id: 'y', section: 'STAGE', image: {} }, photo('a', 'AWARDS', { image: { fileId: 'f' } }), null);
  assert.equal(read.stage, 'LIVE');
  assert.deepEqual(plain(model.photosIn(read, 'STAGE')).map(({ id }) => id), ['c', 'b']);
  assert.deepEqual(plain(model.photosIn(read, 'AWARDS')), [{ id: 'a', section: 'AWARDS', fileId: 'f', fileName: '현장 사진', at: '2026-12-28T01:00:00.000Z' }]);
  assert.equal(model.fieldFactsOf({}, {}).photos.length, 0);
});

test('처음에는 사진이 있는 첫 구역을 연다', () => {
  assert.equal(model.firstSection(facts()), 'SPACE');
  assert.equal(model.firstSection(facts(photo('a', 'AWARDS'), photo('b', 'STAGE'))), 'STAGE');
});

test('제목 아래 한 줄은 장수와 빈 구역 수를 말한다', () => {
  assert.equal(model.fieldWords(facts(photo('a', 'STAGE'), photo('b', 'STAGE'), photo('c', 'AWARDS'))), '3장 · 구역 8곳 중 2곳에 사진이 있습니다.');
  assert.match(model.fieldWords(facts()), /^아직 올린 사진이 없습니다\./u);
  assert.deepEqual([model.countWords(0), model.countWords(1200)], ['비어 있음', '1,200장']);
});

test('크게 보기는 끝에서 처음으로 돌아간다', () => {
  const photos = facts(photo('a', 'STAGE'), photo('b', 'STAGE'), photo('c', 'STAGE')).photos;
  assert.deepEqual([model.beside(photos, 'a', -1).id, model.beside(photos, 'c', 1).id, model.beside(photos, 'b', 1).id], ['c', 'a', 'c']);
  assert.equal(model.beside(photos, 'gone', 1), null);
});

test('올릴 수 없는 파일은 까닭을 말하고, 종류를 모르는 파일은 이름으로 안다', () => {
  const file = (name, type, size = 1000) => ({ name, type, size });
  assert.equal(model.fileProblem(file('a.jpg', 'image/jpeg')), '');
  assert.equal(model.fileProblem(file('A.JPEG', '')), '');
  assert.equal(model.fileProblem(file('a.webp', 'image/webp', EVIDENCE_MAX_BYTES)), '');
  assert.match(model.fileProblem(file('a.heic', 'image/heic')), /JPG·PNG·WebP/u);
  assert.match(model.fileProblem(file('이름만', '')), /JPG·PNG·WebP/u);
  assert.equal(model.fileProblem(file('big.png', 'image/png', 90 * 1024 * 1024)), '', 'a camera photo over the limit is shrunk, not refused');
  assert.equal(model.fileProblem(file('빈.png', 'image/png', 0)), '빈 파일입니다');
});

test('끝난 일은 올린 만큼만 말한다', () => {
  assert.equal(model.uploadedWords('STAGE', 0), '');
  assert.equal(model.uploadedWords('STAGE', 5), '「무대 연출」에 사진 5장을 올렸습니다.');
  assert.equal(model.uploadedWords('STAGE', 2, true), '「무대 연출」에 2장까지 올리고 멈췄습니다.');
});

test('다시 올려도 같은 사진이 두 번 저장되지 않는다: 파일과 기록이 처음 번호를 그대로 쓴다', () => {
  const steps = readWeb(`${EVENT}/photos/UploadSteps.tsx`);
  assert.match(steps, /let \{ fileId \} = pick;\s*if \(!fileId\) \{[\s\S]{0,400}fileId = \(await uploadEventFile\(eventId, file, pick\.id\)\)\.fileId;\s*mark\(pick\.id, \{ fileId \}\);/u);
  assert.match(readWeb(`${EVENT}/event-files.ts`), /uploadEventFile\(eventId: string, file: File, commandId = randomCommandId\(\)\)/u);
  assert.match(readWeb(`${EVENT}/live-board/use-run-command.ts`), /confirmsEvidenceCommand\(command, commandId, payload, data\)/u);
});

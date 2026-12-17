'use strict';

// 타임테이블 스크린의 그림은 행사 전체 타임테이블 이미지가 아니라 일정의 이미지다:
// 지금 진행 중인 일정의 이미지, 없으면 다음에 시작하는 이미지 있는 일정의 이미지(서버 시계, 한국 시각).
// 그림이 바뀌는 순간(일정의 시작·종료)은 nextEdgeAt으로 내보낸다.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { evaluateScreen } = require('../server/screen-projection');

const KST = (time, date = '2027-01-16') => Date.parse(`${date}T${time}:00+09:00`);
const picture = (fileId, alt = `${fileId} 설명`) => ({ fileId, name: `${fileId}.png`, type: 'image/png', size: 100, alt });
const session = (id, start, end, extra = {}) => ({
  id, title: `일정 ${id}`, date: '2027-01-16', start, end, place: '', description: '', published: true, ...extra,
});

function row(program, extra = {}) {
  return {
    event_id: 'evt', slug: 'evt', screen_id: 'scr', stage: 'LIVE', er: 1, wr: 1,
    screens: [{ id: 'scr', name: '로비', content: { kind: 'timetable' } }],
    event_payload: { id: 'evt', slug: 'evt', name: '행사', date: '2027-01-16', stage: 'LIVE', features: ['screen'] },
    workspace_payload: { program, screens: [{ id: 'scr', name: '로비', content: { kind: 'timetable' } }], ...extra },
  };
}
function scene(program, now, extra) {
  const result = evaluateScreen(row(program, extra), now);
  assert.equal(result.kind, 'ok');
  return result.envelope;
}

test('shows the live session image and ignores the event-wide timetable image', () => {
  const program = [
    session('a', '09:00', '10:00', { image: picture('fileA') }),
    session('b', '10:00', '11:00', { image: picture('fileB') }),
  ];
  const timetable = { image: picture('wholeEvent'), alt: '전체 시간표' };
  const envelope = scene(program, KST('09:30'), { timetable });
  assert.deepEqual(envelope.timetable.image, { fileId: 'fileA', alt: 'fileA 설명', sessionId: 'a', title: '일정 a' });
  assert.equal(envelope.nextEdgeAt, KST('10:00'), 'switches at the end of the live session');
  assert.equal(JSON.stringify(envelope).includes('wholeEvent'), false, 'the event timetable image is not on the screen');
});

test('without a live session the next upcoming session with an image is shown', () => {
  const program = [
    session('a', '09:00', '10:00', { image: picture('fileA') }),
    session('plain', '11:00', '12:00'),
    session('c', '13:00', '14:00', { image: picture('fileC') }),
    session('d', '15:00', '16:00', { image: picture('fileD') }),
  ];
  const between = scene(program, KST('10:30'));
  assert.equal(between.timetable.image.fileId, 'fileC');
  assert.equal(between.nextEdgeAt, KST('13:00'));
  const afterAll = scene(program, KST('17:00'));
  assert.equal(afterAll.timetable.image, null);
  assert.equal(afterAll.nextEdgeAt, null);
  const before = scene(program, KST('08:00'));
  assert.equal(before.timetable.image.fileId, 'fileA');
  assert.equal(before.nextEdgeAt, KST('09:00'));
});

test('a live session without an image falls through to the next one with an image', () => {
  const program = [session('plain', '09:00', '10:00'), session('c', '10:30', '11:00', { image: picture('fileC') })];
  const envelope = scene(program, KST('09:30'));
  assert.equal(envelope.timetable.image.fileId, 'fileC');
  assert.equal(envelope.nextEdgeAt, KST('10:30'));
});

test('no session image and no event image means no image and no edge', () => {
  const envelope = scene([session('a', '09:00', '10:00')], KST('09:30'));
  assert.equal(envelope.timetable.image, null);
  assert.equal(envelope.nextEdgeAt, null);
});

test('only published sessions and well-formed images are projected', () => {
  const program = [
    session('draft', '09:00', '10:00', { image: picture('hidden'), published: false }),
    session('noalt', '09:00', '10:00', { image: { ...picture('noalt'), alt: ' ' } }),
    session('bad', '09:00', '10:00', { image: { ...picture('x'), fileId: '../etc' } }),
  ];
  const envelope = scene(program, KST('09:30'));
  assert.equal(envelope.timetable.image, null);
  assert.equal(envelope.timetable.program.length, 2, 'unpublished stays out of the list too');
  const text = JSON.stringify(envelope);
  assert.equal(text.includes('hidden'), false);
  assert.equal(text.includes('image/png'), false, 'storage details (type, size, name) are never public');
  assert.equal(text.includes('.png'), false);
});

test('the scene hash changes at the session boundary so the push reaches the screen', () => {
  const program = [
    session('a', '09:00', '10:00', { image: picture('fileA') }),
    session('b', '10:00', '11:00', { image: picture('fileB') }),
  ];
  const before = scene(program, KST('09:59'));
  const after = scene(program, KST('10:00'));
  assert.equal(before.timetable.image.fileId, 'fileA');
  assert.equal(after.timetable.image.fileId, 'fileB');
  assert.notEqual(before.h, after.h);
  assert.equal(after.nextEdgeAt, KST('11:00'));
});

test('a session on another day uses its own date', () => {
  const program = [session('next', '09:00', '10:00', { date: '2027-01-17', image: picture('fileN') })];
  const envelope = scene(program, KST('06:00', '2027-01-17'));
  assert.equal(envelope.timetable.image.fileId, 'fileN');
  assert.equal(envelope.nextEdgeAt, KST('09:00', '2027-01-17'));
});

test('an event with only the event-wide timetable image keeps showing it; any session image replaces it', () => {
  const wide = { image: { fileId: 'wholeEvent' }, alt: '전체 시간표' };
  const only = scene([session('a', '09:00', '10:00')], KST('09:30'), { timetable: wide, pageExperience: { published: {} } });
  assert.deepEqual(only.timetable.image, { fileId: 'wholeEvent', alt: '전체 시간표', sessionId: '', title: '' });
  assert.equal(only.nextEdgeAt, null);
  const mixed = scene([session('a', '09:00', '10:00', { image: picture('fileA') })], KST('09:30'), { timetable: wide });
  assert.equal(mixed.timetable.image.fileId, 'fileA');
  const nothing = scene([session('a', '09:00', '10:00')], KST('09:30'));
  assert.equal(nothing.timetable.image, null);
});

test('a session image with no live or same-day session falls back to the event image, else none; next-day sessions wait for midnight', () => {
  const wide = { image: { fileId: 'wholeEvent' }, alt: '전체' };
  const program = [session('a', '09:00', '10:00', { image: picture('fileA') }), session('tomorrow', '09:00', '10:00', { date: '2027-01-17', image: picture('fileT') })];
  const after = scene(program, KST('12:00'), { timetable: wide });
  assert.equal(after.timetable.image.fileId, 'wholeEvent');
  assert.equal(after.nextEdgeAt, KST('00:00', '2027-01-17'), 'the next-day session is considered at midnight Korea time');
  assert.equal(scene(program, KST('12:00')).timetable.image, null);
  const midnight = scene(program, KST('00:00', '2027-01-17') + 1000);
  assert.equal(midnight.timetable.image.fileId, 'fileT');
});

test('the caption title travels in the envelope, even for a session past the tenth row', () => {
  const program = Array.from({ length: 12 }, (_, index) => session(`s${index}`, `${pad2(8 + index)}:00`, `${pad2(8 + index)}:50`, index === 11 ? { image: picture('fileLast') } : {}));
  const envelope = scene(program, KST('19:20'));
  assert.equal(envelope.timetable.image.fileId, 'fileLast');
  assert.equal(envelope.timetable.image.title, '일정 s11');
});

test('the scene hash for an event without any image is the one the pre-image projection produced', () => {
  const crypto = require('node:crypto');
  const { stableStringify } = require('../server/screen-projection');
  const program = [session('a', '09:00', '10:00')];
  const first = scene(program, KST('09:30'));
  const later = scene(program, KST('15:00'));
  const body = { status: 'ok', timetable: { eventSlug: 'evt', date: '2027-01-16', program: first.timetable.program, image: null } };
  assert.equal(first.h, crypto.createHash('sha256').update(stableStringify(body)).digest('hex').slice(0, 16));
  assert.equal(first.h, later.h, 'time alone does not change the scene');
});
function pad2(value) { return String(value).padStart(2, '0'); }

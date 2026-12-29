'use strict';

// 행사 설정의 순수 모델: 날짜와 시간의 말, 일정과 행사장 정보를 저장할 때 서버에 보내는 것.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadWebModule, EVENT } = require('./helpers/web-module.cjs');
const model = loadWebModule(`${EVENT}/settings/setup-model.ts`);
const plain = (value) => JSON.parse(JSON.stringify(value));

test('날짜는 요일까지, 없는 날은 빈 말', () => {
  assert.equal(model.dayWords('2026-12-23'), '12월 23일 (수)');
  assert.equal(model.dayWords('2026-12-23', true), '2026년 12월 23일 (수)');
  assert.equal(model.dayWords('2026-02-30'), '');
  assert.equal(model.dayWords('내일'), '');
});

test('시간은 둘 다 적고 끝이 뒤여야 한다', () => {
  assert.equal(model.rangeProblem('09:00', '10:00'), '');
  assert.match(model.rangeProblem('09:00', ''), /모두/);
  assert.match(model.rangeProblem('10:00', '10:00'), /늦어야/);
});

test('참가자 페이지 주소는 영문이나 숫자로 시작한다: 줄표로 시작하면 페이지가 열리지 않는다', () => {
  for (const good of ['conf-2026', 'a', '2026']) { assert.ok(model.SLUG.test(good), good); assert.equal(model.slugProblem(good), ''); }
  for (const bad of ['-conf', '한글', 'a b', 'a'.repeat(51), '']) assert.equal(model.SLUG.test(bad), false, bad);
  assert.match(model.slugProblem('-conf'), /첫 글자/);
  assert.match(model.slugProblem('한글'), /영문 소문자/);
  assert.equal(model.slugProblem(''), '', '아직 적지 않았을 때는 꾸짖지 않는다');
});

test('날짜를 옮긴 뒤 함께 바뀐 것을 빠짐없이 말한다', () => {
  const lines = model.dateFollowLines({ programFollow: { moved: 2 }, ticketImpact: { extended: 10, review: 1 }, scheduleFollow: { moved: 1, cancelled: 3 } });
  assert.equal(lines.length, 5);
  assert.match(lines.join(), /일정 2개[\s\S]*티켓 10장[\s\S]*1장[\s\S]*예약 1건|예약 3건/);
  assert.deepEqual(plain(model.dateFollowLines({})), []);
  // 늘리지 않은 티켓이 있으면 결과 창에서 그 사람들의 명단으로 바로 간다.
  assert.deepEqual([model.ticketsToReview({ ticketImpact: { extended: 10, review: 1 } }), model.ticketsToReview({ ticketImpact: { extended: 10, review: 0 } }), model.ticketsToReview({})], [true, false, false]);
});

const item = (over = {}) => ({ id: 'p1', title: '개회', date: '2026-12-23', start: '09:00', end: '09:30', place: '로비', description: '', published: true, version: 4, ...over });

test('일정은 시간 차례로 읽고, 안 보인 글이 있으면 새 글을 보인다', () => {
  const list = model.parseSchedule({ program: [item({ id: 'b', start: '11:00' }), item({ id: 'a', draft: { title: '개회식' } }), { title: 'id 없음' }] });
  assert.deepEqual(list.map((entry) => entry.id), ['a', 'b']);
  assert.equal(list[0].title, '개회식');
  assert.equal(list[0].waiting, true);
  assert.equal(list[1].waiting, false);
});

test('새 일정은 바로 보이게, 고친 일정은 글을 모두 보내고 파일은 바뀐 것만 보낸다', () => {
  assert.equal(model.addCall({ title: ' 점심 ', date: '2026-12-23', start: '12:00', end: '13:00', place: ' 라운지 ' }).payload.published, true);
  const [saved] = model.parseSchedule({ program: [item({ attachment: { fileId: 'pdf1', name: '자료' } })] });
  const same = model.editCall(saved, { ...saved, title: '개회식' }).payload;
  assert.equal(same.expectedVersion, 4);
  assert.equal('attachment' in same, false, '바꾸지 않은 파일은 건드리지 않는다');
  assert.deepEqual(plain(model.editCall(saved, { ...saved, attachment: null }).payload.attachment), null);
  assert.deepEqual(plain(model.editCall(saved, { ...saved, image: { fileId: 'img', name: '', alt: '' } }).payload.image), { fileId: 'img', alt: '개회 사진' });
  const [waiting] = model.parseSchedule({ program: [item({ draft: { attachment: { fileId: 'pdf2', name: '새 자료' } } })] });
  assert.deepEqual(plain(model.editCall(waiting, waiting).payload.attachment), { fileId: 'pdf2' }, '안 보인 파일은 저장하면서 함께 보인다');
});

test('여러 일정: 한 줄에 하나, 틀린 줄은 번호와 까닭을 말한다', () => {
  const { items, problems } = model.parseBulk('9:00-9:30 등록 | 로비\n\n09:30~10:20 여는 이야기\n10:00-09:00 거꾸로\n아무 말\n25:00-26:00 없는 시각');
  assert.deepEqual(plain(items.map(({ start, end, title, place }) => [start, end, title, place])), [['09:00', '09:30', '등록', '로비'], ['09:30', '10:20', '여는 이야기', '']]);
  assert.deepEqual(problems.map((line) => line.split(':')[0]), ['4번째 줄', '5번째 줄', '6번째 줄']);
});

test('전에 쓴 장소를 많이 쓴 차례로, 없으면 행사장 이름', () => {
  const list = model.parseSchedule({ program: [item({ id: 'a' }), item({ id: 'b', place: '홀' }), item({ id: 'c', place: '홀' })] });
  assert.deepEqual(plain(model.usedPlaces(list, '컨벤션홀')), [{ place: '홀', count: 2 }, { place: '로비', count: 1 }]);
  assert.deepEqual(plain(model.usedPlaces([], ' 컨벤션홀 ')), [{ place: '컨벤션홀', count: 0 }]);
});

test('행사장: 안내도는 바꿨을 때만, 서버가 견줄 지금 값과 함께 보낸다', () => {
  const now = model.venueOf({ venue: { name: '홀', address: '', directions: '', contact: '', description: '', version: 2, map: { image: { fileId: 'm1' }, alt: '안내도' } } });
  assert.equal('map' in model.venueCall(now, { ...now, name: '큰 홀' }).payload, false);
  const moved = plain(model.venueCall(now, { ...now, map: { image: { fileId: 'm2' }, alt: '' } }).payload);
  assert.deepEqual(moved.map, { image: { fileId: 'm2' }, alt: '행사장 안내도' });
  assert.deepEqual(moved.expectedMap, { fileId: 'm1', alt: '안내도' });
  assert.equal(moved.expectedVersion, 2);
  assert.equal(plain(model.venueCall(now, { ...now, map: null }).payload).map, null);
});

test('휴대폰에서 숨겨 둔 것을 안다: 정하지 않았으면 보이는 것이다', () => {
  assert.deepEqual(plain(model.hiddenOnPhone({})), { date: false, schedule: false, venue: false });
  assert.deepEqual(plain(model.hiddenOnPhone({ pageExperience: { published: { showSchedule: false, showPrograms: false, showVenue: false } } })), { date: true, schedule: true, venue: true });
  assert.deepEqual(plain(model.hiddenOnPhone({ pageExperience: { draft: { showVenue: false }, published: { showVenue: true } } })), { date: false, schedule: false, venue: false }, '아직 게시하지 않은 것은 휴대폰에 그대로 보인다');
});

'use strict';

// 「어느 화면에 띄울까요?」가 쓰는 말과 상태: 이벤트·공지사항·입장·퇴장이 같은 모델을 쓴다.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadWebModule, EVENT } = require('./helpers/web-module.cjs');
const model = loadWebModule(`${EVENT}/to-screen/to-screen-model.ts`);
const plain = (value) => JSON.parse(JSON.stringify(value));
const tv = (id, over = {}) => ({ id, name: id, content: { kind: 'base' }, baseContent: { kind: 'welcome' }, revision: 1, revokedAt: null, presence: { state: 'connected' }, ...over });
const quiz = { type: 'quiz' };
const isQuiz = (display) => display.type === 'quiz';

test('TV 상태는 네 가지이고, 끊어 둔 TV는 연결돼 있어도 끊은 것이다', () => {
  assert.equal(model.tvState(tv('a')), 'on');
  assert.equal(model.tvState(tv('a', { presence: { state: 'lost' } })), 'lost');
  assert.equal(model.tvState(tv('a', { presence: { state: 'never' } })), 'never');
  assert.equal(model.tvState(tv('a', { revokedAt: '2026-12-01T00:00:00Z' })), 'cut');
});

test('따라 나오는 TV는 행사 대형 화면과 함께 세고, 끊어 둔 TV는 세지 않는다', () => {
  const tvs = [tv('무대', { content: { kind: 'follow' } }), tv('로비', { content: { kind: 'program', display: quiz } }), tv('강당'), tv('옛것', { content: { kind: 'program', display: quiz }, revokedAt: 'x' })];
  assert.deepEqual(plain(model.shownOn(isQuiz, quiz, tvs).tvs.map((item) => item.id)), ['무대', '로비']);
  assert.deepEqual(plain(model.shownOn(isQuiz, { type: 'idle' }, tvs).tvs.map((item) => item.id)), ['로비']);
});

test('나오는 곳의 말: 하나, 둘, 셋부터는 수로. 모두 끊겼으면 끊겼다고 한다', () => {
  assert.equal(model.placeWords(['무대 TV']), '무대 TV');
  assert.equal(model.placeWords(['무대 TV', '참가자 휴대폰']), '무대 TV와 참가자 휴대폰');
  assert.equal(model.placeWords(['가', '나', '다']), '3곳');
  assert.deepEqual(plain(model.airLine({ main: false, tvs: [tv('로비 TV')] })), { text: '로비 TV에 나오는 중', tone: 'on' });
  assert.deepEqual(plain(model.airLine({ main: false, tvs: [tv('로비 TV', { presence: { state: 'lost' } })] })), { text: '로비 TV 연결 끊김', tone: 'off' });
  assert.equal(model.airLine({ main: false, tvs: [] }), null);
});

test('화면에 띄운 것은 만든 사람이 적은 이름으로 부른다', () => {
  const workspace = { modules: [{ id: 'm', title: '만족도 조사' }], drawPrograms: [{ id: 'd', name: '커피 추첨' }], notices: [{ id: 'n', title: '점심 안내' }], screenScenes: [{ id: 's', title: '환영 인사' }], voteConfig: { title: '최고의 팀' } };
  const name = (display) => model.displayTitle(display, workspace);
  assert.equal(name({ type: 'survey', moduleId: 'm' }), '만족도 조사');
  assert.equal(name({ type: 'draw', programId: 'd' }), '커피 추첨');
  assert.equal(name({ type: 'notice', noticeId: 'n', noticeIds: ['n', 'x'] }), '점심 안내 외 1개');
  assert.equal(name({ type: 'scene', sceneId: 's' }), '환영 인사');
  assert.equal(name({ type: 'vote' }), '최고의 팀');
  assert.equal(name({ type: 'poll', moduleId: '지운 것' }), '이벤트', '지운 이벤트도 말이 비지 않는다');
  assert.equal(name({ type: 'photo' }), '참가자 사진');
  assert.equal(name({}), '기본 화면');
  // 퀴즈는 진행 중인 묶음의 이름으로 부른다. 끝났거나 묶음이 없으면 「퀴즈」다.
  const quiz = { quizSets: [{ id: 'q1', title: '창립 기념 퀴즈' }, { id: 'q2', title: '깜짝 퀴즈' }], quizLive: { active: true, setId: 'q1' } };
  assert.equal(model.displayTitle({ type: 'quiz' }, quiz), '창립 기념 퀴즈');
  assert.equal(model.contentWords({ kind: 'quiz' }, quiz), '창립 기념 퀴즈');
  assert.equal(model.displayTitle({ type: 'quizrank', setId: 'q2' }, quiz), '깜짝 퀴즈 순위');
  assert.equal(model.displayTitle({ type: 'quizrank' }, quiz), '퀴즈 순위');
  for (const none of [null, {}, { ...quiz, quizLive: { active: false, setId: 'q1' } }, { quizLive: { active: true } }]) assert.equal(model.contentWords({ kind: 'quiz' }, none), '퀴즈');
});

test('내리기 전에 무엇이 다시 나오는지 말한다', () => {
  assert.equal(model.backSentence([tv('로비 TV')], false, false), '로비 TV에는 환영 화면이 다시 나옵니다.');
  assert.equal(model.backSentence([tv('로비 TV'), tv('무대 TV', { baseContent: { kind: 'timetable' } })], false, true), '화면마다 띄우기 전에 나오던 것이 다시 나옵니다. 참가자 휴대폰에서는 사라집니다.');
  assert.equal(model.backSentence([], false, true), '참가자 휴대폰에서는 사라집니다.');
});

test('같은 이름의 TV가 있으면 번호를 붙인다', () => {
  assert.equal(model.freeName('입구 TV', []), '입구 TV');
  assert.equal(model.freeName('입구 TV', ['입구 TV', '입구 TV 2']), '입구 TV 3');
});

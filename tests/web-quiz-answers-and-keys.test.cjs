'use strict';

// 이벤트 진행 창에서 무대를 이어 가는 데 필요한 것들: 주관식에 적은 답을 묶어 맞고 틀림 바꾸기, 남은 칸 모두 보이기,
// 키보드·발표용 리모컨(기획서 QZ-05 · LD-07), 참가자가 고친 질문, 그리고 TV 색을 함께 쓰는 휴대폰(QZ-01 · LD-03).

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadWebModule, EVENT } = require('./helpers/web-module.cjs');

const model = loadWebModule(`${EVENT}/live-board/live-board-model.ts`);
const { runView, resultRows } = loadWebModule(`${EVENT}/live-board/run-view.ts`);
const home = loadWebModule(`${EVENT}/home/home-model.ts`);
const { parseLiveStyle } = loadWebModule('lib/live-style.ts');
const { phoneLook } = loadWebModule('lib/phone-look.ts');

const answer = (id, words, more = {}) => ({ id, moduleId: 'q1', participantId: `p-${id}`, answer: words, autoGrade: words === '서울', ...more });
const source = (workspace) => model.parseBoardSource({ workspaces: { e1: { modules: [], ...workspace } } }, 'e1');
const quizSpace = (responses, live) => ({
  modules: [{ id: 'q1', type: 'quiz', title: '본사는 어디?', quizKind: 'text', answers: ['서울'], status: 'OPEN', published: true, order: 1 }, { id: 'q2', type: 'quiz', title: '몇 년?', quizKind: 'choice', options: ['1', '2'], answer: '2', status: 'DRAFT', order: 2 }],
  quizSets: [{ id: 's1', title: '퀴즈', moduleIds: ['q1', 'q2'] }], responses, ...(live ? { quizLive: { active: true, moduleIds: ['q1', 'q2'], index: 0, phase: 'REVEAL', revision: 4, setId: 's1', ...live } } : {}),
});
const facts = (more = {}) => ({ shown: true, onTv: true, canSpin: true, spinning: false, armedAt: null, next: model.nextTier, over: false, quizIds: ['q1', 'q2'], ...more });

test('같은 답은 한 줄로 묶고 많은 답부터 보인다', () => {
  const read = source(quizSpace([answer('a', '서울'), answer('b', '서울특별시'), answer('c', '서울특별시'), answer('d', ' 서울특별시 '), answer('e', '부산')]));
  const { written } = read.quizzes[0];
  assert.deepEqual(written.map((item) => [item.text, item.responses.length, item.right]), [['서울특별시', 3, false], ['부산', 1, false], ['서울', 1, true]]);
  assert.deepEqual(read.quizzes[1].written, [], '객관식에는 적은 답이 없다');
});

test('한 번 누르면 그렇게 적은 사람 모두가 바뀌고, 자동 채점과 같아지면 직접 바꾼 표시가 사라진다', () => {
  const wrong = source(quizSpace([answer('a', '서울특별시', { gradeVersion: 2 }), answer('b', '서울특별시')])).quizzes[0].written[0];
  assert.deepEqual(model.gradeSteps('q1', wrong), [{ command: 'response.grade', payload: { moduleId: 'q1', grade: 'CORRECT', responses: [{ responseId: 'a', expectedGradeVersion: 2 }, { responseId: 'b', expectedGradeVersion: 0 }] } }]);
  const byHand = source(quizSpace([answer('a', '서울특별시', { manualGrade: 'CORRECT', gradeVersion: 3 })])).quizzes[0].written[0];
  assert.equal(byHand.byHand, true);
  assert.equal(byHand.right, true);
  assert.equal(model.gradeSteps('q1', byHand)[0].payload.grade, 'AUTO');
  const right = source(quizSpace([answer('a', '서울')])).quizzes[0].written[0];
  assert.equal(model.gradeSteps('q1', right)[0].payload.grade, 'INCORRECT');
  const many = source(quizSpace(Array.from({ length: 2300 }, (_, index) => answer(`r${index}`, '한양')))).quizzes[0].written[0];
  assert.deepEqual(model.gradeSteps('q1', many).map((step) => step.payload.responses.length), [1000, 1000, 300]);
});

test('정답을 보이는 동안 주관식 문제에만 「적은 답 보기」가 붙고, 결과 줄에서도 열린다', () => {
  const card = { key: 'quizSet:s1', kind: 'quiz' };
  const shown = runView(card, source(quizSpace([answer('a', '서울')], {})), facts());
  assert.deepEqual(shown.aside, { label: '적은 답 보기', act: { do: 'answers', quizId: 'q1' } });
  assert.equal(runView(card, source(quizSpace([], {})), facts()).aside, undefined, '답한 사람이 없으면 볼 것도 없다');
  assert.equal(runView(card, source(quizSpace([{ ...answer('a', '2'), moduleId: 'q2' }], { index: 1 })), facts()).aside, undefined);
  const rows = resultRows(card, source(quizSpace([answer('a', '서울'), { ...answer('b', '2'), moduleId: 'q2' }])), ['q1', 'q2']);
  assert.deepEqual(rows.map((row) => row.quizId ?? null), ['q1', null]);
});

test('리모컨은 무대에서 이어 넘기는 단계에만 듣고, 먼저 묻는 일과 내리기에는 듣지 않는다', () => {
  const card = { key: 'quizSet:s1', kind: 'quiz' };
  for (const live of [{ phase: 'INTRO' }, { phase: 'QUESTION' }, { phase: 'REVEAL' }]) assert.equal(runView(card, source(quizSpace([answer('a', '서울')], live)), facts()).keys, true, live.phase);
  const last = runView(card, source(quizSpace([], { index: 1 })), facts());
  assert.equal(last.primary.act.do, 'ask');
  assert.equal(last.keys, undefined, '끝내기는 먼저 묻는다');
  assert.equal(runView(card, source(quizSpace([])), facts({ over: true })).keys, undefined, '내리기');
  const poll = { modules: [{ id: 'v1', type: 'poll', title: '투표', status: 'OPEN', published: true, options: ['a', 'b'] }] };
  assert.equal(runView({ key: 'poll:v1', kind: 'poll' }, source(poll), facts()).keys, undefined, '투표 마감');
  const scenes = { screenScenes: [{ id: 'x1', title: '하나' }, { id: 'x2', title: '둘' }] };
  assert.equal(runView({ key: 'scene:x1', kind: 'scene' }, source(scenes), facts()).keys, undefined, '안내하지 않은 화면은 키로 바뀌지 않는다');
});

test('번호를 한 칸씩 보일 때 두 칸 넘게 남으면 한 번에 보일 수 있다', () => {
  const at = (revealed) => source({
    modules: [{ id: 'm1', type: 'draw', title: '추첨', status: 'OPEN', published: true, drawHistory: [{ id: 'o1', programId: 'd1', reveal: { by: 'number', values: ['1', '2', '3'], revealed } }] }],
    drawPrograms: [{ id: 'd1', name: '추첨', moduleId: 'm1', status: 'OPEN', revision: 1, quota: 1, prizeTiers: [{ name: '1등', count: 1 }], winners: [{ name: '강수아', tier: '1등' }] }],
  });
  const view = (revealed) => runView({ key: 'draw:d1', kind: 'draw' }, at(revealed), facts());
  assert.deepEqual(view(0).aside, { label: '남은 칸 모두 보이기', act: { do: 'steps', steps: [{ command: 'draw.reveal.all', payload: { id: 'd1', outcomeId: 'o1', expectedRevealed: 0 } }] } });
  assert.equal(view(0).keys, true);
  assert.equal(view(2).aside, undefined, '마지막 한 칸은 주 버튼 하나로 충분하다');
});

test('참가자가 고친 질문은 보여 주기로 한 것만 확인할 일이 되고, 까닭이 말에 드러난다', () => {
  const question = (id, more) => ({ id, moduleId: 'k1', text: '질문', answer: '', approved: false, ...more });
  const space = (questions) => ({ modules: [{ id: 'k1', type: 'qa', title: 'Q&A', status: 'OPEN', published: true }], questions });
  const edit = { pendingEdit: { id: 'e1', text: '고친 질문' } };
  const read = source(space([question('a', { approved: true, ...edit }), question('b', edit)]));
  assert.deepEqual(read.questions.map((item) => item.edit), [{ id: 'e1', text: '고친 질문' }, null]);
  assert.match(runView({ key: 'qa:k1', kind: 'qa' }, read, facts()).note, /고친 질문 1개를 확인해 주세요/u);
  assert.equal(runView({ key: 'qa:k1', kind: 'qa' }, read, facts({ shown: false })).title, '보여 줄 질문을 골랐습니다', '나오지 않는데 나온다고 말하지 않는다');
  const task = (questions) => home.homeTasks({ event: { stage: 'LIVE', date: '2099-01-01', end: '18:00' }, workspace: space(questions), boot: {}, items: [], people: null, at: new Date('2026-12-29T03:00:00Z'), canMove: false }).find((item) => item.key === 'question');
  assert.equal(task([question('a', { approved: true, ...edit })]).note, '참가자가 고친 질문');
  assert.equal(task([question('a', {})]).note, '아직 답하지 않은 질문');
  assert.equal(task([question('a', { approved: true, ...edit }), question('b', {})]).count, '2개');
});

test('휴대폰의 퀴즈와 럭키번호는 TV에서 고른 바탕색을 쓰고, 글자는 언제나 읽힌다', () => {
  const view = (style) => parseLiveStyle('demo', { default: style });
  const quiz = { kind: 'quiz', moduleId: null };
  assert.equal(phoneLook(null, quiz), null, '고르지 않았으면 휴대폰의 원래 색');
  assert.equal(phoneLook(view({ textColor: '#ffffff' }), quiz), null, '글자색만 가져오면 흰 바탕에서 사라진다');
  assert.deepEqual(phoneLook(view({ bgColor: '#0e4b3a', textColor: '#ffe9a8' }), quiz), { textColor: '#ffe9a8', bgColor: '#0e4b3a', bgImage: '' });
  assert.equal(phoneLook(view({ bgColor: '#0e4b3a' }), quiz).textColor, '#ffffff');
  assert.equal(phoneLook(view({ bgColor: '#fdeee4', textColor: '#ffffff' }), quiz).textColor, '#17252b', '읽히지 않는 짝은 고쳐 쓴다');
  const photo = phoneLook(view({ bgImage: { fileId: 'f1' } }), { kind: 'draw', moduleId: null });
  assert.equal(photo.textColor, '#ffffff');
  assert.match(photo.bgImage, /\/files\/f1$/u);
  assert.equal(phoneLook(view({ bgImage: { fileId: 'f1' } }), quiz), null, '퀴즈 카드에는 사진이 깔리지 않으므로 흰 글자로 바꾸지 않는다');
  assert.deepEqual(phoneLook(view({ bgImage: { fileId: 'f1' }, bgColor: '#0e4b3a' }), quiz), { textColor: '#ffffff', bgColor: '#0e4b3a', bgImage: '' });
  const old = phoneLook(null, { kind: 'draw', moduleId: null }, { draw: { textColor: '', bgColor: '#5a1e7a', bgImage: '' } });
  assert.deepEqual(old, { textColor: '#ffffff', bgColor: '#5a1e7a', bgImage: '' }, '예전에 정한 추첨 색도 이어진다');
});

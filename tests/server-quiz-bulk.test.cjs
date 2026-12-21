'use strict';
// 퀴즈 여러 문제 한 번에 만들기(quiz.bulk.save): 전부 만들거나 하나도 안 만든다. 권한·상한·빈 문제·묶음 음성 사례 포함.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const engagement = require('../server/commands/engagement');
const { managerWriteAllowed } = require('../server/event-permissions');

function world(features = ['quiz', 'screen']) {
  const workspace = { modules: [], responses: [], quizSets: [], screens: [], display: { type: 'idle', moduleId: null } };
  let seq = 0;
  const fail = (status, message, field, code) => Object.assign(new Error(message), { status, field, code });
  const run = (command, input = {}) => {
    const ctx = {
      command, input, workspace, event: { id: 'e1', features, stage: 'LIVE' }, now: new Date(1700000000000 + (seq += 1)).toISOString(),
      makeId: (p) => `${p}-${seq}-${Math.random().toString(36).slice(2, 6)}`, clean: (value, max) => String(value === undefined || value === null ? '' : value).trim().slice(0, max), fail,
    };
    return engagement.apply(ctx).then((result) => result.body || {});
  };
  const rejects = (promise, status, field) => assert.rejects(promise, (error) => error.status === status && (!field || error.field === field));
  return { workspace, run, rejects };
}

const text = (title, answer = 'a') => ({ title, quizKind: 'text', answers: [answer] });
const choice = (title) => ({ title, quizKind: 'choice', options: ['가', '나', '다'], answer: '나' });

test('여러 문제를 한 번에 만들고 순서대로 하나의 묶음으로 묶는다', async () => {
  const w = world();
  const body = await w.run('quiz.bulk.save', { questions: [text('1번'), choice('2번'), text('3번', '정답')], setTitle: '입장 퀴즈' });
  assert.equal(body.modules.length, 3);
  assert.deepEqual(w.workspace.modules.map((item) => item.title), ['1번', '2번', '3번']);
  assert.deepEqual(w.workspace.modules.map((item) => item.order), [1, 2, 3]);
  assert.equal(w.workspace.modules[1].quizKind, 'choice');
  assert.deepEqual(w.workspace.quizSets[0].moduleIds, body.modules.map((item) => item.id));
  assert.equal(w.workspace.quizSets[0].title, '입장 퀴즈');
  assert.ok(w.workspace.modules.every((item) => item.status === 'DRAFT' && item.published === false));
});

test('묶음 이름이 없으면 묶음은 만들지 않는다', async () => {
  const w = world();
  await w.run('quiz.bulk.save', { questions: [text('1번')] });
  assert.equal(w.workspace.modules.length, 1);
  assert.deepEqual(w.workspace.quizSets, []);
});

test('빈 문제·정답 없음·잘못된 보기가 하나라도 있으면 아무것도 만들지 않고 몇 번째인지 알려 준다', async () => {
  const w = world();
  await w.rejects(w.run('quiz.bulk.save', { questions: [] }), 400, 'questions');
  await w.rejects(w.run('quiz.bulk.save', {}), 400, 'questions');
  await w.rejects(w.run('quiz.bulk.save', { questions: [text('1번'), text('  ')] }), 400, 'questions.1.title');
  await w.rejects(w.run('quiz.bulk.save', { questions: [text('1번'), { title: '답 없음', quizKind: 'text', answers: [] }] }), 400, 'questions.1.answers');
  await w.rejects(w.run('quiz.bulk.save', { questions: [text('1번'), { title: '보기', quizKind: 'choice', options: ['가'], answer: '가' }] }), 400, 'questions.1.options');
  await w.rejects(w.run('quiz.bulk.save', { questions: [text('1번'), null] }), 400, 'questions.1');
  assert.equal(w.workspace.modules.length, 0);
  assert.deepEqual(w.workspace.quizSets, []);
});

test('문제 수 상한(30)을 넘으면 거절하고, 30개는 만든다', async () => {
  const w = world();
  const many = (count) => Array.from({ length: count }, (_, index) => text(`문제 ${index + 1}`));
  await w.rejects(w.run('quiz.bulk.save', { questions: many(31) }), 400, 'questions');
  assert.equal(w.workspace.modules.length, 0);
  await w.run('quiz.bulk.save', { questions: many(30) });
  assert.equal(w.workspace.modules.length, 30);
});

test('묶음을 못 만들면(묶음 20개 한도·이름 길이) 문제도 만들지 않는다', async () => {
  const w = world();
  const [first] = (await w.run('quiz.bulk.save', { questions: [text('시작')], setTitle: 's0' })).modules;
  for (let i = 1; i < 20; i += 1) await w.run('quiz.set.save', { title: `s${i}`, moduleIds: [first.id] });
  const before = w.workspace.modules.length;
  await w.rejects(w.run('quiz.bulk.save', { questions: [text('가')], setTitle: '넘침' }), 409, 'title');
  await w.rejects(w.run('quiz.bulk.save', { questions: [text('가')], setTitle: 'x'.repeat(41) }), 400, 'title');
  assert.equal(w.workspace.modules.length, before);
  assert.equal(w.workspace.quizSets.length, 20);
});

test('보낸 id는 무시한다: 기존 문제를 덮어쓰지 않고 새 문제로 만든다', async () => {
  const w = world();
  const [old] = (await w.run('quiz.bulk.save', { questions: [text('원래')] })).modules;
  await w.run('quiz.bulk.save', { questions: [{ ...text('덮어쓰기'), id: old.id, type: 'poll' }] });
  assert.equal(w.workspace.modules.length, 2);
  assert.equal(w.workspace.modules[0].title, '원래');
  assert.equal(w.workspace.modules[1].type, 'quiz');
});

test('퀴즈 기능이 꺼진 행사에서는 만들 수 없고, 프로그램 권한이 없는 관리자는 쓸 수 없다', async () => {
  await assert.rejects(world(['screen']).run('quiz.bulk.save', { questions: [text('1번')] }), (error) => error.status === 409);
  assert.equal(managerWriteAllowed(['participants'], 'quiz.bulk.save'), false);
  assert.equal(managerWriteAllowed([], 'quiz.bulk.save'), false);
  assert.equal(managerWriteAllowed(['programs'], 'quiz.bulk.save'), true);
  assert.equal(managerWriteAllowed(['all'], 'quiz.bulk.save'), true);
});

test('행사마다 작업 공간이 따로라 한 행사에서 만든 문제가 다른 행사에 보이지 않는다', async () => {
  const [a, b] = [world(), world()];
  await a.run('quiz.bulk.save', { questions: [text('A행사')], setTitle: 'A' });
  assert.equal(b.workspace.modules.length, 0);
  assert.equal(b.workspace.quizSets.length, 0);
});

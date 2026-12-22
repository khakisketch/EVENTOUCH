'use strict';
// 퀴즈 하나를 통째로 고치기(quiz.edit.save): 이름·내용·추가·삭제·순서가 한 번에 저장되거나 하나도 저장되지 않는다. 동시 수정·답 있는 문제·진행 중 음성 사례 포함.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const engagement = require('../server/commands/engagement');
const { managerWriteAllowed } = require('../server/event-permissions');

function world() {
  const workspace = { modules: [], responses: [], quizSets: [], screens: [], display: { type: 'idle', moduleId: null } };
  let seq = 0;
  const fail = (status, message, field, code) => Object.assign(new Error(message), { status, field, code });
  const run = (command, input = {}) => engagement.apply({
    command, input, workspace, event: { id: 'e1', features: ['quiz', 'screen'], stage: 'LIVE' }, now: new Date(1700000000000 + (seq += 1)).toISOString(),
    makeId: (p) => `${p}-${seq}-${Math.random().toString(36).slice(2, 6)}`, clean: (value, max) => String(value === undefined || value === null ? '' : value).trim().slice(0, max), fail,
  }).then((result) => result.body || {});
  const rejects = (promise, status, code) => assert.rejects(promise, (error) => error.status === status && (!code || error.code === code || error.field === code));
  return { workspace, run, rejects };
}
const q = (title, answer = 'a') => ({ title, quizKind: 'text', answers: [answer] });
const seen = (set, modules) => ({ ...(set ? { title: set.title } : {}), modules: modules.map((item) => ({ id: item.id, contentVersion: item.contentVersion })) });
async function quiz(w, titles, setTitle = '점심 퀴즈') {
  const body = await w.run('quiz.bulk.save', { questions: titles.map((title) => q(title)), setTitle });
  return { set: body.quizSet, modules: body.modules, expected: seen(body.quizSet, body.modules) };
}
const snapshot = (w) => JSON.stringify([w.workspace.modules, w.workspace.quizSets, w.workspace.display, w.workspace.screens]);

test('이름·고치기·추가·빼기·순서가 한 번에 저장된다', async () => {
  const w = world();
  const { set, modules: [a, b, c], expected } = await quiz(w, ['가', '나', '다']);
  const body = await w.run('quiz.edit.save', { id: set.id, title: '저녁 퀴즈', expected, questions: [{ id: c.id, keep: true }, q('새 문제'), { id: a.id, ...q('가 고침', '새 답') }] });
  assert.deepEqual(body.modules.map((item) => item.title), ['다', '새 문제', '가 고침']);
  assert.deepEqual(body.deleted, [b.id]);
  assert.deepEqual(w.workspace.quizSets.map((item) => [item.id, item.title, item.moduleIds]), [[set.id, '저녁 퀴즈', body.modules.map((item) => item.id)]]);
  assert.equal(w.workspace.modules.some((item) => item.id === b.id), false);
  assert.deepEqual(w.workspace.modules.find((item) => item.id === a.id).answers, ['새 답']);
});

test('하나라도 막히면 아무것도 바뀌지 않고 몇 번째 문제인지 알려 준다', async () => {
  const w = world();
  const { set, modules: [a], expected } = await quiz(w, ['가', '나']);
  const before = snapshot(w);
  await w.rejects(w.run('quiz.edit.save', { id: set.id, title: '바뀐 이름', expected, questions: [{ id: a.id, ...q('가 고침') }, q('  ')] }), 400, 'questions.1.title');
  await w.rejects(w.run('quiz.edit.save', { id: set.id, title: '', expected, questions: [{ id: a.id, ...q('가 고침') }] }), 400, 'title');
  await w.rejects(w.run('quiz.edit.save', { id: set.id, title: 'x', expected, questions: [] }), 400, 'questions');
  await w.rejects(w.run('quiz.edit.save', { id: set.id, title: 'x', expected, questions: [{ id: a.id, keep: true }, { id: a.id, keep: true }] }), 400, 'questions.1');
  await w.rejects(w.run('quiz.edit.save', { id: set.id, title: 'x', expected, questions: Array.from({ length: 51 }, (_, i) => q(`${i}`)) }), 400, 'questions');
  await w.rejects(w.run('quiz.edit.save', { id: set.id, title: 'x', questions: [{ id: a.id, keep: true }] }), 400, 'expected');
  assert.equal(snapshot(w), before);
});

test('팝업을 연 뒤 다른 운영자가 내용·이름·순서를 바꿨으면 덮어쓰지 않는다', async () => {
  for (const change of [
    (w, { modules: [a] }) => w.run('module.save', { type: 'quiz', id: a.id, ...q('남이 고침') }),
    (w, { set, modules: [a, b] }) => w.run('quiz.set.save', { id: set.id, title: set.title, moduleIds: [b.id, a.id] }),
    (w, { set, modules: [a, b] }) => w.run('quiz.set.save', { id: set.id, title: '남이 바꾼 이름', moduleIds: [a.id, b.id] }),
  ]) {
    const w = world();
    const opened = await quiz(w, ['가', '나']);
    await change(w, opened);
    const before = snapshot(w);
    await w.rejects(w.run('quiz.edit.save', { id: opened.set.id, title: '내 이름', expected: opened.expected, questions: [{ id: opened.modules[0].id, ...q('내가 고침') }] }), 409, 'QUIZ_CHANGED');
    assert.equal(snapshot(w), before);
  }
});

test('답이 있는 문제는 고치거나 지울 수 없지만 순서는 바꿀 수 있다', async () => {
  const w = world();
  const { set, modules: [a, b], expected } = await quiz(w, ['가', '나']);
  w.workspace.responses.push({ id: 'r1', moduleId: a.id, participantId: 'p1' });
  const before = snapshot(w);
  await w.rejects(w.run('quiz.edit.save', { id: set.id, title: 'x', expected, questions: [{ id: a.id, ...q('고침') }, { id: b.id, keep: true }] }), 409);
  await w.rejects(w.run('quiz.edit.save', { id: set.id, title: 'x', expected, questions: [{ id: b.id, keep: true }] }), 409, 'QUIZ_HAS_RESPONSES');
  assert.equal(snapshot(w), before);
  await w.run('quiz.edit.save', { id: set.id, title: 'x', expected, questions: [{ id: b.id, keep: true }, { id: a.id, keep: true }] });
  assert.deepEqual(w.workspace.quizSets[0].moduleIds, [b.id, a.id]);
});

test('진행 중인 퀴즈, 남의 퀴즈 문제, 없는 퀴즈는 거부한다', async () => {
  const w = world();
  const one = await quiz(w, ['가'], '하나');
  const two = await quiz(w, ['나'], '둘');
  await w.rejects(w.run('quiz.edit.save', { id: one.set.id, title: 'x', expected: one.expected, questions: [{ id: two.modules[0].id, ...q('훔침') }] }), 400, 'questions.0');
  await w.rejects(w.run('quiz.edit.save', { id: 'nope', title: 'x', expected: one.expected, questions: [q('가')] }), 404, 'QUIZ_SET_NOT_FOUND');
  w.workspace.quizLive = { active: true, setId: one.set.id, moduleIds: [one.modules[0].id], index: 0, phase: 'OPEN' };
  await w.rejects(w.run('quiz.edit.save', { id: one.set.id, title: 'x', expected: one.expected, questions: [{ id: one.modules[0].id, keep: true }] }), 409, 'QUIZ_SET_RUNNING');
  await w.run('quiz.edit.save', { id: two.set.id, title: '둘 고침', expected: two.expected, questions: [{ id: two.modules[0].id, keep: true }] });
  assert.equal(w.workspace.quizSets[1].title, '둘 고침');
});

test('다른 퀴즈도 쓰는 문제는 이 퀴즈에서만 빼고, 지운 문제는 화면에서 내린다', async () => {
  const w = world();
  const { set, modules: [a, b, c], expected } = await quiz(w, ['가', '나', '다']);
  await w.run('quiz.set.save', { title: '다른 퀴즈', moduleIds: [b.id] });
  w.workspace.display = { type: 'quiz', moduleId: c.id };
  const body = await w.run('quiz.edit.save', { id: set.id, title: set.title, expected, questions: [{ id: a.id, keep: true }] });
  assert.deepEqual(body.deleted, [c.id]);
  assert.ok(w.workspace.modules.some((item) => item.id === b.id));
  assert.equal(w.workspace.display.type, 'idle');
});

test('묶음이 없는 전체 문제도 고치고, 퀴즈 진행 중이면 막는다', async () => {
  const w = world();
  const { modules } = await w.run('quiz.bulk.save', { questions: [q('가'), q('나')] });
  const expected = seen(null, modules);
  await w.run('quiz.edit.save', { expected, questions: [{ id: modules[1].id, keep: true }, { id: modules[0].id, keep: true }, q('다')] });
  assert.deepEqual([...w.workspace.modules].sort((x, y) => x.order - y.order).map((item) => item.title), ['나', '가', '다']);
  assert.deepEqual(w.workspace.quizSets, []);
  w.workspace.quizLive = { active: true, setId: null, moduleIds: [] };
  await w.rejects(w.run('quiz.edit.save', { expected: seen(null, w.workspace.modules), questions: [{ id: modules[0].id, keep: true }] }), 409, 'QUIZ_LIVE_ACTIVE');
});

test('설정 팝업의 module.save는 본 버전이 다르거나 지워진 이벤트면 막는다', async () => {
  const w = world();
  const { module } = await w.run('module.save', { type: 'quiz', ...q('가') });
  await w.run('module.save', { type: 'quiz', id: module.id, ...q('나'), expectedContentVersion: module.contentVersion });
  await w.rejects(w.run('module.save', { type: 'quiz', id: module.id, ...q('다'), expectedContentVersion: 1 }), 409, 'MODULE_CONTENT_CHANGED');
  await w.rejects(w.run('module.save', { type: 'quiz', id: 'gone', ...q('다'), expectedContentVersion: 1 }), 409, 'MODULE_CONTENT_CHANGED');
  assert.equal(w.workspace.modules.length, 1);
});

test('권한: 프로그램 쓰기가 있어야 한다', () => {
  assert.equal(managerWriteAllowed(['participants'], 'quiz.edit.save'), false);
  assert.equal(managerWriteAllowed([], 'quiz.edit.save'), false);
  assert.equal(managerWriteAllowed(['programs'], 'quiz.edit.save'), true);
});

'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { normalizeQuizAnswer, isQuizResponseCorrect, quizRanking, ownQuizScore } = require('../server/quiz-score');
const { publicWorkspace } = require('../server/public-events');
const { operatorWorkspaceProjection, normalizeWorkspace } = require('../server/state');

const quiz = (id, answer, extra = {}) => ({ id, type: 'quiz', title: id, answer, status: 'CLOSED', published: true, revealed: false, ...extra });
const person = (id, name, extra = {}) => ({ id, name, status: 'APPROVED', ...extra });
const resp = (moduleId, participantId, answer, at, extra = {}) => ({ id: `${moduleId}-${participantId}`, moduleId, participantId, answer, at, ...extra });

test('quiz answers match after trimming spaces, case and full-width forms, never by similarity', () => {
  assert.equal(normalizeQuizAnswer(' Ｓｅｏｕｌ  City '), 'seoulcity');
  const q = quiz('q1', '서울 시청');
  assert.equal(isQuizResponseCorrect(q, { answer: '서울시청' }), true);
  assert.equal(isQuizResponseCorrect(q, { answer: '서울시' }), false);
  assert.equal(isQuizResponseCorrect(q, { answer: '   ' }), false);
  assert.equal(isQuizResponseCorrect(quiz('q2', ''), { answer: '' }), false);
  assert.equal(isQuizResponseCorrect(q, { answer: '다른 답', manualGrade: 'CORRECT' }), true);
  assert.equal(isQuizResponseCorrect(q, { answer: '서울시청', manualGrade: 'INCORRECT' }), false);
});

test('ranking orders by score, then earlier final submission, and skips unscored quizzes, cancelled and erased people', () => {
  const ws = {
    modules: [quiz('q1', 'A'), quiz('q2', 'B'), quiz('q3', ''), { id: 'p', type: 'poll', answer: 'A' }],
    participants: [person('a', '가'), person('b', '나'), person('c', '다'), person('d', '라', { status: 'CANCELLED' }), person('e', '삭제된 참가자', { erased: true }), person('f', '마')],
    responses: [
      resp('q1', 'a', 'a', '2026-12-10T10:00:00Z'), resp('q2', 'a', 'B', '2026-12-10T10:05:00Z'),
      resp('q1', 'b', 'A', '2026-12-10T10:01:00Z'), resp('q2', 'b', 'x', '2026-12-10T10:02:00Z'),
      resp('q1', 'c', 'A', '2026-12-10T10:00:30Z'), resp('q2', 'c', 'B', '2026-12-10T10:04:00Z'),
      resp('q1', 'd', 'A', '2026-12-10T09:00:00Z'), resp('q1', 'e', 'A', '2026-12-10T09:00:00Z'),
      resp('q3', 'f', 'z', '2026-12-10T09:00:00Z'), resp('q1', 'b', 'A', '2026-12-10T10:01:00Z', { moduleId: 'p' }),
      resp('q2', 'f', 'B', '2026-12-10T10:04:00Z', { manualGrade: 'INCORRECT' }),
    ],
  };
  const r = quizRanking(ws);
  assert.equal(r.quizCount, 2);
  assert.deepEqual(r.rows.map((row) => [row.participantId, row.score, row.rank]), [['c', 2, 1], ['a', 2, 2], ['b', 1, 3], ['f', 0, 4]]);
  assert.deepEqual(quizRanking({}).rows, []);
});

test('the ranking of one quiz counts its own questions only', () => {
  const ws = { modules: [quiz('q1', 'A'), quiz('q2', 'B'), quiz('q3', 'C')], participants: [person('a', '가'), person('b', '나')],
    responses: [resp('q1', 'a', 'A', '2026-12-10T10:00:00Z'), resp('q2', 'a', 'B', '2026-12-10T10:01:00Z'), resp('q3', 'a', 'x', '2026-12-10T10:02:00Z'), resp('q3', 'b', 'C', '2026-12-10T10:03:00Z')] };
  assert.deepEqual(quizRanking(ws).rows.map((row) => [row.participantId, row.score]), [['a', 2], ['b', 1]], 'the whole event');
  const second = quizRanking(ws, ['q3']);
  assert.equal(second.quizCount, 1);
  assert.deepEqual(second.rows.map((row) => [row.participantId, row.score, row.rank]), [['b', 1, 1], ['a', 0, 2]], 'the second quiz has its own winner');
  assert.deepEqual(quizRanking(ws, []).rows, []);
});

test('equal score and equal final time share a rank', () => {
  const ws = { modules: [quiz('q1', 'A')], participants: [person('a', '가'), person('b', '나')],
    responses: [resp('q1', 'a', 'A', '2026-12-10T10:00:00Z'), resp('q1', 'b', 'A', '2026-12-10T10:00:00Z')] };
  assert.deepEqual(quizRanking(ws).rows.map((row) => row.rank), [1, 1]);
});

test('an attendee score counts revealed quizzes only and no ranking reaches the public workspace', () => {
  const modules = [quiz('q1', 'A', { revealed: true }), quiz('q2', 'B')];
  const responses = [resp('q1', 'a', 'a', 't'), resp('q2', 'a', 'B', 't')];
  assert.deepEqual(ownQuizScore(modules, responses, 'a'), { correct: 1, total: 1 });
  assert.equal(ownQuizScore([quiz('q2', 'B')], responses, 'a'), null);

  const raw = { modules, participants: [person('a', '홍길동'), person('b', '김철수')], responses: [...responses, resp('q1', 'b', 'A', 't')], publishedFields: [] };
  const event = { id: 'e1', features: ['quiz'], stage: 'LIVE' };
  const mine = publicWorkspace(raw, event, raw.participants[0]);
  assert.deepEqual(mine.quizScore, { correct: 1, total: 1 });
  assert.equal(JSON.stringify(mine).includes('quizRanking'), false);
  assert.equal(JSON.stringify(mine).includes('김철수'), false);
  assert.equal(publicWorkspace(raw, event).quizScore, null);
  assert.equal(publicWorkspace(raw, { ...event, features: [] }, raw.participants[0]).quizScore, null);
});

test('the operator projection carries the server-computed ranking', () => {
  const raw = { modules: [quiz('q1', 'A')], participants: [person('a', '홍길동')], responses: [resp('q1', 'a', ' a ', '2026-12-10T10:00:00Z')] };
  const projected = operatorWorkspaceProjection(normalizeWorkspace(raw), raw, { id: 'e1' });
  assert.deepEqual(projected.quizRanking.rows.map((row) => [row.name, row.score, row.rank]), [['홍길동', 1, 1]]);
});

test('the phone reads its quiz score from the ticket-authenticated workspace, not the anonymous one', () => {
  const engage = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'apps/web/app/event/[slug]/engage/EngageClient.tsx'), 'utf8');
  assert.match(engage, /const workspace = ticketData\.workspace;/u);
  assert.match(engage, /quizScore: readQuizScore\(workspace\?\.quizScore\)/u);
  assert.doesNotMatch(engage, /readQuizScore\(publicData/u);
});

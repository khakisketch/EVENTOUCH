'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const lib = require('../apps/web/lib/quiz-grade-segment.ts');

test('a saved manual grade maps to one segment value, no grade means 자동', () => {
  assert.equal(lib.segmentValue('CORRECT'), 'CORRECT');
  assert.equal(lib.segmentValue('INCORRECT'), 'INCORRECT');
  assert.equal(lib.segmentValue(null), 'AUTO');
  assert.equal(lib.segmentValue(undefined), 'AUTO');
  assert.equal(lib.gradeStateText('CORRECT'), '수동 채점: 정답');
  assert.equal(lib.gradeStateText('INCORRECT'), '수동 채점: 오답');
  assert.equal(lib.gradeStateText('AUTO'), '자동 비교 사용 중');
});

test('option names stay what the three buttons were called', () => {
  assert.equal(lib.gradeOptionName(1, 'CORRECT'), '응답 1 정답 처리');
  assert.equal(lib.gradeOptionName(2, 'INCORRECT'), '응답 2 오답 처리');
  assert.equal(lib.gradeOptionName(3, 'AUTO'), '응답 3 자동 비교로 복원');
  assert.deepEqual(lib.GRADE_CHOICES.map((item) => item.grade), ['CORRECT', 'INCORRECT', 'AUTO']);
  assert.deepEqual(lib.GRADE_CHOICES.map((item) => item.short), ['정답', '오답', '자동']);
});

test('the status line follows the number it names', () => {
  assert.equal(lib.gradeSavedText(2, 'CORRECT'), '응답 2를 정답으로 채점했습니다');
  assert.equal(lib.gradeSavedText(1, 'INCORRECT'), '응답 1을 오답으로 채점했습니다');
  assert.equal(lib.gradeSavedText(4, 'AUTO'), '응답 4를 자동 비교로 되돌렸습니다');
  assert.equal(lib.gradeSavedText(10, 'CORRECT'), '응답 10을 정답으로 채점했습니다');
  assert.equal(lib.gradeSavedText(19, 'CORRECT'), '응답 19를 정답으로 채점했습니다');
});

test('a failure says what failed, why, and what to press next', () => {
  assert.match(lib.gradeFailureText(2, '이전 작업을 마친 뒤 다시 시도하세요.', false), /^응답 2 채점을 저장하지 못했습니다\. 이전 작업을 마친 뒤 다시 시도하세요\. 잠시 뒤 같은 항목을 다시 눌러 주세요\.$/);
  assert.match(lib.gradeFailureText(2, undefined, false), /^응답 2 채점을 저장하지 못했습니다\. 잠시 뒤/);
  assert.match(lib.gradeFailureText(3, 'ignored', true), /「같은 채점 다시 확인」을 눌러/);
});

test('QuizGrading renders one radio group per response and no per-row buttons', () => {
  const src = fs.readFileSync(path.join(__dirname, '../apps/web/app/console/events/[id]/programs/QuizGrading.tsx'), 'utf8');
  assert.match(src, /role="radiogroup" aria-label=\{`응답 \$\{position\} 채점`\}/);
  assert.match(src, /type="radio"/);
  assert.match(src, /aria-label=\{gradeOptionName\(position, grade\)\}/);
  assert.match(src, /variant="ghost" onClick=\{[^}]*\}>응답 더 보기/);
  assert.equal((src.match(/<ProductButton/g) || []).length, 1);
  assert.match(src, /aria-busy=/);
  assert.match(src, /submit\(\{ moduleId, responseId: response\.id, grade, expectedGradeVersion/);
});

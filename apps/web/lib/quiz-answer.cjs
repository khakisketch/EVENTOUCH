'use strict';

// Shared by the server (scoring, server/quiz-score.js) and the console (the
// 정답/오답 counts), so both compare a quiz answer the same way: spaces, case
// and full-width/half-width forms never decide it. No fuzzy matching.
function normalizeQuizAnswer(value) {
  return String(value === undefined || value === null ? '' : value)
    .normalize('NFKC')
    .replace(/\s+/gu, '')
    .toLowerCase();
}

module.exports = { normalizeQuizAnswer };

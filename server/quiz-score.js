'use strict';

// The one quiz scoring rule (owner delegated it on 2026-12-10, see
// docs/CONTRACT-SCOPE.md). Pure functions over workspace data, no storage.
//
// A quiz program is one free-text question with one or more accepted answers
// (v1.1 W05), and a participant may answer it once. A participant's score is
// the number of scored quizzes they got right. A quiz is scored only when it
// has an accepted answer. Whether a response is right is the one grading rule
// of server/quiz-answer.js (`manualOrAuto`): the operator's manual grade first,
// then the grade stored at submit, else a fresh normalized comparison with
// every accepted answer. There is no fuzzy similarity. Ranking: higher score
// first, then the earlier final submission (the latest answer time among the
// quizzes they scored on).

const { normalizeQuizAnswer, quizAnswers, manualOrAuto } = require('./quiz-answer');

function list(value) {
  return Array.isArray(value) ? value : [];
}

function isScoredQuiz(module) {
  return Boolean(module) && module.type === 'quiz' && quizAnswers(module).some((answer) => normalizeQuizAnswer(answer) !== '');
}

function isQuizResponseCorrect(module, response) {
  if (!isScoredQuiz(module) || !response) return false;
  return manualOrAuto(response, module);
}

// Operator ranking, built on the server from the locked workspace. Erased and
// cancelled participants never appear. Rows with the same score and the same
// final submission time share a rank. `moduleIds` keeps it to one quiz (the
// questions of a set): an event can run several, and the board shown while one
// is run must name that quiz's winner, not the event's running total.
function quizRanking(workspace, moduleIds) {
  const only = Array.isArray(moduleIds) ? new Set(moduleIds.map(String)) : null;
  const modules = new Map(list(workspace.modules)
    .filter((module) => isScoredQuiz(module) && (!only || only.has(String(module.id)))).map((module) => [module.id, module]));
  const people = new Map(list(workspace.participants)
    .filter((person) => person && person.erased !== true && String(person.status || '').toUpperCase() !== 'CANCELLED')
    .map((person) => [String(person.id), person]));
  const byPerson = new Map();
  for (const response of list(workspace.responses)) {
    const module = response && modules.get(response.moduleId);
    const person = module && people.get(String(response.participantId));
    if (!person) continue;
    const row = byPerson.get(person.id) || { participantId: person.id, name: String(person.name || ''), score: 0, answered: 0, lastAt: '' };
    row.answered += 1;
    if (isQuizResponseCorrect(module, response)) row.score += 1;
    const at = typeof response.at === 'string' ? response.at : '';
    if (at > row.lastAt) row.lastAt = at;
    byPerson.set(person.id, row);
  }
  const rows = [...byPerson.values()].sort((a, b) =>
    b.score - a.score || (a.lastAt < b.lastAt ? -1 : a.lastAt > b.lastAt ? 1 : 0) ||
    a.name.localeCompare(b.name, 'ko') || String(a.participantId).localeCompare(String(b.participantId)));
  let rank = 0;
  return {
    quizCount: modules.size,
    rows: rows.map((row, index) => {
      const previous = rows[index - 1];
      if (!previous || previous.score !== row.score || previous.lastAt !== row.lastAt) rank = index + 1;
      return { ...row, rank };
    }),
  };
}

// An attendee's own score. Only revealed quizzes count, so a phone never
// learns whether an answer was right before the answer is public.
function ownQuizScore(modules, responses, participantId) {
  const revealed = list(modules).filter((module) => isScoredQuiz(module) && module.revealed === true);
  if (!revealed.length || !participantId) return null;
  let correct = 0;
  for (const module of revealed) {
    const mine = list(responses).find((response) => response && response.moduleId === module.id && response.participantId === participantId);
    if (mine && isQuizResponseCorrect(module, mine)) correct += 1;
  }
  return { correct, total: revealed.length };
}

module.exports = { normalizeQuizAnswer, isScoredQuiz, isQuizResponseCorrect, quizRanking, ownQuizScore };

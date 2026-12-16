'use strict';

// Quiz answer comparison. One rule, decided with the customer: NFKC, lower
// case, then every whitespace character removed. Punctuation is kept. No
// similarity or AI matching. The console editor (apps/web/lib/quiz-answer.ts)
// mirrors this file; tests pin both to the same cases.

const MAX_ANSWERS = 20;
const MAX_ANSWER_LENGTH = 100;

function normalizeQuizAnswer(value) {
  return String(value === undefined || value === null ? '' : value)
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s​-‍﻿]+/gu, '');
}

// Stored quizzes written before multiple answers carry only `answer`.
function quizAnswers(module) {
  const source = module && typeof module === 'object' ? module : {};
  const list = Array.isArray(source.answers)
    ? source.answers.filter((item) => typeof item === 'string' && item.trim())
    : [];
  if (list.length) return list;
  return typeof source.answer === 'string' && source.answer.trim() ? [source.answer] : [];
}

function gradeQuizAnswer(module, answer) {
  const given = normalizeQuizAnswer(answer);
  if (!given) return false;
  return quizAnswers(module).some((item) => normalizeQuizAnswer(item) === given);
}

// 1..20 answers, each <= 100 chars, duplicates (after normalization) dropped.
// Returns { answers } or { error }.
function parseQuizAnswers(input, existing = []) {
  if (Object.hasOwn(input, 'answers') && input.answers !== undefined && !Array.isArray(input.answers)) return { error: '정답 형식을 확인하세요' };
  if (Array.isArray(input.answers) && input.answers.some((item) => typeof item !== 'string')) return { error: '정답 형식을 확인하세요' };
  // Answers already stored keep working even when longer than today's limit; only new text is bounded.
  const grandfathered = new Set(existing.map((item) => String(item).trim()));
  const raw = Array.isArray(input.answers) ? input.answers : [input.answer];
  const seen = new Set();
  const answers = [];
  for (const item of raw) {
    const text = String(item === undefined || item === null ? '' : item).trim();
    if (!text) continue;
    if (text.length > MAX_ANSWER_LENGTH && !grandfathered.has(text)) return { error: `정답은 한 개당 ${MAX_ANSWER_LENGTH}자 이하로 입력하세요` };
    const key = normalizeQuizAnswer(text);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    answers.push(text);
  }
  if (!answers.length) return { error: '퀴즈 정답을 입력하세요' };
  if (answers.length > MAX_ANSWERS) return { error: `정답은 ${MAX_ANSWERS}개까지 입력할 수 있습니다` };
  return { answers };
}

function manualOrAuto(response, module) {
  const source = response && typeof response === 'object' ? response : {};
  if (source.manualGrade === 'CORRECT' || source.manualGrade === 'INCORRECT') return source.manualGrade === 'CORRECT';
  if (typeof source.autoGrade === 'boolean') return source.autoGrade;
  return gradeQuizAnswer(module, source.answer);
}

function relativeLuminance(hex) {
  const channel = (offset) => {
    const value = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

function contrastRatio(a, b) {
  const [light, dark] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

module.exports = {
  MAX_ANSWERS, MAX_ANSWER_LENGTH,
  normalizeQuizAnswer, quizAnswers, gradeQuizAnswer, parseQuizAnswers, manualOrAuto, contrastRatio,
};

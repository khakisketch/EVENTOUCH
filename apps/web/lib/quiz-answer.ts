// Mirrors server/quiz-answer.js: NFKC, lower case, all whitespace removed,
// punctuation kept. Keep both files on the same rule (tests pin the cases).

export function normalizeQuizAnswer(value: unknown): string {
  return String(value === undefined || value === null ? '' : value)
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s​-‍﻿]+/gu, '');
}

export function quizAnswerList(module: { answers?: unknown; answer?: unknown }): string[] {
  const list = Array.isArray(module.answers)
    ? module.answers.filter((item): item is string => typeof item === 'string' && item.trim() !== '')
    : [];
  if (list.length) return list;
  return typeof module.answer === 'string' && module.answer.trim() ? [module.answer] : [];
}

export function gradeQuizAnswer(module: { answers?: unknown; answer?: unknown }, answer: unknown): boolean {
  const given = normalizeQuizAnswer(answer);
  return given !== '' && quizAnswerList(module).some((item) => normalizeQuizAnswer(item) === given);
}

function luminance(hex: string): number {
  const channel = (offset: number) => {
    const value = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

export function lowQuizContrast(text: string, background: string): boolean {
  const hex = /^#[0-9a-fA-F]{6}$/;
  if (!hex.test(text) || !hex.test(background)) return false;
  const [light, dark] = [luminance(text), luminance(background)].sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05) < 4.5;
}

'use strict';

// Korean particles that follow the last sound of a word. A fixed "(으)로" or "을(를)" in a
// sentence reads as a form field left unfilled; these pick the right one. Shared by the web and the API.

function lastSyllable(word) {
  const text = String(word ?? '').trim().replace(/[\s"'‘’“”)\]〉》」』.,!?:;·…]+$/u, '');
  return text.slice(-1);
}

// How a digit or a Latin letter is read aloud at the end of a name: 7(칠) and L(엘) end in ㄹ, 3(삼) and M(엠) in ㅁ.
const READ_ALOUD = {
  0: 21, 1: 8, 3: 16, 6: 1, 7: 8, 8: 8, L: 8, l: 8, M: 16, m: 16, N: 4, n: 4, R: 8,
};

// 0 = no final consonant, 8 = ㄹ, anything else = another final consonant.
function finalIndex(word) {
  const last = lastSyllable(word);
  const code = last.charCodeAt(0);
  if (!(code >= 0xac00 && code <= 0xd7a3)) return READ_ALOUD[last] ?? 0;
  return (code - 0xac00) % 28;
}

/** "로" after a vowel or ㄹ, "으로" after any other final consonant. */
function roParticle(word) {
  const index = finalIndex(word);
  return index === 0 || index === 8 ? '로' : '으로';
}

/** "를" after a vowel, "을" after a final consonant. */
function eulParticle(word) {
  return finalIndex(word) === 0 ? '를' : '을';
}

/** "가" after a vowel, "이" after a final consonant. */
function iGaParticle(word) {
  return finalIndex(word) === 0 ? '가' : '이';
}

/** "는" after a vowel, "은" after a final consonant. */
function eunParticle(word) {
  return finalIndex(word) === 0 ? '는' : '은';
}

/** "와" after a vowel, "과" after a final consonant. */
function waParticle(word) {
  return finalIndex(word) === 0 ? '와' : '과';
}

module.exports = { roParticle, eulParticle, iGaParticle, eunParticle, waParticle };

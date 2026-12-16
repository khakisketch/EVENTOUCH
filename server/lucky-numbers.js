'use strict';

const { drawUniqueNumbers } = require('./lucky-number-draw');

const LEGACY_LUCKY_MAX = 10000;

function list(value) {
  return Array.isArray(value) ? value : [];
}

function getLuckyNumbers(workspace) {
  return Array.isArray(workspace.luckyNumbers) ? workspace.luckyNumbers : [];
}

function luckyRange(workspace) {
  const config = workspace.luckyConfig && typeof workspace.luckyConfig === 'object' && !Array.isArray(workspace.luckyConfig)
    ? workspace.luckyConfig : {};
  if (Number.isInteger(config.min) && Number.isInteger(config.max) && config.min >= 1 && config.min <= config.max) {
    return { min: config.min, max: config.max, configured: true };
  }
  return { min: 1, max: LEGACY_LUCKY_MAX, configured: false };
}

// Display-only width of a lucky number (stored numbers never change):
// 1-99 people -> 2 digits, 100-999 -> 3, 1,000-9,999 -> 4, larger events use
// the digit count of the largest issued number.
function luckyDigits(workspace) {
  const people = list(workspace.participants).filter((person) => person && person.cancelled !== true &&
    String(person.status || '').toUpperCase() !== 'CANCELLED').length;
  if (people < 100) return 2;
  if (people < 1000) return 3;
  if (people < 10000) return 4;
  const largest = getLuckyNumbers(workspace).reduce((max, item) => (item && Number.isInteger(item.number) ? Math.max(max, item.number) : max), 0);
  return Math.max(4, String(largest).length);
}

// Auto-issue runs in the same transaction that turns a participant APPROVED.
// An existing number is immutable. Exhausting the range never blocks the
// registration: the participant simply has no number yet and the existing
// "내 번호 받기" / operator batch assignment stay as the fallback.
function autoIssueLuckyNumber(event, workspace, person, now) {
  if (!person || String(person.status || '').toUpperCase() !== 'APPROVED') return null;
  if (!list(event && event.features).includes('draw')) return null;
  const config = workspace.luckyConfig;
  if (!config || typeof config !== 'object' || Array.isArray(config)) return null;
  const numbers = getLuckyNumbers(workspace);
  const existing = numbers.find((item) => item && item.participantId === person.id);
  if (existing) return existing.number;
  const range = luckyRange(workspace);
  const taken = new Set(numbers.map((item) => item && item.number).filter(Number.isInteger));
  const assigned = drawUniqueNumbers(range, taken, 1);
  if (!assigned) {
    if (!Array.isArray(workspace.audit)) workspace.audit = [];
    workspace.audit.unshift({ id: `lucky-exhausted-${person.id}`, type: 'lucky.autoissue-skipped', actor: 'system', at: now,
      participantId: person.id, reason: 'RANGE_EXHAUSTED' });
    return null;
  }
  numbers.push({ participantId: person.id, number: assigned[0], at: now, auto: true });
  workspace.luckyNumbers = numbers;
  return assigned[0];
}

module.exports = { LEGACY_LUCKY_MAX, getLuckyNumbers, luckyRange, luckyDigits, autoIssueLuckyNumber };

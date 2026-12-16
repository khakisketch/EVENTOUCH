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
// 1-99 people -> 2 digits, 100-999 -> 3, 1,000-9,999 -> 4, and never narrower
// than the largest issued number, so "07" and "437" are never shown together.
function luckyDigits(workspace) {
  const people = list(workspace.participants).filter((person) => person && person.cancelled !== true &&
    String(person.status || '').toUpperCase() !== 'CANCELLED').length;
  const byPeople = people < 100 ? 2 : people < 1000 ? 3 : people < 10000 ? 4 : 4;
  const largest = getLuckyNumbers(workspace).reduce((max, item) => (item && Number.isInteger(item.number) ? Math.max(max, item.number) : max), 0);
  return Math.max(byPeople, String(largest).length);
}

// Same shape as the command audit rows. One row per participant: a repeated
// attempt (PENDING <-> APPROVED round trips, import) never appends it again.
function noteSkipped(event, workspace, person, now) {
  if (!Array.isArray(workspace.audit)) workspace.audit = [];
  const id = `lucky-exhausted-${person.id}`;
  if (workspace.audit.some((row) => row && row.id === id)) return;
  workspace.audit.unshift({ id, type: 'lucky.autoissue-skipped', actor: 'system', at: now,
    detail: 'RANGE_EXHAUSTED', eventId: String((event && event.id) || ''), participantId: person.id, reason: 'RANGE_EXHAUSTED' });
}

function autoIssueEnabled(event, workspace) {
  if (!list(event && event.features).includes('draw')) return false;
  const config = workspace.luckyConfig;
  return Boolean(config) && typeof config === 'object' && !Array.isArray(config);
}

// Auto-issue runs in the same transaction that turns a participant APPROVED.
// An existing number is immutable. Exhausting the range never blocks the
// registration: the participant simply has no number yet and the existing
// "내 번호 받기" / operator batch assignment stay as the fallback.
// One call allocates for every given person (import allocates all rows at once).
function autoIssueLuckyNumbers(event, workspace, people, now) {
  if (!autoIssueEnabled(event, workspace)) return 0;
  const numbers = getLuckyNumbers(workspace);
  const have = new Set(numbers.map((item) => item && item.participantId));
  const seen = new Set();
  const needy = list(people).filter((person) => {
    if (!person || String(person.status || '').toUpperCase() !== 'APPROVED' || have.has(person.id) || seen.has(person.id)) return false;
    seen.add(person.id);
    return true;
  });
  if (!needy.length) return 0;
  const range = luckyRange(workspace);
  const taken = new Set(numbers.map((item) => item && item.number).filter(Number.isInteger));
  const free = (range.max - range.min + 1) - [...taken].filter((number) => number >= range.min && number <= range.max).length;
  const fit = Math.max(0, Math.min(needy.length, free));
  const assigned = fit > 0 ? drawUniqueNumbers(range, taken, fit) || [] : [];
  assigned.forEach((number, index) => numbers.push({ participantId: needy[index].id, number, at: now, auto: true }));
  for (const person of needy.slice(assigned.length)) noteSkipped(event, workspace, person, now);
  workspace.luckyNumbers = numbers;
  return assigned.length;
}

function autoIssueLuckyNumber(event, workspace, person, now) {
  if (!person) return null;
  const before = getLuckyNumbers(workspace).find((item) => item && item.participantId === person.id);
  if (before) return before.number;
  autoIssueLuckyNumbers(event, workspace, [person], now);
  const after = getLuckyNumbers(workspace).find((item) => item && item.participantId === person.id);
  return after ? after.number : null;
}

module.exports = { LEGACY_LUCKY_MAX, getLuckyNumbers, luckyRange, luckyDigits, autoIssueLuckyNumber, autoIssueLuckyNumbers };

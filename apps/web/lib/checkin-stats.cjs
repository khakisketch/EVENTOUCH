'use strict';

// Pure check-in aggregation shared by the server read endpoints. The workspace
// payload (participants' inside/everIn flags + uncorrected checks) is the
// authority; no network or storage here.
//
// Inclusion rules (same as the live screen and the desk board):
//  - total/cumulative/inside/exited/notEntered: participants whose status is
//    APPROVED (live-model.ts), whole event, ignoring from/to/deskId.
//  - inCount/outCount/reentry/byDesk/hourly: uncorrected checks inside the
//    filter, skipping checks of cancelled participants (desk-board.ts).
//  - reentry: participants with 2 or more uncorrected IN checks in the filter.
//  - needsReview: approved participants whose attendance flags contradict
//    their history (attendanceNeedsReview); they are still counted by flag.

const { attendanceNeedsReview, indexLatestChecks } = require('./attendance-state.cjs');

const KST_OFFSET_MS = 9 * 3600 * 1000;

function str(value) { return typeof value === 'string' ? value : ''; }
function records(value) { return Array.isArray(value) ? value.filter((item) => item && typeof item === 'object' && !Array.isArray(item)) : []; }

function isCancelled(person) {
  return str(person.status).toUpperCase() === 'CANCELLED' || person.cancelled === true;
}

// 'YYYY-MM-DD' is a Korea-time day (must round-trip, so 2026-02-30 is invalid);
// anything else must be a full ISO instant with an offset. NaN means invalid.
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;
function parseBoundary(value, end) {
  const text = str(value).trim();
  if (!text) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    const start = Date.parse(`${text}T00:00:00+09:00`);
    if (!Number.isFinite(start) || new Date(start + KST_OFFSET_MS).toISOString().slice(0, 10) !== text) return NaN;
    return end ? start + 86400000 - 1 : start;
  }
  if (!ISO_INSTANT.test(text)) return NaN;
  const time = Date.parse(text);
  return Number.isFinite(time) ? time : NaN;
}

function hourKey(time) {
  const shifted = new Date(time + KST_OFFSET_MS).toISOString();
  return `${shifted.slice(0, 13)}:00+09:00`;
}

function deskNameMap(workspace, checks, attemptNames) {
  const names = new Map();
  for (const desk of records(workspace.desks)) names.set(str(desk.id), { name: str(desk.name) || '이름 없는 데스크', action: str(desk.action).toUpperCase(), deleted: false });
  const fallback = (id) => {
    if (names.has(id)) return;
    let name = '';
    for (const check of checks) if (str(check.deskId) === id && str(check.deskName)) { name = str(check.deskName); break; }
    if (!name && attemptNames) name = attemptNames.get(id) || '';
    names.set(id, { name: name || (id ? '삭제된 데스크' : '데스크 없음(관리자 확인)'), action: '', deleted: Boolean(id) });
  };
  for (const check of checks) fallback(str(check.deskId));
  return { names, fallback };
}

function checkinStats(workspace, options = {}) {
  const from = parseBoundary(options.from, false);
  const to = parseBoundary(options.to, true);
  const deskFilter = str(options.deskId);
  const checks = records(workspace && workspace.checks);
  const participants = records(workspace && workspace.participants);
  const byId = new Map(participants.map((person) => [str(person.id), person]));
  const latest = indexLatestChecks(checks);

  // Same population as live-model.ts: erased, revoked and cancelled registrations never count.
  const approved = participants.filter((person) => person.erased !== true && person.revoked !== true &&
    person.cancelled !== true && str(person.status).toUpperCase() === 'APPROVED');
  const total = approved.length;
  const cumulative = approved.filter((person) => person.everIn === true).length;
  const inside = approved.filter((person) => person.inside === true).length;
  const exited = approved.filter((person) => person.everIn === true && person.inside !== true).length;
  const needsReview = approved.filter((person) => attendanceNeedsReview(person, latest)).length;

  const inScope = [];
  for (const check of checks) {
    if (check.corrected === true) continue;
    const action = str(check.action);
    if (action !== 'IN' && action !== 'OUT') continue;
    const person = byId.get(str(check.participantId));
    if (person && isCancelled(person)) continue;
    const time = Date.parse(str(check.at));
    if (from !== null && !(time >= from)) continue;
    if (to !== null && !(time <= to)) continue;
    if (deskFilter && str(check.deskId) !== deskFilter) continue;
    inScope.push({ check, action, time });
  }

  let inCount = 0;
  let outCount = 0;
  const inPerPerson = new Map();
  const desks = new Map();
  const hours = new Map();
  const { names, fallback } = deskNameMap(workspace || {}, checks, options.attemptDeskNames);
  for (const desk of names.keys()) desks.set(desk, { in: 0, out: 0, inPeople: new Set(), outPeople: new Set() });
  for (const { check, action, time } of inScope) {
    const pid = str(check.participantId) || str(check.id);
    const deskId = str(check.deskId);
    if (!desks.has(deskId)) { fallback(deskId); desks.set(deskId, { in: 0, out: 0, inPeople: new Set(), outPeople: new Set() }); }
    const bucket = desks.get(deskId);
    if (action === 'IN') { inCount += 1; bucket.in += 1; bucket.inPeople.add(pid); inPerPerson.set(pid, (inPerPerson.get(pid) || 0) + 1); }
    else { outCount += 1; bucket.out += 1; bucket.outPeople.add(pid); }
    // A check without a readable time still counts in inCount/outCount, so it gets its own row.
    const key = Number.isFinite(time) ? hourKey(time) : 'unknown';
    const hour = hours.get(key) || { hour: key, in: 0, out: 0 };
    hour[action === 'IN' ? 'in' : 'out'] += 1;
    hours.set(key, hour);
  }
  const reentry = [...inPerPerson.values()].filter((count) => count >= 2).length;

  const byDesk = [...desks.entries()]
    .filter(([id, bucket]) => !deskFilter || id === deskFilter || bucket.in + bucket.out > 0)
    .map(([deskId, bucket]) => ({
      deskId, deskName: names.get(deskId).name, deleted: names.get(deskId).deleted,
      in: bucket.in, out: bucket.out, inPeople: bucket.inPeople.size, outPeople: bucket.outPeople.size,
    }));

  return {
    total, cumulative, inside, exited, notEntered: Math.max(0, total - cumulative), needsReview,
    reentry, inCount, outCount, byDesk,
    hourly: [...hours.values()].sort((a, b) => a.hour.localeCompare(b.hour)),
  };
}

module.exports = { checkinStats, parseBoundary, isCancelled };

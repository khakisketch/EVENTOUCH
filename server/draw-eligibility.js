'use strict';

const { attendanceNeedsReview, indexLatestChecks } = require('../apps/web/lib/attendance-state.cjs');

function list(value) {
  return Array.isArray(value) ? value : [];
}

// A person can be drawn only while currently inside: an approved, paid-or-free,
// non-revoked participant whose latest attendance record is a clean IN. A
// participant who left (OUT) is out of the pool until a permitted re-entry puts
// them back inside; unreadable or contradictory attendance data is never guessed.
function isPresentDrawCandidate(person, latestChecks) {
  if (!person || typeof person !== 'object') return false;
  if (String(person.status || '').toUpperCase() !== 'APPROVED') return false;
  if (person.erased === true) return false;
  // Any value other than an explicit false counts as revoked/cancelled (same rule as lucky.preassign).
  if ((person.revoked != null && person.revoked !== false) || (person.cancelled != null && person.cancelled !== false)) return false;
  if (person.inside !== true) return false;
  if (attendanceNeedsReview(person, latestChecks)) return false;
  return ['FREE', 'PAID'].includes(String(person.paymentStatus || '').toUpperCase());
}

function presentDrawCandidates(workspace) {
  const latest = indexLatestChecks(workspace && workspace.checks);
  return list(workspace && workspace.participants).filter((person) => isPresentDrawCandidate(person, latest));
}

// 응모한 사람: 이 추첨에서 「응모」를 누른, 지금도 유효한(확정·취소 아님) 참가자. 입장 여부는 보지 않는다.
// 응모를 받는 간단 추첨(draw.run)과 응모로 뽑는 추첨 프로그램(requireEntry)이 같은 규칙을 쓴다.
function entryDrawCandidates(workspace, moduleId) {
  const ids = new Set(list(workspace && workspace.drawEntries)
    .filter((entry) => entry && entry.moduleId === moduleId).map((entry) => entry.participantId));
  return list(workspace && workspace.participants).filter((person) => person && ids.has(person.id) &&
    String(person.status || '').toUpperCase() === 'APPROVED' && person.erased !== true &&
    !(person.revoked != null && person.revoked !== false) && !(person.cancelled != null && person.cancelled !== false));
}

// Legacy draw.run keeps its own result list; a winner there is excluded for
// good (the legacy flow has no cancel).
function legacyWinnerIds(module) {
  return new Set(list(module && module.drawHistory).flatMap((row) =>
    list(row && row.winners).filter((winner) => winner && !winner.cancelled).map((winner) => winner.id)));
}

// Pool for a draw program. A cancelled winner's win is void, so they are no
// longer excluded as a prior winner; they come back when they still qualify.
function drawPool(workspace, program, programs, { forCompanyDraw = false, requireLuckyNumber = false, candidates = null } = {}) {
  const scope = program.overlap || 'EVENT';
  const excludedIds = new Set();
  const excludedCompanies = new Set();
  // EVENT excludes every active winner event-wide: people by id from all
  // program slots, companies by name but only from COMPANY-mode slots, plus
  // identifiable people from pre-existing legacy stage draws (module history
  // entries WITHOUT a programId). PROGRAM excludes only this program's own
  // winners. NONE excludes nobody. A company award never disqualifies every
  // employee from PERSON draws.
  const scoped = scope === 'EVENT' ? list(programs) : scope === 'PROGRAM' ? [program] : [];
  for (const other of scoped) {
    if (!other) continue;
    for (const winner of list(other.winners)) {
      if (!winner || winner.cancelled) continue;
      if (winner.id) excludedIds.add(String(winner.id));
      if (other.eligibility === 'COMPANY' && winner.company) excludedCompanies.add(String(winner.company));
    }
  }
  if (scope === 'EVENT') {
    // A deleted draw takes its winner list along, but the prize it gave stays (deleteDrawProgram): whoever still has
    // that prize has won in this event.
    const known = new Set(list(programs).map((other) => other && other.id));
    for (const reward of list(workspace.rewards)) {
      if (!reward || reward.source?.kind !== 'draw' || reward.status === 'CANCELLED' || known.has(reward.source.programId)) continue;
      if (reward.company) excludedCompanies.add(String(reward.company));
      else if (reward.participantId) excludedIds.add(String(reward.participantId));
    }
    for (const module of list(workspace.modules)) {
      if (!module || module.type !== 'draw') continue;
      for (const entry of list(module.drawHistory)) {
        if (!entry || entry.programId) continue;
        for (const winner of list(entry.winners)) {
          if (winner && winner.id && !winner.cancelled) excludedIds.add(String(winner.id));
        }
      }
    }
  }
  const numbered = requireLuckyNumber
    ? new Set(list(workspace.luckyNumbers).filter((item) => item && Number.isInteger(item.number)).map((item) => String(item.participantId)))
    : null;
  const base = program.requireEntry === true
    ? entryDrawCandidates(workspace, program.moduleId) : candidates || presentDrawCandidates(workspace);
  return base.filter((person) => {
    if (excludedIds.has(String(person.id))) return false;
    if (numbered && !numbered.has(String(person.id))) return false;
    if (forCompanyDraw && person.company && excludedCompanies.has(String(person.company))) return false;
    if (program.eligibleGroups && program.eligibleGroups.length &&
        !program.eligibleGroups.includes(String(person.group || ''))) return false;
    if (program.eligibleCompanies && program.eligibleCompanies.length &&
        !program.eligibleCompanies.includes(String(person.company || ''))) return false;
    return true;
  });
}

// Number of draws the program could still make right now. Company programs
// count distinct companies, matching how runDrawProgram picks.
function drawEligibleCount(workspace, program, programs, candidates = null) {
  if (!program) return 0;
  const company = (program.eligibility || 'PERSON') === 'COMPANY';
  const pool = drawPool(workspace, program, programs, { forCompanyDraw: company, requireLuckyNumber: program.requireLuckyNumber === true, candidates });
  if (!company) return pool.length;
  return new Set(pool.filter((person) => String(person.company || '')).map((person) => String(person.company))).size;
}

module.exports = { isPresentDrawCandidate, presentDrawCandidates, entryDrawCandidates, legacyWinnerIds, drawPool, drawEligibleCount };

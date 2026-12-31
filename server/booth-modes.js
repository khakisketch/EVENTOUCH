'use strict';

// 부스별 인증 방식과 방문 참가자 집계. 행사 전체 기본값(workspace.stampMode)은 그대로 두고,
// 부스가 authMode('SELF'|'STAFF')를 가지면 그 부스만 덮어쓴다. 값이 없으면 행사 기본값을 따른다.
const MODES = new Set(['SELF', 'STAFF']);

function ownMode(booth) {
  const value = booth && typeof booth === 'object' && typeof booth.authMode === 'string' ? booth.authMode.trim().toUpperCase() : '';
  return MODES.has(value) ? value : '';
}

// The mode that applies to this booth. Without an override the event value is returned untouched,
// so a corrupt event value is still reported as unavailable by the callers that check it.
function boothAuthMode(workspace, booth) {
  return ownMode(booth) || (workspace ? workspace.stampMode : undefined);
}

// Input for booth.save: '' / 'INHERIT' / null clears the override, SELF / STAFF sets it, anything else is invalid (null).
function parseAuthModeInput(value) {
  if (value === null || value === undefined) return '';
  const text = String(value).trim().toUpperCase();
  if (text === '' || text === 'INHERIT' || text === 'DEFAULT') return '';
  return MODES.has(text) ? text : null;
}

// Distinct participants with at least one uncorrected visit, overall and per booth.
// Only booths that exist in this workspace are counted, so a stale or foreign booth id adds nothing.
function boothVisitorStats(workspace) {
  const booths = Array.isArray(workspace && workspace.booths) ? workspace.booths : [];
  const known = new Set(booths.filter((booth) => booth && booth.id != null).map((booth) => String(booth.id)));
  const visits = Array.isArray(workspace && workspace.visits) ? workspace.visits : [];
  const all = new Set();
  const per = new Map();
  for (const visit of visits) {
    if (!visit || typeof visit !== 'object' || visit.corrected === true) continue;
    const boothId = String(visit.boothId);
    if (!known.has(boothId) || visit.participantId == null) continue;
    const person = String(visit.participantId);
    all.add(person);
    if (!per.has(boothId)) per.set(boothId, new Set());
    per.get(boothId).add(person);
  }
  return {
    total: all.size,
    byBooth: Object.fromEntries([...per].map(([id, set]) => [id, set.size])),
  };
}

module.exports = { boothAuthMode, parseAuthModeInput, boothVisitorStats, ownMode };

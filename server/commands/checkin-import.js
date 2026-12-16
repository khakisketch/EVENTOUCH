'use strict';

// Bulk registration of check-in records from a file (TXT / CSV / XLSX parsed
// by the console into `[{ line, qr, at }]`). Two commands share one evaluator:
//
//   check.import-preview  read-only; nothing is written and no receipt exists.
//   check.import-apply    runs under the event lock, evaluates EVERY row again
//                         and writes only the rows that are still `OK`.
//
// Invariants this module protects (see operations.js for the command frame):
//   * `workspace.checks` stays newest-first: new rows are merged in by time.
//   * A participant's valid history must alternate IN, OUT, IN, OUT ... A row
//     that would break that (IN after IN, OUT before any IN, a re-entry in an
//     event that forbids it, a tie with another record) is a CONFLICT and is
//     never written.
//   * `inside` / `everIn` are recomputed from the resulting history, never
//     overwritten by an old row, so an old IN cannot reopen a person who left.
//   * Row ids are deterministic, so re-uploading a file or two concurrent
//     applies cannot add the same record twice.

const crypto = require('node:crypto');
const { attendanceNeedsReview, indexLatestChecks } = require('../../apps/web/lib/attendance-state.cjs');
const { isCalendarDate } = require('../validation');
const { failure, list, object, clean, ticketCode, findTicket } = require('./shared.ts');

const MAX_ROWS = 5000;
const MAX_QR = 2048;
const MAX_AT = 64;

const REASONS = {
  BAD_QR: '이 행사에서 찾을 수 없는 QR 코드입니다.',
  OTHER_EVENT: '다른 행사의 QR 코드입니다.',
  NOT_ELIGIBLE: '입장 가능한 참가자가 아닙니다(취소·미승인·결제 미완료).',
  BAD_TIME: '시각을 읽을 수 없습니다. YYYY/MM/DD HH:MM:SS 형식으로 입력하세요.',
  FUTURE_TIME: '현재보다 뒤의 시각입니다.',
  DUPLICATE_IN_FILE: '파일 안에서 같은 기록이 앞에 이미 있습니다.',
  ALREADY_RECORDED: '이미 같은 기록이 등록되어 있습니다.',
};

function deskIsDeleted(desk) {
  return Boolean(desk && desk.deletedAt);
}

// A local time without an offset is the venue's clock: Korea, +09:00. An
// explicit Z / offset in the file is honoured. Returns epoch ms or null.
function parseImportTime(raw) {
  const text = typeof raw === 'string' ? raw.trim() : '';
  const match = /^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})(?:\s+|T)(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d{1,3})?\s*(Z|[+-]\d{2}:?\d{2})?$/i.exec(text);
  if (!match) return null;
  const [, y, mo, d, h, mi, s = '00', zone] = match;
  const pad = (value) => String(value).padStart(2, '0');
  if (!isCalendarDate(`${y}-${pad(mo)}-${pad(d)}`) || Number(h) > 23 || Number(mi) > 59 || Number(s) > 59) return null;
  let offset = '+09:00';
  if (zone) {
    offset = zone.toUpperCase() === 'Z' ? 'Z' : `${zone.slice(0, 3)}:${zone.slice(-2)}`;
    if (offset !== 'Z') {
      const hours = Number(offset.slice(1, 3)), minutes = Number(offset.slice(4));
      if (hours > 14 || minutes > 59) return null;
    }
  }
  const ms = Date.parse(`${y}-${pad(mo)}-${pad(d)}T${pad(h)}:${mi}:${pad(s)}${offset}`);
  return Number.isFinite(ms) ? ms : null;
}

function normalizeImportInput(input) {
  const deskId = clean(input.deskId, 120);
  const action = clean(input.action, 8).toUpperCase();
  if (!deskId) throw failure(400, '등록할 데스크를 선택하세요.', 'deskId');
  if (!['IN', 'OUT'].includes(action)) throw failure(400, '입장 또는 퇴장을 선택하세요.', 'action');
  if (!Array.isArray(input.rows) || !input.rows.length) throw failure(400, '등록할 기록이 없습니다.', 'rows');
  if (input.rows.length > MAX_ROWS) {
    throw failure(400, `한 번에 ${MAX_ROWS.toLocaleString('ko-KR')}건까지 등록할 수 있습니다. 파일을 나눠 올리세요.`, 'rows', 'IMPORT_TOO_MANY_ROWS');
  }
  const rows = input.rows.map((item, index) => {
    const row = object(item);
    const line = Number.isSafeInteger(row.line) && row.line > 0 ? row.line : index + 1;
    return {
      line,
      qr: typeof row.qr === 'string' ? row.qr.trim().slice(0, MAX_QR) : '',
      at: typeof row.at === 'string' ? row.at.trim().slice(0, MAX_AT) : '',
    };
  });
  return { deskId, action, rows };
}

// Content hash binding preview to apply (and apply to its receipt).
function batchHash(eventId, norm) {
  return crypto.createHash('sha256')
    .update(JSON.stringify([String(eventId), norm.deskId, norm.action, norm.rows.map((row) => [row.line, row.qr, row.at])]))
    .digest('hex');
}

function recordId(eventId, participantId, action, atIso, deskId) {
  const digest = crypto.createHash('sha256')
    .update(JSON.stringify([String(eventId), String(participantId), action, atIso, String(deskId)]))
    .digest('hex');
  return `imp-${digest.slice(0, 40)}`;
}

function requireImportDesk(workspace, deskId) {
  const desk = list(workspace.desks).find((item) => item && String(item.id) === deskId);
  if (!desk) throw failure(404, '데스크를 찾을 수 없습니다.', 'deskId');
  if (deskIsDeleted(desk)) throw failure(409, '삭제된 데스크에는 기록을 등록할 수 없습니다.', 'deskId', 'DESK_DELETED');
  return desk;
}

function requireImportStage(event) {
  const stage = String(event.stage || '').toUpperCase();
  if (stage !== 'LIVE' && stage !== 'ENDED') {
    throw failure(409, '행사 진행 중이거나 종료된 행사에서만 출입 기록을 등록할 수 있습니다.', undefined, 'IMPORT_STAGE');
  }
}

function eligible(person) {
  return person.revoked !== true && person.cancelled !== true &&
    String(person.status || '').toUpperCase() === 'APPROVED' &&
    ['FREE', 'PAID'].includes(String(person.paymentStatus || '').toUpperCase());
}

// IN, OUT, IN, OUT ... starting with IN. `timeline` is ascending.
function alternates(timeline) {
  return timeline.every((entry, index) => entry.action === (index % 2 === 0 ? 'IN' : 'OUT'));
}

function ascending(entries) {
  return entries.map((entry, order) => ({ ...entry, order }))
    .sort((a, b) => a.ms - b.ms || a.order - b.order);
}

function derivedState(timeline) {
  const last = timeline[timeline.length - 1];
  return { inside: Boolean(last) && last.action === 'IN', everIn: timeline.some((entry) => entry.action === 'IN') };
}

function validCandidateSet(timeline, existingIns, allowReentry) {
  if (!alternates(timeline)) return 'ORDER';
  if (allowReentry === false && timeline.filter((entry) => entry.action === 'IN').length > Math.max(1, existingIns)) return 'REENTRY';
  return null;
}

const CONFLICT_REASONS = {
  ORDER: '기존 출입 기록과 순서가 맞지 않습니다(입장 뒤 입장, 입장 전 퇴장 등). 검토가 필요합니다.',
  REENTRY: '재입장을 허용하지 않는 행사입니다. 검토가 필요합니다.',
  TIE: '같은 시각의 다른 출입 기록이 있습니다. 검토가 필요합니다.',
  REVIEW: '이 참가자의 기존 출입 기록과 상태가 맞지 않아 먼저 확인해야 합니다.',
};

// Classifies every row. Pure: it reads the workspace and never changes it.
function evaluateRows(workspace, event, norm, now) {
  const checks = list(workspace.checks);
  const existingIds = new Set();
  const byParticipant = new Map();
  for (const check of checks) {
    if (!check || typeof check !== 'object') continue;
    existingIds.add(String(check.id));
    const pid = String(check.participantId || '');
    if (!byParticipant.has(pid)) byParticipant.set(pid, []);
    byParticipant.get(pid).push(check);
  }
  const results = norm.rows.map((row) => ({ line: row.line, status: 'OK', reason: '', person: null, atMs: 0, atIso: '', id: '' }));
  const seen = new Set();
  const lookups = new Map();
  const pending = new Map();
  norm.rows.forEach((row, index) => {
    const result = results[index];
    const mark = (status, reason) => { result.status = status; result.reason = reason || REASONS[status] || ''; };
    const code = ticketCode(row.qr);
    if (!code) return mark('BAD_QR');
    if (!lookups.has(code)) lookups.set(code, findTicket(workspace, code));
    const person = lookups.get(code);
    if (!person) {
      const other = /^ET:([^:]+):/.exec(code);
      return mark(other && other[1] !== String(event.id) ? 'OTHER_EVENT' : 'BAD_QR');
    }
    result.person = person;
    result.name = String(person.name || '');
    const atMs = parseImportTime(row.at);
    if (atMs === null) return mark('BAD_TIME');
    if (atMs > now) return mark('FUTURE_TIME');
    result.atMs = atMs;
    result.atIso = new Date(atMs).toISOString();
    if (!eligible(person)) return mark('NOT_ELIGIBLE');
    result.id = recordId(event.id, person.id, norm.action, result.atIso, norm.deskId);
    if (existingIds.has(result.id)) return mark('ALREADY_RECORDED');
    if (seen.has(result.id)) return mark('DUPLICATE_IN_FILE');
    seen.add(result.id);
    const key = String(person.id);
    if (!pending.has(key)) pending.set(key, []);
    pending.get(key).push(index);
  });

  const latest = indexLatestChecks(checks);
  const allowReentry = workspace.allowReentry;
  for (const [pid, indexes] of pending) {
    const person = results[indexes[0]].person;
    const history = byParticipant.get(pid) || [];
    const conflict = (index, reason) => { results[index].status = 'CONFLICT'; results[index].reason = CONFLICT_REASONS[reason]; };
    const live = history.filter((check) => check.corrected !== true);
    const liveEntries = live.map((check) => ({ ms: Date.parse(check.at), action: check.action }));
    const existingTimeline = ascending(liveEntries);
    const derived = derivedState(existingTimeline);
    if (liveEntries.some((entry) => !Number.isFinite(entry.ms) || !['IN', 'OUT'].includes(entry.action)) ||
        !alternates(existingTimeline) || attendanceNeedsReview(person, latest) ||
        (person.inside === true) !== derived.inside || (person.everIn === true) !== derived.everIn) {
      for (const index of indexes) conflict(index, 'REVIEW');
      continue;
    }
    const takenMs = new Set(history.map((check) => Date.parse(check.at)).filter(Number.isFinite));
    const candidates = [];
    for (const index of indexes.slice().sort((a, b) => results[a].atMs - results[b].atMs || a - b)) {
      if (takenMs.has(results[index].atMs)) { conflict(index, 'TIE'); continue; }
      takenMs.add(results[index].atMs);
      candidates.push(index);
    }
    const existingIns = existingTimeline.filter((entry) => entry.action === 'IN').length;
    const entryFor = (index) => ({ ms: results[index].atMs, action: norm.action, index });
    // Whole set first: a past IN with its OUT is valid together even though
    // the IN alone would sit before another IN.
    if (!validCandidateSet(ascending([...liveEntries, ...candidates.map(entryFor)]), existingIns, allowReentry)) continue;
    const accepted = [];
    for (const index of candidates) {
      const reason = validCandidateSet(ascending([...liveEntries, ...accepted.map(entryFor), entryFor(index)]), existingIns, allowReentry);
      if (reason) conflict(index, reason); else accepted.push(index);
    }
  }
  return results;
}

function summarize(results) {
  const counts = {};
  for (const result of results) counts[result.status] = (counts[result.status] || 0) + 1;
  return { total: results.length, ok: counts.OK || 0, counts };
}

function publicRow(result) {
  return {
    line: result.line, status: result.status, ...(result.reason ? { reason: result.reason } : {}),
    ...(result.name ? { name: result.name } : {}),
    ...(result.atIso ? { at: result.atIso } : {}),
  };
}

function preview(workspace, event, input, now) {
  requireImportStage(event);
  const norm = normalizeImportInput(input);
  const desk = requireImportDesk(workspace, norm.deskId);
  const results = evaluateRows(workspace, event, norm, now);
  return {
    body: {
      batchHash: batchHash(event.id, norm), deskId: norm.deskId, deskName: String(desk.name || ''), action: norm.action,
      summary: summarize(results), rows: results.map(publicRow),
    },
  };
}

function applyProof(eventId, input) {
  return batchHash(eventId, normalizeImportInput(input));
}

// Merge new rows (newest-first) into the newest-first checks array by time.
function mergeNewestFirst(checks, added) {
  const incoming = added.slice().sort((a, b) => b.ms - a.ms);
  const merged = [];
  let next = 0;
  let lastMs = Infinity;
  for (const check of checks) {
    const parsed = check && typeof check === 'object' ? Date.parse(check.at) : NaN;
    const ms = Number.isFinite(parsed) ? parsed : lastMs;
    while (next < incoming.length && incoming[next].ms > ms) merged.push(incoming[next++].row);
    merged.push(check);
    lastMs = ms;
  }
  while (next < incoming.length) merged.push(incoming[next++].row);
  return merged;
}

// Returns { body, rows, audit }: `rows` are the new check rows for projection.
function apply(workspace, event, actor, input, now, commandId) {
  requireImportStage(event);
  const norm = normalizeImportInput(input);
  const hash = batchHash(event.id, norm);
  if (input.batchHash !== hash) {
    throw failure(400, '미리본 내용과 다릅니다. 파일을 다시 미리보기 하세요.', 'batchHash', 'IMPORT_BATCH_CHANGED');
  }
  const desk = requireImportDesk(workspace, norm.deskId);
  const results = evaluateRows(workspace, event, norm, now);
  const okResults = results.filter((result) => result.status === 'OK');
  const added = [];
  const touched = new Map();
  for (const result of okResults) {
    const key = String(result.person.id);
    if (!touched.has(key)) touched.set(key, { person: result.person, results: [] });
    touched.get(key).results.push(result);
  }
  const checks = list(workspace.checks);
  for (const { person, results: mine } of touched.values()) {
    const history = checks.filter((check) => check && String(check.participantId) === String(person.id) && check.corrected !== true)
      .map((check) => ({ ms: Date.parse(check.at), action: check.action }));
    const timeline = ascending([...history, ...mine.map((result) => ({ ms: result.atMs, action: norm.action, id: result.id }))]);
    let inside = false, everIn = false;
    for (const entry of timeline) {
      if (entry.id) {
        const result = mine.find((item) => item.id === entry.id);
        added.push({ ms: entry.ms, row: {
          id: result.id, participantId: String(person.id), name: String(person.name || ''), action: norm.action,
          deskId: norm.deskId, deskName: String(desk.name || ''), actor: String(actor.id), at: result.atIso,
          before: { inside, everIn }, corrected: false, source: 'IMPORT', importBatchId: commandId,
        } });
      }
      inside = entry.action === 'IN';
      everIn = everIn || entry.action === 'IN';
    }
    person.inside = inside;
    person.everIn = everIn;
  }
  if (added.length) workspace.checks = mergeNewestFirst(checks, added);
  const summary = summarize(results);
  return {
    rows: added.map((item) => item.row),
    proof: hash,
    auditDetail: `출입 기록 일괄 등록(${norm.action}, ${String(desk.name || '')}): 반영 ${added.length}건, 검토 ${results.length - added.length}건`,
    body: {
      importBatchId: commandId, deskId: norm.deskId, deskName: String(desk.name || ''), action: norm.action,
      applied: added.length, summary, rows: results.filter((result) => result.status !== 'OK').map(publicRow),
    },
  };
}

module.exports = { MAX_ROWS, apply, applyProof, batchHash, deskIsDeleted, evaluateRows, normalizeImportInput, parseImportTime, preview };

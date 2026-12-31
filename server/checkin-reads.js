'use strict';

// W02-C: check-in aggregates, rejected-scan attempts and the per-action history.
// Reads only; the one write (recordAttempt) runs in its own transaction after a
// rejected scan rolled back, so it can never change a success count.

const { failure, list, clean, findTicket, ticketCode } = require('./commands/shared.ts');
const { normalizeWorkspace } = require('./state');
const { WITHOUT_LOG } = require('./workspace-columns');
const { checkinStats, parseBoundary } = require('../apps/web/lib/checkin-stats.cjs');

const ATTEMPT_COMMANDS = new Set(['check.scan', 'arrival.handover']);
const RECENT_FAILURES = 50;
const HISTORY_LIMIT = 50000;

const CODE_BY_MESSAGE = [
  [/티켓을 찾을 수 없습니다/, 'TICKET_NOT_FOUND'],
  [/참가자를 찾을 수 없습니다/, 'PARTICIPANT_NOT_FOUND'],
  [/티켓 코드를 입력/, 'TICKET_REQUIRED'],
  [/출입구를 고르세요/, 'DESK_REQUIRED'],
  [/배정된 출입구에서만/, 'DESK_NOT_ASSIGNED'],
  [/입장 가능한 티켓이 아닙니다/, 'NOT_ADMITTABLE'],
  [/만료/, 'TICKET_EXPIRED'],
  [/결제/, 'PAYMENT_INCOMPLETE'],
  [/현재 입장 상태가 아닙니다/, 'NOT_INSIDE'],
  [/출입구가 입장인지 퇴장인지 확인/, 'DESK_CONFIG'],
  [/진행 중에/, 'EVENT_NOT_LIVE'],
];

function attemptResultCode(error) {
  if (error && error.code) return String(error.code).slice(0, 80);
  const message = String((error && error.message) || '');
  for (const [pattern, code] of CODE_BY_MESSAGE) if (pattern.test(message)) return code;
  return `HTTP_${Number(error && error.status) || 0}`;
}

// A business rejection of a desk action (not a 5xx or a login problem).
function recordableFailure(error) {
  const status = Number(error && error.status);
  return Number.isInteger(status) && [400, 403, 404, 409].includes(status);
}

// Resolves who a rejected scan was about without keeping any ticket text.
function attemptSubject(command, workspace, input, commandId) {
  const deskId = clean(input.deskId || input.targetId, 120);
  const desk = list(workspace.desks).find((item) => item && String(item.id) === deskId);
  let participantId = null;
  if (command === 'arrival.handover') {
    const arrival = list(workspace.arrivals).find((item) => item && String(item.id) === clean(input.arrivalId, 160));
    if (arrival) participantId = String(arrival.participantId);
  } else {
    const code = ticketCode(input.ticket);
    const person = code
      ? findTicket(workspace, code)
      : list(workspace.participants).find((item) => item && String(item.id) === clean(input.participantId, 120));
    if (person) participantId = String(person.id);
  }
  const action = command === 'arrival.handover' ? 'IN' : (desk ? String(desk.action || '').toUpperCase() : '');
  return {
    deskId: desk ? String(desk.id) : deskId.slice(0, 120),
    deskName: desk ? String(desk.name || '') : '',
    action: ['IN', 'OUT'].includes(action) ? action : null,
    participantId,
    commandId,
  };
}

async function recordAttempt(database, { eventId, subject, actorId, error }) {
  if (!database || !subject) return;
  try {
    await database.transaction(async (client) => {
      await client.query(
        `INSERT INTO checkin_attempts (id, event_id, desk_id, desk_name, actor_id, action, result_code, participant_id, at)
         SELECT $1, $2, $3, $4, $5, $6, $7, $8, now()
          WHERE NOT EXISTS (SELECT 1 FROM command_receipts WHERE command_id = $1)
         ON CONFLICT (id) DO NOTHING`,
        [String(subject.commandId), String(eventId), subject.deskId, subject.deskName, actorId ? String(actorId) : null,
          subject.action, attemptResultCode(error), subject.participantId]
      );
    });
  } catch {
    // Losing a failure record must never replace the scan's own answer.
  }
}

async function loadEvent(client, account, eventId) {
  const found = await client.query(
    `SELECT e.id, e.payload, ${WITHOUT_LOG} AS workspace_payload
       FROM events e JOIN event_workspaces w ON w.event_id = e.id WHERE e.id = $1`,
    [String(eventId)]
  );
  const row = found.rows[0];
  if (!row) throw failure(404, '요청한 행사를 찾을 수 없습니다.');
  const { resolveEventAuthority } = require('./tenancy');
  let scope;
  try {
    scope = await resolveEventAuthority(client, account, row.id, { requireHeaders: false });
  } catch (error) {
    if (!error.status) throw error; // 거절에는 늘 번호가 있다. 데이터베이스가 낸 오류를 권한 탓으로 돌리지 않는다.
    throw failure(error.status, error.message || '권한을 확인하세요', undefined, error.code);
  }
  // Operators only, re-checked here and not just at the route: AGENCY, or a MANAGER with this event's membership.
  if (scope.role === 'MANAGER') {
    const member = await client.query('SELECT 1 FROM memberships WHERE account_id = $1 AND event_id = $2 LIMIT 1', [String(account.id), row.id]);
    if (!member.rowCount) throw failure(403, '권한을 확인하세요');
  } else if (scope.role !== 'AGENCY') {
    throw failure(403, '권한을 확인하세요');
  }
  return { row, workspace: normalizeWorkspace(row.workspace_payload) };
}

function filters(query) {
  const from = parseBoundary(query.from, false);
  const to = parseBoundary(query.to, true);
  if (Number.isNaN(from)) throw failure(400, '시작 시각을 확인하세요.', 'from');
  if (Number.isNaN(to)) throw failure(400, '종료 시각을 확인하세요.', 'to');
  if (from !== null && to !== null && from > to) throw failure(400, '시작이 종료보다 늦습니다.', 'from');
  const action = clean(query.action, 8).toUpperCase();
  if (action && !['IN', 'OUT'].includes(action)) throw failure(400, '입장·퇴장 구분을 확인하세요.', 'action');
  const result = clean(query.result, 16).toUpperCase();
  if (result && !['SUCCESS', 'FAILED'].includes(result)) throw failure(400, '처리 결과 구분을 확인하세요.', 'result');
  return { from, to, deskId: clean(query.deskId, 120), action, result };
}

function inRange(time, f) {
  if (f.from !== null && !(time >= f.from)) return false;
  if (f.to !== null && !(time <= f.to)) return false;
  return true;
}

function createCheckinReads(database) {
  // Filters run in SQL: a busy event polls this every few seconds.
  function attemptWhere(eventId, f) {
    const params = [String(eventId)];
    let where = 'event_id = $1';
    if (f.from !== null) { params.push(new Date(f.from)); where += ` AND at >= $${params.length}`; }
    if (f.to !== null) { params.push(new Date(f.to)); where += ` AND at <= $${params.length}`; }
    if (f.deskId) { params.push(f.deskId); where += ` AND desk_id = $${params.length}`; }
    if (f.action) { params.push(f.action); where += ` AND action = $${params.length}`; }
    return { where, params };
  }

  async function attemptRows(client, eventId, f, limit) {
    const { where, params } = attemptWhere(eventId, f);
    params.push(limit);
    const result = await client.query(
      `SELECT id, desk_id, desk_name, actor_id, action, result_code, participant_id, at
         FROM checkin_attempts WHERE ${where} ORDER BY at DESC, id DESC LIMIT $${params.length}`,
      params
    );
    return result.rows;
  }

  async function readStats({ eventId, account, query = {} }) {
    if (!account || !account.id) throw failure(401, '로그인이 필요합니다');
    const f = filters(query);
    return database.transaction(async (client) => {
      const { workspace } = await loadEvent(client, account, eventId);
      const recent = await attemptRows(client, eventId, f, RECENT_FAILURES);
      const { where, params } = attemptWhere(eventId, f);
      const grouped = await client.query(
        `SELECT result_code, count(*)::int AS count FROM checkin_attempts WHERE ${where} GROUP BY result_code`, params
      );
      const names = await client.query(
        `SELECT DISTINCT ON (desk_id) desk_id, desk_name FROM checkin_attempts
          WHERE event_id = $1 AND desk_name <> '' ORDER BY desk_id, at DESC`, [String(eventId)]
      );
      const attemptDeskNames = new Map(names.rows.map((row) => [row.desk_id, row.desk_name]));
      const stats = checkinStats(workspace, { from: query.from, to: query.to, deskId: f.deskId, attemptDeskNames });
      const byCode = grouped.rows.map((row) => ({ code: row.result_code, count: row.count }));
      return {
        ...stats,
        filters: { from: query.from || null, to: query.to || null, deskId: f.deskId || null },
        failures: {
          total: byCode.reduce((sum, item) => sum + item.count, 0),
          byCode: byCode.sort((a, b) => b.count - a.count || a.code.localeCompare(b.code)),
          recent: recent.map((row) => ({
            id: row.id, at: new Date(row.at).toISOString(), deskId: row.desk_id, deskName: row.desk_name,
            action: row.action, code: row.result_code,
          })),
        },
      };
    });
  }

  async function readHistory({ eventId, account, query = {} }) {
    if (!account || !account.id) throw failure(401, '로그인이 필요합니다');
    const f = filters(query);
    return database.transaction(async (client) => {
      const { workspace } = await loadEvent(client, account, eventId);
      const attempts = f.result === 'SUCCESS' ? [] : await attemptRows(client, eventId, f, HISTORY_LIMIT + 1);
      const people = new Map(list(workspace.participants).filter(Boolean).map((person) => [String(person.id), person]));
      const deskNames = new Map(list(workspace.desks).filter(Boolean).map((desk) => [String(desk.id), String(desk.name || '')]));
      for (const row of attempts) if (row.desk_name && !deskNames.has(row.desk_id)) deskNames.set(row.desk_id, row.desk_name);
      const checks = list(workspace.checks).filter(Boolean);
      for (const check of checks) if (check.deskName && !deskNames.has(String(check.deskId))) deskNames.set(String(check.deskId), String(check.deskName));
      const deskLabel = (id) => deskNames.get(id) || (id ? '지운 출입구' : '출입구 없음(관리자 확인)');

      const fields = [];
      const seen = new Set(['name', 'company', 'phone', 'email', 'group']);
      for (const field of list(workspace.publishedFields)) {
        if (field && typeof field.id === 'string' && field.id && !seen.has(field.id) && typeof field.label === 'string' && field.label.trim()) {
          seen.add(field.id);
          fields.push({ id: field.id, label: field.label.trim() });
        }
      }
      const ids = new Set();
      for (const check of checks) if (check.actor) ids.add(String(check.actor));
      for (const row of attempts) if (row.actor_id) ids.add(row.actor_id);
      const actorNames = new Map();
      if (ids.size) {
        const accounts = await client.query('SELECT id, name FROM accounts WHERE id = ANY($1::text[])', [[...ids]]);
        for (const item of accounts.rows) actorNames.set(String(item.id), String(item.name || ''));
      }
      const subject = (participantId) => {
        const person = participantId ? people.get(String(participantId)) : null;
        const answers = {};
        if (person && person.answers && typeof person.answers === 'object') {
          for (const field of fields) {
            const value = person.answers[field.id];
            if (typeof value === 'string' || typeof value === 'boolean') answers[field.id] = value;
          }
        }
        return {
          participantId: participantId ? String(participantId) : null,
          name: person ? String(person.name || '') : '', phone: person ? String(person.phone || '') : '',
          company: person ? String(person.company || '') : '', group: person ? String(person.group || '') : '',
          registrationType: person ? String(person.registrationType || '') : '', answers,
        };
      };

      const rows = [];
      if (f.result !== 'FAILED') {
        for (const check of checks) {
          const action = String(check.action || '');
          if (action !== 'IN' && action !== 'OUT') continue;
          const time = Date.parse(String(check.at || ''));
          if (!inRange(time, f)) continue;
          const deskId = String(check.deskId || '');
          if (f.deskId && deskId !== f.deskId) continue;
          if (f.action && action !== f.action) continue;
          rows.push({
            id: String(check.id), at: Number.isFinite(time) ? new Date(time).toISOString() : '', action, result: 'SUCCESS', resultCode: '',
            deskId, deskName: deskLabel(deskId), actorName: actorNames.get(String(check.actor || '')) || '',
            source: String(check.source || 'SCAN'), corrected: check.corrected === true, ...subject(check.participantId),
          });
        }
      }
      for (const row of attempts) {
        rows.push({
          id: row.id, at: new Date(row.at).toISOString(), action: row.action || '', result: 'FAILED', resultCode: row.result_code,
          deskId: row.desk_id, deskName: deskLabel(row.desk_id), actorName: actorNames.get(String(row.actor_id || '')) || '',
          source: 'SCAN', corrected: false, ...subject(row.participant_id),
        });
      }
      rows.sort((a, b) => b.at.localeCompare(a.at) || b.id.localeCompare(a.id));
      return { fields, rows: rows.slice(0, HISTORY_LIMIT), truncated: rows.length > HISTORY_LIMIT };
    });
  }

  return { readStats, readHistory };
}

module.exports = { createCheckinReads, recordAttempt, recordableFailure, attemptSubject, attemptResultCode, ATTEMPT_COMMANDS };

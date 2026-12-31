'use strict';

const { normalizeEvent, normalizeWorkspace, workspaceChangesForSave, operatorDeskProjection, operatorBoothTime } = require('../state');
const { switchOnFeatures } = require('../feature-on-demand');
const { managerWriteAllowed } = require('../event-permissions');
const { attendanceNeedsReview, indexLatestChecks } = require('../../apps/web/lib/attendance-state.cjs');
const { reconciliationIndex, ownValue } = require('../attendance-reconciliation');
const { createCheckinReads, recordAttempt, recordableFailure, attemptSubject, ATTEMPT_COMMANDS } = require('../checkin-reads');
const { attendanceSourceAvailability } = require('../attendance-source-availability');
const { guestGate, operatorGate } = require('../event-queue');
const { WITHOUT_LOG } = require('../workspace-columns');
const {
  failure,
  object,
  list,
  clean,
  commandIdentifier,
  nextId,
  ticketHash,
  findTicket,
  ticketCode,
  resolveStoredFile,
} = require('./shared.ts');
const checkinImport = require('./checkin-import');
const { boothAuthMode, parseAuthModeInput, ownMode } = require('../booth-modes');
const {
  arrivalPersonByTicket, arrivalReview, claimPrint, closeArrivals, deskArrivalView, isOpenArrival, openArrivalFor, recordArrival,
  reportPrint, requireEntryDesk, requireOpenArrival,
} = require('../arrivals');

const COMMANDS = new Set([
  'desk.save',
  'desk.set-open',
  'desk.delete',
  'desk.duplicate',
  'staff.assign',
  'staff.unassign',
  'check.scan',
  'check.correct',
  'check.reviewed-exit',
  'check.reconcile',
  'check.import-preview',
  'check.import-apply',
  'booth.save',
  'booth.delete',
  'booth.mode',
  'booth.mode-reviewed',
  'booth.visit',
  'booth.visit-correct',
  'stamp.goal.save',
  'reward.lookup',
  'reward.collect',
  'arrival.record',
  'arrival.handover',
  'arrival.cancel',
  'arrival.claim-print',
  'arrival.print-result',
]);
const ARRIVAL_COMMANDS = new Set(['arrival.record', 'arrival.handover', 'arrival.cancel', 'arrival.claim-print', 'arrival.print-result']);
const STAFF_ASSIGNMENTS = new Map([
  ['arrival.read', 'DESK'],
  ['arrival.record', 'DESK'],
  ['arrival.handover', 'DESK'],
  ['arrival.cancel', 'DESK'],
  ['arrival.claim-print', 'DESK'],
  ['arrival.print-result', 'DESK'],
  ['check.scan', 'DESK'],
  ['check.correct', 'DESK'],
  ['booth.visit', 'BOOTH'],
  ['reward.lookup', 'DESK'],
  ['reward.collect', 'DESK'],
]);

function ensureNotArchived(event) {
  if (String(event.stage || '').toUpperCase() === 'ARCHIVED') {
    throw failure(409, '보관된 행사는 변경할 수 없습니다');
  }
}

function requireLive(event, message) {
  if (String(event.stage || '').toUpperCase() !== 'LIVE') throw failure(409, message);
}

function commandReceiptMatches(receipt, { eventId, actorId, command, ticketToken, participantId }) {  const result = object(receipt && receipt.result);
  const receiptActorId = receipt && receipt.actor_id != null ? String(receipt.actor_id) : null;
  const expectedActorId = actorId == null ? null : String(actorId);
  return receipt && String(receipt.event_id) === String(eventId) &&
    receiptActorId === expectedActorId && result.command === command &&
    (result.ticketHash || null) === ticketHash(ticketToken) &&
    (result.participantId || null) === (participantId || null);
}

function manualIdentityKey(person) {
  return `${String(person?.name || '').trim().toLowerCase()}\u0000${String(person?.company || '').trim().toLowerCase()}`;
}

function manualIdentityHash(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      typeof value.name !== 'string' || typeof value.company !== 'string' ||
      !value.name.trim() || !value.company.trim() || value.name.length > 60 || value.company.length > 200) return null;
  return ticketHash(manualIdentityKey(value));
}

function scanRequestMatches(stored, workspace, { id, input, assignmentId, ticket }) {
  const response = object(stored.response);
  if (typeof response.id !== 'string' || (Object.hasOwn(input, 'expectedAction') && input.expectedAction !== response.action)) return false;
  const deskId = clean(input.deskId || input.targetId, 120);
  if (stored.scanRequest) {
    const request = stored.scanRequest;
    return request.deskId === deskId && request.assignmentId === assignmentId && request.ticketHash === ticketHash(ticket) &&
      (!request.manualIdentityHash || request.manualIdentityHash === manualIdentityHash(input.expectedIdentity));
  }
  // Older receipts predate the request proof. Their committed check still
  // identifies the desk and participant, including after a grant change.
  const check = list(workspace.checks).find(item => item && String(item.id) === id);
  if (!check || String(check.deskId) !== deskId || String(check.participantId) !== response.id) return false;
  if (!ticket) return true; // The caller already matched the manual participant ID.
  return stored.rewardVerification?.ticketHash === ticketHash(ticket) ||
    String(findTicket(workspace, ticket)?.id || '') === response.id;
}

// A receipt is only a retry of the same certification: a changed booth,
// ticket or assignment must never reuse another person's successful result.
// No ticket bearer is saved in the receipt. Legacy rows can be checked only
// when their persisted visit proves the same booth/person and no original
// assignment id needs to be inferred; otherwise fail closed.
function boothRequestMatches(stored, workspace, { id, eventId, actorId, input, assignmentId, ticketToken, guest }) {
  const prefix = `ET:BOOTH:${eventId}:`;
  const code = guest ? clean(input.code, 512) : '';
  if (guest && !code.startsWith(prefix)) return false;
  const boothId = guest ? code.slice(prefix.length) : clean(input.boothId || input.targetId, 120);
  const token = guest ? ticketToken : ticketCode(input.ticket);
  if (!boothId || !token) return false;
  if (Object.hasOwn(stored, 'boothRequest')) {
    const proof = object(stored.boothRequest);
    return proof.boothId === boothId && proof.assignmentId === assignmentId &&
      proof.ticketHash === ticketHash(token) && proof.mode === (guest ? 'SELF' : 'STAFF');
  }
  if (assignmentId !== null) return false;
  const matches = list(workspace.visits).filter((visit) => visit && String(visit.id) === id);
  if (matches.length !== 1) return false;
  const visit = matches[0];
  const people = list(workspace.participants).filter((person) => person && person.ticket === token);
  if (people.length !== 1 || String(people[0].id) !== String(visit.participantId)) return false;
  return String(visit.boothId) === boothId && visit.mode === (guest ? 'SELF' : 'STAFF') &&
    String(visit.actor || '') === String(guest ? visit.participantId : actorId || '');
}

// Bind a reward receipt to the actual lookup or handoff, not merely the
// actor and command. Ticket bearers never leave the request: only a digest
// is recorded. A status-only receipt cannot prove a different target.
function rewardRequest(command, input, assignmentId) {
  if (command === 'reward.collect') return {
    assignmentId, kind: 'collect', id: clean(input.id, 120), verificationId: clean(input.verificationId, 128),
    expectedParticipantId: clean(input.expectedParticipantId, 120),
  };
  const ticket = ticketCode(input.ticket);
  return ticket
    ? { assignmentId, kind: 'ticket', ticketHash: ticketHash(ticket) }
    : { assignmentId, kind: 'participant', id: clean(input.participantId, 120), verificationId: clean(input.verificationId, 128) };
}

function rewardRequestMatches(stored, workspace, { command, input, assignmentId, actorId }) {
  const requested = rewardRequest(command, input, assignmentId);
  if (Object.hasOwn(stored, 'rewardRequest')) {
    const proof = object(stored.rewardRequest);
    return Object.keys(requested).every((key) => proof[key] === requested[key]) &&
      Object.keys(proof).length === Object.keys(requested).length;
  }
  const response = object(stored.response);
  if (command === 'reward.lookup') {
    // An old proof identifies the result's person and ticket at the time,
    // but not whether the original lookup used a ticket or verification id.
    return false;
  }
  // A legacy staffed collection did not save its assignment or verification
  // id; the response alone is insufficient to prove the original handoff.
  if (assignmentId !== null || requested.verificationId) return false;
  const reward = object(response.reward), claim = object(reward.claim);
  return reward.id === requested.id && reward.status === 'RECEIVED' && String(claim.actor || '') === String(actorId || '') &&
    (!requested.expectedParticipantId || reward.participantId === requested.expectedParticipantId);
}

function latestUncorrectedCheck(checks, participantId) {
  return checks.find((check) => check && check.corrected !== true && String(check.participantId) === participantId);
}

// A reviewed exit is an operator's attestation about a real departure, not
// ticket validation, approval, or a reward handoff. The exact reviewed
// identity and entry are bound to the receipt without retaining them there.
function reviewedExitRequest(input) {
  const expected = object(input.expected);
  const expectedEntry = object(input.expectedEntry);
  const participantId = clean(input.participantId, 120), entryId = clean(input.entryId, 120);
  const fields = ['name', 'company', 'phone', 'status', 'paymentStatus', 'ticketExpiresAt'];
  if (!participantId || !entryId || typeof input.reason !== 'string' || !input.reason.trim() || input.reason.length > 300 ||
      input.confirmed !== true || fields.some((field) => typeof expected[field] !== 'string') ||
      ['at', 'name', 'deskId'].some((field) => typeof expectedEntry[field] !== 'string') ||
      typeof expected.revoked !== 'boolean' || !Number.isSafeInteger(expected.ticketRevision) || expected.ticketRevision < 0) {
    throw failure(400, '참가자와 입장 기록을 확인하고 퇴장 확인 및 사유를 입력하세요.');
  }
  const values = fields.map((field) => expected[field]);
  const reason = input.reason.trim();
  return { participantId, entryId, expected, expectedEntry, reason,
    proof: ticketHash(JSON.stringify([participantId, entryId, ...values, expected.revoked, expected.ticketRevision,
      expectedEntry.at, expectedEntry.name, expectedEntry.deskId, reason, true])) };
}

function reviewedExitIdentityKey(person) {
  const phone = String(person?.phone || '').replace(/\D/g, '');
  return JSON.stringify([String(person?.name || '').trim().toLowerCase(), String(person?.company || '').trim().toLowerCase(), phone.slice(0, 3), phone.slice(-4)]);
}

function reviewedExit(workspace, event, actor, input, now, commandId) {
  requireLive(event, '행사 진행 중에만 확인 퇴장을 기록할 수 있습니다.');
  const request = reviewedExitRequest(input);
  const matches = list(workspace.participants).filter((person) => person && String(person.id) === request.participantId);
  if (matches.length !== 1) throw failure(409, '참가자 정보를 확인할 수 없습니다. 최신 명단을 확인하세요.', undefined, 'REVIEWED_EXIT_CHANGED');
  const person = matches[0], expected = request.expected;
  const text = (value) => typeof value === 'string' ? value : '';
  const revision = Number.isSafeInteger(person.ticketRevision) && person.ticketRevision >= 0 ? person.ticketRevision : 0;
  const revoked = person.revoked === true;
  if (person.inside !== true || !text(person.name).trim() || !/^\d{9,15}$/.test(text(person.phone).replace(/\D/g, '')) ||
      (person.revoked !== undefined && typeof person.revoked !== 'boolean') ||
      (person.ticketRevision !== undefined && (!Number.isSafeInteger(person.ticketRevision) || person.ticketRevision < 0)) ||
      ['name', 'company', 'phone', 'status', 'paymentStatus', 'ticketExpiresAt'].some((field) => text(person[field]) !== expected[field]) ||
      revoked !== expected.revoked || revision !== expected.ticketRevision) {
    throw failure(409, '참가자 정보 또는 입장 상태가 바뀌었습니다. 최신 기록을 다시 확인하세요.', undefined, 'REVIEWED_EXIT_CHANGED');
  }
  if (list(workspace.participants).filter((item) => item && reviewedExitIdentityKey(item) === reviewedExitIdentityKey(person)).length !== 1) {
    throw failure(409, '표시된 이름·소속·연락처가 같은 참가자가 있습니다. 현장 기록으로 대상을 구분해 주세요.', undefined, 'REVIEWED_EXIT_AMBIGUOUS');
  }
  const entry = latestUncorrectedCheck(list(workspace.checks), request.participantId);
  if (!entry || String(entry.id) !== request.entryId || entry.action !== 'IN' ||
      (entry.corrected !== undefined && entry.corrected !== false) || typeof entry.at !== 'string' || !Number.isFinite(Date.parse(entry.at)) ||
      entry.at !== request.expectedEntry.at || text(entry.name) !== request.expectedEntry.name || text(entry.deskId) !== request.expectedEntry.deskId) {
    throw failure(409, '최근 입장 기록을 확인할 수 없거나 변경됐습니다. 현장 기록을 다시 확인하세요.', undefined, 'REVIEWED_EXIT_CHANGED');
  }
  const before = { inside: true, everIn: person.everIn === true };
  person.inside = false;
  // The verified IN record proves prior attendance even if an old workspace
  // lost the aggregate flag; preserve the re-entry policy after this exit.
  person.everIn = true;
  const row = { id: commandId, participantId: request.participantId, name: text(person.name), action: 'OUT', deskId: '',
    actor: String(actor.id), at: now, before, corrected: false, source: 'REVIEWED_EXIT', entryId: request.entryId, reason: request.reason };
  workspace.checks.unshift(row);
  return { row, proof: request.proof, body: { exitReview: { participantId: request.participantId, entryId: request.entryId, exitId: commandId, action: 'OUT' } } };
}

function reconciliationRequest(input) {
  const participantId = clean(input.participantId, 120), checkId = clean(input.checkId, 120);
  if (!participantId || !checkId || !['IN', 'OUT'].includes(input.action) ||
      typeof input.fingerprint !== 'string' || !/^[0-9a-f]{64}$/.test(input.fingerprint) ||
      input.confirmed !== true || typeof input.reason !== 'string' || !input.reason.trim() || input.reason.length > 300) {
    throw failure(400, '참가자와 출입 기록, 실제 현장 상태 및 확인 사유를 확인하세요.');
  }
  const reason = input.reason.trim();
  return { participantId, checkId, action: input.action, fingerprint: input.fingerprint, reason,
    proof: ticketHash(JSON.stringify([participantId, checkId, input.action, input.fingerprint, reason, true])) };
}

function reconcileAttendance(workspace, event, input, commandId) {
  requireLive(event, '행사 진행 중에만 출입 상태를 확인할 수 있습니다.');
  const request = reconciliationRequest(input);
  const matches = list(workspace.participants).filter(person => person && String(person.id) === request.participantId);
  const person = matches.length === 1 ? matches[0] : null;
  const candidate = person ? reconciliationIndex(workspace)(person) : null;
  if (!candidate || candidate.checkId !== request.checkId || candidate.action !== request.action || candidate.fingerprint !== request.fingerprint) {
    throw failure(409, '참가자 또는 출입 기록이 바뀌었거나 확인할 수 없습니다. 최신 기록을 다시 확인하세요.', undefined, 'ATTENDANCE_RECONCILIATION_CHANGED');
  }
  const before = { inside: ownValue(person, 'inside'), everIn: ownValue(person, 'everIn') };
  person.inside = request.action === 'IN';
  person.everIn = true;
  return { proof: request.proof, audit: { participantId: request.participantId, participantName: person.name, checkId: request.checkId, action: request.action,
    before, after: { inside: person.inside, everIn: person.everIn } },
    body: { reconciliation: { id: commandId, participantId: request.participantId, checkId: request.checkId,
      action: request.action, inside: person.inside, everIn: true } } };
}

function scanReplayStatus(workspace, checkId, participantId) {
  const checks = list(workspace.checks);
  const record = checks.find((check) => check && String(check.id) === checkId);
  if (!record || String(record.participantId) !== participantId) return 'UNAVAILABLE';
  if (record.corrected === true) return 'CORRECTED';
  const person = list(workspace.participants).find((item) => item && String(item.id) === participantId);
  if (!person || person.revoked === true || person.cancelled === true || String(person.status || '').toUpperCase() !== 'APPROVED') return 'PARTICIPANT_CHANGED';
  if (latestUncorrectedCheck(checks, participantId) !== record) return 'SUPERSEDED';
  // The receipt confirms the original scan, not the current aggregate.
  // Do not present an old successful scan as current when those disagree.
  if (attendanceNeedsReview(person) || person.everIn !== true ||
      (record.action === 'IN' ? person.inside !== true : record.action === 'OUT' ? person.inside !== false : true)) return 'UNAVAILABLE';
  return null;
}

async function lockEvent(client, eventId) {  const result = await client.query(
    `SELECT e.id, e.slug, e.client_id, e.org_id, e.payload, e.revision,
            w.payload AS workspace_payload, w.revision AS workspace_revision
     FROM events e JOIN event_workspaces w ON w.event_id = e.id
     WHERE e.id = $1
     FOR UPDATE OF e, w`,
    [String(eventId)]
  );
  return result.rows[0] || null;
}

async function currentAssignments(client, eventId) {
  const result = await client.query(
    `SELECT id, account_id, type, target_id
     FROM staff_assignments
     WHERE event_id = $1 AND active = true
     ORDER BY created_at, id`,
    [String(eventId)]
  );
  return result.rows.map((row) => ({
    id: String(row.id),
    accountId: String(row.account_id),
    type: String(row.type),
    targetId: String(row.target_id),
  }));
}

// Grant verdicts run AFTER the receipt lookup (AGENTS order), so a committed
// write retried after a permission change still replays. Scope (identity,
// org, event, assignment existence) is verified pre-receipt via
// resolveEventAuthority at the call site.
async function authorizeGrants(client, event, workspace, account, command, assignmentId, org) {
  const current = { role: org.role, active: true };
  if (!['AGENCY', 'MANAGER', 'STAFF'].includes(current.role)) {
    throw failure(401, '로그인이 필요합니다');
  }
  if (current.role === 'AGENCY') return { role: current.role, assignment: null, orgId: org.orgId };
  if (current.role === 'MANAGER') {
    const membership = await client.query(
      'SELECT write_permissions FROM memberships WHERE account_id = $1 AND event_id = $2 LIMIT 1 FOR SHARE',
      [String(account.id), event.id]
    );
    if (!membership.rowCount) throw failure(403, '권한을 확인하세요');
    // Field commands need their write scope (server/event-permissions.js);
    // an unmapped command is denied rather than passed through.
    if (!managerWriteAllowed(membership.rows[0].write_permissions, command)) {
      throw failure(403, '권한을 확인하세요');
    }
    return { role: current.role, assignment: null, orgId: org.orgId };
  }

  const expectedType = STAFF_ASSIGNMENTS.get(command);
  if (!expectedType || !assignmentId) throw failure(403, '권한을 확인하세요');
  const assignmentResult = await client.query(
    `SELECT id, type, target_id
     FROM staff_assignments
     WHERE id = $1 AND account_id = $2 AND event_id = $3 AND active = true
     LIMIT 1 FOR UPDATE`,
    [String(assignmentId), String(account.id), event.id]
  );
  const row = assignmentResult.rows[0];
  const target = String(row && row.target_id || '');
  const targetExists = expectedType === 'DESK'
    ? list(workspace.desks).some((desk) => desk && String(desk.id) === target && !desk.deletedAt)
    : list(workspace.booths).some((booth) => booth && String(booth.id) === target);
  if (!row || row.type !== expectedType || !targetExists) throw failure(403, '권한을 확인하세요');
  return {
    role: current.role,
    assignment: { id: String(row.id), type: String(row.type), targetId: target },
    orgId: org.orgId,
  };
}

function activeParticipant(workspace, token) {
  const person = findTicket(workspace, token);
  if (!person || person.revoked === true || person.cancelled === true || String(person.status || '').toUpperCase() === 'CANCELLED') {
    throw failure(404, '티켓 링크를 확인할 수 없습니다.');
  }
  if (String(person.status || '').toUpperCase() !== 'APPROVED') {
    throw failure(409, '입장 가능한 티켓이 아닙니다. 등록 상태를 확인하세요.');
  }
  const expiry = Date.parse(person.ticketExpiresAt);
  if (!Number.isFinite(expiry) || expiry <= Date.now()) {
    throw failure(404, '티켓 링크를 확인할 수 없습니다.');
  }
  if (!['FREE', 'PAID'].includes(String(person.paymentStatus || '').toUpperCase())) {
    throw failure(409, '결제가 완료되지 않았습니다. 결제 상태를 확인하세요.');
  }
  return person;
}

function guardDeskSnapshot(desk, expected) {
  if (expected === undefined) return;
  if (!desk || !expected || typeof expected !== 'object' || Array.isArray(expected) ||
      !(expected.name === null || typeof expected.name === 'string') ||
      !(expected.action === null || typeof expected.action === 'string') ||
      typeof expected.mode !== 'string' || typeof expected.open !== 'boolean') {
    throw failure(400, '확인한 출입구 정보를 다시 불러오세요.', 'expectedDesk');
  }
  const current = {
    name: typeof desk.name === 'string' ? desk.name : null,
    action: typeof desk.action === 'string' ? desk.action : null,
    mode: typeof desk.mode === 'string' && desk.mode ? desk.mode : 'desk',
    open: desk.open !== false,
  };
  if (Object.keys(current).some((key) => expected[key] !== current[key])) {
    throw failure(409, '출입구 정보가 변경되었습니다. 최신 내용을 확인한 뒤 다시 진행하세요.', 'expectedDesk', 'DESK_CHANGED');
  }
}

function updateDesk(workspace, input) {
  const name = clean(input.name, 60);
  const action = clean(input.action, 8).toUpperCase();
  const mode = clean(input.mode, 16).toLowerCase() || 'desk';
  if (!name) throw failure(400, '출입구 이름을 입력하세요', 'name');
  if (!['IN', 'OUT'].includes(action) || !['desk', 'kiosk', 'tablet'].includes(mode)) {
    throw failure(400, '입장인지 퇴장인지와 쓸 기기를 고르세요');
  }

  const id = clean(input.id, 120);
  const old = id ? list(workspace.desks).find((desk) => desk && String(desk.id) === id) : null;
  if (id && !old) throw failure(404, '출입구를 찾을 수 없습니다');
  if (old && old.deletedAt) throw failure(409, '지운 출입구는 수정할 수 없습니다.', undefined, 'DESK_DELETED');
  // New editors submit the whole snapshot they opened, not just the open
  // flag: a different name, direction or mode can also make an old edit
  // destructive. The event/workspace row is already locked here and an
  // existing command receipt has already been replayed. Older callers may
  // omit the guard and retain their original behavior.
  guardDeskSnapshot(old, input.expectedDesk);
  const changedDirection = !!old && old.action !== action;
  if (changedDirection && input.confirmDirectionChange !== true) {
    throw failure(400, '입장·퇴장 방향 변경을 확인한 뒤 저장하세요.');
  }

  if (input.nametag !== undefined && typeof input.nametag !== 'boolean') {
    throw failure(400, '명찰 출력 여부를 선택하세요.', 'nametag');
  }
  const desk = old || { id: nextId('desk') };
  Object.assign(desk, {
    id: String(desk.id),
    name,
    action,
    mode,
    // A direction change stops the desk, except the one-switch 입장/퇴장 on the desk screen:
    // there the operator is at the desk, and every other screen still asks to confirm.
    open: changedDirection && input.keepOpen !== true ? false : input.open !== false,
    // Absent means the desk prints a name tag (the behaviour before this setting existed).
    nametag: input.nametag === undefined ? desk.nametag !== false : input.nametag,
  });
  if (!old) workspace.desks.push(desk);
  return { status: old ? 200 : 201, body: { desk: structuredClone(desk) } };
}

function setDeskOpen(workspace, input) {
  const desk = list(workspace.desks).find((item) => item && String(item.id) === clean(input.id, 120));
  if (!desk) throw failure(404, '출입구를 찾을 수 없습니다.');
  if (desk.deletedAt) throw failure(409, '지운 출입구는 다시 열 수 없습니다.', undefined, 'DESK_DELETED');
  if (typeof input.open !== 'boolean') throw failure(400, '출입구를 열지 멈출지 정하세요.');
  // A stopped IN desk can become a stopped OUT desk while the operator is
  // deciding to start it; matching the open flag alone would miss that.
  guardDeskSnapshot(desk, input.expectedDesk);
  if (input.expectedOpen !== undefined) {
    if (typeof input.expectedOpen !== 'boolean') {
      throw failure(400, '확인한 출입구 상태를 다시 불러오세요.', 'expectedOpen');
    }
    if ((desk.open !== false) !== input.expectedOpen) {
      throw failure(409, '출입구 상태가 그사이 바뀌었습니다. 최신 상태를 확인하세요.', 'expectedOpen', 'DESK_OPEN_CHANGED');
    }
  }
  // An operator may always stop an incomplete legacy desk, but starting it
  // without the same information required by the console can strand staff
  // or make them work at an unidentified desk. Missing mode historically
  // means the regular desk interface; missing name or direction does not.
  // Receipt replay is handled before this check, so a committed operation
  // remains confirmable even when its desk is changed later.
  if (input.open === true) {
    if (typeof desk.name !== 'string' || !desk.name.trim()) {
      throw failure(409, '출입구 이름을 정한 뒤 여세요.', 'name', 'DESK_INCOMPLETE');
    }
    if (!['IN', 'OUT'].includes(desk.action)) {
      throw failure(409, '입장인지 퇴장인지 정한 뒤 여세요.', 'action', 'DESK_INCOMPLETE');
    }
    const mode = typeof desk.mode === 'string' && desk.mode ? desk.mode : 'desk';
    if (!['desk', 'kiosk', 'tablet'].includes(mode)) {
      throw failure(409, '출입구에서 쓸 기기를 고른 뒤 여세요.', 'mode', 'DESK_INCOMPLETE');
    }
  }
  desk.open = input.open;
  // A guarded client must be able to distinguish a complete legacy result
  // from a truncated success response. Persist exactly this normalized result
  // in its new receipt. Existing unguarded calls retain their old response.
  const responseDesk = input.expectedDesk === undefined ? desk : operatorDeskProjection(desk);
  return { body: { desk: structuredClone(responseDesk) } };
}

// Soft delete: the desk object stays in the workspace (so every old check row
// still resolves its name) but is closed, hidden from desk lists and refused
// by scans, assignments and arrivals. Checks, participant state and draw
// eligibility are never touched.
const DESK_DELETE_MAX = 100;

async function deleteDesks(client, event, workspace, input, now) {
  const rawIds = Array.isArray(input.ids) ? input.ids : [];
  const ids = [...new Set(rawIds.map((value) => clean(value, 120)).filter(Boolean))];
  if (!ids.length || rawIds.length !== ids.length || ids.length > DESK_DELETE_MAX) {
    throw failure(400, `지울 출입구를 1~${DESK_DELETE_MAX}개 고르세요.`, 'ids');
  }
  let expected = null;
  if (input.expectedDesks !== undefined) {
    if (!Array.isArray(input.expectedDesks)) throw failure(400, '확인한 출입구 정보를 다시 불러오세요.', 'expectedDesks');
    expected = new Map(input.expectedDesks.map((item) => [clean(object(item).id, 120), item]));
  }
  const desks = ids.map((id) => {
    const desk = list(workspace.desks).find((item) => item && String(item.id) === id && !item.deletedAt);
    if (!desk) throw failure(404, '출입구를 찾을 수 없습니다.', 'ids');
    return desk;
  });
  if (expected) {
    for (const desk of desks) {
      if (!expected.has(String(desk.id))) throw failure(400, '확인한 출입구 정보를 다시 불러오세요.', 'expectedDesks');
      const snapshot = object(expected.get(String(desk.id)));
      guardDeskSnapshot(desk, { name: snapshot.name, action: snapshot.action, mode: snapshot.mode, open: snapshot.open });
    }
  }
  const idSet = new Set(ids);
  for (const desk of desks) {
    desk.deletedAt = now;
    desk.open = false;
  }
  await client.query(
    `UPDATE staff_assignments SET active = false
     WHERE event_id = $1 AND type = 'DESK' AND target_id = ANY($2::text[]) AND active = true`,
    [event.id, ids]
  );
  workspace.assignments = list(workspace.assignments).filter((item) => !(item && item.type === 'DESK' && idSet.has(String(item.targetId))));
  // Waiting arrivals at a removed desk end the way an operator's cancel ends them.
  let cancelledArrivals = 0;
  for (const arrival of list(workspace.arrivals)) {
    if (arrival && idSet.has(String(arrival.deskId)) && !arrival.handedAt && !arrival.cancelledAt) {
      Object.assign(arrival, { cancelledAt: now, printClaim: null });
      cancelledArrivals += 1;
    }
  }
  const names = desks.map((desk) => String(desk.name || '')).join(', ');
  return {
    body: { deleted: ids, cancelledArrivals },
    auditDetail: clean(`${names}${cancelledArrivals ? ` (대기 도착 ${cancelledArrivals}건 취소)` : ''}`, 300),
  };
}

function duplicateDesk(workspace, input) {
  const id = clean(input.id, 120);
  const old = list(workspace.desks).find((item) => item && String(item.id) === id);
  if (!old) throw failure(404, '출입구를 찾을 수 없습니다.');
  if (old.deletedAt) throw failure(409, '지운 출입구는 복제할 수 없습니다.', undefined, 'DESK_DELETED');
  guardDeskSnapshot(old, input.expectedDesk);
  const baseName = typeof old.name === 'string' ? old.name : '';
  const desk = {
    id: nextId('desk'),
    name: clean(`「${baseName}」 복사`, 60),
    action: ['IN', 'OUT'].includes(old.action) ? old.action : 'IN',
    mode: typeof old.mode === 'string' && old.mode ? old.mode : 'desk',
    open: false,
    nametag: old.nametag !== false,
  };
  workspace.desks.push(desk);
  return { status: 201, body: { desk: structuredClone(desk) } };
}

async function assignStaff(client, event, workspace, input) {
  const accountId = clean(input.accountId, 120);
  const type = clean(input.type, 12).toUpperCase();
  const targetId = clean(input.targetId, 120);
  if (!accountId || !['DESK', 'BOOTH'].includes(type) || !targetId) {
    throw failure(400, '스태프와 담당 업무를 확인하세요');
  }
  // Assignment targets resolve through the EVENT's org membership, never the
  // global accounts.role: a shared account staffs here when it is STAFF in
  // this org, whatever it is elsewhere. Global active still applies.
  const accountResult = await client.query(
    `SELECT a.active AS active, m.role AS role, m.active AS member_active
     FROM accounts a
     LEFT JOIN organization_memberships m
       ON m.account_id = a.id AND m.org_id = (SELECT org_id FROM events WHERE id = $2 LIMIT 1)
     WHERE a.id = $1 LIMIT 1`,
    [accountId, event.id]
  );
  const targetExists = type === 'DESK'
    ? list(workspace.desks).some((desk) => desk && String(desk.id) === targetId && !desk.deletedAt)
    : list(workspace.booths).some((booth) => booth && String(booth.id) === targetId);
  if (!accountResult.rows[0] || accountResult.rows[0].active !== true ||
      accountResult.rows[0].role !== 'STAFF' || accountResult.rows[0].member_active !== true) {
    throw failure(400, '활성 현장 스태프를 선택하세요.');
  }
  if (!targetExists) throw failure(404, '선택한 업무 대상을 찾을 수 없습니다.');
  if (type === 'BOOTH' && !list(event.features).includes('stamp')) {
    throw failure(409, '부스를 쓰지 않는 행사입니다. 부스 설정에서 「부스 사용」을 켜세요.');
  }

  const existing = await client.query(
    `SELECT id, active FROM staff_assignments
     WHERE event_id = $1 AND account_id = $2 AND type = $3 AND target_id = $4
     LIMIT 1 FOR UPDATE`,
    [event.id, accountId, type, targetId]
  );
  if (existing.rows[0] && existing.rows[0].active === true) {
    throw failure(409, '이미 같은 업무가 배정되어 있습니다.');
  }

  const assignmentId = nextId('assignment');
  if (existing.rows[0]) {
    // Rotate the link on re-assignment so a previously revoked QR never becomes valid again.
    await client.query(
      'UPDATE staff_assignments SET id = $2, active = true, created_at = now() WHERE id = $1',
      [String(existing.rows[0].id), assignmentId]
    );
  } else {
    await client.query(
      `INSERT INTO staff_assignments (id, account_id, event_id, type, target_id, active)
       VALUES ($1, $2, $3, $4, $5, true)`,
      [assignmentId, accountId, event.id, type, targetId]
    );
  }
  const assignment = { id: assignmentId, accountId, type, targetId };
  workspace.assignments.push(assignment);
  return { status: 201, body: { assignment } };
}

async function revokeStaff(client, event, workspace, input) {
  const id = clean(input.id, 120);
  const assignment = list(workspace.assignments).find((item) => item && String(item.id) === id);
  if (!assignment) throw failure(404, '해제할 업무 배정을 찾을 수 없습니다.');
  const revoked = await client.query(
    'UPDATE staff_assignments SET active = false WHERE id = $1 AND event_id = $2 AND active = true',
    [id, event.id]
  );
  if (!revoked.rowCount) throw failure(404, '해제할 업무 배정을 찾을 수 없습니다.');
  workspace.assignments = list(workspace.assignments).filter((item) => String(item.id) !== id);
  return { body: { ok: true } };
}

// What a desk shows when the same ticket is scanned in again: who it is and
// when they first got in (earliest scan that was not corrected away). The scan
// already passed ticket, state and attendance checks, so this reveals nothing
// the successful scan would not have.
function alreadyCheckedInDetails(workspace, person) {
  let first = null;
  let firstMs = Infinity;
  for (const check of list(workspace.checks)) {
    if (!check || check.corrected === true || check.action !== 'IN' || String(check.participantId) !== String(person.id)) continue;
    const ms = Date.parse(check.at);
    if (Number.isFinite(ms) && ms < firstMs) { first = check.at; firstMs = ms; }
  }
  return { name: String(person.name || ''), firstCheckedInAt: first };
}

// The exit counterpart: who already left, and when they last did.
function alreadyCheckedOutDetails(workspace, person) {
  let last = null;
  let lastMs = -Infinity;
  for (const check of list(workspace.checks)) {
    if (!check || check.corrected === true || check.action !== 'OUT' || String(check.participantId) !== String(person.id)) continue;
    const ms = Date.parse(check.at);
    if (Number.isFinite(ms) && ms > lastMs) { last = check.at; lastMs = ms; }
  }
  return { name: String(person.name || ''), lastCheckedOutAt: last };
}

// A valid ticket the entry desk cannot admit yet, with who settles it. Only signed-in desk
// requests get these; the public arrival path answers "waiting for the desk" as before.
const ADMISSION_HOLDS = {
  PENDING: ['TICKET_APPROVAL_PENDING', '승인 대기 중이라 입장 처리하지 않았습니다. 행사 책임자에게 승인을 요청하세요.'],
  WAITLIST: ['TICKET_WAITLISTED', '대기 명단에 있어 입장 처리하지 않았습니다. 행사 책임자에게 참가 확정을 요청하세요.'],
  PAYMENT: ['TICKET_PAYMENT_REQUIRED', '결제가 완료되지 않아 입장 처리하지 않았습니다. 행사 책임자에게 결제 확인을 요청하세요.'],
};

function admissionHold(workspace, person, deskId, kind, canApprove = false) {
  const [code, message] = ADMISSION_HOLDS[kind];
  const arrival = openArrivalFor(workspace, person.id);
  // Who is blocked, and who can settle it, goes only to a desk request that
  // may actually approve (AGENCY, or a MANAGER holding participant.status).
  // A plain staff scan keeps the generic "ask the event lead" answer.
  const participant = canApprove
    ? { name: String(person.name || ''), company: String(person.company || '') }
    : null;
  return failure(409, message, undefined, code, {
    waiting: Boolean(arrival) && String(arrival.deskId) === deskId,
    ...(participant ? { participant, canApprove: true } : {}),
  });
}

// The approval gate is checked before the write, so a PENDING hold can tell
// its caller who the person is only when that caller could settle it. Read-only;
// it never grants anything.
async function canApproveParticipants(client, event, account, role) {
  if (role === 'AGENCY') return true;
  if (role !== 'MANAGER') return false;
  const membership = await client.query(
    'SELECT write_permissions FROM memberships WHERE account_id = $1 AND event_id = $2 LIMIT 1',
    [String(account.id), event.id]
  );
  return Boolean(membership.rowCount) && managerWriteAllowed(membership.rows[0].write_permissions, 'participant.status');
}

// One re-entry (owner delegated, 2026-11-26): where the event's no-re-entry rule is the only
// thing in the way, the event lead (an agency account, or a manager who passed the onsite write
// check for this handover) may admit that person once with a written reason. The event setting
// stays as it is. A reason is free text, so a scanned ticket must never end up in the audit log.
const REENTRY_REASON_MAX = 200;

function reentryOverrideReason(value, role) {
  if (!['AGENCY', 'MANAGER'].includes(role)) {
    throw failure(403, '이번 한 번 재입장은 행사 책임자만 처리할 수 있습니다. 행사 책임자에게 요청하세요.', undefined, 'REENTRY_OVERRIDE_FORBIDDEN');
  }
  const reason = typeof value === 'string' ? value.trim() : '';
  if (!reason || reason.length > REENTRY_REASON_MAX) throw failure(400, '재입장 사유를 200자 이내로 입력하세요.', 'reentryReason');
  if (/ET:|ticket=/i.test(reason)) throw failure(400, '재입장 사유에는 티켓 코드를 넣을 수 없습니다.', 'reentryReason');
  return reason;
}

// `trusted`: the person comes from this desk's arrival record, not from a staff selection,
// so there is no name-and-company confirmation to compare. `reentryReason`: an already
// authorized one-time re-entry; it lifts the re-entry rule and nothing else.
function scan(workspace, event, actor, input, assignment, { trusted = false, reentryReason = '', canApprove = false } = {}) {
  requireLive(event, '행사 진행 중에 출입을 처리할 수 있습니다. 매니저에게 진행 단계 확인을 요청하세요.');
  const deskId = clean(input.deskId || input.targetId, 120);
  const desk = list(workspace.desks).find((item) => item && String(item.id) === deskId);
  if (!desk) throw failure(400, '출입구를 고르세요.');
  if (assignment && (assignment.type !== 'DESK' || assignment.targetId !== deskId)) {
    throw failure(403, '배정된 출입구에서만 처리할 수 있습니다.');
  }
  if (desk.deletedAt) throw failure(409, '지운 출입구입니다. 다른 출입구에서 처리하세요.', undefined, 'DESK_DELETED');
  if (desk.open === false) {
    throw failure(409, '지금은 받지 않는 출입구입니다. 운영자가 다시 연 뒤 상태를 확인하세요.', undefined, 'DESK_CLOSED');
  }
  const action = clean(desk.action, 8).toUpperCase();
  if (!['IN', 'OUT'].includes(action)) throw failure(409, '출입구가 입장인지 퇴장인지 확인하세요.');
  if (Object.hasOwn(input, 'expectedAction')) {
    if (input.expectedAction !== 'IN' && input.expectedAction !== 'OUT') {
      throw failure(400, '입장 또는 퇴장 방향을 확인하세요.', 'expectedAction');
    }
    if (input.expectedAction !== action) {
      throw failure(409, '출입구의 입장·퇴장 방향이 바뀌었습니다.', undefined, 'DESK_ACTION_CHANGED');
    }
  }
  const code = ticketCode(input.ticket);
  let person = null;
  let idPath = false;
  if (code) {
    person = findTicket(workspace, code);
    if (!person) throw failure(404, '이 행사에서 티켓을 찾을 수 없습니다. 다른 행사 또는 잘못된 코드를 확인하세요.');
  } else {
    const participantId = clean(input.participantId, 120);
    if (!participantId) throw failure(400, '티켓 코드를 입력하세요.', 'ticket');
    person = list(workspace.participants).find((item) => item && String(item.id) === participantId) || null;
    if (!person) throw failure(404, '이 행사에서 참가자를 찾을 수 없습니다. 이름으로 다시 검색하세요.');
    idPath = true;
  }
  if (idPath && !trusted && (assignment || Object.hasOwn(input, 'expectedIdentity'))) {
    const expected = Object.hasOwn(input, 'expectedIdentity') ? manualIdentityHash(input.expectedIdentity) : null;
    if (Object.hasOwn(input, 'expectedIdentity') && !expected) {
      throw failure(400, '확인한 참가자 이름과 소속을 다시 확인하세요.', 'expectedIdentity');
    }
    const current = manualIdentityKey(person);
    const ambiguous = list(workspace.participants).filter((item) => item && manualIdentityKey(item) === current).length !== 1;
    if (ambiguous || (expected && expected !== ticketHash(current))) {
      throw failure(409, '참가자 정보가 바뀌었거나 같은 이름과 소속이 있습니다. 명단을 다시 확인하세요.', undefined, 'MANUAL_IDENTITY_CHANGED');
    }
  }
  if (person.revoked === true || person.cancelled === true || String(person.status || '').toUpperCase() !== 'APPROVED') {
    if (action === 'OUT' && person.inside === true) throw failure(409, '퇴장 기록에 확인이 필요합니다. 현장 책임자에게 요청하세요.', undefined, 'CHECK_OUT_REVIEW_REQUIRED');
    if (person.cancelled === true && String(person.status || '').toUpperCase() === 'APPROVED') {
      throw failure(409, '신청 상태와 취소 기록이 일치하지 않습니다. 현장 책임자에게 확인을 요청하세요.', undefined, 'TICKET_STATUS_CONFLICT');
    }
    const status = String(person.status || '').toUpperCase();
    if (action === 'IN' && person.revoked !== true && person.cancelled !== true && (status === 'PENDING' || status === 'WAITLIST')) {
      throw admissionHold(workspace, person, deskId, status, canApprove);
    }
    throw failure(409, '입장 가능한 티켓이 아닙니다. 등록 상태를 확인하세요.');
  }
  if (idPath ? clean(person.ticketExpiresAt, 64) !== '' : true) {
    const expiry = Date.parse(person.ticketExpiresAt);
    if (!Number.isFinite(expiry) || expiry <= Date.now()) {
      if (action === 'OUT' && person.inside === true) throw failure(409, '퇴장 기록에 확인이 필요합니다. 현장 책임자에게 요청하세요.', undefined, 'CHECK_OUT_REVIEW_REQUIRED');
      throw failure(409, '티켓이 만료되었습니다. 운영자에게 재발급을 요청하세요.');
    }
  }
  if (!['FREE', 'PAID'].includes(String(person.paymentStatus || '').toUpperCase())) {
    if (action === 'OUT' && person.inside === true) throw failure(409, '퇴장 기록에 확인이 필요합니다. 현장 책임자에게 요청하세요.', undefined, 'CHECK_OUT_REVIEW_REQUIRED');
    if (action === 'IN') throw admissionHold(workspace, person, deskId, 'PAYMENT');
    throw failure(409, '결제가 완료되지 않았습니다. 결제 상태를 확인하세요.');
  }
  // A scan must not turn unknown or contradictory attendance into a clean
  // entry/exit: that would hide the uncertainty and can bypass re-entry or
  // duplicate-entry checks. Leave the original data and history intact.
  if (attendanceNeedsReview(person, indexLatestChecks(workspace.checks))) {
    throw failure(409, '출입 기록을 확인할 수 없어 처리하지 않았습니다. 현장 책임자에게 확인을 요청하세요.', undefined, 'CHECK_ATTENDANCE_REVIEW_REQUIRED');
  }
  if (action === 'IN' && person.inside === true) throw failure(409, '이미 입장한 참가자입니다. 중복 처리하지 않았습니다.', undefined, 'ALREADY_CHECKED_IN', alreadyCheckedInDetails(workspace, person));
  if (action === 'OUT' && person.inside !== true) {
    if (person.everIn === true) {
      throw failure(409, '이미 퇴장한 참가자입니다. 중복 처리하지 않았습니다.', undefined, 'ALREADY_CHECKED_OUT', alreadyCheckedOutDetails(workspace, person));
    }
    throw failure(409, '현재 입장 상태가 아닙니다. 퇴장 처리하지 않았습니다.', undefined, 'NOT_CHECKED_IN');
  }
  // One reading everywhere (settings, ticket page, arrivals): only an explicit
  // false blocks; an unset value on a legacy workspace allows re-entry.
  const reentryBlocked = action === 'IN' && person.everIn === true && workspace.allowReentry === false;
  if (reentryBlocked && !reentryReason) {
    throw failure(409, '재입장을 허용하지 않는 행사입니다. 행사 책임자에게 요청하세요.', undefined, 'REENTRY_NOT_ALLOWED');
  }

  const before = { inside: person.inside === true, everIn: person.everIn === true };
  person.inside = action === 'IN';
  person.everIn = before.everIn || action === 'IN';
  const row = {
    id: '',
    participantId: String(person.id),
    name: String(person.name || ''),
    action,
    deskId,
    deskName: String(desk.name || ''),
    actor: String(actor.id),
    at: '',
    before,
    corrected: false,
  };
  return {
    row,
    person,
    readmitted: reentryBlocked,
    body: {
      name: String(person.name || ''),
      id: String(person.id),
      action,
      reentry: action === 'IN' && before.everIn,
      // The scanned person's own reward entitlements only: an OUT desk is
      // the prize handoff point, and STAFF bootstrap deliberately carries no
      // global reward list. Nothing about other participants is included.
      rewards: rewardsFor(workspace, String(person.id)),
    },
  };
}

// The arrival commands share the desk rules: a running event, a running entry desk, and for a
// staff account only its assigned desk.
function arrivalCommand(workspace, event, actor, command, input, assignment, now, commandId, role) {
  requireLive(event, '행사 진행 중에 도착과 입장을 처리할 수 있습니다.');
  const desk = requireEntryDesk(workspace, input.deskId);
  if (assignment && (assignment.type !== 'DESK' || assignment.targetId !== String(desk.id))) {
    throw failure(403, '배정된 출입구에서만 처리할 수 있습니다.');
  }
  if (command === 'arrival.record') {
    const person = arrivalPersonByTicket(workspace, ticketCode(input.ticket));
    if (person.inside === true) {
      throw failure(409, '이미 입장한 참가자입니다. 중복 처리하지 않았습니다.', undefined, 'ALREADY_CHECKED_IN', alreadyCheckedInDetails(workspace, person));
    }
    const arrival = recordArrival(workspace, { participantId: person.id, deskId: desk.id, source: 'STAFF', now });
    return { body: { arrivalId: arrival.id, participantId: String(person.id), name: String(person.name || ''),
      company: String(person.company || ''), review: arrivalReview(workspace, person) } };
  }
  if (command === 'arrival.claim-print') {
    const { arrival, claimed } = claimPrint(workspace, desk, input, now);
    return { body: { arrivalId: arrival.id, claimed } };
  }
  if (command === 'arrival.print-result') {
    const arrival = reportPrint(workspace, desk, input, now);
    return { body: { arrivalId: arrival.id, printedAt: arrival.printedAt, printFailedAt: arrival.printFailedAt } };
  }
  const arrival = requireOpenArrival(workspace, desk, input.arrivalId);
  if (command === 'arrival.cancel') {
    Object.assign(arrival, { cancelledAt: now, printClaim: null });
    return { body: { arrivalId: arrival.id, cancelled: true } };
  }
  // Handover: the person is at the desk, so this is the entry, with every desk scan rule.
  const reentryReason = input.reentryReason === undefined ? '' : reentryOverrideReason(input.reentryReason, role);
  const scanned = scan(workspace, event, actor, { deskId: desk.id, participantId: arrival.participantId, expectedAction: 'IN' }, assignment, { trusted: true, reentryReason });
  scanned.row.id = commandId;
  scanned.row.at = now;
  workspace.checks.unshift(scanned.row);
  closeArrivals(workspace, arrival.participantId, { checkId: commandId, now });
  return {
    row: scanned.row,
    body: { arrivalId: arrival.id, checkId: commandId, id: scanned.body.id, name: scanned.body.name, action: 'IN',
      ...(scanned.readmitted ? { readmitted: true } : {}) },
    // The name lets a later participant erasure find and blank this entry.
    ...(scanned.readmitted ? { reentryOverride: { participantId: scanned.body.id, participantName: scanned.body.name, reason: reentryReason } } : {}),
  };
}

// A replayed arrival request must name the same desk, arrival, ticket and outcome.
function arrivalProof(command, input) {
  return ticketHash(JSON.stringify([command, clean(input.deskId, 120), clean(input.arrivalId, 120),
    ticketCode(input.ticket), clean(input.station, 64), input.ok === true, input.force === true,
    // Added only for a one-time re-entry, so receipts saved without a reason keep matching.
    ...(command === 'arrival.handover' && input.reentryReason !== undefined ? [String(input.reentryReason).trim()] : [])]));
}

function rewardsFor(workspace, participantId) {
  return list(workspace.rewards)
    .filter((reward) => reward && String(reward.participantId) === String(participantId))
    .map((reward) => ({
      id: String(reward.id || ''),
      name: String(reward.name || ''),
      status: String(reward.status || ''),
      method: String(reward.method || ''),
    }));
}

function findScannedPerson(workspace, input) {
  const code = ticketCode(input.ticket);
  if (code) {
    const person = findTicket(workspace, code);
    if (!person) throw failure(404, '이 행사에서 티켓을 찾을 수 없습니다. 다른 행사 또는 잘못된 코드를 확인하세요.');
    return person;
  }
  const participantId = clean(input.participantId, 120);
  if (!participantId) throw failure(400, '티켓 코드를 입력하세요.', 'ticket');
  const person = list(workspace.participants).find((item) => item && String(item.id) === participantId) || null;
  if (!person) throw failure(404, '이 행사에서 참가자를 찾을 수 없습니다. 이름으로 다시 검색하세요.');
  return person;
}

function requireRewardDesk(workspace, assignment) {
  if (!assignment) return;
  const desk = list(workspace.desks).find((item) => item && String(item.id) === assignment.targetId);
  if (desk?.open === false || clean(desk?.action, 8).toUpperCase() !== 'OUT') {
    throw failure(409, '받고 있는 퇴장 출입구에서만 경품을 처리할 수 있습니다.', undefined, 'REWARD_DESK_CHANGED');
  }
}

function requireRewardPerson(person, ticketRequired = false) {
  const expiry = clean(person?.ticketExpiresAt, 64);
  if (!person || person.revoked === true || person.cancelled === true || clean(person.status, 16).toUpperCase() !== 'APPROVED' ||
      !['FREE', 'PAID'].includes(clean(person.paymentStatus, 16).toUpperCase()) ||
      ((ticketRequired || expiry) && !(Date.parse(expiry) > Date.now()))) {
    throw failure(409, '참가 상태 또는 티켓이 바뀌었습니다. 현재 티켓으로 경품을 다시 확인하세요.', undefined, 'REWARD_VERIFICATION_CHANGED');
  }
}

async function requireRewardVerification(client, event, actor, assignment, person, input) {
  const verificationId = input.verificationId;
  if (typeof verificationId !== 'string' || !/^[A-Za-z0-9_-]{8,128}$/.test(verificationId)) {
    throw failure(409, '현재 티켓으로 경품을 다시 확인하세요.', undefined, 'REWARD_VERIFICATION_CHANGED');
  }
  requireRewardPerson(person);
  const found = await client.query(
    `SELECT result FROM command_receipts WHERE command_id = $1 AND event_id = $2 AND actor_id = $3 AND org_id = $4`,
    [verificationId, event.id, String(actor.id), event.orgId]
  );
  const receipt = object(found.rows[0]?.result);
  const proof = object(receipt.rewardVerification);
  if (!['check.scan', 'reward.lookup'].includes(receipt.command) || proof.assignmentId !== assignment.id ||
      proof.participantId !== String(person.id) || proof.ticketHash !== ticketHash(person.ticket)) {
    throw failure(409, '참가 상태 또는 티켓이 바뀌었습니다. 현재 티켓으로 경품을 다시 확인하세요.', undefined, 'REWARD_VERIFICATION_CHANGED');
  }
}

// Tightly-scoped prize lookup for an assigned DESK: exactly one participant
// (by ticket code or id) and only their reward entitlements. No contact
// details, no ticket bearer, nobody else's rewards.
async function lookupRewards(client, workspace, event, actor, assignment, input) {
  if (!list(event.features).includes('reward')) throw failure(409, '이 행사에서는 경품을 쓰지 않습니다.');
  requireRewardDesk(workspace, assignment);
  const code = ticketCode(input.ticket);
  const person = assignment && code ? findTicket(workspace, code) : findScannedPerson(workspace, input);
  if (assignment) {
    if (code) requireRewardPerson(person, true);
    else await requireRewardVerification(client, event, actor, assignment, person, input);
  }
  return {
    rewardPerson: person,
    body: {
      participant: {
        id: String(person.id),
        name: String(person.name || ''),
        company: String(person.company || ''),
        group: String(person.group || ''),
        status: String(person.status || ''),
        inside: person.inside === true,
        everIn: person.everIn === true,
      },
      rewards: rewardsFor(workspace, String(person.id)),
    },
  };
}

// Permitted STAFF fulfillment through the same reward record the operator
// path uses: READY becomes RECEIVED once, and a second collection of the
// same reward is refused. Idempotent by commandId like every other command.
async function collectReward(client, workspace, event, actor, assignment, input) {
  if (!list(event.features).includes('reward')) throw failure(409, '이 행사에서는 경품을 쓰지 않습니다.');
  requireRewardDesk(workspace, assignment);
  const reward = list(workspace.rewards).find((item) => item && String(item.id) === clean(input.id, 120));
  if (!reward) throw failure(404, '경품을 찾을 수 없습니다');
  const participantId = typeof reward.participantId === 'string' || Number.isSafeInteger(reward.participantId) ? String(reward.participantId) : '';
  const matches = participantId ? list(workspace.participants).filter((item) => item &&
    (typeof item.id === 'string' || Number.isSafeInteger(item.id)) && String(item.id) === participantId) : [];
  const person = matches.length === 1 ? matches[0] : null;
  if (Object.hasOwn(input, 'expectedParticipantId') &&
      (typeof input.expectedParticipantId !== 'string' || !input.expectedParticipantId || input.expectedParticipantId !== String(reward.participantId))) {
    throw failure(409, '경품 수령 대상이 변경되었습니다. 티켓과 경품을 다시 확인하세요.', undefined, 'REWARD_VERIFICATION_CHANGED');
  }
  if (assignment) await requireRewardVerification(client, event, actor, assignment, person, input);
  const method = clean(reward.method, 16).toUpperCase();
  if (method && method !== 'ONSITE') {
    throw failure(409, '지급 방식을 운영자에게 확인하세요.', undefined, 'REWARD_ONSITE_ONLY');
  }
  if (reward.status === 'RECEIVED') {
    throw failure(409, '이미 수령 완료된 경품입니다.', undefined, 'REWARD_ALREADY_RECEIVED');
  }
  if (reward.status === 'CANCELLED') {
    throw failure(409, '취소된 경품입니다.', undefined, 'REWARD_CANCELLED');
  }
  if (reward.status === 'PENDING' || !reward.participantId) {
    throw failure(409, '수령자를 먼저 지정하세요');
  }
  if (reward.status !== 'READY') throw failure(409, '지급 대기 경품을 선택하세요');
  if (!person || person.cancelled === true || String(person.status || '').toUpperCase() !== 'APPROVED') {
    throw failure(409, '참가 확정자를 선택하세요');
  }
  reward.status = 'RECEIVED';
  reward.claim = { actor: String(actor.id), at: new Date().toISOString(), simulated: true };
  return { body: { reward: structuredClone(reward) } };
}

function correctCheck(workspace, event, actor, input, assignment, now, commandId) {
  ensureNotArchived(event);
  const id = clean(input.id, 120);
  const checks = list(workspace.checks);
  const row = checks.find((check) => check && String(check.id) === id);
  if (!row) throw failure(409, '정정할 수 없는 기록입니다.');
  const reason = clean(input.reason, 300);
  if (!reason) throw failure(400, '정정 사유를 입력하세요.', 'reason');
  if (assignment && (assignment.type !== 'DESK' || assignment.targetId !== String(row.deskId) ||
    String(row.actor) !== String(actor.id))) {
    throw failure(403, '본인이 배정된 출입구에서 처리한 기록만 정정할 수 있습니다.');
  }
  const person = list(workspace.participants).find((item) => item && String(item.id) === String(row.participantId));
  if (assignment && (!person || person.cancelled === true || String(person.status || '').toUpperCase() === 'CANCELLED' ||
    latestUncorrectedCheck(checks, String(row.participantId)) !== row)) {
    throw failure(409, '이 참가자의 최신 출입 기록이 변경됐습니다.', undefined, 'CHECK_CORRECTION_STALE');
  }
  if (row.corrected === true) throw failure(409, '정정할 수 없는 기록입니다.');

  row.corrected = true;
  row.correction = { id: commandId, reason, actor: String(actor.id), at: now };
  if (person) {
    const records = checks
      .filter((check) => check && String(check.participantId) === String(person.id) && check.corrected !== true)
      .reverse();
    person.inside = records.length ? records[records.length - 1].action === 'IN' : false;
    person.everIn = records.some((check) => check.action === 'IN');
  }
  return { body: { check: structuredClone(row) } };
}

// `stampImage`: undefined keeps the stored image, null removes it, an object is a resolved file reference.
const BOOTH_LIMIT_MAX = 99;

function updateBooth(workspace, event, input, stampImage) {
  if (!list(event.features).includes('stamp')) throw failure(409, '부스를 쓰지 않는 행사입니다. 부스 설정에서 「부스 사용」을 켜세요.');
  const id = clean(input.id, 120);
  const old = id ? list(workspace.booths).find((booth) => booth && String(booth.id) === id) : null;
  if (id && !old) throw failure(404, '부스를 찾을 수 없습니다.');
  // The editable settings, not the visit counter, are the operator's
  // baseline. A visit that changes `used` must not make an otherwise valid
  // edit conflict; a changed status, limit or schedule must never be
  // silently overwritten. Older callers may omit the optional guard.
  if (input.expectedBooth !== undefined) {
    const expected = input.expectedBooth;
    const strings = ['name', 'zone', 'status', 'startsAt', 'endsAt'];
    const numbers = ['capacity', 'limit'];
    // Older guarded editors omit the ticket fields; those are only compared when sent.
    const guardsTickets = Boolean(expected) && typeof expected === 'object' &&
      (Object.hasOwn(expected, 'ticketKind') || Object.hasOwn(expected, 'ticketQty'));
    // Editors that send the stamp image id (string, or null for the default badge) get it guarded too.
    const guardsImage = Boolean(expected) && typeof expected === 'object' && Object.hasOwn(expected, 'stampImage');
    if (!old || !expected || typeof expected !== 'object' || Array.isArray(expected) ||
        strings.some((key) => typeof expected[key] !== 'string') ||
        numbers.some((key) => typeof expected[key] !== 'number' || !Number.isFinite(expected[key])) ||
        (guardsTickets && (!['NONE', 'INCREASE', 'DECREASE'].includes(expected.ticketKind) ||
          typeof expected.ticketQty !== 'number' || !Number.isFinite(expected.ticketQty))) ||
        (guardsImage && expected.stampImage !== null && typeof expected.stampImage !== 'string')) {
      throw failure(400, '확인한 부스 정보를 다시 불러오세요.', 'expectedBooth');
    }
    const text = (value) => typeof value === 'string' ? value : '';
    const current = {
      name: text(old.name), zone: text(old.zone), status: text(old.status) || 'WAITING',
      capacity: Number(old.capacity) || 0, limit: Number(old.limit) || 1,
      startsAt: operatorBoothTime(old.startsAt), endsAt: operatorBoothTime(old.endsAt),
      ...(guardsTickets ? { ticketKind: boothTicketKind(old), ticketQty: boothTicketQty(old) } : {}),
      ...(guardsImage ? { stampImage: old.stampImage && typeof old.stampImage.fileId === 'string' ? old.stampImage.fileId : null } : {}),
    };
    // Equivalent ISO offsets describe the same schedule. Preserve malformed
    // historical strings as-is so they are never silently considered equal.
    const sameTime = (a, b) => {
      if (a === b) return true;
      const first = boothScheduleTime(a), second = boothScheduleTime(b);
      return first !== null && second !== null && Number.isFinite(first) && Number.isFinite(second) && first === second;
    };
    if (Object.keys(current).some((key) => ['startsAt', 'endsAt'].includes(key)
      ? !sameTime(expected[key], current[key]) : expected[key] !== current[key])) {
      throw failure(409, '부스 정보가 변경되었습니다. 최신 내용을 확인한 뒤 다시 저장하세요.', 'expectedBooth', 'BOOTH_CHANGED');
    }
  }
  const name = clean(input.name, 60);
  const zone = clean(input.zone, 120);
  const status = clean(input.status, 16).toUpperCase();
  const capacity = Number(input.capacity);
  const limit = Number(input.limit);
  if (!name) throw failure(400, '부스명을 입력하세요.', 'name');
  if (!Number.isInteger(capacity) || capacity < 0 || !Number.isInteger(limit) || limit < 1) {
    throw failure(400, '수량은 0 이상, 횟수는 1 이상의 정수로 입력하세요.');
  }
  // One stamp slot per allowed visit is drawn on the attendee board, so the count is bounded. A value
  // already stored above the cap stays readable and may be saved unchanged.
  if (limit > BOOTH_LIMIT_MAX && !(old && Number(old.limit) === limit)) {
    throw failure(400, `참가자 1인 횟수는 ${BOOTH_LIMIT_MAX}회 이하로 입력하세요.`, 'limit');
  }
  if (!['WAITING', 'OPEN', 'CLOSED'].includes(status)) throw failure(400, '부스 상태를 선택하세요.', 'status');
  // Existing editors do not expose scheduling. Omitting a field preserves
  // its stored value verbatim; an explicitly empty string clears it. Older
  // data may have an invalid value: an unrelated edit must neither erase it
  // nor trap the operator. Once either time is changed, validate the pair.
  const changesStart = Object.hasOwn(input, 'startsAt');
  const changesEnd = Object.hasOwn(input, 'endsAt');
  const startsAt = changesStart ? clean(input.startsAt, 64) : old && Object.hasOwn(old, 'startsAt') ? old.startsAt : '';
  const endsAt = changesEnd ? clean(input.endsAt, 64) : old && Object.hasOwn(old, 'endsAt') ? old.endsAt : '';
  const startMs = boothScheduleTime(startsAt);
  const endMs = boothScheduleTime(endsAt);
  if ((!old || changesStart || changesEnd) &&
    ((startMs !== null && !Number.isFinite(startMs)) || (endMs !== null && !Number.isFinite(endMs)))) {
    throw failure(400, '시작·종료 시간은 올바른 날짜와 시간대를 포함해 입력하세요.');
  }
  if ((!old || changesStart || changesEnd) && startMs !== null && endMs !== null && startMs >= endMs) {
    throw failure(400, '종료 시간은 시작 이후여야 합니다.');
  }
  let ticketKind = old ? boothTicketKind(old) : 'INCREASE';
  let ticketQty = old ? boothTicketQty(old) : 1;
  if (Object.hasOwn(input, 'ticketKind')) {
    const kind = clean(input.ticketKind, 16).toUpperCase();
    if (!['NONE', 'INCREASE', 'DECREASE'].includes(kind)) throw failure(400, '이용권 유형을 선택하세요.', 'ticketKind');
    ticketKind = kind;
  }
  if (Object.hasOwn(input, 'ticketQty')) {
    const qty = Number(input.ticketQty);
    if (!Number.isInteger(qty) || qty < 1 || qty > 99) throw failure(400, '이용권 수량은 1~99장의 정수로 입력하세요.', 'ticketQty');
    ticketQty = qty;
  }
  if (old && (ticketKind !== boothTicketKind(old) || (ticketKind !== 'NONE' && ticketQty !== boothTicketQty(old))) &&
      activeVisits(workspace).some((visit) => String(visit.boothId) === String(old.id))) {
    throw failure(409, '인증 기록이 있는 부스는 이용권 유형과 수량을 바꿀 수 없습니다.', 'ticketKind', 'BOOTH_TICKET_LOCKED');
  }
  // Per-booth 인증 방식: absent keeps the stored value, '' clears the override (follow the event default).
  let authMode = ownMode(old);
  if (Object.hasOwn(input, 'authMode')) {
    const parsed = parseAuthModeInput(input.authMode);
    if (parsed === null) throw failure(400, '부스 인증 방식을 선택하세요.', 'authMode');
    authMode = parsed;
  }
  if (old && authMode !== ownMode(old) && activeVisits(workspace).some((visit) => String(visit.boothId) === String(old.id))) {
    throw failure(409, '인증 기록이 있는 부스는 인증 방식을 바꿀 수 없습니다.', 'authMode', 'BOOTH_VISITS_EXIST');
  }
  const used = Math.max(0, Number(old && old.used) || 0);
  if (capacity > 0 && capacity < used) throw failure(409, '이미 사용한 수량보다 적게 설정할 수 없습니다.');
  const booth = old || { id: nextId('booth') };
  Object.assign(booth, {
    id: String(booth.id),
    name,
    zone,
    status,
    capacity,
    limit,
    used,
    startsAt,
    endsAt,
    ...(old && !Object.hasOwn(old, 'ticketKind') && ticketKind === 'NONE' && !Object.hasOwn(input, 'ticketKind')
      ? {} : { ticketKind, ticketQty }),
  });
  if (authMode) booth.authMode = authMode;
  else delete booth.authMode;
  if (stampImage === null) delete booth.stampImage;
  else if (stampImage) booth.stampImage = stampImage;
  if (!old) workspace.booths.push(booth);
  const result = structuredClone(booth);
  // New guarded editors must be able to confirm what was saved without
  // exposing arbitrary malformed JSON or misreading it as a missing field.
  // Existing clients retain the original result shape and saved raw values.
  if (input.expectedBooth !== undefined) {
    result.startsAt = operatorBoothTime(booth.startsAt);
    result.endsAt = operatorBoothTime(booth.endsAt);
  }
  return { status: old ? 200 : 201, body: { booth: result } };
}

// Removes the booth from the event: the attendee board, the booth map and staff duty lose it at once.
// Visits already made stay (stamps earned, ticket balance and prizes are history), and the booth itself
// moves to `removedBooths` so those visits can still be traced to a name.
async function deleteBooth(client, event, workspace, input, now) {
  const id = clean(input.id, 120);
  const booth = list(workspace.booths).find((item) => item && String(item.id) === id);
  if (!booth) throw failure(404, '부스를 찾을 수 없습니다. 이미 삭제됐을 수 있습니다.', 'id');
  if (input.expectedName !== undefined && String(booth.name || '') !== String(input.expectedName)) {
    throw failure(409, '부스 정보가 변경되었습니다. 최신 내용을 확인한 뒤 다시 삭제하세요.', undefined, 'BOOTH_CHANGED');
  }
  workspace.booths = workspace.booths.filter((item) => item !== booth);
  workspace.removedBooths = [...list(workspace.removedBooths), { ...booth, deletedAt: now }];
  // A saved map position of a missing booth would refuse the next publish.
  for (const map of [object(workspace.boothMap).draft, object(workspace.boothMap).published]) {
    if (map && Array.isArray(map.points)) map.points = map.points.filter((point) => !(point && String(point.boothId) === id));
  }
  await client.query(
    `UPDATE staff_assignments SET active = false
     WHERE event_id = $1 AND type = 'BOOTH' AND target_id = $2 AND active = true`,
    [event.id, id]
  );
  workspace.assignments = list(workspace.assignments).filter((item) => !(item && item.type === 'BOOTH' && String(item.targetId) === id));
  return { body: { deleted: id }, auditDetail: clean(`${booth.name || id}`, 300) };
}

function setBoothMode(workspace, input) {
  if (activeVisits(workspace).length) throw failure(409, '인증 기록이 있어 방식을 변경할 수 없습니다.', undefined, 'BOOTH_VISITS_EXIST');
  const mode = clean(input.mode, 12).toUpperCase();
  if (!['SELF', 'STAFF'].includes(mode) || input.acknowledge !== true) {
    throw failure(400, '인증 방식과 QR 스캔 방향을 확인하세요.');
  }
  workspace.stampMode = mode;
  return { body: { stampMode: mode } };
}

function reviewedBoothModeRequest(input) {
  const expectedMode = input.expectedMode, mode = input.mode;
  if (!['SELF', 'STAFF'].includes(expectedMode) || !['SELF', 'STAFF'].includes(mode) ||
      mode === expectedMode || input.acknowledge !== true) {
    throw failure(400, '현재 인증 방식과 바꿀 방식, QR 스캔 방향을 확인하세요.');
  }
  return { expectedMode, mode, proof: ticketHash(JSON.stringify([expectedMode, mode, true])) };
}

// A local timestamp without an offset is not a specific instant. Interpreting
// it in the server's timezone makes the same booth open or close when the
// process moves to another machine. Unknown legacy values must be reviewed,
// not silently guessed. Missing values still mean no boundary.
function boothScheduleTime(value) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') return NaN;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?(Z|[+-]\d{2}:?\d{2})$/i.exec(value);
  if (!match) return NaN;
  const [, yearText, monthText, dayText, hourText, minuteText, secondText] = match;
  const offset = match[8];
  if (offset.toUpperCase() !== 'Z') {
    const digits = offset.slice(1).replace(':', '');
    const hours = Number(digits.slice(0, 2)), minutes = Number(digits.slice(2));
    if (hours > 14 || minutes > 59 || (hours === 14 && minutes !== 0)) return NaN;
  }
  const year = Number(yearText), month = Number(monthText), day = Number(dayText);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (month < 1 || month > 12 || day < 1 || day > days[month - 1] ||
      Number(hourText) > 23 || Number(minuteText) > 59 || (secondText && Number(secondText) > 59)) return NaN;
  return Date.parse(value);
}

// Why a booth cannot take a visit right now. `reason` is the stable machine word the attendee screen maps
// to a message (ended/sold out/closed vs. not started vs. bad hours); `message` is the operator-facing text.
function boothUnavailability(booth, current) {
  if (booth.status !== 'OPEN') {
    return booth.status === 'CLOSED'
      ? { reason: 'CLOSED', message: '종료된 부스입니다.' }
      : { reason: 'WAITING', message: '지금은 운영 대기 중인 부스입니다.' };
  }
  const startsAt = boothScheduleTime(booth.startsAt);
  const endsAt = boothScheduleTime(booth.endsAt);
  if ((startsAt !== null && !Number.isFinite(startsAt)) || (endsAt !== null && !Number.isFinite(endsAt)) ||
      (startsAt !== null && endsAt !== null && startsAt >= endsAt)) {
    return { reason: 'INVALID_HOURS', message: '부스 운영 시간을 확인해 주세요.' };
  }
  if (startsAt !== null && current < startsAt) return { reason: 'NOT_STARTED', message: '부스 운영 시간이 아닙니다.' };
  if (endsAt !== null && current > endsAt) return { reason: 'ENDED', message: '부스 운영 시간이 아닙니다.' };
  const capacity = Number(booth.capacity) || 0;
  if (capacity > 0 && Number(booth.used || 0) >= capacity) return { reason: 'SOLD_OUT', message: '부스 수량이 모두 소진되었습니다.' };
  return null;
}

function boothUnavailableMessage(booth, current) {
  const unavailable = boothUnavailability(booth, current);
  return unavailable ? unavailable.message : null;
}

// 이용권: a booth either leaves the balance alone (NONE, every booth
// saved before this feature), grants `ticketQty` (INCREASE) or spends it
// (DECREASE). The balance is derived, never stored: the event's starting
// amount plus the signed `delta` snapshotted on each active visit, so it
// cannot drift from the history and a correction restores it by itself.
function boothTicketKind(booth) {
  return booth && (booth.ticketKind === 'INCREASE' || booth.ticketKind === 'DECREASE') ? booth.ticketKind : 'NONE';
}

function boothTicketQty(booth) {
  const qty = Number(booth && booth.ticketQty);
  return Number.isInteger(qty) && qty >= 1 && qty <= 99 ? qty : 1;
}

function ticketInitialOf(workspace) {
  const initial = Number(workspace.ticketInitial);
  return Number.isInteger(initial) && initial >= 0 && initial <= 999 ? initial : 0;
}

function ticketBalanceOf(workspace, participantId, { initial = ticketInitialOf(workspace), skipVisit = null } = {}) {
  let balance = initial;
  for (const visit of activeVisits(workspace)) {
    if (!visit || visit === skipVisit || String(visit.participantId) !== String(participantId)) continue;
    const delta = Number(visit.delta);
    if (Number.isInteger(delta)) balance += delta;
  }
  return balance;
}

function boothVisitLimit(booth) {
  return Math.max(1, Number(booth.limit) || 1);
}

function visitBooth(workspace, event, actor, input, assignment, now, commandId, guestTicketToken) {
  if (String(event.stage || '').toUpperCase() !== 'LIVE' || !list(event.features).includes('stamp')) {
    throw failure(409, '현재 스탬프 인증을 진행하지 않습니다.', undefined, 'BOOTH_UNAVAILABLE');
  }
  let boothId;
  if (guestTicketToken) {
    const prefix = `ET:BOOTH:${event.id}:`;
    const code = clean(input.code, 512);
    if (!code.startsWith(prefix)) throw failure(400, '이 행사의 부스 QR이 아닙니다.');
    boothId = code.slice(prefix.length);
  } else {
    boothId = clean(input.boothId || input.targetId, 120);
  }
  const booth = list(workspace.booths).find((item) => item && String(item.id) === boothId);
  if (!booth) throw failure(404, '부스를 찾을 수 없습니다.', undefined, 'BOOTH_UNAVAILABLE');
  // The booth's own 인증 방식 wins over the event default (booth.authMode), checked once the booth is known.
  const modeOfBooth = boothAuthMode(workspace, booth);
  if (guestTicketToken && modeOfBooth !== 'SELF') throw failure(409, '스태프가 티켓을 확인하는 방식입니다. 본인의 티켓을 제시하세요.', undefined, 'BOOTH_MODE_CHANGED');
  if (!guestTicketToken && modeOfBooth !== 'STAFF') throw failure(409, '참가자가 부스 QR을 스캔하는 방식입니다.', undefined, 'BOOTH_MODE_CHANGED');
  if (assignment && (assignment.type !== 'BOOTH' || assignment.targetId !== boothId)) {
    throw failure(403, '배정된 부스만 처리할 수 있습니다.');
  }
  const token = guestTicketToken || ticketCode(input.ticket);
  if (!token) throw failure(400, '참가자 티켓을 입력하세요.', 'ticket');
  const person = findTicket(workspace, token);
  if (!person) throw failure(404, '부스 또는 참가자 티켓을 확인하세요.');
  if (person.revoked === true || person.cancelled === true || String(person.status || '').toUpperCase() !== 'APPROVED') {
    throw failure(409, '사용할 수 없는 참가자 티켓입니다.');
  }
  const expiresAt = Date.parse(person.ticketExpiresAt);
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) throw failure(409, '티켓이 만료되었습니다.');
  if (!['FREE', 'PAID'].includes(String(person.paymentStatus || '').toUpperCase())) {
    throw failure(409, '결제가 완료된 참가자만 이용할 수 있습니다.');
  }
  if (person.inside !== true) throw failure(409, '행사 입장 후 부스를 이용할 수 있습니다.');
  const current = Date.now();
  const unavailable = boothUnavailability(booth, current);
  if (unavailable) throw failure(409, unavailable.message, undefined, 'BOOTH_UNAVAILABLE', { reason: unavailable.reason });
  const ticketKind = boothTicketKind(booth);
  const ticketQty = boothTicketQty(booth);
  const balanceBefore = ticketBalanceOf(workspace, person.id);
  const visitsByBooth = new Map();
  for (const visit of activeVisits(workspace)) {
    if (!visit || String(visit.participantId) !== String(person.id)) continue;
    const id = String(visit.boothId);
    visitsByBooth.set(id, (visitsByBooth.get(id) || 0) + 1);
  }
  // Every booth, also one that takes tickets, is used up to its own 1인 횟수 (owner 2026-12-23): one use is one stamp.
  if ((visitsByBooth.get(boothId) || 0) >= boothVisitLimit(booth)) {
    if (!guestTicketToken) {
      throw failure(409, '이 참가자는 이 부스의 인증 횟수를 모두 사용했습니다.', undefined, 'BOOTH_LIMIT_REACHED');
    }
    const alternatives = list(workspace.booths).filter((item) =>
      item && item.id != null && String(item.id) !== '' && String(item.id) !== boothId &&
      !boothUnavailableMessage(item, current) &&
      (boothTicketKind(item) !== 'DECREASE' || balanceBefore >= boothTicketQty(item)) &&
      (visitsByBooth.get(String(item.id)) || 0) < boothVisitLimit(item)
    ).length;
    const nextStep = alternatives
      ? `지금 인증할 수 있는 다른 부스는 ${alternatives}곳입니다.`
      : '지금 인증할 수 있는 다른 부스가 없습니다.';
    throw failure(409, `이 부스의 인증 횟수를 모두 사용했습니다. ${nextStep}`, undefined, 'BOOTH_LIMIT_REACHED');
  }
  // The balance is read after the event row lock, so two requests for the
  // last ticket serialize and exactly one succeeds. A refusal writes nothing.
  if (ticketKind === 'DECREASE' && balanceBefore < ticketQty) {
    throw failure(409, '이용권이 부족합니다. 체험 부스에서 이용권을 받아 오세요.', undefined, 'TICKET_INSUFFICIENT');
  }

  booth.used = Math.max(0, Number(booth.used) || 0) + 1;
  const delta = ticketKind === 'INCREASE' ? ticketQty : ticketKind === 'DECREASE' ? -ticketQty : 0;
  const ticketFields = ticketKind === 'NONE' ? {} : { delta, balanceAfter: balanceBefore + delta };
  const row = {
    id: commandId,
    boothId,
    participantId: String(person.id),
    name: String(person.name || ''),
    actor: String(actor.id),
    at: now,
    mode: modeOfBooth,
    ...ticketFields,
  };
  workspace.visits.unshift(row);
  const goal = stampGoalReward(workspace, event, person, now);
  return { status: 201, body: { name: String(person.name || ''), booth: String(booth.name || ''),
    visitId: commandId, boothId, participantId: String(person.id), ...ticketFields,
    ...(goal ? { stampGoal: goal } : {}) } };
}

// A corrected (wrongly scanned) visit stays in the record but no longer counts:
// not toward a booth's limit, the stamp goal, or the booth-mode lock.
function activeVisits(workspace) {
  return list(workspace.visits).filter((visit) => visit && visit.corrected !== true);
}

// Per-event stamp-tour goal: collect stamps at `count` different booths and
// earn one on-site prize. Absent or malformed means no goal (the default).
// `enabled: false` (2026-12-28 owner: 켜기·끄기) keeps the count and prize but acts as no goal.
function stampGoalOf(workspace, { evenOff = false } = {}) {
  const goal = object(workspace.stampGoal);
  if (goal.enabled === false && !evenOff) return null;
  const count = Number(goal.count);
  const prize = clean(goal.prize, 80);
  return Number.isSafeInteger(count) && count >= 1 && count <= 100 && prize ? { count, prize } : null;
}

function stampedBooths(workspace, participantId) {
  return new Set(activeVisits(workspace).filter((visit) => String(visit.participantId) === String(participantId))
    .map((visit) => String(visit.boothId))).size;
}

// Mint the completion prize in the same transaction as the visit (or goal
// save) that reaches the goal. One per person under a fixed id, so a retry or
// a later stamp never mints twice. Only a prize cancelled BY A CORRECTION comes
// back when the goal holds again; a manager's own 경품 취소 stays cancelled.
function stampGoalReward(workspace, event, person, now) {
  const goal = stampGoalOf(workspace);
  if (!goal || !list(event.features).includes('reward')) return null;
  const stamped = stampedBooths(workspace, person.id);
  if (stamped < goal.count) return { reached: false, stamped, count: goal.count };
  if (!Array.isArray(workspace.rewards)) workspace.rewards = [];
  const id = `stampgoal-${person.id}`;
  const existing = workspace.rewards.find((item) => item && item.id === id);
  if (existing && !(existing.status === 'CANCELLED' && existing.cancelledBy === 'correction')) {
    return { reached: true, stamped, count: goal.count, prize: String(existing.name || goal.prize), minted: false };
  }
  if (existing) {
    existing.status = 'READY';
    existing.name = goal.prize;
    existing.source = { kind: 'stamp', count: goal.count };
    existing.at = now;
    existing.reissuedAt = now;
    delete existing.cancelReason;
    delete existing.cancelledBy;
    delete existing.goalInvalidated;
  } else {
    workspace.rewards.push({ id, participantId: String(person.id), name: goal.prize, method: 'ONSITE', status: 'READY', at: now,
      code: '', claim: null, source: { kind: 'stamp', count: goal.count } });
  }
  return { reached: true, stamped, count: goal.count, prize: goal.prize, minted: true };
}

function saveStampGoal(workspace, event, input) {
  if (!list(event.features).includes('stamp')) throw failure(409, '부스를 쓰지 않는 행사입니다. 부스 설정에서 「부스 사용」을 켜세요.');
  if (Object.hasOwn(input, 'ticketInitial')) {
    const initial = Number(input.ticketInitial);
    if (!Number.isInteger(initial) || initial < 0 || initial > 999) throw failure(400, '시작 이용권은 0~999장의 정수로 입력하세요.', 'ticketInitial');
    // Lowering the starting amount must not push anyone below zero.
    if (list(workspace.participants).some((person) => person && person.id !== undefined &&
        ticketBalanceOf(workspace, person.id, { initial }) < 0)) {
      throw failure(409, '이미 사용한 이용권보다 적게 설정할 수 없습니다.', 'ticketInitial', 'TICKET_INITIAL_TOO_LOW');
    }
    workspace.ticketInitial = initial;
    // A call that only carries the starting amount leaves the goal alone.
    if (!Object.hasOwn(input, 'prize') && !Object.hasOwn(input, 'count')) {
      return { body: { ticketInitial: initial } };
    }
  }
  // The starting amount is independent of the goal: it is echoed whenever it was part of the request.
  const echoInitial = Object.hasOwn(input, 'ticketInitial') ? { ticketInitial: workspace.ticketInitial } : {};
  if (input.enabled !== undefined && typeof input.enabled !== 'boolean') throw failure(400, '완주 경품 켜기·끄기를 확인하세요.', 'enabled');
  const prize = clean(input.prize, 80);
  if (!prize && input.enabled === true) throw failure(400, '완주 경품 이름을 입력하세요.', 'prize');
  if (!prize) {
    delete workspace.stampGoal;
    return { body: { stampGoal: null, ...echoInitial } };
  }
  const count = Number(input.count);
  if (!Number.isSafeInteger(count) || count < 1 || count > 100) throw failure(400, '완주 기준은 1~100곳으로 입력하세요.', 'count');
  workspace.stampGoal = { count, prize, ...(input.enabled === false ? { enabled: false } : {}) };
  // A goal set or lowered mid-event pays out to everyone who already meets it,
  // in this same transaction: their phones would otherwise say 완주 with no prize.
  let minted = 0;
  const now = new Date().toISOString();
  for (const person of list(workspace.participants)) {
    if (!person || person.id === undefined || person.status !== 'APPROVED' || person.cancelled === true) continue;
    if (stampGoalReward(workspace, event, person, now)?.minted) minted += 1;
  }
  return { body: { stampGoal: { ...workspace.stampGoal }, rewardEnabled: list(event.features).includes('reward'), minted, ...echoInitial } };
}

// A wrongly scanned stamp is corrected, not deleted: the row keeps who and
// when, plus who corrected it and why. Its booth stock comes back, and a
// completion prize that no longer holds is cancelled unless already handed over.
function correctVisit(workspace, event, actor, input, now) {
  if (!list(event.features).includes('stamp')) throw failure(409, '부스를 쓰지 않는 행사입니다. 부스 설정에서 「부스 사용」을 켜세요.');
  const reason = clean(input.reason, 200);
  if (!reason) throw failure(400, '정정 사유를 입력하세요.', 'reason');
  const visit = list(workspace.visits).find((item) => item && String(item.id) === clean(input.visitId, 160));
  if (!visit) throw failure(404, '부스 인증 기록을 찾을 수 없습니다.', 'visitId');
  if (visit.corrected === true) throw failure(409, '이미 정정한 인증입니다.', undefined, 'VISIT_ALREADY_CORRECTED');
  // Taking back tickets that were already spent would leave a negative
  // balance. A spend correction is a refund and always allowed.
  if (Number(visit.delta) > 0 && ticketBalanceOf(workspace, visit.participantId, { skipVisit: visit }) < 0) {
    throw failure(409, '이 이용권으로 이미 사용한 기록을 먼저 정정하세요.', undefined, 'TICKET_BALANCE_WOULD_GO_NEGATIVE');
  }
  visit.corrected = true;
  visit.correction = { at: now, actor: String(actor.id), reason };
  const booth = list(workspace.booths).find((item) => item && String(item.id) === String(visit.boothId));
  if (booth) booth.used = Math.max(0, (Number(booth.used) || 0) - 1);
  const body = { visitId: String(visit.id), boothId: String(visit.boothId), participantId: String(visit.participantId) };
  // A prize already waiting is taken back by the count it was given for, also while the goal is switched off. A goal
  // raised since then takes nothing from who had earned it, and one lowered since then counts for them too.
  const goal = stampGoalOf(workspace, { evenOff: true });
  const reward = list(workspace.rewards).find((item) => item && item.id === `stampgoal-${visit.participantId}`);
  const needed = Math.min(...[reward?.source?.count, goal?.count].map(Number).filter((count) => count > 0));
  if (reward && Number.isFinite(needed) && stampedBooths(workspace, visit.participantId) < needed) {
    if (reward.status === 'READY') {
      reward.status = 'CANCELLED';
      reward.cancelledBy = 'correction';
      reward.cancelReason = '스탬프 정정으로 완주 기준에 못 미침';
      body.rewardCancelled = true;
    } else if (reward.status === 'RECEIVED') {
      // Already handed over: the operator recovers it by hand. Mark it so a
      // later 수령 취소 cancels it instead of making it claimable again.
      reward.goalInvalidated = true;
      body.rewardReceived = true;
    }
  }
  return { body };
}

function appendAudit(workspace, event, account, command, input, commandId, now, reconciliation, reentry, detail) {
  if (!Array.isArray(workspace.audit)) workspace.audit = [];
  workspace.audit.unshift({
    id: commandId,
    type: command,
    actor: String(account.id),
    at: now,
    detail: detail !== undefined ? detail : reentry ? reentry.reason : clean(input.reason || input.name || input.title, 300),
    eventId: event.id,
    ...(reconciliation ? { reconciliation } : {}),
    ...(reentry ? { reentryOverride: { participantId: reentry.participantId, participantName: reentry.participantName } } : {}),
  });
}

// Write-through projection of the check history (see 005_checkin-records).
// Runs in the SAME transaction as the workspace update, so the JSONB checks
// array (still the read authority) and checkin_records cannot drift. Reads
// stay on the workspace until the report path is switched over deliberately.
async function projectCheckinRecord(client, eventId, row) {
  await client.query(
    `INSERT INTO checkin_records
       (id, event_id, participant_id, name, action, desk_id, actor_id, at,
        before_inside, before_ever_in, corrected, desk_name, source, import_batch_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7,
             COALESCE(NULLIF($8, '')::timestamptz, now()), $9, $10, $11, $12, $13, $14)
     ON CONFLICT (id) DO NOTHING`,
    [
      String(row.id),
      String(eventId),
      String(row.participantId),
      String(row.name || ''),
      String(row.action),
      String(row.deskId || ''),
      row.actor ? String(row.actor) : null,
      String(row.at || ''),
      Boolean(row.before && row.before.inside),
      Boolean(row.before && row.before.everIn),
      row.corrected === true,
      String(row.deskName || ''),
      row.source ? String(row.source) : null,
      row.importBatchId ? String(row.importBatchId) : null,
    ]
  );
}

// One statement for a whole import: row-by-row inserts of 5,000 rows would hold
// the event lock for seconds.
async function projectCheckinRecords(client, eventId, rows) {
  if (!rows.length) return;
  const col = (pick) => rows.map(pick);
  await client.query(
    `INSERT INTO checkin_records
       (id, event_id, participant_id, name, action, desk_id, actor_id, at,
        before_inside, before_ever_in, corrected, desk_name, source, import_batch_id)
     SELECT * FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::timestamptz[],
                          $9::boolean[], $10::boolean[], $11::boolean[], $12::text[], $13::text[], $14::text[])
     ON CONFLICT (id) DO NOTHING`,
    [
      col((row) => String(row.id)), col(() => String(eventId)), col((row) => String(row.participantId)),
      col((row) => String(row.name || '')), col((row) => String(row.action)), col((row) => String(row.deskId || '')),
      col((row) => (row.actor ? String(row.actor) : null)), col((row) => String(row.at)),
      col((row) => Boolean(row.before && row.before.inside)), col((row) => Boolean(row.before && row.before.everIn)),
      col((row) => row.corrected === true), col((row) => String(row.deskName || '')),
      col((row) => (row.source ? String(row.source) : null)), col((row) => (row.importBatchId ? String(row.importBatchId) : null)),
    ]
  );
}

async function markCheckinCorrected(client, eventId, check) {
  const updated = await client.query(
    'UPDATE checkin_records SET corrected = true WHERE id = $1',
    [String(check.id)]
  );
  // A check written straight to the workspace (fixtures, pre-projection
  // data missed by backfill) still gets its row rather than going missing.
  if (!updated.rowCount) await projectCheckinRecord(client, eventId, check);
}

function createOperationsCommands(database) {
  async function execute({ eventId, commandId: rawId, command, payload, account, assignmentId, ticketToken: rawTicketToken }) {
    if (!COMMANDS.has(command)) throw failure(400, '지원하지 않는 현장 운영 작업입니다.', 'command');
    const id = commandIdentifier(rawId);
    const ticketToken = command === 'booth.visit' ? clean(rawTicketToken, 2048) : '';
    const guest = !account && !!ticketToken;
    if ((!account || !account.id) && !guest) throw failure(401, '로그인이 필요합니다');

    // Set once the request is authorised and is not a receipt replay: only then
    // does a rejected desk action count as a failed attempt (W02-C).
    let attemptSubjectInfo = null;
    try {
    const run = () => database.transaction(async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [id]);
      const row = await lockEvent(client, eventId);
      if (!row) throw failure(404, '요청한 행사를 찾을 수 없습니다.');
      const event = normalizeEvent(row);
      const workspace = normalizeWorkspace(row.workspace_payload);
      workspace.assignments = await currentAssignments(client, event.id);
      const guestPerson = guest ? activeParticipant(workspace, ticketToken) : null;
      const operationActor = guest ? { id: guestPerson.id } : account;
      // Scope boundary pre-receipt; grant verdicts post-receipt (see
      // authorizeGrants): a committed write retried after a permission change
      // still replays.
      let opScope = null;
      if (!guest) {
        const { resolveEventAuthority } = require('../tenancy');
        try {
          opScope = await resolveEventAuthority(client, account, event.id);
        } catch (error) {
          if (!error.status) throw error; // 거절에는 늘 번호가 있다. 데이터베이스가 낸 오류를 권한 탓으로 돌리지 않는다.
          throw failure(error.status, error.message || '권한을 확인하세요', undefined, error.code);
        }
      }
      const authorized = guest
        ? { role: 'GUEST', assignment: null, orgId: null }
        : { role: null, assignment: null, orgId: opScope.orgId, deferred: opScope };

      // Read-only: authorized like a write, but nothing is stored, no receipt
      // is left and the same command id may be reused.
      if (command === 'check.import-preview') {
        await authorizeGrants(client, event, workspace, account, command, assignmentId, authorized.deferred);
        ensureNotArchived(event);
        const sources = attendanceSourceAvailability(row.workspace_payload);
        if (!sources.participants || !sources.checks) {
          throw failure(409, '참가자 명단 또는 출입 기록을 확인할 수 없어 처리하지 않았습니다. 현장 책임자에게 문의하세요.', undefined, 'CHECK_SOURCE_UNAVAILABLE');
        }
        const previewed = checkinImport.preview(workspace, event, object(payload), Date.now());
        return { status: 200, body: previewed.body, replayed: false };
      }

      const receiptResult = await client.query(
        'SELECT event_id, actor_id, org_id, result FROM command_receipts WHERE command_id = $1 LIMIT 1',
        [id]
      );
      const receipt = receiptResult.rows[0];
      if (receipt) {
        const { checkReceiptScope } = require('../tenancy');
        const receiptScope = guest ? event.orgId : authorized.orgId;
        try {
          checkReceiptScope(receipt, receiptScope || undefined);
        } catch (scopeError) {
          throw failure(409, '같은 작업이 이미 다른 내용으로 처리되었습니다. 화면을 새로 고쳐 결과를 확인하세요.', undefined, scopeError.code);
        }
      }
      const pendingInput = object(payload);
      const pendingTicket = command === 'check.scan' ? ticketCode(pendingInput.ticket) : '';
      const pendingParticipantId = ['check.reviewed-exit', 'check.reconcile'].includes(command)
        ? clean(pendingInput.participantId, 120) || null
        : command === 'check.scan' && !pendingTicket
        ? clean(pendingInput.participantId, 120) || null
        : null;
      const scanAssignmentId = command === 'check.scan' && assignmentId != null ? String(assignmentId) : null;
      const boothAssignmentId = command === 'booth.visit' && assignmentId != null ? String(assignmentId) : null;
      const rewardAssignmentId = (command === 'reward.lookup' || command === 'reward.collect') && assignmentId != null ? String(assignmentId) : null;
      if (receipt) {
        if (!commandReceiptMatches(receipt, {
          eventId: event.id,
          actorId: guest ? null : account.id,
          command,
          ticketToken: guest ? ticketToken : null,
          participantId: pendingParticipantId,
        })) {
          throw failure(409, '같은 작업이 이미 다른 내용으로 처리되었습니다. 화면을 새로 고쳐 결과를 확인하세요.');
        }
        const stored = object(receipt.result);
        if (ARRIVAL_COMMANDS.has(command) && stored.arrivalProof !== arrivalProof(command, pendingInput)) {
          throw failure(409, '이전 도착 요청의 대상이나 내용이 다릅니다. 목록을 다시 확인하세요.', undefined, 'ARRIVAL_RECEIPT_MISMATCH');
        }
        if (command === 'check.reviewed-exit' && stored.exitRequestProof !== reviewedExitRequest(pendingInput).proof) {
          throw failure(409, '이전 퇴장 확인 요청의 대상이나 내용이 다릅니다. 현장 기록을 확인하세요.', undefined, 'REVIEWED_EXIT_RECEIPT_MISMATCH');
        }
        if (command === 'check.reconcile' && stored.reconciliationProof !== reconciliationRequest(pendingInput).proof) {
          throw failure(409, '이전 출입 확인 요청의 대상이나 내용이 다릅니다. 현장 기록을 확인하세요.', undefined, 'ATTENDANCE_RECONCILIATION_RECEIPT_MISMATCH');
        }
        if (command === 'check.import-apply' && stored.importProof !== checkinImport.applyProof(event.id, pendingInput)) {
          throw failure(409, '같은 등록 요청이 이미 다른 파일로 처리되었습니다. 화면을 새로 고쳐 결과를 확인하세요.', undefined, 'IMPORT_RECEIPT_MISMATCH');
        }
        if (command === 'booth.mode-reviewed' && stored.boothModeProof !== reviewedBoothModeRequest(pendingInput).proof) {
          throw failure(409, '이전 인증 방식 변경 요청의 내용이 다릅니다. 기존 요청을 확인하세요.', undefined, 'BOOTH_MODE_RECEIPT_MISMATCH');
        }
        if (command === 'check.scan' && !scanRequestMatches(stored, workspace, {
          id, input: pendingInput, assignmentId: scanAssignmentId, ticket: pendingTicket,
        })) throw failure(409, '이전 요청의 티켓 또는 출입구가 다릅니다. 현장 기록을 확인하세요.');
        if (command === 'booth.visit' && !boothRequestMatches(stored, workspace, {
          id, eventId: event.id, actorId: guest ? null : account.id, input: pendingInput,
          assignmentId: boothAssignmentId, ticketToken, guest,
        })) throw failure(409, '이전 요청의 참가자 또는 부스가 다르거나 확인할 수 없습니다. 현장 기록을 확인하세요.', undefined, 'BOOTH_RECEIPT_MISMATCH');
        if ((command === 'reward.lookup' || command === 'reward.collect') && !rewardRequestMatches(stored, workspace, {
          command, input: pendingInput, assignmentId: rewardAssignmentId, actorId: account.id,
        })) throw failure(409, '이전 경품 요청의 대상이나 업무를 확인할 수 없습니다. 경품 내역을 확인하세요.', undefined, 'REWARD_RECEIPT_MISMATCH');
        const body = structuredClone(stored.response);
        if ((command === 'reward.lookup' || command === 'reward.collect') && !Object.hasOwn(stored, 'rewardRequest')) {
          // Only legacy receipts whose stored proof identifies the same
          // target and assignment reach this point.
          body.rewardRequestVersion = 1;
        }
        if (command === 'booth.visit' && !Object.hasOwn(stored, 'boothRequest')) {
          // Only proven legacy SELF / unassigned operator visits reach here.
          // Supply their identifiers from the matched durable record without
          // changing the original receipt or guessing an old assignment.
          const visit = list(workspace.visits).find((item) => item && String(item.id) === id);
          body.visitId = id;
          body.boothId = String(visit.boothId);
          body.participantId = String(visit.participantId);
        }
        if (command === 'check.scan') {
          body.checkId = id;
          const sources = attendanceSourceAvailability(row.workspace_payload);
          const recordStatus = sources.participants && sources.checks
            ? scanReplayStatus(workspace, id, body.id) : 'UNAVAILABLE';
          if (recordStatus) body.recordStatus = recordStatus;
        }
        return { status: 200, body, replayed: true };
      }

      const granted = guest
        ? authorized
        : await authorizeGrants(client, event, workspace, account, command, assignmentId, authorized.deferred);
      Object.assign(authorized, granted);

      const input = pendingInput;
      const now = new Date().toISOString();
      const workspaceBefore = structuredClone(workspace);
      if (!guest && ATTEMPT_COMMANDS.has(command)) attemptSubjectInfo = attemptSubject(command, workspaceBefore, input, id);
      ensureNotArchived(event);
      if (['check.scan', 'check.correct', 'check.reviewed-exit', 'check.reconcile', 'check.import-preview', 'check.import-apply', 'arrival.record', 'arrival.handover'].includes(command)) {
        const sources = attendanceSourceAvailability(row.workspace_payload);
        if (!sources.participants || !sources.checks) {
          throw failure(409, '참가자 명단 또는 출입 기록을 확인할 수 없어 처리하지 않았습니다. 현장 책임자에게 문의하세요.', undefined, 'CHECK_SOURCE_UNAVAILABLE');
        }
      }
      let result;
      let scanRequest = null;
      let boothRequest = null;
      let exitRequestProof = null;
      let reconciliationProof = null;
      let boothModeProof = null;
      let importProof = null;
      switch (command) {
        case 'desk.save':
          result = updateDesk(workspace, input);
          break;
        case 'desk.set-open':
          result = setDeskOpen(workspace, input);
          break;
        case 'desk.delete':
          result = await deleteDesks(client, event, workspace, input, now);
          break;
        case 'desk.duplicate':
          result = duplicateDesk(workspace, input);
          break;
        case 'check.import-apply': {
          const imported = checkinImport.apply(workspace, event, account, input, Date.parse(now), id);
          await projectCheckinRecords(client, event.id, imported.rows);
          importProof = imported.proof;
          result = { body: imported.body, auditDetail: imported.auditDetail };
          break;
        }
        case 'staff.assign':
          result = await assignStaff(client, event, workspace, input);
          break;
        case 'staff.unassign':
          result = await revokeStaff(client, event, workspace, input);
          break;
        case 'check.scan': {
          const canApprove = guest ? false : await canApproveParticipants(client, event, account, authorized.role);
          const scanResult = scan(workspace, event, account, input, authorized.assignment, { canApprove });
          scanResult.row.id = id;
          scanResult.row.at = now;
          workspace.checks.unshift(scanResult.row);
          await projectCheckinRecord(client, event.id, scanResult.row);
          if (scanResult.row.action === 'IN') closeArrivals(workspace, scanResult.row.participantId, { checkId: id, now });
          result = { body: { ...scanResult.body, checkId: id } };
          scanRequest = { deskId: scanResult.row.deskId, assignmentId: scanAssignmentId, ticketHash: ticketHash(pendingTicket) };
          if (pendingParticipantId && Object.hasOwn(input, 'expectedIdentity')) {
            scanRequest.manualIdentityHash = manualIdentityHash(input.expectedIdentity);
          }
          if (scanResult.row.action === 'OUT' && list(event.features).includes('reward')) {
            result.rewardPerson = scanResult.person;
          }
          break;
        }
        case 'check.correct':
          result = correctCheck(workspace, event, account, input, authorized.assignment, now, id);
          await markCheckinCorrected(client, event.id, result.body.check);
          break;
        case 'check.reviewed-exit': {
          const reviewed = reviewedExit(workspace, event, account, input, now, id);
          await projectCheckinRecord(client, event.id, reviewed.row);
          exitRequestProof = reviewed.proof;
          result = { body: reviewed.body };
          break;
        }
        case 'check.reconcile': {
          const original = object(row.workspace_payload);
          if (Object.hasOwn(original, 'audit') && !Array.isArray(original.audit)) {
            throw failure(409, '출입 확인 내역을 보존할 수 없습니다. 행사 기록을 먼저 확인하세요.', undefined, 'ATTENDANCE_RECONCILIATION_CHANGED');
          }
          const reconciled = reconcileAttendance(workspace, event, input, id);
          reconciliationProof = reconciled.proof;
          result = { body: reconciled.body, reconciliationAudit: reconciled.audit };
          break;
        }
        case 'booth.delete':
          result = await deleteBooth(client, event, workspace, input, now);
          break;
        case 'booth.save': {
          // Same file contract as the venue map: an uploaded file of this event, or null to remove.
          let stampImage;
          if (Object.hasOwn(input, 'stampImage')) {
            stampImage = input.stampImage === null ? null : await resolveStoredFile(client, input.stampImage, {
              eventId: event.id, contentTypes: ['image/png', 'image/jpeg'], maxBytes: 499999, operatorOnly: true,
            });
          }
          result = updateBooth(workspace, event, input, stampImage);
          break;
        }
        case 'booth.mode':
        case 'booth.mode-reviewed': {
          if (!list(event.features).includes('stamp')) throw failure(409, '부스를 쓰지 않는 행사입니다. 부스 설정에서 「부스 사용」을 켜세요.');
          const original = object(row.workspace_payload);
          if (Object.hasOwn(original, 'visits') && !Array.isArray(original.visits)) {
            throw failure(409, '부스 인증 기록을 확인할 수 없습니다. 조직 관리자에게 문의하세요.', undefined, 'BOOTH_VISITS_UNAVAILABLE');
          }
          if (!['STAFF', 'SELF'].includes(workspace.stampMode)) {
            throw failure(409, '현재 부스 인증 방식을 확인할 수 없습니다. 조직 관리자에게 문의하세요.', undefined, 'BOOTH_MODE_UNAVAILABLE');
          }
          const reviewed = command === 'booth.mode-reviewed' ? reviewedBoothModeRequest(input) : null;
          if (reviewed && reviewed.expectedMode !== workspace.stampMode) {
            throw failure(409, '인증 방식이 변경되었습니다. 최신 상태를 확인하고 다시 선택하세요.', undefined, 'BOOTH_MODE_CHANGED');
          }
          result = setBoothMode(workspace, input);
          if (reviewed) { boothModeProof = reviewed.proof; result.body.previousMode = reviewed.expectedMode; }
          break;
        }
        case 'booth.visit':
          result = visitBooth(
            workspace, event, operationActor, input, authorized.assignment, now, id, guest ? ticketToken : ''
          );
          boothRequest = { boothId: result.body.boothId, assignmentId: boothAssignmentId,
            ticketHash: ticketHash(guest ? ticketToken : ticketCode(input.ticket)), mode: guest ? 'SELF' : 'STAFF' };
          break;
        case 'stamp.goal.save':
          // 완주 경품을 켜면 지급에 필요한 경품 기능도 같은 트랜잭션에서 켠다(server/feature-on-demand.js).
          if (switchOnFeatures(event, command, input, workspace)) {
            await client.query(
              `UPDATE events SET payload = jsonb_set(payload, '{features}', $2::jsonb), revision = revision + 1, updated_at = now() WHERE id = $1`,
              [event.id, JSON.stringify(event.features)]
            );
          }
          result = saveStampGoal(workspace, event, input);
          break;
        case 'booth.visit-correct':
          result = correctVisit(workspace, event, operationActor, input, now);
          break;
        case 'reward.lookup':
          result = await lookupRewards(client, workspace, event, operationActor, authorized.assignment, input);
          break;
        case 'reward.collect':
          result = await collectReward(client, workspace, event, operationActor, authorized.assignment, input);
          break;
        case 'arrival.record':
        case 'arrival.handover':
        case 'arrival.cancel':
        case 'arrival.claim-print':
        case 'arrival.print-result':
          result = arrivalCommand(workspace, event, account, command, input, authorized.assignment, now, id, authorized.role);
          if (result.row) await projectCheckinRecord(client, event.id, result.row);
          break;
        default:
          throw failure(400, '지원하지 않는 현장 운영 작업입니다.', 'command');
      }

      const rewardVerification = authorized.assignment && result.rewardPerson ? {
        assignmentId: authorized.assignment.id,
        participantId: String(result.rewardPerson.id),
        ticketHash: ticketHash(result.rewardPerson.ticket),
      } : null;
      if (rewardVerification) result.body.rewardVerificationId = id;
      if (command === 'reward.lookup' || command === 'reward.collect') result.body.rewardRequestVersion = 1;

      appendAudit(workspace, event, operationActor, command, input, id, now, result.reconciliationAudit, result.reentryOverride, result.auditDetail);
      const persistedWorkspace = workspaceChangesForSave(row.workspace_payload, workspaceBefore, workspace);
      await client.query(
        `UPDATE event_workspaces
         SET payload = $2::jsonb, revision = revision + 1, updated_at = now()
         WHERE event_id = $1`,
        [event.id, JSON.stringify(persistedWorkspace)]
      );
      await client.query(
        `INSERT INTO command_receipts (command_id, event_id, actor_id, org_id, result)
         VALUES ($1, $2, $3, $4, $5::jsonb)`,
        [id, event.id, guest ? null : String(account.id), guest ? event.orgId : authorized.orgId, JSON.stringify({
          command,
          response: result.body || {},
          ticketHash: ticketHash(guest ? ticketToken : null),
          participantId: pendingParticipantId,
          ...(scanRequest ? { scanRequest } : {}),
          ...(ARRIVAL_COMMANDS.has(command) ? { arrivalProof: arrivalProof(command, input) } : {}),
          ...(exitRequestProof ? { exitRequestProof } : {}),
          ...(reconciliationProof ? { reconciliationProof } : {}),
          ...(boothModeProof ? { boothModeProof } : {}),
          ...(importProof ? { importProof } : {}),
          ...(boothRequest ? { boothRequest } : {}),
          ...((command === 'reward.lookup' || command === 'reward.collect') ? { rewardRequest: rewardRequest(command, input, rewardAssignmentId) } : {}),
          ...(rewardVerification ? { rewardVerification } : {}),
        })]
      );
      return { status: result.status || 200, body: result.body || {}, replayed: false };
    });
    return await (guest ? guestGate : operatorGate)(String(eventId), run);
    } catch (error) {
      // The transaction above has rolled back; record the rejection separately.
      if (attemptSubjectInfo && recordableFailure(error)) {
        await recordAttempt(database, { eventId: String(eventId), subject: attemptSubjectInfo, actorId: account && account.id, error });
      }
      throw error;
    }
  }

  // The waiting list of one desk, read every few seconds by the desk screen. Same authority as
  // the desk commands; nothing is written and nothing beyond this desk is returned.
  async function readArrivals({ eventId, deskId, account, assignmentId }) {
    if (!account || !account.id) throw failure(401, '로그인이 필요합니다');
    return database.transaction(async (client) => {
      const found = await client.query(
        `SELECT e.id, e.slug, e.client_id, e.org_id, e.payload, e.revision,
                ${WITHOUT_LOG} AS workspace_payload, w.revision AS workspace_revision
         FROM events e JOIN event_workspaces w ON w.event_id = e.id WHERE e.id = $1`,
        [String(eventId)]
      );
      const row = found.rows[0];
      if (!row) throw failure(404, '요청한 행사를 찾을 수 없습니다.');
      const event = normalizeEvent(row);
      const workspace = normalizeWorkspace(row.workspace_payload);
      const { resolveEventAuthority } = require('../tenancy');
      let scope;
      try {
        scope = await resolveEventAuthority(client, account, event.id, { requireHeaders: false });
      } catch (error) {
        if (!error.status) throw error; // 거절에는 늘 번호가 있다. 데이터베이스가 낸 오류를 권한 탓으로 돌리지 않는다.
        throw failure(error.status, error.message || '권한을 확인하세요', undefined, error.code);
      }
      const granted = await authorizeGrants(client, event, workspace, account, 'arrival.read', assignmentId, scope);
      const desk = list(workspace.desks).find((item) => item && String(item.id) === clean(deskId, 120));
      if (!desk || desk.deletedAt || (granted.assignment && granted.assignment.targetId !== String(desk.id))) {
        throw failure(404, '출입구를 찾을 수 없습니다.');
      }
      const sources = attendanceSourceAvailability(row.workspace_payload);
      if (!sources.participants || !sources.checks) {
        throw failure(409, '참가자 명단 또는 출입 기록을 확인할 수 없습니다.', undefined, 'CHECK_SOURCE_UNAVAILABLE');
      }
      let canApprove = scope.role === 'AGENCY';
      // What the card may offer; the handover itself checks again.
      let canReadmit = scope.role === 'AGENCY';
      if (scope.role === 'MANAGER') {
        const membership = await client.query(
          'SELECT write_permissions FROM memberships WHERE account_id = $1 AND event_id = $2 LIMIT 1',
          [String(account.id), event.id]
        );
        canApprove = Boolean(membership.rowCount) && managerWriteAllowed(membership.rows[0].write_permissions, 'participant.status');
        canReadmit = Boolean(membership.rowCount) && managerWriteAllowed(membership.rows[0].write_permissions, 'arrival.handover');
      }
      return { eventName: String(event.name || ''), stage: String(event.stage || '').toUpperCase(), canApprove, canReadmit, ...deskArrivalView(workspace, desk) };
    });
  }

  const checkinReads = createCheckinReads(database);
  // One participant's desk-screen details, read on demand from the desk screen. Same authority
  // as the desk's own reads (arrival.read: operator of this event or staff assigned to THIS
  // desk). The bulk STAFF projection carries no phone or answers on purpose; this returns one
  // person, and only the extra fields the event marked "show at desk".
  async function readDeskParticipant({ eventId, deskId, participantId, account, assignmentId }) {
    if (!account || !account.id) throw failure(401, '로그인이 필요합니다');
    return database.transaction(async (client) => {
      const found = await client.query(
        `SELECT e.id, e.slug, e.client_id, e.org_id, e.payload, e.revision,
                ${WITHOUT_LOG} AS workspace_payload, w.revision AS workspace_revision
         FROM events e JOIN event_workspaces w ON w.event_id = e.id WHERE e.id = $1`,
        [String(eventId)]
      );
      const row = found.rows[0];
      if (!row) throw failure(404, '요청한 행사를 찾을 수 없습니다.');
      const event = normalizeEvent(row);
      const workspace = normalizeWorkspace(row.workspace_payload);
      const { resolveEventAuthority } = require('../tenancy');
      let scope;
      try {
        scope = await resolveEventAuthority(client, account, event.id, { requireHeaders: false });
      } catch (error) {
        if (!error.status) throw error; // 거절에는 늘 번호가 있다. 데이터베이스가 낸 오류를 권한 탓으로 돌리지 않는다.
        throw failure(error.status, error.message || '권한을 확인하세요', undefined, error.code);
      }
      const granted = await authorizeGrants(client, event, workspace, account, 'arrival.read', assignmentId, scope);
      const desk = list(workspace.desks).find((item) => item && String(item.id) === clean(deskId, 120));
      if (!desk || (granted.assignment && granted.assignment.targetId !== String(desk.id))) {
        throw failure(404, '출입구를 찾을 수 없습니다.');
      }
      const person = list(workspace.participants).find((item) => item && String(item.id) === clean(participantId, 120));
      if (!person) throw failure(404, '이 행사에서 참가자를 찾을 수 없습니다.');
      if (granted.role === 'STAFF') {
        // The staff bootstrap lists every participant id of the event, so being assigned to a desk must
        // not be enough to read anyone's phone: only a live event, and only people this desk handled
        // (an uncorrected check here) or has waiting in its open arrival queue. Everything else answers
        // exactly like an unknown participant.
        const handled = String(event.stage || '').toUpperCase() === 'LIVE'
          && person.erased !== true && person.revoked !== true && person.cancelled !== true
          && String(person.status || '').toUpperCase() !== 'CANCELLED'
          && (list(workspace.checks).some((check) => check && String(check.participantId) === String(person.id)
                && String(check.deskId) === String(desk.id) && check.corrected !== true)
              || list(workspace.arrivals).some((arrival) => isOpenArrival(arrival)
                && String(arrival.participantId) === String(person.id) && String(arrival.deskId) === String(desk.id)));
        if (!handled) throw failure(404, '이 행사에서 참가자를 찾을 수 없습니다.');
      }
      const answers = person.answers && typeof person.answers === 'object' && !Array.isArray(person.answers) ? person.answers : {};
      // Published form only: a draft question is not something participants were asked yet. A missing
      // showAtDesk reads as false.
      const CORE_KEYS = new Set(['name', 'phone', 'company', 'group', 'registrationType']);
      const extras = [];
      for (const field of list(workspace.publishedFields)) {
        if (!field || typeof field !== 'object' || field.showAtDesk !== true) continue;
        const id = clean(field.id, 100);
        const label = clean(field.label, 160);
        if (!id || !label || CORE_KEYS.has(id)) continue;
        const raw = Object.hasOwn(answers, id) ? answers[id] : undefined;
        const type = clean(field.type, 24).toLowerCase();
        let value = '';
        if (type === 'checkbox') value = raw === true ? '예' : raw === false ? '아니오' : '입력 없음';
        else if (Array.isArray(raw)) value = raw.filter((item) => typeof item === 'string' || typeof item === 'number').join(', ');
        else if (typeof raw === 'number') value = String(raw);
        else if (typeof raw === 'string') value = raw.trim();
        extras.push({ label, value });
      }
      return {
        participant: {
          id: String(person.id),
          name: String(person.name || ''),
          phone: String(person.phone || ''),
          company: String(person.company || ''),
          group: String(person.group || ''),
          registrationType: String(person.registrationType || '') === 'ONSITE' ? 'ONSITE' : String(person.registrationType || '') === 'PRE' ? 'PRE' : '',
          extras,
        },
      };
    });
  }

  return {
    execute,
    readArrivals,
    readCheckinStats: checkinReads.readStats,
    readCheckinHistory: checkinReads.readHistory,
    readDeskParticipant,
    supports(command) {
      return COMMANDS.has(command);
    },
  };
}

// A phone at the venue poster while the desk is set to exit: leaving needs nothing handed over,
// so the phone records the exit itself, under the same scan rules.
async function appendSelfExit(client, workspace, event, { person, desk, id, now }) {
  const scanned = scan(workspace, event, { id: person.id }, { deskId: desk.id, participantId: person.id, expectedAction: 'OUT' }, null, { trusted: true });
  scanned.row.id = id;
  scanned.row.at = now;
  workspace.checks.unshift(scanned.row);
  await projectCheckinRecord(client, event.id, scanned.row);
}

module.exports = { createOperationsCommands, COMMANDS, appendSelfExit, boothHooksForTest: { updateBooth, visitBooth } };

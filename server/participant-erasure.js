'use strict';

// Pure helpers for the participant.erase command (server/commands/participants.js).
//
// Erasure anonymizes one participant in place. The row stays (ids, status,
// check-in rows, votes, rewards and counts keep their meaning); every personal
// value on it and every copy of that value in other records is removed.
// Files are the one thing this module cannot finish alone: the rows this
// command marks (server/commands/participants.js) stop being served at once,
// and the purge job unlinks the bytes right after the transaction commits
// (server/files.js). See docs/ARCHITECTURE.md, retention.

const ERASED_NAME = '삭제된 참가자';
const ERASED_TEXT = '삭제된 내용입니다';
const ERASED_FILE_NAME = '삭제된 사진';

// Participant keys that carry no personal data and keep the record working
// (counts, ticket state, consent evidence). Every other key is dropped, so an
// unknown imported column can never survive an erasure.
const KEPT_PARTICIPANT_KEYS = new Set([
  'id', 'group', 'status', 'registrationType', 'inside', 'everIn', 'revoked', 'cancelled',
  'ticket', 'ticketExpiresAt', 'ticketRevision', 'ticketNeedsExplicitReissue',
  'paymentStatus', 'createdAt', 'consent',
]);

// Keys that copy a person's identity into another record.
const IDENTITY_KEYS = ['name', 'phone', 'email', 'company', 'recipientName', 'participantName', 'recipientPhone', 'to'];

// Free text a participant wrote (question, caption, post body, comment). Saved
// receipts replay these inside their original response, so they are blanked there too.
const AUTHORED_TEXT_KEYS = ['text', 'caption', 'body', 'comment'];

function list(value) {
  return Array.isArray(value) ? value : [];
}

function plain(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
}

function blankIdentity(row) {
  let changed = false;
  for (const key of IDENTITY_KEYS) {
    if (typeof row[key] === 'string' && row[key] !== '') {
      row[key] = '';
      changed = true;
    }
  }
  return changed;
}

function anonymizeParticipant(person, at) {
  for (const key of Object.keys(person)) {
    if (!KEPT_PARTICIPANT_KEYS.has(key)) delete person[key];
  }
  person.name = ERASED_NAME;
  person.phone = '';
  person.email = '';
  person.company = '';
  person.answers = {};
  person.erased = true;
  person.erasedAt = at;
}

// Replace a former name inside free text that is tied to the participant (an
// audit detail such as "홍길동 · 사유"). Short names are not substituted: they
// would match unrelated text, and such entries are blanked by the caller.
function withoutName(value, name) {
  if (typeof value !== 'string' || !name || name.length < 2) return value;
  return value.split(name).join(ERASED_NAME);
}

// Removes every copy of the participant's personal data from the workspace
// (never the participant row itself). Returns counts per area for the audit
// response; counts are numbers only, never values.
function eraseWorkspaceCopies(workspace, participantId, formerName) {
  const pid = String(participantId);
  const counts = { checks: 0, visits: 0, responses: 0, questions: 0, photos: 0, posts: 0, messages: 0, winners: 0, audit: 0 };
  const mine = (row) => row && typeof row === 'object' && String(row.participantId) === pid;

  for (const row of list(workspace.checks)) {
    if (mine(row) && blankIdentity(row)) counts.checks += 1;
  }
  for (const row of list(workspace.visits)) {
    if (mine(row) && blankIdentity(row)) counts.visits += 1;
  }
  for (const row of list(workspace.responses)) {
    if (!mine(row)) continue;
    // Choices, scores and quiz answers stay as aggregate data; free text goes.
    const had = row.comment !== undefined && row.comment !== '';
    if (had) row.comment = '';
    if (blankIdentity(row) || had) counts.responses += 1;
  }
  // 응모 기록: 누가 응모했는지는 지우고 추첨 후보에서도 빠진다(응모 수 통계는 남지 않는다).
  if (Array.isArray(workspace.drawEntries)) workspace.drawEntries = workspace.drawEntries.filter((row) => !mine(row));
  for (const row of list(workspace.questions)) {
    if (!mine(row)) continue;
    blankIdentity(row);
    row.text = ERASED_TEXT;
    row.approved = false;
    delete row.pendingEdit;
    delete row.editRejection;
    counts.questions += 1;
  }
  for (const row of list(workspace.photos)) {
    if (!mine(row)) continue;
    blankIdentity(row);
    row.caption = ERASED_TEXT;
    // The upload's file name can carry a person's name; the stored bytes stay (see header).
    if (plain(row.image) && typeof row.image.name === 'string' && row.image.name) row.image.name = ERASED_FILE_NAME;
    row.status = 'HIDDEN';
    counts.photos += 1;
  }
  for (const row of list(workspace.posts)) {
    if (!mine(row)) continue;
    blankIdentity(row);
    row.body = ERASED_TEXT;
    row.status = 'HIDDEN';
    counts.posts += 1;
  }
  for (const message of list(workspace.messages)) {
    if (!message || typeof message !== 'object') continue;
    let touched = false;
    for (const key of ['recipientSnapshot', 'recipients']) {
      for (const row of list(message[key])) {
        if (row && typeof row === 'object' && String(row.id) === pid && blankIdentity(row)) touched = true;
      }
    }
    for (const row of list(message.deliveries)) {
      if (mine(row) && blankIdentity(row)) touched = true;
    }
    if (touched) counts.messages += 1;
  }
  const eraseWinner = (winner) => {
    if (!winner || typeof winner !== 'object') return;
    if (String(winner.id) !== pid && String(winner.recipientId) !== pid) return;
    if (blankIdentity(winner)) counts.winners += 1;
  };
  for (const program of list(workspace.drawPrograms)) list(program && program.winners).forEach(eraseWinner);
  for (const module of list(workspace.modules)) {
    for (const entry of list(module && module.drawHistory)) {
      list(entry && entry.winners).forEach(eraseWinner);
      // 칸 공개 값은 이름을 나눈 것이라 이 참가자의 결과에서는 비운다.
      if (entry && entry.reveal && list(entry.winners).some((winner) => winner && (String(winner.id) === pid || String(winner.recipientId) === pid))) {
        entry.reveal = { by: entry.reveal.by === 'name' ? 'name' : 'number', values: [], revealed: 0, withdrawn: true };
      }
    }
  }
  for (const entry of list(workspace.audit)) {
    if (!entry || typeof entry !== 'object') continue;
    let touched = false;
    // A one-time re-entry keeps its reason as free text about this person: drop it.
    if (String(plain(entry.reentryOverride)?.participantId) === pid && entry.detail) {
      entry.detail = '';
      counts.audit += 1;
    }
    // A guest action (question.submit, ...) records the participant id as actor and the
    // text they wrote as detail: keep who/when/which action, drop what they wrote.
    if (String(entry.actor) === pid && typeof entry.detail === 'string' && entry.detail !== '') {
      entry.detail = '';
      counts.audit += 1;
    }
    for (const key of Object.keys(entry)) {
      const nested = plain(entry[key]);
      if (nested && String(nested.participantId) === pid) {
        if (blankIdentity(nested)) touched = true;
      }
    }
    if (String(entry.participantId) === pid && blankIdentity(entry)) touched = true;
    if (touched) {
      // The detail line may quote the name ("홍길동 · 사유").
      if (formerName && typeof entry.detail === 'string') {
        const next = withoutName(entry.detail, formerName);
        entry.detail = next === entry.detail && entry.detail.includes(formerName) ? '' : next;
      }
      counts.audit += 1;
    }
  }
  return counts;
}

// A photo this participant uploaded may have been taken into the site photos and from there into reports. Those copies
// name no participant, so they are found by the file. The file itself is no longer served, so the copy leaves with it:
// an emptied one would block the section's download and would be placed on the next report again.
function eraseUploadedCopies(workspace, fileIds) {
  const files = new Set(fileIds);
  const counts = { evidence: 0, reports: 0 };
  const gone = (item) => files.has(String((plain(item?.image) || plain(item))?.fileId || ''));
  const without = (items, reference = (item) => item) => {
    const kept = items.filter((item) => !gone(reference(item)));
    return kept.length === items.length ? null : kept;
  };
  if (!files.size) return counts;
  const evidence = Array.isArray(workspace.evidencePhotos) ? without(workspace.evidencePhotos) : null;
  if (evidence) {
    counts.evidence = workspace.evidencePhotos.length - evidence.length;
    workspace.evidencePhotos = evidence;
  }
  for (const report of list(workspace.reports)) {
    let touched = false;
    const drop = (holder, key, reference) => {
      const kept = Array.isArray(holder?.[key]) ? without(holder[key], reference) : null;
      if (kept) { holder[key] = kept; touched = true; }
    };
    const snapshot = plain(plain(report)?.snapshot);
    drop(snapshot, 'photos');
    for (const section of Object.keys(plain(snapshot?.evidence) || {})) drop(snapshot.evidence, section);
    for (const slide of list(report?.slides)) {
      drop(slide, 'elements', (element) => element?.imageRef);
      if (Array.isArray(slide?.images) && slide.images.some(gone)) {
        slide.images = slide.images.map((ref) => (gone(ref) ? null : ref));
        touched = true;
      }
    }
    const placed = plain(report?.sitePhotos);
    for (const id of files) if (placed && Object.hasOwn(placed, id)) { delete placed[id]; touched = true; }
    if (!touched) continue;
    counts.reports += 1;
    // An editor that is open on the old draft must not bring the photo back.
    if (report.status === 'DRAFT') report.version = (Number(report.version) || 1) + 1;
  }
  return counts;
}

// Receipts keep the original response so a lost-response retry can replay it.
// For an erased participant the replayed copy must not carry personal values:
// walk the saved JSON and blank every record that names this participant or one of the files they uploaded
// (a site photo or a report slide carries the file, not the person).
// Returns the number of records changed (0 means the receipt is untouched).
function redactReceiptResult(result, participantId, fileIds = []) {
  const pid = String(participantId);
  const files = new Set(fileIds);
  let changed = 0;
  const walk = (value) => {
    if (Array.isArray(value)) {
      value.forEach(walk);
      return;
    }
    const row = plain(value);
    if (!row) return;
    // A reward entitlement points at the participant but its `name` is the prize.
    if ((String(row.id) === pid || String(row.participantId) === pid) && !Object.hasOwn(row, 'claim')) {
      let touched = blankIdentity(row);
      if (row.answers && typeof row.answers === 'object' && Object.keys(row.answers).length) {
        row.answers = {};
        touched = true;
      }
      for (const key of AUTHORED_TEXT_KEYS) {
        if (typeof row[key] === 'string' && row[key]) {
          row[key] = '';
          touched = true;
        }
      }
      if (plain(row.image) && typeof row.image.name === 'string' && row.image.name) {
        row.image.name = ERASED_FILE_NAME;
        touched = true;
      }
      if (touched) changed += 1;
    }
    if (files.has(String(row.fileId || '')) && typeof row.name === 'string' && row.name && row.name !== ERASED_FILE_NAME) {
      row.name = ERASED_FILE_NAME;
      changed += 1;
    }
    if (files.has(String(plain(row.image)?.fileId || '')) && typeof row.caption === 'string' && row.caption) {
      row.caption = '';
      changed += 1;
    }
    Object.values(row).forEach(walk);
  };
  walk(result);
  return changed;
}

// Uploaded files this participant owns: their photos and any picture attached
// to a post or question they wrote. Event, reward and staff files never match,
// because ownership is read from the record's own participant id.
function participantFileIds(workspace, participantId) {
  const pid = String(participantId);
  const own = (row) => row && typeof row === 'object' && String(row.participantId) === pid;
  const ids = new Set();
  for (const key of ['photos', 'posts', 'questions']) {
    for (const row of list(workspace[key])) {
      if (!own(row)) continue;
      const image = plain(row.image);
      if (image && typeof image.fileId === 'string' && image.fileId) ids.add(image.fileId);
    }
  }
  return [...ids];
}

module.exports = {
  ERASED_NAME,
  ERASED_TEXT,
  anonymizeParticipant,
  eraseUploadedCopies,
  eraseWorkspaceCopies,
  participantFileIds,
  redactReceiptResult,
};

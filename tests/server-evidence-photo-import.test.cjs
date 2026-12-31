'use strict';

// 참가자 사진 → 사진 보고서 가져오기 (evidence.photo.import). 서버 규칙만 DB 없이 확인한다.
const test = require('node:test');
const assert = require('node:assert/strict');
const evidence = require('../server/commands/event-evidence');
const { COMMAND_WRITE_SCOPE } = require('../server/event-permissions');

function fail(status, message, field) {
  const error = new Error(message);
  error.status = status;
  error.field = field;
  return error;
}

function ctxOf(input, workspace, commandId = 'cmd-1') {
  return {
    command: 'evidence.photo.import', input, workspace, commandId, now: '2026-12-21T00:00:00.000Z',
    event: { id: 'ev-a' }, actor: { id: 'manager-1' }, fail,
    clean: (value, max) => String(value ?? '').trim().slice(0, max),
  };
}

function wall() {
  return {
    photos: [
      { id: 'p-ok', participantId: 'x1', name: '김가나', status: 'APPROVED', caption: '단체', image: { fileId: 'file-ok', name: 'a.jpg' } },
      { id: 'p-ok2', participantId: 'x2', name: '이다라', status: 'APPROVED', caption: '무대', image: { fileId: 'file-ok2' } },
      { id: 'p-wait', participantId: 'x3', name: '박마바', status: 'PENDING', caption: '대기', image: { fileId: 'file-wait' } },
      { id: 'p-hid', participantId: 'x4', name: '최사아', status: 'HIDDEN', caption: '숨김', image: { fileId: 'file-hid' } },
    ],
  };
}

async function status(promiseOrFn) {
  try { await promiseOrFn(); } catch (error) { return error.status; }
  return 0;
}

test('import is a results-scope command and is registered', () => {
  assert.ok(evidence.COMMANDS.has('evidence.photo.import'));
  assert.equal(COMMAND_WRITE_SCOPE['evidence.photo.import'], 'results');
});

test('imports approved photos without participant identity and is idempotent', async () => {
  const ws = wall();
  const first = await evidence.apply(ctxOf({ photoIds: ['p-ok', 'p-ok2'], consentConfirmed: true }, ws));
  assert.equal(first.status, 201);
  assert.equal(first.body.imported, 2);
  assert.equal(ws.evidencePhotos.length, 2);
  for (const record of ws.evidencePhotos) {
    assert.equal(record.source, 'ATTENDEE_PHOTO');
    assert.equal('name' in record, false);
    assert.equal('participantId' in record, false);
  }
  const again = await evidence.apply(ctxOf({ photoIds: ['p-ok', 'p-ok2'], consentConfirmed: true }, ws, 'cmd-2'));
  assert.equal(again.body.imported, 0);
  assert.deepEqual(again.body.alreadyImported.sort(), ['p-ok', 'p-ok2']);
  assert.equal(ws.evidencePhotos.length, 2);
});

test('negative: no consent, unapproved, hidden, unknown (other event) and oversized selections write nothing', async () => {
  const ws = wall();
  assert.equal(await status(() => evidence.apply(ctxOf({ photoIds: ['p-ok'] }, ws))), 400);
  assert.equal(await status(() => evidence.apply(ctxOf({ photoIds: ['p-wait'], consentConfirmed: true }, ws))), 409);
  assert.equal(await status(() => evidence.apply(ctxOf({ photoIds: ['p-hid'], consentConfirmed: true }, ws))), 409);
  assert.equal(await status(() => evidence.apply(ctxOf({ photoIds: ['p-ok', 'photo-of-other-event'], consentConfirmed: true }, ws))), 404);
  assert.equal(await status(() => evidence.apply(ctxOf({ photoIds: [], consentConfirmed: true }, ws))), 400);
  assert.equal(await status(() => evidence.apply(ctxOf({ photoIds: Array.from({ length: 51 }, (_, i) => `p${i}`), consentConfirmed: true }, ws))), 400);
  assert.equal(await status(() => evidence.apply(ctxOf({ photoIds: ['p-ok'], consentConfirmed: true, section: 'NOPE' }, ws))), 400);
  assert.equal(ws.evidencePhotos, undefined);
});

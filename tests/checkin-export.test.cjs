'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('../apps/web/node_modules/typescript');

function load(file, requireShim = () => { throw new Error('no require'); }) {
  const source = fs.readFileSync(path.join(__dirname, '../apps/web/lib', file), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const moduleRef = { exports: {} };
  vm.runInThisContext(`(function(exports, module, require) { ${compiled} })`)(moduleRef.exports, moduleRef, requireShim);
  return moduleRef.exports;
}
const participantExport = load('participant-export.ts');
const checkinExport = load('checkin-export.ts', () => participantExport);

const history = {
  fields: [{ id: 'diet', label: '식이' }, { id: 'agree', label: '이름' }],
  truncated: false,
  rows: [
    { id: 'a', at: '2026-12-01T01:00:00.000Z', action: 'IN', result: 'SUCCESS', resultCode: '', deskName: '정문', actorName: '스태프', source: 'SCAN', corrected: false,
      name: '=1+1', phone: '01012345678', company: '+회사', group: '@그룹', registrationType: '일반', answers: { diet: '-cmd', agree: true } },
    { id: 'b', at: '2026-12-01T01:05:00.000Z', action: 'IN', result: 'FAILED', resultCode: 'ALREADY_CHECKED_IN', deskName: '삭제된 데스크', actorName: '', source: 'SCAN', corrected: false,
      name: '', phone: '', company: '', group: '', registrationType: '', answers: {} },
  ],
};

test('one history row per action, published extra fields appended, duplicate labels disambiguated', () => {
  const rows = checkinExport.checkinHistoryRows(history);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[0].slice(-2), ['식이', '이름 (agree)']);
  assert.equal(rows[1][2], '성공');
  assert.equal(rows[1].at(-1), '예');
  assert.equal(rows[2][2], '실패 · 이미 입장');
});

test('T10: the roster attendance filters and the exported 현장 상태 column give the same row set', () => {
  const attendance = load('participant-attendance.ts');
  const mk = (name, inside, everIn, extra = {}) => ({ name, company: '', phone: '', email: '', group: '일반', status: 'APPROVED', inside, everIn, presenceUnknown: false, attendanceReview: false, answers: {}, ...extra });
  const people = [mk('안', true, true), mk('나감', false, true), mk('미입장', false, false), mk('확인', false, true, { attendanceReview: true }), mk('모름', false, false, { presenceUnknown: true })];
  const label = { INSIDE: '입장 중', LEFT: '퇴장', NOT_ENTERED: '미도착' };
  for (const filter of ['INSIDE', 'LEFT', 'NOT_ENTERED', 'REVIEW', '']) {
    const visible = people.filter((person) => attendance.matchesAttendance(person, filter));
    const rows = participantExport.participantExportRows(visible, [], (status) => status).slice(1);
    assert.equal(rows.length, visible.length);
    assert.deepEqual(rows.map((row) => row[0]), visible.map((person) => person.name));
    if (label[filter]) assert.ok(rows.every((row) => row[6] === label[filter]), filter);
  }
  assert.deepEqual(people.filter((p) => attendance.matchesAttendance(p, 'INSIDE')).map((p) => p.name), ['안']);
});

test('every code a desk scan can produce has a Korean label, and registration types are readable', () => {
  for (const code of ['TICKET_APPROVAL_PENDING', 'TICKET_WAITLISTED', 'TICKET_PAYMENT_REQUIRED', 'CHECK_OUT_REVIEW_REQUIRED', 'CHECK_ATTENDANCE_REVIEW_REQUIRED',
    'MANUAL_IDENTITY_CHANGED', 'DESK_ACTION_CHANGED', 'TICKET_STATUS_CONFLICT', 'EVENT_NOT_LIVE', 'NOT_CHECKED_IN', 'DESK_DELETED', 'DESK_CLOSED', 'REENTRY_NOT_ALLOWED']) {
    assert.notEqual(checkinExport.failureLabel(code), '처리 거절', code);
  }
  assert.deepEqual(['PRE', 'ONSITE', ''].map(checkinExport.registrationTypeLabel), ['사전 등록', '현장 등록', '']);
});

test('CSV neutralises = + - @ cells through the shared helper', () => {
  const csv = checkinExport.checkinHistoryRows(history);
  const text = participantExport.csvText(csv);
  for (const bad of ["'=1+1", "'+회사", "'@그룹", "'-cmd"]) assert.ok(text.includes(bad), bad);
  assert.equal(participantExport.participantCsv([['=x']]).includes("'=x"), true);
});

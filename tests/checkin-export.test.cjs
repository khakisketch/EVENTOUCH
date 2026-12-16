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

test('CSV neutralises = + - @ cells through the shared helper', () => {
  const csv = checkinExport.checkinHistoryRows(history);
  const text = participantExport.csvText(csv);
  for (const bad of ["'=1+1", "'+회사", "'@그룹", "'-cmd"]) assert.ok(text.includes(bad), bad);
  assert.equal(participantExport.participantCsv([['=x']]).includes("'=x"), true);
});

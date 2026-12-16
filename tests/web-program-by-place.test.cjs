'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const ts = createRequire(path.join(__dirname, '..', 'apps', 'web', 'package.json'))('typescript');

const source = fs.readFileSync(path.join(__dirname, '..', 'apps/web/lib/program-by-place.ts'), 'utf8');
const mod = { exports: {} };
new Function('module', 'exports', ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText)(mod, mod.exports);
const { groupProgramsByPlace, UNASSIGNED_PLACE_LABEL } = mod.exports;

const item = (id, title, start, place, date = '2027-01-16') => ({ id, title, date, start, end: '23:59', place });

test('groups by place, titles in time order, places in order of their earliest program', () => {
  const groups = groupProgramsByPlace([
    item('4', '체험 3', '14:00', '체험존'),
    item('1', '라이브 포토월', '10:00', '1층 로비'),
    item('3', '체험 1', '11:00', '체험존'),
    item('2', '메인 무대', '13:00', '1층 로비'),
  ]);
  assert.deepEqual(groups.map((group) => group.place), ['1층 로비', '체험존']);
  assert.deepEqual(groups[0].items.map((entry) => entry.title), ['라이브 포토월', '메인 무대']);
  assert.deepEqual(groups[1].items.map((entry) => entry.title), ['체험 1', '체험 3']);
});

test('programs without a place form one final group; blank-ish places count as none', () => {
  const groups = groupProgramsByPlace([
    item('1', '장소 없음 A', '09:00', ''),
    item('2', '무대', '10:00', '메인'),
    item('3', '장소 없음 B', '11:00', '   '),
  ]);
  assert.deepEqual(groups.map((group) => group.unassigned), [false, true]);
  assert.deepEqual(groups[1].items.map((entry) => entry.title), ['장소 없음 A', '장소 없음 B']);
  assert.equal(UNASSIGNED_PLACE_LABEL, '장소 미정');
});

test('spacing variants of one place merge, days sort before clock times, empty input is empty', () => {
  const groups = groupProgramsByPlace([
    item('1', '이튿날', '09:00', '메인  무대', '2027-01-17'),
    item('2', '첫날', '18:00', ' 메인 무대', '2027-01-16'),
  ]);
  assert.equal(groups.length, 1);
  assert.deepEqual(groups[0].items.map((entry) => entry.title), ['첫날', '이튿날']);
  assert.deepEqual(groupProgramsByPlace([]), []);
});

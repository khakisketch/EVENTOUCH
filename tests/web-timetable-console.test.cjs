'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8').replace(/\r\n/g, '\n');
const settings = 'apps/web/app/console/events/[id]/settings/';

test('timetable.save is registered wherever content writes are listed and labelled', () => {
  assert.match(read('apps/web/lib/operator-context.ts'), /"venue\.publish-reviewed", "timetable\.save", "display\.set"\]\.includes\(pointer\.command\)/);
  assert.match(read('apps/web/lib/command-names.ts'), /"timetable\.save": "시간표 사진 저장"/, 'one name everywhere: receipts, the account menu and the activity log read this list');
  assert.match(read('server/event-permissions.js'), /'timetable\.save': 'programs'/);
  assert.match(read('server/event-permissions.js'), /program\.\*, timetable\.save/);
});

test('the timetable picture is one step that carries what it replaces', () => {
  const steps = read(`${settings}ScheduleSteps.tsx`);
  assert.match(steps, /store\(timetableCall\(at\.file, timetable\)\)/, 'the shared writer owns the command id');
  assert.match(steps, /quit=\{same \? null : QUIT_EDITING\}/, 'leaving a chosen picture asks');
  assert.match(steps, /disabled: uploading \|\| same/);
  const model = read(`${settings}setup-model.ts`);
  assert.match(model, /expected: \{ fileId: now\?\.fileId \?\? "", alt: now\?\.alt \?\? "" \}/, 'a picture changed elsewhere is never overwritten');
});

test('the attendee timetable is on 행사 안내, follows its own switch and says when nothing is entered (2026-12-23)', () => {
  const page = read('apps/web/app/event/[slug]/page.tsx');
  assert.match(page, /\{showPrograms \? \(\s*<GuideSection id="public-program" title="시간표">/);
  assert.match(page, /아직 등록된 시간표가 없습니다\./);
  assert.doesNotMatch(page, /session\.location/);
  assert.doesNotMatch(read('apps/web/app/event/[slug]/program/page.tsx'), /timetable:|시간표<|showPrograms/, 'the 프로그램 screen holds the events only, whatever the timetable switch says');
});

test('confirmsContentCommand tells a stored timetable from a lost or different result', () => {
  const { createRequire } = require('node:module');
  const web = createRequire(path.join(__dirname, '..', 'apps', 'web', 'package.json'));
  const ts = web('typescript');
  const source = read('apps/web/lib/operator-context.ts');
  const start = source.indexOf('export function confirmsContentCommand');
  assert.ok(start > 0);
  // Only the timetable branch is exercised: evaluate the function with its helpers stubbed to the ones it needs.
  const body = source.slice(start, source.indexOf('\nexport function', start + 10));
  const js = ts.transpileModule(`const asRecord = (v) => v && typeof v === 'object' && !Array.isArray(v) ? v : null;\n${body}\nmodule.exports = { confirmsContentCommand };`, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const mod = { exports: {} };
  new Function('module', 'exports', js)(mod, mod.exports);
  const confirms = mod.exports.confirmsContentCommand;
  const input = { timetable: { image: { fileId: 'f1' }, alt: ' 시간표 ' }, expected: { fileId: '', alt: '' } };
  assert.equal(confirms('timetable.save', input, { timetable: { image: { fileId: 'f1' }, alt: '시간표' } }), true);
  assert.equal(confirms('timetable.save', input, { timetable: { image: { fileId: 'f2' }, alt: '시간표' } }), false);
  assert.equal(confirms('timetable.save', input, {}), false);
  assert.equal(confirms('timetable.save', { timetable: null, expected: { fileId: 'f1', alt: 'a' } }, { timetable: null }), true);
  assert.equal(confirms('timetable.save', { timetable: null, expected: { fileId: 'f1', alt: 'a' } }, { timetable: { image: { fileId: 'f1' }, alt: 'a' } }), false);
});

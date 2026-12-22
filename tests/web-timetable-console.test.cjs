'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8').replace(/\r\n/g, '\n');
const content = 'apps/web/app/console/events/[id]/content/';

test('timetable.save is registered wherever content writes are listed and labelled', () => {
  const workspace = read(`${content}ContentWorkspace.tsx`);
  assert.match(workspace, /const protectsCreate = \[[^\]]*"timetable\.save"/, 'unconfirmed outcomes become receipts');
  assert.match(workspace, /const otherContentReceipt = [\s\S]{0,400}"timetable\.save"/);
  assert.match(read('apps/web/lib/operator-context.ts'), /"venue\.publish-reviewed", "timetable\.save", "display\.set"\]\.includes\(pointer\.command\)/);
  assert.match(read('apps/web/app/ui/OperatorReceiptRecovery.tsx'), /"timetable\.save": "타임테이블 저장"/);
  assert.match(read('apps/web/app/OrganizationSwitcher.tsx'), /case "timetable\.save": return "타임테이블 저장"/);
  assert.match(read('apps/web/app/console/team/activity-labels.ts'), /"timetable\.save"/);
  assert.match(read('server/event-permissions.js'), /'timetable\.save': 'programs'/);
  assert.match(read('server/event-permissions.js'), /program\.\*, timetable\.save/);
});

test('the block writes through the shared command path, stays mounted, and guards unsaved work', () => {
  const workspace = read(`${content}ContentWorkspace.tsx`);
  assert.match(workspace, /onSave=\{\(payload\) => postCommand\("timetable\.save", payload\)\}/);
  assert.match(workspace, /<div hidden=\{activeTab !== "program" \|\| programDialogOpen\}>\s*<TimetableBlock/);
  assert.match(workspace, /timetableDirty \|\| Boolean\(pendingContent\)/, 'the leave guard counts the block');
  const block = read(`${content}TimetableBlock.tsx`);
  assert.doesNotMatch(block, /consoleFetch\(`[^`]*\/commands/, 'no private command id: the payload fingerprint owns it');
  assert.match(block, /expected: expected\(\)/);
  assert.match(block, /최신 타임테이블 불러오기/);
  assert.match(block, /awaitingReceipt/);
  assert.match(block, /if \(!dirty\) \{ baseRef\.current = timetable/, 'a refresh never overwrites an edit in progress');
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

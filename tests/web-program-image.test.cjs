'use strict';
// 일정마다 이미지(2026-12-17): 콘솔 일정 편집·참가자 프로그램 화면·타임테이블 스크린의 소스 계약.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8').replace(/\r\n/g, '\n');
const settings = 'apps/web/app/console/events/[id]/settings/';

test('a session picture is chosen, changed or taken out in its own step and saved with that one answer', () => {
  const pick = read(`${settings}PhotoPick.tsx`);
  assert.match(pick, /accept=\{pdf \? "application\/pdf" : "image\/png,image\/jpeg,image\/webp"\}/u);
  assert.match(pick, /await uploadPicture\(eventId, file, limit\)/u, 'the same upload path as every other event picture');
  assert.match(pick, /<img src=\{eventFileUrl\(eventId, value\.fileId\)\} alt=\{name\} decoding="async" \/>/u, 'the chosen picture is shown at once');
  assert.match(pick, /variant="ghost" disabled=\{disabled \|\| busy\} onClick=\{\(\) => onValue\(null\)\}>빼기</u);
  assert.doesNotMatch(pick, /variant="primary"/u, 'the step keeps the one main button');
  const steps = read(`${settings}ScheduleSteps.tsx`);
  assert.match(steps, /key === "image" \? <PhotoPick eventId=\{eventId\} name="일정 사진"/u);
  assert.match(steps, /put\(\{ image: file \? \{ \.\.\.file, alt: `\$\{item\.title\} 사진` \} : null \}\)/u, 'the picture is read aloud as the session it belongs to');
  assert.match(steps, /disabled: missing \|\| uploading/u, 'no save while a picture is on its way');
});

test('a session file is a PDF up to 600KB, and files travel only when they changed', () => {
  const pick = read(`${settings}PhotoPick.tsx`);
  assert.match(pick, /const PDF_MAX = 600000;/u);
  assert.match(pick, /PDF 파일만 올릴 수 있습니다\./u);
  const model = read(`${settings}setup-model.ts`);
  assert.match(model, /\.\.\.\(file\("attachment"\) \? \{ attachment: next\.attachment \? \{ fileId: next\.attachment\.fileId \} : null \} : \{\}\)/u);
  assert.match(model, /\.\.\.\(file\("image"\) \? \{ image: next\.image \? /u);
});

test('the attendee 행사 안내 timetable shows each session image under its title and keeps the timetable image (2026-12-23)', () => {
  const page = read('apps/web/app/event/[slug]/page.tsx');
  assert.match(page, /image: publicImage\(slug, session\.image\)/);
  assert.match(page, /\/api\/public\/events\/\$\{encodeURIComponent\(slug\)\}\/files\//);
  assert.match(page, /className=\{styles\.timetableImage\} src=\{timetable\.src\} alt=\{timetable\.alt\}/, 'the event timetable image is on this page');
  const schedule = read('apps/web/app/event/[slug]/PublicProgramSchedule.tsx');
  assert.match(schedule, /className=\{styles\.image\}[^>]*alt=\{item\.image\.alt\}/);
  assert.match(read('apps/web/app/event/[slug]/public-program-schedule.module.css'), /\.imageLink \{[^}]*min-height: 44px/);
});

test('the timetable screen renders only the image the server picked for the session and never the event image', () => {
  const scene = read('apps/web/app/display/[token]/ScreenScenes.tsx');
  assert.match(scene, /const image = data\.image;/);
  assert.match(scene, /figcaption className=\{styles\.timetableCaption\}/);
  const server = read('server/screen-projection.js');
  assert.match(server, /sessionImage\(projection\.program, String\(eventRow\(\)\.date \|\| ''\), projection\.timetable\)/, 'the event timetable only reaches sessionImage as the no-session-image fallback');
});

test('confirmsContentCommand tells a stored session image from a lost or different result', () => {
  const { createRequire } = require('node:module');
  const web = createRequire(path.join(__dirname, '..', 'apps', 'web', 'package.json'));
  const ts = web('typescript');
  const source = read('apps/web/lib/operator-context.ts');
  const start = source.indexOf('export function confirmsContentCommand');
  const body = source.slice(start, source.indexOf('\nexport function', start + 10));
  const js = ts.transpileModule(`const asRecord = (v) => v && typeof v === 'object' && !Array.isArray(v) ? v : null;\n${body}\nmodule.exports = { confirmsContentCommand };`, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const mod = { exports: {} };
  new Function('module', 'exports', js)(mod, mod.exports);
  const confirms = mod.exports.confirmsContentCommand;
  const input = { id: 'p1', title: '개회', start: '10:00', end: '11:00', mode: 'draft', expectedVersion: 0, image: { fileId: 'f1', alt: ' 배치 ' } };
  const draftResult = (image) => ({ program: { id: 'p1', version: 1, published: false, draft: { title: '개회', start: '10:00', end: '11:00', place: '', description: '', ...(image ? { image } : {}) } } });
  assert.equal(confirms('program.save', input, draftResult({ fileId: 'f1', alt: '배치' })), true);
  assert.equal(confirms('program.save', input, draftResult({ fileId: 'f2', alt: '배치' })), false);
  assert.equal(confirms('program.save', input, draftResult(null)), false);
  assert.equal(confirms('program.save', { ...input, image: null }, draftResult(null)), true);
  assert.equal(confirms('program.save', { ...input, image: null }, draftResult({ fileId: 'f1', alt: '배치' })), false);
});

test('a save that changes both the attachment and the image is confirmed only when both match', () => {
  const { createRequire } = require('node:module');
  const web = createRequire(path.join(__dirname, '..', 'apps', 'web', 'package.json'));
  const ts = web('typescript');
  const source = read('apps/web/lib/operator-context.ts');
  const start = source.indexOf('export function confirmsContentCommand');
  const body = source.slice(start, source.indexOf('\nexport function', start + 10));
  const js = ts.transpileModule(`const asRecord = (v) => v && typeof v === 'object' && !Array.isArray(v) ? v : null;\n${body}\nmodule.exports = { confirmsContentCommand };`, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const mod = { exports: {} };
  new Function('module', 'exports', js)(mod, mod.exports);
  const confirms = mod.exports.confirmsContentCommand;
  const input = { id: 'p1', title: 'T', start: '10:00', end: '11:00', mode: 'draft', expectedVersion: 0, attachment: { fileId: 'pdf1' }, image: { fileId: 'img1', alt: 'A' } };
  const result = (attachment, image) => ({ program: { id: 'p1', version: 1, published: false, draft: { title: 'T', start: '10:00', end: '11:00', place: '', description: '', attachment, image } } });
  assert.equal(confirms('program.save', input, result({ fileId: 'pdf1' }, { fileId: 'img1', alt: 'A' })), true);
  assert.equal(confirms('program.save', input, result({ fileId: 'pdf1' }, { fileId: 'OTHER', alt: 'x' })), false);
  assert.equal(confirms('program.save', input, result({ fileId: 'pdf1' }, null)), false);
  assert.equal(confirms('program.save', input, result({ fileId: 'pdfX' }, { fileId: 'img1', alt: 'A' })), false);
});

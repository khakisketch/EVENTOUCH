'use strict';
// 일정마다 이미지(2026-12-17): 콘솔 일정 편집·참가자 프로그램 화면·타임테이블 스크린의 소스 계약.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8').replace(/\r\n/g, '\n');
const content = 'apps/web/app/console/events/[id]/content/';

test('the 일정 editor has a picker with preview, required description and removal that belongs to the draft save', () => {
  const workspace = read(`${content}ContentWorkspace.tsx`);
  assert.match(workspace, /PROGRAM_IMAGE_TYPES = \["image\/jpeg", "image\/png"\]/);
  assert.match(workspace, /PROGRAM_IMAGE_MAX_BYTES = 499999/);
  assert.match(workspace, /id="content-program-image"/);
  assert.match(workspace, /id="content-program-image-alt"/);
  assert.match(workspace, /이미지 제거/);
  // Changing or removing is part of 초안 저장: payload.image only when the draft touched it; null removes.
  assert.match(workspace, /if \(programDraft\.imageDirty\) \{[\s\S]{0,500}payload\.image = programDraft\.image \? \{ fileId: programDraft\.image\.fileId, alt: programDraft\.image\.alt\.trim\(\) \} : null/);
  assert.match(workspace, /이미지에 대한 설명을 입력하세요/);
  // The open-snapshot comparison (leave guard) sees the image because it lives in programDraft.
  assert.match(workspace, /image: ProgramImage \| null;\n  imageDirty: boolean;/);
  // Same upload path as the PDF attachment: no new storage route.
  assert.match(workspace, /\/api\/events\/\$\{encodeURIComponent\(eventId\)\}\/files\?name=/);
  assert.doesNotMatch(workspace, /window\.confirm\([^)]*이미지/, 'no second confirm pattern: the editor guard covers it');
  assert.match(workspace, /\["일정 이미지"/, 'the publication review lists the image change');
});

test('the picker uses secondary/ghost roles for remove and does not add a primary action', () => {
  const workspace = read(`${content}ContentWorkspace.tsx`);
  const start = workspace.indexOf('id="content-program-image"');
  const block = workspace.slice(workspace.lastIndexOf('<div>', start - 200), start + 2400);
  assert.doesNotMatch(block, /variant="primary"/);
  assert.match(workspace, /variant="ghost"\s+disabled=\{programDialogBusy \|\| uploadingAttachment\}\s+onClick=\{\(\) => setProgramDraft\(\{ \.\.\.programDraft, image: null, imageDirty: true \}\)\}/);
});

test('the PDF attachment is untouched', () => {
  const workspace = read(`${content}ContentWorkspace.tsx`);
  assert.match(workspace, /일정 자료 \(PDF, 600KB 이하\)/);
  assert.match(workspace, /payload\.attachment = programDraft\.attachment/);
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

test('the console timetable block says that session images replace it on the screen', () => {
  assert.match(read(`${content}TimetableBlock.tsx`), /일정에 이미지를 넣으면 스크린에는 일정 이미지가 대신 나옵니다\./);
});

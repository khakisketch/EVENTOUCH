'use strict';

// 2026-12-01 준비 화면 정리 리뷰 반영: 검토 상태 줄은 숨어 있어도 포커스를 받으면 보이고,
// 잘못된 handoff로 들어와도 돌아갈 링크가 남으며, 사진 업로드 실패 문구가 한도를 직접 말한다.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const DIR = path.join(__dirname, '..', 'apps/web/app/console/events/[id]');
const read = (file) => fs.readFileSync(path.join(DIR, file), 'utf8');

test('검토할 항목이 없을 때 상태 줄은 숨지만 포커스를 받으면 보인다', () => {
  const src = read('programs/ProgramsWorkspace.tsx');
  const css = read('programs/programs.module.css');
  assert.match(src, /id="moderation-status" className=\{styles\.reviewLineQuiet\} role="status" tabIndex=\{-1\}/u);
  assert.match(css, /\.reviewLineQuiet:not\(:focus\) \{[^}]*clip-path: inset\(50%\)/u);
  assert.match(css, /\.reviewLineQuiet:focus \{[^}]*min-block-size: 44px/u);
});

test('잘못되거나 찾을 수 없는 handoff도 돌아갈 링크를 남긴다', () => {
  const src = read('programs/ProgramsWorkspace.tsx');
  assert.match(src, /setHandoffReturn\(\{ \.\.\.returnTo, moduleId: null \}\);\s*setHandoffNotice\("요청한 작업을 확인하지 못했습니다\./u);
  assert.match(src, /if \(at < 0\) \{ setHandoffReturn\(\{ \.\.\.returnTo, moduleId: null \}\); setHandoffNotice\("요청한 참여 프로그램을 찾을 수 없습니다\./u);
});

test('사진을 올릴 수 없을 때 형식과 용량 한도를 화면에 직접 말한다', () => {
  assert.match(read('photos/UploadSteps.tsx'), /JPG·PNG·WebP 사진을 한 장에 8MB까지 올릴 수 있습니다\./u);
  const model = read('photos/photo-model.ts');
  assert.match(model, /"JPG·PNG·WebP 사진만 올릴 수 있습니다"/u);
  assert.match(model, /`8MB까지 올릴 수 있습니다 \(이 사진은 /u, 'a picture that is too big says how big it is');
});

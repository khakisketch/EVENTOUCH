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

// 2026-12-29 (owner): 큰 사진은 "8MB까지"라며 돌려보내지 않고 화면이 줄여서 올린다.
test('올릴 수 없는 형식은 화면에 직접 말하고, 큰 사진은 스스로 줄여서 올린다', () => {
  const steps = read('photos/UploadSteps.tsx');
  assert.match(steps, /JPG·PNG·WebP 사진을 여러 장 한 번에 고를 수 있습니다\. 큰 사진은 알맞게 줄여서 올립니다\./u);
  assert.match(steps, /const file = await fitPicture\(pick\.file, \{ max: FILE_MAX, webp: true, photo: true \}\);\s*mark\(pick\.id, \{ file \}\);/u, 'the smaller file is kept: a retry sends the same bytes under the same request number');
  const model = read('photos/photo-model.ts');
  assert.match(model, /"JPG·PNG·WebP 사진만 올릴 수 있습니다"/u);
  assert.doesNotMatch(model, /8MB까지/u, 'nobody is sent away to shrink a photo by hand');
});

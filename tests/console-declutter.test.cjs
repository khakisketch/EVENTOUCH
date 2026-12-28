'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = (file) => fs.readFileSync(path.join(__dirname, '..', 'apps/web/app', file), 'utf8');

test('public pages keep the top identity without a duplicate identity-only footer', () => {
  // Reopened 2026-12-06 (owner: W74 홈 제외 상속 제거): the event guide opens with the event name and its own
  // compact title, not the home banner; like the home, it carries no separate brand header.
  const guide = read('event/[slug]/page.tsx');
  assert.doesNotMatch(guide, /<HomeHero\b/u, 'the event guide does not inherit the home banner');
  // Reopened 2026-12-08 (Y7): the event name is the one h1 and "행사 안내" is the line above it, beside one back arrow.
  assert.match(guide, /<p className=\{styles\.eventName\}>행사 안내<\/p><h1>\{event\.name\}<\/h1>/u, 'the event guide names itself');
  assert.doesNotMatch(guide, /public-page-footer/u, 'the event guide has no repeated brand/page-label row');
  // Reopened 2026-12-06 (owner: W74 홈 제외 상속 제거): the register page opens with the event name and a compact title.
  const register = read('event/[slug]/register/page.tsx');
  assert.match(register, /<header className=\{styles\.compactHeading\}><p>\{data\.name\}<\/p><h1>참가 신청<\/h1><\/header>/u, 'the register page names the event and itself');
  assert.doesNotMatch(register, /public-page-footer/u, 'the register page has no repeated brand/page-label row');
  for (const file of ['event/[slug]/ticket/recover/page.tsx']) {
    const source = read(file);
    assert.match(source, /<header\s+className=(?:"|\{`)public-page-header(?=["\s`])/u, `${file} keeps its orientation header`);
    assert.match(source, /EVENTOUCH/u);
    assert.doesNotMatch(source, /public-page-footer/u, `${file} has no repeated brand/page-label row`);
  }
  assert.doesNotMatch(read('globals.css'), /public-page-footer/u, 'removed footer has no orphan styling');
  assert.match(read('event/[slug]/engage/EngageClient.tsx'), /<footer[\s\S]*?모바일 티켓[\s\S]*?행사 안내로/u, 'task navigation in a real footer is retained');
});

test('theme draft status lives in the save region, the single announcement', () => {
  const source = read('console/events/[id]/page/ThemeWorkspace.tsx');
  // The studio dropped the mirrored editing-head status: the settings list stays quiet and
  // only the save region (right under it) names the state and is live.
  assert.doesNotMatch(source, /editStatusLine/u);
  assert.equal((source.match(/aria-live="polite"/g) || []).length, 1);
  assert.match(source, /id="theme-save"[\s\S]*?<p className="sr-only" aria-live="polite">[\s\S]*?저장되지 않은 변경/u);
  assert.doesNotMatch(source, /headerMeta|data-meta-note|data-meta-date/u, 'no header meta line carries it any more');
});

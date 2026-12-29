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
  // Reopened 2026-12-29 (owner 「상단 부분이 너무 복잡해」): the top is ← 행사 안내 alone; the event's name opens the first card.
  assert.match(guide, /<AttendeeTopBar title="행사 안내"/u, 'the event guide names itself');
  assert.match(guide, /<section className=\{styles\.summary\} aria-label="행사 정보">\s*<h2 className=\{styles\.eventName\}>\{event\.name\}<\/h2>/u, 'and the event, for whoever opened a shared link');
  assert.doesNotMatch(guide, /public-page-footer/u, 'the event guide has no repeated brand/page-label row');
  // Reopened 2026-12-06 (owner: W74 홈 제외 상속 제거): the register page opens with the event name and a compact title.
  const register = read('event/[slug]/register/page.tsx');
  assert.match(register, /<header className=\{styles\.compactHeading\}><p>\{data\.name\}<\/p><h1>참가 신청<\/h1><\/header>/u, 'the register page names the event and itself');
  assert.doesNotMatch(register, /public-page-footer/u, 'the register page has no repeated brand/page-label row');
  for (const file of ['event/[slug]/ticket/recover/page.tsx']) {
    const source = read(file);
    assert.match(source, /<AttendeeTopBar title="내 티켓 찾기"/u, `${file} wears the attendee screens' one line`);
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

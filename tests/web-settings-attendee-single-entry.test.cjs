'use strict';

// Settings no longer edits the attendee page: the ThemeWorkspace at
// /console/events/:id/page is the single editor (guarded by
// expectedDraftVersion), and settings keeps a status link so the two can
// never silently overwrite each other. Settings also keeps section order,
// anchor navigation, blocked stage preconditions, idempotent retries and
// independent dirty forms.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const WEB = path.join(ROOT, 'apps/web');

function read(rel) {
  return fs.readFileSync(path.join(WEB, rel), 'utf8');
}

const THEME = 'app/console/events/[id]/page/ThemeWorkspace.tsx';

test('settings-attendee-single-entry: theme edits intro, accent and visibility with guarded saves', () => {
  const theme = read(THEME);
  assert.match(theme, /id="home-intro"/, 'theme edits the intro');
  assert.match(theme, /<ColorField label="강조색" value=\{state\.pageFields\.accent\}/, 'theme edits the accent through the color field');
  for (const field of ['showAnnouncements', 'showSchedule', 'showVenue', 'showPrograms']) {
    assert.match(theme, new RegExp(`pageFields\\.${field}`), `theme edits ${field}`);
    assert.match(theme, new RegExp(`updatePageField\\("${field}", checked\\)`), `${field} is a switch`);
  }
  assert.match(theme, /savedPageFields/);
  assert.match(theme, /pageFieldsAreDirty/);
  assert.match(theme, /updatePageField/);
  assert.match(theme, /\.\.\.state\.pageFields,/);
  assert.match(theme, /homeStyle: \{\s*\.\.\.state\.form\.homeStyle/);
  assert.match(theme, /expectedDraftVersion: state\.draftVersion/);
  // 2026-12-25: the intro is optional; an empty one is saved and the attendee page shows none.
  assert.match(theme, /비우면 참가자 화면에 나오지 않습니다/);
  assert.doesNotMatch(theme, /행사 소개가 비어 있어/);
});

test('settings-attendee-single-entry: publish summary covers intro and visibility changes', () => {
  const theme = read(THEME);
  assert.match(theme, /publishedPageFields/);
  assert.match(theme, /describeChangedPageFields/);
  assert.match(theme, /노출 항목\(\$/);
  assert.match(theme, /내 변경을 최신 초안에 적용/);
  assert.match(theme, /게시본과 다른 저장된 변경/);
});

test('settings-attendee-single-entry: empty or misshapen 2xx bodies stay ambiguous', () => {
  const transport = read('lib/operator-context.ts');
  assert.match(transport, /event\.id !== eventId/);
  assert.match(transport, /result\.registrationOpen === false/);
  assert.match(transport, /event\.stage === input\.stage\.trim\(\)\.toUpperCase\(\)/);
});

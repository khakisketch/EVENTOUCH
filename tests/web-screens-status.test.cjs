'use strict';

// 실시간 화면 보기: 메뉴 줄, 읽기 전용 카드, 독립 스크린 미리보기의 읽기 길(토큰 없음), 서랍의 고스트 링크.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..', 'apps', 'web', 'app');
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), 'utf8');

test('the preview route reads the operator endpoint with the screen\'s own reducer and scene components, no token', () => {
  const feed = read('display', 'preview', '[eventId]', '[screenId]', 'operator-feed.ts');
  assert.match(feed, /\/api\/events\/\$\{encodeURIComponent\(eventId\)\}\/screens\/\$\{encodeURIComponent\(screenId\)\}\/view/u);
  assert.match(feed, /reduceFeed/u);
  assert.match(feed, /PREVIEW_POLL_MS = 2000/u);
  assert.match(feed, /PREVIEW_ACTIVE_POLL_MS = 1000/u);
  assert.doesNotMatch(feed, /method:|EventSource|localStorage|sessionStorage/u, 'a read-only poll');
  const frame = read('display', 'preview', '[eventId]', '[screenId]', 'OperatorScreenFrame.tsx');
  assert.match(frame, /ScreenStage/u);
  const display = read('display', '[token]', 'ScreenDisplay.tsx');
  assert.match(display, /export function ScreenStage/u, 'one drawing for the screen and the preview');
  assert.match(display, /const view = selectView\(useScreenFeed\(token\)\);[\s\S]*<ScreenStage view=\{view\}/u);
});


'use strict';

// 실시간 화면 보기: 메뉴 줄, 읽기 전용 카드, 독립 스크린 미리보기의 읽기 길(토큰 없음), 서랍의 고스트 링크.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadWebModule } = require('./helpers/web-module.cjs');

const root = path.join(__dirname, '..', 'apps', 'web', 'app');
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), 'utf8');

test('the preview route reads the operator endpoint with the screen\'s own reducer and scene components, no token', () => {
  const feed = read('display', 'preview', '[eventId]', '[screenId]', 'operator-feed.ts');
  assert.match(feed, /\/api\/events\/\$\{encodeURIComponent\(eventId\)\}\/screens\/\$\{encodeURIComponent\(screenId\)\}\/view/u);
  assert.match(feed, /reduceFeed/u);
  assert.match(feed, /PREVIEW_POLL_MS = 2000/u);
  assert.doesNotMatch(feed, /method:|EventSource|localStorage|sessionStorage/u, 'a read-only poll');
  const frame = read('display', 'preview', '[eventId]', '[screenId]', 'OperatorScreenFrame.tsx');
  assert.match(frame, /ScreenStage/u);
  const display = read('display', '[token]', 'ScreenDisplay.tsx');
  assert.match(display, /export function ScreenStage/u, 'one drawing for the screen and the preview');
  assert.match(display, /const view = selectView\(useScreenFeed\(token\)\);[\s\S]*<ScreenStage view=\{view\}/u);
});

test('미리보기는 추첨·룰렛·퀴즈가 나오면 1초마다 읽고, 받은 판 그대로면 짧은 답만 받는다', () => {
  const { knownVersion, previewPollMs } = loadWebModule('app/display/preview/[eventId]/[screenId]/operator-feed.ts', { react: {} });
  const { initialFeed, reduceFeed } = loadWebModule('app/display/[token]/screen-feed.ts', { react: {} });
  const envelope = (kind, extra = {}) => ({ v: '3.7', t: 1000, h: 'a', status: 'ok', serverTimeMs: 1000, nextEdgeAt: null, screen: { name: 'TV', kind }, ...extra });
  const board = (display) => ({ board: { event: {}, workspace: { display } } });
  const after = (value) => reduceFeed(initialFeed(), { type: 'received', envelope: value, via: 'get', now: 1000 });
  assert.equal(previewPollMs(initialFeed()), 2000);
  assert.equal(previewPollMs(after(envelope('welcome', { welcome: {} }))), 2000);
  for (const type of ['draw', 'roulette']) assert.equal(previewPollMs(after(envelope('program', board({ type })))), 1000, type);

  assert.equal(knownVersion(initialFeed(), 1000), '', '아직 받은 것이 없으면 모두 읽는다');
  assert.equal(knownVersion(after(envelope('welcome', { welcome: {} })), 9000), '3.7');
  // 당첨자 이름처럼 시각이 되면 바뀌는 그림: 그때가 지나면 판이 그대로여도 다시 읽는다. 서버 시계로 견준다.
  const reveal = after({ ...envelope('program', board({ type: 'draw' })), nextEdgeAt: 5000 });
  assert.equal(knownVersion(reveal, 4999), '3.7');
  assert.equal(knownVersion(reveal, 5000), '');
  const fast = reduceFeed(initialFeed(), { type: 'received', envelope: { ...envelope('program', board({ type: 'draw' })), nextEdgeAt: 5000 }, via: 'get', now: 61000 });
  assert.equal(knownVersion(fast, 64999), '3.7', '이 기기의 시계가 1분 빨라도 서버 시각으로 잰다');
  assert.equal(knownVersion(fast, 65000), '');
});


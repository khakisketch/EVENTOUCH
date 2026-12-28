'use strict';

// 실시간 화면 보기: 메뉴 줄, 읽기 전용 카드, 독립 스크린 미리보기의 읽기 길(토큰 없음), 서랍의 고스트 링크.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..', 'apps', 'web', 'app');
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), 'utf8');
const nav = require('../apps/web/app/console/console-navigation.ts');

test('the page is a 현황 setting page of 라이브 이벤트, gated by the screen feature, at /screens-status', () => {
  // 2026-12-22 owner (2차): 라이브 이벤트는 현황 한 줄 — 실시간 화면 보기는 현황 아래 링크로 여는 설정 화면이다.
  assert.ok(nav.LIVE_BOARD_SETTING_PAGE_IDS.includes('screensStatus'));
  assert.equal(nav.railPageFor('screensStatus'), 'liveBoard');
  assert.equal(nav.railLabel('screensStatus'), '실시간 화면 보기');
  assert.equal(nav.consolePageHref('screensStatus', 'e1'), '/console/events/e1/screens-status');
  assert.deepEqual(nav.resolveConsolePage('/console/events/e1/screens-status'), { pageId: 'screensStatus', eventId: 'e1' });
  assert.equal(nav.isMenuPageVisible('screensStatus', { features: [], canManageEvidencePhotos: true }), false);
  assert.equal(nav.isMenuPageVisible('screensStatus', { features: ['screen'], canManageEvidencePhotos: true }), true);
  assert.equal(nav.MENU_USE_FEATURE.screensStatus, undefined, 'no 사용함/사용안함 switch on a read-only status page');
  assert.ok(fs.existsSync(path.join(root, 'console', 'events', '[id]', 'screens-status', 'page.tsx')));
});

test('the page: a main-screen card first, one card per live independent screen, every state covered, read-only', () => {
  const source = read('console', 'events', '[id]', 'screens-status', 'ScreensStatusWorkspace.tsx');
  assert.match(source, /<h2 className=\{styles\.name\}>행사 대형 화면<\/h2>/u);
  assert.match(source, /\/screen\/\$\{encodeURIComponent\(screen\.slug\)\}/u, 'the main card previews the public board');
  assert.match(source, /\/display\/preview\/\$\{encodeURIComponent\(eventId\)\}\/\$\{encodeURIComponent\(item\.id\)\}/u, 'independent cards preview through the operator route');
  assert.match(source, /!item\.revokedAt && item\.presence\.state !== "revoked"/u, 'revoked screens get no card');
  assert.match(source, /contentLabel\(item\.content/u, 'the what-it-shows words are the panel\'s own labels');
  assert.match(source, /연결됨/u);
  assert.match(source, /연결 끊김 · \$\{since\}/u);
  assert.match(source, /마지막 확인 \$\{minutes\}분 전/u);
  for (const state of ['kind="loading"', 'kind="failed"', 'onRetry={retry}', '독립 스크린이 없습니다', '대형 화면 › 독립 스크린에서 추가하세요', '대형 화면 기능이 꺼져 있습니다']) {
    assert.ok(source.includes(state), `state: ${state}`);
  }
  assert.doesNotMatch(source, /method:\s*"(POST|PUT|PATCH|DELETE)"/u, 'read-only');
  assert.doesNotMatch(source, /variant="primary"/u, 'a status page has no primary action');
  const css = read('console', 'events', '[id]', 'screens-status', 'screens-status.module.css');
  assert.match(css, /word-break:\s*keep-all/u);
  assert.match(css, /repeat\(auto-fill, minmax\(min\(100%, 380px\), 1fr\)\)/u, 'cards stack one per row on a phone');
  assert.match(css, /pointer-events:\s*none/u);
});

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

test('the 대형 화면 drawer links to the page with a ghost link', () => {
  const control = read('console', 'EventScreenControl.tsx');
  assert.match(control, /<ProductLink variant="ghost" href=\{`\/console\/events\/\$\{encodeURIComponent\(eventId\)\}\/screens-status`\}[\s\S]*?>모든 화면 현황<\/ProductLink>/u);
});

test('a card changes its screen through the panel\'s own picker and write path, collapsed by default, hidden without permission', () => {
  const source = read('console', 'events', '[id]', 'screens-status', 'ScreensStatusWorkspace.tsx');
  assert.match(source, /import ContentPicker from "\.\.\/programs\/ContentPicker"/u);
  assert.match(source, /useScreenWriter\(eventId\)/u);
  assert.match(source, /contentSetWrite\(\[screen\.id\], /u, 'the same command body, with the expected revision');
  assert.match(source, /canWriteEvent\([\s\S]*?"screen\.content\.set"\)/u);
  assert.match(source, /useState<string \| null>\(null\)/u, 'no picker is open at first');
  assert.match(source, /\{canChange \? \(/u, 'no control without permission');
  assert.match(source, /aria-expanded=\{openId === item\.id\}[\s\S]*?화면 바꾸기/u);
  assert.match(source, /openScreenDrawer\(eventId\)\}>대형 화면 바꾸기/u, 'the main card only opens the existing drawer');
  assert.match(source, /openScreenDrawer\(eventId, "screens"\)\}>독립 스크린 추가하러 가기/u, 'and the way to a separate monitor opens its own tab');
  assert.match(read('console', 'events', '[id]', 'programs', 'ScreensPanel.tsx'), /import ContentPicker from "\.\/ContentPicker"/u, 'the panel shares the extracted picker');
});

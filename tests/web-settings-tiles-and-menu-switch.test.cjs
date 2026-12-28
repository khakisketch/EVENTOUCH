'use strict';

// 2026-11-21 (owner: 모바일 시안 선택): 행사 설정 상태 타일·고정 칩·운영 기능 묶음 타일, 그리고
// 행사 바꾸기를 메뉴(레일 카드·서랍 카드)로 옮긴 구조. 소스 단언만; 실제 동작은 브라우저에서 확인한다.
// Reopened 2026-12-01: the settings contents list (status tiles and the chip bar) is gone with SettingsToc; the
// 사용 기능 tiles became a grouped checklist (counts per group stay).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const app = path.join(__dirname, '..', 'apps', 'web', 'app');
const read = (...parts) => fs.readFileSync(path.join(app, ...parts), 'utf8');
const globals = read('globals.css');
const rosterCss = read('console', 'events', '[id]', 'participants', 'participants.module.css');

test('참가자 추가 sits in the page header (V3.3 2026-12-02), so nothing is docked over the phone screen or the drawer', () => {
  assert.doesNotMatch(rosterCss, /\[data-variant="primary"\]\)\s*\{\s*position: fixed/u, 'the phone dock is gone');
});

test('행사 바꾸기 is the current-event card in the rail and the drawer; the panel is portaled so the rail cannot clip it', () => {
  const switcher = read('console', 'console-ui', 'EventSwitcher.tsx');
  assert.match(switcher, /createPortal\(panel, document\.body\)/);
  assert.match(switcher, /!panelRef\.current\?\.contains\(target\)/, 'a click inside the portaled panel is not an outside click');
  assert.match(switcher, /"live"[\s\S]*"wait"[\s\S]*"end"/);
  assert.doesNotMatch(read('console', 'console-ui', 'ConsolePage.tsx'), /EventSwitcher/);
  assert.match(globals, /\.console-menu-event > \.console-menu-section-label:first-child \{\s*display: none;/);
});

test('the rail popover follows its card on outside scroll, closes once the card is off screen, and every non-pointer close returns focus', () => {
  const switcher = read('console', 'console-ui', 'EventSwitcher.tsx');
  assert.match(switcher, /addEventListener\("scroll", onScroll, true\)/);
  assert.match(switcher, /!\(target instanceof Node && panelRef\.current\?\.contains\(target\)\)|\(target instanceof Node && panelRef\.current\?\.contains\(target\)\)\) return/, 'scrolling inside the panel is ignored; a non-node target (window) counts as outside');
  assert.match(switcher, /rect\.bottom <= 0 \|\| rect\.top >= window\.innerHeight\) \{ setOpen\(false\)/, 'no anchor left on screen -> close');
  assert.match(switcher, /setAnchor\(anchorFromCard\(\)\)/, 'otherwise the popover is re-anchored to the card');
  assert.match(switcher, /aria-current=\{current \? "true" : undefined\} onClick=\{current \? close : undefined\}/, 'the current event closes and restores focus like Escape; another event keeps the list until the address changes (resetKey)');
});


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
const settingsDir = ['console', 'events', '[id]', 'settings'];
const workspace = read(...settingsDir, 'SettingsWorkspace.tsx');
const settingsCss = read(...settingsDir, 'settings.module.css');
const globals = read('globals.css');
const rosterCss = read('console', 'events', '[id]', 'participants', 'participants.module.css');

test('the settings contents list (status tiles, chip bar) is gone: the page is three areas in one column', () => {
  assert.ok(!fs.existsSync(path.join(app, ...settingsDir, 'SettingsToc.tsx')));
  assert.ok(!fs.existsSync(path.join(app, ...settingsDir, 'settings-toc.module.css')));
  assert.doesNotMatch(workspace, /SettingsToc|recoveryGap \? "확인할 안내 1건"/);
  // The recovery-contact gap still shows where it matters: the 참가자 문의처 warning inside 참가 접수.
  assert.match(workspace, /참가자 문의처가 없습니다/);
});

test('the docked 참가자 추가 button also stays under the phone top bar', () => {
  const z = Number(/\[data-variant="primary"\]\)\s*\{\s*position: fixed; z-index: (\d+)/.exec(rosterCss)[1]);
  assert.ok(z < 5, 'the drawer opens over the docked add button');
});

test('사용 기능 keeps its checkboxes and save; only counts, one plain line per feature and the save-bar label changed', () => {
  assert.match(workspace, /featureOnCount\}개 켜짐 · \{featureTotal - featureOnCount\}개 꺼짐/);
  assert.match(workspace, /group\.ids\.filter\(\(id\) => features\.includes\(id\)\)\.length\} \/ \{group\.ids\.length\} 켜짐/);
  assert.match(workspace, /저장 안 된 변경\{featureChangeCount > 0 \? ` \$\{featureChangeCount\}개` : ""\}/);
  assert.equal((workspace.match(/<ConsoleFormActions sticky>/g) || []).length, 2, 'both save rows stay sticky and unchanged in role');
  assert.match(workspace, /<span className="sr-only">사용 기능<\/span>/, 'the board title is not repeated on screen; it is still read in order before the bar');
  assert.match(workspace, /<span className="sr-only">참가 접수<\/span>/, 'the intake bar drops its visible board label the same way');
  assert.match(workspace, /<\/ConsoleFormActions>\s*\{sectionStatusLine\(intakeStatus[\s\S]{0,200}?<\/ConsoleSection>/, 'the intake publish bar sits at the board foot, not inside the compose column');
  assert.match(settingsCss, /\.featureRow\[data-on="true"\] \{ background: color-mix\(in srgb, var\(--ink\) 4%, var\(--paper\)\); \}/);
  assert.match(settingsCss, /\.featureRow \{[^}]*grid-template-areas: "box name" "\. hint"/s);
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
  assert.match(switcher, /aria-current=\{current \? "true" : undefined\} onClick=\{close\}/, 'choosing an event restores focus like Escape');
});

test('the roster ⋯ menu trigger is named for everything in it', () => {
  const roster = fs.readFileSync(path.join(app, 'console', 'events', '[id]', 'participants', 'ParticipantList.tsx'), 'utf8');
  assert.match(roster, /<summary aria-label="새로고침·내보내기·가져오기">/);
});

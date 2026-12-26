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
  // The recovery-contact gap still shows where it matters: the 참가자 문의처 warning on 참가자 › 참가 접수 (V3.3).
  assert.match(read('console', 'events', '[id]', 'participants', 'registration', 'RegistrationWorkspace.tsx'), /참가자 문의처가 없습니다/);
  assert.doesNotMatch(workspace, /참가자 문의처가 없습니다/);
});

test('참가자 추가 sits in the page header (V3.3 2026-12-02), so nothing is docked over the phone screen or the drawer', () => {
  assert.doesNotMatch(rosterCss, /\[data-variant="primary"\]\)\s*\{\s*position: fixed/u, 'the phone dock is gone');
});

test('사용 기능 keeps its checkboxes and save; only counts, one plain line per feature and the save-bar label changed', () => {
  assert.match(workspace, /featureOnCount\}개 켜짐 · \{featureTotal - featureOnCount\}개 꺼짐/);
  assert.match(workspace, /group\.ids\.filter\(\(id\) => features\.includes\(id\)\)\.length\} \/ \{group\.ids\.length\} 켜짐/);
  assert.match(workspace, /저장 안 된 변경\{featureChangeCount > 0 \? ` \$\{featureChangeCount\}개` : ""\}/);
  assert.equal((workspace.match(/<ConsoleFormActions sticky>/g) || []).length, 1, 'the features save row stays sticky and unchanged in role');
  assert.match(workspace, /<span className="sr-only">운영 기능<\/span>/, 'the board title is not repeated on screen; it is still read in order before the bar');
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
  assert.match(switcher, /aria-current=\{current \? "true" : undefined\} onClick=\{current \? close : undefined\}/, 'the current event closes and restores focus like Escape; another event keeps the list until the address changes (resetKey)');
});

// 2026-12-22 (owner): "제발 버튼 하나하나를 숨겨놓지 말고" - the ⋯ menu is gone and its actions stand in the toolbar.
test('the roster toolbar shows refresh, export and import as buttons, not behind a ⋯ menu', () => {
  const roster = fs.readFileSync(path.join(app, 'console', 'events', '[id]', 'participants', 'ParticipantList.tsx'), 'utf8');
  assert.doesNotMatch(roster, /<summary aria-label="새로고침·내보내기·가져오기">/);
  assert.match(roster, /<ConsoleRefreshButton label="새로고침"/);
  assert.match(roster, /aria-label=\{`엑셀 내보내기 · 검색·필터 결과/);
  assert.match(roster, /aria-label=\{`CSV 내보내기 · 검색·필터 결과/);
  assert.match(roster, /\{canMutateStatus \? <ProductButton[^>]*onClick=\{\(\) => setImportOpen\(true\)\}[^>]*icon=\{<UploadIcon \/>\}>명단 가져오기<\/ProductButton> : null\}/, 'import stays behind the write permission');
});

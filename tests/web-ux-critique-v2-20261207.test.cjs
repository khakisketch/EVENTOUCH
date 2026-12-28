'use strict';
// 2026-12-07 UI/UX 비평 2차 (docs/design-decisions.md V2-1 ~ V2-6): source contracts for the second critique pass.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const CONSOLE = path.join(__dirname, '..', 'apps', 'web', 'app', 'console');
const read = (...parts) => fs.readFileSync(path.join(CONSOLE, ...parts), 'utf8');

test('V2-1: program status tabs wrap in the list column instead of scrolling out of view', () => {
  const css = read('events', '[id]', 'programs', 'programs.module.css');
  const tsx = read('events', '[id]', 'programs', 'ProgramsWorkspace.tsx');
  assert.match(css, /\.studioList \.listTools \[data-count-tabs\] > \[role="group"\] \{[^}]*flex-wrap: wrap;[^}]*overflow-x: visible;/u);
  assert.match(tsx, /ariaLabel="진행 상태별 보기"\s+fit="wrap"/u);
});

test('V2-2 (AA7): choosing a program on a phone opens it on its own view at the top; desktop keeps list and board side by side and never scrolls', () => {
  const tsx = read('events', '[id]', 'programs', 'ProgramsWorkspace.tsx');
  const css = fs.readFileSync(path.join(__dirname, '..', 'apps', 'web', 'app', 'console', 'events', '[id]', 'programs', 'programs.module.css'), 'utf8');
  // 2026-12-21 owner: 라이브 이벤트 화면을 codex 시안대로 - the list and the opened program are separate views on every width now, so a row opens the program at the top everywhere.
  assert.match(tsx, /if \(listDetail && fromRow\) window\.scrollTo\(\{ top: 0, behavior: "auto" \}\);/u, "a row opens the program at the top");
  assert.match(tsx, /onChoose=\{\(\) => chooseProgram\(item\.key, true\)\}/u);
  assert.match(tsx, /data-view=\{detailOpen \? "detail" : "list"\}/u);
  assert.match(tsx, /onBack=\{backToProgramList\}/u, "a way back to the list sits in the opened program's head");
  assert.match(tsx, /<section className=\{styles\.studioSelected\} ref=\{selectedSectionRef\}/u);
  assert.match(css, /\.studioGrid\[data-view="list"\] > \.studioSelected \{ display: none; \}/u);
  assert.match(css, /\.studioGrid\[data-view="detail"\] > \.studioList \{ display: none; \}/u);
});

test('V2-3: the entry count names what it is out of', () => {
  const tsx = read('events', '[id]', 'analysis', 'StatsHome.tsx');
  assert.match(tsx, /<dt>입장한 사람<\/dt><dd><b>\{count\(entered\)\}<\/b>명\{whole \? \(facts\.people\.approved \? ` · 참가 확정 /u);
});

test('V2-6: the team screen explains the gap between 전체 and the role chips without reviving the staff filter', () => {
  const tsx = read('team', 'TeamWorkspace.tsx');
  assert.match(tsx, /data-people-total-note>전체 \{state\.accounts\.length\}명에는 현장 스태프 \{otherRoleCount\}명이 들어 있습니다\./u);
  assert.match(tsx, /\(\["AGENCY", "MANAGER"\] as const\)\.map\(\(role\) => \{/u);
});

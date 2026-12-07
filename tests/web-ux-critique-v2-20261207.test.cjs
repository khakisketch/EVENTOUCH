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

test('V2-2: choosing a program on a phone brings its section into view and desktop never scrolls', () => {
  const tsx = read('events', '[id]', 'programs', 'ProgramsWorkspace.tsx');
  assert.match(tsx, /const revealSelectedOnPhone = \(\) => \{\s+if \(typeof window === "undefined" \|\| !window\.matchMedia\("\(max-width: 768px\)"\)\.matches\) return;/u);
  assert.match(tsx, /prefers-reduced-motion: reduce/u);
  assert.match(tsx, /setSelectedProgram\(item\.key\); revealSelectedOnPhone\(\);/u);
  assert.match(tsx, /<section className=\{styles\.studioSelected\} ref=\{selectedSectionRef\}/u);
});

test('V2-3: the report names the denominator of its entry rate', () => {
  const tsx = read('events', '[id]', 'reports', 'ReportsWorkspace.tsx');
  assert.match(tsx, /data-rate-basis>\{state\.metrics\.cancellationReview > 0 \? "신청 상태 기준 등록" : "취소 제외 등록"\} \{state\.metrics\.total\}명 대비/u);
  assert.match(tsx, /<span>입장률 \(등록 대비\)<\/span>/u);
});

test('V2-4: the header review names the screen it opens, and the phone preview says where to publish', () => {
  const hub = read('events', '[id]', 'AttendeeScreenHub.tsx');
  const preview = read('events', '[id]', 'content', 'ContentPhonePreview.tsx');
  assert.match(hub, /게시 검토<span className=\{styles\.reviewTarget\} aria-hidden="true"> · \{target\?\.label\}<\/span>/u);
  assert.match(preview, /항목을 열어 「게시 검토」로 게시하면 참가자에게 보입니다\./u);
});

test('V2-5: the phone message mock is shorter on phones', () => {
  const css = read('events', '[id]', 'messages', 'MessagingWorkspace.module.css');
  assert.match(css, /@media \(max-width: 768px\) \{[^@]*\.phone \{ aspect-ratio: 9 \/ 13; max-width: 252px; \}/u);
});

test('V2-6: the team screen explains the gap between 전체 and the role chips without reviving the staff filter', () => {
  const tsx = read('team', 'TeamWorkspace.tsx');
  assert.match(tsx, /data-people-total-note>전체 \{state\.accounts\.length\}명에는 위 역할 칩에 없는 계정 \{otherRoleCount\}명이 포함돼 있습니다\./u);
  assert.doesNotMatch(tsx, /data-people-total-note>[^<]*현장 스태프/u);
  assert.match(tsx, /\(\["AGENCY", "MANAGER"\] as const\)\.map\(\(role\) => \{/u);
});

'use strict';

// L3a (2026-12-08, 콘솔 용어·설정 정합): the console names screens by the menu names it really has
// (v1.2, 2026-12-17: the names are now the proposal's menu rows, read from the menu module: 입장·퇴장 현황, 라이브 이벤트 rows, 부스 이용 인증형, 참가자 현황), 네임택 is 명찰, and the 행사 설정 gaps (B6, C-19, C-11) hold.
// Addresses, commands and permissions are untouched; this only fixes wording and the two small states.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const app = (rel) => fs.readFileSync(path.join(root, 'apps/web/app', rel), 'utf8');
const nav = require('../apps/web/app/console/console-navigation.ts');
const EVENT = 'console/events/[id]/';

test('B1: 현장 관리 is gone from the console screens it named; 입장·퇴장 현황 and the menu rows replace it', () => {
  for (const file of [
    EVENT + 'EventOverview.tsx', EVENT + 'settings/SettingsWorkspace.tsx', EVENT + 'participants/ParticipantList.tsx',
    EVENT + 'participants/OnsiteEntry.tsx', EVENT + 'operations/EntryHome.tsx', EVENT + 'operations/OperationsWorkspace.tsx', 'console/team/TeamWorkspace.tsx',
  ]) {
    const source = app(file).split('\n').filter((line) => !/^\s*(\/\/|\*|\/\*)/u.test(line)).join('\n');
    assert.doesNotMatch(source, /현장 관리/u, `${file} no longer shows 현장 관리`);
  }
  // v1.2 (2026-12-17): 접수·입장 is the menu row 입장·퇴장 현황; 행사 운영 › 부스 is 모바일 인터렉션 › 부스 이용 인증형 · 스탭 인증형.
  const desk = nav.railLabel('operations');
  assert.equal(desk, '입장·퇴장'); // 2026-12-21 (A): the tab is 입장·퇴장; its h1 is 참가자 입장·퇴장
  assert.match(app(EVENT + 'EventOverview.tsx'), new RegExp(`>${desk} 열기</Link>`, 'u'));
  assert.match(app(EVENT + 'settings/SettingsWorkspace.tsx'), new RegExp(`부스 인증은 모바일 인터렉션의 ${nav.railLabel('booths')}·${nav.railLabel('boothsStaff')}에서 설정해요`, 'u'));
  assert.match(app('console/team/TeamWorkspace.tsx'), new RegExp(`행사별 ${desk} 설정에서 지정합니다`, 'u'));
});

test('C-04: 참가자 현황 and the program rows replace 운영 현황 in the console copy; 참여 프로그램 stays only as the all-programs screen', () => {
  const overview = app(EVENT + 'EventOverview.tsx');
  assert.doesNotMatch(overview, /"[^"\n]*운영 현황[^"\n]*"|>[^<\n]*운영 현황[^<\n]*</u, 'no overview string says 운영 현황');
  assert.match(app(EVENT + 'operations/OperationsWorkspace.tsx'), /이 화면은 볼 수 있지만 추가·변경·게시할 수 없습니다/u);
  const settings = app(EVENT + 'settings/SettingsWorkspace.tsx');
  // v1.2 (2026-12-17): 프로그램 became the 라이브 이벤트 group's rows; the hints name where a program runs.
  assert.match(settings, /진행은 라이브 이벤트에서 해요/u);
  assert.match(settings, new RegExp(`${nav.railLabel('overview')}으로 돌아가기`, 'u'));
  assert.doesNotMatch(settings, /운영 현황으로 돌아가기|개요로 돌아가기/u);
  assert.equal(nav.menuGroupOf(nav.railPageFor('programsQuiz')).label, '라이브 이벤트'); // 2026-12-22 owner (2차): 라이브 이벤트는 현황 한 화면 — 목록·종류별 화면은 현황 카드의 「설정」으로 여는 줄 없는 설정 화면
  assert.equal(nav.CONSOLE_PAGES.programs.label, '라이브 이벤트'); // 2026-12-21 (A): the all-programs list is the first tab of 라이브 이벤트
});

test('C-04 ③: the menu search finds each program row by its work word and still finds the old names 프로그램 · 참여 프로그램', () => {
  // v1.2 (2026-12-17): the 프로그램 screen is split into one row per kind; the retired names stay search aliases for all of them.
  assert.ok(nav.matchesEventMenu('programsDraw', '추첨'));
  assert.ok(nav.matchesEventMenu('programsQuiz', '퀴즈'));
  for (const pageId of ['programsDraw', 'programsPoll', 'programsQuiz', 'programsQa', 'programsSurvey']) {
    assert.ok(nav.matchesEventMenu(pageId, '프로그램'), `${pageId} is found by 프로그램`);
    assert.ok(nav.matchesEventMenu(pageId, '참여 프로그램'), `${pageId} is found by the retired name 참여 프로그램`);
  }
  // 2026-12-21 (A): the all-programs list is the 라이브 이벤트 tab (a row of its own), found by its names.
  assert.ok(nav.matchesEventMenu('programs', '참여 프로그램'), 'the retired name still finds the all-programs row');
  assert.ok(nav.matchesEventMenu('programs', '라이브 이벤트'));
});

test('C-12: the roster prints a 명찰, and 네임택 still finds the roster in the menu search', () => {
  assert.match(app(EVENT + 'participants/ParticipantList.tsx'), /<summary data-disclosure-indicator="">명찰 인쇄<\/summary>/u);
  const nameTag = app('ui/NameTagPrint.tsx');
  assert.doesNotMatch(nameTag, /네임택/u);
  assert.match(nameTag, /명찰 미리보기/u);
  assert.ok(nav.matchesEventMenu('participants', '네임택'));
  assert.ok(nav.matchesEventMenu('participants', '명찰'));
});

test('C-11: an archived event says why the attendee page cannot be opened; other stages keep the prepare-first reason', () => {
  const shell = app('console/ConsoleShell.tsx');
  assert.match(shell, /const reason = eventMeta\?\.stage === "ARCHIVED" \? "보관된 행사의 참가자 페이지는 열 수 없습니다\." : "행사 준비를 마친 뒤 열 수 있습니다\.";/u);
  assert.match(shell, /\["READY", "LIVE", "ENDED"\]\.includes\(eventMeta\?\.stage \?\? ""\)/u, 'which stages are public did not change');
});

test('B6: the 운영 기능 save is orange only while an unsaved change exists, and keeps its 44px height and guards', () => {
  const settings = app(EVENT + 'settings/SettingsWorkspace.tsx');
  assert.match(settings, /variant=\{featuresDirty \? "primary" : "secondary"\}\s+disabled=\{settingsLocked \|\| Boolean\(featuresConflict\) \|\| archived \|\| !canWriteSettings\}/u);
  assert.match(settings, /운영 기능 저장/u);
  assert.match(settings, /runCommand\("event\.features", \{ features, expectedFeatures: state\.features \}/u, 'the save command is unchanged');
});

test('C-19: a read-only account sees the reason as a notice at the top of 행사 설정, not only in a tooltip', () => {
  const settings = app(EVENT + 'settings/SettingsWorkspace.tsx');
  assert.match(settings, /\) : !canWriteSettings \? \(\s*<ConsoleFeedback kind="warning">\{settingsNoWriteReason\}<\/ConsoleFeedback>\s*\) : null\}/u);
  assert.ok(settings.indexOf('<ConsoleFeedback kind="warning">{settingsNoWriteReason}') < settings.indexOf('data-settings-scope-note'), 'the notice sits in the page feedback slot above the workbench');
  assert.doesNotMatch(settings, /<ConsoleSection headingId="settings-features"[^>]*>\s*\{!canWriteSettings/u, 'the 운영 기능 section does not repeat the page-top reason');
  assert.match(settings, /busy=\{busy \|\| checkingSettings\}\s*>\s*\{!canWriteSettings \? \(\s*<p className=\{styles\.help\} role="note">\{settingsNoWriteReason\}<\/p>/u, 'the basics drawer keeps its own reason: it is a separate dialog');
});

test('C-03/E-12/E-23: the help page names the real menu and its footer links reach 44px; a signed-in operator gets 콘솔로', () => {
  const help = app('help/page.tsx');
  assert.doesNotMatch(help, /현장 관리|안내 내용|화면 디자인/u);
  // v1.2 (2026-12-17): the help page names the proposal's groups and rows.
  assert.match(help, /<strong>라이브 이벤트\.<\/strong>/u);
  // 2026-12-21 owner: 메뉴를 codex 시안 8개로 — the help page names the rail item 참가자·출입.
  assert.match(help, /&ldquo;참가자·출입&rdquo;에서 &ldquo;입장·퇴장 현황&rdquo;를 씁니다/u);
  assert.match(help, /&ldquo;럭키드로우&rdquo; 위쪽의 &ldquo;경품 지급&rdquo;/u);
  const css = app('ui/document-page.module.css');
  assert.match(css, /\.foot a \{\s*display: inline-flex;\s*min-height: var\(--control-min-size\);\s*align-items: center;/u);
  const document = app('ui/DocumentPage.tsx');
  assert.match(document, /<DocumentHomeLink \/>/u);
  const home = app('ui/DocumentHomeLink.tsx');
  assert.match(home, /\{ href: "\/", label: "EVENTOUCH 소개로" \}/u, 'visitors keep the landing link, also while the session read is pending or fails');
  assert.match(home, /role === "STAFF" \? \{ href: "\/staff", label: "현장 화면으로" \} : \{ href: "\/console", label: "콘솔로" \}/u);
});

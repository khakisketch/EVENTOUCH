'use strict';

// Reopened 2026-12-01 (owner: 단계 상태 줄이 메뉴가 되는 것도 괜찮다): the stage pill and the intake state of the
// overview header (and the intake state of the roster header) are small menus. The menus carry no command: their
// items are links into 행사 설정, which still runs the confirmed transition, the guarded close and the form publish
// (receipts, conflicts and recovery did not move). Source-contract test only.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const app = path.join(__dirname, '..', 'apps', 'web', 'app', 'console');
const read = (...parts) => fs.readFileSync(path.join(app, ...parts), 'utf8');
const menu = read('console-ui', 'ConsoleStatusMenu.tsx');
const menuCss = read('console-ui', 'console-status-menu.module.css');
const menus = read('console-ui', 'StageIntakeMenus.tsx');
const overview = read('events', '[id]', 'EventOverview.tsx');
const roster = read('events', '[id]', 'participants', 'ParticipantList.tsx');

test('the pill menu is a menu button: aria, Esc returns focus, arrows move, outside click closes', () => {
  assert.match(menu, /aria-haspopup=\{hasItems \? "menu" : "dialog"\}/u, 'a popover without any move is not announced as a menu');
  assert.match(menu, /role=\{hasItems \? "menu" : "group"\}/u);
  assert.match(menu, /aria-expanded=\{open\}/u);
  assert.match(menu, /aria-controls=\{open \? menuId : undefined\}/u);
  assert.match(menu, /role="menuitem"/u);
  assert.match(menu, /event\.key === "Escape"[\s\S]*?close\(true\)/u, 'Esc closes and returns focus to the trigger');
  assert.match(menu, /\["ArrowDown", "ArrowUp", "Home", "End"\]/u);
  assert.match(menu, /event\.key === "ArrowUp" \? "last" : "first"/u, 'ArrowUp on the closed trigger opens on the last item');
  assert.match(menu, /document\.addEventListener\("pointerdown", onPointerDown, true\)/u);
  // Tab: focus goes back to the trigger first and the browser's own Tab continues from there (never preventDefault).
  assert.match(menu, /event\.key === "Tab"\) \{ close\(true\); return; \}/u);
  assert.doesNotMatch(menu, /event\.key === "Tab"[^\n]*preventDefault/u);
  // The consequence lines and the guard are announced with the menu: ids on each, all named by aria-describedby.
  assert.match(menu, /id=\{lineId\(index\)\}/u);
  assert.match(menu, /id=\{guardId\}/u);
  assert.match(menu, /const describedBy = \[describedId, \.\.\.lines\.map\(\(_, index\) => lineId\(index\)\), \.\.\.\(guard \? \[guardId\] : \[\]\)\]\.join\(" "\);/u);
  assert.match(menu, /aria-describedby=\{describedBy\}/u);
  // The trigger names the menu for assistive tech after the visible pill text.
  assert.match(menu, /<span className="sr-only">, \{menuLabel\}<\/span>/u);
});

test('the pill menu uses tokens only and 44px targets', () => {
  assert.match(menuCss, /\.trigger \{[^}]*min-height: 44px/su);
  assert.match(menuCss, /\.item \{[^}]*min-height: 44px/su);
  assert.match(menuCss, /\.trigger:focus-visible \{[^}]*outline: 3px solid var\(--focus\)/su);
  assert.doesNotMatch(menuCss, /#[0-9a-fA-F]{3,8}|rgb\(|font-size:\s*\d+px/u);
});

test('the menus change nothing themselves: items are links into 행사 설정, the same confirmed flows', () => {
  assert.doesNotMatch(menu + menus, /consoleFetch|\/commands|command:|operator-receipts|ProductButton/u);
  assert.match(menus, /href: `\$\{base\}\/settings#settings-stage`/u);
  assert.match(menus, /const settings = `\$\{base\}\/settings#settings-intake`/u);
  // The stage menu offers only the legal next stage, with its consequence, and never for archived events.
  assert.match(menus, /const next = index >= 0 && index < STAGE_ORDER\.length - 1 \? STAGE_ORDER\[index \+ 1\] : null;/u);
  assert.match(menus, /if \(!canChange \|\| !known \|\| !next\) return pill;/u);
  assert.match(menus, /종료로 바꾸면 참가자 변경이 막히고 되돌릴 수 없어요\. 확인을 두 번 거쳐요\./u);
  assert.match(menus, /보관하면 수정, 메시지 발송, 보고서 정정이 영구히 잠겨요/u);
  assert.match(menus, /진행 중으로 바꾸려면 입장 데스크를 하나 이상 가동하세요\./u);
  assert.match(menus, /보관하려면 접수를 닫고 진행 중인 참여 이벤트를 모두 닫아야 해요\./u);
  // Intake: opening needs a published form; without one the menu says so and leads to the publish.
  assert.match(menus, /신청서가 게시돼 있어야 접수를 열 수 있어요\./u);
  assert.match(menus, /label: "설정에서 게시"/u);
  assert.match(menus, /label: "접수 닫기"/u);
  assert.match(menus, /if \(!canChange \|\| stage === "ARCHIVED" \|\| !STAGE_ORDER\.includes\(stage\)\) return pill;/u);
});

test('the archive guard is one shared pure function used by the stage menu and 행사 설정 (review M2)', () => {
  const settings = fs.readFileSync(path.join(app, 'events', '[id]', 'settings', 'SettingsWorkspace.tsx'), 'utf8');
  assert.match(menus, /import \{ stageTransitionGuard \} from "\.\/stage-guards";/u);
  assert.match(settings, /import \{ stageTransitionGuard \} from "\.\.\/\.\.\/\.\.\/console-ui\/stage-guards";/u);
  assert.match(menus, /stageTransitionGuard\(\{ next, openEntryDeskCount, archiveDataUnavailable, registrationOpen, openModules \}\)/u);
  assert.match(settings, /openModules: state\.openModules,/u);
  // The same words as before in 행사 설정: no copy change.
  assert.match(settings, /보관하려면 접수를 닫고 진행 중인 참여 이벤트를 모두 닫아야 합니다\./u);
  assert.match(settings, /상태를 확인할 수 없어 보관할 수 없습니다\./u);
});

test('the intake label tells what the public can do, as the overview badge always did', () => {
  assert.match(menus, /\["READY", "LIVE"\]\.includes\(stage\) && registrationOpen\) return "접수 중"/u);
  for (const label of ['"접수 공개 전"', '"접수 종료"', '"접수 닫힘"', '"접수 상태 확인 필요"']) assert.ok(menus.includes(label), label);
});

test('the overview header carries both menus, D-day stays text, and the live overview keeps its slim header row', () => {
  assert.match(overview, /<StageMenu stage=\{currentStage\} base=\{base\} openEntryDeskCount=\{overview\.openEntryDeskCount\}/u);
  // Capability-based (review H1): the stage follows the settings grant (event.stage), the intake the participants grant
  // (form.publish), exactly like 행사 설정 and the roster; canManageEvent only says the viewer is an operator.
  assert.match(overview, /openModules=\{overview\.openModuleCount\}/u);
  assert.match(overview, /archiveDataUnavailable=\{overview\.archiveDataUnavailable\} canChange=\{overview\.canChangeStage\} \/>/u);
  assert.match(overview, /<IntakeMenu stage=\{currentStage\} base=\{base\} registrationOpen=\{overview\.registrationOpen\}/u);
  assert.match(overview, /publishedVersion=\{overview\.formVersion\} canChange=\{overview\.canChangeIntake\} canChangeStage=\{overview\.canChangeStage\}/u);
  assert.match(overview, /canChangeStage: canWriteEvent\(capabilities, "event\.stage"\),/u);
  assert.match(overview, /canChangeIntake: canWriteEvent\(capabilities, "form\.publish"\),/u);
  assert.match(overview, /consoleFetch\("\/api\/auth\/me"/u, 'the actor comes from the session, like 행사 설정');
  assert.match(overview, /memberships: records\(bootstrap\.memberships\)/u, 'memberships come from the same bootstrap');
  assert.doesNotMatch(overview, /canChange=\{overview\.canManageEvent\}/u, 'the old role-only gate is gone');
  assert.match(overview, /openModuleCount: closeSnapshot\.openModules\.length,/u);
  assert.match(overview, /archiveDataUnavailable: !closeSnapshot\.archiveAvailable,/u);
  assert.match(overview, /<span className=\{styles\.dDay\}/u, 'D-day is plain text');
  assert.doesNotMatch(overview, /phoneHeaderOnly/u, 'no wide-screen header hiding while live: the menus live in that row');
  assert.doesNotMatch(overview, /function stageTone/u, 'the pill colour lives with the stage menu');
});

test('the roster header shows the same intake menu, gated by the publish permission', () => {
  assert.match(roster, /import \{ IntakeMenu \} from "\.\.\/\.\.\/\.\.\/console-ui\/StageIntakeMenus";/u);
  assert.match(roster, /badges=\{<IntakeMenu stage=\{stageKey\} base=\{`\/console\/events\/\$\{encodeURIComponent\(eventId\)\}`\} registrationOpen=\{state\.registrationOpen\}/u);
  assert.match(roster, /canChange=\{canWriteEvent\(capabilities, "form\.publish"\)\}/u);
  assert.match(roster, /canChangeStage=\{canWriteEvent\(capabilities, "event\.stage"\)\}/u, 'the stage shortcut in the intake menu needs the settings grant');
  assert.match(roster, /publishedVersion: Number\(workspace\.publishedVersion\) \|\| 0,/u);
});

// ---- Rendered behaviour of the closed pills (server render of the real components) ----
const { createRequire } = require('node:module');
const webRequire = createRequire(path.join(__dirname, '../apps/web/package.json'));
const ts = webRequire('typescript');
const React = webRequire('react');
const { renderToStaticMarkup } = webRequire('react-dom/server');

function loadTs(file, cache = new Map()) {
  if (cache.has(file)) return cache.get(file).exports;
  const output = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText;
  const mod = { exports: {} };
  cache.set(file, mod);
  const localRequire = (name) => {
    if (name.endsWith('.module.css')) return { __esModule: true, default: new Proxy({}, { get: (_, key) => String(key) }) };
    if (name === 'next/link') return { __esModule: true, default: ({ href, children, ...props }) => React.createElement('a', { ...props, href }, children) };
    if (name.startsWith('.')) {
      const base = path.resolve(path.dirname(file), name);
      const found = ['.tsx', '.ts'].map((ext) => base + ext).find((candidate) => fs.existsSync(candidate));
      if (found) return loadTs(found, cache);
    }
    return webRequire(name);
  };
  new Function('require', 'module', 'exports', output)(localRequire, mod, mod.exports);
  return mod.exports;
}
const { StageMenu, IntakeMenu } = loadTs(path.join(app, 'console-ui', 'StageIntakeMenus.tsx'));
const { stageTransitionGuard } = loadTs(path.join(app, 'console-ui', 'stage-guards.ts'));
const html = (element) => renderToStaticMarkup(element);
const base = '/console/events/e1';

test('rendered: the stage pill is a menu button only when a next stage exists and the viewer may change it', () => {
  const menuOf = (props) => html(React.createElement(StageMenu, { base, openEntryDeskCount: 1, registrationOpen: false, openModules: 0, archiveDataUnavailable: false, canChange: true, ...props }));
  for (const stage of ['DRAFT', 'READY', 'LIVE', 'ENDED']) {
    const out = menuOf({ stage });
    assert.match(out, /<button[^>]*aria-haspopup="menu"[^>]*aria-expanded="false"/u, `${stage} is a menu button`);
    assert.match(out, /단계 메뉴/u);
  }
  assert.doesNotMatch(menuOf({ stage: 'ARCHIVED' }), /<button/u, 'archived events stay read-only');
  assert.doesNotMatch(menuOf({ stage: 'LIVE', canChange: false }), /<button/u, 'a viewer without the right sees a plain pill');
  assert.doesNotMatch(menuOf({ stage: '' }), /<button/u, 'an unknown stage offers no move');
  assert.match(menuOf({ stage: 'LIVE', canChange: false }), />진행 중</u, 'the pill still names the stage');
  assert.match(menuOf({ stage: '' }), />단계 미정</u);
});

test('rendered: the intake pill follows what the public can do, and is a menu only where a next move exists', () => {
  const intake = (props) => html(React.createElement(IntakeMenu, { base, registrationOpen: true, publishedVersion: 2, canChange: true, canChangeStage: true, ...props }));
  assert.match(intake({ stage: 'LIVE' }), /접수 중[\s\S]*접수 메뉴/u);
  assert.match(intake({ stage: 'READY', registrationOpen: false }), /접수 닫힘[\s\S]*접수 메뉴/u);
  assert.match(intake({ stage: 'DRAFT', registrationOpen: false, publishedVersion: 0 }), /접수 공개 전[\s\S]*접수 메뉴/u);
  assert.match(intake({ stage: 'ENDED', registrationOpen: true }), /접수 종료[\s\S]*접수 메뉴/u, 'an ended event with intake still on must be closed before archiving');
  assert.doesNotMatch(intake({ stage: 'ENDED', registrationOpen: false }), /<button/u, 'nothing to do once closed');
  assert.doesNotMatch(intake({ stage: 'ARCHIVED' }), /<button/u);
  assert.doesNotMatch(intake({ stage: 'LIVE', canChange: false }), /<button/u);
  assert.match(intake({ stage: 'LIVE', canChange: false }), />접수 중</u);
});

test('stageTransitionGuard: the one rule for desks, unreadable archive data and open work', () => {
  const base = { next: 'ARCHIVED', openEntryDeskCount: 0, archiveDataUnavailable: false, registrationOpen: false, openModules: 0 };
  assert.equal(stageTransitionGuard({ ...base, next: 'LIVE' }), 'NO_ENTRY_DESK');
  assert.equal(stageTransitionGuard({ ...base, next: 'LIVE', openEntryDeskCount: 1 }), null);
  assert.equal(stageTransitionGuard({ ...base }), null, 'a desk does not matter for archiving');
  assert.equal(stageTransitionGuard({ ...base, registrationOpen: true }), 'ARCHIVE_OPEN_WORK');
  assert.equal(stageTransitionGuard({ ...base, openModules: 1 }), 'ARCHIVE_OPEN_WORK', 'an open participation module blocks archiving');
  assert.equal(stageTransitionGuard({ ...base, archiveDataUnavailable: true, openModules: 1 }), 'ARCHIVE_DATA_UNAVAILABLE', 'unreadable data is reported before open work');
  assert.equal(stageTransitionGuard({ ...base, next: 'ENDED', archiveDataUnavailable: true, registrationOpen: true, openModules: 2 }), null, 'archive facts only gate the archive move');
  assert.equal(stageTransitionGuard({ ...base, next: null }), null);
});

test('rendered: a blocked stage move says so in the item itself and leads to the fix (review M4, M3)', () => {
  const stage = (props) => html(React.createElement(StageMenu, { base, openEntryDeskCount: 1, registrationOpen: false, openModules: 0, archiveDataUnavailable: false, canChange: true, ...props }));
  // Menus render closed on the server, so the item wording is checked on the source and the guard on the pure function.
  assert.match(menus, /label: "전환 조건 확인", hint: guard/u);
  assert.match(menus, /key: "desk", href: `\$\{base\}\/operations`, label: "입장 데스크 열기"/u);
  assert.match(menus, /if \(blockedBy === "NO_ENTRY_DESK"\) \{\s*items\.push\(/u, 'the desk link comes first');
  assert.match(menus, /입장 처리와 스탬프 인증은 이 단계에서만 받을 수 있어요\./u, 'the LIVE sentence matches the server (check/arrival/stamp need LIVE)');
  assert.doesNotMatch(menus, /현장 모드와 출입 관리를 쓸 수 있어요/u);
  assert.match(stage({ stage: 'READY', openEntryDeskCount: 0 }), /aria-haspopup="menu"/u, 'a blocked move is still a menu button');
});

test('rendered: the intake menu drops the stage shortcut when the viewer cannot change the stage (review M1)', () => {
  assert.match(menus, /canChangeStage \? \[\{ key: "stage"[^\]]*\}\] : \[\]/u);
  const draftOpen = (props) => html(React.createElement(IntakeMenu, { base, stage: 'DRAFT', registrationOpen: true, publishedVersion: 1, canChange: true, canChangeStage: true, ...props }));
  assert.match(draftOpen({}), /aria-haspopup="menu"/u);
  // With no item left the popover only explains, and is not announced as a menu.
  assert.match(draftOpen({ canChangeStage: false }), /aria-haspopup="dialog"/u);
});

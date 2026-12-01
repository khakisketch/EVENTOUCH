'use strict';

// Reopened 2026-12-02 (owner, docs/design-decisions.md E1·E2): the overview header no longer carries a stage chip or the
// stage/intake menus. What stays: the read-only intake pill and D-day pill, the one stage-move rule that 행사 설정 still
// applies (stage-guards), and the menu-pill shape that the publish-state chip still uses (StatusMenuPill).
// Source-contract test plus a server render of the real intake pill.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const app = path.join(__dirname, '..', 'apps', 'web', 'app', 'console');
const read = (...parts) => fs.readFileSync(path.join(app, ...parts), 'utf8');
const overview = read('events', '[id]', 'EventOverview.tsx');
const roster = read('events', '[id]', 'participants', 'ParticipantList.tsx');

test('the stage and intake menus are gone, with the code that only they used', () => {
  for (const file of ['StageIntakeMenus.tsx', 'ConsoleStatusMenu.tsx', 'console-status-menu.module.css']) {
    assert.equal(fs.existsSync(path.join(app, 'console-ui', file)), false, `${file} has no remaining user`);
  }
  assert.doesNotMatch(overview, /StageMenu|IntakeMenu|ConsoleStatusMenu|StageIntakeMenus|stageTone/u);
  // The grants, archive facts and actor read that only the menus needed are not read any more.
  assert.doesNotMatch(overview, /canChangeStage|canChangeIntake|openModuleCount|archiveDataUnavailable|actorRef|\/api\/auth\/me|event-capabilities/u);
  // Live users stay: the stage rule 행사 설정 applies, and the shared pill shape of the publish chip.
  const settings = read('events', '[id]', 'settings', 'SettingsWorkspace.tsx');
  assert.match(settings, /stageTransitionGuard\(\{[^}]*openModules: state\.openModules,/u);
  assert.match(settings, /보관하려면 접수를 닫고 진행 중인 참여 프로그램을 모두 닫아야 합니다\./u);
  assert.match(settings, /상태를 확인할 수 없어 보관할 수 없습니다\./u);
  assert.match(read('events', '[id]', 'AttendeeScreenHub.tsx'), /StatusMenuPill/u);
});

test('the overview header shows only read-only pills: intake state and D-day', () => {
  assert.match(overview, /<IntakeStatusPill stage=\{currentStage\} registrationOpen=\{overview\.registrationOpen\} \/>/u);
  assert.match(overview, /<StatusPill tone="neutral" title="일정 표시이며 단계는 자동 변경되지 않습니다\.">/u, 'D-day is a plain neutral pill (no dot, no arrow) with its tooltip');
  assert.doesNotMatch(overview, /phoneHeaderOnly/u);
  assert.doesNotMatch(overview, /function stageTone/u);
  assert.doesNotMatch(roster, /IntakeStatusPill|StageIntakeMenus/u);
  assert.doesNotMatch(roster, /badges=/u, 'no header badges, so the rail-named header collapses');
  assert.match(roster, /publishedVersion: Number\(workspace\.publishedVersion\) \|\| 0,/u);
});

test('menu pills are StatusPill with the chevron inside, drawn once for the publish-state chip (D2)', () => {
  const pill = read('console-ui', 'StatusMenuPill.tsx');
  assert.match(pill, /<StatusPill tone=\{tone\} dot=\{dot\}>\s*\{children\}\s*<span aria-hidden="true" className=\{styles\.chevron\}/u, 'the chevron is a child of the pill');
  const hub = read('events', '[id]', 'AttendeeScreenHub.tsx');
  assert.match(hub, /<StatusMenuPill tone=\{waiting > 0 \? "wait" : "ok"\} dot open=\{open\}>/u);
  assert.doesNotMatch(read('events', '[id]', 'attendee-screen-hub.module.css'), /\.chevron/u, 'no second chevron beside the pill');
  assert.match(read('console-ui', 'status-menu-pill.module.css'), /\.chevron \{[^}]*border-right: 1\.5px solid currentColor/su);
});

// ---- Rendered behaviour of the intake pill (server render of the real component) ----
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
const intakeModule = loadTs(path.join(app, 'console-ui', 'IntakeStatusPill.tsx'));
const IntakeStatusPill = intakeModule.default;
const { stageTransitionGuard } = loadTs(path.join(app, 'console-ui', 'stage-guards.ts'));
const html = (element) => renderToStaticMarkup(element);

test('rendered: the intake pill follows what the public can do and is never pressable', () => {
  const pill = (props) => html(React.createElement(IntakeStatusPill, { registrationOpen: true, ...props }));
  for (const [props, label, tone] of [
    [{ stage: 'LIVE' }, '접수 중', 'ok'],
    [{ stage: 'READY' }, '접수 중', 'ok'],
    [{ stage: 'READY', registrationOpen: false }, '접수 닫힘', 'neutral'],
    [{ stage: 'DRAFT', registrationOpen: false }, '접수 공개 전', 'neutral'],
    [{ stage: 'DRAFT' }, '접수 공개 전', 'neutral'],
    [{ stage: 'ENDED' }, '접수 종료', 'neutral'],
    [{ stage: 'ARCHIVED' }, '접수 종료', 'neutral'],
    [{ stage: '' }, '접수 상태 확인 필요', 'neutral'],
  ]) {
    const out = pill(props);
    assert.match(out, new RegExp(`^<span[^>]*data-status-pill="${tone}"[^>]*><i[^>]*></i>${label}</span>$`, 'u'), `${JSON.stringify(props)} reads ${label}`);
    assert.doesNotMatch(out, /<button|<a |chevron|aria-haspopup/u, 'a read-only pill has no menu and no arrow');
  }
  assert.equal(intakeModule.intakeLabel('LIVE', true), '접수 중');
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

'use strict';

// Reopened 2026-12-02 (owner, docs/design-decisions.md E1·E2): the overview header no longer carries a stage chip or the
// stage/intake menus. V3.3 (V7·V21) then removed the intake and D-day pills too (IntakeStatusPill is deleted). What stays: the one stage-move rule that the stage move
// applies (stage-guards; the move runs in the overview's 「진행 단계」 card since 2026-12-14, AF6), and the menu-pill shape that the publish-state chip still uses (StatusMenuPill).
// Source-contract test plus a server render of the stage guard.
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
  // The grants and actor read that only the menus needed are not read any more.
  // Reopened 2026-12-16 (AF6, owner 2026-12-14 "행사 설정의 「진행 단계」를 없애고 개요에서"): the stage move itself now runs in the
  // overview's 「진행 단계」 card (StageTransition), so the overview reads the archive facts the move needs; the menus stay gone.
  assert.doesNotMatch(overview, /canChangeIntake|openModuleCount|actorRef/u);
  // Reopened 2026-12-17: the 「진행 단계」 card runs the move, so it must not offer the transition to an account the server would refuse.
  // The menus' broad grant reads stay gone; the overview reads the session role once and the event's own memberships (already in the
  // bootstrap) and asks the same canWriteEvent(.., "event.stage") the server mirrors. No permission means a note instead of the button.
  assert.match(overview, /canWriteEvent\(\{ role: sessionActor\.role, userId: sessionActor\.userId, memberships: overview\.memberships, eventId \}, "event\.stage"\)/u);
  assert.match(read('events', '[id]', 'StageProgress.tsx'), /canChangeStage === false/u, 'without permission the card shows a note, not the transition');
  // Live users stay: the stage rule where the move runs (now the overview, with the real archive facts and open modules,
  // exactly what 행사 설정 used to pass), and the shared pill shape of the publish chip.
  assert.match(overview, /stageTransitionGuard\(\{[^}]*archiveDataUnavailable: overview\.archiveUnavailable\.length > 0,[^}]*openModules: overview\.openModules \}\)/u);
  assert.match(overview, /openModules: closeSnapshot\.openModules\.length,/u, 'open participation modules are counted, not assumed to be none');
  assert.match(overview, /접수를 닫고, 진행 중인 참여 프로그램도 모두 닫아야 해요\./u);
  assert.match(overview, /상태를 확인할 수 없어 보관할 수 없어요\./u);
  assert.match(overview, /<StageProgress [^>]*nextBlocked=\{stageBlockedBy\}/u, 'a blocked move offers the way to fix it instead of the transition');
  // 2026-12-25: 「다음: 행사 종료로 바꾸기」 used to stop at the top of the home with the card out of sight.
  assert.match(read('events', '[id]', 'StageProgress.tsx'), /if \(arrival\) cardRef\.current\?\.scrollIntoView\(\{ block: "start" \}\);\s*\}, \[arrival\]\);/u, 'a link to the card opens it and brings it into view');
  assert.equal((overview.match(/href=\{`\$\{base\}#event-stage`\} onClick=\{\(\) => setStageRequest/gu) || []).length, 2, 'links on the same page ask the card to open');
  assert.match(read('events', '[id]', 'StageProgress.tsx'), /\{nextBlocked \? \([\s\S]*?\) : \([\s\S]*?<StageTransition /u, 'the transition is not offered while a known rule blocks it');
  const settings = read('events', '[id]', 'settings', 'SettingsWorkspace.tsx');
  assert.doesNotMatch(settings, /stageTransitionGuard|StageTransitionConfirmation|submitStageTransition/u, '행사 설정 no longer runs a second stage move');
  assert.match(read('events', '[id]', 'AttendeeScreenHub.tsx'), /StatusMenuPill/u);
});

test('the overview header shows no pill at all (V3.3 V7: the event name and one date/time/place line)', () => {
  assert.doesNotMatch(overview, /IntakeStatusPill|badges=\{|dDayLabel/u, 'the intake and D-day pills left the overview header; the intake state is the 참가 접수 check and the D-day is in the schedule');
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

// ---- Rendered behaviour (server render of the real modules) ----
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
const { stageTransitionGuard } = loadTs(path.join(app, 'console-ui', 'stage-guards.ts'));
const html = (element) => renderToStaticMarkup(element);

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

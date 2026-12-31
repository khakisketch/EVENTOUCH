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

test('menu pills are StatusPill with the chevron inside, drawn once for the publish-state chip (D2)', () => {
  const pill = read('console-ui', 'StatusMenuPill.tsx');
  assert.match(pill, /<StatusPill tone=\{tone\} dot=\{dot\}>\s*\{children\}\s*<span aria-hidden="true" className=\{styles\.chevron\}/u, 'the chevron is a child of the pill');
  const hub = read('events', '[id]', 'AttendeeScreenHub.tsx');
  assert.match(hub, /<StatusMenuPill tone=\{waiting > 0 \? "wait" : "ok"\} dot open=\{open\}>/u);
  assert.doesNotMatch(read('events', '[id]', 'attendee-screen-hub.module.css'), /\.chevron/u, 'no second chevron beside the pill');
  assert.match(read('console-ui', 'status-menu-pill.module.css'), /\.chevron \{[^}]*border-right: 1\.5px solid currentColor/su);
});


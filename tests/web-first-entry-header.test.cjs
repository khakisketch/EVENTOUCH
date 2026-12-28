'use strict';

// W2 (2026-12-02, docs/design-decisions.md V12/V38/W2): on a direct visit or a reload the shell draws a skeleton while the
// account and its role are unknown. It must hold the address's own header (title, description, tab row) at its final place,
// so nothing moves when the screen takes over. Source contracts here; the measured positions (h1, description, tab row and
// header height, same before and after the role arrives, 1440 and 390) come from the isolated browser run.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const APP = path.join(__dirname, '..', 'apps', 'web', 'app', 'console');
const read = (rel) => fs.readFileSync(path.join(APP, rel), 'utf8');

test('the shell skeleton is the route skeleton, built from the real page header', () => {
  const shell = read('ConsoleShell.tsx');
  assert.match(shell, /<ConsoleRouteSkeleton pageId=\{currentPage\?\.pageId\} eventId=\{eventId\} \/>/u);
  const skeleton = read('console-ui/ConsoleRouteSkeleton.tsx');
  assert.match(skeleton, /<ConsolePage\b[\s\S]*<ConsoleSkeleton shape=\{ROUTE_SKELETON_SHAPES\[pageId\]\} \/>/u, 'the header is ConsolePage itself, only the body is placeholder blocks');
  assert.match(skeleton, /role="status"/u, 'the load is still announced');
  assert.match(skeleton, /^"use client";/u, 'it uses the event-close hook, so it is a client component');
  assert.match(skeleton, /description=\{pageId === "overview" \? "\\u00a0" : undefined\}/u);
  // v1.2 (2026-12-17): 무대 진행 is a tab of 럭키드로우 (and 순위 투표 of 투표/설문), no longer an entered screen, so only
  // participantImport and messageCompose keep a back link to their parents.
  assert.match(skeleton, /return pageId === "participantImport" \? "participants" : pageBackOf\(pageId\);/u, 'an entered screen draws the same way back its ready header has');
  assert.doesNotMatch(skeleton, /ENTERED_PARENT[^=]*= \{[^}]*draws:/u, 'the stage screens are tabs now, not entered screens');
  // The back link is drawn in place but inert.
  assert.match(skeleton, /label: CONSOLE_PAGES\[parent\]\.label, inert: true/u);
  assert.doesNotMatch(read('events/[id]/draws/DrawsWorkspace.tsx'), /back=\{\{/u, 'the stage screen has no back link to draw ahead');
  const header = read('console-ui/ConsolePageHeader.tsx');
  assert.match(header, /inert=\{back\.inert\} aria-hidden=\{back\.inert \? "true" : undefined\} tabIndex=\{back\.inert \? -1 : undefined\}/u);
  // An address or an event id it cannot place keeps the generic skeleton.
  assert.match(skeleton, /<ConsolePageSkeleton shape="list" \/>/u);
});

test('screens that keep a chip or a spacing class in their ready header keep it while loading too', () => {
  // v1.2 (2026-12-17): the programs screen is one work screen behind seven menu rows; its page id and its switch (럭키드로우, 투표/설문 only) depend on the row.
  const programs = read('events/[id]/programs/ProgramsWorkspace.tsx');
  assert.equal(programs.match(/<ConsolePage pageId=\{listPageId\} eventId=\{eventId\} titleSwitch=\{kindSwitch\} titleAddon=\{<AttendeeScreenStatus \/>\}>/gu)?.length, 2, 'loading and failed');
});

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
  assert.match(skeleton, /<ConsolePage\b[\s\S]*<ConsoleSkeleton shape="list" \/>/u, 'the header is ConsolePage itself, only the body is placeholder blocks');
  assert.match(skeleton, /<ConsoleRouteTabs pageId=\{pageId\} eventId=\{id\} \/>/u);
  assert.match(skeleton, /role="status"/u, 'the load is still announced');
  assert.doesNotMatch(skeleton, /use client|useState|useEffect/u, 'the route skeleton stays hook-free');
  // The overview and the entered screens draw what their own loading state draws.
  assert.match(skeleton, /eventLine=\{pageId === "overview" \? false : undefined\}/u);
  assert.match(skeleton, /description=\{pageId === "overview" \? "\\u00a0" : undefined\}/u);
  assert.match(skeleton, /ENTERED_PARENT[^=]*= \{ participantImport: "participants", draws: "programs" \}/u);
  // An address or an event id it cannot place keeps the generic skeleton.
  assert.match(skeleton, /<ConsolePageSkeleton shape="list" \/>/u);
});

test('the tab row of a loading address is inert and cannot be pressed before the account is known', () => {
  const sw = read('console-ui/ConsoleViewSwitch.tsx');
  assert.match(sw, /inert=\{inert\} aria-hidden=\{inert \? "true" : undefined\}/u, 'bundle switches take the inert flag');
  for (const name of ['ParticipantsViewSwitch', 'EventPageSwitch', 'ReportViewSwitch', 'OnsiteViewSwitch']) {
    assert.match(sw, new RegExp(`<${name} eventId=\\{eventId\\} current=\\{pageId\\} inert />`, 'u'), `${name} is drawn inert for its address`);
  }
  assert.match(sw, /<nav className=\{styles\.switch\} aria-label=\{work\.ariaLabel\} data-console-view-switch="" inert aria-hidden="true">/u);
});

test('the work tabs drawn ahead of their workspace carry the workspace\'s own labels', () => {
  const sw = read('console-ui/ConsoleViewSwitch.tsx');
  const pending = /(\w+): \{ ariaLabel: "([^"]+)", labels: \[([^\]]+)\] \}/gu;
  const workspaces = {
    settings: 'events/[id]/settings/SettingsWorkspace.tsx',
    programs: 'events/[id]/programs/ProgramsWorkspace.tsx',
    messages: 'events/[id]/messages/MessagingWorkspace.tsx',
  };
  let seen = 0;
  for (const [, page, ariaLabel, labels] of sw.matchAll(pending)) {
    seen += 1;
    const source = read(workspaces[page]);
    assert.ok(source.includes(`ariaLabel="${ariaLabel}"`), `${page}: the tab row is named "${ariaLabel}"`);
    let from = source.indexOf(`ariaLabel="${ariaLabel}"`);
    for (const label of [...labels.matchAll(/"([^"]+)"/gu)].map((match) => match[1])) {
      // The messages 템플릿 tab adds " · 확인 필요" in its own state, so only the quoted label is looked for, in order.
      const at = source.indexOf(`"${label}"`, from);
      assert.ok(at >= 0, `${page}: the workspace draws the tab "${label}" in this order`);
      from = at;
    }
  }
  assert.equal(seen, 3);
});

test('screens that keep a chip or a spacing class in their ready header keep it while loading too', () => {
  const programs = read('events/[id]/programs/ProgramsWorkspace.tsx');
  assert.equal(programs.match(/<ConsolePage pageId="programs" eventId=\{eventId\} titleSwitch=\{workTabs\} titleAddon=\{<AttendeeScreenStatus \/>\}>/gu)?.length, 2, 'loading and failed');
  const roster = read('events/[id]/participants/ParticipantList.tsx');
  assert.equal(roster.match(/eventId=\{eventId\} className=\{styles\.workbenchPage\}>/gu)?.length, 2, 'loading and failed');
  const css = read('console-ui/console-ui.module.css');
  assert.match(css, /\.pageHeader\[data-event-line="off"\]:not\(:has\(\.pageActions\)\) \{ grid-template-rows: auto auto minmax\(var\(--control-min-size\), auto\) auto auto auto auto; \}/u);
});

'use strict';

// Mobile task-density contract for the console workspaces pass: the phone
// viewport must reach the operator's first task quickly — search, analysis
// KPIs, preview status — instead of stacking every control into full-width
// rows. Static source assertions on purpose: they pin the seam without
// booting Next.js. Rendered verification (412/360/1280 captures, print,
// snapshot flows) happens outside the suite — main owns DB/browser/servers.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const WEB = path.join(__dirname, '..', 'apps', 'web');

function read(rel) {
  return fs.readFileSync(path.join(WEB, rel), 'utf8');
}

const ATTENDEE_PAGE_CSS = 'app/console/events/[id]/page/page.module.css';

const PARTICIPANTS = 'app/console/events/[id]/participants/ParticipantList.tsx';

// Reopened 2026-11-20 (디자인 시스템 적용): the old preview header / live mark rules were dead
// layout leftovers and are gone; the phone's mobile contract is the studio stage collapsing
// and the editor's panels wrapping Korean without squishing.
test('mobile-workspaces: attendee page editor wraps without squishing Korean', () => {
  const css = read(ATTENDEE_PAGE_CSS);
  assert.doesNotMatch(css, /\.previewHeader|\.liveMark|\.statePill/u, 'dead preview-header and bespoke pill rules are removed');
  assert.match(css, /\.conflictPanel \.panelTitle, \.conflictPanel p \{[^}]*word-break:\s*keep-all/su, 'conflict copy keeps Korean syllables whole');
  assert.match(css, /@media \(max-width: 680px\)[\s\S]*\.conflictPanel \{ flex-direction: column; \}/u, 'conflict actions stack under the copy on phones');
  // 2026-12-01 (option A): the save card is gone; its status row and button lane no longer exist.
  assert.doesNotMatch(css, /\.saveBar|\.versionSummary|\.saveButtons/u, 'the retired save card styles are removed');
});

test('roster filters open from one button and one reset clears only the filters, never the chosen people', () => {
  const list = read(PARTICIPANTS);
  // The advanced filters (chips) sit behind one readable disclosure at every width.
  // Always rendered (no media-query JS, no hydration split): CSS hides the panel when closed.
  assert.match(list, /id="roster-filter-toggle"/u, 'disclosure has a stable selector');
  assert.match(list, /필터/u, 'toggle reads as 필터');
  assert.match(list, /개 적용 중/u, 'toggle carries the active count');
  // A pre-filtered deep link never opens the overlaid card (W12, 2026-12-02): it would cover the list the operator
  // came for. The pill names the applied filters instead. Status is not in the panel (2026-11-24): the status tab shows it.
  assert.equal((list.match(/setFiltersOpen\(true\)/gu) || []).length, 1, 'the card opens only from the toggle');
  // Filter values survive open/close; only the explicit reset clears them —
  // and the reset never touches the checkbox selection.
  const reset = list.match(/function clearRosterFilters\(\) \{[^}]*\}/u);
  assert.ok(reset, 'reset is one named function');
  for (const setter of ['setQuery', 'setStatusFilter', 'setGroupFilter', 'setAttendanceFilter', 'setTicketFilter']) {
    assert.match(reset[0], new RegExp(setter), `reset clears via ${setter}`);
  }
  assert.doesNotMatch(reset[0], /setSelectedIds/, 'reset clears ONLY filters, not the selection');
});

test('the roster keeps its CSV download and the way to the import', () => {
  const list = read(PARTICIPANTS);
  assert.match(list, /participantExportFilename\(state\.eventName, "csv"\)/u, 'download target stays');
  assert.match(list, /<ImportWizard eventId=\{eventId\}/u, 'import route stays');
  assert.match(list, /명단 가져오기/u, 'import action stays and matches its destination');
  assert.doesNotMatch(list, /button-primary" href=\{`\/console\/events\/\$\{encodeURIComponent\(eventId\)\}\/participants\/import`\}/u, 'import is no longer a full-width primary');
});

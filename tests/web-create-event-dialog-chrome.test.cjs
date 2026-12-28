'use strict';

// Event create/duplicate sticky chrome: long forms keep an always-visible
// exit (header 닫기 + sticky footer) without touching shared CSS or other
// ConsoleDialog callers. Source-only pins; behavior proof stays with the
// parent integration audit (build/DB/browser owned by parent).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const WEB = path.join(__dirname, '..', 'apps', 'web');
const read = (rel) => fs.readFileSync(path.join(WEB, rel), 'utf8');

test('event-card-a2 audit proves sticky chrome in an isolated browser without weakening guards', () => {
  const root = path.join(__dirname, '..');
  const audit = fs.readFileSync(path.join(root, 'scripts', 'web-event-card-a2-audit.cjs'), 'utf8');
  // Matrix covers new/duplicate, client subview, error and keyboard at 4 sizes.
  assert.match(audit, /stickyViewports/u);
  assert.match(audit, /width: 1280, height: 900/u);
  assert.match(audit, /width: 1280, height: 600/u);
  assert.match(audit, /width: 390, height: 844/u);
  assert.match(audit, /width: 320, height: 568/u);
  assert.match(audit, /stickyHitOk/u, 'center hit-test proves chrome does not cover the target');
  assert.match(audit, /elementFromPoint/u);
  assert.match(audit, /header close at /u);
  assert.match(audit, /footer cancel at /u);
  assert.match(audit, /footer submit at /u);
  assert.match(audit, /last field reachable at /u);
  assert.match(audit, /copy-without-source error at /u);
  assert.match(audit, /copy mode names itself before a source is chosen/u);
  assert.match(audit, /복제할 원본 행사를 선택하세요/u, 'error path stays local (no event created)');
  assert.match(audit, /dirty copy-error Escape asks at /u);
  assert.match(audit, /#create-date'\)\.fill\('2027-02-10'\)/u, 'required date filled through real UI past native validation');
  assert.match(audit, /client subview header close at /u);
  assert.match(audit, /client subview titles the actual task at /u);
  assert.match(audit, /client subview description stays readable at /u);
  assert.match(audit, /client subview first field stays reachable at /u);
  assert.match(audit, /narrow client footer does not over-occupy at /u);
  assert.match(audit, /narrow client actions share one row at /u);
  assert.match(audit, /narrow event footer does not over-occupy at /u);
  assert.match(audit, /narrow event actions share one row at /u);
  assert.match(audit, /narrow event actions use the footer width at /u);
  assert.match(audit, /narrow event buttons keep usable widths at /u);
  assert.match(audit, /narrow event button text renders without clipping at /u);
  assert.match(audit, /narrow event buttons stay height-balanced at /u);
  assert.match(audit, /wordRects/u, 'word Range rects prove no mid-syllable break');
  assert.match(audit, /address hint keeps keep-all wrapping at 320/u);
  assert.match(audit, /하이픈 stays on one line at 320/u);
  assert.match(audit, /customer description keeps keep-all wrapping at 320/u);
  assert.match(audit, /#create-event-title-description span/u, 'computed style read from the actual text span, not the shared wrapper');
  assert.match(audit, /stays on one line at 320/u);
  assert.match(audit, /narrow client actions use the footer width at /u);
  assert.match(audit, /narrow client button text renders without clipping at /u);
  assert.match(audit, /client subview back at /u);
  assert.match(audit, /client subview submit at /u);
  assert.match(audit, /Tab from client submit wraps to header close/u, 'single trap wrap kept');
  assert.match(audit, /Shift\+Tab from header close wraps to client submit/u);
  assert.match(audit, /dirty header close asks first/u, 'dirty confirm kept on the new header close');
  assert.match(audit, /저장하지 않고 닫을까요/u);
  assert.match(audit, /dialog-sticky-new-/u);
  assert.match(audit, /dialog-sticky-new-scrolled-/u);
  assert.match(audit, /dialog-sticky-copy-error-/u);
  assert.match(audit, /dialog-sticky-client-/u);
  assert.match(audit, /EVENTOUCH_CAPTURE_ROOT/u, 'captures stay under the existing capture root');
  // Existing behavior guards stay intact.
  assert.match(audit, /delayed duplicate still saves exactly one event/u);
  assert.match(audit, /lost response retried with the identical command id/u);
  assert.match(audit, /same-id retry replays exactly one record/u);
  assert.match(audit, /unresolved mode radios are disabled/u);
  assert.match(audit, /unresolved source select is disabled/u);
  assert.match(audit, /unresolved original name is read-only/u);
  assert.match(audit, /status-only check is available/u);
  assert.match(audit, /console-390-final\.png/u, 'existing 390 capture kept');
  assert.match(audit, /no page errors through the audit/u);
});

test('the shared dialog draws its title, its guarded close and its footer', () => {
  const shell = read('app/console/console-ui/ConsoleDialog.tsx');
  // Non-sticky path stays byte-identical for all other callers.
  assert.match(shell, /<h2 id=\{headingId\}>\{title\}<\/h2>/u);
  assert.match(shell, /<div className="dialog-actions">\{footer\}<\/div>/u);
  assert.match(shell, /onClick=\{\(\) => requestClose\(\)\}/u, 'header close reuses busy+canClose gate');
  assert.match(shell, /disabled=\{busy\}/u);
  assert.doesNotMatch(shell, /#[0-9a-fA-F]{3,8}\b/u, 'sticky chrome uses tokens only');
});

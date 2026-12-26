'use strict';

// Report output is the slide deck. The preview and PDF tab is local
// presentation: no new server endpoint, version, command, or receipt, and
// the old A4/16:9 document view switch and clone-print path are gone.
// Source-only assertions; rendered verification happens against live builds
// outside the suite.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const DIR = path.join(ROOT, 'apps/web/app/console/events/[id]/reports');
const reports = fs.readFileSync(path.join(DIR, 'ReportsWorkspace.tsx'), 'utf8');
const view = fs.readFileSync(path.join(DIR, '[reportId]/slides/SlidesView.tsx'), 'utf8');
const viewCss = fs.readFileSync(path.join(DIR, '[reportId]/slides/slides-view.module.css'), 'utf8');
const globals = fs.readFileSync(path.join(ROOT, 'apps/web/app/globals.css'), 'utf8');

test('the ratio is a stored report setting (16:9 or 4:3), not a screen-only view switch', () => {
  assert.doesNotMatch(reports, /printLayout|reportDocWide|reportDocA4|발표용 16:9/);
  assert.match(reports, /ratio/);
  const catalogue = require(path.join(ROOT, 'apps/web/lib/report-slides.cjs'));
  assert.deepEqual([...catalogue.RATIOS], ['16:9', '4:3']);
  assert.equal(catalogue.DEFAULT_RATIO, '16:9');
});

test('PDF output uses the slide view with one slide per page and no new receipts', () => {
  assert.match(view, /@page \{ size: \$\{PAGE_SIZE\[ratio\]\}; margin: 0; \}/);
  assert.match(viewCss, /break-after: page;/);
  assert.match(view, /window\.print\(\)/);
  assert.doesNotMatch(globals, /report-printing|eventouch-report-print/, 'the document clone print styles are removed');
  for (const command of ['report.create', 'report.update', 'report.publish', 'report.successor']) {
    assert.ok(reports.includes(`"${command}"`), `${command} stays the only report surface`);
  }
  assert.doesNotMatch(reports, /report\.print|report\.export|report\.layout/, 'no new report command, endpoint, or receipt');
  assert.match(reports, /Keep this handoff outside the slide desk/, 'live handoff stays out of the PDF');
});

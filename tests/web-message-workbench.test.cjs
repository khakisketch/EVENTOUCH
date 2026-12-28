'use strict';

// Approved B composition. Behavioral suites still own command permissions,
// receipts, reload validation and recipient scope; this pins the new seams.
const { test } = require('node:test');
const { readMessageWorkspaceSource } = require('./helpers/message-sources.cjs');
const { WORK_TABS } = require('./helpers/work-tabs.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const source = readMessageWorkspaceSource();
const css = require('./helpers/message-sources.cjs').readMessageStyles();

// W20: every entry routes to the dedicated compose screen (?copy=/?edit=/
// ?template=) or applies the recipient handoff on the list; nothing opens
// an inline composer anymore. Blocked reloads land on the real submit.
test('handoff, template use and failed-reload recovery route to the compose screen', () => {
  assert.match(source, /messages\/compose\?copy=/u, 'reload routes through the compose route');
  assert.match(fs.readFileSync(path.join(__dirname, '../apps/web/app/console/events/[id]/messages/templates/TemplatesHome.tsx'), 'utf8'), /\/messages\/compose\?template=/u, 'template use routes through the compose route');
  assert.match(source, /messages\/compose\?edit=/u, 'reservation edit routes through the compose route');
  assert.match(source, /readRecipientStatusHandoff\(window\.location\.search\)/u, 'the roster handoff applies on the list');
  assert.match(source, /document\.getElementById\("campaign-submit"\)/u, 'the blocked recovery lands on the submit');
  assert.match(source, /id="message-history-search"/u);
  // Writing column plus the preview as the narrow side column.
});

test('history row actions keep the full 44px touch target', () => {
  // The narrowest row action (상세, two syllables) measured 41.98px wide in
  // isolated Chromium at 320px. Height alone is not the floor: the campaign
  // action buttons carry an explicit minimum width as well.
  // Reopened 2026-11-20 (shared gaps): both floors come from the one shared `.product-action` rule (product-ui.css), so the
  // per-screen 44px declarations were removed; only the type size and padding stay local.
  const productUi = fs.readFileSync(path.join(__dirname, '../apps/web/app/product-ui.css'), 'utf8');
  assert.match(productUi, /\.product-action \{[^}]*min-block-size: var\(--control-min-size\);[^}]*min-inline-size: var\(--control-min-size\)/su, 'width and height floors hold the shortest label');
  const actionsAt = css.indexOf('.campaignActions :is([data-product-action], [data-action-variant])');
  const actionsWindow = css.slice(actionsAt, css.indexOf('}', actionsAt) + 1);
  assert.doesNotMatch(actionsWindow, /min-(?:width|height):\s*(?:[0-3]\d|4[0-3])px/u, 'no local rule lowers the shared 44px floor');
});

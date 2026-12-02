'use strict';

// Approved B composition. Behavioral suites still own command permissions,
// receipts, reload validation and recipient scope; this pins the new seams.
const { test } = require('node:test');
const { WORK_TABS } = require('./helpers/work-tabs.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../apps/web/app/console/events/[id]/messages/MessagingWorkspace.tsx'), 'utf8');
const css = fs.readFileSync(path.join(__dirname, '../apps/web/app/console/events/[id]/messages/MessagingWorkspace.module.css'), 'utf8');

test('message workbench leads with comparable history and mounts the draft without clearing it', () => {
  assert.match(source, /\{history\}\{scheduled\}\{composer\}\{templates\}\{autoNotify\}/u);
  assert.match(source, /<ConsoleSectionNav mode="tabs" variant="switch" label=\{MESSAGE_WORK_TABS\.navLabel\}/u);
  assert.match(WORK_TABS, /navLabel: "메시지 업무"/u);
  assert.match(source, /\[historyOpen, setHistoryOpen\] = useState\(true\)/u);
  assert.match(source, /\[composerOpen, setComposerOpen\] = useState\(false\)/u);
  assert.match(source, /id="message-composer" hidden=\{!composerOpen\}/u);
  assert.match(source, /<table role="table" className=\{styles\.historyTable\}>/u);
  for (const label of ['발송 제목', '채널', '대상', '요청·예약', '상태', '작업']) assert.ok(source.includes(`<th role="columnheader" scope="col">${label}</th>`));
  assert.match(source, /<tbody role="rowgroup" ref=\{historyListRef\}>/u);
  assert.match(source, /data-history-row/u);
  const close = source.slice(source.indexOf('id="message-compose-close"'), source.indexOf('id="message-compose-close"') + 450);
  assert.match(close, /setComposerOpen\(false\)/u);
  assert.doesNotMatch(close, /setSelectedIds|setCampaignDraft|campaignCreateRef|postCommand/u);
});

// Reopened 2026-12-02 (owner: V3.3 반영, 결정 3): composing is three steps (composeStep) inside the mounted composer; each entry
// path reveals it, and a reloaded set that needs a decision opens step 1.
test('handoff, template use and failed-reload recovery reveal the mounted composer', () => {
  assert.match(source, /const \[composeStep, setComposeStep\] = useState<1 \| 2 \| 3>\(1\)/u, 'the step is one state of the workspace');
  assert.match(source, /setSelectedIds\(valid\);\s*setComposerOpen\(true\)/u);
  const apply = source.slice(source.indexOf('function applyTemplate('), source.indexOf('function useTemplate('));
  assert.match(apply, /if \(template\.archived\)/u);
  assert.match(apply, /if \(!composerOpen\) \{ focusComposerOnOpenRef\.current = true; revealComposer\(\); \}/u, 'an inline pick never jumps the page');
  assert.match(source, /setSelectedIds\(eligible\);\s*const nextStep = eligible\.length && !excluded && !source\.recipientChangeCount \? 2 : 1;\s*setComposerOpen\(true\)/u);
  assert.match(source, /function reportBlockedReload\(\) \{\s*setComposerOpen\(true\)/u);
  // The opened composer lands on the heading of its step.
  assert.match(source, /document\.getElementById\("campaign-step-heading"\)\?\.focus\(\{ preventScroll: true \}\)/u);
  assert.match(source, /id="message-history-search"/u);
  assert.match(source, /historyScope\.filter/u);
  // Writing column plus the preview as the narrow side column.
  assert.match(css, /\.stepLayout \{[^}]*grid-template-columns: minmax\(0, 1fr\) minmax\(260px, 320px\)/u, 'writing column plus one narrow preview');
  assert.match(css, /\.historyTable tr\[data-history-row\]/u, 'mobile retains every field and action in compact records');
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
  assert.ok(actionsAt !== -1, 'expected the campaign action button rule');
  const actionsWindow = css.slice(actionsAt, css.indexOf('}', actionsAt) + 1);
  assert.doesNotMatch(actionsWindow, /min-(?:width|height):\s*(?:[0-3]\d|4[0-3])px/u, 'no local rule lowers the shared 44px floor');
});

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
const css = fs.readFileSync(path.join(__dirname, '../apps/web/app/console/events/[id]/messages/MessagingWorkspace.module.css'), 'utf8');

test('message workbench leads with comparable history; the draft lives on the compose route', () => {
  // v1.2 (2026-12-17): the history shows on the send rows (문자(알림톡) 발송, 문자 발송 대기 목록); the templates and auto-notify
  // render in the same workbench on 안내 문자 관리 (view "templates"), whose two tabs are 템플릿 | 자동 안내.
  assert.match(source, /<MessageWorkbench history=\{view === "templates" \? null : renderHistory\(\)\} templates=\{/u, 'history, templates and auto-notify render in the workbench; the composer is a route');
  assert.match(source, /<ConsoleSectionNav mode="tabs" variant="switch" label=\{MESSAGE_TEMPLATE_WORK_TABS\.navLabel\}/u);
  assert.match(WORK_TABS, /MESSAGE_TEMPLATE_WORK_TABS: WorkTabsSpec = \{\s*ariaLabel: "안내 문자 관리 화면",\s*navLabel: "안내 문자 관리 업무"/u);
  assert.match(WORK_TABS, /\{ id: "history-heading", label: "발송 관리" \}/u, 'history keeps its heading id, no removed reservation tab');
  assert.match(WORK_TABS, /\{ id: "auto-notify-heading", label: "자동 안내" \}/u);
  assert.doesNotMatch(source, /historyOpen|기록 목록 접기|기록 목록 펼치기/u, "W39: the history list is never folded");
  assert.doesNotMatch(source, /composerOpen|id="message-composer"/u, 'no inline composer remains');
  assert.match(source, /<table role="table" className=\{styles\.historyTable\}>/u);
  for (const label of ['메시지', '채널', '대상', '발송 일시', '상태', '발송 방식']) assert.ok(source.includes(`<th role="columnheader" scope="col">${label}</th>`), `history column: ${label}`);
  assert.match(source, /<tbody role="rowgroup" ref=\{historyListRef\}>/u);
  assert.match(source, /data-history-row/u);
  // Leaving compose is a route back to the list (href keeps closeReturn),
  // never an inline close that could clear the draft.
  assert.match(source, /id="campaign-compose-cancel"/u, 'compose cancel returns to the list');
  assert.match(source, /composeReturnHref/u, 'the return keeps closeReturn');
  assert.doesNotMatch(source, /id="message-compose-close"/u, 'no inline close button remains');
});

// W20: every entry routes to the dedicated compose screen (?copy=/?edit=/
// ?template=) or applies the recipient handoff on the list; nothing opens
// an inline composer anymore. Blocked reloads land on the real submit.
test('handoff, template use and failed-reload recovery route to the compose screen', () => {
  assert.match(source, /messages\/compose\?copy=/u, 'reload routes through the compose route');
  assert.match(source, /messages\/compose\?template=/u, 'template use routes through the compose route');
  assert.match(source, /messages\/compose\?edit=/u, 'reservation edit routes through the compose route');
  assert.match(source, /readRecipientStatusHandoff\(window\.location\.search\)/u, 'the roster handoff applies on the list');
  assert.match(source, /function reportBlockedReload\(\)/u);
  assert.match(source, /document\.getElementById\("campaign-submit"\)/u, 'the blocked recovery lands on the submit');
  assert.match(source, /id="message-history-search"/u);
  assert.match(source, /historyScope\.length/u, 'the search count reads the filtered scope');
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

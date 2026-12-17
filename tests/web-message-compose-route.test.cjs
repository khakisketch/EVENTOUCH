'use strict';

// 2-1 message compose route foundation (plan §5 row 2-1, W14) as activated
// in 2-5a: the writing screen lives at /console/events/[id]/messages/compose
// and the route shell delegates to the shared workspace in compose mode
// (all three sections together, review in a modal). Source-only; browser
// exercise belongs to the smoke pass.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const navigation = require('../apps/web/app/console/console-navigation.ts');

const APP = path.join(__dirname, '..', 'apps/web/app/console');
const read = (rel) => fs.readFileSync(path.join(APP, rel), 'utf8');
const navSrc = fs.readFileSync(path.join(APP, 'console-navigation.ts'), 'utf8');

test('the compose address resolves to its own page without rewriting the list address', () => {
  assert.deepEqual(navigation.resolveConsolePage('/console/events/e%201/messages/compose'), { pageId: 'messageCompose', eventId: 'e 1' });
  assert.deepEqual(navigation.resolveConsolePage('/console/events/e%201/messages/compose/?x=1#h'), { pageId: 'messageCompose', eventId: 'e 1' }, 'query, hash and a trailing slash are ignored');
  assert.deepEqual(navigation.resolveConsolePage('/console/events/e/messages'), { pageId: 'messages', eventId: 'e' }, 'the list still resolves');
  assert.equal(navigation.resolveConsolePage('/console/events/e/messages/compose/extra'), null, 'no arbitrary descendants');
  assert.equal(navigation.resolveConsolePage('/console/events/e/messages/extra'), null, 'other descendants still do not masquerade');
});

test('the compose page registers, links, lights the message rail item and stays off the menu', () => {
  assert.equal(navigation.CONSOLE_PAGES.messageCompose.title, '메시지 작성');
  assert.equal(navigation.consolePageHref('messageCompose', 'e 1'), '/console/events/e%201/messages/compose');
  assert.equal(navigation.consolePageHref('messageCompose', ''), undefined, 'no id yields no link');
  assert.equal(navigation.railPageFor('messageCompose'), 'messages', 'the rail lights 메시지');
  assert.ok(navigation.RAIL_HIDDEN_PAGE_IDS.includes('messageCompose'), 'no rail row of its own');
  assert.ok(!navigation.EVENT_RAIL_PAGE_IDS.includes('messageCompose'));
  // The menu-search terms stay on the list destination (writing is not a menu item).
  assert.deepEqual(navigation.consolePageDescription('messageCompose'), navigation.CONSOLE_PAGES.messages.description, 'the compose screen shares the message description line');
});

test('the rail card keeps the current menu page when switching events, except compose which falls back to the list', () => {
  const switcher = read('console-ui/EventSwitcher.tsx');
  assert.match(switcher, /eventSwitchPageFor\(pageId\)/u);
  assert.equal(navigation.eventSwitchPageFor('messageCompose'), 'messages', 'a draft never crosses to another event');
  for (const pageId of ['overview', 'messages', 'participants', 'operations']) assert.equal(navigation.eventSwitchPageFor(pageId), pageId, `${pageId} switches to itself`);
});

test('the first-entry skeleton keeps the compose header and draws no tab row', () => {
  const skeleton = read('console-ui/ConsoleRouteSkeleton.tsx');
  assert.match(skeleton, /ENTERED_PARENT[^=]*= \{[^}]*messageCompose: "messages"/u, 'the back link names 메시지');
  const view = read('console-ui/ConsoleViewSwitch.tsx');
  assert.match(view, /if \(pageId === "messageCompose"\) return null;/u, 'no tab row is drawn ahead of the compose workspace');
  // v1.2 (2026-12-17): the held tab rows are 기본 설정 and 안내 문자 관리 (템플릿 | 자동 안내); the send list screens hold none.
  assert.match(view, /PENDING_WORK_TABS[^=]*= \{\s*settings: SETTINGS_WORK_TABS,\s*messageTemplates: MESSAGE_TEMPLATE_WORK_TABS,\s*\};/u, 'the list skeleton holds the tabs of the screens that have them');
});

test('the close return carries the compose address and the drafts stay on the event', () => {
  const { closeHandoffHref } = require('../apps/web/app/console/console-event-close.ts');
  const href = closeHandoffHref('/console/events/e/messages/compose', 'e', 'r');
  const parsed = new URL(href, 'https://eventouch.invalid');
  assert.equal(parsed.pathname, '/console/events/e/messages/compose');
  assert.ok(parsed.searchParams.get('closeReturn'), 'the return intent survives');
  assert.throws(() => closeHandoffHref('/console/events/e/messages/compose/extra', 'e'), 'deeper compose descendants are rejected');
  assert.throws(() => closeHandoffHref('/console/events/other/messages/compose', 'e'), 'the event id stays bound');
});

test('the compose route delegates to the shared workspace in compose mode', () => {
  // 2-5a activation: the route shell is a thin host; MessagingWorkspace
  // owns the standalone header (messageCompose, back to the list with
  // closeReturn, one-line description), the read states and the sections.
  const shell = read('events/[id]/messages/compose/ComposeWorkspace.tsx');
  assert.match(shell, /<MessagingWorkspace key=\{eventId\} eventId=\{eventId\} mode="compose" \/>/u, 'the route renders the shared workspace in compose mode');
  assert.match(shell, /import MessagingWorkspace from "\.\.\/MessagingWorkspace";/u);
  assert.doesNotMatch(shell, /postCommand|message\.create|template\.save|autoNotify\.save|event\.stage/u, 'shell names no command');
});

test('S1: the foundation changes no server, command or receipt surface', () => {
  const close = read('console-event-close.ts');
  const commands = [...read('events/[id]/messages/compose/ComposeWorkspace.tsx').matchAll(/"(message|template|autoNotify|event)\.[a-z.-]+"/gu)].map((m) => m[0]);
  assert.deepEqual(commands, [], 'the compose foundation names no command');
  assert.match(close, /"messages\/compose"/u, 'only the close-return allowlist names the new address');
});

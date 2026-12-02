'use strict';

// 2-1 message compose route foundation (plan §5 row 2-1, W14): the writing
// screen lives at /console/events/[id]/messages/compose. The list keeps its
// own composer until the 2-5 cutover, so nothing here may change the existing
// message flow or touch the server/commands. Source-only; a browser render
// would need the bootstrap fixture (2-2+).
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
  assert.match(view, /PENDING_WORK_TABS[^=]*= \{\s*settings: SETTINGS_WORK_TABS,\s*programs: PROGRAMS_WORK_TABS,\s*messages: MESSAGE_WORK_TABS,\s*\};/u, 'the list skeleton still holds the 4 tabs until 3-1');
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

test('the compose shell mirrors the list header and read states, and writes nothing', () => {
  const shell = read('events/[id]/messages/compose/ComposeWorkspace.tsx');
  assert.match(shell, /<ConsolePage pageId="messageCompose" eventId=\{eventId\} back=\{back\} description=\{description\}>/u, 'entered header with the list as back');
  assert.match(shell, /노출, 발송 대상과 내용을 확인한 후 메시지를 보냅니다|발송 대상과 내용을 확인한 후 메시지를 보냅니다/u, 'the W14 one-line description');
  assert.match(shell, /<ConsoleStatePanel\s*\n?\s*kind="loading" shape="form"\s*\n?\s*message="메시지 작성 화면을 불러오고 있습니다\."/u, 'loading reuses the form shape');
  assert.match(shell, /kind="failed"/u, 'failed keeps retry and the list link');
  assert.match(shell, /메시지 발송을 관리할 운영 권한이 없습니다\./u, 'no manage permission keeps the list copy');
  assert.match(shell, /보관된 행사는 읽기 전용입니다\. 발송 기록은 볼 수 있지만 새로 발송·예약·취소할 수 없습니다\./u, 'archived keeps the list copy');
  assert.match(shell, /id="messageCompose"|<ConsoleNotice[\s\S]*role="status"/u, 'connection state is read-only');
  assert.doesNotMatch(shell, /postCommand|consoleFetch\(`\/api\/events\/\$\{encodeURIComponent\(eventId\)\}\/commands`|message\.create|template\.save|autoNotify\.save|event\.stage|useConsoleDraftGuard|useState\(.+[Dd]raft|AudienceSection|ContentSection|ScheduleSection|SendReviewDialog|ComposeWorkspace\.module\.css/u, 'foundation: no writes, no sections, no guards, no new styles');
  assert.doesNotMatch(navSrc, /case "messageCompose":\s*\n\s*return `\$\{base\}\/messages\/compose`[^]*railPageFor\("messageCompose"\)/su, 'navigation stays a metadata registry');
});

test('S1: the foundation changes no server, command or receipt surface', () => {
  const close = read('console-event-close.ts');
  const commands = [...read('events/[id]/messages/compose/ComposeWorkspace.tsx').matchAll(/"(message|template|autoNotify|event)\.[a-z.-]+"/gu)].map((m) => m[0]);
  assert.deepEqual(commands, [], 'the compose foundation names no command');
  assert.match(close, /"messages\/compose"/u, 'only the close-return allowlist names the new address');
});

'use strict';

// Owner 2026-12-14: an agency runs one event on the day ("대행사가 여러개를 하지 않을 거 아니야"), so with exactly one
// 진행 중 event the first console landing opens its 개요; the 개요 carries 「공지 올리기」, which saves and publishes a notice
// in one dialog ("관리자에 들어가서 행사페이지가고 공지 작성 누르고가 너무 불편").

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, 'apps/web/app', rel), 'utf8');
const entry = require('../apps/web/app/console/console-auto-entry.ts');

test('only a single 진행 중 event is opened straight away', () => {
  assert.equal(entry.soleLiveEventId([]), null);
  assert.equal(entry.soleLiveEventId([{ id: 'a', stage: 'READY' }, { id: 'b', stage: 'CLOSED' }]), null);
  assert.equal(entry.soleLiveEventId([{ id: 'a', stage: 'READY' }, { id: 'b', stage: 'LIVE' }]), 'b');
  assert.equal(entry.soleLiveEventId([{ id: 'a', stage: 'LIVE' }, { id: 'b', stage: 'LIVE' }]), null, 'two live events keep the list');
});

test('the directory opens the live event once per tab, never over a filtered address, and sign-in re-arms it', () => {
  const home = read('console/ConsoleHome.tsx');
  assert.match(home, /takeConsoleAutoEntry\(\) && !window\.location\.search/u);
  assert.match(home, /router\.replace\(`\/console\/events\/\$\{encodeURIComponent\(liveId\)\}`\)/u);
  const login = read('login/LoginForm.tsx');
  assert.match(login, /resetConsoleAutoEntry\(\);\s*router\.push\(destination\)/u);
  // 2026-12-25: a tab opened on an event by a link has had its landing, so the first 「전체 행사」 shows the list.
  assert.match(read('console/ConsoleShell.tsx'), /if \(pathname !== "\/console"\) takeConsoleAutoEntry\(\);\s*\}, \[pathname\]\)/u);
});

test('unread notices say 새 소식 N with a dot in the event color (owner 2026-12-23 picture; replaces the 2026-12-14 outline and count badge)', () => {
  const tiles = read('event/[slug]/home/HomeTiles.tsx');
  assert.match(tiles, /note=\{fresh \? `새 소식 \$\{fresh\}`/u);
  assert.match(tiles, /\{fresh \? <i className=\{T\.dot\} aria-hidden="true" \/> : null\}/u);
  const css = read('event/[slug]/home/home-tiles.module.css');
  assert.match(css, /\.dot \{[^}]*background: var\(--ev-accent/u);
  assert.doesNotMatch(css + tiles, /data-alert|\.count\b/u);
});


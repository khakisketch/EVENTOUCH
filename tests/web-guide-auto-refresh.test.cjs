'use strict';

// W55 (2026-12-05): the event guide refreshes when its reader returns, and keeps
// the screen they are reading when the event cannot be loaded.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');

const WEB = path.join(__dirname, '..', 'apps/web');
const ts = createRequire(path.join(WEB, 'package.json'))('typescript');
const read = (file) => fs.readFileSync(path.join(WEB, file), 'utf8');

function load() {
  const out = ts.transpileModule(read('lib/refresh-on-return.ts'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(out, { module, exports: module.exports });
  return module.exports;
}

function screen(canLoad = async () => true, restored = false) {
  const { watchScreenReturn, RETURN_REFRESH_GAP_MS } = load();
  // Separate targets, and removal needs the same function, as in a browser.
  const target = () => {
    const listeners = new Map();
    return {
      listeners,
      addEventListener: (type, fn) => listeners.set(type, fn),
      removeEventListener: (type, fn) => { if (listeners.get(type) === fn) listeners.delete(type); },
    };
  };
  const win = target();
  const doc = { ...target(), visibilityState: 'visible' };
  const view = { clock: 0, refreshes: 0, probes: 0, win, doc, gap: RETURN_REFRESH_GAP_MS };
  view.stop = watchScreenReturn({
    win, doc, restored, now: () => view.clock,
    canLoad: () => { view.probes += 1; return canLoad(); },
    refresh: () => { view.refreshes += 1; },
  });
  view.fire = async (type, event = {}) => {
    (type === 'visibilitychange' ? doc : win).listeners.get(type)?.(event);
    await new Promise((resolve) => setImmediate(resolve));
  };
  return view;
}

test('returning to the screen refreshes once the gap has passed', async () => {
  const view = screen();
  await view.fire('visibilitychange');
  assert.equal(view.probes, 0, 'a page that just loaded is left alone');
  view.clock = view.gap;
  await view.fire('visibilitychange');
  assert.equal(view.refreshes, 1);
  await view.fire('visibilitychange');
  assert.equal(view.refreshes, 1, 'the gap starts again after a refresh');
});

test('a hidden screen is not refreshed', async () => {
  const view = screen();
  view.clock = view.gap;
  view.doc.visibilityState = 'hidden';
  await view.fire('visibilitychange');
  await view.fire('online');
  assert.equal(view.probes, 0);
});

test('a failed or refused read keeps the screen and the next return tries again', async () => {
  const answers = [() => Promise.reject(new Error('offline')), async () => false, async () => true];
  const view = screen(() => answers.shift()());
  view.clock = view.gap;
  await view.fire('visibilitychange');
  await view.fire('visibilitychange');
  assert.equal(view.refreshes, 0);
  await view.fire('online');
  assert.equal(view.refreshes, 1);
});

test('a restored page refreshes without waiting; a first show does not', async () => {
  const view = screen();
  await view.fire('pageshow', { persisted: false });
  assert.equal(view.probes, 0);
  await view.fire('pageshow', { persisted: true });
  assert.equal(view.refreshes, 1);
});

test('events during one check start no second check, and nothing runs after leaving', async () => {
  let answer;
  const view = screen(() => new Promise((resolve) => { answer = resolve; }));
  view.clock = view.gap;
  await view.fire('visibilitychange');
  await view.fire('online');
  assert.equal(view.probes, 1);
  view.stop();
  answer(true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(view.refreshes, 0);
  assert.equal(view.win.listeners.size + view.doc.listeners.size, 0);
});

test('a kept copy shown again is checked at once, and stays due until a read succeeds', async () => {
  const answers = [false, true];
  const view = screen(async () => answers.shift(), true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(view.probes, 1);
  assert.equal(view.refreshes, 0);
  await view.fire('visibilitychange');
  assert.equal(view.refreshes, 1, 'no gap while the screen is known to be old');
});

test('a return during a failing check is tried once more', async () => {
  const answers = [];
  const view = screen(() => new Promise((resolve) => answers.push(resolve)));
  view.clock = view.gap;
  await view.fire('visibilitychange');
  await view.fire('online');
  answers[0](false);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(view.probes, 2);
  answers[1](false);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(view.probes, 2, 'no retry loop without another return');
});

test('the public guide mounts the refresher', () => {
  assert.match(read('app/event/[slug]/page.tsx'), /<GuideAutoRefresh slug=\{slug\} renderedAt=\{Date\.now\(\)\} \/>/u);
});

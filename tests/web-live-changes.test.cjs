'use strict';

// 다른 기기의 변경을 새로고침 없이 따라가는 부분(apps/web/lib/live-changes.ts, HD10)을 가짜 시계·가짜 응답으로 돌린다.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

const WEB = path.join(__dirname, '..', 'apps', 'web');
const ts = createRequire(path.join(WEB, 'package.json'))('typescript');
const read = (file) => fs.readFileSync(path.join(WEB, file), 'utf8').replace(/\r\n/gu, '\n');
const CODE = ts.transpileModule(read('lib/live-changes.ts'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;

function load() {
  let now = 0;
  let sequence = 0;
  const timers = new Map();
  const env = { version: '1.1', status: 200, asked: 0, invalidated: 0, popup: false, visible: 'visible', offline: false, delay: 0 };
  const events = new Map();
  const window = {
    setTimeout: (fn, ms) => { timers.set(++sequence, { fn, at: now + ms }); return sequence; },
    clearTimeout: (id) => { timers.delete(id); },
  };
  const document = {
    get visibilityState() { return env.visible; },
    querySelector: () => (env.popup ? {} : null),
    addEventListener: (type, fn) => { events.set(fn, type); },
    removeEventListener: (type, fn) => { events.delete(fn); },
  };
  const effects = [];
  const react = { useRef: (value) => ({ current: value }), useEffect: (fn) => { effects.push(fn); } };
  const modules = {
    react,
    './console-api': { invalidateConsoleReads: () => { env.invalidated += 1; } },
    './operator-context': { operatorFetch: async (url) => {
      env.asked += 1; env.url = url;
      if (env.offline) throw new Error('offline');
      if (env.delay) await new Promise((done) => window.setTimeout(done, env.delay));
      return { ok: env.status === 200, status: env.status, json: async () => ({ version: env.version }) };
    } },
  };
  const module = { exports: {} };
  new Function('module', 'exports', 'require', 'window', 'document', 'Date', CODE)(module, module.exports, (name) => modules[name], window, document, { now: () => now });
  const settle = async () => { for (let i = 0; i < 12; i += 1) await Promise.resolve(); };
  const pass = async (ms) => {
    await settle();
    for (const end = now + ms; ;) {
      const next = [...timers].filter(([, timer]) => timer.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!next) { now = end; break; }
      timers.delete(next[0]); now = next[1].at; next[1].fn(); await settle();
    }
  };
  const mount = (...args) => { module.exports.useLiveReload(...args); return effects.pop()(); };
  return { ...module.exports, env, pass, mount, timers, wake: async () => { for (const fn of [...events.keys()]) fn(); await settle(); } };
}

test('a change made on another device reloads the screen within about a second, and nothing reloads without one', async () => {
  const live = load();
  let reloads = 0;
  live.mount('event 1', () => { reloads += 1; });
  await live.pass(5000);
  assert.equal(reloads, 0, 'the first answer is only the starting point');
  assert.equal(live.env.url, '/api/events/event%201/version');
  live.env.version = '1.2';
  await live.pass(1100);
  assert.equal(reloads, 1);
  assert.equal(live.env.invalidated, 1, 'an older read cannot answer the reload');
  await live.pass(10000);
  assert.equal(reloads, 1);
});

test('several screens of one tab share one check, and the last one to leave stops it', async () => {
  const live = load();
  const stops = [live.mount('e', () => {}), live.mount('e', () => {})];
  await live.pass(3000);
  assert.ok(live.env.asked <= 4, `asked ${live.env.asked} times in 3 seconds`);
  stops.forEach((stop) => stop());
  const asked = live.env.asked;
  await live.pass(10000);
  assert.equal(live.env.asked, asked);
  assert.equal(live.timers.size, 0, 'no timer is left behind');
});

test('a popup, unsaved input or the screen\'s own hold delays the reload and never drops it', async () => {
  for (const block of ['popup', 'draft', 'held']) {
    const live = load();
    let blocked = true;
    let reloads = 0;
    if (block === 'draft') live.holdLiveReloads(() => blocked);
    live.mount('e', () => { reloads += 1; }, { held: () => block === 'held' && blocked });
    await live.pass(1500);
    live.env.popup = block === 'popup';
    live.env.version = '1.2';
    await live.pass(20000);
    assert.equal(reloads, 0, block);
    blocked = false; live.env.popup = false;
    await live.pass(500);
    assert.equal(reloads, 1, block);
  }
});

test('a screen that only shows live values reloads under a popup too', async () => {
  const live = load();
  let reloads = 0;
  live.mount('e', () => { reloads += 1; }, { always: true });
  await live.pass(1500);
  live.env.popup = true; live.env.version = '2.1';
  await live.pass(1100);
  assert.equal(reloads, 1);
});

test('a busy entrance does not reload without pause, and the last change is always shown', async () => {
  const live = load();
  const seen = [];
  live.mount('e', () => { seen.push(live.env.version); }, { gapMs: 2000 });
  await live.pass(1500);
  for (let i = 0; i < 20; i += 1) { live.env.version = `1.${i + 10}`; await live.pass(500); }
  await live.pass(3000);
  assert.ok(seen.length >= 4 && seen.length <= 7, `${seen.length} reloads in 10 seconds`);
  assert.equal(seen.at(-1), '1.29');
});

test('a slow server gets fewer reloads, a slow network does not, and the pace returns when the server recovers', async () => {
  const run = async (live, count, ms) => { const before = count(); for (let i = 0; i < ms / 500; i += 1) { live.env.version = `${Number(live.env.version) + 1}`; await live.pass(500); } return count() - before; };
  const live = load();
  let reloads = 0;
  live.env.version = '1';
  live.env.delay = 150; // 처음부터 느린 행사장 와이파이
  live.mount('e', () => { reloads += 1; }, { gapMs: 1000 });
  await live.pass(1500);
  const steady = await run(live, () => reloads, 20000);
  assert.ok(steady >= 14, `${steady} reloads in 20 seconds on a slow network`);
  live.env.delay = 700;
  await run(live, () => reloads, 10000);
  const busy = await run(live, () => reloads, 30000);
  assert.ok(busy >= 2 && busy <= 4, `${busy} reloads in 30 seconds while the server is slow`);
  live.env.delay = 150;
  await run(live, () => reloads, 25000);
  assert.ok(await run(live, () => reloads, 20000) >= 14, 'the pace returns');
});

test('a failed reload is tried again, a few times only', async () => {
  const live = load();
  let tries = 0;
  live.mount('e', () => { tries += 1; return tries >= 3; }, { gapMs: 1000 });
  await live.pass(1500);
  live.env.version = '1.2';
  await live.pass(10000);
  assert.equal(tries, 3);
  const never = load();
  let failures = 0;
  never.mount('e', () => { failures += 1; return false; }, { gapMs: 1000 });
  await never.pass(1500);
  never.env.version = '1.2';
  await never.pass(60000);
  assert.equal(failures, 5);
});

test('a hidden tab asks nothing and catches up when it is shown; a lost connection recovers by itself', async () => {
  const live = load();
  let reloads = 0;
  live.mount('e', () => { reloads += 1; });
  await live.pass(1500);
  live.env.visible = 'hidden';
  await live.pass(1500);
  const asked = live.env.asked;
  live.env.version = '1.2';
  await live.pass(30000);
  assert.equal(live.env.asked, asked);
  live.env.visible = 'visible';
  await live.wake();
  await live.pass(10);
  assert.equal(reloads, 1);
  live.env.offline = true;
  await live.pass(10000);
  live.env.version = '1.3';
  live.env.offline = false;
  await live.pass(3100);
  assert.equal(reloads, 2);
});

test('refused checks slow down instead of asking every second', async () => {
  const live = load();
  live.env.status = 403;
  live.mount('e', () => {});
  await live.pass(60000);
  assert.ok(live.env.asked <= 5, `asked ${live.env.asked} times in a minute`);
});

test('every event screen that shows shared data follows other devices', () => {
  const screens = ['app/staff/StaffEventWork.tsx', 'app/staff/DeskArrivals.tsx', 'app/console/ConsoleShell.tsx', 'app/console/EventScreenControl.tsx',
    ...['AttendeeScreenHub.tsx', 'draws/DrawsWorkspace.tsx', 'live/LiveWorkspace.tsx', 'live-board/use-board-data.ts', 'messages/MessagingWorkspace.tsx', 'operations/EntryHome.tsx',
      'page/ThemeWorkspace.tsx', 'participants/ParticipantList.tsx', 'programs/ProgramsWorkspace.tsx', 'programs/use-screens.ts', 'reports/ReportsWorkspace.tsx'].map((file) => `app/console/events/[id]/${file}`)];
  for (const file of screens) assert.match(read(file), /\n {2}useLiveReload\(/u, file);
  // 새 화면은 읽는 길 하나(use-board-data)를 함께 쓴다. 그 길이 다른 기기의 변경을 따라간다.
  for (const file of ['home/EventHome.tsx', 'live-board/LiveBoardWorkspace.tsx', 'notices/NoticesWorkspace.tsx', 'settings/SettingsWorkspace.tsx', 'form/FormHome.tsx', 'operations/GateHome.tsx', 'booths/BoothFrame.tsx',
    'posts/PostsHome.tsx', 'photos/PhotosHome.tsx', 'rewards/RewardsHome.tsx', 'analysis/StatsHome.tsx', 'messages/templates/TemplatesHome.tsx']) {
    assert.match(read(`app/console/events/[id]/${file}`), /useBoardData(?:<[^>]*>)?\(|useEventSteps\(/u, file);
  }
  assert.match(read('app/console/ConsoleShell.tsx'), /if \(source !== "write" && \(!eventId \|\| unsavedInputOpen\(\)\)\) setUpdateAvailable\(true\);/u, 'an event screen asks for a press only over unsaved input');
});

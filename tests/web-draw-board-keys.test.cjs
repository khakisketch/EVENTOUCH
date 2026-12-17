'use strict';

// 운영자 HDMI 보드의 스페이스바 추첨(apps/web/app/screen/[slug]/draw-board-keys.ts)의 상태 전이를 실제 훅으로 돌린다.
// React 대신 useState·useRef·useCallback·useEffect만 흉내 내는 작은 호스트와 가짜 fetch·키 입력을 쓴다(타이머는 멈춰 둔다).
// 지키는 것: 응답을 잃은 멈춤은 같은 요청(같은 commandId·같은 payload)으로만 다시 보내고 새 회전·새 추첨을 만들지 않는다.
// 멈춤은 자기가 멈추는 회전(expectedSpin)을 가리키고, 서버 회전이 없으면 처음 누를 때(또는 멈출 때) 읽은 그 럭키드로우 장면의
// 출력(expectedDisplay)을 보낸다. 둘 다 없으면 보내지 않는다. 답을 모르는 멈춤은 장면·프로그램이 바뀌거나 120초가 지나면 버린다.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

const WEB = path.join(__dirname, '..', 'apps', 'web');
const ts = createRequire(path.join(WEB, 'package.json'))('typescript');
const SOURCE = fs.readFileSync(path.join(WEB, 'app', 'screen', '[slug]', 'draw-board-keys.ts'), 'utf8');
const CODE = ts.transpileModule(SOURCE, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;

const sameDeps = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((value, index) => Object.is(value, b[index]));

// Enough of React to run one hook: state, refs, memoized callbacks and effects (run right after each render).
function createHost() {
  const slots = [];
  let cursor = 0;
  let queue = [];
  const react = {
    useState(initial) {
      const index = cursor++;
      if (!slots[index]) slots[index] = { value: typeof initial === 'function' ? initial() : initial };
      const slot = slots[index];
      return [slot.value, (next) => { slot.value = typeof next === 'function' ? next(slot.value) : next; }];
    },
    useRef(initial) {
      const index = cursor++;
      if (!slots[index]) slots[index] = { current: initial };
      return slots[index];
    },
    useCallback(fn, deps) {
      const index = cursor++;
      const slot = slots[index];
      if (slot && sameDeps(slot.deps, deps)) return slot.fn;
      slots[index] = { fn, deps };
      return fn;
    },
    useEffect(fn, deps) {
      const index = cursor++;
      const slot = slots[index];
      if (slot && sameDeps(slot.deps, deps)) return;
      queue.push(() => {
        if (slot && typeof slot.cleanup === 'function') slot.cleanup();
        const cleanup = fn();
        slots[index] = { deps, cleanup };
      });
    },
  };
  return {
    react,
    render(hook, props) {
      cursor = 0;
      queue = [];
      const out = hook(props);
      const effects = queue;
      queue = [];
      effects.forEach((effect) => effect());
      return out;
    },
  };
}

// The board page: key listeners and timers (held, never fired: no settle timer runs in these tests).
function createWindow() {
  const listeners = new Set();
  return {
    addEventListener(type, fn) { if (type === 'keydown') listeners.add(fn); },
    removeEventListener(type, fn) { if (type === 'keydown') listeners.delete(fn); },
    setTimeout: () => 0,
    clearTimeout: () => {},
    press() {
      const event = { code: 'Space', repeat: false, ctrlKey: false, metaKey: false, altKey: false, target: null, preventDefault() {} };
      for (const fn of [...listeners]) fn(event);
    },
  };
}

const STAGE = { type: 'draw', moduleId: 'm1', ready: true, programId: 'p1', at: '2026-12-17T10:00:00.000Z' };
const P1 = { id: 'p1', moduleId: 'm1', status: 'OPEN', quota: 3, winnerCount: 0, name: '경품 추첨' };

const P2 = { id: 'p2', moduleId: 'm1', status: 'OPEN', quota: 3, winnerCount: 0, name: '두 번째 추첨' };
const stageOf = (display) => ({ status: 200, json: { state: { workspaces: { e1: { drawPrograms: [{ id: 'p1', eligibleCount: 4 }, { id: 'p2', eligibleCount: 4 }], display } } } } });

// One board with an operator session. `answers` decides each command's reply (an Error means the response was lost);
// `answers.bootstrap` overrides the operator read (default: the venue shows P1's ready scene). The hook's clock is `clock.now`.
function board(answers) {
  const host = createHost();
  const win = createWindow();
  const calls = [];
  const clock = { now: Date.parse('2026-12-17T10:00:00.000Z') };
  class FakeDate extends Date {
    static now() { return clock.now; }
  }
  const fetch = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ url, body });
    let answer;
    if (url === '/api/auth/me') answer = { status: 200, json: {} };
    else if (url.endsWith('/bootstrap')) answer = answers.bootstrap ? answers.bootstrap() : stageOf(STAGE);
    else answer = answers[body.command](body, calls);
    answer = await answer;
    if (answer instanceof Error) throw answer;
    return { ok: answer.status >= 200 && answer.status < 300, status: answer.status, json: async () => answer.json };
  };
  const exported = {};
  const module = { exports: exported };
  new Function('require', 'exports', 'module', 'window', 'fetch', 'Date', CODE)(
    (name) => (name === 'react' ? host.react : require(name)), exported, module, win, fetch, FakeDate);
  const { useDrawBoardKeys } = module.exports;
  let props = { eventId: 'e1', active: true, program: P1, serverSpin: null, shownDrawId: null, onDrawn: () => {} };
  const flush = async () => { for (let i = 0; i < 12; i += 1) await new Promise((resolve) => setImmediate(resolve)); };
  const api = {
    calls,
    clock,
    out: null,
    show(next = {}) { props = { ...props, ...next }; api.out = host.render(useDrawBoardKeys, props); return api.out; },
    async press() { win.press(); await flush(); return api.show(); },
    commands: (name) => calls.filter((call) => call.body && call.body.command === name),
    flush,
  };
  return api;
}

const spinStarted = () => ({ status: 200, json: { spin: { programId: 'p1', moduleId: 'm1', startedAt: 'S1', expiresAt: 'S9' } } });
const drawn = () => ({ status: 200, json: { winners: [{ name: '홍길동', kind: 'PERSON' }] } });

async function ready(answers) {
  const b = board(answers);
  b.show();
  await b.flush();
  b.show();
  assert.equal(b.out.operator, true);
  return b;
}

test('lost response: the spin ends on the next poll, the board keeps turning, and the next press resends the same request', async () => {
  let runs = 0;
  const b = await ready({
    'draw.spin.start': spinStarted,
    'draw.program.run': () => (runs += 1) === 1 ? new TypeError('network lost') : drawn(),
    'draw.spin.cancel': () => ({ status: 200, json: {} }),
  });
  await b.press();
  assert.equal(b.out.phase, 'spinning');
  assert.deepEqual(b.commands('draw.spin.start')[0].body.payload, { programId: 'p1', expectedWinners: 0 }, 'the start says how many winners the board saw');
  b.show({ serverSpin: { programId: 'p1', startedAt: 'S1' } });
  await b.press();
  const [first] = b.commands('draw.program.run');
  assert.deepEqual(first.body.payload, { id: 'p1', count: 1, showOnScreen: true, expectedSpin: { programId: 'p1', startedAt: 'S1' } });
  assert.equal(b.out.phase, 'spinning');
  assert.match(b.out.notice, /응답을 확인하지 못했습니다/u);
  // The run did commit: the next poll shows no spin (the result has not reached this board yet).
  b.show({ serverSpin: null });
  b.show();
  assert.equal(b.out.phase, 'spinning', 'never idle while the stop is unknown');
  await b.press();
  const runsSent = b.commands('draw.program.run');
  assert.equal(runsSent.length, 2);
  assert.equal(runsSent[1].body.commandId, first.body.commandId, 'the same command ID: the server replays its receipt');
  assert.deepEqual(runsSent[1].body.payload, first.body.payload, 'byte-for-byte the same request');
  assert.equal(b.commands('draw.spin.start').length, 1, 'no new spin');
  assert.equal(b.out.drawnId, first.body.commandId);
  assert.equal(b.commands('draw.spin.cancel').length, 0);
});

test('lost response, then the board left the draw scene: the stop is forgotten and the next scene starts a fresh spin', async () => {
  const b = await ready({
    'draw.spin.start': spinStarted,
    'draw.program.run': () => ({ status: 502, json: { error: 'bad gateway' } }),
  });
  await b.press();
  b.show({ serverSpin: { programId: 'p1', startedAt: 'S1' } });
  await b.press();
  assert.equal(b.out.phase, 'spinning');
  b.show({ active: false, serverSpin: null });
  b.show();
  assert.equal(b.out.phase, 'idle', 'off the draw scene the board stops turning');
  b.show({ active: true });
  await b.press();
  assert.equal(b.commands('draw.program.run').length, 1, 'the old stop is never replayed over a later scene');
  assert.equal(b.commands('draw.spin.start').length, 2, 'the press is a new spin');
  assert.equal(b.out.phase, 'spinning');
});

test('lost response, then the venue moved to another program: the old stop is dropped and never sent over the new scene', async () => {
  const b = await ready({
    'draw.spin.start': (body) => ({ status: 200, json: { spin: { programId: body.payload.programId, moduleId: 'm1', startedAt: `S-${body.payload.programId}`, expiresAt: 'S9' } } }),
    'draw.program.run': () => new TypeError('network lost'),
  });
  await b.press();
  await b.press();
  assert.equal(b.commands('draw.program.run').length, 1);
  assert.equal(b.out.phase, 'spinning');
  // P2's ready scene is on air now (same module): the board's program changes while the scene stays a draw.
  b.show({ program: P2, serverSpin: null });
  b.show();
  assert.equal(b.out.phase, 'idle');
  await b.press();
  const runs = b.commands('draw.program.run');
  assert.equal(runs.length, 1, 'no P1 stop was resent');
  const starts = b.commands('draw.spin.start');
  assert.equal(starts.length, 2);
  assert.equal(starts[1].body.payload.programId, 'p2', 'the press spins the program on air now');
});

test('a held stop expires after 120 s: the press clears it instead of resending, and the next press starts over', async () => {
  const b = await ready({ 'draw.spin.start': spinStarted, 'draw.program.run': () => new TypeError('network lost') });
  await b.press();
  await b.press();
  assert.equal(b.commands('draw.program.run').length, 1);
  b.clock.now += 119_000;
  await b.press();
  assert.equal(b.commands('draw.program.run').length, 2, 'inside the limit the press resends');
  b.clock.now += 121_000;
  await b.press();
  assert.equal(b.commands('draw.program.run').length, 2, 'past the limit nothing is resent');
  assert.equal(b.out.phase, 'idle');
  assert.match(b.out.notice, /결과를 확인하지 못했습니다/u);
  await b.press();
  assert.equal(b.commands('draw.spin.start').length, 2, 'the following press is a new spin');
  assert.equal(b.commands('draw.program.run').length, 2);
});

test('no server spin and no readable venue output: the stop is not sent at all, nothing is held, and it works once the board can read', async () => {
  let online = false;
  const b = await ready({
    bootstrap: () => (online ? stageOf(STAGE) : new TypeError('network down')),
    'draw.spin.start': () => new TypeError('network down'),
    'draw.program.run': drawn,
  });
  await b.press();
  assert.equal(b.out.phase, 'spinning', 'the board still spins on its own');
  await b.press();
  assert.equal(b.commands('draw.program.run').length, 0, 'an unguarded stop is never sent');
  assert.match(b.out.notice, /연결을 확인한 뒤 다시 눌러 주세요/u);
  assert.equal(b.out.phase, 'spinning');
  online = true;
  await b.press();
  const [run] = b.commands('draw.program.run');
  assert.ok(run, 'the press after the connection is back draws');
  assert.deepEqual(run.body.payload.expectedDisplay, { type: 'draw', moduleId: 'm1', noticeId: '', drawId: '', at: STAGE.at, hidden: false });
  assert.equal(Object.hasOwn(run.body.payload, 'expectedSpin'), false);
});

test('the venue read at the stop shows another scene: nothing is sent', async () => {
  let display = null;
  const b = await ready({
    bootstrap: () => (display ? stageOf(display) : new TypeError('network down')),
    'draw.spin.start': () => new TypeError('network down'),
    'draw.program.run': drawn,
  });
  await b.press();
  display = { type: 'draw', moduleId: 'm1', ready: true, programId: 'p2', at: 'T2' };
  await b.press();
  assert.equal(b.commands('draw.program.run').length, 0, 'another program is on air: P1 is not drawn over it');
  assert.match(b.out.notice, /이 럭키드로우 화면이 아니어서/u);
  assert.equal(b.out.phase, 'idle');
  display = { type: 'quiz', moduleId: 'q1', at: 'T3' };
  await b.press();
  await b.press();
  assert.equal(b.commands('draw.program.run').length, 0, 'a quiz on air: nothing is drawn');
});

test('the result shows up while a resend is on its way: the board settles when the resend comes back, without another press', async () => {
  let runs = 0;
  let release;
  const b = await ready({
    'draw.spin.start': spinStarted,
    'draw.program.run': () => ((runs += 1) === 1 ? new TypeError('network lost') : new Promise((resolve) => { release = resolve; })),
  });
  await b.press();
  await b.press();
  const [lost] = b.commands('draw.program.run');
  await b.press();
  assert.equal(b.commands('draw.program.run').length, 2, 'the resend is on its way');
  b.show({ shownDrawId: lost.body.commandId });
  assert.notEqual(b.out.phase, 'idle', 'not settled while the resend is in flight');
  release({ status: 502, json: { error: 'bad gateway' } });
  await b.flush();
  b.show();
  b.show();
  assert.equal(b.out.phase, 'idle');
  assert.equal(b.out.drawnId, lost.body.commandId);
  assert.equal(b.out.notice, '');
  await b.press();
  assert.equal(b.commands('draw.program.run').length, 2, 'settled: nothing more is resent');
});

test('lost response, then the result shows on the board: it settles on that result without resending, and the next press starts afresh', async () => {
  const b = await ready({ 'draw.spin.start': spinStarted, 'draw.program.run': () => new TypeError('network lost') });
  await b.press();
  b.show({ serverSpin: { programId: 'p1', startedAt: 'S1' } });
  await b.press();
  const [lost] = b.commands('draw.program.run');
  b.show({ serverSpin: null, shownDrawId: lost.body.commandId });
  b.show();
  assert.equal(b.out.phase, 'idle');
  assert.equal(b.out.drawnId, lost.body.commandId);
  assert.equal(b.out.notice, '');
  await b.press();
  assert.equal(b.commands('draw.program.run').length, 1, 'nothing resent');
  assert.equal(b.commands('draw.spin.start').length, 2, 'a new press is a new spin');
  assert.equal(b.out.phase, 'spinning');
});

test('a spin started from the console: one press stops it, and losing the race to another stop shows the reason without cancelling anything', async () => {
  const b = await ready({
    'draw.program.run': () => ({ status: 409, json: { code: 'DRAW_SPIN_ENDED', error: '전광판 회전이 그사이 끝나 추첨하지 않았습니다.' } }),
  });
  b.show({ serverSpin: { programId: 'p1', startedAt: 'C1' } });
  await b.press();
  const [run] = b.commands('draw.program.run');
  assert.deepEqual(run.body.payload.expectedSpin, { programId: 'p1', startedAt: 'C1' });
  assert.equal(b.commands('draw.spin.start').length, 0, 'the console already started it');
  assert.equal(b.out.phase, 'idle');
  assert.match(b.out.notice, /회전이 그사이 끝나/u);
  assert.equal(b.commands('draw.spin.cancel').length, 0, 'that spin is already over');
  b.show({ serverSpin: null });
  await b.press();
  assert.equal(b.commands('draw.program.run').length, 1, 'a definite answer is never resent');
});

test('a stop that cannot draw cancels exactly the spin it named; the spin ending elsewhere idles the board', async () => {
  const b = await ready({
    'draw.spin.start': spinStarted,
    'draw.program.run': () => ({ status: 409, json: { error: '추첨 대상이 부족합니다' } }),
    'draw.spin.cancel': () => ({ status: 200, json: {} }),
  });
  await b.press();
  await b.press();
  const [cancel] = b.commands('draw.spin.cancel');
  assert.deepEqual(cancel.body.payload, { programId: 'p1', startedAt: 'S1' }, 'the start response named the spin');
  assert.equal(b.out.phase, 'idle');
  // Another board: spinning with the server, then the console cancels it.
  const other = await ready({ 'draw.spin.start': spinStarted });
  await other.press();
  other.show({ serverSpin: { programId: 'p1', startedAt: 'S1' } });
  other.show({ serverSpin: null });
  other.show();
  assert.equal(other.out.phase, 'idle');
});

test('without a server spin the board still spins alone and its stop carries the venue output it read (expectedDisplay)', async () => {
  const b = await ready({
    'draw.spin.start': () => ({ status: 409, json: { code: 'DRAW_NOT_ON_BOARD', error: '...' } }),
    'draw.program.run': drawn,
  });
  await b.press();
  assert.equal(b.out.phase, 'spinning');
  await b.press();
  const [run] = b.commands('draw.program.run');
  assert.equal(Object.hasOwn(run.body.payload, 'expectedSpin'), false);
  assert.deepEqual(run.body.payload.expectedDisplay, { type: 'draw', moduleId: 'm1', noticeId: '', drawId: '', at: STAGE.at, hidden: false });
  assert.equal(b.out.drawnId, run.body.commandId);
});

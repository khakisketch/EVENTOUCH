'use strict';

// Real state-transition tests for the P0 arrival safeguards (W23), rendered in the
// linkedom document used by web-overview-v33-behavior. No real print or send: the print
// dialog and the clock are stubbed in-memory, and the arrival command transport is stubbed
// by swapping the operator-context import in the test loader (no production test hook).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

const webRequire = createRequire(path.join(__dirname, '../apps/web/package.json'));
const ts = webRequire('typescript');
const React = webRequire('react');
const staffDir = path.join(__dirname, '../apps/web/app/staff');
const uiDir = path.join(__dirname, '../apps/web/app/ui');

const cache = new Map();
function loadFile(full) {
  if (cache.has(full)) return cache.get(full);
  const output = ts.transpileModule(fs.readFileSync(full, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const mod = { exports: {} };
  cache.set(full, mod.exports);
  const localRequire = (name) => {
    if (name === 'react') return React;
    if (name.endsWith('.module.css')) return { __esModule: true, default: new Proxy({}, { get: (_, key) => String(key) }) };
    if (name.endsWith('/ProductButton')) {
      return {
        __esModule: true,
        default: ({ children, ...props }) => React.createElement('button', { type: 'button', ...props }, children),
      };
    }
    if (name.endsWith('/NameTagPrint')) {
      return { __esModule: true, default: loadFile(path.join(uiDir, 'NameTagPrint.mock.tsx')).default };
    }
    if (name.endsWith('/operator-context')) {
      return { __esModule: true, abandonOperatorAttempt: () => {}, operatorFetch: makeTransportFetch() };
    }
    if (name.endsWith('/operator-receipts')) return { __esModule: true, forgetOperatorReceipt: () => {} };
    if (name.endsWith('/command-id')) return { __esModule: true, randomCommandId: () => `cmd-${Math.random().toString(36).slice(2, 10)}` };
    if (name.startsWith('.')) {
      const base = path.resolve(path.dirname(full), name);
      const target = ['.tsx', '.ts'].map((ext) => base + ext).find((candidate) => fs.existsSync(candidate));
      if (target) return loadFile(target);
    }
    return webRequire(name);
  };
  new Function('require', 'module', 'exports', output)(localRequire, mod, mod.exports);
  cache.set(full, mod.exports);
  return mod.exports;
}
const arrivalsMod = () => loadFile(path.join(staffDir, 'DeskArrivals.tsx'));

// The arrival command transport under test: the operatorFetch seen by DeskArrivals is
// swapped in the loader above per test (see makeTransport). No production global is read.
const transportState = { impl: null, calls: [] };
function makeTransportFetch() {
  return async (url, init) => {
    const body = JSON.parse(init.body);
    transportState.calls.push([body.eventId ?? body.event_id ?? 'e1', body.command, body.assignmentId ?? body.assignment_id ?? 'a1', {
      deskId: body.payload?.deskId, arrivalId: body.payload?.arrivalId, station: body.payload?.station,
      ok: body.payload?.ok, force: body.payload?.force,
    }]);
    const result = await transportState.impl(body.command, body.payload ?? {});
    return { ok: result.ok, status: result.ok ? 200 : 500, json: async () => ({ ...result.data }) };
  };
}
function makeTransport(impl) {
  transportState.impl = impl;
  transportState.calls = [];
  return { calls: transportState.calls, restore: () => { transportState.impl = null; transportState.calls = []; } };
}

const arrival = (id, extra = {}) => ({
  id, participantId: `p-${id}`, name: `Name ${id}`, company: 'Co', group: '', source: 'SELF',
  at: new Date(Date.now() - 60_000).toISOString(), review: null,
  printedAt: null, printFailedAt: null, printClaim: null, ...extra,
});
const viewOf = (ids, extra = {}) => ({
  eventName: 'E', stage: 'LIVE', canApprove: true,
  arrivals: ids.map((id) => (typeof id === 'string' ? arrival(id) : id)),
  entered: 0, total: ids.length, skew: 0, eventId: 'e1', assignmentId: 'a1',
  desk: { id: 'd1', name: 'Desk', action: 'IN', open: true, nametag: true },
  ...extra,
});

// ---- linkedom client render (same shape as web-overview-v33-behavior) ----
const { parseHTML } = createRequire(path.join(__dirname, '../apps/web/package.json'))('linkedom');
function freshDom() {
  const { window, document } = parseHTML('<!doctype html><html><body></body></html>');
  const keep = {};
  for (const key of ['window', 'document', 'HTMLElement', 'Node', 'Event', 'requestAnimationFrame', 'cancelAnimationFrame']) keep[key] = globalThis[key];
  globalThis.window = window;
  globalThis.document = document;
  globalThis.HTMLElement = window.HTMLElement;
  globalThis.Node = window.Node;
  globalThis.Event = window.Event;
  if (!window.requestAnimationFrame) {
    window.requestAnimationFrame = (fn) => setTimeout(fn, 0);
    window.cancelAnimationFrame = (id) => clearTimeout(id);
  }
  globalThis.requestAnimationFrame = window.requestAnimationFrame.bind(window);
  globalThis.cancelAnimationFrame = window.cancelAnimationFrame.bind(window);
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  return { window, document, restore: () => Object.assign(globalThis, keep) };
}
const { createRoot } = webRequire('react-dom/client');
const { act } = React;
async function mount(element) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => { root.render(element); });
  return { container, root, render: (next) => act(async () => { root.render(next); }), unmount: async () => { await act(async () => { root.unmount(); }); } };
}
const flush = (ms = 10) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
const buttons = (container) => [...container.querySelectorAll('button')].map((button) => button.textContent ?? '');
const findButton = (container, text) => [...container.querySelectorAll('button')].find((button) => (button.textContent ?? '').includes(text));
const click = (node) => act(async () => { node.dispatchEvent(new window.Event('click', { bubbles: true, cancelable: true })); });

test('switched card needs confirm; a locally completed card releases only its own target', async () => {
  const dom = freshDom();
  try {
    const { useCurrentArrival } = arrivalsMod();
    const probe = { current: null };
    const Probe = ({ view, selected }) => { probe.current = useCurrentArrival(view, selected); return null; };
    const el = (view, selected) => React.createElement(Probe, { view, selected });
    const mounted = await mount(el(viewOf(['a']), ''));
    await flush();
    assert.equal(probe.current.arrival.id, 'a');
    assert.equal(probe.current.replaced, false);
    // Another device handles "a" and "b" arrives: the poll switches the card by itself.
    await mounted.render(el(viewOf(['b']), ''));
    await flush();
    assert.equal(probe.current.arrival.id, 'b');
    assert.equal(probe.current.replaced, true, 'an auto-switched card is latched as replaced');
    await act(async () => { probe.current.confirm(); });
    assert.equal(probe.current.replaced, false);
    // The new person "c" switches in by itself again; releasing another id must not clear it.
    await mounted.render(el(viewOf(['c']), ''));
    await flush();
    assert.equal(probe.current.replaced, true);
    await act(async () => { probe.current.release('some-other-id'); });
    assert.equal(probe.current.replaced, true, 'releasing another id keeps the switched card unconfirmed');
    assert.equal(probe.current.arrival.id, 'c');
    await act(async () => { probe.current.release('c'); });
    assert.equal(probe.current.replaced, false);
    assert.equal(probe.current.arrival.id, 'c', 'the finished card itself stays on screen after release');
    await mounted.unmount();
  } finally { dom.restore(); }
});

test('replaced hides every action behind the confirm; after confirm the hand button works; busy holds the confirm', async () => {
  const dom = freshDom();
  try {
    const { ArrivalNow } = arrivalsMod();
    const calls = { hand: 0, confirm: 0 };
    const props = (replaced, busy = false) => ({
      view: viewOf(['b']), arrival: arrival('b'), replaced, busy, message: '',
      onHand: () => { calls.hand += 1; }, onApprove: () => {}, onReadmit: () => {}, onPrint: () => {}, onCancel: () => {},
      onConfirm: () => { calls.confirm += 1; },
    });
    const mounted = await mount(React.createElement(ArrivalNow, props(true)));
    await flush(0);
    assert.deepEqual(buttons(mounted.container), ['이 분이 맞습니다'], 'no handover/approve/print/cancel while unconfirmed');
    assert.equal(findButton(mounted.container, '이 분이 맞습니다').disabled, false);
    await click(findButton(mounted.container, '이 분이 맞습니다'));
    assert.equal(calls.confirm, 1);
    await mounted.render(React.createElement(ArrivalNow, props(false)));
    await flush(0);
    const hand = findButton(mounted.container, '건넸어요');
    assert.ok(hand, 'the hand button returns after confirm');
    await click(hand);
    assert.equal(calls.hand, 1);
    await mounted.render(React.createElement(ArrivalNow, props(true, true)));
    await flush(0);
    assert.equal(findButton(mounted.container, '이 분이 맞습니다').disabled, true, 'a request in flight also holds the confirm');
    await mounted.unmount();
  } finally { dom.restore(); }
});

test('late claim mounts only on matching scope; a desk switch drops the job; empty list keeps the explicit target', async () => {
  const dom = freshDom();
  const transport = makeTransport(async (command, payload) => {
    if (command === 'arrival.claim-print') {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return { ok: true, data: { claimed: true } };
    }
    if (command === 'arrival.print-result') return { ok: true, data: {} };
    throw new Error(`unexpected command ${command}`);
  });
  try {
    const { ArrivalPrinter } = arrivalsMod();
    const printedIds = [];
    const base = {
      eventId: 'e1', assignmentId: 'a1', deskId: 'd1', action: 'IN', open: true,
      station: 'station-aaaaaaaa', fresh: true,
      forced: '', onForcedHandled: () => {}, onDone: (participantId) => printedIds.push(participantId),
    };
    // Matching scope: the claim resolves while the same desk/event/assignment read is current.
    // The mock settles one frame after the job mounts, so the job is observable in the
    // window between the claim response and the settle; the settle (onDone) proves the
    // full matching-scope transition end to end.
    const good = await mount(React.createElement(ArrivalPrinter, { ...base, enabled: true, arrival: 'x', view: viewOf(['x']) }));
    await flush(8);
    assert.ok(good.container.querySelector('[data-nametag]'), 'the job mounts on matching scope');
    await flush(50);
    assert.equal(printedIds[0], 'p-x');
    // Exactly one print-result report leaves for the mounted job (its own scope), with ok=true.
    const goodReports = transport.calls.filter(([, command]) => command === 'arrival.print-result');
    assert.equal(goodReports.length, 1, 'the job reports exactly once through its own scope');
    assert.deepEqual([goodReports[0][2], goodReports[0][3].arrivalId, goodReports[0][3].ok], ['a1', 'x', true]);
    await good.unmount();
    // Desk switch before the late claim answers: no job may mount at the new desk.
    // The claim resolves after ~5ms, so the re-render (which changes the scope guard)
    // must land before that; flush(0) yields to the effect without waiting out the claim.
    const switched = await mount(React.createElement(ArrivalPrinter, { ...base, enabled: true, arrival: 'y', view: viewOf(['y']) }));
    await switched.render(React.createElement(ArrivalPrinter, {
      ...base, enabled: true, arrival: 'y',
      view: viewOf(['y'], { eventId: 'e1', assignmentId: 'a1', desk: { id: 'd2', name: 'Other', action: 'IN', open: true, nametag: true } }),
    }));
    await flush(0);
    assert.equal(switched.container.querySelector('[data-nametag]'), null, 'a desk switch drops the late claim');
    await flush(50);
    await switched.unmount();
    // External destroy empties the list: the explicit target is gone, so nothing falls back.
    // Same ordering: re-render first, then let the (now stale) claim resolve.
    const emptied = await mount(React.createElement(ArrivalPrinter, { ...base, enabled: true, arrival: 'z', view: viewOf(['z']) }));
    await emptied.render(React.createElement(ArrivalPrinter, { ...base, enabled: true, arrival: 'z', view: viewOf([]) }));
    await flush(0);
    assert.equal(emptied.container.querySelector('[data-nametag]'), null, 'an emptied list never falls back to another person');
    await flush(50);
    await emptied.unmount();
    const claimTargets = transport.calls
      .filter(([, command]) => command === 'arrival.claim-print')
      .map(([, , , payload]) => payload.arrivalId)
      .sort();
    assert.deepEqual(claimTargets, ['x', 'y', 'z'], 'claims go out only for the explicitly asked targets');
  } finally {
    transport.restore();
    dom.restore();
  }
});

test('print dialog throw settles as failure, never success', async () => {
  const dom = freshDom();
  try {
    globalThis.__nametagOutcome = 'throw';
    const { ArrivalPrinter } = arrivalsMod();
    const reports = [];
    const transport = makeTransport(async (command, payload) => {
      if (command === 'arrival.claim-print') return { ok: true, data: { claimed: true } };
      if (command === 'arrival.print-result') { reports.push(payload.ok); return { ok: true, data: {} }; }
      throw new Error(`unexpected command ${command}`);
    });
    try {
      const mounted = await mount(React.createElement(ArrivalPrinter, {
        eventId: 'e1', assignmentId: 'a1', deskId: 'd1', action: 'IN', open: true,
        enabled: true, station: 'station-aaaaaaaa', arrival: 'q', fresh: true,
        view: viewOf(['q']),
        forced: '', onForcedHandled: () => {}, onDone: () => {},
      }));
      await flush(0);
      await flush(0);
      await flush(50);
      assert.deepEqual(reports, [false], 'the dialog crash reports exactly one failure through the job scope');
      await mounted.unmount();
    } finally { transport.restore(); }
  } finally {
    delete globalThis.__nametagOutcome;
    dom.restore();
  }
});

test('empty read keeps the shown person unconfirmed; forced reprint is explicit', async () => {
  const dom = freshDom();
  try {
    const { useCurrentArrival, ArrivalPrinter } = arrivalsMod();
    // Confirmation survives an empty list: the pin still names "a" with replaced=false,
    // and only a *different* person ("b") re-arms the question.
    const probe = { current: null };
    const Probe = ({ view, selected }) => { probe.current = useCurrentArrival(view, selected); return null; };
    const el = (view, selected) => React.createElement(Probe, { view, selected });
    const mounted = await mount(el(viewOf(['a']), ''));
    await flush();
    assert.equal(probe.current.arrival.id, 'a');
    await mounted.render(el(viewOf([]), ''));
    await flush();
    assert.equal(probe.current.arrival, null);
    assert.equal(probe.current.replaced, false, 'an empty list never re-arms the confirm');
    await mounted.render(el(viewOf(['b']), ''));
    await flush();
    assert.equal(probe.current.arrival.id, 'b');
    assert.equal(probe.current.replaced, true, 'a different person still needs the explicit confirm');
    await mounted.unmount();
    // Forced reprint is explicit: a reported (printedAt) or failed (printFailedAt) card
    // prints when forced with the exact shown id, and never via the automatic path.
    const transport = makeTransport(async (command) => {
      if (command === 'arrival.claim-print') return { ok: true, data: { claimed: true } };
      if (command === 'arrival.print-result') return { ok: true, data: {} };
      throw new Error(`unexpected command ${command}`);
    });
    try {
      const handled = [];
      const printedIds = [];
      const reported = arrival('r', { printedAt: new Date().toISOString() });
      const failed = arrival('f', { printFailedAt: new Date().toISOString() });
      const view = viewOf([reported, failed]);
      const auto = await mount(React.createElement(ArrivalPrinter, {
        eventId: 'e1', assignmentId: 'a1', deskId: 'd1', action: 'IN', open: true,
        station: 'station-aaaaaaaa', fresh: true, view,
        enabled: true, arrival: 'r', forced: '',
        onForcedHandled: () => handled.push('auto'), onDone: (participantId) => printedIds.push(participantId),
      }));
      await flush(50);
      assert.equal(auto.container.querySelector('[data-nametag]'), null, 'a reported tag never auto-prints');
      await auto.unmount();
      const handledForce = [];
      const printedForce = [];
      let force = null;
      let sawForcedTag = false;
      await act(async () => {
        const container = document.createElement('div');
        document.body.appendChild(container);
        // 강제 요청이 비워지면 작업은 한 번 마운트됐다 곧 정산돼 사라진다: 끝난 뒤의 DOM이 아니라 마운트된 순간을 본다.
        new (container.ownerDocument.defaultView.MutationObserver)(() => { if (container.querySelector('[data-nametag]')) sawForcedTag = true; }).observe(container, { childList: true, subtree: true });
        const root = createRoot(container);
        // 실제 부모(StaffEventWork)처럼 처리된 강제 요청을 비운다. 비우지 않으면 작업이 끝나 비는 순간(job=null)
        // 같은 forced로 효과가 다시 돌아 같은 사람을 한 번 더 출력하고, 느린 CI에서만 onDone이 두 번 불린다.
        const ForcedHost = () => {
          const [forcedId, setForcedId] = React.useState('f');
          return React.createElement(ArrivalPrinter, {
            eventId: 'e1', assignmentId: 'a1', deskId: 'd1', action: 'IN', open: true,
            station: 'station-aaaaaaaa', fresh: true, view,
            enabled: true, arrival: '', forced: forcedId,
            onForcedHandled: () => { handledForce.push(true); setForcedId(''); }, onDone: (participantId) => printedForce.push(participantId),
          });
        };
        root.render(React.createElement(ForcedHost));
        force = { container, unmount: async () => { await act(async () => { root.unmount(); }); } };
        await new Promise((resolve) => setTimeout(resolve, 8));
      });
      assert.ok(sawForcedTag, 'the exact forced target remounts');
      await flush(50);
      assert.deepEqual(handledForce, [true], 'the forced request is consumed once and cleared');
      assert.deepEqual(printedForce, ['p-f'], 'the forced job settles for the same explicit target');
      await force.unmount();
    } finally { transport.restore(); }
  } finally { dom.restore(); }
});

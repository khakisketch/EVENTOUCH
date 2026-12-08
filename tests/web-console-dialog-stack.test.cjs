'use strict';

// W24 (2026-12-03): overlapping modal dialogs coordinate through a shared
// stack in ConsoleDialog. These are behavioral tests against the real shell
// (mounted with React + linkedom, not source regexes): only the topmost
// dialog answers Escape/backdrop, the scroll lock survives any close order,
// and focus returns to the opener that is still connected. Docked inspector
// panels are not tested here: they are nonmodal by contract and never join
// the stack, and their behavior is pinned in the shell source.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

const webRequire = createRequire(path.join(__dirname, '../apps/web/package.json'));
const ts = webRequire('typescript');
const React = webRequire('react');
const shellPath = path.join(__dirname, '../apps/web/app/console/console-ui/ConsoleDialog.tsx');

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
    if (name.startsWith('.') && !name.endsWith('.css')) {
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
const ConsoleDialog = loadFile(shellPath).default;

const { parseHTML } = createRequire(path.join(__dirname, '../apps/web/package.json'))('linkedom');

const FOCUSED = Symbol('focused');
function freshDom() {
  const { window, document } = parseHTML('<!doctype html><html><body><button id="opener">열기</button></body></html>');
  const keep = {};
  for (const key of ['window', 'document', 'HTMLElement', 'Node', 'Event', 'requestAnimationFrame', 'cancelAnimationFrame', 'ResizeObserver']) keep[key] = globalThis[key];
  globalThis.window = window;
  globalThis.document = document;
  globalThis.HTMLElement = window.HTMLElement;
  globalThis.Node = window.Node;
  globalThis.Event = window.Event;
  if (!window.matchMedia) {
    window.matchMedia = () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} });
  }
  // Linkedom neither tracks focus nor reports geometry or tab order; the
  // shell's contract needs all three, so the harness supplies them: every
  // visible control reports tabbable, and focusing records itself instead of
  // moving a pointer.
  window.HTMLElement.prototype.getClientRects = function () { return [{ x: 0, y: 0, width: 10, height: 10 }]; };
  window.HTMLElement.prototype.focus = function () { this[FOCUSED] = true; document.__focused = this; };
  Object.defineProperty(window.HTMLButtonElement.prototype, 'tabIndex', { get() { return 0; }, configurable: true });
  Object.defineProperty(window.HTMLInputElement.prototype, 'tabIndex', { get() { return 0; }, configurable: true });
  Object.defineProperty(document, 'activeElement', { get() { return document.__focused ?? document.body; }, configurable: true });
  const keepRaf = { raf: globalThis.requestAnimationFrame, caf: globalThis.cancelAnimationFrame };
  if (!window.requestAnimationFrame) {
    window.requestAnimationFrame = (fn) => setTimeout(fn, 0);
    window.cancelAnimationFrame = (id) => clearTimeout(id);
  }
  globalThis.requestAnimationFrame = window.requestAnimationFrame.bind(window);
  globalThis.cancelAnimationFrame = window.cancelAnimationFrame.bind(window);
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  return {
    window,
    document,
    restore: () => {
      Object.assign(globalThis, keep);
      globalThis.requestAnimationFrame = keepRaf.raf;
      globalThis.cancelAnimationFrame = keepRaf.caf;
      delete globalThis.IS_REACT_ACT_ENVIRONMENT;
    },
  };
}

const { createRoot } = webRequire('react-dom/client');
const { act } = React;
async function mount(element) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => { root.render(element); });
  return {
    container,
    render: (next) => act(async () => { root.render(next); }),
    unmount: async () => { await act(async () => { root.unmount(); }); },
  };
}
const flush = (ms = 10) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
const keydown = (key, extra = {}) => {
  const event = new window.Event('keydown', { bubbles: true, cancelable: true });
  event.key = key;
  Object.assign(event, extra);
  document.dispatchEvent(event);
};
const backdropOf = (container, index) => container.querySelectorAll('.dialog-backdrop')[index];
const clickBackdrop = async (node) => {
  await act(async () => {
    node.dispatchEvent(new window.Event('click', { bubbles: true, cancelable: true }));
  });
};
const focusedId = (document) => document.activeElement?.id ?? null;

// One opener, two stacked drawers; every test renders this shape and only
// varies which dialog closes how. Props flow straight through (no mirrored
// state) so a close removes exactly that dialog's shell.
function Stack({ first, second }) {
  return React.createElement(
    React.Fragment,
    null,
    first.open
      ? React.createElement(
        ConsoleDialog,
        { title: '첫 번째', titleId: 'first-dialog', presentation: 'drawer', onClose: first.onClose, busy: first.busy, canClose: first.canClose },
        React.createElement('button', { id: 'first-action', type: 'button' }, '첫 번째 동작'),
      )
      : null,
    second.open
      ? React.createElement(
        ConsoleDialog,
        { title: '두 번째', titleId: 'second-dialog', presentation: 'drawer', onClose: second.onClose, busy: second.busy, canClose: second.canClose },
        React.createElement('button', { id: 'second-action', type: 'button' }, '두 번째 동작'),
      )
      : null,
  );
}

test('Escape closes only the top dialog; the covered dialog keeps its close gate until it is top again', async () => {
  const dom = freshDom();
  try {
    const closed = [];
    const cfg = {
      first: { open: true, onClose: () => closed.push('first') },
      second: { open: true, onClose: () => closed.push('second') },
    };
    const mounted = await mount(React.createElement(Stack, cfg));
    await flush();
    keydown('Escape');
    assert.deepEqual(closed, ['second'], 'Escape reaches only the dialog on top');
    await mounted.render(React.createElement(Stack, {
      first: { open: true, onClose: () => closed.push('first') },
      second: { open: false, onClose: () => closed.push('second') },
    }));
    await flush();
    keydown('Escape');
    assert.deepEqual(closed, ['second', 'first'], 'the uncovered dialog closes once it is top again');
    await mounted.unmount();
  } finally {
    dom.restore();
  }
});

test('backdrop clicks on the covered dialog are ignored while the top dialog is open', async () => {
  const dom = freshDom();
  try {
    const closed = [];
    const cfg = {
      first: { open: true, onClose: () => closed.push('first') },
      second: { open: true, onClose: () => closed.push('second') },
    };
    const mounted = await mount(React.createElement(Stack, cfg));
    await flush();
    await clickBackdrop(backdropOf(mounted.container, 0));
    assert.deepEqual(closed, [], 'the covered scrim never closes beneath the top dialog');
    await clickBackdrop(backdropOf(mounted.container, 1));
    assert.deepEqual(closed, ['second'], 'the top scrim still closes');
    await mounted.unmount();
  } finally {
    dom.restore();
  }
});

test('Tab stays inside the top dialog while two dialogs are open', async () => {
  const dom = freshDom();
  try {
    const cfg = {
      first: { open: true, onClose: () => {} },
      second: { open: true, onClose: () => {} },
    };
    const mounted = await mount(React.createElement(Stack, cfg));
    await flush();
    const backdrops = mounted.container.querySelectorAll('.dialog-backdrop');
    assert.equal(backdrops.length, 2, 'both dialogs render');
    const secondPanel = backdrops[1].querySelector('[role="dialog"]');
    const secondButton = mounted.container.querySelector('#second-action');
    const firstButton = mounted.container.querySelector('#first-action');
    // Start outside the top dialog (the way a covered control would hold
    // focus), then Tab: only the top panel's trap may answer, so focus must
    // land on the top dialog's control, never the covered one.
    firstButton.focus();
    await flush();
    assert.equal(focusedId(dom.document), 'first-action');
    keydown('Tab');
    assert.equal(focusedId(dom.document), 'second-action', 'the top dialog traps the Tab');
    assert.ok(!firstButton[FOCUSED] || focusedId(dom.document) !== 'first-action', 'the covered dialog never keeps the trapped Tab');
    // Wrapping inside the single-control top dialog holds: a second Tab
    // cycles back onto the same top control.
    keydown('Tab');
    assert.equal(focusedId(dom.document), 'second-action', 'focus wraps inside the top panel');
    assert.ok(secondPanel.contains(dom.document.activeElement), 'focus stays inside the top panel');
    await mounted.unmount();
  } finally {
    dom.restore();
  }
});

test('scroll lock survives any close order and restores the opener value afterwards', async () => {
  const dom = freshDom();
  try {
    dom.document.body.style.overflow = '';
    const cfg = {
      first: { open: true, onClose: () => {} },
      second: { open: true, onClose: () => {} },
    };
    const mounted = await mount(React.createElement(Stack, cfg));
    await flush();
    assert.equal(dom.document.body.style.overflow, 'hidden');
    // Close the bottom dialog first: the top dialog still holds the lock.
    await mounted.render(React.createElement(Stack, {
      first: { open: false, onClose: () => {} },
      second: { open: true, onClose: () => {} },
    }));
    await flush();
    assert.equal(dom.document.body.style.overflow, 'hidden', 'closing out of order keeps the remaining dialog locked');
    await mounted.render(React.createElement(Stack, {
      first: { open: false, onClose: () => {} },
      second: { open: false, onClose: () => {} },
    }));
    await flush();
    assert.ok(!dom.document.body.style.overflow.includes('hidden'), 'the last close releases the lock');
    await mounted.unmount();
  } finally {
    dom.restore();
  }
});

test('a dialog removed from underneath never yanks focus back while the top dialog is open', async () => {
  const dom = freshDom();
  try {
    const opener = dom.document.querySelector('#opener');
    opener.focus();
    const cfg = {
      first: { open: true, onClose: () => {} },
      second: { open: true, onClose: () => {} },
    };
    const mounted = await mount(React.createElement(Stack, cfg));
    await flush();
    // Move focus into the top dialog the way the trap would, then close the
    // covered dialog underneath it: focus must stay in the open dialog.
    const secondButton = mounted.container.querySelector('#second-action');
    secondButton.focus();
    await flush();
    assert.equal(focusedId(dom.document), 'second-action');
    await mounted.render(React.createElement(Stack, {
      first: { open: false, onClose: () => {} },
      second: { open: true, onClose: () => {} },
    }));
    await flush();
    assert.equal(focusedId(dom.document), 'second-action', 'closing the covered dialog keeps focus in the open one');
    assert.notEqual(focusedId(dom.document), 'opener', 'the opener waits until the stack is empty');
    await mounted.unmount();
  } finally {
    dom.restore();
  }
});

test('busy and canClose still gate the top dialog: Escape waits while busy, canClose can refuse', async () => {
  const dom = freshDom();
  try {
    const closed = [];
    const mounted = await mount(React.createElement(Stack, {
      first: { open: true, onClose: () => closed.push('first') },
      second: { open: true, onClose: () => closed.push('second'), busy: true },
    }));
    await flush();
    keydown('Escape');
    assert.deepEqual(closed, [], 'a busy top dialog never closes on Escape');
    await mounted.render(React.createElement(Stack, {
      first: { open: true, onClose: () => closed.push('first') },
      second: { open: true, onClose: () => closed.push('second'), canClose: () => false },
    }));
    await flush();
    keydown('Escape');
    assert.deepEqual(closed, [], 'canClose still refuses the top dialog');
    await mounted.render(React.createElement(Stack, {
      first: { open: true, onClose: () => closed.push('first') },
      second: { open: true, onClose: () => closed.push('second') },
    }));
    await flush();
    keydown('Escape');
    assert.deepEqual(closed, ['second'], 'the gate releases the same top dialog once it is closable');
    await mounted.unmount();
  } finally {
    dom.restore();
  }
});

// C-02 (2026-12-08): a disabled control with tabindex="0" (the segmented radios of the stage preview
// head) used to count as the first stop, so focus stayed on the opener and Tab never entered the dialog.
test('a disabled control with a tabindex is never the first or last stop: focus opens on the first enabled control', async () => {
  const dom = freshDom();
  try {
    const mounted = await mount(React.createElement(
      ConsoleDialog,
      { title: '미리보기', titleId: 'stage-title', presentation: 'stage', onClose: () => {} },
      React.createElement('button', { id: 'disabled-radio', type: 'button', role: 'radio', tabIndex: 0, disabled: true }, '첫 방문'),
      React.createElement('button', { id: 'close', type: 'button' }, '닫기'),
      React.createElement('button', { id: 'disabled-tail', type: 'button', tabIndex: 0, disabled: true }, '끝'),
    ));
    await flush();
    assert.equal(focusedId(dom.document), 'close', 'initial focus skips the disabled first control');
    dom.document.getElementById('opener').focus();
    keydown('Tab');
    assert.equal(focusedId(dom.document), 'close', 'Tab from outside lands on the first enabled control');
    keydown('Tab');
    assert.equal(focusedId(dom.document), 'close', 'a disabled last control does not break the wrap');
    await mounted.unmount();
  } finally {
    dom.restore();
  }
});

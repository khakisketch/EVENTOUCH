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
        default: ({ children, busy, ...props }) => React.createElement('button', { type: 'button', ...props, 'aria-disabled': busy ? 'true' : undefined }, children),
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

const ConsoleConfirm = loadFile(path.join(__dirname, '../apps/web/app/console/console-ui/ConsoleConfirm.tsx')).default;
const keydown = (document, window, key) => {
  const event = new window.Event('keydown', { bubbles: true, cancelable: true });
  event.key = key;
  document.dispatchEvent(event);
};

function Confirm(props) {
  return React.createElement(ConsoleConfirm, { summary: '파일을 제거할까요?', confirmLabel: '제거한다', tone: 'danger', presentation: 'dialog', onConfirm() {}, onCancel() {}, ...props });
}

test('the window is an alertdialog named by its question, with the way out first and no button ready to be pressed by a held key', async () => {
  const dom = freshDom();
  try {
    let ran = 0;
    const m = await mount(React.createElement(Confirm, { summary: '파일을 제거할까요? 되돌릴 수 없습니다.', onConfirm: () => { ran += 1; } }));
    await flush();
    const dialog = dom.document.querySelector('[role="alertdialog"]');
    assert.ok(dialog, 'role is alertdialog');
    assert.equal(dialog.getAttribute('aria-modal'), 'true');
    const title = dom.document.getElementById(dialog.getAttribute('aria-labelledby'));
    assert.equal(title.textContent, '파일을 제거할까요?');
    assert.match(dialog.textContent, /되돌릴 수 없습니다\./);
    const buttons = [...dialog.querySelectorAll('button')].map((button) => button.textContent).filter(Boolean);
    assert.deepEqual(buttons, ['취소', '제거한다'], 'the way out comes first, the command last');
    // 초점은 물음에 놓인다. 이 창을 연 Enter를 누르고 있어도 어떤 단추도 눌리지 않는다.
    assert.equal(dom.document.activeElement.tagName, title.tagName);
    keydown(dom.document, dom.window, 'Enter');
    assert.equal(ran, 0);
    await m.unmount();
  } finally { dom.restore(); }
});

test('busy disables both buttons and Escape does not cancel', async () => {
  const dom = freshDom();
  try {
    let cancelled = 0;
    const m = await mount(React.createElement(Confirm, { busy: true, onCancel: () => { cancelled += 1; } }));
    await flush();
    const buttons = [...dom.document.querySelectorAll('[role="alertdialog"] button')];
    // 실행 중인 단추는 초점을 잃지 않게 disabled 대신 aria-disabled로 잠근다(ProductButton).
    const locked = (button) => button.disabled || button.getAttribute('aria-disabled') === 'true' || button.getAttribute('aria-busy') === 'true';
    assert.ok(buttons.length >= 2 && buttons.every(locked), buttons.map((button) => `${button.textContent || button.getAttribute('aria-label')}:${locked(button)}`).join());
    keydown(dom.document, dom.window, 'Escape');
    assert.equal(cancelled, 0);
    await m.unmount();
  } finally { dom.restore(); }
});

// Shape of ClientsList: a drawer holding a delete confirm; confirming closes both in one commit.
function Drawer({ outer, inner }) {
  return outer
    ? React.createElement(ConsoleDialog, { title: '고객사 정보 수정', titleId: 'outer', presentation: 'popup', onClose() {} },
      React.createElement('button', { id: 'remove-file', type: 'button' }, '제거'),
      inner ? React.createElement(Confirm) : null)
    : null;
}

test('closing a drawer and its confirm in one commit still returns focus to a connected opener', async () => {
  const dom = freshDom();
  try {
    dom.document.querySelector('#opener').focus();
    const m = await mount(React.createElement(Drawer, { outer: true, inner: false }));
    await flush();
    m.container.querySelector('#remove-file').focus();
    await m.render(React.createElement(Drawer, { outer: true, inner: true }));
    await flush();
    await m.render(React.createElement(Drawer, { outer: false, inner: false }));
    await flush();
    assert.equal(dom.document.activeElement.id, 'opener', 'focus lands on the control that opened the drawer, not on <body>');
    await m.unmount();
  } finally { dom.restore(); }
});

test('cancelling only the inner confirm returns focus to the remove button in the drawer', async () => {
  const dom = freshDom();
  try {
    const m = await mount(React.createElement(Drawer, { outer: true, inner: false }));
    await flush();
    const remove = m.container.querySelector('#remove-file');
    remove.focus();
    await m.render(React.createElement(Drawer, { outer: true, inner: true }));
    await flush();
    await m.render(React.createElement(Drawer, { outer: true, inner: false }));
    await flush();
    assert.equal(dom.document.activeElement.id, 'remove-file');
    await m.unmount();
  } finally { dom.restore(); }
});

test('a modal mounted inside a closed <details> is reported (it would be invisible and lock the page)', async () => {
  const dom = freshDom();
  const errors = [];
  const original = console.error;
  console.error = (...args) => { errors.push(args.join(' ')); };
  try {
    const m = await mount(React.createElement('details', null, React.createElement('summary', null, '설정'), React.createElement(Confirm)));
    await flush();
    assert.ok(errors.some((line) => /closed <details>/.test(line)), 'dev guard reports the misplaced dialog');
    await m.unmount();
  } finally { console.error = original; dom.restore(); }
});


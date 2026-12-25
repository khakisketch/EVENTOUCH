'use strict';

// W58: the 대형 화면 window sends straight to the audience, so its one confirmation is rendered
// and pressed here (linkedom; no server, no real screen).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

const webRequire = createRequire(path.join(__dirname, '../apps/web/package.json'));
const ts = webRequire('typescript');
const React = webRequire('react');
const { parseHTML } = webRequire('linkedom');

const cache = new Map();
const stub = (render) => ({ __esModule: true, default: render });
function load(full) {
  if (cache.has(full)) return cache.get(full);
  const output = ts.transpileModule(fs.readFileSync(full, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const mod = { exports: {} };
  cache.set(full, mod.exports);
  const localRequire = (name) => {
    if (name.endsWith('.module.css')) return { __esModule: true, default: new Proxy({}, { get: (_, key) => String(key) }) };
    if (name.endsWith('/ProductButton')) return stub(React.forwardRef(({ children, variant, busy, ...props }, ref) => React.createElement('button', { type: 'button', ...props, ref }, children)));
    if (name.endsWith('/ProductLink')) return stub(({ children, href }) => React.createElement('a', { href }, children));
    if (name.endsWith('/DeviceFrame')) return stub(({ children }) => React.createElement('div', null, children));
    if (name.endsWith('/ConsoleIcons')) return { ExternalLinkIcon: () => null };
    if (name.startsWith('.')) {
      const base = path.resolve(path.dirname(full), name);
      if (name.endsWith('.cjs')) return require(base);
      const target = ['.tsx', '.ts'].map((ext) => base + ext).find((candidate) => fs.existsSync(candidate));
      if (target) return load(target);
    }
    return webRequire(name);
  };
  new Function('require', 'module', 'exports', output)(localRequire, mod, mod.exports);
  cache.set(full, mod.exports);
  return mod.exports;
}

const { window } = parseHTML('<!doctype html><html><body></body></html>');
Object.assign(globalThis, { window, document: window.document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true });
window.requestAnimationFrame = (callback) => setTimeout(callback, 0);
window.HTMLElement.prototype.getClientRects = () => [{}];
window.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
const { createRoot } = webRequire('react-dom/client');
const Panel = load(path.join(__dirname, '../apps/web/app/console/events/[id]/programs/ScreenManagementPanel.tsx')).default;

function screenWith(over = {}) {
  return {
    screenOn: true, slug: 'e', hidden: false, displayAt: 't1', display: { type: 'idle' },
    options: { notices: [{ id: 'n1', title: '입장 안내', published: true }], modules: [], approvedPhotos: 0, approvedQuestions: 0 },
    ...over,
  };
}

async function mount() {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  const sent = [];
  const render = async (screen, over = {}) => React.act(async () => root.render(React.createElement(Panel, {
    screen, display: screen.display, options: screen.options, currentKey: `${screen.display.type}|`,
    canDisplay: true, locked: false, busyKey: null, settingsHref: '/settings',
    onSend: (target, expected) => sent.push({ target, expected }), ...over,
  })));
  const button = (text) => [...host.querySelectorAll('button')].find((item) => item.textContent === text);
  const press = async (text) => {
    const item = button(text);
    assert.ok(item, `button ${text}`);
    const key = Object.keys(item).find((name) => name.startsWith('__reactProps'));
    await React.act(async () => item[key].onClick({}));
  };
  return { render, button, press, sent, host, done: async () => { await React.act(async () => root.unmount()); host.remove(); } };
}

test('보여주기 only asks; one 바꾸기 sends once, with the screen that was seen', async () => {
  const view = await mount();
  await view.render(screenWith());
  await view.press('보여주기');
  assert.equal(view.sent.length, 0);
  await view.press('바꾸기');
  assert.equal(view.sent.length, 1);
  assert.equal(view.sent[0].target.key, 'notice|n1');
  assert.deepEqual(view.sent[0].expected, { type: 'idle', at: 't1', hidden: false });
  assert.equal(view.button('바꾸기'), undefined, 'the question closes with its answer');
  await view.done();
});

for (const [name, changed, over] of [
  ['the mask changed', screenWith({ hidden: true })],
  ['the output moved', screenWith({ displayAt: 't2' })],
  ['a receipt is held', screenWith(), { locked: true }],
  ['the right to send is gone', screenWith(), { canDisplay: false }],
]) {
  test(`an open question is dropped for good when ${name}`, async () => {
    const view = await mount();
    await view.render(screenWith());
    await view.press('보여주기');
    await view.render(changed, over);
    assert.equal(view.button('바꾸기'), undefined);
    assert.match(view.host.textContent, /확인을 닫았습니다/u);
    await view.render(screenWith());
    assert.equal(view.button('바꾸기'), undefined, 'it does not come back by itself');
    assert.equal(view.sent.length, 0);
    await view.done();
  });
}

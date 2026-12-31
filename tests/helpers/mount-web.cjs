'use strict';

// 화면의 진짜 파일을 작은 DOM(linkedom)에 그려 놓고 눌러 본다. 브라우저 없이 도는 만큼 모양은 보지 못한다: 무엇이 보이고, 누르면 무엇이 일어나는지만 본다.
// 스타일은 이름만 있는 대역이고, 서버로 가는 길(consoleFetch)과 next는 부르는 쪽이 준다.

const { createRequire } = require('node:module');
const path = require('node:path');
const { WEB, loadWebModule } = require('./web-module.cjs');

const webRequire = createRequire(path.join(WEB, 'package.json'));
const React = webRequire('react');
const { parseHTML } = webRequire('linkedom');
const NAMES = ['window', 'document', 'HTMLElement', 'Node', 'Event', 'requestAnimationFrame', 'cancelAnimationFrame', 'IS_REACT_ACT_ENVIRONMENT'];

/** linkedom의 이벤트는 올라가기만 한다: 브라우저처럼 위에서 내려갔다가(capture) 다시 올라가고, 어느 쪽에서든 멈출 수 있게 한다. */
function twoWayEvents(window, document) {
  const heard = new WeakMap(), rows = (node) => heard.get(node) ?? heard.set(node, []).get(node), down = (options) => options === true || options?.capture === true;
  const same = (type, run, options) => (row) => row.type === type && row.run === run && row.capture === down(options);
  Object.assign(window.EventTarget.prototype, {
    addEventListener(type, run, options) { if (run && !rows(this).some(same(type, run, options))) rows(this).push({ type, run, capture: down(options) }); },
    removeEventListener(type, run, options) { heard.set(this, rows(this).filter((row) => !same(type, run, options)(row))); },
    dispatchEvent(event) {
      const path = [];
      for (let node = this; node; node = node.parentNode ?? null) path.push(node);
      if (path.at(-1) === document) path.push(window);
      Object.defineProperty(event, 'target', { value: this, configurable: true });
      const visit = (node, capture) => { for (const row of [...rows(node)]) if (!event.cancelBubble && row.type === event.type && row.capture === capture) (row.run.handleEvent ?? row.run).call(node, event); };
      for (const node of [...path].reverse()) visit(node, true);
      for (const node of event.bubbles ? path : path.slice(0, 1)) visit(node, false);
      return !event.defaultPrevented;
    },
  });
}

/** linkedom에 없는 것: 초점, 크기, 탭 순서, matchMedia, 주소. */
function openDom(address) {
  const { window, document } = parseHTML('<!doctype html><html><body><button id="opener">열기</button></body></html>');
  twoWayEvents(window, document);
  const keep = Object.fromEntries(NAMES.map((name) => [name, globalThis[name]]));
  let focused = null;
  window.HTMLElement.prototype.getClientRects = () => [{ x: 0, y: 0, width: 10, height: 10 }];
  window.HTMLElement.prototype.focus = function focus() { focused = this; };
  for (const kind of ['HTMLButtonElement', 'HTMLInputElement', 'HTMLTextAreaElement']) Object.defineProperty(window[kind].prototype, 'tabIndex', { get: () => 0, configurable: true });
  Object.assign(window.HTMLTextAreaElement.prototype, { setSelectionRange() {} });
  for (const edge of ['selectionStart', 'selectionEnd']) Object.defineProperty(window.HTMLTextAreaElement.prototype, edge, { get() { return this.value.length; }, configurable: true });
  // 브라우저처럼, 사라졌거나 꺼진 것은 초점을 잃는다.
  Object.defineProperty(document, 'activeElement', { get: () => (focused?.isConnected && !focused.disabled ? focused : document.body), configurable: true });
  window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  // React는 문서에 이 이름이 있어야 글 치는 것(input)을 듣는다.
  document.oninput = null;
  window.HTMLElement.prototype.scrollIntoView = () => {};
  window.location = new URL(address, 'https://console.example.test');
  // __NA는 Next가 자기 이동에 남기는 표시다. 주소를 고치며 이것을 지우면 Next가 진행 중인 이동(방금 누른 메뉴)을 버린다.
  window.history = { state: { __NA: true }, replaceState(state, _title, next) { this.state = state; window.location = new URL(next, window.location); } };
  Object.assign(globalThis, {
    window, document, HTMLElement: window.HTMLElement, Node: window.Node, Event: window.Event, IS_REACT_ACT_ENVIRONMENT: true,
    requestAnimationFrame: (run) => setTimeout(run, 0), cancelAnimationFrame: (id) => clearTimeout(id),
  });
  Object.assign(window, { setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout, setInterval: globalThis.setInterval, clearInterval: globalThis.clearInterval, requestAnimationFrame: globalThis.requestAnimationFrame, cancelAnimationFrame: globalThis.cancelAnimationFrame });
  return () => { for (const [name, value] of Object.entries(keep)) if (value === undefined) delete globalThis[name]; else globalThis[name] = value; };
}

const styles = new Proxy({}, { get: (_target, name) => (name === '__esModule' ? false : String(name)) });
const plain = (tag, props, children) => React.createElement(tag, props, children);
/** 디자인 묶음을 쓰는 공통 부품 대신 그리는 것. 바쁜 버튼은 진짜처럼 누름을 삼킨다. */
const PARTS = [
  ['.css', styles],
  ['/ui/ProductButton', { __esModule: true, default: ({ children, variant, size, icon, busy, disabled, ...props }) => plain('button', { ...props, disabled: disabled || busy }, children) }],
  ['/ui/ProductInput', { __esModule: true, default: ({ labelMode, label, ...props }) => plain('input', props) }],
  ['/ui/ProductLink', { __esModule: true, default: ({ children, variant, ...props }) => plain('a', props, children) }],
];
const part = (id) => PARTS.find(([end]) => String(id).endsWith(end))?.[1];
const withParts = (stubs) => new Proxy(stubs, {
  getOwnPropertyDescriptor: (target, id) => Object.getOwnPropertyDescriptor(target, id) ?? (part(id) && { value: part(id), configurable: true, enumerable: true, writable: true }),
  get: (target, id) => target[id] ?? part(id),
});

/** 화면 하나를 그린다. props는 다시 그릴 때마다 부르는 쪽이 준다. 다 쓰면 close()로 치운다. pick = 그릴 것을 모듈에서 고른다(부품만 내보내는 파일). */
async function mountWeb(name, props, stubs = {}, address = '/console', pick = (module) => module.default) {
  const shut = openDom(address);
  // 시계는 settle이 기다린 만큼만 간다: 컴퓨터가 바빠 다시 그리기가 늦어져도 「잇달아 누른 것」은 잇달아 누른 것이다.
  const real = performance.now.bind(performance);
  let stood = real(), waiting = null;
  Object.defineProperty(performance, 'now', { configurable: true, writable: true, value: () => stood + (waiting ? Math.min(real() - waiting.from, waiting.ms) : 0) });
  const { createRoot } = webRequire('react-dom/client');
  const module = loadWebModule(name, withParts({ react: React, 'react/jsx-runtime': webRequire('react/jsx-runtime'), ...stubs }));
  const box = document.body.appendChild(document.createElement('div'));
  const root = createRoot(box);
  let drawn = true;
  const act = (run) => React.act(async () => { await run(); });
  const View = pick(module);
  const draw = (next) => act(() => root.render(React.createElement(View, next)));
  await draw(props);
  const text = (node) => node.textContent.replace(/\s+/g, ' ').trim();
  const button = (label) => [...box.querySelectorAll('button')].filter((one) => !one.closest('[hidden]')).find((one) => text(one) === label || one.getAttribute('aria-label') === label);
  return {
    box, draw, act,
    settle: async (ms = 0) => {
      waiting = { from: real(), ms };
      try { await act(() => new Promise((done) => setTimeout(done, ms))); } finally { stood += ms; waiting = null; }
    },
    /** 보이는 질문. */
    asks: () => text(box.querySelector('h2')),
    says: () => text(box),
    button,
    /** 누른다. nth = 잇달아 누른 것 가운데 몇 번째인지(브라우저가 세어 주는 detail), at = 누른 자리. */
    press: async (target, { nth = 1, finger = false, at: [clientX, clientY] = [0, 0] } = {}) => {
      const node = typeof target === 'string' ? button(target) ?? box.querySelector(target) : target;
      if (!node) throw new Error(`누를 것이 없습니다: ${target} (보이는 것: ${text(box)})`);
      const down = new window.Event('pointerdown', { bubbles: true, cancelable: true });
      down.pointerType = finger ? 'touch' : 'mouse';
      const click = new window.Event('click', { bubbles: true, cancelable: true });
      Object.assign(click, { detail: nth, clientX, clientY });
      await act(() => {
        node.dispatchEvent(down);
        // 막힌 버튼은 브라우저가 누름을 전하지 않는다.
        if (node.disabled || !node.dispatchEvent(click)) return;
        const form = node.getAttribute('type') === 'submit' ? node.closest('form') : null;
        form?.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
      });
    },
    /** 칸에 글을 친다. React가 지켜보는 자리(노드에 덧붙인 value)를 거치지 않아야 친 것으로 안다. */
    type: (node, words) => act(() => {
      if (node.localName === 'input' && !node.type) node.setAttribute('type', 'text'); // 브라우저는 적지 않아도 text다
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(node), 'value').set.call(node, words);
      node.dispatchEvent(new window.Event('input', { bubbles: true }));
    }),
    /** 파일 칸에서 파일 하나를 고른다. */
    choose: (name) => act(() => {
      const field = box.querySelector('input[type="file"]');
      field.files = [{ name, size: 10, lastModified: 1 }];
      field.dispatchEvent(new window.Event('change', { bubbles: true }));
    }),
    /** 화면을 떠난다. DOM은 남아 있어 뒤늦은 답을 볼 수 있다. */
    leave: async () => { drawn = false; await act(() => root.unmount()); },
    close: async () => { if (drawn) await act(() => root.unmount()); delete performance.now; shut(); },
  };
}

module.exports = { React, mountWeb };

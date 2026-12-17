'use strict';

// 2026-12-17 (기획안 p107): the home's row for a kind with nothing published opens the engage screen on that kind. The screen
// says 「<이름> 준비 중」 under that kind's own header and draws neither the kind tabs, nor the progress card, nor a list
// (rendered for real: server-side markup of EngageClient with a ready state, the activeType the home's ?type= sets).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const { createRequire } = Module;

const webRoot = path.join(__dirname, '..', 'apps', 'web');
const webRequire = createRequire(path.join(webRoot, 'package.json'));
const ts = webRequire('typescript');
const React = webRequire('react');
const { renderToStaticMarkup } = webRequire('react-dom/server');
const { parseHTML } = webRequire('linkedom');
const ENGAGE = path.join(webRoot, 'app', 'event', '[slug]', 'engage', 'EngageClient.tsx');

const READY = (modules, quizTitle = '') => ({
  kind: 'ready', eventId: 'e1', eventName: '검증 행사', participantId: 'p1', participantName: '참가자', hasTicket: true, approved: true,
  modules, questions: [], photos: [], posts: [], submittedModuleIds: [], quizLive: null,
  quizConfig: { menuTitle: quizTitle, textColor: '', bgColor: '' }, quizResults: {}, quizScore: null, ground: '', theme: { homeStyle: {}, keyvisual: null, defaultHomeBanner: 'neutral', accent: '#E76D26' },
});
const MODULE = (id, type) => ({ id, type, title: `${type} ${id}`, contentVersion: 1, status: 'OPEN', options: ['가', '나'], questions: [], revealed: false, answer: '', answers: [], counts: [], resultsHidden: false, voteCount: 0 });

function render(state, activeType) {
  const original = new Map(['.ts', '.tsx', '.css'].map((ext) => [ext, require.extensions[ext]]));
  const compile = (mod, file) => mod._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText, file);
  require.extensions['.css'] = (mod) => { mod.exports = new Proxy({}, { get: (_t, key) => key === '__esModule' ? false : String(key) }); };
  require.extensions['.ts'] = compile;
  require.extensions['.tsx'] = compile;
  // The engage screen's first useState is its load state; of its two useState("") calls the second is activeType (the home's ?type=).
  let blank = 0;
  const shim = { ...React, useState: (init) => {
    if (init && init.kind === 'loading') return React.useState(state);
    if (init === '') { blank += 1; return React.useState(blank === 2 ? activeType : ''); }
    return React.useState(init);
  } };
  const load = Module._load;
  Module._load = function (request, parent, ...rest) {
    if (request === 'react' && parent && parent.filename === ENGAGE) return shim;
    return load.call(this, request, parent, ...rest);
  };
  try {
    const Component = require(ENGAGE).default;
    const previous = global.window;
    global.window = { location: { search: `?type=${activeType}`, href: `http://x/event/demo/engage?type=${activeType}` } };
    try {
      return parseHTML(`<html><body>${renderToStaticMarkup(React.createElement(Component, { slug: 'demo' }))}</body></html>`).document;
    } finally { global.window = previous; }
  } finally {
    Module._load = load;
    for (const [ext, handler] of original) { if (handler) require.extensions[ext] = handler; else delete require.extensions[ext]; }
    delete require.cache[ENGAGE];
  }
}

test('a kind with nothing published says 준비 중 under its own header, with no tabs, progress or list', () => {
  const document = render(READY([MODULE('q1', 'qa'), MODULE('s1', 'survey')]), 'quiz');
  assert.equal(document.querySelector('h1').textContent, '퀴즈(주관식)', 'the header names the kind the home row opened');
  const text = document.body.textContent;
  assert.match(text, /퀴즈\(주관식\) 준비 중/u);
  assert.match(text, /아직 열린 퀴즈가 없어요\./u);
  assert.match(text, /운영자가 열면 여기서 참여할 수 있어요\./u);
  assert.equal(document.querySelectorAll('button[aria-pressed]').length, 0, 'no kind tabs while this kind is empty');
  assert.equal(document.querySelector('[aria-label="내 참여 현황"]'), null, 'no progress card');
  assert.equal(document.querySelector('ul[class*="moduleList"]'), null, 'no list of another kind');
});

test('a kind that has programs opens its list, with the kind tabs, under the same name', () => {
  const document = render(READY([MODULE('q1', 'quiz'), MODULE('s1', 'survey')]), 'quiz');
  assert.equal(document.querySelector('h1').textContent, '퀴즈(주관식)');
  assert.doesNotMatch(document.body.textContent, /준비 중/u);
  assert.equal(document.querySelectorAll('button[aria-pressed]').length, 2, 'the kind tabs are there');
  assert.equal([...document.querySelectorAll('button[aria-pressed="true"]')][0].textContent.trim(), '퀴즈(주관식)', 'the tab and the header read one name');
  const titled = render(READY([MODULE('q1', 'quiz'), MODULE('s1', 'survey')], '현장 퀴즈쇼'), 'quiz');
  assert.equal(titled.querySelector('h1').textContent, '현장 퀴즈쇼', 'the operator\'s own quiz title is the header too');
  assert.equal([...titled.querySelectorAll('button[aria-pressed="true"]')][0].textContent.trim(), '현장 퀴즈쇼');
});

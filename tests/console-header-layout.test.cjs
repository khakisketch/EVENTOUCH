'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const webRequire = createRequire(path.join(__dirname, '../apps/web/package.json'));
const ts = webRequire('typescript');
const React = webRequire('react');
const { renderToStaticMarkup } = webRequire('react-dom/server');
const postcss = webRequire('postcss');
const sourceFile = path.join(__dirname, '../apps/web/app/console/console-ui/ConsolePageHeader.tsx');
const cssFile = path.join(__dirname, '../apps/web/app/console/console-ui/console-ui.module.css');

function loadHeader() {
  const output = ts.transpileModule(fs.readFileSync(sourceFile, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText;
  const mod = { exports: {} };
  const localRequire = (name) => {
    if (name.endsWith('.module.css')) return { __esModule: true, default: new Proxy({}, { get: (_, key) => String(key) }) };
    if (name === 'next/link') return function Link({ href, children, ...props }) { return React.createElement('a', { ...props, href }, children); };
    if (name === '../../ui/ProductButton') return { default: ({ variant = 'secondary', className, label, children, ...props }) => React.createElement('button', { ...props, className, 'data-variant': variant }, children ?? label) };
    if (name === '../../ui/ProductLink') return { __esModule: true, default: ({ href, children, ...props }) => React.createElement('a', { ...props, href }, children) };
    return webRequire(name);
  };
  new Function('require', 'module', 'exports', output)(localRequire, mod, mod.exports);
  return mod.exports.default;
}
const Header = loadHeader();
const render = (props) => renderToStaticMarkup(React.createElement(Header, props));

test('page title and page-level action share a dedicated composition row', () => {
  const html = render({
    title: '행사',
    eventName: '합성 행사',
    actions: React.createElement('button', { type: 'button' }, '새 행사 만들기'),
  });
  const row = /<div class="pageTitleRow">([\s\S]*?)<\/div>/.exec(html);
  assert.ok(row, 'the title/action row is a real shared layout region');
  assert.match(row[1], /<h1\b[^>]*>행사<\/h1>/);
  assert.match(row[1], /<button type="button">새 행사 만들기<\/button>/);
  assert.doesNotMatch(row[1], /합성 행사/, 'event name never consumes title/action alignment');
});

test('header keeps the phone-only event name, state and action semantics and draws no date line', () => {
  const html = render({
    title: '참가자 명단',
    eventName: '합성 검증 행사',
    badges: React.createElement('span', null, '접수 중'),
    actions: React.createElement('button', { type: 'button', disabled: true, 'aria-label': '최신 내용 확인' }, '새로고침'),
  });
  assert.equal((html.match(/<h1\b/g) || []).length, 1);
  assert.doesNotMatch(html, /<a\b/, 'no breadcrumb link: the rail owns event navigation');
  assert.doesNotMatch(html, /행사 \//, 'no 행사 / breadcrumb row');
  assert.match(html, /<p class="pageMeta">합성 검증 행사<\/p>/, 'the plain event name alone is the phone line (2026-12-01: no date line anywhere)');
  for (const text of ['참가자 명단', '합성 검증 행사', '접수 중']) assert.ok(html.includes(text));
  assert.match(html, /<button type="button" disabled="" aria-label="최신 내용 확인">/);
});

test('the event name is a phone-only line that wide screens hide', () => {
  const html = render({ title: '행사', eventName: '합성 검증 행사' });
  assert.match(html, /class="pageSubline"/);
  assert.match(html, /<p class="pageMeta">합성 검증 행사<\/p>/);
  const root = postcss.parse(fs.readFileSync(cssFile, 'utf8'));
  const wide = root.nodes.filter((node) => node.type === 'atrule' && node.name === 'media' && /min-width:\s*769px/.test(node.params));
  assert.ok(wide.some((media) => media.nodes.some((rule) => rule.type === 'rule' && rule.selector === '.pageSubline' && /display:\s*none/.test(rule.toString()))), 'wide screens read the event in the rail');
});

test('the view switch is its own header cell after the title group, and a back link comes first', () => {
  const html = render({
    title: '행사 페이지',
    back: { href: '/console/x', label: '참가자' },
    titleAddon: React.createElement('span', null, '게시됨'),
    titleSwitch: React.createElement('nav', null, '전환'),
    actions: React.createElement('button', { type: 'button' }, '공지 작성'),
  });
  assert.ok(html.includes('class="backLink"'), 'the back link is rendered');
  assert.ok(html.indexOf('class="backLink"') < html.indexOf('<h1'), 'back link above the title');
  assert.match(html, /<a class="backLink" href="\/console\/x"><span aria-hidden="true">‹<\/span>참가자<\/a>/, 'the "‹" mark is hidden from assistive tech and the link name is the plain label');
  // With a view switch the chip is drawn twice (phones: title group; wide screens: after the switch) so keyboard order equals visual order.
  assert.match(html, /<div class="pageTitleGroup"><h1\b[^>]*>행사 페이지<\/h1><div class="pageChipTitle"><span>게시됨<\/span><\/div><\/div><div class="pageSwitch"><nav>전환<\/nav><\/div><div class="pageChipAfter"><span>게시됨<\/span><\/div><div class="pageActions">/);
  const alone = render({ title: '참여 프로그램', titleAddon: React.createElement('span', null, '게시됨') });
  assert.equal((alone.match(/게시됨/g) || []).length, 1, 'without a switch the chip is drawn once, beside the title');
  assert.doesNotMatch(alone, /pageChipAfter|pageChipTitle/);
});

test('a header without actions does not manufacture an empty actions region', () => {
  const html = render({ title: '행사', meta: '합성 검증' });
  assert.doesNotMatch(html, /class="pageActions"/);
  assert.match(html, /<h1\b[^>]*>행사<\/h1>/);
});

test('shared header has one base owner instead of competing layout overrides', () => {
  const root = postcss.parse(fs.readFileSync(cssFile, 'utf8'));
  for (const selector of ['.pageHeader', '.pageIdentity', '.pageActions', '.page']) {
    const owners = root.nodes.filter((node) => node.type === 'rule' && node.selector === selector);
    assert.equal(owners.length, 1, `${selector} has one unconditional layout owner`);
  }
  assert.ok(root.nodes.some((node) => node.type === 'rule' && node.selector === '.pageTitleRow'));
});

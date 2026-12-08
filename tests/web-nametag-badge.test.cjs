'use strict';
// 2026-12-08 (Z4): the 90 x 60 mm name tag badge layout. Tier logic is tested as a pure function; the markup and
// stylesheet contract is pinned from source, and the printed pixels are measured by scripts/web-nametag-print-audit.cjs.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { renderComponent } = require('./helpers/render-web-component.cjs');

const webRoot = path.join(__dirname, '..', 'apps', 'web');
const ts = require(require.resolve('typescript', { paths: [webRoot] }));
const read = (...parts) => fs.readFileSync(path.join(webRoot, ...parts), 'utf8');
const component = read('app', 'ui', 'NameTagPrint.tsx');
const css = read('app', 'ui', 'name-tag-print.module.css');

const sandbox = { exports: {} };
vm.runInNewContext(ts.transpileModule(read('lib', 'nametag-badge.ts'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText, sandbox);
const { nameTier, nameTagBadge } = sandbox.exports;
const person = (name, rest = {}) => ({ name, company: '이벤터치', eventName: '2026 봄 컨퍼런스', ...rest });

test('name tiers follow the approved v6 table', () => {
  const cases = [
    ['김', 1], ['김서윤', 1], ['남궁서윤', 2], ['독고다이어', 3], ['남궁서윤이유', 4], ['가나다라마바사아', 4], ['가나다라마바사아자', 0],
    ['Kim', 3], ['Alex', 3], ['Alexa', 3], ['Alexan', 4], ['Alexande', 4], ['Alexander K', 5], ['Alexander Kim', 5], ['Alexander Kim-Lee', 0],
    ['Kim 서윤', 4], ['김Alex', 3], ['김 Alexander', 5], ['', 3],
  ];
  for (const [name, tier] of cases) assert.equal(nameTier(name), tier, `${name || '(empty)'} -> tier ${tier}`);
  assert.equal(nameTier('a'.repeat(14)), 5);
  assert.equal(nameTier('a'.repeat(15)), 0);
});

test('long company, event or context fall back to the current layout; the company width flag starts at 11 characters', () => {
  assert.equal(nameTagBadge(person('김서윤')).badge, true);
  assert.equal(nameTagBadge(person('김서윤', { company: '가'.repeat(15) })).badge, false);
  assert.equal(nameTagBadge(person('김서윤', { company: '가'.repeat(14) })).badge, true);
  assert.equal(nameTagBadge(person('김서윤', { eventName: '가'.repeat(19) })).badge, false);
  assert.equal(nameTagBadge(person('김서윤', { eventName: '가'.repeat(18) })).badge, true);
  assert.equal(nameTagBadge(person('김서윤', { context: '가'.repeat(17) })).badge, false);
  assert.equal(nameTagBadge(person('김서윤', { context: '가'.repeat(16) })).badge, true);
  assert.equal(nameTagBadge(person('가'.repeat(9))).badge, false, 'a Hangul name over 8 characters keeps the current layout');
  assert.equal(nameTagBadge(person('김서윤', { company: '' })).badge, true, 'no company still gets the header and name');
  assert.equal(nameTagBadge(person('김서윤', { company: '가'.repeat(10) })).wideCompany, false);
  assert.equal(nameTagBadge(person('김서윤', { company: '가'.repeat(11) })).wideCompany, true);
  assert.equal(JSON.stringify(nameTagBadge(null)), JSON.stringify({ tier: 0, badge: false, wideCompany: false }));
});

test('the badge flag sits on both the preview artwork and the printed artwork, only for the 90 x 60 label', () => {
  assert.match(component, /nameTagBadge\(paper === "label90" \? verified : null\)/u, 'other papers never get the flag');
  const sites = component.match(/<div className=\{styles\.artwork\}[^>]*data-badge=\{badge \|\| undefined\}/gu) ?? [];
  assert.equal(sites.length, 2, 'preview and print portal artwork both carry data-badge');
  const portal = component.slice(component.indexOf('createPortal('));
  assert.match(portal, /data-badge=\{badge \|\| undefined\}/u, 'the printRoot portal artwork carries it');
  const preview = component.slice(0, component.indexOf('createPortal('));
  assert.match(preview, /ref=\{artworkRef\} data-badge=\{badge \|\| undefined\}/u, 'the measured preview artwork carries it');
  assert.match(component, /data-long=\{\(verified\?\.name\.length \|\| 0\) > 14 \|\| undefined\} data-tier=\{tier \|\| undefined\}/u, 'data-long keeps its meaning');
  assert.match(component, /data-long=\{verified\.company\.length > 38 \|\| undefined\} data-wide=\{wideCompany \|\| undefined\}/u);
});

test('the A4 label renders without any badge attribute', () => {
  const document = renderComponent('NameTagPrint', { identity: { name: '김서윤', company: '이벤터치', eventName: '2026 봄 컨퍼런스' } });
  assert.equal(document.querySelectorAll('[data-badge], [data-tier], [data-wide]').length, 0);
  assert.equal(document.querySelectorAll('p').length >= 3, true);
});

test('print, fit and verification logic is untouched', () => {
  for (const line of [
    'setFits(paper === "a4" || (artwork.scrollHeight <= artwork.clientHeight + 1 && artwork.scrollWidth <= artwork.clientWidth + 1));',
    'if (printing || !fits) return false;',
    'disabled={!verified || !fits || printing || checking}',
    'if (resolverRef.current) void verify(true);',
    'flushSync(() => setPrinting(true));',
  ]) assert.ok(component.includes(line), line);
});

test('the badge stylesheet is scoped to the 90 mm label and keeps rules, margins and weights', () => {
  const block = css.slice(css.indexOf('/* 90 x 60 mm badge layout'), css.indexOf('.printRoot { display: none; }'));
  assert.ok(block.length > 500);
  for (const selector of block.match(/^\[[^{]+\{/gmu) ?? []) assert.match(selector, /^\[data-paper="label90"\] \.artwork\[data-badge\]/u, selector);
  assert.match(block, /padding: 5\.5556cqi;/u, '5 mm on a 90 mm label');
  assert.equal((block.match(/2px solid currentColor/gu) ?? []).length, 2, 'a rule under the event and a rule above the company');
  for (const [tier, size] of [['1', '18cqi'], ['2', '15.3cqi'], ['4', '10.2cqi'], ['5', '9.4cqi']]) {
    assert.match(block, new RegExp(`\\.name\\[data-tier="${tier}"\\] \\{[^}]*font-size: ${size.replace('.', '\\.')};`, 'u'), `tier ${tier}`);
  }
  assert.match(block, /\.name\[data-tier="1"\] \{[^}]*letter-spacing: \.12em;/u);
  assert.match(block, /\.name\[data-tier="2"\] \{[^}]*letter-spacing: \.1em;/u);
  assert.match(block, /\.name \{[^}]*font-size: 14\.1cqi;/u);
  assert.match(block, /\.company\[data-wide\] \{ font-size: 6\.6cqi; \}/u);
  const weights = [...block.matchAll(/font-weight: (\d+)/gu)].map((match) => Number(match[1]));
  assert.ok(weights.length >= 3 && weights.every((weight) => weight >= 500), `weights ${weights}`);
  assert.doesNotMatch(block, /#[0-9a-f]{3,6}\b|color:/iu, 'ink stays the existing token');
  assert.doesNotMatch(css.slice(0, css.indexOf('/* 90 x 60 mm badge layout')), /data-badge/u, 'the base rules for A4 and 100 x 70 are untouched');
  assert.match(css, /\.printRoot:not\(\[data-paper="a4"\]\) \.artwork \{ border: 0; \}/u);
});

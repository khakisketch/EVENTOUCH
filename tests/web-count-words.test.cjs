'use strict';

// 사람 수를 적는 법과, 검은 바탕 위에서 그 수를 읽을 수 있는지.
const test = require('node:test');
const assert = require('node:assert/strict');
const { EVENT, loadWebModule, readWeb } = require('./helpers/web-module.cjs');

const { many } = loadWebModule('lib/count-words.ts');

test('천 명부터는 쉼표를 넣고 단위까지 붙여 적는다', () => {
  assert.deepEqual([many(0, '명'), many(999, '명'), many(1000, '명'), many(12345, '건')], ['0명', '999명', '1,000명', '12,345건']);
});

test('고른 사람 띠는 검은 바탕이라 안의 글자가 제 색을 정한다', () => {
  // 콘솔의 p·small 기본색(globals.css)은 흰 바탕용이라, 정하지 않으면 띠 위에서 보이지 않는다.
  const css = readWeb(`${EVENT}/participants/participants.module.css`);
  assert.match(css, /\.selection \{[^}]*background: var\(--ink\)/u);
  for (const part of ['.selection .selectionCount small', '.selection .selectionNote']) {
    const rule = css.slice(css.indexOf(`${part} {`));
    assert.match(rule.slice(0, rule.indexOf('}')), /color: (?:var\(--paper\)|color-mix\(in srgb, var\(--paper\) [89]\d%, transparent\))/u, part);
  }
});

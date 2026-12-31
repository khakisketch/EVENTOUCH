'use strict';

// 버튼이 읽히는 이름은 보이는 말 그대로다: 안쪽 조각 사이의 빈칸이 사라지면 「필터1걸림」처럼 붙여 읽는다.

const assert = require('node:assert/strict');
const test = require('node:test');
const React = require('../apps/web/node_modules/react');
const { loadWebModule } = require('./helpers/web-module.cjs');

const h = React.createElement;
const { actionLabel } = loadWebModule('app/ui/product-action.ts', { react: React });

test('조각으로 나뉜 말도 빈칸까지 그대로 읽힌다', () => {
  assert.equal(actionLabel(['필터', h('span', { key: 'n' }, h('span', { className: 'sr-only' }, ' '), 1, h('span', { className: 'sr-only' }, ' 걸림: 티켓 확인 필요'))]), '필터 1 걸림: 티켓 확인 필요');
  assert.equal(actionLabel(['내리기', h('span', { key: 's', className: 'sr-only' }, ' (개막 안내)')]), '내리기 (개막 안내)');
});

test('앞뒤와 겹친 빈칸은 줄이고, 그림처럼 숨긴 것은 읽지 않는다', () => {
  assert.equal(actionLabel(['  저장  ', h('i', { key: 'i', 'aria-hidden': true }, '★'), h(React.Fragment, { key: 'f' }, ' 하고', '\n 연결 ')]), '저장 하고 연결');
  assert.equal(actionLabel(h('svg', { 'aria-hidden': 'true' })), '');
  assert.equal(actionLabel([null, false, undefined, true]), '');
});

'use strict';

// 2026-12-29 owner: 글상자가 글과 글자 크기를 따라 스스로 늘어난다. 글의 크기는 여기서 가짜 자로 잰다:
// 한 글자는 글자 크기만큼 넓고 한 줄은 글자 크기의 1.5배 높으며, 폭이 모자라면 글자 단위로 줄을 바꾼다.

const test = require('node:test');
const assert = require('node:assert/strict');
const { fitBox, holdBox, startBox } = require('../apps/web/lib/slide-text-fit.cjs');

const canvas = { width: 1000, height: 500 };
const ruler = (text, size) => (width) => {
  const lines = text.split('\n').map((line) => line.length);
  if (width === null) return { width: Math.max(...lines) * size, height: lines.length * size * 1.5 };
  const perLine = Math.max(1, Math.floor(width / size));
  return { width, height: lines.reduce((sum, count) => sum + Math.max(1, Math.ceil(count / perLine)), 0) * size * 1.5 };
};
const box = (rect, align = 'left', valign = 'top') => ({ x: 10, y: 40, w: 40, h: 14, ...rect, align, valign });
/** 새로 넣은 글상자. */
const fresh = (text, size, rect, align, valign) => ({ ...box(rect, align, valign), ...fitBox({ ...box(rect, align, valign), wide: true, floor: 0 }, canvas, ruler(text, size)) });
/** 글이나 크기를 바꾼 뒤의 자리. */
const change = (from, was, now) => fitBox(startBox(from, canvas, ruler(...was)), canvas, ruler(...now));

test('a new box is as big as its text, and grows and shrinks with the letters and the size', () => {
  const start = fresh('다섯글자임', 20);
  assert.ok(start.w >= 10 && start.w < 10.5, `100px of 1000: ${start.w}`);
  assert.ok(Math.abs(start.h - 6) < 0.05);
  const bigger = change(start, ['다섯글자임', 20], ['다섯글자임', 100]);
  assert.ok(bigger.w >= 50 && bigger.w < 50.5, 'one line at five times the size');
  assert.ok(Math.abs(bigger.h - 30) < 0.05, 'still one line');
  assert.equal(bigger.x, 10, 'the left edge stays');
  const longer = change({ ...start, ...bigger }, ['다섯글자임', 100], ['일곱글자입니다', 100]);
  assert.ok(longer.w >= 70 && longer.w < 70.5);
  const back = change({ ...start, ...longer }, ['일곱글자입니다', 100], ['다섯글자임', 20]);
  assert.deepEqual([back.w, back.h], [start.w, start.h]);
});

test('a growing box stops before the edge of the screen and wraps there', () => {
  const wide = fresh('열두글자가되는긴제목입니다', 100);
  assert.equal(wide.x + wide.w, 96, 'four percent is left');
  assert.ok(wide.h > 30, 'the rest goes to the next line');
  assert.equal(wide.over, false);
  const huge = fresh('화면보다훨씬긴글입니다'.repeat(4), 150);
  assert.equal(huge.over, true, 'taller than the whole screen is told');
  assert.ok(huge.y >= 0 && huge.y + huge.h <= 100, 'and stays inside what the server accepts');
});

test('the aligned edge stays where it was', () => {
  const right = fresh('오른쪽', 40, { x: 50, w: 46 }, 'right');
  assert.ok(Math.abs(right.x + right.w - 96) < 0.02);
  const more = change(right, ['오른쪽', 40], ['오른쪽정렬', 80]);
  assert.ok(Math.abs(more.x + more.w - 96) < 0.02);
  const middle = fresh('가운데', 40, { x: 30, w: 40 }, 'center', 'middle');
  const grown = change(middle, ['가운데', 40], ['가운데정렬', 80]);
  assert.ok(Math.abs(grown.x + grown.w / 2 - 50) < 0.02);
  assert.ok(Math.abs(grown.y + grown.h / 2 - 47) < 0.02);
  const bottom = fresh('아래', 40, { y: 80, h: 16 }, 'left', 'bottom');
  assert.ok(Math.abs(bottom.y + bottom.h - 96) < 0.02);
});

test('a width set by hand is kept and only the height follows the text', () => {
  const column = box({ w: 30, h: 40 });
  const now = change(column, ['짧은글', 20], ['이단에맞춰줄을바꾸는조금긴글입니다', 40]);
  assert.equal(now.w, 30);
  assert.equal(now.h, 40, 'the roomy height is kept while the text fits');
  const more = change(column, ['짧은글', 20], ['이단에맞춰줄을바꾸는조금긴글입니다', 80]);
  assert.equal(more.w, 30);
  assert.ok(more.h > 40, 'and grows when it does not');
});

test('going to a huge size and back returns the box to its own height', () => {
  const base = startBox(box({ w: 90, h: 32 }, 'left', 'bottom'), canvas, ruler('환영합니다', 80));
  const huge = fitBox(base, canvas, ruler('환영합니다', 250));
  assert.ok(huge.h > 32);
  const back = fitBox(base, canvas, ruler('환영합니다', 40));
  assert.deepEqual([back.x, back.y, back.w, back.h], [10, 40, 90, 32]);
});

test('dragging never makes a box smaller than its text, and the opposite corner stays', () => {
  const measure = ruler('열글자짜리글입니다요', 50);
  const small = holdBox({ x: 10, y: 10, w: 25, h: 2 }, 'se', canvas, measure, 5);
  assert.equal(small.w, 25);
  assert.ok(Math.abs(small.h - 30) < 0.02, 'two lines');
  assert.equal(small.y, 10);
  const top = holdBox({ x: 10, y: 60, w: 25, h: 2 }, 'nw', canvas, measure, 5);
  assert.ok(Math.abs(top.y + top.h - 62) < 0.02, 'pulled from the top, the bottom stays');
  assert.equal(holdBox({ x: 10, y: 10, w: 1, h: 90 }, 'se', canvas, measure, 5).w, 5, 'one letter always fits');
});

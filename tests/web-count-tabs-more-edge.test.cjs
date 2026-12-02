'use strict';

// W4 (2026-12-02, V3.3 최종 검수): a phone-width count-tab row stays one scrolling line and fades the edge that has more
// tabs beyond it, so 「종료·보관」 never looks cut off by accident; the fade is gone once the row is scrolled to that end.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const dir = path.join(__dirname, '../apps/web/app/console/console-ui');
const tsx = fs.readFileSync(path.join(dir, 'CountTabs.tsx'), 'utf8');
const css = fs.readFileSync(path.join(dir, 'count-tabs.module.css'), 'utf8');

test('the track reports which edge still has tabs beyond it', () => {
  assert.match(tsx, /track\.scrollWidth - track\.clientWidth > 1/u);
  assert.match(tsx, /track\.scrollLeft \+ track\.clientWidth < track\.scrollWidth - 1/u, 'the end edge clears once scrolled to the end');
  assert.match(tsx, /data-more=\{more \|\| undefined\}\s+onScroll=\{measureMore\}/u);
  assert.match(tsx, /addEventListener\("resize", measureMore\)/u);
});

test('the fade is a mask on the track at phone width, tokens only, and the row keeps scrolling on one line', () => {
  const phone = css.slice(css.indexOf('@media (max-width: 768px)'));
  for (const edge of ['end', 'start', 'both']) assert.match(phone, new RegExp(`\\.track\\[data-more="${edge}"\\] \\{[^}]*mask-image: linear-gradient`, 'u'), `${edge} edge fades`);
  assert.doesNotMatch(phone.slice(0, phone.indexOf('.row[data-fit="wrap"]')), /flex-wrap: wrap;[^}]*\.track/u);
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b/u, 'no raw hex colours');
  assert.match(css, /\.tab, \.toggle \{[^}]*min-height: var\(--control-min-size\)/u, 'the 44px touch height is kept');
});

// Review M1/L2 (2026-12-02): a chosen or focused tab stops outside the fade (scroll-padding = the fade width, and focus runs the same
// reveal because a browser leaves a half-visible focused tab where it is), and nothing is measured above phone width.
test('a chosen or focused tab stays out of the fade, and desktop never measures', () => {
  const phone = css.slice(css.indexOf('@media (max-width: 768px)'));
  assert.match(phone, /\.track \{[^}]*scroll-padding-inline: var\(--s6\)/u);
  assert.match(tsx, /parseFloat\(getComputedStyle\(track\)\.scrollPaddingLeft\)/u, 'the margin is the scroll-padding, not a second number');
  assert.match(tsx, /onFocus=\{\(event\) => \{ if \(event\.target instanceof HTMLElement && event\.target\.hasAttribute\("data-tab"\)\) reveal\(event\.target\)/u);
  assert.match(tsx, /window\.matchMedia\("\(max-width: 768px\)"\)\.matches\) \{ setMore\(""\); return; \}/u);
});

'use strict';

// U6 (2026-12-07): a row that scrolls sideways shows where more is hidden. One hook measures the edges, one global
// class fades them, one frame class adds the chevron; the console home stage tabs use the frame around CountTabs.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const web = path.join(__dirname, '../apps/web');
const hook = fs.readFileSync(path.join(web, 'lib/use-scroll-edge-cue.ts'), 'utf8');
const css = fs.readFileSync(path.join(web, 'app/product-ui.css'), 'utf8');
const home = fs.readFileSync(path.join(web, 'app/console/ConsoleHome.tsx'), 'utf8');

test('the hook reports the hidden edges from scroll and resize without touching scrolling', () => {
  assert.match(hook, /export function useScrollEdgeCue<T extends HTMLElement>\(ref: RefObject<T \| null>\): ScrollEdge/u);
  assert.match(hook, /el\.scrollWidth - el\.clientWidth > 1/u, 'a row that fits reports nothing');
  assert.match(hook, /el\.scrollLeft \+ el\.clientWidth < el\.scrollWidth - 1/u, 'the end edge clears once scrolled to the end');
  assert.match(hook, /addEventListener\("scroll", measure, \{ passive: true \}\)/u);
  assert.match(hook, /new ResizeObserver\(measure\)/u);
  assert.doesNotMatch(hook, /preventDefault|scrollLeft\s*=[^=]|tabIndex/u, 'only reads; never scrolls or changes focus');
});

test('the fade and chevron only exist for an edge that can scroll, with tokens only', () => {
  const block = css.slice(css.indexOf('Scroll edge cue'));
  for (const edge of ['end', 'start', 'both']) assert.match(block, new RegExp(`\\.scroll-edge-cue\\[data-edge="${edge}"\\] \\{[^}]*mask-image: linear-gradient`, 'u'), `${edge} edge fades`);
  assert.match(block, /\.scroll-edge-frame::before,\s*\.scroll-edge-frame::after \{[^}]*display: none;[^}]*pointer-events: none;/u, 'chevrons are hidden and never take touches');
  assert.match(block, /\.scroll-edge-frame:has\([^)]*data-more="end"[^)]*\)::after \{ display: block; \}/u, 'the end chevron follows CountTabs data-more');
  assert.match(block, /\.scroll-edge-frame:has\([^)]*data-edge="start"[^)]*\)::before \{ display: block; \}/u);
  assert.doesNotMatch(block, /#[0-9a-fA-F]{3,8}\b/u, 'no raw hex colours');
});

test('the console home stage tabs sit in the chevron frame', () => {
  assert.match(home, /className=\{`\$\{styles\.tabsRow\} scroll-edge-frame`\}>\{stageTabs\}/u);
});

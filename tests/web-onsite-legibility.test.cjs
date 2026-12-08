const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const read = (name) => readFileSync(join(__dirname, '../apps/web/app', name), 'utf8');

test('arrival QR sizing does not reach the small brightness icon', () => {
  const css = read('event/[slug]/arrive/arrive.module.css');
  assert.match(css, /\.qr > svg \{[^}]*width: min\(220px, 62vw\)/);
  assert.doesNotMatch(css, /\.qr svg\s*\{/);
});

test('walk-in registration is a distinct alternative at entry desks only', () => {
  const source = read('event/[slug]/arrive/ArriveView.tsx');
  assert.match(source, /\{leaving \? null : <ProductLink variant="secondary"[^>]*>신청하지 않았다면 현장 신청하기/);
  assert.ok(source.includes('desk.known!.name} 님') || source.includes('known!.name} 님'), 'arrival confirmation keeps the name and suffix on one line');
});

test('desktop desk idle text follows its stage text color in both contexts', () => {
  const css = read('staff/staff-event-work.module.css');
  assert.match(css, /\.eventWorkPage \.modeIdle \{ color: var\(--fld-fg\); \}/);
  assert.match(css, /\.modeTitle \{[^}]*color: inherit/);
  assert.match(css, /\.modeHint \{[^}]*color: inherit/);
});

test('a long arrival name shrinks to fit and breaks at words, not inside them', () => {
  const css = read('event/[slug]/arrive/arrive.module.css');
  assert.match(css, /\.sheet,\n\.pass \{[^}]*word-break: keep-all;\n  overflow-wrap: break-word;/);
  assert.doesNotMatch(css, /overflow-wrap: anywhere/);
  // The size is the smaller of "by widest word" and "what the card's own width holds" (container units),
  // so a 320px phone fits as well; short names keep the 64px token and the h1's global anywhere is overridden.
  assert.match(css, /\.knownBlock, \.band \{ container-type: inline-size; \}/);
  assert.match(css, /--name-fit: clamp\(var\(--h1\), min\(calc\(var\(--display-xl\) \* 8 \/ max\(var\(--name-units, 1\), 8\)\), calc\(100cqi \/ \(var\(--name-units, 1\) \* 0\.56\)\)\), var\(--display-xl\)\);/);
  for (const name of ['knownName', 'bandName']) {
    assert.match(css, new RegExp(`\\.${name} \\{[^}]*font-size: var\\(--name-fit\\); overflow-wrap: break-word;`));
  }
  // break-word does not shrink min-content, so the grid tracks must be allowed to shrink or a long word widens the card.
  assert.match(css, /\.sheet \{ display: grid; grid-template-columns: minmax\(0, 1fr\);/);
  assert.match(css, /\.knownBlock \{ display: grid; grid-template-columns: minmax\(0, 1fr\);/);
  const source = read('event/[slug]/arrive/ArriveView.tsx');
  assert.match(source, /className=\{styles\.bandName\} style=\{nameFit\(outcome\.name\)\}/);
  assert.match(source, /className=\{styles\.knownName\} style=\{nameFit\(desk\.known!\.name\)\}/);
  // Same logic as nameFit: a hyphenated English name is measured per breakable word, Hangul counts wider.
  const nameFit = (name) => Math.max(1, ...name.split(/\s+|(?<=-)/).map((word) => [...word].reduce((width, char) => width + (char.charCodeAt(0) > 0x2e80 ? 1.8 : 1), 0)));
  assert.equal(nameFit('김민수'), 5.4);
  assert.equal(nameFit('Alexander Smith'), 9);
  assert.equal(nameFit('Alexander Bartholomew-Montgomery III'), 12);
});

test('the public guide intro fold is a 44px tap target', () => {
  const page = read('event/[slug]/page.tsx');
  assert.match(page, /<details className=\{styles\.introDetails\}><summary data-disclosure-indicator="">행사 소개<\/summary>/);
  const css = read('event/[slug]/public-event.module.css');
  assert.match(css, /\.introDetails > summary \{[^}]*min-height: 44px;/);
});

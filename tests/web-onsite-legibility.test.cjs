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

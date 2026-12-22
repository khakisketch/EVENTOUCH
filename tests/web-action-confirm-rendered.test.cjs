'use strict';
// A screen that asks through useActionConfirm must also draw the popup; otherwise its buttons do nothing at all.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('every useActionConfirm() caller renders its dialog', () => {
  const root = 'apps/web/app';
  const files = fs.readdirSync(root, { recursive: true }).filter((name) => name.endsWith('.tsx')).map((name) => path.join(root, name));
  let calls = 0;
  for (const file of files) {
    const source = fs.readFileSync(file, 'utf8');
    for (const [, target] of source.matchAll(/const (\{[^}]*\}|\w+) = useActionConfirm\(\)/gu)) {
      calls += 1;
      const dialog = target.startsWith('{') ? (/dialog(?:: *(\w+))?/u.exec(target) || [])[1] || 'dialog' : `${target}.dialog`;
      assert.ok(source.includes(`{${dialog}}`), `${file}: ${dialog} is never rendered`);
    }
  }
  assert.ok(calls > 5);
});

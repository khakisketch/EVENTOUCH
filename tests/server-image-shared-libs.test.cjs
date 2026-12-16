'use strict';
// The server image copies only server/ plus the apps/web/lib files listed in
// the Dockerfile. A server module that requires another apps/web/lib file
// passes every in-repo test and then fails to boot in the container
// (MODULE_NOT_FOUND, found 2026-12-10 with quiz-answer.cjs).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
function serverFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : serverFiles(full);
    return /\.(c?js|m?ts)$/.test(entry.name) ? [full] : [];
  });
}

test('every apps/web/lib file the server requires is copied into the server image', () => {
  const dockerfile = fs.readFileSync(path.join(root, 'Dockerfile'), 'utf8');
  const missing = [];
  for (const file of serverFiles(path.join(root, 'server'))) {
    const source = fs.readFileSync(file, 'utf8');
    for (const match of source.matchAll(/(?:require\(|from\s+|import\()\s*['"]([^'"]*apps\/web\/lib\/[^'"]+)['"]/g)) {
      const target = path.relative(root, path.resolve(path.dirname(file), match[1])).split(path.sep).join('/');
      if (!dockerfile.includes(`COPY ${target} ./${target}`)) missing.push(`${path.relative(root, file)} → ${target}`);
    }
  }
  assert.deepEqual(missing, []);
});

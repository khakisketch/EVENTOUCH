'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const lib = require('../apps/web/lib/checkin-import-file.ts');

test('TXT: one record per line, original time text kept, blank lines skipped', () => {
  const rows = lib.parseCheckinTxt('\uFEFFET:e1:T-abc 2026/12/01 09:00:00\r\n\r\nET:e1:T-def\t2026/12/01 09:00:01\nET:e1:T-ghi\nET:e1:T-xyz   2026-12-01 09:05\n');
  assert.deepEqual(rows, [
    { line: 1, qr: 'ET:e1:T-abc', at: '2026/12/01 09:00:00' },
    { line: 3, qr: 'ET:e1:T-def', at: '2026/12/01 09:00:01' },
    { line: 4, qr: 'ET:e1:T-ghi', at: '' },
    { line: 5, qr: 'ET:e1:T-xyz', at: '2026-12-01 09:05' },
  ]);
  assert.deepEqual(lib.parseCheckinTxt('  \n\n'), []);
});

test('CSV: quotes, delimiter detection, header guess and mapping', () => {
  const csv = 'QR 코드,출입 시각,메모\r\n"ET:e1:T-a","2026/12/01 09:00:00","a, b"\r\nET:e1:T-b,2026/12/01 09:01:00,\r\n';
  const grid = lib.parseCsvGrid(csv);
  assert.equal(grid.length, 3);
  assert.deepEqual(grid[1].cells, ['ET:e1:T-a', '2026/12/01 09:00:00', 'a, b']);
  const guess = lib.guessColumns(grid);
  assert.deepEqual(guess, { hasHeader: true, qr: 0, at: 1 });
  assert.deepEqual(lib.rowsFromGrid(grid, guess.qr, guess.at, guess.hasHeader), [
    { line: 2, qr: 'ET:e1:T-a', at: '2026/12/01 09:00:00' },
    { line: 3, qr: 'ET:e1:T-b', at: '2026/12/01 09:01:00' },
  ]);
  assert.deepEqual(lib.rowsFromGrid(grid, -1, 1, true), [], 'an unchosen column yields nothing');
  const tabs = lib.parseCsvGrid('ET:e1:T-a\t2026-12-01 09:00\nET:e1:T-b\t2026-12-01 09:01');
  assert.deepEqual(lib.guessColumns(tabs), { hasHeader: false, qr: 0, at: 1 });
  assert.throws(() => lib.parseCsvGrid('"open'), /따옴표/);
});

test('XLSX serial dates become the wall-clock text the sheet shows', () => {
  assert.equal(lib.excelSerialToText(46357.375), '2026/12/01 09:00:00');
  assert.equal(lib.excelSerialToText(25569), '1970/01/01 00:00:00');
  assert.equal(lib.excelSerialToText(-5), '-5');
});

test('header guess does not mistake status or category for the time column', () => {
  const grid = lib.parseCsvGrid('status,category,ticket,scanned_at\nok,a,ET:e1:T-a,2026/12/01 09:00:00\nok,b,ET:e1:T-b,2026/12/01 09:01:00');
  assert.deepEqual(lib.guessColumns(grid), { hasHeader: true, qr: 2, at: 3 });
  const plain = lib.parseCsvGrid('status,QR,시각\nok,ET:e1:T-a,2026/12/01 09:00:00');
  assert.deepEqual(lib.guessColumns(plain), { hasHeader: true, qr: 1, at: 2 });
});

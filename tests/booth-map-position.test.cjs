'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const lib = require('../apps/web/lib/booth-map-position.ts');

test('typed map percent becomes a 0..1 fraction and never fixes input silently', () => {
  assert.deepEqual(lib.parseMapPercent('60', 'x'), { ok: true, value: 0.6 });
  assert.deepEqual(lib.parseMapPercent(' 0 ', 'y'), { ok: true, value: 0 });
  assert.deepEqual(lib.parseMapPercent('100', 'y'), { ok: true, value: 1 });
  assert.deepEqual(lib.parseMapPercent('12.5', 'x'), { ok: true, value: 0.125 });
});

test('empty, non-numeric and out-of-range input each name the axis, the cause and the fix', () => {
  assert.deepEqual(lib.parseMapPercent('101', 'x'), { ok: false, message: '가로는 0에서 100 사이로 적어 주세요.' });
  assert.deepEqual(lib.parseMapPercent('-1', 'y'), { ok: false, message: '세로는 0에서 100 사이로 적어 주세요.' });
  assert.match(lib.parseMapPercent('', 'x').message, /^가로가 비어 있습니다\. 0에서 100 사이로 적어 주세요\.$/);
  assert.match(lib.parseMapPercent('   ', 'y').message, /^세로가 비어 있습니다/);
  for (const bad of ['abc', '12a', '1e2', '0x10', '1,5', '５０', 'NaN', 'Infinity', '.5']) {
    const result = lib.parseMapPercent(bad, 'x');
    assert.equal(result.ok, false, bad);
    assert.equal(result.message, '가로는 숫자로 적어 주세요. 0에서 100 사이입니다.', bad);
  }
});

test('the text twin of the map lists every booth, placed or not', () => {
  assert.equal(lib.mapDescription([]), '아직 위치를 지정한 부스가 없습니다.');
  assert.equal(
    lib.mapDescription([{ name: '카카오 부스', point: { x: 0.22, y: 0.34 } }, { name: '네이버 부스', point: null }]),
    '카카오 부스: 가로 22%, 세로 34%. 네이버 부스: 위치 미지정.',
  );
});

test('stored fractions read back as whole percents, clamped', () => {
  assert.equal(lib.percentText(0.224), 22);
  assert.equal(lib.percentText(0.345), 35);
  assert.equal(lib.percentText(-0.2), 0);
  assert.equal(lib.percentText(1.4), 100);
});

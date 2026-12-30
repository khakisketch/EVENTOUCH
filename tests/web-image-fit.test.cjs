'use strict';

// 큰 사진을 스스로 줄이는 규칙(lib/image-fit.ts)을 가짜 캔버스로 돌려 본다: 무엇을 그대로 두고, 얼마나 줄이고, 언제 못 한다고 말하는가.
// 진짜 그림이 줄어드는 것은 브라우저 점검이 본다.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadWebModule } = require('./helpers/web-module.cjs');

/** 가로·세로·화질에 비례하는 크기의 파일을 만드는 캔버스. perPixel = 화질 1일 때 한 점의 바이트. */
async function fit(file, max, options, { width = 8000, height = 5000, perPixel = 0.5 } = {}) {
  const drawn = [];
  const saved = { createImageBitmap: globalThis.createImageBitmap, document: globalThis.document };
  globalThis.createImageBitmap = async () => ({ width, height, close() {} });
  globalThis.document = {
    createElement: () => ({
      width: 0, height: 0,
      getContext: () => ({ fillRect() {}, drawImage() {}, getImageData: () => ({ data: new Uint8ClampedArray(48 * 48 * 4).fill(255) }) }),
      toBlob(done, type, quality) { drawn.push([this.width, this.height, quality]); done(new Blob([new Uint8Array(Math.round(this.width * this.height * quality * perPixel))], { type })); },
    }),
  };
  try { return { ...(await loadWebModule('lib/image-fit.ts').fitImage(file, max, options)), drawn }; } finally { Object.assign(globalThis, saved); }
}
const photo = (size, type = 'image/jpeg', name = 'DSC_0001.JPG') => new File([new Uint8Array(size)], name, { type });
const MAX = 8 * 1024 * 1024;

test('한도 안의 사진은 손대지 않는다', async () => {
  const file = photo(1000);
  const result = await fit(file, MAX, { photo: true });
  assert.equal(result.file, file);
  assert.deepEqual(result.drawn, []);
});

test('고객이 간직할 현장 사진은 한도에 맞을 만큼만 줄인다', async () => {
  const first = await fit(photo(MAX + 1), MAX, { photo: true });
  assert.deepEqual(first.drawn, [[4096, 2560, 0.92]], '4096px에서 바로 맞으면 더 줄이지 않는다');
  assert.equal(first.file.type, 'image/jpeg');
  assert.equal(first.file.name, 'DSC_0001.jpg');
  const dense = await fit(photo(MAX + 1), MAX, { photo: true }, { perPixel: 1.2 });
  assert.ok(dense.file.size <= MAX);
  assert.ok(Math.max(...dense.drawn.at(-1).slice(0, 2)) >= 1920, '아무리 줄여도 1920px 아래로는 가지 않는다');
});

test('작은 자리에 넣는 그림은 예전처럼 1600px부터 줄인다', async () => {
  const { drawn } = await fit(photo(700000), 499999, {});
  assert.deepEqual(drawn[0], [1600, 1000, 0.86]);
});

test('사진 문자의 사진은 가벼워도 통신사의 가로·세로를 넘으면 줄인다', async () => {
  const MMS = { requireJpeg: true, within: { width: 1500, height: 1440 } }, light = photo(86000);
  const look = async (width, height) => { const { file, drawn } = await fit(light, 200000, MMS, { width, height, perPixel: 0.1 }); return file === light ? '그대로' : drawn; };
  assert.deepEqual([await look(1600, 1000), await look(1000, 1500)], [[[1280, 800, 0.8]], [[853, 1280, 0.8]]], '넓어도 길어도');
  assert.deepEqual([await look(1500, 1440), await look(800, 600)], ['그대로', '그대로'], '안에 들면 손대지 않는다');
  assert.equal((await fit(light, 200000, { requireJpeg: true }, { width: 1600, height: 1000 })).file, light, '가로·세로를 정하지 않은 자리는 예전 그대로');
});

test('줄여도 안 되거나 사진이 아니면 까닭을 말한다', async () => {
  assert.match((await fit(photo(MAX + 1), MAX, { photo: true }, { perPixel: 90 })).error, /8\.4MB 이하로 줄이지 못했습니다/u);
  assert.match((await fit(photo(10, 'image/heic', 'a.heic'), MAX, { photo: true })).error, /PNG, JPG, WEBP 이미지만/u);
});

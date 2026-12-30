'use strict';

// 2026-12-29 owner: 「직접 꾸민 화면」을 가지고 있는 파일(PPT·PDF·그림, 캔바·미리캔버스에서 내려받은 ZIP)로 만든다.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { zipSync } = require('fflate');
const { WEB: web, loadWebModule, readWeb: read } = require('./helpers/web-module.cjs');

const { picturesInZip, readPictures } = loadWebModule('lib/screen-files.ts');

const bytes = (text) => new TextEncoder().encode(text);
const file = (name, body, type = '') => new File([body], name, { type });
const zipOf = (entries, name = '개막식.zip') => file(name, zipSync(entries), 'application/zip');

test('a downloaded ZIP gives its pictures in page order, packed or not, and nothing else', async () => {
  const zip = zipOf({
    '10.png': [bytes('열'.repeat(400)), { level: 9 }], '2.png': [bytes('둘'), { level: 0 }], '폴더/1.jpg': bytes('하나'.repeat(50)),
    '__MACOSX/._1.jpg': bytes('x'), '.hidden.png': bytes('x'), '설명.txt': bytes('x'),
  });
  const { pictures, skipped } = await picturesInZip(zip);
  assert.deepEqual(pictures.map((item) => [item.name, item.file.type]), [['1.jpg', 'image/jpeg'], ['2.png', 'image/png'], ['10.png', 'image/png']]);
  assert.equal(await pictures[2].file.text(), '열'.repeat(400), 'the picture comes out whole');
  assert.deepEqual(skipped, []);
});

test('a ZIP entry that unpacks to more than it says is refused, and a broken ZIP says what to do', async () => {
  const packed = Buffer.from(zipSync({ '1.png': [new Uint8Array(200000), { level: 9 }], '2.png': bytes('둘') }));
  const at = packed.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
  packed.writeUInt32LE(1000, at + 24);
  const { pictures, skipped } = await picturesInZip(file('a.zip', packed));
  assert.deepEqual(pictures.map((item) => item.name), ['2.png']);
  assert.deepEqual(skipped, ['1.png']);
  await assert.rejects(picturesInZip(file('b.zip', bytes('not a zip'))), /압축을 푼 뒤 그림을 골라 주세요/);
});

test('files become screens in name order, up to the room that is left, with names people can tell apart', async () => {
  const files = [file('나중.png', 'b', 'image/png'), file('3.png', 'c', 'image/png'), zipOf({ '1.png': bytes('x'), '마무리.png': bytes('y') }), file('메모.txt', 't', 'text/plain'), file('발표.key', 'k')];
  const all = await readPictures(files, 100);
  assert.deepEqual(all.pictures.map((item) => item.name), ['그림 3', '개막식 1', '마무리', '나중'], 'a bare page number takes the name of its ZIP');
  assert.deepEqual(all.skipped, ['메모.txt']);
  assert.deepEqual(all.problems, ['발표.key 파일은 PDF로 저장한 뒤 골라 주세요.']);
  const few = await readPictures(files, 2);
  assert.equal(few.pictures.length, 2);
  assert.equal(few.over, 2, 'and it says how many were left out');
});

test('PPT and PDF are read inside this browser: nothing is sent, and the page keeps its security rules', () => {
  const code = ['slide-files', 'slide-words', 'pptx-parts', 'metafile', 'zip-entries'].map((name) => read(`lib/${name}.ts`).replace(/\/\/.*$/gm, '')).join('\n');
  assert.doesNotMatch(code, /fetch\(|new Worker|XMLHttpRequest|unsafe-eval/, 'no request and no worker of our own');
  for (const reader of ['@aiden0z/pptx-renderer', 'pdfjs-dist', 'emf-converter']) {
    assert.ok(code.includes(`import("${reader}")`), 'the readers are only loaded when such a file is picked');
    assert.doesNotMatch(code, new RegExp(`^import (?!type )[^;]*from "${reader}`, 'm'));
  }
  assert.match(code, /slide\.hidden/, 'a slide hidden in PowerPoint is not made into a screen');
  assert.match(code, /RECOMMENDED_ZIP_LIMITS/, 'a deck is unpacked within limits');
  assert.match(read('proxy.ts'), /const connect = \["'self'"/, "connect-src stays 'self'");
  for (const name of ['KSCms-UHC-H.bcmap', 'UniKS-UTF16-H.bcmap', 'Adobe-Korea1-UCS2.bcmap', 'LICENSE']) assert.ok(fs.existsSync(path.join(web, 'public/pdf-cmaps', name)), `${name} is served, so Korean text without its own font still shows`);
});

test('the window shows every page first, makes each screen once, and says what an unreadable file needs', () => {
  const pictures = read('app/console/events/[id]/scenes/ScenePictures.tsx');
  assert.match(pictures, /if \(made\.current\.has\(item\.key\)\) continue;/, 'a stopped run goes on where it stopped');
  assert.match(pictures, /if \(!uploaded\.current\.has\(item\.key\)\)/, 'and does not send a picture twice');
  assert.match(pictures, /PDF로 저장한 파일을 골라 주세요/);
  assert.match(pictures, /동영상은 첫 장면만 그림으로 들어갑니다/, 'a movie does not play on the screen, and that is said before the screens are made');
  const deck = read('app/console/events/[id]/scenes/SceneDeck.tsx');
  assert.match(deck, /room=\{SCENES_MAX - scenes\.length\}/);
  assert.match(deck, /blocked=\{choosing \|\| files !== null\}/, 'a file dropped on the window does not land in the screen behind it');
});

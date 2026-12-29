'use strict';

// 2026-12-29 owner: 가지고 있는 PPT를 그대로 올린다. PowerPoint에는 보이는데 브라우저가 모르는 것(엑셀에서 붙인 표, 영상, 차트 글자 크기)을 그리기 전에 손본다.

const test = require('node:test');
const assert = require('node:assert/strict');
const { Zip, ZipDeflate, unzipSync, zipSync } = require('fflate');
const { loadWebModule } = require('./helpers/web-module.cjs');

const { zipEntries, zipWithout } = loadWebModule('lib/zip-entries.ts');
const { lightDeck, readyParts } = loadWebModule('lib/pptx-parts.ts');
const { framePart } = loadWebModule('lib/metafile.ts');

const bytes = (text) => new TextEncoder().encode(text);
const text = (data) => new TextDecoder().decode(data);
const unzipped = async (blob) => unzipSync(new Uint8Array(await blob.arrayBuffer()));

const DECK = {
  '[Content_Types].xml': bytes('<Types/>'), 'ppt/slides/slide1.xml': bytes('첫 쪽'.repeat(300)),
  'ppt/media/media1.MP4': new Uint8Array(300000).fill(7), 'ppt/media/image1.png': [bytes('그림'), { level: 0 }],
  'ppt/embeddings/Microsoft_Excel_Sheet1.xlsx': bytes('표'), 'ppt/media/media2.m4a': bytes('소리'), 'ppt/slides/slide2.xml': bytes('둘째 쪽'),
};
const KEPT = ['[Content_Types].xml', 'ppt/media/image1.png', 'ppt/slides/slide1.xml', 'ppt/slides/slide2.xml'];

test('a deck is read without its movies, sounds and workbooks, and everything else stays byte for byte', async () => {
  const light = await lightDeck(new Blob([zipSync(DECK)]));
  const files = await unzipped(light);
  assert.deepEqual(Object.keys(files).sort(), KEPT);
  assert.equal(text(files['ppt/slides/slide1.xml']), '첫 쪽'.repeat(300));
  assert.equal(text(files['ppt/media/image1.png']), '그림');
  assert.equal((await zipEntries(light)).entries.length, KEPT.length, 'and the list says so');
});

test('a deck written in one go (sizes after the data) is read the same way', async () => {
  const chunks = [];
  const zip = new Zip((error, data) => { if (error) throw error; chunks.push(data); });
  for (const [name, body] of Object.entries(DECK)) {
    const entry = new ZipDeflate(name);
    zip.add(entry);
    entry.push(Array.isArray(body) ? body[0] : body, true);
  }
  zip.end();
  const files = await unzipped(await lightDeck(new Blob(chunks)));
  assert.deepEqual(Object.keys(files).sort(), KEPT);
  assert.equal(text(files['ppt/slides/slide2.xml']), '둘째 쪽');
});

test('a file with nothing to leave out, or that is no ZIP, is passed on as it is', async () => {
  const plain = new Blob([zipSync({ 'ppt/slides/slide1.xml': bytes('쪽') })]);
  assert.equal(await lightDeck(plain), plain);
  const broken = new Blob([bytes('not a zip at all, but long enough to look for a list')]);
  assert.equal(await lightDeck(broken), broken);
  const packed = Buffer.from(zipSync({ 'a.mp4': bytes('x'), 'b.xml': bytes('y') }));
  packed.writeUInt32LE(0xffffffff, packed.lastIndexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02])) + 42);
  const huge = new Blob([packed]);
  assert.equal(await zipWithout(huge, (path) => path === 'a.mp4'), huge, 'an address written elsewhere (ZIP64) is not guessed at');
});

const rels = (...targets) => `<Relationships>${targets.map((target, index) => `<Relationship Id="rId${index + 1}" Target="${target}"/>`).join('')}</Relationships>`;
const partsOf = (slides, more = {}) => ({
  slides: new Map(Object.entries(slides).map(([name, xml]) => [`ppt/slides/${name}.xml`, xml])),
  slideRels: new Map(), slideLayoutRels: new Map(), slideMasterRels: new Map(), charts: new Map(), media: new Map(), ...more,
});

test('pictures a browser does not know become PNG, and only the pages that lost one are named', async () => {
  const parts = partsOf({ slide1: '<p:pic/>', slide2: '<p:pic/>', slide3: '<p:pic/>', slide4: '<p:sp/>' }, {
    media: new Map([['ppt/media/image1.emf', bytes('table')], ['ppt/media/image2.WMF', bytes('odd')], ['ppt/media/image3.png', bytes('png')], ['ppt/media/image4.tiff', bytes('scan')]]),
    slideRels: new Map([
      ['ppt/slides/_rels/slide1.xml.rels', rels('../media/image1.emf', '../media/image3.png')],
      ['ppt/slides/_rels/slide2.xml.rels', rels('../media/image2.WMF')],
      ['ppt/slides/_rels/slide3.xml.rels', rels('../media/image4.tiff')],
    ]),
  });
  const drawn = [];
  const factsOf = await readyParts(parts, async (picture) => { drawn.push(text(picture)); if (text(picture) === 'odd') throw new Error('cannot draw'); return text(picture) === 'table' ? bytes('PNG') : null; });
  assert.deepEqual(drawn, ['table', 'odd', 'scan']);
  assert.deepEqual([...parts.media.keys()].sort(), ['ppt/media/image1.emf.png', 'ppt/media/image2.WMF.png', 'ppt/media/image3.png', 'ppt/media/image4.tiff.png']);
  assert.equal(text(parts.media.get('ppt/media/image1.emf.png')), 'PNG');
  assert.equal(Buffer.from(parts.media.get('ppt/media/image2.WMF.png')).subarray(1, 4).toString(), 'PNG', 'what cannot be drawn is left empty, not shown as an English error');
  assert.equal(parts.slideRels.get('ppt/slides/_rels/slide1.xml.rels'), rels('../media/image1.emf.png', '../media/image3.png'));
  assert.deepEqual([1, 2, 3, 4].map((page) => factsOf(`ppt/slides/slide${page}.xml`).rough), [false, true, true, false]);
});

test('a picture missing from the background is said for every page', async () => {
  const parts = partsOf({ slide1: '<p:sp/>' }, { media: new Map([['ppt/media/logo.wmf', bytes('x')]]), slideMasterRels: new Map([['ppt/slideMasters/_rels/slideMaster1.xml.rels', rels('../media/logo.wmf')]]) });
  const factsOf = await readyParts(parts, async () => null);
  assert.equal(factsOf('ppt/slides/slide1.xml').rough, true);
  assert.deepEqual(factsOf('ppt/slides/slide9.xml'), { movie: false, rough: false });
});

test('a movie is drawn as its first picture and said so; a sound keeps its icon', async () => {
  const media = (tag) => `<p:pic><p:nvPr>${tag}</p:nvPr><p:blipFill><a:blip r:embed="rId3"/></p:blipFill></p:pic>`;
  const parts = partsOf({ slide1: media('<a:videoFile r:link="rId1"/>'), slide2: media('<a:audioFile r:link="rId1"><a:extLst/></a:audioFile>'), slide3: media('') });
  const factsOf = await readyParts(parts, async () => null);
  assert.deepEqual([1, 2, 3].map((page) => factsOf(`ppt/slides/slide${page}.xml`).movie), [true, false, false]);
  for (const page of [1, 2, 3]) assert.equal(parts.slides.get(`ppt/slides/slide${page}.xml`), media(''), 'the picture stays, the player is gone');
});

test('columns and bent letters are said to look different, ordinary text is not', async () => {
  const factsOf = await readyParts(partsOf({
    slide1: '<a:bodyPr numCol="2"/>', slide2: '<a:bodyPr numCol="1"/>', slide3: '<a:prstTxWarp prst="textWave1">', slide4: '<a:prstTxWarp prst="textArchUp">', slide5: '<a:prstTxWarp prst="textNoShape">',
  }), async () => null);
  assert.deepEqual([1, 2, 3, 4, 5].map((page) => factsOf(`ppt/slides/slide${page}.xml`).rough), [true, false, true, false, false]);
});

test('chart names in steps are kept, and chart letters come out at the size PowerPoint draws', async () => {
  const steps = '<c:cat><c:multiLvlStrRef><c:f>A</c:f><c:multiLvlStrCache><c:ptCount val="2"/><c:lvl><c:pt idx="0"><c:v>1일차</c:v></c:pt></c:lvl><c:lvl><c:pt idx="0"><c:v>10월</c:v></c:pt></c:lvl></c:multiLvlStrCache></c:multiLvlStrRef></c:cat>';
  const parts = partsOf({}, { charts: new Map([
    ['ppt/charts/chart1.xml', `<c:chartSpace><c:chart>${steps}<a:defRPr sz="1200"/></c:chart><c:txPr><a:defRPr sz="1800"/></c:txPr></c:chartSpace>`],
    ['ppt/charts/chart2.xml', '<c:chartSpace><c:chart><c:legend/></c:chart><c:externalData r:id="rId1"/></c:chartSpace>'],
    ['ppt/charts/chart3.xml', '<chartSpace/>'],
  ]) });
  await readyParts(parts, async () => null);
  const [named, bare, strange] = [...parts.charts.values()];
  assert.match(named, /<c:strCache><c:ptCount val="2"\/><c:pt idx="0"><c:v>1일차<\/c:v><\/c:pt><\/c:strCache>/);
  assert.deepEqual([...named.matchAll(/sz="(\d+)"/g)].map((match) => match[1]), ['1600', '2400'], '12pt and 18pt in px');
  assert.match(bare, /<\/c:chart><c:txPr>.*sz="1333".*<\/c:txPr><c:externalData/, 'a chart that names no size is 10pt');
  assert.equal(strange, '<chartSpace/>');
});

test('a Windows picture is cut to the place written in its file, as PowerPoint fits it', () => {
  const rect = (left, top, right, bottom) => ({ left, top, right, bottom });
  const dpi = { x: 600.0447619, y: 600.0215488 };
  const near = (part, wanted) => { for (const key of ['x', 'y', 'w', 'h']) assert.ok(Math.abs(part[key] - wanted[key]) < 0.002, `${key} ${part[key]}`); };
  // PowerPoint가 내보낸 진짜 EMF 두 개(기울인 화살표, 그라데이션 상자)의 머리.
  near(framePart({ format: 'emf+dual', bounds: rect(5705, 21, 7627, 1395), frame: rect(24574, 988, 31588, 5221), dpi }), { x: 0.0522, y: 0.1545, w: 0.8616, h: 0.7272 });
  near(framePart({ format: 'emf+dual', bounds: rect(283, 283, 2882, 1382), frame: rect(1365, 1365, 12036, 5687), dpi }), { x: 0.0152, y: 0.0359, w: 0.9696, h: 0.9282 });
  const whole = { x: 0, y: 0, w: 1, h: 1 };
  assert.deepEqual(framePart({ format: 'wmf', bounds: rect(0, 0, 2420, 980), frame: rect(0, 0, 10672, 4322), dpi: { x: 96, y: 96 } }), whole);
  assert.deepEqual(framePart({ format: 'emf', bounds: rect(0, 0, 99, 99), frame: rect(0, 0, 900000, 10), dpi }), whole, 'a frame that cannot be right is not used');
});

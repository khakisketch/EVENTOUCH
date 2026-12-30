'use strict';

// 2026-12-30 owner: 가지고 있는 PPT를 결과 보고서에 올려 고친다. 여기서는 떼어 낸 글을 슬라이드에 놓는 셈(lib/report-pages.ts)과 「파일로 저장」의 글꼴을 본다.
// 그려 놓은 쪽에서 글을 떼는 일(lib/slide-words.ts)은 진짜 브라우저가 있어야 해서 scripts/web-report-export-scope-audit.cjs가 PPT 하나를 끝까지 올려 본다.
// 글의 크기는 가짜 자로 잰다: 한 글자는 글자 크기만큼 넓고, 폭이 모자라면 낱말 단위로 줄을 바꾼다.

const test = require('node:test');
const assert = require('node:assert/strict');
const { EVENT, loadWebModule, readWeb } = require('./helpers/web-module.cjs');
const { CANVAS, CAPTION_MAX, LEADING } = require('../apps/web/lib/report-slides.cjs');
const { elementStyle } = require('../server/slide-element-rules');

const { ratioOf, slideOfPage } = loadWebModule('lib/report-pages.ts');
const { buildReportHtml, fontRules } = loadWebModule('lib/report-html-export.ts');
const { markNumbers } = loadWebModule('lib/slide-words.ts');

const DROP = 0.35;
const rowsOf = (line, most) => line.split(' ').reduce((rows, word) => {
  const longer = rows.length ? `${rows.at(-1)} ${word}` : '';
  return longer && longer.length <= most ? [...rows.slice(0, -1), longer] : [...rows, word];
}, []);
const ruler = {
  drop: DROP,
  measure: (text, style, width) => {
    const rows = text.split('\n').flatMap((line) => rowsOf(line, width === null ? Infinity : Math.floor(width / style.size)));
    return { width: Math.max(...rows.map((row) => row.length)) * style.size, height: rows.length * style.size * (style.leading ?? LEADING.default) };
  },
};

const PICTURE = { fileId: 'f1', name: '1.webp' };
const look = (size, rest = {}) => ({ size, weight: 400, italic: false, color: '#262626', fill: '', ...rest });
const words = (text, size, rest = {}) => ({ pieces: [{ text, look: look(size) }], align: 'left', valign: 'top', left: 60, room: 300, width: 200, first: 90, last: 90, lines: 1, ...rest });
/** PowerPoint의 와이드 쪽(960 x 540)은 슬라이드(1280 x 720)에 4/3배로 놓인다. */
const place = (items, { ratio = '16:9', ...page } = {}) => {
  const slide = slideOfPage({ name: '행사 개요', width: 960, height: 540, words: items, ...page }, ratio, PICTURE, ruler);
  const canvas = CANVAS[ratio];
  const boxes = slide.elements.slice(1).map((element) => ({
    text: element.text, style: element.style, x: element.x * canvas.width / 100, y: element.y * canvas.height / 100, w: element.w * canvas.width / 100, h: element.h * canvas.height / 100,
  }));
  return { slide, boxes };
};
const near = (actual, expected, what, room = 0.15) => assert.ok(Math.abs(actual - expected) <= room, `${what}: ${actual} (${expected})`);
/** 첫 줄에서 글자가 서 있는 높이. */
const baseOf = (box) => box.y + (box.style.size * (box.style.leading ?? LEADING.default)) / 2 + DROP * box.style.size;

test('a page of a PPT becomes one slide: its picture at the back, and its words on top where they stood', () => {
  const { slide, boxes: [title] } = place([words('행사 개요', 30, { pieces: [{ text: '행사 개요', look: look(30, { weight: 700, color: '#1B2B4B', italic: true }) }] })]);
  const { id, z, ...picture } = slide.elements[0];
  assert.deepEqual([slide.kind, slide.background, slide.elements.length, z], ['blank', '#FFFFFF', 2, 0]);
  assert.deepEqual(picture, { kind: 'image', x: 0, y: 0, w: 100, h: 100, fit: 'cover', imageRef: PICTURE, label: '행사 개요' });
  assert.deepEqual(title.style, { size: 40, weight: 700, color: '#1B2B4B', italic: true });
  near(title.x, 80, 'left edge');
  near(title.w, 5 * 40 + 2, 'as wide as its own words, so that it grows when they are changed');
  near(baseOf(title), 120, 'the letters stand on the line they stood on');
  near(title.h, 40 * LEADING.default, 'one line');
});

test('words centred or set to the right stay so inside the room they had', () => {
  const [middle, end] = place([words('431명', 30, { align: 'center', valign: 'middle' }), words('431명', 30, { align: 'right' })]).boxes;
  near(middle.x + middle.w / 2, 80 + 400 / 2, 'centre');
  near(end.x + end.w, 80 + 400, 'right edge');
  assert.deepEqual([middle.style.align, middle.style.valign, end.style.align], ['center', 'middle', 'right']);
});

test('a big number and its small unit are two boxes that stand on one line, side by side', () => {
  const [number, unit] = place([words('', 0, { pieces: [{ text: '431', look: look(36, { weight: 800 }) }, { text: ' 명', look: look(15) }] })]).boxes;
  assert.deepEqual([number.text, number.style.size, unit.text, unit.style.size], ['431', 48, '명', 20]);
  near(unit.x, number.x + 3 * 48 + 20, 'the blank between them is kept');
  near(baseOf(unit), baseOf(number), 'one line');
});

test('a paragraph keeps the width it turned at and the space between its lines', () => {
  const [box] = place([words('가나다라 마바사아 자차카타', 15, { room: 60, width: 60, first: 100, last: 148, lines: 3 })]).boxes;
  near(box.w, 80, 'width');
  assert.equal(box.style.leading, 1.6, '24px between the lines of 15px letters');
  near(box.h, 3 * 32, 'three lines');
  near(baseOf(box), 100 * 4 / 3, 'first line');
});

test('letters wider than in the PPT are made smaller, and if that is not enough the lines move closer: nothing below is run over', () => {
  const narrow = { room: 60, width: 60, first: 100, last: 124, lines: 2 };
  const [smaller] = place([words('가나다라 마바 사아', 15, narrow)]).boxes;
  assert.equal(smaller.style.size, 16, 'the first size that fits two lines again');
  near(smaller.h, 2 * 32, 'as tall as it was');
  const [closer] = place([words('가나다라 마바사 아자차', 15, narrow)]).boxes;
  assert.equal(closer.style.size, 16, 'never below four fifths');
  near(closer.h, 2 * 32, 'three lines in the height of two', 0.4);
  const [line] = place([words('아주 긴 제목입니다', 30, { room: 240, width: 240 })]).boxes;
  assert.ok(line.style.size < 40 && line.w <= 320 + 3, 'a title of one line stays on one line');
});

test('a page of another shape is not cut: it stands in the middle, and its words with it', () => {
  const old = place([words('행사 개요', 30)], { width: 720, height: 540 });
  assert.equal(old.slide.elements[0].fit, 'contain');
  near(old.boxes[0].x, 160 + 80, 'moved by the empty band on the left');
  const wide = place([words('행사 개요', 30)], { ratio: '4:3' });
  near(baseOf(wide.boxes[0]), 120 + 120, 'and here by the one above');
  assert.equal(place([], { width: 1000, height: 566 }).slide.elements[0].fit, 'cover', 'a photo that is off by a hair leaves no white line');
  assert.equal(place([], { width: 3000, height: 4000 }).slide.elements[0].fit, 'contain');
});

test('what is laid out is what the server takes', () => {
  const fail = (status, message, field) => Object.assign(new Error(message), { status, field });
  const { slide } = place([
    words('줄 끝까지\n이어지는 글', 15, { left: 900, room: 60, first: 20, last: 44, lines: 2 }), words('아래로 나간 글', 60, { first: 539, last: 539 }), words('{{page}}', 12, { align: 'right' }), words('아주 큰 글', 400),
    words('형광펜', 12, { pieces: [{ text: '형광펜', look: look(12, { fill: '#FFFF00' }) }] }), words('아주 작은 글', 2), words('빽빽한\n글', 20, { first: 20, last: 22, lines: 2 }),
  ]);
  const ids = new Set(slide.elements.map((element) => element.id));
  assert.equal(ids.size, slide.elements.length);
  for (const { text, style, x, y, w, h } of slide.elements.slice(1)) {
    assert.deepEqual(elementStyle({ fail }, style, 'style'), style, text);
    assert.ok(x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= 100.01 && y + h <= 100.01, `「${text}」 is on the slide`);
  }
  near(slide.elements[3].w * 12.8, 2 * 16 + 2, 'room for a page number of two digits, not for the mark that stands for it');
  // 서버는 이름을 length로 센다. 그림 글자를 반으로 자르지 않는다.
  const { label } = place([], { name: `가${'😀'.repeat(59)}` }).slide.elements[0];
  assert.ok(label.length <= CAPTION_MAX && label.length > CAPTION_MAX - 3 && label.isWellFormed(), label);
});

test('a report that is replaced takes the shape most of the pages have', () => {
  const wide = { width: 960, height: 540 };
  const old = { width: 720, height: 540 };
  assert.equal(ratioOf([old, wide, wide], '4:3'), '16:9', 'not the shape of whichever page came first');
  assert.equal(ratioOf([wide, old, old, {}], '16:9'), '4:3');
  assert.equal(ratioOf([old, wide], '4:3'), '4:3', 'half and half: as it is now');
  assert.equal(ratioOf([{}], '4:3'), '4:3');
});

test('the saved file is drawn with the letters and the spacing of the screen, or the last word of a box is cut off', async (t) => {
  const spacing = (css) => Number(/letter-spacing:\s*(-?[\d.]+)px/.exec(css)[1]);
  const html = buildReportHtml({ title: '보고서', ratio: '16:9', slides: [], images: {}, fonts: '@font-face{font-family:"시험"}' });
  assert.ok(html.includes('@font-face{font-family:"시험"}'));
  const onScreen = spacing(readWeb(`${EVENT}/reports/report-slide.module.css`));
  assert.equal(spacing(html), onScreen);
  near(onScreen, 16 * Number(/^body \{[^}]*letter-spacing: (-?[\d.]+)em;/m.exec(readWeb('app/globals.css'))[1]), 'what the console gives a slide', 0.0001);

  class Face {
    constructor(range, file) { Object.assign(this, { cssText: `@font-face { src: url("${file}") format("woff2"); unicode-range: ${range}; }`, style: { getPropertyValue: (name) => (name === 'src' ? `url("${file}") format("woff2")` : range) } }); }
  }
  const sheet = { href: 'https://example.test/_next/fonts/a.css', cssRules: [new Face('U+AC00-AC10, U+B098', '../media/ga.woff2'), new Face('U+41-5A', '../media/latin.woff2'), new Face('U+D000-D100', '../media/other.woff2'), { cssText: 'body {}' }] };
  const asked = [];
  const stand = {
    CSSFontFaceRule: Face, window: { location: { origin: 'https://example.test' } },
    // 다른 곳에서 온 스타일시트는 규칙을 읽을 수 없다.
    document: { styleSheets: [{ href: 'https://other.test/x.css', get cssRules() { throw new Error('다른 출처'); } }, { href: null, cssRules: [] }, sheet] },
    fetch: async (url) => { asked.push(String(url)); return new Response('글꼴', { status: asked.length > 2 ? 404 : 200 }); },
    FileReader: class { async readAsDataURL(blob) { this.result = `data:;base64,${Buffer.from(await blob.arrayBuffer()).toString('base64')}`; this.onload(); } },
  };
  const before = Object.keys(stand).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]);
  t.after(() => { for (const [name, was] of before) { if (was) Object.defineProperty(globalThis, name, was); else delete globalThis[name]; } });
  for (const [name, value] of Object.entries(stand)) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });

  const rules = await fontRules('가 나 A');
  assert.deepEqual(asked, ['https://example.test/_next/media/ga.woff2', 'https://example.test/_next/media/latin.woff2'], 'only the pieces of the font these letters need');
  assert.equal(rules.match(/@font-face/g).length, 2);
  assert.ok(rules.includes(`url("data:;base64,${Buffer.from('글꼴').toString('base64')}")`) && !rules.includes('.woff2"'), 'inside the file, not by address');
  await assert.rejects(fontRules('가'), 'a font that did not come is said, not saved as a broken file');
});

test('쪽 번호 칸은 어디에 놓였든 번호로 알아보고, 날짜 칸이나 빈 칸은 건드리지 않는다', () => {
  const number = '<a:t>\u20600\u2060</a:t>';
  const date = '<a:fld id="{2}" type="datetime1"><a:t>2026-12-30</a:t></a:fld>';
  assert.equal(markNumbers(`${date}<a:fld id="{1}" type="slidenum"><a:rPr lang="ko-KR"/><a:t>9</a:t></a:fld>`), `${date}<a:fld id="{1}"><a:rPr lang="ko-KR"/>${number}</a:fld>`);
  assert.equal(markNumbers('<a:fld type="slidenum" id="{1}"><a:t/></a:fld>'), `<a:fld id="{1}">${number}</a:fld>`);
  const bare = `<a:fld id="{1}" type="slidenum"/><a:r><a:t>글</a:t></a:r>${date}`;
  assert.equal(markNumbers(bare), bare);
});

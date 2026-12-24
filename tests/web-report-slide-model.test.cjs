'use strict';

// 2026-12-21 owner: 보고서 전체 자유 편집 — the pure model of the slide editor:
// element operations (clamped to the slide), undo/redo history, z order, slide
// operations and the default layout every template generates.

const test = require('node:test');
const assert = require('node:assert/strict');
const catalogue = require('../apps/web/lib/report-slides.cjs');
const layout = require('../apps/web/lib/report-slide-layout.cjs');
const model = require('../apps/web/lib/report-slide-model.cjs');

const SNAPSHOT = {
  event: { name: '모델 행사', date: '2026-12-18', start: '10:00', end: '17:00', venue: '코엑스' },
  metrics: { total: 120, checked: 90 },
  registration: { preRegistered: 100, onsite: 20 },
  satisfaction: { veryGood: 5, good: 3, neutral: 1, bad: 1, veryBad: 0, respondents: 10 },
  booths: [{ name: '체험', used: 3, capacity: 10 }],
  programList: ['개회식', '기조연설'],
  evidence: {
    STAGE: [{ fileId: 'f-stage-1', name: 'a.png', width: 800, height: 600 }],
  },
};

const deck = (ratio = '16:9') => layout.buildDefaultSlides(SNAPSHOT, { createdAt: '2026-12-21T00:00:00.000Z', ratio });

function textSlide() {
  return {
    id: 's1', kind: 'blank', background: '#FFFFFF',
    elements: [
      { id: 'el-1', kind: 'text', x: 10, y: 10, w: 30, h: 20, z: 0, text: '가나다' },
      { id: 'el-2', kind: 'shape', shape: 'rect', x: 50, y: 50, w: 20, h: 20, z: 1 },
      { id: 'el-3', kind: 'image', x: 0, y: 0, w: 10, h: 10, z: 2, imageRef: null, fit: 'cover' },
    ],
  };
}

test('move clamps the box to the slide in every direction', () => {
  const slide = textSlide();
  const left = model.moveElement(slide, 'el-1', -50, 0).elements[0];
  assert.equal(left.x, 0);
  const right = model.moveElement(slide, 'el-1', 500, 0).elements[0];
  assert.equal(right.x, 70, 'x stops at 100 - w');
  const up = model.moveElement(slide, 'el-1', 0, -50).elements[0];
  assert.equal(up.y, 0);
  const down = model.moveElement(slide, 'el-1', 0, 500).elements[0];
  assert.equal(down.y, 80);
  assert.equal(model.moveElement(slide, 'el-1', 1, 1).elements[0].x, 11);
  assert.equal(slide.elements[0].x, 10, 'the input slide is never mutated');
  assert.equal(model.moveElement(slide, 'missing', 1, 1), slide, 'an unknown id changes nothing');
});

test('resize moves only the dragged corner and clamps to the slide and the minimum size', () => {
  const rect = { x: 10, y: 10, w: 30, h: 20 };
  assert.deepEqual(model.resizeRect(rect, 'se', 10, 5), { x: 10, y: 10, w: 40, h: 25 });
  assert.deepEqual(model.resizeRect(rect, 'nw', 5, 5), { x: 15, y: 15, w: 25, h: 15 });
  assert.deepEqual(model.resizeRect(rect, 'ne', 10, -5), { x: 10, y: 5, w: 40, h: 25 });
  assert.deepEqual(model.resizeRect(rect, 'sw', -5, 10), { x: 5, y: 10, w: 35, h: 30 });
  assert.deepEqual(model.resizeRect(rect, 'se', 1000, 1000), { x: 10, y: 10, w: 90, h: 90 }, 'cannot leave the slide');
  assert.deepEqual(model.resizeRect(rect, 'nw', -1000, -1000), { x: 0, y: 0, w: 40, h: 30 });
  const tiny = model.resizeRect(rect, 'se', -1000, -1000);
  assert.deepEqual([tiny.w, tiny.h], [model.MIN_SIZE, model.MIN_SIZE], 'never collapses below the minimum');
  const flip = model.resizeRect(rect, 'nw', 1000, 1000);
  assert.ok(flip.w >= model.MIN_SIZE && flip.h >= model.MIN_SIZE && flip.x + flip.w <= 40.0001, 'dragging past the opposite corner stops at the minimum');
});

test('numeric edits are clamped like a drag, and style patches merge', () => {
  const slide = textSlide();
  const wide = model.updateElement(slide, 'el-1', { w: 500, x: 90 }).elements[0];
  assert.equal(wide.w, 100);
  assert.equal(wide.x, 0);
  const negative = model.updateElement(slide, 'el-1', { y: -4 }).elements[0];
  assert.equal(negative.y, 0);
  const nan = model.updateElement(slide, 'el-1', { h: Number.NaN }).elements[0];
  assert.equal(nan.h, model.MIN_SIZE);
  const styled = model.updateElement(model.updateElement(slide, 'el-1', { style: { size: 30 } }), 'el-1', { style: { color: '#E76D26' } }).elements[0];
  assert.deepEqual(styled.style, { size: 30, color: '#E76D26' });
  assert.equal(model.updateElement(slide, 'el-1', { x: 12.3456 }).elements[0].x, 12.35, 'geometry is rounded to 2 decimals');
});

test('add, duplicate and remove keep ids unique and z contiguous; a full slide refuses more', () => {
  let slide = textSlide();
  const added = model.addElement(slide, 'text');
  assert.equal(added.id, 'el-4');
  assert.equal(added.slide.elements.at(-1).z, 3, 'a new element sits on top');
  assert.equal(added.slide.elements.at(-1).text, '글을 입력하세요');
  const copy = model.duplicateElement(added.slide, 'el-1');
  assert.equal(copy.id, 'el-5');
  assert.deepEqual([copy.slide.elements.at(-1).x, copy.slide.elements.at(-1).y], [12, 12], 'the copy is offset so it is visible');
  const removed = model.removeElement(copy.slide, 'el-2');
  assert.deepEqual(removed.elements.map((element) => element.z), [0, 1, 2, 3]);
  assert.equal(new Set(removed.elements.map((element) => element.id)).size, 4);
  assert.equal(model.addElement(slide, 'video').id, '', 'unknown kinds are refused');
  slide = { ...slide, elements: Array.from({ length: catalogue.MAX_ELEMENTS }, (_, i) => ({ id: `el-${i + 1}`, kind: 'shape', x: 0, y: 0, w: 1, h: 1, z: i })) };
  assert.equal(model.addElement(slide, 'text').id, '');
  assert.equal(model.duplicateElement(slide, 'el-1').id, '');
});

test('z order: forward, backward, front, back', () => {
  const slide = textSlide();
  const idsOf = (value) => model.ordered(value).map((element) => element.id);
  assert.deepEqual(idsOf(model.reorderElement(slide, 'el-1', 'front')), ['el-2', 'el-3', 'el-1']);
  assert.deepEqual(idsOf(model.reorderElement(slide, 'el-3', 'back')), ['el-3', 'el-1', 'el-2']);
  assert.deepEqual(idsOf(model.reorderElement(slide, 'el-1', 'forward')), ['el-2', 'el-1', 'el-3']);
  assert.deepEqual(idsOf(model.reorderElement(slide, 'el-3', 'backward')), ['el-1', 'el-3', 'el-2']);
  assert.equal(model.reorderElement(slide, 'el-3', 'front'), slide, 'already on top');
  assert.equal(model.reorderElement(slide, 'el-1', 'back'), slide, 'already at the bottom');
  const front = model.reorderElement(slide, 'el-1', 'front');
  assert.deepEqual(front.elements.map((element) => element.z).sort(), [0, 1, 2], 'z stays 0..n-1');
});

test('undo and redo walk at least 30 steps, and a typing burst is one step', () => {
  let history = model.createHistory();
  let value = [0];
  for (let step = 1; step <= 35; step += 1) {
    history = model.commit(history, value, '', 1000 + step * 10);
    value = [step];
  }
  assert.ok(model.HISTORY_LIMIT >= 30);
  for (let step = 35; step >= 1; step -= 1) {
    const result = model.undo(history, value);
    assert.deepEqual(result.value, [step - 1]);
    history = result.history;
    value = result.value;
  }
  assert.equal(model.undo(history, value), null, 'nothing left to undo');
  for (let step = 1; step <= 35; step += 1) {
    const result = model.redo(history, value);
    assert.deepEqual(result.value, [step]);
    history = result.history;
    value = result.value;
  }
  assert.equal(model.redo(history, value), null);

  // Typing: same key within a second is one step; a pause or another key starts a new one.
  history = model.createHistory();
  value = ['a'];
  history = model.commit(history, value, 'text-1', 5000); value = ['ab'];
  history = model.commit(history, value, 'text-1', 5200); value = ['abc'];
  history = model.commit(history, value, 'text-1', 5400); value = ['abcd'];
  assert.equal(history.past.length, 1);
  assert.deepEqual(model.undo(history, value).value, ['a'], 'one undo restores the text before the burst');
  history = model.commit(history, value, 'text-1', 9000); value = ['abcde'];
  assert.equal(history.past.length, 2, 'a pause starts a new step');
  history = model.commit(history, value, 'drag-1', 9100);
  assert.equal(history.past.length, 3, 'another key starts a new step');
  // A new edit clears redo.
  const back = model.undo(history, ['x']);
  assert.equal(back.history.future.length, 1);
  assert.equal(model.commit(back.history, back.value, '', 20000).future.length, 0);
  // The history is bounded.
  history = model.createHistory();
  for (let step = 0; step < model.HISTORY_LIMIT + 50; step += 1) history = model.commit(history, [step], '', step * 5000);
  assert.equal(history.past.length, model.HISTORY_LIMIT);
});

test('slide operations: add blank, duplicate, move, delete (never the last), reset', () => {
  const slides = deck();
  const added = model.addBlankSlide(slides, 3);
  assert.equal(added.index, 4);
  assert.equal(added.slides.length, 17);
  assert.deepEqual(added.slides[4], { id: added.slides[4].id, kind: 'blank', background: '#FFFFFF', elements: [] });
  assert.equal(model.addBlankSlide(Array.from({ length: catalogue.MAX_SLIDES }, (_, i) => ({ id: `s${i}`, kind: 'blank', elements: [] })), 0).index, -1);

  const copied = model.duplicateSlide(slides, 2);
  assert.equal(copied.index, 3);
  assert.notEqual(copied.slides[3].id, slides[2].id);
  assert.deepEqual(copied.slides[3].elements, slides[2].elements);
  copied.slides[3].elements[0].x = 99;
  assert.notEqual(slides[2].elements[0].x, 99, 'a copy does not share elements');

  const moved = model.moveSlide(slides, 0, 1);
  assert.deepEqual([moved.slides[0].kind, moved.slides[1].kind, moved.index], [slides[1].kind, slides[0].kind, 1]);
  assert.equal(model.moveSlide(slides, 0, -1).slides, slides);

  const removed = model.removeSlide(slides, 15);
  assert.equal(removed.slides.length, 15);
  assert.equal(removed.index, 14);
  const single = [slides[0]];
  assert.equal(model.removeSlide(single, 0).slides, single);

  const edited = slides.map((slide, i) => (i === 4 ? model.moveElement(slide, slide.elements[5].id, 7, 7) : slide));
  edited[4] = model.updateElement(edited[4], edited[4].elements[5].id, { text: '고친 글' });
  const reset = model.resetSlideLayout(edited, 4, SNAPSHOT, { ratio: '16:9', createdAt: '2026-12-21T00:00:00.000Z' });
  assert.deepEqual(reset[4], slides[4], 'reset returns the template arrangement');
  assert.equal(reset[4].id, edited[4].id);
  assert.equal(model.resetSlideLayout([{ id: 'b', kind: 'blank', elements: [{ id: 'el-1', kind: 'shape', x: 1, y: 1, w: 5, h: 5, z: 0 }] }], 0, SNAPSHOT)[0].elements.length, 0);
});

test('every template generates a valid, in-bounds default layout in both ratios', () => {
  for (const ratio of catalogue.RATIOS) {
    const slides = deck(ratio);
    assert.deepEqual(slides.map((slide) => slide.kind), [...catalogue.DEFAULT_ORDER]);
    for (const slide of slides) {
      assert.ok(slide.elements.length > 0 && slide.elements.length <= catalogue.MAX_ELEMENTS, `${ratio} ${slide.kind} count ${slide.elements.length}`);
      assert.equal(new Set(slide.elements.map((element) => element.id)).size, slide.elements.length, `${slide.kind} ids unique`);
      assert.deepEqual(slide.elements.map((element) => element.z), slide.elements.map((_, i) => i), `${slide.kind} z is the draw order`);
      for (const element of slide.elements) {
        const at = `${ratio} ${slide.kind} ${element.id}`;
        assert.ok(element.x >= 0 && element.y >= 0, `${at} origin`);
        assert.ok(element.x + element.w <= 100.011 && element.y + element.h <= 100.011, `${at} stays on the slide (${element.x}+${element.w}, ${element.y}+${element.h})`);
        assert.ok(element.w >= catalogue.MIN_BOX_PCT && element.h >= catalogue.MIN_BOX_PCT, `${at} size`);
        if (element.kind === 'text') assert.ok(element.text.length <= catalogue.ELEMENT_TEXT_MAX);
        if (element.kind === 'image') assert.ok(element.asset ? element.asset in catalogue.ASSET_URLS : element.imageRef === null || typeof element.imageRef.fileId === 'string');
      }
    }
  }
  const slides = deck();
  const total = slides.reduce((sum, slide) => sum + slide.elements.length, 0);
  assert.ok(total <= catalogue.MAX_DECK_ELEMENTS);
  const byKind = Object.fromEntries(slides.map((slide) => [slide.kind, slide]));
  assert.equal(byKind.cover.background, '#E76D26');
  assert.equal(byKind.back.background, '#E76D26');
  assert.equal(byKind.overview.background, '#FFFFFF');
  const texts = (slide) => slide.elements.filter((element) => element.kind === 'text').map((element) => element.text);
  assert.ok(texts(byKind.cover).includes('모델 행사'));
  assert.ok(texts(byKind.back).includes('Thanks for Leading'));
  assert.ok(texts(byKind.stage).includes('운영내용') && texts(byKind.stage).includes('주요사항'));
  assert.ok(byKind.stage.elements.some((element) => element.kind === 'image' && element.imageRef && element.imageRef.fileId === 'f-stage-1'));
  assert.ok(texts(byKind.data).includes('120명\n전체 참가자'), 'frozen figures are filled in as text');
  assert.ok(texts(byKind.data).includes('●●●○○') || texts(byKind.data).some((text) => /^●+○*$/.test(text)));
  assert.ok(texts(byKind.review).includes('부분별 평가'));
  assert.ok(byKind.stage.elements.some((element) => element.text === '{{page}}'), 'the page number is a token the renderer fills');
  // The 4:3 canvas gives the same slide more height, so images grow and the layout stays.
  assert.ok(deck('4:3').find((slide) => slide.kind === 'stage').elements.every((element) => element.y + element.h <= 100.011));
});

test('conversion of a fixed-slot slide is idempotent and leaves element slides untouched', () => {
  const template = catalogue.buildTemplateSlides(SNAPSHOT, { createdAt: '2026-12-21T00:00:00.000Z' });
  const converted = layout.ensureElements(template, SNAPSHOT, { ratio: '16:9' });
  assert.deepEqual(converted, deck());
  assert.equal(layout.ensureElements(converted, SNAPSHOT, { ratio: '16:9' }).every((slide, i) => slide === converted[i]), true);
  assert.deepEqual(layout.ensureElements(undefined, SNAPSHOT), []);
  // Saved values come along: an edited ops text and a caption show up as elements.
  const edited = template.map((slide) => (slide.kind === 'program' ? { ...slide, texts: { ...slide.texts, ops: '고친 운영내용' }, images: [{ fileId: 'p1', name: 'p.png' }, null, null, null], captions: ['개회식', '', '', ''] } : slide));
  const program = layout.ensureElements(edited, SNAPSHOT, { ratio: '16:9' }).find((slide) => slide.kind === 'program');
  assert.ok(program.elements.some((element) => element.text === '고친 운영내용'));
  assert.ok(program.elements.some((element) => element.text === '개회식'));
  assert.ok(program.elements.some((element) => element.imageRef && element.imageRef.fileId === 'p1'));
});

test('element labels name the kind and the start of the text', () => {
  assert.equal(model.elementLabel({ kind: 'text', text: '가나다' }), '글상자: 가나다');
  assert.equal(model.elementLabel({ kind: 'text', text: '' }), '글상자: 비어 있음');
  assert.equal(model.elementLabel({ kind: 'text', text: '가'.repeat(40) }), `글상자: ${'가'.repeat(20)}…`);
  assert.equal(model.elementLabel({ kind: 'image', imageRef: null }), '사진: 비어 있음');
  assert.equal(model.elementLabel({ kind: 'image', asset: 'mai-orange' }), '사진: MAI 로고');
  assert.equal(model.elementLabel({ kind: 'shape', shape: 'ellipse' }), '도형: 원');
});

// 2026-12-21 owner: 시안 08 슬라이드 추가 틀 6종 — 사진과 글·사진 한 장·사진 두 장·마무리 (+ 빈 슬라이드·표지).
test('the add-slide dialog offers six templates and the four photo/closing ones lay out inside the slide', () => {
  assert.deepEqual([...catalogue.ADD_KINDS], ['blank', 'photoText', 'photoOne', 'photoTwo', 'cover', 'closing']);
  for (const kind of catalogue.ADD_KINDS) assert.ok(catalogue.KINDS[kind], kind);
  const frames = { photoText: 1, photoOne: 1, photoTwo: 2, closing: 0 };
  for (const ratio of ['16:9', '4:3']) {
    for (const [kind, photos] of Object.entries(frames)) {
      const slide = layout.buildDefaultSlide(kind, SNAPSHOT, { id: `n-${kind}`, ratio });
      assert.equal(slide.kind, kind);
      assert.equal(slide.elements.filter((element) => element.kind === 'image').length, photos, `${kind} ${ratio}`);
      assert.ok(slide.elements.every((element) => element.x >= 0 && element.y >= 0 && element.x + element.w <= 100.01 && element.y + element.h <= 100.01), `${kind} ${ratio} stays inside`);
      assert.ok(slide.elements.length <= catalogue.MAX_ELEMENTS);
    }
  }
  assert.equal(layout.buildDefaultSlide('closing', SNAPSHOT, { id: 'c', ratio: '16:9' }).background, '#E76D26');
});

test('adding a template slide inserts it after the current one and ids stay unique', () => {
  const start = deck();
  const result = model.addTemplateSlide(start, 2, 'photoTwo', SNAPSHOT, { ratio: '16:9' });
  assert.equal(result.index, 3);
  assert.equal(result.slides[3].kind, 'photoTwo');
  assert.equal(new Set(result.slides.map((slide) => slide.id)).size, result.slides.length);
});

test('읽을 수 없는 부스 자료는 부스가 없는 행사와 다르게 적는다', () => {
  const layout = require('../apps/web/lib/report-slide-layout.cjs');
  const deck = (snapshot) => JSON.stringify(layout.buildDefaultSlides(snapshot, { eventName: '행사' }));
  assert.match(deck({ booths: [] }), /기록된 부스가 없습니다/);
  for (const snapshot of [{}, { booths: '손상' }, { booths: [null] }]) {
    assert.match(deck(snapshot), /저장된 부스 정보를 확인할 수 없습니다/);
    assert.doesNotMatch(deck(snapshot), /기록된 부스가 없습니다/);
  }
});

test('fillSitePhotos puts later site photos into empty photo cells only, never twice and never over one', () => {
  const ref = (fileId) => ({ fileId, name: `${fileId}.png`, width: 800, height: 600 });
  const image = (id, imageRef, extra = {}) => ({ id, kind: 'image', x: 0, y: 0, w: 10, h: 10, z: 0, imageRef, fit: 'cover', ...extra });
  const slides = [
    { id: 's1', kind: 'other', elements: [image('a', ref('used'))] },
    { id: 's2', kind: 'stage', elements: [image('b', ref('kept')), image('c', null, { asset: 'logo' }), image('d', null), image('e', null), { id: 't', kind: 'text', text: '' }] },
    { id: 's3', kind: 'unmapped', elements: [image('f', null)] },
  ];
  const kinds = { stage: { images: { evidence: 'STAGE' } }, other: {} };
  const before = JSON.stringify(slides);
  const result = model.fillSitePhotos(slides, { STAGE: [ref('used'), ref('kept'), ref('new-1')] }, kinds);
  assert.equal(result.added, 1);
  assert.deepEqual(result.slides[1].elements.map((el) => el.imageRef?.fileId ?? null), ['kept', null, 'new-1', null, null]);
  assert.equal(result.slides[0], slides[0]);
  assert.equal(result.slides[2], slides[2], 'a kind with no evidence section is left alone');
  assert.equal(JSON.stringify(slides), before, 'the input is never mutated');

  const two = model.fillSitePhotos(slides, { STAGE: [ref('n1'), ref('n2'), ref('n3')] }, kinds);
  assert.equal(two.added, 2, 'only as many as there are empty cells');

  const none = model.fillSitePhotos(slides, { STAGE: [ref('used'), ref('kept')] }, kinds);
  assert.equal(none.added, 0);
  none.slides.forEach((slide, i) => assert.equal(slide, slides[i]));
});

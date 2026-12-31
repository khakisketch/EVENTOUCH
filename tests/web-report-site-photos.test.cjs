'use strict';

// 2026-12-28 owner: 현장 사진이 슬라이드에 기본으로 올라간다 — 「메인 무대」에 올린 사진은 메인 무대 슬라이드에.

const test = require('node:test');
const assert = require('node:assert/strict');
const photos = require('../apps/web/lib/report-site-photos.cjs');
const layout = require('../apps/web/lib/report-slide-layout.cjs');
const { KINDS, RATIOS } = require('../apps/web/lib/report-slides.cjs');

const ref = (fileId) => ({ fileId, name: `${fileId}.png`, width: 800, height: 600 });
const refs = (prefix, count) => Array.from({ length: count }, (_, i) => ref(`${prefix}${i + 1}`));
const SNAPSHOT = { event: { name: '행사', date: '2026-12-18' }, evidence: {} };
const deckOf = (snapshot = SNAPSHOT, ratio = '16:9') => layout.buildDefaultSlides(snapshot, { eventName: '행사', ratio });
const onSlide = (slide) => slide.elements.filter((el) => el.kind === 'image' && !el.asset && el.imageRef).map((el) => el.imageRef.fileId);
const frames = (slide) => slide.elements.filter((el) => el.kind === 'image' && !el.asset).length;
const slideOf = (slides, kind) => slides.find((slide) => slide.kind === kind);

test('every section puts its photos on its own slide, also after the report was made with one photo', () => {
  for (const ratio of RATIOS) {
    for (const [kind, def] of Object.entries(KINDS).filter(([, item]) => item.images.evidence)) {
      const section = def.images.evidence;
      const first = { ...SNAPSHOT, evidence: { [section]: [ref('a1')] } };
      const made = deckOf(first, ratio);
      assert.deepEqual(onSlide(slideOf(made, kind)), ['a1']);
      const { slides, left } = photos.placeSitePhotos(made, { [section]: [ref('a3'), ref('a2'), ref('a1')] }, photos.placedSitePhotos({ snapshot: first }), { snapshot: first, ratio });
      assert.equal(left, 0);
      assert.deepEqual(onSlide(slideOf(slides, kind)), ['a1', 'a3', 'a2'], `${kind} ${ratio}`);
      assert.equal(frames(slideOf(slides, kind)), 3, 'the grid is redrawn around the photos, without empty frames');
      for (const slide of slides) if (slide.kind !== kind) assert.deepEqual(onSlide(slide), []);
      // Same arrangement as a report made with all three photos.
      const fresh = slideOf(deckOf({ ...SNAPSHOT, evidence: { [section]: refs('a', 3) } }, ratio), kind);
      const rects = (slide) => slide.elements.filter((el) => el.kind === 'image' && !el.asset).map(({ x, y, w, h }) => [x, y, w, h]);
      assert.deepEqual(rects(slideOf(slides, kind)), rects(fresh));
    }
  }
});

test('more photos than one slide holds go on to a photo slide of the same section', () => {
  const { slides, left } = photos.placeSitePhotos(deckOf(), { STAGE: refs('s', 16) }, {}, { snapshot: SNAPSHOT });
  const stage = slides.filter((slide) => slide.kind === 'stage');
  assert.deepEqual(stage.map((slide) => onSlide(slide).length), [7, 7, 2]);
  assert.deepEqual(stage.flatMap(onSlide), refs('s', 16).map((item) => item.fileId));
  assert.equal(slides.indexOf(stage[1]), slides.indexOf(stage[0]) + 1);
  assert.equal(new Set(slides.map((slide) => slide.id)).size, slides.length);
  assert.equal(left, 0);
  for (const slide of stage) {
    assert.equal(new Set(slide.elements.map((el) => el.id)).size, slide.elements.length);
    for (const el of slide.elements) assert.ok(el.x + el.w <= 100.5 && el.y + el.h <= 100.5 && el.x >= 0 && el.y >= 0);
  }
  // Placing again changes nothing, and a later photo joins the last slide.
  const again = photos.placeSitePhotos(slides, { STAGE: refs('s', 16) }, {}, { snapshot: SNAPSHOT });
  assert.deepEqual(again.slides, slides);
  const later = photos.placeSitePhotos(slides, { STAGE: refs('s', 17) }, {}, { snapshot: SNAPSHOT });
  assert.deepEqual(later.slides.filter((slide) => slide.kind === 'stage').map((slide) => onSlide(slide).length), [7, 7, 3]);
  const full = photos.placeSitePhotos(deckOf(), { STAGE: refs('s', 400) }, {}, { snapshot: SNAPSHOT });
  assert.ok(full.slides.length <= 60 && full.left > 0);
  assert.equal(full.slides.flatMap(onSlide).length + full.left, 400);
});

test('a photo the operator took off, and a section slide the operator deleted, stay that way', () => {
  const evidence = { STAGE: refs('s', 2) };
  const placed = photos.sitePhotoMap(evidence);
  const deck = photos.placeSitePhotos(deckOf(), evidence, {}, { snapshot: SNAPSHOT }).slides;
  const cut = deck.map((slide) => ({ ...slide, elements: slide.elements.filter((el) => el.imageRef?.fileId !== 's2') }));
  assert.deepEqual(photos.placeSitePhotos(cut, evidence, placed).slides, cut);
  const gone = deckOf().filter((slide) => slide.kind !== 'stage');
  assert.equal(photos.placeSitePhotos(gone, evidence, {}).slides, gone);
  assert.deepEqual(photos.rememberSitePhotos(cut, evidence, placed), { s1: 'STAGE', s2: 'STAGE' });
});

test('a slide arranged by hand keeps its layout; captions stay with their photo', () => {
  const deck = deckOf({ ...SNAPSHOT, evidence: { STAGE: [ref('s1')] } });
  const moved = deck.map((slide) => (slide.kind === 'stage' ? { ...slide, elements: slide.elements.map((el) => (el.imageRef ? { ...el, x: 10, y: 10, w: 20, h: 20 } : el)) } : slide));
  const result = photos.placeSitePhotos(moved, { STAGE: refs('s', 2) }, {}).slides.filter((slide) => slide.kind === 'stage');
  assert.deepEqual(result[0], slideOf(moved, 'stage'));
  assert.deepEqual(onSlide(result[1]), ['s2']);

  const program = deckOf({ ...SNAPSHOT, evidence: { PROGRAM: [ref('p1')] } }).map((slide) => (slide.kind !== 'program' ? slide
    : { ...slide, elements: slide.elements.map((el) => (el.kind === 'text' && el.style?.size === 14 && el.style.align === 'center' ? { ...el, text: '개회식' } : el)) }));
  const grown = slideOf(photos.placeSitePhotos(program, { PROGRAM: refs('p', 3) }, {}).slides, 'program');
  const photo = grown.elements.find((el) => el.imageRef?.fileId === 'p1');
  const caption = grown.elements.find((el) => el.text === '개회식');
  assert.ok(caption && Math.abs(caption.x - photo.x) < 0.01 && Math.abs(caption.w - photo.w) < 0.01);
});

test('a photo moved to another section of 현장 사진 moves to that slide', () => {
  const deck = photos.placeSitePhotos(deckOf(), { SPACE: refs('a', 2) }, {}, { snapshot: SNAPSHOT }).slides;
  const { slides } = photos.placeSitePhotos(deck, { SPACE: [ref('a1')], STAGE: [ref('a2')] }, { a1: 'SPACE', a2: 'SPACE' }, { snapshot: SNAPSHOT });
  assert.deepEqual(onSlide(slideOf(slides, 'space')), ['a1']);
  assert.deepEqual(onSlide(slideOf(slides, 'stage')), ['a2']);
  const empty = photos.placeSitePhotos(deckOf({ ...SNAPSHOT, evidence: { SPACE: [ref('a1')] } }), { STAGE: [ref('a1')] }, { a1: 'SPACE' }, { snapshot: SNAPSHOT });
  assert.equal(frames(slideOf(empty.slides, 'space')), 3, 'the empty frames come back');
});

test('one uploaded photo goes onto the open slide of its section', () => {
  const result = photos.putPhotos(slideOf(deckOf(), 'stage'), [ref('x')]);
  assert.equal(result.left, 0);
  assert.deepEqual(onSlide(result.slide), ['x']);
  const cover = slideOf(deckOf(), 'cover');
  assert.equal(photos.putPhotos(cover, [ref('x')]).slide, cover);
});

'use strict';

// 2026-12-21 owner: 보고서 전체 자유 편집 — pure element/slide operations of
// the editor (no DOM). Everything returns new objects; the caller keeps the
// history. Percent geometry is clamped to the slide (0-100) after every move,
// resize and numeric edit, so the server bounds are never hit by the UI.

const catalogue = require('./report-slides.cjs');
const layout = require('./report-slide-layout.cjs');

const MIN_SIZE = 1;
const HANDLES = Object.freeze(['nw', 'ne', 'sw', 'se']);
const HISTORY_LIMIT = 100;
const COALESCE_MS = 1000;

function clamp(value, low, high) {
  if (!Number.isFinite(value)) return low;
  return Math.min(high, Math.max(low, value));
}

function round2(value) {
  return Math.round(value * 100) / 100;
}

function clampRect(rect) {
  const w = round2(clamp(rect.w, MIN_SIZE, 100));
  const h = round2(clamp(rect.h, MIN_SIZE, 100));
  return { x: round2(clamp(rect.x, 0, 100 - w)), y: round2(clamp(rect.y, 0, 100 - h)), w, h };
}

function moveRect(rect, dx, dy) {
  return clampRect({ ...rect, x: rect.x + dx, y: rect.y + dy });
}

// A corner handle moves its own corner; the opposite corner stays put.
function resizeRect(rect, handle, dx, dy) {
  let { x, y, w, h } = rect;
  const right = x + w;
  const bottom = y + h;
  if (handle === 'nw' || handle === 'sw') {
    x = clamp(x + dx, 0, right - MIN_SIZE);
    w = right - x;
  } else {
    w = clamp(w + dx, MIN_SIZE, 100 - x);
  }
  if (handle === 'nw' || handle === 'ne') {
    y = clamp(y + dy, 0, bottom - MIN_SIZE);
    h = bottom - y;
  } else {
    h = clamp(h + dy, MIN_SIZE, 100 - y);
  }
  return clampRect({ x, y, w, h });
}

function ordered(slide) {
  return [...(slide.elements || [])]
    .map((element, index) => ({ element, index }))
    .sort((a, b) => (a.element.z - b.element.z) || (a.index - b.index))
    .map((item) => item.element);
}

// Array order becomes the z order (0..n-1) again.
function normalizeZ(slide) {
  return { ...slide, elements: ordered(slide).map((element, index) => ({ ...element, z: index })) };
}

function mapElement(slide, id, change) {
  let found = false;
  const elements = (slide.elements || []).map((element) => {
    if (element.id !== id) return element;
    found = true;
    return change(element);
  });
  return found ? { ...slide, elements } : slide;
}

function updateElement(slide, id, patch) {
  return mapElement(slide, id, (element) => {
    const next = { ...element, ...patch };
    if (patch.style) next.style = { ...(element.style || {}), ...patch.style };
    const rect = clampRect(next);
    return { ...next, ...rect };
  });
}

function moveElement(slide, id, dx, dy) {
  return mapElement(slide, id, (element) => ({ ...element, ...moveRect(element, dx, dy) }));
}

function resizeElement(slide, id, handle, dx, dy) {
  return mapElement(slide, id, (element) => ({ ...element, ...resizeRect(element, handle, dx, dy) }));
}

function nextElementId(slide) {
  let max = 0;
  for (const element of slide.elements || []) {
    const match = /^el-(\d+)$/.exec(element.id);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `el-${max + 1}`;
}

const NEW_ELEMENT = {
  text: { x: 10, y: 40, w: 40, h: 14, text: '글을 입력하세요', style: { size: 24 } },
  image: { x: 25, y: 20, w: 50, h: 60, imageRef: null, fit: 'cover' },
  shape: { x: 40, y: 40, w: 20, h: 20, shape: 'rect', style: { fill: catalogue.REPORT_BRAND_COLOR } },
  live: { x: 40, y: 40, w: 20, h: 12, live: 'clock' },
};

// Adds on top of the others; returns { slide, id } (id is '' when the slide is full).
function addElement(slide, kind, init = {}, limit = catalogue.MAX_ELEMENTS) {
  // The scene editor also adds `live` elements; the report editor only ever asks for the first three.
  if (!NEW_ELEMENT[kind]) return { slide, id: '' };
  if ((slide.elements || []).length >= limit) return { slide, id: '' };
  const base = NEW_ELEMENT[kind];
  const id = nextElementId(slide);
  const top = Math.max(-1, ...(slide.elements || []).map((element) => element.z));
  const element = { ...base, ...init, id, kind, z: top + 1, ...clampRect({ ...base, ...init }) };
  if (base.style || init.style) element.style = { ...(base.style || {}), ...(init.style || {}) };
  return { slide: { ...slide, elements: [...(slide.elements || []), element] }, id };
}

function removeElement(slide, id) {
  return normalizeZ({ ...slide, elements: (slide.elements || []).filter((element) => element.id !== id) });
}

function duplicateElement(slide, id) {
  const source = (slide.elements || []).find((element) => element.id === id);
  if (!source || (slide.elements || []).length >= catalogue.MAX_ELEMENTS) return { slide, id: '' };
  const copyId = nextElementId(slide);
  const top = Math.max(...slide.elements.map((element) => element.z));
  const copy = { ...structuredClone(source), id: copyId, z: top + 1, ...moveRect(source, 2, 2) };
  return { slide: { ...slide, elements: [...slide.elements, copy] }, id: copyId };
}

// 'front' | 'back' | 'forward' | 'backward'
function reorderElement(slide, id, where) {
  const list = ordered(slide);
  const from = list.findIndex((element) => element.id === id);
  if (from < 0) return slide;
  const to = where === 'front' ? list.length - 1 : where === 'back' ? 0 : where === 'forward' ? from + 1 : from - 1;
  if (to < 0 || to >= list.length || to === from) return slide;
  const [moved] = list.splice(from, 1);
  list.splice(to, 0, moved);
  return { ...slide, elements: list.map((element, index) => ({ ...element, z: index })) };
}

function setBackground(slide, color) {
  return { ...slide, background: color };
}

// ---- deck level -----------------------------------------------------------

function addBlankSlide(slides, index) {
  if (slides.length >= catalogue.MAX_SLIDES) return { slides, index: -1 };
  const at = clamp(index + 1, 0, slides.length);
  const fresh = layout.newBlankSlide();
  return { slides: [...slides.slice(0, at), fresh, ...slides.slice(at)], index: at };
}

// 2026-12-21 owner: 슬라이드 추가 — a new slide of a template kind, arranged as the default deck would.
function addTemplateSlide(slides, index, kind, snapshot, { ratio, createdAt = '', eventName = '' } = {}) {
  if (slides.length >= catalogue.MAX_SLIDES) return { slides, index: -1 };
  const at = clamp(index + 1, 0, slides.length);
  const fresh = layout.buildDefaultSlide(kind, snapshot, { id: catalogue.newSlideId(), ratio, createdAt, eventName, slides });
  return { slides: [...slides.slice(0, at), fresh, ...slides.slice(at)], index: at };
}

function duplicateSlide(slides, index) {
  const source = slides[index];
  if (!source || slides.length >= catalogue.MAX_SLIDES) return { slides, index: -1 };
  const copy = { ...structuredClone(source), id: catalogue.newSlideId() };
  return { slides: [...slides.slice(0, index + 1), copy, ...slides.slice(index + 1)], index: index + 1 };
}

function moveSlide(slides, index, delta) {
  const to = index + delta;
  if (index < 0 || index >= slides.length || to < 0 || to >= slides.length) return { slides, index };
  const next = [...slides];
  [next[index], next[to]] = [next[to], next[index]];
  return { slides: next, index: to };
}

function removeSlide(slides, index) {
  if (slides.length <= 1 || index < 0 || index >= slides.length) return { slides, index: Math.min(index, slides.length - 1) };
  const next = slides.filter((_, i) => i !== index);
  return { slides: next, index: Math.max(0, Math.min(index, next.length - 1)) };
}

// Back to the template arrangement of the slide's kind (text from the frozen snapshot).
function resetSlideLayout(slides, index, snapshot, { ratio, createdAt = '', eventName = '' } = {}) {
  const slide = slides[index];
  if (!slide) return slides;
  const fresh = slide.kind === 'blank'
    ? layout.newBlankSlide(slide.id)
    : layout.buildDefaultSlide(slide.kind, snapshot, { id: slide.id, ratio, createdAt, eventName, slides });
  return slides.map((item, i) => (i === index ? fresh : item));
}

// ---- undo / redo ----------------------------------------------------------

function createHistory() {
  return { past: [], future: [], key: '', at: 0 };
}

// Records `current` before the change to `next`. A burst of changes with the
// same key (typing, dragging) within a second is one undo step.
function commit(history, current, key = '', now = Date.now()) {
  const merge = Boolean(key) && history.key === key && now - history.at < COALESCE_MS && history.past.length > 0;
  const past = merge ? history.past : [...history.past, current].slice(-HISTORY_LIMIT);
  return { past, future: [], key, at: now };
}

function undo(history, current) {
  if (!history.past.length) return null;
  const past = history.past.slice(0, -1);
  return { value: history.past[history.past.length - 1], history: { past, future: [current, ...history.future], key: '', at: 0 } };
}

function redo(history, current) {
  if (!history.future.length) return null;
  const [value, ...future] = history.future;
  return { value, history: { past: [...history.past, current].slice(-HISTORY_LIMIT), future, key: '', at: 0 } };
}

// Beginning of a text for aria-labels and thumbnails.
function elementLabel(element, max = 20) {
  if (element.kind === 'text') {
    const text = String(element.text || '').replace(/\s+/g, ' ').trim();
    return `글상자: ${text ? (text.length > max ? `${text.slice(0, max)}…` : text) : '비어 있음'}`;
  }
  if (element.kind === 'image') return `사진: ${element.label || (element.asset ? 'MAI 로고' : element.imageRef && element.imageRef.name) || '비어 있음'}`;
  if (element.kind === 'live') return `자동 요소: ${{ qr: '참가자 QR', clock: '현재 시간', venue: '장소 이름', logo: '행사 로고' }[element.live] || '알 수 없음'}`;
  return `도형: ${element.shape === 'ellipse' ? '원' : '사각형'}`;
}

// Site photos added after the report was made (owner 2026-12-25: 사진이 반영되지 않는다): a report holds only the photos
// that existed when it was created, so later ones of a section go into the still-empty photo cells of that section's slide.
// `kinds` is the slide catalogue (kind -> images.evidence section). Nothing already on a slide is replaced or moved.
function fillSitePhotos(slides, evidence, kinds) {
  const used = new Set();
  for (const slide of slides) for (const el of slide.elements || []) if (el.kind === 'image' && el.imageRef && el.imageRef.fileId) used.add(el.imageRef.fileId);
  let added = 0;
  const next = slides.map((slide) => {
    const def = kinds && kinds[slide.kind];
    const section = def && def.images ? def.images.evidence : null;
    const listed = section && evidence && Array.isArray(evidence[section]) ? evidence[section] : [];
    const fresh = listed.filter((ref) => ref && ref.fileId && !used.has(ref.fileId));
    if (!fresh.length || !Array.isArray(slide.elements)) return slide;
    let changed = false;
    const elements = slide.elements.map((el) => {
      if (el.kind !== 'image' || el.asset || el.imageRef || !fresh.length) return el;
      const ref = fresh.shift();
      used.add(ref.fileId);
      added += 1;
      changed = true;
      return { ...el, imageRef: ref };
    });
    return changed ? { ...slide, elements } : slide;
  });
  return { slides: next, added };
}

module.exports = {
  MIN_SIZE, HANDLES, HISTORY_LIMIT,
  clamp, clampRect, moveRect, resizeRect, ordered, normalizeZ, updateElement, moveElement, resizeElement,
  nextElementId, addElement, removeElement, duplicateElement, reorderElement, setBackground,
  addBlankSlide, addTemplateSlide, duplicateSlide, moveSlide, removeSlide, resetSlideLayout,
  createHistory, commit, undo, redo, elementLabel, fillSitePhotos,
};

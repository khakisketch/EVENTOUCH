'use strict';

// 2026-12-28 owner: 현장 사진이 슬라이드에 기본으로 올라간다 — 「메인 무대」에 올린 사진은 메인 무대 슬라이드에.
// A DRAFT report shows every site photo (evidence photo) on the slide of its own section, also photos
// uploaded after the report was made. The deck is filled when it is read (`placeSitePhotos`); what an operator
// has already saved is remembered in `report.sitePhotos` ({ fileId: section }), so a photo taken off a slide
// stays off. A shared (PUBLISHED) report is never touched.

const catalogue = require('./report-slides.cjs');
const layout = require('./report-slide-layout.cjs');

const { KINDS, EVIDENCE_KEYS, RATIOS, DEFAULT_RATIO, MAX_SLIDES, MAX_ELEMENTS, MAX_DECK_ELEMENTS, ID_MAX, imageRef, snapshotEvidence } = catalogue;

// Photos per slide; the rest of a section goes to a following photo slide of the same kind.
const PHOTOS_PER_SLIDE = 7;
const NEAR = 0.35;

const isPhoto = (element) => element.kind === 'image' && !element.asset;
const sectionOf = (kind) => (KINDS[kind] && KINDS[kind].images.evidence) || null;
const near = (element, rect) => ['x', 'y', 'w', 'h'].every((key, i) => Math.abs(element[key] - rect[i]) <= NEAR);

// workspace.evidencePhotos -> { SECTION: [ref, ...] }, in the order 현장 사진 shows them.
function groupSitePhotos(records) {
  const out = Object.fromEntries(EVIDENCE_KEYS.map((key) => [key, []]));
  for (const record of Array.isArray(records) ? records : []) {
    const ref = record && Object.hasOwn(out, record.section) ? imageRef(record) : null;
    if (ref) out[record.section].push(ref);
  }
  return out;
}

function sitePhotoMap(evidence) {
  const out = {};
  for (const key of EVIDENCE_KEYS) for (const ref of (evidence && evidence[key]) || []) out[ref.fileId] = key;
  return out;
}

// Photos the stored deck already dealt with. A report saved before this rule placed the first photos of its snapshot.
function placedSitePhotos(report) {
  const saved = report && report.sitePhotos;
  if (saved && typeof saved === 'object' && !Array.isArray(saved)) return saved;
  const out = {};
  for (const def of Object.values(KINDS)) {
    const section = def.images.evidence;
    if (section) for (const ref of snapshotEvidence(report && report.snapshot, section).slice(0, def.images.max)) out[ref.fileId] = section;
  }
  return out;
}

// Is every photo of the slide still where the template put it? Then the grid can be redrawn around more (or fewer) photos.
function templateGrid(slide, photos) {
  if (!photos.length) return null;
  for (const ratio of RATIOS) {
    for (const full of [false, true]) {
      const cells = layout.photoCells(slide.kind, photos.length, ratio, full);
      const left = [...photos];
      const matched = cells.map((cell) => {
        const at = left.findIndex((element) => near(element, cell.photo));
        return at < 0 ? null : left.splice(at, 1)[0];
      });
      if (matched.every(Boolean)) return { ratio, full, cells, matched };
    }
  }
  return null;
}

function freeId(slide) {
  const ids = new Set(slide.elements.map((element) => element.id));
  let n = slide.elements.length;
  return () => { do n += 1; while (ids.has(`el-${n}`)); ids.add(`el-${n}`); return `el-${n}`; };
}

// Put as many of `refs` on the slide as fit (they are taken out of the array) and take off the photos in `dropped`.
function fillSlide(slide, refs, dropped, forced) {
  const photos = slide.elements.filter(isPhoto);
  const grid = forced || templateGrid(slide, photos);
  if (!grid) {
    // Arranged by hand: nothing moves, only empty photo frames are filled.
    let changed = false;
    const elements = slide.elements.map((element) => {
      if (!isPhoto(element)) return element;
      const gone = element.imageRef && dropped.has(element.imageRef.fileId);
      if ((element.imageRef && !gone) || (!gone && !refs.length)) return element;
      changed = true;
      // 보일 곳은 빠진 사진의 것이다: 새 사진은 가운데부터다.
      const { focus: _gone, ...frame } = element;
      return { ...frame, imageRef: refs.shift() || null };
    });
    return changed ? { ...slide, elements } : slide;
  }
  const captions = grid.cells.map((cell) => (cell.caption
    ? slide.elements.find((element) => element.kind === 'text' && near(element, cell.caption)) || null : null));
  const kept = grid.matched.map((photo, i) => ({ photo, caption: captions[i] }))
    .filter(({ photo }) => photo.imageRef && !dropped.has(photo.imageRef.fileId));
  const room = Math.max(0, Math.min(PHOTOS_PER_SLIDE - kept.length, Math.floor((MAX_ELEMENTS - slide.elements.length) / 2)));
  const added = refs.splice(0, room);
  const frames = grid.matched.map((photo, i) => ({ photo, caption: captions[i] })).filter(({ photo }) => !photo.imageRef);
  const removed = kept.length < grid.matched.filter((photo) => photo.imageRef).length;
  if (!added.length && !removed) return slide;
  const id = freeId(slide);
  let z = slide.elements.reduce((max, element) => Math.max(max, element.z), -1);
  // A new photo takes an empty frame (with the caption already typed under it) before a new frame is made.
  const items = [...kept, ...added.map((ref) => {
    const frame = frames.shift();
    return frame ? { ...frame, photo: { ...frame.photo, imageRef: ref } } : { ref };
  }), ...frames.filter(({ caption }) => caption && caption.text.trim())];
  // The last photo went away: the empty frames of the template come back.
  const count = items.length || KINDS[slide.kind].images.max;
  while (items.length < count) items.push({ ref: null });
  const cells = layout.photoCells(slide.kind, count, grid.ratio, grid.full);
  const placed = new Map();
  const extra = [];
  items.forEach((item, i) => {
    const at = ([x, y, w, h]) => ({ x, y, w, h });
    if (item.photo) placed.set(item.photo.id, { ...item.photo, ...at(cells[i].photo) });
    else extra.push({ id: id(), kind: 'image', ...at(cells[i].photo), z: (z += 1), fit: 'cover', imageRef: item.ref });
    if (!cells[i].caption) return;
    if (item.caption) placed.set(item.caption.id, { ...item.caption, ...at(cells[i].caption) });
    else if (!item.photo) extra.push({ id: id(), kind: 'text', ...at(cells[i].caption), z: (z += 1), text: '', style: { size: 14, weight: 700, align: 'center', valign: 'middle' } });
  });
  const own = new Set([...grid.matched, ...captions.filter(Boolean)].map((element) => element.id));
  return { ...slide, elements: [...slide.elements.flatMap((element) => (placed.has(element.id) ? [placed.get(element.id)] : own.has(element.id) ? [] : [element])), ...extra] };
}

function usedIn(slides) {
  const used = new Set();
  for (const slide of slides) for (const element of slide.elements || []) if (isPhoto(element) && element.imageRef) used.add(element.imageRef.fileId);
  return used;
}

// One slide with `refs` put into its photo grid (or its empty frames). `left`: the ones that did not fit.
function putPhotos(slide, refs) {
  if (!sectionOf(slide.kind) || !Array.isArray(slide.elements)) return { slide, left: refs.length };
  const rest = [...refs];
  const next = fillSlide(slide, rest, new Set());
  return { slide: next, left: rest.length };
}

/**
 * The deck with every not-yet-placed site photo on the slide(s) of its section.
 * `evidence` = groupSitePhotos(...), `placed` = placedSitePhotos(report).
 * `left` counts photos that found no room (60 slides / 1000 elements).
 */
function placeSitePhotos(slides, evidence, placed = {}, { snapshot = null, ratio = DEFAULT_RATIO } = {}) {
  const now = sitePhotoMap(evidence);
  let deck = slides;
  let left = 0;
  // 현장 사진에서 다른 구역으로 옮긴 사진: 예전 구역 슬라이드에서 빠지고 새 구역 슬라이드로 간다.
  const moved = new Set(Object.keys(now).filter((fileId) => placed[fileId] && placed[fileId] !== now[fileId]));
  const lift = (slide) => {
    const section = sectionOf(slide.kind);
    if (!section || !Array.isArray(slide.elements)) return slide;
    const dropped = new Set([...moved].filter((fileId) => placed[fileId] === section));
    return dropped.size ? fillSlide(slide, [], dropped) : slide;
  };
  if (moved.size) deck = deck.map(lift);
  const used = usedIn(deck);
  for (const section of EVIDENCE_KEYS) {
    const refs = ((evidence && evidence[section]) || []).filter((ref) => !used.has(ref.fileId) && (!placed[ref.fileId] || moved.has(ref.fileId)));
    // A deck without a slide of this section: the operator removed it, so nothing is added.
    if (!refs.length || !deck.some((slide) => sectionOf(slide.kind) === section && Array.isArray(slide.elements))) continue;
    let last = -1;
    const next = deck.map((slide, index) => {
      if (sectionOf(slide.kind) !== section || !Array.isArray(slide.elements)) return slide;
      last = index;
      return refs.length ? fillSlide(slide, refs, new Set()) : slide;
    });
    const base = next[last];
    const ids = new Set(next.map((slide) => slide.id));
    const more = [];
    let elements = next.reduce((sum, slide) => sum + (slide.elements || []).length, 0);
    for (let n = 2; refs.length && next.length + more.length < MAX_SLIDES; n += 1) {
      const id = `${base.id.slice(0, ID_MAX - 5)}-p${n}`;
      if (ids.has(id)) continue;
      const blank = layout.photoSlide(base.kind, id, { snapshot, ratio });
      const filled = fillSlide(blank, refs, new Set(), { ratio, full: true, cells: [], matched: [] });
      elements += filled.elements.length;
      if (elements > MAX_DECK_ELEMENTS) { refs.push(...filled.elements.filter(isPhoto).filter((element) => element.imageRef)); break; }
      more.push(filled);
    }
    left += refs.length;
    next.splice(last + 1, 0, ...more);
    deck = next;
  }
  return { slides: deck, left };
}

// What a save remembers: everything offered so far plus the site photos the deck holds.
function rememberSitePhotos(slides, evidence, placed) {
  const now = sitePhotoMap(evidence);
  const out = { ...placed };
  for (const fileId of usedIn(slides)) if (now[fileId]) out[fileId] = now[fileId];
  return out;
}

module.exports = { PHOTOS_PER_SLIDE, sectionOf, groupSitePhotos, sitePhotoMap, placedSitePhotos, placeSitePhotos, putPhotos, rememberSitePhotos };

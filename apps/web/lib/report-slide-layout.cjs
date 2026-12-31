'use strict';

// 2026-12-21 owner: 보고서 전체 자유 편집.
// Turns the fixed templates of report-slides.cjs into the free-editing element
// list. The template is only the DEFAULT ARRANGEMENT now: a stored slide is
// { id, kind, background?, elements }, and a report saved before this
// decision (fixed slots: texts / images / ...) is converted lazily on read
// (`ensureElements`), on the client and again on the server when it is saved.
//
// Coordinates are percent of the slide; the layouts below are drawn on the
// logical 1280 x 720 (16:9) or 1280 x 960 (4:3) canvas and converted.

const catalogue = require('./report-slides.cjs');

const { KINDS, CANVAS, DEFAULT_RATIO, REPORT_BRAND_COLOR, BACK_COPY, DEFAULT_ORDER, PROGRAM_GROUP } = catalogue;

const INK = '#262626';
const GRAY = '#7F7F7F';
const LINE = '#BFBFBF';
const LINE_SOFT = '#D9D9D9';
const DARK = '#404040';
const PAPER = '#FFFFFF';
const TINT = '#F5F5F5';
const ORANGE = REPORT_BRAND_COLOR;

const W = 1280;
const MARGIN = 64;
const GAP = 12;
const MAX_REVIEW_ROWS = 8;

function pct(value, total) {
  return Math.round((value / total) * 10000) / 100;
}

function cleanStyle(style) {
  const out = {};
  for (const [key, value] of Object.entries(style || {})) if (value !== undefined && value !== null) out[key] = value;
  return out;
}

function createBuilder(ratio) {
  const H = (CANVAS[ratio] || CANVAS[DEFAULT_RATIO]).height;
  const elements = [];
  function push(kind, rect, extra) {
    const [x, y, w, h] = rect;
    elements.push({
      id: `el-${elements.length + 1}`, kind,
      x: pct(x, W), y: pct(y, H), w: pct(w, W), h: pct(h, H), z: elements.length,
      ...extra,
    });
  }
  return {
    H, elements,
    text(rect, text, style = {}) { push('text', rect, { text: String(text ?? ''), style: cleanStyle(style) }); },
    shape(rect, style = {}, shape = 'rect') { push('shape', rect, { shape, style: cleanStyle(style) }); },
    image(rect, { ref = null, fit = 'cover', label, asset } = {}) {
      const extra = { fit };
      if (asset) extra.asset = asset;
      else extra.imageRef = ref || null;
      if (label) extra.label = String(label).slice(0, 60);
      push('image', rect, extra);
    },
  };
}

function textOf(slide, key) {
  return slide && slide.texts && typeof slide.texts[key] === 'string' ? slide.texts[key] : '';
}

// Planning PDF grid rules (p93~101) kept from the fixed template.
function wideGridFor(count) {
  if (count <= 4) return { cols: Math.max(count, 1), rows: 1, big: false };
  return { cols: 2 + Math.ceil((count - 1) / 2), rows: 2, big: true };
}

function gridFor(count) {
  if (count <= 1) return { cols: 1, rows: 1, big: false };
  if (count === 2) return { cols: 2, rows: 1, big: false };
  if (count === 3) return { cols: 3, rows: 1, big: false };
  if (count === 4) return { cols: 2, rows: 2, big: false };
  return { cols: 4, rows: count - 1 <= 4 ? 2 : 3, big: true };
}

// Cell rectangles of `count` images inside area [x, y, w, h].
function gridCells(count, area, { square = false, wide = false } = {}) {
  const [ax, ay, aw, ah] = area;
  const { cols, rows, big } = wide ? wideGridFor(count) : gridFor(count);
  const cellW = (aw - GAP * (cols - 1)) / cols;
  const cellH = square ? Math.min(cellW, ah) : (ah - GAP * (rows - 1)) / rows;
  const top = square ? ay + Math.max(0, (ah - cellH) / 2) : ay;
  const taken = new Set();
  const cells = [];
  for (let index = 0; index < count; index += 1) {
    if (big && index === 0) {
      for (const [c, r] of [[0, 0], [1, 0], [0, 1], [1, 1]]) taken.add(`${c}:${r}`);
      cells.push([ax, top, cellW * 2 + GAP, cellH * 2 + GAP]);
      continue;
    }
    let placed = false;
    for (let r = 0; r < rows && !placed; r += 1) {
      for (let c = 0; c < cols && !placed; c += 1) {
        if (taken.has(`${c}:${r}`)) continue;
        taken.add(`${c}:${r}`);
        cells.push([ax + c * (cellW + GAP), top + r * (cellH + GAP), cellW, cellH]);
        placed = true;
      }
    }
  }
  return cells;
}

function chrome(b, def, { subtitle = true } = {}) {
  if (def.section) {
    b.shape([MARGIN, 44, 18, 36], { fill: ORANGE });
    b.text([MARGIN + 32, 44, 1000, 36], def.section, { size: 30, weight: 800, valign: 'middle' });
  }
  if (subtitle && def.subtitle) {
    b.text([MARGIN, 92, 24, 30], '❯', { size: 22, weight: 800, color: ORANGE, valign: 'middle' });
    b.text([MARGIN + 28, 92, 380, 30], def.subtitle, { size: 22, weight: 800, valign: 'middle' });
    b.text([MARGIN + 424, 94, 728, 28], def.description, { size: 15, color: GRAY, valign: 'middle' });
  }
}

function footer(b, snapshot) {
  const y = b.H - 28 - 32;
  b.image([MARGIN, y, 150, 32], { asset: 'mai-orange', fit: 'contain' });
  b.text([700, y, 440, 32], `ⓒ ${/^\d{4}(?=-)/.exec(String(snapshot?.event?.date || ''))?.[0] || ''} Mai Partners. All rights Reserved.`.replace('  ', ' '), { size: 13, color: GRAY, align: 'right', valign: 'bottom' });
  b.text([1150, y, 66, 32], '{{page}}', { size: 13, weight: 700, align: 'right', valign: 'bottom' });
}

function labelledBox(b, [x, y, w, h], label, text, tone) {
  b.text([x, y + 28, w, h - 28], text, { size: 15, pad: 12, line: LINE, lineWidth: 1, fill: PAPER });
  b.text([x, y, 112, 28], label, {
    size: 15, weight: 800, color: PAPER, fill: tone === 'orange' ? ORANGE : DARK, align: 'center', valign: 'middle',
  });
}

function imageArea(b, def, slide, area, { square = false, wide = false, fit = 'cover' } = {}) {
  const refs = slide.images || [];
  const filled = refs.map((ref, slot) => ({ ref, slot })).filter((item) => item.ref);
  // Photos present: the grid is built around them (as the old view did);
  // none yet: empty frames wait for them (labels name the slot).
  const items = filled.length ? filled : refs.map((ref, slot) => ({ ref, slot }));
  if (!items.length) return;
  const captions = Boolean(def.images.captions);
  const labelled = slide.kind === 'prep';
  const capH = captions || labelled ? 28 : 0;
  const cells = gridCells(items.length, area, { square, wide });
  items.forEach((item, index) => {
    const [x, y, w, h] = cells[index];
    const label = def.images.labels ? def.images.labels[item.slot] : undefined;
    b.image([x, y, w, Math.max(h - capH, 20)], { ref: item.ref, fit, label });
    if (captions) {
      b.text([x, y + h - capH + 2, w, capH - 2], (slide.captions && slide.captions[item.slot]) || '', { size: 14, weight: 700, align: 'center', valign: 'middle' });
    } else if (labelled && label) {
      b.text([x, y + h - capH + 2, w, capH - 2], label, { size: 14, weight: 700, align: 'center', valign: 'middle' });
    }
  });
}

function opsAndImages(b, def, slide, top) {
  const bottom = b.H - 80;
  const main = bottom - top;
  const textH = Math.round(main * 0.34);
  const half = (1152 - 36) / 2;
  labelledBox(b, [MARGIN, top, half, textH], '운영내용', textOf(slide, 'ops'));
  labelledBox(b, [MARGIN + half + 36, top, half, textH], '주요사항', textOf(slide, 'notes'), 'orange');
  imageArea(b, def, slide, [MARGIN, top + textH + 16, 1152, bottom - (top + textH + 16)], { wide: true });
}

// Where the photos (and their captions) of a site-photo slide sit, in percent: the template's own grid for
// `count` photos, or `full` for a slide that holds photos only. Same rectangles as imageArea draws.
function photoCells(kind, count, ratio = DEFAULT_RATIO, full = false) {
  const def = KINDS[kind];
  if (!def || !def.images.evidence || count < 1) return [];
  const H = (CANVAS[ratio] || CANVAS[DEFAULT_RATIO]).height;
  const bottom = H - 80;
  const share = full || kind === 'space' ? null : kind === 'prepSetup' ? 0.57 : 0.34;
  const top = share === null ? 146 : 146 + Math.round((bottom - 146) * share) + 16;
  const grid = share === null ? { square: kind === 'space' && count <= 3, wide: count > 5 } : { wide: true };
  const capH = def.images.captions ? 28 : 0;
  const rect = ([x, y, w, h]) => [pct(x, W), pct(y, H), pct(w, W), pct(h, H)];
  return gridCells(count, [MARGIN, top, 1152, bottom - top], grid).map(([x, y, w, h]) => ({
    photo: rect([x, y, w, Math.max(h - capH, 20)]),
    caption: capH ? rect([x, y + h - capH + 2, w, capH - 2]) : null,
  }));
}

// A following slide of a section that holds photos only (heading and footer of its kind).
function photoSlide(kind, id, { snapshot = null, ratio = DEFAULT_RATIO } = {}) {
  const b = createBuilder(ratio);
  chrome(b, KINDS[kind]);
  footer(b, snapshot);
  return { id, kind, background: PAPER, elements: b.elements };
}

function cover(b, slide) {
  const y0 = Math.round(b.H / 2 - 200);
  const logo = (slide.images || [])[0] || null;
  b.image([96, y0, 320, 96], { ref: logo, fit: 'contain', label: '고객사 로고' });
  b.text([96, y0 + 114, 1088, 132], textOf(slide, 'title'), { size: 54, weight: 800, color: PAPER, valign: 'middle' });
  b.text([96, y0 + 256, 1088, 50], '결과보고서', { size: 36, color: PAPER, valign: 'middle' });
  b.text([96, y0 + 318, 600, 36], textOf(slide, 'date'), { size: 24, color: PAPER, valign: 'middle' });
  b.image([1216 - 220, b.H - 44 - 64, 220, 64], { asset: 'mai-white', fit: 'contain' });
}

function back(b) {
  const y0 = Math.round(b.H / 2 - 150);
  b.text([96, y0, 1088, 110], 'Thanks for Leading', { size: 72, weight: 800, color: PAPER, align: 'center', valign: 'middle', italic: true });
  b.text([96, y0 + 130, 1088, 90], BACK_COPY.subtitle, { size: 22, color: PAPER, align: 'center', valign: 'top' });
  b.image([540, y0 + 250, 200, 72], { asset: 'mai-white', fit: 'contain' });
}

function overview(b, slide) {
  const top = 102;
  const bottom = b.H - 80;
  const rows = [
    ['Title', 'infoTitle', 38], ['Date', 'infoDate', 38], ['Time', 'infoTime', 38],
    ['Venue', 'infoVenue', 38], ['Participant', 'infoParticipant', 38], ['Program', 'infoProgram', 104],
  ];
  const tableH = rows.reduce((sum, row) => sum + row[2], 0);
  const tableW = 668;
  const x = 1216 - tableW;
  b.text([MARGIN, top, 1152, bottom - top - tableH - 20], textOf(slide, 'bullets'), { size: 18 });
  let y = bottom - tableH;
  for (const [label, key, h] of rows) {
    b.text([x, y, 130, h], label, { weight: 800, color: PAPER, fill: ORANGE, valign: 'middle', pad: 6 });
    b.text([x + 130, y, tableW - 130, h], textOf(slide, key), { valign: h > 40 ? 'top' : 'middle', pad: 6, line: LINE_SOFT, lineWidth: 1 });
    y += h;
  }
}

function prepSetup(b, def, slide, top) {
  const bottom = b.H - 80;
  const textH = Math.round((bottom - top) * 0.57);
  const half = (1152 - 36) / 2;
  b.text([MARGIN, top, 230, 28], '- 사전 현장 세팅', { weight: 700, valign: 'middle' });
  b.text([MARGIN + 240, top, half - 240, 28], textOf(slide, 'setupTime'), { valign: 'middle', pad: 4, line: LINE_SOFT, lineWidth: 1 });
  const header = (def.table && def.table.header) || ['구분', '진행 내용'];
  const rows = slide.rows || [];
  const rowH = Math.floor((textH - 28 - 12 - 28) / Math.max(rows.length, 1));
  const tableTop = top + 40;
  const split = 92;
  b.text([MARGIN, tableTop, split, 28], header[0], { weight: 800, color: PAPER, fill: ORANGE, align: 'center', valign: 'middle' });
  b.text([MARGIN + split, tableTop, half - split, 28], header[1], { weight: 800, color: PAPER, fill: ORANGE, align: 'center', valign: 'middle' });
  rows.forEach((row, r) => {
    const y = tableTop + 28 + r * rowH;
    b.text([MARGIN, y, split, rowH], row[0] || '', { size: 14, pad: 4, valign: 'middle', line: LINE_SOFT, lineWidth: 1 });
    b.text([MARGIN + split, y, half - split, rowH], row[1] || '', { size: 14, pad: 4, valign: 'middle', line: LINE_SOFT, lineWidth: 1 });
  });
  labelledBox(b, [MARGIN + half + 36, top, half, textH], '주요사항', textOf(slide, 'notes'), 'orange');
  imageArea(b, def, slide, [MARGIN, top + textH + 16, 1152, bottom - (top + textH + 16)], { wide: true });
}

function dataSlide(b, slide, snapshot) {
  const figures = catalogue.dataSlideFigures(snapshot);
  const show = (value, unit = '') => (value === null ? '-' : `${value}${unit}`);
  const top = 142;
  const leftW = Math.round((1152 - 24) / 2.1);
  const rightX = MARGIN + leftW + 24;
  const rightW = 1152 - leftW - 24;
  const title = (x, y, w, text) => {
    b.shape([x, y + 4, 6, 16], { fill: ORANGE });
    b.text([x + 14, y, w - 14, 24], text, { size: 16, weight: 800, valign: 'middle' });
  };
  labelledBox(b, [MARGIN, top, leftW, 176], '운영내용', textOf(slide, 'ops'));
  title(MARGIN, top + 192, leftW, '부스(프로그램) 별 이용현황');
  if (figures.booths.length) {
    figures.booths.forEach((booth, index) => {
      const used = `${show(booth.used)}${booth.capacity !== null ? `/${booth.capacity}` : ''}명`;
      b.text([MARGIN, top + 224 + index * 28, leftW - 150, 28], booth.name || '이름 없음', { size: 14, valign: 'middle' });
      b.text([MARGIN + leftW - 150, top + 224 + index * 28, 150, 28], used, { size: 14, align: 'right', valign: 'middle' });
    });
  } else {
    b.text([MARGIN, top + 224, leftW, 28], figures.boothsKnown ? '기록된 부스가 없습니다.' : '저장된 부스 정보를 확인할 수 없습니다.', { size: 14, color: GRAY, valign: 'middle' });
  }
  title(rightX, top, rightW, '행사 만족도 평가');
  figures.satisfaction.forEach((level, index) => {
    const y = top + 34 + index * 36;
    b.text([rightX, y, rightW - 190, 36], level.label, { size: 14, valign: 'middle' });
    b.text([rightX + rightW - 190, y, 126, 36], '●'.repeat(level.dots) + '○'.repeat(5 - level.dots), { size: 16, color: ORANGE, valign: 'middle' });
    b.text([rightX + rightW - 64, y, 64, 36], show(level.count, '명'), { size: 14, weight: 800, align: 'right', valign: 'middle' });
  });
  const statsTop = top + 34 + 5 * 36 + 18;
  title(rightX, statsTop, rightW, '참가자 통계');
  const statW = Math.floor((rightW - 20) / 3);
  figures.stats.forEach((stat, index) => {
    const col = index % 3;
    const row = Math.floor(index / 3);
    b.text([rightX + col * (statW + 10), statsTop + 34 + row * 82, statW, 72], `${show(stat.value, '명')}\n${stat.label}`, {
      size: 16, weight: 800, color: ORANGE, align: 'center', valign: 'middle', line: ORANGE, lineWidth: 2,
    });
  });
}

function review(b, def, slide, slides) {
  const top = 142;
  const bottom = b.H - 80;
  const header = (def.review && def.review.header) || ['구분', '운영 결과', '평가 및 개선 방안'];
  const targets = catalogue.reviewTargets(slides).slice(0, MAX_REVIEW_ROWS);
  const rowH = 30;
  const tableH = 24 + 8 + 28 + targets.length * rowH;
  b.text([MARGIN, top, 1152, bottom - top - tableH - 14], textOf(slide, 'summary'), { size: 15, pad: 14, line: LINE, lineWidth: 1 });
  const tableTop = bottom - tableH;
  b.shape([MARGIN, tableTop + 4, 6, 16], { fill: ORANGE });
  b.text([MARGIN + 14, tableTop, 400, 24], '부분별 평가', { size: 16, weight: 800, valign: 'middle' });
  const first = 190;
  const rest = (1152 - first) / 2;
  const headStyle = { weight: 800, color: PAPER, fill: ORANGE, align: 'center', valign: 'middle' };
  const y0 = tableTop + 32;
  b.text([MARGIN, y0, first, 28], header[0], headStyle);
  b.text([MARGIN + first, y0, rest, 28], header[1], headStyle);
  b.text([MARGIN + first + rest, y0, rest, 28], header[2], headStyle);
  targets.forEach((target, r) => {
    const y = y0 + 28 + r * rowH;
    const row = (slide.reviewRows && slide.reviewRows[target.id]) || ['', ''];
    const cell = { size: 14, pad: 4, valign: 'middle', line: LINE_SOFT, lineWidth: 1 };
    b.text([MARGIN, y, first, rowH], target.label, { ...cell, weight: 700, fill: TINT });
    b.text([MARGIN + first, y, rest, rowH], row[0] || '', cell);
    b.text([MARGIN + first + rest, y, rest, rowH], row[1] || '', cell);
  });
}

// 2026-12-21 owner: 시안 08 틀 — 사진 칸은 비워 두고 글은 안내 문구로 채운다(편집기에서 바로 고친다).
function photoText(b) {
  b.image([MARGIN, 64, 700, b.H - 128], { fit: 'cover', label: '사진 넣기' });
  b.text([MARGIN + 700 + 40, 64, 1152 - 740, 56], '제목을 입력하세요', { size: 36, weight: 800, valign: 'middle' });
  b.text([MARGIN + 700 + 40, 140, 1152 - 740, b.H - 204], '사진에 대한 설명을 입력하세요.', { size: 20, color: DARK });
}

function photoOne(b) {
  b.image([MARGIN, 64, 1152, b.H - 64 - 120], { fit: 'cover', label: '사진 넣기' });
  b.text([MARGIN, b.H - 100, 1152, 40], '사진 설명을 입력하세요', { size: 20, color: DARK, align: 'center', valign: 'middle' });
}

function photoTwo(b) {
  const w = (1152 - 24) / 2;
  b.image([MARGIN, 64, w, b.H - 64 - 120], { fit: 'cover', label: '사진 넣기' });
  b.image([MARGIN + w + 24, 64, w, b.H - 64 - 120], { fit: 'cover', label: '사진 넣기' });
  b.text([MARGIN, b.H - 100, 1152, 40], '사진 설명을 입력하세요', { size: 20, color: DARK, align: 'center', valign: 'middle' });
}

function closing(b) {
  b.text([MARGIN, b.H / 2 - 80, 1152, 90], '감사합니다', { size: 64, weight: 800, color: PAPER, align: 'center', valign: 'middle' });
  b.text([MARGIN, b.H / 2 + 30, 1152, 60], '함께해 주신 모든 분께 감사드립니다.', { size: 22, color: PAPER, align: 'center', valign: 'middle' });
}

// Elements of ONE template-shaped slide. `slides` is the whole deck (the 총평
// table lists the program-group slides), `snapshot` feeds the 참가자 데이터 figures.
function layoutSlide(slide, { snapshot = null, slides = [], ratio = DEFAULT_RATIO } = {}) {
  const def = KINDS[slide.kind];
  const b = createBuilder(ratio);
  if (!def) return { background: PAPER, elements: b.elements };
  let background = PAPER;
  switch (slide.kind) {
    case 'cover': background = ORANGE; cover(b, slide); break;
    case 'back': background = ORANGE; back(b); break;
    case 'blank': break;
    case 'photoText': photoText(b); break;
    case 'photoOne': photoOne(b); break;
    case 'photoTwo': photoTwo(b); break;
    case 'closing': background = ORANGE; closing(b); break;
    case 'overview': chrome(b, def); overview(b, slide); footer(b, snapshot); break;
    case 'keyVisual': {
      chrome(b, def);
      const items = (slide.images || []).map((ref, slot) => ({ ref, slot })).filter((item) => item.ref);
      const list = items.length ? items : (slide.images || []).map((ref, slot) => ({ ref, slot }));
      const area = [MARGIN, 146, 1152, b.H - 80 - 146];
      const flex = list.map((item) => (item.slot === 0 ? 3 : 1.4));
      const total = flex.reduce((sum, value) => sum + value, 0);
      const free = area[2] - 28 * (list.length - 1);
      let x = area[0];
      list.forEach((item, index) => {
        const w = free * (flex[index] / total);
        b.image([x, area[1], w, area[3]], { ref: item.ref, fit: 'contain', label: def.images.labels && def.images.labels[item.slot] });
        x += w + 28;
      });
      footer(b, snapshot);
      break;
    }
    case 'timetable': {
      chrome(b, def);
      b.image([MARGIN, 146, 1152, b.H - 80 - 146], { ref: (slide.images || [])[0] || null, fit: 'contain', label: '타임테이블 이미지' });
      footer(b, snapshot);
      break;
    }
    case 'space': chrome(b, def); imageArea(b, def, slide, [MARGIN, 146, 1152, b.H - 80 - 146], { square: true }); footer(b, snapshot); break;
    case 'prepSetup': chrome(b, def); prepSetup(b, def, slide, 146); footer(b, snapshot); break;
    case 'data': chrome(b, def); dataSlide(b, slide, snapshot); footer(b, snapshot); break;
    case 'review': chrome(b, def); review(b, def, slide, slides); footer(b, snapshot); break;
    default: chrome(b, def); opsAndImages(b, def, slide, 146); footer(b, snapshot);
  }
  return { background, elements: b.elements };
}

function layoutElements(slide, context) {
  return layoutSlide(slide, context).elements;
}

// Template slide -> stored slide: elements and background, no fixed slots.
function toElementSlide(slide, context) {
  const { background, elements } = layoutSlide(slide, context);
  return { id: slide.id, kind: slide.kind, background, elements };
}

function hasElements(slide) {
  return Boolean(slide) && Array.isArray(slide.elements);
}

// Lazy migration: slides saved with fixed slots get elements from their
// template and saved values; slides that already have elements are untouched.
function ensureElements(slides, snapshot, { ratio = DEFAULT_RATIO } = {}) {
  const list = Array.isArray(slides) ? slides : [];
  return list.map((slide) => (hasElements(slide) || !slide || !KINDS[slide.kind]
    ? slide
    : toElementSlide({ ...catalogue.blankSlide(slide.kind, slide.id), ...slide }, { snapshot, slides: list, ratio })));
}

// The 16-slide default deck of a new report (the template's arrangement).
function buildDefaultSlides(snapshot, { createdAt = '', eventName = '', ratio = DEFAULT_RATIO } = {}) {
  const template = catalogue.buildTemplateSlides(snapshot, { createdAt, eventName });
  return template.map((slide) => toElementSlide(slide, { snapshot, slides: template, ratio }));
}

// One slide of a kind as the template builds it (reset to the default arrangement).
function buildDefaultSlide(kind, snapshot, { id, createdAt = '', eventName = '', ratio = DEFAULT_RATIO, slides = [] } = {}) {
  if (!KINDS[kind]) throw new Error(`unknown slide kind: ${kind}`);
  const template = catalogue.buildTemplateSlides(snapshot, { createdAt, eventName });
  const base = template.find((slide) => slide.kind === kind) || catalogue.blankSlide(kind);
  const own = { ...base, id: id || base.id };
  return toElementSlide(own, { snapshot, slides: slides.length ? slides : template, ratio });
}

function newBlankSlide(id) {
  return { id: id || catalogue.newSlideId(), kind: 'blank', background: PAPER, elements: [] };
}

module.exports = {
  layoutElements, toElementSlide, ensureElements, buildDefaultSlides, buildDefaultSlide, newBlankSlide, hasElements, gridCells, photoCells, photoSlide,
  DEFAULT_ORDER, PROGRAM_GROUP,
};

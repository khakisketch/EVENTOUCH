'use strict';

// Shared by the report slides (commands/content-results.js) and the 전광판 장면 (screen-scenes.js):
// one validator for the numbers, colours and style of a free element, so both reject the same things.
// `opacity` is a scene-only style key (a shade over a photo), allowed by `{ opacity: true }`.

const slideCatalogue = require('../apps/web/lib/report-slides.cjs');
const { eulParticle } = require('../apps/web/lib/korean-particle.cjs');

const HEX_COLOR = /^#[0-9A-Fa-f]{6}$/;
const STYLE_KEYS = new Set(['size', 'weight', 'align', 'valign', 'color', 'fill', 'line', 'lineWidth', 'pad', 'italic', 'leading']);
const GEOMETRY_TOLERANCE = 0.011;

function elementNumber(ctx, value, low, high, field, label) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < low || value > high) {
    throw ctx.fail(400, `${label}${eulParticle(label)} ${low}~${high} 범위로 입력하세요`, field);
  }
  return Math.round(value * 100) / 100;
}

function elementColor(ctx, value, field, { none = false } = {}) {
  if (none && value === 'none') return 'none';
  if (typeof value !== 'string' || !HEX_COLOR.test(value)) throw ctx.fail(400, '색은 #RRGGBB 형식으로 입력하세요', field);
  return value.toUpperCase();
}

function elementStyle(ctx, value, at, { opacity = false } = {}) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw ctx.fail(400, '글꼴 설정을 확인하세요', at);
  if (Object.keys(value).some((key) => !STYLE_KEYS.has(key) && !(opacity && key === 'opacity'))) throw ctx.fail(400, '글꼴 설정에 알 수 없는 항목이 있습니다', at);
  const { FONT_SIZE, LEADING, WEIGHTS, ALIGNS, VALIGNS } = slideCatalogue;
  const out = {};
  if (value.size !== undefined) {
    if (!Number.isInteger(value.size) || value.size < FONT_SIZE.min || value.size > FONT_SIZE.max) {
      throw ctx.fail(400, `글자 크기는 ${FONT_SIZE.min}~${FONT_SIZE.max} 사이 정수로 입력하세요`, `${at}.size`);
    }
    out.size = value.size;
  }
  if (value.weight !== undefined) {
    if (!WEIGHTS.includes(value.weight)) throw ctx.fail(400, '글자 굵기를 확인하세요', `${at}.weight`);
    out.weight = value.weight;
  }
  if (value.align !== undefined) {
    if (!ALIGNS.includes(value.align)) throw ctx.fail(400, '가로 정렬을 확인하세요', `${at}.align`);
    out.align = value.align;
  }
  if (value.valign !== undefined) {
    if (!VALIGNS.includes(value.valign)) throw ctx.fail(400, '세로 정렬을 확인하세요', `${at}.valign`);
    out.valign = value.valign;
  }
  if (value.color !== undefined) out.color = elementColor(ctx, value.color, `${at}.color`);
  if (value.fill !== undefined) out.fill = elementColor(ctx, value.fill, `${at}.fill`, { none: true });
  if (value.line !== undefined) out.line = elementColor(ctx, value.line, `${at}.line`, { none: true });
  if (value.lineWidth !== undefined) out.lineWidth = elementNumber(ctx, value.lineWidth, 0, 12, `${at}.lineWidth`, '테두리 두께');
  if (value.pad !== undefined) out.pad = elementNumber(ctx, value.pad, 0, 80, `${at}.pad`, '안쪽 여백');
  if (value.leading !== undefined) out.leading = elementNumber(ctx, value.leading, LEADING.min, LEADING.max, `${at}.leading`, '줄 간격');
  if (opacity && value.opacity !== undefined) out.opacity = elementNumber(ctx, value.opacity, 0.05, 1, `${at}.opacity`, '투명도');
  if (value.italic !== undefined) {
    if (typeof value.italic !== 'boolean') throw ctx.fail(400, '기울임 설정을 확인하세요', `${at}.italic`);
    out.italic = value.italic;
  }
  return out;
}

// 사진 칸 안에서 보일 곳(apps/web/lib/photo-focus.ts). 없으면 가운데다.
function elementFocus(ctx, value, at) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some((key) => !['x', 'y', 'zoom'].includes(key))) {
    throw ctx.fail(400, '사진이 보일 곳을 확인하세요', at);
  }
  return {
    x: elementNumber(ctx, value.x, 0, 100, `${at}.x`, '사진의 가로 자리'),
    y: elementNumber(ctx, value.y, 0, 100, `${at}.y`, '사진의 세로 자리'),
    zoom: elementNumber(ctx, value.zoom, 1, slideCatalogue.PHOTO_ZOOM_MAX, `${at}.zoom`, '사진 크기'),
  };
}

module.exports = { HEX_COLOR, STYLE_KEYS, GEOMETRY_TOLERANCE, elementNumber, elementColor, elementStyle, elementFocus };

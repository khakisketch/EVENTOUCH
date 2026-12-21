'use strict';

// 이벤트 라이브 화면 꾸미기: 행사 기본 한 벌(default)과 프로그램(모듈)별 덮어쓰기(programs[moduleId]).
// 값은 모두 선택 사항이고 빈 값은 "원래 화면"이다. 예전 럭키드로우 스타일(drawStyle)과 퀴즈 색(quizConfig)은
// 그대로 두고, 화면이 새 값이 없는 칸에서만 예전 값을 쓴다(apps/web/lib/live-style.ts).

const TITLE_MAX = 40;
const GUIDE_MAX = 80;
const PROGRAMS_MAX = 100;
const COLOR = /^#[0-9a-fA-F]{6}$/;
const SHAPES = ['round', 'square'];
const COLOR_FIELDS = ['textColor', 'bgColor', 'accentColor'];
const IMAGE_FIELDS = ['logo', 'bgImage'];
const TEXT_FIELDS = { title: TITLE_MAX, guide: GUIDE_MAX };
const STYLE_FIELDS = [...Object.keys(TEXT_FIELDS), ...IMAGE_FIELDS, ...COLOR_FIELDS, 'cellShape'];

function object(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

function emptyStyle() {
  return { title: '', guide: '', logo: null, textColor: '', bgColor: '', bgImage: null, accentColor: '', cellShape: '' };
}

// 저장된 값을 안전한 모양으로(손상된 JSON도 빈 칸이 된다).
function storedStyle(value) {
  const source = object(value);
  const out = emptyStyle();
  for (const [key, max] of Object.entries(TEXT_FIELDS)) if (typeof source[key] === 'string') out[key] = source[key].trim().slice(0, max);
  for (const key of COLOR_FIELDS) if (typeof source[key] === 'string' && COLOR.test(source[key])) out[key] = source[key].toLowerCase();
  if (SHAPES.includes(source.cellShape)) out.cellShape = source.cellShape;
  for (const key of IMAGE_FIELDS) {
    const image = object(source[key]);
    if (typeof image.fileId === 'string' && image.fileId) out[key] = image;
  }
  return out;
}

function styleIsEmpty(style) {
  return STYLE_FIELDS.every((key) => !style[key]);
}

function storedLiveStyle(value) {
  const source = object(value);
  const programs = {};
  for (const [id, style] of Object.entries(object(source.programs)).slice(0, PROGRAMS_MAX)) {
    const kept = storedStyle(style);
    if (!styleIsEmpty(kept)) programs[id] = kept;
  }
  return {
    revision: Number.isSafeInteger(source.revision) && source.revision >= 0 ? source.revision : 0,
    default: storedStyle(source.default),
    programs,
  };
}

module.exports = { TITLE_MAX, GUIDE_MAX, PROGRAMS_MAX, COLOR, SHAPES, COLOR_FIELDS, IMAGE_FIELDS, TEXT_FIELDS, STYLE_FIELDS, emptyStyle, storedStyle, styleIsEmpty, storedLiveStyle };

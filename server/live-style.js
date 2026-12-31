'use strict';

// 이벤트 라이브 화면 꾸미기: 행사 기본 한 벌(default)과 이벤트마다의 덮어쓰기(programs[이름표]).
// 이름표는 모듈이면 그 id, 룰렛은 roulette(예전 자리) · roulette:<id>, 퀴즈 묶음은 quizSet:<id>(묶음이 없으면 quizAll), 여러 개 고르는 투표는 teamVote다.
// 룰렛은 참가자 휴대폰에서도 같은 값을 쓰고, 돌림판 색(wheelColors)과 버튼 글(button)을 더 가진다.
// 값은 모두 선택 사항이고 빈 값은 "원래 화면"이다. 예전 럭키드로우 스타일(drawStyle)과 퀴즈 색(quizConfig)은
// 그대로 두고, 화면이 새 값이 없는 칸에서만 예전 값을 쓴다(apps/web/lib/live-style.ts).

const { madeWheels } = require('./roulette-wheels');

const TITLE_MAX = 40;
const GUIDE_MAX = 80;
const BUTTON_MAX = 8;
const WHEEL_COLORS_MAX = 6;
const PROGRAMS_MAX = 100;
const COLOR = /^#[0-9a-fA-F]{6}$/;
const SHAPES = ['round', 'square'];
const COLOR_FIELDS = ['textColor', 'bgColor', 'accentColor'];
const IMAGE_FIELDS = ['logo', 'bgImage'];
const TEXT_FIELDS = { title: TITLE_MAX, guide: GUIDE_MAX, button: BUTTON_MAX };
const WHEEL_FIELDS = ['button', 'wheelColors'];
const STYLE_FIELDS = [...Object.keys(TEXT_FIELDS), ...IMAGE_FIELDS, ...COLOR_FIELDS, 'cellShape', 'wheelColors'];

function object(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}
const list = (value) => (Array.isArray(value) ? value : []);

/** 돌림판 칸을 차례로 칠할 색 두 개에서 여섯 개. 맞지 않으면 null. */
function wheelColorsOf(value) {
  const colors = list(value);
  return colors.length >= 2 && colors.length <= WHEEL_COLORS_MAX && colors.every((color) => typeof color === 'string' && COLOR.test(color)) ? colors.map((color) => color.toLowerCase()) : null;
}

const wheelTarget = (id) => (id ? `roulette:${id}` : 'roulette');
const isWheelTarget = (target) => target === 'roulette' || target.startsWith('roulette:');

/** 지금 이 행사에서 따로 꾸밀 수 있는 이름표 전부. */
function styleTargets(workspace) {
  const source = object(workspace);
  const modules = list(source.modules).filter((item) => item && item.id);
  return new Set([
    ...modules.map((item) => item.id),
    ...madeWheels(source).map((wheel) => wheelTarget(wheel.id)),
    ...list(source.quizSets).filter((set) => set && set.id).map((set) => `quizSet:${set.id}`),
    ...(modules.some((item) => item.type === 'quiz') ? ['quizAll'] : []),
    ...(list(source.teams).length ? ['teamVote'] : []),
  ]);
}

/** 이벤트를 지우면 그 꾸미기도 함께 지운다. */
function pruneLiveStyle(workspace) {
  const programs = object(object(workspace && workspace.liveStyle).programs);
  const targets = styleTargets(workspace);
  for (const id of Object.keys(programs)) if (!targets.has(id)) delete programs[id];
}

function emptyStyle() {
  return { title: '', guide: '', button: '', logo: null, textColor: '', bgColor: '', bgImage: null, accentColor: '', cellShape: '', wheelColors: null };
}

// 저장된 값을 안전한 모양으로(손상된 JSON도 빈 칸이 된다).
function storedStyle(value) {
  const source = object(value);
  const out = emptyStyle();
  for (const [key, max] of Object.entries(TEXT_FIELDS)) if (typeof source[key] === 'string') out[key] = Array.from(source[key].trim()).slice(0, max).join('');
  for (const key of COLOR_FIELDS) if (typeof source[key] === 'string' && COLOR.test(source[key])) out[key] = source[key].toLowerCase();
  if (SHAPES.includes(source.cellShape)) out.cellShape = source.cellShape;
  out.wheelColors = wheelColorsOf(source.wheelColors);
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

module.exports = {
  PROGRAMS_MAX, COLOR, SHAPES, COLOR_FIELDS, IMAGE_FIELDS, TEXT_FIELDS, WHEEL_FIELDS,
  wheelColorsOf, wheelTarget, isWheelTarget, styleTargets, pruneLiveStyle, emptyStyle, storedStyle, styleIsEmpty, storedLiveStyle,
};

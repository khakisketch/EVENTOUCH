'use strict';

// 도형(owner 2026-12-29 "원 사각형 말고 다른 도형도"). 전광판 장면과 보고서가 같이 쓴다: 서버는 이름만 검사하고,
// 화면과 「파일로 저장」은 같은 선(100 x 100 칸)을 상자 크기에 맞춰 늘려 그린다.
// path가 없는 것(사각형·둥근 사각형·원)은 CSS로 그린다: 길게 늘려도 모서리가 찌그러지지 않는다.
// size는 처음 놓을 때의 크기(px, 슬라이드 1280칸 기준). 별과 원이 납작하게 놓이지 않게 한다.

const CATALOGUE = Object.freeze([
  { id: 'rect', name: '사각형', size: [256, 144] },
  { id: 'round', name: '둥근 사각형', size: [256, 144] },
  { id: 'ellipse', name: '원', size: [216, 216] },
  { id: 'triangle', name: '삼각형', size: [240, 208], path: 'M50 0L100 100H0Z' },
  { id: 'diamond', name: '마름모', size: [216, 216], path: 'M50 0L100 50L50 100L0 50Z' },
  { id: 'hexagon', name: '육각형', size: [248, 216], path: 'M25 0H75L100 50L75 100H25L0 50Z' },
  { id: 'star', name: '별', size: [224, 214], path: 'M50 0L63 36.5L100 38.2L71 62.5L80.9 100L50 78.5L19.1 100L29 62.5L0 38.2L37 36.5Z' },
  { id: 'heart', name: '하트', size: [224, 208], path: 'M50 100C18 72 0 53 0 29C0 11 12 0 27 0C37 0 46 6 50 16C54 6 63 0 73 0C88 0 100 11 100 29C100 53 82 72 50 100Z' },
  { id: 'bubble', name: '말풍선', size: [320, 200], path: 'M8 0H92Q100 0 100 12V66Q100 78 92 78H40L20 100L23 78H8Q0 78 0 66V12Q0 0 8 0Z' },
  { id: 'arrow-right', name: '오른쪽 화살표', size: [280, 160], path: 'M0 28H58V0L100 50L58 100V72H0Z' },
  { id: 'arrow-left', name: '왼쪽 화살표', size: [280, 160], path: 'M100 28H42V0L0 50L42 100V72H100Z' },
]);

const SHAPES = Object.freeze(CATALOGUE.map((item) => item.id));
const SHAPE_NAMES = Object.freeze(Object.fromEntries(CATALOGUE.map((item) => [item.id, item.name])));
const SHAPE_PATHS = Object.freeze(Object.fromEntries(CATALOGUE.flatMap((item) => (item.path ? [[item.id, item.path]] : []))));
/** 둥근 사각형의 모서리(px). 원은 50%. */
const ROUND_CORNER = 32;

// 「도형 넣기」에서 고르는 것. 선은 얇은 사각형이라 저장되는 종류를 늘리지 않는다.
const SHAPE_CHOICES = Object.freeze([
  ...CATALOGUE.map((item) => ({ key: item.id, name: item.name, shape: item.id, size: item.size })),
  { key: 'line', name: '선', shape: 'rect', size: [512, 8] },
]);

/** 고른 도형을 슬라이드 가운데에 놓을 자리(%). */
function shapeBox(key, canvas) {
  const choice = SHAPE_CHOICES.find((item) => item.key === key) || SHAPE_CHOICES[0];
  const w = Math.round((choice.size[0] / canvas.width) * 10000) / 100;
  const h = Math.max(1, Math.round((choice.size[1] / canvas.height) * 10000) / 100);
  return { shape: choice.shape, w, h, x: Math.round((100 - w) * 50) / 100, y: Math.round((100 - h) * 50) / 100 };
}

module.exports = { SHAPES, SHAPE_NAMES, SHAPE_PATHS, SHAPE_CHOICES, ROUND_CORNER, shapeBox };

'use strict';

// 글상자가 글에 맞춰 스스로 늘고 준다(owner 2026-12-29 "텍스트 박스가 자동적으로 늘었으면"). DOM 없이 자리만 계산하고,
// 글이 차지하는 크기는 부르는 쪽이 재서 준다(reports/use-text-fit.ts). 전광판 장면과 보고서 편집기가 같이 쓴다.
//
// - 새 글상자처럼 폭이 글과 딱 맞는 상자는 폭도 글을 따라간다. 화면 가장자리에 닿으면 그때 줄을 바꾼다.
// - 손으로 폭을 정한 상자는 그 폭을 지키고 높이만 글을 따라간다.
// - 손으로 높이를 넉넉히 둔 상자는 글이 넘칠 때만 커지고, 글이 줄면 정해 둔 높이로 돌아온다.
// - 정렬한 쪽 가장자리는 움직이지 않는다: 글자가 있던 자리에서 늘어난다.

const { clampRect } = require('./report-slide-model.cjs');

const EDGE = 4; // 스스로 넓어질 때 화면 가장자리에 남기는 여백(%)
const SLACK = 2; // 재는 것과 그리는 것 사이의 반올림(px)
const LEAST = 3; // 한 글자여도 잡을 수 있는 폭(%)

const up = (value) => Math.ceil(value * 100 - 1e-6) / 100;

/** 정렬한 쪽을 붙들고 스스로 넓어질 수 있는 가장 큰 폭(%). */
function widest(box) {
  const right = 100 - EDGE;
  if (box.align === 'right') return Math.max(box.w, box.x + box.w - EDGE);
  if (box.align === 'center') {
    const middle = box.x + box.w / 2;
    return Math.max(box.w, 2 * Math.min(middle - EDGE, right - middle));
  }
  return Math.max(box.w, right - box.x);
}

function textWidth(box, canvas, measure) {
  return up(Math.max(LEAST, Math.min(widest(box), ((measure(null).width + SLACK) / canvas.width) * 100)));
}

function textHeight(w, canvas, measure) {
  return up((measure((w / 100) * canvas.width).height / canvas.height) * 100);
}

/** 고치기 시작할 때의 상자: 폭과 높이가 글을 따라가던 것인지 기억한다. */
function startBox(box, canvas, measure) {
  return {
    x: box.x, y: box.y, w: box.w, h: box.h, align: box.align, valign: box.valign,
    wide: Math.abs(box.w - textWidth(box, canvas, measure)) <= 0.2,
    floor: Math.abs(box.h - textHeight(box.w, canvas, measure)) <= 0.4 ? 0 : box.h,
  };
}

/** 글이나 글자 크기가 바뀐 뒤의 자리. over: 글이 화면보다 길다. */
function fitBox(base, canvas, measure) {
  const w = base.wide ? textWidth(base, canvas, measure) : base.w;
  const need = textHeight(w, canvas, measure);
  const h = Math.min(100, Math.max(base.floor, need));
  const x = base.align === 'right' ? base.x + base.w - w : base.align === 'center' ? base.x + (base.w - w) / 2 : base.x;
  const y = base.valign === 'bottom' ? base.y + base.h - h : base.valign === 'middle' ? base.y + (base.h - h) / 2 : base.y;
  return { ...clampRect({ x, y, w, h }), over: need > 100 };
}

/** 끌거나 숫자로 크기를 바꿀 때: 글보다 작아지지 않는다. 잡은 모서리의 맞은편은 움직이지 않는다. */
function holdBox(rect, handle, canvas, measure, leastWidth) {
  const w = Math.min(100, Math.max(rect.w, leastWidth));
  const h = Math.min(100, Math.max(rect.h, textHeight(w, canvas, measure)));
  const x = handle === 'nw' || handle === 'sw' ? rect.x + rect.w - w : rect.x;
  const y = handle === 'nw' || handle === 'ne' ? rect.y + rect.h - h : rect.y;
  return clampRect({ x, y, w, h });
}

module.exports = { EDGE, startBox, fitBox, holdBox };

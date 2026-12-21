'use strict';

// 2026-12-22 owner: 전광판 장면을 PPT처럼. A scene is one 16:9 slide of free elements — the
// same element model as the report slides (report-slides.cjs / report-slide-model.cjs: percent
// geometry, z order, style) plus one scene-only kind, `live`, for what the screen fills in by
// itself (참가자 QR, 현재 시간, 장소 이름, 행사 로고).
//
// The four fixed shapes (환영/공지/일정·휴식/이미지 전체) are only the START FRAMES now: picking
// one lays out its elements. A scene saved before this decision (fixed fields: template, title,
// body, image, show) is converted on read by `legacyElements`, so it looks the same and nothing
// has to be migrated. One module for the server (validation, projection) and the web (editor,
// big screen), so the conversion exists once.

const MAX_SCENE_ELEMENTS = 40;
const SCENE_TEXT_MAX = 500;
const SCENE_NAME_MAX = 60;
const LIVE_KINDS = Object.freeze(['qr', 'clock', 'venue', 'logo']);
const LIVE_LABELS = Object.freeze({ qr: '참가자 QR', clock: '현재 시간', venue: '장소 이름', logo: '행사 로고' });
const SCENE_ELEMENT_KINDS = Object.freeze(['text', 'image', 'shape', 'live']);
const START_FRAMES = Object.freeze(['welcome', 'notice', 'break', 'image']);
const START_FRAME_LABELS = Object.freeze({ welcome: '환영 인사', notice: '안내 공지', break: '일정·휴식', image: '이미지 전체' });
const START_FRAME_HINTS = Object.freeze({
  welcome: '큰 인사말과 한두 줄 안내, 참가 QR을 함께 보여 줍니다.',
  notice: '와이파이 안내처럼 알려 줄 내용을 크게 보여 줍니다.',
  break: '쉬는 시간과 다음 일정을 현재 시간과 함께 보여 줍니다.',
  image: '그림 한 장을 화면 가득 보여 주고, 글은 아래에 덧붙입니다.',
});
const DEFAULT_BACKGROUND = '#1b2a4a';
const WHITE = '#FFFFFF';
const DARK = '#262626';

// Same rule as the old stage: a light background reads with dark ink, everything else with white.
function inkFor(background) {
  if (typeof background !== 'string' || !/^#[0-9a-f]{6}$/i.test(background)) return 'light';
  const channel = (offset) => {
    const value = parseInt(background.slice(offset, offset + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
  return luminance > 0.4 ? 'dark' : 'light';
}

function codePoints(text) {
  return Array.from(String(text || '')).length;
}

// Title size in px of the 1280 x 720 canvas (the old stage used 9/7/5.4/4.2 cqw of 1280).
function titleSize(title, full) {
  if (full) return 59;
  const length = codePoints(title);
  return length <= 14 ? 115 : length <= 28 ? 90 : length <= 44 ? 69 : 54;
}

function builder() {
  const elements = [];
  return {
    elements,
    add(kind, rect, extra) {
      const [x, y, w, h] = rect;
      elements.push({ id: `el-${elements.length + 1}`, kind, x, y, w, h, z: elements.length, ...extra });
    },
  };
}

// The elements a fixed-field scene shows. `scene` = { template, title, body, background, image, show }.
// `placeholder` keeps an empty photo frame for a new 이미지 전체 scene.
function legacyElements(scene, { placeholder = false } = {}) {
  const { template = 'welcome', title = '', body = '', background = DEFAULT_BACKGROUND, image = null, show = {} } = scene || {};
  const full = template === 'image';
  const hasImage = Boolean(image && image.fileId);
  const ink = hasImage || (full && placeholder) ? WHITE : inkFor(background) === 'dark' ? DARK : WHITE;
  const b = builder();
  if (hasImage) {
    b.add('image', [0, 0, 100, 100], { imageRef: { ...image }, fit: 'cover', label: '배경 사진', alt: '' });
    b.add('shape', full ? [0, 45, 100, 55] : [0, 0, 100, 100], { shape: 'rect', style: { fill: '#111111', opacity: full ? 0.6 : 0.52, lineWidth: 0 } });
  } else if (full && placeholder) {
    b.add('image', [0, 0, 100, 100], { imageRef: null, fit: 'cover', label: '사진 넣기', alt: '' });
  }
  if (show.logo) b.add('live', [5, 4, 20, 10], { live: 'logo' });
  if (show.clock) b.add('live', [65, 4, 30, 10], { live: 'clock', style: { size: 44, weight: 800, color: ink, align: 'right' } });
  const titleStyle = { size: titleSize(title, full), weight: 800, color: ink, align: 'left', valign: full ? 'bottom' : 'bottom' };
  if (title || placeholder) {
    if (full) b.add('text', [5, 62, 90, 16], { text: title, style: titleStyle });
    else b.add('text', [5, 20, 90, 32], { text: title, style: titleStyle });
  }
  if (body || placeholder) {
    const bodyStyle = { size: codePoints(body) > 140 ? 31 : 41, weight: 400, color: ink, align: 'left', valign: 'top' };
    if (full) b.add('text', [5, 79, 70, 10], { text: body, style: bodyStyle });
    else b.add('text', [5, 54, 70, 28], { text: body, style: bodyStyle });
  }
  if (show.venue) b.add('live', [5, 88, 55, 8], { live: 'venue', style: { size: 33, weight: 700, color: ink, align: 'left' } });
  if (show.qr) b.add('live', [83, 70, 12, 21.33], { live: 'qr', style: { fill: WHITE, pad: 12 } });
  return b.elements;
}

const START_CONTENT = Object.freeze({
  welcome: { title: '환영합니다', body: '오늘 하루 즐겁게 보내세요', show: { logo: true, qr: true } },
  notice: { title: '안내 말씀드립니다', body: '와이파이 이름 EVENT-GUEST · 비밀번호 1234', show: {} },
  break: { title: '잠시 쉬어 갑니다', body: '다음 순서가 곧 시작됩니다', show: { clock: true } },
  image: { title: '', body: '', show: {} },
});

// A new scene from a start frame: { name, background, elements }.
function startFrame(template) {
  const kind = START_FRAMES.includes(template) ? template : 'welcome';
  const content = START_CONTENT[kind];
  const scene = { template: kind, title: content.title, body: content.body, background: DEFAULT_BACKGROUND, image: null, show: content.show };
  return { template: kind, background: DEFAULT_BACKGROUND, elements: legacyElements(scene, { placeholder: kind === 'image' }) };
}

// An empty scene: no elements, the default background.
function blankScene() {
  return { template: 'blank', background: DEFAULT_BACKGROUND, elements: [] };
}

// The name shown in lists: the given one, else the first text of the scene.
function sceneName(name, elements) {
  const given = String(name || '').trim();
  if (given) return Array.from(given).slice(0, SCENE_NAME_MAX).join('');
  for (const element of elements || []) {
    if (element.kind === 'text') {
      const text = String(element.text || '').replace(/\s+/g, ' ').trim();
      if (text) return Array.from(text).slice(0, SCENE_NAME_MAX).join('');
    }
  }
  return '';
}

module.exports = {
  MAX_SCENE_ELEMENTS, SCENE_TEXT_MAX, SCENE_NAME_MAX, LIVE_KINDS, LIVE_LABELS, SCENE_ELEMENT_KINDS,
  START_FRAMES, START_FRAME_LABELS, START_FRAME_HINTS, DEFAULT_BACKGROUND,
  inkFor, legacyElements, startFrame, blankScene, sceneName,
};

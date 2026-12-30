'use strict';

// 전광판 장면: 운영자가 정해진 모양(환영 인사·안내 공지·일정/휴식·이미지 전체)을 고르고 칸을 채워 만든 화면.
// workspace.screenScenes 에 저장하고, 대형 화면에 올린 장면 한 개만 공개 투영에 싣는다(public-events.js).
// 장면마다 revision 이 있어 저장·삭제는 확인한 revision 이 같을 때만 적용한다.

const sceneElements = require('../apps/web/lib/scene-elements.cjs');
const catalogue = require('../apps/web/lib/report-slides.cjs');
const rules = require('./slide-element-rules');

// 시작 틀 4가지 + 빈 장면. 모양은 장면을 만들 때 깔리는 요소의 출발점일 뿐이고, 저장한 뒤에는 요소가 정본이다.
const LEGACY_TEMPLATES = ['welcome', 'notice', 'break', 'image'];
const TEMPLATES = [...LEGACY_TEMPLATES, 'blank'];
const TEMPLATE_LABELS = { welcome: '환영 인사', notice: '안내 공지', break: '일정·휴식', image: '이미지 전체', blank: '빈 장면' };
const SCENES_MAX = 100;
const TITLE_MAX = 60;
const BODY_MAX = 300;
const COLOR = /^#[0-9a-fA-F]{6}$/;
const DEFAULT_BACKGROUND = '#1b2a4a';
const TOGGLES = ['logo', 'qr', 'clock', 'venue'];

function object(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

function storedShow(value) {
  const source = object(value);
  return Object.fromEntries(TOGGLES.map((key) => [key, source[key] === true]));
}

const ELEMENT_KEYS = new Set(['id', 'kind', 'x', 'y', 'w', 'h', 'z', 'text', 'style', 'imageRef', 'fit', 'focus', 'label', 'alt', 'shape', 'live']);
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const IMAGE_MAX_BYTES = 499999;

// 저장된 요소 목록을 읽을 때의 방어선: 쓰는 쪽(normalizeSceneElements)이 이미 검증했으므로 깨진 항목만 걸러 낸다.
function storedElements(value) {
  const out = [];
  for (const raw of (Array.isArray(value) ? value : []).slice(0, sceneElements.MAX_SCENE_ELEMENTS)) {
    const el = object(raw);
    if (typeof el.id !== 'string' || !el.id || !sceneElements.SCENE_ELEMENT_KINDS.includes(el.kind)) continue;
    if (['x', 'y', 'w', 'h'].some((key) => typeof el[key] !== 'number' || !Number.isFinite(el[key]))) continue;
    if (el.kind === 'live' && !sceneElements.LIVE_KINDS.includes(el.live)) continue;
    out.push(Object.fromEntries(Object.entries(el).filter(([key]) => ELEMENT_KEYS.has(key))));
  }
  return out;
}

// 저장된 값 하나를 안전한 모양으로. 알 수 없는 모양이면 null.
// 요소(elements)가 저장돼 있으면 그대로, 고정 칸으로 저장된 옛 장면은 같은 모습의 요소로 바꿔 돌려준다(free=false).
function storedScene(value) {
  const source = object(value);
  if (typeof source.id !== 'string' || !source.id || !TEMPLATES.includes(source.template)) return null;
  const image = object(source.image);
  const free = Array.isArray(source.elements);
  const scene = {
    id: source.id,
    template: source.template,
    title: typeof source.title === 'string' ? source.title.slice(0, TITLE_MAX) : '',
    body: typeof source.body === 'string' ? source.body.slice(0, BODY_MAX) : '',
    background: typeof source.background === 'string' && COLOR.test(source.background) ? source.background.toLowerCase() : DEFAULT_BACKGROUND,
    image: typeof image.fileId === 'string' && image.fileId ? image : null,
    show: storedShow(source.show),
  };
  return {
    ...scene,
    free,
    elements: free ? storedElements(source.elements) : sceneElements.legacyElements(scene),
    revision: Number.isSafeInteger(source.revision) && source.revision >= 0 ? source.revision : 1,
    updatedAt: typeof source.updatedAt === 'string' ? source.updatedAt : '',
  };
}

function storedScenes(value) {
  return (Array.isArray(value) ? value : []).map(storedScene).filter(Boolean).slice(0, SCENES_MAX);
}

// 저장 요청의 요소 배열 검증. 엄격하게: 모르는 항목·긴 글·밖으로 나가는 상자·다른 행사의 이미지는 고치지 않고 거절한다.
async function normalizeSceneElements(ctx, value) {
  const { SHAPES, FITS, MIN_BOX_PCT, ID_MAX, ALT_MAX } = catalogue;
  const { MAX_SCENE_ELEMENTS, SCENE_TEXT_MAX, SCENE_ELEMENT_KINDS, LIVE_KINDS } = sceneElements;
  if (!Array.isArray(value) || value.length > MAX_SCENE_ELEMENTS) {
    throw ctx.fail(400, `한 장면에는 요소를 ${MAX_SCENE_ELEMENTS}개까지 넣을 수 있습니다`, 'elements');
  }
  const ids = new Set();
  const resolved = new Map();
  const out = [];
  for (const [index, raw] of value.entries()) {
    const where = `elements[${index}]`;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw ctx.fail(400, '장면 요소를 확인하세요', where);
    if (Object.keys(raw).some((key) => !ELEMENT_KEYS.has(key))) throw ctx.fail(400, '장면 요소에 알 수 없는 항목이 있습니다', where);
    if (typeof raw.id !== 'string' || !/^[A-Za-z0-9_-]{1,40}$/.test(raw.id) || raw.id.length > ID_MAX || ids.has(raw.id)) {
      throw ctx.fail(400, '요소 번호표를 확인하세요', `${where}.id`);
    }
    ids.add(raw.id);
    if (typeof raw.kind !== 'string' || !SCENE_ELEMENT_KINDS.includes(raw.kind)) throw ctx.fail(400, '요소 종류를 확인하세요', `${where}.kind`);
    const element = { id: raw.id, kind: raw.kind };
    element.x = rules.elementNumber(ctx, raw.x, 0, 100, `${where}.x`, '가로 위치');
    element.y = rules.elementNumber(ctx, raw.y, 0, 100, `${where}.y`, '세로 위치');
    element.w = rules.elementNumber(ctx, raw.w, MIN_BOX_PCT, 100, `${where}.w`, '너비');
    element.h = rules.elementNumber(ctx, raw.h, MIN_BOX_PCT, 100, `${where}.h`, '높이');
    if (element.x + element.w > 100 + rules.GEOMETRY_TOLERANCE || element.y + element.h > 100 + rules.GEOMETRY_TOLERANCE) {
      throw ctx.fail(400, '요소가 장면 밖으로 나갑니다', where);
    }
    if (!Number.isInteger(raw.z) || raw.z < 0 || raw.z > 9999) throw ctx.fail(400, '요소 순서를 확인하세요', `${where}.z`);
    element.z = raw.z;
    if (raw.style !== undefined) element.style = rules.elementStyle(ctx, raw.style, `${where}.style`, { opacity: true });
    const foreign = (keys, message) => { if (keys.some((key) => raw[key] !== undefined)) throw ctx.fail(400, message, where); };
    if (raw.kind === 'text') {
      foreign(['imageRef', 'fit', 'focus', 'shape', 'alt', 'live', 'label'], '글상자에는 사진 항목을 넣을 수 없습니다');
      const text = raw.text === undefined ? '' : raw.text;
      if (typeof text !== 'string') throw ctx.fail(400, '글상자 내용을 확인하세요', `${where}.text`);
      if (Array.from(text).length > SCENE_TEXT_MAX) throw ctx.fail(400, `글상자 내용은 ${SCENE_TEXT_MAX}자까지 쓸 수 있습니다`, `${where}.text`);
      element.text = text.replace(/\r\n?/g, '\n');
    } else if (raw.kind === 'image') {
      foreign(['text', 'shape', 'live'], '사진에는 글 항목을 넣을 수 없습니다');
      if (raw.fit !== undefined && !FITS.includes(raw.fit)) throw ctx.fail(400, '사진 맞춤을 확인하세요', `${where}.fit`);
      element.fit = raw.fit === undefined ? 'cover' : raw.fit;
      if (raw.focus !== undefined) element.focus = rules.elementFocus(ctx, raw.focus, `${where}.focus`);
      for (const [key, max, label] of [['label', 60, '사진 이름'], ['alt', ALT_MAX, '사진 설명']]) {
        if (raw[key] === undefined) continue;
        if (typeof raw[key] !== 'string' || Array.from(raw[key]).length > max) throw ctx.fail(400, `${label}은 ${max}자 이하로 입력하세요`, `${where}.${key}`);
        element[key] = raw[key];
      }
      const ref = raw.imageRef;
      if (ref === undefined || ref === null) {
        element.imageRef = null;
      } else {
        const fileId = typeof ref === 'object' && !Array.isArray(ref) && typeof ref.fileId === 'string' ? ref.fileId : '';
        if (!fileId || fileId.length > 160) throw ctx.fail(400, '장면 이미지를 확인하세요', `${where}.imageRef`);
        if (!resolved.has(fileId)) {
          try {
            resolved.set(fileId, await ctx.resolveFile({ fileId }, { eventId: ctx.event.id, contentTypes: IMAGE_TYPES, maxBytes: IMAGE_MAX_BYTES, operatorOnly: true }));
          } catch (error) {
            if (error && error.status) throw ctx.fail(400, '이 행사에 올린 이미지만 장면에 넣을 수 있습니다', `${where}.imageRef`);
            throw error;
          }
        }
        element.imageRef = { ...resolved.get(fileId) };
      }
    } else if (raw.kind === 'shape') {
      foreign(['text', 'imageRef', 'fit', 'focus', 'alt', 'live', 'label'], '도형에는 글이나 사진을 넣을 수 없습니다');
      if (raw.shape !== undefined && !SHAPES.includes(raw.shape)) throw ctx.fail(400, '도형 모양을 확인하세요', `${where}.shape`);
      element.shape = raw.shape === undefined ? 'rect' : raw.shape;
    } else {
      foreign(['text', 'imageRef', 'fit', 'focus', 'alt', 'shape', 'label'], '자동으로 채우는 요소에는 글이나 사진을 넣을 수 없습니다');
      if (!LIVE_KINDS.includes(raw.live)) throw ctx.fail(400, '자동으로 채우는 요소 종류를 확인하세요', `${where}.live`);
      element.live = raw.live;
    }
    out.push(element);
  }
  return out;
}

module.exports = { normalizeSceneElements, storedElements, LEGACY_TEMPLATES, TEMPLATES, TEMPLATE_LABELS, SCENES_MAX, TITLE_MAX, BODY_MAX, DEFAULT_BACKGROUND, TOGGLES, COLOR, storedScene, storedScenes };

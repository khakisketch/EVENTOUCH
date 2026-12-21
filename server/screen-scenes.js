'use strict';

// 전광판 장면: 운영자가 정해진 모양(환영 인사·안내 공지·일정/휴식·이미지 전체)을 고르고 칸을 채워 만든 화면.
// workspace.screenScenes 에 저장하고, 대형 화면에 올린 장면 한 개만 공개 투영에 싣는다(public-events.js).
// 장면마다 revision 이 있어 저장·삭제는 확인한 revision 이 같을 때만 적용한다.

const TEMPLATES = ['welcome', 'notice', 'break', 'image'];
const TEMPLATE_LABELS = { welcome: '환영 인사', notice: '안내 공지', break: '일정·휴식', image: '이미지 전체' };
const SCENES_MAX = 30;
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

// 저장된 값 하나를 안전한 모양으로. 알 수 없는 모양이면 null.
function storedScene(value) {
  const source = object(value);
  if (typeof source.id !== 'string' || !source.id || !TEMPLATES.includes(source.template)) return null;
  const image = object(source.image);
  return {
    id: source.id,
    template: source.template,
    title: typeof source.title === 'string' ? source.title.slice(0, TITLE_MAX) : '',
    body: typeof source.body === 'string' ? source.body.slice(0, BODY_MAX) : '',
    background: typeof source.background === 'string' && COLOR.test(source.background) ? source.background.toLowerCase() : DEFAULT_BACKGROUND,
    image: typeof image.fileId === 'string' && image.fileId ? image : null,
    show: storedShow(source.show),
    revision: Number.isSafeInteger(source.revision) && source.revision >= 0 ? source.revision : 1,
    updatedAt: typeof source.updatedAt === 'string' ? source.updatedAt : '',
  };
}

function storedScenes(value) {
  return (Array.isArray(value) ? value : []).map(storedScene).filter(Boolean).slice(0, SCENES_MAX);
}

module.exports = { TEMPLATES, TEMPLATE_LABELS, SCENES_MAX, TITLE_MAX, BODY_MAX, DEFAULT_BACKGROUND, TOGGLES, COLOR, storedScene, storedScenes };

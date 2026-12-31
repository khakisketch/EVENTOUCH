'use strict';

// Slide-deck report catalogue (결과 보고서). One CommonJS module shared by the
// server command (validation + default deck) and the web (editor, viewer,
// print), so kinds, slot counts, field keys and default text exist once.
//
// 2026-12-21 owner: 보고서 전체 자유 편집. A stored slide is now
//   { id, kind, background?, elements: Element[] }
// Element = { id, kind: 'text'|'image'|'shape', x, y, w, h (percent of the slide),
//   z, text?, style?, imageRef?|asset?, fit?, focus?, label?, shape? } (report-slide-layout.cjs
// builds them from the templates below; the server validates them).
// The fixed-slot shape below (texts / images / captions / rows / reviewRows)
// is the TEMPLATE a deck starts from and what reports saved before this
// decision still hold; they are converted to elements on read.
//   { id, kind, texts: { [fieldKey]: string }, images: (ImageRef|null)[],
//     captions?: string[], rows?: string[][], reviewRows?: { [slideId]: [string, string] } }
// ImageRef = { fileId, name, width?, height? }.

const { SHAPES } = require('./slide-shapes.cjs');

const REPORT_BRAND_COLOR = '#E76D26';
const RATIOS = Object.freeze(['16:9', '4:3']);
const DEFAULT_RATIO = '16:9';
const MAX_SLIDES = 60;
const SHORT_MAX = 200;
const BOX_MAX = 2000;
// 길이로 자르다 이모지의 반쪽이 남으면 저장되지 않는다.
const cut = (text, max) => String(text || '').slice(0, max).replace(/[\ud800-\udbff]$/, '');
const CELL_MAX = 300;
const CAPTION_MAX = 60;
const ID_MAX = 40;

// Free-editing element bounds (shared by the editor and the server).
const MAX_ELEMENTS = 80;
// Whole deck: keeps one save well under the 1 MB command body. 2026-12-30: 1000 → 1500, so that the text of a 60-page PPT put into a report stays editable.
const MAX_DECK_ELEMENTS = 1500;
const ELEMENT_TEXT_MAX = 2000;
const ELEMENT_KINDS = Object.freeze(['text', 'image', 'shape']);
const FITS = Object.freeze(['cover', 'contain']);
// 칸 안에서 사진을 어디까지 키울 수 있는지(focus.zoom, lib/photo-focus.ts). 1은 칸을 꼭 채우는 크기다.
const PHOTO_ZOOM_MAX = 4;
const ALIGNS = Object.freeze(['left', 'center', 'right']);
const VALIGNS = Object.freeze(['top', 'middle', 'bottom']);
const WEIGHTS = Object.freeze([400, 700, 800]);
const FONT_SIZE = Object.freeze({ min: 6, max: 200, default: 15 });
// 줄 간격(글자 크기의 몇 배). 적지 않은 글상자는 default로 그린다(report-slide.module.css). 올린 PPT의 여러 줄 글만 제 간격을 갖고 온다.
const LEADING = Object.freeze({ min: 0.8, max: 3, default: 1.45 });
const MIN_BOX_PCT = 0.2;
const ASSET_URLS = Object.freeze({ 'mai-orange': '/report/mai-logo-orange.png', 'mai-white': '/report/mai-logo-white.png' });
const PALETTE = Object.freeze(['#262626', '#7F7F7F', '#404040', '#BFBFBF', '#F5F5F5', '#FFFFFF', '#E76D26', '#1F5FA8']);

// Logical canvas the slides are drawn on (CSS scales it to the container).
const CANVAS = Object.freeze({ '16:9': { width: 1280, height: 720 }, '4:3': { width: 1280, height: 960 } });
// @page sizes (A4 landscape width, height from the ratio).
const PAGE_SIZE = Object.freeze({ '16:9': '297mm 167.06mm', '4:3': '254mm 190.5mm' });

const PROGRAM_GROUP = '행사 프로그램 및 진행';

const field = (key, label, max, extra = {}) => ({ key, label, max, box: false, initial: '', ...extra });
const box = (key, label, initial = '') => field(key, label, BOX_MAX, { box: true, initial });
const OPS = (initial) => box('ops', '운영내용', initial);
const NOTES = () => box('notes', '주요사항');

const KINDS = Object.freeze({
  cover: {
    label: '표지', section: '', subtitle: '', description: '',
    fields: [field('title', '행사명', SHORT_MAX), field('date', '날짜', SHORT_MAX)],
    images: { max: 1, labels: ['고객사 로고'] },
  },
  overview: {
    label: '행사개요', section: '행사개요', subtitle: '', description: '',
    fields: [
      box('bullets', '개요 내용', '· '),
      field('infoTitle', 'Title', SHORT_MAX), field('infoDate', 'Date', SHORT_MAX), field('infoTime', 'Time', SHORT_MAX),
      field('infoVenue', 'Venue', SHORT_MAX), field('infoParticipant', 'Participant', SHORT_MAX),
      box('infoProgram', 'Program'),
    ],
    images: { max: 0 },
  },
  keyVisual: {
    label: '키 비주얼', section: '행사개요', subtitle: '키 비주얼', description: '행사 키 비주얼로 제작물 메인 시안입니다.',
    fields: [], images: { max: 2, labels: ['가로형 키 비주얼', '세로형 키 비주얼'] },
  },
  space: {
    label: '공간 구성', section: '행사개요', subtitle: '공간 구성', description: '행사장 현장 공간에 대한 구성 내용입니다.',
    fields: [], images: { max: 3, evidence: 'SPACE' },
  },
  stage: {
    label: '메인 무대', section: '연출 및 제작물 | 무대', subtitle: '메인 무대', description: '행사장 현장 공간에 대한 구성 내용입니다.',
    fields: [OPS('[무대]\n- \n\n[음향 / 특효]\n- '), NOTES()], images: { max: 4, evidence: 'STAGE' },
  },
  booth: {
    label: '진행본부 및 참가자 부스', section: '연출 및 제작물 | 참가자 부스', subtitle: '진행본부 및 참가자 부스',
    description: '운영진행본부와 참가자 부스 공간에 대한 구성 내용입니다.',
    fields: [OPS('[부스]\n- \n\n[제작물]\n- '), NOTES()], images: { max: 7, evidence: 'PARTICIPANT_BOOTH' },
  },
  direction: {
    label: '현장 연출', section: '연출 및 제작물 | 설치 제작물', subtitle: '현장 연출', description: '행사 현장에 연출 및 설치된 공간에 대한 내용입니다.',
    fields: [OPS(''), NOTES()], images: { max: 7, evidence: 'ONSITE_DIRECTION' },
  },
  prep: {
    label: '행사 준비', section: PROGRAM_GROUP, subtitle: '행사 준비', description: '행사와 관련된 사전 준비 작업물에 대한 내용입니다.',
    fields: [OPS(''), NOTES()], images: { max: 3, labels: ['행사 안내', '참가신청', '행사관련정보'] },
  },
  prepSetup: {
    label: '행사 준비(현장 세팅)', section: PROGRAM_GROUP, subtitle: '행사 준비', description: '행사와 관련된 사전 준비 작업물에 대한 내용입니다.',
    fields: [field('setupTime', '세팅 시간', SHORT_MAX), NOTES()],
    images: { max: 4, evidence: 'PRE_SETUP' },
    table: { rows: 7, header: ['구분', '진행 내용'] },
  },
  timetable: {
    label: '타임테이블', section: PROGRAM_GROUP, subtitle: '타임테이블', description: '행사 운영 시간 및 프로그램 안내 등이 포함된 타임테이블입니다.',
    fields: [], images: { max: 1, labels: ['타임테이블 이미지'] },
  },
  arrival: {
    label: '행사장 도착 및 등록', section: PROGRAM_GROUP, subtitle: '행사장 도착 및 등록',
    description: '참가자의 행사장 도착 및 등록데스크 운영에 대한 내용입니다.',
    fields: [OPS(''), NOTES()], images: { max: 3, evidence: 'ARRIVAL_REGISTRATION', captions: true },
  },
  program: {
    label: '프로그램', section: PROGRAM_GROUP, subtitle: '프로그램', description: '행사 프로그램 운영에 대한 내용입니다.',
    fields: [OPS(''), NOTES()], images: { max: 4, evidence: 'PROGRAM', captions: true },
  },
  awards: {
    label: '시상식', section: PROGRAM_GROUP, subtitle: '시상식', description: '행사 시상식 운영에 대한 내용입니다.',
    fields: [OPS(''), NOTES()], images: { max: 4, evidence: 'AWARDS', captions: true },
  },
  data: {
    label: '참가자 데이터', section: '결과 및 피드백', subtitle: '참가자 데이터', description: '행사 참가자에 대한 데이터 요약 내용입니다.',
    fields: [OPS('')], images: { max: 0 },
  },
  review: {
    label: '총평', section: '결과 및 피드백', subtitle: '총평', description: '행사 준비부터 마무리까지 진행 전반적인 부분에 대한 내용 요약입니다.',
    fields: [box('summary', '총평')], images: { max: 0 },
    review: { header: ['구분', '운영 결과', '평가 및 개선 방안'] },
  },
  back: {
    label: '뒤표지', section: '', subtitle: '', description: '', fields: [], images: { max: 0 },
  },
  // 2026-12-21 owner: 보고서 전체 자유 편집 — a slide the operator adds from nothing.
  blank: {
    label: '빈 슬라이드', section: '', subtitle: '', description: '', fields: [], images: { max: 0 },
  },
  // 2026-12-21 owner: 시안 08 슬라이드 추가 틀 — 사진과 글·사진 한 장·사진 두 장·마무리. 요소 배치만 있고 고정 칸은 없다.
  photoText: {
    label: '사진과 글', section: '', subtitle: '', description: '', fields: [], images: { max: 0 },
  },
  photoOne: {
    label: '사진 한 장', section: '', subtitle: '', description: '', fields: [], images: { max: 0 },
  },
  photoTwo: {
    label: '사진 두 장', section: '', subtitle: '', description: '', fields: [], images: { max: 0 },
  },
  closing: {
    label: '마무리', section: '', subtitle: '', description: '', fields: [], images: { max: 0 },
  },
});

const KIND_IDS = Object.freeze(Object.keys(KINDS));
// 「슬라이드 추가」 창에 보이는 틀 6종과 순서(시안 08).
const ADD_KINDS = Object.freeze(['blank', 'photoText', 'photoOne', 'photoTwo', 'cover', 'closing']);
const ADD_KIND_HINTS = Object.freeze({
  blank: '아무것도 없는 흰 쪽',
  photoText: '사진 한 장과 설명 글',
  photoOne: '사진 한 장을 크게',
  photoTwo: '사진 두 장을 나란히',
  cover: '행사 이름과 날짜',
  closing: '감사 인사로 끝내는 쪽',
});
// 사진 설명(대체 글) 최대 길이.
const ALT_MAX = 120;
const DEFAULT_ORDER = Object.freeze([
  'cover', 'overview', 'keyVisual', 'space', 'stage', 'booth', 'direction', 'prep', 'prepSetup',
  'timetable', 'arrival', 'program', 'awards', 'data', 'review', 'back',
]);
const EVIDENCE_KEYS = Object.freeze(['SPACE', 'STAGE', 'PARTICIPANT_BOOTH', 'ONSITE_DIRECTION', 'PRE_SETUP', 'ARRIVAL_REGISTRATION', 'PROGRAM', 'AWARDS']);

const SATISFACTION_LEVELS = Object.freeze([
  { key: 'veryGood', label: '매우 만족함' },
  { key: 'good', label: '다소 만족함' },
  { key: 'neutral', label: '만족하지도 불만족하지도 않음' },
  { key: 'bad', label: '다소 불만족' },
  { key: 'veryBad', label: '매우 불만족' },
]);

const BACK_COPY = Object.freeze({
  subtitle: '신뢰를 바탕으로 가치를 창출하며,\n정확한 분석과 진정성 있는 실천으로 늘 함께하겠습니다.',
});

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function randomPart() {
  return Math.random().toString(36).slice(2, 10);
}

function newSlideId() {
  return `slide-${Date.now().toString(36)}-${randomPart()}`;
}

function imageCount(kind) {
  return KINDS[kind] ? KINDS[kind].images.max : 0;
}

// Slide in the "행사 프로그램 및 진행" group: mirrored (구분) by the 총평 table.
function isProgramGroup(kind) {
  return Boolean(KINDS[kind]) && KINDS[kind].section === PROGRAM_GROUP;
}

function blankSlide(kind, id) {
  const def = KINDS[kind];
  if (!def) throw new Error(`unknown slide kind: ${kind}`);
  const slide = {
    id: id || newSlideId(),
    kind,
    texts: Object.fromEntries(def.fields.map((item) => [item.key, item.initial])),
    images: Array.from({ length: def.images.max }, () => null),
  };
  if (def.images.captions) slide.captions = Array.from({ length: def.images.max }, () => '');
  if (def.table) slide.rows = Array.from({ length: def.table.rows }, () => ['', '']);
  if (def.review) slide.reviewRows = {};
  return slide;
}

function imageRef(photo) {
  const image = photo && isRecord(photo.image) ? photo.image : photo;
  if (!image || typeof image.fileId !== 'string' || !image.fileId) return null;
  const ref = { fileId: image.fileId, name: typeof image.name === 'string' ? image.name : '' };
  if (Number.isFinite(image.width) && Number.isFinite(image.height) && image.width > 0 && image.height > 0) {
    ref.width = image.width;
    ref.height = image.height;
  }
  return ref;
}

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

// "2026-12-18" -> "2026년 12월 18일(금)"; anything else is shown as stored.
function formatKoreanDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value || ''));
  if (!match) return String(value || '');
  const [, year, month, day] = match;
  const weekday = WEEKDAYS[new Date(Date.UTC(Number(year), Number(month) - 1, Number(day))).getUTCDay()];
  return `${year}년 ${Number(month)}월 ${Number(day)}일(${weekday})`;
}

// Report creation instant -> "YYYY.MM.DD" in Korea time.
function formatDotDate(iso) {
  const time = Date.parse(String(iso || ''));
  if (!Number.isFinite(time)) return '';
  const date = new Date(time + 9 * 3600 * 1000);
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getUTCFullYear()}.${pad(date.getUTCMonth() + 1)}.${pad(date.getUTCDate())}`;
}

function snapshotEvidence(snapshot, section) {
  const evidence = snapshot && isRecord(snapshot.evidence) ? snapshot.evidence : null;
  const items = evidence && Array.isArray(evidence[section]) ? evidence[section] : [];
  return items.map(imageRef).filter(Boolean);
}

// Every ref frozen into a snapshot (used by the server to allow them in slides).
function snapshotEvidenceRefs(snapshot) {
  const map = new Map();
  for (const section of EVIDENCE_KEYS) {
    for (const ref of snapshotEvidence(snapshot, section)) if (!map.has(ref.fileId)) map.set(ref.fileId, ref);
  }
  return map;
}

function programNames(snapshot) {
  const listed = snapshot && Array.isArray(snapshot.programList) ? snapshot.programList : null;
  if (listed) return listed.map((item) => String(item || '')).filter(Boolean);
  const programs = snapshot && Array.isArray(snapshot.programs) ? snapshot.programs : [];
  return programs.map((item) => (isRecord(item) ? String(item.name || '') : '')).filter(Boolean);
}

function wholeCount(value) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

// Template deck (the old fixed-slot shape): text auto-filled from the frozen snapshot, images from the
// frozen evidence refs of each kind's section (first N, capped by the slot count).
function buildTemplateSlides(snapshot, { createdAt = '', eventName = '' } = {}) {
  const event = snapshot && isRecord(snapshot.event) ? snapshot.event : {};
  const metrics = snapshot && isRecord(snapshot.metrics) ? snapshot.metrics : {};
  const total = wholeCount(metrics.total);
  return DEFAULT_ORDER.map((kind) => {
    const slide = blankSlide(kind, `slide-${kind}`);
    const def = KINDS[kind];
    if (def.images.evidence) {
      const refs = snapshotEvidence(snapshot, def.images.evidence).slice(0, def.images.max);
      refs.forEach((ref, index) => { slide.images[index] = ref; });
    }
    if (kind === 'cover') {
      slide.texts.title = cut(event.name || eventName, SHORT_MAX);
      slide.texts.date = formatDotDate(createdAt);
    } else if (kind === 'overview') {
      slide.texts.infoTitle = cut(event.name || eventName, SHORT_MAX);
      slide.texts.infoDate = formatKoreanDate(event.date);
      slide.texts.infoTime = event.start && event.end ? `${event.start}~${event.end}` : String(event.start || '');
      slide.texts.infoVenue = cut(event.venue, SHORT_MAX);
      slide.texts.infoParticipant = total === null ? '' : `${total}명`;
      slide.texts.infoProgram = cut(programNames(snapshot).join('\n'), BOX_MAX);
    }
    return slide;
  });
}

// "구분" column of the 총평 table: subtitles of the program-group slides, in deck order.
function reviewTargets(slides) {
  return (Array.isArray(slides) ? slides : [])
    .filter((slide) => slide && isProgramGroup(slide.kind))
    .map((slide) => ({ id: slide.id, label: KINDS[slide.kind].subtitle }));
}

// Figures for the 참가자 데이터 slide: frozen snapshot only. null = not recorded.
function dataSlideFigures(snapshot) {
  const metrics = snapshot && isRecord(snapshot.metrics) ? snapshot.metrics : {};
  const registration = snapshot && isRecord(snapshot.registration) ? snapshot.registration : {};
  const satisfaction = snapshot && isRecord(snapshot.satisfaction) ? snapshot.satisfaction : null;
  const respondents = satisfaction ? wholeCount(satisfaction.respondents) : null;
  const levels = SATISFACTION_LEVELS.map(({ key, label }) => {
    const count = satisfaction ? wholeCount(satisfaction[key]) : null;
    // Five dots: share of respondents rounded to the nearest fifth.
    const dots = count !== null && respondents ? Math.round((count / respondents) * 5) : 0;
    return { key, label, count, dots };
  });
  const savedBooths = snapshot && Array.isArray(snapshot.booths) ? snapshot.booths : null;
  const booths = (savedBooths || [])
    .filter(isRecord).slice(0, 7)
    .map((booth) => ({ name: String(booth.name || ''), used: wholeCount(booth.used), capacity: wholeCount(booth.capacity) }));
  return {
    satisfaction: levels,
    respondents,
    stats: [
      { label: '전체 참가자', value: wholeCount(metrics.total) },
      { label: '사전등록 참가자', value: wholeCount(registration.preRegistered) },
      { label: '현장등록 참가자', value: wholeCount(registration.onsite) },
      { label: 'QR 체크인 참가자', value: wholeCount(metrics.checked) },
      { label: 'QR 체크아웃 참가자', value: wholeCount(snapshot && snapshot.checkouts) },
    ],
    booths,
    // Unreadable stored booths are not the same as an event without booths.
    boothsKnown: savedBooths !== null && savedBooths.every(isRecord),
  };
}

module.exports = {
  MAX_ELEMENTS, MAX_DECK_ELEMENTS, ELEMENT_TEXT_MAX, ELEMENT_KINDS, SHAPES, FITS, PHOTO_ZOOM_MAX, ALIGNS, VALIGNS, WEIGHTS, FONT_SIZE, LEADING, MIN_BOX_PCT, ASSET_URLS, PALETTE,
  REPORT_BRAND_COLOR, RATIOS, DEFAULT_RATIO, MAX_SLIDES, SHORT_MAX, BOX_MAX, CELL_MAX, CAPTION_MAX, ID_MAX,
  CANVAS, PAGE_SIZE, PROGRAM_GROUP, KINDS, KIND_IDS, ADD_KINDS, ADD_KIND_HINTS, ALT_MAX, DEFAULT_ORDER, EVIDENCE_KEYS, SATISFACTION_LEVELS, BACK_COPY,
  newSlideId, imageCount, isProgramGroup, blankSlide, imageRef, formatKoreanDate, formatDotDate,
  snapshotEvidence, snapshotEvidenceRefs, buildTemplateSlides, reviewTargets, dataSlideFigures,
};

'use strict';

const { cut } = require('./stored-text.mts');

// 참가자 홈에 표시할 내용(시안 06): 블록마다 순서와 표시 여부, 그리고 운영자가 더하는 글 블록(항목 추가).
// Stored values are identifiers and short plain text only — never links or markup. Mirrors apps/web/lib/attendee-home-blocks.ts.
// 고정 블록: banner(대표 배너) · info(행사 정보) · program(오늘의 프로그램) · venue(오시는 길) · notice(공지사항).
// 글 블록의 키는 `custom:<id>`이고 order에서 위치를 정한다. 저장된 값이 없으면 시안의 순서(DEFAULT_ORDER)를 쓴다.
const FIXED = ['banner', 'info', 'program', 'venue', 'notice'];
const ID = /^[A-Za-z0-9_-]{1,40}$/;
const MAX_CUSTOM = 5;
const TITLE_MAX = 40;
const BODY_MAX = 300;

function plain(value) { return value && typeof value === 'object' && !Array.isArray(value) ? value : {}; }
function clip(value, max) { return typeof value === 'string' ? cut(value.replace(/\s+/g, ' ').trim(), max) : ''; }
function bodyClip(value) { return typeof value === 'string' ? cut(value.replace(/\r\n?/g, '\n').trim(), BODY_MAX) : ''; }

function normalizeCustom(value) {
  const seen = new Set();
  const out = [];
  for (const item of Array.isArray(value) ? value : []) {
    const source = plain(item);
    const id = typeof source.id === 'string' && ID.test(source.id) ? source.id : '';
    const title = clip(source.title, TITLE_MAX);
    if (!id || seen.has(id) || !title) continue;
    seen.add(id);
    out.push({ id, title, body: bodyClip(source.body) });
    if (out.length >= MAX_CUSTOM) break;
  }
  return out;
}

function normalizeHomeBlocks(value) {
  const source = plain(value);
  const custom = normalizeCustom(source.custom);
  const keys = [...FIXED, ...custom.map((item) => `custom:${item.id}`)];
  const known = new Set(keys);
  const order = [...new Set((Array.isArray(source.order) ? source.order : []).filter((key) => typeof key === 'string' && known.has(key)))];
  // A block the stored order lacks (a fixed one never saved, a custom one just added) joins at the end, fixed ones in the plan's order.
  for (const key of keys) if (!order.includes(key)) order.push(key);
  const hidden = [...new Set((Array.isArray(source.hidden) ? source.hidden : []).filter((key) => typeof key === 'string' && known.has(key)))];
  return { order, hidden, custom };
}

function validateHomeBlocks(value, fail) {
  if (value === null) return normalizeHomeBlocks(null);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw fail(400, '홈 구성을 확인하세요', 'homeBlocks');
  for (const key of ['order', 'hidden', 'custom']) {
    if (!Array.isArray(value[key])) throw fail(400, '홈 구성을 확인하세요', 'homeBlocks');
  }
  if (value.custom.length > MAX_CUSTOM) throw fail(400, `추가 항목은 ${MAX_CUSTOM}개까지 만들 수 있습니다`, 'homeBlocks');
  const ids = new Set();
  for (const item of value.custom) {
    const source = plain(item);
    if (typeof source.id !== 'string' || !ID.test(source.id) || ids.has(source.id)) throw fail(400, '추가 항목을 확인하세요', 'homeBlocks');
    ids.add(source.id);
    if (!clip(source.title, TITLE_MAX)) throw fail(400, '추가 항목의 제목을 입력하세요', 'homeBlocks');
    if (typeof source.title === 'string' && source.title.trim().length > TITLE_MAX) throw fail(400, `제목은 ${TITLE_MAX}자까지 입력할 수 있습니다`, 'homeBlocks');
    if (typeof source.body === 'string' && source.body.trim().length > BODY_MAX) throw fail(400, `내용은 ${BODY_MAX}자까지 입력할 수 있습니다`, 'homeBlocks');
  }
  const known = new Set([...FIXED, ...[...ids].map((id) => `custom:${id}`)]);
  for (const key of ['order', 'hidden']) {
    if (value[key].some((item) => typeof item !== 'string' || !known.has(item)) || new Set(value[key]).size !== value[key].length) {
      throw fail(400, '홈 구성을 확인하세요', 'homeBlocks');
    }
  }
  return normalizeHomeBlocks(value);
}

module.exports = { HOME_BLOCK_FIXED: FIXED, HOME_BLOCK_MAX_CUSTOM: MAX_CUSTOM, normalizeHomeBlocks, validateHomeBlocks };

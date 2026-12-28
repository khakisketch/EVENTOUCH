'use strict';

// The ticket, application and program entries are deliberately not configurable.
// Stored values contain identifiers only, never labels, links or markup.
// 2026-12-16 (기획안 p107): the extra menus under the four tiles share this one list. lucky, vote and stamp, and the
// new 퀴즈·Q&A·만족도 평가·포토 이벤트·행사장 정보·행사 게시판, are each shown or hidden here. A stored five-key order keeps
// its sequence and each new key joins at its canonical place beside its neighbours (normalizeHomeMenus), so nothing already saved changes meaning.
const { normalizeHomeBlocks, validateHomeBlocks } = require('./attendee-home-blocks');
const ORDER = ['notice', 'lucky', 'roulette', 'vote', 'quiz', 'qa', 'survey', 'stamp', 'photo', 'venue', 'board'];
const KEYS = new Set(ORDER);
// 홈의 네 칸(owner 2026-12-28 「메뉴 칸 순서」). 칸을 숨기거나 더할 수는 없고 놓는 차례만 바꾼다. 처음 차례 그대로면 적지 않는다.
const TILES = ['qr', 'guide', 'notice', 'program'];
const ID = /^[A-Za-z0-9_-]{1,120}$/;
const MAX_PROGRAMS = 100;
function plain(value) { return value && typeof value === 'object' && !Array.isArray(value) ? value : {}; }
function normalizeHomeMenus(value) {
  const source = plain(value);
  const order = [...new Set((Array.isArray(source.order) ? source.order : []).filter(item => KEYS.has(item)))];
  // A key the stored order lacks goes where ORDER puts it: right after the nearest earlier key that is there (before the
  // nearest later one when none is), so a stored five-key order reads in the plan's order. Mirrors apps/web/lib/attendee-home-menus.ts.
  ORDER.forEach((key, index) => {
    if (order.includes(key)) return;
    const before = ORDER.slice(0, index).reverse().find(candidate => order.includes(candidate));
    if (before) { order.splice(order.indexOf(before) + 1, 0, key); return; }
    const after = ORDER.slice(index + 1).find(candidate => order.includes(candidate));
    if (after) order.splice(order.indexOf(after), 0, key); else order.push(key);
  });
  const hidden = [...new Set((Array.isArray(source.hidden) ? source.hidden : []).filter(item => KEYS.has(item)))];
  const programs = [...new Set((Array.isArray(source.programs) ? source.programs : []).filter(item => typeof item === 'string' && ID.test(item)))].slice(0, MAX_PROGRAMS);
  // 홈에 표시할 내용(시안 06): block order, hidden blocks and the operator's text items travel with the menus.
  const tiles = tileOrder(source.tiles);
  return { order, hidden, programs, blocks: normalizeHomeBlocks(source.blocks), ...(tiles ? { tiles } : {}) };
}
function tileOrder(value) {
  if (!Array.isArray(value) || value.length !== TILES.length || !TILES.every(key => value.includes(key))) return null;
  return value.some((key, index) => key !== TILES[index]) ? [...value] : null;
}
function validateHomeMenus(value, fail) {
  if (value === null) return normalizeHomeMenus(null);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw fail(400, '홈 메뉴 구성을 확인하세요', 'homeMenus');
  for (const key of ['order', 'hidden', 'programs']) {
    if (!Array.isArray(value[key])) throw fail(400, '홈 메뉴 구성을 확인하세요', 'homeMenus');
    if (new Set(value[key]).size !== value[key].length) throw fail(400, '중복된 홈 메뉴를 확인하세요', 'homeMenus');
  }
  if (value.order.length > ORDER.length || value.hidden.length > ORDER.length || value.programs.length > MAX_PROGRAMS ||
      value.order.some(item => !KEYS.has(item)) || value.hidden.some(item => !KEYS.has(item)) ||
      value.programs.some(item => typeof item !== 'string' || !ID.test(item))) throw fail(400, '홈 메뉴 구성을 확인하세요', 'homeMenus');
  if (Object.hasOwn(value, 'tiles') && (!Array.isArray(value.tiles) || value.tiles.length !== TILES.length || !TILES.every(key => value.tiles.includes(key)))) {
    throw fail(400, '메뉴 칸 순서를 확인하세요', 'homeMenus');
  }
  const blocks = Object.hasOwn(value, 'blocks') ? validateHomeBlocks(value.blocks, fail) : undefined;
  return normalizeHomeMenus({ ...value, ...(blocks ? { blocks } : {}) });
}
module.exports = { HOME_MENU_ORDER: ORDER, HOME_TILES: TILES, normalizeHomeMenus, validateHomeMenus };

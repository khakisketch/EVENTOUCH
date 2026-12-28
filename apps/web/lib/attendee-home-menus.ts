// 홈에 표시할 내용(시안 06) mirrors server/attendee-home-blocks.js: block order, hidden blocks and the operator's own text items (homeMenus.blocks).
// 2026-12-23 (owner): 오늘의 프로그램, 오시는 길 and 공지사항 are no longer blocks of the home (the server still accepts and keeps their stored keys;
// they are dropped here). "info" is the four tiles: it can be moved but never hidden.
export const HOME_BLOCK_FIXED = ["banner", "info"] as const;
export type FixedHomeBlock = typeof HOME_BLOCK_FIXED[number];
export type HomeBlockKey = FixedHomeBlock | `custom:${string}`;
export type HomeCustomBlock = { id: string; title: string; body: string };
export type HomeBlocks = { order: HomeBlockKey[]; hidden: HomeBlockKey[]; custom: HomeCustomBlock[] };

export const HOME_BLOCK_MAX_CUSTOM = 5;
export const HOME_BLOCK_TITLE_MAX = 40;
export const HOME_BLOCK_BODY_MAX = 300;

const BLOCK_ID = /^[A-Za-z0-9_-]{1,40}$/;
export function normalizeHomeBlocks(value: unknown): HomeBlocks {
  const source = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const seen = new Set<string>();
  const custom: HomeCustomBlock[] = [];
  for (const item of Array.isArray(source.custom) ? source.custom : []) {
    const entry = item && typeof item === "object" && !Array.isArray(item) ? item as Record<string, unknown> : {};
    const id = typeof entry.id === "string" && BLOCK_ID.test(entry.id) ? entry.id : "";
    const title = typeof entry.title === "string" ? entry.title.replace(/\s+/g, " ").trim().slice(0, HOME_BLOCK_TITLE_MAX) : "";
    if (!id || seen.has(id) || !title) continue;
    seen.add(id);
    custom.push({ id, title, body: typeof entry.body === "string" ? entry.body.replace(/\r\n?/g, "\n").trim().slice(0, HOME_BLOCK_BODY_MAX) : "" });
    if (custom.length >= HOME_BLOCK_MAX_CUSTOM) break;
  }
  const keys: HomeBlockKey[] = [...HOME_BLOCK_FIXED, ...custom.map((item): HomeBlockKey => `custom:${item.id}`)];
  const known = new Set<string>(keys);
  const pick = (candidate: unknown) => [...new Set((Array.isArray(candidate) ? candidate : []).filter((key): key is HomeBlockKey => typeof key === "string" && known.has(key)))];
  const order = pick(source.order);
  for (const key of keys) if (!order.includes(key)) order.push(key);
  return { order, hidden: pick(source.hidden).filter((key) => key !== "info"), custom };
}



// Mirrors server/attendee-home-menus.js ORDER. 2026-12-16 (기획안 p107): the entries after stamp are the extra menus
// under the four tiles (퀴즈·Q&A·만족도 평가·포토 이벤트·행사장 정보·행사 게시판), shown or hidden here like lucky, vote and stamp.
export const HOME_CONFIGURABLE_KEYS = ["notice", "lucky", "roulette", "vote", "quiz", "qa", "survey", "stamp", "photo", "venue", "board"] as const;
export type ConfigurableHomeMenu = typeof HOME_CONFIGURABLE_KEYS[number];
/** 홈의 네 칸. 놓는 차례만 바꿀 수 있다(server/attendee-home-menus.js TILES와 같다). */
export const HOME_TILES = ["qr", "guide", "notice", "program"] as const;
export type HomeTile = typeof HOME_TILES[number];
export type HomeMenus = { order: ConfigurableHomeMenu[]; hidden: ConfigurableHomeMenu[]; programs: string[]; /** 홈에 표시할 내용(시안 06) */ blocks: HomeBlocks; /** 메뉴 칸 순서. 처음 차례 그대로면 없다. */ tiles?: HomeTile[] };
export type HomeProgram = { id: string; title: string; type?: string; status?: string };
const keys = new Set<string>(HOME_CONFIGURABLE_KEYS);
const idPattern = /^[A-Za-z0-9_-]{1,120}$/;

export function normalizeHomeMenus(value: unknown): HomeMenus {
  const item = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const selectKeys = (candidate: unknown): ConfigurableHomeMenu[] =>
    [...new Set((Array.isArray(candidate) ? candidate : []).filter((key): key is ConfigurableHomeMenu => typeof key === "string" && keys.has(key)))];
  const order = selectKeys(item.order);
  // A key the stored order lacks (a page saved before the extra menus existed) goes where the canonical order puts it,
  // right after the nearest earlier key that is there (before the nearest later one when none is): a stored
  // [notice, lucky, roulette, vote, stamp] reads in the plan's order, not with the new keys piled at the end.
  HOME_CONFIGURABLE_KEYS.forEach((key, index) => {
    if (order.includes(key)) return;
    const before = HOME_CONFIGURABLE_KEYS.slice(0, index).reverse().find((candidate) => order.includes(candidate));
    if (before) { order.splice(order.indexOf(before) + 1, 0, key); return; }
    const after = HOME_CONFIGURABLE_KEYS.slice(index + 1).find((candidate) => order.includes(candidate));
    if (after) order.splice(order.indexOf(after), 0, key); else order.push(key);
  });
  const hidden = selectKeys(item.hidden);
  const programs = [...new Set((Array.isArray(item.programs) ? item.programs : []).filter((id): id is string => typeof id === "string" && idPattern.test(id)))].slice(0, 100);
  const tiles = tileOrder(item.tiles);
  return { order, hidden, programs, blocks: normalizeHomeBlocks(item.blocks), ...(tiles.some((key, index) => key !== HOME_TILES[index]) ? { tiles } : {}) };
}

/** 네 칸을 놓을 차례. 저장된 것이 없거나 어긋나면 처음 차례. */
export function tileOrder(value: unknown): HomeTile[] {
  const list = Array.isArray(value) ? value : [];
  return list.length === HOME_TILES.length && HOME_TILES.every((key) => list.includes(key)) ? [...(list as HomeTile[])] : [...HOME_TILES];
}

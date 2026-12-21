import { normalizeHomeBlocks, type HomeBlocks } from "./attendee-home-blocks";
// Mirrors server/attendee-home-menus.js ORDER. 2026-12-16 (기획안 p107): the entries after stamp are the extra menus
// under the four tiles (퀴즈·Q&A·만족도 평가·포토 이벤트·행사장 정보·행사 게시판), shown or hidden here like lucky, vote and stamp.
export const HOME_CONFIGURABLE_KEYS = ["notice", "lucky", "roulette", "vote", "quiz", "qa", "survey", "stamp", "photo", "venue", "board"] as const;
export type ConfigurableHomeMenu = typeof HOME_CONFIGURABLE_KEYS[number];
export type HomeMenus = { order: ConfigurableHomeMenu[]; hidden: ConfigurableHomeMenu[]; programs: string[]; /** 홈에 표시할 내용(시안 06) */ blocks: HomeBlocks };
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
  return { order, hidden, programs, blocks: normalizeHomeBlocks(item.blocks) };
}

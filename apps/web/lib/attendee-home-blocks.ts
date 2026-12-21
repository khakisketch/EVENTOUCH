import type { FixedHomeBlock, HomeBlockKey, HomeCustomBlock } from "./attendee-home-menus";

// 참가자 홈에 표시할 내용(시안 06): the types, limits and normalizer live in attendee-home-menus.ts (blocks travel inside
// homeMenus.blocks, and that module is loaded alone by the receipt checks); this file adds the console's labels and helpers.
export { HOME_BLOCK_FIXED, HOME_BLOCK_MAX_CUSTOM, HOME_BLOCK_TITLE_MAX, HOME_BLOCK_BODY_MAX, normalizeHomeBlocks } from "./attendee-home-menus";
export type { FixedHomeBlock, HomeBlockKey, HomeBlocks, HomeCustomBlock } from "./attendee-home-menus";

export const HOME_BLOCK_LABELS: Record<FixedHomeBlock, { title: string; sub: string }> = {
  banner: { title: "대표 배너", sub: "행사 이미지와 이름" },
  info: { title: "행사 정보", sub: "일시 · 장소 · 티켓" },
  program: { title: "오늘의 프로그램", sub: "오늘 일정" },
  venue: { title: "오시는 길", sub: "행사장 위치" },
  notice: { title: "공지사항", sub: "최근 공지" },
};

export function customBlockKey(id: string): HomeBlockKey { return `custom:${id}`; }
export function isCustomKey(key: string): key is `custom:${string}` { return key.startsWith("custom:"); }

export function newCustomId(existing: HomeCustomBlock[]): string {
  for (let n = existing.length + 1; n < 100; n += 1) {
    const id = `item${n}`;
    if (!existing.some((item) => item.id === id)) return id;
  }
  return `item${Date.now().toString(36)}`;
}


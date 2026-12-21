// Mirrors server/attendee-home-blocks.js. 참가자 홈에 표시할 내용(시안 06): block order, hidden blocks and the operator's own text items.
export const HOME_BLOCK_FIXED = ["banner", "info", "program", "venue", "notice"] as const;
export type FixedHomeBlock = typeof HOME_BLOCK_FIXED[number];
export type HomeBlockKey = FixedHomeBlock | `custom:${string}`;
export type HomeCustomBlock = { id: string; title: string; body: string };
export type HomeBlocks = { order: HomeBlockKey[]; hidden: HomeBlockKey[]; custom: HomeCustomBlock[] };

export const HOME_BLOCK_MAX_CUSTOM = 5;
export const HOME_BLOCK_TITLE_MAX = 40;
export const HOME_BLOCK_BODY_MAX = 300;
const ID = /^[A-Za-z0-9_-]{1,40}$/;

export const HOME_BLOCK_LABELS: Record<FixedHomeBlock, { title: string; sub: string }> = {
  banner: { title: "대표 배너", sub: "행사 이미지와 이름" },
  info: { title: "행사 정보", sub: "일시 · 장소 · 티켓" },
  program: { title: "오늘의 프로그램", sub: "오늘 일정" },
  venue: { title: "오시는 길", sub: "행사장 위치" },
  notice: { title: "공지사항", sub: "최근 공지" },
};

export function customBlockKey(id: string): HomeBlockKey { return `custom:${id}`; }
export function isCustomKey(key: string): key is `custom:${string}` { return key.startsWith("custom:"); }

export function normalizeHomeBlocks(value: unknown): HomeBlocks {
  const source = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const seen = new Set<string>();
  const custom: HomeCustomBlock[] = [];
  for (const item of Array.isArray(source.custom) ? source.custom : []) {
    const entry = item && typeof item === "object" && !Array.isArray(item) ? item as Record<string, unknown> : {};
    const id = typeof entry.id === "string" && ID.test(entry.id) ? entry.id : "";
    const title = typeof entry.title === "string" ? entry.title.replace(/\s+/g, " ").trim().slice(0, HOME_BLOCK_TITLE_MAX) : "";
    if (!id || seen.has(id) || !title) continue;
    seen.add(id);
    custom.push({ id, title, body: typeof entry.body === "string" ? entry.body.replace(/\r\n?/g, "\n").trim().slice(0, HOME_BLOCK_BODY_MAX) : "" });
    if (custom.length >= HOME_BLOCK_MAX_CUSTOM) break;
  }
  const keys: HomeBlockKey[] = [...HOME_BLOCK_FIXED, ...custom.map((item) => customBlockKey(item.id))];
  const known = new Set<string>(keys);
  const pick = (candidate: unknown) => [...new Set((Array.isArray(candidate) ? candidate : []).filter((key): key is HomeBlockKey => typeof key === "string" && known.has(key)))];
  const order = pick(source.order);
  for (const key of keys) if (!order.includes(key)) order.push(key);
  return { order, hidden: pick(source.hidden), custom };
}

export function newCustomId(existing: HomeCustomBlock[]): string {
  for (let n = existing.length + 1; n < 100; n += 1) {
    const id = `item${n}`;
    if (!existing.some((item) => item.id === id)) return id;
  }
  return `item${Date.now().toString(36)}`;
}

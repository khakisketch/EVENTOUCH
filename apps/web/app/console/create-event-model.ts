// 새 행사 만들기의 순수 모델: 주소 제안, 자주 쓰는 날짜·시간, 복사할 행사 목록. 서버와 화면을 부르지 않는다.

/** 복사할 수 있는 행사. 행사 목록이 이미 읽은 것만 쓴다. */
export type EventSource = {
  id: string; name: string; slug: string; clientName: string;
  date: string; start: string; end: string; capacity: number; stage: string;
};

/** 한글 이름은 주소가 될 수 없으므로 영문 이름만 주소로 쓰고, 나머지는 팝업마다 한 번 정한 임의 주소를 쓴다. */
export function suggestedSlug(name: string, fallback: string): string {
  const attempt = name.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30).replace(/-+$/, "");
  // 「2027 …」이나 「AI 포럼」에서 남은 짧은 조각은 알아보기도 어렵고 겹치기 쉽다.
  return attempt.length >= 4 && /[a-z]/.test(attempt) ? attempt : fallback;
}
export const randomSlug = (): string => `event-${Math.random().toString(36).slice(2, 8).padEnd(6, "0")}`;
export const copySlug = (slug: string): string => `${slug.slice(0, 45).replace(/-+$/, "")}-copy`;
/** 이미 쓰는 주소일 때 다음 후보: dev-conf → dev-conf-2 → dev-conf-3. */
export function nextSlug(slug: string): string {
  const found = /^(.*?)-(\d{1,3})$/.exec(slug);
  const [base, next] = found ? [found[1], Number(found[2]) + 1] : [slug, 2];
  return `${base.slice(0, 46).replace(/-+$/, "")}-${next}`;
}

export const copyName = (name: string): string => `${name.slice(0, 95)} 복사본`.trim();

export const TIME_CHOICES = [
  { key: "full", title: "종일", start: "09:00", end: "18:00" },
  { key: "am", title: "오전", start: "09:00", end: "12:00" },
  { key: "pm", title: "오후", start: "13:00", end: "18:00" },
  { key: "eve", title: "저녁", start: "18:00", end: "21:00" },
] as const;
export const DATE_CHIPS = ["내일", "1주 뒤", "1개월 뒤"] as const;

function iso(value: Date): string {
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
}
export function chipDate(chip: string, today = new Date()): string {
  const next = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 12);
  if (chip === "1개월 뒤") {
    // 1월 31일의 한 달 뒤는 3월이 아니라 2월의 마지막 날이다.
    const day = next.getDate();
    next.setDate(1);
    next.setMonth(next.getMonth() + 1);
    next.setDate(Math.min(day, new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate()));
  } else next.setDate(next.getDate() + (chip === "내일" ? 1 : 7));
  return iso(next);
}
/** 오늘부터 며칠 뒤인지. 날짜가 아니면 null. */
export function daysAway(date: string, today = new Date()): number | null {
  const found = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!found) return null;
  const from = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((Date.UTC(Number(found[1]), Number(found[2]) - 1, Number(found[3])) - from) / 86_400_000);
}
export function awayWords(date: string, today = new Date()): string {
  const days = daysAway(date, today);
  return days === null ? "" : days === 0 ? "오늘" : days > 0 ? `${days.toLocaleString("ko-KR")}일 뒤` : "이미 지난 날짜입니다";
}

/** 가장 최근 행사가 위로. 찾는 말이 있으면 이름과 고객사에서 찾는다. */
export function sourceList(sources: readonly EventSource[], find: string): EventSource[] {
  const word = find.trim().toLowerCase();
  return sources.filter((item) => !word || `${item.name} ${item.clientName}`.toLowerCase().includes(word)).sort((a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name, "ko-KR"));
}
export const sameName = (sources: readonly EventSource[], name: string, except?: string): EventSource | null =>
  (name.trim() ? sources.find((item) => item.id !== except && item.name.trim().toLowerCase() === name.trim().toLowerCase()) ?? null : null);

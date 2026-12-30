"use client";

// 참가자 홈의 공지: 「새 소식 N」은 이 탭에서 아직 열어 보지 않은 공지의 수다. 새로 올라오거나 고친 공지는 다시 새 소식이 된다.
// 「봤다」는 이 탭에만 기억한다(계정이 없는 참가자 화면은 기기에 남기지 않는다).

import { useMemo, useSyncExternalStore } from "react";

export type HomeNotice = { id: string; title: string; body: string; pinned?: boolean; color?: string; textColor?: string; at?: string };

const SEEN_PREFIX = "eventouch.notice-seen.";
/** 한 공지의 한 판(올린 뒤 고치면 다른 판이다). */
export const noticeMark = (notice: Pick<HomeNotice, "id" | "title" | "at">): string => `${notice.id || notice.title}@${notice.at ?? ""}`;

function stored(slug: string): string {
  try { return window.sessionStorage.getItem(SEEN_PREFIX + slug) ?? ""; } catch { return ""; }
}
function marksIn(raw: string): string[] {
  try {
    const list = JSON.parse(raw || "[]") as unknown;
    return Array.isArray(list) ? list.filter((mark): mark is string => typeof mark === "string") : [];
  } catch { return []; }
}

const never = () => () => undefined;
/** 이 탭에서 본 공지. 홈은 공지 화면에서 돌아올 때마다 새로 그려지므로 그때 다시 읽는다. */
export function useSeenNotices(slug: string): ReadonlySet<string> {
  const raw = useSyncExternalStore(never, () => (slug ? stored(slug) : ""), () => "");
  return useMemo(() => new Set(marksIn(raw)), [raw]);
}

export function rememberNotices(slug: string, notices: readonly HomeNotice[]): void {
  const seen = new Set([...marksIn(stored(slug)), ...notices.map(noticeMark)]);
  try { window.sessionStorage.setItem(SEEN_PREFIX + slug, JSON.stringify([...seen].slice(-200))); } catch { /* 저장이 막힌 브라우저: 「새 소식」이 그대로 남을 뿐이다. */ }
}

/** 고정한 것이 먼저, 그 안에서는 받은 차례(새 것이 위) 그대로. */
export const pinnedFirst = <T extends { pinned?: boolean }>(notices: readonly T[]): T[] => [...notices].sort((a, b) => Number(b.pinned === true) - Number(a.pinned === true));

/** 「방금 · 12분 전 · 3시간 전 · 어제 · 12월 9일」. 읽을 수 없는 시각이면 빈 글자. */
export function postedAgo(value: string | undefined, now = Date.now()): string {
  const time = value ? Date.parse(value) : NaN;
  if (!Number.isFinite(time)) return "";
  const minutes = Math.floor((now - time) / 60000);
  if (minutes < 1) return "방금";
  if (minutes < 60) return `${minutes}분 전`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)}시간 전`;
  if (minutes < 48 * 60) return "어제";
  return new Intl.DateTimeFormat("ko-KR", { month: "long", day: "numeric", timeZone: "Asia/Seoul" }).format(new Date(time));
}

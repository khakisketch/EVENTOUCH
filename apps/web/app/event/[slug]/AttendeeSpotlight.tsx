"use client";

// 지금 진행 중인 이벤트 알림(owner 2026-12-22: 「참가자 휴대폰을 고르면 참가자 UI에 바로 보이게」).
// 운영자가 라이브 이벤트 현황에서 「참가자 휴대폰」에 실행하면(attendee.spotlight.set) 참가자 화면 맨 위에 그 이벤트가 크게 뜨고,
// 「참여하기」 한 번으로 그 이벤트 화면으로 간다. 공개 읽기(/api/public/events/:slug)의 spotlight만 읽는다(참가자에게 이미 공개된 것만,
// 내리면 null). 보이는 동안 몇 초마다 다시 읽고, 「닫기」는 같은 알림을 작은 줄로 접는다(새로 띄우면 다시 크게).
// 신청·도착·티켓 찾기처럼 하단 탭이 없는 흐름과, 이미 그 이벤트를 연 화면에는 그리지 않는다.

import { Suspense, useEffect, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { FROM_PROGRAM } from "../../../lib/attendee-home-extras";
import styles from "./attendee-spotlight.module.css";

const POLL_MS = 5000;

type Spotlight = { kind: string; moduleId: string; rouletteId: string; type: string; title: string; status: string; revision: number };

const TYPE_LABEL: Record<string, string> = { poll: "투표", quiz: "퀴즈", qa: "Q&A", survey: "만족도 조사", draw: "추첨", photo: "포토 이벤트", board: "게시판" };

function parse(value: unknown): Spotlight | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const item = value as Record<string, unknown>;
  const text = (key: string) => (typeof item[key] === "string" ? (item[key] as string) : "");
  if (!text("kind")) return null;
  return { kind: text("kind"), moduleId: text("moduleId"), rouletteId: text("rouletteId"), type: text("type"), title: text("title"), status: text("status"), revision: Number.isSafeInteger(item.revision) ? Number(item.revision) : 0 };
}

/** 알림 한 장의 이름·안내·행동과 가는 곳. */
export function spotlightView(spot: Spotlight, base: string): { kind: string; title: string; action: string; href: string; view: string } {
  if (spot.kind === "module") {
    const kind = TYPE_LABEL[spot.type] ?? "이벤트";
    const open = spot.status === "OPEN";
    return { kind, title: spot.title || kind, action: open ? (spot.type === "qa" ? "질문하기" : "참여하기") : "결과 보기", href: `${base}/engage?program=${encodeURIComponent(spot.moduleId)}&${FROM_PROGRAM}`, view: `program:${spot.moduleId}` };
  }
  if (spot.kind === "quiz") return { kind: "퀴즈", title: spot.title || "퀴즈가 시작되었습니다", action: "퀴즈 풀기", href: `${base}/engage?type=quiz&${FROM_PROGRAM}`, view: "type:quiz" };
  if (spot.kind === "roulette") return { kind: "모바일 룰렛", title: spot.title || "룰렛을 돌려 경품을 받으세요", action: "룰렛 돌리기", href: `${base}/home?view=roulette&wheel=${encodeURIComponent(spot.rouletteId)}&${FROM_PROGRAM}`, view: `view:roulette:${spot.rouletteId}` };
  if (spot.kind === "lucky") return { kind: "럭키번호", title: "내 럭키번호를 확인하세요", action: "내 번호 보기", href: `${base}/home?view=lucky&${FROM_PROGRAM}`, view: "view:lucky" };
  if (spot.kind === "vote") return { kind: "팀 투표", title: spot.status === "OPEN" ? "응원하는 팀에 투표하세요" : "팀 투표 결과", action: spot.status === "OPEN" ? "투표하기" : "결과 보기", href: `${base}/home?view=vote&${FROM_PROGRAM}`, view: "view:vote" };
  return { kind: "이벤트", title: spot.title, action: "보기", href: `${base}/engage`, view: "" };
}

function Banner({ slug }: { slug: string }) {
  const path = usePathname() ?? "";
  const params = useSearchParams();
  const [spot, setSpot] = useState<Spotlight | null>(null);
  const [folded, setFolded] = useState<string | null>(null);
  const base = `/event/${encodeURIComponent(slug)}`;
  const foldKey = `eventouch:spotlight:folded:${slug}`;

  useEffect(() => {
    try { setFolded(window.sessionStorage.getItem(foldKey)); } catch { /* 저장이 막혀도 알림은 보인다 */ }
  }, [foldKey]);

  useEffect(() => {
    let cancelled = false;
    let timer = 0;
    const controller = new AbortController();
    async function load() {
      window.clearTimeout(timer);
      if (document.visibilityState === "visible") {
        try {
          const response = await fetch(`/api/public/events/${encodeURIComponent(slug)}`, { cache: "no-store", signal: controller.signal });
          const data = (await response.json().catch(() => null)) as { workspace?: { spotlight?: unknown } } | null;
          if (!cancelled && response.ok) setSpot(parse(data?.workspace?.spotlight));
        } catch { /* 다음 차례에 다시 읽는다 */ }
      }
      if (!cancelled) timer = window.setTimeout(() => void load(), POLL_MS);
    }
    void load();
    const onVisible = () => { if (document.visibilityState === "visible") void load(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { cancelled = true; controller.abort(); window.clearTimeout(timer); document.removeEventListener("visibilitychange", onVisible); };
  }, [slug]);

  const rest = path.startsWith(base) ? path.slice(base.length).replace(/\/$/, "") : null;
  if (!spot || rest === null || !["", "/home", "/program", "/engage", "/ticket"].includes(rest)) return null;
  const view = spotlightView(spot, base);
  // 이미 그 이벤트를 연 화면이면 알림을 그리지 않는다.
  const here = rest === "/engage" ? (params?.get("program") ? `program:${params.get("program")}` : params?.get("type") ? `type:${params.get("type")}` : "")
    : rest === "/home" && params?.get("view") ? `view:${params.get("view")}${params.get("view") === "roulette" ? `:${params.get("wheel") ?? ""}` : ""}` : "";
  if (view.view && here === view.view) return null;
  const key = `${spot.kind}:${spot.moduleId}:${spot.revision}`;
  const isFolded = folded === key;
  function fold() {
    setFolded(key);
    try { window.sessionStorage.setItem(foldKey, key); } catch { /* 이번 화면에서만 접는다 */ }
  }

  if (isFolded) {
    return (
      <aside className={styles.slim} aria-label="지금 진행 중인 이벤트" data-attendee-spotlight="folded">
        <a className={styles.slimLink} href={view.href}><span className={styles.dot} aria-hidden="true" />지금 진행 중 · {view.title}<span aria-hidden="true"> ›</span></a>
      </aside>
    );
  }
  return (
    <aside className={styles.card} aria-labelledby="attendee-spotlight-title" data-attendee-spotlight="open">
      <p className={styles.kind}><span className={styles.dot} aria-hidden="true" />지금 진행 중 · {view.kind}</p>
      <p id="attendee-spotlight-title" className={styles.title} role="status">{view.title}</p>
      <div className={styles.actions}>
        <a className={styles.go} href={view.href} data-attendee-spotlight-go="">{view.action}</a>
        <button type="button" className={styles.later} onClick={fold}>나중에</button>
      </div>
    </aside>
  );
}

export default function AttendeeSpotlight({ slug }: { slug: string }) {
  return <Suspense fallback={null}><Banner slug={slug} /></Suspense>;
}

"use client";

// 지금 진행 중인 이벤트 알림(owner 2026-12-22: 「참가자 휴대폰을 고르면 참가자 UI에 바로 보이게」, 2026-12-29: 위쪽이 복잡하지 않게 아래쪽 한 줄).
// 운영자가 라이브 이벤트 현황에서 「참가자 휴대폰」에 실행하면(attendee.spotlight.set) 참가자 화면 아래쪽에 한 줄이 뜨고, 누르면 그 이벤트
// 화면으로 간다. 공개 읽기(/api/public/events/:slug)의 spotlight만 몇 초마다 읽는다(참가자에게 이미 공개된 것만, 내리면 null).
// 프로그램 화면은 첫 줄이 이미 그 이벤트를 말하고, 신청·도착·티켓 찾기는 하던 일이 있어 그리지 않는다. 티켓 화면에도 뜨지 않는다: 입장할 때
// 보여 주는 QR을 가리면 안 된다. 같은 읽기에서 추첨이 바뀐 것을 보고 당첨된 사람에게 축하 창을 띄운다(DrawWin). 그 창은 티켓 화면에도 뜬다.

import { Suspense, useEffect, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { FROM_PROGRAM } from "../../../lib/attendee-home-extras";
import { tabTicket } from "../../../lib/attendee-ticket-intake";
import { drawMark } from "../../../lib/attendee-wins";
import { iGaParticle } from "../../../lib/korean-particle.cjs";
import DrawWin, { type DrawPulse } from "./DrawWin";
import styles from "./attendee-spotlight.module.css";

const POLL_MS = 5000;
/** 알림이 뜨는 화면: 행사 안내, 홈과 그 안의 화면, 참여. */
const SCREENS = ["", "/home", "/engage"];
/** 축하 창이 뜨는 화면. 신청·도착처럼 하던 일이 있는 화면에서는 그 일이 끝난 뒤에 뜬다. */
const WIN_SCREENS = [...SCREENS, "/program", "/ticket"];
/** 홈 안에서 티켓이 열리는 자리(신청 정보도 티켓 안에 있다). */
const TICKET_VIEWS = ["qr", "application"];

type Spotlight = { kind: string; moduleId: string; rouletteId: string; type: string; title: string; status: string; revision: number };

const TYPE_LABEL: Record<string, string> = { poll: "투표", quiz: "퀴즈", qa: "Q&A", survey: "만족도 조사", draw: "추첨", photo: "포토 이벤트", board: "게시판" };

function parse(value: unknown): Spotlight | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const item = value as Record<string, unknown>;
  const text = (key: string) => (typeof item[key] === "string" ? (item[key] as string) : "");
  if (!text("kind")) return null;
  return { kind: text("kind"), moduleId: text("moduleId"), rouletteId: text("rouletteId"), type: text("type"), title: text("title"), status: text("status"), revision: Number.isSafeInteger(item.revision) ? Number(item.revision) : 0 };
}

/** 이름이 그 말로 끝나면 문장으로, 아니면 이름만: 「점심 룰렛이 열렸습니다」, 「행운을 잡아라!」. */
function sentence(title: string, word: string, done: string): string {
  const name = title || word;
  return name.endsWith(word) ? `${name}${iGaParticle(name)} ${done}` : name;
}

/** 알림 한 줄의 말과 행동, 가는 곳. view는 그 이벤트를 연 화면의 이름이다. */
export function spotlightView(spot: Spotlight, base: string): { title: string; action: string; href: string; view: string } {
  if (spot.kind === "module") {
    return {
      title: spot.title || (TYPE_LABEL[spot.type] ?? "이벤트"), action: spot.status !== "OPEN" ? "결과 보기" : spot.type === "qa" ? "질문하기" : "참여하기",
      href: `${base}/engage?program=${encodeURIComponent(spot.moduleId)}&${FROM_PROGRAM}`, view: `program:${spot.moduleId}`,
    };
  }
  if (spot.kind === "quiz") return { title: sentence(spot.title, "퀴즈", "시작되었습니다"), action: "풀기", href: `${base}/engage?type=quiz&${FROM_PROGRAM}`, view: "type:quiz" };
  if (spot.kind === "roulette") return { title: sentence(spot.title, "룰렛", "열렸습니다"), action: "돌리기", href: `${base}/home?view=roulette&wheel=${encodeURIComponent(spot.rouletteId)}&${FROM_PROGRAM}`, view: `view:roulette:${spot.rouletteId}` };
  if (spot.kind === "lucky") return { title: "내 럭키번호를 확인하세요", action: "번호 보기", href: `${base}/home?view=lucky&${FROM_PROGRAM}`, view: "view:lucky" };
  if (spot.kind === "vote") {
    const open = spot.status === "OPEN";
    return { title: spot.title || (open ? "팀 투표가 열렸습니다" : "팀 투표 결과가 나왔습니다"), action: open ? "투표하기" : "결과 보기", href: `${base}/home?view=vote&${FROM_PROGRAM}`, view: "view:vote" };
  }
  return { title: spot.title, action: "보기", href: `${base}/engage`, view: "" };
}

function Line({ slug }: { slug: string }) {
  const path = usePathname() ?? "";
  const params = useSearchParams();
  const [spot, setSpot] = useState<Spotlight | null>(null);
  const [draws, setDraws] = useState<DrawPulse | null>(null);
  /** 이 탭에서 이미 열어 본 알림. */
  const [opened, setOpened] = useState<string | null>(null);
  const base = `/event/${encodeURIComponent(slug)}`;
  const openedKey = `eventouch:spotlight:opened:${slug}`;

  useEffect(() => {
    try { setOpened(window.sessionStorage.getItem(openedKey)); } catch { /* 저장이 막혀도 알림은 보인다 */ }
  }, [openedKey]);

  useEffect(() => {
    let cancelled = false;
    let timer = 0;
    const controller = new AbortController();
    /** again: 화면을 다시 켰다. 추첨이 그대로여도 내 티켓을 한 번 더 읽는다(업체 추첨은 운영자가 나중에 받을 사람을 정한다). */
    async function load(again = false) {
      window.clearTimeout(timer);
      if (document.visibilityState === "visible") {
        try {
          const response = await fetch(`/api/public/events/${encodeURIComponent(slug)}`, { cache: "no-store", signal: controller.signal });
          const data = (await response.json().catch(() => null)) as { workspace?: { spotlight?: unknown; drawPrograms?: unknown } } | null;
          if (!cancelled && response.ok) {
            setSpot(parse(data?.workspace?.spotlight));
            const ticket = tabTicket(slug);
            const mark = drawMark(data?.workspace?.drawPrograms);
            const now = Date.parse(response.headers.get("date") ?? "") || Date.now();
            setDraws((last) => (last && !again && last.ticket === ticket && last.mark === mark ? last : { ticket, mark, now }));
          }
        } catch { /* 다음 차례에 다시 읽는다 */ }
      }
      if (!cancelled) timer = window.setTimeout(() => void load(), POLL_MS);
    }
    void load();
    const onVisible = () => { if (document.visibilityState === "visible") void load(true); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { cancelled = true; controller.abort(); window.clearTimeout(timer); document.removeEventListener("visibilitychange", onVisible); };
  }, [slug]);

  const rest = path.startsWith(base) ? path.slice(base.length).replace(/\/$/, "") : null;
  const view = spot ? spotlightView(spot, base) : null;
  const key = spot ? `${spot.kind}:${spot.moduleId || spot.rouletteId}:${spot.revision}` : "";
  const here = rest === "/engage" ? (params?.get("program") ? `program:${params.get("program")}` : params?.get("type") ? `type:${params.get("type")}` : "")
    : rest === "/home" && params?.get("view") ? `view:${params.get("view")}${params.get("view") === "roulette" ? `:${params.get("wheel") ?? ""}` : ""}` : "";
  const onIt = Boolean(view?.view) && here === view?.view;
  // 한 번 열어 본 이벤트는 다시 알리지 않는다(운영자가 다시 띄우면 새 알림이다). 퀴즈는 문제가 이어지므로 진행하는 동안 남는다.
  const done = onIt && spot?.kind !== "quiz";
  useEffect(() => {
    if (!done) return;
    setOpened(key);
    try { window.sessionStorage.setItem(openedKey, key); } catch { /* 이번 화면에서만 기억한다 */ }
  }, [done, key, openedKey]);

  const homeView = rest === "/home" ? params?.get("view") ?? "" : "";
  const onTicket = TICKET_VIEWS.includes(homeView);
  const shown = view && !onIt && !onTicket && opened !== key && rest !== null && SCREENS.includes(rest) ? view : null;
  // 틀은 늘 있어야 뒤늦게 뜬 알림을 화면 낭독기가 읽는다.
  return (
    <>
      <div role="status">
        {shown ? (
          <a className={styles.line} href={shown.href} data-attendee-spotlight="">
            <span className={styles.dot} aria-hidden="true" />
            <span className={styles.title}>{shown.title}</span>
            <span className={styles.go} data-attendee-spotlight-go="">{shown.action}<span aria-hidden="true"> ›</span></span>
          </a>
        ) : null}
      </div>
      <DrawWin slug={slug} pulse={draws} shown={rest !== null && WIN_SCREENS.includes(rest)} ticketHref={rest === "/ticket" || homeView === "qr" ? null : `${base}/home?view=qr`} />
    </>
  );
}

export default function AttendeeSpotlight({ slug }: { slug: string }) {
  return <Suspense fallback={null}><Line slug={slug} /></Suspense>;
}

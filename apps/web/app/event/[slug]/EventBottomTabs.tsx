"use client";

import { Suspense } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { PLAY_KEYS } from "../../../lib/attendee-home-extras";
import B from "./home/home-blocks.module.css";

// 참가자 하단 탭: 홈 · 행사 안내 · 프로그램 · 내 티켓. The home's own four tiles are the menu there, so the home itself draws no
// tabs (2026-12-23 소유자 그림); every screen opened from it does. Register, arrival and ticket recovery keep their focused flow.
const ICONS = {
  home: <svg viewBox="0 0 24 24"><path d="M4 11.5 12 5l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5h-5v5H5a1 1 0 0 1-1-1z" /></svg>,
  guide: <svg viewBox="0 0 24 24"><rect x="4" y="5.5" width="16" height="14" rx="2.5" /><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" /></svg>,
  program: <svg viewBox="0 0 24 24"><circle cx="7.5" cy="7.5" r="3" /><circle cx="16.5" cy="7.5" r="3" /><circle cx="7.5" cy="16.5" r="3" /><circle cx="15.8" cy="15.8" r="2.6" /><path d="M17.8 17.8l2.7 2.7" /></svg>,
  ticket: <svg viewBox="0 0 24 24"><path d="M4 6.5h16v3.2a2.3 2.3 0 0 0 0 4.6v3.2H4v-3.2a2.3 2.3 0 0 0 0-4.6z" /><path d="M12 8.5v1M12 11.5v1M12 14.5v1" /></svg>,
};

function Tabs({ slug }: { slug: string }) {
  const path = usePathname() ?? "";
  const params = useSearchParams();
  const base = `/event/${encodeURIComponent(slug)}`;
  const rest = path.startsWith(base) ? path.slice(base.length).replace(/\/$/, "") : null;
  if (rest === null || !["", "/home", "/program", "/engage", "/ticket"].includes(rest)) return null;
  if (rest === "/home" && !params?.get("view")) return null;
  const preview = params?.get("preview") ? `preview=${encodeURIComponent(params.get("preview")!)}` : "";
  const q = (extra = "") => { const all = [extra, preview].filter(Boolean).join("&"); return all ? `?${all}` : ""; };
  const view = rest === "/home" ? params?.get("view") ?? "" : "";
  const ticketView = rest === "/ticket" || ["qr", "application"].includes(view);
  // 럭키번호·룰렛·팀 투표·스탬프도 프로그램에서 여는 이벤트다.
  const gameView = (PLAY_KEYS as readonly string[]).includes(view);
  const current = ticketView ? "ticket" : rest === "/home" && !gameView ? "home" : gameView || rest === "/program" || rest === "/engage" ? "program" : rest === "" ? "guide" : "";
  const items: Array<[keyof typeof ICONS, string, string]> = [
    ["home", "홈", `${base}/home${q()}`],
    ["guide", "행사 안내", `${base}${q()}`],
    ["program", "프로그램", `${base}/program${q()}`],
    ["ticket", "내 티켓", `${base}/home${q("view=qr")}`],
  ];
  return (
    <nav className={B.tabs} aria-label="참가자 메뉴" data-home-tabs="">
      {items.map(([id, label, href]) => (
        <a key={id} className={B.tab} href={href} aria-current={current === id ? "page" : undefined}>{ICONS[id]}<span>{label}</span></a>
      ))}
    </nav>
  );
}

export default function EventBottomTabs({ slug }: { slug: string }) {
  return <Suspense fallback={null}><Tabs slug={slug} /></Suspense>;
}

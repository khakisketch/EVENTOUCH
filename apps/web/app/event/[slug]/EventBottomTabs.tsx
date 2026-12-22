"use client";

import { Suspense } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import B from "./home/home-blocks.module.css";

// 참가자 하단 탭(시안 11): 홈 · 일정 · 라이브 이벤트 · 안내 · 내 티켓. The event layout draws it on the attendee screens
// (home, program, engage, guide, ticket); register, arrival and ticket recovery keep their own focused flow.
const ICONS = {
  home: <svg viewBox="0 0 24 24"><path d="M4 11.5 12 5l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5h-5v5H5a1 1 0 0 1-1-1z" /></svg>,
  schedule: <svg viewBox="0 0 24 24"><rect x="4" y="5.5" width="16" height="14" rx="2.5" /><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" /></svg>,
  live: <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="2" /><path d="M8 8a5.7 5.7 0 0 0 0 8M16 8a5.7 5.7 0 0 1 0 8M5.2 5.2a9.7 9.7 0 0 0 0 13.6M18.8 5.2a9.7 9.7 0 0 1 0 13.6" /></svg>,
  guide: <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5" /><path d="M12 11v5.5M12 7.8v.2" /></svg>,
  ticket: <svg viewBox="0 0 24 24"><path d="M4 6.5h16v3.2a2.3 2.3 0 0 0 0 4.6v3.2H4v-3.2a2.3 2.3 0 0 0 0-4.6z" /><path d="M12 8.5v1M12 11.5v1M12 14.5v1" /></svg>,
};

function Tabs({ slug }: { slug: string }) {
  const path = usePathname() ?? "";
  const params = useSearchParams();
  const base = `/event/${encodeURIComponent(slug)}`;
  const rest = path.startsWith(base) ? path.slice(base.length).replace(/\/$/, "") : null;
  if (rest === null || !["", "/home", "/program", "/engage", "/ticket"].includes(rest)) return null;
  const preview = params?.get("preview") ? `preview=${encodeURIComponent(params.get("preview")!)}` : "";
  const q = (extra = "") => { const all = [extra, preview].filter(Boolean).join("&"); return all ? `?${all}` : ""; };
  const ticketView = rest === "/ticket" || (rest === "/home" && ["qr", "application"].includes(params?.get("view") ?? ""));
  const current = ticketView ? "ticket" : rest === "/home" ? "home" : rest === "/program" ? "schedule" : rest === "/engage" ? "live" : rest === "" ? "guide" : "";
  const items: Array<[keyof typeof ICONS, string, string]> = [
    ["home", "홈", `${base}/home${q()}`],
    ["schedule", "프로그램", `${base}/program${q("from=home")}`],
    ["live", "라이브 이벤트", `${base}/engage${q()}`],
    ["guide", "안내", `${base}${q()}`],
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

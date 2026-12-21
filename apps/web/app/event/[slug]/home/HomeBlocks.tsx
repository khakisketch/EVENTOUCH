"use client";

import type { ReactNode } from "react";
import { sessionDayLabel, type HomeEventTime, type HomeSession } from "../../../../lib/attendee-now";
import B from "./home-blocks.module.css";

// 참가자 홈의 블록(시안 06·11): 행사 정보 + 「내 티켓 보기」, 오늘의 프로그램, 오시는 길, 공지사항, 운영자가 더한 글.
// The four tiles and the stories stay as they were; these sit around them in the order the operator chose
// (homeMenus.blocks). A block with nothing to say draws nothing on the public page; the console preview
// keeps a quiet placeholder so the operator sees where it goes.

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function HomeInfoBlock({ eventName, event, venue, hasTicket, canApply, live, onTicket }: {
  eventName: string;
  event: HomeEventTime;
  venue: string;
  hasTicket: boolean;
  canApply: boolean;
  live: boolean;
  onTicket?: () => void;
}) {
  const when = [event.date && DATE.test(event.date) ? sessionDayLabel(event.date) : "", event.start && event.end ? `${event.start} – ${event.end}` : event.start ?? ""].filter(Boolean).join("  ");
  const cta = hasTicket ? "내 티켓 보기" : canApply ? "신청하고 티켓 받기" : "내 티켓 찾기";
  return (
    <section className={B.info} aria-label="행사 정보" data-home-block="info">
      <h2 className={B.infoTitle}>{eventName}</h2>
      {when ? <p className={B.infoLine}>{when}</p> : null}
      {venue.trim() ? <p className={B.infoPlace}>{venue.trim()}</p> : null}
      <button type="button" className={B.cta} disabled={!live} onClick={onTicket} data-home-ticket-cta="">{cta}</button>
    </section>
  );
}

export function HomeTodayProgram({ sessions, clock, event, href, preview }: {
  sessions: HomeSession[];
  clock: { date: string; time: string } | null;
  event: HomeEventTime;
  href?: string;
  preview: boolean;
}) {
  const day = clock?.date && sessions.some((session) => session.date === clock.date) ? clock.date
    : event.date && sessions.some((session) => session.date === event.date) ? event.date
    : [...sessions].map((session) => session.date).sort()[0] ?? "";
  const today = sessions.filter((session) => session.date === day).sort((a, b) => a.start.localeCompare(b.start)).slice(0, 4);
  if (!today.length && !preview) return null;
  const isToday = Boolean(clock && day === clock.date);
  return (
    <section className={B.block} aria-label="오늘의 프로그램" data-home-block="program">
      <h2 className={B.blockTitle}>{isToday || !day ? "오늘의 프로그램" : `프로그램 · ${sessionDayLabel(day)}`}</h2>
      {today.length ? (
        <ul className={B.rows}>
          {today.map((session) => (
            <li key={session.id} className={B.row}>
              <time className={B.time}>{session.start}</time>
              <span className={B.rowText}><strong>{session.title}</strong>{session.place ? <small>{session.place}</small> : null}</span>
            </li>
          ))}
        </ul>
      ) : <p className={B.empty}>프로그램을 등록하면 오늘 일정이 여기에 보입니다.</p>}
      {href ? <a className={B.more} href={href}>전체 일정 보기</a> : null}
    </section>
  );
}

export function HomeVenueBlock({ venue, href, preview }: { venue: string; href?: string; preview: boolean }) {
  if (!venue.trim() && !preview) return null;
  return (
    <section className={B.block} aria-label="오시는 길" data-home-block="venue">
      <h2 className={B.blockTitle}>오시는 길</h2>
      <p className={B.body}>{venue.trim() || "행사장 이름을 등록하면 여기에 보입니다."}</p>
      {href && venue.trim() ? <a className={B.more} href={href}>위치·찾아오는 방법 보기</a> : null}
    </section>
  );
}

export function HomeNoticeBlock({ notices, live, onOpen, preview }: {
  notices: Array<{ id: string; title: string; pinned?: boolean }>;
  live: boolean;
  onOpen?: () => void;
  preview: boolean;
}) {
  if (!notices.length && !preview) return null;
  const top = [...notices].sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned))).slice(0, 3);
  return (
    <section className={B.block} aria-label="공지사항" data-home-block="notice">
      <h2 className={B.blockTitle}>공지사항</h2>
      {top.length ? (
        <ul className={B.rows}>
          {top.map((notice) => (
            <li key={notice.id || notice.title} className={B.row}>
              <span className={B.rowText}><strong>{notice.pinned ? <i className={B.pin}>고정</i> : null}{notice.title}</strong></span>
            </li>
          ))}
        </ul>
      ) : <p className={B.empty}>공지를 올리면 최근 공지가 여기에 보입니다.</p>}
      {top.length && live && onOpen ? <button type="button" className={B.more} onClick={onOpen}>공지 모두 보기</button> : null}
    </section>
  );
}

export function HomeCustomBlock({ title, body }: { title: string; body: string }) {
  return (
    <section className={B.block} aria-label={title} data-home-block="custom">
      <h2 className={B.blockTitle}>{title}</h2>
      {body ? <p className={B.body}>{body}</p> : null}
    </section>
  );
}

const TAB_ICONS: Record<string, ReactNode> = {
  home: <svg viewBox="0 0 24 24"><path d="M4 11.5 12 5l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5h-5v5H5a1 1 0 0 1-1-1z" /></svg>,
  schedule: <svg viewBox="0 0 24 24"><rect x="4" y="5.5" width="16" height="14" rx="2.5" /><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" /></svg>,
  live: <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="2" /><path d="M8 8a5.7 5.7 0 0 0 0 8M16 8a5.7 5.7 0 0 1 0 8M5.2 5.2a9.7 9.7 0 0 0 0 13.6M18.8 5.2a9.7 9.7 0 0 1 0 13.6" /></svg>,
  guide: <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5" /><path d="M12 11v5.5M12 7.8v.2" /></svg>,
  ticket: <svg viewBox="0 0 24 24"><path d="M4 6.5h16v3.2a2.3 2.3 0 0 0 0 4.6v3.2H4v-3.2a2.3 2.3 0 0 0 0-4.6z" /><path d="M12 8.5v1M12 11.5v1M12 14.5v1" /></svg>,
};

/** 아래 고정 탭(시안 11): 홈 · 일정 · 라이브 이벤트 · 안내 · 내 티켓. Each is an existing screen; 홈 is where the attendee is. */
export function HomeBottomTabs({ slug, guideQuery = "", live, onTicket }: { slug: string; guideQuery?: string; live: boolean; onTicket?: () => void }) {
  const base = `/event/${encodeURIComponent(slug)}`;
  const link = (id: string, label: string, href: string) => (
    <a key={id} className={B.tab} href={live ? href : undefined} aria-disabled={!live || undefined}>{TAB_ICONS[id]}<span>{label}</span></a>
  );
  return (
    <nav className={B.tabs} aria-label="참가자 메뉴" data-home-tabs="">
      <a className={B.tab} aria-current="page" href={live ? `${base}/home` : undefined} aria-disabled={!live || undefined}>{TAB_ICONS.home}<span>홈</span></a>
      {link("schedule", "일정", `${base}/program?from=home`)}
      {link("live", "라이브 이벤트", `${base}/engage`)}
      {link("guide", "안내", `${base}${guideQuery}`)}
      <button type="button" className={B.tab} disabled={!live} onClick={onTicket}>{TAB_ICONS.ticket}<span>내 티켓</span></button>
    </nav>
  );
}

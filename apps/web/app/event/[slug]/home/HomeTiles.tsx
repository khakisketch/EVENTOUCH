"use client";

import { Fragment } from "react";
import type { ReactNode } from "react";
import { tileOrder, type HomeTile } from "../../../../lib/attendee-home-menus";
import { useNoticeViewer, useStorySeen, type HomeStory } from "./HomeStories";
import T from "./home-tiles.module.css";

// 참가자 홈 네 칸 (2026-12-23 소유자 그림): 모바일 티켓 · 행사 안내 · 공지사항 · 프로그램. Each carries its one live line: the ticket
// says in or out, 행사 안내 what it holds (the schedule and the place), the notices how many are new (they open as stories) and
// 프로그램 how many events are open now. The application itself stays under the ticket.

export type HomeEntryState = { state: "in" | "out" | "before" | "other"; label: string };

export default function HomeTiles({ slug, eventName = "", avatar = null, stories, entry, application, hasTicket, canApply = true, recoveryBlocked = false, running = 0, guideQuery = "", preview = false, order, onOpen, buttonRef }: {
  slug: string;
  /** 행사 설정 「메뉴 칸 순서」. 없으면 모바일 티켓 · 행사 안내 · 공지사항 · 프로그램. */
  order?: HomeTile[];
  /** The event as the stories' account: its name and keyvisual. */
  eventName?: string;
  avatar?: string | null;
  stories: HomeStory[];
  entry: HomeEntryState | null;
  application: string | null;
  hasTicket: boolean;
  /** Registration is open: with no ticket, the ticket tile says 「신청하기」; otherwise 「내 티켓 찾기」 (what the ticket screen offers then). */
  canApply?: boolean;
  recoveryBlocked?: boolean;
  /** How many events can be taken part in now. */
  running?: number;
  guideQuery?: string;
  preview?: boolean;
  onOpen?: (key: "qr" | "notice") => void;
  /** Hands each button over so ← from the screen it opened returns focus to its tile. */
  buttonRef?: (key: "qr" | "notice", node: HTMLButtonElement | null) => void;
}) {
  const { seen, remember } = useStorySeen(slug);
  const fresh = stories.filter((story) => !seen.has(story.id)).length;
  const live = !preview && Boolean(onOpen);
  // The 공지사항 tile opens the notices as stories (owner 2026-12-10 「원형 피드를 누르면 나오는 그것처럼」),
  // starting at the first unread one; each one shown counts as read.
  const { show, viewer } = useNoticeViewer(stories, seen, remember, {
    name: eventName || "공지",
    avatar,
    imageSrc: (fileId) => `/api/public/events/${encodeURIComponent(slug)}/files/${encodeURIComponent(fileId)}`,
  });

  const noticeTile = (
    <Tile
      id="notice"
      label="공지사항"
      icon={<InfoIcon />}
      note={fresh ? `새 소식 ${fresh}` : stories.length ? `${stories.length}개` : "아직 없어요"}
      fresh={fresh > 0}
      disabled={!live}
      // With notices, the stories; with none, the (empty) notice screen.
      onClick={(button) => { if (stories.length) show(button); else onOpen?.("notice"); }}
      buttonRef={(node) => buttonRef?.("notice", node)}
    />
  );
  const base = `/event/${encodeURIComponent(slug)}`;
  // The application's own status speaks when it is not a plain confirmed ticket (승인 대기, 대기 명단 …).
  const ticketNote = entry ? <span className={T.state} data-state={entry.state}>{entry.label}</span>
    : hasTicket ? (application && application !== "참가 확정" ? application : "입장 QR")
      : canApply ? "신청하기" : recoveryBlocked ? "신청 확인" : "내 티켓 찾기";

  const tiles: Record<HomeTile, ReactNode> = {
    qr: (
      <Tile
        id="qr"
        label="모바일 티켓"
        icon={<TicketIcon />}
        note={ticketNote}
        strong={!hasTicket && canApply}
        disabled={!live}
        onClick={() => onOpen?.("qr")}
        buttonRef={(node) => buttonRef?.("qr", node)}
      />
    ),
    // Both are public pages, so neither needs a ticket.
    guide: <Tile id="guide" label="행사 안내" icon={<CalendarIcon />} note="일정 · 장소" disabled={!live} href={live && slug ? `${base}${guideQuery}` : undefined} />,
    notice: noticeTile,
    program: <Tile id="program" label="프로그램" icon={<ProgramIcon />} note={running ? `${running}개 진행 중` : "라이브 이벤트"} fresh={running > 0} disabled={!live} href={live && slug ? `${base}/program` : undefined} />,
  };

  return (
    <>
      <nav className={T.grid} aria-label="참가 메뉴">
        {tileOrder(order).map((key) => <Fragment key={key}>{tiles[key]}</Fragment>)}
      </nav>
      {viewer}
    </>
  );
}

function Tile({ id, label, icon, note, fresh = false, strong = false, disabled, onClick, href, buttonRef }: {
  id: string;
  label: string;
  icon: ReactNode;
  note: ReactNode;
  fresh?: boolean;
  /** The note is the thing to do here (신청하기): in the event color, with no dot. */
  strong?: boolean;
  disabled: boolean;
  onClick?: (button: HTMLButtonElement) => void;
  /** A tile that leaves the home (행사 안내, 프로그램) is a link. */
  href?: string;
  buttonRef?: (node: HTMLButtonElement | null) => void;
}) {
  const inner = <>
    {fresh ? <i className={T.dot} aria-hidden="true" /> : null}
    <span className={T.icon} aria-hidden="true">{icon}</span>
    <span className={T.label}>{label}</span>
    <span className={T.note}>{note}</span>
  </>;
  const marked = fresh || strong || undefined;
  if (href !== undefined || !onClick) {
    return <a className={T.tile} data-home-tile={id} data-fresh={marked} href={disabled ? undefined : href} aria-disabled={disabled || undefined}>{inner}</a>;
  }
  return (
    <button ref={buttonRef} type="button" className={T.tile} data-home-tile={id} data-fresh={marked} disabled={disabled} onClick={(event) => onClick(event.currentTarget)}>
      {inner}
    </button>
  );
}

function TicketIcon() {
  return <svg viewBox="0 0 24 24"><path d="M4 6.5h16v3.2a2.3 2.3 0 0 0 0 4.6v3.2H4v-3.2a2.3 2.3 0 0 0 0-4.6z" /><path d="M12 8.5v1M12 11.5v1M12 14.5v1" /></svg>;
}
function CalendarIcon() {
  return <svg viewBox="0 0 24 24"><rect x="4" y="5.5" width="16" height="14.5" rx="2.5" /><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" /></svg>;
}
function InfoIcon() {
  return <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5" /><path d="M12 11v5.5M12 7.8v.2" /></svg>;
}
function ProgramIcon() {
  return <svg viewBox="0 0 24 24"><circle cx="7.5" cy="7.5" r="3" /><circle cx="16.5" cy="7.5" r="3" /><circle cx="7.5" cy="16.5" r="3" /><circle cx="15.8" cy="15.8" r="2.6" /><path d="M17.8 17.8l2.7 2.7" /></svg>;
}

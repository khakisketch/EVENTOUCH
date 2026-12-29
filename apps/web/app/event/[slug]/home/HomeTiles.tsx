"use client";

import { Fragment, type ReactNode } from "react";
import { tileOrder, type HomeTile } from "../../../../lib/attendee-home-menus";
import AttendeeListRow, { AttendeeList } from "../ui/AttendeeListRow";
import { useNoticeViewer, useStorySeen, type HomeStory } from "./HomeStories";
import T from "./home-tiles.module.css";

// 참가자 홈 네 칸 (2026-12-23 소유자 그림): 모바일 티켓 · 행사 안내 · 공지사항 · 프로그램, 한 줄에 하나씩 (2026-12-29 소유자). Each carries its
// one live line: the ticket says in or out, 행사 안내 what it holds (the schedule and the place), the notices how many are new (they
// open as stories) and 프로그램 how many events are open now. The application itself stays under the ticket.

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
  // The console's preview and thumbnails are pictures of the rows: nothing to press.
  const live = !preview && Boolean(onOpen) && Boolean(slug);
  // The 공지사항 tile opens the notices as stories (owner 2026-12-10 「원형 피드를 누르면 나오는 그것처럼」),
  // starting at the first unread one; each one shown counts as read.
  const { show, viewer } = useNoticeViewer(stories, seen, remember, {
    name: eventName || "공지",
    avatar,
    imageSrc: (fileId) => `/api/public/events/${encodeURIComponent(slug)}/files/${encodeURIComponent(fileId)}`,
  });

  const base = `/event/${encodeURIComponent(slug)}`;
  // The application's own status speaks when it is not a plain confirmed ticket (승인 대기, 대기 명단 …).
  const ticketNote = entry ? entry.label
    : hasTicket ? (application && application !== "참가 확정" ? application : "입장 QR")
      : canApply ? "신청하기" : recoveryBlocked ? "신청 확인" : "내 티켓 찾기";

  const tiles: Record<HomeTile, ReactNode> = {
    qr: (
      <AttendeeListRow
        large
        data-home-tile="qr"
        icon={<TicketIcon />}
        title="모바일 티켓"
        meta={ticketNote}
        active={entry?.state === "in" || (!hasTicket && canApply)}
        picture={!live}
        onClick={() => onOpen?.("qr")}
        ref={(node) => buttonRef?.("qr", node)}
      />
    ),
    // Both are public pages, so neither needs a ticket.
    guide: <AttendeeListRow large data-home-tile="guide" icon={<CalendarIcon />} title="행사 안내" meta="일정 · 장소" picture={!live} href={`${base}${guideQuery}`} prefetch={false} />,
    notice: (
      <AttendeeListRow
        large
        data-home-tile="notice"
        icon={<InfoIcon />}
        title="공지사항"
        meta={fresh ? `새 소식 ${fresh}` : stories.length ? `${stories.length}개` : "아직 없어요"}
        active={fresh > 0}
        picture={!live}
        // With notices, the stories; with none, the (empty) notice screen.
        onClick={(button) => { if (stories.length) show(button); else onOpen?.("notice"); }}
        ref={(node) => buttonRef?.("notice", node)}
      />
    ),
    program: <AttendeeListRow large data-home-tile="program" icon={<ProgramIcon />} title="프로그램" meta={running ? `${running}개 진행 중` : "라이브 이벤트"} active={running > 0} picture={!live} href={`${base}/program`} prefetch={false} />,
  };

  return (
    <>
      <nav className={T.menu} aria-label="참가 메뉴">
        <AttendeeList>
          {tileOrder(order).map((key) => <Fragment key={key}>{tiles[key]}</Fragment>)}
        </AttendeeList>
      </nav>
      {viewer}
    </>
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

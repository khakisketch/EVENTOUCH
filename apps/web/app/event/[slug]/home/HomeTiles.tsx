"use client";

import type { ReactNode } from "react";
import { useNoticeViewer, useStorySeen, type HomeStory } from "./HomeStories";
import T from "./home-tiles.module.css";

// 참가자 홈 네 칸 (2026-12-10, 소유자 시안 「행사 키비주얼 + 모바일 티켓 · 신청 정보 · 공지사항 · 프로그램」).
// The four tiles of the plan, each carrying the one live fact that belongs to it, so nothing else needs
// to sit on the home: the ticket says in or out, 신청 정보 the application's status, the notices how many are
// new (and open them as stories), and 프로그램 goes straight to the timetable and the detailed program list.
// Reopened 2026-12-16 (기획안 p107·p112, 소유자 요청): the second tile is 신청 정보 again (it opens the application view that
// sits under the ticket; AD9⑥'s 행사 안내 tile is superseded — the guide page stays reachable from 행사장 정보 and the program
// page), and the fourth opens the program page itself, no longer the 참여하기 list (which moved under the tiles as the last
// of the extra menus).

export type HomeEntryState = { state: "in" | "out" | "before" | "other"; label: string };

export default function HomeTiles({ slug, eventName = "", avatar = null, stories, entry, application, hasTicket, canApply = true, recoveryBlocked = false, programsOpen = true, hasTimetable = false, preview = false, onOpen, buttonRef }: {
  slug: string;
  /** The event as the stories' account: its name and keyvisual. */
  eventName?: string;
  avatar?: string | null;
  stories: HomeStory[];
  entry: HomeEntryState | null;
  application: string | null;
  hasTicket: boolean;
  /** Registration is open: with no ticket, 신청 정보 says 「신청하기」; otherwise 「신청 내역 찾기」 (what the ticket screen offers then). */
  canApply?: boolean;
  recoveryBlocked?: boolean;
  /** The page builder's 프로그램 일정 switch: off, the program page does not exist, so the tile is a quiet, unpressable one. */
  programsOpen?: boolean;
  /** A timetable picture is published: the tile says 「타임테이블 · 상세」, otherwise 「상세 프로그램」. */
  hasTimetable?: boolean;
  preview?: boolean;
  onOpen?: (key: "qr" | "application" | "notice") => void;
  /** Hands each button over so ← from the screen it opened returns focus to its tile. */
  buttonRef?: (key: "qr" | "application" | "notice", node: HTMLButtonElement | null) => void;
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
      note={fresh ? `새 공지 ${fresh}` : stories.length ? `${stories.length}개` : "아직 없어요"}
      fresh={fresh > 0}
      // Unread notices outline the whole tile in the event color and carry their count in the corner
      // (owner 2026-12-14 "인스타처럼 새 알림이 왔다는 것을 표시" → "파란색으로 공지사항 테두리", 시안 ②).
      count={fresh}
      disabled={!live}
      // With notices, the stories; with none, the (empty) notice screen.
      onClick={(button) => { if (stories.length) show(button); else onOpen?.("notice"); }}
      buttonRef={(node) => buttonRef?.("notice", node)}
    />
  );
  // 프로그램 opens the program page (timetable picture and the programs by place) — public, so it needs no ticket.
  const programTile = (
    <Tile
      id="program"
      label="프로그램"
      icon={<ProgramIcon />}
      note={!programsOpen ? "공개 전" : hasTimetable ? "타임테이블 · 상세" : "상세 프로그램"}
      disabled={!live || !programsOpen}
      // Switched off the page does not exist: the tile is no link at all, only a dimmed notice that it is not open yet.
      rest={!programsOpen}
      href={live && programsOpen && slug ? `/event/${encodeURIComponent(slug)}/program?from=home` : undefined}
    />
  );

  return (
    <>
      <nav className={T.grid} aria-label="참가 메뉴">
        {/* The ticket tile says in or out; 신청 정보 opens the application view (the 「내 신청 정보」 under the ticket) and
            carries the application's status (기획안 p107 ①②, owner 2026-12-16). */}
        <Tile
          id="qr"
          label="모바일 티켓"
          icon={<TicketIcon />}
          note={entry ? <span className={T.state} data-state={entry.state}>{entry.label}</span> : hasTicket ? "입장 QR" : "신청 확인"}
          disabled={!live}
          onClick={() => onOpen?.("qr")}
          buttonRef={(node) => buttonRef?.("qr", node)}
        />
        <Tile
          id="application"
          label="신청 정보"
          icon={<GuideIcon />}
          note={application ?? (hasTicket ? "내 신청 내용" : canApply ? "신청하기" : recoveryBlocked ? "신청 확인" : "신청 내역 찾기")}
          disabled={!live}
          onClick={() => onOpen?.("application")}
          buttonRef={(node) => buttonRef?.("application", node)}
        />
        {noticeTile}
        {programTile}
      </nav>
      {viewer}
    </>
  );
}

function Tile({ id, label, icon, note, fresh = false, count = 0, disabled, rest = false, onClick, href, buttonRef }: {
  id: string;
  label: string;
  icon: ReactNode;
  note: ReactNode;
  fresh?: boolean;
  /** Unread items: drawn as a number in the corner (instead of the dot) with the tile outlined. */
  count?: number;
  disabled: boolean;
  /** Not open yet: a dimmed plain block, neither a button nor a link. */
  rest?: boolean;
  onClick?: (button: HTMLButtonElement) => void;
  /** A tile that leaves the home (프로그램) is a link. */
  href?: string;
  buttonRef?: (node: HTMLButtonElement | null) => void;
}) {
  const inner = <>
    {count > 0 ? <b className={T.count} aria-hidden="true">{count > 99 ? "99+" : count}</b> : fresh ? <i className={T.dot} aria-hidden="true" /> : null}
    <span className={T.icon} aria-hidden="true">{icon}</span>
    <span className={T.label}>{label}</span>
    <span className={T.note}>{note}</span>
  </>;
  if (rest) return <div className={T.tile} data-home-tile={id} data-rest="">{inner}</div>;
  if (href !== undefined || !onClick) {
    return <a className={T.tile} data-home-tile={id} href={disabled ? undefined : href} aria-disabled={disabled || undefined}>{inner}</a>;
  }
  return (
    <button ref={buttonRef} type="button" className={T.tile} data-home-tile={id} data-fresh={fresh || undefined} data-alert={count > 0 || undefined} disabled={disabled} onClick={(event) => onClick(event.currentTarget)}>
      {inner}
    </button>
  );
}

function TicketIcon() {
  return <svg viewBox="0 0 24 24"><path d="M4 6.5h16v3.2a2.3 2.3 0 0 0 0 4.6v3.2H4v-3.2a2.3 2.3 0 0 0 0-4.6z" /><path d="M12 8.5v1M12 11.5v1M12 14.5v1" /></svg>;
}
function GuideIcon() {
  // 신청 정보: a form sheet with its lines.
  return <svg viewBox="0 0 24 24"><rect x="5" y="3.5" width="14" height="17" rx="2.5" /><path d="M8.5 8.5h7M8.5 12h7M8.5 15.5h4" /></svg>;
}
function InfoIcon() {
  return <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5" /><path d="M12 11v5.5M12 7.8v.2" /></svg>;
}
function ProgramIcon() {
  return <svg viewBox="0 0 24 24"><circle cx="7.5" cy="7.5" r="3" /><circle cx="16.5" cy="7.5" r="3" /><circle cx="7.5" cy="16.5" r="3" /><circle cx="15.8" cy="15.8" r="2.6" /><path d="M17.8 17.8l2.7 2.7" /></svg>;
}

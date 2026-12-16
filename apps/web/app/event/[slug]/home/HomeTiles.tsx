"use client";

import type { ReactNode } from "react";
import { useNoticeViewer, useStorySeen, type HomePlayCircle, type HomeStory } from "./HomeStories";
import T from "./home-tiles.module.css";

// 참가자 홈 네 칸 (2026-12-10, 소유자 시안 「행사 키비주얼 + 모바일 티켓 · 신청 정보 · 공지사항 · 프로그램」).
// The four tiles of the plan, each carrying the one live fact that belongs to it, so nothing else needs
// to sit on the home: the ticket says in or out (or the application's status), 행사 안내 links out, the notices how many are
// new (and open the plain notice list — owner 2026-12-10: "인스타처럼 말고 그냥 보여주자"), the programs how many are open or the roulette's time left.

export type HomeEntryState = { state: "in" | "out" | "before" | "other"; label: string };

export default function HomeTiles({ slug, eventName = "", avatar = null, stories, play, entry, application, hasTicket, preview = false, guideQuery, onOpen }: {
  slug: string;
  /** The event as the stories' account: its name and keyvisual. */
  eventName?: string;
  avatar?: string | null;
  stories: HomeStory[];
  /** Open programs or roulette (null when nothing is open; the tile then says so). */
  play: HomePlayCircle | null;
  entry: HomeEntryState | null;
  application: string | null;
  hasTicket: boolean;
  preview?: boolean;
  /** Carried onto the 행사 안내 link so the console preview stays a registered attendee's view there too. */
  guideQuery?: string;
  onOpen?: (key: "qr" | "notice" | "play") => void;
}) {
  const { seen, remember } = useStorySeen(slug);
  const fresh = stories.filter((story) => !seen.has(story.id)).length;
  const playKey = play ? `play:${play.key}` : "";
  const playNew = Boolean(play) && !seen.has(playKey);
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
    />
  );
  const playTile = (
    <Tile
      id="play"
      label="프로그램"
      icon={<ProgramIcon />}
      note={play ? play.note : "열린 프로그램 없음"}
      fresh={playNew}
      disabled={!live}
      onClick={() => { if (play) remember(playKey); onOpen?.("play"); }}
    />
  );

  return (
    <>
      <nav className={T.grid} aria-label="참가 메뉴">
        {/* The ticket screen also holds the folded 내 신청 정보, so the plan's 신청 정보 tile became 행사 안내
            (owner 2026-12-11 "신청 정보와 모바일 티켓이 중복"); the ticket tile carries the application's status. */}
        <Tile
          id="qr"
          label="모바일 티켓"
          icon={<TicketIcon />}
          note={entry ? <span className={T.state} data-state={entry.state}>{entry.label}</span> : application ?? (hasTicket ? "입장 QR" : "신청 확인")}
          disabled={!live}
          onClick={() => onOpen?.("qr")}
        />
        <Tile
          id="guide"
          label="행사 안내"
          icon={<GuideIcon />}
          note="일정 · 장소"
          disabled={!live}
          href={live && slug ? `/event/${encodeURIComponent(slug)}${guideQuery ?? ""}` : undefined}
        />
        {noticeTile}
        {playTile}
      </nav>
      {viewer}
    </>
  );
}

function Tile({ id, label, icon, note, fresh = false, count = 0, disabled, onClick, href }: {
  id: string;
  label: string;
  icon: ReactNode;
  note: ReactNode;
  fresh?: boolean;
  /** Unread items: drawn as a number in the corner (instead of the dot) with the tile outlined. */
  count?: number;
  disabled: boolean;
  onClick?: (button: HTMLButtonElement) => void;
  /** A tile that leaves the home (행사 안내) is a link. */
  href?: string;
}) {
  const inner = <>
    {count > 0 ? <b className={T.count} aria-hidden="true">{count > 99 ? "99+" : count}</b> : fresh ? <i className={T.dot} aria-hidden="true" /> : null}
    <span className={T.icon} aria-hidden="true">{icon}</span>
    <span className={T.label}>{label}</span>
    <span className={T.note}>{note}</span>
  </>;
  if (href !== undefined || !onClick) {
    return <a className={T.tile} data-home-tile={id} href={disabled ? undefined : href} aria-disabled={disabled || undefined}>{inner}</a>;
  }
  return (
    <button type="button" className={T.tile} data-home-tile={id} data-fresh={fresh || undefined} data-alert={count > 0 || undefined} disabled={disabled} onClick={(event) => onClick(event.currentTarget)}>
      {inner}
    </button>
  );
}

function TicketIcon() {
  return <svg viewBox="0 0 24 24"><path d="M4 6.5h16v3.2a2.3 2.3 0 0 0 0 4.6v3.2H4v-3.2a2.3 2.3 0 0 0 0-4.6z" /><path d="M12 8.5v1M12 11.5v1M12 14.5v1" /></svg>;
}
function GuideIcon() {
  return <svg viewBox="0 0 24 24"><rect x="4" y="5.5" width="16" height="14" rx="2.5" /><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" /></svg>;
}
function InfoIcon() {
  return <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5" /><path d="M12 11v5.5M12 7.8v.2" /></svg>;
}
function ProgramIcon() {
  return <svg viewBox="0 0 24 24"><circle cx="7.5" cy="7.5" r="3" /><circle cx="16.5" cy="7.5" r="3" /><circle cx="7.5" cy="16.5" r="3" /><circle cx="15.8" cy="15.8" r="2.6" /><path d="M17.8 17.8l2.7 2.7" /></svg>;
}

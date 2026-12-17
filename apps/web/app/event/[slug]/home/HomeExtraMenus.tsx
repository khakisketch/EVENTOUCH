"use client";

import type { ReactNode } from "react";
import { homeExtraEntries, type HomeExtraInput, type HomeExtraEntry } from "../../../../lib/attendee-home-extras";
import AttendeeListRow, { AttendeeList } from "../ui/AttendeeListRow";
import AttendeeStateMessage from "../ui/AttendeeStateMessage";
import T from "./home-tiles.module.css";

// 참가자 홈의 「추가 메뉴」 (2026-12-16, 기획안 p107, 소유자 요청): under the four tiles, one row for each feature the operator
// has switched on. Each row opens a screen that already exists (a home tab, a section of the engage screen, or the venue
// part of the 행사 안내 page); the rows that take part need the ticket, like the 참여하기 list, and say so.
// 2026-12-17 (기획안 p107 ⑤~⑭): a menu the operator switched on is a row at once, even with nothing open (the screen says
// 준비 중). There is no hub row and no row per program; the only per-program rows are the photo events
// when there are several (p120). The 참여하기 list stays a screen (the 투표/설문 row when polls and teams both exist, the engage screen's 「다른 참여 보기」), not a row.
// A browser with no ticket gets the 참여하기 hub's own arrangement (DESIGN.md 「티켓이 있으면 열려요」): the rows it can use
// first (행사장 정보), then one explanation with the same ticket actions the hub shows, then the locked rows.

export type HomeExtraOpen = (tab: "lucky" | "roulette" | "vote" | "stamp" | "play") => void;
type ExtraTab = "lucky" | "roulette" | "vote" | "stamp" | "play";

function hrefOf(slug: string, entry: HomeExtraEntry, guideQuery: string): string {
  const base = `/event/${encodeURIComponent(slug)}`;
  if (entry.target.kind === "engage") return `${base}/engage?type=${entry.target.type}`;
  if (entry.target.kind === "program") return `${base}/engage?program=${encodeURIComponent(entry.target.id)}`;
  // ?from=home tells the guide page this visitor came from the row, so an empty place says 「준비 중」 (a QR visitor sees nothing).
  if (entry.target.kind === "venue") return `${base}${guideQuery ? `${guideQuery}&from=home` : "?from=home"}#public-venue`;
  return base;
}

export default function HomeExtraMenus({ slug, hasTicket, live, guideQuery = "", ticketPanel = null, onOpen, buttonRef, ...input }: HomeExtraInput & {
  slug: string;
  hasTicket: boolean;
  /** False in the console preview: the rows show what the phone draws and go nowhere. */
  live: boolean;
  guideQuery?: string;
  /** The explanation and ticket actions a browser with no ticket sees (the hub's own); the preview shows the plain sentence. */
  ticketPanel?: ReactNode;
  onOpen?: HomeExtraOpen;
  /** Hands each home-tab row over so ← from its screen returns focus to the row that opened it. */
  buttonRef?: (key: ExtraTab, node: HTMLButtonElement | null) => void;
}) {
  const entries = homeExtraEntries(input);
  if (!entries.length) return null;
  const lock = (needsTicket: boolean) => !live || (needsTicket && !hasTicket);
  const lockedWord = (needsTicket: boolean) => live && needsTicket && !hasTicket ? "티켓 필요" : undefined;
  const entryRow = (entry: HomeExtraEntry) => entry.target.kind === "tab" ? (
    <AttendeeListRow key={entry.key} ref={(node) => buttonRef?.((entry.target as { tab: ExtraTab }).tab, node)}
      icon={entry.icon} title={entry.label} meta={entry.meta}
      onClick={() => onOpen?.((entry.target as { tab: ExtraTab }).tab)}
      disabled={lock(entry.needsTicket)} trailing={lockedWord(entry.needsTicket)} className={T.extraRow} />
  ) : (
    <AttendeeListRow key={entry.key} icon={entry.icon} title={entry.label} meta={entry.meta}
      href={live && slug ? hrefOf(slug, entry, guideQuery) : undefined} onClick={live ? undefined : () => {}}
      disabled={lock(entry.needsTicket)} trailing={lockedWord(entry.needsTicket)} className={T.extraRow} />
  );

  if (hasTicket) {
    return (
      <nav className={T.extras} aria-label="추가 메뉴" data-home-extras="">
        <AttendeeList className={T.extraList}>{entries.map(entryRow)}</AttendeeList>
      </nav>
    );
  }
  // No ticket: what can be used, the one explanation, then what waits for a ticket. A locked row never sits above a usable one.
  const usable = entries.filter((entry) => !entry.needsTicket);
  const waiting = entries.filter((entry) => entry.needsTicket);
  const explanation = ticketPanel ?? <AttendeeStateMessage kind="info" icon="ticket" title="참여하려면 티켓을 확인해 주세요." />;
  return (
    <nav className={T.extraStack} aria-label="추가 메뉴" data-home-extras="" data-home-no-ticket="">
      {usable.length ? (
        <div className={T.extras} data-home-extras-open="">
          <AttendeeList className={T.extraList}>{usable.map(entryRow)}</AttendeeList>
        </div>
      ) : null}
      {waiting.length ? (
        <>
          <div className={T.extraNeed} data-home-ticket-panel="">{explanation}</div>
          <div className={T.extras} data-home-extras-locked="">
            <h2 className={T.extraHeading}>티켓이 있으면 열려요</h2>
            <AttendeeList className={T.extraList}>{waiting.map(entryRow)}</AttendeeList>
          </div>
        </>
      ) : null}
    </nav>
  );
}

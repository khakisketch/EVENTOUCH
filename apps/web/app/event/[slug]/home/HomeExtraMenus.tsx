"use client";

import type { ReactNode } from "react";
import { homeExtraEntries, homeProgramEntries, type HomeExtraInput, type HomeExtraEntry } from "../../../../lib/attendee-home-extras";
import AttendeeListRow, { AttendeeList } from "../ui/AttendeeListRow";
import AttendeeStateMessage from "../ui/AttendeeStateMessage";
import T from "./home-tiles.module.css";

// 참가자 홈의 「추가 메뉴」 (2026-12-16, 기획안 p107, 소유자 요청): under the four tiles, one row for each feature the operator
// has switched on. Each row opens a screen that already exists (a home tab, a section of the engage screen, or the venue
// part of the 행사 안내 page); the rows that take part need the ticket, like the 참여하기 list, and say so. The last row is
// the 참여하기 list itself, kept as the way to see everything that is open at once.
// A browser with no ticket gets the 참여하기 hub's own arrangement (DESIGN.md 「티켓이 있으면 열려요」): the rows it can use
// first (행사장 정보, the hub), then one explanation with the same ticket actions the hub shows, then the locked rows.

// Two rows can open the 참여하기 list (투표/설문 when polls and teams both exist, and the hub row). The home is drawn again when
// the list is left, so the row that opened it is remembered here and is the one that takes the focus back.
const playOpener = { key: "hub" };

export type HomeExtraOpen = (tab: "lucky" | "vote" | "stamp" | "play") => void;

function hrefOf(slug: string, entry: HomeExtraEntry, guideQuery: string): string {
  const base = `/event/${encodeURIComponent(slug)}`;
  if (entry.target.kind === "engage") return `${base}/engage?type=${entry.target.type}`;
  if (entry.target.kind === "venue") return `${base}${guideQuery}#public-venue`;
  return base;
}

export default function HomeExtraMenus({ slug, hasTicket, live, guideQuery = "", playListed, playNote, ticketPanel = null, onOpen, buttonRef, ...input }: HomeExtraInput & {
  slug: string;
  hasTicket: boolean;
  /** False in the console preview: the rows show what the phone draws and go nowhere. */
  live: boolean;
  guideQuery?: string;
  /** The 참여하기 list has something to show (a game or a published program). */
  playListed: boolean;
  /** The 참여하기 row's live line (how many are open, the roulette's time left). */
  playNote?: string;
  /** The explanation and ticket actions a browser with no ticket sees (the hub's own); the preview shows the plain sentence. */
  ticketPanel?: ReactNode;
  onOpen?: HomeExtraOpen;
  /** Hands each home-tab row over so ← from its screen returns focus to the row that opened it. */
  buttonRef?: (key: "lucky" | "vote" | "stamp" | "play", node: HTMLButtonElement | null) => void;
}) {
  const entries = homeExtraEntries(input);
  const programs = homeProgramEntries(input.homeMenus, input.programs);
  if (!entries.length && !programs.length && !playListed) return null;
  const base = `/event/${encodeURIComponent(slug)}`;
  const lock = (needsTicket: boolean) => !live || (needsTicket && !hasTicket);
  const lockedWord = (needsTicket: boolean) => live && needsTicket && !hasTicket ? "티켓 필요" : undefined;
  const entryRow = (entry: HomeExtraEntry) => entry.target.kind === "tab" ? (
    <AttendeeListRow key={entry.key} ref={(node) => {
      const tab = (entry.target as { tab: "lucky" | "vote" | "stamp" | "play" }).tab;
      if (tab !== "play") buttonRef?.(tab, node);
      else if (node && entry.key === playOpener.key) buttonRef?.("play", node);
    }}
      icon={entry.icon} title={entry.label} meta={entry.meta}
      onClick={() => {
        const tab = (entry.target as { tab: "lucky" | "vote" | "stamp" | "play" }).tab;
        if (tab === "play") playOpener.key = entry.key;
        onOpen?.(tab);
      }}
      disabled={lock(entry.needsTicket)} trailing={lockedWord(entry.needsTicket)} className={T.extraRow} />
  ) : (
    <AttendeeListRow key={entry.key} icon={entry.icon} title={entry.label} meta={entry.meta}
      href={live && slug ? hrefOf(slug, entry, guideQuery) : undefined} onClick={live ? undefined : () => {}}
      disabled={lock(entry.needsTicket)} trailing={lockedWord(entry.needsTicket)} className={T.extraRow} />
  );
  const programRows = programs.map((program) => (
    <AttendeeListRow key={program.key} icon={program.icon} title={program.title} meta={program.meta || undefined}
      href={live && slug ? `${base}/engage?program=${encodeURIComponent(program.id)}` : undefined} onClick={live ? undefined : () => {}}
      disabled={lock(true)} trailing={lockedWord(true)} className={T.extraRow} />
  ));
  const hubRow = playListed ? (
    <AttendeeListRow key="play" ref={(node) => { if (node && playOpener.key === "hub") buttonRef?.("play", node); }} icon="draw" title="참여 프로그램 모두 보기" meta={playNote}
      onClick={() => { playOpener.key = "hub"; onOpen?.("play"); }} disabled={!live || !onOpen} className={T.extraRow} />
  ) : null;

  if (hasTicket) {
    return (
      <nav className={T.extras} aria-label="추가 메뉴" data-home-extras="">
        <AttendeeList className={T.extraList}>{entries.map(entryRow)}{programRows}{hubRow}</AttendeeList>
      </nav>
    );
  }
  // No ticket: what can be used, the one explanation, then what waits for a ticket. A locked row never sits above a usable one.
  const usable = entries.filter((entry) => !entry.needsTicket);
  const waiting = entries.filter((entry) => entry.needsTicket);
  const explanation = ticketPanel ?? <AttendeeStateMessage kind="info" icon="ticket" title="참여하려면 티켓을 확인해 주세요." />;
  return (
    <nav className={T.extraStack} aria-label="추가 메뉴" data-home-extras="" data-home-no-ticket="">
      {usable.length || hubRow ? (
        <div className={T.extras} data-home-extras-open="">
          <AttendeeList className={T.extraList}>{usable.map(entryRow)}{hubRow}</AttendeeList>
        </div>
      ) : null}
      {waiting.length || programRows.length ? (
        <>
          <div className={T.extraNeed} data-home-ticket-panel="">{explanation}</div>
          <div className={T.extras} data-home-extras-locked="">
            <h2 className={T.extraHeading}>티켓이 있으면 열려요</h2>
            <AttendeeList className={T.extraList}>{waiting.map(entryRow)}{programRows}</AttendeeList>
          </div>
        </>
      ) : null}
    </nav>
  );
}

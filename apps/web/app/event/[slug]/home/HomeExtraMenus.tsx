"use client";

import { homeExtraEntries, homeProgramEntries, type HomeExtraInput, type HomeExtraEntry } from "../../../../lib/attendee-home-extras";
import AttendeeListRow, { AttendeeList } from "../ui/AttendeeListRow";
import T from "./home-tiles.module.css";

// 참가자 홈의 「추가 메뉴」 (2026-12-16, 기획안 p107, 소유자 요청): under the four tiles, one row for each feature the operator
// has switched on. Each row opens a screen that already exists (a home tab, a section of the engage screen, or the venue
// part of the 행사 안내 page); the rows that take part need the ticket, like the 참여하기 list, and say so. The last row is
// the 참여하기 list itself, kept as the way to see everything that is open at once.

export type HomeExtraOpen = (tab: "lucky" | "vote" | "stamp" | "play") => void;

function hrefOf(slug: string, entry: HomeExtraEntry, guideQuery: string): string {
  const base = `/event/${encodeURIComponent(slug)}`;
  if (entry.target.kind === "engage") return `${base}/engage?type=${entry.target.type}`;
  if (entry.target.kind === "venue") return `${base}${guideQuery}#public-venue`;
  return base;
}

export default function HomeExtraMenus({ slug, hasTicket, live, guideQuery = "", playListed, playNote, onOpen, ...input }: HomeExtraInput & {
  slug: string;
  hasTicket: boolean;
  /** False in the console preview: the rows show what the phone draws and go nowhere. */
  live: boolean;
  guideQuery?: string;
  /** The 참여하기 list has something to show (a game or a published program). */
  playListed: boolean;
  /** The 참여하기 row's live line (how many are open, the roulette's time left). */
  playNote?: string;
  onOpen?: HomeExtraOpen;
}) {
  const entries = homeExtraEntries(input);
  const programs = homeProgramEntries(input.homeMenus, input.programs);
  if (!entries.length && !programs.length && !playListed) return null;
  const base = `/event/${encodeURIComponent(slug)}`;
  const lock = (needsTicket: boolean) => !live || (needsTicket && !hasTicket);
  const lockedWord = (needsTicket: boolean) => live && needsTicket && !hasTicket ? "티켓 필요" : undefined;
  return (
    <nav className={T.extras} aria-label="추가 메뉴" data-home-extras="">
      <AttendeeList className={T.extraList}>
        {entries.map((entry) => entry.target.kind === "tab" ? (
          <AttendeeListRow key={entry.key} icon={entry.icon} title={entry.label} meta={entry.meta}
            onClick={() => onOpen?.((entry.target as { tab: "lucky" | "vote" | "stamp" }).tab)}
            disabled={lock(entry.needsTicket)} trailing={lockedWord(entry.needsTicket)} className={T.extraRow} />
        ) : (
          <AttendeeListRow key={entry.key} icon={entry.icon} title={entry.label} meta={entry.meta}
            href={live && slug ? hrefOf(slug, entry, guideQuery) : undefined} onClick={live ? undefined : () => {}}
            disabled={lock(entry.needsTicket)} trailing={lockedWord(entry.needsTicket)} className={T.extraRow} />
        ))}
        {programs.map((program) => (
          <AttendeeListRow key={program.key} icon={program.icon} title={program.title} meta={program.meta || undefined}
            href={live && slug ? `${base}/engage?program=${encodeURIComponent(program.id)}` : undefined} onClick={live ? undefined : () => {}}
            disabled={lock(true)} trailing={lockedWord(true)} className={T.extraRow} />
        ))}
        {playListed ? (
          <AttendeeListRow key="play" icon="draw" title="참여 프로그램 모두 보기" meta={playNote}
            onClick={() => onOpen?.("play")} disabled={!live || !onOpen} className={T.extraRow} />
        ) : null}
      </AttendeeList>
    </nav>
  );
}

"use client";

import { Fragment, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { HOME_FEED_LIMIT, normalizeHomeStyle, readableInk, type HomePhoto, type HomeStyle } from "../../../../lib/attendee-home";
import { normalizeHomeMenus, type ConfigurableHomeMenu, type HomeMenus, type HomeProgram } from "../../../../lib/attendee-home-menus";
import { HOME_MENU_LABELS, PLAY_KEYS, homeExtraSignature, playMenuKeys } from "../../../../lib/attendee-home-extras";
import HomeHero from "./HomeHero";
import AttendeeSurface from "../ui/AttendeeSurface";
import AttendeeSectionHeader from "../ui/AttendeeSectionHeader";
import { homeLook } from "../../../../lib/attendee-look";
import { eventPhase, homeGuideLine, type HomeEventTime, type HomeSession } from "../../../../lib/attendee-now";
import type { HomePlayCircle, HomeStory } from "./HomeStories";
import HomeExtraMenus from "./HomeExtraMenus";
import HomeTiles, { type HomeEntryState } from "./HomeTiles";
import { HomeBottomTabs, HomeCustomBlock, HomeInfoBlock, HomeNoticeBlock, HomeTodayProgram, HomeVenueBlock } from "./HomeBlocks";
import { isCustomKey } from "../../../../lib/attendee-home-blocks";
import L from "./home-layouts.module.css";

export type HomeMenuKey = "qr" | "application" | "notice" | "play" | "lucky" | "roulette" | "vote" | "stamp";
type Menu = {
  key: HomeMenuKey;
  label: string;
  category: "Utility" | "info" | "Engagement";
};

export const HOME_MENUS: Menu[] = [
  { key: "qr", label: "모바일 티켓", category: "Utility" },
  { key: "notice", label: "공지사항", category: "info" },
  // 게임·투표·부스 인증은 홈에 따로 늘어놓지 않고 이 한 항목 안에 모은다(2026-12-01).
  { key: "play", label: "참여하기", category: "info" },
  // One name per feature (2026-12-16): the screen's header is the name of the row that opens it.
  { key: "lucky", label: HOME_MENU_LABELS.lucky, category: "info" },
  { key: "roulette", label: HOME_MENU_LABELS.roulette, category: "Engagement" },
  { key: "vote", label: HOME_MENU_LABELS.vote, category: "Engagement" },
  { key: "stamp", label: HOME_MENU_LABELS.stamp, category: "Engagement" },
];

// 참여하기 안에 모이는 메뉴(홈 메뉴 설정과 행사 기능 설정을 그대로 따른다)는 lib/attendee-home-extras 한 곳에서 읽는다.
export { PLAY_KEYS, playMenuKeys };
// A menu that is off: a home tab key, or one of the extra menus (퀴즈·Q&A·…) whose feature is off.
export type HomeOff = HomeMenuKey | ConfigurableHomeMenu;

type AttendeeHomeLandingProps = {
  eventName: string;
  // Whether this browser actually holds a ticket. Entries that need one carry a
  // lock (and say so to screen readers) and gather in one list under the open
  // menus, instead of repeating a label on every entry.
  hasTicket: boolean;
  // The landing stays the simple entry list. A QR is not handed to every
  // participant, so the home never assumes one; the ticket opens from the
  // first entry when the attendee has it.
  keyvisual: string | null;
  defaultHomeBanner?: "legacy" | "neutral";
  homeStyle: HomeStyle;
  // The published 강조색: the event color of the attendee design system.
  accent?: string | null;
  onOpen?: (key: HomeMenuKey) => void;
  // Each tile or row that opens a home screen hands its button over, so ← returns focus to the one that opened it.
  menuButtonRef?: (key: HomeMenuKey, node: HTMLButtonElement | null) => void;
  preview?: boolean;
  guideQuery?: string;
  shortViewport?: boolean;
  slug?: string;
  hasPrograms?: boolean;
  unavailable?: HomeOff[];
  homeMenus?: HomeMenus;
  programs?: HomeProgram[];
  // 장소 안내 is on, the 장소 switch is on and something is entered: the 행사장 정보 menu opens the guide page's place.
  venueInfo?: boolean;
  // The page builder's 프로그램 일정 switch (false = the program page is hidden, so the 프로그램 tile rests).
  programsOpen?: boolean;
  // The program page opens with a timetable picture: the tile says 「타임테이블 · 상세」 only then, else 「상세 프로그램」.
  hasTimetable?: boolean;
  // The ranked team vote has teams (the public read carries them); without them no row leads to its screen.
  rankedVote?: boolean;
  // Registration is open: the 신청 정보 tile of a browser with no ticket says 「신청하기」, else 「신청 내역 찾기」.
  canApply?: boolean;
  /** Ticket recovery is unavailable here (no SMS): the 신청 정보 tile must not promise 「신청 내역 찾기」. */
  recoveryBlocked?: boolean;
  // What a browser without a ticket is offered under the usable rows (the 참여하기 hub's own explanation and actions).
  ticketPanel?: ReactNode;
  // Approved participant photos, newest first, for the photo-first layout.
  // Other layouts ignore them.
  photos?: HomePhoto[];
  // Published sessions and the Korean wall clock: the greeting reads them (before / during / after).
  sessions?: HomeSession[];
  clock?: { date: string; time: string } | null;
  // 「사람 · 지금 · 흔적」(2026-12-09): who is greeted, the event's own hours, the published notices,
  // the organizer's 행사 소개 (the welcome) and the stamp tour, all already on the attendee's screen.
  attendee?: { name: string; status: string | null; reentry?: boolean } | null;
  event?: HomeEventTime;
  notices?: Array<{ id: string; title: string; body: string; pinned?: boolean; color?: string; textColor?: string; at?: string }>;
  intro?: string;
  venue?: string;
  // The roulette's own window (the operator sets start and end): the 참여하기 circle counts it down.
  roulette?: { open: boolean; endsAt: string | null } | null;
  // The organizer's 참가자 문의처 (or the published venue contact): one quiet line at the bottom, only when set.
  contact?: string;
};

const STORY_NOTICES = 10;

// What the menu settings actually put on the home. The console compares two settings by this, so a
// change nobody can see (the order inside 참여하기) does not count as a different screen.
export function homeEntries(homeMenus: HomeMenus | undefined, unavailable: HomeOff[] = [], programs: HomeProgram[] = [], hasPrograms = false, venueInfo = false, rankedVote = false) {
  const settings = normalizeHomeMenus(homeMenus);
  return {
    notice: !unavailable.includes("notice") && !settings.hidden.includes("notice" as (typeof settings.hidden)[number]),
    play: playMenuKeys(homeMenus, unavailable, rankedVote).length > 0 || hasPrograms,
    programIds: settings.programs.filter((id) => programs.some((program) => program.id === id)),
    // 추가 메뉴 (2026-12-16): the rows under the four tiles, in the operator's order.
    extras: homeExtraSignature({ homeMenus, unavailable, programs, venueInfo, rankedVote }),
  };
}

// One landing, three banner compositions (homeStyle.layout): tile (the plan's keyvisual, about the top
// third), poster (tall banner) and instagram (slim banner and a feed of approved participant photos).
// Since 2026-12-10 (owner's plan image) the body is the four tiles 모바일 티켓 · 신청 정보 · 공지사항 ·
// 프로그램, each with its one live line (HomeTiles), then (2026-12-16, 기획안 p107) the extra menus the operator
// switched on (HomeExtraMenus), then the organizer's contact and the wordmark.
// The photo-first layout needs approved photos to say anything: a public page with none reads as the
// tile home, while the console preview keeps the layout and shows where the photos will go.
export default function AttendeeHomeLanding({
  eventName,
  hasTicket,
  keyvisual,
  defaultHomeBanner = "legacy",
  homeStyle: homeStyleInput,
  accent,
  menuButtonRef,
  preview = false,
  guideQuery,
  slug,
  hasPrograms = false,
  unavailable = [],
  homeMenus,
  programs = [],
  venueInfo = false,
  programsOpen = true,
  hasTimetable = false,
  rankedVote = false,
  canApply = true,
  recoveryBlocked = false,
  ticketPanel = null,
  photos = [],
  sessions = [],
  clock = null,
  attendee = null,
  event = { date: null, start: null, end: null },
  notices = [],
  venue = "",
  roulette = null,
  contact = "",
  onOpen,
}: AttendeeHomeLandingProps) {
  // Stored or partial styles always read through the same defaults.
  const homeStyle = normalizeHomeStyle(homeStyleInput);
  const layout = homeStyle.layout === "instagram" && !photos.length && !preview ? "tile" : homeStyle.layout;
  const drawn = homeEntries(homeMenus, unavailable, programs, hasPrograms, venueInfo, rankedVote);
  // 홈에 표시할 내용(시안 06): the blocks in the operator's order; a hidden one is skipped (the info block keeps the four tiles).
  const blocks = normalizeHomeMenus(homeMenus).blocks;
  const order = blocks.order.filter((key) => key === "info" || !blocks.hidden.includes(key));
  const feedPhotos = photos.slice(0, HOME_FEED_LIMIT);
  const rootStyle = { "--lay-ink": readableInk(homeStyle.backgroundColor) } as CSSProperties;
  // a1 (white ground, the event color as the accent) unless the agency picked a ground color.
  const look = homeLook(homeStyle, accent);
  const play = playCircle(drawn.play, programs, roulette, onOpen && !preview ? () => onOpen("play") : undefined);
  const stories: HomeStory[] = [
    ...(drawn.notice ? [...notices].sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned))).slice(0, STORY_NOTICES).map((notice) => ({
      id: `notice:${notice.id || notice.title}@${notice.at ?? ""}`, kind: "notice" as const, title: notice.title, body: notice.body, pinned: Boolean(notice.pinned), color: notice.color, textColor: notice.textColor, at: notice.at,
    })) : []),
  ];
  // The console preview follows its 「첫 방문」 / 「등록 후」 choice: no ticket reads as the real no-ticket home, a ticket as a confirmed holder.
  const status = hasTicket ? (preview ? "참가 확정" : attendee?.status ?? null) : null;
  const entry = entryState(status, clock, event, sessions);
  // The application itself stays confirmed while its holder walks in and out.
  const application = status === "입장 중" || status === "입장 완료" ? "참가 확정" : status;
  // The line under the keyvisual follows the clock: D-day before, the running session during, a thank-you after.
  const guide = preview ? homeGuideLine(null, event, sessions, venue) : homeGuideLine(clock, event, sessions, venue);

  const hero = (
    <HomeHero
      eventName={eventName}
      homeStyle={homeStyle}
      layout={layout}
      keyvisual={keyvisual}
      defaultHomeBanner={defaultHomeBanner}
      preview={preview}
      label={`${eventName} 참가자 홈`}
    />
  );

  const feed = layout === "instagram" ? (
    <section className={L.feed} aria-label="현장 사진">
      <AttendeeSectionHeader className={L.sectionHead} size="sm" title={`현장 사진${photos.length ? ` ${photos.length}` : ""}`} />
      {photos.length ? (
        <ul className={L.feedList}>
          {feedPhotos.map((photo) => <FeedCard key={photo.id} photo={photo} />)}
        </ul>
      ) : (
        // Console preview only (a public page with no photos reads as the tile home).
        <ul className={L.feedList}>
          <li className={L.feedCard}>
            <span className={L.feedEmptyArt} aria-hidden="true" />
            <p className={L.feedCaption}>승인된 참가자 사진이 여기에 표시됩니다<small>사진을 승인하면 최근 사진부터 보여요</small></p>
          </li>
        </ul>
      )}
      {photos.length > feedPhotos.length ? <p className={L.feedMore}>최근 {feedPhotos.length}장을 보여 드려요. 전체 사진은 참여 콘텐츠에서 볼 수 있어요.</p> : null}
    </section>
  ) : null;

  return (
    <AttendeeSurface color={look.color} mode={look.mode} ground={look.ground} className={`${L.root} ${L[layout]}`} style={rootStyle} data-layout={layout}>
      {order.map((key) => {
        switch (key) {
          case "banner":
            return (
              <Fragment key={key}>
                {hero}
                {/* The 지금 line (D-day, the running session, 행사 종료); 행사 안내 itself is a tile since 2026-12-11. */}
                <p className={L.guideLine} data-home-guide="">
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 7v5l3 2" /><circle cx="12" cy="12" r="8.5" /></svg>
                  <span className={L.guideText} data-tone={guide.tone}>{guide.lead ? <b className={L.guideLead}>{guide.lead}</b> : null}{guide.text}</span>
                </p>
              </Fragment>
            );
          case "info":
            // 행사 정보 card and the four tiles travel together; hiding the card never removes the tiles.
            return (
              <Fragment key={key}>
                {!blocks.hidden.includes("info") ? (
                  <HomeInfoBlock eventName={eventName} event={event} venue={venue} hasTicket={hasTicket} canApply={canApply} live={Boolean(onOpen) && !preview}
                    onTicket={onOpen && !preview ? () => onOpen(hasTicket ? "qr" : "application") : undefined} />
                ) : null}
                <HomeTiles
                  slug={slug ?? ""}
                  eventName={eventName}
                  avatar={keyvisual}
                  stories={drawn.notice ? stories : []}
                  entry={entry}
                  application={application}
                  hasTicket={hasTicket}
                  canApply={canApply}
                  recoveryBlocked={recoveryBlocked}
                  programsOpen={programsOpen}
                  hasTimetable={hasTimetable}
                  preview={preview}
                  onOpen={onOpen}
                  buttonRef={menuButtonRef}
                />
                {feed}
              </Fragment>
            );
          case "program":
            return <HomeTodayProgram key={key} sessions={sessions} clock={clock} event={event} preview={preview}
              href={!preview && slug && programsOpen ? `/event/${encodeURIComponent(slug)}/program?from=home` : undefined} />;
          case "venue":
            return <HomeVenueBlock key={key} venue={venue} preview={preview}
              href={!preview && slug && venueInfo ? `/event/${encodeURIComponent(slug)}${guideQuery ?? ""}#public-venue` : undefined} />;
          case "notice":
            return drawn.notice || preview ? <HomeNoticeBlock key={key} notices={notices} preview={preview} live={Boolean(onOpen) && !preview} onOpen={onOpen ? () => onOpen("notice") : undefined} /> : null;
          default: {
            const item = isCustomKey(key) ? blocks.custom.find((entry) => `custom:${entry.id}` === key) : undefined;
            return item ? <HomeCustomBlock key={key} title={item.title} body={item.body} /> : null;
          }
        }
      })}
      {/* 추가 메뉴 (2026-12-16, 기획안 p107): what the operator switched on, each opening its existing screen. The photo
          feed of the photo-first layout stays right under the tiles, as before; the menus follow it. */}
      <HomeExtraMenus
        slug={slug ?? ""}
        // The console's 「첫 방문」 preview is a browser without a ticket: it draws the locked-row layout too.
        hasTicket={hasTicket}
        live={!preview && Boolean(onOpen)}
        guideQuery={guideQuery}
        homeMenus={homeMenus}
        unavailable={unavailable}
        programs={programs}
        venueInfo={venueInfo}
        rankedVote={rankedVote}
        playListed={drawn.play}
        playNote={play?.note}
        ticketPanel={ticketPanel}
        onOpen={onOpen}
        buttonRef={menuButtonRef}
      />
      <footer className={L.planFoot}>
        {contact.trim() ? (
          <p className={L.contact} data-home-contact="">
            {/문의/.test(contact) ? null : "문의 "}{phoneHref(contact) ? <a href={phoneHref(contact)}>{contact.trim()}</a> : contact.trim()}
          </p>
        ) : null}
        {/* The guide stays one quiet link away whatever the venue and program switches say (2026-12-16). */}
        <p className={L.guideLink} data-home-guide-link="">{preview || !slug ? <span>행사 안내</span> : <a href={`/event/${encodeURIComponent(slug)}${guideQuery ?? ""}`}>행사 안내</a>}</p>
        <p className={L.wordmark} role="img" aria-label="EVENTOUCH">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 11V5.5a1.5 1.5 0 0 1 3 0V11l4.2.9a2 2 0 0 1 1.6 2.2l-.6 4.4a2.5 2.5 0 0 1-2.5 2.1h-4.3a2.5 2.5 0 0 1-2-1l-3-4.1a1.4 1.4 0 0 1 2.1-1.8L10 15.2" /><path d="M7.6 6.5a4.2 4.2 0 0 1 7.8 0" /></svg>
          <span aria-hidden="true">EVEN<b>TOUCH</b></span>
          <small aria-hidden="true">All-In-One Event Console</small>
        </p>
      </footer>
      {/* The real attendee pages get their tabs from the event layout; only the console preview draws them here. */}
      {slug && preview ? <HomeBottomTabs slug={slug} guideQuery={guideQuery} live={Boolean(onOpen) && !preview} onTicket={onOpen && !preview ? () => onOpen("qr") : undefined} /> : null}
    </AttendeeSurface>
  );
}

// The 참여하기 circle: only while something is open. Its line counts the roulette down when it has an end
// time; otherwise it says how many programs are open. The key changes with the open set, so the ring
// lights up again when the operator opens something new.
function playCircle(enabled: boolean, programs: HomeProgram[], roulette: { open: boolean; endsAt: string | null } | null, onOpen?: () => void): HomePlayCircle | null {
  if (!enabled) return null;
  const open = programs.filter((program) => program.status === "OPEN");
  const rouletteOn = Boolean(roulette?.open);
  if (!open.length && !rouletteOn) return null;
  const ids = [...open.map((program) => program.id), ...(rouletteOn ? ["roulette"] : [])].sort();
  const left = rouletteOn && roulette?.endsAt ? Date.parse(roulette.endsAt) - Date.now() : NaN;
  const note = Number.isFinite(left) && left > 0
    ? `룰렛 ${remainingLabel(left)} 남음`
    : `${ids.length}개 진행 중`;
  return { key: ids.join(","), note, onOpen };
}

// The ticket tile's one word (2026-12-10 「입장됐는지 퇴장됐는지」): 입장 전 · 입장 중 · 퇴장, the way the
// ticket says it (TicketView entryLabel). Only a confirmed ticket has an entry state; after the event the
// tile just says 입장 QR.
function entryState(status: string | null, clock: { date: string; time: string } | null, event: HomeEventTime, sessions: HomeSession[]): HomeEntryState | null {
  if (!status) return null;
  if (clock && eventPhase(clock, event, sessions) === "after") return null;
  if (status === "입장 중") return { state: "in", label: "입장 중" };
  if (status === "입장 완료") return { state: "out", label: "퇴장" };
  if (status === "참가 확정") return { state: "before", label: "입장 전" };
  return null;
}

// A contact that is only a phone number becomes a tap-to-call link; anything else stays plain text.
function phoneHref(contact: string): string | undefined {
  const value = contact.trim();
  if (!/^\+?[0-9][0-9\s()-]{6,}$/.test(value)) return undefined;
  return `tel:${value.replace(/[^0-9+]/g, "")}`;
}

function remainingLabel(ms: number): string {
  const minutes = Math.max(1, Math.ceil(ms / 60000));
  if (minutes < 60) return `${minutes}분`;
  const hours = Math.floor(minutes / 60);
  return minutes % 60 ? `${hours}시간 ${minutes % 60}분` : `${hours}시간`;
}

function formatFeedTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("ko-KR", { hour: "numeric", minute: "2-digit" }).format(date);
}

// One photo of the feed. An unreadable file shows a quiet note in its place
// instead of a broken image.
function FeedCard({ photo }: { photo: HomePhoto }) {
  const [failed, setFailed] = useState(false);
  const meta = [photo.name, formatFeedTime(photo.at)].filter(Boolean).join(" · ");
  return (
    <li className={L.feedCard} data-feed-photo={photo.id}>
      {failed ? (
        <span className={L.feedBroken} role="status">사진을 불러오지 못했습니다.</span>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img className={L.feedImage} src={photo.src} alt={photo.caption || `${photo.name || "참가자"}님이 공유한 사진`} loading="lazy" decoding="async" onError={() => setFailed(true)} />
      )}
      {photo.caption || meta ? (
        <p className={L.feedCaption}>{photo.caption}{meta ? <small>{meta}</small> : null}</p>
      ) : null}
    </li>
  );
}

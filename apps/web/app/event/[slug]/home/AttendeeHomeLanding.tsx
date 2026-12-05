"use client";

import { Fragment, useState } from "react";
import type { CSSProperties } from "react";
import ProductLink from "../../../ui/ProductLink";
import ProductButton from "../../../ui/ProductButton";
import { HOME_FEED_LIMIT, normalizeHomeStyle, readableInk, type HomePhoto, type HomeStyle } from "../../../../lib/attendee-home";
import { normalizeHomeMenus, type HomeMenus, type HomeProgram } from "../../../../lib/attendee-home-menus";
import HomeHero from "./HomeHero";
import AttendeeSurface from "../ui/AttendeeSurface";
import AttendeeSectionHeader from "../ui/AttendeeSectionHeader";
import { attendeeLook } from "../../../../lib/attendee-look";
import styles from "./home.module.css";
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
  { key: "lucky", label: "럭키드로우 번호", category: "info" },
  { key: "roulette", label: "룰렛 이벤트", category: "Engagement" },
  { key: "vote", label: "순위 투표", category: "Engagement" },
  { key: "stamp", label: "부스 인증", category: "Engagement" },
];

/** 참여하기 안에 모이는 메뉴. 홈 메뉴 설정(숨김·순서)과 행사 기능 설정을 그대로 따른다. */
export const PLAY_KEYS = ["lucky", "roulette", "vote", "stamp"] as const;
export function playMenuKeys(homeMenus: HomeMenus | undefined, unavailable: HomeMenuKey[] = []): HomeMenuKey[] {
  const settings = normalizeHomeMenus(homeMenus);
  return settings.order.filter((key): key is typeof PLAY_KEYS[number] =>
    (PLAY_KEYS as readonly string[]).includes(key) && !settings.hidden.includes(key) && !unavailable.includes(key));
}

/** Tiles that need a ticket before they do anything useful. */
const NEEDS_TICKET: ReadonlySet<HomeMenuKey> = new Set(["lucky", "roulette", "vote", "stamp"]);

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
  menuButtonRef?: (key: HomeMenuKey, node: HTMLButtonElement | null) => void;
  preview?: boolean;
  shortViewport?: boolean;
  slug?: string;
  hasPrograms?: boolean;
  unavailable?: HomeMenuKey[];
  homeMenus?: HomeMenus;
  programs?: HomeProgram[];
  // Approved participant photos, newest first, for the photo-first layout.
  // Other layouts ignore them.
  photos?: HomePhoto[];
};

// What the menu settings actually put on the home. The console compares two settings by this, so a
// change nobody can see (the order inside 참여하기) does not count as a different screen.
export function homeEntries(homeMenus: HomeMenus | undefined, unavailable: HomeMenuKey[] = [], programs: HomeProgram[] = [], hasPrograms = false) {
  const settings = normalizeHomeMenus(homeMenus);
  return {
    notice: !unavailable.includes("notice") && !settings.hidden.includes("notice" as (typeof settings.hidden)[number]),
    play: playMenuKeys(homeMenus, unavailable).length > 0 || hasPrograms,
    programIds: settings.programs.filter((id) => programs.some((program) => program.id === id)),
  };
}

// One landing, three compositions (homeStyle.layout): tile (compact banner,
// square tiles), poster (tall banner, round icon menus) and instagram (slim
// banner, a feed of approved participant photos, list menus). Entries, ticket
// gating, group labels, links and the preview/disabled behavior are the same in
// every composition; only the arrangement changes. The photo-first layout needs
// approved photos to say anything: a public page with none reads as the tile
// home, while the console preview keeps the layout and shows where the photos
// will go. The event guide wears the same banner (HomeHero) and ground.
export default function AttendeeHomeLanding({
  eventName,
  hasTicket,
  keyvisual,
  defaultHomeBanner = "legacy",
  homeStyle: homeStyleInput,
  accent,
  onOpen,
  menuButtonRef,
  preview = false,
  slug,
  hasPrograms = false,
  unavailable = [],
  homeMenus,
  programs = [],
  photos = [],
}: AttendeeHomeLandingProps) {
  // Stored or partial styles always read through the same defaults.
  const homeStyle = normalizeHomeStyle(homeStyleInput);
  const layout = homeStyle.layout === "instagram" && !photos.length && !preview ? "tile" : homeStyle.layout;
  const menuSettings = normalizeHomeMenus(homeMenus);
  const ordered = ["qr", ...menuSettings.order].flatMap((key) => HOME_MENUS.filter((menu) => menu.key === key));
  // Preserve the two existing groups while allowing order changes inside each.
  const visibleMenus = [
    ...ordered.filter((menu) => menu.category === "Utility"),
    ...ordered.filter((menu) => menu.category === "info"),
    ...ordered.filter((menu) => menu.category === "Engagement"),
  ].filter((menu) => !unavailable.includes(menu.key) && (menu.key === "qr" || !menuSettings.hidden.includes(menu.key as typeof menuSettings.hidden[number])));
  const ticket = visibleMenus.find((menu) => menu.key === "qr");
  const drawn = homeEntries(homeMenus, unavailable, programs, hasPrograms);
  const playMenu = HOME_MENUS.find((menu) => menu.key === "play")!;
  const noticeEntries = visibleMenus.filter((menu) => menu.key === "notice");
  // 홈에는 공지·참여하기만 둔다. 퀴즈·설문 같은 참여 콘텐츠가 있어도 참여하기가 열린다.
  const entries: Menu[] = [...noticeEntries, ...(drawn.play ? [playMenu] : [])];
  const programById = new Map(programs.map((program) => [program.id, program]));
  const selectedPrograms = drawn.programIds.map((id) => programById.get(id)!);
  const showLinks = Boolean(slug || preview);
  const shape = layout === "tile" ? "tile" : layout === "poster" ? "circle" : "row";
  const feedPhotos = photos.slice(0, HOME_FEED_LIMIT);
  const rootStyle = { "--lay-ink": readableInk(homeStyle.backgroundColor) } as CSSProperties;
  // a1 (white ground, the event color as the accent) unless the agency picked a ground color.
  const look = attendeeLook(homeStyle, accent);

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

  const ticketEntry = ticket ? (
    <ProductButton
      ref={menuButtonRef ? (node) => menuButtonRef("qr", node) : undefined}
      type="button"
      className={L.ticket}
      icon={<MenuIcon type="qr" />}
      onClick={() => onOpen?.("qr")}
      disabled={preview || !onOpen}
      aria-disabled={preview || undefined}
    >
      <span className={L.ticketText}>
        <span className={L.ticketLabel}>{ticket.label}</span>
        <span className={L.ticketMeta}>{hasTicket ? "QR로 바로 입장" : "신청한 티켓 확인"}</span>
      </span>
      <span className={L.ticketGo}>열기</span>
    </ProductButton>
  ) : null;

  const renderEntry = (menu: Menu, entryShape: "tile" | "circle" | "row" = shape, locked = false) => (
    <MenuEntry
      key={menu.key}
      menu={menu}
      shape={entryShape}
      needsTicket={locked}
      onOpen={onOpen ? () => onOpen(menu.key) : undefined}
      buttonRef={menuButtonRef ? (node) => menuButtonRef(menu.key, node) : undefined}
      preview={preview}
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
  // 티켓이 없으면 잠기는 메뉴를 같은 무게로 늘어놓지 않는다. 쓸 수 있는 메뉴가 먼저
  // 자기 구역을 차지하고, 잠긴 메뉴는 아래 한 구역에 낮은 위계로 모인다. 숨기지는 않는다.
  // 게임·투표는 참여하기 허브로 옮겨 갔으므로 지금 홈의 항목(공지·참여하기)에는 티켓이 필요한 것이 없다.
  // 잠긴 메뉴를 따로 모으는 구역은 이 판정이 다시 쓰일 때를 위해 남겨 둔다.
  const needsTicket = (menu: Menu) => !hasTicket && NEEDS_TICKET.has(menu.key);
  const openMenus = entries.filter((menu) => !needsTicket(menu));
  const lockedMenus = entries.filter(needsTicket);
  const groups = (["info", "Engagement"] as const).map((category) => ({
    category,
    items: openMenus.filter((menu) => menu.category === category),
  })).filter((group) => group.items.length);

  return (
    <AttendeeSurface color={look.color} mode={look.mode} ground={look.ground} className={`${L.root} ${L[layout]}`} style={rootStyle} data-layout={layout} data-menu-shape={shape}>
      {hero}
      {ticketEntry ? <div className={L.ticketWrap}>{ticketEntry}</div> : null}
      {feed}
      <nav className={L.menus} aria-label="참가 메뉴">
        {groups.map((group, index) => (
          <Fragment key={group.category}>
            {/* 안내/참여 구역 제목은 눈에는 보이지 않고 화면 읽기 프로그램에만 남는다(2026-12-01):
                메뉴 이름과 아이콘만으로 충분해서 제목이 세로 공간만 차지했다. */}
            <AttendeeSectionHeader className={`${L.sectionHead} ${L.quietHead}`} size="sm" title={group.category === "info" ? "행사 안내" : "행사 참여"} />
            <div className={`${L.group} ${L[`group_${shape}`]}`}>
              {group.items.map((menu) => renderEntry(menu))}
              {shape === "tile" && showLinks && index === groups.length - 1 ? (
                <ApplicationEntry shape="tile" menuButtonRef={menuButtonRef} onOpen={onOpen} preview={preview} />
              ) : null}
            </div>
          </Fragment>
        ))}
        {/* 타일 구성에서 "내 신청 정보"는 마지막 열린 그룹에 붙는다. 열린 메뉴가 하나도
            없으면(공지 숨김 + 티켓 없음) 그 타일이 통째로 사라지므로 제 구역을 준다. */}
        {shape === "tile" && showLinks && !groups.length ? (
          <>
            <AttendeeSectionHeader className={`${L.sectionHead} ${L.quietHead}`} size="sm" title="행사 참여" />
            <div className={`${L.group} ${L.group_tile}`}>
              <ApplicationEntry shape="tile" menuButtonRef={menuButtonRef} onOpen={onOpen} preview={preview} />
            </div>
          </>
        ) : null}
        {lockedMenus.length ? (
          <>
            <AttendeeSectionHeader className={L.sectionHead} size="sm" title="티켓이 있으면 열려요" />
            <div className={`${L.group} ${L.group_row}`} data-locked-menus="">
              {lockedMenus.map((menu) => renderEntry(menu, "row", true))}
            </div>
          </>
        ) : null}
      </nav>
      {showLinks ? (
        <nav className={L.links} aria-label="행사 안내와 참여">
          {shape !== "tile" ? <ApplicationEntry shape="link" menuButtonRef={menuButtonRef} onOpen={onOpen} preview={preview} /> : null}
          {preview ? <ProductButton type="button" disabled>행사 안내 보기 <span aria-hidden="true">→</span></ProductButton>
            : <ProductLink className="button button-secondary" href={`/event/${encodeURIComponent(slug!)}`}>행사 안내 보기 <span aria-hidden="true">→</span></ProductLink>}
          {selectedPrograms.map((program) => preview
            ? <ProductButton type="button" disabled key={program.id}>{program.title} <span aria-hidden="true">→</span></ProductButton>
            : <ProductLink key={program.id} className="button button-secondary" href={`/event/${encodeURIComponent(slug!)}/engage?program=${encodeURIComponent(program.id)}`}>{program.title} <span aria-hidden="true">→</span></ProductLink>)}
        </nav>
      ) : null}
    </AttendeeSurface>
  );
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

function ApplicationEntry({ shape, menuButtonRef, onOpen, preview }: {
  shape: "tile" | "link";
  menuButtonRef?: (key: HomeMenuKey, node: HTMLButtonElement | null) => void;
  onOpen?: (key: HomeMenuKey) => void;
  preview: boolean;
}) {
  if (shape === "tile") {
    return (
      <ProductButton
        ref={menuButtonRef ? (node) => menuButtonRef("application", node) : undefined}
        type="button"
        className={L.tile}
        icon={<MenuIcon type="application" />}
        disabled={preview}
        onClick={() => onOpen?.("application")}
      >
        <span className={L.tileLabel}>내 신청 정보</span>
      </ProductButton>
    );
  }
  return (
    <ProductButton ref={menuButtonRef ? (node) => menuButtonRef("application", node) : undefined} type="button" disabled={preview} onClick={() => onOpen?.("application")}>
      내 신청 정보 <span aria-hidden="true">→</span>
    </ProductButton>
  );
}

function MenuEntry({
  menu,
  shape,
  needsTicket,
  onOpen,
  buttonRef,
  preview,
}: {
  menu: Menu;
  shape: "tile" | "circle" | "row";
  needsTicket: boolean;
  onOpen?: () => void;
  buttonRef?: (node: HTMLButtonElement | null) => void;
  preview: boolean;
}) {
  const className = shape === "tile" ? L.tile : shape === "circle" ? L.circle : L.row;
  // The lock is the quiet state; the words stay for screen readers only.
  const lock = needsTicket ? <><LockIcon /><span className="sr-only"> (티켓 필요)</span></> : null;
  return (
    <ProductButton
      ref={buttonRef}
      type="button"
      className={className}
      data-needs-ticket={needsTicket || undefined}
      icon={<MenuIcon type={menu.key} />}
      onClick={onOpen}
      disabled={preview || !onOpen}
      aria-disabled={preview || undefined}
    >
      {shape === "tile" ? (
        <span className={L.tileCopy}>
          <span className={L.tileLabel}>{menu.label}{lock}</span>
        </span>
      ) : (
        <span className={L.entryLabel}>{menu.label}{lock}</span>
      )}
    </ProductButton>
  );
}

function LockIcon() {
  return (
    <svg className={L.lockIcon} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </svg>
  );
}

function MenuIcon({ type }: { type: HomeMenuKey }) {
  const common = {
    className: styles.menuIcon,
    viewBox: "0 0 48 48",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 2.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true as const,
  };

  switch (type) {
    case "stamp":
      return <svg {...common}><circle cx="24" cy="24" r="13" /><path d="m17.5 24.5 4.5 4.5 8.5-9.5" /><path d="M24 5v3M24 40v3M5 24h3M40 24h3" /></svg>;
    case "qr":
      return <svg {...common}><path d="M9 13h3l2.3-3.5h19.4L36 13h3a3 3 0 0 1 3 3v15a3 3 0 0 1-3 3h-3l-2.3 3.5H14.3L12 34h-3a3 3 0 0 1-3-3V16a3 3 0 0 1 3-3Z" /><path d="m22 17 5 .2-2.2 4 4.4 2.5-2.2 3.9-4.2-2.5-3.3 2.6v-5l3.2-1.5Z" /></svg>;
    case "notice":
      return <svg {...common}><path d="M10 6h28v27H10zM15 12h18M15 18h18M15 24h12M17 33v6m14-6v6" /><path d="M7 10v22" /></svg>;
    case "play":
      return <svg {...common}><path d="M24 5c1.6 8.4 4.6 11.4 13 13-8.4 1.6-11.4 4.6-13 13-1.6-8.4-4.6-11.4-13-13 8.4-1.6 11.4-4.6 13-13Z" /><path d="M36 30c.6 3.2 1.8 4.4 5 5-3.2.6-4.4 1.8-5 5-.6-3.2-1.8-4.4-5-5 3.2-.6 4.4-1.8 5-5Z" /></svg>;
    case "lucky":
      return <svg {...common}><path d="M9 12h30v21H9zM14 33l-3 6m22-6 3 6" /><path d="m24 17 1.7 3.4 3.8.6-2.8 2.7.7 3.8-3.4-1.8-3.4 1.8.7-3.8-2.8-2.7 3.8-.6L24 17Z" /></svg>;
    case "roulette":
      return <svg {...common}><circle cx="24" cy="23" r="16" /><circle cx="24" cy="23" r="4" /><path d="m24 7 2.8 8.1M38 15l-8.2 3.4M37 32l-8-4M11 31l8-4M10 14l8.2 4.2M18 39h12m-6-5v5" /></svg>;
    case "vote":
      return <svg {...common}><path d="M10 9h28v30H10zM16 15h3m5 0h10M16 23l2.5 2.5L22 21m3 2h9M16 32h18" /></svg>;
    case "application":
      return <svg {...common}><path d="M12 7h24v34H12zM17 16h14M17 23h14M17 30h10" /></svg>;
  }
}

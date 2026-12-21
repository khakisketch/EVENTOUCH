"use client";

/*
 * 참가자 화면 게시 상태 (2026-11-21 C안 허브, 2026-12-01 게시 상태 합치기 A안, 2026-12-01 메뉴 구조 1단계).
 *
 * The three screens attendees' phones are made of keep their own routes: 안내 내용
 * (/content: 일정 · 장소 · 공지), 참여 프로그램 (/programs, its own rail item) and 화면 디자인
 * (/page: the design editor). Since 2026-12-01 (메뉴 8개) 안내 내용 and 화면 디자인 share the one
 * rail item 행사 페이지 and a two-way switch (console-ui/ConsoleViewSwitch.tsx); each screen keeps
 * its own layout, preview, editing, save and publish behaviour. The chip is the one publish
 * state: only one of the two screens is open at a time, so exactly one chip is on screen.
 *
 * Publish state is said once (2026-12-01, owner picked option A of
 * design-review/structure-pass-20261201.html): one chip in the header (beside the title on phones,
 * after the view switch on wide screens; AttendeeScreenStatus) whose popover lists what still waits on each screen and links to that
 * screen's own page, and one "게시 검토" at the header right (AttendeeScreenReview), the same on
 * all three. The provider reads the bootstrap workspace once and shares the summary with the
 * chip and the review button. Nothing here writes: the review button either runs the design
 * screen's own reviewed publish or goes where the old hub link went.
 */
import Link from "next/link";
import {
  createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState,
  type KeyboardEvent, type MouseEvent, type ReactNode,
} from "react";
import ProductButton from "../../../ui/ProductButton";
import ProductLink from "../../../ui/ProductLink";
import { MoreIcon } from "../../console-ui/ConsoleIcons";
import StatusMenuPill from "../../console-ui/StatusMenuPill";
import { consoleFetch, subscribeConsoleFreshness } from "../../../../lib/console-api";
import { drawEventsSnapshot } from "../../../../lib/participation-events";
import { attendeeScreenStatuses, firstPendingTab, type ContentSource, type ScreenStatus, type ScreenTab } from "../../../../lib/attendee-screen-status";
import { consolePageHref, type ConsolePageId } from "../../console-navigation";
import styles from "./attendee-screen-hub.module.css";

const TABS: ReadonlyArray<{ tab: ScreenTab; label: string; pageId: ConsolePageId }> = [
  { tab: "design", label: "페이지 꾸미기", pageId: "attendeePage" },
  { tab: "content", label: "안내 내용", pageId: "content" },
  { tab: "programs", label: "참여 프로그램", pageId: "programs" },
];

/**
 * A review link that sits on the screen holding the waiting item changes nothing by
 * navigating (same address), so it tells that screen to open the waiting item
 * instead (reopened 2026-11-24). The screens listen for this event.
 */
export const HUB_REVIEW_EVENT = "eventouch:attendee-hub-review";
export type HubReviewDetail = { tab: ScreenTab; source?: ContentSource };

type Summary = { statuses: ScreenStatus[] };
type HubState = { eventId: string; active: ScreenTab; summary: Summary | null };

const HubContext = createContext<HubState | null>(null);

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

async function readSummary(eventId: string, signal?: AbortSignal): Promise<Summary | null> {
  try {
    const response = await consoleFetch(`/api/events/${encodeURIComponent(eventId)}/bootstrap`, { cache: "no-store", signal });
    if (!response.ok) return null;
    const body = record(await response.json().catch(() => null));
    const state = record(body?.state);
    const events = Array.isArray(state?.events) ? state.events : [];
    const event = events.find((item) => record(item)?.id === eventId);
    const workspace = record(record(state?.workspaces)?.[eventId]);
    if (!event || !workspace) return null;
    const drawStatuses = drawEventsSnapshot(workspace).events.map((draw) => String(draw.status));
    return { statuses: attendeeScreenStatuses(event, workspace, drawStatuses) };
  } catch {
    // A failed read only hides the publish state; the screen below reports its own load errors.
    return null;
  }
}

export function AttendeeScreenProvider({ eventId, active, children }: { eventId: string; active: ScreenTab; children: ReactNode }) {
  // The summary is kept with the event it was read for, so another event never shows it.
  const [read, setRead] = useState<{ eventId: string; summary: Summary } | null>(null);
  const summary = read?.eventId === eventId ? read.summary : null;

  // Reads can overlap (first load, freshness refreshes). A read may write only if it is
  // newer than the last one applied: a slow older answer never replaces a newer one, and
  // a newer read that failed (null) never throws away an older good one.
  const issued = useRef(0);
  const applied = useRef(0);
  const refresh = useCallback(async (signal?: AbortSignal) => {
    const ticket = ++issued.current;
    const next = await readSummary(eventId, signal);
    if (!next || signal?.aborted || ticket <= applied.current) return;
    applied.current = ticket;
    setRead({ eventId, summary: next });
  }, [eventId]);

  useEffect(() => {
    const controller = new AbortController();
    void refresh(controller.signal);
    const unsubscribe = subscribeConsoleFreshness(() => { void refresh(); });
    return () => {
      controller.abort();
      unsubscribe();
    };
  }, [refresh]);

  const value = useMemo(() => ({ eventId, active, summary }), [eventId, active, summary]);
  return <HubContext.Provider value={value}>{children}</HubContext.Provider>;
}

function tabHref(tab: ScreenTab, eventId: string, source?: ContentSource): string | undefined {
  // 행사 안내 holds three tabs, each its own menu row since v1.2 (공지사항 · 타임테이블 · 행사장 정보): open the one that has the waiting item.
  if (tab === "content" && source) return consolePageHref(({ notice: "content", program: "contentProgram", venue: "contentVenue" } as const)[source], eventId);
  const target = TABS.find((item) => item.tab === tab);
  const base = target ? consolePageHref(target.pageId, eventId) : undefined;
  // 행사 안내 holds three sub-tabs (공지 / 일정 / 장소); open the one that has the waiting item (existing anchors).
  return base && source ? `${base}#content-${({ notice: "notices", program: "program", venue: "venue" })[source]}` : base;
}

/** Where focus lands after a review request on the open screen, first one that can take it. */
const REVIEW_FOCUS_TARGETS = ['[data-highlight="true"]', "#content-venue-heading", "#theme-publish-review", "#theme-save", "[data-attendee-status-chip]"];

/**
 * Asks the open screen to show what waits, then makes sure focus is not lost: the chip's
 * popover link unmounts when it closes and the header button may stand down on the 장소 form,
 * which would drop focus to the page body. A screen that already moved focus keeps it; a
 * disabled button silently refuses focus, so each candidate is checked by where focus ended.
 */
function dispatchReview(tab: ScreenTab, source?: ContentSource, origin?: HTMLElement | null) {
  window.dispatchEvent(new CustomEvent<HubReviewDetail>(HUB_REVIEW_EVENT, { detail: { tab, source } }));
  window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
    const active = document.activeElement;
    if (active instanceof HTMLElement && active !== document.body && active !== origin && active.isConnected) return;
    // The chip exists twice in a header with a view switch (one copy is display: none and cannot take focus), so every match is tried.
    for (const selector of REVIEW_FOCUS_TARGETS) {
      for (const target of document.querySelectorAll<HTMLElement>(selector)) {
        if (target.matches(":disabled")) continue;
        target.focus({ preventScroll: true });
        if (document.activeElement === target) return;
      }
    }
  }));
}

/**
 * The one publish-state chip at the start of the header's top row. It is a button (aria-expanded) that opens
 * a small list of each screen's state with a link to that screen (and `note`, e.g. the last publish time);
 * Esc and a click outside close it, and Esc from inside returns focus to the chip.
 */
export function AttendeeScreenStatus({ note }: { note?: string } = {}) {
  const hub = useContext(HubContext);
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverId = useId();

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !wrapRef.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, [open]);

  if (!hub?.summary || !hub.summary.statuses.length) return null;
  const { eventId, active } = hub;
  const statuses = hub.summary.statuses;
  const pending = firstPendingTab(statuses);
  const waiting = pending?.count ?? 0;

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!open) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus();
    }
  }

  return (
    <div
      ref={wrapRef}
      className={styles.statusWrap}
      onKeyDown={onKeyDown}
      onBlur={(event) => {
        // Tabbing out of the chip and its list closes it without stealing focus back.
        if (open && event.relatedTarget instanceof Node && !wrapRef.current?.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        className={styles.statusChip}
        data-attendee-status-chip=""
        aria-expanded={open}
        aria-controls={open ? popoverId : undefined}
        onClick={() => setOpen((value) => !value)}
      >
        <StatusMenuPill tone={waiting > 0 ? "wait" : "ok"} dot open={open}>{waiting > 0 ? `게시 전 ${waiting}건` : "게시됨"}</StatusMenuPill>
        <span className="sr-only">, 화면별 게시 상태 보기</span>
      </button>
      {open ? (
        <div id={popoverId} className={styles.popover} role="group" aria-label="화면별 게시 상태">
          <p className={styles.popoverTitle}>{waiting > 0 ? "참가자에게 아직 나가지 않은 것" : "참가자 화면 상태"}</p>
          <ul className={styles.popoverList}>
            {statuses.map((status) => {
              const target = TABS.find((item) => item.tab === status.tab);
              const href = tabHref(status.tab, eventId, status.source);
              const here = status.tab === active;
              return (
                <li key={status.tab}>
                  <span className={styles.popoverText}>{status.label}</span>
                  {here && status.pending === 0 ? (
                    <span className={styles.popoverHere}>현재 화면</span>
                  ) : href ? (
                    <Link
                      className={styles.popoverLink}
                      href={href}
                      aria-label={`${target?.label ?? ""} ${here ? "게시 전 항목 보기" : "열기"}`}
                      onClick={(event: MouseEvent<HTMLAnchorElement>) => {
                        setOpen(false);
                        // The screen that is already open changes no address: tell it instead.
                        if (here) { event.preventDefault(); dispatchReview(status.tab, status.source, event.currentTarget); }
                      }}
                    >{here ? "보기" : "이동"}</Link>
                  ) : null}
                </li>
              );
            })}
          </ul>
          {waiting === 0 ? <p className={styles.popoverNote}>게시 대기 중인 항목이 없습니다.</p> : null}
          {note ? <p className={styles.popoverNote}>{note}</p> : null}
        </div>
      ) : null}
    </div>
  );
}

/** What the design screen offers for its own reviewed publish (the same handler the old card button used). */
export type OwnReview = {
  onReview: () => void;
  disabled: boolean;
  busy?: boolean;
  /** Ids of existing helper text that explains a disabled button (aria-describedby). */
  describedBy?: string;
  /** Short plain reason shown as the tooltip while disabled. */
  reason?: string | null;
};

/**
 * The one "게시 검토" at the header right, the same on all three screens. It never publishes by
 * itself. On the design screen with something to publish it runs that screen's own
 * reviewed publish (`own`); otherwise it does what the old hub button did: on the screen that
 * holds the waiting item it asks that screen to open it, and from another screen it goes to
 * the first screen that waits. Draft guard, permissions and receipts stay with the screens.
 * `primary` is the orange role; only the design screen passes it, the other two carry
 * their own orange action ("공지 작성", "이벤트 만들기").
 */
export function AttendeeScreenReview({ own, primary = false }: { own?: OwnReview; primary?: boolean }) {
  const hub = useContext(HubContext);
  const noteId = useId();
  const variant = primary ? "primary" : "secondary";
  if (own) {
    return (
      <ProductButton
        id="theme-publish-review"
        type="button"
        variant={variant}
        busy={own.busy}
        disabled={own.disabled}
        aria-describedby={own.describedBy}
        title={own.disabled && own.reason ? own.reason : undefined}
        onClick={own.onReview}
      >
        {own.busy ? "게시 중…" : "변경 사항 검토"}
      </ProductButton>
    );
  }
  const pending = hub?.summary ? firstPendingTab(hub.summary.statuses) : null;
  if (!hub || !pending) {
    return (
      <>
        <ProductButton type="button" variant={variant} disabled aria-describedby={noteId}>변경 사항 검토</ProductButton>
        <span id={noteId} className="sr-only">{hub?.summary ? "게시할 변경이 없습니다." : "게시 상태를 확인하는 중입니다."}</span>
      </>
    );
  }
  const target = TABS.find(({ tab }) => tab === pending.tab);
  const href = tabHref(pending.tab, hub.eventId, pending.source);
  // The link opens one screen. When more is waiting elsewhere, name that screen and its own count
  // so the number promised matches what the page shows.
  const note = target?.tab !== hub.active
    ? `${target?.label}에 게시 전 ${pending.tabCount}건${pending.count > pending.tabCount ? ` · 전체 ${pending.count}건` : ""} 확인`
    : pending.count > pending.tabCount ? `게시 전 ${pending.count}건 · ${target.label} ${pending.tabCount}건부터 확인` : `게시 전 ${pending.count}건 확인`;
  const noteNode = <span id={noteId} className="sr-only">{note}</span>;
  if (pending.tab !== hub.active && href) {
    return (
      <>
        <ProductLink href={href} variant={variant} aria-describedby={noteId} title={note}>
          변경 사항 검토<span className={styles.reviewTarget} aria-hidden="true"> · {target?.label}</span>
        </ProductLink>
        {noteNode}
      </>
    );
  }
  return (
    <>
      <ProductButton type="button" variant={variant} aria-describedby={noteId} title={note} onClick={(event) => dispatchReview(pending.tab, pending.source, event.currentTarget)}>변경 사항 검토</ProductButton>
      {noteNode}
    </>
  );
}

/**
 * codex 06 (2026-12-21): 행사 안내 페이지 머리 오른쪽의 「공유 링크 복사」「화면으로 열기」. 참가자 페이지가 열려 있을 때만 쓸 수 있고,
 * 닫혀 있으면 이유를 말하는 비활성 버튼으로 둔다. 복사 결과는 버튼 옆 한 줄로 알린다(주소를 못 복사하면 새 탭으로 열어 복사하게 안내).
 */
export function GuideShareActions({ slug, publicBase = null, available }: { slug: string; publicBase?: string | null; available: boolean }) {
  const [message, setMessage] = useState("");
  const reason = "행사가 공개 상태일 때 참가자 페이지 주소를 쓸 수 있습니다.";
  const url = () => new URL(`${publicBase ?? window.location.origin}/event/${encodeURIComponent(slug)}`).href;
  async function copy() {
    setMessage("");
    try {
      if (!navigator.clipboard?.writeText) throw new Error("clipboard unavailable");
      await navigator.clipboard.writeText(url());
      setMessage("공유 링크를 복사했습니다.");
    } catch {
      setMessage("링크를 자동 복사하지 못했습니다. 「화면으로 열기」 뒤 주소창에서 복사하세요.");
    }
  }
  if (!available) {
    return (
      <>
        <ProductButton type="button" variant="ghost" disabled title={reason}>공유 링크 복사</ProductButton>
        <ProductButton type="button" variant="secondary" disabled title={reason}>화면으로 열기</ProductButton>
      </>
    );
  }
  return (
    <>
      <ProductButton type="button" variant="ghost" onClick={() => void copy()}>공유 링크 복사</ProductButton>
      <ProductLink variant="secondary" href={`${publicBase ?? ""}/event/${encodeURIComponent(slug)}`} target="_blank" rel="noopener noreferrer">화면으로 열기<span className="sr-only"> (새 탭)</span></ProductLink>
      <span className="sr-only" role="status">{message}</span>
    </>
  );
}

export type HeaderMenuItem = { key: string; label: string; disabled?: boolean; onSelect: () => void };

/**
 * The header's "⋯" menu (참가자 화면: the 되돌리기 actions), the APG menu-button pattern: Enter/Space/click open
 * it on the first item, ArrowDown/ArrowUp on the closed trigger open it on the first/last item, Arrow/Home/End
 * move between enabled items, Esc, Tab and an outside click close it and focus returns to the trigger.
 * The trigger is disabled while every item is.
 */
export function AttendeeScreenMenu({ label, items, iconOnly = false, disabledReason }: { label: string; items: HeaderMenuItem[]; /** A row menu: the trigger is the ⋯ icon alone (named by `label`) and the panel stays under the row's right edge on phones. */ iconOnly?: boolean; /** Why the trigger is disabled (every item is): the tooltip and the trigger's description. */ disabledReason?: string }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const triggerId = useId();
  const startAtRef = useRef<"first" | "last">("first");
  const allDisabled = items.every((item) => item.disabled);
  const reasonId = useId();
  const reason = allDisabled ? disabledReason : undefined;

  const enabled = () => Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? []);
  const close = (restoreFocus: boolean) => {
    setOpen(false);
    if (restoreFocus) triggerRef.current?.focus();
  };

  useEffect(() => {
    if (!open) return;
    const list = enabled();
    (list[startAtRef.current === "last" ? list.length - 1 : 0] ?? menuRef.current)?.focus();
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !wrapRef.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, [open]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!open) {
      if ((event.key === "ArrowDown" || event.key === "ArrowUp") && event.target === triggerRef.current) {
        event.preventDefault();
        startAtRef.current = event.key === "ArrowUp" ? "last" : "first";
        setOpen(true);
      }
      return;
    }
    if (event.key === "Tab") { close(true); return; }
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close(true);
      return;
    }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const list = enabled();
    if (!list.length) return;
    const current = list.indexOf(document.activeElement as HTMLButtonElement);
    let next = 0;
    if (event.key === "ArrowDown") next = current < 0 ? 0 : (current + 1) % list.length;
    else if (event.key === "ArrowUp") next = current <= 0 ? list.length - 1 : current - 1;
    else if (event.key === "End") next = list.length - 1;
    list[next].focus();
  }

  return (
    <div className={styles.menuWrap} ref={wrapRef} onKeyDown={onKeyDown}>
      <ProductButton ref={triggerRef} id={triggerId} type="button" variant="ghost" aria-haspopup="menu" aria-expanded={open}
        aria-controls={open ? menuId : undefined} aria-describedby={reason ? reasonId : undefined} title={reason} endContent={<MoreIcon />} disabled={allDisabled}
        {...(iconOnly ? { "aria-label": label, icon: <MoreIcon /> } : {})}
        onClick={() => {
          if (open) { close(true); return; }
          startAtRef.current = "first";
          setOpen(true);
        }}>{iconOnly ? null : label}</ProductButton>
      {reason ? <span id={reasonId} className="sr-only">{reason}</span> : null}
      {open ? (
        <div className={`${styles.menu} ${iconOnly ? styles.menuEnd : ""}`} id={menuId} role="menu" aria-labelledby={triggerId} ref={menuRef} tabIndex={-1}>
          {items.map((item) => (
            <button key={item.key} type="button" role="menuitem" tabIndex={-1} className={styles.menuItem} disabled={item.disabled}
              onClick={() => {
                close(true);
                item.onSelect();
              }}>{item.label}</button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

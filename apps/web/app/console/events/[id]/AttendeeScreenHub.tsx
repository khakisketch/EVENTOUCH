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
import StatusMenuPill from "../../console-ui/StatusMenuPill";
import { consoleFetch, subscribeConsoleFreshness } from "../../../../lib/console-api";
import { useLiveReload } from "../../../../lib/live-changes";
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
    const drawStatuses = drawEventsSnapshot(workspace, record(event)?.features).events.map((draw) => String(draw.status));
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

  useLiveReload(eventId, () => refresh(), { always: true });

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

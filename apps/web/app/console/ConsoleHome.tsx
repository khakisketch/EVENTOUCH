"use client";
import ProductButton from "../ui/ProductButton";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { useRouter } from "next/navigation";
import ProductLink from "../ui/ProductLink";
import { loginHrefForLocation } from "../auth-redirect";
import { eventStageClassName, eventStageLabel } from "../event-stage";
import ConsolePage from "./console-ui/ConsolePage";
import ConsoleToolbar from "./console-ui/ConsoleToolbar";
import ConsoleSection from "./console-ui/ConsoleSection";
import ConsoleStatePanel from "./console-ui/ConsoleStatePanel";
import ConsoleFeedback from "./console-ui/ConsoleFeedback";
import ConsoleEmptyState from "./console-ui/ConsoleEmptyState";
import StatusPill from "./console-ui/StatusPill";
import type { StatusPillTone } from "./console-ui/StatusPill";
import { BackIcon, ChevronRightIcon, PlusIcon, SearchIcon } from "./console-ui/ConsoleIcons";
import { CalendarIcon, RowsIcon } from "./admin-icons";
import CreateEventDialog from "./CreateEventDialog";
import type { CSSProperties } from "react";
import { cardHeaderTheme } from "./event-card-theme";
import styles from "./console-home.module.css";
import CountTabs from "./console-ui/CountTabs";
import usePhoneViewport from "./console-ui/use-phone-viewport";
import { soleLiveEventId, takeConsoleAutoEntry } from "./console-auto-entry";
import { consoleFetch, subscribeConsoleFreshness } from "../../lib/console-api";

type ConsoleEvent = {
  id: string;
  name: string;
  slug: string;
  clientId: string | null;
  date: string;
  start: string;
  end: string;
  stage: string;
  venue: string;
  pending: number;
  capacity: number;
  // Published participant-home background (`#RRGGBB`) or null when the event
  // has no trustworthy published style. Drafts never reach cards; the header
  // falls back to the existing `--soft` surface.
  themeColor: string | null;
  // First and last day of the PUBLISHED schedule items (directory summary,
  // dates only). Empty when no item is published. Calendar-only: the stored
  // event date stays the single `date`.
  scheduleFrom: string;
  scheduleTo: string;
};
type EventFilter = "all" | "preparing" | "live" | "closed";
type HomeView = "cards" | "calendar";

type HomeState =
  | { kind: "loading" }
  | { kind: "failed"; message: string }
  | { kind: "ready"; events: ConsoleEvent[]; clients: Map<string, string> };

const FILTERS: Array<{ id: EventFilter; label: string }> = [
  { id: "all", label: "전체" },
  { id: "preparing", label: "준비 중" },
  { id: "live", label: "진행 중" },
  { id: "closed", label: "종료·보관" },
];

const KNOWN_STAGES = ["DRAFT", "READY", "LIVE", "ENDED", "ARCHIVED"];

// Calendar recency is display-only: it never changes the operational stage.
// Recency is display-only: it never changes the operational stage. Future
// and past dates share one arithmetic (D-70 / D+3) so a past date next to an
// active stage never reads as a contradiction.
function eventRecency(date: string, todayKey: string): string | null {
  if (!date) return null;
  if (date === todayKey) return "오늘";
  if (date > todayKey) {
    const days = Math.round(
      (new Date(`${date}T00:00:00`).getTime() - new Date(`${todayKey}T00:00:00`).getTime()) / 86400000
    );
    if (days === 1) return "내일";
    return `D-${days}`;
  }
  const days = Math.round(
    (new Date(`${todayKey}T00:00:00`).getTime() - new Date(`${date}T00:00:00`).getTime()) / 86400000
  );
  if (days === 1) return "어제";
  return `D+${days}`;
}

function todayKeyOf(now: Date): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function monthKeyOf(year: number, month: number): string {
  return `${year}-${String(month + 1).padStart(2, "0")}`;
}

// The calendar only opens years within ten years of today: the year select offers exactly these, and a URL
// naming anything else is ignored instead of building a grid for year 0 or 99999.
const CALENDAR_YEAR_SPAN = 10;

function calendarYearInRange(year: number): boolean {
  const thisYear = new Date().getFullYear();
  return Number.isInteger(year) && year >= thisYear - CALENDAR_YEAR_SPAN && year <= thisYear + CALENDAR_YEAR_SPAN;
}

// A real calendar day inside the year range (2026-02-31 and 2026-13-01 fail the Date round trip).
function validCalendarDay(key: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day && calendarYearInRange(year);
}

function readHomeFilters(search: string): {
  query: string;
  filter: EventFilter;
  view: HomeView;
  selectedDate: string | null;
  month: { year: number; month: number } | null;
} {
  // Home directory state restores from the URL so a return from a work
  // queue (participants?status=PENDING) lands back in context. Values are
  // allowlisted; anything else falls back to the unfiltered cards view.
  // Unrelated params are never touched by the reader. The retired
  // `needsWork` filter (V3.3 V14) is ignored here and dropped from the URL.
  try {
    const params = new URLSearchParams(search);
    const rawFilter = params.get("stage") ?? "";
    const filter: EventFilter =
      rawFilter === "preparing" || rawFilter === "live" || rawFilter === "closed"
        ? rawFilter
        : "all";
    const rawView = params.get("view") ?? "";
    const view: HomeView = rawView === "calendar" ? "calendar" : "cards";
    const rawDate = params.get("date") ?? "";
    const selectedDate = validCalendarDay(rawDate) ? rawDate : null;
    const rawMonth = params.get("month") ?? "";
    let month: { year: number; month: number } | null = null;
    const monthMatch = /^(\d{4})-(\d{2})$/.exec(rawMonth);
    if (monthMatch) {
      const year = Number(monthMatch[1]);
      const monthIndex = Number(monthMatch[2]) - 1;
      if (monthIndex >= 0 && monthIndex <= 11 && calendarYearInRange(year)) month = { year, month: monthIndex };
    }
    if (!month && selectedDate) {
      const [year, monthNumber] = selectedDate.split("-").map(Number);
      if (Number.isFinite(year) && Number.isFinite(monthNumber)) {
        month = { year, month: monthNumber - 1 };
      }
    }
    return {
      query: params.get("q") ?? params.get("query") ?? "",
      filter,
      view,
      selectedDate,
      month,
    };
  } catch {
    return { query: "", filter: "all", view: "cards", selectedDate: null, month: null };
  }
}

function dateKeyOrEmpty(value: unknown): string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : "";
}

// "12월 13일 (일)": the day button names carry the weekday so a screen reader hears where it is in the week.
function dayLabel(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  return `${month}월 ${day}일 (${WEEKDAYS[new Date(year, month - 1, day).getDay()]})`;
}

function formatEventDate(date: string): string {
  if (!date) return "일정 미정";
  const [year, month, day] = date.split("-");
  return year && month && day ? `${year}.${month}.${day}` : date;
}

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

// "11월 25일 (수)", with the year only when it is not the current one.
function formatEventDay(date: string, todayKey: string): string {
  if (!date) return "일정 미정";
  const [year, month, day] = date.split("-").map(Number);
  if (!year || !month || !day) return date;
  const weekday = WEEKDAYS[new Date(year, month - 1, day).getDay()];
  const prefix = String(year) === todayKey.slice(0, 4) ? "" : `${year}년 `;
  return `${prefix}${month}월 ${day}일 (${weekday})`;
}

// One pill says the stage (green running, blue preparing, grey closed); amber
// is kept for work waiting on a person, so a stage never borrows it.
function stageDotTone(stage: string): "live" | "prep" | "done" | "unknown" {
  if (stage === "LIVE") return "live";
  if (stage === "DRAFT" || stage === "READY") return "prep";
  if (stage === "ENDED" || stage === "ARCHIVED") return "done";
  return "unknown";
}

const STAGE_PILL_TONE: Record<ReturnType<typeof stageDotTone>, StatusPillTone> = {
  live: "ok",
  prep: "info",
  done: "neutral",
  unknown: "neutral",
};

// "Needs attention now": a running event, or one that is today or tomorrow.
// Waiting approvals never decide urgency (V3.3 V14: they are a quiet link on
// the row). Closed events never are, whatever they hold.
function isUrgentEvent(event: ConsoleEvent, todayKey: string): boolean {
  if (event.stage === "ENDED" || event.stage === "ARCHIVED") return false;
  if (event.stage === "LIVE") return true;
  const recency = eventRecency(event.date, todayKey);
  return recency === "오늘" || recency === "내일";
}

// Today first, then tomorrow, then the date.
function urgencyRank(event: ConsoleEvent, todayKey: string): number {
  const recency = eventRecency(event.date, todayKey);
  if (event.stage === "LIVE") return 0;
  if (recency === "오늘") return 1;
  if (recency === "내일") return 2;
  return 3;
}

// A running event: one dark card each (running dot, name, date and place, 개요 열기 ›).
// White text and the quiet line sit on the ink surface at 4.5:1 or more. The
// approval follow-up is a quiet sibling link beside the entry, never a fill.
function LiveCard({ event, clientName, todayKey, labelId }: { event: ConsoleEvent; clientName: string; todayKey: string; labelId: string }) {
  const day = eventRecency(event.date, todayKey) === "오늘" ? "오늘" : formatEventDay(event.date, todayKey);
  const meta = [day, [event.start, event.end].filter(Boolean).join("–"), clientName, event.venue].filter(Boolean).join(" · ");
  return (
    <section className={styles.liveCard} aria-labelledby={labelId}>
      <div className={styles.liveBody}>
        <p className={styles.liveKicker}>진행 중</p>
        <h3 id={labelId} className={styles.liveName}>{event.name}</h3>
        <p className={styles.liveMeta}>{meta}</p>
      </div>
      <div className={styles.liveActions}>
        {event.pending > 0 ? (
          <ProductLink
            className={styles.liveQueue}
            href={`/console/events/${encodeURIComponent(event.id)}/participants?status=PENDING`}
            aria-label={`${event.name} 승인 대기 ${event.pending}명 처리`}
          >
            승인 대기 {event.pending}명 처리 ›
          </ProductLink>
        ) : null}
        <ProductLink className={styles.liveLink} href={`/console/events/${encodeURIComponent(event.id)}`}>
          행사 홈 열기
          <ChevronRightIcon />
        </ProductLink>
      </div>
    </section>
  );
}

// One event row (V3.3: bordered full-width rows): a month/day tile, the name, one quiet line, the stage pill and
// a chevron. The name link covers the row (one entry into the event overview); the waiting-approvals link is its
// sibling inside the quiet line (never nested). Today and tomorrow turn the tile ink; there is no countdown column.
function EventRow({ event, clientName, todayKey }: { event: ConsoleEvent; clientName: string; todayKey: string }) {
  const recency = eventRecency(event.date, todayKey);
  const stageKnown = KNOWN_STAGES.includes(event.stage);
  const stageLabel = stageKnown ? eventStageLabel(event.stage) : "단계 미정";
  const tone = stageDotTone(event.stage);
  const time = event.start || event.end;
  // The tile carries the day for sighted users; the date words stay in the link's accessible name. An undated
  // event with a time says so instead of showing a bare clock.
  const [tileYear, tileMonth, tileDay] = event.date ? event.date.split("-") : [];
  const tileLabel = tileMonth && tileYear && tileYear !== todayKey.slice(0, 4) ? `${tileYear}.${Number(tileMonth)}` : `${Number(tileMonth)}월`;
  const undated = !event.date;
  const lead = undated ? (time ? `시간 ${time}` : "일정 미정") : "";
  const rest = [undated ? "" : time, clientName, event.venue].filter(Boolean).join(" · ");
  const theme = cardHeaderTheme(event.themeColor);
  const zoneStyle = theme
    ? ({ "--card-zone": theme.background } as CSSProperties)
    : undefined;
  const soon = recency === "오늘" || recency === "내일";

  return (
    <article className={styles.eventRow} data-tone={tone} data-soon={soon || undefined}>
      <div className={styles.eventRowBody}>
        <span className={styles.dateTile} data-tone={tone} data-soon={soon || undefined} aria-hidden="true">
          {tileMonth && tileDay ? (
            <>
              <small>{tileLabel}</small>
              <b>{Number(tileDay)}</b>
            </>
          ) : (
            <small>미정</small>
          )}
        </span>
        <div className={styles.eventRowMain}>
          {/* The name is the one entry link and its ::after covers the whole row; the waiting-approvals link sits in the
              quiet line as its sibling (never nested) and stays above the cover, so it is a separate, keyboard-reachable target. */}
          <h4 className={styles.eventName} style={zoneStyle}>
            <ProductLink className={styles.eventRowOpen} href={`/console/events/${encodeURIComponent(event.id)}`}>
              {event.name}
              <span className="sr-only">
                {" "}{event.date ? formatEventDay(event.date, todayKey) : ""}{recency ? ` · ${recency}` : ""} · {stageLabel} · 열기
              </span>
            </ProductLink>
          </h4>
          {lead || rest || event.pending > 0 ? (
            <p className={styles.eventDateTime}>
              {lead ? <strong>{lead}</strong> : null}
              {lead && rest ? " " : ""}
              {rest}
              {event.pending > 0 ? (
                <>
                  {lead || rest ? <span className={styles.rowActionDot}> · </span> : null}
                  {/* The next action sits in the line only when there is one: no permanent footer, no `0명` indicator. */}
                  <ProductLink
                    className={styles.rowAction}
                    href={`/console/events/${encodeURIComponent(event.id)}/participants?status=PENDING`}
                    aria-label={`${event.name} 승인 대기 ${event.pending}명 처리`}
                  >
                    승인 대기 {event.pending}명 처리 ›
                  </ProductLink>
                </>
              ) : null}
            </p>
          ) : null}
        </div>
        <span aria-hidden="true">
          <StatusPill tone={STAGE_PILL_TONE[tone]} size="sm" dot>{stageLabel}</StatusPill>
        </span>
        <span className={styles.rowArrow} aria-hidden="true">
          <ChevronRightIcon />
        </span>
      </div>
    </article>
  );
}

// ---- Calendar helpers (local dates; keys are YYYY-MM-DD) ----

function shiftDayKey(key: string, days: number): string {
  const [year, month, day] = key.split("-").map(Number);
  return todayKeyOf(new Date(year, month - 1, day + days));
}

type CalendarCell = { key: string; day: number; inMonth: boolean };

// Always six weeks (42 days) so the grid keeps one height from month to month;
// days of the neighbouring months are drawn muted.
function monthGridCells(year: number, month: number): CalendarCell[] {
  const firstWeekday = new Date(year, month, 1).getDay();
  const prefix = monthKeyOf(year, month);
  const cells: CalendarCell[] = [];
  for (let i = 0; i < 42; i += 1) {
    const date = new Date(year, month, 1 - firstWeekday + i);
    const key = todayKeyOf(date);
    cells.push({ key, day: date.getDate(), inMonth: key.startsWith(prefix) });
  }
  return cells;
}

// "date" = the stored event day (dark chip). "schedule" = a day inside the
// published schedule range that is not the stored day (light chip).
type CalendarEntry = { event: ConsoleEvent; kind: "date" | "schedule" };

const MAX_DAY_CHIPS = 2;

function monthDayText(key: string): string {
  return key.slice(5).replace("-", ".");
}

function scheduleRangeText(event: ConsoleEvent): string {
  return event.scheduleFrom && event.scheduleTo && event.scheduleFrom !== event.scheduleTo
    ? `${monthDayText(event.scheduleFrom)}–${monthDayText(event.scheduleTo)}`
    : "";
}

// One event on the selected day: the link opens the overview; the approval
// follow-up is a quiet sibling link (never nested).
function AgendaItem({ entry, clientName }: { entry: CalendarEntry; clientName: string }) {
  const { event, kind } = entry;
  const tone = stageDotTone(event.stage);
  const stageLabel = KNOWN_STAGES.includes(event.stage) ? eventStageLabel(event.stage) : "단계 미정";
  const range = scheduleRangeText(event);
  const time = [event.start, event.end].filter(Boolean).join("–");
  const lead = kind === "schedule"
    ? `게시 일정${range ? ` ${range}` : ""}`
    : [time, range ? `일정 ${range}` : ""].filter(Boolean).join(" · ");
  const meta = [lead, clientName, event.venue].filter(Boolean).join(" · ");
  return (
    <li className={styles.agendaItem} data-kind={kind}>
      <ProductLink className={styles.agendaLink} href={`/console/events/${encodeURIComponent(event.id)}`}>
        <span aria-hidden="true">
          <StatusPill tone={STAGE_PILL_TONE[tone]} size="sm" dot>{stageLabel}</StatusPill>
        </span>
        <strong className={styles.agendaName}>{event.name}</strong>
        {meta ? <span className={styles.agendaMeta}>{meta}</span> : null}
        <span className={styles.agendaOpen}>행사 홈 열기 <ChevronRightIcon /></span>
        <span className="sr-only"> {stageLabel}{kind === "schedule" ? " · 게시 일정" : ""}</span>
      </ProductLink>
      {event.pending > 0 ? (
        <ProductLink
          className={styles.agendaAction}
          href={`/console/events/${encodeURIComponent(event.id)}/participants?status=PENDING`}
          aria-label={`${event.name} 승인 대기 ${event.pending}명 처리`}
        >
          승인 대기 {event.pending}명 처리 ›
        </ProductLink>
      ) : null}
    </li>
  );
}

export default function ConsoleHome() {
  const router = useRouter();
  // The created event's screen is on its way (the list stays up meanwhile); said once, under the header, until the address changes.
  const [opening, startOpening] = useTransition();
  const [state, setState] = useState<HomeState>({ kind: "loading" });
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<EventFilter>("all");
  const [view, setView] = useState<HomeView>("cards");
  const phone = usePhoneViewport();
  const [monthCursor, setMonthCursor] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  // Roving focus of the day buttons (arrow keys move it, Enter selects). Never
  // written to the URL; falls back to today / the 1st when it is off the grid.
  const [cursorDate, setCursorDate] = useState<string | null>(null);
  const moveFocusToCursorRef = useRef(false);
  const [createOpen, setCreateOpen] = useState(false);
  // Only the organization owner may create events (the server answers 403 to
  // anyone else). null = not known yet or the check failed: the action stays
  // disabled and says why.
  const [canCreate, setCanCreate] = useState<boolean | null>(null);
  const [viewerFailed, setViewerFailed] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [receiptNotice, setReceiptNotice] = useState<string | null>(null);
  useEffect(() => subscribeConsoleFreshness(() => {
    if (!createOpen) setReloadTick((tick) => tick + 1);
  }), [createOpen]);
  // URL-synced directory filters (participants-style replaceState, never
  // router navigation): typing must not refetch or reroute. The init effect
  // owns the first read; the sync effect skips it via skipFirstSyncRef.
  const homeFiltersReadyRef = useRef(false);
  const skipFirstHomeSyncRef = useRef(true);

  // An open create/duplicate dialog holds unsent input; the directory list
  // itself is never dirty.

  useEffect(() => {
    try {
      const initial = readHomeFilters(window.location.search);
      setQuery(initial.query);
      setFilter(initial.filter);
      setView(initial.view);
      setSelectedDate(initial.selectedDate);
      if (initial.month) setMonthCursor(initial.month);
      // Scrub invalid allowlisted values so the URL never contradicts the
      // unfiltered view; unrelated params are preserved.
      const params = new URLSearchParams(window.location.search);
      const rawStage = params.get("stage") ?? "";
      if (rawStage && !["preparing", "live", "closed", "all"].includes(rawStage)) {
        params.delete("stage");
      }
      const rawView = params.get("view") ?? "";
      if (rawView && rawView !== "cards" && rawView !== "calendar") {
        params.delete("view");
      }
      const rawDate = params.get("date") ?? "";
      if (rawDate && !validCalendarDay(rawDate)) {
        params.delete("date");
      }
      const rawMonth = params.get("month") ?? "";
      const scrubMonth = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(rawMonth);
      if (rawMonth && (!scrubMonth || !calendarYearInRange(Number(scrubMonth[1])))) {
        params.delete("month");
      }
      // Retired filter (V3.3 V14): ignored, and removed so the URL never promises it.
      params.delete("needsWork");
      const scrubbed = params.toString();
      const current = new URLSearchParams(window.location.search).toString();
      if (scrubbed !== current) {
        window.history.replaceState(
          null,
          "",
          `${window.location.pathname}${scrubbed ? `?${scrubbed}` : ""}${window.location.hash}`
        );
      }
    } catch {
      // Filtering still works; only the shareable URL keeps the stale value.
    }
    const onPopState = () => {
      try {
        const next = readHomeFilters(window.location.search);
        setQuery(next.query);
        setFilter(next.filter);
        setView(next.view);
        setSelectedDate(next.selectedDate);
        if (next.month) setMonthCursor(next.month);
      } catch {
        // Keep the current view.
      }
    };
    window.addEventListener("popstate", onPopState);
    homeFiltersReadyRef.current = true;
    return () => {
      window.removeEventListener("popstate", onPopState);
    };
  }, []);

  useEffect(() => {
    if (!homeFiltersReadyRef.current) return;
    // Skip the mount pass: the init effect above owns the first read, so the
    // sync must not strip a shared URL before that state lands.
    if (skipFirstHomeSyncRef.current) {
      skipFirstHomeSyncRef.current = false;
      return;
    }
    try {
      const params = new URLSearchParams(window.location.search);
      if (query.trim()) params.set("q", query.trim());
      else {
        params.delete("q");
        params.delete("query");
      }
      if (filter !== "all") params.set("stage", filter);
      else params.delete("stage");
      params.delete("needsWork");
      if (view !== "cards") params.set("view", view);
      else params.delete("view");
      if (view === "calendar" && selectedDate) params.set("date", selectedDate);
      else params.delete("date");
      if (view === "calendar") params.set("month", monthKeyOf(monthCursor.year, monthCursor.month));
      else params.delete("month");
      const next = params.toString();
      const current = new URLSearchParams(window.location.search).toString();
      if (next !== current) {
        window.history.replaceState(
          null,
          "",
          `${window.location.pathname}${next ? `?${next}` : ""}${window.location.hash}`
        );
      }
    } catch {
      // Filtering still works; only shareable URLs lose the sync.
    }
  }, [query, filter, view, selectedDate, monthCursor]);

  // Who may create events is read in parallel with the directory (not after it), so the header action settles
  // as early as the list does. Unknown (null) keeps the action disabled with its reason; the server still
  // refuses a non-owner whatever the client believes.
  useEffect(() => {
    let cancelled = false;
    async function loadViewer() {
      try {
        const meRes = await consoleFetch("/api/auth/me", { cache: "no-store" });
        const me = meRes.ok ? (await meRes.json().catch(() => null)) as { user?: { role?: unknown; orgOwner?: unknown } | null } | null : null;
        if (cancelled) return;
        if (me?.user && typeof me.user === "object") {
          setCanCreate(me.user.role === "AGENCY" || me.user.orgOwner === true);
          setViewerFailed(false);
        } else {
          setViewerFailed(true);
        }
      } catch {
        if (!cancelled) setViewerFailed(true);
      }
    }
    loadViewer();
    return () => {
      cancelled = true;
    };
  }, [reloadTick]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const res = await consoleFetch("/api/console/directory", { cache: "no-store" });
        if (cancelled) return;
        if (res.status === 401) {
          router.push(
            loginHrefForLocation(window.location.pathname, window.location.search)
          );
          return;
        }
        const data = (await res.json().catch(() => null)) as {
          directory?: {
            events?: unknown;
            clients?: unknown;
            // Counts stay adjacent to the identity fields; everything else
            // remains server-owned and is read on the event screens.
            workspaces?: Record<string, {
              participants?: unknown;
              venue?: { name?: unknown } | null;
            }>;
          } | null;
        } | null;
        if (!res.ok || !data?.directory) {
          const message = "행사 목록을 불러오지 못했습니다.";
          setRefreshError(message);
          setState((current) => current.kind === "ready" ? current : { kind: "failed", message });
          return;
        }
        const events = Array.isArray(data.directory.events)
          ? data.directory.events.flatMap((item) => {
              if (typeof item !== "object" || item === null) return [];
              const event = item as Record<string, unknown>;
              if (typeof event.id !== "string" || !event.id) return [];
              const capacity = Number(event.capacity);
               // Server directory summarizes the same published-only color:
               // no per-card reads or draft preview leaks into A2 cards.
               const themeColor = typeof event.themeColor === "string" && /^#[0-9a-f]{6}$/i.test(event.themeColor)
                 ? event.themeColor : null;
              return [{
                id: event.id,
                name: typeof event.name === "string" ? event.name : event.id,
                slug: typeof event.slug === "string" ? event.slug : "",
                clientId: typeof event.clientId === "string" ? event.clientId : null,
                date: typeof event.date === "string" ? event.date : "",
                start: typeof event.start === "string" ? event.start : "",
                end: typeof event.end === "string" ? event.end : "",
                stage: typeof event.stage === "string" ? event.stage : "",
                 venue: typeof event.venue === "string" ? event.venue : "",
                 pending: typeof event.pending === "number" ? event.pending : 0,
                capacity: Number.isFinite(capacity) && capacity > 0 ? capacity : 0,
                themeColor,
                scheduleFrom: dateKeyOrEmpty(event.scheduleFrom),
                scheduleTo: dateKeyOrEmpty(event.scheduleTo),
              }];
            })
          : [];
        const clients = new Map<string, string>();
        if (Array.isArray(data.directory.clients)) {
          for (const item of data.directory.clients) {
            if (typeof item !== "object" || item === null) continue;
            const client = item as Record<string, unknown>;
            if (typeof client.id === "string" && typeof client.name === "string") {
              clients.set(client.id, client.name);
            }
          }
        }
        // Event day: one 진행 중 event → its 개요 opens straight away (first landing of this tab only,
        // and never over a shared/filtered list address). The loading panel stays up meanwhile.
        if (takeConsoleAutoEntry() && !window.location.search) {
          const liveId = soleLiveEventId(events);
          if (liveId) {
            router.replace(`/console/events/${encodeURIComponent(liveId)}`);
            return;
          }
        }
        setState({ kind: "ready", events, clients });
        setRefreshError(null);
      } catch {
        if (!cancelled) {
          const message = "연결하지 못했습니다. 다시 시도하세요.";
          setRefreshError(message);
          setState((current) => current.kind === "ready" ? current : { kind: "failed", message });
        }
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [reloadTick, router]);

  const todayKey = todayKeyOf(new Date());
  const todayYear = Number(todayKey.slice(0, 4));

  const stageQueryFiltered = useMemo(() => {
    if (state.kind !== "ready") return [];
    const search = query.trim().toLocaleLowerCase("ko-KR");
    return state.events.filter((event) => {
      const clientName = event.clientId ? state.clients.get(event.clientId) ?? "" : "";
      const matchesQuery = !search || `${event.name} ${clientName} ${event.venue}`.toLocaleLowerCase("ko-KR").includes(search);
      const matchesFilter =
        filter === "all" ||
        (filter === "preparing" && ["DRAFT", "READY"].includes(event.stage)) ||
        (filter === "live" && event.stage === "LIVE") ||
        (filter === "closed" && ["ENDED", "ARCHIVED"].includes(event.stage));
      return matchesQuery && matchesFilter;
    });
  }, [filter, query, state]);

  const visibleEvents = useMemo(() => {
    // The calendar is the primary index: today's sessions first, then the
    // nearest future date, recent past events, and finally undated events.
    const bucket = (event: ConsoleEvent) => {
      if (!event.date) return 3;
      if (event.date === todayKey) return 0;
      return event.date > todayKey ? 1 : 2;
    };
    return [...stageQueryFiltered].sort((a, b) => {
      const aBucket = bucket(a);
      const bBucket = bucket(b);
      if (aBucket !== bBucket) return aBucket - bBucket;
      const dateOrder = aBucket === 2 ? b.date.localeCompare(a.date) : a.date.localeCompare(b.date);
      return dateOrder || a.start.localeCompare(b.start) || a.name.localeCompare(b.name, "ko-KR");
    });
  }, [stageQueryFiltered, todayKey]);

  const unscheduled = useMemo(
    () => visibleEvents.filter((event) => !event.date),
    [visibleEvents]
  );

  const monthKey = monthKeyOf(monthCursor.year, monthCursor.month);
  const gridCells = useMemo(() => monthGridCells(monthCursor.year, monthCursor.month), [monthCursor]);

  // Per day of the grid: the stored event day (dark chip) first, then days that
  // only fall inside a published schedule range (light chip).
  const dayEntries = useMemo(() => {
    const map = new Map<string, CalendarEntry[]>();
    const add = (key: string, entry: CalendarEntry) => {
      const list = map.get(key);
      if (list) list.push(entry);
      else map.set(key, [entry]);
    };
    const first = gridCells[0].key;
    const last = gridCells[gridCells.length - 1].key;
    for (const event of stageQueryFiltered) {
      if (event.date && event.date >= first && event.date <= last) add(event.date, { event, kind: "date" });
      if (event.scheduleFrom && event.scheduleTo) {
        for (const cell of gridCells) {
          if (cell.key >= event.scheduleFrom && cell.key <= event.scheduleTo && cell.key !== event.date) {
            add(cell.key, { event, kind: "schedule" });
          }
        }
      }
    }
    for (const list of map.values()) {
      list.sort((a, b) =>
        (a.kind === b.kind ? 0 : a.kind === "date" ? -1 : 1)
        || a.event.start.localeCompare(b.event.start)
        || a.event.name.localeCompare(b.event.name, "ko-KR"));
    }
    return map;
  }, [gridCells, stageQueryFiltered]);

  // The panel shows the picked day when it is in the shown month, else today
  // (current month) or the 1st; the tab stop follows the roving cursor.
  const defaultDay = todayKey.startsWith(monthKey) ? todayKey : `${monthKey}-01`;
  const inGrid = (key: string | null): key is string => key !== null && gridCells.some((cell) => cell.key === key);
  const panelDate = selectedDate && selectedDate.startsWith(monthKey) && inGrid(selectedDate) ? selectedDate : defaultDay;
  const rovingDate = inGrid(cursorDate) ? cursorDate : inGrid(panelDate) ? panelDate : defaultDay;
  const panelEntries = dayEntries.get(panelDate) ?? [];

  useEffect(() => {
    if (!moveFocusToCursorRef.current || !cursorDate) return;
    moveFocusToCursorRef.current = false;
    document.getElementById(`calendar-day-${cursorDate}`)?.focus();
  }, [cursorDate, monthCursor]);

  const stepMonth = (delta: number) => setMonthCursor((cursor) => {
    const next = new Date(cursor.year, cursor.month + delta, 1);
    return calendarYearInRange(next.getFullYear()) ? { year: next.getFullYear(), month: next.getMonth() } : cursor;
  });
  const goToday = () => {
    setMonthCursor({ year: todayYear, month: Number(todayKey.slice(5, 7)) - 1 });
    setSelectedDate(todayKey);
    setCursorDate(todayKey);
  };
  const pickDay = (cell: CalendarCell) => {
    setSelectedDate(cell.key);
    setCursorDate(cell.key);
    if (!cell.inMonth) {
      const [year, month] = cell.key.split("-").map(Number);
      if (calendarYearInRange(year)) setMonthCursor({ year, month: month - 1 });
    }
  };
  // Arrow keys move the roving cursor (Enter or Space selects through the
  // button's own click); a move across a month edge turns the page.
  const onDayKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, key: string) => {
    const [year, month, day] = key.split("-").map(Number);
    const weekday = new Date(year, month - 1, day).getDay();
    const steps: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7, Home: -weekday, End: 6 - weekday };
    if (!Object.prototype.hasOwnProperty.call(steps, event.key)) return;
    event.preventDefault();
    const next = shiftDayKey(key, steps[event.key]);
    // Home on a Sunday / End on a Saturday stay put; the edge of the year range stops too.
    const [nextYear, nextMonth] = next.split("-").map(Number);
    if (next === key || !calendarYearInRange(nextYear)) return;
    moveFocusToCursorRef.current = true;
    setCursorDate(next);
    setMonthCursor((cursor) => cursor.year === nextYear && cursor.month === nextMonth - 1
      ? cursor
      : { year: nextYear, month: nextMonth - 1 });
  };

  // The page's one primary action sits in the header (V3.3 V14). It keeps its place while the list loads or
  // fails so the header never jumps, but it is only pressable once the list is ready AND the viewer is known to
  // be allowed; a disabled button always says why (read by assistive technology through aria-describedby).
  const createReason = state.kind === "loading" ? "행사 목록을 불러오는 중입니다."
    : state.kind === "failed" ? "행사 목록을 불러오지 못했습니다."
    : viewerFailed ? "만들 수 있는 권한을 확인하지 못했습니다. 다시 불러오면 확인합니다."
    : "만들 수 있는 권한을 확인하는 중입니다.";
  // The header's right side holds the action only: a viewer who may not create gets the sentence under the header
  // (the feedback slot), where a long line cannot crowd the title on a phone.
  const createDenied = canCreate === false ? (
    <p className={styles.createDenied} role="note">조직 소유자만 새 행사를 만들 수 있습니다.</p>
  ) : undefined;
  const headerCreate = canCreate === false ? undefined : (
    <>
      <ProductButton
        type="button"
        className={`button button-primary ${styles.createTrigger}`}
        disabled={state.kind !== "ready" || canCreate !== true}
        aria-describedby={state.kind !== "ready" || canCreate !== true ? "events-create-reason" : undefined}
        onClick={() => setCreateOpen(true)}
        icon={<PlusIcon />}
      >
        새 행사 만들기
      </ProductButton>
      {state.kind !== "ready" || canCreate !== true ? <span id="events-create-reason" className="sr-only">{createReason}</span> : null}
    </>
  );

  if (state.kind === "loading") {
    return (
      <ConsolePage pageId="events" headerActions={headerCreate} feedback={createDenied}>
        {/* Page title comes from the ConsolePage registry; this file owns no heading. */}
        <ConsoleStatePanel kind="loading" shape="cards" message="행사 목록을 불러오고 있습니다." />
      </ConsolePage>
    );
  }
  if (state.kind === "failed") {
    return (
      <ConsolePage pageId="events" headerActions={headerCreate} feedback={createDenied}>
        {/* ConsoleStatePanel dispatches eventouch:shell-reload before the directory retry. */}
        <ConsoleStatePanel
          kind="failed"
          message={state.message}
          reason="error"
          onRetry={() => setReloadTick((tick) => tick + 1)}
        />
      </ConsolePage>
    );
  }
  const clientOptions = [...state.clients.entries()].map(([id, name]) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name, "ko-KR"));
  const counts: Record<EventFilter, number> = {
    all: state.events.length,
    preparing: state.events.filter((event) => ["DRAFT", "READY"].includes(event.stage)).length,
    live: state.events.filter((event) => event.stage === "LIVE").length,
    closed: state.events.filter((event) => ["ENDED", "ARCHIVED"].includes(event.stage)).length,
  };
  const clearAll = () => {
    setQuery("");
    setFilter("all");
  };
  const hasNarrowing = query.trim() !== "" || filter !== "all";
  const clientOf = (event: ConsoleEvent) => event.clientId ? state.clients.get(event.clientId) ?? "" : "";
  // The directory count lives in the section header description so the list
  // needs no extra 44px count row on first paint. The narrowing-only row
  // below keeps just the reset action; the sr-only status keeps the full
  // context for assistive technology.
  const directoryDescription = hasNarrowing
    ? `검색 결과 ${visibleEvents.length}개 / 전체 ${state.events.length}개`
    : `전체 ${state.events.length}개 행사`;
  const yearOptions: number[] = [];
  for (let year = todayYear - CALENDAR_YEAR_SPAN; year <= todayYear + CALENDAR_YEAR_SPAN; year += 1) yearOptions.push(year);
  const viewSwitch = (
    <div className={styles.viewSwitch} role="group" aria-label="목록 보기 방식">
      <button
        type="button"
        className={`${styles.viewButton}${view === "cards" ? ` ${styles.viewActive}` : ""}`}
        aria-pressed={view === "cards"}
        aria-label="목록"
        title={phone ? "목록" : undefined}
        onClick={() => setView("cards")}
      >
        <RowsIcon />
        <span className={styles.viewLabel}>목록</span>
      </button>
      <button
        type="button"
        className={`${styles.viewButton}${view === "calendar" ? ` ${styles.viewActive}` : ""}`}
        aria-pressed={view === "calendar"}
        aria-label="달력"
        title={phone ? "달력" : undefined}
        onClick={() => setView("calendar")}
      >
        <CalendarIcon />
        <span className={styles.viewLabel}>달력</span>
      </button>
    </div>
  );
  const stageTabs = (
    <CountTabs
      ariaLabel="진행 단계"
      value={filter}
      onChange={(key) => setFilter(key as EventFilter)}
      dots={{ live: "live" }}
      items={FILTERS.map((item) => ({ key: item.id, label: item.label, count: counts[item.id] }))}
    />
  );
  // Groups, in this order: every running event as its own dark card, the events that need attention now (today,
  // tomorrow), then upcoming and past as full-width rows. Closed events are never "urgent"; waiting approvals
  // never decide the group (they are a quiet link on the row).
  const renderGroups = (list: ConsoleEvent[]) => {
    const byDay = (a: ConsoleEvent, b: ConsoleEvent) =>
      a.date.localeCompare(b.date) || a.start.localeCompare(b.start) || a.name.localeCompare(b.name, "ko-KR");
    const lives = list.filter((event) => event.stage === "LIVE").sort(byDay);
    const rest = list.filter((event) => event.stage !== "LIVE");
    const urgent = rest
      .filter((event) => isUrgentEvent(event, todayKey))
      .sort((a, b) =>
        urgencyRank(a, todayKey) - urgencyRank(b, todayKey)
        || a.date.localeCompare(b.date)
        || a.start.localeCompare(b.start)
        || a.name.localeCompare(b.name, "ko-KR"));
    const urgentIds = new Set(urgent.map((event) => event.id));
    const calm = rest.filter((event) => !urgentIds.has(event.id));
    const upcoming = calm.filter((event) => !event.date || event.date >= todayKey);
    const past = calm.filter((event) => event.date && event.date < todayKey);
    const renderRows = (rows: ConsoleEvent[]) => (
      <ul className={styles.eventGrid}>
        {rows.map((event) => (
          <li key={event.id}>
            <EventRow event={event} clientName={clientOf(event)} todayKey={todayKey} />
          </li>
        ))}
      </ul>
    );
    return (
      <>
        {lives.length ? (
          <div className={styles.liveStack}>
            {lives.map((event, index) => (
              <LiveCard
                key={event.id}
                event={event}
                clientName={clientOf(event)}
                todayKey={todayKey}
                labelId={index === 0 ? "console-live-event" : `console-live-event-${index + 1}`}
              />
            ))}
          </div>
        ) : null}
        {urgent.length ? (
          <>
            <h3 className={styles.groupTitle} data-urgent="true">지금 챙길 행사 <span className={styles.groupCount}>{urgent.length}</span></h3>
            {renderRows(urgent)}
          </>
        ) : null}
        {upcoming.length ? (
          <>
            <h3 className={styles.groupTitle}>다가오는 행사 <span className={styles.groupCount}>{upcoming.length}</span></h3>
            {renderRows(upcoming)}
          </>
        ) : null}
        {past.length ? (
          <>
            <h3 className={styles.groupTitle}>지난 행사 <span className={styles.groupCount}>{past.length}</span></h3>
            {renderRows(past)}
          </>
        ) : null}
      </>
    );
  };
  return (
    <ConsolePage
      pageId="events"
      headerActions={headerCreate}
      feedback={createDenied || refreshError || receiptNotice ? <>
        {createDenied}
        {refreshError ? <ConsoleFeedback kind="error">{refreshError} 이전 목록은 유지됩니다. <ProductButton variant="ghost" type="button" onClick={() => setReloadTick((tick) => tick + 1)}>다시 불러오기</ProductButton></ConsoleFeedback> : null}
        {receiptNotice ? <ConsoleFeedback kind="success">{receiptNotice}{opening ? " 행사 화면을 여는 중입니다." : ""}</ConsoleFeedback> : null}
      </> : undefined}
    >

      {createOpen ? (
        <CreateEventDialog
          clients={clientOptions}
          duplicateSources={state.events.map((event) => ({
            id: event.id,
            name: event.name,
            slug: event.slug,
            clientName: event.clientId ? state.clients.get(event.clientId) ?? "" : "",
            date: event.date,
            start: event.start,
            end: event.end,
            capacity: event.capacity,
            stage: event.stage,
          }))}
          onClose={() => { setCreateOpen(false); setReloadTick((tick) => tick + 1); }}
          onConfirmedWithoutDetails={() => {
            setCreateOpen(false);
            setReloadTick((tick) => tick + 1);
            setReceiptNotice("행사 생성이 서버에 반영된 것을 확인했습니다. 목록에서 행사를 확인하세요.");
          }}
          onClientRegistered={(client) => setState((current) => current.kind === "ready"
            ? { ...current, clients: new Map(current.clients).set(client.id, client.name) }
            : current)}
          onCreated={(eventId) => {
            setCreateOpen(false);
            setReceiptNotice("행사를 만들었습니다.");
            startOpening(() => router.push(`/console/events/${encodeURIComponent(eventId)}`));
          }}
        />
      ) : null}

      <ConsoleSection headingId="console-event-directory" title="행사 목록" description={directoryDescription} surface="plain" width="full" className={styles.directorySection}>
        <div className={`${styles.tabsRow} scroll-edge-frame`}>{stageTabs}</div>
        <ConsoleToolbar
          filters={
            <div className={styles.homeFilters} data-toolbar-span="full">
              <label className={`${styles.searchField} ${styles.homeSearch}`}>
                <span className="sr-only">행사명·고객사·장소 검색</span>
                <span className={styles.searchGlyph} aria-hidden="true"><SearchIcon /></span>
                <input
                  type="search"
                  placeholder="행사 검색"
                  aria-label="행사명·고객사·장소 검색"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </label>
              {viewSwitch}
            </div>
          }
        />
        <div className={styles.directory}>
        <p className="sr-only" role="status">{directoryDescription}</p>

        {view === "calendar" ? (
          <div className={styles.calendarPanel}>
            <div className={styles.monthBar}>
              <div className={styles.monthControl}>
                <ProductButton type="button" className="button button-secondary" onClick={() => stepMonth(-1)} aria-label="이전 달" icon={<BackIcon />} />
                <label className={styles.monthSelectLabel}>
                  <span className="sr-only">연도</span>
                  <select
                    className={styles.monthSelect}
                    value={monthCursor.year}
                    onChange={(event) => setMonthCursor((cursor) => ({ ...cursor, year: Number(event.target.value) }))}
                  >
                    {yearOptions.map((year) => <option key={year} value={year}>{year}년</option>)}
                  </select>
                </label>
                <label className={styles.monthSelectLabel}>
                  <span className="sr-only">월</span>
                  <select
                    className={styles.monthSelect}
                    value={monthCursor.month}
                    onChange={(event) => setMonthCursor((cursor) => ({ ...cursor, month: Number(event.target.value) }))}
                  >
                    {Array.from({ length: 12 }, (_, month) => <option key={month} value={month}>{month + 1}월</option>)}
                  </select>
                </label>
                <ProductButton type="button" className="button button-secondary" onClick={() => stepMonth(1)} aria-label="다음 달" icon={<ChevronRightIcon />} />
              </div>
              <ProductButton type="button" className={`button button-secondary ${styles.todayButton}`} onClick={goToday}>오늘</ProductButton>
            </div>
            <div className={styles.calendarLayout}>
              <div className={styles.monthGrid} role="group" aria-label="날짜 선택" data-calendar-grid="true">
                {WEEKDAYS.map((weekday) => (
                  <span key={weekday} className={styles.weekday} aria-hidden="true">{weekday}</span>
                ))}
                {gridCells.map((cell) => {
                  const entries = dayEntries.get(cell.key) ?? [];
                  const shown = entries.slice(0, MAX_DAY_CHIPS);
                  const extra = entries.length - shown.length;
                  const selected = cell.key === panelDate;
                  return (
                    <div
                      key={cell.key}
                      className={styles.dayCell}
                      data-outside={cell.inMonth ? undefined : "true"}
                      data-selected={selected ? "true" : undefined}
                      data-today={cell.key === todayKey ? "true" : undefined}
                    >
                      <button
                        type="button"
                        id={`calendar-day-${cell.key}`}
                        className={styles.dayButton}
                        tabIndex={cell.key === rovingDate ? 0 : -1}
                        aria-pressed={selected}
                        aria-label={`${dayLabel(cell.key)}${cell.key === todayKey ? ", 오늘" : ""}${entries.length ? `, 행사 ${entries.length}건` : ", 행사 없음"}`}
                        onClick={() => pickDay(cell)}
                        onKeyDown={(event) => onDayKeyDown(event, cell.key)}
                      >
                        <span className={styles.dayNumber}>{cell.day}</span>
                      </button>
                      {entries.length ? (
                        <span className={styles.dayDots} aria-hidden="true">
                          {entries.slice(0, 3).map((entry) => (
                            <i key={`${entry.event.id}-${entry.kind}`} data-kind={entry.kind} data-tone={stageDotTone(entry.event.stage)} />
                          ))}
                        </span>
                      ) : null}
                      {shown.length ? (
                        <div className={styles.dayChips}>
                          {shown.map((entry) => (
                            <ProductLink
                              key={`${entry.event.id}-${entry.kind}`}
                              className={styles.dayChip}
                              data-kind={entry.kind}
                              data-tone={stageDotTone(entry.event.stage)}
                              href={`/console/events/${encodeURIComponent(entry.event.id)}`}
                              title={entry.kind === "schedule" ? `${entry.event.name} · 게시 일정` : entry.event.name}
                              aria-label={`${entry.event.name}${entry.kind === "schedule" ? " 게시 일정" : ""} 행사 홈 열기`}
                            >
                              {entry.kind === "schedule" ? <span className={styles.dayChipKind}>일정</span> : null}
                              <span className={styles.dayChipName}>{entry.event.name}</span>
                            </ProductLink>
                          ))}
                          {extra > 0 ? (
                            <button type="button" className={styles.dayMore} onClick={() => pickDay(cell)} aria-label={`${dayLabel(cell.key)} 행사 ${extra}건 더 보기`}>
                              +{extra}
                            </button>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
              <aside className={styles.agenda} aria-labelledby="calendar-agenda-title" data-calendar-agenda="true">
                <div className={styles.agendaHead}>
                  <h3 id="calendar-agenda-title" className={styles.agendaTitle}>{formatEventDay(panelDate, todayKey)}</h3>
                  <span className={styles.agendaCount} role="status">{panelEntries.length}개 행사</span>
                </div>
                {panelEntries.length ? (
                  <ul className={styles.agendaList}>
                    {panelEntries.map((entry) => (
                      <AgendaItem key={`${entry.event.id}-${entry.kind}`} entry={entry} clientName={clientOf(entry.event)} />
                    ))}
                  </ul>
                ) : (
                  <div className={styles.agendaEmpty}>
                    <CalendarIcon />
                    <p>등록된 행사가 없습니다.</p>
                  </div>
                )}
              </aside>
            </div>
          </div>
        ) : null}

        {hasNarrowing && (view === "calendar" || visibleEvents.length > 0) ? (
          <div className={styles.resultsMeta}>
            <ProductButton type="button" variant="ghost" onClick={clearAll}>
              필터 초기화
            </ProductButton>
          </div>
        ) : null}

        {!state.events.length ? (
          <ConsoleEmptyState
            titleAs="h3"
            title="아직 등록된 행사가 없습니다"
            description={canCreate === false
              ? "조직 소유자에게 행사 생성을 요청하세요. 행사가 만들어지면 담당으로 지정된 뒤 이곳에서 볼 수 있습니다."
              : "새 행사를 만들면 일정과 참가 접수 준비를 시작할 수 있습니다."}
            action={canCreate === false ? undefined : (
              <ProductButton type="button" variant="ghost" icon={<PlusIcon />} disabled={canCreate !== true} onClick={() => setCreateOpen(true)}>
                첫 행사 만들기
              </ProductButton>
            )}
          />
        ) : view === "calendar" ? (
          unscheduled.length ? (
            <>
              <h3 className={styles.sectionTitle}>일정 미정 {unscheduled.length}건</h3>
              <ul className={styles.eventGrid}>
                {unscheduled.map((event) => (
                  <li key={event.id}>
                    <EventRow event={event} clientName={clientOf(event)} todayKey={todayKey} />
                  </li>
                ))}
              </ul>
            </>
          ) : null
        ) : !visibleEvents.length ? (
          <ConsoleEmptyState
            kind="filtered"
            titleAs="h3"
            title="조건에 맞는 행사가 없습니다"
            description="검색어를 바꾸거나 다른 진행 단계에서 찾아보세요."
            action={
              <ProductButton
                type="button"
                variant="ghost"
                onClick={clearAll}
              >
                필터 초기화
              </ProductButton>
            }
          />
        ) : (
          renderGroups(visibleEvents)
        )}
        </div>
      </ConsoleSection>
    </ConsolePage>
  );
}

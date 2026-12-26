"use client";

// 행사 바꾸기, lives in the menu (owner decision 2026-11-21, board 9 of the mobile
// usability mockups): the current-event card of the desktop rail and of the phone
// drawer is the switch control, so event pages no longer carry a "다른 행사" button
// beside the title. The card is the trigger; the panel lists events grouped by
// stage, marks the current one, and opens the same menu page of the chosen event.
// Each event is a card; one with approvals waiting says how many (rail C1,
// 2026-12-01: this list replaced the rail's separate triage list).
// The directory loads once, on first open (never from an effect keyed to load
// state), and a search field appears only when there are more than six events.

import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Link from "../../ui/ProductLink";
import NavLinkPending from "../NavLinkPending";
import { eventStageLabel } from "../../event-stage";
import { consoleFetch } from "../../../lib/console-api";
import { consolePageHref, eventSwitchPageFor, type ConsolePageId } from "../console-navigation";
import styles from "./event-switcher.module.css";

type SwitchEvent = { id: string; name: string; date: string; stage: string };
type LoadState = { kind: "idle" } | { kind: "loading" } | { kind: "failed" } | { kind: "ready"; events: SwitchEvent[] };
type Group = { key: "live" | "wait" | "end" | "other"; label: string; events: SwitchEvent[] };

export const SEARCH_THRESHOLD = 6;

const asRecord = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;

function parseEvents(payload: unknown): SwitchEvent[] {
  const directory = asRecord(asRecord(payload)?.directory);
  if (!Array.isArray(directory?.events)) return [];
  return directory.events.flatMap((item) => {
    const event = asRecord(item);
    if (typeof event?.id !== "string" || !event.id) return [];
    return [{
      id: event.id,
      name: typeof event.name === "string" && event.name.trim() ? event.name : event.id,
      date: typeof event.date === "string" ? event.date : "",
      stage: typeof event.stage === "string" ? event.stage : "",
    }];
  });
}

/** Stage → group the way operators talk about it: running, getting ready, over. */
export function stageGroupKey(stage: string): Group["key"] {
  const value = stage.toUpperCase();
  if (value === "LIVE") return "live";
  if (value === "DRAFT" || value === "READY") return "wait";
  if (value === "ENDED" || value === "ARCHIVED") return "end";
  return "other";
}

const GROUP_LABELS: Array<[Group["key"], string]> = [["live", "진행 중"], ["wait", "준비 중"], ["end", "종료"], ["other", "기타"]];

export function groupEvents(events: SwitchEvent[], eventId: string, query: string): Group[] {
  const needle = query.trim().toLowerCase();
  const visible = needle ? events.filter((event) => event.name.toLowerCase().includes(needle)) : events;
  return GROUP_LABELS.map(([key, label]) => ({
    key,
    label,
    events: visible.filter((event) => stageGroupKey(event.stage) === key)
      .sort((a, b) => Number(b.id === eventId) - Number(a.id === eventId)),
  })).filter((group) => group.events.length > 0);
}

type Props = {
  eventId: string;
  pageId: ConsolePageId;
  /** "rail": a popover beside the desktop rail. "bar": the event name in the top bar (2026-12-21), a popover under it. "drawer": opens inline inside the phone menu. */
  variant: "rail" | "drawer" | "bar";
  /** Approvals waiting per event, already limited by the shell to what this account may see. */
  pending?: Readonly<Record<string, number>>;
  /** The current-event card; it is the control itself. */
  children: ReactNode;
  /** The shell changes this when the phone drawer closes or the route changes; the list closes with it. A chosen event's link keeps
   *  the list open (with its pending cue) until the address changes, so a slow move or a draft warning the user declines leaves it in place. */
  resetKey?: string;
};

export default function EventSwitcher({ eventId, pageId, variant, pending, children, resetKey }: Props) {
  const [open, setOpen] = useState(false);
  const [load, setLoad] = useState<LoadState>({ kind: "idle" });
  const [query, setQuery] = useState("");
  const [anchor, setAnchor] = useState<CSSProperties | undefined>(undefined);
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const groupsRef = useRef<HTMLDivElement>(null);
  const latestRequest = useRef(0);
  const focusListOnReady = useRef(false);

  // Load on open, not in an effect keyed to load state: a state change must
  // never abort the request it was waiting for. Every opening reads the directory again (P2-5): a list already on
  // screen stays while it is read (a failed or late re-read never clears it) and only the latest request counts, so
  // answers arriving out of order cannot bring an older list back. A first read that fails retries on reopen.
  const loadEvents = async () => {
    const request = ++latestRequest.current;
    const refresh = load.kind === "ready";
    if (!refresh) setLoad({ kind: "loading" });
    try {
      const response = await consoleFetch("/api/console/directory", { cache: "no-store" });
      const events = response.ok ? parseEvents(await response.json().catch(() => null)) : null;
      if (request !== latestRequest.current) return;
      if (events) setLoad({ kind: "ready", events });
      else if (!refresh) setLoad({ kind: "failed" });
    } catch {
      if (request === latestRequest.current && !refresh) setLoad({ kind: "failed" });
    }
  };

  // The rail scrolls and clips, so the popover is positioned from the card instead of inside it.
  const anchorFromCard = (): CSSProperties | undefined => {
    if (!trigger.current) return undefined;
    const rect = trigger.current.getBoundingClientRect();
    if (variant === "bar") return { top: rect.bottom + 6, left: Math.max(8, rect.left), maxHeight: `calc(100vh - ${rect.bottom + 22}px)` };
    const rail = trigger.current.closest("aside")?.getBoundingClientRect();
    return { top: Math.max(8, rect.top), left: Math.max(rect.right, rail?.right ?? 0) + 8, maxHeight: `calc(100vh - ${Math.max(8, rect.top) + 16}px)` };
  };

  const toggle = (byKeyboard: boolean) => {
    const next = !open;
    if (next && variant !== "drawer") setAnchor(anchorFromCard());
    // A keyboard opening moves focus into the list once it is ready (P2-1); a pointer opening leaves it on the card.
    focusListOnReady.current = next && byKeyboard && variant !== "drawer";
    setOpen(next);
    // A click does not focus a button in Safari and Firefox; without this, focus stays in the hidden menu search (or
    // falls to <body>) and Escape would close the whole drawer instead of this list.
    if (next) trigger.current?.focus();
    if (next && load.kind !== "loading") void loadEvents();
  };

  // The phone drawer stays mounted while closed, so its list must close with it (and on navigation),
  // or the next opening would start with the page tiles folded away.
  // Focus on a link of the list is handed to the card first: the list unmounts under it.
  useEffect(() => {
    if (panelRef.current?.contains(document.activeElement)) trigger.current?.focus();
    setOpen(false);
  }, [resetKey]);

  // Opening shows the current event inside the list, scrolling only the list (never the page), and hands keyboard focus
  // to the search field, else the current event, else the first link, while it is still on the card. A first read that
  // failed hands it to 다시 시도 instead, so a keyboard user is not left on the card with an unread error.
  const settled = open && (load.kind === "ready" || load.kind === "failed") ? load.kind : null;
  useEffect(() => {
    if (!settled) return;
    const list = groupsRef.current;
    const current = list?.querySelector<HTMLElement>('[aria-current="true"]');
    if (list && current) {
      const box = list.getBoundingClientRect();
      const row = current.getBoundingClientRect();
      if (row.top < box.top) list.scrollTop -= box.top - row.top;
      else if (row.bottom > box.bottom) list.scrollTop += row.bottom - box.bottom;
    }
    if (!focusListOnReady.current) return;
    focusListOnReady.current = false;
    if (document.activeElement !== trigger.current) return;
    const panel = panelRef.current;
    (settled === "failed" ? panel?.querySelector<HTMLElement>("button") : panel?.querySelector<HTMLElement>("input[type=search]") ?? current ?? panel?.querySelector<HTMLElement>("a[href]"))?.focus();
  }, [settled]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (root.current && !root.current.contains(target) && !panelRef.current?.contains(target)) setOpen(false);
    };
    const onViewport = () => { if (variant !== "drawer") setOpen(false); };
    // The popover is anchored to the card, so a scroll outside the panel (the page, or the
    // rail itself) moves the card and the popover follows it; once the card has left the
    // screen there is nothing to anchor to and the popover closes. Following instead of
    // closing also survives a smooth scroll still running when the popover opens.
    let frame = 0;
    const follow = () => {
      frame = 0;
      const rect = trigger.current?.getBoundingClientRect();
      if (!rect || rect.bottom <= 0 || rect.top >= window.innerHeight) { setOpen(false); return; }
      setAnchor(anchorFromCard());
    };
    const onScroll = (event: Event) => {
      const target = event.target;
      if (variant === "drawer" || (target instanceof Node && panelRef.current?.contains(target))) return;
      if (!frame) frame = window.requestAnimationFrame(follow);
    };
    document.addEventListener("pointerdown", onPointer);
    window.addEventListener("resize", onViewport);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("resize", onViewport);
      window.removeEventListener("scroll", onScroll, true);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [open, variant]);

  // Escape and choosing an event close through here so keyboard focus returns to the
  // card instead of falling to <body> when the focused link unmounts. An outside click
  // does not: focus belongs to whatever the pointer landed on.
  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };

  const events = load.kind === "ready" ? load.events : [];
  const searchable = events.length > SEARCH_THRESHOLD;
  const groups = groupEvents(events, eventId, searchable ? query : "");

  const panel = (
        <nav ref={panelRef} id={`${id}-panel`} aria-label="행사 바꾸기" className={styles.panel} data-variant={variant === "drawer" ? "drawer" : "rail"} style={variant !== "drawer" ? anchor : undefined}>
          {load.kind === "loading" || load.kind === "idle" ? (
            <p className={styles.note} role="status">행사 목록을 불러오는 중입니다.</p>
          ) : load.kind === "failed" ? (
            <p className={styles.note} role="alert">
              행사 목록을 불러오지 못했습니다. <button type="button" className={styles.retry} onClick={() => void loadEvents()}>다시 시도</button>
            </p>
          ) : load.events.length === 0 ? (
            <p className={styles.note}>바꿀 수 있는 행사가 없습니다.</p>
          ) : (
            <>
              {searchable ? (
                <label className={styles.search}>
                  <span className="sr-only">행사 이름으로 찾기</span>
                  <input type="search" placeholder="행사 이름으로 찾기" value={query} onChange={(event) => setQuery(event.target.value)} />
                </label>
              ) : null}
              <div ref={groupsRef} className={styles.groups}>
                {groups.length === 0 ? <p className={styles.note} role="status">찾는 행사가 없습니다.</p> : null}
                {groups.map((group) => (
                  <section key={group.key} aria-label={group.label} className={styles.group}>
                    <p className={styles.groupLabel}>{group.label}</p>
                    <ul className={styles.list}>
                      {group.events.map((event) => {
                        const current = event.id === eventId;
                        // Compose never carries its draft across events: switching from it lands on the list.
                        const href = consolePageHref(eventSwitchPageFor(pageId), event.id) ?? consolePageHref("overview", event.id) ?? "/console";
                        const waiting = group.key === "end" ? 0 : pending?.[event.id] ?? 0;
                        return (
                          <li key={event.id}>
                            <Link className={styles.item} href={href} aria-current={current ? "true" : undefined} onClick={current ? close : undefined}>
                              <span className={styles.itemText}>
                                <span className={styles.itemName}>{event.name}</span>
                                <span className={styles.itemMeta}>{event.date ? event.date.replace(/-/g, ".") : "일정 미정"}</span>
                              </span>
                              {waiting > 0 ? <span className={styles.waiting}>승인 대기 {waiting}</span> : null}
                              <span className={styles.pill}>{eventStageLabel(event.stage)}</span>
                              {current ? <span className="sr-only">현재 행사</span> : null}
                              {current ? null : <NavLinkPending edge />}
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                ))}
              </div>
            </>
          )}
          <Link className={styles.all} href="/console">전체 행사 목록<NavLinkPending edge /></Link>
        </nav>
  );

  return (
    <div ref={root} className={styles.root} data-variant={variant} data-open={open ? "true" : "false"}
      onKeyDown={(event) => {
        // Escape while a Korean (or other) IME is composing in the search field ends the composition, not the popover.
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Escape" && open) { event.preventDefault(); event.stopPropagation(); close(); return; }
        // Not a trap (P2-1): the popover is portalled out of the rail's tab order, so leaving it past either end hands
        // focus back to the card, where Tab goes on through the rail.
        if (event.key !== "Tab" || !open || variant === "drawer" || !panelRef.current?.contains(document.activeElement)) return;
        const stops = [...panelRef.current.querySelectorAll<HTMLElement>("input, button, a[href]")];
        if (event.shiftKey ? document.activeElement === stops[0] : document.activeElement === stops[stops.length - 1]) { event.preventDefault(); close(); }
      }}>
      <button ref={trigger} type="button" className={styles.trigger} aria-expanded={open} aria-controls={`${id}-panel`} onClick={(event) => toggle(event.detail === 0)}>
        <span className={styles.triggerBody}>{children}</span>
        <span className="sr-only">행사 바꾸기</span>
        <span aria-hidden="true" className={styles.chevron} />
      </button>
      {open ? (variant !== "drawer" && typeof document !== "undefined" ? createPortal(panel, document.body) : panel) : null}
    </div>
  );
}

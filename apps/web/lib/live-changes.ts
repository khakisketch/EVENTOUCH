"use client";

import { useEffect, useRef } from "react";
import { invalidateConsoleReads } from "./console-api";
import { operatorFetch } from "./operator-context";

// 다른 노트북·휴대폰에서 바뀐 내용을 새로고침 없이 따라간다(owner 2026-12-28).
//
// 보이는 화면은 행사마다 하나의 확인만 돌린다: 1초마다 「이 행사가 몇 번째 판인가」만 묻고(내용은 오지 않는다),
// 판이 바뀌면 이 행사를 보여 주는 화면들에 알린다. 화면은 자기가 하던 조용한 다시 읽기를 그때 한다.
// 숨은 탭은 묻지 않고, 다시 보이면 바로 확인한다. 연결이 끊기면 천천히 다시 묻는다.
// 무거운 쪽은 확인이 아니라 바뀔 때마다 하는 전체 다시 읽기다. 확인의 답이 평소보다 늦어지면(서버가 밀리면)
// 모든 화면이 다시 읽는 간격을 스스로 늘려 스캔이 먼저 지나가게 한다.

const CHECK_MS = 1000;
const RETRY_MS = 3000;
const DENIED_MS = 15000;
const TIMEOUT_MS = 8000;
const HOLD_RETRY_MS = 400;
const FAILED_TRIES = 5;
const SLOW_FACTOR = 20;
const SLOW_GAP_MAX_MS = 10000;
const SAMPLE_MAX_MS = 2000; // a laptop that slept during a check is not a slow server

type Watch = { listeners: Set<() => void>; stop: () => void };
const watches = new Map<string, Watch>();

// How long checks take now, against the fastest one seen: the venue network's own delay is not counted as a slow server.
let checkMs = 0;
let fastestMs = Infinity;
function noteCheck(tookMs: number): void {
  const sample = Math.min(SAMPLE_MAX_MS, Math.max(0, tookMs));
  fastestMs = Math.min(fastestMs, sample);
  checkMs = checkMs ? checkMs * 0.7 + sample * 0.3 : sample;
}
function slowServerGap(): number {
  return fastestMs === Infinity ? 0 : Math.min(SLOW_GAP_MAX_MS, (checkMs - fastestMs) * SLOW_FACTOR);
}

function startWatch(eventId: string, listeners: Set<() => void>): () => void {
  let version = "";
  let timer: number | undefined;
  let asking = false;
  let stopped = false;
  async function ask() {
    window.clearTimeout(timer);
    if (stopped || asking || document.visibilityState === "hidden") return;
    asking = true;
    let next = CHECK_MS;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), TIMEOUT_MS);
    const askedAt = Date.now();
    try {
      const response = await operatorFetch(`/api/events/${encodeURIComponent(eventId)}/version`, { cache: "no-store", signal: controller.signal });
      const body = (await response.json().catch(() => null)) as { version?: unknown } | null;
      if (response.ok && typeof body?.version === "string") {
        noteCheck(Date.now() - askedAt);
        const changed = version !== "" && version !== body.version;
        version = body.version;
        if (changed && !stopped) {
          // A read started before this change must not answer the re-reads below.
          invalidateConsoleReads();
          for (const listener of [...listeners]) listener();
        }
      } else next = response.status >= 500 ? RETRY_MS : DENIED_MS;
    } catch {
      next = RETRY_MS;
    } finally {
      window.clearTimeout(timeout);
      asking = false;
      if (!stopped) timer = window.setTimeout(() => void ask(), next);
    }
  }
  const wake = () => { if (document.visibilityState === "visible") void ask(); };
  document.addEventListener("visibilitychange", wake);
  void ask();
  return () => {
    stopped = true;
    window.clearTimeout(timer);
    document.removeEventListener("visibilitychange", wake);
  };
}

/** Told each time this event changes on the server, from whichever device the change came. */
export function subscribeLiveChanges(eventId: string, listener: () => void): () => void {
  if (typeof window === "undefined" || !eventId) return () => {};
  let watch = watches.get(eventId);
  if (!watch) {
    const listeners = new Set<() => void>();
    watch = { listeners, stop: () => {} };
    watches.set(eventId, watch);
    listeners.add(listener);
    watch.stop = startWatch(eventId, listeners);
  } else watch.listeners.add(listener);
  const mine = watch;
  return () => {
    mine.listeners.delete(listener);
    if (mine.listeners.size || watches.get(eventId) !== mine) return;
    watches.delete(eventId);
    mine.stop();
  };
}

// Unsaved input on the console (console-draft-guard registers here). It is never moved by a reload.
const holds = new Set<() => boolean>();
export function holdLiveReloads(hold: () => boolean): () => void {
  holds.add(hold);
  return () => { holds.delete(hold); };
}

/** True while the operator has unsaved input on this screen. */
export function unsavedInputOpen(): boolean {
  return [...holds].some((hold) => hold());
}

function popupOpen(): boolean {
  return document.querySelector('dialog[open], [aria-modal="true"]') !== null;
}

export type LiveReloadOptions = {
  /** True while this screen's own question or request must not be moved: the reload waits, it is never dropped. */
  held?: boolean | (() => boolean);
  /** Reload even while a popup is open or input is unsaved (screens that only show live values, and popups that do). */
  always?: boolean;
  /** Shortest time between two reloads, so a busy entrance does not make every screen read without pause. Grows by itself while the server is slow. */
  gapMs?: number;
};

/** Runs this screen's own quiet reload right after the event changed anywhere. A reload that answers false is tried again. */
export function useLiveReload(eventId: string | null | undefined, reload: () => unknown, options: LiveReloadOptions = {}): void {
  const latest = useRef({ reload, options });
  latest.current = { reload, options };
  useEffect(() => {
    if (!eventId) return;
    let due = false;
    let running = false;
    let stopped = false;
    let lastAt = 0;
    let failed = 0;
    let timer: number | undefined;
    const later = (ms: number) => { window.clearTimeout(timer); timer = window.setTimeout(attempt, ms); };
    function attempt() {
      if (stopped || running || !due) return;
      const { reload: run, options: now } = latest.current;
      const held = typeof now.held === "function" ? now.held() : now.held;
      if (held || document.visibilityState === "hidden" || (!now.always && (popupOpen() || unsavedInputOpen()))) { later(HOLD_RETRY_MS); return; }
      const wait = Math.max(now.gapMs ?? 2000, slowServerGap()) - (Date.now() - lastAt);
      if (wait > 0) { later(wait); return; }
      due = false;
      running = true;
      lastAt = Date.now();
      void Promise.resolve().then(run).catch(() => false).then((result) => {
        running = false;
        failed = result === false ? failed + 1 : 0;
        if (failed > 0 && failed < FAILED_TRIES) due = true;
        if (due) attempt();
      });
    }
    const unsubscribe = subscribeLiveChanges(eventId, () => { due = true; failed = 0; attempt(); });
    return () => { stopped = true; window.clearTimeout(timer); unsubscribe(); };
  }, [eventId]);
}

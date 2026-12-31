"use client";

// Keyboard control for the live quiz on the public venue board.
//
// The board page is public and unauthenticated; its keys only ever move the
// LOCAL view (back to look at an earlier scene, forward again). A key press
// that must advance the SERVER stage is sent only when the same browser holds
// a logged-in operator session, through the same console fetch (same-origin,
// operator context, receipt id) the console itself uses. Without a session the
// keys stay local and a short hint says where to advance from.

import { useCallback, useEffect, useRef, useState } from "react";

export type QuizPhase = "INTRO" | "QUESTION" | "CLOSED" | "REVEAL";
export type QuizLiveView = { phase: string; index: number; total: number; moduleIds: string[]; moduleId: string | null; revision: number; setTitle?: string; setId?: string };

// Two scenes per question (the question, then its answer). A run begun before the one-press flow may still sit
// in CLOSED: that is the question scene with intake closed, so it shares the question's position.
const ORDER: QuizPhase[] = ["QUESTION", "REVEAL"];

/** One number per scene: INTRO 0, then question/answer for each item. */
export function quizPosition(phase: string, index: number): number {
  if (phase === "CLOSED") return 1 + index * 2;
  const at = ORDER.indexOf(phase as QuizPhase);
  return at < 0 ? 0 : 1 + index * 2 + at;
}

export function quizSceneAt(position: number): { phase: QuizPhase; index: number } {
  if (position <= 0) return { phase: "INTRO", index: 0 };
  const step = position - 1;
  return { phase: ORDER[step % 2], index: Math.floor(step / 2) };
}

function ignoredTarget(target: EventTarget | null): boolean {
  const element = target instanceof HTMLElement ? target : null;
  if (!element) return false;
  return element.isContentEditable || ["INPUT", "TEXTAREA", "SELECT", "BUTTON", "A"].includes(element.tagName);
}

// Receipts are keyed by command id alone, across events. The id therefore carries a random per-tab nonce and the
// stage revision, never anything readable from the public page (event id, slug): a retry of the same step from this
// tab reuses the id, and nobody can pre-claim it from outside.
function newTabNonce(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID().replace(/-/g, "");
  } catch { /* fall through */ }
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
}

export function quizCommandId(tabNonce: string, revision: number): string {
  return `quiz-live-${tabNonce}-${revision}`.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 128);
}

function liveFromBody(body: unknown): QuizLiveView | null {
  const live = body && typeof body === "object" ? (body as { quizLive?: Record<string, unknown> }).quizLive : null;
  // An ended quiz is not a scene: only an active one may stand in for the public read.
  if (!live || live.active !== true || typeof live.phase !== "string" || !Array.isArray(live.moduleIds) || !Number.isSafeInteger(live.revision)) return null;
  const moduleIds = live.moduleIds.filter((id): id is string => typeof id === "string");
  const index = Number.isSafeInteger(live.index) ? Number(live.index) : 0;
  return {
    phase: live.phase, index, total: moduleIds.length, moduleIds,
    moduleId: ["QUESTION", "CLOSED", "REVEAL"].includes(live.phase) ? moduleIds[index] ?? null : null,
    revision: Number(live.revision),
  };
}

export function useQuizBoardKeys(publicLive: QuizLiveView | null, eventId: string, enabled: boolean): {
  live: QuizLiveView | null;
  view: { phase: QuizPhase; index: number } | null;
  hint: string | null;
} {
  const [viewPos, setViewPos] = useState<number | null>(null);
  // `ended` remembers the revision at which a command answered "no longer active", until the public read catches up.
  const [override, setOverride] = useState<{ live: QuizLiveView | null; revision: number } | null>(null);
  const tabNonce = useRef("");
  if (!tabNonce.current) tabNonce.current = newTabNonce();
  const [hint, setHint] = useState<string | null>(null);
  const sending = useRef(false);
  // A command answer newer than the last poll wins until the poll catches up.
  // Only a newer answer than the public read stands in for it; with no public live quiz nothing can be revived.
  const live = !publicLive ? null : override && override.revision > publicLive.revision ? override.live : publicLive;
  const serverPos = live ? quizPosition(live.phase, live.index) : 0;
  const liveRef = useRef(live);
  liveRef.current = live;
  const viewPosRef = useRef(viewPos);
  viewPosRef.current = viewPos;

  useEffect(() => {
    if (viewPos !== null && viewPos >= serverPos) setViewPos(null);
  }, [viewPos, serverPos]);
  // Drop the stand-in as soon as the public read has caught up, or the quiz is gone / restarted (revision went down).
  useEffect(() => {
    if (override && (!publicLive || publicLive.revision >= override.revision)) setOverride(null);
  }, [override, publicLive]);
  useEffect(() => {
    if (!enabled) { setViewPos(null); setHint(null); }
  }, [enabled]);

  const advance = useCallback(async () => {
    const current = liveRef.current;
    if (!current || sending.current) return;
    sending.current = true;
    try {
      const { consoleFetch } = await import("../../../lib/console-api");
      const me = await consoleFetch("/api/auth/me", { cache: "no-store" }).catch(() => null);
      if (!me || !me.ok) { setHint("운영자 로그인 창에서만 진행할 수 있습니다"); return; }
      const response = await consoleFetch(`/api/events/${encodeURIComponent(eventId)}/commands`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ commandId: quizCommandId(tabNonce.current, current.revision), command: "quiz.live.next", payload: { expectedRevision: current.revision } }),
      }).catch(() => null);
      if (!response) { setHint("연결하지 못했습니다. 다시 눌러 주세요"); return; }
      const body = await response.json().catch(() => null) as unknown;
      if (response.ok) {
        const next = liveFromBody(body);
        const revision = body && typeof body === "object" ? Number((body as { quizLive?: { revision?: unknown } }).quizLive?.revision) : NaN;
        if (Number.isSafeInteger(revision)) setOverride({ live: next, revision });
        setHint(null);
      } else if (response.status === 401 || response.status === 403) {
        setHint("이 계정은 퀴즈를 진행할 권한이 없습니다");
      } else if (response.status === 409) {
        setOverride(null);
        setHint("다른 창에서 먼저 진행했습니다. 화면을 갱신합니다");
      } else setHint("진행하지 못했습니다. 다시 눌러 주세요");
    } finally { sending.current = false; }
  }, [eventId]);

  useEffect(() => {
    if (!enabled) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.repeat || ignoredTarget(event.target)) return;
      const forward = event.key === " " || event.key === "Spacebar" || event.key === "ArrowRight";
      const back = event.key === "ArrowLeft";
      if (!forward && !back) return;
      event.preventDefault();
      const here = viewPosRef.current;
      if (back) {
        const base = here ?? (liveRef.current ? quizPosition(liveRef.current.phase, liveRef.current.index) : 0);
        if (base > 0) { setViewPos(base - 1); setHint(null); }
        return;
      }
      if (here !== null) { setViewPos(here + 1); setHint(null); return; }
      void advance();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled, advance]);

  return { live, view: viewPos !== null && enabled ? quizSceneAt(viewPos) : null, hint };
}

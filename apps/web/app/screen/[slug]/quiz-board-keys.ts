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
export type QuizLiveView = { phase: string; index: number; total: number; moduleIds: string[]; moduleId: string | null; revision: number };

const ORDER: QuizPhase[] = ["QUESTION", "CLOSED", "REVEAL"];

/** One number per scene: INTRO 0, then question/closed/reveal for each item. */
export function quizPosition(phase: string, index: number): number {
  const at = ORDER.indexOf(phase as QuizPhase);
  return at < 0 ? 0 : 1 + index * 3 + at;
}

export function quizSceneAt(position: number): { phase: QuizPhase; index: number } {
  if (position <= 0) return { phase: "INTRO", index: 0 };
  const step = position - 1;
  return { phase: ORDER[step % 3], index: Math.floor(step / 3) };
}

function ignoredTarget(target: EventTarget | null): boolean {
  const element = target instanceof HTMLElement ? target : null;
  if (!element) return false;
  return element.isContentEditable || ["INPUT", "TEXTAREA", "SELECT", "BUTTON", "A"].includes(element.tagName);
}

function fixedCommandId(eventId: string, revision: number): string {
  // One id per stage: two windows pressing for the same stage replay one receipt.
  return `quiz-live-${eventId}-${revision}`.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 128);
}

function liveFromBody(body: unknown): QuizLiveView | null {
  const live = body && typeof body === "object" ? (body as { quizLive?: Record<string, unknown> }).quizLive : null;
  if (!live || typeof live.phase !== "string" || !Array.isArray(live.moduleIds) || !Number.isSafeInteger(live.revision)) return null;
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
  const [override, setOverride] = useState<QuizLiveView | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const sending = useRef(false);
  // A command answer newer than the last poll wins until the poll catches up.
  const live = override && (!publicLive || override.revision > publicLive.revision) ? override : publicLive;
  const serverPos = live ? quizPosition(live.phase, live.index) : 0;
  const liveRef = useRef(live);
  liveRef.current = live;
  const viewPosRef = useRef(viewPos);
  viewPosRef.current = viewPos;

  useEffect(() => {
    if (viewPos !== null && viewPos >= serverPos) setViewPos(null);
  }, [viewPos, serverPos]);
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
        body: JSON.stringify({ commandId: fixedCommandId(eventId, current.revision), command: "quiz.live.next", payload: { expectedRevision: current.revision } }),
      }).catch(() => null);
      if (!response) { setHint("연결하지 못했습니다. 다시 눌러 주세요"); return; }
      const body = await response.json().catch(() => null) as unknown;
      if (response.ok) {
        const next = liveFromBody(body);
        if (next) setOverride(next);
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

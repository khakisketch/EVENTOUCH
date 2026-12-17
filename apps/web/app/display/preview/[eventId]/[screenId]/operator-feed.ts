"use client";

import { useEffect, useReducer } from "react";
import { initialFeed, parseEnvelope, reduceFeed, type FeedState } from "../../../[token]/screen-feed";

// 운영자 현황 미리보기의 읽기. 독립 스크린이 받는 봉투를 GET /api/events/:id/screens/:screenId/view에서 그대로 받아
// 스크린과 같은 reducer(reduceFeed)에 넣는다. 토큰도 SSE도 없고 폴링만 한다: 보통 2초, 추첨·퀴즈 진행 중에는 1초.
// 탭이 숨겨진 동안은 읽지 않는다. 해제·삭제(404)와 종료(410)는 스크린과 같은 종료 화면이 된다. 읽기 전용이다.

export const PREVIEW_POLL_MS = 2000;
export const PREVIEW_ACTIVE_POLL_MS = 1000;
export const PREVIEW_RETRY_MS = 5000;
const READ_TIMEOUT_MS = 8000;

function isActive(state: FeedState): boolean {
  const board = state.envelope?.board;
  if (!board) return false;
  const display = board.workspace.display as { type?: unknown } | undefined;
  const modules = Array.isArray(board.workspace.modules) ? (board.workspace.modules as Array<{ type?: unknown }>) : [];
  const quiz = (board.workspace.quizLive as { active?: unknown } | undefined)?.active === true;
  return display?.type === "draw" || modules.some((item) => item?.type === "draw") || quiz;
}

/** 폴링 간격. 회전·퀴즈가 진행 중이면 1초, 아니면 2초. */
export function previewPollMs(state: FeedState): number {
  return isActive(state) ? PREVIEW_ACTIVE_POLL_MS : PREVIEW_POLL_MS;
}

export function useOperatorScreenFeed(eventId: string, screenId: string): FeedState {
  const [state, dispatch] = useReducer(reduceFeed, undefined, initialFeed);
  // 다음 간격을 정하려고 마지막 상태를 ref 대신 클로저 밖 변수로 둔다.
  useEffect(() => {
    let stopped = false;
    let timer: number | null = null;
    let latest = initialFeed();
    const lifecycle = new AbortController();
    const url = `/api/events/${encodeURIComponent(eventId)}/screens/${encodeURIComponent(screenId)}/view`;
    const apply = (action: Parameters<typeof reduceFeed>[1]) => {
      latest = reduceFeed(latest, action);
      dispatch(action);
    };
    const run = async () => {
      let failed = false;
      if (document.visibilityState === "visible") {
        const controller = new AbortController();
        const abort = () => controller.abort();
        lifecycle.signal.addEventListener("abort", abort);
        const timeout = window.setTimeout(abort, READ_TIMEOUT_MS);
        try {
          const response = await fetch(url, { cache: "no-store", credentials: "same-origin", referrerPolicy: "no-referrer", signal: controller.signal });
          if (stopped) return;
          const now = Date.now();
          if (response.status === 404 || response.status === 410) apply({ type: "http-status", status: response.status, now });
          else if (!response.ok) { failed = true; apply({ type: "read-failed", now }); }
          else {
            const envelope = parseEnvelope(await response.json().catch(() => null));
            if (envelope) apply({ type: "received", envelope, via: "get", now: Date.now() });
            else { failed = true; apply({ type: "read-failed", now: Date.now() }); }
          }
        } catch {
          if (stopped) return;
          failed = true;
          apply({ type: "read-failed", now: Date.now() });
        } finally {
          window.clearTimeout(timeout);
          lifecycle.signal.removeEventListener("abort", abort);
        }
      }
      if (stopped || latest.phase === "revoked" || latest.phase === "ended") return;
      timer = window.setTimeout(() => void run(), failed ? PREVIEW_RETRY_MS : previewPollMs(latest));
    };
    void run();
    // 체크인 항목의 표시 시간과 「연결 확인 중」 표시를 위해 1초마다 시계를 넘긴다.
    const tick = window.setInterval(() => apply({ type: "tick", now: Date.now() }), 1000);
    return () => {
      stopped = true;
      lifecycle.abort();
      if (timer !== null) window.clearTimeout(timer);
      window.clearInterval(tick);
    };
  }, [eventId, screenId]);
  return state;
}

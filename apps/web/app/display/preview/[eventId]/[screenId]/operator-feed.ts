"use client";

import { useEffect, useReducer } from "react";
import { activePollMs, initialFeed, parseEnvelope, reduceFeed, type FeedState } from "../../../[token]/screen-feed";

// 운영자 현황 미리보기의 읽기. 독립 스크린이 받는 봉투를 GET /api/events/:id/screens/:screenId/view에서 그대로 받아
// 스크린과 같은 reducer(reduceFeed)에 넣는다. 토큰도 SSE도 없고 폴링만 한다: 보통 2초, 추첨·룰렛·퀴즈가 나오는 동안에는 1초.
// 받은 판(v)을 함께 보내 행사가 그대로면 짧은 답만 받는다(「라이브 화면」은 TV마다 이것을 하나씩 온종일 켜 둔다).
// 탭이 숨겨진 동안은 읽지 않는다. 해제·삭제(404)와 종료(410)는 스크린과 같은 종료 화면이 된다. 읽기 전용이다.

export const PREVIEW_POLL_MS = 2000;
export const PREVIEW_RETRY_MS = 5000;
const READ_TIMEOUT_MS = 8000;

/** 폴링 간격. 추첨·룰렛·퀴즈가 나오면 스크린과 같은 1초, 아니면 2초. */
export function previewPollMs(state: FeedState): number {
  return Math.min(PREVIEW_POLL_MS, activePollMs(state.envelope));
}

/** 서버에 「이것 뒤로 바뀌었나」만 물을 판. 시각만으로 그림이 바뀌는 때가 지났으면 비워 모두 다시 읽는다. */
export function knownVersion(state: FeedState, now: number): string {
  const { envelope, offsetMs } = state;
  return envelope && (envelope.nextEdgeAt === null || now + offsetMs < envelope.nextEdgeAt) ? envelope.v : "";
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
          const known = knownVersion(latest, Date.now());
          const response = await fetch(known ? `${url}?ifVersion=${encodeURIComponent(known)}` : url, { cache: "no-store", credentials: "same-origin", referrerPolicy: "no-referrer", signal: controller.signal });
          if (stopped) return;
          const now = Date.now();
          if (response.status === 404 || response.status === 410) apply({ type: "http-status", status: response.status, now });
          else if (!response.ok) { failed = true; apply({ type: "read-failed", now }); }
          else {
            const body = (await response.json().catch(() => null)) as { unchanged?: unknown } | null;
            const envelope = parseEnvelope(body);
            if (envelope) apply({ type: "received", envelope, via: "get", now: Date.now() });
            else if (body?.unchanged === true) apply({ type: "alive-ok", now: Date.now() });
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

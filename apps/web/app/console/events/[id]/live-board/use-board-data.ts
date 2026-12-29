"use client";

// 행사 홈·이벤트 진행·공지사항·행사 설정이 함께 쓰는 읽기: 로그인한 계정과 행사 bootstrap을 읽어 콘솔 모델과 현황 모델로 바꾼다.
// 화면이 보일 때 몇 초마다 다시 읽고(다른 운영자·참가자 응답 반영), 콘솔 공통 새로 고침 신호에도 다시 읽는다.
// 시간이 되어 다시 읽을 때는 마지막으로 읽은 버전을 함께 보낸다: 그대로면 서버가 행사 전체 대신 「그대로」라고만 답한다.
// 읽기에 실패해도 마지막으로 읽은 화면은 지우지 않는다.

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { loginHrefForLocation } from "../../../../auth-redirect";
import { consoleFetch, subscribeConsoleFreshness } from "../../../../../lib/console-api";
import { useLiveReload } from "../../../../../lib/live-changes";
import type { ConsoleStateReason } from "../../../console-ui/ConsoleStatePanel";
import { parseLiveModel, type LiveModel } from "../live/live-model";
import { parseBoardSource, type BoardSource } from "./live-board-model";

export type BoardData =
  | { kind: "loading" }
  | { kind: "failed"; message: string; reason?: ConsoleStateReason }
  | { kind: "ready"; model: LiveModel; source: BoardSource; /** 설정 팝업이 폼을 채우는 서버 값 그대로. */ workspace: Record<string, unknown>; /** 행사 행 그대로(이름·날짜·주소·단계). */ event: Record<string, unknown>; /** 읽은 것 전부(문자 예약처럼 행사 밖에 있는 것). */ boot: Record<string, unknown> };

const READ_TIMEOUT_MS = 8000;
/** 권한이나 고객사 이름처럼 행사 버전에 없는 변화도 있으므로, 바뀐 것이 없어도 이만큼에 한 번은 모두 읽는다. */
const FULL_READ_MS = 5 * 60_000;

/** 행사는 그대로여도 시간은 간다: 예약한 문자의 때가 지났는지 견주는 서버 시계만 새로 넣는다. */
function laterClock(state: BoardData, observedAt: unknown): BoardData {
  if (state.kind !== "ready" || typeof observedAt !== "string" || !observedAt) return state;
  const schedule = state.boot.messageSchedule;
  return schedule && typeof schedule === "object" ? { ...state, boot: { ...state.boot, messageSchedule: { ...schedule, observedAt } } } : state;
}

/** review: 문자 예약과 받는 사람이 바뀌었는지까지 함께 읽는다(행사 홈). */
export function useBoardData(eventId: string, failedMessage: string, pollMs: number, review = false) {
  const router = useRouter();
  const [state, setState] = useState<BoardData>({ kind: "loading" });
  const [tick, setTick] = useState(0);
  const [stale, setStale] = useState(false);
  /** 끝난 읽기의 수. 읽기가 끝날 때마다(실패해도) 다음 읽을 때를 새로 잡는다. */
  const [turn, setTurn] = useState(0);
  /** 모두 읽을 것인지. 누가 다시 읽으라고 했으면 모두 읽고, 시간이 되어 읽을 때만 바뀐 것이 있는지 먼저 묻는다. */
  const full = useRef(true);
  const seen = useRef<{ of: string; who: string; version: string; at: number } | null>(null);
  const reload = useCallback(() => { full.current = true; setTick((value) => value + 1); }, []);
  useEffect(() => subscribeConsoleFreshness(reload), [reload]);
  useLiveReload(eventId, reload, { always: true });

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), READ_TIMEOUT_MS);
    const of = `${eventId} ${review}`;
    const last = seen.current;
    const known = !full.current && last?.of === of && Date.now() - last.at < FULL_READ_MS ? last.version : "";
    const query = [known && `ifVersion=${encodeURIComponent(known)}`, review && "messageRecipientReview=1"].filter(Boolean).join("&");
    async function load() {
      try {
        const [meRes, bootRes] = await Promise.all([
          consoleFetch("/api/auth/me", { cache: "no-store" }),
          consoleFetch(`/api/events/${encodeURIComponent(eventId)}/bootstrap${query && `?${query}`}`, { cache: "no-store", signal: controller.signal }),
        ]);
        if (cancelled) return;
        if (meRes.status === 401 || bootRes.status === 401) { router.push(loginHrefForLocation(window.location.pathname, window.location.search)); return; }
        if (bootRes.status === 403 || bootRes.status === 404) {
          setState({ kind: "failed", message: bootRes.status === 404 ? "행사를 찾을 수 없습니다." : "행사에 대한 접근 권한을 확인하세요.", reason: bootRes.status === 404 ? "notFound" : "forbidden" });
          return;
        }
        const me = (await meRes.json().catch(() => null)) as { user?: { id?: unknown; role?: unknown } | null } | null;
        const data = (await bootRes.json().catch(() => null)) as { state?: Record<string, unknown> | null } | null;
        if (cancelled) return;
        const user = me?.user && typeof me.user === "object" ? me.user : null;
        if (!bootRes.ok || !data?.state || !user) throw new Error("read failed");
        const who = `${user.id} ${user.role}`;
        if (data.state.unchanged === true) {
          // 그사이 다른 계정으로 들어왔으면 그 계정으로 모두 다시 읽는다.
          if (!known || last?.who !== who) { reload(); return; }
          const observedAt = data.state.messageReadObservedAt;
          setState((current) => laterClock(current, observedAt));
          setStale(false);
          return;
        }
        const model = parseLiveModel(data.state, eventId, { role: typeof user.role === "string" ? user.role : "", userId: typeof user.id === "string" ? user.id : "" });
        const workspace = (data.state.workspaces as Record<string, unknown> | undefined)?.[eventId];
        const source = parseBoardSource(data.state, eventId);
        if (!model || !source) { setState({ kind: "failed", message: "행사를 찾을 수 없습니다.", reason: "notFound" }); return; }
        const event = (Array.isArray(data.state.events) ? (data.state.events as Array<Record<string, unknown> | null>) : []).find((item) => item?.id === eventId) ?? {};
        const version = data.state.refreshVersion;
        seen.current = typeof version === "string" && version ? { of, who, version, at: Date.now() } : null;
        full.current = false;
        setState({ kind: "ready", model, source, workspace: workspace as Record<string, unknown>, event, boot: data.state });
        setStale(false);
      } catch {
        if (cancelled) return;
        setState((current) => (current.kind === "ready" ? current : { kind: "failed", message: failedMessage }));
        setStale(true);
      } finally { window.clearTimeout(timeout); if (!cancelled) setTurn((value) => value + 1); }
    }
    void load();
    return () => { cancelled = true; controller.abort(); window.clearTimeout(timeout); };
  }, [eventId, router, tick, failedMessage, review, reload]);

  const ready = state.kind === "ready";
  useEffect(() => {
    if (!ready || pollMs <= 0) return;
    // 안 보이는 화면은 읽지 않고 다음 때를 기다린다.
    const timer = window.setTimeout(() => (document.visibilityState === "visible" ? setTick : setTurn)((value) => value + 1), pollMs);
    return () => window.clearTimeout(timer);
  }, [ready, turn, pollMs]);

  return { state, reload, /** 마지막 읽기에 실패해 보이는 내용이 옛것일 수 있다. */ stale };
}

"use client";

// 라이브 이벤트 현황과 전광판 장면 화면이 함께 쓰는 읽기: 로그인한 계정과 행사 bootstrap을 읽어 콘솔 모델과 현황 모델로 바꾼다.
// 화면이 보일 때 몇 초마다 다시 읽고(다른 운영자·참가자 응답 반영), 콘솔 공통 새로 고침 신호에도 다시 읽는다.
// 읽기에 실패해도 마지막으로 읽은 화면은 지우지 않는다.

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { loginHrefForLocation } from "../../../../auth-redirect";
import { consoleFetch, subscribeConsoleFreshness } from "../../../../../lib/console-api";
import { useLiveReload } from "../../../../../lib/live-changes";
import type { ConsoleStateReason } from "../../../console-ui/ConsoleStatePanel";
import { drawEventsSnapshot } from "../../../../../lib/participation-events";
import { parseLiveModel, type LiveModel } from "../live/live-model";
import { parseBoardSource, stageItemsOf, type BoardSource } from "./live-board-model";

export type BoardData =
  | { kind: "loading" }
  | { kind: "failed"; message: string; reason?: ConsoleStateReason }
  | { kind: "ready"; model: LiveModel; source: BoardSource; /** 설정 팝업이 폼을 채우는 서버 값 그대로. */ workspace: Record<string, unknown> };

const READ_TIMEOUT_MS = 8000;

export function useBoardData(eventId: string, failedMessage: string, pollMs: number) {
  const router = useRouter();
  const [state, setState] = useState<BoardData>({ kind: "loading" });
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((value) => value + 1), []);
  useEffect(() => subscribeConsoleFreshness(reload), [reload]);
  useLiveReload(eventId, reload, { always: true });

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), READ_TIMEOUT_MS);
    async function load() {
      try {
        const [meRes, bootRes] = await Promise.all([
          consoleFetch("/api/auth/me", { cache: "no-store" }),
          consoleFetch(`/api/events/${encodeURIComponent(eventId)}/bootstrap`, { cache: "no-store", signal: controller.signal }),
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
        const model = parseLiveModel(data.state, eventId, { role: typeof user.role === "string" ? user.role : "", userId: typeof user.id === "string" ? user.id : "" });
        const workspace = (data.state.workspaces as Record<string, unknown> | undefined)?.[eventId];
        const stageItems = workspace && typeof workspace === "object" ? stageItemsOf(drawEventsSnapshot(workspace as Record<string, unknown>, model?.features).events) : [];
        const source = model ? parseBoardSource(data.state, eventId, { features: model.features, drawPrograms: model.drawPrograms, stageItems }) : null;
        if (!model || !source) { setState({ kind: "failed", message: "행사를 찾을 수 없습니다.", reason: "notFound" }); return; }
        setState({ kind: "ready", model, source, workspace: workspace as Record<string, unknown> });
      } catch {
        if (cancelled) return;
        setState((current) => (current.kind === "ready" ? current : { kind: "failed", message: failedMessage }));
      } finally { window.clearTimeout(timeout); }
    }
    void load();
    return () => { cancelled = true; controller.abort(); window.clearTimeout(timeout); };
  }, [eventId, router, tick, failedMessage]);

  useEffect(() => {
    if (state.kind !== "ready" || pollMs <= 0) return;
    const timer = window.setTimeout(() => { if (document.visibilityState === "visible") reload(); }, pollMs);
    return () => window.clearTimeout(timer);
  }, [state, reload, pollMs]);

  return { state, reload };
}

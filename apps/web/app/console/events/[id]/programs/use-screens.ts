"use client";

// 독립 스크린 패널의 읽기와 쓰기 연결. 읽기는 GET /api/events/:id/screens(설정 + 마지막 통신)를 탭이 열린 동안
// 10초마다, 그리고 콘솔 신선도 신호마다 다시 읽는다. 쓰기는 EventScreenControl.send와 같은 영수증 흐름이다:
// 한 번 만든 commandId, 응답 확인(confirmsOperationsCommand), 영수증 정리, 결과가 불확실하면 컨트롤을 잠근다.

import { useCallback, useEffect, useRef, useState } from "react";
import { consoleFetch, subscribeConsoleFreshness } from "../../../../../lib/console-api";
import { useLiveReload } from "../../../../../lib/live-changes";
import { randomCommandId } from "../../../../../lib/command-id";
import { abandonOperatorAttempt, acknowledgeOperatorReceipt, confirmsOperationsCommand } from "../../../../../lib/operator-context";
import { forgetOperatorReceipt, waitForOperatorReceiptIdle } from "../../../../../lib/operator-receipts";
import { useEventReceipts } from "../../../../../lib/use-event-receipts";
import { parseScreensView, type ScreenWrite, type ScreensView } from "./screens-model";

export const SCREENS_POLL_MS = 10000;
export const UNCERTAIN_NOTE = "처리 결과가 불확실합니다. 창을 닫고 공통 처리 결과에서 확인하세요.";

export type ScreensRead = "loading" | "ready" | "error" | "forbidden";

export function useScreensView(eventId: string, open: boolean, polling: boolean) {
  const [view, setView] = useState<ScreensView | null>(null);
  const [read, setRead] = useState<ScreensRead>("loading");
  const active = useRef(true), reading = useRef(0);
  const reload = useCallback(async (): Promise<ScreensView | null> => {
    const seq = ++reading.current;
    try {
      const response = await consoleFetch(`/api/events/${encodeURIComponent(eventId)}/screens`, { cache: "no-store" });
      // 더 새로운 읽기에 밀린 답도 끝까지 읽는다. 읽지 않고 버리면 브라우저가 그 요청을 끝나지 않은 것으로 붙들고 있다.
      const body: unknown = await response.json().catch(() => null);
      if (!active.current || reading.current !== seq) return null;
      if (response.status === 403) { setRead("forbidden"); return null; }
      const parsed = response.ok ? parseScreensView(body) : null;
      if (!parsed) { setRead("error"); return null; }
      setView(parsed);
      setRead("ready");
      return parsed;
    } catch {
      if (active.current && reading.current === seq) setRead("error");
      return null;
    }
  }, [eventId]);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; ++reading.current; };
  }, []);
  useEffect(() => {
    if (!open) return;
    void reload();
    return subscribeConsoleFreshness(() => { void reload(); });
  }, [open, reload]);
  useLiveReload(open ? eventId : null, async () => { await reload(); }, { always: true });
  useEffect(() => {
    if (!open || !polling) return;
    const timer = window.setInterval(() => { void reload(); }, SCREENS_POLL_MS);
    return () => window.clearInterval(timer);
  }, [open, polling, reload]);
  return { view, read, reload };
}

export type WriteOutcome =
  | { kind: "ok"; status: number; data: Record<string, unknown> }
  | { kind: "rejected"; status: number; code: string; message: string }
  | { kind: "uncertain" };

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

export function useScreenWriter(eventId: string) {
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const active = useRef(true), sending = useRef(false);
  const receipts = useEventReceipts(eventId);
  const held = receipts.some((item) => item.command.startsWith("screen."));
  const sawHeld = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  // 불확실한 쓰기가 공통 처리 결과에서 풀리면(영수증이 사라지면) 잠금도 풀린다.
  useEffect(() => {
    if (held) sawHeld.current = true;
    else if (uncertain && sawHeld.current) { sawHeld.current = false; setUncertain(false); }
  }, [held, uncertain]);
  const write = useCallback(async (item: ScreenWrite): Promise<WriteOutcome | null> => {
    if (sending.current) return null;
    sending.current = true;
    setBusy(true);
    const commandId = randomCommandId();
    try {
      const response = await consoleFetch(`/api/events/${encodeURIComponent(eventId)}/commands`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ command: item.command, commandId, payload: item.payload }),
      });
      const data = record(await response.json().catch(() => null));
      if (response.ok && confirmsOperationsCommand(item.command, item.payload, data)) {
        // 확인된 쓰기는 영수증을 풀어 준다. 못 풀면 컨트롤은 잠긴 채로 남는다.
        await waitForOperatorReceiptIdle(commandId);
        acknowledgeOperatorReceipt(commandId);
        forgetOperatorReceipt(commandId);
        if (active.current) setUncertain(false);
        return { kind: "ok", status: response.status, data: data ?? {} };
      }
      if (response.status >= 400 && response.status < 500 && ![408, 425, 429].includes(response.status)) {
        abandonOperatorAttempt(commandId);
        forgetOperatorReceipt(commandId);
        return {
          kind: "rejected", status: response.status, code: typeof data?.code === "string" ? data.code : "",
          message: typeof data?.error === "string" ? data.error : "스크린을 바꿀 수 없습니다.",
        };
      }
      if (active.current) setUncertain(true);
      return { kind: "uncertain" };
    } catch {
      if (active.current) setUncertain(true);
      return { kind: "uncertain" };
    } finally {
      sending.current = false;
      if (active.current) setBusy(false);
    }
  }, [eventId]);
  return { write, busy, held, uncertain, locked: busy || held || uncertain };
}

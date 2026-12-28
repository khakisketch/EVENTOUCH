"use client";

// 예전 「화면 가리기」로 가려 둔 대형 화면이 남아 있을 때만 나오는 한 줄. 그 자리에서 바로 다시 보이게 한다.
// 화면을 고르고 띄우고 내리는 일은 만든 자리(이벤트 진행·공지사항·입장·퇴장)에 있다(owner 2026-12-28).

import { useCallback, useEffect, useRef, useState } from "react";
import ConsoleNotice from "./console-ui/ConsoleNotice";
import { consoleFetch, subscribeConsoleFreshness } from "../../lib/console-api";
import { useLiveReload } from "../../lib/live-changes";
import { friendlyError } from "./events/[id]/live-board/live-board-model";
import { useRunCommand } from "./events/[id]/live-board/use-run-command";
import { parseProgramScreen, reviewedDisplaySnapshot, type ProgramScreen } from "./events/[id]/programs/program-display";

type Loose = Record<string, unknown>;
const record = (value: unknown): Loose | null => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Loose) : null);

async function readScreen(eventId: string): Promise<ProgramScreen | null> {
  try {
    const response = await consoleFetch(`/api/events/${encodeURIComponent(eventId)}/bootstrap`, { cache: "no-store" });
    if (!response.ok) return null;
    const state = record(record(await response.json().catch(() => null))?.state);
    const event = (Array.isArray(state?.events) ? state.events : []).map(record).find((item) => item?.id === eventId);
    const workspace = record(record(state?.workspaces)?.[eventId]);
    return event && workspace ? parseProgramScreen(event, workspace) : null;
  } catch {
    return null;
  }
}

export default function EventScreenControl({ eventId, canDisplay }: { eventId: string; canDisplay: boolean }) {
  const [screen, setScreen] = useState<ProgramScreen | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const reading = useRef(0);
  const send = useRunCommand(eventId);
  const refresh = useCallback(async () => {
    const turn = ++reading.current;
    const next = await readScreen(eventId);
    if (next && reading.current === turn) setScreen(next);
  }, [eventId]);
  useEffect(() => {
    void refresh();
    const stop = subscribeConsoleFreshness(() => { void refresh(); });
    return () => { ++reading.current; stop(); };
  }, [refresh]);
  useLiveReload(eventId, refresh, { always: true });

  async function show() {
    if (!screen || busy) return;
    setBusy(true);
    setError("");
    const outcome = await send("display.set", { hidden: false, expectedDisplay: reviewedDisplaySnapshot(screen) });
    if (!outcome.ok) setError(friendlyError(outcome.status, outcome.code, outcome.message));
    await refresh();
    setBusy(false);
  }
  if (!screen?.hidden) return null;
  return (
    <ConsoleNotice tone="warning" role="status" roleOn="body" action={canDisplay ? { label: "다시 보이기", onClick: () => void show() } : undefined}>
      대형 화면을 가려 두어 지금은 아무것도 나오지 않습니다.{error ? ` ${error}` : ""}
    </ConsoleNotice>
  );
}

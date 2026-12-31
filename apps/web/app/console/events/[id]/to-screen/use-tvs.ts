"use client";

// TV 목록을 읽고(10초마다, 바뀌면 바로), 고른 화면들에 띄우는 한 길. 이벤트·공지사항·입장·퇴장이 함께 쓴다.

import { useCallback, useMemo, useRef } from "react";
import { friendlyError, spread, type BoardScreen, type Step, type Target } from "../live-board/live-board-model";
import { useRunCommand } from "../live-board/use-run-command";
import type { ConsoleScreen, ScreensView } from "../programs/screens-model";
import { useScreensView, type ScreensRead } from "../programs/use-screens";
import { placeWords, toBoardScreens } from "./to-screen-model";

export type Tvs = {
  view: ScreensView | null; read: ScreensRead; reload: () => Promise<ScreensView | null>;
  /** 만든 차례대로. */ list: ConsoleScreen[];
  /** 띄울 수 있는 TV(이벤트 모델이 보는 모양). */ screens: BoardScreen[];
};

export function useTvs(eventId: string, open = true): Tvs {
  const { view, read, reload } = useScreensView(eventId, open, true);
  const screens = useMemo(() => toBoardScreens(view), [view]);
  return useMemo(() => ({ view, read, reload, list: view?.screens ?? [], screens }), [view, read, reload, screens]);
}

export type RunResult = { ok: true; data: Record<string, unknown>[] } | { ok: false; code: string; message: string; uncertain: boolean };

/** 명령을 차례대로 보낸다. show는 고른 화면들에 띄운다. 하나라도 거절되면 거기서 멈추고 까닭을 돌려준다(다시 눌러도 겹치지 않는다). */
export function useStepRunner(eventId: string, tvs: Tvs) {
  const send = useRunCommand(eventId);
  // 연달아 누를 때 방금 바꾼 TV를 옛 번호로 다시 부르지 않도록, 서버가 알려 준 번호를 먼저 쓴다.
  const newer = useRef(new Map<string, number>());
  const latest = useRef(tvs);
  latest.current = tvs;
  return useCallback(async (steps: Step[], targets: Target[] = []): Promise<RunResult> => {
    const { main, screenIds } = spread(targets);
    const data: Record<string, unknown>[] = [];
    const revision = (id: string) => Math.max(newer.current.get(id) ?? 0, latest.current.screens.find((screen) => screen.id === id)?.revision ?? 0);
    const put = async (content: Record<string, unknown>, ids: string[]): Promise<RunResult> => {
      const outcome = await send("screen.content.set", { targets: ids, expected: Object.fromEntries(ids.map((id) => [id, revision(id)])), content });
      if (!outcome.ok) return { ok: false, code: outcome.code, message: friendlyError(outcome.status, outcome.code, outcome.message), uncertain: outcome.uncertain };
      const results = Array.isArray(outcome.data.results) ? (outcome.data.results as Array<{ id?: unknown; applied?: unknown; revision?: unknown }>) : [];
      for (const item of results) if (item.applied === true && typeof item.id === "string" && Number.isSafeInteger(item.revision)) newer.current.set(item.id, Number(item.revision));
      const missed = ids.filter((id) => !results.some((item) => item.id === id && item.applied === true));
      if (!missed.length) return { ok: true, data: [outcome.data] };
      // 그사이 바뀐 TV는 새 번호를 읽어 와야 다시 띄울 수 있다.
      await latest.current.reload();
      const names = missed.map((id) => latest.current.screens.find((screen) => screen.id === id)?.name ?? "TV");
      return { ok: false, code: "SCREEN_CHANGED", message: `${placeWords(names)}${content.kind === "base" ? "에서 내리지" : "에는 띄우지"} 못했습니다. 한 번 더 눌러 주세요.`, uncertain: false };
    };
    for (const step of steps) {
      if ("show" in step) {
        if (main) {
          const outcome = await send("display.set", step.show);
          if (!outcome.ok) return { ok: false, code: outcome.code, message: friendlyError(outcome.status, outcome.code, outcome.message), uncertain: outcome.uncertain };
          data.push(outcome.data);
        }
        if (screenIds.length) {
          const result = await put({ kind: "program", display: step.show }, screenIds);
          if (!result.ok) return result;
          data.push(...result.data);
        }
      } else if (step.command === "screen.content.set" && Array.isArray(step.payload.targets)) {
        const result = await put(step.payload.content as Record<string, unknown>, step.payload.targets as string[]);
        if (!result.ok) return result;
        data.push(...result.data);
      } else {
        const outcome = await send(step.command, step.payload);
        if (!outcome.ok) return { ok: false, code: outcome.code, message: friendlyError(outcome.status, outcome.code, outcome.message), uncertain: outcome.uncertain };
        data.push(outcome.data);
      }
    }
    return { ok: true, data };
  }, [send]);
}

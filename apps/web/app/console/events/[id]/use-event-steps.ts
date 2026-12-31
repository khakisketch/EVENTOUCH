"use client";

// 행사를 차례로 바꾸는 창(신청 받기, 단계 넘기기, 행사 마감)의 공통 흐름: 열 때 행사를 읽고, 답할 때마다 다시 읽어 그때 맞는 명령만 보낸다.
// 응답이 끊겨 결과를 모르더라도 다시 누르면 새로 읽은 상태에서 이어 가므로 같은 일을 두 번 하지 않는다.

import { useCallback, useEffect, useRef, useState } from "react";
import { friendlyError } from "./live-board/live-board-model";
import { forgetOperatorReceipt } from "../../../../lib/operator-receipts";
import { useRunCommand } from "./live-board/use-run-command";
import { readEvent } from "./read-event";

type Loose = Record<string, unknown>;
type Call = { command: string; payload: Loose };

const UNREAD = "행사 정보를 불러오지 못했습니다. 연결을 확인한 뒤 다시 눌러 주세요.";

/** parse는 화면 밖에 둔 함수여야 한다(그릴 때마다 새로 만들면 계속 다시 읽는다). seed = 뒤의 화면이 이미 읽어 둔 행사: 주면 기다리지 않고 열린다(보내기 전에는 늘 새로 읽는다). review = readEvent의 것. */
export function useEventSteps<T>(eventId: string, parse: (event: Loose, workspace: Loose) => T, onChanged?: () => void, seed: T | null = null, review = false) {
  const send = useRunCommand(eventId);
  const seeded = useRef(seed !== null);
  const [first, setFirst] = useState<T | null>(seed);
  const [facts, setFacts] = useState<T | null>(seed);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  /** 응답이 끊겨 결과를 모르는 요청. 다음에 새로 읽은 행사로 되었는지 안다. */
  const lost = useRef<{ command: string; commandId?: string } | null>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const read = useCallback(async (): Promise<T | null> => {
    const latest = await readEvent(eventId, review);
    return latest ? parse(latest.event, latest.workspace) : null;
  }, [eventId, parse, review]);
  const load = useCallback(async () => {
    setFailed(false);
    const latest = await read();
    if (!alive.current) return;
    if (!latest) { setFailed(true); return; }
    setFacts(latest);
    setFirst((current) => current ?? latest);
  }, [read]);
  useEffect(() => { if (!seeded.current) void load(); }, [load]);

  /** 최신 행사에 맞는 명령을 차례로 보낸다. callsOf가 문장을 주면 보내지 않고 그 말을 보인다. 다 되면 마지막 응답과 새로 읽은 행사를 준다.
      callsOf의 둘째 값은 이 창에서 보냈지만 결과를 모르는 명령: 이미 되어 있는 일이 내가 한 것인지 남이 한 것인지 가른다. */
  async function run(callsOf: (latest: T, lost: string) => Call[] | string): Promise<{ data: Loose; facts: T } | null> {
    setBusy(true);
    setError("");
    try {
      const latest = await read();
      if (!latest) { setError(UNREAD); return null; }
      const unsure = lost.current;
      const calls = callsOf(latest, unsure?.command ?? "");
      if (typeof calls === "string") { setFacts(latest); setError(calls); return null; }
      // 모르던 일이 새로 읽은 행사에 이미 되어 있다: 결과를 알았으므로 「처리 결과 확인」에 남기지 않는다.
      if (unsure && !calls.some((call) => call.command === unsure.command)) {
        lost.current = null;
        if (unsure.commandId) forgetOperatorReceipt(unsure.commandId);
      }
      const refresh = async () => {
        const fresh = await read();
        if (fresh && alive.current) setFacts(fresh);
        onChanged?.();
        return fresh ?? latest;
      };
      let data: Loose = {};
      for (const [index, call] of calls.entries()) {
        const outcome = await send(call.command, call.payload);
        lost.current = !outcome.ok && outcome.uncertain ? { command: call.command, commandId: outcome.commandId } : null;
        if (!outcome.ok) {
          setError(friendlyError(outcome.status, outcome.code, outcome.message));
          // 앞의 일은 이미 되었거나, 응답만 끊기고 되었을 수 있다.
          if (index > 0 || outcome.uncertain) await refresh();
          return null;
        }
        data = outcome.data;
      }
      return { data, facts: await refresh() };
    } finally { if (alive.current) setBusy(false); }
  }

  return { /** 지금까지 읽은 행사. */ facts, /** 창을 열 때의 행사. */ first, failed, load, busy, error, setError, run };
}

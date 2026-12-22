"use client";

// 라이브 이벤트 현황(실행 팝업)과 전광판 장면 탭이 기존 명령을 보내는 한 길. 같은 요청을 불확실하게 놓친 뒤에는 같은 commandId로 다시 보내
// 서버 영수증이 한 번만 적용하게 한다(commandId 재전송). 처리하지 못한 이유는 서버 말 그대로 돌려준다.
// 영수증 복구 안내는 공통 OperatorReceiptRecovery가 맡는다.

import { useCallback, useRef } from "react";
import { consoleFetch } from "../../../../../lib/console-api";
import { randomCommandId } from "../../../../../lib/command-id";

export type RunOutcome =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; status: number; code: string; message: string; uncertain: boolean; field?: string };

const UNSURE = "응답을 확인하지 못했습니다. 같은 버튼을 다시 누르면 같은 요청을 다시 보냅니다.";

export function useRunCommand(eventId: string) {
  // 불확실했던 요청의 id: 같은 명령·같은 내용이면 같은 id로 다시 보낸다.
  const held = useRef(new Map<string, string>());
  return useCallback(async (command: string, payload: Record<string, unknown>): Promise<RunOutcome> => {
    const fingerprint = JSON.stringify([eventId, command, payload]);
    const commandId = held.current.get(fingerprint) ?? randomCommandId();
    try {
      const response = await consoleFetch(`/api/events/${encodeURIComponent(eventId)}/commands`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ commandId, command, payload }),
      });
      const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
      if (response.ok && data && !Array.isArray(data)) { held.current.delete(fingerprint); return { ok: true, data }; }
      const unsure = response.ok || response.status >= 500 || [408, 425, 429].includes(response.status);
      if (unsure) held.current.set(fingerprint, commandId); else held.current.delete(fingerprint);
      return {
        ok: false, status: response.status, code: typeof data?.code === "string" ? data.code : "", uncertain: unsure, ...(typeof data?.field === "string" ? { field: data.field } : {}),
        message: unsure ? UNSURE : typeof data?.error === "string" ? data.error : "처리하지 못했습니다.",
      };
    } catch {
      held.current.set(fingerprint, commandId);
      return { ok: false, status: 0, code: "", message: UNSURE, uncertain: true };
    }
  }, [eventId]);
}

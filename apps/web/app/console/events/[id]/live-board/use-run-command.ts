"use client";

// 이벤트·공지사항·입장·퇴장의 팝업이 기존 명령을 보내는 한 길. 응답만 놓친 요청은 같은 commandId로 한 번 더 보낸다: 서버 영수증이 처음 결과를
// 그대로 돌려주므로 두 번 실행되지 않고, 운영자가 따로 확인할 것도 남지 않는다. 그래도 모르면 말하고, 같은 버튼을 다시 누를 때 또 같은 commandId를 쓴다.
// 처리하지 못한 이유는 서버 말 그대로 돌려준다. 끝까지 확인하지 못한 요청의 안내는 공통 OperatorReceiptRecovery가 맡는다.

import { useCallback, useRef } from "react";
import { consoleFetch } from "../../../../../lib/console-api";
import { randomCommandId } from "../../../../../lib/command-id";
import { acknowledgeOperatorReceipt, confirmsAttendeePageCommand } from "../../../../../lib/operator-context";
import { forgetOperatorReceipt, waitForOperatorReceiptIdle } from "../../../../../lib/operator-receipts";

export type RunOutcome =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; status: number; code: string; message: string; uncertain: boolean; field?: string };

const UNSURE = "응답을 확인하지 못했습니다. 같은 버튼을 다시 누르면 같은 요청을 다시 보냅니다.";
const RESEND_AFTER_MS = 1200;

export function useRunCommand(eventId: string) {
  // 불확실했던 요청의 id: 같은 명령·같은 내용이면 같은 id로 다시 보낸다.
  const held = useRef(new Map<string, string>());
  return useCallback(async (command: string, payload: Record<string, unknown>): Promise<RunOutcome> => {
    const fingerprint = JSON.stringify([eventId, command, payload]);
    const commandId = held.current.get(fingerprint) ?? randomCommandId();
    const attempt = async (): Promise<RunOutcome> => {
      try {
        const response = await consoleFetch(`/api/events/${encodeURIComponent(eventId)}/commands`, {
          method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ commandId, command, payload }),
        });
        const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
        if (response.ok && data && !Array.isArray(data)) return { ok: true, data };
        const unsure = response.ok || response.status >= 500 || [408, 425, 429].includes(response.status);
        return {
          ok: false, status: response.status, code: typeof data?.code === "string" ? data.code : "", uncertain: unsure, ...(typeof data?.field === "string" ? { field: data.field } : {}),
          message: unsure ? UNSURE : typeof data?.error === "string" ? data.error : "처리하지 못했습니다.",
        };
      } catch {
        return { ok: false, status: 0, code: "", message: UNSURE, uncertain: true };
      }
    };
    let outcome = await attempt();
    if (!outcome.ok && outcome.uncertain) {
      held.current.set(fingerprint, commandId);
      await new Promise((resolve) => { window.setTimeout(resolve, RESEND_AFTER_MS); });
      outcome = await attempt();
    }
    if (outcome.ok || !outcome.uncertain) held.current.delete(fingerprint);
    // 참가자 페이지 게시만은 보낸 쪽이 응답을 맞춰 보고 직접 확인 처리한다(operator-context confirmsReceiptBody). 안 하면 「처리 결과 확인」에 남는다.
    if (outcome.ok && command === "attendee.page.publish" && confirmsAttendeePageCommand(command, payload, outcome.data)) {
      await waitForOperatorReceiptIdle(commandId);
      acknowledgeOperatorReceipt(commandId);
      forgetOperatorReceipt(commandId);
    }
    return outcome;
  }, [eventId]);
}

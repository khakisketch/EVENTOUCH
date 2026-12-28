"use client";

// 이벤트·공지사항·입장·퇴장·설정의 팝업이 행사 명령을 보내는 한 길. 다시 보내기와 응답 확인은 lib/use-safe-post.ts가 맡는다.

import { useCallback } from "react";
import { acknowledgeOperatorReceipt, confirmsAttendeePageCommand } from "../../../../../lib/operator-context";
import { forgetOperatorReceipt, waitForOperatorReceiptIdle } from "../../../../../lib/operator-receipts";
import { useSafePost, type RunOutcome } from "../../../../../lib/use-safe-post";

export type { RunOutcome };

export function useRunCommand(eventId: string) {
  const { post } = useSafePost();
  return useCallback(async (command: string, payload: Record<string, unknown>): Promise<RunOutcome> => {
    const outcome = await post(`/api/events/${encodeURIComponent(eventId)}/commands`, (commandId) => ({ commandId, command, payload }));
    // 참가자 페이지 게시만은 보낸 쪽이 응답을 맞춰 보고 직접 확인 처리한다(operator-context confirmsReceiptBody). 안 하면 「처리 결과 확인」에 남는다.
    if (outcome.ok && command === "attendee.page.publish" && confirmsAttendeePageCommand(command, payload, outcome.data)) {
      await waitForOperatorReceiptIdle(outcome.commandId);
      acknowledgeOperatorReceipt(outcome.commandId);
      forgetOperatorReceipt(outcome.commandId);
    }
    return outcome;
  }, [eventId, post]);
}

"use client";

// 이벤트·공지사항·입장·퇴장·설정의 팝업이 행사 명령을 보내는 한 길. 다시 보내기와 응답 확인은 lib/use-safe-post.ts가 맡는다.

import { useCallback } from "react";
import { acknowledgeOperatorReceipt, confirmsAttendeePageCommand, confirmsEvidenceCommand, confirmsFieldCommand, confirmsTemplateCommand } from "../../../../../lib/operator-context";
import { forgetOperatorReceipt, waitForOperatorReceiptIdle } from "../../../../../lib/operator-receipts";
import { answersReward, confirmsRewardCommand } from "../../../../../lib/reward-status";
import { useSafePost, type RunOutcome } from "../../../../../lib/use-safe-post";

export type { RunOutcome };

/** 참가자 페이지 게시, 신청 항목, 경품 수령·취소, 템플릿 켜기·삭제·승인 요청은 보낸 쪽이 응답을 맞춰 보고 직접 확인 처리한다(operator-context confirmsReceiptBody). 안 하면 「처리 결과 확인」에 남는다. */
const confirmedHere = (command: string, payload: Record<string, unknown>, data: unknown): boolean =>
  command === "attendee.page.publish" ? confirmsAttendeePageCommand(command, payload, data)
    : command.startsWith("reward.") ? confirmsRewardCommand(command, payload, data)
      : command.startsWith("template.") ? confirmsTemplateCommand(command, payload, data) : confirmsFieldCommand(command, payload, data);

export function useRunCommand(eventId: string) {
  const { post } = useSafePost();
  return useCallback(async (command: string, payload: Record<string, unknown>): Promise<RunOutcome> => {
    // 현장 사진은 한 번에 여러 장을 올리고, 경품은 두 번 건네면 안 된다: 다른 것의 답을 이것의 것으로 알지 않게 답을 맞춰 본다.
    const confirms = command.startsWith("evidence.photo.") ? (data: Record<string, unknown>, commandId: string) => confirmsEvidenceCommand(command, commandId, payload, data)
      : answersReward(command) ? (data: Record<string, unknown>) => confirmsRewardCommand(command, payload, data) : undefined;
    const outcome = await post(`/api/events/${encodeURIComponent(eventId)}/commands`, (commandId) => ({ commandId, command, payload }), confirms);
    if (outcome.ok && confirmedHere(command, payload, outcome.data)) {
      await waitForOperatorReceiptIdle(outcome.commandId);
      acknowledgeOperatorReceipt(outcome.commandId);
      forgetOperatorReceipt(outcome.commandId);
    }
    return outcome;
  }, [eventId, post]);
}

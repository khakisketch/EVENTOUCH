// 참가자 상세 시트의 주 행동(primary)을 상황별로 하나만 고른다 (2026-11-28 결정).
// 승인/확정, 입장 처리, 출입 상태 확인은 서로 겹치지 않는 상황이라 시트의 primary는 0개 또는 1개다.
// 화면은 이 결과를 따르고, 나머지 작업은 ghost 목록과 「더 보기」로 내려간다.

export type SheetPrimaryAction = "approve" | "reconcile" | "enter" | "none";

export type SheetPrimaryInput = {
  status: string;
  ticketReview: string;
  erased: boolean;
  attendanceReview: boolean;
  canMutateStatus: boolean;
  canReviewExit: boolean;
  // 입장 처리 블록이 지금 어떤 모양인지(entryState().kind). "ready"일 때만 입장 처리 primary가 그려진다.
  entryKind: "none" | "inside" | "reason" | "ready";
};

export function sheetPrimaryAction(input: SheetPrimaryInput): SheetPrimaryAction {
  if (input.erased) return "none";
  if ((input.status === "PENDING" || input.status === "WAITLIST") && input.ticketReview !== "cancelled" && input.canMutateStatus) return "approve";
  if (input.canReviewExit && input.attendanceReview) return "reconcile";
  if (input.entryKind === "ready") return "enter";
  return "none";
}

// primary 옆에 왜 지금 필요한지 한 줄로 알린다. 승인·입장 처리는 상태 알약과 입장 블록이 이미 말하므로 비운다.
export function sheetPrimaryReason(action: SheetPrimaryAction, presenceUnknown: boolean): string {
  if (action !== "reconcile") return "";
  return presenceUnknown
    ? "출입 기록을 확인할 수 없어 상태 확인이 필요합니다."
    : "출입 기록과 현재 상태가 달라 확인이 필요합니다.";
}

// 참가자 상세 드로어가 어떤 쓰기 컨트롤을 그리는지 한 곳에서 정한다 (V3.3 U4, 2026-12-02).
// 이 드로어만 쓸 수 없는 쓰기 버튼을 숨긴다(권한 없음·잠긴 단계·삭제된 참가자). 영수증 잠금처럼 잠깐 못 쓰는 상태는
// 화면에서 비활성으로 남긴다. 주 행동은 participant-sheet-action.ts가 정본이고, 호출하는 쪽이 그 결과를 넘긴다.
import type { SheetPrimaryAction } from "./participant-sheet-action";

export type SheetWritesInput = {
  /** sheetPrimaryAction()의 결과. */
  primary: SheetPrimaryAction;
  status: string;
  ticketReview: string;
  erased: boolean;
  attendanceReview: boolean;
  inside: boolean;
  cancellationConflictReview: string | null;
  canMutateStatus: boolean;
  canReviewExit: boolean;
  canEditParticipant: boolean;
  canReissueTicket: boolean;
  canResolveCancellationConflict: boolean;
  canEraseParticipant: boolean;
  /** 경품 기능이 켜져 있고 쓰기 권한이 있으며 보관 전이다. */
  canRewardHere: boolean;
  canMessage: boolean;
  participantsLocked: boolean;
  hasEventSlug: boolean;
};

export type SheetWrites = {
  showEdit: boolean;
  showMessage: boolean;
  showReward: boolean;
  showReissue: boolean;
  showStatusSelect: boolean;
  showReviewedExit: boolean;
  showCancellationConflict: boolean;
  showReuse: boolean;
  /** 주 행동이 출입 상태 확인이 아닐 때 추가 관리 줄로 남는 같은 행동. */
  showReconcileRow: boolean;
  showErase: boolean;
};

export function participantSheetWrites(input: SheetWritesInput): SheetWrites {
  const live = !input.erased;
  const status = input.status.toUpperCase();
  // 취소 기록과 신청 상태가 어긋난 사람: 서버는 경품 등록(404)과 티켓 재발급(TICKET_STATUS_CONFLICT)을 거절한다.
  const conflict = input.ticketReview === "cancelled" && status !== "CANCELLED";
  // 입장 중인 사람의 상태 변경(취소·대기)과, 행사가 끝나기 전의 개인정보 삭제는 서버가 PARTICIPANT_INSIDE로 거절한다.
  // 클라이언트가 추정한 presenceUnknown이 아니라 서버와 같은 inside만 본다. 퇴장 기록 경로(showReviewedExit)는 그대로 둔다.
  const blockedInside = input.inside && !input.participantsLocked;
  return {
    showEdit: live && input.canEditParticipant && !input.participantsLocked,
    // 메시지 작성 인계는 취소·취소 기록 충돌·삭제된 사람을 받는 사람에서 제외한다(메시지 화면의 recipientEligible과 같다).
    showMessage: live && input.canMessage && status !== "CANCELLED" && input.ticketReview !== "cancelled",
    showReward: live && status === "APPROVED" && !conflict && input.canRewardHere,
    showReissue: live && input.canReissueTicket && !input.participantsLocked && status !== "CANCELLED" && !conflict && input.hasEventSlug,
    showStatusSelect: live && input.canMutateStatus && !input.inside,
    showReviewedExit: live && input.canReviewExit && input.inside,
    showCancellationConflict: live && input.canResolveCancellationConflict && !input.participantsLocked
      && Boolean(input.cancellationConflictReview) && conflict,
    showReuse: live && input.canMutateStatus,
    showReconcileRow: live && input.primary !== "reconcile" && input.canReviewExit && input.attendanceReview,
    showErase: live && input.canEraseParticipant && !blockedInside,
  };
}

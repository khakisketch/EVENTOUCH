// 답을 받지 못한 스캔을 같은 요청 번호로 저절로 다시 보내는 규칙 (docs/design-decisions.md HD11).
// 서버는 같은 번호의 영수증을 먼저 확인하므로 다시 보내도 두 번 처리되지 않는다. 순수 함수라 화면 없이 검증한다.

export const SCAN_RESEND_WAITS_MS = [1200, 2400, 4800];
/** 이 시간이 지나면 저절로 보내지 않는다: 그 사이 다른 데스크에서 드나든 사람을 늦게 다시 입장시키지 않게 직원이 정한다. */
export const SCAN_RESEND_LIMIT_MS = 120000;

/** 다음 재전송까지 기다릴 시간. null이면 직원이 「같은 요청 재확인」을 누른다. */
export function scanResendDelay(sends: number, sinceFirstMs: number): number | null {
  const wait = SCAN_RESEND_WAITS_MS[Math.min(Math.max(sends, 1), SCAN_RESEND_WAITS_MS.length) - 1];
  return sinceFirstMs >= 0 && sinceFirstMs + wait <= SCAN_RESEND_LIMIT_MS ? wait : null;
}

/** 답을 기다리는 시간. 느린 연결에서 매번 끊지 않게 다시 보낼 때마다 조금씩 늘린다. */
export function scanAnswerMs(sends: number): number {
  return Math.min(12000, 6000 + 3000 * (Math.max(sends, 1) - 1));
}

/** 서버나 중간 장비가 답하지 못한 상태만 다시 보낸다. 거절(401·403·404·409 등)은 다시 보내도 같다. */
export function resendableStatus(status: number): boolean {
  return status >= 500 || status === 408 || status === 425 || status === 429;
}

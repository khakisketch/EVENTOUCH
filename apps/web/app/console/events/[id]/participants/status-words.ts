// 신청 상태를 바꾸기 전에 묻는 말과, 바꾼 뒤에 알리는 말. 상태 이름을 읽어 주는 대신 한 일을 그대로 말한다.

type Loose = Record<string, unknown>;
const record = (value: unknown): Loose | null => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Loose) : null);

/** 확정하면 안내 문자가 저절로 나가는 행사인지(문자·알림톡의 자동 안내). */
export function sendsConfirmText(workspace: unknown): boolean {
  return record(record(record(record(workspace)?.autoNotify)?.rules)?.confirmed)?.enabled === true;
}

export const CONFIRM_TEXT_NOTE = "확정 안내 문자가 바로 나갑니다.";

export function statusAsk(name: string, from: string, to: string): { question: string; sub: string; yes: string } {
  if (to === "APPROVED") {
    if (from === "WAITLIST") return { question: `${name}님의 참가를 확정할까요?`, sub: "", yes: "참가 확정" };
    if (from === "CANCELLED") return { question: `취소한 ${name}님의 신청을 다시 승인할까요?`, sub: "", yes: "다시 승인" };
    return { question: `${name}님의 참가를 승인할까요?`, sub: "", yes: "승인" };
  }
  const closed = from === "APPROVED" ? "다시 확정하기 전에는 입장할 수 없습니다." : "";
  return to === "WAITLIST"
    ? { question: `${name}님을 대기 명단으로 옮길까요?`, sub: closed, yes: "옮기기" }
    : { question: `${name}님을 승인 대기로 되돌릴까요?`, sub: closed, yes: "되돌리기" };
}

export function statusDone(name: string, from: string, to: string): string {
  if (to === "CANCELLED") return `${name}님의 신청을 취소했습니다.`;
  if (to === "WAITLIST") return `${name}님을 대기 명단으로 옮겼습니다.`;
  if (to === "PENDING") return `${name}님을 승인 대기로 되돌렸습니다.`;
  return from === "WAITLIST" ? `${name}님의 참가를 확정했습니다.` : `${name}님의 참가를 승인했습니다.`;
}

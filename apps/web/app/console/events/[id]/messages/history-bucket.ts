// The list capsule a messages screen starts on and returns to when the event changes (v1.2: 문자 발송 대기 목록 is the
// 발송 예정 capsule of the same list, so its reset must not fall back to 전체).
export type MessageView = "send" | "templates" | "scheduled";
export type HistoryBucket = "all" | "scheduled" | "sent" | "failed";

export function viewHistoryBucket(view: MessageView): HistoryBucket {
  return view === "scheduled" ? "scheduled" : "all";
}

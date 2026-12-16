// 출입 기록(1 처리 = 1행) 내려받기: 서버의 /checkin-history 행을 표로 바꾼다.
// 화면에서 고른 필터가 서버 요청 그대로이므로 파일의 행 집합이 곧 조회 결과다.
import { csvPhone } from "./participant-export";

export type CheckinHistoryRow = {
  id: string; at: string; action: string; result: string; resultCode: string; deskName: string; actorName: string;
  source: string; corrected: boolean; name: string; phone: string; company: string; group: string; registrationType: string;
  answers: Record<string, string | boolean>;
};
export type CheckinHistory = { fields: Array<{ id: string; label: string }>; rows: CheckinHistoryRow[]; truncated: boolean };

const SOURCE_LABEL: Record<string, string> = { SCAN: "스캔", REVIEWED_EXIT: "확인 후 퇴장" };
const FAILURE_LABEL: Record<string, string> = {
  ALREADY_CHECKED_IN: "이미 입장", ALREADY_CHECKED_OUT: "이미 퇴장", TICKET_NOT_FOUND: "티켓 없음", PARTICIPANT_NOT_FOUND: "참가자 없음",
  NOT_ADMITTABLE: "입장 불가 티켓", TICKET_EXPIRED: "티켓 만료", PAYMENT_INCOMPLETE: "결제 미완료", NOT_INSIDE: "입장 상태 아님",
  DESK_CLOSED: "데스크 닫힘", REENTRY_NOT_ALLOWED: "재입장 불가", DESK_NOT_ASSIGNED: "배정 데스크 아님",
};

export function failureLabel(code: string): string {
  return FAILURE_LABEL[code] ?? "처리 거절";
}

const KST = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", dateStyle: "short", timeStyle: "medium" });

export function checkinHistoryRows(history: CheckinHistory): string[][] {
  const head = ["시각", "구분", "결과", "데스크", "처리자", "이름", "연락처", "소속", "그룹", "등록 유형", "출처", "정정 여부"];
  const used = new Set(head);
  const labels = history.fields.map((field) => {
    let label = used.has(field.label) ? `${field.label} (${field.id})` : field.label;
    let n = 2;
    while (used.has(label)) label = `${field.label} (${field.id}) ${n++}`;
    used.add(label);
    return label;
  });
  return [
    [...head, ...labels],
    ...history.rows.map((row) => [
      row.at ? KST.format(new Date(row.at)) : "", row.action === "IN" ? "입장" : row.action === "OUT" ? "퇴장" : "",
      row.result === "SUCCESS" ? "성공" : `실패 · ${failureLabel(row.resultCode)}`, row.deskName, row.actorName, row.name,
      csvPhone(row.phone), row.company, row.group, row.registrationType, row.result === "SUCCESS" ? SOURCE_LABEL[row.source] ?? row.source : "",
      row.corrected ? "정정됨" : "",
      ...history.fields.map((field) => {
        const value = row.answers[field.id];
        return typeof value === "boolean" ? (value ? "예" : "아니요") : typeof value === "string" ? value : "";
      }),
    ]),
  ];
}

export function checkinExportFilename(eventName: string, extension: "csv" | "xlsx", now: Date = new Date()): string {
  const cleaned = eventName.replace(/[\\/:*?"<>|\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().replace(/^\.+|[. ]+$/g, "").slice(0, 60).trim();
  const day = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
  return `${cleaned || "행사"}_출입기록_${day}.${extension}`;
}

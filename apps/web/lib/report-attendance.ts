// 보고서에 담길 참가·입장 숫자. 보고서 화면과 행사 마감 창이 같은 방법으로 세어 보내면, 서버가 담을 숫자와 맞춰 본다(expectedAttendance).

import { attendanceNeedsReview } from "./attendance-state.cjs";
import { cancellationNeedsReview } from "./cancellation-state.cjs";

export type ReportAttendance = {
  /** 취소하지 않은 신청. */ total: number; pending: number; approved: number; /** 한 번이라도 들어온 사람. */ checked: number; inside: number;
  /** 출입 기록이 서로 맞지 않는 사람. */ attendanceReview: number; /** 취소 기록과 신청 상태가 다른 사람. */ cancellationReview: number;
};

export function reportAttendanceOf(participants: unknown): ReportAttendance {
  const people = (Array.isArray(participants) ? participants : [])
    .filter((item): item is Record<string, unknown> => typeof item === "object" && item !== null && !Array.isArray(item))
    .filter((person) => String(person.status || "").toUpperCase() !== "CANCELLED");
  const count = (test: (person: Record<string, unknown>) => boolean) => people.filter(test).length;
  return {
    total: people.length,
    pending: count((person) => person.status === "PENDING"),
    approved: count((person) => person.status === "APPROVED"),
    checked: count((person) => person.everIn === true),
    inside: count((person) => person.inside === true),
    attendanceReview: count((person) => attendanceNeedsReview(person)),
    cancellationReview: count(cancellationNeedsReview),
  };
}

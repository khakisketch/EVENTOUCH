// 참가자 명단의 출입 필터(입장 기록 없음 / 입장 중 / 퇴장 / 확인 필요). 화면 목록과
// 내려받기가 같은 함수를 거치므로 필터 결과와 파일의 행 집합이 같다.
export type AttendanceFilterPerson = {
  status: string;
  inside: boolean;
  everIn: boolean;
  presenceUnknown: boolean;
  attendanceReview: boolean;
};

export function matchesAttendance(person: AttendanceFilterPerson, attendance: string): boolean {
  if (attendance === "REVIEW") return person.status !== "CANCELLED" && person.attendanceReview;
  if (attendance && person.presenceUnknown) return false;
  switch (attendance) {
    case "NOT_ENTERED":
      return !person.attendanceReview && person.inside !== true && person.everIn !== true;
    case "INSIDE":
      return person.inside === true;
    case "LEFT":
      return person.everIn === true && person.inside !== true;
    default:
      return true;
  }
}

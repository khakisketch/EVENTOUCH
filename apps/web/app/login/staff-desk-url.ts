// 현장 장비 기획서 DESK-03·04: 데스크 접속 주소는 기존 직원 로그인으로 열린다. 스태프 계정은 원래 어떤 /console 목적지든
// /staff로 보내지만(2026-12-02 스태프 동결), 이 한 가지 모양만은 로그인 뒤에도 그대로 간다:
//   /console/events/{행사}/operations?desk={데스크}&as=IN|OUT
// 접두사 비교가 아니라 엄격한 파서다: 다른 경로·다른 파라미터·중복·해시·안전하지 않은 문자는 모두 /staff로 간다.
// 권한은 주소가 아니라 서버가 배정으로 다시 확인한다.

const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/u;
const PATH = /^\/console\/events\/([^/?#]+)\/operations\?([^#]*)$/u;

export function isStaffDeskUrl(path: string): boolean {
  const match = PATH.exec(path);
  if (!match || !ID.test(match[1])) return false;
  // 원문 그대로 두 조각(desk, as)만: 빈 조각·퍼센트 인코딩·중복은 거절한다.
  const parts = match[2].split("&");
  if (parts.length !== 2) return false;
  const seen = new Map<string, string>();
  for (const part of parts) {
    const index = part.indexOf("=");
    if (index <= 0) return false;
    seen.set(part.slice(0, index), part.slice(index + 1));
  }
  if (seen.size !== 2) return false;
  const desk = seen.get("desk");
  const as = seen.get("as");
  return desk !== undefined && ID.test(desk) && (as === "IN" || as === "OUT");
}

/** 로그인 뒤 갈 곳. 스태프는 데스크 접속 주소만 그대로, 다른 /console은 /staff로. */
export function staffAwareDestination(role: unknown, requested: string): string {
  if (role === "STAFF" && requested.startsWith("/console") && !isStaffDeskUrl(requested)) return "/staff";
  return requested;
}

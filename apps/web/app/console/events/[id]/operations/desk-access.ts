// 데스크 전용 접속 주소 (현장 장비 기획서 DESK-01~03, docs/design-decisions.md HD5).
// 운영자가 로그인한 뒤 열리는 콘솔의 체크In/Out 펄스 화면 주소다. 기존 콘솔 경로가 ?desk=&as=를 이미 읽는다.
// 직원 전용 화면(/staff)이나 별도 로그인 링크는 만들지 않는다(2026-12-02 스태프 동결). 주소를 아는 것만으로는 아무 권한도 생기지 않는다:
// 서버가 로그인한 계정의 행사·데스크 권한을 매번 확인한다.

export type DeskAccessDesk = { id: string; action?: string | null; open?: boolean; deletedAt?: unknown };

/** 가동 중인 입장·퇴장 데스크만 주소를 보인다. 중지·삭제·방향 미정은 보이지 않는다. */
export function deskAccessEligible(desk: DeskAccessDesk): boolean {
  return desk.open !== false && !desk.deletedAt && (desk.action === "IN" || desk.action === "OUT");
}

export function deskAccessUrl(base: string, eventId: string, desk: { id: string; action?: string | null }): string {
  if (desk.action !== "IN" && desk.action !== "OUT") throw new Error("desk direction required");
  const url = new URL(`${base.replace(/\/+$/u, "")}/console/events/${encodeURIComponent(eventId)}/operations`);
  url.searchParams.set("desk", desk.id);
  url.searchParams.set("as", desk.action);
  return url.href;
}

export const DESK_ACCESS_BANNER = "운영자 전용 · 로그인 필요 · 참가자 티켓 아님";

import StatusPill from "./StatusPill";

const STAGES = ["DRAFT", "READY", "LIVE", "ENDED", "ARCHIVED"];

/** What the public can do, not the stored flag: a published form needs READY or LIVE to take applications. */
export function intakeLabel(stage: string, registrationOpen: boolean): string {
  if (["READY", "LIVE"].includes(stage) && registrationOpen) return "접수 중";
  if (stage === "DRAFT") return "접수 공개 전";
  if (["ENDED", "ARCHIVED"].includes(stage)) return "접수 종료";
  return STAGES.includes(stage) ? "접수 닫힘" : "접수 상태 확인 필요";
}

/**
 * The intake state of the overview header: a read-only pill (reopened 2026-12-02, owner: 단계·접수 메뉴 제거). Changing
 * intake or stage stays in 행사 설정 and the close flow; nothing here is pressable.
 */
export default function IntakeStatusPill({ stage, registrationOpen }: { stage: string; registrationOpen: boolean }) {
  const accepting = ["READY", "LIVE"].includes(stage) && registrationOpen;
  return <StatusPill tone={accepting ? "ok" : "neutral"} dot>{intakeLabel(stage, registrationOpen)}</StatusPill>;
}

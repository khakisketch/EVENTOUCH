import { wheelView, type AttendeeWheel } from "./attendee-wheels";
import { wheelRest } from "./wheel-turn";

// TV에 띄운 룰렛(server/public-events.js publicStageWheel): 휴대폰과 같은 돌림판과, TV에서 마지막으로 돌린 결과.
// 시각은 모두 서버의 것이다. 같은 룰렛을 띄운 TV는 모두 landMs에 같은 칸에서 멈춘다.

export type StageWheel = Omit<AttendeeWheel, "id" | "result"> & { last: { prizeId: string; landMs: number } | null };

const record = (value: unknown): Record<string, unknown> | null => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null);

/** 경품이 없거나 룰렛 장면이 아니면 null이다. */
export function stageWheelOf(value: unknown): StageWheel | null {
  const source = record(value);
  if (!source) return null;
  const { name, status, open, ended, startsAt, endsAt, scheduleNeedsReview, prizes } = wheelView("", source, null);
  if (!prizes.length) return null;
  const last = record(source.last);
  const landMs = last ? Date.parse(String(last.landAt)) : Number.NaN;
  return {
    name, status, open, ended, startsAt, endsAt, scheduleNeedsReview, prizes,
    last: last && typeof last.prizeId === "string" && Number.isFinite(landMs) ? { prizeId: last.prizeId, landMs } : null,
  };
}

/** 결과를 이만큼 보인 뒤 처음 모습으로 돌아간다. */
export const TOLD_MS = 60_000;

/**
 * 지금 그릴 모습. at은 마지막 결과의 칸(없으면 -1), landing은 아직 도는 중, told는 결과를 말하는 중, rest는 멈출 각도다.
 * 움직임을 줄인 TV(still)는 돌지 않지만 결과는 다른 TV와 같은 순간에 나온다: 그때까지 돌림판을 처음 모습으로 둔다.
 */
export function stageWheelNow({ prizes, last }: StageWheel, nowMs: number, still: boolean): { at: number; landMs: number; landing: boolean; told: boolean; rest: number } {
  const at = last ? prizes.findIndex((prize) => prize.id === last.prizeId) : -1, landMs = last?.landMs ?? 0;
  const landing = nowMs < landMs;
  return { at, landMs, landing, told: at >= 0 && !landing && nowMs < landMs + TOLD_MS, rest: at < 0 || (still && landing) ? 0 : wheelRest(at, prizes.length) };
}

const KST = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", ...options });

/** 지금 돌릴 수 없을 때 TV에 적는 한 줄. 돌릴 수 있으면 빈 글자다. */
export function stageWheelWords(wheel: StageWheel, nowMs: number): string {
  if (wheel.open) return "";
  if (wheel.status === "CLOSED") return "룰렛이 끝났습니다";
  if (wheel.status === "DRAFT" || wheel.scheduleNeedsReview) return "준비하고 있습니다";
  const start = Date.parse(wheel.startsAt ?? ""), end = Date.parse(wheel.endsAt ?? "");
  if (nowMs < start) {
    const day = KST({ month: "long", day: "numeric" }), time = KST({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(start);
    return `${day.format(start) === day.format(nowMs) ? "" : `${day.format(start)} `}${time}부터 돌릴 수 있습니다`;
  }
  return nowMs > end ? "룰렛이 끝났습니다" : "경품이 모두 나갔습니다";
}

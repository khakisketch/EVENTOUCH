import { hasValidScheduledInstant } from "../../../../../../lib/message-attention";
import { scheduledInstant } from "./message-model";

// "18:00" → "오후 6:00".
export function clockLabel(time: string): string {
  const [hour, minute] = time.split(":").map(Number);
  if (!Number.isInteger(hour) || !Number.isInteger(minute)) return time;
  return `${hour < 12 ? "오전" : "오후"} ${hour % 12 === 0 ? 12 : hour % 12}:${String(minute).padStart(2, "0")}`;
}

/** "2026-12-15T18:00"(한국 시각)이나 시간대가 있는 시각 → "12월 15일 오후 6:00"(올해가 아니면 앞에 해를 붙인다). */
export function formatDayTime(value: string): string {
  const instant = hasValidScheduledInstant(value) ? value : scheduledInstant(value);
  if (!instant) return value;
  const at = new Date(instant);
  const year = (date: Date) => date.toLocaleDateString("en-CA", { timeZone: "Asia/Seoul", year: "numeric" });
  return at.toLocaleString("ko-KR", { timeZone: "Asia/Seoul", ...(year(at) === year(new Date()) ? {} : { year: "numeric" as const }), month: "long", day: "numeric", hour: "numeric", minute: "2-digit" });
}

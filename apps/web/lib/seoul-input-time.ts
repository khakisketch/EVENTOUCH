import { boothScheduleTime } from "./booth-availability";

// 날짜·시각 입력 칸(datetime-local)과 저장된 시각을 오간다. 행사의 시각은 언제나 한국 시간이다.

export function localDateTime(value: string | null | undefined): string {
  if (!value) return "";
  const instant = boothScheduleTime(value);
  if (instant === null || !Number.isFinite(instant)) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(instant));
  const part = (name: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === name)?.value || "";
  return `${part("year")}-${part("month")}-${part("day")}T${part("hour")}:${part("minute")}`;
}

export function isoFromLocalDateTime(value: string): string | null {
  if (!value) return null;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const zoned = `${value}:00+09:00`;
  return Number.isFinite(boothScheduleTime(zoned)) ? zoned : null;
}

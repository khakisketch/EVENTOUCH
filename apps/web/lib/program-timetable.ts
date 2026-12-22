// 참가자 「프로그램」 화면의 행사 시간표: the published programs in time order, one group per day.
// Pure and framework-free so the rules stay unit-testable.

export type TimetableItem = { id: string; title: string; date: string; start: string; end: string; place: string };
export type TimetableDay<T extends TimetableItem = TimetableItem> = { date: string; items: T[] };

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

/** A program without its own date belongs to the event's day; one without a start time goes after the timed ones of its day. */
export function timetableDays<T extends TimetableItem>(programs: readonly T[], eventDate: string): TimetableDay<T>[] {
  const days = new Map<string, T[]>();
  for (const item of programs) {
    if (!item.title.trim()) continue;
    const own = item.date.trim() || eventDate.trim();
    const date = DATE.test(own) ? own : "";
    days.set(date, [...(days.get(date) ?? []), item]);
  }
  const at = (value: string) => TIME.test(value.trim()) ? value.trim() : "99:99";
  return [...days].sort(([a], [b]) => (a || "9999").localeCompare(b || "9999"))
    .map(([date, items]) => ({ date, items: items.sort((a, b) => at(a.start).localeCompare(at(b.start)) || at(a.end).localeCompare(at(b.end))) }));
}

export function timetableTime(item: Pick<TimetableItem, "start" | "end">): string {
  const start = TIME.test(item.start.trim()) ? item.start.trim() : "";
  const end = TIME.test(item.end.trim()) ? item.end.trim() : "";
  return start && end ? `${start} – ${end}` : start || (end ? `${end}까지` : "시간 미정");
}

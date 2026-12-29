// 참가자 홈이 행사 날짜와 게시된 일정으로 아는 것: 오늘이 행사 전인지, 진행 중인지, 끝났는지.
// 일정은 공개 응답(workspace.program)에 이미 게시분만 내려온다. 시각은 행사 현지(한국) 기준으로 비교한다.

export type HomeSession = { id: string; title: string; date: string; start: string; end: string; place: string };

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

/** Published sessions with a usable day and start time. An undated session uses the event's own day when it has one. */
export function parseHomeSessions(value: unknown, eventDate: string | null): HomeSession[] {
  if (!Array.isArray(value)) return [];
  const fallbackDate = eventDate && DATE.test(eventDate) ? eventDate : null;
  return value.flatMap((raw, index) => {
    const item = record(raw);
    if (!item || item.published === false) return [];
    const title = typeof item.title === "string" ? item.title.trim() : "";
    const date = typeof item.date === "string" && DATE.test(item.date) ? item.date : fallbackDate;
    const start = typeof item.start === "string" && TIME.test(item.start) ? item.start : "";
    const end = typeof item.end === "string" && TIME.test(item.end) && item.end > start ? item.end : "";
    if (!title || !date || !start) return [];
    return [{ id: typeof item.id === "string" ? item.id : `session-${index}`, title, date, start, end, place: typeof item.place === "string" ? item.place.trim() : "" }];
  }).sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
}

/** Today and the time of day in Korea, as "YYYY-MM-DD" and "HH:MM". */
export function koreaClock(now: Date): { date: string; time: string } {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return { date: `${get("year")}-${get("month")}-${get("day")}`, time: `${get("hour")}:${get("minute")}` };
}

/** The event's own day and hours as the public event carries them; `ended` once the operator has ended it, `live` while they run it. */
export type HomeEventTime = { date: string | null; start: string | null; end: string | null; ended?: boolean; live?: boolean };

/** The first and last day the event runs: its own date and every published session. */
function eventDays(event: HomeEventTime, sessions: HomeSession[]): { first: string | null; last: string | null } {
  const days = [...sessions.map((session) => session.date), ...(event.date && DATE.test(event.date) ? [event.date] : [])].sort();
  return { first: days[0] ?? null, last: days[days.length - 1] ?? null };
}

/** Before the event's first day, on its days, or after it ended (the last day's end passed). */
export function eventPhase(clock: { date: string; time: string }, event: HomeEventTime, sessions: HomeSession[]): "before" | "during" | "after" | null {
  // The operator ended the event: from then on the clock no longer decides.
  if (event.ended) return "after";
  const { first, last } = eventDays(event, sessions);
  if (!first || !last) return null;
  if (clock.date < first) return "before";
  const lastEnd = sessions.filter((session) => session.date === last).map((session) => session.end || session.start).sort().pop() ?? null;
  const end = event.end && TIME.test(event.end) ? event.end : lastEnd;
  if (clock.date > last || (clock.date === last && end && clock.time >= end)) {
    // Events run late and the closing draw often comes after the planned end: while the console runs the event,
    // the clock alone never ends it here. On a later day nothing is sure.
    if (event.live) return clock.date === last ? "during" : null;
    return "after";
  }
  return "during";
}

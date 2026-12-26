// 참가자 홈의 「지금 진행 중」 카드: 게시된 일정에서 지금 진행 중인 세션과 다음 세션을 고른다.
// 일정은 공개 응답(workspace.program)에 이미 게시분만 내려온다. 시각은 행사 현지(한국) 기준으로 비교한다.

export type HomeSession = { id: string; title: string; date: string; start: string; end: string; place: string };

export type HomeNow =
  | { kind: "live"; current: HomeSession; next: HomeSession | null }
  | { kind: "soon"; next: HomeSession }
  | { kind: "done" }
  | { kind: "upcoming"; date: string; first: HomeSession };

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

/** What the card says now; null hides it (no published schedule, or the schedule is over). */
export function homeNow(sessions: HomeSession[], clock: { date: string; time: string }): HomeNow | null {
  if (!sessions.length) return null;
  const today = sessions.filter((session) => session.date === clock.date);
  if (today.length) {
    // A session with no end runs until the next one starts.
    const endOf = (index: number) => today[index].end || today[index + 1]?.start || "23:59";
    const liveIndex = today.findIndex((session, index) => session.start <= clock.time && clock.time < endOf(index));
    if (liveIndex >= 0) return { kind: "live", current: today[liveIndex], next: today.slice(liveIndex + 1).find((session) => session.start > today[liveIndex].start) ?? null };
    const next = today.find((session) => session.start > clock.time);
    if (next) return { kind: "soon", next };
    const later = sessions.find((session) => session.date > clock.date);
    return later ? { kind: "upcoming", date: later.date, first: later } : { kind: "done" };
  }
  const later = sessions.find((session) => session.date > clock.date);
  return later ? { kind: "upcoming", date: later.date, first: later } : null;
}

/** "12월 9일 (수)" for a stored "YYYY-MM-DD". */
export function sessionDayLabel(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  const day = new Date(Date.UTC(y, m - 1, d));
  const weekday = new Intl.DateTimeFormat("ko-KR", { weekday: "short", timeZone: "UTC" }).format(day);
  return `${m}월 ${d}일 (${weekday})`;
}

// ---- 참가자 홈 「사람 · 지금 · 흔적」(소유자 승인 2026-12-09, 시안 6) ----

function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + days));
  return next.toISOString().slice(0, 10);
}

function minutesOf(time: string): number {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

/** The event's own day and hours as the public event carries them; `ended` once the operator has ended it, `live` while they run it. */
export type HomeEventTime = { date: string | null; start: string | null; end: string | null; ended?: boolean; live?: boolean };

/** The first and last day the event runs: its own date and every published session. */
function eventDays(event: HomeEventTime, sessions: HomeSession[]): { first: string | null; last: string | null } {
  const days = [...sessions.map((session) => session.date), ...(event.date && DATE.test(event.date) ? [event.date] : [])].sort();
  return { first: days[0] ?? null, last: days[days.length - 1] ?? null };
}

/** 「오하늘님, 좋은 오후예요」: the greeting follows the day of the event and the Korean time of day. */
export function homeGreeting(name: string, clock: { date: string; time: string }, event: HomeEventTime, sessions: HomeSession[]): string {
  const { first, last } = eventDays(event, sessions);
  const lastEnd = last ? (sessions.filter((session) => session.date === last).map((session) => session.end || session.start).sort().pop() ?? null) : null;
  const end = event.end && TIME.test(event.end) ? event.end : lastEnd;
  let phrase: string;
  if (first && clock.date < first) phrase = addDays(clock.date, 1) === first ? "내일 만나요" : "곧 만나요";
  else if (last && (clock.date > last || (clock.date === last && end && clock.time >= end))) phrase = "함께해 주셔서 고마워요";
  else {
    const hour = Number(clock.time.slice(0, 2));
    phrase = hour >= 5 && hour < 11 ? "좋은 아침이에요" : hour >= 11 && hour < 17 ? "좋은 오후예요" : "좋은 저녁이에요";
  }
  return name ? `${name}님, ${phrase}` : phrase;
}

export type SpotlightProgram = { id: string; title: string; type?: string };

/** The one card of 「지금 이 순간」. Never more than one; null when nothing is timely. */
export type HomeSpotlight =
  | { kind: "program"; program: SpotlightProgram }
  | { kind: "soon"; session: HomeSession; minutes: number }
  | { kind: "later"; when: string; title: string; place: string };

const SOON_WINDOW_MINUTES = 10;

/**
 * Priority: an open program (the attendee can act now) > a session starting within ten minutes >
 * before the event (or between its days) the next start. During a running session nothing shows
 * here: the status line under the greeting names it.
 */
export function homeSpotlight(input: {
  clock: { date: string; time: string };
  sessions: HomeSession[];
  openProgram: SpotlightProgram | null;
  event: HomeEventTime;
}): HomeSpotlight | null {
  const { clock, sessions, openProgram, event } = input;
  if (openProgram) return { kind: "program", program: openProgram };
  const now = minutesOf(clock.time);
  const soon = sessions.find((session) => session.date === clock.date && minutesOf(session.start) > now && minutesOf(session.start) - now <= SOON_WINDOW_MINUTES);
  if (soon) return { kind: "soon", session: soon, minutes: minutesOf(soon.start) - now };
  const when = (date: string, time: string) => {
    const day = date === clock.date ? "오늘" : date === addDays(clock.date, 1) ? "내일" : sessionDayLabel(date);
    return time ? `${day} ${time}` : day;
  };
  const { first } = eventDays(event, sessions);
  const startedToday = sessions.some((session) => session.date === clock.date && session.start <= clock.time);
  const laterToday = sessions.find((session) => session.date === clock.date && session.start > clock.time);
  // Between two sessions of the day only the ten-minute window speaks; once the day is over (or before
  // it begins) the next start does. With no schedule, the event's own start.
  if (startedToday && laterToday) return null;
  const next = laterToday ?? sessions.find((session) => session.date > clock.date);
  if (next) return { kind: "later", when: when(next.date, next.start), title: next.title, place: next.place };
  if (!sessions.length && first && (clock.date < first || (clock.date === first && event.start && TIME.test(event.start) && clock.time < event.start))) {
    return { kind: "later", when: when(first, event.start && TIME.test(event.start) ? event.start : ""), title: "행사가 시작돼요", place: "" };
  }
  return null;
}

/** Whether the event is running now (its days, from its start): the welcome folds to one line then. */
export function eventRunning(clock: { date: string; time: string }, event: HomeEventTime, sessions: HomeSession[]): boolean {
  const { first, last } = eventDays(event, sessions);
  if (!first || !last || clock.date < first || clock.date > last) return false;
  const start = clock.date === first ? (sessions.find((session) => session.date === first)?.start ?? (event.start && TIME.test(event.start) ? event.start : "00:00")) : "00:00";
  const end = event.end && TIME.test(event.end) ? event.end : null;
  if (clock.date === last && end && clock.time >= end) return false;
  return clock.time >= start;
}

/** Before the event's first day, on its days, or after it ended (the last day's end passed). */
export function eventPhase(clock: { date: string; time: string }, event: HomeEventTime, sessions: HomeSession[]): "before" | "during" | "after" | null {
  // The operator ended the event: from then on the clock no longer decides (no D-day, no 「행사 진행 중」).
  if (event.ended) return "after";
  const { first, last } = eventDays(event, sessions);
  if (!first || !last) return null;
  if (clock.date < first) return "before";
  const lastEnd = sessions.filter((session) => session.date === last).map((session) => session.end || session.start).sort().pop() ?? null;
  const end = event.end && TIME.test(event.end) ? event.end : lastEnd;
  if (clock.date > last || (clock.date === last && end && clock.time >= end)) {
    // Events run late and the closing draw often comes after the planned end: while the console runs the event,
    // the clock alone never ends it here. On a later day nothing is sure, so the plain date · place line stays.
    if (event.live) return clock.date === last ? "during" : null;
    return "after";
  }
  return "during";
}

// ---- 홈 「지금」 줄 (2026-12-10): the date · place line under the keyvisual says what matters at this moment ----

/** The lead word (accent, bold) and the rest of the home's guide line. */
export type HomeGuideLine = { lead: string | null; text: string; tone: "plain" | "now" | "done" };

function dayGap(from: string, to: string): number {
  const at = (date: string) => { const [y, m, d] = date.split("-").map(Number); return Date.UTC(y, m - 1, d); };
  return Math.round((at(to) - at(from)) / 86400000);
}

/**
 * Short on purpose (owner 2026-12-10 「너무 글이 많아」): one bold word and at most one fact.
 * Before: 「D-3 12월 9일 (수)」, 「내일 09:00 시작」. On the day: 「오늘 09:00 시작」, 「지금 <세션>」,
 * 「14:50 <다음 세션>」. After: 「행사 종료」 (never while the console still runs the event). Without a clock or a
 * date the plain date · place line stays.
 */
export function homeGuideLine(clock: { date: string; time: string } | null, event: HomeEventTime, sessions: HomeSession[], venue: string): HomeGuideLine {
  const join = (...parts: string[]) => parts.map((part) => part.trim()).filter(Boolean).join(" · ");
  const plain: HomeGuideLine = { lead: null, text: join(event.date && DATE.test(event.date) ? sessionDayLabel(event.date) : "", venue) || "일정 · 장소", tone: "plain" };
  if (!clock) return plain;
  const phase = eventPhase(clock, event, sessions);
  if (!phase) return plain;
  if (phase === "after") return { lead: "행사 종료", text: "", tone: "done" };
  const { first } = eventDays(event, sessions);
  // The event's own start on its date (doors open), otherwise that day's first session.
  const startOf = (date: string) => (date === event.date && event.start && TIME.test(event.start) ? event.start : sessions.find((session) => session.date === date)?.start ?? "");
  if (phase === "before" && first) {
    const gap = dayGap(clock.date, first);
    const start = startOf(first);
    return gap === 1
      ? { lead: "내일", text: start ? `${start} 시작` : sessionDayLabel(first), tone: "plain" }
      : { lead: `D-${gap}`, text: sessionDayLabel(first), tone: "plain" };
  }
  const today = startOf(clock.date);
  if (today && clock.time < today) return { lead: "오늘", text: `${today} 시작`, tone: "now" };
  const now = homeNow(sessions, clock);
  if (now?.kind === "live") return { lead: "지금", text: now.current.title, tone: "now" };
  if (now?.kind === "soon") return { lead: now.next.start, text: now.next.title, tone: "now" };
  return { lead: "오늘", text: "행사 진행 중", tone: "now" };
}

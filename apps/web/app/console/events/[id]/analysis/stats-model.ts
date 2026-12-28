// 통계(시안 18)의 순수 모델: 고른 기간의 신청과 입장을 센다. 서버·화면을 부르지 않는다.
// 신청은 취소하지 않은 사람의 신청 시각, 입장은 정정되지 않은 입장 기록이다. 한 칸(시간·날·주·달) 안에서 여러 번 들어온 사람은 한 번만 센다.
// 날짜는 보는 사람의 달력 날짜다.

import { failureLabel, type CheckinHistory } from "../../../../../lib/checkin-export";
import { localDay, peopleOf, readableOf, type HomePeople } from "../home/home-model";
import { actionWord, gateName, gatesOf } from "../operations/gate-model";
import { dayWords } from "../settings/setup-model";

type Loose = Record<string, unknown>;
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const rows = (value: unknown): Loose[] => (Array.isArray(value) ? value : []).filter((item): item is Loose => typeof item === "object" && item !== null && !Array.isArray(item));

export type StatFacts = {
  stage: string; /** 행사 날과 시간. */ date: string; start: string; end: string;
  people: HomePeople; /** 신청 시각. */ applications: number[]; /** 입장 시각과 사람. */ entries: Array<{ at: number; who: string }>;
};
/** 참가자나 출입 기록을 다 읽지 못했으면 null. 덜 읽은 숫자를 보이지 않는다. */
export function statFactsOf(event: Loose, workspace: Loose): StatFacts | null {
  const readable = readableOf(workspace);
  if (!readable.people || !readable.checks) return null;
  const people = rows(workspace.participants);
  // 행사 홈의 숫자(peopleOf)와 같은 사람들을 센다: 신청 상태가 취소인 사람만 뺀다.
  const gone = new Set(people.filter((person) => text(person.status).toUpperCase() === "CANCELLED").map((person) => text(person.id)));
  return {
    stage: text(event.stage).toUpperCase(), date: text(event.date), start: text(event.start), end: text(event.end), people: peopleOf(workspace),
    applications: people.filter((person) => !gone.has(text(person.id))).map((person) => Date.parse(text(person.createdAt))).filter(Number.isFinite),
    entries: rows(workspace.checks)
      .filter((check) => check.action === "IN" && check.corrected !== true && !gone.has(text(check.participantId)))
      .map((check) => ({ at: Date.parse(text(check.at)), who: text(check.participantId) || text(check.id) }))
      .filter((entry) => Number.isFinite(entry.at)),
  };
}

// ---- 기간 ----
export type Round = "today" | "yesterday" | "last7" | "all" | "custom";
export const ROUNDS: ReadonlyArray<{ key: Round; label: string }> = [
  { key: "today", label: "오늘" }, { key: "yesterday", label: "어제" }, { key: "last7", label: "최근 7일" }, { key: "all", label: "행사 전체" }, { key: "custom", label: "직접 선택" },
];
/** 첫날과 끝날(그날까지 포함). */
export type Span = { from: string; to: string };

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
/** 그 날짜의 자정(보는 사람의 달력). 없는 날짜면 null. */
function midnight(day: string): Date | null {
  const found = DAY.exec(day);
  if (!found) return null;
  const at = new Date(Number(found[1]), Number(found[2]) - 1, Number(found[3]));
  return localDay(at) === day ? at : null;
}
function shift(day: string, by: number): string {
  const at = midnight(day) as Date;
  at.setDate(at.getDate() + by);
  return localDay(at);
}
export const daysIn = (span: Span): number => Math.round(((midnight(span.to) as Date).getTime() - (midnight(span.from) as Date).getTime()) / 86_400_000) + 1;

/** 직접 고른 기간의 잘못. 없으면 빈 글자. */
export function spanProblem(span: Span): string {
  if (!midnight(span.from)) return "시작하는 날을 골라 주세요.";
  if (!midnight(span.to)) return "끝나는 날을 골라 주세요.";
  return span.from > span.to ? "끝나는 날이 시작하는 날보다 빠릅니다." : "";
}

/** 행사 전체는 첫 신청부터 행사 날(그 뒤에 기록이 있으면 그날)까지다. 아직 오지 않은 행사는 오늘까지 본다. */
export function roundSpan(round: Exclude<Round, "custom">, facts: StatFacts, now: Date): Span {
  const today = localDay(now);
  if (round === "today") return { from: today, to: today };
  if (round === "yesterday") return { from: shift(today, -1), to: shift(today, -1) };
  if (round === "last7") return { from: shift(today, -6), to: today };
  const held = midnight(facts.date) && facts.date <= today ? facts.date : "";
  const known = [...facts.applications, ...facts.entries.map((entry) => entry.at)].map((at) => localDay(new Date(at)));
  if (held) known.push(held);
  if (!known.length) return { from: today, to: today };
  known.sort();
  const last = known[known.length - 1];
  return { from: known[0], to: held || last > today ? last : today };
}

/** 「12월 16일 – 12월 23일」, 하루면 「12월 23일 (수)」. 올해가 아니거나 해를 넘기면 해도 적는다. */
export function spanWords(span: Span, now: Date): string {
  const year = String(now.getFullYear());
  const withYear = !span.from.startsWith(year) || !span.to.startsWith(year);
  if (span.from === span.to) return dayWords(span.from, withYear);
  return [span.from, span.to].map((day) => dayWords(day, withYear).replace(/ \(.\)$/, "")).join(" – ");
}

/** 기간의 첫 순간과 끝 순간. 서버에 기록을 달라고 할 때 쓴다. */
export function spanMoments(span: Span): { from: string; to: string } {
  return { from: (midnight(span.from) as Date).toISOString(), to: new Date((midnight(shift(span.to, 1)) as Date).getTime() - 1).toISOString() };
}

// ---- 셈 ----
export function countIn(facts: StatFacts, span: Span): { applications: number; entered: number } {
  const from = (midnight(span.from) as Date).getTime();
  const until = (midnight(shift(span.to, 1)) as Date).getTime();
  const inside = (at: number) => at >= from && at < until;
  return { applications: facts.applications.filter(inside).length, entered: new Set(facts.entries.filter((entry) => inside(entry.at)).map((entry) => entry.who)).size };
}

/** 바로 앞의 같은 길이 기간과 그 이름(「어제」 「그 앞 7일」). 행사 전체에는 견줄 앞 기간이 없다. */
export function spanBefore(round: Round, span: Span): { span: Span; name: string } | null {
  if (round === "all") return null;
  const days = daysIn(span);
  const name = round === "today" ? "어제" : round === "yesterday" ? "그제" : days === 1 ? "전날" : `그 앞 ${days}일`;
  return { span: { from: shift(span.from, -days), to: shift(span.from, -1) }, name };
}

// ---- 막대 ----
export type StatColumn = {
  key: string; /** 막대 아래의 짧은 글. */ tick: string; /** 온전한 이름. */ name: string; applications: number; entered: number;
  /** 누르면 볼 기간. 시간 칸은 더 나누지 않는다. */ span: Span | null;
};
export type StatUnit = "hour" | "day" | "week" | "month";
export const UNIT_TITLE: Record<StatUnit, string> = { hour: "시간대별 신청·입장", day: "날짜별 신청·입장", week: "주별 신청·입장", month: "월별 신청·입장" };
const MOST_DAYS = 31;
const MOST_WEEKS = 31;
const FEWEST_HOURS = 8;

/** 하루면 시간대별, 한 달까지는 날짜별, 더 길면 주별·월별로 묶는다. 어느 날도 빠뜨리지 않는다. */
export function columnsOf(facts: StatFacts, span: Span): { unit: StatUnit; columns: StatColumn[] } {
  const days = daysIn(span);
  if (days === 1) return { unit: "hour", columns: hoursOf(facts, span.from) };
  const unit = days <= MOST_DAYS ? "day" : days <= MOST_WEEKS * 7 ? "week" : "month";
  const columns: StatColumn[] = [];
  const place = new Map<string, number>();
  for (let from = span.from; from <= span.to;) {
    const at = midnight(from) as Date;
    const end = unit === "day" ? from : unit === "week" ? shift(from, 6 - ((at.getDay() + 6) % 7)) : localDay(new Date(at.getFullYear(), at.getMonth() + 1, 0));
    const to = end > span.to ? span.to : end;
    for (let day = from; day <= to; day = shift(day, 1)) place.set(day, columns.length);
    const [, month, date] = from.split("-").map(Number);
    columns.push({ key: from, tick: unit === "month" ? `${month}월` : `${month}/${date}`, name: unit === "month" ? `${at.getFullYear()}년 ${month}월` : spanWords({ from, to }, at), applications: 0, entered: 0, span: { from, to } });
    from = shift(to, 1);
  }
  for (const time of facts.applications) {
    const index = place.get(localDay(new Date(time)));
    if (index !== undefined) columns[index].applications += 1;
  }
  const seen = new Set<string>();
  for (const entry of facts.entries) {
    const index = place.get(localDay(new Date(entry.at)));
    if (index === undefined || seen.has(`${index} ${entry.who}`)) continue;
    seen.add(`${index} ${entry.who}`);
    columns[index].entered += 1;
  }
  return { unit, columns };
}

/** 하루를 시간으로 나눈다. 입장은 그날 처음 들어온 시각에 센다. 행사 날은 행사 시간을 다 보이고, 적어도 여덟 칸을 둔다. */
function hoursOf(facts: StatFacts, day: string): StatColumn[] {
  const applications = new Array<number>(24).fill(0);
  const entered = new Array<number>(24).fill(0);
  for (const time of facts.applications) if (localDay(new Date(time)) === day) applications[new Date(time).getHours()] += 1;
  const first = new Map<string, number>();
  for (const { at, who } of facts.entries) if (localDay(new Date(at)) === day && at < (first.get(who) ?? Infinity)) first.set(who, at);
  for (const time of first.values()) entered[new Date(time).getHours()] += 1;
  const clock = (value: string) => (/^\d{2}:\d{2}$/.test(value) ? Number(value.slice(0, 2)) : null);
  const held = facts.date === day ? [clock(facts.start), clock(facts.end)].filter((hour): hour is number => hour !== null) : [];
  const busy = applications.flatMap((count, hour) => (count > 0 || entered[hour] > 0 ? [hour] : []));
  const used = [...held, ...busy];
  let from = used.length ? Math.min(...used) : 9;
  let to = used.length ? Math.max(...used) : 18;
  while (to - from + 1 < FEWEST_HOURS) {
    if (to < 23) to += 1;
    if (to - from + 1 < FEWEST_HOURS && from > 0) from -= 1;
  }
  return Array.from({ length: to - from + 1 }, (_, index) => ({ key: `${day} ${from + index}`, tick: `${from + index}시`, name: `${from + index}시`, applications: applications[from + index], entered: entered[from + index], span: null }));
}

/** 눈금의 꼭대기: 1·2·4·5·10의 배수. */
export function niceTop(value: number): number {
  if (value <= 4) return Math.max(1, Math.ceil(value));
  const size = 10 ** Math.floor(Math.log10(value));
  return ([1, 2, 4, 5].find((step) => value <= step * size) ?? 10) * size;
}

// ---- 출입 기록 내려받기 ----
/** 무엇을 받을지. 값은 서버에 보내는 조건이다. */
export type EntryPick = { key: string; title: string; note?: string; gone?: boolean; action?: "IN" | "OUT"; deskId?: string };
/** 모두 · 입장만 · 퇴장만 · 출입구마다. 지운 출입구도 기록이 있으면 고를 수 있다. 고를 것이 하나뿐이면 묻지 않는다. */
export function entryPicks(workspace: Loose): EntryPick[] {
  const gates = gatesOf(workspace);
  const checks = rows(workspace.checks);
  const known = new Set(gates.map((gate) => gate.id));
  const gone = new Map<string, string>();
  for (const check of checks) {
    const id = text(check.deskId);
    if (id && !known.has(id) && !gone.get(id)) gone.set(id, text(check.deskName));
  }
  const both = checks.some((check) => check.action === "OUT") || gates.some((gate) => gate.action === "OUT");
  const places: EntryPick[] = [
    ...gates.map((gate): EntryPick => ({ key: gate.id, title: gateName(gate), note: `${actionWord(gate.action)} 출입구`, deskId: gate.id })),
    ...[...gone].map(([id, name]): EntryPick => ({ key: id, title: name || "이름 없는 출입구", note: "지운 출입구", gone: true, deskId: id })),
  ];
  return [
    { key: "all", title: "모두", note: "들어오고 나간 기록 전부" },
    ...(both ? [{ key: "IN", title: "입장 기록만", action: "IN" as const }, { key: "OUT", title: "퇴장 기록만", action: "OUT" as const }] : []),
    ...(places.length > 1 ? places : []),
  ];
}
export function entryQuery(pick: EntryPick, span: Span): string {
  const { from, to } = spanMoments(span);
  return new URLSearchParams({ from, to, ...(pick.deskId ? { deskId: pick.deskId } : {}), ...(pick.action ? { action: pick.action } : {}) }).toString();
}
/** 처리되지 못한 스캔을 까닭마다 센다: 「이미 입장 2건 · 티켓 없음 1건」. */
export function refusedWords(history: CheckinHistory): { count: number; words: string } {
  const counts = new Map<string, number>();
  for (const row of history.rows) if (row.result !== "SUCCESS") counts.set(failureLabel(row.resultCode), (counts.get(failureLabel(row.resultCode)) ?? 0) + 1);
  const sorted = [...counts].sort((a, b) => b[1] - a[1]);
  return { count: sorted.reduce((sum, [, count]) => sum + count, 0), words: sorted.map(([name, count]) => `${name} ${count}건`).join(" · ") };
}

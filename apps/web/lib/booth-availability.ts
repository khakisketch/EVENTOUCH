type BoothAvailability = {
  status: string;
  startsAt?: string | null;
  endsAt?: string | null;
  capacity?: number;
  used?: number;
};

// Keep this validation in step with the server's boothScheduleTime. A local
// timestamp without an offset has no stable meaning across browsers.
export function boothScheduleTime(value: string | null | undefined): number | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string") return Number.NaN;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?(Z|[+-]\d{2}:?\d{2})$/i.exec(value);
  if (!match) return Number.NaN;
  const [, yearText, monthText, dayText, hourText, minuteText, secondText] = match;
  const offset = match[8];
  if (offset.toUpperCase() !== "Z") {
    const digits = offset.slice(1).replace(":", "");
    const hours = Number(digits.slice(0, 2)), minutes = Number(digits.slice(2));
    if (hours > 14 || minutes > 59 || (hours === 14 && minutes !== 0)) return Number.NaN;
  }
  const year = Number(yearText), month = Number(monthText), day = Number(dayText);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (month < 1 || month > 12 || day < 1 || day > days[month - 1] ||
      Number(hourText) > 23 || Number(minuteText) > 59 || (secondText && Number(secondText) > 59)) return Number.NaN;
  return Date.parse(value);
}

const BOOTH_TIME_FORMAT = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul", year: "numeric", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
export function formatBoothScheduleTime(value: string): string {
  const instant = boothScheduleTime(value);
  if (instant === null) return "미설정";
  if (!Number.isFinite(instant)) return "시간 확인 필요";
  return `${BOOTH_TIME_FORMAT.format(instant)} (한국 시간)`;
}

export function boothOperatingStatus(booth: BoothAvailability, now: number | null = Date.now(), uncertaintyMs = 0) {
  const startsAt = boothScheduleTime(booth.startsAt);
  const endsAt = boothScheduleTime(booth.endsAt);
  if (booth.status === "CLOSED") return "운영 종료";
  if (booth.status === "WAITING") return startsAt !== null && now !== null && now + uncertaintyMs < startsAt ? "운영 예정" : "운영 대기";
  if (booth.status !== "OPEN") return "상태 확인 필요";
  if ((startsAt !== null && !Number.isFinite(startsAt)) || (endsAt !== null && !Number.isFinite(endsAt)) ||
      (startsAt !== null && endsAt !== null && startsAt >= endsAt)) return "운영 시간 확인 필요";
  if (now !== null && startsAt !== null && now + uncertaintyMs < startsAt) return "운영 예정";
  if (now !== null && endsAt !== null && now - uncertaintyMs > endsAt) return "운영 종료";
  const capacity = Number(booth.capacity) || 0;
  if (capacity > 0 && Number(booth.used || 0) >= capacity) return "수량 소진";
  if ((startsAt !== null || endsAt !== null) && (now === null ||
      (startsAt !== null && now - uncertaintyMs < startsAt) ||
      (endsAt !== null && now + uncertaintyMs > endsAt))) return "인증 시 시간 확인";
  return "운영 중";
}

// 부스 운영시간 한 줄 (스탬프 보드). 관리자가 저장한 startsAt/endsAt만 읽고 새 값을 만들지 않는다.
// segments는 좁은 칸에서 줄바꿈이 일어날 수 있는 자리만 나눈 조각이다(조각 안에서는 줄을 바꾸지 않는다).
// note는 배지만으로 알 수 없는 이유를 덧붙인다. 같은 「대기중」 배지를 쓰는 시작 전(운영 예정)과 운영자가 멈춘 대기(운영 대기)를
// 가르고, 「종료」 배지 중 시간이 아닌 이유(운영자 종료·수량 소진)를 말한다. 배지가 쓰는 운영 상태(status)에서만 만든다.
export type BoothHoursLine = { kind: "always" | "range" | "invalid"; segments: string[]; text: string; note: string | null; spoken: string };

const KST_PARTS = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
function kstParts(instant: number) {
  const parts: Record<string, string> = {};
  for (const part of KST_PARTS.formatToParts(instant)) parts[part.type] = part.value;
  const month = Number(parts.month), day = Number(parts.day);
  return { date: `${month}/${day}`, spokenDate: `${month}월 ${day}일`, time: `${parts.hour}:${parts.minute}` };
}

// `status` is the operating status the badge shows (boothOperatingStatus, or 「상태 확인 필요」 while the board is being
// re-checked); the note follows it, so a badge that says 확인중 never carries a note.
export function boothHoursLine(
  booth: BoothAvailability, now: number | null = Date.now(), uncertaintyMs = 0,
  status: string = boothOperatingStatus(booth, now, uncertaintyMs),
): BoothHoursLine {
  const startsAt = boothScheduleTime(booth.startsAt);
  const endsAt = boothScheduleTime(booth.endsAt);
  const make = (kind: BoothHoursLine["kind"], segments: string[], note: string | null, spokenHours: string): BoothHoursLine => ({
    kind, segments, text: segments.join(" "), note, spoken: `${spokenHours}${note ? `, ${note}` : ""}`,
  });
  let note: string | null = null;
  if (status === "운영 예정") note = "운영 시작 전";
  else if (status === "운영 종료") note = booth.status === "CLOSED" ? "운영 종료" : null;
  else if (status === "수량 소진") note = "수량 소진";
  else if (status === "운영 대기") {
    // 운영 대기 = WAITING 상태이면서 시작 시각이 지났거나 시작 시각이 없다. 끝난 시간이 먼저, 그다음 시계가 아닌
    // 이미 받은 인증 수(used)로 멈춘 부스(일시 중단)와 아직 열지 않은 부스(운영 준비 중)를 가른다.
    const started = startsAt === null || !Number.isFinite(startsAt);
    if (endsAt !== null && Number.isFinite(endsAt) && now !== null && now - uncertaintyMs > endsAt) note = "운영 시간 지남";
    else if (started || (now !== null && now - uncertaintyMs >= (startsAt as number))) note = Number(booth.used || 0) > 0 ? "일시 중단" : "운영 준비 중";
    else note = "시작 전 또는 일시 중단";
  }
  const hasStart = startsAt !== null, hasEnd = endsAt !== null;
  if (!hasStart && !hasEnd) return make("always", ["상시운영"], note, "운영시간 상시운영");
  if ((hasStart && !Number.isFinite(startsAt)) || (hasEnd && !Number.isFinite(endsAt)) ||
      (hasStart && hasEnd && (startsAt as number) >= (endsAt as number))) {
    return make("invalid", ["시간 확인 필요"], note, "운영시간 확인 필요");
  }
  const today = kstParts(now ?? Date.now()).date;
  const start = hasStart ? kstParts(startsAt as number) : null;
  const end = hasEnd ? kstParts(endsAt as number) : null;
  if (start && end) {
    if (start.date !== end.date) {
      return make("range", [`${start.date} ${start.time}~`, `${end.date} ${end.time}`], note,
        `운영시간 ${start.spokenDate} ${start.time}부터 ${end.spokenDate} ${end.time}까지`);
    }
    const range = `${start.time}~${end.time}`;
    return make("range", start.date === today ? [range] : [start.date, range], note,
      `운영시간 ${start.date === today ? "" : `${start.spokenDate} `}${start.time}부터 ${end.time}까지`);
  }
  const one = (start ?? end)!;
  const word = start ? "부터" : "까지";
  return make("range", one.date === today ? [`${one.time}${word}`] : [one.date, `${one.time}${word}`], note,
    `운영시간 ${one.date === today ? "" : `${one.spokenDate} `}${one.time}${word}`);
}

// An uncertain clock must never prevent trying the server-authoritative
// command; invalid schedules and explicitly closed booths remain blocked.
export function boothCanAttempt(status: string | null): boolean {
  return status === "운영 중" || status === "인증 시 시간 확인";
}

export function isBoothContextChanged(code: unknown) {
  return code === "BOOTH_MODE_CHANGED" || code === "BOOTH_UNAVAILABLE";
}

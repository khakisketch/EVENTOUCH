// 목록에 적는 시각(한국 시간). 오늘 일은 시각만 「10:42」, 다른 날은 「12월 27일 10:42」. 읽을 수 없으면 빈 글자.

const PARTS = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

export function whenWords(at: string, now: Date | number = Date.now()): string {
  const time = Date.parse(at);
  if (!Number.isFinite(time)) return "";
  const read = (value: Date | number) => Object.fromEntries(PARTS.formatToParts(value).map((part) => [part.type, part.value]));
  const then = read(time);
  const today = read(now);
  const clock = `${then.hour}:${then.minute}`;
  return then.year === today.year && then.month === today.month && then.day === today.day ? clock : `${Number(then.month)}월 ${Number(then.day)}일 ${clock}`;
}

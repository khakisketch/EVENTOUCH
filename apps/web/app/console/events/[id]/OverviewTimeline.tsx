import { useEffect, useRef, useState, type CSSProperties } from "react";
import { layoutLanes, MIN_BLOCK_PERCENT, TRACK_PX } from "./overview-timeline-lanes";
import styles from "./overview-timeline.module.css";

/*
 * 운영 현황 일정 (owner 2026-11-27): 글자 목록 대신 행사일마다 시간 막대 하나.
 * 프로그램은 실제 시간 길이만큼 놓이고, 행사 운영 시간은 점선, 오늘이면 지금 시각 선이 지난다.
 * 폰에서는 같은 마크업이 시간순 목록으로 바뀐다. 상태는 브라우저 시계로만 표시한다.
 * 병렬 세션 (owner 2026-11-28): 시작 시각순으로 첫 빈 레인에 놓아 겹쳐도 가리지 않고(overview-timeline-lanes.ts),
 * 제목이 잘릴 폭의 블록은 오른쪽에 「제목 + 시간」 캡션을 쓴다. 겹침이 없는 날은 예전과 같은 한 줄 높이다.
 */
export type TimelineProgram = { id: string; title: string; date: string; start: string; end: string; place: string };

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const WEEKDAY = new Intl.DateTimeFormat("ko-KR", { weekday: "short" });
const MAX_DAYS = 4;

function minutes(value: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  return hour > 23 || minute > 59 ? null : hour * 60 + minute;
}

/** One order for "next" and for the list rows: date, then start, then title (untimed last), so both name the same program. */
export function compareProgramTime(a: TimelineProgram, b: TimelineProgram): number {
  return a.date.localeCompare(b.date) || (minutes(a.start) ?? 24 * 60) - (minutes(b.start) ?? 24 * 60) || a.title.localeCompare(b.title, "ko");
}

function dateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function clock(total: number): string {
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

function dayLabel(day: string, today: string): { name: string; sub: string } {
  const [y, m, d] = day.split("-").map(Number);
  const target = new Date(y, m - 1, d);
  const base = new Date(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1, Number(today.slice(8, 10)));
  const distance = Math.round((target.getTime() - base.getTime()) / 86_400_000);
  const weekday = WEEKDAY.format(target);
  const dday = distance === 0 ? "" : distance > 0 ? ` · D-${distance}` : ` · D+${-distance}`;
  return { name: distance === 0 ? "오늘" : `${m}.${d}`, sub: distance === 0 ? `${m}.${d} ${weekday}` : `${weekday}${dday}` };
}

/** Days to draw: the event day plus other program days from today on, oldest first. */
export function timelineDays(programs: TimelineProgram[], eventDate: string, now: Date): { days: string[]; hidden: number } {
  const today = dateKey(now);
  const all = [...new Set(programs.map((program) => program.date).filter((date) => DATE_RE.test(date)))]
    .filter((date) => date === eventDate || date >= today)
    .sort();
  return { days: all.slice(0, MAX_DAYS), hidden: Math.max(0, all.length - MAX_DAYS) };
}

export type TimelineNow =
  | { kind: "running"; titles: string[]; detail: string }
  | { kind: "next"; title: string; detail: string };

/** What is on now (today) or comes next, from the same days the bars draw. Null when nothing is timed. */
export function timelineNow(programs: TimelineProgram[], eventDate: string, now: Date): TimelineNow | null {
  const today = dateKey(now);
  const nowMinute = now.getHours() * 60 + now.getMinutes();
  const { days } = timelineDays(programs, eventDate, now);
  const ordered = programs
    .filter((program) => days.includes(program.date) && minutes(program.start) !== null)
    .sort(compareProgramTime);
  const endOf = (program: TimelineProgram) => {
    const start = minutes(program.start) as number;
    const end = minutes(program.end);
    return end !== null && end > start ? end : start + 30;
  };
  const running = ordered.filter((program) => program.date === today && (minutes(program.start) as number) <= nowMinute && nowMinute <= endOf(program));
  if (running.length) {
    return {
      kind: "running",
      titles: running.map((program) => program.title),
      detail: running.length > 1
        ? `남은 시간 ${running.map((program) => `${endOf(program) - nowMinute}분`).join(" · ")}`
        : [running[0].place, `${endOf(running[0]) - nowMinute}분 남음`].filter(Boolean).join(" · "),
    };
  }
  const upcoming = ordered.find((program) => program.date > today || (program.date === today && (minutes(program.start) as number) > nowMinute));
  if (!upcoming) return null;
  const when = `${upcoming.date === today ? "오늘" : dayLabel(upcoming.date, today).name} ${upcoming.start}`;
  return { kind: "next", title: upcoming.title, detail: [when, upcoming.place].filter(Boolean).join(" · ") };
}

/**
 * The schedule's "what is on / what is next" line. Running (today only) keeps its tinted head line;
 * next (G3, 2026-12-02) is a plain line under the head that starts with the time: "다음 · 10:00 개회 · 대강당".
 */
export function OverviewTimelineNow({ summary }: { summary: TimelineNow }) {
  if (summary.kind === "next") {
    const [when, ...place] = summary.detail.split(" · ");
    return <p className={styles.nextLine}><span>다음</span> · <strong>{when.replace(/^오늘 /, "")} {summary.title}</strong>{place.length ? ` · ${place.join(" · ")}` : ""}</p>;
  }
  return (
    <span className={styles.nowLine}>
      <strong>{summary.titles.length > 1 ? `진행 중 ${summary.titles.length}개` : "진행 중"}</strong>
      <span aria-live="polite">{summary.titles.join(" · ")}</span>
      <small>{summary.detail}</small>
    </span>
  );
}

/**
 * Not today (G1, 2026-12-02): before or after the event day, or live on a distant event day, the bar has nothing to
 * say, so each program day is a dated list: "12.12 토 · D-10", then time, title and place per row; only the next
 * row is heavy. Phones use this same list. Nothing registered is dropped (the day cap and its note stay), and
 * programs without a time are rows too.
 */
function ScheduleList({ programs, days, today, hidden }: { programs: TimelineProgram[]; days: string[]; today: string; hidden: number }) {
  const rowsOf = (day: string) => programs.filter((program) => program.date === day).sort(compareProgramTime);
  // Same pick as timelineNow: the first timed program after today (a list never has a program today).
  const next = days.flatMap(rowsOf).find((program) => minutes(program.start) !== null && program.date > today);
  return (
    <div className={styles.list}>
      {days.map((day) => {
        const label = dayLabel(day, today);
        const rows = rowsOf(day);
        return (
          <section className={styles.listDay} key={day}>
            <h3 className={styles.listHead}>{label.name} {label.sub}</h3>
            <ol aria-label={`${label.name} 일정 ${rows.length}개`}>
              {rows.map((program) => (
                <li key={program.id} className={styles.listRow} data-next={program === next ? "" : undefined} data-past={day < today ? "" : undefined}>
                  <time>{minutes(program.start) === null ? "시간 미정" : program.end ? `${program.start}–${program.end}` : program.start}</time>
                  <strong>{program.title}</strong>
                  {program.place ? <span>{program.place}</span> : null}
                </li>
              ))}
            </ol>
          </section>
        );
      })}
      {hidden ? <p className={styles.note}>다른 행사일 {hidden}일 더 있음</p> : null}
    </div>
  );
}

export default function OverviewTimeline({ programs, eventDate, eventStart, eventEnd, now }: {
  programs: TimelineProgram[]; eventDate: string; eventStart: string; eventEnd: string; now: Date;
}) {
  const today = dateKey(now);
  const nowMinute = now.getHours() * 60 + now.getMinutes();
  const { days, hidden } = timelineDays(programs, eventDate, now);
  const asList = !days.includes(today);
  // 레인 계산은 막대의 실제 폭으로 한다. 측정 전(첫 그림)에는 가장 좁은 데스크톱 폭으로 어림해 글자가 덮이지 않게 한다.
  const rootRef = useRef<HTMLDivElement>(null);
  const [trackPx, setTrackPx] = useState(TRACK_PX);
  useEffect(() => {
    const track = rootRef.current?.querySelector<HTMLElement>("[data-track]");
    if (!track || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const width = Math.round(track.getBoundingClientRect().width);
      if (width > 0) setTrackPx((current) => (Math.abs(current - width) >= 8 ? width : current));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(track);
    return () => observer.disconnect();
  }, [programs.length, asList]);
  if (asList) return <ScheduleList programs={programs} days={days} today={today} hidden={hidden} />;
  const shown = programs.filter((program) => days.includes(program.date));
  const timed = shown.filter((program) => minutes(program.start) !== null);
  const untimed = shown.filter((program) => minutes(program.start) === null);
  const openStart = minutes(eventStart);
  const openEnd = minutes(eventEnd);

  // Axis: the event hours widened to every program, whole hours, at least four hours.
  const starts = timed.map((program) => minutes(program.start) as number);
  const ends = timed.map((program) => {
    const start = minutes(program.start) as number;
    const end = minutes(program.end);
    return end !== null && end > start ? end : start + 30;
  });
  const lows = [openStart, ...starts].filter((value): value is number => value !== null);
  const highs = [openEnd, ...ends].filter((value): value is number => value !== null);
  const low = Math.floor((lows.length ? Math.min(...lows) : 9 * 60) / 60) * 60;
  let high = Math.min(24 * 60, Math.ceil((highs.length ? Math.max(...highs) : low + 8 * 60) / 60) * 60);
  if (high - low < 4 * 60) high = Math.min(24 * 60, low + 4 * 60);
  const span = high - low;
  const at = (value: number) => `${((value - low) / span) * 100}%`;
  const step = span > 12 * 60 ? 120 : 60;
  const ticks: number[] = [];
  for (let tick = low; tick <= high; tick += step) ticks.push(tick);

  return (
    <div className={styles.timeline} ref={rootRef}>
      <div className={styles.scale} aria-hidden="true">
        <span />
        <div className={styles.ticks} style={{ "--steps": span / step } as CSSProperties}>
          {ticks.map((tick, index) => (
            <span key={tick} style={{ "--left": at(tick) } as CSSProperties} data-edge={index === 0 ? "start" : index === ticks.length - 1 ? "end" : undefined}>
              {index === ticks.length - 1 ? `${tick / 60}시` : String(tick / 60).padStart(2, "0")}
            </span>
          ))}
        </div>
      </div>
      {days.map((day) => {
        const label = dayLabel(day, today);
        const isToday = day === today;
        const rows = timed
          .filter((program) => program.date === day)
          .sort((a, b) => (minutes(a.start) as number) - (minutes(b.start) as number) || a.title.localeCompare(b.title, "ko"));
        const detail = rows.map((program) => {
          const start = minutes(program.start) as number;
          const rawEnd = minutes(program.end);
          const end = rawEnd !== null && rawEnd > start ? rawEnd : start + 30;
          const status = day < today || (isToday && end < nowMinute) ? "done" : isToday && start <= nowMinute && nowMinute <= end ? "current" : "upcoming";
          const time = program.end ? `${program.start}–${program.end}` : program.start;
          const lead = status === "current" ? `진행 중 · ${end - nowMinute}분 남음` : status === "done" ? "끝남" : "";
          return { program, start, end, status, time, lead, meta: [lead, time, program.place].filter(Boolean).join(" · "), caption: [lead, time].filter(Boolean).join(" · ") };
        });
        const layout = layoutLanes(detail.map((row) => ({ id: row.program.id, title: row.program.title, start: row.start, end: row.end, caption: row.caption })), span, low, trackPx);
        const lastEnd = detail.reduce((latest, row) => Math.max(latest, row.end), -1);
        const clearEnd = layout.placements.reduce((latest, place) => Math.max(latest, place.occupiedEnd), lastEnd);
        const showGap = day === eventDate && openEnd !== null && lastEnd >= 0 && openEnd - clearEnd >= 60;
        return (
          <div className={styles.day} key={day}>
            <p className={styles.dayLabel}><strong>{label.name}</strong><span>{label.sub}</span></p>
            <div className={styles.track} data-track="" style={{ "--steps": span / step, "--lanes": layout.lanes } as CSSProperties}>
              {day === eventDate && openStart !== null && openEnd !== null && openEnd > openStart ? (
                <span className={styles.open} style={{ "--left": at(openStart), "--width": `${((openEnd - openStart) / span) * 100}%` } as CSSProperties} aria-hidden="true" />
              ) : null}
              <ol className={styles.blocks} aria-label={`${label.name} 일정 ${rows.length}개${layout.concurrent ? ", 동시 진행 있음" : ""}`}>
                {detail.map((row, index) => {
                  const { program, start, end, status, time } = row;
                  const place = layout.placements[index];
                  const width = Math.max(((end - start) / span) * 100, MIN_BLOCK_PERCENT);
                  const room = Math.max(0, place.side === "left" ? ((start - low) / span) * 100 : 100 - ((place.drawEnd - low) / span) * 100);
                  return (
                    <li key={program.id} className={styles.block} data-status={status} data-slim={place.slim ? place.side : undefined} aria-current={status === "current" ? "step" : undefined}
                      title={`${time} ${program.title}${program.place ? ` · ${program.place}` : ""}`}
                      style={{ "--left": at(start), "--width": `${width}%`, "--lane": place.lane, "--room": room } as CSSProperties}>
                      {place.slim ? (
                        <span className={styles.cap}><strong>{program.title}</strong><span>{row.caption}</span></span>
                      ) : (
                        <>
                          <strong>{program.title}</strong>
                          <span>{row.meta}</span>
                        </>
                      )}
                    </li>
                  );
                })}
              </ol>
              {showGap ? <span className={styles.gap} style={{ "--left": at(clearEnd) } as CSSProperties}>{clock(lastEnd)} 이후 일정 없음</span> : null}
              {isToday && nowMinute >= low && nowMinute <= high ? (
                <span className={styles.now} style={{ "--left": at(nowMinute) } as CSSProperties} aria-hidden="true"><span>{clock(nowMinute)}</span></span>
              ) : null}
            </div>
          </div>
        );
      })}
      {untimed.length || hidden ? (
        <p className={styles.note}>
          {untimed.length ? `시간 미정 ${untimed.length}개 · ${untimed.slice(0, 3).map((program) => program.title).join(", ")}` : ""}
          {untimed.length && hidden ? " · " : ""}
          {hidden ? `다른 행사일 ${hidden}일 더 있음` : ""}
        </p>
      ) : null}
    </div>
  );
}

"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import Link from "../../../ui/ProductLink";
import ConsoleSection from "../../console-ui/ConsoleSection";
import { ClockIcon } from "../../console-ui/ConsoleIcons";
import OverviewTimeline, { compareProgramTime, dateKey, dayLabel, minutes, programEnd, timelineDays, timelineNow, type TimelineProgram } from "./OverviewTimeline";
import styles from "./overview-schedule.module.css";

/*
 * 운영 현황의 일정 (V3.3 V19, 2026-12-02): 날짜 칩 → 시간순 짧은 목록, 시간표 버튼이 기존 시간 막대(OverviewTimeline)를 연다.
 * 칩은 4개까지이고 나머지 날짜는 안내와 링크다(끝난 날도 날짜로 센다). 칩은 하나만 고르는 라디오 묶음이다(방향키, roving tabindex).
 * 현재 띠와 진행 중 표시는 선택한 날짜가 오늘일 때만 그린다. 시간표 보기는 모든 날의 막대·레인·시간 미정을 그린다.
 * 선택 날짜·펼침·시간표 보기는 이 컴포넌트의 상태라서 자동 갱신(새 now)에도 유지된다. 상태는 브라우저 시계로만 표시한다.
 */
const COLLAPSED_ROWS = 4;
const WEEKDAY = new Intl.DateTimeFormat("ko-KR", { weekday: "short" });
const CLOCK = new Intl.DateTimeFormat("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false });

function dayChip(day: string, today: string): { mmdd: string; sub: string } {
  const [y, m, d] = day.split("-").map(Number);
  const target = new Date(y, m - 1, d);
  const base = new Date(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1, Number(today.slice(8, 10)));
  const distance = Math.round((target.getTime() - base.getTime()) / 86_400_000);
  return {
    mmdd: `${String(m).padStart(2, "0")}.${String(d).padStart(2, "0")}`,
    sub: distance === 0 ? "오늘" : distance === 1 ? "내일" : WEEKDAY.format(target),
  };
}

type RowStatus = "done" | "current" | "upcoming";

export default function OverviewSchedule({ programs, eventDate, eventStart, eventEnd, now, title, contentHref }: {
  programs: TimelineProgram[]; eventDate: string; eventStart: string; eventEnd: string; now: Date; title: string; contentHref: string;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [timetable, setTimetable] = useState(false);
  const bodyId = useId();
  const rowsId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const chipRefs = useRef<(HTMLButtonElement | null)[]>([]);
  // Which control had focus: if a refresh removes it (a picked day or the fold button goes away) focus must not fall to the page body.
  const focusedRef = useRef<"chip" | "more" | null>(null);
  const today = dateKey(now);
  const nowMinute = now.getHours() * 60 + now.getMinutes();
  const { days, hidden } = timelineDays(programs, now);
  // The picked day survives a refresh while it is still drawn; otherwise today, then the next day, then the last one.
  const day = picked && days.includes(picked) ? picked
    : days.includes(today) ? today
    : days.find((value) => value > today) ?? days[days.length - 1];
  const dayIndex = day ? days.indexOf(day) : -1;
  const isToday = day === today;
  const summary = timelineNow(programs, eventDate, now);
  const next = programs
    .filter((program) => days.includes(program.date) && minutes(program.start) !== null
      && (program.date > today || (program.date === today && (minutes(program.start) as number) > nowMinute)))
    .sort(compareProgramTime)[0];

  const statusOf = (program: TimelineProgram): RowStatus => {
    if (program.date < today) return "done";
    if (program.date > today || minutes(program.start) === null) return "upcoming";
    const start = minutes(program.start) as number;
    const end = programEnd(program);
    return end < nowMinute ? "done" : start <= nowMinute && nowMinute <= end ? "current" : "upcoming";
  };
  const rows = day ? programs.filter((program) => program.date === day).sort(compareProgramTime) : [];
  // Collapsed: what is still ahead (today hides what is over), at most four; everything is one button away and never dropped.
  const ahead = rows.filter((program) => statusOf(program) !== "done");
  const collapsed = (ahead.length ? ahead : rows.slice(-COLLAPSED_ROWS)).slice(0, COLLAPSED_ROWS);
  const shown = showAll ? rows : collapsed;
  const running = isToday && summary?.kind === "running" ? summary : null;
  const selectedDayLabel = day && !isToday ? dayLabel(day, today).name : "오늘";
  const folded = rows.length > collapsed.length;

  useEffect(() => {
    if (!focusedRef.current || document.activeElement !== document.body) return;
    const root = rootRef.current;
    const target = focusedRef.current === "more"
      ? root?.querySelector<HTMLElement>("button[data-more]") ?? root?.querySelector<HTMLElement>("ol[aria-label]")
      : root?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]');
    target?.focus();
  });
  const track = (kind: "chip" | "more") => ({
    onFocus: () => { focusedRef.current = kind; },
    onBlur: (event: { currentTarget: Element; relatedTarget: EventTarget | null }) => { if (event.relatedTarget || event.currentTarget.isConnected) focusedRef.current = null; },
  });
  const pick = (index: number) => {
    const value = days[(index + days.length) % days.length];
    setPicked(value);
    setShowAll(false);
    chipRefs.current[days.indexOf(value)]?.focus();
  };
  const onChipKey = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const move = event.key === "ArrowRight" || event.key === "ArrowDown" ? index + 1
      : event.key === "ArrowLeft" || event.key === "ArrowUp" ? index - 1
      : event.key === "Home" ? 0 : event.key === "End" ? days.length - 1 : null;
    if (move === null) return;
    event.preventDefault();
    pick(move);
  };

  return (
    <ConsoleSection
      headingId="event-runbook-heading"
      title={title}
      className={styles.schedule}
      action={(
        <div className={styles.actions}>
          {days.length ? (
            <button type="button" className={styles.tableButton} aria-pressed={timetable} aria-controls={bodyId} onClick={() => setTimetable((open) => !open)}>
              <ClockIcon />시간표
            </button>
          ) : null}
          <Link className={styles.manage} href={contentHref}>안내 페이지<span aria-hidden="true">›</span></Link>
        </div>
      )}
    >
      <div id={bodyId} className={styles.body} ref={rootRef}>
        {!days.length ? (
          <p className={styles.empty}>등록된 일정이 없습니다. <Link href={contentHref}>타임테이블에서 일정 추가</Link></p>
        ) : timetable ? (
          <OverviewTimeline programs={programs} eventDate={eventDate} eventStart={eventStart} eventEnd={eventEnd} now={now} bars />
        ) : (
          <>
            <div className={styles.chips} role="radiogroup" aria-label="일정 날짜">
              {days.map((value, index) => {
                const chip = dayChip(value, today);
                const selected = index === dayIndex;
                return (
                  <button key={value} type="button" role="radio" aria-checked={selected} tabIndex={selected ? 0 : -1} className={styles.chip}
                    ref={(node) => { chipRefs.current[index] = node; }} {...track("chip")}
                    onClick={() => pick(index)} onKeyDown={(event) => onChipKey(event, index)}>
                    <strong>{chip.mmdd}</strong><small>{chip.sub}</small>
                  </button>
                );
              })}
            </div>
            {hidden ? <p className={styles.note}>다른 행사일 {hidden}일 더 있음 · <Link href={contentHref}>일정 관리에서 보기</Link></p> : null}
            <div className={styles.liveSlot} aria-live="polite">
              {running ? <p className={styles.band}><i aria-hidden="true" />현재 {CLOCK.format(now)} · {running.titles.length > 1 ? `${running.titles.length}개 일정 진행 중` : "일정 진행 중"}</p> : null}
            </div>
            <ol id={rowsId} tabIndex={-1} className={styles.rows} aria-label={`${selectedDayLabel} 일정 ${rows.length}개`}>
              {shown.map((program) => {
                const status = statusOf(program);
                const timed = minutes(program.start) !== null;
                const left = status === "current" ? `${programEnd(program) - nowMinute}분 남음` : "";
                return (
                  <li key={program.id} className={styles.row} data-status={status} data-next={program === next ? "" : undefined} aria-current={status === "current" ? "step" : undefined}>
                    <time dateTime={timed ? `${program.date}T${program.start}` : undefined}>
                      <strong>{timed ? program.start : "시간 미정"}</strong>
                      {timed && program.end ? <small>– {program.end}</small> : null}
                    </time>
                    <span className={styles.copy}>
                      <strong>{program.title}</strong>
                      {[program.place, left].filter(Boolean).length ? <small>{[program.place, left].filter(Boolean).join(" · ")}</small> : null}
                    </span>
                    {/* 2026-12-21 (codex 시안): every row says where it stands in plain words: 완료 · 진행 중 · 예정 (다음 일정은 「다음」). */}
                    {status === "current" ? <span className={styles.state}>진행 중</span> : status === "done" ? <span className={styles.state} data-quiet="">완료</span> : program === next ? <span className={styles.state} data-quiet="">다음</span> : <span className={styles.state} data-quiet="">예정</span>}
                  </li>
                );
              })}
            </ol>
            {folded ? (
              <button type="button" data-more="" className={styles.more} aria-expanded={showAll} aria-controls={rowsId} {...track("more")} onClick={() => setShowAll((open) => !open)}>
                {showAll ? "간단히 보기" : `${rows.length}개 일정 모두 보기`}
              </button>
            ) : null}
          </>
        )}
      </div>
    </ConsoleSection>
  );
}

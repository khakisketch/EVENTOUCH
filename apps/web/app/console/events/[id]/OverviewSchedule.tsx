"use client";

import { useState } from "react";
import Link from "../../../ui/ProductLink";
import ConsoleSection from "../../console-ui/ConsoleSection";
import { ClockIcon } from "../../console-ui/ConsoleIcons";
import OverviewTimeline, { compareProgramTime, dateKey, dayLabel, minutes, programEnd, timelineDays, timelineNow, type TimelineProgram } from "./OverviewTimeline";
import styles from "./overview-schedule.module.css";

/*
 * 운영 현황의 일정 (V3.3 V19, 2026-12-02): 날짜 칩 → 시간순 짧은 목록, 시간표 버튼이 기존 시간 막대(OverviewTimeline)를 연다.
 * 칩은 4개까지이고 나머지 날짜는 안내와 링크다. 현재 띠와 진행 중 표시는 선택한 날짜가 오늘일 때만 그린다.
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
  const today = dateKey(now);
  const nowMinute = now.getHours() * 60 + now.getMinutes();
  const { days, hidden } = timelineDays(programs, eventDate, now);
  // The picked day survives a refresh while it is still drawn; otherwise today, then the next day, then the last one.
  const day = picked && days.includes(picked) ? picked
    : days.includes(today) ? today
    : days.find((value) => value > today) ?? days[days.length - 1];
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
  const caption = day && !isToday ? dayLabel(day, today) : null;

  return (
    <ConsoleSection
      headingId="event-runbook-heading"
      title={title}
      className={styles.schedule}
      action={(
        <div className={styles.actions}>
          {days.length ? (
            <button type="button" className={styles.tableButton} aria-pressed={timetable} aria-controls="overview-schedule-body" onClick={() => setTimetable((open) => !open)}>
              <ClockIcon />시간표
            </button>
          ) : null}
          <Link className={styles.manage} href={contentHref}>일정 관리<span aria-hidden="true">›</span></Link>
        </div>
      )}
    >
      <div id="overview-schedule-body" className={styles.body}>
        {!days.length ? (
          <p className={styles.empty}>등록된 프로그램이 없습니다. <Link href={contentHref}>일정 추가</Link></p>
        ) : timetable ? (
          <OverviewTimeline programs={programs} eventDate={eventDate} eventStart={eventStart} eventEnd={eventEnd} now={now} />
        ) : (
          <>
            <div className={styles.chips} role="group" aria-label="일정 날짜">
              {days.map((value) => {
                const chip = dayChip(value, today);
                return (
                  <button key={value} type="button" className={styles.chip} aria-pressed={value === day}
                    onClick={() => { setPicked(value); setShowAll(false); }}>
                    <strong>{chip.mmdd}</strong><small>{chip.sub}</small>
                  </button>
                );
              })}
            </div>
            {hidden ? <p className={styles.note}>다른 행사일 {hidden}일 더 있음 · <Link href={contentHref}>일정 관리에서 보기</Link></p> : null}
            {running ? (
              <p className={styles.band}><i aria-hidden="true" />현재 {CLOCK.format(now)} · {running.titles.length > 1 ? `${running.titles.length}개 일정 진행 중` : "일정 진행 중"}</p>
            ) : null}
            {caption ? <p className={styles.caption}>{caption.name} {caption.sub}</p> : null}
            <ol className={styles.rows} aria-label={`${caption ? caption.name : "오늘"} 일정 ${rows.length}개`}>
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
                    {status === "current" ? <span className={styles.state}>진행 중</span> : program === next ? <span className={styles.state} data-quiet="">다음</span> : null}
                  </li>
                );
              })}
            </ol>
            {rows.length > collapsed.length ? (
              <button type="button" className={styles.more} aria-expanded={showAll} onClick={() => setShowAll((open) => !open)}>
                {showAll ? "간단히 보기" : `${rows.length}개 일정 모두 보기`}
              </button>
            ) : null}
          </>
        )}
      </div>
    </ConsoleSection>
  );
}

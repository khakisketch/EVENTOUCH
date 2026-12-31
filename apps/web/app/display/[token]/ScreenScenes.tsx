"use client";

import { useEffect, useState } from "react";
import stageStyles from "../../screen/[slug]/board-stage.module.css";
import { StaleNotice, staleSince } from "../../screen/[slug]/DisplayBoard";
import { CheckIcon, ClockIcon } from "../../console/console-ui/ConsoleIcons";
import { publicEventDate } from "../../../lib/public-event-date";
import type { CheckinItem, Envelope } from "./screen-feed";
import styles from "./screen-scenes.module.css";

// 독립 스크린의 새 장면(환영·입장 현황·체크인 결과·타임테이블). 무대 바탕·머리글·푸터는 기존 전광판의 것을 그대로 쓰고
// (board-stage.module.css의 .dark 와 .display-* 규칙), 크기만 min(vw, vh) 한 단위(--u)로 잡아 가로·세로 화면에서 같은 비율을 낸다.
// 이 장면들은 읽기 전용이다: 버튼도, 운영 조작도, 개인정보 필드도 없다(서버가 보낸 이름·소속만 그린다).

type FrameProps = {
  scene: string;
  dateLabel?: string;
  venueName?: string;
  stale: boolean;
  lastGoodMs: number;
  offsetMs: number;
  children: React.ReactNode;
};

// 길이에 따라 글자 단계를 내린다. 단계는 CSS가 data-tier로 읽는다.
function tierOf(text: string, limits: [number, number, number]): "s" | "m" | "l" | "xl" {
  const length = Array.from(text).length;
  if (length <= limits[0]) return "xl";
  if (length <= limits[1]) return "l";
  if (length <= limits[2]) return "m";
  return "s";
}

function SceneFrame({ scene, dateLabel, venueName, stale, lastGoodMs, offsetMs, children }: FrameProps) {
  const [nowMs, setNowMs] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(id);
  }, []);
  return (
    <section className={`display-board ${stageStyles.dark} ${styles.scene}`} data-scene={scene} aria-live="off">
      <header className="display-header">
        <span className="display-brand">EVENTOUCH</span>
        {stale ? <StaleNotice since={staleSince(lastGoodMs, (nowMs || Date.now()) + offsetMs)}>연결 확인 중 · 마지막 화면입니다</StaleNotice> : null}
        {dateLabel ? <p className="display-date">{dateLabel}</p> : null}
      </header>
      <div className={styles.body}>{children}</div>
      {venueName ? <footer className="display-footer"><span>{venueName}</span></footer> : null}
    </section>
  );
}

// offsetMs: 서버 시계 - 이 기기 시계. lastGoodMs가 서버 시계라 "몇 분째"도 서버 시계로 잰다.
type CommonProps = { stale: boolean; lastGoodMs: number; offsetMs: number };

export function WelcomeScene({ data, stale, lastGoodMs, offsetMs }: CommonProps & { data: NonNullable<Envelope["welcome"]> }) {
  const dateLabel = publicEventDate(data.date)?.label ?? data.date;
  return (
    <SceneFrame scene="welcome" dateLabel={dateLabel} venueName={data.venueName} stale={stale} lastGoodMs={lastGoodMs} offsetMs={offsetMs}>
      <p className={styles.kicker}>환영합니다</p>
      <h1 className={styles.hero} data-tier={tierOf(data.eventName, [12, 22, 40])}>{data.eventName}</h1>
    </SceneFrame>
  );
}

export function QuizWaitScene({ data, stale, lastGoodMs, offsetMs }: CommonProps & { data: NonNullable<Envelope["quizWait"]> }) {
  const dateLabel = publicEventDate(data.date)?.label ?? data.date;
  return (
    <SceneFrame scene="quiz-wait" dateLabel={dateLabel} venueName={data.venueName} stale={stale} lastGoodMs={lastGoodMs} offsetMs={offsetMs}>
      <p className={styles.kicker}>{data.eventName}</p>
      <h1 className={styles.hero} data-tier="l">퀴즈 진행을 기다리고 있습니다</h1>
    </SceneFrame>
  );
}

export function AttendanceScene({ data, stale, lastGoodMs, offsetMs }: CommonProps & { data: NonNullable<Envelope["attendance"]> }) {
  const digits = String(data.inside).length;
  const stats: Array<[string, number]> = [["누적 입장", data.cumulative], ["퇴장", data.exited], ["전체 참가자", data.total]];
  return (
    <SceneFrame scene="attendance" stale={stale} lastGoodMs={lastGoodMs} offsetMs={offsetMs}>
      <h1 className={styles.sceneTitle}>입장 현황</h1>
      <dl className={styles.stats}>
        <div className={styles.statMain}>
          <dt>현재 입장 인원</dt>
          <dd data-digits={digits <= 3 ? "3" : digits === 4 ? "4" : digits === 5 ? "5" : "6"}>{data.inside.toLocaleString("ko-KR")}<small>명</small></dd>
        </div>
        {stats.map(([label, value]) => (
          <div className={styles.stat} key={label}>
            <dt>{label}</dt>
            <dd>{value.toLocaleString("ko-KR")}<small>명</small></dd>
          </div>
        ))}
      </dl>
    </SceneFrame>
  );
}

function checkinHeadline(item: CheckinItem): string {
  const name = item.name ? `${item.name}님` : "";
  if (item.action === "OUT") return name ? `${name}, 안녕히 가세요` : "퇴장이 확인되었습니다";
  if (item.reentry) return name ? `${name}, 다시 오셨네요` : "재입장이 확인되었습니다";
  return name ? `${name}, 환영합니다` : "입장이 확인되었습니다";
}

export function CheckinScene({ data, items, stale, lastGoodMs, offsetMs }: CommonProps & { data: NonNullable<Envelope["checkins"]>; items: CheckinItem[] }) {
  // ALL = 모든 출입구: 이 TV 앞을 지나는 사람이 들어오는지 나가는지 미리 말하지 않는다.
  const asks = data.desk.action === "OUT" ? "퇴장 QR을" : data.desk.action === "IN" ? "입장 QR을" : "티켓 QR을";
  const [first, ...rest] = items;
  return (
    <SceneFrame scene="checkins" stale={stale} lastGoodMs={lastGoodMs} offsetMs={offsetMs}>
      {first ? (
        <>
          <article className={styles.result} key={first.key} data-action={first.action} role="status">
            <span className={styles.resultMark} aria-hidden="true"><CheckIcon /></span>
            <h1 className={styles.resultLine} data-tier={tierOf(checkinHeadline(first), [14, 26, 44])}>{checkinHeadline(first)}</h1>
            {first.company ? <p className={styles.resultCompany}>{first.company}</p> : null}
          </article>
          {rest.length ? (
            <ul className={styles.recent} aria-label="앞선 확인">
              {rest.map((item) => (
                <li key={item.key} data-action={item.action}>
                  <CheckIcon />
                  <span>{checkinHeadline(item)}{item.company ? ` · ${item.company}` : ""}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </>
      ) : (
        <div className={styles.waiting}>
          <span className={styles.resultMark} data-idle="true" aria-hidden="true"><ClockIcon /></span>
          <h1 className={styles.hero} data-tier="l">{asks} 스캐너에 보여 주세요</h1>
          {data.desk.name ? <p className={styles.kicker}>{data.desk.name}</p> : null}
        </div>
      )}
    </SceneFrame>
  );
}

type Session = { id: string; title: string; date: string; start: string; end: string; place: string };

function sessionsOf(program: Array<Record<string, unknown>>): Session[] {
  const text = (value: unknown) => (typeof value === "string" ? value : "");
  return program.flatMap((item) => (typeof item.title === "string"
    ? [{ id: text(item.id), title: item.title, date: text(item.date), start: text(item.start), end: text(item.end), place: text(item.place) }]
    : []));
}

// 진행 중인 세션: 시작·종료와 날짜가 있어야 하고(날짜가 없으면 행사 날짜), 시각은 서버 시계로 잰다(기존 전광판 규칙).
function sessionLive(session: Session, fallbackDate: string, now: number): boolean {
  const date = session.date || fallbackDate;
  if (!now || !date || !session.start || !session.end) return false;
  const start = Date.parse(`${date}T${session.start}:00+09:00`);
  const end = Date.parse(`${date}T${session.end}:00+09:00`);
  return Number.isFinite(start) && Number.isFinite(end) && now >= start && now < end;
}

export function TimetableScene({ data, stale, lastGoodMs, offsetMs }: CommonProps & { data: NonNullable<Envelope["timetable"]> }) {
  const [now, setNow] = useState(0);
  useEffect(() => {
    const tick = () => setNow(Date.now() + offsetMs);
    tick();
    const id = window.setInterval(tick, 30000);
    return () => window.clearInterval(id);
  }, [offsetMs]);
  const eventDate = data.date ?? "";
  const dateLabel = eventDate ? (publicEventDate(eventDate)?.label ?? eventDate) : undefined;
  const sessions = sessionsOf(data.program).slice(0, 10);
  const more = data.program.length - sessions.length;
  const image = data.image;
  const imageTitle = image?.title ?? "";
  return (
    <SceneFrame scene="timetable" dateLabel={dateLabel} stale={stale} lastGoodMs={lastGoodMs} offsetMs={offsetMs}>
      <div className={styles.timetable} data-image={image ? "true" : undefined}>
        <article className={`display-frame ${styles.timetableList}`}>
          <h1 className={styles.sceneTitle}>프로그램</h1>
          {sessions.length ? (
            <ul style={{ "--rows": sessions.length + (more > 0 ? 1 : 0) } as React.CSSProperties}>
              {sessions.map((session, index) => {
                const live = sessionLive(session, eventDate, now);
                // 행사 날짜와 다른 날의 세션은 날짜(MM-DD)를 앞에 둔다(기존 전광판 규칙).
                const otherDay = session.date && session.date !== eventDate ? session.date.slice(5) : "";
                const when = [otherDay, session.start, session.end ? `~ ${session.end}` : ""].filter(Boolean).join(" ");
                return (
                  <li className="program-item" key={`${index}-${session.id || session.title}`} data-live={live ? "true" : undefined}>
                    <span className="program-time">{when}</span>
                    <span className="program-title">{session.title}</span>
                    <span className="program-meta">{[session.place, live ? "진행 중" : ""].filter(Boolean).join(" · ")}</span>
                  </li>
                );
              })}
              {more > 0 ? <li className="program-item"><span className="program-title">외 {more}개 프로그램</span></li> : null}
            </ul>
          ) : <p className={styles.kicker}>게시된 프로그램이 없습니다</p>}
        </article>
        {image ? (
          <figure className={styles.timetableImage}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={`/api/public/events/${encodeURIComponent(data.eventSlug)}/files/${encodeURIComponent(image.fileId)}`}
              alt={image.alt}
              decoding="async"
            />
            {imageTitle ? <figcaption className={styles.timetableCaption}>{imageTitle}</figcaption> : null}
          </figure>
        ) : null}
      </div>
    </SceneFrame>
  );
}

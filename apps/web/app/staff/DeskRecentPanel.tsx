"use client";

import { useState, type ReactNode } from "react";
import ProductButton from "../ui/ProductButton";
import NameTagPrint, { type NameTagIdentity } from "../ui/NameTagPrint";
import ConsoleDialog from "../console/console-ui/ConsoleDialog";
import { checksTaken, type StaffCheckRow } from "./staff-scope";
import { registrationTypeLabel, useDeskParticipant } from "./use-desk-participant";
import { csvPhone } from "../../lib/participant-export";
import { useMore } from "../console/events/[id]/use-more";
import styles from "./desk-recent-panel.module.css";

// The desk's standing status (IO-D01~D03, 기획서 §3.3): live counts, what was just handled with the newest
// first, a participant detail popup per row, and a manual name tag print for whoever came in.
// The list holds what this screen takes, 입장 or 퇴장 (HD14, owner 2026-12-30), from every laptop (HD12), one line
// for each record (HD13, owner 2026-12-29).
// In the console (`plain`) a row is one button: name, 입장·퇴장, time. Everything else, with all of the person's
// 입장·퇴장 records, is in its popup (owner 2026-12-28).
// Nothing here writes: printing and reading never change anyone's inside/outside state.

function timeOf(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "시각 확인 중";
  return new Intl.DateTimeFormat("ko-KR", { hour: "numeric", minute: "2-digit" }).format(date);
}

const dayOf = (date: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(date);

/** 오늘 기록은 10:42, 다른 날 기록은 12. 28. 10:42 */
function clockOf(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const time = { timeZone: "Asia/Seoul", hour: "2-digit", minute: "2-digit", hourCycle: "h23" } as const;
  return new Intl.DateTimeFormat("ko-KR", dayOf(date) === dayOf(new Date()) ? time : { ...time, month: "numeric", day: "numeric" }).format(date);
}

const actionOf = (check: StaffCheckRow) => (check.action === "OUT" ? "퇴장" : "입장");
/** 정정한 기록은 색으로 말하지 않는다. */
const toneOf = (check: StaffCheckRow) => (check.corrected ? undefined : check.action === "OUT" ? "OUT" : "IN");

function PersonPopup({ eventId, deskId, assignmentId, participantId, fallbackName, records, placeName, actions, onClose }: {
  eventId: string; deskId: string; assignmentId: string; participantId: string; fallbackName: string;
  /** 이 사람의 입장·퇴장 기록 전부, 최근 것부터. 콘솔에서만 보인다. */ records: StaffCheckRow[]; placeName: (check: StaffCheckRow) => string;
  /** 이 사람에게 할 수 있는 일. 없으면 아래 단추 줄도 없다. */ actions?: ReactNode; onClose: () => void;
}) {
  const state = useDeskParticipant({ eventId, deskId, assignmentId, participantId });
  const detail = state.status === "ready" ? state.detail : null;
  const error = state.status === "error" ? state.message : "";
  const rows: { label: string; value: string }[] = detail ? [
    { label: "이름", value: detail.name },
    { label: "연락처", value: csvPhone(detail.phone) },
    { label: "소속", value: detail.company },
    { label: "부서·구분", value: detail.group },
    { label: "등록 유형", value: registrationTypeLabel(detail.registrationType) },
    ...detail.extras,
  ] : [];
  return (
    <ConsoleDialog title="참가자 정보" onClose={onClose} footer={actions ?? undefined}>
      {error ? <p role="alert" className={styles.note}>{error}</p>
        : !detail ? <p role="status" className={styles.note}>{fallbackName} 정보를 불러오는 중입니다.</p>
        : (
          <dl className={styles.detail}>
            {rows.map((row, index) => (
              <div key={`${row.label}-${index}`}><dt>{row.label}</dt><dd>{row.value || "입력 없음"}</dd></div>
            ))}
          </dl>
        )}
      {records.length ? (
        <section className={styles.records} aria-label="입장·퇴장 기록">
          <h3>입장·퇴장 기록</h3>
          <ul>
            {records.map((check) => {
              const place = placeName(check);
              return (
                <li key={check.id}>
                  <span className={styles.result} data-recent-result={toneOf(check)}>{actionOf(check)}{check.corrected ? " · 정정됨" : ""}</span>
                  {/* 출입구 이름이 「입장」이면 같은 말이 두 번 나온다. */}
                  <span>{place === actionOf(check) ? "" : place}</span>
                  {check.at ? <time dateTime={check.at}>{clockOf(check.at)}</time> : null}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
    </ConsoleDialog>
  );
}

/** 콘솔 목록에 한 번에 그리는 기록 수. 나머지는 「더 보기」로 이어진다. */
const PAGE = 20;

export default function DeskRecentPanel({ eventId, deskId, assignmentId, eventName, checks, exit, placeName, counts, canPrint, busy, refreshing, onRefresh, resolvePrint, limit = 6, look = "card", correctId = "", onCorrect }: {
  eventId: string; deskId: string; assignmentId: string; eventName: string;
  /** 이 화면이 아는 출입 기록 전부, 최근 것부터. 목록에는 받는 쪽만 나오고, 그 사람의 기록 창과 명찰은 전부를 쓴다. */ checks: StaffCheckRow[];
  /** 퇴장을 받는 화면인가. */ exit: boolean;
  placeName: (check: StaffCheckRow) => string;
  counts: { inside: number | null; everIn: number | null; handled: number | null };
  canPrint: boolean; busy: boolean; refreshing: boolean; onRefresh: () => void;
  resolvePrint: (check: StaffCheckRow, signal: AbortSignal) => Promise<NameTagIdentity>;
  // bare: inside the desk side card, whose header already shows 현재 입장 (never a second number for it).
  // plain: the console's 입장·퇴장 screen, where the page shows the number and a row opens the person.
  limit?: number; look?: "card" | "bare" | "plain";
  /** 지금 정정할 수 있는 기록(이 화면에서 마지막으로 찍은 것). 그 줄의 팝업에만 「잘못 처리했어요」가 있다. */ correctId?: string; onCorrect?: () => void;
}) {
  const bare = look === "bare";
  const [infoFor, setInfoFor] = useState<StaffCheckRow | null>(null);
  const [printFor, setPrintFor] = useState<StaffCheckRow | null>(null);
  const more = useMore(PAGE);
  const listed = checksTaken(checks, exit);
  const shown = listed.slice(0, limit);
  const empty = `아직 ${exit ? "퇴장" : "입장"}한 사람이 없습니다.`;
  const count = (value: number | null) => (value === null ? "-" : String(value));
  // 나간 사람의 명찰도 다시 뽑을 수 있다: 그 사람의 마지막 입장 기록으로 인쇄한다.
  const entryOf = (person: StaffCheckRow) => (canPrint
    ? checks.find((check) => check.participantId === person.participantId && check.action === "IN" && !check.corrected) ?? null : null);
  const canCorrect = look === "plain" && infoFor !== null && infoFor.id === correctId && onCorrect !== undefined;
  const reprint = look === "plain" && infoFor ? entryOf(infoFor) : null;
  const popups = (
    <>
      {infoFor ? (
        <PersonPopup eventId={eventId} deskId={deskId} assignmentId={assignmentId} participantId={infoFor.participantId} fallbackName={infoFor.name} onClose={() => setInfoFor(null)}
          records={look === "plain" ? checks.filter((check) => check.participantId === infoFor.participantId) : []} placeName={placeName}
          actions={!canCorrect && !reprint ? null : <>
            {canCorrect ? <ProductButton type="button" variant="destructive" disabled={busy} onClick={() => { setInfoFor(null); onCorrect?.(); }}>잘못 처리했어요</ProductButton> : null}
            {reprint ? <ProductButton type="button" variant="secondary" disabled={busy} onClick={() => { setPrintFor(reprint); setInfoFor(null); }}>명찰 인쇄</ProductButton> : null}
          </>} />
      ) : null}
      {printFor ? (
        <NameTagPrint identity={{ name: printFor.name, company: "", eventName, context: `${placeName(printFor)} · 입장` }}
          resolveIdentity={(signal) => resolvePrint(printFor, signal)} onClose={() => setPrintFor(null)} />
      ) : null}
    </>
  );
  if (look === "plain") {
    return (
      <section className={styles.plain} aria-label="최근 처리">
        <h2>최근 처리</h2>
        {listed.length ? (
          <div className={styles.rows}>
            <ul ref={more.list} aria-label="최근 처리 목록">
              {listed.slice(0, more.limit).map((check) => (
                <li key={check.id}>
                  <button type="button" className={styles.person} onClick={() => setInfoFor(check)}>
                    <strong>{check.name}</strong>
                    <span className={styles.result} data-recent-result={toneOf(check)}>{check.corrected ? "정정됨" : actionOf(check)}</span>
                    {check.at ? <time dateTime={check.at}>{clockOf(check.at)}</time> : null}
                  </button>
                </li>
              ))}
            </ul>
            {listed.length > more.limit ? <ProductButton type="button" variant="secondary" className={styles.more} onClick={more.more}>{`${(listed.length - more.limit).toLocaleString("ko-KR")}건 더 보기`}</ProductButton> : null}
          </div>
        ) : <p className={styles.note}>{empty}</p>}
        {popups}
      </section>
    );
  }
  return (
    <section className={`${styles.panel}${bare ? ` ${styles.bare}` : ""}`} aria-label="출입구 현황">
      <div className={styles.counts} data-two={bare ? "true" : undefined} role="group" aria-label="실시간 집계">
        {bare ? null : <p><strong>{count(counts.inside)}</strong><span>현재 입장</span></p>}
        <p><strong>{count(counts.everIn)}</strong><span>누적 입장</span></p>
        <p><strong>{count(counts.handled)}</strong><span>이 출입구 처리</span></p>
      </div>
      <div className={styles.head}>
        <h2>최근 처리</h2>
        <ProductButton type="button" variant="ghost" disabled={refreshing || busy} onClick={onRefresh}>다시 확인</ProductButton>
      </div>
      {shown.length ? (
        <ul className={styles.list} aria-label="최근 처리 목록">
          {shown.map((check) => {
            const entry = canPrint && check.action === "IN" && !check.corrected ? check : null;
            return (
            <li key={check.id}>
              <span className={styles.who}>
                <strong>{check.name}</strong>
                <span>{actionOf(check)}{placeName(check) ? ` · ${placeName(check)}` : ""}{check.corrected ? " (정정됨)" : ""}{check.at ? ` · ${timeOf(check.at)}` : ""}</span>
              </span>
              <span className={styles.result} data-recent-result={check.action === "OUT" ? "OUT" : "IN"}>{check.corrected ? "정정됨" : actionOf(check)}</span>
              <span className={styles.actions}>
                <ProductButton type="button" variant="ghost" aria-label={`${check.name} 참가자 정보`} onClick={() => setInfoFor(check)}>정보</ProductButton>
                {entry ? (
                  <ProductButton type="button" variant="ghost" aria-label={`${check.name} 명찰 인쇄`} disabled={busy} onClick={() => setPrintFor(entry)}>명찰 인쇄</ProductButton>
                ) : null}
              </span>
            </li>
            );
          })}
        </ul>
      ) : <p className={styles.note}>{empty}</p>}
      {popups}
    </section>
  );
}

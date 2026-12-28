"use client";

import { useState, type ReactNode } from "react";
import ProductButton from "../ui/ProductButton";
import NameTagPrint, { type NameTagIdentity } from "../ui/NameTagPrint";
import ConsoleDialog from "../console/console-ui/ConsoleDialog";
import type { StaffCheckRow } from "./staff-scope";
import { registrationTypeLabel, useDeskParticipant } from "./use-desk-participant";
import { csvPhone } from "../../lib/participant-export";
import styles from "./desk-recent-panel.module.css";

// The desk's standing status (IO-D01~D03, 기획서 §3.3): live counts, the newest-first list of what this
// screen just handled, a participant detail popup per row, and a manual name tag print per IN row.
// In the console (`plain`) a row is one button: name, 입장·퇴장, time. Everything else is in its popup (owner 2026-12-28).
// Nothing here writes: printing and reading never change anyone's inside/outside state.

function timeOf(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "시각 확인 중";
  return new Intl.DateTimeFormat("ko-KR", { hour: "numeric", minute: "2-digit" }).format(date);
}

/** 10:42 */
function clockOf(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(date);
}

function PersonPopup({ eventId, deskId, assignmentId, participantId, fallbackName, actions, onClose }: {
  eventId: string; deskId: string; assignmentId: string; participantId: string; fallbackName: string; /** 이 사람에게 할 수 있는 일. 없으면 아래 단추 줄도 없다. */ actions?: ReactNode; onClose: () => void;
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
    </ConsoleDialog>
  );
}

export default function DeskRecentPanel({ eventId, deskId, assignmentId, eventName, checks, placeName, counts, canPrint, busy, refreshing, onRefresh, resolvePrint, limit = 6, look = "card", emptyNote, correctId = "", onCorrect }: {
  eventId: string; deskId: string; assignmentId: string; eventName: string;
  checks: StaffCheckRow[];
  placeName: (check: StaffCheckRow) => string;
  counts: { inside: number | null; everIn: number | null; handled: number | null };
  canPrint: boolean; busy: boolean; refreshing: boolean; onRefresh: () => void;
  resolvePrint: (check: StaffCheckRow, signal: AbortSignal) => Promise<NameTagIdentity>;
  /** 아직 처리한 사람이 없을 때 할 말. 노트북 여러 대가 같은 계정을 쓰면 이 기기 것만 보인다. */ emptyNote: string;
  // bare: inside the desk side card, whose header already shows 현재 입장 (never a second number for it).
  // plain: the console's 입장·퇴장 screen, where the page shows the number and a row opens the person.
  limit?: number; look?: "card" | "bare" | "plain";
  /** 지금 정정할 수 있는 기록(이 화면에서 마지막으로 찍은 것). 그 줄의 팝업에만 「잘못 처리했어요」가 있다. */ correctId?: string; onCorrect?: () => void;
}) {
  const bare = look === "bare";
  const [infoFor, setInfoFor] = useState<StaffCheckRow | null>(null);
  const [printFor, setPrintFor] = useState<StaffCheckRow | null>(null);
  const shown = checks.slice(0, limit);
  const count = (value: number | null) => (value === null ? "-" : String(value));
  const canCorrect = look === "plain" && infoFor !== null && infoFor.id === correctId && onCorrect !== undefined;
  const canReprint = look === "plain" && infoFor !== null && canPrint && infoFor.action === "IN" && !infoFor.corrected;
  const popups = (
    <>
      {infoFor ? (
        <PersonPopup eventId={eventId} deskId={deskId} assignmentId={assignmentId} participantId={infoFor.participantId} fallbackName={infoFor.name} onClose={() => setInfoFor(null)}
          actions={!canCorrect && !canReprint ? null : <>
            {canCorrect ? <ProductButton type="button" variant="destructive" disabled={busy} onClick={() => { setInfoFor(null); onCorrect?.(); }}>잘못 처리했어요</ProductButton> : null}
            {canReprint ? <ProductButton type="button" variant="secondary" disabled={busy} onClick={() => { setPrintFor(infoFor); setInfoFor(null); }}>명찰 인쇄</ProductButton> : null}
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
        {shown.length ? (
          <ul aria-label="최근 처리 목록">
            {shown.map((check) => (
              <li key={check.id}>
                <button type="button" className={styles.person} onClick={() => setInfoFor(check)}>
                  <strong>{check.name}</strong>
                  <span className={styles.result} data-recent-result={check.corrected ? undefined : check.action === "OUT" ? "OUT" : "IN"}>{check.corrected ? "정정됨" : check.action === "OUT" ? "퇴장" : "입장"}</span>
                  {check.at ? <time dateTime={check.at}>{clockOf(check.at)}</time> : null}
                </button>
              </li>
            ))}
          </ul>
        ) : <p className={styles.note}>{emptyNote}</p>}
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
          {shown.map((check) => (
            <li key={check.id}>
              <span className={styles.who}>
                <strong>{check.name}</strong>
                <span>{check.action === "OUT" ? "퇴장" : "입장"}{placeName(check) ? ` · ${placeName(check)}` : ""}{check.corrected ? " (정정됨)" : ""}{check.at ? ` · ${timeOf(check.at)}` : ""}</span>
              </span>
              <span className={styles.result} data-recent-result={check.action === "OUT" ? "OUT" : "IN"}>{check.corrected ? "정정됨" : check.action === "OUT" ? "퇴장" : "입장"}</span>
              <span className={styles.actions}>
                <ProductButton type="button" variant="ghost" aria-label={`${check.name} 참가자 정보`} onClick={() => setInfoFor(check)}>정보</ProductButton>
                {canPrint && check.action === "IN" && !check.corrected ? (
                  <ProductButton type="button" variant="ghost" aria-label={`${check.name} 명찰 인쇄`} disabled={busy} onClick={() => setPrintFor(check)}>명찰 인쇄</ProductButton>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      ) : <p className={styles.note}>{emptyNote}</p>}
      {popups}
    </section>
  );
}

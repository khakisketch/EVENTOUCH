"use client";

import { useState } from "react";
import ProductLink from "../ui/ProductLink";
import { CheckIcon, ChevronRightIcon } from "../console/console-ui/ConsoleIcons";
import ProductButton from "../ui/ProductButton";
import NameTagPrint, { type NameTagIdentity } from "../ui/NameTagPrint";
import ConsoleDialog from "../console/console-ui/ConsoleDialog";
import type { StaffCheckRow } from "./staff-scope";
import { registrationTypeLabel, useDeskParticipant } from "./use-desk-participant";
import styles from "./desk-recent-panel.module.css";

// The desk's standing status (IO-D01~D03, 기획서 §3.3): live counts, the newest-first list of what this
// screen just handled, a participant detail drawer per row, and a manual name tag print per IN row.
// Nothing here writes: printing and reading never change anyone's inside/outside state.

function timeOf(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "시각 확인 중";
  return new Intl.DateTimeFormat("ko-KR", { hour: "numeric", minute: "2-digit" }).format(date);
}

// 콘솔 접수 화면(codex 02): 「최근 출입」은 초 단위 시각까지 적는다.
function clockOf(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "시각 확인 중";
  return new Intl.DateTimeFormat("ko-KR", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false, timeZone: "Asia/Seoul" }).format(date);
}

function DetailDrawer({ eventId, deskId, assignmentId, participantId, fallbackName, onClose }: {
  eventId: string; deskId: string; assignmentId: string; participantId: string; fallbackName: string; onClose: () => void;
}) {
  const state = useDeskParticipant({ eventId, deskId, assignmentId, participantId });
  const detail = state.status === "ready" ? state.detail : null;
  const error = state.status === "error" ? state.message : "";
  const rows: { label: string; value: string }[] = detail ? [
    { label: "이름", value: detail.name },
    { label: "연락처", value: detail.phone },
    { label: "소속", value: detail.company },
    { label: "부서·구분", value: detail.group },
    { label: "등록 유형", value: registrationTypeLabel(detail.registrationType) },
    ...detail.extras,
  ] : [];
  return (
    <ConsoleDialog title="참가자 정보" presentation="drawer" onClose={onClose}
      footer={<ProductButton type="button" variant="primary" onClick={onClose}>확인</ProductButton>}>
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

export default function DeskRecentPanel({ eventId, deskId, assignmentId, eventName, checks, placeName, counts, canPrint, busy, refreshing, onRefresh, resolvePrint, limit = 6, bare = false, consoleHistoryHref }: {
  eventId: string; deskId: string; assignmentId: string; eventName: string;
  checks: StaffCheckRow[];
  placeName: (check: StaffCheckRow) => string;
  counts: { inside: number | null; everIn: number | null; handled: number | null };
  canPrint: boolean; busy: boolean; refreshing: boolean; onRefresh: () => void;
  resolvePrint: (check: StaffCheckRow, signal: AbortSignal) => Promise<NameTagIdentity>;
  // bare: inside the desk side card, whose header already shows 현재 입장 (never a second number for it).
  limit?: number; bare?: boolean;
  /** Set on the console desk (codex 02): 「최근 출입」 with a success strip for the last check and a 「전체 기록」 link. */
  consoleHistoryHref?: string;
}) {
  const [infoFor, setInfoFor] = useState<StaffCheckRow | null>(null);
  const [printFor, setPrintFor] = useState<StaffCheckRow | null>(null);
  const shown = checks.slice(0, limit);
  const count = (value: number | null) => (value === null ? "-" : String(value));
  return (
    <section className={`${styles.panel}${bare ? ` ${styles.bare}` : ""}`} aria-label="데스크 현황">
      <div className={styles.counts} data-two={bare ? "true" : undefined} role="group" aria-label="실시간 집계">
        {bare ? null : <p><strong>{count(counts.inside)}</strong><span>현재 입장</span></p>}
        <p><strong>{count(counts.everIn)}</strong><span>누적 입장</span></p>
        <p><strong>{count(counts.handled)}</strong><span>이 데스크 처리</span></p>
      </div>
      <div className={styles.head}>
        <h2>{consoleHistoryHref ? "최근 출입" : "최근 처리"}</h2>
        <span className={styles.headTools}>
          <ProductButton type="button" variant="ghost" disabled={refreshing || busy} onClick={onRefresh}>다시 확인</ProductButton>
          {consoleHistoryHref ? <ProductLink variant="ghost" href={consoleHistoryHref}>전체 기록<ChevronRightIcon /></ProductLink> : null}
        </span>
      </div>
      {consoleHistoryHref && shown[0] && !shown[0].corrected ? (
        <div className={styles.latest} data-recent-latest={shown[0].action === "OUT" ? "OUT" : "IN"} role="status">
          <CheckIcon />
          <span className={styles.latestCopy}>
            <strong>{shown[0].name} 님 {shown[0].action === "OUT" ? "퇴장" : "입장"} 완료</strong>
            <small>{[shown[0].at ? clockOf(shown[0].at) : "", placeName(shown[0])].filter(Boolean).join(" · ")}</small>
          </span>
          <button type="button" className={styles.latestMore} onClick={() => setInfoFor(shown[0])}>기록 보기<ChevronRightIcon /></button>
        </div>
      ) : null}
      {shown.length ? (
        <ul className={styles.list} aria-label="최근 처리 목록">
          {shown.map((check) => (
            <li key={check.id}>
              <span className={styles.who}>
                <strong>{check.name}</strong>
                <span>{check.action === "OUT" ? "퇴장" : "입장"}{placeName(check) ? ` · ${placeName(check)}` : ""}{check.corrected ? " (정정됨)" : ""}{check.at ? ` · ${consoleHistoryHref ? clockOf(check.at) : timeOf(check.at)}` : ""}</span>
              </span>
              <span className={styles.result} data-recent-result={check.action === "OUT" ? "OUT" : "IN"}>{check.corrected ? "정정됨" : check.action === "OUT" ? "퇴장" : "입장"}</span>
              <span className={styles.actions}>
                <ProductButton type="button" variant="ghost" aria-label={`${check.name} 참가자 정보`} onClick={() => setInfoFor(check)}>정보</ProductButton>
                {canPrint && check.action === "IN" && !check.corrected ? (
                  <ProductButton type="button" variant="ghost" aria-label={`${check.name} 네임택 인쇄`} disabled={busy} onClick={() => setPrintFor(check)}>네임택 인쇄</ProductButton>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      ) : <p className={styles.note}>아직 처리한 기록이 없습니다.</p>}
      {infoFor ? (
        <DetailDrawer eventId={eventId} deskId={deskId} assignmentId={assignmentId} participantId={infoFor.participantId} fallbackName={infoFor.name} onClose={() => setInfoFor(null)} />
      ) : null}
      {printFor ? (
        <NameTagPrint identity={{ name: printFor.name, company: "", eventName, context: `${placeName(printFor)} · 입장` }}
          resolveIdentity={(signal) => resolvePrint(printFor, signal)} onClose={() => setPrintFor(null)} />
      ) : null}
    </section>
  );
}

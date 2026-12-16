"use client";

// 출입 집계(W02-C): 서버가 계산한 /checkin-stats 를 기존 접이식(fold) 안에 보여 주고,
// 같은 필터로 /checkin-history 를 받아 출입 기록 파일을 만든다. 갱신은 현장 모드의 읽기 주기를 따른다.

import { useEffect, useState } from "react";
import ProductButton from "../../../../ui/ProductButton";
import { consoleFetch } from "../../../../../lib/console-api";
import { checkinExportFilename, checkinHistoryRows, failureLabel, type CheckinHistory } from "../../../../../lib/checkin-export";
import { csvText } from "../../../../../lib/participant-export";
import { DownloadIcon } from "../../../console-ui/ConsoleIcons";
import styles from "./live.module.css";

type Stats = {
  total: number; cumulative: number; inside: number; exited: number; notEntered: number; needsReview: number;
  reentry: number; inCount: number; outCount: number;
  byDesk: Array<{ deskId: string; deskName: string; deleted: boolean; in: number; out: number; inPeople: number; outPeople: number }>;
  hourly: Array<{ hour: string; in: number; out: number }>;
  failures: { total: number; byCode: Array<{ code: string; count: number }>; recent: Array<{ id: string; at: string; deskName: string; action: string | null; code: string }> };
};

const HOUR = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", hour: "2-digit", hourCycle: "h23" });
const DAY = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric" });

// 「14시」; a range over several days adds the date (「12/16 14시」); a check without a time is 「시각 없음」.
function hourLabel(key: string, multiDay: boolean): string {
  const time = Date.parse(key);
  if (!Number.isFinite(time)) return "시각 없음";
  const hour = `${Number(HOUR.format(new Date(time)).replace(/\D/g, ""))}시`;
  return multiDay ? `${DAY.format(new Date(time)).replace(/\.\s*/g, "/").replace(/\/$/, "")} ${hour}` : hour;
}

function query(filters: { from: string; to: string; deskId: string; action: string }): string {
  const params = new URLSearchParams();
  if (filters.from) params.set("from", filters.from);
  if (filters.to) params.set("to", filters.to);
  if (filters.deskId) params.set("deskId", filters.deskId);
  if (filters.action) params.set("action", filters.action);
  const text = params.toString();
  return text ? `?${text}` : "";
}

export default function CheckinStats({ eventId, eventName, readAt }: { eventId: string; eventName: string; readAt: Date }) {
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState(false);
  const [filters, setFilters] = useState({ from: "", to: "", deskId: "", action: "" });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let cancelled = false;
    const base = `/api/events/${encodeURIComponent(eventId)}/checkin-stats`;
    consoleFetch(base, { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("stats");
        const data = (await response.json()) as Stats;
        if (!cancelled) { setStats(data); setError(false); }
      })
      .catch(() => { if (!cancelled) setError(true); });
    return () => { cancelled = true; };
  }, [eventId, readAt]);

  async function download(kind: "csv" | "xlsx") {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await consoleFetch(`/api/events/${encodeURIComponent(eventId)}/checkin-history${query(filters)}`, { cache: "no-store" });
      if (!response.ok) throw new Error("history");
      const history = (await response.json()) as CheckinHistory;
      const rows = checkinHistoryRows(history);
      let blob: Blob;
      if (kind === "csv") blob = new Blob([csvText(rows)], { type: "text/csv;charset=utf-8" });
      else {
        const XLSX = await import("xlsx");
        const sheet = XLSX.utils.aoa_to_sheet(rows);
        const book = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(book, sheet, "출입 기록");
        const bytes: ArrayBuffer = XLSX.write(book, { bookType: "xlsx", type: "array" });
        blob = new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
      }
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = checkinExportFilename(eventName, kind);
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      setMessage(history.truncated ? `${history.rows.length}건만 담았습니다. 기간을 좁혀 다시 받으세요.` : `${history.rows.length}건을 내려받았습니다.`);
    } catch {
      setMessage("출입 기록을 불러오지 못했습니다. 다시 시도하세요.");
    } finally { setBusy(false); }
  }

  if (!stats) return error ? <p className={styles.statsNote} role="status">출입 집계를 불러오지 못했습니다.</p> : null;
  const days = new Set(stats.hourly.filter((hour) => Number.isFinite(Date.parse(hour.hour))).map((hour) => hour.hour.slice(0, 10)));
  const multiDay = days.size > 1;
  const figures: Array<[string, number]> = [
    ["전체 등록", stats.total], ["한 번이라도 입장", stats.cumulative], ["현재 행사장 안", stats.inside],
    ["입장 후 퇴장", stats.exited], ["아직 입장 안 함", stats.notEntered], ["재입장", stats.reentry],
    ["입장 처리", stats.inCount], ["퇴장 처리", stats.outCount],
  ];
  return (
    <details className={styles.fold} data-live-fold="checkin-stats">
      <summary className={styles.foldSummary}>
        <h3 className={styles.foldTitle}>출입 집계</h3>
        <span className={styles.foldHint}>현재 {stats.inside}명{stats.failures.total ? ` · 실패 ${stats.failures.total}건` : ""}</span>
      </summary>
      <dl className={styles.statsGrid}>
        {figures.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
      {stats.needsReview ? <p className={styles.statsNote}>출입 기록 확인이 필요한 참가자 {stats.needsReview}명</p> : null}
      <h4 className={styles.statsHead}>데스크별 처리</h4>
      {stats.byDesk.length ? (
        <ul className={styles.statsRows} aria-label="데스크별 처리">
          {stats.byDesk.map((desk) => (
            <li key={desk.deskId || "none"}><span>{desk.deskName}{desk.deleted ? " (삭제됨)" : ""}</span><span>입장 {desk.in}회 · {desk.inPeople}명 / 퇴장 {desk.out}회 · {desk.outPeople}명</span></li>
          ))}
        </ul>
      ) : <p className={styles.statsNote}>데스크가 없습니다</p>}
      <h4 className={styles.statsHead}>시간대별</h4>
      {stats.hourly.length ? (
        <ul className={styles.statsRows} aria-label="시간대별 처리">
          {stats.hourly.map((hour) => (
            <li key={hour.hour}><span>{hourLabel(hour.hour, multiDay)}</span><span>입장 {hour.in} / 퇴장 {hour.out}</span></li>
          ))}
        </ul>
      ) : <p className={styles.statsNote}>아직 처리 기록이 없습니다</p>}
      <h4 className={styles.statsHead}>실패한 스캔</h4>
      {stats.failures.total ? (
        <ul className={styles.statsRows} aria-label="실패한 스캔">
          {stats.failures.byCode.map((item) => <li key={item.code}><span>{failureLabel(item.code)}</span><span>{item.count}건</span></li>)}
        </ul>
      ) : <p className={styles.statsNote}>실패한 스캔이 없습니다</p>}
      <h4 className={styles.statsHead}>출입 기록 다운로드</h4>
      <div className={styles.statsFilters}>
        <label className={styles.statsField}><span>시작일</span><input className={styles.select} type="date" value={filters.from} onChange={(e) => setFilters({ ...filters, from: e.target.value })} /></label>
        <label className={styles.statsField}><span>종료일</span><input className={styles.select} type="date" value={filters.to} onChange={(e) => setFilters({ ...filters, to: e.target.value })} /></label>
        <label className={styles.statsField}><span>데스크</span>
          <select className={styles.select} value={filters.deskId} onChange={(e) => setFilters({ ...filters, deskId: e.target.value })}>
            <option value="">모든 데스크</option>
            {stats.byDesk.filter((desk) => desk.deskId).map((desk) => <option key={desk.deskId} value={desk.deskId}>{desk.deskName}</option>)}
          </select>
        </label>
        <label className={styles.statsField}><span>구분</span>
          <select className={styles.select} value={filters.action} onChange={(e) => setFilters({ ...filters, action: e.target.value })}>
            <option value="">입장·퇴장 모두</option><option value="IN">입장만</option><option value="OUT">퇴장만</option>
          </select>
        </label>
      </div>
      <div className={styles.outputRow}>
        <ProductButton type="button" variant="ghost" busy={busy} icon={<DownloadIcon />} onClick={() => void download("xlsx")}>출입 기록 다운로드</ProductButton>
        <ProductButton type="button" variant="ghost" disabled={busy} onClick={() => void download("csv")}>CSV로 받기</ProductButton>
      </div>
      {message ? <p className={styles.statsNote} role="status">{message}</p> : null}
    </details>
  );
}

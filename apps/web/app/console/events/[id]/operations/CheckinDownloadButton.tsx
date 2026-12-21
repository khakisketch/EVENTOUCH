"use client";

// 입장·퇴장 머리의 「기록 내려받기」(codex 02): 출입 기록 전체를 파일로 받는다. 현장 모드의 출입 집계와 같은 읽기(checkin-history)와 같은 파일 만들기를 쓴다.
import { useState } from "react";
import ProductButton from "../../../../ui/ProductButton";
import { consoleFetch } from "../../../../../lib/console-api";
import { checkinExportFilename, checkinHistoryRows, type CheckinHistory } from "../../../../../lib/checkin-export";
import { csvText } from "../../../../../lib/participant-export";
import { DownloadIcon } from "../../../console-ui/ConsoleIcons";

export default function CheckinDownloadButton({ eventId, eventName }: { eventId: string; eventName: string }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function download(kind: "csv" | "xlsx") {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await consoleFetch(`/api/events/${encodeURIComponent(eventId)}/checkin-history`, { cache: "no-store" });
      if (!response.ok) throw new Error("history");
      const history = (await response.json()) as CheckinHistory;
      const rows = checkinHistoryRows(history);
      let blob: Blob;
      if (kind === "csv") blob = new Blob([csvText(rows)], { type: "text/csv;charset=utf-8" });
      else {
        const XLSX = await import("xlsx");
        const book = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), "출입 기록");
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
      if (history.truncated) setMessage(`${history.rows.length}건만 담았습니다. 현장 모드의 출입 집계에서 기간을 좁혀 받으세요.`);
    } catch {
      setMessage("출입 기록을 받지 못했습니다. 잠시 뒤 다시 시도하세요.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <ProductButton type="button" variant="ghost" busy={busy} icon={<DownloadIcon />} onClick={() => void download("xlsx")}>기록 내려받기</ProductButton>
      <ProductButton type="button" variant="ghost" disabled={busy} onClick={() => void download("csv")}>CSV</ProductButton>
      <span className="sr-only" role="status">{message}</span>
    </>
  );
}

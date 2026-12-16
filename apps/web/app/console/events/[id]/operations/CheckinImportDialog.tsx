"use client";

import { useRef, useState } from "react";
import ProductButton from "../../../../ui/ProductButton";
import ConsoleChoiceGroup from "../../../console-ui/ConsoleChoiceGroup";
import ConsoleDialog from "../../../console-ui/ConsoleDialog";
import ConsoleFeedback from "../../../console-ui/ConsoleFeedback";
import ConsoleFormActions from "../../../console-ui/ConsoleFormActions";
import { consoleFetch } from "../../../../../lib/console-api";
import {
  MAX_IMPORT_ROWS, excelSerialToText, guessColumns, parseCheckinTxt, parseCsvGrid, rowsFromGrid,
  type Grid, type ImportLine,
} from "../../../../../lib/checkin-import-file";
import styles from "./operations.module.css";

type DeskChoice = { id: string; name: string; action: string };
type PreviewRow = { line: number; status: string; reason?: string; name?: string };
type Summary = { total: number; ok: number; counts: Record<string, number> };
type Preview = { batchHash: string; deskName: string; summary: Summary; rows: PreviewRow[] };
type Applied = { applied: number; summary: Summary; rows: PreviewRow[] };

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_BODY_CHARS = 1000000;
const TOO_LARGE = "파일이 너무 큽니다. 5,000줄 이하로 나눠 올리세요.";
const SHOWN_ROWS = 200;
const STATUS_LABEL: Record<string, string> = {
  OK: "정상", DUPLICATE_IN_FILE: "파일 안 중복", ALREADY_RECORDED: "이미 등록됨", BAD_QR: "잘못된 QR",
  OTHER_EVENT: "다른 행사 QR", NOT_ELIGIBLE: "입장 불가 참가자", BAD_TIME: "시각 오류", FUTURE_TIME: "미래 시각", CONFLICT: "검토 필요",
};

function randomId(): string {
  return typeof crypto.randomUUID === "function" ? crypto.randomUUID() : `web-${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
}

function wallClock(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}/${pad(date.getMonth() + 1)}/${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

async function readWorkbook(buffer: ArrayBuffer): Promise<Grid> {
  const XLSX = await import("xlsx");
  const workbook = XLSX.read(buffer, { type: "array", cellFormula: false, cellHTML: false, sheets: 0, sheetRows: MAX_IMPORT_ROWS + 3 });
  const sheet = workbook.Sheets[workbook.SheetNames[0] ?? ""];
  if (!sheet) throw new Error("시트가 없는 엑셀 파일입니다.");
  const bounds = XLSX.utils.decode_range(sheet["!fullref"] || sheet["!ref"] || "A1");
  const grid = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, defval: "" });
  return grid.map((line, index) => ({
    line: bounds.s.r + index + 1,
    cells: (Array.isArray(line) ? line : []).map((cell) =>
      cell instanceof Date ? wallClock(cell)
      : typeof cell === "number" ? (cell > 36526 && cell < 73415 && !Number.isInteger(cell) ? excelSerialToText(cell) : String(cell))
      : typeof cell === "string" ? cell.trim().slice(0, 2100) : ""),
  })).filter((row) => row.cells.some((cell) => cell));
}

export default function CheckinImportDialog({ eventId, desks, onClose, onApplied }: {
  eventId: string;
  desks: DeskChoice[];
  onClose: () => void;
  onApplied: (message: string) => void;
}) {
  const [fileName, setFileName] = useState("");
  const [grid, setGrid] = useState<Grid | null>(null);
  const [columns, setColumns] = useState({ hasHeader: true, qr: -1, at: -1 });
  const [lines, setLines] = useState<ImportLine[]>([]);
  const [deskId, setDeskId] = useState(desks[0]?.id ?? "");
  const [action, setAction] = useState(desks[0]?.action === "OUT" ? "OUT" : "IN");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [applied, setApplied] = useState<Applied | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const applyId = useRef<{ hash: string; id: string } | null>(null);
  const fileInput = useRef<HTMLInputElement | null>(null);

  const reset = () => { setPreview(null); setApplied(null); setError(""); };
  const send = async (command: string, payload: Record<string, unknown>, commandId: string) => {
    // The server refuses a request body over 1 MiB; say so before sending.
    if (JSON.stringify(payload).length > MAX_BODY_CHARS) throw new Error(TOO_LARGE);
    const res = await consoleFetch(`/api/events/${encodeURIComponent(eventId)}/commands`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ commandId, command, payload }),
    });
    const json = await res.json().catch(() => ({})) as Record<string, unknown>;
    // The server answers an oversized body with a plain 400 "요청이 너무 큽니다" (or 413 at a proxy).
    if (res.status === 413 || (res.status === 400 && json.error === "요청이 너무 큽니다")) throw new Error(TOO_LARGE);
    if (!res.ok) throw new Error(typeof json.error === "string" ? json.error : "처리하지 못했습니다.");
    return json;
  };

  async function chooseFile(file: File | undefined) {
    reset();
    setGrid(null);
    setLines([]);
    setFileName("");
    if (!file) return;
    if (file.size > MAX_BYTES) { setError("파일은 5MB 이하여야 합니다."); return; }
    try {
      const extension = file.name.toLowerCase().split(".").pop() ?? "";
      if (extension === "txt") {
        const rows = parseCheckinTxt(await file.text());
        if (rows.length > MAX_IMPORT_ROWS) throw new Error(`한 번에 ${MAX_IMPORT_ROWS.toLocaleString("ko-KR")}건까지 등록할 수 있습니다. 파일을 나눠 올리세요.`);
        if (!rows.length) throw new Error("등록할 기록이 없습니다.");
        setLines(rows);
      } else if (extension === "csv" || extension === "tsv" || extension === "xlsx") {
        const parsed = extension === "xlsx" ? await readWorkbook(await file.arrayBuffer()) : parseCsvGrid(await file.text());
        if (parsed.length < 1) throw new Error("등록할 기록이 없습니다.");
        if (parsed.length > MAX_IMPORT_ROWS + 1) throw new Error(`한 번에 ${MAX_IMPORT_ROWS.toLocaleString("ko-KR")}건까지 등록할 수 있습니다. 파일을 나눠 올리세요.`);
        const guess = guessColumns(parsed);
        setGrid(parsed);
        setColumns(guess);
        setLines(rowsFromGrid(parsed, guess.qr, guess.at, guess.hasHeader));
      } else {
        throw new Error("TXT, CSV, 엑셀(xlsx) 파일만 올릴 수 있습니다.");
      }
      setFileName(file.name);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "파일을 읽지 못했습니다.");
    }
  }

  function mapColumns(next: { hasHeader: boolean; qr: number; at: number }) {
    reset();
    setColumns(next);
    if (grid) setLines(rowsFromGrid(grid, next.qr, next.at, next.hasHeader));
  }

  async function runPreview() {
    setBusy(true);
    reset();
    try {
      const json = await send("check.import-preview", { deskId, action, rows: lines }, randomId());
      setPreview(json as unknown as Preview);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "미리보기를 만들지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  async function runApply() {
    if (!preview) return;
    setBusy(true);
    setError("");
    // A retry of the same previewed file reuses its command id, so a lost answer never registers twice.
    if (applyId.current?.hash !== preview.batchHash) applyId.current = { hash: preview.batchHash, id: randomId() };
    try {
      const json = await send("check.import-apply", { deskId, action, rows: lines, batchHash: preview.batchHash }, applyId.current.id) as unknown as Applied;
      setApplied(json);
      setPreview(null);
      onApplied(`출입 기록 ${json.applied}건을 등록했습니다.`);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "등록하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  const ready = lines.length > 0 && Boolean(deskId) && !busy;
  const problems = (rows: PreviewRow[]) => rows.filter((row) => row.status !== "OK");
  const summaryText = (summary: Summary) => Object.entries(summary.counts).sort(([a], [b]) => (a === "OK" ? -1 : b === "OK" ? 1 : 0)).map(([status, count]) => `${STATUS_LABEL[status] ?? status} ${count}건`).join(" · ");
  const table = (rows: PreviewRow[]) => rows.length ? (
    <table className={styles.deskComparison}>
      <caption>확인이 필요한 행{rows.length > SHOWN_ROWS ? ` (앞 ${SHOWN_ROWS}건만 표시)` : ""}</caption>
      <thead><tr><th scope="col">줄</th><th scope="col">상태</th><th scope="col">내용</th></tr></thead>
      <tbody>
        {rows.slice(0, SHOWN_ROWS).map((row) => (
          <tr key={row.line}><td>{row.line}</td><td>{STATUS_LABEL[row.status] ?? row.status}</td><td>{[row.name, row.reason].filter(Boolean).join(" · ")}</td></tr>
        ))}
      </tbody>
    </table>
  ) : null;

  return (
    <ConsoleDialog title="출입 기록 파일로 등록" description="QR 코드와 출입 시각이 담긴 TXT·CSV·엑셀 파일의 기록을 한꺼번에 등록합니다." onClose={onClose} busy={busy}>
      <div className={styles.dialogFields}>
        {applied ? (
          <>
            <ConsoleFeedback kind="success">{applied.applied}건을 등록했습니다.{problems(applied.rows).length ? ` 검토가 필요한 ${problems(applied.rows).length}건은 등록하지 않았습니다.` : ""}</ConsoleFeedback>
            {table(problems(applied.rows))}
            <ConsoleFormActions><ProductButton type="button" className="button button-primary" onClick={onClose}>닫기</ProductButton></ConsoleFormActions>
          </>
        ) : (
          <>
            <div>
              <span id="checkin-import-file-label">파일 (TXT, CSV, 엑셀)</span>
              <input ref={fileInput} id="checkin-import-file" className="sr-only" type="file" tabIndex={-1} aria-labelledby="checkin-import-file-label" accept=".txt,.csv,.tsv,.xlsx" disabled={busy}
                onChange={(event) => { void chooseFile(event.target.files?.[0]); event.target.value = ""; }} />
              <div>
                <ProductButton type="button" variant="ghost" disabled={busy} onClick={() => fileInput.current?.click()}>{fileName ? "다른 파일 선택" : "파일 선택"}</ProductButton>
              </div>
              {fileName ? <p>{fileName} · 읽은 기록 {lines.length.toLocaleString("ko-KR")}건</p> : <p>한 줄에 &lsquo;QR코드 2026/12/01 09:00:00&rsquo; 형식의 TXT를 올리거나, CSV·엑셀은 QR과 시각 열을 지정합니다.</p>}
            </div>
            {grid ? (
              <>
                <div>
                  <label htmlFor="checkin-import-qr">QR 코드 열</label>
                  <select id="checkin-import-qr" value={columns.qr} onChange={(event) => mapColumns({ ...columns, qr: Number(event.target.value) })}>
                    <option value={-1}>선택하세요</option>
                    {(grid[0]?.cells ?? []).map((cell, index) => <option key={index} value={index}>{columns.hasHeader && cell ? cell : `${index + 1}번째 열`}</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor="checkin-import-at">출입 시각 열</label>
                  <select id="checkin-import-at" value={columns.at} onChange={(event) => mapColumns({ ...columns, at: Number(event.target.value) })}>
                    <option value={-1}>선택하세요</option>
                    {(grid[0]?.cells ?? []).map((cell, index) => <option key={index} value={index}>{columns.hasHeader && cell ? cell : `${index + 1}번째 열`}</option>)}
                  </select>
                </div>
                <div>
                  <input id="checkin-import-header" type="checkbox" checked={columns.hasHeader} onChange={(event) => mapColumns({ ...columns, hasHeader: event.target.checked })} />
                  <label htmlFor="checkin-import-header">첫 줄은 제목입니다</label>
                </div>
              </>
            ) : null}
            <div>
              <label htmlFor="checkin-import-desk">등록할 데스크</label>
              <select id="checkin-import-desk" value={deskId} disabled={busy} onChange={(event) => { reset(); setDeskId(event.target.value); }}>
                {desks.map((desk) => <option key={desk.id} value={desk.id}>{desk.name || "이름 확인 필요"}</option>)}
              </select>
            </div>
            <ConsoleChoiceGroup id="checkin-import-action" label="기록 종류" value={action} onChange={(value) => { reset(); setAction(value); }}
              hint="데스크 방향과 달라도 여기서 고른 값으로 등록합니다. 시각은 한국 시간으로 읽습니다. 한 파일에는 한 종류(입장 또는 퇴장)만 등록됩니다. 같은 사람의 여러 번 출입은 입장 파일과 퇴장 파일을 시간 순서대로 나눠 올리세요."
              options={[{ value: "IN", label: "입장" }, { value: "OUT", label: "퇴장" }]} />
            {preview ? (
              <>
                <ConsoleFeedback kind={preview.summary.ok ? "success" : "warning"}>
                  전체 {preview.summary.total}건 중 {summaryText(preview.summary)}. 아직 아무것도 저장하지 않았습니다.
                </ConsoleFeedback>
                {table(problems(preview.rows))}
              </>
            ) : null}
            {error ? <ConsoleFeedback kind="error">{error}</ConsoleFeedback> : null}
            <ConsoleFormActions>
              <ProductButton type="button" className="button button-secondary" onClick={onClose} disabled={busy}>취소</ProductButton>
              {preview ? (
                <ProductButton type="button" className="button button-primary" disabled={busy || preview.summary.ok === 0} onClick={() => void runApply()}>
                  {busy ? "등록 중입니다" : `정상 ${preview.summary.ok}건 등록`}
                </ProductButton>
              ) : (
                <ProductButton type="button" className="button button-primary" disabled={!ready} onClick={() => void runPreview()}>
                  {busy ? "확인 중입니다" : "미리보기"}
                </ProductButton>
              )}
            </ConsoleFormActions>
          </>
        )}
      </div>
    </ConsoleDialog>
  );
}

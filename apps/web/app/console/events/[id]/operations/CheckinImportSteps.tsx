"use client";

// 휴대용 스캐너 기록 넣기: 인터넷 없이 따로 찍어 둔 기록(TXT·CSV·엑셀)을 고르고, 어느 출입구의 무슨 기록인지 답하고, 서버가 줄마다 확인한 결과를 본 뒤에 넣는다.
// 파일은 이 기기에서 읽고, 맞는 기록인지는 서버만 정한다(server/commands/checkin-import.js). 넣지 못한 줄은 이유와 함께 그대로 보인다.

import { useRef, useState } from "react";
import {
  MAX_IMPORT_ROWS, excelSerialToText, guessColumns, parseCheckinTxt, parseCsvGrid, rowsFromGrid, type Grid, type ImportLine,
} from "../../../../../lib/checkin-import-file";
import { SheetIcon } from "../../../console-ui/ConsoleIcons";
import StepDialog, { type StepQuit } from "../../../console-ui/StepDialog";
import { StepChoice, StepLine, StepList, StepNote } from "../../../console-ui/StepParts";
import { friendlyError } from "../live-board/live-board-model";
import { useRunCommand } from "../live-board/use-run-command";
import { actionWord, type GateAction } from "./gate-model";

type Row = { line: number; status: string; reason?: string; name?: string };
type Preview = { batchHash: string; summary: { total: number; ok: number }; rows: Row[] };
type Step = "file" | "qr" | "at" | "gate" | "action" | "check" | "done";

const MAX_BYTES = 5 * 1024 * 1024;
// 서버는 1MB가 넘는 요청을 받지 않는다. 보내기 전에 말한다.
const MAX_BODY_CHARS = 1000000;
const TOO_LARGE = "파일이 너무 큽니다. 5,000줄 이하로 나눠 올려 주세요.";
const TOO_MANY = `한 번에 ${MAX_IMPORT_ROWS.toLocaleString("ko-KR")}건까지 등록할 수 있습니다. 파일을 나눠 올려 주세요.`;
const SHOWN_ROWS = 200;
const STATUS_WORDS: Record<string, string> = {
  DUPLICATE_IN_FILE: "파일 안에 두 번 있음", ALREADY_RECORDED: "이미 등록됨", BAD_QR: "잘못된 QR", OTHER_EVENT: "다른 행사 QR", NOT_ELIGIBLE: "입장할 수 없는 참가자", BAD_TIME: "시각이 잘못됨", FUTURE_TIME: "아직 오지 않은 시각", CONFLICT: "확인 필요",
};
const QUIT: StepQuit = { question: "그만 등록할까요?", sub: "아직 아무 기록도 넣지 않았습니다.", stay: "계속하기", leave: "그만두기" };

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

export default function CheckinImportSteps({ eventId, gates, onClose, onDone }: {
  eventId: string; gates: Array<{ id: string; name: string; action: GateAction | null }>; onClose: () => void; /** 등록한 뒤 한 줄. */ onDone: (text: string) => void;
}) {
  const send = useRunCommand(eventId);
  const field = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState<Step>("file");
  const [file, setFile] = useState("");
  const [grid, setGrid] = useState<Grid | null>(null);
  const [columns, setColumns] = useState({ hasHeader: true, qr: -1, at: -1 });
  const [lines, setLines] = useState<ImportLine[]>([]);
  const [gateId, setGateId] = useState(gates.length === 1 ? gates[0].id : "");
  const [action, setAction] = useState<GateAction | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [left, setLeft] = useState<Row[]>([]);
  const [added, setAdded] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const go = (next: Step) => { setError(""); setStep(next); };
  const gate = gates.find((one) => one.id === gateId);
  const afterFile = (): Step => (gateId ? "action" : "gate");

  async function choose(picked: File | undefined) {
    if (!picked || busy) return;
    setError("");
    if (picked.size > MAX_BYTES) { setError("파일은 5MB 이하여야 합니다."); return; }
    setBusy(true);
    try {
      const kind = picked.name.toLowerCase().split(".").pop() ?? "";
      if (!["txt", "csv", "tsv", "xlsx"].includes(kind)) throw new Error("TXT, CSV, 엑셀(xlsx) 파일만 올릴 수 있습니다.");
      const table = kind === "txt" ? null : kind === "xlsx" ? await readWorkbook(await picked.arrayBuffer()) : parseCsvGrid(await picked.text());
      const guess = table ? guessColumns(table) : { hasHeader: false, qr: 0, at: 1 };
      const rows = table ? rowsFromGrid(table, guess.qr, guess.at, guess.hasHeader) : parseCheckinTxt(await picked.text());
      if (table ? table.length < 1 : !rows.length) throw new Error("등록할 기록이 없습니다.");
      if ((table?.length ?? rows.length) > MAX_IMPORT_ROWS + (table ? 1 : 0)) throw new Error(TOO_MANY);
      setFile(picked.name); setGrid(table); setColumns(guess); setLines(rows); setPreview(null);
      go(table && guess.qr < 0 ? "qr" : table && guess.at < 0 ? "at" : afterFile());
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "파일을 읽지 못했습니다.");
    } finally { setBusy(false); }
  }
  function map(next: Partial<typeof columns>) {
    const wanted = { ...columns, ...next };
    setColumns(wanted);
    setPreview(null);
    if (grid) setLines(rowsFromGrid(grid, wanted.qr, wanted.at, wanted.hasHeader));
    go(wanted.qr < 0 ? "qr" : wanted.at < 0 ? "at" : afterFile());
  }

  /** 서버가 줄마다 확인한다. 아직 저장하지 않는다. */
  async function check(way: GateAction, rows = lines) {
    setAction(way);
    setError("");
    const payload = { deskId: gateId, action: way, rows };
    if (JSON.stringify(payload).length > MAX_BODY_CHARS) { setError(TOO_LARGE); return; }
    setBusy(true);
    const outcome = await send("check.import-preview", payload);
    setBusy(false);
    if (!outcome.ok) { setError(friendlyError(outcome.status, outcome.code, outcome.message)); return; }
    setPreview(outcome.data as unknown as Preview);
    go("check");
  }
  async function apply() {
    if (!preview || !action) return;
    setBusy(true);
    setError("");
    const outcome = await send("check.import-apply", { deskId: gateId, action, rows: lines, batchHash: preview.batchHash });
    setBusy(false);
    if (!outcome.ok) { setError(friendlyError(outcome.status, outcome.code, outcome.message)); return; }
    const count = Number(outcome.data.applied) || 0;
    const rest = ((outcome.data.rows ?? []) as Row[]).filter((row) => row.status !== "OK");
    onDone(`${gate?.name ?? "출입구"}에 ${actionWord(action)} 기록 ${count.toLocaleString("ko-KR")}건을 등록했습니다.${rest.length ? ` ${rest.length}건은 넣지 않았습니다.` : ""}`);
    setLeft(rest);
    setAdded(count);
    if (rest.length) go("done"); else onClose();
  }

  const common = { busy, error, onClose, quit: file && step !== "done" ? QUIT : null };
  const problems = (rows: Row[]) => (rows.length ? (
    <>
      <StepNote>{`넣을 수 없는 ${rows.length.toLocaleString("ko-KR")}건${rows.length > SHOWN_ROWS ? ` (앞 ${SHOWN_ROWS}건만 보입니다)` : ""}`}</StepNote>
      <StepList label="넣을 수 없는 줄" items={rows.slice(0, SHOWN_ROWS).map((row) => ({ key: String(row.line), lead: `${row.line}줄`, title: [STATUS_WORDS[row.status] ?? row.status, row.name].filter(Boolean).join(" · "), note: row.reason }))} />
    </>
  ) : null);

  if (step === "file") {
    return (
      <StepDialog {...common} stepKey="file" progress={0.2} question="휴대용 스캐너의 기록 파일을 골라 주세요" sub="인터넷 없이 스캐너로만 찍어 둔 입장·퇴장 기록을 넣을 때 씁니다. 이 화면에서 찍었다면 넣을 것이 없습니다."
        primary={{ label: busy ? "읽는 중입니다" : "파일 고르기", icon: <SheetIcon />, onPress: () => field.current?.click() }}>
        <input ref={field} type="file" className="sr-only" tabIndex={-1} aria-label="휴대용 스캐너의 기록 파일" accept=".txt,.csv,.tsv,.xlsx" onChange={(event) => { void choose(event.target.files?.[0]); event.target.value = ""; }} />
        <StepNote>{`TXT·CSV·엑셀 파일, 한 번에 ${MAX_IMPORT_ROWS.toLocaleString("ko-KR")}건까지 됩니다. TXT는 한 줄에 「QR코드 2026/12/01 09:00:00」처럼 적습니다.`}</StepNote>
      </StepDialog>
    );
  }
  if (step === "qr" || step === "at") {
    const head = grid?.[0]?.cells ?? [];
    const sample = grid?.[columns.hasHeader ? 1 : 0]?.cells ?? [];
    return (
      <StepDialog {...common} stepKey={step} progress={step === "qr" ? 0.35 : 0.45} question={step === "qr" ? "QR 코드가 적힌 칸은 어디인가요?" : "찍은 시각이 적힌 칸은 어디인가요?"} sub={file} onBack={() => go("file")}>
        {(head.length >= sample.length ? head : sample).map((_, index) => (
          <StepChoice key={index} title={(columns.hasHeader && head[index]) || `${index + 1}번째 칸`} note={sample[index]?.slice(0, 60) || "비어 있음"} go selected={columns[step] < 0 ? undefined : columns[step] === index} onPress={() => map({ [step]: index })} />
        ))}
      </StepDialog>
    );
  }
  if (step === "gate") {
    return (
      <StepDialog {...common} stepKey="gate" progress={0.55} question="어느 출입구에서 찍은 기록인가요?" sub={`${file} · ${lines.length.toLocaleString("ko-KR")}건`} onBack={() => go("file")}>
        {gates.map((one) => <StepChoice key={one.id} title={one.name} note={actionWord(one.action)} go data-choice={one.id} onPress={() => { setGateId(one.id); setPreview(null); go("action"); }} />)}
      </StepDialog>
    );
  }
  if (step === "action") {
    return (
      <StepDialog {...common} stepKey="action" progress={0.75} question="입장 기록인가요, 퇴장 기록인가요?" sub="한 파일에는 한 가지만 넣을 수 있습니다. 시각은 한국 시간으로 읽습니다." onBack={() => go(gates.length > 1 ? "gate" : "file")}>
        <StepChoice title="입장" note="들어온 기록입니다" go disabled={busy} data-choice="IN" onPress={() => void check("IN")} />
        <StepChoice title="퇴장" note="나간 기록입니다" go disabled={busy} data-choice="OUT" onPress={() => void check("OUT")} />
      </StepDialog>
    );
  }
  if (step === "check" && preview && action) {
    const bad = preview.rows.filter((row) => row.status !== "OK");
    return (
      <StepDialog {...common} stepKey="check" progress={1} onBack={() => go("action")}
        question={preview.summary.ok ? `${preview.summary.ok.toLocaleString("ko-KR")}건을 등록할까요?` : "넣을 수 있는 기록이 없습니다"} sub={preview.summary.ok ? "아직 저장하지 않았습니다. 넣을 수 없는 줄은 빼고 등록합니다." : "아래 이유를 확인하고 파일을 고쳐 다시 올려 주세요."}
        primary={preview.summary.ok ? { label: "등록하기", onPress: () => void apply() } : { label: "다른 파일 고르기", onPress: () => go("file") }}>
        <StepLine label="파일" value={`${file} · ${preview.summary.total.toLocaleString("ko-KR")}건`} disabled={busy} onPress={() => go("file")} />
        {grid ? <StepLine label="QR 코드 · 찍은 시각" value={[columns.qr, columns.at].map((index) => (columns.hasHeader && grid[0]?.cells[index]) || `${index + 1}번째 칸`).join(" · ")} disabled={busy} onPress={() => go("qr")} /> : null}
        <StepLine label="출입구" value={`${gate?.name ?? ""} · ${actionWord(action)}`} disabled={busy} onPress={() => go(gates.length > 1 ? "gate" : "action")} />
        {problems(bad)}
      </StepDialog>
    );
  }
  return <StepDialog {...common} stepKey="done" question={`${added.toLocaleString("ko-KR")}건을 등록했습니다`} sub="아래 줄은 넣지 않았습니다. 필요하면 파일을 고쳐 다시 올려 주세요." primary={{ label: "확인", onPress: onClose }}>{problems(left)}</StepDialog>;
}

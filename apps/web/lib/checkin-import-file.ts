// Reading a check-in record file in the browser (TXT, CSV, or an XLSX grid
// the caller already extracted). Nothing here judges a row: the server does
// that (check.import-preview). These helpers only turn a file into
// `{ line, qr, at }` rows and keep the original text of the time cell.

export type ImportLine = { line: number; qr: string; at: string };
export type Grid = Array<{ line: number; cells: string[] }>;

export const MAX_IMPORT_ROWS = 5000;

const TXT_ROW = /^(\S+)\s+(.+)$/;

/** TXT: one record per line, `QR코드 YYYY/MM/DD HH:MM:SS`. Blank lines are skipped. */
export function parseCheckinTxt(text: string): ImportLine[] {
  const rows: ImportLine[] = [];
  const lines = text.replace(/^﻿/, "").split(/\r\n|\r|\n/);
  lines.forEach((raw, index) => {
    const value = raw.trim();
    if (!value) return;
    const match = TXT_ROW.exec(value);
    // A line without a time still goes to the server, which names it BAD_TIME.
    rows.push(match ? { line: index + 1, qr: match[1], at: match[2].trim() } : { line: index + 1, qr: value, at: "" });
  });
  return rows;
}

/** CSV/TSV with quotes; the delimiter is the most common of comma, tab, semicolon in the first line. */
export function parseCsvGrid(text: string): Grid {
  const source = text.replace(/^﻿/, "");
  const first = source.split(/\r\n|\r|\n/, 1)[0] ?? "";
  const delimiter = [",", "\t", ";"].map((mark) => [mark, first.split(mark).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const grid: Grid = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  let line = 1;
  let rowLine = 1;
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (quoted) {
      if (char === '"') {
        if (source[i + 1] === '"') { cell += '"'; i += 1; } else quoted = false;
      } else {
        cell += char;
        if (char === "\n") line += 1;
      }
    } else if (char === '"' && cell === "") {
      quoted = true;
    } else if (char === delimiter) {
      row.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && source[i + 1] === "\n") i += 1;
      row.push(cell);
      if (row.some((value) => value.trim())) grid.push({ line: rowLine, cells: row.map((value) => value.trim()) });
      row = [];
      cell = "";
      line += 1;
      rowLine = line;
    } else {
      cell += char;
    }
  }
  if (quoted) throw new Error("따옴표가 닫히지 않은 CSV입니다.");
  row.push(cell);
  if (row.some((value) => value.trim())) grid.push({ line: rowLine, cells: row.map((value) => value.trim()) });
  return grid;
}

const pad = (value: number) => String(value).padStart(2, "0");

/** An Excel date serial as the wall-clock text the sheet shows (no time zone shift). */
export function excelSerialToText(serial: number): string {
  if (!Number.isFinite(serial) || serial < 1 || serial > 2958465) return String(serial);
  const ms = Math.round((serial - 25569) * 86400) * 1000;
  const date = new Date(ms);
  return `${date.getUTCFullYear()}/${pad(date.getUTCMonth() + 1)}/${pad(date.getUTCDate())} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`;
}

/** Best guess of which column holds the QR code and which the time, from the header and the data. */
export function guessColumns(grid: Grid): { hasHeader: boolean; qr: number; at: number } {
  const head = grid[0]?.cells ?? [];
  const columnCount = Math.max(0, ...grid.slice(0, 20).map((row) => row.cells.length));
  const named = (pattern: RegExp) => head.findIndex((cell) => pattern.test(cell.trim()));
  const hasHeader = head.length > 0 && !head.some((cell) => /^ET:/.test(cell) || /^\d{4}[/.-]\d{1,2}[/.-]\d{1,2}/.test(cell));
  const sample = grid.slice(hasHeader ? 1 : 0, 21);
  const byContent = (test: (cell: string) => boolean) => {
    for (let column = 0; column < columnCount; column += 1) {
      if (sample.length && sample.every((row) => test(row.cells[column] ?? ""))) return column;
    }
    return -1;
  };
  // Whole-word English names only: a loose /at/ would also pick "status" or "category".
  const QR_HEADER = /qr|큐알|티켓|ticket|코드/i;
  const AT_HEADER = /시간|시각|일시|^(time|date|datetime|timestamp|at|scanned[ _-]?at|checked[ _-]?at)$/i;
  const qr = hasHeader && named(QR_HEADER) >= 0 ? named(QR_HEADER) : byContent((cell) => /^ET:/.test(cell));
  const at = hasHeader && named(AT_HEADER) >= 0 ? named(AT_HEADER) : byContent((cell) => /^\d{4}[/.-]\d{1,2}[/.-]\d{1,2}/.test(cell));
  return { hasHeader, qr, at };
}

/** Rows for the server from a mapped grid. A column index below 0 means "not chosen" and yields no rows. */
export function rowsFromGrid(grid: Grid, qrColumn: number, atColumn: number, hasHeader: boolean): ImportLine[] {
  if (qrColumn < 0 || atColumn < 0) return [];
  return grid.slice(hasHeader ? 1 : 0).map((row) => ({
    line: row.line, qr: (row.cells[qrColumn] ?? "").trim(), at: (row.cells[atColumn] ?? "").trim(),
  }));
}

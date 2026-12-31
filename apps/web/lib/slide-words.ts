// PPT 한 쪽에서 글을 떼어 낸다 (owner 2026-12-30: 올린 PPT의 글을 결과 보고서에서 고친다).
// 화면 밖에 그려 놓은 쪽(slide-files.ts)을 보고 글상자마다 글·자리·글자 모양을 적은 뒤 그 글을 감춘다.
// 남은 것은 바탕 그림이 되고, 떼어 낸 글은 보고서의 글상자가 된다(report-pages.ts).
// 보고서의 글상자로 그릴 수 없는 글은 그림에 남긴다: 돌리거나 뒤집은 글, 세로글, 테두리·무늬로 꾸민 글자, 수식, 차트의 글, 다른 그림에 가린 글.

export type Look = { size: number; weight: 400 | 700 | 800; italic: boolean; color: string; /** 형광펜. 없으면 빈 글자. */ fill: string };
/** 글 한 덩이. 자리와 크기는 모두 그 쪽의 px이다. */
export type PageWords = {
  /** 한 줄 안에서 글자 모양이 바뀌는 곳마다 나뉜다(큰 숫자와 작은 단위). 대개는 하나다. */
  pieces: { text: string; look: Look }[];
  align: "left" | "center" | "right";
  valign: "top" | "middle" | "bottom";
  /** 글이 놓이는 칸의 왼쪽과 폭. */
  left: number;
  room: number;
  /** 글이 차지하던 폭. */
  width: number;
  /** 첫 줄과 끝 줄에서 글자가 서 있는 높이(밑선). */
  first: number;
  last: number;
  lines: number;
};

type Area = { left: number; right: number; top: number; bottom: number };
type Run = { text: string; look: Look; /** 탭으로 나뉜 칸. */ cell: number; /** 위첨자·아래첨자. */ raised: boolean; /** 글머리표. */ mark: boolean; boxes: (Area & { base: number })[] };
/** 함께 떼거나 함께 남기는 글. nodes = 떼면 감출 문단. */
type Found = { words: PageWords[]; nodes: HTMLElement[]; table: Element | null };
type Covered = (block: HTMLElement, text: Area) => boolean;

/** 글상자 하나에 묶는 글자 수(보고서의 글상자는 2,000자까지). */
const LONGEST = 1900;

/** 쪽 번호를 두르는, 눈에 보이지 않는 글자. 그림에 남아도 티가 나지 않고, 떼면 그 자리의 쪽 번호가 된다. */
const MARK = "\u2060";
const MARKED = /\u2060\d+\u2060/g;
/** 쪽 번호 칸을 여느 글로 바꾸고 표시만 남긴다. 번호는 마스터와 레이아웃에 놓인 것까지 쪽을 그릴 때 채운다(numberPage). */
export const markNumbers = (xml: string): string => xml.replace(/<a:fld\b[^>]*\btype="slidenum"[^>]*(?<!\/)>[\s\S]*?<\/a:fld>/gi, (field) => field
  .replace(/\s+type="slidenum"/i, "").replace(/<a:t(?:\s*\/>|>[^<]*<\/a:t>)/, `<a:t>${MARK}0${MARK}</a:t>`));
export function numberPage(page: HTMLElement, number: number): void {
  const texts = document.createTreeWalker(page, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) {
    const text = texts.currentNode as Text;
    if (text.data.includes(MARK)) text.data = text.data.replace(MARKED, `${MARK}${number}${MARK}`);
  }
}

/** 딩뱃 글꼴의 글자가 그 글꼴에서 그려지는 모양. */
const SIGNS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  wingdings: { l: "●", n: "■", o: "□", q: "□", u: "◆", v: "◆", "§": "▪", "¨": "□", "Ø": "▶", "à": "→", "è": "→", "ð": "→", "ü": "✓", "û": "✗", "þ": "☑", "«": "★", "¡": "○" },
  "wingdings 3": { p: "▲", q: "▼", t: "◀", u: "▶", "}": "▶" },
  symbol: { "·": "•", "®": "→" },
};
/** 딩뱃 글꼴로 쓴 글을 보고서의 글꼴에 있는 같은 모양으로 바꾼다. 모르는 모양은 글머리표면 점으로, 글이면 null. */
function drawn(text: string, { fontFamily }: CSSStyleDeclaration, mark: boolean): string | null {
  // 파일에 담겨 온 글꼴은 읽는 도구가 붙인 이름(__pptx_…)이 앞에 있다.
  const font = fontFamily.split(",").map((name) => name.replace(/["']/g, "").trim().toLowerCase()).find((name) => !name.startsWith("__")) ?? "";
  if (!/^(?:wingdings|webdings|symbol)/.test(font)) return text;
  let out = "";
  for (const letter of text) {
    const code = letter.charCodeAt(0);
    const sign = !letter.trim() || (code > 0xff && (code < 0xf000 || code > 0xf0ff)) ? letter : SIGNS[font]?.[String.fromCharCode(code & 0xff)] ?? (mark ? "•" : null);
    if (sign === null) return null;
    out += sign;
  }
  return out;
}
const small = (text: string, digits: string): string => text.replace(/[0-9]/g, (digit) => digits[Number(digit)]);
/** 줄 앞의 빈칸은 그려지지 않던 것이고(눈에 보이는 빈칸은 \u00a0이다), 줄 끝의 빈칸은 쓸 데가 없다. */
const tidy = (text: string): string => text.replace(/^ +/gm, "").replace(/[ \t\u00a0]+$/gm, "").replace(/\n+$/, "");
const plain = (text: string): string => text.replace(MARKED, "{{page}}").replace(/\u00a0/g, " ").replace(/[\u200b\u2060\ufeff]/g, "");

function ink(color: string): { hex: string; alpha: number } {
  const [red = 0, green = 0, blue = 0, alpha = 1] = (color.match(/[\d.]+/g) ?? []).map(Number);
  return { hex: `#${[red, green, blue].map((part) => Math.round(part).toString(16).padStart(2, "0")).join("").toUpperCase()}`, alpha };
}

const PRINT = { size: 64, width: 640, height: 100 };
const strokes = new Map<string, number>();
/** 획의 두께(글자 크기의 몇 배): 글자를 찍어, 칠해진 넓이를 둘레의 반으로 나눈다. */
function strokeOf({ fontStyle, fontWeight, fontFamily }: CSSStyleDeclaration, text: string): number {
  const font = `${fontStyle} ${fontWeight} ${PRINT.size}px ${fontFamily}`;
  const letters = (text.match(/[\p{L}\p{N}]/gu) ?? []).slice(0, 8).join("");
  if (!strokes.has(font) && letters.length > 1) {
    const canvas = Object.assign(document.createElement("canvas"), { width: PRINT.width, height: PRINT.height });
    const pen = canvas.getContext("2d", { willReadFrequently: true });
    if (!pen) return 0;
    Object.assign(pen, { font, textBaseline: "middle" });
    pen.fillText(letters, 4, PRINT.height / 2);
    const { data } = pen.getImageData(0, 0, PRINT.width, PRINT.height);
    const row = PRINT.width * 4;
    let [area, edge] = [0, 0];
    for (let at = 3; at < data.length - row; at += 4) {
      area += data[at];
      edge += Math.abs(data[at] - data[at + 4]) + Math.abs(data[at] - data[at + row]);
    }
    strokes.set(font, edge ? (area * 2) / edge / PRINT.size : 0);
  }
  return strokes.get(font) ?? 0;
}
/** 제목용 글꼴은 굵게를 켜지 않아도 굵다. 보고서의 글꼴에서 획이 가장 비슷한 굵기를 고른다(400은 0.06, 700은 0.1, 800은 0.11쯤). */
function weightOf(style: CSSStyleDeclaration, text: string): Look["weight"] {
  const stroke = strokeOf(style, text);
  return stroke >= 0.11 ? 800 : stroke >= 0.08 || Number(style.fontWeight) >= 600 ? 700 : 400;
}

/** 글자 모양. 보고서의 글상자로 그릴 수 없게 꾸민 글자면 null. */
function lookOf(style: CSSStyleDeclaration, size: number, text: string): Look | null {
  const color = ink(style.color);
  if (color.alpha < 0.1 || style.backgroundClip === "text" || style.maskImage !== "none" || parseFloat(style.webkitTextStrokeWidth) > 0) return null;
  const fill = ink(style.backgroundColor);
  return { size, weight: weightOf(style, text), italic: style.fontStyle !== "normal", color: color.hex, fill: fill.alpha > 0.5 ? fill.hex : "" };
}
const alike = (a: Look, b: Look): boolean => Math.abs(a.size - b.size) < 0.6 && a.weight === b.weight && a.italic === b.italic && a.color === b.color && a.fill === b.fill;

let pen: CanvasRenderingContext2D | null = null;
const rises = new Map<string, number>();
/** 글자 상자의 위에서 밑선까지가 상자 높이의 얼마인지. 글꼴마다 다르다. */
function riseOf({ fontStyle, fontWeight, fontFamily }: CSSStyleDeclaration): number {
  const font = `${fontStyle} ${fontWeight} 100px ${fontFamily}`;
  if (!rises.has(font)) {
    pen ??= document.createElement("canvas").getContext("2d");
    if (pen) pen.font = font;
    const { fontBoundingBoxAscent: up = 80, fontBoundingBoxDescent: down = 20 } = pen?.measureText("가") ?? {};
    rises.set(font, up / (up + down));
  }
  return rises.get(font)!;
}

/** 쪽 안에서 똑바로 서 있으면 그 배율(칸에 맞춰 줄인 글은 1보다 작다). 돌렸거나 뒤집었거나 비치는 글이면 0. */
function uprightScale(block: HTMLElement, page: HTMLElement): number {
  let matrix = new DOMMatrix();
  for (let at: HTMLElement | null = block; at && at !== page; at = at.parentElement) {
    const { transform, opacity } = getComputedStyle(at);
    if (Number(opacity) < 0.95) return 0;
    if (transform !== "none") matrix = new DOMMatrix(transform).multiply(matrix);
  }
  const straight = matrix.is2D && Math.abs(matrix.b) < 0.002 && Math.abs(matrix.c) < 0.002 && matrix.a > 0 && Math.abs(matrix.a - matrix.d) < 0.01;
  return straight ? matrix.a : 0;
}

/** 문단의 글을 모양이 바뀌는 곳마다 나눈다. 옮길 수 없는 글이 섞여 있으면 null. */
function runsOf(paragraph: HTMLElement, frame: DOMRect, scale: number): Run[] | null {
  const runs: Run[] = [];
  const range = document.createRange();
  let cell = 0;
  const walk = (node: Node): boolean => {
    if (node instanceof Text) {
      const at = node.parentElement;
      if (!at || !node.data) return true;
      const style = getComputedStyle(at);
      const raise = style.verticalAlign.endsWith("%") ? parseFloat(style.verticalAlign) : 0;
      const raised = Math.abs(raise) >= 20;
      // 읽는 도구(pptx-renderer)는 첨자를 65% 크기로 그린다.
      const look = lookOf(style, parseFloat(style.fontSize) * scale * (raised ? 1 / 0.65 : 1), node.data);
      if (!look) return !node.data.trim();
      const rise = riseOf(style);
      // 글머리표는 첫 조각이다. 내어 쓴 것은 폭이 정해져 있고, 아니면 「•」 「1.」 「(가)」처럼 생겼다.
      const mark = at === paragraph.firstElementChild && at.nextElementSibling !== null && / $/.test(node.data) && (at.style.width !== "" || /^(?:[^\p{L}\p{N}]|\(?[\p{L}\d]{1,4}[.)]) $/u.test(node.data));
      let from = 0;
      for (const [index, part] of node.data.split("\t").entries()) {
        if (index) cell += 1;
        if (part) {
          range.setStart(node, from);
          range.setEnd(node, from + part.length);
          const words = drawn(style.textTransform === "uppercase" ? part.toUpperCase() : part, style, mark);
          if (words === null) return false;
          runs.push({
            text: raised ? small(words, raise > 0 ? "⁰¹²³⁴⁵⁶⁷⁸⁹" : "₀₁₂₃₄₅₆₇₈₉") : words, look, cell, raised, mark,
            boxes: [...range.getClientRects()].filter((box) => box.width > 0.2).map((box) => ({
              left: box.left - frame.left, right: box.right - frame.left, top: box.top - frame.top, bottom: box.bottom - frame.top, base: box.top + box.height * rise - frame.top,
            })),
          });
        }
        from += part.length + 1;
      }
      return true;
    }
    if (!(node instanceof HTMLElement)) return true;
    if (node.className === "pptx-math") return false;
    if (node.dataset.pptxTabStop) { cell += 1; return true; }
    // 줄 높이를 pt로 정한 문단은 줄마다 div로 나뉘어 있다.
    const last = runs.at(-1);
    if (last && (node.localName === "br" || (node.localName === "div" && node.previousElementSibling?.localName === "div"))) last.text += "\n";
    return [...node.childNodes].every(walk);
  };
  return [...paragraph.childNodes].every(walk) ? runs : null;
}

const around = (boxes: readonly Area[]): Area => ({
  left: Math.min(...boxes.map((box) => box.left)), right: Math.max(...boxes.map((box) => box.right)), top: Math.min(...boxes.map((box) => box.top)), bottom: Math.max(...boxes.map((box) => box.bottom)),
});

/** 가장 많은 글자가 쓰는 모양. 여러 줄에 걸친 문단은 한 글상자라 모양도 하나다. */
function mainLook(runs: readonly Run[]): Look {
  const counts: { look: Look; letters: number }[] = [];
  for (const run of runs) {
    const letters = run.mark || run.raised ? 0 : run.text.trim().length;
    const same = counts.find((count) => alike(count.look, run.look));
    if (same) same.letters += letters; else counts.push({ look: run.look, letters });
  }
  return counts.sort((a, b) => b.letters - a.letters)[0].look;
}

/** 한 줄의 글을 모양이 바뀌는 곳마다 나눈 조각. 빈칸·글머리표·첨자는 옆 조각에 붙는다. */
function piecesOf(runs: readonly Run[]): PageWords["pieces"] {
  const pieces: PageWords["pieces"] = [];
  let lead = "";
  for (const { text, look, mark, raised } of runs) {
    const last = pieces.at(-1);
    if (last && (!text.trim() || raised || alike(last.look, look))) last.text += text;
    else if (!text.trim() || mark) lead += text;
    else { pieces.push({ text: lead + text, look }); lead = ""; }
  }
  // 글머리표 바로 뒤에서 탭으로 벌린 줄에는 글머리표만 든 칸이 있다.
  if (!pieces.length && lead.trim()) pieces.push({ text: lead.trimEnd(), look: runs[0].look });
  return pieces;
}

const VALIGN: Readonly<Record<string, PageWords["valign"]>> = { center: "middle", middle: "middle", "flex-end": "bottom", bottom: "bottom" };

/** 글상자(또는 표의 칸) 하나의 글. 모양과 자리가 이어지는 문단은 한 덩이로 묶는다. */
function wordsIn(block: HTMLElement, paragraphs: readonly HTMLElement[], page: HTMLElement, covered: Covered): Found[] {
  const scale = uprightScale(block, page);
  const style = getComputedStyle(block);
  if (!scale || style.writingMode !== "horizontal-tb") return [];
  const frame = page.getBoundingClientRect();
  const table = block.closest("table");
  const valign = VALIGN[block.localName === "td" ? style.verticalAlign : style.justifyContent] ?? "top";
  const found: Found[] = [];
  /** 다음 문단이 이어질 수 있는 덩이와, 그 뒤에 빈 줄이 몇 개 있었는지. */
  let open = null as PageWords | null;
  let blanks = 0;
  for (const node of paragraphs) {
    const runs = runsOf(node, frame, scale);
    if (runs && !runs.some((run) => run.text.trim())) { blanks += 1; continue; }
    const skipped = blanks;
    const before = open;
    open = null;
    blanks = 0;
    const boxes = runs?.flatMap((run) => run.boxes) ?? [];
    if (!runs || !boxes.length) continue;
    const text = around(boxes);
    // 쪽 밖에 놓여 보이지 않는 글도 그대로 둔다.
    if (text.right <= 0 || text.left >= frame.width || text.bottom <= 0 || text.top >= frame.height || covered(block, text)) continue;
    const own = getComputedStyle(node);
    const align = own.textAlign === "center" ? "center" : own.textAlign === "right" || own.textAlign === "end" ? "right" : "left";
    const edge = node.getBoundingClientRect();
    const end = Math.max(edge.right - frame.left - parseFloat(own.paddingRight) * scale, text.right);
    // 쪽 밖까지 이어지는 칸은 쪽 끝에서 줄을 바꾼다.
    const right = align === "left" ? Math.min(end, frame.width) : end;
    const left = align === "left" ? text.left : Math.min(edge.left - frame.left + parseFloat(own.paddingLeft) * scale, text.left);
    const look = mainLook(runs);
    const rows: number[] = [];
    for (const { top, bottom } of boxes) if (!rows.some((row) => Math.abs(row - (top + bottom) / 2) < look.size / 2)) rows.push((top + bottom) / 2);
    const standing = runs.filter((run) => !run.raised).flatMap((run) => run.boxes);
    const [first, last] = [(standing[0] ?? boxes[0]).base, (standing.at(-1) ?? boxes[0]).base];
    const cells = [...new Set(runs.map((run) => run.cell))].map((cell) => runs.filter((run) => run.cell === cell)).filter((cell) => cell.some((run) => run.text.trim() && run.boxes.length));
    if (rows.length === 1 && (cells.length > 1 || piecesOf(runs).length > 1)) {
      const spans = cells.map((cell) => around(cell.flatMap((run) => run.boxes)));
      found.push({ nodes: [node], table, words: cells.map((cell, index) => ({
        pieces: piecesOf(cell).map((piece, at) => ({ ...piece, text: plain(piece.text.replace(at ? /\n+$/ : /^ +|\n+$/g, "")) })),
        valign, first, last: first, lines: 1, width: spans[index].right - spans[index].left,
        // 탭으로 벌려 놓은 글은 저마다 제자리에서 시작한다.
        ...(cells.length > 1 ? { align: "left" as const, left: spans[index].left, room: (spans[index + 1]?.left ?? right) - spans[index].left } : { align, left, room: right - left }),
      })) });
      continue;
    }
    const words = plain(tidy(runs.map((run, index) => (index && run.cell !== runs[index - 1].cell ? "  " : "") + run.text).join("")));
    if (words.length > LONGEST) continue;
    const width = text.right - text.left;
    const near = before && Math.abs(align === "left" ? before.left - left : align === "right" ? before.left + before.room - right : before.left + before.room / 2 - (left + right) / 2) < 3;
    if (before && near && before.align === align && alike(before.pieces[0].look, look) && before.pieces[0].text.length + words.length < LONGEST) {
      const until = Math.max(before.left + before.room, right);
      before.pieces[0].text += "\n".repeat(skipped + 1) + words;
      before.left = Math.min(before.left, left);
      before.room = until - before.left;
      before.width = Math.max(before.width, width);
      before.lines += skipped + rows.length;
      before.last = last;
      found.at(-1)?.nodes.push(node);
      open = before;
    } else {
      open = { pieces: [{ text: words, look }], align, valign, left, room: right - left, width, first, last, lines: rows.length };
      found.push({ nodes: [node], table, words: [open] });
    }
  }
  return found;
}

/** 칠해진 것: 그림, 색을 채운 도형과 칸. 선만 있는 도형은 글을 가리지 않는다. */
function paints(node: Element): boolean {
  if (/^(?:img|image|canvas|video)$/i.test(node.localName)) return true;
  const style = getComputedStyle(node);
  if (node instanceof SVGGeometryElement) return style.fill !== "none" && ink(style.fill).alpha * Number(style.fillOpacity) > 0.05;
  return node instanceof HTMLElement && (ink(style.backgroundColor).alpha > 0.05 || style.backgroundImage !== "none");
}

/** 글보다 앞에 놓여 글을 덮은 것이 있는지 답하는 함수. 떼어 낸 글은 맨 앞으로 나오므로, 덮인 글은 그림에 남겨야 한다. */
function coverOf(page: HTMLElement): Covered {
  const frame = page.getBoundingClientRect();
  const painted = [...page.querySelectorAll("*")].filter(paints).map((node) => ({ node, box: node.getBoundingClientRect() })).filter(({ box }) => box.width > 0 && box.height > 0);
  return (block, text) => {
    const area = Math.max(1, (text.right - text.left) * (text.bottom - text.top));
    return painted.some(({ node, box }) => {
      const wide = Math.min(text.right, box.right - frame.left) - Math.max(text.left, box.left - frame.left);
      const tall = Math.min(text.bottom, box.bottom - frame.top) - Math.max(text.top, box.top - frame.top);
      return wide > 0 && tall > 0 && (wide * tall) / area > 0.1 && !block.contains(node) && (block.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    });
  };
}

const countOf = (found: readonly Found[]): number => found.reduce((sum, item) => sum + item.words.reduce((pieces, words) => pieces + words.pieces.length, 0), 0);
const sizeOf = (item: Found): number => Math.max(...item.words.flatMap((words) => words.pieces.map((piece) => piece.look.size)));

/** 한 쪽에 놓을 수 있는 수를 넘으면 칸이 많은 표부터, 그다음은 작은 글부터 그림에 남긴다. */
function within(found: Found[], room: number): Found[] {
  let kept = found;
  while (countOf(kept) > room) {
    const cells = (table: Element) => countOf(kept.filter((item) => item.table === table));
    const biggest = [...new Set(kept.flatMap((item) => item.table ?? []))].sort((a, b) => cells(b) - cells(a))[0];
    const smallest = kept.reduce((least, item) => (sizeOf(item) < sizeOf(least) ? item : least));
    kept = kept.filter((item) => (biggest ? item.table !== biggest : item !== smallest));
  }
  return kept;
}

/** 그려 놓은 쪽에서 글을 떼고, 뗀 글은 그 자리에서 감춘다. room = 떼어 낼 수 있는 조각 수, packed = 그보다 많아 그림에 남긴 글이 있다. */
export function liftWords(page: HTMLElement, room: number): { words: PageWords[]; packed: boolean } {
  const blocks = new Map<HTMLElement, HTMLElement[]>();
  for (const node of page.querySelectorAll<HTMLElement>("div")) {
    // 읽는 도구가 글의 문단에만 붙이는 모양.
    if (node.style.overflowWrap !== "anywhere" || node.style.minWidth !== "0px" || !node.parentElement) continue;
    blocks.set(node.parentElement, [...(blocks.get(node.parentElement) ?? []), node]);
  }
  const covered = coverOf(page);
  const found = [...blocks].flatMap(([block, paragraphs]) => wordsIn(block, paragraphs, page, covered));
  const kept = within(found, room);
  for (const { nodes } of kept) for (const node of nodes) node.style.visibility = "hidden";
  return { words: kept.flatMap((item) => item.words), packed: kept.length < found.length };
}

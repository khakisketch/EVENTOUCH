// 「지울까요? 되돌릴 수 없습니다.」처럼 한 줄로 적힌 말에서 묻는 문장을 골라낸다.
// 묻는 문장은 창의 큰 글씨가 되고, 나머지는 그 아래 설명이 된다(ConsoleConfirm).

const OPEN = "‘“「『〈《(";
const CLOSE = "’”」』〉》)";

/** 문장으로 나눈다. 따옴표 안의 물음표와 마침표, 날짜(2026. 6. 13.)의 마침표에서는 나누지 않는다. */
function sentences(text: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let from = 0;
  for (let at = 0; at < text.length; at += 1) {
    const mark = text[at];
    if (OPEN.includes(mark)) depth += 1;
    else if (CLOSE.includes(mark)) depth = Math.max(0, depth - 1);
    const ends = mark === "\n" || (depth === 0 && /[.?!]/.test(mark) && /[가-힣]/.test(text[at - 1] ?? "") && /^(\s|$)/.test(text.slice(at + 1, at + 2)));
    if (!ends) continue;
    out.push(text.slice(from, at + 1).trim());
    from = at + 1;
  }
  out.push(text.slice(from).trim());
  return out.filter(Boolean);
}

/** 묻는 문장이 없으면 question은 빈 글자다. */
export function splitAsk(text: string): { question: string; rest: string } {
  const all = sentences(text);
  const at = all.findIndex((line) => line.endsWith("?"));
  return { question: at < 0 ? "" : all[at], rest: all.filter((_, index) => index !== at).join(" ") };
}

// Console preview of how a name or number fills its cells. The rule itself lives on the server
// (server/lucky-reveal.js decides the real cells); tests/lucky-reveal.test.cjs keeps this copy in step with it.

export function revealOrder(cells: number): number[] {
  return cells <= 1 ? Array.from({ length: Math.max(0, cells) }, (_, index) => index) : [0, cells - 1, ...Array.from({ length: cells - 2 }, (_, index) => index + 1)];
}

export function splitNameCells(name: string, cells: number): string[] {
  const chars = Array.from(name.trim());
  const count = Math.max(cells >= 2 ? cells : 3, Math.min(chars.length, 12));
  const out = Array.from({ length: count }, () => "");
  if (!chars.length) return out;
  out[0] = chars[0];
  if (chars.length === 1) return out;
  out[count - 1] = chars[chars.length - 1];
  const middle = chars.slice(1, -1);
  const slots = count - 2;
  if (!middle.length || slots < 1) return out;
  if (middle.length <= slots) {
    middle.forEach((char, index) => { out[1 + index] = char; });
    return out;
  }
  const base = Math.floor(middle.length / slots);
  const extra = middle.length % slots;
  let at = 0;
  for (let slot = 0; slot < slots; slot += 1) {
    const size = base + (slot < extra ? 1 : 0);
    out[1 + slot] = middle.slice(at, at + size).join("");
    at += size;
  }
  return out;
}

export function splitNumberCells(number: number, cells: number): string[] {
  const digits = String(Math.max(0, Math.trunc(number) || 0));
  return digits.padStart(Math.max(cells, digits.length, 1), "0").split("");
}

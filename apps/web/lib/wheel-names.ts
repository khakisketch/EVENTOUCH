// 룰렛 칸 안에 경품 이름을 적을 자리(소유자 2026-12-29: 이름은 돌림판 안에, 길거나 많으면 아래에 한 줄에 하나씩).
// 모든 이름이 같은 크기로 제 칸에 들어갈 때만 적는다. 하나라도 넘치면 null이고, 그때는 칸에 번호를 적고 이름은 돌림판 아래에 적는다.
// 길이는 모두 돌림판 그림의 단위(가로세로 320, 가운데 160)다. 첫 칸의 가운데가 맨 위에 온다.

/** 칸의 반지름. */
export const WHEEL_RIM = 148;
/** 가운데 흰 원의 반지름. */
export const WHEEL_HUB = 30;
/** 글자 크기는 큰 것부터 맞춰 본다. 가장 작은 것도 폭 320px 휴대폰에서 읽힌다. */
const SIZES = [20, 18, 16];
/** TV의 돌림판은 화면 높이만큼 커서 더 작은 글자도 멀리서 읽힌다(1080 화면에서 12는 32px쯤). */
export const STAGE_NAME_SIZES = [20, 18, 16, 14, 12];
/** 글의 가운데가 놓일 반지름. 안쪽부터 맞춰 보고, 칸이 좁으면 넓은 바깥쪽으로 간다. */
const RADII = [88, 94, 100, 106, 112, 118];
export const NAME_LINE = 1.2;
/** 글과 칸의 가장자리 사이. */
const GAP = 6;

export type WheelNames = { size: number; radius: number; lines: string[][] };

/** 글의 너비를 글자 크기의 배수로 어림한다. 실제 글꼴보다 조금 넉넉해서, 들어간다고 하면 들어간다. */
export function nameWidth(name: string): number {
  let sum = 0;
  for (const letter of name) sum += letter === " " ? 0.3 : /[A-Z0-9@%&]/u.test(letter) ? 0.76 : /[\u0021-\u024f]/u.test(letter) ? 0.62 : letter > "\uffff" ? 1.4 : 0.94;
  return sum;
}

/** 칸 하나에서 이 높이의 글이 가질 수 있는 가장 넓은 폭. 안쪽 모서리는 칸의 두 변에, 바깥 모서리는 둘레에 걸린다. */
function room(count: number, radius: number, height: number): number {
  const inner = radius - height / 2, outer = radius + height / 2, edge = WHEEL_RIM - GAP;
  if (inner < WHEEL_HUB + GAP || outer >= edge) return 0;
  const across = 2 * Math.sqrt(edge ** 2 - outer ** 2);
  return count > 2 ? Math.min(across, 2 * (inner * Math.tan(Math.PI / count) - GAP)) : across;
}

/** 한 줄로, 넘치면 낱말 사이에서 두 줄로 나눈다(two가 0이면 나누지 않는다). 그래도 넘치면 null이다. */
function lay(name: string, one: number, two: number): string[] | null {
  if (nameWidth(name) <= one) return [name];
  const words = name.split(" ");
  let best: string[] | null = null, least = two;
  for (let at = 1; at < words.length; at += 1) {
    const pair = [words.slice(0, at).join(" "), words.slice(at).join(" ")], widest = Math.max(...pair.map(nameWidth));
    if (widest <= least) { best = pair; least = widest; }
  }
  return best;
}

export function wheelNames(names: readonly string[], sizes: readonly number[] = SIZES): WheelNames | null {
  const labels = names.map((name) => name.trim().replace(/\s+/gu, " "));
  if (!labels.length || labels.some((label) => !label)) return null;
  // 큰 글자가 먼저고, 같은 크기면 모두 한 줄인 자리를 먼저 찾는다.
  for (const size of sizes) for (const rows of [1, 2]) for (const radius of RADII) {
    const one = room(labels.length, radius, size * NAME_LINE) / size, two = rows === 2 ? room(labels.length, radius, size * NAME_LINE * 2) / size : 0;
    const lines = labels.map((label) => lay(label, one, two));
    if (lines.every((line): line is string[] => line !== null)) return { size, radius, lines };
  }
  return null;
}

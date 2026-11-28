// Number-entry path for placing a booth on the map: the same normalized 0..1
// point the image click produces, typed as 0..100 percent so keyboard and
// screen-reader users can place a booth without the picture.

export type MapAxis = "x" | "y";
export type MapPercentResult = { ok: true; value: number } | { ok: false; message: string };

const AXIS_NAME: Record<MapAxis, string> = { x: "가로", y: "세로" };
const NUMBER = /^-?\d+(?:\.\d+)?$/;
// Without a final consonant when the digit is read aloud (2 이, 4 사, 5 오, 9 구).
const OPEN_DIGITS = new Set(["2", "4", "5", "9"]);

export function axisName(axis: MapAxis): string {
  return AXIS_NAME[axis];
}

/** Reads one typed percent (0..100) as a 0..1 fraction. Never rounds or clamps silently. */
export function parseMapPercent(raw: string, axis: MapAxis): MapPercentResult {
  const name = AXIS_NAME[axis];
  const text = raw.trim();
  if (!text) return { ok: false, message: `${name}가 비어 있습니다. 0에서 100 사이로 적어 주세요.` };
  if (!NUMBER.test(text)) return { ok: false, message: `${name}는 숫자로 적어 주세요. 0에서 100 사이입니다.` };
  const percent = Number(text);
  if (percent < 0 || percent > 100) return { ok: false, message: `${name}는 0에서 100 사이로 적어 주세요.` };
  return { ok: true, value: percent / 100 };
}

/** A stored 0..1 fraction as the whole percent shown to people. */
export function percentText(fraction: number): number {
  return Math.round(Math.min(1, Math.max(0, fraction)) * 100);
}

/** "가로 22% · 세로 34%" for lists. */
export function positionText(point: { x: number; y: number }): string {
  return `가로 ${percentText(point.x)}% · 세로 ${percentText(point.y)}%`;
}

function eulAfter(name: string): "을" | "를" {
  const last = name.trim().slice(-1);
  if (/\d/.test(last)) return OPEN_DIGITS.has(last) ? "를" : "을";
  const code = last.charCodeAt(0);
  if (code >= 0xac00 && code <= 0xd7a3) return (code - 0xac00) % 28 === 0 ? "를" : "을";
  return "를";
}

/** The status line announced once a position is accepted. */
export function placementMessage(boothName: string, point: { x: number; y: number }): string {
  return `${boothName}${eulAfter(boothName)} 가로 ${percentText(point.x)}%, 세로 ${percentText(point.y)}%에 지정했습니다`;
}

/** Text twin of the map picture: where every booth sits, for assistive technology. */
export function mapDescription(booths: Array<{ name: string; point: { x: number; y: number } | null }>): string {
  if (!booths.length) return "아직 위치를 지정한 부스가 없습니다.";
  return booths
    .map(({ name, point }) => `${name}: ${point ? `가로 ${percentText(point.x)}%, 세로 ${percentText(point.y)}%` : "위치 미지정"}`)
    .join(". ") + ".";
}

// 자동 안내의 저장 버튼 역할 (2026-11-28 결정). 변경이 있는 카드 가운데 마지막으로 만진 카드 하나만
// primary이고 나머지는 secondary다. 변경이 없는 카드의 저장은 비활성이라 역할을 따지지 않는다.

export type AutoNotifyKind = "confirmed" | "reminder";

const ORDER: AutoNotifyKind[] = ["confirmed", "reminder"];

export function autoSavePrimary(dirty: Record<AutoNotifyKind, boolean>, lastTouched: AutoNotifyKind | null): AutoNotifyKind | null {
  if (lastTouched && dirty[lastTouched]) return lastTouched;
  return ORDER.find((kind) => dirty[kind]) ?? null;
}

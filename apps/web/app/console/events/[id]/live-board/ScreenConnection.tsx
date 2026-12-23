// 발표 화면 창: 실행 팝업에서 「발표 화면」을 고르면 이 노트북의 다른 모니터에 연다.
// 주소와 연결 상태는 「실시간 화면 보기」에서 본다.

type WindowSlot = { left: number; top: number; width: number; height: number };

/** Window Management API로 다른 모니터 자리를 찾는다. 권한이 없거나 모니터가 하나면 null. */
async function secondaryScreenSlot(): Promise<WindowSlot | null> {
  try {
    const api = window as unknown as { getScreenDetails?: () => Promise<{ screens: Array<Record<string, number | boolean>>; currentScreen: unknown }> };
    if (typeof api.getScreenDetails !== "function") return null;
    const details = await api.getScreenDetails();
    const other = details.screens.find((screen) => screen !== details.currentScreen && screen.isInternal !== true) ?? details.screens.find((screen) => screen !== details.currentScreen);
    if (!other) return null;
    const num = (value: number | boolean | undefined, fallback: number) => (typeof value === "number" ? value : fallback);
    return { left: num(other.availLeft, num(other.left, 0)), top: num(other.availTop, num(other.top, 0)), width: num(other.availWidth, num(other.width, 1280)), height: num(other.availHeight, num(other.height, 720)) };
  } catch { return null; }
}

// 이 탭이 연 발표 화면 창 하나. 이미 열려 있으면 두 번 열지 않는다.
let presentation: Window | null = null;

/** 발표 화면(/screen/<주소>)을 새 창으로 연다. 이미 열려 있으면 그대로 둔다. 막히면 blocked. */
export async function openPresentation(slug: string, focus = false): Promise<{ blocked: boolean; placed: boolean; already: boolean }> {
  if (presentation && !presentation.closed) { if (focus) presentation.focus(); return { blocked: false, placed: false, already: true }; }
  const slot = await secondaryScreenSlot();
  const features = slot ? `popup=yes,left=${slot.left},top=${slot.top},width=${slot.width},height=${slot.height}` : "popup=yes,width=1280,height=720";
  presentation = window.open(`/screen/${encodeURIComponent(slug)}`, "eventouch-run-screen", features);
  return { blocked: !presentation, placed: Boolean(presentation && slot), already: false };
}

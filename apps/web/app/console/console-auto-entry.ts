// Event day (owner, 2026-12-14: "대행사가 여러개를 하지 않을 거 아니야"): when exactly one
// event is 진행 중, the first console visit of a browser tab opens that event's 개요 instead of
// the directory. Once per tab (sessionStorage), so 「전체 행사」 still shows the list; a fresh
// sign-in clears the mark so the next landing opens the live event again. No live event, or two
// or more, keeps the directory as it is.
const AUTO_ENTRY_KEY = "eventouch:console-auto-entry";

export function soleLiveEventId(events: ReadonlyArray<{ id: string; stage: string }>): string | null {
  const live = events.filter((event) => event.stage === "LIVE");
  return live.length === 1 ? live[0].id : null;
}

/** True the first time it is asked in this tab; false after that (and when storage is unavailable). */
export function takeConsoleAutoEntry(): boolean {
  try {
    if (window.sessionStorage.getItem(AUTO_ENTRY_KEY)) return false;
    window.sessionStorage.setItem(AUTO_ENTRY_KEY, "1");
    return true;
  } catch {
    return false;
  }
}

/** Called on a successful sign-in, so the landing that follows may open the live event. */
export function resetConsoleAutoEntry(): void {
  try {
    window.sessionStorage.removeItem(AUTO_ENTRY_KEY);
  } catch {
    // Storage blocked: the directory simply shows, as before.
  }
}

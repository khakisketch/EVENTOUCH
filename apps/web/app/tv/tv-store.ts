// /tv로 연결한 TV가 스스로 기억하는 것: 자기 화면 주소(토큰). 이 기기 안에만 있고 다른 곳으로 보내지 않는다.
// /tv를 열면 언제나 번호부터 나온다(소유자 2026-12-30: 다른 TV로 바꾸려고 열었더니 전 화면으로 넘어가 번호를 볼 수 없었다).
// 전에 나오던 화면은 before에 남겨 둔다. 버튼을 누르거나, 번호를 아무도 쓰지 않은 채 끝나면 번호 없이 그 화면으로 돌아간다.

const KEY = "eventouch:tv";
const TOKEN = /^[A-Za-z0-9_-]{20,200}$/;

/** 연결을 기다리는 번호와 그 번호가 끝나는 시각(ms). */
export type WaitingTv = { token: string; code: string; until: number };
export type SavedTv = { token: string } & Partial<Pick<WaitingTv, "code" | "until">> & { /** 번호를 받기 전에 나오던 화면의 주소. */ before?: string };

export function parseTv(raw: string | null): SavedTv | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Record<string, unknown> | null;
    if (!value || typeof value !== "object" || typeof value.token !== "string" || !TOKEN.test(value.token)) return null;
    const code = typeof value.code === "string" && /^\d{6}$/.test(value.code) ? value.code : undefined;
    const until = typeof value.until === "number" && Number.isFinite(value.until) ? value.until : undefined;
    const before = typeof value.before === "string" && TOKEN.test(value.before) && value.before !== value.token ? value.before : undefined;
    return { token: value.token, ...(code && until ? { code, until, ...(before ? { before } : {}) } : {}) };
  } catch {
    return null;
  }
}

/** /tv를 연 순간. 기다리던 번호가 있으면 이어 가고, 이미 연결했던 화면이면 before로 옮긴 다음 번호를 새로 받는다. */
export function openTv(saved: SavedTv | null): { waiting: WaitingTv | null; before: string } {
  if (!saved) return { waiting: null, before: "" };
  if (saved.code === undefined || saved.until === undefined) return { waiting: null, before: saved.token };
  return { waiting: { token: saved.token, code: saved.code, until: saved.until }, before: saved.before ?? "" };
}

export function readTv(): SavedTv | null {
  try { return parseTv(window.localStorage.getItem(KEY)); } catch { return null; }
}
export function saveTv(value: SavedTv): void {
  try { window.localStorage.setItem(KEY, JSON.stringify(value)); } catch { /* 저장을 막은 브라우저: 전 화면으로 돌아가는 버튼만 없다 */ }
}
export function clearTv(): void {
  try { window.localStorage.removeItem(KEY); } catch { /* 지울 것이 없다 */ }
}

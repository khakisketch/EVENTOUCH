// /tv로 연결한 TV가 스스로 기억하는 것: 번호와 함께 받은 자기 화면 주소(토큰) 하나. 이 기기 안에만 있고 어디로도 보내지 않는다.
// TV를 껐다 켜고 /tv를 다시 열면 번호 없이 바로 그 화면으로 간다.

const KEY = "eventouch:tv";
const TOKEN = /^[A-Za-z0-9_-]{20,200}$/;

export type SavedTv = { token: string; /** 아직 연결 전이면 번호와 그 번호가 끝나는 시각(ms). */ code?: string; until?: number };

export function parseTv(raw: string | null): SavedTv | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Record<string, unknown> | null;
    if (!value || typeof value !== "object" || typeof value.token !== "string" || !TOKEN.test(value.token)) return null;
    const code = typeof value.code === "string" && /^\d{6}$/.test(value.code) ? value.code : undefined;
    const until = typeof value.until === "number" && Number.isFinite(value.until) ? value.until : undefined;
    return { token: value.token, ...(code && until ? { code, until } : {}) };
  } catch {
    return null;
  }
}

export function readTv(): SavedTv | null {
  try { return parseTv(window.localStorage.getItem(KEY)); } catch { return null; }
}
export function saveTv(value: SavedTv): void {
  try { window.localStorage.setItem(KEY, JSON.stringify(value)); } catch { /* 저장을 막은 브라우저: 다음에 열 때 번호를 다시 받는다 */ }
}
export function clearTv(): void {
  try { window.localStorage.removeItem(KEY); } catch { /* 지울 것이 없다 */ }
}

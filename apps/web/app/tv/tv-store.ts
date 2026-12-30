// /tv로 연결한 TV가 스스로 기억하는 것: 자기 화면 주소(토큰). 이 기기 안에만 있고 다른 곳으로 보내지 않는다.
// /tv를 열면 언제나 번호부터 나온다(소유자 2026-12-30: 다른 TV로 바꾸려고 열었더니 전 화면으로 넘어가 번호를 볼 수 없었다).
// 전에 나오던 화면은 before에 남겨 둔다. 버튼을 누르거나, 번호를 아무도 쓰지 않은 채 끝나면 번호 없이 그 화면으로 돌아간다.
//
// 창 하나가 TV 한 대다(소유자 2026-12-30: TV마다 따로, 원하는 만큼). 기다리는 번호와 맡은 화면은 창마다 따로 적는다(sessionStorage):
// 한 PC에서 창을 여러 개 열어도 번호가 서로 다르다. 기기에는(localStorage) 마지막으로 연결한 화면만 남긴다: 껐다 켠 TV가 그것으로 돌아간다.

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

/**
 * /tv를 연 순간. own = 이 창이 적어 둔 것, last = 이 기기에 마지막으로 연결한 화면.
 * 이 창이 기다리던 번호가 있으면 이어 가고, 아니면 전에 나오던 화면만 before로 남기고 번호를 새로 받는다.
 */
export function openTv(own: SavedTv | null, last: SavedTv | null): { waiting: WaitingTv | null; before: string } {
  if (own?.code !== undefined && own.until !== undefined) return { waiting: { token: own.token, code: own.code, until: own.until }, before: own.before ?? "" };
  if (own) return { waiting: null, before: own.token };
  // 2026-12-30 전에는 기다리는 번호도 기기에 적었다. 그것은 다른 창의 번호일 수 있어, 그 전에 나오던 화면만 쓴다.
  return { waiting: null, before: (last?.code === undefined ? last?.token : last.before) ?? "" };
}

type Place = "sessionStorage" | "localStorage";
function read(place: Place): SavedTv | null {
  try { return parseTv(window[place].getItem(KEY)); } catch { return null; }
}
function write(place: Place, value: SavedTv | null): void {
  try {
    if (value) window[place].setItem(KEY, JSON.stringify(value)); else window[place].removeItem(KEY);
  } catch { /* 저장을 막은 브라우저: 전 화면으로 돌아가는 버튼만 없다 */ }
}

export function readTv(): { own: SavedTv | null; last: SavedTv | null } {
  return { own: read("sessionStorage"), last: read("localStorage") };
}
/** 기다리는 번호. 이 창만 안다. null = 적어 둔 것을 지운다. */
export function saveWaiting(value: SavedTv | null): void { write("sessionStorage", value); }
/** 이 창이 이 화면이 되었다. */
export function saveShown(token: string): void {
  write("sessionStorage", { token });
  write("localStorage", { token });
}
/** 없어진 화면을 잊는다. 다른 창이 마지막으로 연결한 화면은 그대로 둔다. */
export function forgetTv(token: string): void {
  const { own, last } = readTv();
  if (own?.token === token) write("sessionStorage", null);
  if (last?.token === token) write("localStorage", null);
}

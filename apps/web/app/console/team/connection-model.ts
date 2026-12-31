import { consoleFetch } from "../../../lib/console-api";

// 솔라피 연결의 모양과 요청 하나. 서버는 Secret을 돌려주지 않고 키의 끝 네 글자만 알려 준다.

export type Connection = {
  source: "SAVED" | "SERVER" | "NONE" | "UNREADABLE";
  connected: boolean;
  alimtalkReady: boolean;
  apiKeyEnd: string;
  sender: string;
  kakaoPfId: string;
  updatedAt: string | null;
  updatedBy: string;
  serverFallback: boolean;
};
/** null = 이 키에는 목록을 볼 권한이 없다. */
export type ConnectionOptions = { senders: string[] | null; channels: Array<{ id: string; name: string }> | null };
export type ConnectionAnswer<T> = { ok: true; data: T } | { ok: false; message: string };

export const digits = (value: string): string => value.replace(/\D/g, "");

export async function askConnection<T>(path: "" | "/options", method: "GET" | "POST" | "PUT" | "DELETE", body?: Record<string, unknown>): Promise<ConnectionAnswer<T>> {
  try {
    const response = await consoleFetch(`/api/messaging-connection${path}`, method === "GET" ? { cache: "no-store" } : {
      method, headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const data = await response.json().catch(() => null) as (T & { error?: unknown }) | null;
    if (response.ok && data) return { ok: true, data };
    return { ok: false, message: typeof data?.error === "string" ? data.error : "처리하지 못했습니다. 한 번 더 눌러 주세요." };
  } catch {
    return { ok: false, message: "연결하지 못했습니다. 한 번 더 눌러 주세요." };
  }
}

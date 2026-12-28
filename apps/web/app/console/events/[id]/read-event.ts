// 하나씩 묻는 창이 답을 받을 때마다 최신 행사를 읽는 한 길. 읽지 못하면 null이고, 부르는 쪽이 다시 누르게 한다.

import { consoleFetch } from "../../../../lib/console-api";

type Loose = Record<string, unknown>;

export async function readEvent(eventId: string): Promise<{ event: Loose; workspace: Loose } | null> {
  try {
    const response = await consoleFetch(`/api/events/${encodeURIComponent(eventId)}/bootstrap`, { cache: "no-store" });
    const state = response.ok ? ((await response.json()) as { state?: { events?: Array<Loose | null>; workspaces?: Record<string, Loose | undefined> } }).state : null;
    const event = state?.events?.find((item) => item?.id === eventId);
    const workspace = state?.workspaces?.[eventId];
    return event && workspace ? { event, workspace } : null;
  } catch { return null; }
}

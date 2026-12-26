// Pin a notice to the venue screen, or hand the screen back to its default rotation (V3.3 V33).
// Kept apart from the workspace so the decision can run on its own: the screen is read again right
// before sending, and a stale page never sends over what went on air since (a vote, quiz or draw).
// The send itself is the caller's (the workspace's postCommand: one idempotent id, response check).

import { iGaParticle } from "../../../../../lib/korean-particle.cjs";
import { SCREEN_IDLE_PAYLOAD, noticePinned, parseProgramScreen, sameScreenOutput, reviewedDisplaySnapshot, screenNowLabel, type ProgramScreen } from "../programs/program-display";

export type NoticeScreenMode = "pin" | "return";

export type NoticeScreenResult =
  | { kind: "sent" }
  /** The screen already is what was asked for: nothing is sent and it counts as done. */
  | { kind: "already"; message: string }
  /** The screen is not what the operator confirmed: nothing is sent and the current item is named. */
  | { kind: "declined"; message: string }
  /** The read failed: nothing is sent and the confirm stays open for another try. */
  | { kind: "unreadable"; message: string };

type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

/** The screen output as of now plus the workspace it was read from (독립 스크린 목록이 데스크를 같은 읽기에서 얻는다). */
export async function readScreenContext(eventId: string, fetcher: Fetcher): Promise<{ screen: ProgramScreen; workspace: Record<string, unknown> } | null> {
  try {
    const response = await fetcher(`/api/events/${encodeURIComponent(eventId)}/bootstrap`, { cache: "no-store" });
    if (!response.ok) return null;
    const boot = record(await response.json().catch(() => null));
    const state = record(boot?.state);
    const events = Array.isArray(state?.events) ? state.events : [];
    const event = events.map(record).find((item) => item?.id === eventId);
    const workspace = record(record(state?.workspaces)?.[eventId]);
    return event && workspace ? { screen: parseProgramScreen(event, workspace), workspace } : null;
  } catch {
    return null;
  }
}

/** The screen output as of now, read from the operator bootstrap without touching any screen state. */
export async function readScreen(eventId: string, fetcher: Fetcher): Promise<ProgramScreen | null> {
  return (await readScreenContext(eventId, fetcher))?.screen ?? null;
}

export function noticeScreenPayload(noticeId: string, mode: NoticeScreenMode): Record<string, unknown> {
  return mode === "return" ? SCREEN_IDLE_PAYLOAD : { type: "notice", noticeId };
}

export async function changeNoticeScreen({ noticeId, mode, seen, read, forget, send }: {
  noticeId: string;
  mode: NoticeScreenMode;
  /** The screen as the confirm was opened from it. */
  seen: ProgramScreen;
  read: () => Promise<ProgramScreen | null>;
  /** Called once the read is accepted: a cached command id from an earlier declined or lost try must not be replayed. */
  forget: () => void;
  send: (payload: Record<string, unknown>) => Promise<void>;
}): Promise<NoticeScreenResult> {
  const fresh = await read();
  if (!fresh) return { kind: "unreadable", message: "대형 화면의 최신 상태를 확인하지 못해 보내지 않았습니다. 다시 시도하세요." };
  forget();
  if (!fresh.screenOn) return { kind: "declined", message: "대형 화면 기능이 꺼져 있어 보내지 않았습니다. 행사 설정에서 켠 뒤 다시 시도하세요." };
  const pinned = noticePinned(fresh, noticeId);
  const changed = (what: string) => ({
    kind: "declined" as const,
    message: `대형 화면이 그사이 바뀌었습니다. 지금은 “${screenNowLabel(fresh)}”${iGaParticle(screenNowLabel(fresh))} 나가고 있어 ${what} 않았습니다. 확인한 뒤 다시 누르세요.`,
  });
  if (mode === "pin") {
    if (pinned) return { kind: "already", message: "이미 고정되어 있습니다." };
    if (!sameScreenOutput(seen, fresh)) return changed("이 공지를 고정하지");
  } else if (!pinned) {
    if (fresh.display.type === "idle") return { kind: "already", message: "이미 기본 안내입니다." };
    return changed("기본 안내로 돌리지");
  }
  if (!sameScreenOutput(seen, fresh)) return changed("출력을 바꾸지");
  await send({ ...noticeScreenPayload(noticeId, mode), expectedDisplay: reviewedDisplaySnapshot(fresh) });
  return { kind: "sent" };
}

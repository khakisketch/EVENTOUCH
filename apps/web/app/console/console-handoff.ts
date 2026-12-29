import { eventStageLabel } from "../event-stage";

// Cross-screen handoff contracts (UI only, no commands, no API surface).
// Team -> operations carries one staff account id (?assignAccount=) so the
// existing assignment dialog can preselect the person; the roster ->
// message handoff carries recipient ids (?to=, read by send-model
// sendStartFrom). Every reader below is total: absent or malformed input
// falls back to a safe default and never throws.

type TeamEventOption = { id: string; name: string; stage: string };

// Active stages lead, closed stages follow, unknown stages sort last.
// Array.sort is stable, so equal ranks keep their bootstrap order.
const TEAM_EVENT_STAGE_RANK: Record<string, number> = {
  DRAFT: 0,
  READY: 1,
  LIVE: 2,
  ENDED: 3,
  ARCHIVED: 4,
};

function teamEventStageRank(stage: string): number {
  const key = (stage || "").trim().toUpperCase();
  return TEAM_EVENT_STAGE_RANK[key] ?? 5;
}

function isKnownTeamEventStage(stage: string): boolean {
  const key = (stage || "").trim().toUpperCase();
  return Object.prototype.hasOwnProperty.call(TEAM_EVENT_STAGE_RANK, key);
}

export function sortTeamEventsForAssign<T extends TeamEventOption>(events: T[]): T[] {
  return [...events].sort(
    (a, b) => teamEventStageRank(a.stage) - teamEventStageRank(b.stage)
  );
}

// Option copy keeps the person, role and event choice readable: every
// option names the event and its server stage. Ended/archived events are
// never hidden; archived ones (read-only server-side) say so, and unknown
// stages read as needing confirmation instead of guessing a stage.
export function teamEventOptionLabel(event: TeamEventOption): string {
  const name = (event.name || "").trim() || event.id;
  const stage = (event.stage || "").trim().toUpperCase();
  if (!isKnownTeamEventStage(event.stage)) return `${name} · 단계 확인 필요`;
  const label = eventStageLabel(stage);
  if (stage === "ARCHIVED") return `${name} · ${label} · 읽기 전용`;
  return `${name} · ${label}`;
}

export function readAssignAccountParam(search: string): string {
  try {
    return (new URLSearchParams(search).get("assignAccount") ?? "").trim();
  } catch {
    return "";
  }
}

export function buildStaffAssignHandoffHref(eventId: string, accountId: string): string {
  return `/console/events/${encodeURIComponent(eventId)}/operations?assignAccount=${encodeURIComponent(accountId)}#ops-staff`;
}

/** 명단에서 고른 사람에게 보내기: 「보낸 내역」에서 「메시지 보내기」 팝업이 그 사람들을 받는 사람으로 정한 채 열린다. */
export function buildMessageHandoffHref(eventId: string, ids: string[]): string {
  const unique = [...new Set(ids.map((id) => id.trim()).filter(Boolean))];
  return `/console/events/${encodeURIComponent(eventId)}/messages?send=1&to=${encodeURIComponent(unique.join(","))}`;
}

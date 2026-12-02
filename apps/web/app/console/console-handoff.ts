import { eventStageLabel } from "../event-stage";

// Cross-screen handoff contracts (UI only, no commands, no API surface).
// Team -> operations carries one staff account id (?assignAccount=) so the
// existing assignment dialog can preselect the person; the roster ->
// message handoff carries recipient ids (?to=) plus an explicit recipient
// status filter (?status=). Every reader below is total: absent or malformed
// input falls back to a safe default and never throws.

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

// The composer already filters recipients by status; the handoff only names
// which filter to show. Absent means "leave the filter alone" (existing
// ?to= behavior); an unknown value falls back to the composer default.
const RECIPIENT_HANDOFF_STATUSES = ["APPROVED", "PENDING", "WAITLIST", "ALL"] as const;

export function readRecipientStatusHandoff(search: string): string | null {
  try {
    const raw = new URLSearchParams(search).get("status");
    if (raw === null) return null;
    const key = raw.trim().toUpperCase();
    return (RECIPIENT_HANDOFF_STATUSES as readonly string[]).includes(key)
      ? key
      : "APPROVED";
  } catch {
    return null;
  }
}

// Bulk-approval follow-up: exactly the ids just approved travel on the
// existing ?to= handoff, with the approved filter stated explicitly.
export function buildApprovedMessageHandoffHref(eventId: string, ids: string[]): string {
  return buildMessageHandoffHref(eventId, ids, "APPROVED");
}

// One person (참가자 상세) or any chosen set: the status filter is named only when it is one the composer accepts
// (readRecipientStatusHandoff), so a pending person is not hidden behind the approved filter; any other status
// leaves the filter alone (?to= only).
export function buildMessageHandoffHref(eventId: string, ids: string[], status?: string): string {
  const unique = [...new Set(ids.map((id) => id.trim()).filter(Boolean))];
  const key = status?.trim().toUpperCase() ?? "";
  const base = `/console/events/${encodeURIComponent(eventId)}/messages/compose?to=${encodeURIComponent(unique.join(","))}`;
  return key === "APPROVED" || key === "PENDING" || key === "WAITLIST" ? `${base}&status=${key}` : base;
}

// Preserve the legacy handoff's first-value semantics and ignore blank selections.
export function legacyMessageComposeHref(eventId: string, query: Record<string, string | string[] | undefined>): string | null {
  const first = (key: string) => {
    const value = query[key];
    return Array.isArray(value) ? value[0] : value;
  };
  const to = first("to");
  if (!to || !to.split(",").some((part) => part.trim())) return null;
  const next = new URLSearchParams({ to });
  for (const key of ["status", "closeReturn"]) {
    const value = first(key);
    if (value !== undefined) next.set(key, value);
  }
  return `/console/events/${encodeURIComponent(eventId)}/messages/compose?${next.toString()}`;
}

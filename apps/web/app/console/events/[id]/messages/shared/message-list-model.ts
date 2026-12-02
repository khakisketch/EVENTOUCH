// Pure list filter/count/sort helpers for the message list (plan §1 b10-b13, §3, §5 3-1).
//
// The list never rewrites the records: status buckets partition the nine
// server statuses without overlap, attention is an independent overlapping
// flag, and "전달 확인" is only what the server's record says, never an
// inference. Manual overdue rules reuse message-attention's
// messageNeedsAttention via Campaign; do not invent an
// automatic notice here if a record carries no autoNotice (plan §1 b13).
//
// Reads only, no React, no DOM.

import { hasValidScheduledInstant, messageNeedsAttention } from "../../../../../../lib/message-attention";
import type { Campaign } from "./message-model";

// Nine server statuses, partitioned without overlap (plan §1 b11).
export const LIST_STATUS_BUCKETS = {
  scheduled: ["SCHEDULED"],
  sent: ["SENDING", "ACCEPTED", "SENT", "SIMULATED"],
  failed: ["FAILED", "PARTIAL", "CANCELLED", "NEEDS_CONNECTION"],
} as const;

export type ListStatusBucket = keyof typeof LIST_STATUS_BUCKETS;
export type ListChannelFilter = "ALL" | "SMS" | "MMS" | "ALIMTALK";
export type ListSortMode = "scheduled-first" | "recent-first";

export type ListFilter = {
  bucket: ListStatusBucket | "all";
  attentionOnly: boolean;
  channel: ListChannelFilter;
  query: string;
};

const ALL_STATUSES: readonly string[] = [
  ...LIST_STATUS_BUCKETS.scheduled,
  ...LIST_STATUS_BUCKETS.sent,
  ...LIST_STATUS_BUCKETS.failed,
];

// A record counts as "확인 필요" exactly when the list's attention rules say
// so: the same messageNeedsAttention contract the history uses, plus a
// server-reported execution blocker (reservation errors deserving a second
// look). Overlap is intentional: an overdue reservation stays in its bucket.
// The blocked flag is provided separately because blocks live on the schedule
//projection, not on the campaign row.
export function listNeedsAttention(campaign: Campaign, now: number, blocked = false): boolean {
  // messageNeedsAttention already ORs the blocked flag (server-reported
  // execution blocker); no second OR here.
  return messageNeedsAttention(campaign as unknown, now, blocked);
}

// A channel group, not the composed type label: SMS/LMS share one billing
// family ("문자"), a photo text is MMS, and 알림톡 is its own channel.
// Unknown channels never vanish from the unfiltered list.
export function listChannelGroup(channel: string): "SMS" | "MMS" | "ALIMTALK" | "OTHER" {
  if (channel === "ALIMTALK") return "ALIMTALK";
  if (channel === "MMS") return "MMS";
  if (channel === "SMS" || channel === "LMS") return "SMS";
  return "OTHER";
}

function matchesChannel(campaign: Campaign, channel: ListChannelFilter): boolean {
  if (channel === "ALL") return true;
  if (channel === "SMS") return listChannelGroup(campaign.channel) === "SMS";
  if (channel === "MMS") return listChannelGroup(campaign.channel) === "MMS";
  return listChannelGroup(campaign.channel) === "ALIMTALK";
}

function matchesQuery(campaign: Campaign, query: string): boolean {
  const needle = query.trim().toLocaleLowerCase("ko-KR");
  if (!needle) return true;
  return campaign.title.toLocaleLowerCase("ko-KR").includes(needle);
}

export function applyListFilter(
  campaigns: readonly Campaign[],
  filter: ListFilter,
  now: number,
  blockedById?: ReadonlySet<string> | ReadonlyMap<string, unknown>,
): Campaign[] {
  return campaigns.filter((campaign) => {
    if (filter.bucket === "all") {
      // No status narrowing; an unknown status stays visible.
    } else if (!(LIST_STATUS_BUCKETS[filter.bucket] as readonly string[]).includes(campaign.status)) {
      return false;
    }
    const blocked = blockedById instanceof Map ? blockedById.has(campaign.id) : blockedById?.has(campaign.id) === true;
    if (filter.attentionOnly && !listNeedsAttention(campaign, now, blocked)) return false;
    if (!matchesChannel(campaign, filter.channel)) return false;
    if (!matchesQuery(campaign, filter.query)) return false;
    return true;
  });
}

function scheduledTime(campaign: Campaign): number | null {
  if (campaign.status !== "SCHEDULED" || !campaign.scheduled) return null;
  if (!hasValidScheduledInstant(campaign.scheduled)) return null;
  const at = Date.parse(campaign.scheduled);
  return Number.isFinite(at) ? at : null;
}

function recentTime(campaign: Campaign): number {
  const at = Date.parse(campaign.at);
  return Number.isFinite(at) ? at : 0;
}

// 발송 예정: the nearest valid reservation first. Remaining: the most
// recent record first. Unknown or malformed times sort last, stably.
export function sortListCampaigns(campaigns: readonly Campaign[], mode: ListSortMode): Campaign[] {
  const indexed = campaigns.map((campaign, index) => ({ campaign, index }));
  if (mode === "scheduled-first") {
    indexed.sort((a, b) => {
      const aAt = scheduledTime(a.campaign);
      const bAt = scheduledTime(b.campaign);
      if (aAt !== null && bAt !== null && aAt !== bAt) return aAt - bAt;
      if (aAt !== null && bAt === null) return -1;
      if (aAt === null && bAt !== null) return 1;
      const recent = recentTime(b.campaign) - recentTime(a.campaign);
      return recent !== 0 ? recent : a.index - b.index;
    });
  } else {
    indexed.sort((a, b) => {
      const recent = recentTime(b.campaign) - recentTime(a.campaign);
      return recent !== 0 ? recent : a.index - b.index;
    });
  }
  return indexed.map((item) => item.campaign);
}

// 이 목록의 화면에서 정한 분류를 그대로 센다: 버킷은 겹치지 않고,
// 확인 필요는 버킷과 겹쳐 셀 수 있다. `needsAttention`과 같은 규칙을
// 같은 `messageNeedsAttention`에서 읽는다.
export function countListBuckets(
  campaigns: readonly Campaign[],
  now: number,
  blockedById?: ReadonlySet<string> | ReadonlyMap<string, unknown>,
): { scheduled: number; sent: number; failed: number; attention: number } {
  let scheduled = 0;
  let sent = 0;
  let failed = 0;
  let attention = 0;
  for (const campaign of campaigns) {
    if ((LIST_STATUS_BUCKETS.scheduled as readonly string[]).includes(campaign.status)) scheduled += 1;
    else if ((LIST_STATUS_BUCKETS.sent as readonly string[]).includes(campaign.status)) sent += 1;
    else if ((LIST_STATUS_BUCKETS.failed as readonly string[]).includes(campaign.status)) failed += 1;
    const blocked = blockedById instanceof Map ? blockedById.has(campaign.id) : blockedById?.has(campaign.id) === true;
    if (listNeedsAttention(campaign, now, blocked)) attention += 1;
  }
  return { scheduled, sent, failed, attention };
}

// A reservation the detail drawer may offer to preload (plan §5 3-3).
// Mirrors the server's definitelyUnsent contract (cancelMessage in
// server/commands/content-results.js) as far as the parsed Campaign carries
// it, and fails closed on everything the parse drops: the server demands
// attempts === 0, no providerSubmission, no dispatchedAt and full
// snapshot/delivery consistency — a parsed row cannot prove those, so any
// hint of a prior submission attempt blocks the preload. An unconfirmed
// receipt blocks it like canReloadCampaign does.
export function reloadableReservation(
  campaign: Campaign,
): { ok: true; campaign: Campaign } | { ok: false; reason: "not-cancelled" | "not-a-reservation" | "acceptance-trace" } {
  if (campaign.status !== "CANCELLED") return { ok: false, reason: "not-cancelled" };
  if (!campaign.scheduled) return { ok: false, reason: "not-a-reservation" };
  const noAcceptanceTrace =
    campaign.attempts === 0 &&
    campaign.submissionId === null &&
    !campaign.submissionUnconfirmed &&
    !campaign.genericSubmissionUnconfirmed &&
    !campaign.deliveryUnconfirmed &&
    !campaign.providerGroupId &&
    campaign.genericAttemptActive !== true &&
    (campaign.acceptedCount === null || campaign.acceptedCount === 0);
  if (!noAcceptanceTrace) return { ok: false, reason: "acceptance-trace" };
  return { ok: true, campaign };
}

// "자동 안내"는 원본 기록이 직접 들고 있는 표식에서만 읽는다(서버 자동 안내가
// 만들고 bootstrap이 그대로 전달). 표식이 없으면 호출자는 "예약(자동 실행)"으로
// 쓰고 제목 등에서 추측하지 않는다. parseCampaign은 이 표식을 전달하지 않으므로
// 파싱된 Campaign이 아니라 bootstrap 원본 레코드에 쓴다.
// Returns the marker kind ("confirmed" | "reminder") or null.
export function autoNoticeKind(value: unknown): "confirmed" | "reminder" | null {
  const record = (typeof value === "object" && value !== null && !Array.isArray(value) ? value : null) as Record<string, unknown> | null;
  const marker = record?.autoNotice;
  if (typeof marker !== "object" || marker === null || Array.isArray(marker)) return null;
  const kind = (marker as Record<string, unknown>).kind;
  return kind === "confirmed" || kind === "reminder" ? kind : null;
}

export { ALL_STATUSES as LIST_ALL_STATUSES };

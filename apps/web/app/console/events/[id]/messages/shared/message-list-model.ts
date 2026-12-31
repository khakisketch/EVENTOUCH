// 보낸 내역 목록의 나누기와 차례. 기록을 바꾸지 않고 읽기만 한다. 「확인 필요」는 왼쪽 메뉴의 숫자와 같은 규칙(lib/message-attention)이다.

import { hasValidScheduledInstant, messageNeedsAttention } from "../../../../../../lib/message-attention";
import type { Campaign } from "./message-model";

// 2026-12-28 owner: 보낸 내역은 「알림톡 | 문자」로 나눈다. 알림톡이 아닌 것(모르는 채널도)은 모두 문자다.
export type ListFamily = "ALIMTALK" | "TEXT";
export type ListChannelFilter = "ALL" | ListFamily;
type ListSortMode = "scheduled-first" | "recent-first";

/** 아직 나가지 않은 것: 예약과, 발송 연결이 없어 멈춘 것. */
export const isWaiting = (campaign: Pick<Campaign, "status">): boolean => campaign.status === "SCHEDULED" || campaign.status === "NEEDS_CONNECTION";

/** blocked = 서버가 지금은 보낼 수 없다고 알린 예약. 기록이 아니라 예약 목록에 붙어 오므로 따로 받는다. */
export const listNeedsAttention = (campaign: Campaign, now: number, blocked = false): boolean => messageNeedsAttention(campaign, now, blocked);

export const listFamily = (channel: string): ListFamily => (channel === "ALIMTALK" ? "ALIMTALK" : "TEXT");

function scheduledTime(campaign: Campaign): number | null {
  return campaign.status === "SCHEDULED" && hasValidScheduledInstant(campaign.scheduled) ? Date.parse(campaign.scheduled) : null;
}

/** 줄에 적는 시각: 예약(취소한 예약도)은 보내기로 한 시각, 보낸 것은 실제로 나간 시각. 시각이 남지 않은 예약은 빈 글자다: 만든 때를 보낼 때처럼 적지 않는다. */
export function shownInstant(campaign: Pick<Campaign, "status" | "scheduled" | "at" | "sentAt">): string {
  return campaign.status === "SCHEDULED" || campaign.scheduled && campaign.status === "CANCELLED" ? campaign.scheduled : campaign.sentAt || campaign.at;
}

/** 줄에 적힌 시각대로 읽힌다. 읽을 수 없는 시각은 기록을 만든 때로 본다. */
function recentTime(campaign: Campaign): number {
  const shown = shownInstant(campaign);
  const at = Date.parse(hasValidScheduledInstant(shown) ? shown : campaign.at);
  return Number.isFinite(at) ? at : 0;
}

/** scheduled-first = 먼저 나갈 예약이 위. recent-first = 가장 최근 것이 위. 시각을 모르는 것은 끝이고, 같으면 받은 차례다. */
export function sortListCampaigns(campaigns: readonly Campaign[], mode: ListSortMode): Campaign[] {
  return campaigns.map((campaign, index) => ({ campaign, index })).sort((a, b) => {
    if (mode === "scheduled-first") {
      const [first, second] = [scheduledTime(a.campaign), scheduledTime(b.campaign)];
      if (first !== null && second !== null && first !== second) return first - second;
      if ((first === null) !== (second === null)) return first === null ? 1 : -1;
    }
    return recentTime(b.campaign) - recentTime(a.campaign) || a.index - b.index;
  }).map((item) => item.campaign);
}

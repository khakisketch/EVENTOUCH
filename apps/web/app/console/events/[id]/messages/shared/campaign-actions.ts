// 보낸 내역의 줄과 상세 팝업이 함께 쓰는 「지금 보내기·취소」 조건. 화면마다 따로 적으면 한쪽만 열리는 일이 생기므로 여기 한 곳에 둔다.
import { hasValidScheduledInstant } from "../../../../../../lib/message-attention";
import type { Campaign } from "./message-model";

export type CampaignActionInput = {
  nowMs: number;
  blocked: { reason: string; missing: number } | undefined;
  busy: boolean;
  messagesLocked: boolean;
  otherHistoryReceipt: boolean;
  retryAmbiguous: boolean;
  syncAmbiguous: boolean;
  cancelAmbiguous: boolean;
};

export function campaignActions(campaign: Pick<Campaign, "status" | "scheduled">, input: CampaignActionInput) {
  const { nowMs, blocked, retryAmbiguous, syncAmbiguous, cancelAmbiguous } = input;
  const due = hasValidScheduledInstant(campaign.scheduled) && Date.parse(campaign.scheduled) <= nowMs;
  const writeDisabled = input.busy || input.messagesLocked || input.otherHistoryReceipt;
  return {
    due,
    writeDisabled,
    ambiguous: retryAmbiguous || syncAmbiguous || cancelAmbiguous,
    canExecute: campaign.status === "SCHEDULED" && (due || retryAmbiguous),
    canCancel: campaign.status === "SCHEDULED" || campaign.status === "NEEDS_CONNECTION",
    executeDisabled: writeDisabled || syncAmbiguous || cancelAmbiguous || (Boolean(blocked) && !retryAmbiguous),
    cancelDisabled: writeDisabled || retryAmbiguous || syncAmbiguous || (blocked?.reason === "AUDIT_UNAVAILABLE" && !cancelAmbiguous),
  };
}

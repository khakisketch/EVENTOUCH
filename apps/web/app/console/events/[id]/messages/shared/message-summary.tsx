import type { ReactNode } from "react";
import { ALIMTALK_FALLBACK_NOTICE, ALIMTALK_NO_FALLBACK_NOTICE, type Campaign, channelLabel, formatDate, scheduleModeNotice } from "./message-model";

// Effect-command summaries, moved verbatim from the previous native
// confirms (counts, channel, cost, no-undo and schedule notices). Newlines
// render as breaks so no information is dropped inside the confirm region.
function confirmLines(message: string): ReactNode {
  const parts = message.split("\n");
  return parts.flatMap((line, index) => (index === 0 ? [line] : [<br key={index} />, line]));
}

function campaignCreateSummary(args: {
  channel?: string;
  scheduled: boolean;
  scheduledAt: string;
  simulate: boolean;
  isMms: boolean;
  count: number;
  riskLine: string;
  scheduleStatus: string;
  scheduleMode: "MANUAL" | "AUTO";
  smsFallback: boolean;
  // V3.3 결정 2: without a known provider connection a real reservation is allowed, but it waits for a manual run.
  connected: boolean;
  // Event-anchored reservations move with the event date; a fixed date does not (the review says which).
  anchorLabel?: string;
  bodyFirstLine?: string;
}): string {
  // One block so the operator sees who gets what before the long notices: count, channel, first line.
  const firstLine = (args.bodyFirstLine || "").trim();
  const digest = `받는 사람 ${args.count}명 · ${channelLabel(args.isMms ? "MMS" : args.channel || "SMS")}${firstLine ? ` · “${firstLine.length > 40 ? `${firstLine.slice(0, 40)}…` : firstLine}”` : ""}\n`;
  const fallbackLine = args.channel === "ALIMTALK" && !args.simulate ? `\n${args.smsFallback ? ALIMTALK_FALLBACK_NOTICE : ALIMTALK_NO_FALLBACK_NOTICE}` : "";
  if (args.scheduled) {
    const manualRun = args.simulate || args.scheduleMode !== "AUTO";
    const execution = `${manualRun ? "예약됨 · 직접 실행 필요\n" : ""}${args.simulate
      ? "모의 예약은 시각 이후 직접 실행하며, 실행해도 수신자에게 전달되지 않습니다."
      : `${args.scheduleMode === "AUTO" ? "자동 실행" : "수동 실행"} · ${args.scheduleStatus} ${scheduleModeNotice(args.scheduleMode)} 발송 후에는 되돌릴 수 없습니다.${args.connected || args.scheduleMode === "AUTO" ? "" : " 발송 연결이 없어 지금은 직접 실행이 기본이며, 실행 시점에 서버가 연결을 다시 확인합니다."}`}`;
    return `선택 ${args.count}명에게 ${args.simulate ? "모의 예약" : "예약"} 등록을 진행할까요?\n\n${digest}예약 시각: ${formatDate(args.scheduledAt)}${args.anchorLabel ? `\n${args.anchorLabel}` : ""}\n${execution}${args.isMms && !args.simulate ? " MMS 사진 문자로 발송되며 별도 요금이 발생합니다." : ""}${args.riskLine}${fallbackLine}`;
  }
  if (args.simulate) {
    return `선택 ${args.count}명에게 모의 발송 기록을 진행할까요?\n\n${digest}모의 발송은 실제로 전달되지 않습니다.${args.riskLine}${fallbackLine}`;
  }
  if (args.isMms) {
    return `선택 ${args.count}명에게 발송 요청을 진행할까요?\n\n${digest}MMS 사진 문자로 발송을 시도합니다. 별도 요금이 발생하며 발송은 되돌릴 수 없습니다.${args.riskLine}${fallbackLine}`;
  }
  return `선택 ${args.count}명에게 발송 요청을 진행할까요?\n\n${digest}공급사가 연결되어 있으면 즉시 실제 발송을 시도합니다. 발송은 되돌릴 수 없습니다.${args.riskLine}${fallbackLine}`;
}

function retrySummary(campaign: Campaign, label: "retry" | "execute"): string {
  // Stored mode, not the composer draft: a simulated reservation must never
  // execute under real-delivery/cost/no-undo wording.
  const storedSimulate = campaign.simulate === true;
  if (storedSimulate) {
    return "모의 예약을 실행할까요?\n\n예약 시각이 되어 실행하면 모의 기록으로 남습니다. 실행해도 수신자에게 전달되지 않습니다.";
  }
  if (label === "execute") {
    return `예약된 발송을 지금 실행할까요?\n\n공급사가 연결되어 있으면 즉시 실제 발송을 시도합니다. 발송은 되돌릴 수 없습니다.${campaign.channel === "ALIMTALK" ? `\n${campaign.smsFallback ? ALIMTALK_FALLBACK_NOTICE : ALIMTALK_NO_FALLBACK_NOTICE}` : ""}`;
  }
  return `재시도하면 공급사가 연결된 경우 즉시 다시 발송합니다. 미연동이면 연결 필요 상태로 남습니다.\n발송은 되돌릴 수 없습니다. 계속할까요?${campaign.channel === "ALIMTALK" ? `\n${campaign.smsFallback ? ALIMTALK_FALLBACK_NOTICE : ALIMTALK_NO_FALLBACK_NOTICE}` : ""}`;
}

function cancelSummary(campaign: Campaign): string {
  const scheduled = campaign.status === "SCHEDULED";
  return scheduled
    ? "예약을 취소할까요?\n\n취소하면 이후 발송 실행을 할 수 없습니다. 이미 공급사가 접수한 발송은 취소할 수 없습니다."
    : "발송 요청을 취소할까요?\n\n취소하면 이후 재시도로 발송되지 않습니다. 이미 공급사가 접수한 발송은 취소할 수 없습니다.";
}

export { confirmLines, campaignCreateSummary, retrySummary, cancelSummary };


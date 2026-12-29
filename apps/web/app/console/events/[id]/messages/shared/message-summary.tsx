import { eulParticle } from "../../../../../../lib/korean-particle.cjs";
import type { ReactNode } from "react";
import { ALIMTALK_FALLBACK_NOTICE, ALIMTALK_NO_FALLBACK_NOTICE, AUTO_OFF_NOTICE, type Campaign } from "./message-model";

// Effect-command summaries, moved verbatim from the previous native
// confirms (counts, channel, cost, no-undo and schedule notices). Newlines
// render as breaks so no information is dropped inside the confirm region.
function confirmLines(message: string): ReactNode {
  const parts = message.split("\n");
  return parts.flatMap((line, index) => (index === 0 ? [line] : [<br key={index} />, line]));
}

// 확인 팝업의 표(방법·받는 사람·보낼 때·내용)가 말하지 않는 것만 한 줄씩 적는다.
function campaignCreateSummary(args: {
  channel?: string;
  scheduled: boolean;
  simulate: boolean;
  isMms: boolean;
  riskLine: string;
  scheduleStatus: string;
  scheduleMode: "MANUAL" | "AUTO";
  smsFallback: boolean;
  connected: boolean;
  /** This server runs reservations by itself right now. */
  serverCanAuto: boolean;
  /** The reservation follows the event date (행사 하루 전 …). */
  followsEventDate: boolean;
}): string {
  const lines: string[] = [];
  if (args.riskLine) lines.push(args.riskLine);
  if (args.scheduled) {
    if (args.simulate) lines.push("연습 예약입니다. 시각이 되어 「보낸 내역」에서 눌러도 참가자에게는 가지 않습니다.");
    else if (args.scheduleMode === "AUTO") lines.push(args.serverCanAuto ? "정한 시각에 자동으로 나갑니다." : `${AUTO_OFF_NOTICE} ${args.scheduleStatus}`);
    else lines.push(`정한 시각이 지나면 「보낸 내역」에서 「지금 보내기」를 눌러야 나갑니다.${args.connected ? "" : " 그 전에 발송 연결을 해 두세요."}`);
    if (args.followsEventDate) lines.push("행사 날짜를 바꾸면 보낼 때도 함께 옮겨지고, 옮긴 시각이 이미 지났으면 예약이 취소됩니다.");
  } else if (args.simulate) lines.push("참가자에게는 가지 않고 「보낸 내역」에 연습으로 남습니다.");
  if (!args.simulate) {
    if (args.isMms) lines.push("사진 문자는 별도 요금이 듭니다.");
    if (args.channel === "ALIMTALK") lines.push(args.smsFallback ? ALIMTALK_FALLBACK_NOTICE : ALIMTALK_NO_FALLBACK_NOTICE);
    lines.push(args.scheduled ? "나간 뒤에는 취소할 수 없습니다." : "보낸 뒤에는 취소할 수 없습니다.");
  }
  return lines.join("\n");
}

function retrySummary(campaign: Campaign, label: "retry" | "execute"): string {
  // Stored mode, not the composer draft: a simulated reservation must never
  // execute under real-delivery/cost/no-undo wording.
  const storedSimulate = campaign.simulate === true;
  if (storedSimulate) {
    return `〈${campaign.title}〉\n「보낸 내역」에 연습 기록으로 남고 참가자에게는 가지 않습니다.`;
  }
  if (label === "execute") {
    return `〈${campaign.title}〉${eulParticle(campaign.title)} ${campaign.recipientIds.length}명에게 바로 보냅니다. 보낸 뒤에는 취소할 수 없습니다.${campaign.channel === "ALIMTALK" ? `\n${campaign.smsFallback ? ALIMTALK_FALLBACK_NOTICE : ALIMTALK_NO_FALLBACK_NOTICE}` : ""}`;
  }
  return `〈${campaign.title}〉${eulParticle(campaign.title)} 바로 다시 보냅니다. 발송 연결이 없으면 나가지 않고 「연결 필요」로 남습니다. 보낸 뒤에는 취소할 수 없습니다.${campaign.channel === "ALIMTALK" ? `\n${campaign.smsFallback ? ALIMTALK_FALLBACK_NOTICE : ALIMTALK_NO_FALLBACK_NOTICE}` : ""}`;
}

function cancelSummary(campaign: Campaign): string {
  const scheduled = campaign.status === "SCHEDULED";
  return scheduled
    ? `〈${campaign.title}〉 예약이 나가지 않습니다. 이미 발송이 시작된 메시지는 취소할 수 없습니다.`
    : `〈${campaign.title}〉${eulParticle(campaign.title)} 다시 보내지 않습니다. 이미 발송이 시작된 메시지는 취소할 수 없습니다.`;
}

export { confirmLines, campaignCreateSummary, retrySummary, cancelSummary };

import { eulParticle } from "../../../../../../lib/korean-particle.cjs";
import type { ReactNode } from "react";
import { plainTitle } from "../send/send-model";
import { ALIMTALK_FALLBACK_NOTICE, ALIMTALK_NO_FALLBACK_NOTICE, type Campaign } from "./message-model";

// Effect-command summaries, moved verbatim from the previous native
// confirms (counts, channel, cost, no-undo and schedule notices). Newlines
// render as breaks so no information is dropped inside the confirm region.
function confirmLines(message: string): ReactNode {
  const parts = message.split("\n");
  return parts.flatMap((line, index) => (index === 0 ? [line] : [<br key={index} />, line]));
}

function retrySummary(campaign: Campaign, label: "retry" | "execute"): string {
  // Stored mode, not the composer draft: a simulated reservation must never
  // execute under real-delivery/cost/no-undo wording.
  const storedSimulate = campaign.simulate === true;
  const title = plainTitle(campaign.title);
  if (storedSimulate) {
    return `〈${title}〉\n「보낸 내역」에 연습 기록으로 남고 참가자에게는 가지 않습니다.`;
  }
  if (label === "execute") {
    return `〈${title}〉${eulParticle(title)} ${campaign.recipientIds.length.toLocaleString("ko-KR")}명에게 바로 보냅니다. 보낸 뒤에는 취소할 수 없습니다.${campaign.channel === "ALIMTALK" ? `\n${campaign.smsFallback ? ALIMTALK_FALLBACK_NOTICE : ALIMTALK_NO_FALLBACK_NOTICE}` : ""}`;
  }
  return `〈${title}〉${eulParticle(title)} 바로 다시 보냅니다. 발송 연결이 없으면 나가지 않고 「연결 필요」로 남습니다. 보낸 뒤에는 취소할 수 없습니다.${campaign.channel === "ALIMTALK" ? `\n${campaign.smsFallback ? ALIMTALK_FALLBACK_NOTICE : ALIMTALK_NO_FALLBACK_NOTICE}` : ""}`;
}

function cancelSummary(campaign: Campaign): string {
  const title = plainTitle(campaign.title);
  return `〈${title}〉${eulParticle(title)} ${campaign.status === "SCHEDULED" ? "보내지 않습니다." : "다시 보내지 않습니다."}`;
}

export { confirmLines, retrySummary, cancelSummary };

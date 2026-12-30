// 보낸 내역의 말: 줄 하나에 보일 것과, 줄을 눌렀을 때의 한 문장·이유·사람별 결과. 화면을 모르고 저장하지도 않는다.
// 접수와 도착은 다르다: 통신사가 도착을 알려 준 것만 「도착」이라고 쓴다(docs/INTEGRATIONS.md).

import { hasValidScheduledInstant } from "../../../../../../lib/message-attention";
import type { StatusPillTone } from "../../../../console-ui/StatusPill";
import { byWay, dayWords, plainTitle } from "../send/send-model";
import { campaignActions, type CampaignActionInput } from "./campaign-actions";
import { formatDayTime } from "./clock-label";
import { isWaiting, listFamily, listNeedsAttention, shownInstant, sortListCampaigns, type ListChannelFilter, type ListFamily } from "./message-list-model";
import { AUTO_OFF_NOTICE, koreanDate, eventVariables, failureReasonLabel, formatDate, type Campaign, type Delivery } from "./message-model";

export type SentPill = { tone: StatusPillTone; label: string };
type Blocked = { reason: string; missing: number };

/** 통신사가 알려 준 도착만 도착으로 센다. 예전 기록에는 어디로 보냈는지가 없다. */
const provesArrival = (campaign: Campaign): boolean => campaign.providerKind === "solapi";
/** 업체가 받아 간 지 사흘이 지나도 도착했다는 답이 없다. 며칠째 「확인 중」이라고 하지 않는다. */
const noAnswer = (campaign: Campaign, nowMs: number): boolean => nowMs - Date.parse(campaign.sentAt) > 3 * 86_400_000;
const unmatched = (campaign: Campaign): boolean => campaign.deliveries.some((delivery) => delivery.resultMatchUnconfirmed);
/** 눌러야 나가는 예약(직접 보내기, 연습). */
const byHand = (campaign: Campaign): boolean => campaign.simulate || campaign.scheduleMode !== "AUTO";
/** 예약 시각이나 시간대를 읽을 수 없는 예약. */
export const brokenTime = (campaign: Campaign): boolean => (campaign.status === "SCHEDULED" || campaign.scheduled !== "") && !hasValidScheduledInstant(campaign.scheduled);
const people = (count: number): string => `${count.toLocaleString("ko-KR")}명`;

// ───────── 목록 ─────────

/** 보낸 것이 이보다 많으면 제목으로 찾는 칸이 나온다. */
const SEARCH_FROM = 10;
export type SentView = { /** 아직 고르지 않았으면 ALL: 맨 위에 보일 기록이 있는 쪽을 연다. */ channel: ListChannelFilter; query: string; /** 확인할 것만(왼쪽 메뉴의 숫자를 누르고 온 길). */ attention: boolean };
export const SENT_VIEW: SentView = { channel: "ALL", query: "", attention: false };

/** 「알림톡 | 문자」로 나누고(owner 2026-12-28) 「보낼 예정」과 「보냄」으로 묶는다. 보낼 예정은 확인할 것이 먼저, 그다음 먼저 나갈 것이 위다. */
export function sentListing(campaigns: readonly Campaign[], view: SentView, nowMs: number, blocked: ReadonlyMap<string, unknown>) {
  const hot = (campaign: Campaign): boolean => listNeedsAttention(campaign, nowMs, blocked.has(campaign.id));
  const plan = (list: readonly Campaign[]): Campaign[] => { const waiting = sortListCampaigns(list.filter(isWaiting), "scheduled-first"); return [...waiting.filter(hot), ...waiting.filter((campaign) => !hot(campaign))]; };
  const done = (list: readonly Campaign[]): Campaign[] => sortListCampaigns(list.filter((campaign) => !isWaiting(campaign)), "recent-first");
  const seen = view.attention ? campaigns.filter(hot) : campaigns;
  const family: ListFamily = view.channel === "ALL" ? listFamily((plan(seen)[0] ?? done(seen)[0] ?? campaigns[0])?.channel ?? "ALIMTALK") : view.channel;
  const families = (["ALIMTALK", "TEXT"] as const).map((value) => {
    const own = campaigns.filter((campaign) => listFamily(campaign.channel) === value);
    return { value, count: own.length, attention: own.filter(hot).length };
  });
  const own = seen.filter((campaign) => listFamily(campaign.channel) === family);
  const word = view.query.trim().toLocaleLowerCase("ko-KR");
  const found = word ? own.filter((campaign) => campaign.title.toLocaleLowerCase("ko-KR").includes(word)) : own;
  return { family, families, waiting: plan(found), sent: done(found), searchable: done(own).length > SEARCH_FROM };
}

export type SentRow = {
  id: string;
  title: string;
  /** 「참가 확정 전원 115명」, 한 사람이면 이름, 그 밖에는 「48명」. */
  people: string;
  when: string;
  /** <time>에 적을 시각. 읽을 수 없으면 빈 글자. */
  instant: string;
  pill: SentPill;
  /** 앞서 누른 일이 처리됐는지 모른다. */
  unsure: boolean;
};

/** 목록과 창에 적는 짧은 상태. 화면은 색 글자로 그린다. */
function pillOf(campaign: Campaign, input: CampaignActionInput): SentPill {
  if (campaign.submissionUnconfirmed) return { tone: "wait", label: "보냈는지 확인 필요" };
  if (unmatched(campaign)) return { tone: "wait", label: "도착 확인 필요" };
  if (campaign.status === "SCHEDULED") {
    if (campaignActions(campaign, input).canExecute && byHand(campaign)) return { tone: "wait", label: input.blocked ? "확인 필요" : "아직 안 보냄" };
    if (listNeedsAttention(campaign, input.nowMs, Boolean(input.blocked))) return { tone: "wait", label: "예약 · 확인 필요" };
    return { tone: "info", label: campaign.simulate ? "연습 예약" : "예약" };
  }
  const failed = campaign.deliveries.filter((delivery) => delivery.status === "FAILED").length;
  switch (campaign.status) {
    case "NEEDS_CONNECTION": return { tone: "wait", label: "연결 필요" };
    case "SIMULATED": return { tone: "neutral", label: "연습" };
    case "CANCELLED": return { tone: "neutral", label: "취소함" };
    case "SENT": return !provesArrival(campaign) ? { tone: "neutral", label: "도착 확인 안 됨" } : { tone: "ok", label: campaign.deliveries.length > 1 ? "모두 도착" : "도착" };
    case "SENDING": case "ACCEPTED": case "PARTIAL":
      if (failed) return { tone: "danger", label: `${people(failed)} 실패` };
      if (campaign.status === "PARTIAL") return { tone: "danger", label: "일부 실패" };
      if (campaign.genericTransport) return { tone: "info", label: "보냄" };
      return noAnswer(campaign, input.nowMs) ? { tone: "neutral", label: "도착 확인 안 됨" } : { tone: "info", label: "도착 확인 중" };
    case "FAILED": return { tone: "danger", label: "실패" };
    default: return { tone: "wait", label: "확인 필요" };
  }
}

/** everyone = 지금 참가 확정된 사람. 그 모두에게 보낸 것이면 「참가 확정 전원」이라고 쓴다. */
function receiversText(campaign: Pick<Campaign, "recipientIds" | "deliveries">, everyone: ReadonlySet<string>): string {
  const total = campaign.recipientIds.length;
  if (total > 1 && total === everyone.size && campaign.recipientIds.every((id) => everyone.has(id))) return `참가 확정 전원 ${people(total)}`;
  return total === 1 ? campaign.deliveries[0]?.name || people(1) : people(total);
}

export function sentRow(campaign: Campaign, input: CampaignActionInput, everyone: ReadonlySet<string>): SentRow {
  const shown = shownInstant(campaign);
  const readable = hasValidScheduledInstant(shown);
  const unsure = campaignActions(campaign, input).ambiguous;
  return {
    id: campaign.id,
    title: plainTitle(campaign.title) || "제목 없음",
    people: receiversText(campaign, everyone),
    when: readable ? formatDate(shown) : "시각 확인 필요",
    instant: readable ? shown : "",
    pill: unsure ? { tone: "wait", label: "처리됐는지 확인 필요" } : pillOf(campaign, input),
    unsure,
  };
}

/** 업체에 넘기기 직전에 서버가 스스로 멈춘 이유. */
const STOP_WORDS: Record<string, string> = {
  TOO_LATE: "서버가 멈춘 사이 보낼 때를 놓쳤습니다",
  EVENT_ARCHIVED: "보관한 행사에서는 보낼 수 없습니다",
  DISPATCH_CHANGED: "보내는 사이에 보낼 내용이 바뀌었습니다",
};

/** 아무에게도 가지 못했고 이유가 모두 같으면 그 이유. 사람마다 다르거나 알 수 없으면 빈 글자: 그때는 이름 옆에 적는다. */
export function oneReason(campaign: Campaign): string {
  if (campaign.status !== "FAILED") return "";
  if (campaign.alimtalkChannelMissing) return "카카오 채널이 연결되지 않았습니다";
  if (STOP_WORDS[campaign.stopReason]) return STOP_WORDS[campaign.stopReason];
  if (stoppedBefore(campaign) || campaign.deliveries.some((delivery) => delivery.status !== "FAILED" || !(delivery.statusCode || delivery.error.trim()))) return "";
  const reasons = new Set(campaign.deliveries.map((delivery) => failureReasonLabel(delivery.statusCode, delivery.error)));
  return reasons.size === 1 ? [...reasons][0] : "";
}
const sentence = (words: string): string => (/[.!?]$/.test(words) ? words : `${words}.`);
const SEE_WHY = "누구에게 왜 못 보냈는지 확인해 주세요.";

/** 보내거나 예약한 뒤의 말: 큰 글자 한 줄과 그 아래 한 줄. 받았다는 답은 도착이 아니다. */
export function sentAnswer(campaign: Campaign): { head: string; text: string; ok: boolean } {
  const good = (head: string, text: string) => ({ head, text, ok: true });
  const bad = (head: string, text: string) => ({ head, text, ok: false });
  if (campaign.recipientChangeCount > 0) return bad("보내지 않았습니다", "받는 사람의 정보가 바뀌었습니다. 누가 바뀌었는지 확인해 주세요.");
  if (campaign.submissionUnconfirmed) return bad("보냈는지 확인이 필요합니다", "발송 업체가 받았는지 아직 확인하지 못했습니다. 같은 안내를 다시 보내지 말고, 잠시 뒤 결과를 확인해 주세요.");
  switch (campaign.status) {
    case "SCHEDULED": return campaign.simulate ? good("연습을 예약했습니다", "참가자에게는 가지 않습니다.")
      : good("예약했습니다", campaign.scheduleMode === "AUTO" ? "정한 시각에 저절로 나갑니다." : "정한 시각이 지나면 「지금 보내기」를 눌러야 나갑니다.");
    case "SIMULATED": return good("연습 기록을 남겼습니다", "참가자에게는 가지 않았습니다.");
    case "SENT": return good("보냈습니다", "모두 도착했습니다.");
    case "SENDING": case "ACCEPTED": return good("보내고 있습니다", campaign.genericTransport ? "이 연결에서는 실제로 도착했는지 알 수 없습니다." : "도착했는지는 「보낸 내역」에 나옵니다.");
    case "PARTIAL": return bad("일부에게 보내지 못했습니다", SEE_WHY);
    case "NEEDS_CONNECTION": return bad("보내지 못했습니다", "발송 연결이 없어 나가지 않았습니다. 연결한 뒤 다시 보내 주세요.");
    case "FAILED": { const why = oneReason(campaign); return bad("보내지 못했습니다", why ? sentence(why) : SEE_WHY); }
    default: return good("처리했습니다", "목록에서 상태를 확인해 주세요.");
  }
}

/** 열린 창에서 「지금 보내기」·「다시 보내기」를 누른 답. 결과는 그 창에서 이어서 바뀌므로 뒤에도 맞는 말만 한다. */
export function pressedAnswer(campaign: Campaign): { text: string; ok: boolean } {
  const { head, text, ok } = sentAnswer(campaign);
  if (!ok || !["SENT", "SENDING", "ACCEPTED"].includes(campaign.status)) return { text: `${head}. ${text}`, ok };
  return { text: `보냈습니다. ${campaign.genericTransport ? "이 연결에서는 실제로 도착했는지 알 수 없습니다." : "도착했는지는 아래 「결과」에 나옵니다."}`, ok };
}

// ───────── 줄을 눌렀을 때의 창 ─────────

/** 보내기 직전에 서버가 멈춰 아무에게도 나가지 않았다: 이때 사람별 실패는 통신사의 답이 아니다(server/message-outbox.js). */
const stoppedBefore = (campaign: Campaign): boolean => campaign.status === "FAILED" && (campaign.alimtalkChannelMissing || campaign.stopReason !== "" || campaign.alimtalkUnsupported || campaign.mmsUnsupported || campaign.recipientChangeCount > 0
  || campaign.smsTextProblemCount > 0 || campaign.smsTextProblemUnknown || campaign.ticketLinkProblemCount > 0 || campaign.ticketLinkProblemUnknown);

function resultLine(campaign: Campaign, nowMs: number): string {
  const all = campaign.deliveries.length;
  const failed = campaign.deliveries.filter((delivery) => delivery.status === "FAILED").length;
  if (campaign.genericTransport) {
    const took = campaign.deliveries.filter((delivery) => delivery.status === "ACCEPTED").length;
    const unknown = all - took - failed;
    return `${[took ? `${people(took)} 접수` : "", failed ? `${people(failed)} 미접수` : "", unknown ? `${people(unknown)} 확인 필요` : ""].filter(Boolean).join(", ")}. 이 연결에서는 실제로 도착했는지 알 수 없습니다.`;
  }
  const arrived = campaign.deliveries.filter((delivery) => delivery.status === "SENT").length;
  const rest = all - arrived - failed;
  if (arrived === all) return `${people(all)}${all > 1 ? " 모두" : ""}에게 도착했습니다.`;
  if (failed === all) return `${people(all)}${all > 1 ? " 모두" : ""}에게 도착하지 못했습니다.`;
  const late = noAnswer(campaign, nowMs);
  if (!arrived && !failed) return late ? `${people(all)}에게 보냈지만, 도착했다는 답을 아직 받지 못했습니다.` : `${people(all)}에게 보냈고, 도착했는지 확인하고 있습니다.`;
  return `${people(all)} 중 ${[arrived ? `${people(arrived)} 도착` : "", failed ? `${people(failed)} 실패` : "", rest ? `${people(rest)} ${late ? "도착 확인 안 됨" : "확인 중"}` : ""].filter(Boolean).join(", ")}.`;
}

/** 도착했는지 발송 업체에 물어볼 수 있다(「도착 결과 확인」 버튼이 있다). */
export const canAskArrival = (campaign: Campaign): boolean => !campaign.genericTransport && (campaign.status === "SENDING" || campaign.status === "PARTIAL");

/** 손댈 것이 없는 예약. */
const CALM = "아직 보내지 않았습니다. 정한 시각에 저절로 나갑니다.";

/** 지금 어떻게 됐는지 한 문장. */
export function sentStory(campaign: Campaign, input: { nowMs: number; blocked: Blocked | undefined; /** 서버가 예약을 스스로 보낼 수 있다. */ autoReady: boolean }): string {
  if (campaign.submissionUnconfirmed) {
    return `발송 업체가 받았는지 확인하지 못했습니다. 이미 나갔을 수 있으니 같은 안내를 다시 보내지 말고 ${canAskArrival(campaign) ? "「도착 결과 확인」을 눌러 주세요." : "발송 업체의 발송 내역에서 확인해 주세요."}`;
  }
  if (unmatched(campaign)) return "일부는 누구에게 도착했는지 구분하지 못했습니다. 발송 업체의 발송 내역과 명단의 연락처를 견주어 보세요.";
  switch (campaign.status) {
    case "SCHEDULED": {
      if (brokenTime(campaign)) return "예약 시각을 읽을 수 없습니다. 예약을 취소하고 다시 예약해 주세요.";
      if (input.blocked) return "지금은 보낼 수 없습니다.";
      const due = Date.parse(campaign.scheduled) <= input.nowMs;
      if (campaign.simulate) return due ? "연습 예약의 시각이 지났습니다. 「지금 보내기」를 누르면 연습 기록으로 남고, 참가자에게는 가지 않습니다." : "연습 예약입니다. 시각이 되어도 참가자에게는 가지 않습니다.";
      if (campaign.scheduleMode !== "AUTO") return due ? "예약 시각이 지났습니다. 「지금 보내기」를 눌러야 나갑니다." : "예약 시각이 지나면 「지금 보내기」를 눌러야 나갑니다.";
      if (due) return "예약 시각이 지났는데 아직 나가지 않았습니다. 「지금 보내기」를 누르면 바로 나갑니다.";
      return input.autoReady ? CALM : AUTO_OFF_NOTICE;
    }
    case "SIMULATED": return "연습 기록입니다. 참가자에게는 가지 않았습니다.";
    case "NEEDS_CONNECTION": return brokenTime(campaign) ? "예약 시각을 읽을 수 없습니다. 보내기를 취소하고 다시 예약해 주세요."
      : input.blocked ? "아직 나가지 않았고, 지금은 보낼 수 없습니다." : "발송 연결이 없어 나가지 않았습니다. 연결한 뒤 「다시 보내기」를 눌러 주세요.";
    case "CANCELLED": return campaign.scheduleFollow === "CANCELLED_PAST" ? "행사 날짜가 바뀌면서 보낼 시각이 이미 지나, 보내지 않고 취소했습니다. 필요하면 새로 예약해 주세요."
      : campaign.reservationReloadSafe ? "보내기 전에 취소했습니다." : "취소했습니다.";
    case "SENT": if (!provesArrival(campaign)) return "예전 기록이라 실제로 도착했는지 알 수 없습니다. 발송 업체의 발송 내역에서 확인해 주세요.";
  }
  if (stoppedBefore(campaign)) return "아무에게도 보내지 않았습니다.";
  return campaign.deliveries.length ? resultLine(campaign, input.nowMs) : "";
}

export type SentNote = { key: string; text: string; /** 누를 곳. */ link?: "tickets" | "roster" | "connect" | "templates" };

/** 지금 보낼 수 없는 이유(서버가 막은 것). */
function blockedNote(campaign: Campaign, blocked: Blocked): SentNote {
  const reserved = campaign.status === "SCHEDULED";
  const again = reserved ? "「받는 사람」을 눌러 다시 골라 주세요." : "보내기를 취소하고 받는 사람을 다시 골라 주세요.";
  const rewrite = reserved && campaign.channel !== "ALIMTALK" ? "「고치기」를 눌러 내용을 고쳐 주세요." : `${reserved ? "예약을" : "보내기를"} 취소하고 내용을 고쳐 다시 보내 주세요.`;
  const text = (() => {
    switch (blocked.reason) {
      case "RECIPIENT_CHANGED": return `그사이 받는 사람의 이름·상태·그룹·연락처가 바뀌었거나 확인할 수 없습니다. ${again}`;
      case "ALIMTALK_NOT_CONNECTED": return "카카오 채널이 연결되지 않아 알림톡을 보낼 수 없습니다. 연결하면 보낼 수 있습니다.";
      case "ALIMTALK_CHANNEL_CHANGED": return "카카오 채널이 바뀌어 이 문구는 승인을 다시 받아야 합니다. 승인되면 보낼 수 있습니다.";
      case "LUCKY_NUMBER_MISSING": return `${people(blocked.missing)}에게 럭키번호가 없습니다. 번호를 준 뒤 다시 확인해 주세요.`;
      case "TICKET_UNAVAILABLE": return `${people(blocked.missing)}의 티켓을 쓸 수 없습니다. 티켓을 확인한 뒤 보내 주세요.`;
      case "TICKET_RECIPIENTS_UNAVAILABLE": return `받는 사람의 티켓을 확인할 수 없습니다. ${again}`;
      case "SMS_CHARSET_UNSUPPORTED": return `${people(blocked.missing)}에게 갈 문자에 보낼 수 없는 글자가 있습니다. ${rewrite}`;
      case "SMS_CHARSET_REVIEW_UNAVAILABLE": return `보낼 내용에 쓸 수 없는 글자가 있는지 확인할 수 없습니다. ${rewrite}`;
      case "AUDIT_UNAVAILABLE": return "행사의 활동 기록을 읽을 수 없어 보내거나 취소할 수 없습니다. 조직 관리자에게 알려 주세요.";
      case "INVALID_SCHEDULE": return "예약 시각을 읽을 수 없습니다. 예약을 취소하고 다시 예약해 주세요.";
      case "NO_PUBLIC_ORIGIN": return "티켓 링크에 쓸 서버 주소가 정해지지 않았습니다. 서버 관리자에게 알려 주세요.";
      default: return "보내기 전에 확인할 것이 있습니다. 담당 운영자에게 알려 주세요.";
    }
  })();
  const link = blocked.reason === "ALIMTALK_NOT_CONNECTED" ? "connect" as const : blocked.reason === "ALIMTALK_CHANNEL_CHANGED" ? "templates" as const : blocked.reason === "TICKET_UNAVAILABLE" || blocked.reason === "TICKET_RECIPIENTS_UNAVAILABLE" ? "tickets" as const : null;
  return { key: "blocked", text, ...(link ? { link } : {}) };
}

/** 한 문장 아래에 덧붙는 이유와 할 일. 없으면 빈 목록. */
export function sentNotes(campaign: Campaign, input: { nowMs: number; blocked: Blocked | undefined; /** 아무에게도 나가지 않은 것이 확실하다. */ reloadable: boolean; /** 지금은 카카오 채널이 연결되어 있다. */ alimtalkReady: boolean }): SentNote[] {
  const notes: SentNote[] = [];
  const add = (when: boolean, key: string, text: string, link?: SentNote["link"]) => { if (when) notes.push({ key, text, ...(link ? { link } : {}) }); };
  const open = campaign.status === "SCHEDULED" || campaign.status === "NEEDS_CONNECTION";
  if (input.blocked && !(open && brokenTime(campaign))) notes.push(blockedNote(campaign, input.blocked));
  add(campaign.scheduleFollow === "MOVED" && campaign.status === "SCHEDULED", "moved", "행사 날짜가 바뀌어 보낼 때도 함께 옮겼습니다.");
  add(open && !campaign.simulate && !campaign.recipientRoutingReviewed && !input.blocked, "legacy", `예전에 만든 것이라 그사이 받는 사람이 바뀌었는지 확인할 수 없습니다. ${campaign.status === "SCHEDULED" && campaign.scheduleMode === "AUTO" ? "정한 시각에 그대로 나가니 그 전에" : "보내기 전에"} 명단을 확인해 주세요.`, "roster");
  const stuck = campaign.status === "SENDING";
  add(campaign.recipientChangeCount > 0 && (stuck || campaign.status === "FAILED"), "changed", stuck ? "받는 사람이 바뀌어 다시 보내기를 멈췄습니다. 앞서 보낸 것이 나갔는지는 발송 업체에서 확인해 주세요."
    : "보내기 직전에 받는 사람의 정보가 바뀌었습니다. 받는 사람을 다시 확인하고 새로 보내 주세요.");
  add((campaign.ticketLinkProblemCount > 0 || campaign.ticketLinkProblemUnknown) && (stuck || campaign.status === "FAILED"), "tickets",
    `${campaign.ticketLinkProblemUnknown ? "받는 사람의 티켓을 확인할 수 없습니다." : `${people(campaign.ticketLinkProblemCount)}의 티켓을 쓸 수 없습니다.`} ${stuck ? "앞서 보낸 것이 나갔을 수 있으니 발송 업체에서 확인해 주세요." : "티켓을 확인한 뒤 새로 보내 주세요."}`, "tickets");
  add(campaign.alimtalkChannelMissing, "channel", input.alimtalkReady ? "지금은 카카오 채널이 연결되어 있습니다. 「이 내용으로 새로 보내기」를 눌러 주세요."
    : "카카오 채널을 연결한 뒤 「이 내용으로 새로 보내기」를 눌러 주세요.", input.alimtalkReady ? undefined : "connect");
  add(campaign.alimtalkUnsupported, "alimtalk", "지금 발송 연결로는 알림톡을 보낼 수 없습니다. 알림톡을 보낼 수 있는 연결인지 확인해 주세요.");
  add(campaign.mmsUnsupported, "photo", "지금 발송 연결로는 사진 문자를 보낼 수 없습니다. 사진 문자를 보낼 수 있는 연결인지 확인해 주세요.");
  add(campaign.personalizedTextTooLongCount > 0, "long", `${people(campaign.personalizedTextTooLongCount)}에게 갈 문자가 보낼 수 있는 길이를 넘었습니다. 내용을 줄여 새로 보내 주세요.`);
  add((campaign.smsTextProblemCount > 0 || campaign.smsTextProblemUnknown) && !input.blocked, "letters",
    `${campaign.smsTextProblemUnknown ? "보낼 내용에 쓸 수 없는 글자가 있는지 확인할 수 없습니다." : `${people(campaign.smsTextProblemCount)}에게 갈 문자에 보낼 수 없는 글자가 있습니다.`} ${input.reloadable ? "「이 내용으로 새로 보내기」를 눌러 고친 뒤 보내 주세요." : "이미 나갔을 수 있으면 발송 업체에서 먼저 확인해 주세요."}`);
  add(campaign.genericTransport && campaign.genericSubmissionUnconfirmed && campaign.genericAttemptActive !== false, "running", "앞선 보내기가 끝났는지 확인할 수 없어 결과를 직접 적을 수 없습니다. 발송 업체의 내역과 서버 상태를 확인해 주세요.");
  return notes;
}

/** 발송 업체에 넘어간 것이 확실하다: 「…에 문자로 보냈습니다」라고 말할 수 있다. */
const wentOut = (campaign: Campaign): boolean => ["SENDING", "ACCEPTED", "SENT", "PARTIAL", "FAILED"].includes(campaign.status) && !campaign.submissionUnconfirmed && !stoppedBefore(campaign) && hasValidScheduledInstant(shownInstant(campaign));

export type SentFact = { key: "who" | "when" | "fallback" | "result" | "why" | "times"; label: string; value: string };

/** 창의 제목 아래 한 줄과, 이름을 붙여 보일 것. editable이면 예약의 줄을 눌러 고칠 수 있다. */
export function sentWords(campaign: Campaign, input: { nowMs: number; blocked: Blocked | undefined; autoReady: boolean; everyone: ReadonlySet<string>; editable: boolean }): { sub: string; facts: SentFact[] } {
  const story = sentStory(campaign, input);
  const out = wentOut(campaign);
  const reserved = campaign.status === "SCHEDULED";
  const shown = shownInstant(campaign);
  const when = hasValidScheduledInstant(shown) ? formatDate(shown) : "시각 확인 필요";
  const label = reserved ? `보낼 때${campaign.scheduleAnchor ? ` · ${dayWords(campaign.scheduleAnchor.days)}` : ""}` : campaign.status === "CANCELLED" && campaign.scheduled !== "" ? "보내려던 때"
    : campaign.status === "SIMULATED" ? "연습한 때" : campaign.status === "NEEDS_CONNECTION" || campaign.status === "CANCELLED" || campaign.status === "FAILED" ? "보내려고 한 때" : "보낸 때";
  const why = oneReason(campaign);
  const facts: (SentFact | false)[] = [
    { key: "who", label: "받는 사람", value: receiversText(campaign, input.everyone) },
    out ? story !== "" && { key: "result", label: "결과", value: story } : { key: "when", label, value: when },
    why !== "" && { key: "why", label: "이유", value: why },
    campaign.channel === "ALIMTALK" && (reserved || campaign.smsFallback) && { key: "fallback", label: "알림톡이 안 가면", value: campaign.smsFallback ? "문자로 대신 보냅니다" : "보내지 않습니다" },
    campaign.attempts > 1 && { key: "times", label: "보내 본 횟수", value: `${campaign.attempts}번` },
  ];
  return { sub: out ? `${when}에 ${byWay(campaign.channel)} ${campaign.status === "FAILED" ? "보내려 했습니다." : "보냈습니다."}` : story === CALM && input.editable ? "아직 보내지 않았습니다. 바꿀 것을 누르세요." : story, facts: facts.filter((fact) => fact !== false) };
}

/** 문구에 채워 읽는 값: 첫 사람의 이름, 모두에게 같은 행사 이름·날짜, 보낼 때 채운 칸. 나간 메시지에서 지금 행사 설정으로 다시 채우면 다를 수 있는 시간·장소는 기록에 있는 것만 쓴다. */
export function filledWords(campaign: Campaign, event: { name: string; date: string; start?: string; end?: string; venue?: string }): Record<string, string> {
  const first = campaign.deliveries[0]?.name;
  return { ...(first ? { 이름: first } : {}), 행사명: event.name, 행사일: koreanDate(event.date), ...(isWaiting(campaign) ? eventVariables(campaign.body, event) : {}), ...campaign.variables };
}

export type SentPerson = {
  key: string; id: string; name: string;
  /** 사람마다 다른 결과. 아직 보내지 않은 예약은 모두 같으므로 없다. */ pill: SentPill | null;
  /** 실패한 이유. */ why: string; when: string; delivery: Delivery;
};

/** 받는 사람과 그 결과. 실패한 사람, 확인할 사람, 도착한 사람 차례다. */
export function sentPeople(campaign: Campaign, nowMs: number): SentPerson[] {
  const waiting = campaign.status === "SCHEDULED" || campaign.status === "SIMULATED" || campaign.status === "NEEDS_CONNECTION" || campaign.status === "CANCELLED";
  const order = (person: SentPerson): number => (person.pill?.tone === "danger" ? 0 : person.pill?.tone === "wait" ? 1 : person.pill?.tone === "neutral" ? 2 : person.delivery.status === "SENT" ? 4 : 3);
  return campaign.deliveries.map((delivery, index): SentPerson => {
    const pill: SentPill | null = (() => {
      if (delivery.manualProviderReview) return { tone: "neutral", label: delivery.manualProviderReview === "ACCEPTED" ? "직접 확인 · 접수됨" : "직접 확인 · 접수 안 됨" };
      if (waiting) return null;
      if (delivery.status === "SENT" && !provesArrival(campaign)) return { tone: "neutral", label: "도착 확인 안 됨" };
      if (delivery.resultMatchUnconfirmed) return { tone: "wait", label: "확인 필요" };
      if (stoppedBefore(campaign)) return { tone: "neutral", label: "보내지 않음" };
      if (delivery.status === "FAILED") return { tone: "danger", label: campaign.genericTransport ? "접수 안 됨" : "실패" };
      if (campaign.genericTransport) return delivery.status === "ACCEPTED" ? { tone: "info", label: "접수됨" } : { tone: "wait", label: "확인 필요" };
      if (delivery.status === "SENDING" || delivery.status === "ACCEPTED") return noAnswer(campaign, nowMs) ? { tone: "neutral", label: "도착 확인 안 됨" } : { tone: "info", label: "도착 확인 중" };
      return delivery.status === "SENT" ? { tone: "ok", label: "도착" } : { tone: "wait", label: "확인 필요" };
    })();
    return {
      key: `${delivery.participantId}-${index}`, id: delivery.participantId, name: delivery.name || "이름 없음", pill, delivery,
      why: delivery.status === "FAILED" && !waiting && !stoppedBefore(campaign) ? failureReasonLabel(delivery.statusCode, delivery.error) : "",
      when: pill && hasValidScheduledInstant(delivery.at) ? formatDayTime(delivery.at) : "",
    };
  }).map((person, index) => ({ person, index })).sort((a, b) => order(a.person) - order(b.person) || a.index - b.index).map((entry) => entry.person);
}

// 자동 안내(참가 확정 안내·행사 전 안내)의 규칙과 줄에 보일 말. 켜 둔 것이 있을 때만 「템플릿 설정」 위에 보이고(owner 2026-12-25), 서버가 저절로 끈 것은 까닭과 함께 남는다.
// 여기서는 규칙만 저장한다. 실제로 보내는 것은 서버의 예약 자동 실행이고, 켜기 전에 이미 확정된 사람에게는 보내지 않는다.

import type { Call } from "../../operations/gate-model";
import { clockLabel } from "../shared/clock-label";
import { asRecord, parseAutoNotify, parseParticipant, recipientEligible, text, type AutoNotifyRule } from "../shared/message-model";

type Loose = Record<string, unknown>;
export type AutoKind = "confirmed" | "reminder";
export const AUTO_KINDS: readonly AutoKind[] = ["confirmed", "reminder"];
export const AUTO_NAMES: Record<AutoKind, string> = { confirmed: "참가 확정 안내", reminder: "행사 전 안내" };
const BODIES: Record<AutoKind, string> = {
  confirmed: "[{{행사명}}] {{이름}}님, 참가가 확정되었습니다.\n행사일: {{행사일}}",
  reminder: "[{{행사명}}] 곧 행사가 열립니다.\n{{이름}}님, 행사일: {{행사일}}\n입장할 때 티켓을 보여 주세요.",
};
export const DAY_CHOICES: readonly { days: number; label: string }[] = [
  { days: 7, label: "행사 7일 전" }, { days: 3, label: "행사 3일 전" }, { days: 2, label: "행사 2일 전" }, { days: 1, label: "행사 하루 전" }, { days: 0, label: "행사 당일" },
];
const ISSUES: Record<string, string> = { TICKET_LINK_UNAVAILABLE: "티켓 링크를 만들 수 없어 저절로 꺼졌습니다.", SMS_CHARSET_UNSUPPORTED: "문자로 보낼 수 없는 글자가 있어 저절로 꺼졌습니다." };

export type AutoFacts = {
  rules: Record<AutoKind, AutoNotifyRule>;
  /** 지금 행사 전 안내를 받을 사람 수. */ people: number;
  /** 손으로 예약해 둔 전날 안내. 함께 켜면 같은 문자가 두 번 간다. */ booked: number;
  /** 행사 전 안내를 이미 만들어 보낸 때들. */ sent: number[];
  event: { name: string; date: string };
};

export function autoFactsOf(event: Loose, workspace: Loose): AutoFacts {
  const saved = parseAutoNotify(workspace.autoNotify);
  const rule = (kind: AutoKind): AutoNotifyRule => ({ enabled: false, days: 1, time: "18:00", issue: "", ...saved[kind], body: saved[kind]?.body || BODIES[kind] });
  const rows = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
  return {
    rules: { confirmed: rule("confirmed"), reminder: rule("reminder") },
    people: rows(workspace.participants).filter((value) => { const person = parseParticipant(value, null); return person !== null && person.status.toUpperCase() === "APPROVED" && recipientEligible(person); }).length,
    booked: rows(workspace.messages).map(asRecord).filter((item) => item?.status === "SCHEDULED" && /리마인드|전날 안내/.test(text(item.title)) && !item.autoNotice).length,
    sent: rows(asRecord(workspace.autoNotify)?.reminderSlots).map((slot) => Date.parse(text(slot))),
    event: { name: text(event.name), date: text(event.date) },
  };
}

export const dayWord = (days: number): string => DAY_CHOICES.find((choice) => choice.days === days)?.label ?? (days < 0 ? `행사 ${-days}일 뒤` : `행사 ${days}일 전`);
export const issueWord = (rule: AutoNotifyRule): string => (rule.issue ? ISSUES[rule.issue] ?? "확인이 필요해 저절로 꺼졌습니다." : "");

/** 언제 보내는지. 행사 날짜를 읽을 수 있을 때만 날을 덧붙인다. 달과 날 사이에서는 줄이 바뀌지 않는다. */
export function whenText(kind: AutoKind, { days, time }: AutoNotifyRule, date: string): string {
  if (kind === "confirmed") return "참가가 확정되면 바로";
  const found = /^(\d{4})-(\d{2})-(\d{2})/.exec(date);
  const at = found ? new Date(Date.UTC(Number(found[1]), Number(found[2]) - 1, Number(found[3]) - days)) : null;
  return `${dayWord(days)} ${clockLabel(time)}${at ? ` (${at.getUTCMonth() + 1}월\u00a0${at.getUTCDate()}일)` : ""}`;
}

const LATE_BY = 30 * 60 * 1000; // 서버가 정한 때 뒤로 기다려 주는 시간(auto-notify.js REMINDER_WINDOW_MS).
/** 행사 전 안내를 보내는 때(한국 시각). 행사 날짜를 읽을 수 없으면 NaN이라 어느 비교에도 걸리지 않는다. */
const momentOf = ({ days, time }: AutoNotifyRule, date: string): number => Date.parse(`${date.slice(0, 10)}T${time}:00+09:00`) - days * 86400000;

/** 켜 두었지만 때를 놓쳐 나가지 않은 행사 전 안내에 붙는 말. 서버는 지난 때로 거슬러 보내지 않는다. */
export function missedWord(kind: AutoKind, facts: AutoFacts, now = Date.now()): string {
  const rule = facts.rules[kind], at = momentOf(rule, facts.event.date);
  return kind === "reminder" && rule.enabled && now >= at + LATE_BY && !facts.sent.includes(at) ? "정한 때가 지나 보내지 않았습니다." : "";
}

/** 규칙 하나를 저장하는 명령. 바뀐 것이 없으면 없다. */
export function autoCalls(kind: AutoKind, rule: AutoNotifyRule, patch: Partial<AutoNotifyRule>): Call[] {
  const next = { ...rule, ...patch };
  if (next.enabled === rule.enabled && next.body === rule.body && next.days === rule.days && next.time === rule.time) return [];
  return [{ command: "autoNotify.save", payload: { rule: kind, enabled: next.enabled, body: next.body, ...(kind === "reminder" ? { days: next.days, time: next.time } : {}) } }];
}

/** 켜기 전에 하는 말. */
export function turnOnWords(kind: AutoKind, facts: AutoFacts, sending: boolean, now = Date.now()): { sub: string; notes: string[] } {
  const rule = facts.rules[kind], gone = kind === "reminder" && momentOf(rule, facts.event.date) < now;
  return {
    sub: gone ? `정한 때가 이미 지나서 켜 두어도 나가지 않습니다: ${whenText(kind, rule, facts.event.date)}. 보내려면 보내는 날이나 시각을 먼저 바꿔 주세요.`
      : kind === "confirmed" ? "지금부터 참가가 확정되는 사람에게 바로 문자를 보냅니다. 이미 확정된 사람에게는 보내지 않습니다."
      : `${whenText(kind, rule, facts.event.date)}에 참가 확정자 모두에게 문자를 보냅니다. 지금은 ${facts.people.toLocaleString("ko-KR")}명입니다.`,
    notes: [
      issueWord(rule) ? `지난번에는 ${issueWord(rule)} 보낼 내용을 먼저 확인해 주세요.` : "",
      kind === "reminder" && facts.booked > 0 ? `직접 예약한 전날 안내가 ${facts.booked}건 있어 같은 문자가 두 번 갈 수 있습니다.` : "",
      gone ? "" : sending ? "보낸 문자는 취소할 수 없습니다." : "지금은 서버의 자동 발송이 꺼져 있어, 켜 두어도 나가지 않습니다.",
    ].filter(Boolean),
  };
}

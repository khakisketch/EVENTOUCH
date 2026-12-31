import { eulParticle, roParticle } from "../../../../lib/korean-particle.cjs";
import { phoneWords } from "../../../../lib/phone-words";
import type { PublishedField } from "./register-data";

// 참가 신청은 한 화면에 하나씩 묻는다(owner 2026-12-28): 주최 측이 정한 항목 순서 그대로, 연락처 바로 뒤에 인증번호, 맨 끝에 동의.
// 여기는 순서와 말, 답이 맞는지만 정한다. 콘솔 「양식 설정」의 미리보기도 이것을 쓴다.

export type Answer = string | boolean | undefined;
export type Answers = Record<string, Answer>;
export type Ask =
  | { id: string; kind: "field"; field: PublishedField }
  | { id: typeof CODE_ASK; kind: "code" }
  | { id: typeof SEND_ASK; kind: "send" };

export const CODE_ASK = "code";
export const SEND_ASK = "send";
export const askIdOf = (fieldId: string): string => `field:${fieldId}`;

export function asksOf(fields: PublishedField[], verify: boolean): Ask[] {
  return [
    ...fields.flatMap((field): Ask[] => {
      const ask: Ask = { id: askIdOf(field.id), kind: "field", field };
      return verify && field.id === "phone" ? [ask, { id: CODE_ASK, kind: "code" }] : [ask];
    }),
    { id: SEND_ASK, kind: "send" },
  ];
}

/** 항목 이름이 이미 물음이나 문장이면 그대로 보이고, 낱말이면 「…을 적어 주세요」로 묻는다. */
export function askWords(field: Pick<PublishedField, "label" | "type">): string {
  const label = field.label.trim();
  if (field.type === "checkbox" || label.length > 20 || /[?？!.。…]$/u.test(label) || /(요|까|다|죠)$/u.test(label)) return label;
  return `${label}${eulParticle(label)} ${field.type === "select" ? "골라" : "적어"} 주세요`;
}

export const digitsOf = (value: Answer): string => (typeof value === "string" ? value.replace(/\D/g, "") : "");
/** 서버가 받는 이메일 모양과 같다(server/commands/participants.js). */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** 이 답으로 다음으로 갈 수 없는 까닭. 괜찮으면 빈 글자. */
export function answerProblem(field: PublishedField, value: Answer): string {
  if (field.type === "checkbox") return field.required && value !== true ? "「네」를 골라야 신청할 수 있습니다." : "";
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) return !field.required ? "" : field.type === "select" ? "하나를 골라 주세요." : "적어야 다음으로 갈 수 있습니다.";
  if (field.id === "phone" && !/^\d{9,15}$/.test(digitsOf(text))) return "전화번호를 다시 확인해 주세요. 예: 01012345678";
  if (field.type === "email" && !EMAIL.test(text)) return "이메일 주소를 다시 확인해 주세요. 예: name@example.com";
  if (field.type === "select" && !field.options.includes(text)) return "하나를 골라 주세요.";
  return "";
}

/** 양식이 바뀌면 아직 맞는 답만 옮긴다. again은 한 번 더 보여 줄 항목이다: 새로 생겼거나, 답했는데 그 답을 이제 쓸 수 없는 것. */
export function carryAnswers(before: PublishedField[], after: PublishedField[], answers: Answers): { answers: Answers; again: Set<string> } {
  const types = new Map(before.map((field) => [field.id, field.type]));
  const kept: Answers = {};
  const again = new Set<string>();
  for (const field of after) {
    const value = answers[field.id];
    const answered = value !== undefined && value !== "";
    const usable = types.get(field.id) === field.type && !(field.type === "select" && answered && !field.options.includes(String(value)));
    if (value !== undefined && usable) kept[field.id] = value;
    if (!types.has(field.id) || (answered && !usable)) again.add(field.id);
  }
  return { answers: kept, again };
}

/** 아직 답하지 않았거나 고쳐야 하는 첫 질문. again에 든 항목은 꼭 답하지 않아도 되는 것이라도 멈춘다. */
export function firstOpenAsk(asks: Ask[], answers: Answers, verified: boolean, again?: ReadonlySet<string>): string {
  for (const ask of asks) {
    if (ask.kind === "field" && (answerProblem(ask.field, answers[ask.field.id]) || again?.has(ask.field.id))) return ask.id;
    if (ask.kind === "code" && !verified) return askIdOf("phone");
  }
  return SEND_ASK;
}

export type OutcomeRule = { waitlist: boolean; approvalRequired: boolean; paymentPending: boolean };

/** 신청하면 어떻게 되는지. 적기 전에 첫 화면에서 한 번 말하고, 결과를 어디서 보는지는 신청 뒤 티켓 화면이 말한다. */
export function outcomeWords({ waitlist, approvalRequired, paymentPending }: OutcomeRule): string {
  return waitlist
    ? "정원이 마감되어 대기 명단으로 접수됩니다. 자리가 나면 운영자가 확정하고, 확정되면 입장 QR이 표시됩니다."
    : approvalRequired && paymentPending
      ? "신청 접수 후 운영자 승인과 참가비 확인이 모두 끝나면 입장 QR이 표시됩니다."
      : approvalRequired
        ? "신청 접수 후 운영자가 승인하면 입장 QR이 표시됩니다."
        : paymentPending
          ? "신청 접수 후 참가비 확인이 끝나면 입장 QR이 표시됩니다."
          : "신청하면 입장 티켓이 바로 발급됩니다.";
}

/** 보내기 직전에 누구로 신청하는지 한 번 보여 준다. */
export function applyAsWords(answers: Answers): string {
  const name = typeof answers.name === "string" ? answers.name.trim() : "";
  const phone = typeof answers.phone === "string" ? phoneWords(answers.phone) : "";
  return name && phone ? `${name} · ${phone}${roParticle(phone)} 신청합니다.` : "";
}

/** 서버가 받는 길이. 넘는 글자가 말없이 잘리지 않게 칸에서 막는다. */
export const maxLengthOf = (field: PublishedField): number =>
  field.id === "name" ? 60 : field.id === "phone" ? 24 : field.id === "company" ? 200 : field.id === "email" ? 120 : 4000;

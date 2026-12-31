// 양식 설정과 새 행사 만들기가 함께 쓰는 순수 모델: 저장된 행사에서 받을 항목과 신청 상태를 읽고, 하나씩 묻는 창이 서버에 보낼 것을 만든다.
// 신청이 열리는 데 필요한 것(받는 방식 저장, 준비 단계, 신청서 공개)을 운영자가 알 필요는 없다: 빠진 것만 골라 차례로 보낸다.

import { randomCommandId } from "../../../../../lib/command-id";
import { basicsSavePayload, readBasics, type Basics } from "../../../../../lib/event-basics-payload";
import { consentTemplate, LEGACY_DEFAULT_CONSENT_TEXT } from "../../../../../lib/consent-template";
import { formSyncState } from "../../../../../lib/form-publish-label";
import { participantContactOf, publicRecoveryContact } from "../../../../../lib/public-recovery-contact";

type Loose = Record<string, unknown>;
const record = (value: unknown): Loose | null => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Loose) : null);
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const list = (value: unknown): Loose[] => (Array.isArray(value) ? value.map(record).filter((item): item is Loose => item !== null) : []);

export type Call = { command: string; payload: Loose };

// ---- 받을 항목 ----
export type Question = { id: string; label: string; type: string; required: boolean; options: string[]; showAtDesk: boolean };
export function questionsOf(value: unknown): Question[] {
  return list(value).flatMap((item) => (text(item.id) ? [{
    id: text(item.id), label: text(item.label), type: text(item.type), required: item.required === true, showAtDesk: item.showAtDesk === true,
    options: Array.isArray(item.options) ? item.options.filter((option): option is string => typeof option === "string") : [],
  }] : []));
}

/** 답하는 방법. name = 목록에 적는 짧은 이름, title·note = 고를 때 보이는 말. */
export const ANSWER_WAYS: ReadonlyArray<{ type: string; name: string; title: string; note: string }> = [
  { type: "text", name: "짧은 답변", title: "짧게 적기", note: "한 줄로 적습니다" },
  { type: "select", name: "하나 고르기", title: "보기에서 하나 고르기", note: "보기는 바로 다음에 적습니다" },
  { type: "checkbox", name: "네·아니요", title: "네·아니요로 답하기", note: "주의 사항 확인이나 추가 동의에 씁니다" },
  { type: "email", name: "이메일 주소", title: "이메일 적기", note: "이메일 주소 모양이 맞는지 확인합니다" },
];
export const wayWords = (type: string): string => ANSWER_WAYS.find((way) => way.type === type)?.name ?? "지원하지 않는 형식";
/** 이름과 연락처는 늘 받는다: 지우거나 다르게 받을 수 없다. */
export const alwaysAsked = (id: string): boolean => id === "name" || id === "phone";
/** 답하는 방법을 바꿀 수 없는 항목(소속과 이메일은 참가자마다 정해진 칸이 있어 명단·명찰·내려받기가 함께 쓴다). */
export const fixedWay = (id: string): boolean => alwaysAsked(id) || id === "company" || id === "email";
export function questionNote(item: Question): string {
  return [wayWords(item.type), item.type === "select" ? `보기 ${item.options.length}개` : "", alwaysAsked(item.id) ? "늘 받는 항목" : "", item.showAtDesk ? "입장 화면에 보임" : ""].filter(Boolean).join(" · ");
}
export const newQuestion = (): Question => ({ id: `field-${randomCommandId()}`, label: "", type: "text", required: false, options: [], showAtDesk: false });
/** 이름만 적으면 답하는 방법까지 아는 항목. 소속과 이메일은 참가자마다 정해진 칸에 담는다. */
export const KNOWN_QUESTIONS: Readonly<Record<string, Partial<Question>>> = { 소속: { id: "company", type: "text" }, 직함: { type: "text" }, 이메일: { id: "email", type: "email" } };
export const LABEL_MAX = 60;
export const OPTION_MAX = 200;
export const OPTIONS_MAX = 30;
export const tidyOptions = (options: readonly string[]): string[] => options.map((option) => option.trim()).filter(Boolean);
export function optionsProblem(options: readonly string[]): string {
  const written = tidyOptions(options);
  return written.length < 2 ? "보기를 두 개 이상 적어 주세요." : new Set(written).size !== written.length ? "같은 보기가 두 번 있습니다." : "";
}
export const questionCall = (now: Intake, item: Question): Call => ({
  command: "field.save",
  payload: {
    id: item.id, label: item.label.trim(), type: item.type, required: alwaysAsked(item.id) || item.required, options: item.type === "select" ? tidyOptions(item.options) : [], showAtDesk: item.showAtDesk,
    expectedFormVersion: now.formVersion, protectExistingAnswers: true,
  },
});
/** 한 칸 옮기기. 갈 곳이 없거나 이미 없는 항목이면 보내지 않는다. */
export function moveCalls(now: Intake, id: string, delta: 1 | -1): Call[] {
  const order = now.questions.map((item) => item.id);
  const from = order.indexOf(id);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= order.length) return [];
  [order[from], order[to]] = [order[to], order[from]];
  return [{ command: "field.move", payload: { id, delta, expectedOrder: order, expectedFormVersion: now.formVersion } }];
}
export function removeCalls(now: Intake, id: string): Call[] {
  const order = now.questions.map((item) => item.id);
  return order.includes(id) ? [{ command: "field.delete", payload: { id, expectedOrder: order.filter((item) => item !== id), expectedFormVersion: now.formVersion } }] : [];
}

// ---- 신청 받기 ----
export type Intake = {
  name: string; stage: string; slug: string;
  /** 참가자가 지금 신청할 수 있다. */ taking: boolean;
  /** 신청을 열어 둔 채다. 끝난 행사에도 남아 있을 수 있다. */ open: boolean;
  basics: Basics; questions: Question[];
  /** 신청을 받는 중인데 고친 항목이 신청 화면에 아직 없다. */ behind: boolean;
  formVersion: number; consentVersion: number; consentText: string;
  /** 신청한 사람(취소 빼고), 확정을 기다리는 사람, 자리가 나기를 기다리는 사람. */ people: { active: number; pending: number; waitlist: number };
  /** 참가자에게 보이는 문의처. */ contact: string; /** 문의처를 비웠을 때 대신 보이는 행사장 연락처. */ venueContact: string;
};

export function intakeOf(event: Loose, workspace: Loose): Intake {
  const stage = text(event.stage).toUpperCase();
  const open = workspace.registrationOpen === true;
  const questions = questionsOf(workspace.fields);
  const people = list(workspace.participants);
  const contact = participantContactOf(workspace);
  const shownContact = publicRecoveryContact(workspace, event.features);
  const taking = open && (stage === "READY" || stage === "LIVE");
  const [formVersion, publishedVersion] = [Number(workspace.formVersion) || 0, Number(workspace.publishedVersion) || 0];
  return {
    name: text(event.name), stage, slug: text(event.slug), open, taking, questions, formVersion,
    behind: taking && formSyncState({ fields: questions, publishedFields: Array.isArray(workspace.publishedFields) ? questionsOf(workspace.publishedFields) : null, formVersion, publishedVersion }).state !== "same",
    basics: readBasics(event, workspace),
    consentVersion: Number(workspace.consentVersion) || 1, consentText: text(workspace.consentText),
    people: {
      active: people.filter((person) => person.status !== "CANCELLED" && person.cancelled !== true).length,
      pending: people.filter((person) => person.status === "PENDING").length,
      waitlist: people.filter((person) => person.status === "WAITLIST").length,
    },
    contact, venueContact: contact ? "" : shownContact,
  };
}

/** 신청을 어떻게 받을지: 몇 명까지(0 = 제한 없음), 누가 확정하는지, 휴대폰 인증, 문의처, 참가자가 읽고 동의하는 글. */
export type IntakeRule = { capacity: number; approvalRequired: boolean; verificationRequired: boolean; contact: string; consent: string };
export type RuleKey = keyof IntakeRule;
export const ruleOf = (now: Intake): IntakeRule => ({
  capacity: Number(now.basics.capacity) || 0, approvalRequired: now.basics.approvalRequired, verificationRequired: now.basics.verificationRequired, contact: now.contact, consent: now.consentText,
});
/** 창을 열어 둔 사이 다른 곳에서 받는 방식이 바뀌었으면, 바뀐 것에 내가 고친 답만 얹은 것. 그대로면 null. */
export function movedRule(before: IntakeRule, mine: IntakeRule, latest: IntakeRule): IntakeRule | null {
  const keys = Object.keys(before) as RuleKey[];
  const next: IntakeRule = { ...latest, ...Object.fromEntries(keys.filter((key) => mine[key] !== before[key]).map((key) => [key, mine[key]])) };
  return keys.some((key) => next[key] !== mine[key]) ? next : null;
}
export const CONTACT_MAX = 200;
export const CONSENT_MAX = 3000;
/** 서버가 저장하는 모양(공백 한 칸, 앞뒤 공백 없음). */
export const tidyContact = (value: string): string => value.replace(/\s+/g, " ").trim().slice(0, CONTACT_MAX);

/** 지금 저장된 신청서를 그대로 신청 화면에 올린다. 닫혀 있던 신청은 함께 열린다. 동의 글은 이 명령으로만 바뀐다. */
export const publishCall = (now: Intake, consent = now.consentText): Call => ({
  command: "form.publish",
  payload: { ...(consent.trim() && consent !== now.consentText ? { consentText: consent } : {}), expectedFormVersion: now.formVersion, expectedConsentVersion: now.consentVersion, expectedConsentText: now.consentText },
});

/** 신청을 받는 중이면 고친 항목을 신청 화면에도 올린다. */
export const catchUpCalls = (now: Intake): Call[] => (now.behind ? [publishCall(now)] : []);

/** 받는 방식 가운데 저장된 것과 다른 것만 보낸다. 동의 글은 신청서와 함께 올라가므로 여기 없다. */
export function ruleCalls(now: Intake, rule: IntakeRule): Call[] {
  const { basics } = now;
  const saved = ruleOf(now);
  const same = saved.capacity === rule.capacity && saved.approvalRequired === rule.approvalRequired && saved.verificationRequired === rule.verificationRequired;
  const next = { ...basics, capacity: String(rule.capacity), approvalRequired: rule.approvalRequired, verificationRequired: rule.verificationRequired };
  return [
    ...(same ? [] : [{ command: "event.basics.save", payload: basicsSavePayload(next, basics, rule.capacity) }]),
    ...(tidyContact(rule.contact) === now.contact ? [] : [{ command: "contact.save", payload: { participantContact: tidyContact(rule.contact) } }]),
  ];
}

/** 「신청 받기」 한 번에 필요한 것 전부. 이미 된 것은 빼므로, 도중에 멈춘 뒤 다시 눌러도 남은 것만 한다. */
export function openCalls(now: Intake, rule: IntakeRule): Call[] {
  const publish = publishCall(now, rule.consent);
  return [
    ...ruleCalls(now, rule),
    ...(now.stage === "DRAFT" ? [{ command: "event.stage", payload: { stage: "READY" } }] : []),
    ...(now.taking && !now.behind && !("consentText" in publish.payload) ? [] : [publish]),
  ];
}

/** 신청을 받는 중인 행사가 지금 어떤지 한 줄로. 정원이 차면 승인 방식에 따라 마감되거나 대기로 받는다(event/[slug]/signup-availability와 같은 규칙). */
export function takingWords(now: Intake): string {
  const capacity = Number(now.basics.capacity) || 0;
  const count = `신청 ${now.people.active.toLocaleString("ko-KR")}명${capacity ? ` / 정원 ${capacity.toLocaleString("ko-KR")}명` : ""}`;
  return `${!isFull(now) ? "신청을 받고 있습니다" : now.basics.approvalRequired ? "정원이 차서 대기로 받고 있습니다" : "정원이 차서 더 받지 않습니다"} · ${count}`;
}
export const isFull = (now: Intake): boolean => Number(now.basics.capacity) > 0 && now.people.active >= Number(now.basics.capacity);

/** 신청을 열 수 없는 행사면 그 까닭. */
export function closedForGood(stage: string): string {
  return stage === "ENDED" ? "끝난 행사라서 신청을 받을 수 없습니다." : stage === "ARCHIVED" ? "보관한 행사라서 신청을 받을 수 없습니다." : "";
}

export const COUNT_CHIPS = ["50", "100", "300", "500"] as const;
export const COUNT_MAX = 10_000_000;
/** 정원 칸에 적은 말이 왜 안 되는지. 되면 빈 말. */
export function countProblem(typed: string, active: number): string {
  const value = Number(typed);
  if (!typed || value === 0) return "";
  if (value > COUNT_MAX) return "너무 큰 수입니다.";
  return value < active ? `이미 ${active}명이 신청했습니다. ${active}명보다 적게 받을 수 없습니다.` : "";
}
export const capacityWords = (capacity: number): string => (capacity > 0 ? `${capacity.toLocaleString("ko-KR")}명까지` : "제한 없음");
export const approvalWords = (approvalRequired: boolean): string => (approvalRequired ? "확인하고 확정" : "바로 확정");
export const verificationWords = (verificationRequired: boolean): string => (verificationRequired ? "인증번호 받기" : "받지 않음");
/** 동의 안내 줄에 보일 짧은 말. 손대지 않은 글은 「기본 문구」. */
export function consentWords(now: Intake, consent: string): string {
  if (!consent.trim()) return "없음";
  if ([consentTemplate("", ""), consentTemplate(now.name, ""), consentTemplate(now.name, now.contact)].includes(consent)) return "기본 문구";
  const words = consent.replace(/\s+/g, " ").trim();
  return words.length > 40 ? `${words.slice(0, 40)}…` : words;
}

/** 기본 문구의 보관 기간을 그대로 쓰는지. 그 줄은 법률 검토를 받기 전의 초안이고, 적힌 기간이 지나도 시스템이 지우지 않는다. */
const RETENTION = consentTemplate("", "").split("\n").find((line) => line.startsWith("보유 기간")) ?? "";
export const isDraftConsent = (consent: string): boolean => RETENTION !== "" && consent.includes(RETENTION);

/** 신청을 막지는 않지만 그대로 두면 곤란한 것. 여는 확인 화면, 「신청 받는 방식」, 신청을 받는 중인 줄이 같은 말을 쓴다. */
export function intakeWarnings(now: Intake, rule: Pick<IntakeRule, "contact" | "consent"> = ruleOf(now)): string[] {
  return [
    ...(tidyContact(rule.contact) || now.venueContact ? [] : ["문의처가 없습니다. 티켓을 잃은 참가자가 연락할 곳이 없습니다."]),
    ...(rule.consent.trim() === LEGACY_DEFAULT_CONSENT_TEXT ? ["개인정보 동의 안내가 한 줄짜리 옛 문구입니다. 「기본 문구로 채우기」로 바꿔 주세요."] : []),
  ];
}

/** 참가 신청 페이지의 전체 주소. */
export const registerUrl = (origin: string, slug: string): string => (slug ? `${origin}/event/${encodeURIComponent(slug)}/register` : "");

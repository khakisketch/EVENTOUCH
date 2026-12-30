// 「메시지 보내기」 팝업의 답·묻는 차례·보내기 전에 막는 까닭·서버에 보낼 요청. 화면을 모르고 저장하지도 않는다(화면은 SendSteps).
// 서버가 같은 것을 다시 모두 확인한다(server/commands/content-results.js): 여기서는 누르기 전에 미리 말해 준다.

import { BASIC_TEMPLATES } from "../../../../../../lib/basic-templates.cjs";
import { roParticle } from "../../../../../../lib/korean-particle.cjs";
import { messageContentIssue } from "../../../../../../lib/message-composition";
import { findSmsTextIssue } from "../../../../../../lib/sms-text-validation.cjs";
import {
  koreanDate, alimtalkReviewView, campaignFieldsOf, eventRelativeSchedule, eventVariables, formatWhenShort, isNewOrgSimOnly, purposeOf, recipientEligible, scheduledInstant,
  scheduleModeDefault, textFamilyChannel, type Campaign, type EventOffset, type Participant, type ReadyState, type Template,
} from "../shared/message-model";
import { BODY_MAX, KNOWN_SLOTS, TOO_LONG, firstLine, isLongText, readable, textProblem } from "../shared/slot-words";

export type SendWay = "SMS" | "MMS" | "ALIMTALK";
export type SendWho = "approved" | "not-entered" | "pick";
export type SendWhen = "now" | "event" | "date";
export type SendPhoto = { id: string; name: string };
export type SendStep = "way" | "photo" | "what" | "text" | `field:${string}` | "who" | "people" | "when" | "date" | "fallback" | "ok";
export type SendAnswers = {
  way: SendWay | "";
  /** 고른 내용: 템플릿 id나 OWN. 앞서 보낸 것에서 가져온 내용은 KEPT. */
  what: string;
  /** 보낸 내역에 남을 이름. 비면 글의 첫 줄에서 만든다. */
  label: string;
  /** 서버에 함께 보내는 템플릿(이 행사가 저장한 것만). */
  templateId: string;
  body: string;
  /** 내용을 물어야 한다(직접 쓰기, 「변경 전:」처럼 비워 둔 줄이 있는 문구). */
  write: boolean;
  /** 알림톡의 빈칸에 직접 적은 값. */
  fields: Readonly<Record<string, string>>;
  /** 함께 보낼 사진. 「사진 문자」는 처음에 묻고, 「문자」는 글을 쓰는 창에서 붙인다(owner 2026-12-30). */
  photo: SendPhoto | null;
  who: SendWho | "";
  /** 명단에서 고른 사람. */
  ids: readonly string[];
  when: SendWhen | "";
  /** 문구에 정해진 때(행사 하루 전 18:00). */
  day: EventOffset;
  date: string;
  time: string;
  /** 날짜를 「행사 3일 전」 버튼으로 정했으면 그 일수: 행사 날짜가 바뀌면 함께 옮겨진다. */
  anchor: number | null;
  fallback: boolean | null;
  /** 연습으로만 남기기. 고르지 않았으면 null. */
  practice: boolean | null;
  /** 이 창에서 적은 글과 거기에 붙인 사진(고른 내용마다). 다른 것을 골랐다가 돌아와도 남아 있고, 다른 글에는 따라가지 않는다. */
  drafts: Readonly<Record<string, { body?: string; photo?: SendPhoto }>>;
};
/** 보내기를 어디에서 시작하는지. people = 참가자 명단에서 고르고 넘어온 사람. edit = 예약 고치기(fix = 내용). */
export type SendStart =
  | { kind: "new" }
  | { kind: "template"; id: string }
  | { kind: "copy"; id: string }
  | { kind: "people"; ids: readonly string[] }
  /** renew = 받는 사람 정보가 바뀌어 멈춘 예약: 고친 것이 없어도 다시 예약해야 나간다. */
  | { kind: "edit"; id: string; step: "who" | "when" | "fallback" | "fix"; renew?: boolean };

/** 「보낸 내역」 주소에 붙어 온 시작(`?send=1`, `?template=`, `?copy=`, `?to=`). 없으면 null. */
export function sendStartFrom(search: string): SendStart | null {
  const params = new URLSearchParams(search);
  const id = (key: string): string => params.get(key)?.trim() ?? "";
  if (id("template")) return { kind: "template", id: id("template") };
  if (id("copy") || id("edit")) return { kind: "copy", id: id("copy") || id("edit") };
  const ids = [...new Set(id("to").split(",").map((part) => part.trim()).filter(Boolean))];
  return ids.length ? { kind: "people", ids } : params.get("send") === "1" ? { kind: "new" } : null;
}

/** 보내기가 읽는 행사의 지금 모습. */
export type SendFacts = Pick<ReadyState, "eventName" | "eventDate" | "eventMeta" | "integrations" | "participants" | "luckyHolders" | "templates" | "messageSchedule" | "autoNotify">;

export const OWN = "own";
export const KEPT = "kept";
const PEOPLE_MAX = 5000;
const DAY_BEFORE: EventOffset = { days: 1, time: "18:00" };

export const emptyAnswers = (): SendAnswers => ({
  way: "", what: "", label: "", templateId: "", body: "", write: false, fields: {}, photo: null, who: "", ids: [], when: "", day: DAY_BEFORE, date: "", time: "09:00", anchor: null, fallback: null, practice: null, drafts: {},
});

const count = (value: number): string => `${value.toLocaleString("ko-KR")}명`;
const metaOf = (facts: Pick<SendFacts, "eventMeta">) => facts.eventMeta;

// ───────── 문구 고르기 ─────────

/** 「- 변경 전: 」처럼 뒤를 비워 둔 줄. */
const BLANK_LINE = /^[^\n:]{1,20}:[ \t]*$/m;

/** 보내기에서 고를 수 있는 문구: 켜 둔 것만. 알림톡은 승인을 기다리는 것도 보인다(눌리지 않는다). */
export function choicesFor(way: SendWay, templates: readonly Template[]): Template[] {
  // 승인된 문구를 고쳐 승인을 기다리는 것은 원래 문구가 있는 동안 따로 보이지 않는다.
  return templates.filter((template) => !template.archived && (template.channel === "ALIMTALK") === (way === "ALIMTALK") && !templates.some((item) => item.id === template.replaces));
}

/** 문구 아래 한 줄: 누구에게 언제 나가는 문구인지. 직접 만든 문구는 메모나 첫 줄. */
export function templateHint(template: Template): string {
  const basic = BASIC_TEMPLATES.find((item) => item.id === template.id);
  if (!basic || template.channel === "ALIMTALK" || (template.description && template.description !== basic.description)) return template.description || firstLine(template.body);
  const who = basic.audience === "approved" ? "참가 확정 전원에게" : basic.audience === "not-entered" ? "아직 입장 안 한 사람에게" : "당첨된 사람을 골라서";
  return `${who} · ${basic.schedule ? dayWords(basic.schedule.days) : "지금"}`;
}

export const dayWords = (days: number): string => (days === 0 ? "행사 당일" : days === 1 ? "행사 하루 전" : days === -1 ? "행사 다음 날" : days > 0 ? `행사 ${days}일 전` : `행사 ${-days}일 뒤`);

/** 실제로 나가는 종류: 「문자」에 사진을 붙이면 사진 문자로 나간다. */
export const sendChannel = (answers: Pick<SendAnswers, "way" | "photo">): SendWay | "" => (answers.way === "SMS" && answers.photo ? "MMS" : answers.way);

/** 적던 글과 붙인 사진까지 담은 모음. 문구 그대로면 담지 않는다. */
export function keepDrafts(answers: SendAnswers, templates: readonly Template[]): SendAnswers["drafts"] {
  if (!answers.what || answers.way === "ALIMTALK") return answers.drafts;
  const { [answers.what]: _before, ...others } = answers.drafts;
  const now = {
    ...(answers.body === (templates.find((item) => item.id === answers.what)?.body ?? "") ? {} : { body: answers.body }),
    ...(answers.way === "SMS" && answers.photo ? { photo: answers.photo } : {}),
  };
  return Object.keys(now).length ? { ...others, [answers.what]: now } : others;
}

/**
 * 보내는 방법을 바꾼다. 적던 글은 남고, 받을 사람과 때는 다시 묻는다(명단에서 넘어온 사람은 그대로다).
 * 글에 붙인 사진은 「사진 문자」의 질문으로 옮겨 간다: 거기서 「문자」로 돌아오면 어느 글에도 붙어 있지 않다. 모르는 사이에 사진 문자 요금이 나가지 않는다.
 */
export function takeWay(answers: SendAnswers, way: SendWay, templates: readonly Template[], handed: boolean): SendAnswers {
  const drafts = keepDrafts(answers, templates);
  const words = () => Object.fromEntries(Object.entries(drafts).flatMap(([what, { body }]) => (body === undefined ? [] : [[what, { body }]])));
  return { ...emptyAnswers(), way, photo: way === "MMS" ? answers.photo : null, who: handed ? "pick" : "", ids: answers.ids, drafts: way === "MMS" ? words() : drafts };
}

/** 문구를 고르면 받을 사람과 보낼 때도 그 문구에 맞게 미리 골라 둔다. 명단에서 넘어온 사람은 그대로 둔다. */
export function takeTemplate(answers: SendAnswers, template: Template | null, facts: SendFacts, nowMs: number, keepPeople = false): SendAnswers {
  const purpose = template ? purposeOf(template) : null;
  const day = purpose?.schedule ?? DAY_BEFORE;
  const who: SendWho = purpose ? purpose.audience ?? "pick" : "approved";
  const saved = template !== null && !BASIC_TEMPLATES.some((item) => item.id === template.id);
  const drafts = keepDrafts(answers, facts.templates);
  const kept = drafts[template?.id ?? OWN];
  return {
    ...answers,
    drafts,
    // 글을 쓰다가 붙인 사진은 그 글의 것이다. 「사진 문자」에서 먼저 고른 사진은 내용을 바꿔도 그대로다.
    photo: answers.way === "SMS" ? kept?.photo ?? null : answers.photo,
    what: template?.id ?? OWN,
    label: template?.name ?? "",
    templateId: template && (saved || template.channel === "ALIMTALK") ? template.id : "",
    body: kept?.body ?? template?.body ?? "",
    write: !template || (template.channel !== "ALIMTALK" && BLANK_LINE.test(template.body)),
    fields: {},
    who: keepPeople ? answers.who : who,
    day,
    when: purpose?.schedule && !isPast(eventRelativeSchedule(facts.eventDate, day), nowMs) ? "event" : "now",
    anchor: null,
  };
}

// ───────── 빈칸 ─────────

export type SendField = { name: string; label: string; placeholder: string; value: string; /** 행사 설정에서 저절로 채워졌다. */ given: boolean };

/** 문구의 빈칸과 지금 값. 시간·장소는 행사 설정에 적은 대로 채워 둔다. */
export function sendFields(answers: SendAnswers, facts: Pick<SendFacts, "eventMeta">): SendField[] {
  const given = eventVariables(answers.body, metaOf(facts));
  return campaignFieldsOf(answers.body).filter((field) => answers.way === "ALIMTALK" || KNOWN_SLOTS.includes(field.name)).map((field) => ({ ...field, value: answers.fields[field.name] ?? given[field.name] ?? "", given: answers.fields[field.name] === undefined && Boolean(given[field.name]) }));
}

const fieldValues = (answers: SendAnswers, facts: Pick<SendFacts, "eventMeta">): Record<string, string> => Object.fromEntries(sendFields(answers, facts).map((field) => [field.name, field.value.trim()]));

/** 받는 사람 한 명에게 보일 값. 티켓 링크와 럭키번호는 사람마다 달라 넣지 않는다. */
export const lookValues = (answers: SendAnswers, facts: Pick<SendFacts, "eventName" | "eventDate" | "eventMeta">, name: string): Record<string, string> => ({
  이름: name || "홍길동", 행사명: facts.eventName, 행사일: koreanDate(facts.eventDate), ...fieldValues(answers, facts),
});

/** 「30자 · 단문」. 이름이 길어 그 사람에게만 장문으로 나가면 몇 명인지 함께 말한다. 받는 사람을 고르기 전에는 참가자 전체를 본다. */
export function lengthWords(answers: SendAnswers, facts: Pick<SendFacts, "eventName" | "eventDate" | "eventMeta" | "participants">): string {
  const values = lookValues(answers, facts, "");
  const text = readable(answers.body, { ...values, 럭키번호: "0000" });
  const size = Array.from(text).length;
  const channel = sendChannel(answers);
  const long = isLongText(answers.body, values);
  const chosen = sendPeople(answers, facts.participants);
  const longer = long || !answers.body.includes("{{이름}}") ? 0 : (chosen.length ? chosen : audience(facts.participants, "approved"))
    .filter((person) => person.name.length > 3 && isLongText(answers.body, { ...values, 이름: person.name })).length;
  const kind = channel === "MMS" ? "사진 문자" : channel === "ALIMTALK" ? "알림톡" : long ? "장문" : longer ? `단문, 이름이 긴 ${count(longer)}은 장문` : "단문";
  return `${/\{\{[^{}]+\}\}/.test(answers.body) ? "약 " : ""}${size.toLocaleString("ko-KR")}자 · ${kind}`;
}

/** 내용에서 고칠 것이 있다. 승인받은 알림톡은 문구를 바꿀 수 없으므로 채우는 빈칸이 있을 때만이다. */
export const canFix = (answers: SendAnswers, facts: Pick<SendFacts, "eventMeta">): boolean => answers.way !== "ALIMTALK" || sendFields(answers, facts).length > 0;

// ───────── 묻는 차례 ─────────

/** 처음부터 끝까지의 질문. 앞의 답에 따라 필요한 것만 묻는다. */
export function sendSteps(answers: SendAnswers, facts: Pick<SendFacts, "eventMeta">): SendStep[] {
  const steps: (SendStep | false)[] = [
    "way", answers.way === "MMS" && "photo", "what", answers.write && "text",
    ...sendFields(answers, facts).filter((field) => !field.given).map((field): SendStep => `field:${field.name}`),
    "who", answers.who === "pick" && "people", "when", answers.when === "date" && "date", answers.way === "ALIMTALK" && "fallback", "ok",
  ];
  return steps.filter((step): step is SendStep => step !== false);
}

// ───────── 받는 사람 ─────────

export const audience = (people: readonly Participant[], who: "approved" | "not-entered"): Participant[] =>
  people.filter((person) => recipientEligible(person) && person.status === "APPROVED" && (who === "approved" || person.notEntered));

export function sendPeople(answers: Pick<SendAnswers, "who" | "ids">, people: readonly Participant[]): Participant[] {
  if (answers.who === "approved" || answers.who === "not-entered") return audience(people, answers.who);
  const chosen = new Set(answers.ids);
  return answers.who === "pick" ? people.filter((person) => chosen.has(person.id) && recipientEligible(person)) : [];
}

export const namesText = (people: readonly Pick<Participant, "name">[]): string => (people.length > 1 ? `${people[0].name} 외 ${count(people.length - 1)}` : people[0]?.name ?? "");
export const whoText = (answers: Pick<SendAnswers, "who">, people: readonly Participant[]): string =>
  (answers.who === "approved" ? `참가 확정 전원 ${count(people.length)}` : answers.who === "not-entered" ? `아직 입장 안 한 사람 ${count(people.length)}` : namesText(people));

// ───────── 보낼 때 ─────────

/** 고른 날짜. 「행사 3일 전」 버튼으로 정했으면 그사이 행사 날짜가 바뀌어도 바뀐 날짜에서 센다. */
export const pickedDate = (answers: Pick<SendAnswers, "date" | "time" | "anchor">, eventDate: string): string =>
  (answers.anchor !== null && eventRelativeSchedule(eventDate, { days: answers.anchor, time: answers.time || "09:00" }).slice(0, 10)) || answers.date;
/** 예약한 한국 시각 「YYYY-MM-DDTHH:MM」. 지금 보내기면 빈 글자. */
export function reservedAt(answers: Pick<SendAnswers, "when" | "day" | "date" | "time" | "anchor">, eventDate: string): string {
  if (answers.when === "event") return eventRelativeSchedule(eventDate, answers.day);
  const date = pickedDate(answers, eventDate);
  return answers.when === "date" && date && answers.time ? `${date}T${answers.time}` : "";
}
const isReserved = (answers: Pick<SendAnswers, "when">): boolean => answers.when === "event" || answers.when === "date";
/** 지났거나 읽을 수 없는 시각. */
export function isPast(local: string, nowMs: number): boolean {
  const instant = scheduledInstant(local);
  return instant === null || Date.parse(instant) <= nowMs;
}
export const whenText = (answers: SendAnswers, facts: Pick<SendFacts, "eventDate">): string => (isReserved(answers) ? formatWhenShort(reservedAt(answers, facts.eventDate)) || "정하지 않음" : "지금");
/** 「행사 하루 전」. 행사 날짜를 따라가는 예약이 아니면 빈 글자. */
const anchorDays = (answers: Pick<SendAnswers, "when" | "day" | "anchor">): number | null => (answers.when === "event" ? answers.day.days : answers.when === "date" ? answers.anchor : null);
export const anchorWords = (answers: Pick<SendAnswers, "when" | "day" | "anchor">): string => { const days = anchorDays(answers); return days === null ? "" : dayWords(days); };
/** 문구에 정해진 때의 이름: 「행사 하루 전」. */
export const eventWhenLabel = (answers: Pick<SendAnswers, "day">): string => dayWords(answers.day.days);

/** 연습인지, 저절로 나가는지. 발송 연결이 없으면 지금 보내기는 연습 기록만 남길 수 있다. */
export function sendMode(answers: Pick<SendAnswers, "when" | "practice">, facts: Pick<SendFacts, "integrations" | "messageSchedule">) {
  const connected = facts.integrations.connected === true;
  const reserved = isReserved(answers);
  const forced = isNewOrgSimOnly(facts.integrations) || (!connected && !reserved);
  const practice = forced || (answers.practice ?? !connected);
  return { connected, reserved, forced, practice, auto: reserved && !practice && scheduleModeDefault(facts.messageSchedule, connected) === "AUTO" };
}

// ───────── 보내기 전에 막는 것과 알릴 것 ─────────

/** 문자로 나갈 때 통신사가 받지 않는 글자(그림 글자, 눈에 보이지 않는 글자)를 뺀다. 줄 바꿈은 남긴다. */
export const dropLetters = (text: string): string => text.replace(/[\u{10000}-\u{10ffff}\p{Cs}\u200d\ufe0f\u20e3\u0000-\u0009\u000b-\u001f\u007f-\u009f]/gu, "");
/** 이 글을 문자로 보낼 수 없게 하는 글자가 있다. 발송 연결이 솔라피일 때만 막는다(server smsCharacterGuard). */
export const hasOddLetters = (text: string, facts: Pick<SendFacts, "integrations">): boolean => facts.integrations.connected && facts.integrations.provider === "solapi" && findSmsTextIssue(text) !== null;

/** 솔라피는 연결했지만 카카오 채널이 없다: 문자는 되고 알림톡만 안 된다(server alimtalkChannelGuard). */
export const noKakaoChannel = (facts: Pick<SendFacts, "integrations">): boolean => facts.integrations.connected && facts.integrations.provider === "solapi" && !facts.integrations.alimtalkReady;
export const NO_CHANNEL = "카카오 채널이 연결되지 않아 알림톡을 보낼 수 없습니다.";

export type SendStop = { text: string; /** 고치러 가는 질문. */ step?: SendStep; /** 이 사람들을 빼면 보낼 수 있다. */ drop?: readonly string[]; /** 참가자 정보를 다시 읽으면 풀린다. */ reload?: true; /** 카카오 채널을 연결하면 풀린다. */ connect?: true };

/** 럭키번호를 넣은 글인데 번호가 없는 사람. 서버는 한 명이라도 있으면 보내지 않는다. */
const withoutLucky = (answers: SendAnswers, facts: SendFacts, people: readonly Participant[]): Participant[] => {
  if (!answers.body.includes("{{럭키번호}}")) return [];
  const holders = new Set(facts.luckyHolders);
  return people.filter((person) => !holders.has(person.id));
};
const usesTicketButton = (template: Template | undefined): boolean => template?.channel === "ALIMTALK" && template.buttons.some((button) => button.target === "TICKET" || button.target === "HOME");

/** 지금 답 그대로는 보낼 수 없는 이유 하나. 없으면 null. */
export function sendStop(answers: SendAnswers, facts: SendFacts, people: readonly Participant[], nowMs: number): SendStop | null {
  const kakao = answers.way === "ALIMTALK";
  const template = answers.templateId ? facts.templates.find((item) => item.id === answers.templateId) : undefined;
  const mode = sendMode(answers, facts);
  if (!people.length) return { text: answers.who === "pick" ? "받을 사람을 골라 주세요." : answers.who === "not-entered" ? "아직 입장 안 한 사람이 없습니다. 받는 사람을 다시 골라 주세요." : "참가 확정된 사람이 없습니다. 받는 사람을 다시 골라 주세요.", step: "who" };
  if (people.length > PEOPLE_MAX) return { text: `한 번에 ${count(PEOPLE_MAX)}까지 보낼 수 있습니다. 받는 사람을 나눠 주세요.`, step: "who" };
  if (kakao && !mode.practice && noKakaoChannel(facts)) return { text: NO_CHANNEL, connect: true };
  if (answers.templateId && !template) return { text: "고른 문구가 삭제됐습니다. 다른 문구를 골라 주세요.", step: "what" };
  if (template?.archived) return { text: "고른 문구가 꺼져 있습니다. 「템플릿 설정」에서 켜거나 다른 문구를 골라 주세요.", step: "what" };
  if (kakao && (!template || !template.solapiTemplateId)) return { text: "카카오가 승인한 문구만 보낼 수 있습니다. 다른 문구를 골라 주세요.", step: "what" };
  if (kakao && template && template.body.trim() !== answers.body.trim()) return { text: "그사이 문구가 바뀌었습니다. 문구를 다시 골라 주세요.", step: "what" };
  if (!answers.body.trim()) return { text: "보낼 내용이 비어 있습니다.", step: "text" };
  const wrong = kakao ? (answers.body.length > BODY_MAX ? TOO_LONG : "") : textProblem(answers.body);
  if (wrong) return { text: wrong, step: "text" };
  const empty = sendFields(answers, facts).find((field) => !field.value.trim());
  if (empty) return { text: `「${empty.label}」 칸이 비어 있습니다.`, step: `field:${empty.name}` };
  if (answers.way === "MMS" && !answers.photo) return { text: "보낼 사진을 골라 주세요.", step: "photo" };
  const content = messageContentIssue({ channel: sendChannel(answers), body: answers.body, imageFileId: answers.photo?.id ?? "" }, template);
  if (content) return { text: content.message, step: kakao ? "what" : content.field === "imageFileId" ? "photo" : "text" };
  if (mode.reserved && isPast(reservedAt(answers, facts.eventDate), nowMs)) return { text: "이미 지난 시각입니다. 보낼 때를 다시 정해 주세요.", step: "when" };
  if (!mode.practice) {
    if (answers.body.includes("{{티켓링크}}") || usesTicketButton(template)) {
      const lost = people.filter((person) => person.ticketReview !== "valid");
      if (lost.length) return { text: `티켓을 쓸 수 없는 사람이 ${count(lost.length)} 있습니다. 참가자 명단에서 티켓을 확인하거나 빼고 보내 주세요.`, drop: lost.map((person) => person.id) };
    }
    const unlucky = mode.reserved ? [] : withoutLucky(answers, facts, people);
    if (unlucky.length) return { text: `럭키번호가 없는 사람이 ${count(unlucky.length)} 있습니다. 「이벤트 진행」의 럭키드로우에서 번호를 나눠 주거나 빼고 보내 주세요.`, drop: unlucky.map((person) => person.id) };
    // 문자로 나가는 글만 본다: 대신 보낼 문자가 없는 알림톡은 카카오 문구 그대로 나간다.
    if (facts.integrations.provider === "solapi" && (!kakao || answers.fallback)) {
      const letters = kakao ? "문자로 대신 보낼 수 없는 글자가 있습니다. 「알림톡이 안 가면」을 「보내지 않습니다」로 바꿔 주세요." : "";
      if (findSmsTextIssue(answers.body)) return { text: letters || "문자로 보낼 수 없는 글자(그림 글자 등)가 있습니다. 내용에서 지워 주세요.", step: kakao ? "fallback" : "text" };
      const field = sendFields(answers, facts).find((item) => findSmsTextIssue(item.value));
      if (field) return { text: `「${field.label}」에 문자로 보낼 수 없는 글자가 있습니다. 지워 주세요.`, step: `field:${field.name}` };
      if (answers.body.includes("{{행사명}}") && findSmsTextIssue(facts.eventName)) return kakao ? { text: letters, step: "fallback" } : { text: "행사 이름에 문자로 보낼 수 없는 글자가 있습니다. 내용에서 [행사명]을 지우고 직접 적어 주세요.", step: "text" };
      if (answers.body.includes("{{이름}}")) {
        const odd = people.filter((person) => findSmsTextIssue(person.name));
        if (odd.length) return { text: `이름에 문자로 보낼 수 없는 글자가 있는 사람이 ${count(odd.length)} 있습니다: ${namesText(odd)}. 참가자 명단에서 이름을 고치거나 빼고 보내 주세요.`, drop: odd.map((person) => person.id) };
      }
    }
  }
  if (people.some((person) => !/^[a-f0-9]{64}$/.test(person.reviewVersion))) return { text: "참가자 정보를 다 읽지 못했습니다. 다시 불러와 주세요.", reload: true };
  return null;
}

const notApproved = (people: readonly Participant[]): number => people.filter((person) => person.status === "PENDING" || person.status === "WAITLIST").length;
export const pendingWarn = (people: readonly Participant[]): string => { const waiting = notApproved(people); return waiting ? `아직 승인하지 않은 사람 ${count(waiting)}이 들어 있습니다.` : ""; };

/** 막지는 않지만 누르기 전에 알아야 하는 것. */
export function sendWarns(answers: SendAnswers, facts: SendFacts, people: readonly Participant[]): string[] {
  const mode = sendMode(answers, facts);
  const unlucky = mode.practice ? 0 : withoutLucky(answers, facts, people).length;
  return [
    pendingWarn(people),
    !mode.practice && answers.what === "basic-reminder" && facts.autoNotify.reminder?.enabled ? "자동 안내에서 전날 안내가 켜져 있어 같은 문자가 두 번 갈 수 있습니다." : "",
    unlucky ? `럭키번호가 없는 사람이 ${count(unlucky)} 있습니다. 보낼 때까지 「이벤트 진행」의 럭키드로우에서 번호를 나눠 주지 않으면 아무에게도 나가지 않습니다.` : "",
    mode.reserved && !mode.practice && !mode.auto ? `저절로 나가지 않습니다. 정한 시각이 지나면 「지금 보내기」를 눌러 주세요.${mode.connected ? "" : " 그 전에 발송 연결도 해 두어야 합니다."}` : "",
  ].filter(Boolean);
}

// ───────── 서버에 보낼 요청 ─────────

/** 긴 문자의 제목으로도 나간다: 제목은 40byte까지라 말줄임표까지 한글 20자에 맞춘다. */
const LABEL_MAX = 19;
const GREETING = /^(안녕하세요|안녕하십니까|반갑습니다|감사합니다|고맙습니다)$/;
const bare = (text: string): string => text.replace(/^[\s,.!?·:~-]+|[\s,.!·:~-]+$/g, "");

/** 직접 쓴 글의 이름: 인사말이 아닌 첫 문장. 이름처럼 채워지는 자리가 있으면 그 앞뒤에서 긴 쪽이고, 길면 낱말 사이에서 끊는다. */
export function ownLabel(body: string, eventName: string): string {
  const names = body.replaceAll("{{행사명}}", eventName).split(/\n+|(?<=[.!?])\s+/)
    .map((sentence) => sentence.split(/\{\{[^{}]+\}\}님?/).map(bare).sort((a, b) => b.length - a.length)[0] ?? "");
  const label = Array.from(names.find((name) => /[가-힣A-Za-z]{2}/.test(name) && !GREETING.test(name)) ?? names.find(Boolean) ?? "");
  if (label.length <= LABEL_MAX) return label.join("");
  const space = label.lastIndexOf(" ", LABEL_MAX);
  return `${bare(label.slice(0, space > 0 ? space : LABEL_MAX).join(""))}…`;
}

/** 「보낸 내역」에 남을 이름. 긴 문자와 사진 문자는 제목으로도 나가므로 날짜를 덧붙이지 않고, 문자로 보낼 수 없는 그림 글자를 뺀다. */
export const sendTitle = (answers: SendAnswers, facts: Pick<SendFacts, "eventName">): string =>
  dropLetters(answers.label.trim() || ownLabel(answers.body, facts.eventName)).replace(/\s+/g, " ").trim().slice(0, 80) || "안내 메시지";
/** 화면에 보이는 이름: 예전 메시지에 저절로 붙은 날짜는 뗀다(때는 옆에 따로 있다). */
export const plainTitle = (title: string): string => title.replace(/ · \d{1,2}\/\d{1,2}$/, "") || title;

/** message.create-charset-reviewed의 내용. 화면에 보인 것과 똑같이 나가도록 지금 답과 명단에서 한 번에 만든다. */
export function sendPayload(answers: SendAnswers, facts: SendFacts, people: readonly Participant[]): Record<string, unknown> {
  const mode = sendMode(answers, facts);
  const reserved = reservedAt(answers, facts.eventDate);
  const days = anchorDays(answers);
  const fields = sendFields(answers, facts);
  const channel = sendChannel(answers);
  return {
    ids: people.map((person) => person.id),
    expectedRecipientVersions: people.map((person) => person.reviewVersion),
    title: sendTitle(answers, facts),
    channel,
    body: answers.body,
    simulate: mode.practice,
    ...(fields.length ? { campaignVariables: fieldValues(answers, facts) } : {}),
    ...(answers.templateId ? { templateId: answers.templateId } : {}),
    ...(answers.way === "ALIMTALK" ? { smsFallback: answers.fallback === true } : {}),
    ...(mode.reserved ? { scheduled: scheduledInstant(reserved), scheduleMode: mode.auto ? "AUTO" : "MANUAL" } : {}),
    // 행사 날짜를 바꾸면 서버가 같은 규칙으로 보낼 때를 옮긴다.
    ...(mode.reserved && days !== null ? { scheduleAnchor: { kind: "EVENT_DATE", days, time: reserved.slice(11) } } : {}),
    ...(channel === "MMS" ? { imageFileId: answers.photo?.id ?? "" } : {}),
  };
}

// ───────── 앞서 보낸 것에서 시작하기 ─────────

const koreaLocal = (instant: string): string => {
  const at = Date.parse(instant);
  return Number.isFinite(at) ? new Date(at + 9 * 3_600_000).toISOString().slice(0, 16) : "";
};

/** 본문에 그대로 붙어 있는 한 사람의 티켓 주소. */
const ONE_TICKET = /https?:\/\/[^\s?#]+\/event\/[^\s?#]+\?(?:[\w%.~=-]+&)*ticket=[\w%.~:-]+(?:&[\w%.~=-]+)*/gu;

/**
 * 저장된 메시지의 내용. 알림톡은 지금 승인된 문구로 다시 읽는다. ready = 문구를 다시 고르지 않아도 된다.
 * 한 사람의 티켓 주소가 붙은 문자는 받는 사람마다 자기 티켓이 열리는 자리로 바꾼다: 그대로 옮기면 그 티켓이 다른 사람들에게 간다.
 */
function wordsFrom(campaign: Campaign, facts: Pick<SendFacts, "templates">): { answers: SendAnswers; ready: boolean } {
  const way = textFamilyChannel(campaign.channel, campaign.imageFileId) as SendWay;
  const template = campaign.templateId ? facts.templates.find((item) => item.id === campaign.templateId) : undefined;
  const kakao = way === "ALIMTALK";
  const usable = Boolean(template && !template.archived && (!kakao || template.solapiTemplateId));
  const answers: SendAnswers = {
    ...emptyAnswers(), way, label: plainTitle(campaign.title), body: kakao ? (usable && template ? template.body : campaign.body) : campaign.body.replace(ONE_TICKET, "{{티켓링크}}"), fields: campaign.variables,
    what: kakao ? (usable && template ? template.id : "") : KEPT, templateId: usable && template ? template.id : "",
    photo: way === "MMS" && campaign.imageFileId ? { id: campaign.imageFileId, name: campaign.imageName } : null,
    fallback: kakao ? campaign.smsFallback : null, practice: campaign.simulate ? true : null,
  };
  return { answers, ready: !kakao || usable };
}

/** 「이 내용으로 새로 보내기」: 내용만 가져오고 받는 사람과 때는 새로 묻는다. note: 앞서 보낸 것과 달라지는 점. 첫 질문에서 한 번 말한다. */
export function copyStart(campaign: Campaign, facts: SendFacts): { answers: SendAnswers; step: SendStep; note: string } {
  const { answers, ready } = wordsFrom(campaign, facts);
  if (!ready) return { answers: { ...emptyAnswers(), way: answers.way, practice: answers.practice }, step: "what", note: "앞서 보낸 문구는 지금 쓸 수 없어 다시 고릅니다." };
  const note = [
    campaign.channel === "MMS" && !answers.photo ? "예전 사진이 남아 있지 않아 글만 보냅니다." : "",
    answers.body === campaign.body ? "" : answers.way === "ALIMTALK" ? "승인받은 문구가 그사이 바뀌어 지금 문구로 보냅니다." : "받는 사람마다 자기 티켓이 열리도록 티켓 주소를 바꿨습니다.",
  ].filter(Boolean).join(" ");
  const field = sendFields(answers, facts).find((item) => !item.value.trim());
  return { answers, step: !answers.body.trim() ? "text" : field ? `field:${field.name}` : "who", note };
}

/** 예약 고치기: 예약해 둔 답을 그대로 되살린다. */
export function editAnswers(campaign: Campaign, facts: SendFacts): SendAnswers {
  const { answers, ready } = wordsFrom(campaign, facts);
  const everyone = audience(facts.participants, "approved");
  const chosen = new Set(campaign.recipientIds);
  const local = koreaLocal(campaign.scheduled);
  return {
    ...answers,
    // 문구를 쓸 수 없게 됐어도 무엇이었는지는 보인다: 바꾸려고 누르면 까닭을 말한다.
    ...(ready ? {} : { body: campaign.body, templateId: campaign.templateId, what: campaign.templateId }),
    who: everyone.length > 0 && everyone.length === chosen.size && everyone.every((person) => chosen.has(person.id)) ? "approved" : "pick",
    ids: campaign.recipientIds,
    when: campaign.scheduleAnchor ? "event" : "date",
    day: campaign.scheduleAnchor ?? DAY_BEFORE,
    date: local.slice(0, 10), time: local.slice(11) || "09:00",
    practice: campaign.simulate,
  };
}

/** 같은 답이면 같은 글자: 예약에서 바뀐 것이 있는지 본다. */
export const answersKey = (answers: SendAnswers, facts: Pick<SendFacts, "eventDate" | "eventMeta">, people: readonly Participant[]): string => JSON.stringify([
  sendChannel(answers), answers.body, answers.templateId, fieldValues(answers, facts), answers.photo?.id ?? "", people.map((person) => person.id).sort(), reservedAt(answers, facts.eventDate), anchorDays(answers), answers.fallback === true, answers.practice === true,
]);

/** 이 알림톡 문구를 지금 보낼 수 없는 까닭(「승인 받는 중」). 보낼 수 있으면 빈 글자. */
export const waitingWords = (template: Template): string => (template.channel === "ALIMTALK" && !template.solapiTemplateId ? alimtalkReviewView(template).label : "");

export const wayWords: Record<SendWay, string> = { SMS: "문자", MMS: "사진 문자", ALIMTALK: "카카오 알림톡" };
/** 「문자로」 「알림톡으로」. */
export const byWay = (channel: string): string => { const word = channel === "ALIMTALK" ? "알림톡" : channel === "MMS" ? "사진 문자" : "문자"; return `${word}${roParticle(word)}`; };

// 템플릿 설정(시안 9)의 규칙: 목록의 차례, 줄에 보일 말, 지금 할 일 하나, 저장할 명령. 화면을 모른다.
// 카카오가 승인한 문구는 그 자리에서 바꾸지 않는다: 바꾸면 고친 문구를 따로 저장하고, 승인되면 서버가 그 자리를 바꿔 준다.

import { withBasicTemplates } from "../../../../../../lib/basic-templates.cjs";
import { whenWords } from "../../../../../../lib/when-words";
import type { StatusPillTone } from "../../../../console-ui/StatusPill";
import type { Call } from "../../operations/gate-model";
import {
  ALIMTALK_BUTTON_TARGETS, ALIMTALK_CATEGORIES, alimtalkDate, alimtalkReviewView, asRecord, eventVariables, openRevisionOf, parseTemplate, previewMessageExample, text,
  type Template, type TemplateButton,
} from "../shared/message-model";

type Loose = Record<string, unknown>;

export const NAME_MAX = 80;
export const NOTE_MAX = 80;
export const BODY_MAX = 2000;
/** 카카오에 보내는 글의 길이(server/alimtalk-review.js). */
export const KAKAO_MAX = 1000;
export const BUTTON_NAME_MAX = 14;
/** 직접 채울 칸의 이름(server FIELD_NAME). */
export const SLOT_MAX = 12;

export type TemplateFacts = {
  stage: string;
  templates: Template[];
  /** 미리보기에 채우는 행사 값. */
  event: { name: string; date: string; start: string; end: string; venue: string };
};

export function templateFactsOf(event: Loose, workspace: Loose): TemplateFacts {
  return {
    stage: text(event.stage).toUpperCase(),
    templates: withBasicTemplates(workspace.templates).flatMap((value) => { const template = parseTemplate(value); return template ? [template] : []; }),
    event: { name: text(event.name), date: text(event.date), start: text(event.start), end: text(event.end), venue: text(asRecord(workspace.venue)?.name) || text(event.venue) },
  };
}

export const isKakao = (template: { channel: string }): boolean => template.channel === "ALIMTALK";
export const wayWord = (channel: string): string => (channel === "ALIMTALK" ? "카카오 알림톡" : "문자");

/** 카카오가 읽고 있어 문구와 버튼을 바꿀 수 없다. */
export const beingRead = (template: Template): boolean => isKakao(template) && alimtalkReviewView(template).canCheck;
/** 여기서 써서 승인받은 문구: 바꾸면 다시 승인받는다. */
export const approvedHere = (template: Template): boolean => isKakao(template) && template.solapiTemplateId !== "" && template.review !== null;
/** 카카오에서 따로 승인받아 ID만 넣은 문구: 버튼은 그쪽에 있다. */
export const approvedOutside = (template: { channel: string; solapiTemplateId: string; review?: unknown }): boolean => isKakao(template) && template.solapiTemplateId.trim() !== "" && !template.review;
/** 지금 카카오에 승인을 요청할 수 있다. */
export const canAsk = (template: Template): boolean => isKakao(template) && !template.archived && alimtalkReviewView(template).canRequest;
/** 승인을 기다리는, 다른 문구의 고친 문구. */
const waitingChange = (template: Template): boolean => template.replaces !== "" && !template.solapiTemplateId && !template.archived;

/** 문구 속 자리({{티켓링크}})를 사람 말로. */
export const slotWord = (name: string): string => (name === "티켓링크" ? "티켓 링크" : name);
/** 저절로 채워지거나 보내기 화면이 늘 묻는 자리(server AUTO_VARIABLES, CAMPAIGN_VARIABLES). */
const KNOWN_SLOTS = ["이름", "행사명", "행사일", "티켓링크", "럭키번호", "프로그램이름", "시간", "장소"];
/** 보낼 때 직접 채울 칸은 괄호로 둔다: 「준비물은 [준비물]입니다」. */
export const readable = (body: string): string => body.replace(/\{\{([^{}]+)\}\}/g, (_whole, name: string) => (KNOWN_SLOTS.includes(name) ? slotWord(name) : `[${name}]`));
export const firstLine = (body: string): string => readable(body).split("\n").find((line) => line.trim())?.trim() ?? "";

export type TemplateRow = {
  template: Template;
  on: boolean;
  way: string;
  /** 꺼 둔 템플릿은 스위치가 말하므로 없다. */
  pill: { label: string; tone: StatusPillTone } | null;
  /** 지금 할 일 하나: 이걸로 보내기, 승인 확인, 승인 요청. */
  main: "send" | "check" | "ask" | null;
  /** 문구 아래에 덧붙는 까닭. 있을 때만 보인다. */
  notes: { text: string; bad: boolean }[];
  /** 고칠 수 없고 내용만 볼 수 있다. */
  readOnly: boolean;
};

const PILL_TONE: Record<string, StatusPillTone> = { success: "ok", info: "info", danger: "danger", neutral: "neutral" };

function rowOf(template: Template, all: ReadonlyMap<string, Template>): TemplateRow {
  const on = !template.archived;
  const review = isKakao(template) ? alimtalkReviewView(template) : null;
  const usable = !review || template.solapiTemplateId !== "";
  const original = waitingChange(template) ? all.get(template.replaces) : undefined;
  const asked = review?.canCheck ? whenWords(template.review?.requestedAt ?? "") : "";
  return {
    template, on, way: wayWord(template.channel), readOnly: !on,
    pill: on ? { label: review ? review.label : "사용 가능", tone: review ? PILL_TONE[review.tone] : "neutral" } : null,
    main: !on ? null : usable ? "send" : review?.canCheck ? "check" : "ask",
    notes: on ? [
      ...(original ? [{ text: `〈${original.name}〉의 고친 문구입니다. 승인되면 이 문구로 바뀝니다.`, bad: false }] : []),
      ...(asked ? [{ text: `${asked}에 요청했습니다. 결과가 나오면 저절로 바뀝니다.`, bad: false }] : []),
      ...(review?.tone === "danger" && template.review?.reason ? [{ text: template.review.reason, bad: true }] : []),
    ] : [],
  };
}

/** 켜 둔 것이 먼저, 고친 문구는 바뀔 문구 바로 앞. */
export function templateRows(templates: readonly Template[], find = ""): TemplateRow[] {
  const all = new Map(templates.map((template) => [template.id, template]));
  const paired = templates.filter((template) => !waitingChange(template) || !all.has(template.replaces))
    .flatMap((template) => [...templates.filter((item) => waitingChange(item) && item.replaces === template.id), template]);
  const word = find.trim().normalize("NFKC").toLocaleLowerCase("ko-KR");
  return [...paired.filter((template) => !template.archived), ...paired.filter((template) => template.archived)]
    .filter((template) => !word || `${template.name} ${template.description} ${readable(template.body)}`.normalize("NFKC").toLocaleLowerCase("ko-KR").includes(word))
    .map((template) => rowOf(template, all));
}

/** 하나씩 물어 모은 답. */
export type TemplateWords = { name: string; channel: string; body: string; description: string; category: string; buttons: TemplateButton[]; /** 카카오에서 따로 승인받은 템플릿 ID. */ solapiTemplateId: string };

export const newWords = (way: string): TemplateWords => ({ name: "", channel: way, body: "", description: "", category: "", buttons: [], solapiTemplateId: "" });
export const wordsOf = ({ name, channel, body, description, category, buttons, solapiTemplateId }: Template): TemplateWords => ({ name, channel, body, description, category, buttons, solapiTemplateId });

const wordingOf = ({ body, category, buttons }: Pick<TemplateWords, "body" | "category" | "buttons">): string => JSON.stringify([body.trim(), category, buttons]);

/** 저장할 명령 하나. 바뀐 것이 없으면 없다. 승인된 문구를 바꾸면 고친 문구를 따로 저장한다. */
export function saveCalls(saved: Template | null, words: TemplateWords): Call[] {
  if (saved && JSON.stringify(wordsOf(saved)) === JSON.stringify(words)) return [];
  const kakao = isKakao(words);
  const again = saved !== null && approvedHere(saved) && wordingOf(saved) !== wordingOf(words);
  const outside = approvedOutside({ ...words, review: saved?.review });
  return [{
    command: "template.save",
    payload: {
      name: words.name.trim(), channel: words.channel, body: words.body, description: words.description.trim(), solapiTemplateId: again ? "" : words.solapiTemplateId.trim(),
      ...(kakao ? { category: words.category || ALIMTALK_CATEGORIES[0].value, buttons: outside ? [] : words.buttons } : {}),
      ...(again ? { replaces: saved.id } : saved ? { id: saved.id, expectedVersion: saved.version } : {}),
    },
  }];
}

export const switchCall = (template: Template, on: boolean): Call => ({ command: "template.archive", payload: { id: template.id, archived: !on, expectedVersion: template.version } });
export const askCall = (template: Template): Call => ({ command: "template.review-request", payload: { id: template.id, expectedVersion: template.version } });
export const removeCall = (template: Template): Call => ({ command: "template.delete", payload: { id: template.id, expectedVersion: template.version } });

/** 삭제하기 전에 덧붙이는 말. */
export function removeNotes(templates: readonly Template[], template: Template): string[] {
  const waiting = openRevisionOf(templates, template);
  const original = waitingChange(template) ? templates.find((item) => item.id === template.replaces) : undefined;
  return [
    original ? `고친 문구만 삭제합니다. 지금 쓰는 〈${original.name}〉 문구는 그대로 남습니다.` : "",
    waiting ? "승인을 기다리는 고친 문구는 따로 남습니다." : "",
    beingRead(template) ? "카카오에 보낸 승인 요청은 취소되지 않습니다." : "",
    approvedHere(template) ? "이 행사의 목록에서만 사라집니다. 카카오 승인은 그대로라 다른 행사에서는 계속 쓸 수 있습니다." : "",
  ].filter(Boolean);
}

/** 승인 요청·확인의 답을 한 줄로. */
export function reviewAnswer(template: Template | null, asked: boolean): { ok: boolean; text: string } {
  if (!template) return { ok: false, text: "카카오의 답을 확인하지 못했습니다. 잠시 뒤 「승인 확인」을 눌러 주세요." };
  const view = alimtalkReviewView(template);
  if (view.tone === "danger") return { ok: false, text: `〈${template.name}〉 ${view.label}. ${template.review?.reason ?? ""}`.trim() };
  if (template.solapiTemplateId) return { ok: true, text: `〈${template.name}〉 문구가 승인됐습니다. 이제 알림톡으로 보낼 수 있습니다.` };
  if (template.review?.status === "INSPECTING") return { ok: true, text: asked ? "카카오에 승인을 요청했습니다. 결과가 나오면 저절로 표시됩니다." : `〈${template.name}〉 문구를 카카오가 아직 확인하고 있습니다.` };
  return { ok: false, text: "카카오가 받았는지 아직 확인하지 못했습니다. 잠시 뒤 「승인 확인」을 눌러 주세요." };
}

/** 기다리던 문구 가운데 그사이 결과가 나온 것. before = 앞서 기다리던 템플릿 id. */
export function settledReviews(before: readonly string[], templates: readonly Template[]): { waiting: string[]; good: string; bad: string } {
  const settled = templates.filter((template) => before.includes(template.id) && isKakao(template) && !beingRead(template));
  const approved = settled.filter((template) => template.solapiTemplateId).map((template) => `〈${template.name}〉`);
  const refused = settled.find((template) => alimtalkReviewView(template).tone === "danger");
  return {
    waiting: templates.filter((template) => !template.archived && beingRead(template)).map((template) => template.id),
    good: approved.length ? `${approved.join(", ")} 문구가 승인됐습니다. 이제 알림톡으로 보낼 수 있습니다.` : "",
    bad: refused ? reviewAnswer(refused, false).text : "",
  };
}

/** 받는 사람에게 보이는 모습. 이름 같은 자리는 보기 값으로 채운다. */
export const lookOf = (words: { channel: string; body: string }, event: TemplateFacts["event"]): string =>
  previewMessageExample(words.body, event.name, isKakao(words) ? alimtalkDate(event.date) : event.date, "홍길동", eventVariables(words.body, event));

/** 카카오가 읽는 글의 길이. 자리 표시 {{이름}}은 카카오에 #{이름}으로 간다. */
export const kakaoLength = (body: string): number => body.replace(/\{\{([^{}]*)\}\}/g, "#{$1}").length;

const SLOT_LIMIT = 10;

/** 이 문구를 그대로 저장하면 나중에 보낼 수 없는 까닭. 없으면 빈 글자. */
export function bodyProblem(channel: string, body: string): string {
  const own = [...new Set([...body.matchAll(/\{\{([^{}]*)\}\}/g)].map((match) => match[1]))].filter((name) => !KNOWN_SLOTS.includes(name));
  if (channel !== "ALIMTALK") return own.length ? `{{${own[0]}}} 자리는 문자에 넣을 수 없습니다. 위의 버튼으로 넣어 주세요.` : "";
  const wrong = own.find((name) => name !== slotName(name) || !name);
  if (wrong !== undefined) return `{{${wrong}}} 칸의 이름은 띄어쓰기 없이 한글·영문·숫자 ${SLOT_MAX}자까지 쓸 수 있습니다.`;
  if (own.length > SLOT_LIMIT) return `직접 채울 칸은 ${SLOT_LIMIT}개까지 넣을 수 있습니다.`;
  const length = kakaoLength(body.trim());
  return length > KAKAO_MAX ? `카카오에는 ${KAKAO_MAX.toLocaleString("ko-KR")}자까지 보낼 수 있습니다. 지금은 ${length.toLocaleString("ko-KR")}자입니다.` : "";
}

/** 보낼 때 직접 채울 칸의 이름으로 쓸 수 있는 글자만 남긴다. */
export const slotName = (typed: string): string => typed.replace(/[^가-힣A-Za-z0-9]/g, "").slice(0, SLOT_MAX);

export const targetWord = (button: TemplateButton): string => (button.target === "URL" ? button.url || "주소 없음" : ALIMTALK_BUTTON_TARGETS.find((item) => item.value === button.target)?.label ?? "");
export const categoryWord = (category: string): string => (ALIMTALK_CATEGORIES.find((item) => item.value === category) ?? ALIMTALK_CATEGORIES[0]).label;

/** 버튼이 여는 주소(server externalUrl과 같은 규칙). 문제가 없으면 빈 글자. */
export function addressProblem(address: string): string {
  try {
    const url = new URL(address);
    if (url.protocol === "https:" && url.hostname.includes(".") && !url.username && !url.password && !/[{}\s]/.test(address)) return "";
  } catch { /* 아래에서 말한다 */ }
  return "열 수 없는 주소입니다. https://로 시작하는지 확인해 주세요.";
}

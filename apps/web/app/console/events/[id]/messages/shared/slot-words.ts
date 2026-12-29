// 문구 속 자리({{이름}}, {{티켓링크}})를 화면에서 사람 말로 읽고 적는다. 보내기·보낸 내역·템플릿 설정이 함께 쓴다.

import { messageContentIssue } from "../../../../../../lib/message-composition";

/** 저절로 채워지거나 보내기 화면이 늘 묻는 자리(server AUTO_VARIABLES, CAMPAIGN_VARIABLES). */
export const KNOWN_SLOTS = ["이름", "행사명", "행사일", "티켓링크", "럭키번호", "프로그램이름", "시간", "장소"];
export const slotWord = (name: string): string => (name === "티켓링크" ? "티켓 링크" : name);
const SLOT = /\{\{([^{}]+)\}\}/g;
/** 글의 괄호가 자리를 바로 감싼 것: 「[{{행사명}}] 변경 안내」. 괄호를 두 번 보이지 않는다. */
const HUGGED = /\[\{\{([^{}]+)\}\}\]/g;
const mark = (name: string): string => `[${slotWord(name)}]`;

/** 채울 자리는 적는 칸에서처럼 괄호로 둔다: 「준비물은 [준비물]입니다」. 채운 값을 알면(filled) 그 값을 보인다. */
export const readable = (body: string, filled: Readonly<Record<string, string>> = {}): string =>
  body.replace(HUGGED, (whole, name: string) => (filled[name] ? whole : `{{${name}}}`)).replace(SLOT, (_whole, name: string) => filled[name] || mark(name));
export const firstLine = (body: string, filled?: Readonly<Record<string, string>>): string => readable(body, filled).split("\n").find((line) => line.trim())?.trim() ?? "";

const bytesOf = (text: string): number => Array.from(text).reduce((sum, letter) => sum + ((letter.codePointAt(0) ?? 0) > 0x7f ? 2 : 1), 0);
/** 문자 한 통(90byte)을 넘는 글. 티켓 링크는 길어서 늘 장문이 된다. */
export const isLongText = (body: string, filled: Readonly<Record<string, string>> = {}): boolean => body.includes("{{티켓링크}}") || bytesOf(readable(body, { 럭키번호: "0000", ...filled })) > 90;
const SUBJECT_MAX_BYTES = 40;
/** 긴 문자와 사진 문자에는 메시지의 이름이 제목으로 함께 나간다(server messageSubject). 짧은 문자와 알림톡이면 빈 글자. */
export function subjectWords(channel: string, title: string, body: string, filled?: Readonly<Record<string, string>>): string {
  if (channel === "ALIMTALK" || (channel === "SMS" && !isLongText(body, filled))) return "";
  let subject = "";
  for (const letter of title.trim()) { if (bytesOf(subject + letter) > SUBJECT_MAX_BYTES) break; subject += letter; }
  return subject;
}

/** 글과 자리를 나눈다: 값을 모르는 자리만 slot이고, 화면에서 다르게 칠한다. link는 휴대폰에서 누르는 주소라 괄호 없이 밑줄을 긋는다. */
export function slotParts(body: string, filled: Readonly<Record<string, string>> = {}): { text: string; slot: boolean; link: boolean }[] {
  return body.split(/(\{\{[^{}]+\}\})/g).filter(Boolean).map((part) => {
    const name = /^\{\{([^{}]+)\}\}$/.exec(part)?.[1];
    const slot = name !== undefined && !filled[name];
    const link = slot && name === "티켓링크";
    return { text: name === undefined ? part : link ? slotWord(name) : readable(part, filled), slot, link };
  });
}

// ───────── 글 칸 ─────────
/** 저장하는 글의 길이(server 본문 2000자). */
export const BODY_MAX = 2000;
export const TOO_LONG = `${BODY_MAX.toLocaleString("ko-KR")}자까지 적을 수 있습니다. 내용을 줄여 주세요.`;

// 적는 칸에는 [이름]으로 보이고, 저장하는 글은 늘 {{이름}}이다.

/** 버튼으로 넣는 자리. 손으로 [이름]이라고 적어도 같은 자리가 된다. */
export const WRITTEN_SLOTS = ["이름", "행사명", "행사일", "티켓링크", "럭키번호"] as const;
export const slotNames = (body: string): string[] => [...new Set([...body.matchAll(SLOT)].map((match) => match[1]))];
export const NAMELESS_SLOT = "이름이 없는 칸 {{}}이 있습니다. 지워 주세요.";
/** 문자에 넣을 수 없는 자리: 보낼 때 직접 채우는 칸은 알림톡에만 있다. 없으면 빈 글자. */
export function textSlotProblem(body: string): string {
  if (body.includes("{{}}")) return NAMELESS_SLOT;
  const own = slotNames(body).find((name) => !KNOWN_SLOTS.includes(name));
  return own === undefined ? "" : `〈${slotWord(own)}〉 자리는 문자에 넣을 수 없습니다. 지우고 아래 버튼으로 넣어 주세요.`;
}
/** 이 글을 문자로 보낼 수 없는 까닭: 너무 길거나, 넣을 수 없는 자리. 없으면 빈 글자. 적는 자리에서 바로 말한다. */
export const textProblem = (body: string): string => textSlotProblem(body) || (messageContentIssue({ channel: "SMS", body, imageFileId: "" })?.message ?? (body.length > BODY_MAX ? TOO_LONG : ""));
/** 글에 [장소]라고 따로 적혀 있으면 어느 것이 자리인지 가를 수 없다: 그때는 저장하는 모양 그대로 보인다. */
const plain = (body: string): boolean => slotNames(body).some((name) => name.length > 20 || /[[\]\n]/.test(name) || body.includes(mark(name)));

/**
 * 늘 글의 괄호 안에만 있는 자리(「[{{행사명}}] 변경 안내」): 칸에는 괄호 하나로 보이고, 저장할 때 글의 괄호까지 되살린다.
 * 적는 칸을 열 때 한 번만 정한다. 쓰는 도중에 바뀌면 방금 친 괄호가 사라져 보인다.
 */
export const huggedSlots = (body: string): string[] => slotNames(body).filter((name) => { const bare = `{{${name}}}`; return body.includes(`[${bare}]`) && !body.replaceAll(`[${bare}]`, "").includes(bare); });

export const shownBody = (body: string, hugged: readonly string[] = []): string =>
  plain(body) ? body : body.replace(HUGGED, (whole, name: string) => (hugged.includes(name) ? mark(name) : whole)).replace(SLOT, (_whole, name: string) => mark(name));

/** 적는 칸의 글을 저장하는 글로. before = 고치기 전에 저장돼 있던 글(그 글에 있던 자리도 알아본다). names = 손으로 적어도 자리로 읽을 이름. */
export function writtenBody(shown: string, before: string, names: readonly string[] = WRITTEN_SLOTS, hugged: readonly string[] = []): string {
  if (plain(before)) return shown;
  const known = new Map([...names, ...slotNames(before)].flatMap((name) => [[slotWord(name), name], [name, name]] as const));
  return shown.replace(/\[([^[\]\n]{1,20})\]/g, (whole, word: string) => { const name = known.get(word); return !name ? whole : hugged.includes(name) ? `[{{${name}}}]` : `{{${name}}}`; });
}

/** 적는 칸의 [처음, 끝] 자리에 자리 표시를 넣는다. body는 저장하는 모양, caret은 칸에 보이는 글에서 넣은 바로 뒤. */
export function putSlot(body: string, name: string, [from, to]: readonly [number, number], hugged: readonly string[] = []): { body: string; caret: number } {
  const shown = shownBody(body, hugged);
  // 같은 말이 [ ] 안에 따로 적힌 글에는 저장하는 모양 그대로 넣는다.
  const raw = plain(`${body}{{${name}}}`);
  const token = raw ? `{{${name}}}` : mark(name);
  return { body: writtenBody(`${shown.slice(0, from)}${token}${shown.slice(to)}`, body, raw ? WRITTEN_SLOTS : [...WRITTEN_SLOTS, name], hugged), caret: from + token.length };
}

// 문구 속 자리({{이름}}, {{티켓링크}})를 화면에서 사람 말로 읽는다. 템플릿 설정과 보낸 내역이 함께 쓴다.

/** 저절로 채워지거나 보내기 화면이 늘 묻는 자리(server AUTO_VARIABLES, CAMPAIGN_VARIABLES). */
export const KNOWN_SLOTS = ["이름", "행사명", "행사일", "티켓링크", "럭키번호", "프로그램이름", "시간", "장소"];
export const slotWord = (name: string): string => (name === "티켓링크" ? "티켓 링크" : name);
const SLOT = /\{\{([^{}]+)\}\}/g;

/** 보낼 때 직접 채울 칸은 괄호로 둔다: 「준비물은 [준비물]입니다」. 채운 값을 알면(filled) 그 값을 보인다. */
export const readable = (body: string, filled: Readonly<Record<string, string>> = {}): string =>
  body.replace(SLOT, (_whole, name: string) => filled[name] || (KNOWN_SLOTS.includes(name) ? slotWord(name) : `[${name}]`));
export const firstLine = (body: string, filled?: Readonly<Record<string, string>>): string => readable(body, filled).split("\n").find((line) => line.trim())?.trim() ?? "";

/** 글과 자리를 나눈다: 값을 모르는 자리(사람마다 다른 이름·티켓 링크)만 slot이고, 화면에서 다르게 칠한다. */
export function slotParts(body: string, filled: Readonly<Record<string, string>> = {}): { text: string; slot: boolean }[] {
  return body.split(/(\{\{[^{}]+\}\})/g).filter(Boolean).map((part) => {
    const name = /^\{\{([^{}]+)\}\}$/.exec(part)?.[1];
    return { text: name === undefined ? part : readable(part, filled), slot: name !== undefined && !filled[name] };
  });
}

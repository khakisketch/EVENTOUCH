// 사진·게시글의 순수 모델: 참가자가 올린 것과 그 상태, 지금 받고 있는지, 서버에 보낼 것. 서버·화면을 부르지 않는다.

import { randomCommandId } from "../../../../../lib/command-id";
import type { Call } from "../operations/gate-model";

type Loose = Record<string, unknown>;
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const rows = (value: unknown): Loose[] => (Array.isArray(value) ? value.filter((item): item is Loose => typeof item === "object" && item !== null && !Array.isArray(item)) : []);

export type PostKind = "photo" | "board";
/** wait 승인 대기 · open 참가자에게 보임 · hidden 숨김 */
export type PostState = "wait" | "open" | "hidden";
export type Post = {
  id: string; kind: PostKind; name: string; at: string; state: PostState; /** 서버에 적힌 상태 그대로(그사이 바뀌었는지 서버가 맞춰 본다). */ status: string;
  /** 사진 설명, 또는 게시글. */ words: string; fileId: string; fileName: string;
};
/** 참가자 휴대폰에 나오는 「사진 올리기」·「게시글 쓰기」 자리. 켜고 끄는 것은 이것을 열고 닫는 것이다. */
export type Program = { id: string; title: string; open: boolean; version: number };
export type PostFacts = { stage: string; posts: Record<PostKind, Post[]>; programs: Record<PostKind, Program[]> };

/** 화면에 쓰는 말. 「사진」과 「게시글」은 둘 다 받침이 있어 을·이를 그대로 붙인다. */
export const KIND_WORDS = {
  photo: { noun: "사진", tab: "참가자 사진", unit: "장", receive: "사진 받기", title: "행사 사진" },
  board: { noun: "게시글", tab: "게시글", unit: "개", receive: "게시글 받기", title: "참가자 한마디" },
} as const;
export const STATE_WORDS: Record<PostState, string> = { wait: "승인 대기", open: "공개", hidden: "숨김" };
export const TITLE_MAX = 100;

const STATES: Record<string, PostState> = { PENDING: "wait", APPROVED: "open" };

export function postFactsOf(event: Loose, workspace: Loose): PostFacts {
  const posts = (kind: PostKind, list: unknown): Post[] => rows(list).flatMap((item) => {
    if (!text(item.id)) return [];
    const image = (typeof item.image === "object" && item.image !== null ? item.image : {}) as Loose;
    return [{
      id: text(item.id), kind, name: text(item.name).trim() || "이름 없음", at: text(item.at), status: text(item.status), state: STATES[text(item.status)] ?? "hidden",
      words: (kind === "photo" ? text(item.caption) : text(item.body)).trim(), fileId: text(image.fileId), fileName: text(image.name) || "photo",
    }];
  }).sort((a, b) => (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0));
  const programs = (type: PostKind): Program[] => rows(workspace.modules).filter((item) => item.type === type && text(item.id)).map((item) => ({
    id: text(item.id), title: text(item.title), open: item.published === true && item.status === "OPEN",
    version: Number.isSafeInteger(item.contentVersion) ? Number(item.contentVersion) : 0,
  }));
  return {
    stage: text(event.stage).toUpperCase(),
    posts: { photo: posts("photo", workspace.photos), board: posts("board", workspace.posts) },
    programs: { photo: programs("photo"), board: programs("board") },
  };
}

export const receiving = (facts: PostFacts, kind: PostKind): boolean => facts.programs[kind].some((program) => program.open);
/** 지금 참가자에게 보이는(또는 마지막으로 쓴) 자리. 아직 만든 적이 없으면 null. */
export function programOf(facts: PostFacts, kind: PostKind): Program | null {
  const list = facts.programs[kind];
  return list.find((program) => program.open) ?? list.at(-1) ?? null;
}

/** 승인한 것이 나오는 자리: 휴대폰의 「프로그램」→「행사 사진」. */
export function phonePlace(facts: PostFacts, kind: PostKind): string {
  return `참가자 휴대폰의 「프로그램」→「${programOf(facts, kind)?.title || KIND_WORDS[kind].title}」`;
}

const titleCall = (kind: PostKind, program: Program, title: string): Call => ({ command: "module.save", payload: { id: program.id, type: kind, title, expectedContentVersion: program.version } });
/** 받기를 켠다. 전에 쓰던 자리가 있으면 그것을 다시 열고, 없으면 새로 만든다. */
export function startCalls(facts: PostFacts, kind: PostKind, title: string): Call[] {
  if (receiving(facts, kind)) return [];
  const old = programOf(facts, kind);
  const id = old?.id ?? `module-${randomCommandId()}`;
  const save: Call[] = !old ? [{ command: "module.save", payload: { id, type: kind, title } }] : old.title === title ? [] : [titleCall(kind, old, title)];
  return [...save, { command: "module.status", payload: { id, status: "OPEN" } }];
}
/** 받기를 끈다. 이미 공개한 것은 참가자에게 계속 보인다. */
export const stopCalls = (facts: PostFacts, kind: PostKind): Call[] =>
  facts.programs[kind].filter((program) => program.open).map((program) => ({ command: "module.status", payload: { id: program.id, status: "CLOSED" } }));
export function renameCalls(facts: PostFacts, kind: PostKind, title: string): Call[] {
  const program = programOf(facts, kind);
  return program && program.title !== title ? [titleCall(kind, program, title)] : [];
}

/** 화면에서 본 상태를 함께 보낸다: 그사이 다른 운영자가 정한 것을 뒤집지 않는다(MODERATION_CHANGED). */
export function decideCall(post: Post, to: Exclude<PostState, "wait">): Call {
  return { command: post.kind === "photo" ? "photo.moderate" : "post.moderate", payload: { id: post.id, status: to === "open" ? "APPROVED" : "HIDDEN", expectedStatus: post.status } };
}

/** 지금 것 다음에 볼 것: 아래로 내려가고, 끝까지 갔으면 위에 새로 올라온 것이나 건너뛴 것으로 돌아간다. */
export function nextWaiting(posts: readonly Post[], from: string, done: ReadonlySet<string>): Post | null {
  const left = posts.filter((post) => post.state === "wait" && !done.has(post.id) && post.id !== from);
  const at = posts.findIndex((post) => post.id === from);
  return left.find((post) => posts.indexOf(post) > at) ?? left[0] ?? null;
}

/** 「사진 3장을 공개하고 1장을 숨겼습니다.」 */
export function doneWords(kind: PostKind, count: { open: number; hidden: number }): string {
  const { noun, unit } = KIND_WORDS[kind];
  const many = (value: number) => `${value}${unit}${unit === "장" ? "을" : "를"}`;
  if (count.open && count.hidden) return `${noun} ${many(count.open)} 공개하고 ${many(count.hidden)} 숨겼습니다.`;
  return count.open ? `${noun} ${many(count.open)} 공개했습니다.` : count.hidden ? `${noun} ${many(count.hidden)} 숨겼습니다.` : "";
}

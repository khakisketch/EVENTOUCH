// 공지사항의 순수 모델: 줄마다 어디에 나오는지, 띄우고 내릴 때 서버에 보낼 것. 서버·화면을 부르지 않는다.
// 한 TV에 여러 공지를 띄우면 차례로 나온다(server/notice-display.js). 하나를 내려도 같이 나오던 공지는 계속 나온다.

import { normalizeHomeMenus } from "../../../../../lib/attendee-home-menus";
import { noticeHex } from "../../../../../lib/notice-color";
import { richPlainText } from "../../../../../lib/rich-text";
import type { Step, Target } from "../live-board/live-board-model";
import type { ConsoleScreen } from "../programs/screens-model";
import { MAIN_NAME, PHONES_NAME, backSentence, mainPlace, placeWords, shownOn, tvPlace, tvState, type LowerPlace, type Shown } from "../to-screen/to-screen-model";

type Loose = Record<string, unknown>;
const record = (value: unknown): Loose | null => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Loose) : null);
const text = (value: unknown): string => (typeof value === "string" ? value : "");

export type NoticeWords = { title: string; body: string; pinned: boolean; color: string; textColor: string };
export type Notice = NoticeWords & {
  id: string; at: string; published: boolean; version: number;
  /** 예전 화면에서 고쳐 두기만 하고 참가자에게 아직 보이지 않은 글이 있다. */ waiting: boolean;
};

/** 서버가 받는 공지 내용의 길이. 넘는 글은 뒷부분이 말없이 잘리므로(server/commands/preparation.js) 저장하기 전에 알린다. */
export const BODY_MAX = 3000;
export function bodyProblem(body: string): string {
  const over = body.trim().length - BODY_MAX;
  return over > 0 ? `내용이 너무 깁니다. ${over.toLocaleString("ko-KR")}자를 줄여 주세요. 굵은 글씨, 링크, 사진도 글자 수에 들어갑니다.` : "";
}

function words(source: Loose): NoticeWords {
  return { title: text(source.title), body: text(source.body), pinned: source.pinned === true, color: noticeHex(source.color), textColor: noticeHex(source.textColor) };
}

export function parseNotice(value: unknown): Notice | null {
  const item = record(value);
  if (!item || !text(item.id)) return null;
  const live = words(item);
  const draft = record(item.draft);
  const newest = draft ? words({ ...item, ...draft }) : live;
  const published = item.published === true;
  return {
    ...newest, id: text(item.id), at: text(item.at), published, version: Number.isSafeInteger(item.version) ? Number(item.version) : 0,
    waiting: published && JSON.stringify(newest) !== JSON.stringify(live),
  };
}

/** 저장된 차례(새 것이 위) 그대로, 고정한 것을 먼저. */
export function parseNotices(workspace: Loose): Notice[] {
  const list = (Array.isArray(workspace.notices) ? workspace.notices : []).flatMap((item) => parseNotice(item) ?? []);
  return [...list.filter((item) => item.pinned), ...list.filter((item) => !item.pinned)];
}

/** 이 화면에 띄운 공지들의 id. 공지 화면이 아니면 빈 배열. */
export function noticeIdsOf(display: Loose | null | undefined): string[] {
  if (!display || display.type !== "notice") return [];
  const ids = Array.isArray(display.noticeIds) && display.noticeIds.length ? display.noticeIds : [display.noticeId];
  return [...new Set(ids.filter((id): id is string => typeof id === "string" && id !== ""))];
}

const idsOnTv = (tv: Pick<ConsoleScreen, "content">): string[] => (tv.content.kind === "program" ? noticeIdsOf(tv.content.display) : []);

export const noticeShown = (id: string, display: Loose, tvs: ConsoleScreen[]): Shown => shownOn((item) => noticeIdsOf(item).includes(id), display, tvs);
export function shownTargetsOf(notice: Notice, shown: Shown): Target[] {
  return [...(notice.published ? [{ kind: "phones" as const }] : []), ...(shown.main ? [{ kind: "main" as const }] : []), ...shown.tvs.map((tv) => ({ kind: "screen" as const, id: tv.id }))];
}

/** 참가자 휴대폰에서 공지사항이 보이는지: open 보임 · early 아직 행사를 공개하지 않음 · off 화면 꾸미기에서 숨겨 둠 · closed 보관해서 참가자 화면을 닫음 */
export type PhoneState = "open" | "early" | "off" | "closed";
export function phoneStateOf(event: Loose, workspace: Loose): PhoneState {
  const stage = text(event.stage).toUpperCase();
  if (stage === "ARCHIVED") return "closed";
  const page = record(record(workspace.pageExperience)?.published);
  if (page?.showAnnouncements === false || normalizeHomeMenus(page?.homeMenus).hidden.includes("notice")) return "off";
  return ["READY", "LIVE", "ENDED"].includes(stage) ? "open" : "early";
}

/** 줄의 상태 말(「휴게실 TV와 참가자 휴대폰에 나오는 중」). hot = TV에 나오는 중. */
export function noticeWhere(notice: Notice, shown: Shown, phones: PhoneState): { note: string; hot: boolean } {
  const lit = shown.tvs.filter((tv) => tvState(tv) === "on").map((tv) => tv.name);
  const places = [...(shown.main ? [MAIN_NAME] : []), ...lit, ...(notice.published && phones === "open" ? [PHONES_NAME] : [])];
  const extra = [...(notice.pinned ? ["맨 위에 고정"] : []), ...(notice.waiting ? ["고친 글은 아직 안 나옴"] : [])];
  const hot = shown.main || lit.length > 0;
  const base = places.length ? `${placeWords(places)}에 나오는 중`
    : !notice.published ? "아직 띄우지 않음"
      : phones === "early" ? "행사를 공개하면 참가자 휴대폰에 나옵니다" : phones === "closed" ? "지금은 참가자 휴대폰에 나오지 않습니다" : "참가자 휴대폰에서 공지사항을 숨겨 두었습니다";
  return { note: [base, ...extra].join(" · "), hot };
}

export const cutTvs = (shown: Shown): ConsoleScreen[] => shown.tvs.filter((tv) => tvState(tv) !== "on");

function noticeDisplay(ids: string[]): Loose { return { type: "notice", noticeId: ids[0], ...(ids.length > 1 ? { noticeIds: ids } : {}) }; }
function tvStep(content: Loose, targets: string[]): Step { return { command: "screen.content.set", payload: { targets, expected: {}, content } }; }
/** 같은 내용으로 바뀌는 TV끼리 한 번에 보낸다. */
function grouped(tvs: ConsoleScreen[], idsFor: (tv: ConsoleScreen) => string[]): Step[] {
  const groups = new Map<string, string[]>();
  for (const tv of tvs) { const key = JSON.stringify(idsFor(tv)); groups.set(key, [...(groups.get(key) ?? []), tv.id]); }
  return [...groups].map(([key, targets]) => { const ids = JSON.parse(key) as string[]; return tvStep(ids.length ? { kind: "program", display: noticeDisplay(ids) } : { kind: "base" }, targets); });
}

/** 고른 화면에 띄운다. 그 화면에 다른 공지가 나오고 있으면 거기에 더한다. */
export function showSteps(notice: Notice, targets: Target[], display: Loose, tvs: ConsoleScreen[]): Step[] {
  const add = (ids: string[]) => (ids.includes(notice.id) ? ids : [...ids, notice.id]);
  const chosen = tvs.filter((tv) => targets.some((item) => item.kind === "screen" && item.id === tv.id));
  return [
    ...(notice.published ? [] : [publishStep(notice, true)]),
    ...(targets.some((item) => item.kind === "main") ? [{ command: "display.set", payload: noticeDisplay(add(noticeIdsOf(display))) }] : []),
    ...grouped(chosen, (tv) => add(idsOnTv(tv))),
  ];
}

/** 대형 화면과 TV에서 내린다. 참가자 휴대폰의 공지사항에는 남는다. only = 고른 곳에서만. */
export function lowerSteps(notice: Notice, display: Loose, tvs: ConsoleScreen[], only: Target[] | null = null): Step[] {
  const rest = (ids: string[]) => ids.filter((id) => id !== notice.id);
  const from = (kind: "main" | "screen", id = "") => !only || only.some((item) => item.kind === kind && (item.kind !== "screen" || item.id === id));
  const main = noticeIdsOf(display);
  const left = rest(main);
  return [
    ...(main.includes(notice.id) && from("main") ? [{ command: "display.set", payload: left.length ? noticeDisplay(left) : { type: "idle" } }] : []),
    ...grouped(tvs.filter((tv) => idsOnTv(tv).includes(notice.id) && from("screen", tv.id)), (tv) => rest(idsOnTv(tv))),
  ];
}
/** 「어디에서 내릴까요?」의 줄들. 대형 화면을 따라 보이는 TV는 대형 화면과 함께 내려가므로 따로 세지 않는다. */
export function lowerPlaces(notice: Notice, shown: Shown, display: Loose): LowerPlace[] {
  const stays = (ids: string[]) => (ids.some((id) => id !== notice.id) ? "다른 공지는 계속 나옵니다" : undefined);
  return [
    ...(shown.main ? [mainPlace(stays(noticeIdsOf(display)))] : []),
    ...shown.tvs.filter((tv) => idsOnTv(tv).includes(notice.id)).map((tv) => tvPlace(tv, stays(idsOnTv(tv)))),
  ];
}
/** 내린 뒤에 무엇이 나오는지. */
export function lowerSentence(notice: Notice, shown: Shown, display: Loose): string {
  const others = (ids: string[]) => ids.some((id) => id !== notice.id);
  const mainStays = shown.main && others(noticeIdsOf(display));
  const own = shown.tvs.filter((tv) => idsOnTv(tv).includes(notice.id));
  const stays = [...(mainStays ? [MAIN_NAME] : []), ...own.filter((tv) => others(idsOnTv(tv))).map((tv) => tv.name)];
  return [
    stays.length ? `${placeWords(stays)}에는 다른 공지가 계속 나옵니다.` : "",
    backSentence(own.filter((tv) => !others(idsOnTv(tv))), shown.main && !mainStays, false),
    notice.published ? "참가자 휴대폰의 공지사항에는 그대로 남습니다." : "",
  ].filter(Boolean).join(" ");
}

export function publishStep(notice: Pick<Notice, "id" | "version">, published: boolean): { command: string; payload: Loose } {
  return { command: "notice.publish", payload: { id: notice.id, expectedVersion: notice.version, published } };
}
/** 고친 값을 바로 참가자에게 보이게 저장한다(아직 띄우지 않은 공지는 그대로 안 보인다). 서버가 칸을 통째로 바꾸므로 늘 모두 보낸다. */
export function saveStep(notice: Notice, next: NoticeWords): { command: string; payload: Loose } {
  return { command: "notice.save", payload: { id: notice.id, title: next.title.trim(), body: next.body, pinned: next.pinned, color: next.color, textColor: next.textColor, published: notice.published, expectedVersion: notice.version } };
}

/** 줄에 다 보이지 않는 긴 글의 앞부분(서식 기호를 뺀 글자). */
export function firstWords(body: string, max = 60): string {
  const plain = richPlainText(body.replace(/!\[[^\]]*\]\([^)]*\)/g, "사진")).replace(/\s+/g, " ").trim();
  return Array.from(plain).length > max ? `${Array.from(plain).slice(0, max).join("")}…` : plain;
}

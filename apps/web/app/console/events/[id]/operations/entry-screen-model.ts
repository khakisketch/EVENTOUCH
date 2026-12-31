// 「입장·퇴장 고객」을 TV에 띄우는 순수 규칙: 이름을 보이는 네 가지, 지금 나오는 TV, 내린 뒤에 나올 화면. 서버·화면을 부르지 않는다.

import type { Step, Target } from "../live-board/live-board-model";
import type { ConsoleScreen, ScreensView } from "../programs/screens-model";
import { airLine, backSentence, placeWords, tvPlace, tvState, type AirLine, type LowerPlace } from "../to-screen/to-screen-model";

export const ENTRY_TITLE = "입장·퇴장 고객";
/** 모든 출입구를 한 TV에 보인다(서버의 screens.js ALL_DESKS). */
export const ALL_DESKS = "all";
const SHOW_SECONDS = 10;

export type NameChoice = "both" | "name" | "masked" | "none";
type NamePolicy = ScreensView["screenPublic"];

/** TV에 이름을 어떻게 보일까요? note는 TV에 나오는 말 그대로다. */
export const NAME_CHOICES: ReadonlyArray<{ key: NameChoice; title: string; note: string; headline: string; company: string }> = [
  { key: "both", title: "이름과 소속", note: "강수아님, 환영합니다 · 다온시스템즈", headline: "강수아님, 환영합니다", company: "다온시스템즈" },
  { key: "name", title: "이름만", note: "강수아님, 환영합니다", headline: "강수아님, 환영합니다", company: "" },
  { key: "masked", title: "가린 이름", note: "강*아님, 환영합니다", headline: "강*아님, 환영합니다", company: "" },
  { key: "none", title: "이름 없이", note: "입장이 확인되었습니다", headline: "입장이 확인되었습니다", company: "" },
];

/** 저장된 설정이 넷 중 어느 것인지. 예전 화면에서 정한 「가린 이름과 소속」처럼 넷에 없는 것은 null이다. */
export function choiceOf(policy: Pick<NamePolicy, "name" | "company">): NameChoice | null {
  if (policy.name === "full") return policy.company ? "both" : "name";
  if (policy.company) return null;
  return policy.name === "masked" ? "masked" : "none";
}

export function nameWords(policy: Pick<NamePolicy, "name" | "company">): string {
  return NAME_CHOICES.find((item) => item.key === choiceOf(policy))?.title ?? (policy.name === "masked" ? "가린 이름과 소속" : "소속만");
}

/** 이름을 보이려면 참가자에게 알렸다는 확인이 있어야 한다. 같은 방식으로 이미 확인했으면 다시 묻지 않는다. */
export function mustTell(choice: NameChoice, policy: NamePolicy): boolean {
  return choice !== "none" && !(choiceOf(policy) === choice && policy.confirmedAt !== null);
}

/** 이름 보이는 방식을 바꾸는 명령. 이미 그 방식이면 보낼 것이 없다. */
export function nameSteps(choice: NameChoice | null, policy: NamePolicy): Step[] {
  if (choice === null || (choiceOf(policy) === choice && !mustTell(choice, policy))) return [];
  return [{ command: "screen.publicFields", payload: {
    name: choice === "both" || choice === "name" ? "full" : choice, company: choice === "both", noticeConfirmed: choice !== "none", expectedRevision: policy.revision,
  } }];
}

/** 지금 입장을 받는 곳. 둘 이상이면 어느 곳의 손님을 보일지 묻는다. */
export function entryPlaces(desks: unknown): Array<{ id: string; name: string }> {
  return (Array.isArray(desks) ? (desks as Array<Record<string, unknown> | null>) : [])
    .flatMap((desk) => (desk && typeof desk.id === "string" && desk.action === "IN" && desk.open !== false && !desk.deletedAt ? [{ id: desk.id, name: (typeof desk.name === "string" && desk.name) || "입장" }] : []));
}

/** on 지금 나오는 TV · covered 이벤트가 위에 떠 있어 그 뒤에 다시 나올 TV */
export type EntryAir = { on: ConsoleScreen[]; covered: ConsoleScreen[] };
export function entryAir(tvs: ConsoleScreen[]): EntryAir {
  const live = tvs.filter((tv) => tvState(tv) !== "cut");
  return {
    on: live.filter((tv) => tv.content.kind === "checkins"),
    covered: live.filter((tv) => tv.content.kind !== "checkins" && tv.baseContent.kind === "checkins"),
  };
}

const names = (tvs: ConsoleScreen[]) => placeWords(tvs.map((tv) => tv.name));

/** 제목 옆 한 줄: 「로비 TV에 나오는 중」. 아무 데도 없으면 null. */
export function airWords({ on, covered }: EntryAir): AirLine | null {
  return airLine({ main: false, tvs: on }) ?? (covered.length ? { text: `이벤트가 끝나면 ${names(covered)}에 나옵니다`, tone: "idle" } : null);
}

/** 내리면 무엇이 나오는지. */
export function lowerSentence({ on, covered }: EntryAir): string {
  return [
    backSentence(on.map((tv) => ({ name: tv.name, baseContent: tv.usualContent })), false, false),
    covered.length ? `${names(covered)}에 나오는 이벤트는 그대로 두고, 그 이벤트가 끝난 뒤에 나오지 않게 합니다.` : "",
  ].filter(Boolean).join(" ");
}

export function launchSteps(ids: string[], deskId: string): Step[] {
  return [{ command: "screen.content.set", payload: { targets: ids, expected: {}, content: { kind: "checkins", deskId, showSeconds: SHOW_SECONDS } } }];
}

/** 「어디에서 내릴까요?」의 줄들. */
export function lowerPlaces({ on, covered }: EntryAir): LowerPlace[] {
  return [...on.map((tv) => tvPlace({ ...tv, baseContent: tv.usualContent })), ...covered.map((tv) => tvPlace(tv, "지금 나오는 이벤트는 그대로 둡니다"))];
}

/** only = 고른 TV에서만. */
export function lowerSteps({ on, covered }: EntryAir, only: Target[] | null = null): Step[] {
  const ids = [...on, ...covered].map((tv) => tv.id).filter((id) => !only || only.some((item) => item.kind === "screen" && item.id === id));
  return ids.length ? [{ command: "screen.content.set", payload: { targets: ids, expected: {}, content: { kind: "base", of: "checkins" } } }] : [];
}

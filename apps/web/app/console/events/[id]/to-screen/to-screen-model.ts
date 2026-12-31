// 「어느 화면에 띄울까요?」의 순수 모델: TV와 참가자 휴대폰의 이름, 지금 나오는 것, 연결 상태, 내린 뒤에 다시 나올 화면.
// 이벤트·공지사항·입장·퇴장이 같은 말을 쓴다. 서버·화면을 부르지 않는다.

import { eulParticle, iGaParticle, waParticle } from "../../../../../lib/korean-particle.cjs";
import type { BoardScreen, Target } from "../live-board/live-board-model";
import type { ConsoleScreen, ScreenContent, ScreensView } from "../programs/screens-model";

export const MAIN_NAME = "행사 대형 화면";
export const PHONES_NAME = "참가자 휴대폰";
export const TV_NAMES = ["강의실 TV", "식당 TV", "입구 TV"] as const;
/** 행사 대형 화면을 따라 나오는 TV에서 내릴 때의 한마디. */
export const FOLLOWS_MAIN = `${MAIN_NAME}과 같은 것이 나오는 TV입니다. ${MAIN_NAME}에서도 내려갑니다.`;

type Loose = Record<string, unknown>;
const text = (value: unknown): string => (typeof value === "string" ? value : "");
function rows(value: unknown): Loose[] {
  return Array.isArray(value) ? value.filter((item): item is Loose => typeof item === "object" && item !== null && !Array.isArray(item)) : [];
}

/** 「커피 추첨」을 · 「행사 만족도 조사」를 */
export function quotedObject(title: string): string { return `「${title}」${eulParticle(title)}`; }

/** 무대 TV · 무대 TV와 참가자 휴대폰 · 3곳 */
export function placeWords(names: string[]): string {
  if (names.length > 2) return `${names.length}곳`;
  return names.length === 2 ? `${names[0]}${waParticle(names[0])} ${names[1]}` : names[0] ?? "";
}

/** 콘솔이 읽은 TV를 이벤트 모델이 보는 모양으로. 주소를 끊은 TV에는 아무것도 띄울 수 없다. */
export function toBoardScreens(view: ScreensView | null): BoardScreen[] {
  return (view?.screens ?? []).filter((screen) => tvState(screen) !== "cut").map((screen) => ({
    id: screen.id, name: screen.name, revision: screen.revision, display: screen.content.kind === "program" ? screen.content.display : null,
    quiz: screen.content.kind === "quiz", follow: screen.content.kind === "follow",
  }));
}

/** on 연결됨 · lost 연결됐다가 끊김 · never 아직 한 번도 안 켜짐 · cut 예전에 주소를 끊어 둠 */
export type TvState = "on" | "lost" | "never" | "cut";
export function tvState(screen: Pick<ConsoleScreen, "presence" | "revokedAt">): TvState {
  if (screen.revokedAt || screen.presence.state === "revoked") return "cut";
  return screen.presence.state === "connected" ? "on" : screen.presence.state === "lost" ? "lost" : "never";
}

/** 행사 대형 화면을 쓰고 있는지: 지금 열려 있거나, 띄워 둔 것이 있거나, 그 화면을 따라 나오는 TV가 있다. */
export function mainInUse(view: ScreensView | null): boolean {
  if (!view) return false;
  const type = text(view.main.display.type);
  return view.main.connected || (type !== "" && type !== "idle") || view.screens.some((screen) => screen.content.kind === "follow" && tvState(screen) !== "cut");
}

/** 지금 그것이 나오는 화면: 행사 대형 화면, 그것을 띄운 TV와 대형 화면을 따라 보이는 TV. */
export type Shown = { main: boolean; tvs: ConsoleScreen[] };
export function shownOn(is: (display: Loose) => boolean, display: Loose, tvs: ConsoleScreen[]): Shown {
  const main = is(display);
  return { main, tvs: tvs.filter((tv) => tvState(tv) !== "cut" && ((tv.content.kind === "program" && is(tv.content.display)) || (main && tv.content.kind === "follow"))) };
}
export const onScreen = (shown: Shown): boolean => shown.main || shown.tvs.length > 0;

/** 제목 옆 한 줄: 「로비 TV에 나오는 중」 · 「로비 TV 연결 끊김」. 아무 데도 없으면 null. */
export type AirLine = { text: string; tone: "on" | "off" | "idle" };
export function airLine({ main, tvs }: Shown): AirLine | null {
  const lit = [...(main ? [MAIN_NAME] : []), ...tvs.filter((tv) => tvState(tv) === "on").map((tv) => tv.name)];
  if (lit.length) return { text: `${placeWords(lit)}에 나오는 중`, tone: "on" };
  return tvs.length ? { text: `${placeWords(tvs.map((tv) => tv.name))} 연결 끊김`, tone: "off" } : null;
}

/** 화면에 띄운 것의 이름. 이벤트·공지는 만든 사람이 적은 제목이다. */
export function displayTitle(display: Loose, workspace: Loose | null): string {
  const type = text(display.type);
  const by = (list: string, id: unknown) => rows(workspace?.[list]).find((item) => item.id === id);
  const moduleTitle = () => text(by("modules", display.moduleId)?.title);
  if (type === "draw") {
    const program = rows(workspace?.drawPrograms).find((item) => (text(display.programId) ? item.id === display.programId : text(item.moduleId) !== "" && item.moduleId === display.moduleId));
    return text(program?.name) || moduleTitle() || "추첨";
  }
  if (type === "poll" || type === "qa" || type === "survey") return moduleTitle() || "이벤트";
  const quizTitle = (id: unknown) => text(by("quizSets", id)?.title);
  if (type === "quiz") { const live = workspace?.quizLive as Loose | null | undefined; return (live?.active === true ? quizTitle(live.setId) : "") || "퀴즈"; }
  if (type === "quizrank") return `${quizTitle(display.setId) || "퀴즈"} 순위`;
  if (type === "roulette") {
    const wheel = text(display.rouletteId) ? by("roulettes", display.rouletteId) : workspace?.rouletteConfig;
    return text(typeof wheel === "object" && wheel !== null ? (wheel as Loose).name : "") || "룰렛";
  }
  if (type === "vote") { const vote = workspace?.voteConfig; return text(typeof vote === "object" && vote !== null ? (vote as Loose).title : "") || "팀 투표"; }
  if (type === "notice") {
    // 한 TV에 공지를 여러 개 띄우면 차례로 나온다: 「점심 식사 안내 외 1개」.
    const ids = Array.isArray(display.noticeIds) && display.noticeIds.length ? display.noticeIds : [display.noticeId];
    const title = text(by("notices", ids[0])?.title);
    return title ? (ids.length > 1 ? `${title} 외 ${ids.length - 1}개` : title) : "공지사항";
  }
  if (type === "scene") return text(by("screenScenes", display.sceneId)?.title) || "직접 꾸민 화면";
  if (type === "photo") return "참가자 사진";
  return "기본 화면";
}

const STANDING: Record<Exclude<ScreenContent["kind"], "program" | "base" | "quiz">, string> = {
  welcome: "환영 화면", rotation: "번갈아 나오는 화면", timetable: "일정표", attendance: "입장 현황", checkins: "입장·퇴장 고객", follow: "행사 대형 화면과 같은 화면",
};
/** 아무것도 띄우지 않을 때 나올 화면으로 고를 수 있는 것. */
export const STANDING_CHOICES = [
  { kind: "welcome", title: "환영 화면", note: "행사 이름과 날짜가 나옵니다" },
  { kind: "rotation", title: "번갈아 나오는 화면", note: "시간표와 행사장 이름이 차례로 나옵니다" },
  { kind: "timetable", title: "일정표", note: "오늘 일정이 나옵니다" },
  { kind: "attendance", title: "입장 현황", note: "입장한 사람 수가 나옵니다" },
] as const;

/** TV에 지금 나오는 것(「지금 …」). */
export function contentWords(content: ScreenContent, workspace: Loose | null): string {
  if (content.kind === "program") return displayTitle(content.display, workspace);
  if (content.kind === "quiz") return displayTitle({ type: "quiz" }, workspace);
  return content.kind === "base" ? "환영 화면" : STANDING[content.kind];
}

/** 내린 뒤에 무엇이 나오는지(「무대 TV에는 환영 화면이 다시 나옵니다.」). */
export function backSentence(tvs: Array<Pick<ConsoleScreen, "name" | "baseContent">>, main: boolean, phones: boolean): string {
  const names = [...(main ? [MAIN_NAME] : []), ...tvs.map((tv) => tv.name)];
  const backs = [...new Set([...(main ? ["기본 화면"] : []), ...tvs.map((tv) => contentWords(tv.baseContent, null))])];
  const big = !names.length ? "" : backs.length === 1 ? `${placeWords(names)}에는 ${backs[0]}${iGaParticle(backs[0])} 다시 나옵니다.` : "화면마다 띄우기 전에 나오던 것이 다시 나옵니다.";
  return [big, phones ? "참가자 휴대폰에서는 사라집니다." : ""].filter(Boolean).join(" ");
}

/** 「어디에서 내릴까요?」의 한 줄. note는 그곳만 내렸을 때 나올 것이다. */
export type LowerPlace = { target: Target; name: string; note: string; lost?: boolean };
const next = (name: string) => `내리면 ${name}${iGaParticle(name)} 나옵니다`;
export function tvPlace(tv: ConsoleScreen, note = next(contentWords(tv.baseContent, null))): LowerPlace {
  return { target: { kind: "screen", id: tv.id }, name: tv.name, note, lost: tvState(tv) !== "on" };
}
export function mainPlace(note = next("기본 화면")): LowerPlace { return { target: { kind: "main" }, name: MAIN_NAME, note }; }
export const PHONES_PLACE: LowerPlace = { target: { kind: "phones" }, name: PHONES_NAME, note: "내리면 휴대폰에서 사라집니다" };

/** 띄운 화면들의 이름. 휴대폰은 맨 뒤에 붙인다. */
export function targetNames(targets: Target[], screens: Array<Pick<BoardScreen, "id" | "name">>): string[] {
  return [
    ...(targets.some((item) => item.kind === "main") ? [MAIN_NAME] : []),
    ...targets.flatMap((item) => (item.kind === "screen" ? [screens.find((screen) => screen.id === item.id)?.name ?? "TV"] : [])),
    ...(targets.some((item) => item.kind === "phones") ? [PHONES_NAME] : []),
  ];
}

/** 이미 있는 이름이면 뒤에 번호를 붙인다(강의실 TV → 강의실 TV 2). */
export function freeName(name: string, used: string[]): string {
  if (!used.includes(name)) return name;
  let count = 2;
  while (used.includes(`${name} ${count}`)) count += 1;
  return `${name} ${count}`;
}

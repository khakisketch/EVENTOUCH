// 「라이브 화면」의 순수 모델: 어떤 화면을 보일지, 저마다 무엇이라고 적고 무엇을 할 수 있는지, 창 크기에 맞춰 몇 칸으로 놓을지.

import type { BoardCard, Step } from "../live-board/live-board-model";
import type { ConsoleScreen, ScreenContent, ScreensView } from "../programs/screens-model";
import { FOLLOWS_MAIN, MAIN_NAME, backSentence, contentWords, displayTitle, quotedObject, tvState } from "../to-screen/to-screen-model";

/** 이벤트 · 그 밖에 띄운 것(공지사항, 참가자 사진, 입장·퇴장 고객). 늘 나오는 화면이면 null. */
type Has = "event" | "other" | null;
export type WallTv = {
  key: string; /** 행사 대형 화면은 null. */ id: string | null; name: string; on: boolean;
  /** soon = 이 창에서 방금 연결해 켜지는 중. never = 아직 한 번도 안 켜짐. */ state: "on" | "soon" | "lost" | "never";
  /** 이름 아래 한마디: 지금 나오는 것, 끊겼으면 「연결 끊김」. */ now: string;
  /** 꺼진 화면 안에 적는 이유. */ why: string;
  /** 띄워 둔 것의 이름. 꺼진 TV에도 있다. */ showing: string; /** 띄워 둔 것의 종류. 늘 나오는 화면이면 빈 글자. */ air: string; has: Has;
  /** 진행 중인 퀴즈가 나오는 행사 대형 화면: 위에 다른 것을 띄워도 퀴즈를 넘기면 퀴즈가 다시 나온다(server/commands/engagement.js). */ returns: boolean;
  /** 행사 대형 화면과 같은 것이 나오는 TV. */ follow: boolean;
};

const EVENTS = ["draw", "poll", "quiz", "quizrank", "vote", "roulette", "qa", "survey", "scene"];
const OTHERS = ["notice", "photo", "checkins"];
export const hasOf = (air: string): Has => (EVENTS.includes(air) ? "event" : OTHERS.includes(air) ? "other" : null);
const airOf = (type: unknown): string => (hasOf(String(type)) ? String(type) : "");
const contentAir = (content: ScreenContent): string => airOf(content.kind === "program" ? content.display.type : content.kind);

/** 주소를 끊어 둔 TV는 쓰지 않는 것이라 뺀다. fresh = 이 창에서 방금 연결한 TV. */
export function wallTvs({ event, main, names, screens }: Pick<ScreensView, "event" | "main" | "names" | "screens">, fresh: string[] = []): WallTv[] {
  // 행사가 끝나면 TV에는 띄워 둔 것 대신 이 안내가 나온다(server/screen-projection.js).
  const over = event.stage === "ENDED" || event.stage === "ARCHIVED" ? "행사가 종료되었습니다" : "";
  const mainNow = main.display.hidden === true ? "가려 둔 화면" : displayTitle(main.display, names);
  const mainAir = airOf(main.display.type);
  const quizLive = names.quizLive as { active?: unknown } | undefined;
  // 행사 대형 화면은 열려 있을 때 보인다. 닫혔어도 띄워 둔 것이 있으면 끊긴 것으로 알린다. 그 밖에는 쓰지 않는 화면이다.
  const waiting = main.lastSeenAt !== null && typeof main.display.type === "string" && main.display.type !== "idle";
  return [
    ...(main.connected || waiting ? [{
      key: "main", id: null, name: MAIN_NAME, on: main.connected, state: main.connected ? "on" as const : "lost" as const, now: main.connected ? mainNow : "연결 끊김",
      why: "화면이 닫혔거나 인터넷이 끊겼습니다", showing: mainNow, air: mainAir, has: hasOf(mainAir), returns: mainAir === "quiz" && quizLive?.active === true, follow: false,
    }] : []),
    ...screens.flatMap((screen): WallTv[] => {
      const seen = tvState(screen);
      if (seen === "cut") return [];
      const state = seen !== "on" && fresh.includes(screen.id) ? "soon" : seen;
      const follow = screen.content.kind === "follow";
      const showing = over || (follow ? mainNow : contentWords(screen.content, names));
      const air = follow ? mainAir : contentAir(screen.content);
      return [{
        key: screen.id, id: screen.id, name: screen.name, on: state === "on", state, now: state === "on" ? showing : state === "soon" ? "연결하는 중" : "연결 끊김",
        why: state === "soon" ? "TV에서 여는 중입니다" : state === "never" ? "아직 TV를 연결하지 않았습니다" : "TV가 꺼졌거나 인터넷이 끊겼습니다", showing, air, has: hasOf(air), returns: false, follow,
      }];
    }),
  ];
}

export type WallPress = "put" | "run" | "lower" | "swap" | "edit" | "remove";
/**
 * 화면마다 지금 할 일 하나는 버튼으로, 나머지는 ⋯ 안에(owner 2026-12-28). 나머지가 하나뿐이면 ⋯ 대신 그 버튼을 그대로 보인다.
 * 끝난 행사의 TV에는 새로 띄울 수 없어 지우기만 남는다.
 */
export function wallPresses(tv: WallTv, ended: boolean): { shown: WallPress[]; more: WallPress[] } {
  if (ended) return { shown: tv.id ? ["remove"] : [], more: [] };
  const off = tv.id !== null && (tv.state === "lost" || tv.state === "never");
  const press: WallPress = off ? "swap" : tv.has === "event" && tv.on ? "run" : tv.has ? "lower" : "put";
  const all: WallPress[] = ["put", ...(tv.has ? ["lower" as const] : []), ...(tv.id ? ["edit" as const, "remove" as const] : [])];
  const rest = all.filter((item) => item !== press);
  return rest.length > 1 ? { shown: [press], more: rest } : { shown: [press, ...rest], more: [] };
}
export function pressWords(press: WallPress, tv: Pick<WallTv, "has" | "state">): string {
  if (press === "put") return tv.has ? "다른 것 띄우기" : "화면에 띄우기";
  if (press === "swap") return tv.state === "never" ? "TV 연결하기" : "다른 TV로 바꾸기";
  return { run: "계속 진행", lower: "내리기", edit: "TV 고치기", remove: "TV 지우기" }[press];
}

/** 「무엇을 띄울까요?」에 놓을 이벤트. 끝난 룰렛은 띄우면 다시 열리므로 뺀다. */
export const wallCards = (cards: BoardCard[]): BoardCard[] => cards.filter((card) => card.tv && !(card.kind === "roulette" && card.state === "done"));

/** 「…에 띄울까요?」 아래 한두 줄: 지금 나오는 것이 어떻게 되는지. adds = 나오던 공지를 내리지 않고 거기에 더한다. */
export function putWords(tv: WallTv, adds = false): string {
  return [
    tv.follow ? `이 TV에만 띄웁니다. ${MAIN_NAME}은 그대로입니다.` : adds ? "지금 나오는 공지와 차례로 나옵니다." : !tv.has ? ""
      : tv.returns ? `지금 나오는 「${tv.showing}」 대신 나옵니다. 퀴즈를 다음으로 넘기면 퀴즈가 다시 나옵니다.` : `지금 나오는 ${quotedObject(tv.showing)} 내리고 띄웁니다.`,
    tv.state === "lost" ? "TV가 꺼져 있습니다. 다시 켜지면 바로 나옵니다." : tv.state === "never" ? "아직 TV를 연결하지 않았습니다. 연결하면 바로 나옵니다." : "",
  ].filter(Boolean).join(" ");
}

/** 이 화면에 띄워 둔 것 하나를 통째로 내린다. 공지 여러 개가 차례로 나오고 있으면 모두 내린다. */
export function lowerHere(tv: WallTv, screen: ConsoleScreen | undefined): { steps: Step[]; sub: string } {
  const program = screen?.content.kind === "program" ? screen.content.display.type : "";
  if (!screen || tv.follow) {
    return { steps: [{ command: "display.set", payload: { type: "idle" } }], sub: tv.follow ? FOLLOWS_MAIN : backSentence([], true, false) };
  }
  const entry = screen.content.kind === "checkins";
  return {
    steps: [{ command: "screen.content.set", payload: { targets: [screen.id], expected: {}, content: entry ? { kind: "base", of: "checkins" } : { kind: "base" } } }],
    sub: [backSentence([entry ? { ...screen, baseContent: screen.usualContent } : screen], false, false), program === "notice" ? "참가자 휴대폰의 공지사항에는 그대로 남습니다." : ""].filter(Boolean).join(" "),
  };
}

export const WALL_GAP = 24;
/** 화면 아래 줄의 높이: 이름과 지금 나오는 것 두 줄, 옆에 44px 버튼. */
export const WALL_WORDS = 64;
/** 이보다 작으면 무엇이 나오는지 알아보기 어렵다: 한 창에 다 담는 대신 아래로 넘겨 본다. */
const READABLE = 300;

/** 모든 화면이 한 창에 들어가면서 가장 크게 보이는 칸 수와 화면 하나의 폭. */
export function wallLayout(count: number, width: number, height: number): { columns: number; tile: number; scrolls: boolean } {
  let best = { columns: 1, tile: 0 };
  for (let columns = 1; columns <= count; columns += 1) {
    const rows = Math.ceil(count / columns);
    const tile = Math.min((width - WALL_GAP * (columns - 1)) / columns, (((height - WALL_GAP * (rows - 1)) / rows - WALL_WORDS) * 16) / 9);
    if (tile > best.tile) best = { columns, tile };
  }
  if (best.tile >= Math.min(READABLE, width)) return { columns: best.columns, tile: Math.floor(best.tile), scrolls: false };
  const columns = Math.max(1, Math.min(count, Math.floor((width + WALL_GAP) / (READABLE + WALL_GAP))));
  return { columns, tile: Math.floor((width - WALL_GAP * (columns - 1)) / columns), scrolls: true };
}

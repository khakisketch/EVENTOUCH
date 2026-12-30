// 「라이브 화면」의 순수 모델: 어떤 화면을 보일지, 저마다 무엇이라고 적을지, 창 크기에 맞춰 몇 칸으로 놓을지.

import type { ScreensView } from "../programs/screens-model";
import { MAIN_NAME, contentWords, displayTitle, tvState } from "../to-screen/to-screen-model";

export type WallTv = {
  key: string; /** 행사 대형 화면은 null. */ id: string | null; name: string; on: boolean;
  /** 아래 오른쪽 한마디: 지금 나오는 것, 끊겼으면 「연결 끊김」. */ now: string;
  /** 끊긴 화면 안에 적는 까닭. */ why: string;
};

/** 주소를 끊어 둔 TV는 쓰지 않는 것이라 뺀다. */
export function wallTvs({ main, names, screens }: Pick<ScreensView, "main" | "names" | "screens">): WallTv[] {
  const mainNow = main.display.hidden === true ? "가려 둔 화면" : displayTitle(main.display, names);
  // 행사 대형 화면은 열려 있을 때 보인다. 닫혔어도 띄워 둔 것이 있으면 끊긴 것으로 알린다. 그 밖에는 쓰지 않는 화면이다.
  const waiting = main.lastSeenAt !== null && typeof main.display.type === "string" && main.display.type !== "idle";
  return [
    ...(main.connected || waiting ? [{ key: "main", id: null, name: MAIN_NAME, on: main.connected, now: main.connected ? mainNow : "연결 끊김", why: "화면이 닫혔거나 인터넷이 끊겼습니다" }] : []),
    ...screens.filter((screen) => tvState(screen) !== "cut").map((screen) => {
      const state = tvState(screen);
      const now = screen.content.kind === "follow" ? mainNow : contentWords(screen.content, names);
      return { key: screen.id, id: screen.id, name: screen.name, on: state === "on", now: state === "on" ? now : "연결 끊김", why: state === "never" ? "아직 TV를 연결하지 않았습니다" : "TV가 꺼졌거나 인터넷이 끊겼습니다" };
    }),
  ];
}

export const WALL_GAP = 24;
/** 화면 아래 이름 줄의 높이. */
export const WALL_WORDS = 40;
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

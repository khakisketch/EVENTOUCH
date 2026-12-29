import { contrastRatio, readableInk } from "./attendee-home";
import { APART, inkOver, liveStyleIsEmpty, type LiveStyleFields, type LiveStyleView } from "./live-style";

// 룰렛 하나의 꾸미기(이벤트 카드의 「화면 꾸미기」)를 참가자 휴대폰의 룰렛 화면에 입힌다. 바탕은 화면 전체다(소유자 2026-12-29 시안).
// 정하지 않은 것은 원래 모습 그대로다. 글자색은 고른 바탕에서 읽히도록 스스로 맞춘다.
// 같은 값을 TV도 쓴다(lib/live-style.ts). 이름표는 server/live-style.js와 같다.

export type WheelLook = {
  /** 원래 모습에서 바뀌는 것만 담는다(wheelScreen이 원래 모습 위에 덮는다). */
  css: Record<string, string>;
  /** 칸을 차례로 칠할 색. null이면 원래 두 색이다. */
  colors: string[] | null;
  title: string; guide: string; button: string;
};

const WHITE = "#ffffff";
/** 원래 바탕의 노랑(tokens.css --ref-yellow)과 원래 돌림판의 두 색(--ref-wheel-deep, --ref-wheel-blue). */
export const CARD = "#ffe600";
export const WHEEL = ["#16478f", "#1f66c1"];
/** 사진 위에 덮는 어두운 막. 글자가 있는 위아래는 아무리 밝은 사진에서도 흰 글자가 읽히는 진하기(4.5:1)이고, 돌림판 뒤는 옅어서 사진이 보인다.
    --wheel은 돌림판의 지름이다(home.module.css). */
const VEIL = "linear-gradient(rgb(0 0 0 / 54%) 72px, rgb(0 0 0 / 22%) 120px calc(60px + var(--wheel)), rgb(0 0 0 / 54%) calc(100px + var(--wheel)))";
/** 꾸미지 않은 룰렛 화면: 노란 바탕, 짙은 글자. 아래 버튼은 글자색 바탕에 --wheel-on-ink 글자라 어떤 바탕에서도 보인다. */
const PLAIN = { "--ev-ground": "var(--ref-yellow)", "--ev-ground-ink": "var(--ref-yellow-ink)", "--wheel-on-ink": WHITE, "--wheel-pin": WHEEL[0] };

export const wheelTarget = (id: string): string => (id ? `roulette:${id}` : "roulette");

/** 그 룰렛의 꾸미기. 정한 것이 없으면 null이다. 행사 전체의 TV 색은 휴대폰의 룰렛을 바꾸지 않는다. */
export function wheelLook(view: LiveStyleView | null, id: string): WheelLook | null {
  const own = view?.programs[wheelTarget(id)];
  return own && !liveStyleIsEmpty(own) ? wheelLookOf(own) : null;
}

export function wheelLookOf(own: LiveStyleFields): WheelLook {
  const css: Record<string, string> = {};
  const write = (ink: string) => Object.assign(css, { "--ev-ground-ink": ink, "--wheel-on-ink": readableInk(ink).toLowerCase() });
  if (own.bgImage) {
    // 어두운 막을 한 겹 덮으므로 흰 글자가 기본이다(럭키번호 티켓과 같은 규칙).
    Object.assign(css, { "--ev-ground": "transparent", backgroundImage: `${VEIL}, url("${own.bgImage}")`, backgroundSize: "cover", backgroundPosition: "center" });
    write(own.textColor || WHITE);
  } else {
    const ink = inkOver(own.textColor, own.bgColor || CARD);
    if (own.bgColor) css["--ev-ground"] = own.bgColor;
    if (own.bgColor || (own.textColor && ink === own.textColor)) write(ink);
  }
  // 흰 화살표의 테두리는 돌림판에서 가장 짙은 색이다. 돌림판이 모두 밝으면 짙은 글자색으로 그린다.
  if (own.wheelColors) {
    const dark = own.wheelColors.reduce((before, color) => (contrastRatio(color, WHITE) > contrastRatio(before, WHITE) ? color : before));
    css["--wheel-pin"] = contrastRatio(dark, WHITE) >= APART ? dark : "var(--ref-yellow-ink)";
  }
  return { css, colors: own.wheelColors, title: own.title, guide: own.guide, button: own.button };
}

/** 룰렛 화면(AttendeeSurface)에 입히는 바탕과 글자색. */
export function wheelScreen(look: WheelLook | null): Record<string, string> {
  return { ...PLAIN, ...look?.css };
}

/** 칸마다의 색. 색을 차례로 되풀이하되, 마지막 칸이 첫 칸과 같은 색으로 맞닿으면 다음 색을 쓴다. */
export function sliceColor(colors: readonly string[], index: number, count: number): string {
  const at = index % colors.length;
  return colors[at === 0 && index > 0 && index === count - 1 && colors.length > 2 ? 1 : at];
}

import { contrastRatio, readableInk } from "./attendee-home";
import { READS, inkOver, liveStyleIsEmpty, type LiveStyleFields, type LiveStyleView } from "./live-style";

// 룰렛 하나의 꾸미기(이벤트 카드의 「화면 꾸미기」)를 참가자 휴대폰의 룰렛 카드에 입힌다.
// 정하지 않은 것은 원래 모습 그대로다. 글자색은 고른 바탕에서 읽히도록 스스로 맞춘다.
// 같은 값을 TV도 쓴다(lib/live-style.ts). 이름표는 server/live-style.js와 같다.

export type WheelLook = { css: Record<string, string>; colors: string[] | null; title: string; guide: string; button: string };

const WHITE = "#ffffff";
/** 원래 카드의 노랑과 글자색(tokens.css --ref-yellow, --ref-yellow-ink), 원래 돌림판의 두 색(--ref-wheel-deep, --ref-wheel-blue). */
export const CARD = "#ffe600";
export const WHEEL = ["#16478f", "#1f66c1"];
const CARD_INK = "var(--ref-yellow-ink)";
/** 사진 위에 덮는 어두운 막. 글자가 있는 위아래는 아무리 밝은 사진에서도 흰 글자가 읽히는 진하기(4.5:1)이고, 돌림판 뒤는 옅어서 사진이 보인다. */
const VEIL = "linear-gradient(rgb(0 0 0 / 54%) 120px, rgb(0 0 0 / 22%) 170px 400px, rgb(0 0 0 / 54%) 440px)";

export const wheelTarget = (id: string): string => (id ? `roulette:${id}` : "roulette");

/** 그 룰렛의 꾸미기. 정한 것이 없으면 null이다. 행사 전체의 TV 색은 휴대폰의 룰렛을 바꾸지 않는다. */
export function wheelLook(view: LiveStyleView | null, id: string): WheelLook | null {
  const own = view?.programs[wheelTarget(id)];
  return own && !liveStyleIsEmpty(own) ? wheelLookOf(own) : null;
}

export function wheelLookOf(own: LiveStyleFields): WheelLook {
  const css: Record<string, string> = {};
  if (own.bgImage) {
    // 어두운 막을 한 겹 덮으므로 흰 글자가 기본이다(럭키번호 티켓과 같은 규칙).
    Object.assign(css, { backgroundImage: `${VEIL}, url("${own.bgImage}")`, backgroundSize: "cover", backgroundPosition: "center", color: own.textColor || WHITE });
  } else {
    const ink = inkOver(own.textColor, own.bgColor || CARD);
    if (own.bgColor) css["--ref-yellow"] = own.bgColor;
    if (own.bgColor || (own.textColor && ink === own.textColor)) css.color = ink;
  }
  if (own.wheelColors) {
    // 가운데 버튼과 화살표는 돌림판에서 가장 짙은 색을 쓴다.
    const hub = own.wheelColors.reduce((dark, color) => (contrastRatio(color, WHITE) > contrastRatio(dark, WHITE) ? color : dark));
    css["--ref-wheel-deep"] = hub;
    css["--wheel-hub-ink"] = readableInk(hub);
    // 흰 칸에 적는 경품 번호: 그 색이 너무 밝으면 글자색으로 적는다.
    if (contrastRatio(hub, WHITE) < READS) css["--wheel-legend"] = CARD_INK;
  }
  return { css, colors: own.wheelColors, title: own.title, guide: own.guide, button: own.button };
}

/** 칸마다의 색. 색을 차례로 되풀이하되, 마지막 칸이 첫 칸과 같은 색으로 맞닿으면 다음 색을 쓴다. */
export function sliceColor(colors: readonly string[], index: number, count: number): string {
  const at = index % colors.length;
  return colors[at === 0 && index > 0 && index === count - 1 && colors.length > 2 ? 1 : at];
}

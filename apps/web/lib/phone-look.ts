import { resolveLiveStyle, type LegacyLook, type LiveStyleView, type StyledScene } from "./live-style";
import { lowQuizContrast } from "./quiz-answer";

// 참가자 휴대폰의 퀴즈와 럭키번호는 「화면 꾸미기 → 행사장 TV」에서 고른 색을 함께 쓴다(기획서 QZ-01 · LD-03): 따로 정할 곳을 두지 않는다.
// 퀴즈 하나만 다르게 꾸몄으면 그 퀴즈의 색이 먼저다. 룰렛은 lib/wheel-look.ts가 맡는다.
// TV의 바탕을 고르지 않았으면 휴대폰은 원래 색이다. 글자색만 가져오면 휴대폰 바탕 위에서 읽히지 않을 수 있기 때문이다.

export type PhoneLook = { textColor: string; bgColor: string; bgImage: string };

const WHITE = "#ffffff";
const INK = "#17252b";

export function phoneLook(view: LiveStyleView | null, scene: StyledScene & { kind: "draw" | "quiz" }, legacy: LegacyLook = {}): PhoneLook | null {
  const { textColor, bgColor, bgImage } = resolveLiveStyle(view, scene, legacy);
  // 배경 사진은 럭키번호 티켓만 깐다(어두운 막을 한 겹 덮으므로 흰 글자가 기본이다). 퀴즈 카드에는 사진이 없으니 글자색도 바꾸지 않는다.
  if (bgImage && scene.kind === "draw") return { textColor: textColor || WHITE, bgColor, bgImage };
  if (!bgColor) return null;
  const readable = textColor && !lowQuizContrast(textColor, bgColor);
  return { textColor: readable ? textColor : lowQuizContrast(WHITE, bgColor) ? INK : WHITE, bgColor, bgImage: "" };
}

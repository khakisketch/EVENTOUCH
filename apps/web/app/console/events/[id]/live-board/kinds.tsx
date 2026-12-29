import type { ReactNode } from "react";
import { ChartIcon, GiftIcon, HelpCircleIcon, PinwheelIcon, QuestionIcon, SlideIcon, StarIcon, TicketIcon } from "../../../console-ui/ConsoleIcons";
import type { CardKind } from "./live-board-model";
import type { MakeKind } from "./make-model";

export type KindTone = "brand" | "info" | "plain";
/** 종류마다 하나인 아이콘과 바탕: 뽑는 것은 주황, 참가자가 답하는 것은 파랑, 직접 꾸민 화면은 회색. */
export const KIND_LOOK: Record<CardKind, { icon: ReactNode; tone: KindTone }> = {
  draw: { icon: <GiftIcon />, tone: "brand" }, pick: { icon: <GiftIcon />, tone: "brand" }, roulette: { icon: <PinwheelIcon />, tone: "brand" }, lucky: { icon: <TicketIcon />, tone: "brand" },
  quiz: { icon: <HelpCircleIcon />, tone: "info" }, rank: { icon: <HelpCircleIcon />, tone: "info" }, poll: { icon: <ChartIcon />, tone: "info" }, teamVote: { icon: <ChartIcon />, tone: "info" },
  qa: { icon: <QuestionIcon />, tone: "info" }, survey: { icon: <StarIcon />, tone: "info" }, scene: { icon: <SlideIcon />, tone: "plain" },
};

/** 「무엇을 만들까요?」 */
export const MAKE_CHOICES: Array<{ id: MakeKind | "scene"; look: CardKind; title: string; note: string }> = [
  { id: "draw", look: "draw", title: "추첨", note: "무대에서 당첨자를 뽑습니다" },
  { id: "wheel", look: "roulette", title: "룰렛", note: "참가자가 휴대폰에서 직접 돌립니다" },
  { id: "quiz", look: "quiz", title: "퀴즈", note: "맞힌 개수로 순위를 매깁니다" },
  { id: "vote", look: "poll", title: "투표", note: "보기 가운데 하나를 고르게 합니다" },
  { id: "qna", look: "qa", title: "Q&A", note: "질문을 받아 고른 것만 보여 줍니다" },
  { id: "rate", look: "survey", title: "만족도 평가", note: "별점과 의견을 받습니다" },
  { id: "scene", look: "scene", title: "직접 꾸민 화면", note: "글과 사진, 가지고 있는 PPT로 만듭니다" },
];

/** 「어느 화면에 띄울까요?」에서 참가자 휴대폰 줄의 설명. */
export const PHONE_NOTE: Partial<Record<CardKind, string>> = {
  quiz: "이 퀴즈가 바로 뜹니다", poll: "이 투표가 바로 뜹니다", teamVote: "이 투표가 바로 뜹니다", roulette: "룰렛이 바로 뜹니다", qa: "질문 쓰는 칸이 뜹니다", survey: "별점 칸이 뜹니다",
  draw: "응모하는 칸이 뜹니다", pick: "이 추첨이 바로 뜹니다", lucky: "내 번호가 바로 뜹니다",
};

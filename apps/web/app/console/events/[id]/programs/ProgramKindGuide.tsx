// A short "how to run it" strip under the header of each program kind screen (럭키드로우 · 투표/설문 · 퀴즈 · Q&A · 만족도 평가).
// The five screens share one work board; this strip and the kind's own icon and accent tell them apart. Read-only text: no command here.

import type { ProgramKind } from "../../../console-navigation";
import ProgramTypeIcon from "./ProgramIcons";
import styles from "./programs.module.css";

type Guide = { icon: string; title: string; steps: readonly [string, string, string] };

const GUIDES: Partial<Record<ProgramKind, Guide>> = {
  draw: { icon: "draw", title: "럭키드로우", steps: ["경품·등급 준비", "무대에서 번호 배정", "‘…’ 화면 띄우기 후 추첨 실행"] },
  poll: { icon: "poll", title: "투표/설문", steps: ["질문 만들기 (프로그램 추가)", "시작하기 · 참가자 투표", "‘…’ 화면 띄우기로 결과 공개"] },
  quiz: { icon: "quiz", title: "퀴즈(주관식)", steps: ["문제 만들기 (프로그램 추가)", "시작하기 · 참가자 답 제출", "채점 후 ‘…’ 화면 띄우기 · 퀴즈 정답 공개"] },
  qa: { icon: "qa", title: "Q&A", steps: ["질문 받기 (시작하기)", "승인 대기 질문 승인", "‘…’ 화면 띄우기 · 답변 저장"] },
  survey: { icon: "survey", title: "만족도 평가", steps: ["문항 만들기 (프로그램 추가)", "시작하기 · 응답 받기", "받은 응답에서 결과 확인"] },
};

export default function ProgramKindGuide({ kind }: { kind: ProgramKind }) {
  const guide = GUIDES[kind];
  if (!guide) return null;
  return (
    <section className={styles.kindGuide} data-kind={kind} aria-label={`${guide.title} 진행 순서`}>
      <span className={styles.kindGuideMark}><ProgramTypeIcon type={guide.icon} small /></span>
      <strong className={styles.kindGuideTitle}>{guide.title}</strong>
      <ol className={styles.kindGuideSteps}>
        {guide.steps.map((step) => <li key={step}>{step}</li>)}
      </ol>
    </section>
  );
}

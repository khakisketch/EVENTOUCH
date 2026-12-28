"use client";

// 「이렇게 끝났습니다」: 뽑힌 사람, 투표 결과, 별점, 받은 질문을 한 창에서 본다. 진행 중에 열면 지금까지의 결과다.
// 주관식 문제를 누르면 사람들이 적은 답이 나오고, 맞고 틀림을 바꿀 수 있다.

import { useState } from "react";
import { ChevronRightIcon } from "../../../console-ui/ConsoleIcons";
import StepDialog from "../../../console-ui/StepDialog";
import { StepNote } from "../../../console-ui/StepParts";
import { downloadTextFile, responsesCsv, responsesFilename } from "../programs/ProgramDetailParts";
import type { RunResult } from "../to-screen/use-tvs";
import AnswersStep from "./AnswersStep";
import type { BoardCard, BoardSource, Step } from "./live-board-model";
import { idOf, isOver, quizIdsOf } from "./live-board-model";
import { resultRows } from "./run-view";
import styles from "./live-board.module.css";

export default function ResultStep({ card, source, eventName, canRun, settling, act, onWhere, onLower, onRewards, onClose }: {
  card: BoardCard; source: BoardSource; eventName: string; canRun: boolean; settling: boolean; act: (steps: Step[]) => Promise<RunResult | null>; onWhere: () => void; onLower: () => void; onRewards: () => void; onClose: () => void;
}) {
  const [reading, setReading] = useState("");
  const quiz = reading ? source.quizzes.find((item) => item.id === reading) : undefined;
  if (quiz) return <AnswersStep quiz={quiz} canGrade={canRun} settling={settling} act={act} onBack={() => setReading("")} onClose={onClose} />;
  const over = isOver(card, source);
  const rows = resultRows(card, source, quizIdsOf(card, source));
  const drawn = card.kind === "draw" || card.kind === "pick";
  const sheet = (card.kind === "poll" || card.kind === "survey" || card.kind === "qa") && rows.length > 0;
  function download() {
    const module = source.modules.find((item) => item.id === idOf(card.key));
    if (!module) return;
    const wanted = { id: module.id, type: card.kind, questions: module.questions } as unknown as Parameters<typeof responsesCsv>[0];
    const answers = card.kind === "qa" ? source.questions.filter((question) => question.moduleId === module.id).map((question) => ({ moduleId: module.id, answer: question.text, ratings: {} })) : source.responses;
    downloadTextFile(responsesCsv(wanted, answers), responsesFilename(eventName, card.title));
  }
  const again = card.kind === "roulette" ? "룰렛 다시 열기" : "화면에 띄우기";
  return (
    <StepDialog stepKey={`result-${card.key}`} form={false} question={over ? "이렇게 끝났습니다" : "지금까지 이렇습니다"} sub={`「${card.title}」`} onClose={onClose}
      secondary={{ label: "닫기", onPress: onClose }}
      link={!canRun ? undefined : card.state === "onAir" ? { label: "내리기", onPress: onLower } : (over && (card.tv || card.kind === "roulette")) ? { label: again, onPress: onWhere } : undefined}>
      {rows.length ? (
        <ol className={styles.rows} data-result-rows="">
          {rows.map((row) => {
            const words = (
              <>
                {row.lead ? <b>{row.lead}</b> : null}
                <span>{row.title}{row.bar !== undefined ? <i aria-hidden="true"><em style={{ inlineSize: `${Math.round(row.bar * 100)}%` }} /></i> : null}</span>
                {row.end ? <small>{row.end}</small> : null}
              </>
            );
            const { quizId } = row;
            return <li key={row.key}>{quizId ? <button type="button" data-answers={quizId} onClick={() => setReading(quizId)}>{words}<ChevronRightIcon /></button> : words}</li>;
          })}
        </ol>
      ) : <StepNote>{drawn ? "뽑힌 사람이 없습니다." : "받은 답이 없습니다."}</StepNote>}
      {sheet ? <button type="button" className={styles.wide} onClick={download}>엑셀로 받기</button> : null}
      {card.kind === "draw" && rows.length ? <button type="button" className={styles.wide} onClick={onRewards}>경품 지급하러 가기</button> : null}
    </StepDialog>
  );
}

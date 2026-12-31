"use client";

// 주관식 문제에 적은 답: 같은 답끼리 묶어 많은 순서로 보이고, 하나를 누르면 그렇게 적은 사람 모두의 맞고 틀림을 바꾼다.
// 자동 채점은 글자가 같은지만 보므로(server/quiz-answer.js), 뜻이 같은 다른 말을 살리는 자리다.

import { useState } from "react";
import StepDialog from "../../../console-ui/StepDialog";
import { StepChoice, StepList, StepNote } from "../../../console-ui/StepParts";
import { quotedObject } from "../to-screen/to-screen-model";
import type { RunResult } from "../to-screen/use-tvs";
import { gradeSteps, type BoardQuiz, type Step } from "./live-board-model";

export default function AnswersStep({ quiz, canGrade, settling, act, onBack, onClose }: {
  quiz: BoardQuiz; canGrade: boolean; /** 저장한 뒤 최신 내용을 읽는 중 */ settling: boolean;
  act: (steps: Step[]) => Promise<RunResult | null>; onBack: () => void; onClose: () => void;
}) {
  const [picked, setPicked] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const written = quiz.written.find((item) => item.key === picked);
  const words = (text: string) => text || "(빈 답)";
  if (written) {
    const to = written.right ? "오답" : "정답";
    const change = async () => {
      if (busy) return;
      setBusy(true);
      setError("");
      const result = await act(gradeSteps(quiz.id, written));
      setBusy(false);
      if (result?.ok) setPicked(""); else setError(result?.message ?? "");
    };
    return (
      <StepDialog stepKey={`grade-${written.key}`} small question={`${quotedObject(words(written.text))} ${to}으로 바꿀까요?`} sub={`이렇게 적은 ${written.responses.length}명이 모두 ${written.right ? "틀린" : "맞힌"} 것으로 바뀝니다. 순위도 함께 바뀝니다.`} busy={busy || settling} error={error} onClose={onClose}
        secondary={{ label: "그대로 두기", onPress: () => { setError(""); setPicked(""); } }} primary={{ label: `${to}으로 바꾸기`, onPress: () => void change() }} />
    );
  }
  const mark = (right: boolean) => (right ? "맞음" : "틀림");
  const note = (item: BoardQuiz["written"][number]) => `${item.responses.length}명${item.byHand ? " · 직접 바꿈" : ""}`;
  return (
    <StepDialog stepKey={`answers-${quiz.id}`} form={false} question="이렇게 적었습니다" sub={`「${quiz.title}」 정답은 ${quiz.answers.map((answer) => `「${answer}」`).join(", ")}입니다.`} onBack={onBack} onClose={onClose}>
      {!quiz.written.length ? <StepNote>아직 받은 답이 없습니다.</StepNote> : canGrade ? <>
        <StepNote>맞고 틀림을 바꾸려면 그 답을 누르세요.</StepNote>
        {quiz.written.map((item) => <StepChoice key={item.key} title={words(item.text)} note={note(item)} tag={mark(item.right)} tagTone={item.right ? "ok" : "bad"} go flat disabled={settling} data-choice={item.text} onPress={() => { setError(""); setPicked(item.key); }} />)}
      </> : <StepList label="적은 답" items={quiz.written.map((item) => ({ key: item.key, title: words(item.text), note: note(item), end: mark(item.right) }))} />}
    </StepDialog>
  );
}

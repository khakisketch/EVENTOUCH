"use client";

// Q&A: 들어온 질문 가운데 화면에 보일 것을 고른다. 안 고른 질문을 누르면 바로 나오고, 나오는 질문을 누르면 빼거나 답변을 쓴다.

import { useState } from "react";
import ConsoleEmptyState from "../../../console-ui/ConsoleEmptyState";
import StepDialog, { QUIT_EDITING } from "../../../console-ui/StepDialog";
import { StepChoice, StepTextarea } from "../../../console-ui/StepParts";
import type { BoardQuestion, Step } from "./live-board-model";

export default function QuestionsStep({ questions, open, busy, error, act, onStop, onBack, onClose }: {
  questions: BoardQuestion[]; /** 지금 질문을 받는 중인지 */ open: boolean; busy: boolean; error: string;
  act: (steps: Step[]) => Promise<boolean>; onStop: () => void; onBack: () => void; onClose: () => void;
}) {
  const [picked, setPicked] = useState<{ id: string; writing: boolean } | null>(null);
  const [reply, setReply] = useState("");
  const question = picked ? questions.find((item) => item.id === picked.id) : undefined;
  const save = (item: BoardQuestion, patch: { approved?: boolean; answer?: string }): Step[] => [{
    command: "question.manage",
    payload: { id: item.id, answer: patch.answer ?? item.answer, approved: patch.approved ?? item.approved, expectedText: item.text, expectedQuestion: { text: item.text, answer: item.answer, approved: item.approved } },
  }];
  if (question && picked?.writing) {
    return (
      <StepDialog stepKey={`answer-${question.id}`} question="답변을 적어 주세요" sub={question.text} busy={busy} error={error} quit={reply !== question.answer ? QUIT_EDITING : null} onBack={() => setPicked({ id: question.id, writing: false })} onClose={onClose}
        primary={{ label: "저장", onPress: () => void act(save(question, { answer: reply.trim() })).then((ok) => { if (ok) setPicked(null); }) }}>
        <StepTextarea label="답변" value={reply} maxLength={1000} placeholder="참가자 휴대폰에 질문과 함께 보입니다" onValue={setReply} />
      </StepDialog>
    );
  }
  if (question) {
    return (
      <StepDialog stepKey={`question-${question.id}`} question={question.text} sub={question.name || undefined} busy={busy} error={error} onBack={() => setPicked(null)} onClose={onClose}>
        <StepChoice title="화면에서 빼기" note="보낸 사람에게만 보입니다" go flat disabled={busy} onPress={() => void act(save(question, { approved: false })).then((ok) => { if (ok) setPicked(null); })} />
        <StepChoice title={question.answer ? "답변 고치기" : "답변 쓰기"} note={question.answer || "휴대폰에 질문과 함께 보입니다"} go flat disabled={busy} onPress={() => { setReply(question.answer); setPicked({ id: question.id, writing: true }); }} />
      </StepDialog>
    );
  }
  return (
    <StepDialog stepKey="questions" question="어느 질문을 보여 줄까요?" busy={busy} error={error} onBack={onBack} onClose={onClose} link={open ? { label: "질문 그만 받기", onPress: onStop } : undefined}>
      {questions.length ? questions.map((item) => (
        <StepChoice key={item.id} title={item.text} note={[item.name, item.likes ? `공감 ${item.likes}` : ""].filter(Boolean).join(" · ") || undefined} selected={item.approved} tag={item.approved ? "나오는 중" : undefined} disabled={busy} data-choice={item.id}
          onPress={() => { if (item.approved) setPicked({ id: item.id, writing: false }); else void act(save(item, { approved: true })).then((ok) => { if (ok) onBack(); }); }} />
      )) : <ConsoleEmptyState size="sm" title="아직 들어온 질문이 없습니다" description="질문이 들어오면 여기에 바로 보입니다." />}
    </StepDialog>
  );
}

"use client";

// Q&A: 들어온 질문 가운데 화면에 보일 것을 고른다. 안 고른 질문을 누르면 바로 나오고, 나오는 질문을 누르면 빼거나 답변을 쓴다.
// 나오는 질문을 보낸 사람이 고치면 맨 위에 올라온다: 바꾸거나, 까닭을 적고 그대로 둔다.

import { useState } from "react";
import ConsoleEmptyState from "../../../console-ui/ConsoleEmptyState";
import StepDialog, { QUIT_EDITING } from "../../../console-ui/StepDialog";
import { StepChips, StepChoice, StepList, StepTextarea } from "../../../console-ui/StepParts";
import type { BoardQuestion, Step } from "./live-board-model";

const KEEP_REASONS = ["이미 화면에 나온 질문이라 그대로 둡니다.", "처음 질문과 내용이 달라 그대로 둡니다."];

export default function QuestionsStep({ questions, open, shown, busy, error, act, onStop, onBack, onClose }: {
  questions: BoardQuestion[]; /** 지금 질문을 받는 중인지 */ open: boolean; /** 이 Q&A가 지금 어느 화면에든 나오는지 */ shown: boolean; busy: boolean; error: string;
  act: (steps: Step[]) => Promise<boolean>; onStop: () => void; onBack: () => void; onClose: () => void;
}) {
  const [picked, setPicked] = useState<{ id: string; writing: boolean } | null>(null);
  const [reply, setReply] = useState("");
  const [reason, setReason] = useState<string | null>(null);
  const question = picked ? questions.find((item) => item.id === picked.id) : undefined;
  const save = (item: BoardQuestion, patch: { approved?: boolean; answer?: string }): Step[] => [{
    command: "question.manage",
    payload: { id: item.id, answer: patch.answer ?? item.answer, approved: patch.approved ?? item.approved, expectedText: item.text, expectedQuestion: { text: item.text, answer: item.answer, approved: item.approved } },
  }];
  const { edit } = question ?? { edit: null };
  if (question && edit) {
    const seen = { id: question.id, expectedEditId: edit.id, expectedText: question.text, expectedAnswer: question.answer, expectedNewText: edit.text };
    const leave = () => { setPicked(null); setReason(null); };
    if (reason !== null) {
      return (
        <StepDialog stepKey={`keep-${edit.id}`} question="왜 그대로 두나요?" sub="적은 까닭은 질문을 보낸 사람의 휴대폰에 보입니다." busy={busy} error={error} quit={reason.trim() ? QUIT_EDITING : null} onBack={() => setReason(null)} onClose={onClose}
          primary={{ label: "그대로 두기", disabled: !reason.trim(), onPress: () => void act([{ command: "question.edit.reject", payload: { ...seen, reason: reason.trim() } }]).then((ok) => { if (ok) leave(); }) }}>
          <StepTextarea label="그대로 두는 까닭" value={reason} maxLength={300} rows={3} onValue={setReason} />
          <StepChips label="자주 쓰는 까닭" items={KEEP_REASONS} onPick={setReason} />
        </StepDialog>
      );
    }
    return (
      <StepDialog stepKey={`edit-${edit.id}`} question="고친 질문으로 바꿀까요?" sub={`${question.name ? `${question.name}님이` : "보낸 사람이"} 질문을 고쳤습니다. 아직 고치기 전 질문으로 보입니다.`} busy={busy} error={error} onBack={leave} onClose={onClose}
        link={{ label: "화면에서 빼기", onPress: () => void act(save(question, { approved: false })).then((ok) => { if (ok) leave(); }) }}
        secondary={{ label: "그대로 두기", onPress: () => setReason("") }}
        primary={{ label: "바꾸기", onPress: () => void act([{ command: "question.edit.approve", payload: seen }]).then((ok) => { if (ok) leave(); }) }}>
        <StepList label="질문" items={[{ key: "now", title: question.text, note: "지금 질문" }, { key: "new", title: edit.text, note: "고친 질문", hot: true }]} />
      </StepDialog>
    );
  }
  if (question && picked?.writing) {
    return (
      <StepDialog stepKey={`answer-${question.id}`} question="답변을 적어 주세요" sub={question.text} busy={busy} error={error} quit={reply !== question.answer ? QUIT_EDITING : null} onBack={() => setPicked({ id: question.id, writing: false })} onClose={onClose}
        primary={{ label: "저장", onPress: () => void act(save(question, { answer: reply.trim() })).then((ok) => { if (ok) setPicked(null); }) }}>
        <StepTextarea label="답변" value={reply} maxLength={500} placeholder="참가자 휴대폰에 질문과 함께 보입니다" onValue={setReply} />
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
      {questions.length ? [...questions].sort((a, b) => Number(Boolean(b.edit)) - Number(Boolean(a.edit))).map((item) => (
        <StepChoice key={item.id} title={item.text} note={[item.name, item.likes ? `공감 ${item.likes}` : ""].filter(Boolean).join(" · ") || undefined} selected={item.approved} tag={item.edit ? "고친 내용 확인" : item.approved ? (shown ? "나오는 중" : "고름") : undefined} tagTone={item.edit ? "wait" : "ok"} disabled={busy} data-choice={item.id}
          onPress={() => { if (item.approved) setPicked({ id: item.id, writing: false }); else void act(save(item, { approved: true })).then((ok) => { if (ok) onBack(); }); }} />
      )) : <ConsoleEmptyState size="sm" title="아직 들어온 질문이 없습니다" description="질문이 들어오면 여기에 바로 보입니다." />}
    </StepDialog>
  );
}

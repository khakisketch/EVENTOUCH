"use client";

// 고치기: 「바꿀 것을 누르세요.」 → 그 질문 하나만 다시 묻고 바로 저장 → 바뀐 줄을 초록으로 보이며 목록으로 돌아온다.

import { useMemo, useState } from "react";
import { randomCommandId } from "../../../../../lib/command-id";
import { isoFromLocalDateTime, localDateTime } from "../../../../../lib/seoul-input-time";
import StepDialog, { QUIT_EDITING } from "../../../console-ui/StepDialog";
import { StepAdd, StepChips, StepChoice, StepLine } from "../../../console-ui/StepParts";
import { friendlyError, type BoardCard, type BoardSource } from "./live-board-model";
import { blankQuiz, draftOf, editCalls, editLines, editLock, nextStep, withoutNumber, type Draft, type EditLine, type StepId } from "./make-model";
import Question from "./questions";
import { quotedObject } from "../to-screen/to-screen-model";
import type { RunOutcome } from "./use-run-command";

const id = () => randomCommandId();
const lineKey = (line: Pick<EditLine, "step" | "at">) => `${line.step}:${line.at ?? ""}`;

export default function EditSteps({ card, source, workspace, people, settling, send, onSaved, onClose }: {
  card: BoardCard; source: BoardSource; workspace: Record<string, unknown>; people: number;
  /** 저장한 뒤 최신 내용을 읽는 중. */ settling: boolean;
  send: (command: string, payload: Record<string, unknown>) => Promise<RunOutcome>;
  onSaved: () => void; onClose: () => void;
}) {
  const stored = useMemo(() => draftOf(card, source, id, localDateTime), [card, source]);
  const [saved, setSaved] = useState<Draft | null>(null);
  const [work, setWork] = useState<{ step: StepId; draft: Draft; line: string } | null>(null);
  /** 지울 문제를 고르는 중(자리 번호)과, 고른 뒤 「지울까요?」를 묻는 중. */
  const [drop, setDrop] = useState<{ picked: number[]; asking: boolean } | null>(null);
  const [changed, setChanged] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const missing = useMemo(() => withoutNumber(workspace), [workspace]);
  // 방금 저장한 값은 다시 읽어 올 때까지 그대로 보인다(옛 값이 잠깐 되살아나지 않게).
  const now = settling && saved ? saved : stored;
  const lock = editLock(card, source);
  if (!now) return null;

  async function store(next: Draft, step: StepId, line: string) {
    if (busy || !stored) return;
    setBusy(true);
    setError("");
    try {
      for (const call of editCalls(card, step, next, stored, source, { people, missing }, (value) => isoFromLocalDateTime(value) ?? "")) {
        const outcome = await send(call.command, call.payload);
        if (!outcome.ok) { setError(friendlyError(outcome.status, outcome.code, outcome.message)); if (outcome.status === 409) onSaved(); return; }
      }
      setSaved(next);
      setChanged(line);
      setWork(null);
      setDrop(null);
      onSaved();
    } finally { setBusy(false); }
  }

  if (work) {
    const { step, draft, line } = work;
    const close = () => { setError(""); setWork(null); };
    const quiz = card.kind === "quiz" && step !== "name";
    const move = (by: number) => { const quizzes = [...now.quizzes]; const [item] = quizzes.splice(draft.at, 1); quizzes.splice(draft.at + by, 0, item); void store({ ...now, quizzes }, step, `q1:${draft.at + by}`); };
    const tools = quiz && step === "q1" && draft.at < now.quizzes.length ? [
      ...(draft.at > 0 ? ["앞으로 옮기기"] : []), ...(draft.at < now.quizzes.length - 1 ? ["뒤로 옮기기"] : []),
    ] : [];
    return (
      <Question key={`${step}:${draft.at}`} step={step} draft={draft} source={source} facts={{ given: source.lucky.given, missing: missing.length }} editing started={card.kind === "roulette" && Boolean(source.roulette?.spins)} busy={busy || settling} error={error}
        quit={JSON.stringify(draft) === JSON.stringify({ ...now, cur: draft.cur, at: draft.at }) && (!quiz || step === "q1") ? null : QUIT_EDITING}
        onDraft={(value) => { setError(""); setWork({ step, draft: value, line }); }}
        onBack={() => { if (quiz && step !== "q1") { setWork({ step: step === "q2" ? "q1" : "q2", draft, line }); return; } if (step === "range") { setWork({ step: "pool", draft, line }); return; } close(); }}
        onAnswer={(answered) => {
          const next = nextStep(answered, step);
          if (quiz && (step === "q1" || step === "q2") && next !== "save") { setWork({ step: next, draft: answered, line }); return; }
          if (step === "pool" && answered.pool === "lucky") { setWork({ step: "range", draft: answered, line }); return; }
          void store(answered, step, line);
        }}
        extra={tools.length ? <StepChips label="이 문제" items={tools} onPick={(item) => move(item === "앞으로 옮기기" ? -1 : 1)} /> : null}
        onClose={onClose} />
    );
  }

  if (drop) {
    const { picked, asking } = drop;
    const leave = () => { setError(""); setDrop(null); };
    const rest = now.quizzes.filter((_, index) => !picked.includes(index));
    if (asking) {
      return (
        <StepDialog stepKey="drop-ask" small question={picked.length === 1 ? `${quotedObject(now.quizzes[picked[0]].text)} 지울까요?` : `문제 ${picked.length}개를 지울까요?`} sub="지우면 되돌릴 수 없습니다."
          busy={busy || settling} error={error} onClose={onClose}
          secondary={{ label: "취소", onPress: () => { setError(""); setDrop({ picked, asking: false }); } }}
          primary={{ label: "지우기", danger: true, onPress: () => void store({ ...now, quizzes: rest }, "q1", "") }} />
      );
    }
    return (
      <StepDialog stepKey="drop" question="지울 문제를 고르세요" busy={busy || settling} error={error} onBack={leave} onClose={onClose}
        primary={{
          label: picked.length ? `${picked.length}개 지우기` : "지우기", danger: true, disabled: !picked.length,
          onPress: () => { if (rest.length) { setError(""); setDrop({ picked, asking: true }); } else setError("문제는 하나 이상 남아 있어야 합니다. 모두 지우려면 이 창을 닫고 퀴즈를 지워 주세요."); },
        }}>
        {now.quizzes.map((quiz, index) => (quiz.locked ? null : (
          <StepChoice key={quiz.id ?? index} title={`${index + 1}번 ${quiz.text}`} checked={picked.includes(index)} disabled={busy || settling} data-choice={`drop-${index}`}
            onPress={() => { setError(""); setDrop({ picked: picked.includes(index) ? picked.filter((item) => item !== index) : [...picked, index], asking: false }); }} />
        )))}
      </StepDialog>
    );
  }

  const lines = editLines(card, now, source);
  const shut = (line: EditLine) => Boolean(line.disabled || (lock.why && !lock.open.includes(line.step)));
  return (
    <StepDialog stepKey="edit" question={card.title} sub={lock.why || "바꿀 것을 누르세요."} error={error} onClose={onClose}
      link={card.kind === "quiz" && !lock.why && now.quizzes.length > 1 && now.quizzes.some((quiz) => !quiz.locked) ? { label: "문제 지우기", disabled: busy || settling, onPress: () => { setChanged(""); setError(""); setDrop({ picked: [], asking: false }); } } : undefined}>
      {lines.map((line) => (
        <StepLine key={lineKey(line)} label={line.label} value={line.value || "없음"} changed={changed === lineKey(line)} disabled={shut(line) || busy}
          onPress={() => { setChanged(""); setError(""); const at = line.at ?? now.quizzes.length; setWork({ step: line.step, line: lineKey(line), draft: line.at === undefined ? now : { ...now, at, cur: now.quizzes[at] ?? blankQuiz() } }); }} />
      ))}
      {card.kind === "quiz" && !lock.why && lines.length < 31 ? <StepAdd disabled={busy || settling} onPress={() => setWork({ step: "q1", line: `q1:${now.quizzes.length}`, draft: { ...now, at: now.quizzes.length, cur: blankQuiz() } })}>문제 추가</StepAdd> : null}
    </StepDialog>
  );
}

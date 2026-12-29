"use client";

// 고치기: 「바꿀 것을 누르세요.」 → 그 질문 하나만 다시 묻고 바로 저장 → 바뀐 줄을 초록으로 보이며 목록으로 돌아온다.

import { useMemo, useState } from "react";
import { randomCommandId } from "../../../../../lib/command-id";
import { isoFromLocalDateTime, localDateTime } from "../../../../../lib/seoul-input-time";
import StepDialog, { QUIT_EDITING } from "../../../console-ui/StepDialog";
import { StepAdd, StepChips, StepChoice, StepLine } from "../../../console-ui/StepParts";
import { friendlyError, type BoardCard, type BoardSource } from "./live-board-model";
import { mergeDraft } from "./merge-draft";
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
  /** seen = 질문을 연 때의 값. 그사이 다른 사람이 바꾼 것과 견준다. */
  const [work, setWork] = useState<{ step: StepId; draft: Draft; line: string; seen: Draft } | null>(null);
  /** 지울 문제를 고르는 중(문제의 id)과, 고른 뒤 「지울까요?」를 묻는 중. */
  const [drop, setDrop] = useState<{ picked: string[]; asking: boolean } | null>(null);
  const [changed, setChanged] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const missing = useMemo(() => withoutNumber(workspace), [workspace]);
  // 방금 저장한 값은 다시 읽어 올 때까지 그대로 보인다(옛 값이 잠깐 되살아나지 않게).
  const now = settling && saved ? saved : stored;
  const lock = editLock(card, source);
  if (!now) return null;

  async function store(mine: Draft, seen: Draft, step: StepId, line: string) {
    if (busy || !stored) return;
    const { next, stop } = mergeDraft(seen, mine, stored);
    if (stop) {
      setError(stop);
      setWork((old) => {
        if (!old) return old;
        const { cur } = old.draft;
        const place = cur.id ? stored.quizzes.findIndex((quiz) => quiz.id === cur.id) : -1;
        return { ...old, seen: stored, draft: { ...next, quizzes: stored.quizzes, cur, at: place < 0 ? stored.quizzes.length : place } };
      });
      return;
    }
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
    const { step, draft, line, seen } = work;
    const turn = (change: Partial<typeof work>) => setWork({ ...work, ...change });
    const close = () => { setError(""); setWork(null); };
    const quiz = card.kind === "quiz" && step !== "name";
    const move = (by: number) => { const quizzes = [...seen.quizzes]; const [item] = quizzes.splice(draft.at, 1); quizzes.splice(draft.at + by, 0, item); void store({ ...seen, quizzes }, seen, step, `q1:${draft.at + by}`); };
    const tools = quiz && step === "q1" && draft.at < seen.quizzes.length ? [
      ...(draft.at > 0 ? ["앞으로 옮기기"] : []), ...(draft.at < seen.quizzes.length - 1 ? ["뒤로 옮기기"] : []),
    ] : [];
    return (
      <Question key={`${step}:${draft.at}`} step={step} draft={draft} source={source} facts={{ given: source.lucky.given, missing: missing.length }} editing started={card.kind === "roulette" && Boolean(source.roulette?.spins)} busy={busy || settling} error={error}
        quit={JSON.stringify(draft) === JSON.stringify({ ...seen, cur: draft.cur, at: draft.at }) && (!quiz || step === "q1") ? null : QUIT_EDITING}
        onDraft={(value) => { setError(""); turn({ draft: value }); }}
        onBack={() => { if (quiz && step !== "q1") { turn({ step: step === "q2" ? "q1" : "q2" }); return; } if (step === "range") { turn({ step: "pool" }); return; } close(); }}
        onAnswer={(answered) => {
          const next = nextStep(answered, step);
          if (quiz && (step === "q1" || step === "q2") && next !== "save") { turn({ step: next, draft: answered }); return; }
          if (step === "pool" && answered.pool === "lucky") { turn({ step: "range", draft: answered }); return; }
          void store(answered, seen, step, line);
        }}
        extra={tools.length ? <StepChips label="이 문제" items={tools} onPick={(item) => move(item === "앞으로 옮기기" ? -1 : 1)} /> : null}
        onClose={onClose} />
    );
  }

  if (drop) {
    const { picked, asking } = drop;
    const leave = () => { setError(""); setDrop(null); };
    const chosen = now.quizzes.filter((quiz) => quiz.id && picked.includes(quiz.id));
    const rest = now.quizzes.filter((quiz) => !chosen.includes(quiz));
    if (asking && chosen.length) {
      return (
        <StepDialog stepKey="drop-ask" small question={chosen.length === 1 ? `${quotedObject(chosen[0].text)} 지울까요?` : `문제 ${chosen.length}개를 지울까요?`} sub="지우면 되돌릴 수 없습니다."
          busy={busy || settling} error={error} onClose={onClose}
          secondary={{ label: "취소", onPress: () => { setError(""); setDrop({ picked, asking: false }); } }}
          primary={{ label: "지우기", danger: true, onPress: () => void store({ ...now, quizzes: rest }, now, "q1", "") }} />
      );
    }
    return (
      <StepDialog stepKey="drop" question="지울 문제를 고르세요" busy={busy || settling} error={error} onBack={leave} onClose={onClose}
        primary={{
          label: chosen.length ? `${chosen.length}개 지우기` : "지우기", danger: true, disabled: !chosen.length,
          onPress: () => { if (rest.length) { setError(""); setDrop({ picked, asking: true }); } else setError("문제는 하나 이상 남아 있어야 합니다. 모두 지우려면 이 창을 닫고 퀴즈를 지워 주세요."); },
        }}>
        {now.quizzes.map((quiz, index) => (quiz.locked || !quiz.id ? null : (
          <StepChoice key={quiz.id} title={`${index + 1}번 ${quiz.text}`} checked={chosen.includes(quiz)} disabled={busy || settling} data-choice={`drop-${index}`}
            onPress={() => { const own = quiz.id ?? ""; setError(""); setDrop({ picked: picked.includes(own) ? picked.filter((item) => item !== own) : [...picked, own], asking: false }); }} />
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
        <StepLine key={lineKey(line)} label={line.label} value={line.value || "없음"} changed={changed === lineKey(line)} disabled={shut(line) || busy || settling}
          onPress={() => { setChanged(""); setError(""); const at = line.at ?? now.quizzes.length; setWork({ step: line.step, line: lineKey(line), seen: now, draft: line.at === undefined ? now : { ...now, at, cur: now.quizzes[at] ?? blankQuiz() } }); }} />
      ))}
      {card.kind === "quiz" && !lock.why && lines.length < 31 ? <StepAdd disabled={busy || settling} onPress={() => setWork({ step: "q1", line: `q1:${now.quizzes.length}`, seen: now, draft: { ...now, at: now.quizzes.length, cur: blankQuiz() } })}>문제 추가</StepAdd> : null}
    </StepDialog>
  );
}

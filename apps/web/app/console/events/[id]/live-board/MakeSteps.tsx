"use client";

// 이벤트 만들기: 무엇을 만들지 고르면 필요한 것만 하나씩 묻고, 마지막 답에서 저장한 뒤 「어느 화면에 띄울까요?」로 넘어간다.

import { useMemo, useRef, useState } from "react";
import { randomCommandId } from "../../../../../lib/command-id";
import StepDialog, { QUIT_MAKING } from "../../../console-ui/StepDialog";
import { StepChoice } from "../../../console-ui/StepParts";
import type { BoardSource } from "./live-board-model";
import { friendlyError } from "./live-board-model";
import { KIND_LOOK, MAKE_CHOICES } from "./kinds";
import { backStep, blankDraft, createCalls, draftTitle, issueOf, madeKey, nextStep, progressOf, touched, withoutNumber, type Draft, type StepId } from "./make-model";
import Question from "./questions";
import type { RunOutcome } from "./use-run-command";

export default function MakeSteps({ source, workspace, people, send, onMade, onScene, onExisting, onClose }: {
  source: BoardSource; workspace: Record<string, unknown>;
  /** 참가가 확정된 사람 수(룰렛에서 꽝이 나오는 정도). */ people: number;
  send: (command: string, payload: Record<string, unknown>) => Promise<RunOutcome>;
  onMade: (made: { key: string; title: string; progress: number }) => void;
  onScene: () => void;
  /** 행사에 하나뿐인 것(룰렛)이 이미 있으면 그것을 고친다. */ onExisting: (key: string) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [step, setStep] = useState<StepId>("name");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // 여러 명령으로 나뉜 저장이 중간에 막히면, 다시 누를 때 이미 끝난 것은 보내지 않는다.
  const sent = useRef(new Map<string, Record<string, unknown>>());
  const missing = useMemo(() => withoutNumber(workspace), [workspace]);
  const facts = { given: source.lucky.given, missing: missing.length };

  async function save(final: Draft) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      let last: Record<string, unknown> = {};
      for (const call of createCalls(final, source, { people, missing })) {
        const mark = JSON.stringify(call);
        const already = sent.current.get(mark);
        if (already) { last = already; continue; }
        const outcome = await send(call.command, call.payload);
        if (!outcome.ok) { setError(friendlyError(outcome.status, outcome.code, outcome.message)); return; }
        sent.current.set(mark, outcome.data);
        last = outcome.data;
      }
      onMade({ key: madeKey(final, last), title: draftTitle(final), progress: progressOf(final.kind, "where") });
    } finally { setBusy(false); }
  }

  if (!draft) {
    return (
      <StepDialog stepKey="kind" question="무엇을 만들까요?" progress={0.12} onClose={onClose}>
        {MAKE_CHOICES.map((choice) => (
          <StepChoice key={choice.id} title={choice.title} note={choice.note} icon={KIND_LOOK[choice.look].icon} tone={KIND_LOOK[choice.look].tone} go flat data-choice={choice.id}
            onPress={() => {
              if (choice.id === "scene") { onScene(); return; }
              if (choice.id === "wheel" && source.roulette) { onExisting("roulette"); return; }
              const fresh = blankDraft(choice.id, source, randomCommandId);
              setDraft(fresh);
              setStep(nextStepAfterKind(fresh));
            }} />
        ))}
      </StepDialog>
    );
  }

  const go = (answered: Draft) => {
    const next = nextStep(answered, step);
    setError("");
    setDraft(answered);
    if (next === "save") { void save(answered); return; }
    setStep(next);
  };
  return (
    <Question key={`${step}:${draft.at}`} step={step} draft={draft} source={source} facts={facts} progress={progressOf(draft.kind, step)} busy={busy} error={error}
      quit={touched(draft) ? QUIT_MAKING : null} onDraft={(value) => { setError(""); setDraft(value); }}
      onAnswer={(answered) => { if (step === "qmore") { setDraft(answered); setStep("q1"); return; } go(answered); }}
      onFinish={() => { const why = draft.quizzes.length ? "" : issueOf(draft, "q1"); if (!why) void save(draft); }}
      onMany={draft.kind === "vote" && !source.vote ? (value) => { setDraft(value); setStep("many"); } : undefined}
      onBack={() => { setError(""); const back = backStep(draft, step); if (back === "kind") setDraft(null); else setStep(back); }} onClose={onClose} />
  );
}

function nextStepAfterKind(draft: Draft): StepId {
  return draft.kind === "wheel" ? "prizes" : draft.kind === "vote" ? "ask" : "name";
}

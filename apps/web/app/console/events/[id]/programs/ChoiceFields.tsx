"use client";

// 퀴즈 방식(주관식/객관식)과 투표 방식(일반/순위)을 고르는 칸, 객관식 보기 입력 (owner 2026-12-21).
// 보기는 2~6개, 정답은 보기 중 하나(서버 규칙은 server/commands/engagement.js saveModule).

import { eulParticle } from "../../../../../lib/korean-particle.cjs";
import ProductButton from "../../../../ui/ProductButton";
import ConsoleChoiceGroup from "../../../console-ui/ConsoleChoiceGroup";
import { CHOICE_MAX, CHOICE_MIN } from "../../../../../lib/quiz-choice";
import styles from "./programs.module.css";

const LETTERS = ["A", "B", "C", "D", "E", "F"];

export type QuizKind = "text" | "choice";
export type PollStyle = "bar" | "ranking";

export function PollStyleField({ value, onChange }: { value: PollStyle; onChange: (value: PollStyle) => void }) {
  return (
    <ConsoleChoiceGroup id="program-poll-style" label="투표 방식" value={value} onChange={(next) => onChange(next as PollStyle)}
      options={[
        { value: "bar", label: "일반 투표", description: "항목마다 득표 수를 막대로 보여 줍니다." },
        { value: "ranking", label: "득표순 보기", description: "마음에 드는 팀 하나를 고르게 하고, 득표가 많은 순으로 시상대와 목록에 보여 줍니다." },
      ]} />
  );
}

/** 간단 추첨: 응모한 참가자 중에서 뽑을지(시안), 지금 입장 중인 참가자 중에서 뽑을지(기존). */
export function DrawEntryField({ entry, onChange, disabled }: { entry: boolean; onChange: (entry: boolean) => void; disabled?: boolean }) {
  return (
    <ConsoleChoiceGroup id="program-draw-entry" label="누구 중에서 뽑나요?" value={entry ? "entry" : "present"} disabled={disabled} onChange={(next) => onChange(next === "entry")}
      options={[
        { value: "entry", label: "응모한 참가자", description: "참가자가 「응모하기」를 누르면 접수합니다. 응모를 마감한 뒤 응모자 중에서 뽑습니다." },
        { value: "present", label: "지금 입장 중인 참가자", description: "응모 없이, 추첨하는 순간 행사장 안에 있는 참가자 전원이 대상입니다." },
      ]} />
  );
}

export function QuizKindField({ value, onChange }: { value: QuizKind; onChange: (value: QuizKind) => void }) {
  return (
    <ConsoleChoiceGroup id="program-quiz-kind" label="퀴즈 방식" value={value} onChange={(next) => onChange(next as QuizKind)}
      options={[
        { value: "text", label: "주관식", description: "참가자가 답을 직접 써서 냅니다. 정답은 여러 개 등록할 수 있습니다." },
        { value: "choice", label: "객관식", description: "보기 2~6개 중 하나를 누르게 합니다. 정답은 하나입니다." },
      ]} />
  );
}

export function QuizChoiceFields({ options, correctIndex, error, onChange }: {
  options: string[];
  correctIndex: number;
  error: string | null;
  onChange: (next: { options: string[]; correctIndex: number }) => void;
}) {
  const rows = options.length >= CHOICE_MIN ? options : [...options, ...Array.from({ length: CHOICE_MIN - options.length }, () => "")];
  return (
    <div>
      <p id="program-choice-legend" className={styles.detail}>보기 · 2~6개를 쓰고, 정답인 보기 옆의 「정답」을 고르세요.</p>
      <div role="radiogroup" aria-labelledby="program-choice-legend">
        {rows.map((option, index) => (
          <div key={index} className={styles.answerRow}>
            <span aria-hidden="true">{LETTERS[index]}</span>
            <input
              id={`program-choice-${index}`}
              maxLength={200}
              value={option}
              placeholder={`보기 ${LETTERS[index]}`}
              aria-label={`보기 ${LETTERS[index]}`}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? "program-choice-error" : undefined}
              onChange={(event) => onChange({ options: rows.map((item, at) => (at === index ? event.target.value : item)), correctIndex })}
            />
            <label>
              <input type="radio" name="program-choice-correct" checked={correctIndex === index} aria-label={`보기 ${LETTERS[index]}${eulParticle(LETTERS[index])} 정답으로`}
                onChange={() => onChange({ options: rows, correctIndex: index })} />
              <span>정답</span>
            </label>
            {rows.length > CHOICE_MIN ? (
              <ProductButton type="button" variant="ghost" aria-label={`보기 ${LETTERS[index]} 삭제`}
                onClick={() => onChange({ options: rows.filter((_, at) => at !== index), correctIndex: correctIndex === index ? 0 : correctIndex > index ? correctIndex - 1 : correctIndex })}>삭제</ProductButton>
            ) : null}
          </div>
        ))}
      </div>
      {rows.length < CHOICE_MAX ? <ProductButton type="button" variant="ghost" onClick={() => onChange({ options: [...rows, ""], correctIndex })}>보기 추가</ProductButton> : null}
      {error ? <p className={styles.fieldError} id="program-choice-error" role="alert">{error}</p> : null}
    </div>
  );
}

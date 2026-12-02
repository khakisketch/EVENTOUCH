"use client";

import { useEffect, useRef, useState } from "react";
import ProductButton from "../../../../ui/ProductButton";
import ConsoleFeedback from "../../../console-ui/ConsoleFeedback";
import { GRADE_CHOICES, gradeFailureText, gradeOptionName, gradeSavedText, gradeStateText, segmentValue, type GradeChoice } from "../../../../../lib/quiz-grade-segment";
import styles from "./programs.module.css";

export type GradePayload = { moduleId: string; responseId: string; grade: "CORRECT" | "INCORRECT" | "AUTO"; expectedGradeVersion: number };
export type GradeResult = { ok: boolean; uncertain?: boolean; message?: string };
export type GradedResponse = { id: string; answer: string; manualGrade?: "CORRECT" | "INCORRECT" | null; gradeVersion?: number };
// A keyboard arrow selects the next radio at once, so a write on every change
// would save the options passed on the way. Keyboard and assistive-technology
// changes settle for a moment first; a pointer press saves immediately.
const KEY_SETTLE_MS = 400;

export default function QuizGrading({ moduleId, responses, locked, pending, submit, defaultOpen }: {
  moduleId: string; defaultOpen?: boolean; responses: GradedResponse[]; locked: boolean; pending: boolean;
  submit: (payload: GradePayload, unconfirmed: boolean) => Promise<GradeResult>;
}) {
  const [startOpen] = useState(Boolean(defaultOpen));
  const [limit, setLimit] = useState(10);
  const [choice, setChoice] = useState<{ id: string; grade: GradeChoice } | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const gate = useRef<string | null>(null);
  const settle = useRef<{ timer: number; run: () => void } | null>(null);
  useEffect(() => () => { if (settle.current) window.clearTimeout(settle.current.timer); }, []);
  async function save(response: GradedResponse, position: number, grade: GradeChoice) {
    if (gate.current === response.id || locked) return;
    gate.current = response.id; setSavingId(response.id); setFailure(null); setNotice("");
    try {
      const result = await submit({ moduleId, responseId: response.id, grade, expectedGradeVersion: response.gradeVersion || 0 }, false);
      if (result.ok) setNotice(gradeSavedText(position, grade));
      else setFailure(gradeFailureText(position, result.message, Boolean(result.uncertain)));
    } catch { setFailure(gradeFailureText(position, undefined, true)); }
    finally { gate.current = null; setSavingId(null); setChoice(current => current?.id === response.id ? null : current); }
  }
  function choose(response: GradedResponse, position: number, grade: GradeChoice, byPointer: boolean) {
    if (locked || pending || savingId === response.id) return;
    if (settle.current) { window.clearTimeout(settle.current.timer); const earlier = settle.current; settle.current = null; earlier.run(); }
    setChoice({ id: response.id, grade });
    const run = () => {
      settle.current = null;
      if (grade === segmentValue(response.manualGrade)) { setChoice(current => current?.id === response.id ? null : current); return; }
      void save(response, position, grade);
    };
    if (byPointer) run();
    else settle.current = { run, timer: window.setTimeout(run, KEY_SETTLE_MS) };
  }
  return (
    <details className={styles.resultDisclosure} data-quiz-grading open={startOpen || undefined}>
      <summary data-disclosure-indicator="">응답별 수동 채점 · {responses.length}건</summary>
      <p className={styles.detail}>표기가 달라도 정답으로 인정할 수 있습니다. 수동 채점이 자동 비교보다 우선하며, 자동 비교로 되돌릴 수 있습니다.</p>
      <div role="status" aria-live="polite">{notice}</div>
      {failure ? <ConsoleFeedback kind="error">{failure}</ConsoleFeedback> : null}
      <ol className={styles.resultList}>
        {responses.slice(0, limit).map((response, index) => {
          const position = index + 1;
          const value = choice?.id === response.id ? choice.grade : segmentValue(response.manualGrade);
          const rowBusy = savingId === response.id;
          return <li key={response.id} className={styles.gradeRow}>
            <div>
              <p>응답 {position} · {response.answer || "무응답"}</p>
              <p>{gradeStateText(value)}</p>
            </div>
            <div className={styles.gradeSegment} role="radiogroup" aria-label={`응답 ${position} 채점`} aria-busy={rowBusy || undefined}>
              {GRADE_CHOICES.map(({ grade, short }) => <label key={grade} className={styles.gradeOption} data-busy={rowBusy || undefined}>
                <input
                  type="radio" name={`grade-${moduleId}-${response.id}`} value={grade}
                  aria-label={gradeOptionName(position, grade)}
                  checked={value === grade}
                  disabled={locked || pending}
                  aria-disabled={rowBusy || undefined}
                  onChange={(event) => choose(response, position, grade, (event.nativeEvent as MouseEvent).detail > 0)}
                />
                <span>{short}</span>
              </label>)}
            </div>
          </li>;
        })}
      </ol>
      {responses.length > limit ? <ProductButton type="button" variant="ghost" onClick={() => setLimit(count => count + 10)}>응답 더 보기</ProductButton> : null}
      {!responses.length ? <p>채점할 응답이 없습니다.</p> : null}
    </details>
  );
}

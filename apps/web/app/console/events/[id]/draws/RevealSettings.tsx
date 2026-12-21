"use client";

import ConsoleChoiceGroup from "../../../console-ui/ConsoleChoiceGroup";
import { revealOrder, splitNameCells, splitNumberCells } from "../../../../../lib/lucky-reveal-cells";
import styles from "./draws.module.css";

// How a drawn winner is shown on the stage: the whole number at once (today), or one cell per operator press.
// The cell values and order are decided by the server; this only lets the operator choose and preview them.

export type RevealDraft = { step: boolean; by: "name" | "number"; cells: "auto" | "3" | "4" };
export const EMPTY_REVEAL: RevealDraft = { step: false, by: "number", cells: "auto" };

export function revealPayload(draft: RevealDraft): Record<string, unknown> {
  if (!draft.step) return { revealBy: null, revealCells: null };
  const cells = draft.by === "name" ? Number(draft.cells === "auto" ? "3" : draft.cells) : draft.cells === "auto" ? null : Number(draft.cells);
  return { revealBy: draft.by, revealCells: cells };
}

export function revealDraftOf(program: { revealBy?: string; revealCells?: number }): RevealDraft {
  if (program.revealBy !== "name" && program.revealBy !== "number") return EMPTY_REVEAL;
  return { step: true, by: program.revealBy, cells: program.revealCells === 3 ? "3" : program.revealCells === 4 ? "4" : program.revealBy === "name" ? "3" : "auto" };
}

const NAME_SAMPLES = ["홍길동", "남궁민수", "이산"];

export default function RevealSettings({ draft, onChange, disabled, luckyConfigured, luckyMax, requireLucky, luckyDigits, person }: {
  draft: RevealDraft;
  onChange: (next: RevealDraft) => void;
  disabled: boolean;
  luckyConfigured: boolean;
  luckyMax: number;
  requireLucky: boolean;
  luckyDigits: number;
  person: boolean;
}) {
  const fits = (cells: number) => luckyConfigured && String(luckyMax).length <= cells;
  const count = draft.cells === "auto" ? (draft.by === "name" ? 3 : Math.max(1, luckyDigits)) : Number(draft.cells);
  const samples = draft.by === "name"
    ? NAME_SAMPLES.map((name) => ({ label: name, cells: splitNameCells(name, count) }))
    : [{ label: "437번", cells: splitNumberCells(437, count) }, { label: "7번", cells: splitNumberCells(7, count) }];
  const numberBlocked = draft.step && draft.by === "number" && !requireLucky;
  return (
    <div className={styles.programField}>
      <label className={styles.checkLine} htmlFor="draws-reveal-step">
        <input id="draws-reveal-step" type="checkbox" checked={draft.step} disabled={disabled || !person} onChange={(event) => onChange({ ...draft, step: event.target.checked })} />
        <span>당첨 결과를 한 칸씩 공개</span>
      </label>
      <p className={styles.hint}>{person ? "누를 때마다 한 칸씩 열립니다. 순서는 성(첫 칸), 마지막 칸, 가운데 칸입니다." : "업체 추첨은 한 번에 공개됩니다."}</p>
      {draft.step && person ? (
        <>
          <ConsoleChoiceGroup id="draws-reveal-by" label="무엇을 공개할까요" value={draft.by} disabled={disabled}
            onChange={(value) => onChange({ ...draft, by: value as "name" | "number", cells: value === "name" ? (draft.cells === "auto" ? "3" : draft.cells) : "auto" })}
            options={[{ value: "name", label: "이름으로" }, { value: "number", label: "번호로" }]} />
          <ConsoleChoiceGroup id="draws-reveal-cells" label="칸 수" value={draft.cells} disabled={disabled}
            onChange={(value) => onChange({ ...draft, cells: value as RevealDraft["cells"] })}
            options={[
              ...(draft.by === "number" ? [{ value: "auto", label: `자동 (${Math.max(1, luckyDigits)}칸)` }] : []),
              { value: "3", label: "3칸", disabled: draft.by === "number" && !fits(3) },
              { value: "4", label: "4칸", disabled: draft.by === "number" && !fits(4) },
            ]}
            hint={draft.by === "number" && luckyConfigured && !fits(3) ? `럭키번호가 ${luckyMax}번까지 있어 3칸에는 담기지 않습니다.` : draft.by === "name" ? "이름이 칸보다 길면 칸이 늘어 모든 글자가 한 칸씩 나오고, 짧으면 가운데 칸을 비웁니다." : undefined} />
          {numberBlocked ? <p className={styles.hint} role="alert">번호로 공개하려면 위의 「럭키번호가 있는 참가자만 추첨」을 켜세요.</p> : null}
          <div className={styles.revealPreview} aria-label="칸 미리보기">
            {samples.map((sample) => (
              <div key={sample.label} className={styles.revealPreviewRow}>
                <span className={styles.revealPreviewName}>{sample.label}</span>
                <span className={styles.revealPreviewCells}>
                  {sample.cells.map((cell, index) => (
                    <span key={index} className={styles.revealPreviewCell}>
                      <b>{cell || "\u00a0"}</b>
                      <i>{revealOrder(sample.cells.length).indexOf(index) + 1}</i>
                    </span>
                  ))}
                </span>
              </div>
            ))}
            <p className={styles.hint}>칸 아래 숫자는 공개되는 순서입니다.</p>
          </div>
        </>
      ) : null}
    </div>
  );
}

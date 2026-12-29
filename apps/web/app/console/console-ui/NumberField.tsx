"use client";

import { useId, useState } from "react";
import styles from "./number-field.module.css";

// 숫자 칸(owner 2026-12-29 「6이 지워지지 않아 55를 치면 655가 된다」): 적는 동안은 적은 그대로 두고, 쓸 수 있는 값이 되면 바로 적용한다.
// 칸을 누를 때마다(이미 그 칸에 있어도) 숫자가 모두 골라져 새 숫자를 바로 친다. 칸을 떠나거나 Enter를 누르면 범위에 맞추고, 비워 두면 전의 값으로 돌아간다.

/** 골라진 숫자를 다시 누르면 브라우저가 click 다음에 선택을 푼다: 그 뒤에 한 번 더 고른다. */
function selectAll(box: HTMLInputElement) {
  box.select();
  window.requestAnimationFrame(() => { if (document.activeElement === box) box.select(); });
}

export default function NumberField({ label, value, min, max, step = 1, decimals = 0, className, labelClassName, onValue }: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  decimals?: number;
  className?: string;
  labelClassName?: string;
  onValue: (value: number) => void;
}) {
  const noteId = useId();
  const [typing, setTyping] = useState<string | null>(null);
  const read = (text: string): number | null => {
    const number = text.trim() === "" ? NaN : Number(text);
    return Number.isFinite(number) ? Math.round(number * 10 ** decimals) / 10 ** decimals : null;
  };
  const inside = (number: number) => number >= min && number <= max;
  const typed = typing === null ? value : read(typing);
  const wrong = Boolean(typing) && (typed === null || !inside(typed));

  function type(text: string) {
    setTyping(text);
    const number = read(text);
    if (number !== null && inside(number) && number !== value) onValue(number);
  }
  function settle() {
    if (typing === null) return;
    setTyping(null);
    const number = read(typing);
    if (number !== null && !inside(number)) onValue(Math.min(max, Math.max(min, number)));
  }

  return (
    <label className={className}>
      <span className={labelClassName}>{label}</span>
      <input type="number" inputMode={decimals ? "decimal" : "numeric"} min={min} max={max} step={step} value={typing ?? String(value)} aria-label={label} aria-invalid={wrong || undefined} aria-describedby={wrong ? noteId : undefined}
        onFocus={(event) => selectAll(event.currentTarget)} onClick={(event) => selectAll(event.currentTarget)} onChange={(event) => type(event.target.value)} onBlur={settle}
        onKeyDown={(event) => { if (event.key !== "Enter") return; event.preventDefault(); settle(); selectAll(event.currentTarget); }} />
      {wrong ? <small id={noteId} className={styles.range} role="status">{min}~{max} 사이로 적어 주세요.</small> : null}
    </label>
  );
}

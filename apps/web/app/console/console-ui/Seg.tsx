"use client";

// A segmented choice shared by the console: a radio group (one tab stop, arrows move). The attendee page studio
// and the common preview head (PreviewHead) both use it.

import type { KeyboardEvent, ReactNode } from "react";
import styles from "./seg.module.css";

export type SegOption<T extends string> = { value: T; name: string; /** 이름 뒤의 작은 말: 고르지 않은 쪽에 할 일이 있을 때(「확인 필요 2」). */ note?: string; art?: ReactNode; disabled?: boolean };

export function arrowMove<T extends string>(event: KeyboardEvent<HTMLElement>, options: Array<SegOption<T>>, value: T, onChange: (value: T) => void) {
  const enabled = options.filter((option) => !option.disabled);
  const index = enabled.findIndex((option) => option.value === value);
  const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
  if (!step || index < 0) return;
  event.preventDefault();
  const next = enabled[(index + step + enabled.length) % enabled.length];
  onChange(next.value);
  const group = event.currentTarget.closest('[role="radiogroup"]');
  requestAnimationFrame(() => group?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus());
}

export function Seg<T extends string>({ label, value, options, onChange, disabled = false, describedBy }: { label: string; value: T; options: Array<SegOption<T>>; onChange: (value: T) => void; disabled?: boolean; describedBy?: string }) {
  return (
    <div className={styles.seg} role="radiogroup" aria-label={label} aria-describedby={describedBy}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          tabIndex={value === option.value ? 0 : -1}
          disabled={disabled || option.disabled}
          className={styles.segItem}
          data-seg={option.value}
          onClick={() => onChange(option.value)}
          onKeyDown={(event) => arrowMove(event, options, value, onChange)}
        >
          {option.name}{option.note ? <small>{option.note}</small> : null}
        </button>
      ))}
    </div>
  );
}

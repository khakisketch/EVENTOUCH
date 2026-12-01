"use client";

// Small visual controls for the attendee page studio: a segmented choice and
// picture cards. Both are radio groups (one tab stop, arrows move), and a
// card names itself in text; the picture is decoration.

import styles from "./studio-controls.module.css";
import { Seg, arrowMove, type SegOption } from "../../../console-ui/Seg";

// Seg lives in console-ui (the common preview head uses it too); the studio keeps importing it from here.
export { Seg };

type Option<T extends string> = SegOption<T>;

export function ChoiceCards<T extends string>({ label, value, options, onChange, disabled = false }: { label: string; value: T; options: Array<Option<T>>; onChange: (value: T) => void; disabled?: boolean }) {
  return (
    <div className={styles.cards} role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          tabIndex={value === option.value ? 0 : -1}
          disabled={disabled || option.disabled}
          className={styles.card}
          onClick={() => onChange(option.value)}
          onKeyDown={(event) => arrowMove(event, options, value, onChange)}
        >
          <span className={styles.art} aria-hidden="true">{option.art}</span>
          <span className={styles.cardName}>{option.name}</span>
        </button>
      ))}
    </div>
  );
}

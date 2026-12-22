"use client";

import type { ReactNode } from "react";
import styles from "./OptionCards.module.css";

export type OptionCard = {
  value: string;
  label: string;
  /** Shorter label for the joined bar on a phone (`phoneBar`). */
  phoneLabel?: string;
  /** One quiet line: what happens if this is chosen. Keep it short. */
  hint?: string;
  icon?: ReactNode;
  /** "kakao" paints the icon tile in the Kakao yellow; everything else stays neutral. */
  tone?: "kakao";
  disabled?: boolean;
};

/**
 * One choice out of a few, drawn as cards (icon tile, label, one quiet line).
 * Native radios own selection and keyboard behavior; the card is only the
 * label around them, so a screen reader still hears a radio group.
 * Field-error owners focus the group id; that focus moves into the chosen
 * (or first) radio instead of adding a Tab stop.
 */
export default function OptionCards({ id, legend, value, options, onChange, disabled, invalid, describedBy, columns = 3, segmented, phoneBar }: {
  id: string;
  legend: string;
  value: string;
  options: readonly OptionCard[];
  onChange: (value: string) => void;
  disabled?: boolean;
  invalid?: boolean;
  describedBy?: string;
  columns?: 1 | 2 | 3;
  /** One joined bar of buttons (icon and label only; the hint becomes the tooltip): 문자·알림톡 「발송 방법」 (codex 03). */
  segmented?: boolean;
  /** Cards on a wide screen, the joined bar on a phone: 「보낼 때」 (owner mockup 2026-12-23). */
  phoneBar?: boolean;
}) {
  return (
    <fieldset id={id} className={styles.group} data-columns={columns} data-segmented={segmented || undefined} data-phone-bar={phoneBar || undefined} disabled={disabled} tabIndex={-1}
      aria-invalid={invalid || undefined} aria-describedby={describedBy}
      onFocus={(event) => {
        if (event.target === event.currentTarget) {
          const chosen = event.currentTarget.querySelector<HTMLInputElement>("input:checked:not(:disabled)");
          (chosen ?? event.currentTarget.querySelector<HTMLInputElement>("input:not(:disabled)"))?.focus();
        }
      }}>
      <legend className="sr-only">{legend}</legend>
      {options.map((option, index) => (
        <label key={option.value} className={styles.card} title={segmented ? option.hint : undefined} htmlFor={`${id}-${index}`} data-tone={option.tone} data-disabled={option.disabled || undefined}>
          <input id={`${id}-${index}`} className={styles.input} type="radio" name={id} value={option.value}
            checked={value === option.value} disabled={option.disabled} aria-invalid={invalid || undefined}
            onChange={() => onChange(option.value)} />
          {option.icon ? <span className={styles.tile} aria-hidden="true">{option.icon}</span> : null}
          <span className={styles.text}>
            {phoneBar && option.phoneLabel ? <strong><span className={styles.wide}>{option.label}</span><span className={styles.narrow}>{option.phoneLabel}</span></strong> : <strong>{option.label}</strong>}
            {option.hint && !segmented ? <small>{option.hint}</small> : null}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

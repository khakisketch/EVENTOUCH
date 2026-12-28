"use client";

import styles from "./switch.module.css";

/** 켜고 끄는 스위치. 누르면 바로 바뀐다. 이름은 옆에 보이는 글자와 같게 준다. */
export default function Switch({ label, on, onChange, disabled = false, describedBy }: {
  label: string; on: boolean; onChange: (on: boolean) => void; disabled?: boolean; describedBy?: string;
}) {
  return (
    <button type="button" role="switch" className={styles.switch} aria-checked={on} aria-label={label} aria-describedby={describedBy} disabled={disabled} onClick={() => onChange(!on)}>
      <i aria-hidden="true" />
    </button>
  );
}

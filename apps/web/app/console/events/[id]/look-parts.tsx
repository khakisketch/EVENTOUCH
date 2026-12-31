"use client";

// 「화면 꾸미기」 창들이 함께 쓰는 부품: 행사 전체(settings/LookDialog)와 이벤트 하나(live-board/LookStep).

import { useRef, type ReactNode } from "react";
import ProductButton from "../../../ui/ProductButton";
import { ImageIcon } from "../../console-ui/ConsoleIcons";
import styles from "./look-parts.module.css";

export type Swatch = {
  value: string; name: string;
  /** value 대신 보일 바탕(CSS background). 색을 정하지 않는 보기에서 비우면 빗금이다. */ show?: string;
};

/** 「다른 색」: 아직 고르지 않았을 때 보이는 무지개. */
export const RAINBOW = "conic-gradient(#e2553d, #f2b233, #2f8f6b, #3569c8, #8a4fb0, #e2553d)";

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <div className={styles.field}><h3>{label}</h3>{children}</div>;
}

export function Swatches({ label, items, value, free = false, onPick }: { label: string; items: Swatch[]; /** null이면 아무것도 고르지 않은 것이다(색 대신 사진을 깔았을 때). */ value: string | null; /** 보기에 없는 색도 고를 수 있다. */ free?: boolean; onPick: (value: string) => void }) {
  const known = !value || items.some((item) => item.value.toLowerCase() === value.toLowerCase());
  // 다른 곳에서 고른 색이면 그 색도 하나 더 보인다.
  const all = known || free ? items : [...items, { value, name: "지금 색" }];
  return (
    <div className={styles.swatches} role="group" aria-label={label}>
      {all.map((item) => {
        const show = item.show ?? item.value;
        return <button key={item.value || "original"} type="button" aria-label={item.name} title={item.name} aria-pressed={item.value.toLowerCase() === value?.toLowerCase()} data-original={show ? undefined : ""} onClick={() => onPick(item.value)}><i style={show ? { background: show } : undefined} /></button>;
      })}
      {free ? (
        <label className={styles.free} data-on={known ? undefined : ""} title="다른 색">
          <i style={{ background: known ? RAINBOW : value }} />
          <input type="color" aria-label={`${label} 다른 색`} value={known ? "#ffffff" : value} onChange={(event) => onPick(event.target.value)} />
        </label>
      ) : null}
    </div>
  );
}

export function FilePick({ name, label, accept = "image/png,image/jpeg,image/webp", disabled, onPick, children }: { name: string; label: string; accept?: string; disabled: boolean; onPick: (file: File | undefined) => void; children?: ReactNode }) {
  const field = useRef<HTMLInputElement>(null);
  return (
    <div className={styles.buttons}>
      <input ref={field} type="file" className="sr-only" tabIndex={-1} aria-label={`${name} 사진 고르기`} accept={accept} disabled={disabled} onChange={(event) => { onPick(event.target.files?.[0]); event.target.value = ""; }} />
      <ProductButton type="button" variant="secondary" icon={<ImageIcon />} disabled={disabled} onClick={() => field.current?.click()}>{label}</ProductButton>
      {children}
    </div>
  );
}

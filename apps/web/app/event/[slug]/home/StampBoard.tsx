"use client";

import { useEffect, useRef, useState } from "react";
import { stampSlotLabel, type StampAlertKind, type StampSlot } from "../../../../lib/stamp-board";
import styles from "./stamp-board.module.css";

// Original badge used whenever a booth has no uploaded stamp image: a scalloped
// green seal with a ring and a check mark.
export function DefaultStampArt() {
  const teeth = 24;
  const points = Array.from({ length: teeth * 2 }, (_, index) => {
    const angle = (Math.PI * 2 * index) / (teeth * 2) - Math.PI / 2;
    const radius = index % 2 === 0 ? 47 : 43.5;
    return `${(50 + radius * Math.cos(angle)).toFixed(2)},${(50 + radius * Math.sin(angle)).toFixed(2)}`;
  }).join(" ");
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true" focusable="false" className={styles.art}>
      <polygon points={points} fill="#2F6B4F" />
      <circle cx="50" cy="50" r="38" fill="none" stroke="#FFFFFF" strokeWidth="1.6" opacity="0.85" />
      <circle cx="50" cy="50" r="31" fill="#FFFFFF" />
      <circle cx="50" cy="50" r="27" fill="#2F6B4F" />
      <path d="M36 51.5 L46 61 L65 40" fill="none" stroke="#FFFFFF" strokeWidth="7.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function StampArt({ src, faded = false }: { src: string | null; faded?: boolean }) {
  // A missing or broken uploaded image falls back to the default badge instead of an empty circle.
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const useImage = src !== null && failedSrc !== src;
  return (
    <span className={styles.artWrap} data-faded={faded || undefined} aria-hidden="true">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {useImage ? <img src={src} alt="" className={styles.artImage} decoding="async" draggable={false} onError={() => setFailedSrc(src)} /> : <DefaultStampArt />}
    </span>
  );
}

export function StampBoard({ slots, imageSrc }: { slots: StampSlot[]; imageSrc: (fileId: string) => string }) {
  if (!slots.length) return <p className={styles.empty}>아직 등록된 부스 스탬프가 없습니다.</p>;
  return (
    <ul className={styles.board} aria-label="부스 스탬프 보드">
      {slots.map((slot) => (
        <li className={styles.slot} key={slot.key} data-earned={slot.earned || undefined}>
          <span className={styles.visuallyHidden}>{stampSlotLabel(slot)}</span>
          <div className={styles.stampFrame}>
            <StampArt src={slot.imageId ? imageSrc(slot.imageId) : null} faded={!slot.earned} />
            {slot.chip ? <span className={styles.chip} data-tone={slot.chip.tone} aria-hidden="true">{slot.chip.label}</span> : null}
          </div>
          {slot.first ? <span className={styles.pill} aria-hidden="true" title={slot.boothName}><span className={styles.pillText}>{slot.boothName}</span></span> : null}
          {slot.hours ? (
            <span className={styles.hours} aria-hidden="true" data-booth-hours={slot.boothId}>
              <span className={styles.hoursText}>{slot.hours.segments.map((segment) => <span key={segment} className={styles.hoursPart}>{segment}</span>)}</span>
              {slot.hours.note ? <span className={styles.hoursNote}>{slot.hours.note}</span> : null}
            </span>
          ) : null}
          {slot.compact ? <span className={styles.count} aria-hidden="true">획득 {slot.compact.count} / {slot.compact.limit}</span> : null}
        </li>
      ))}
    </ul>
  );
}

export type StampDialogState = { kind: "success" | StampAlertKind; boothName: string; imageId: string | null };

const COPY = {
  success: (name: string) => ({ title: `${name} 스탬프`, body: `${name} 스탬프를 획득하셨습니다.` }),
  limit: () => ({ title: "스탬프 횟수 초과", body: "스탬프 획득 횟수를 초과하셨습니다." }),
  ended: () => ({ title: "스탬프 종료", body: "스탬프 획득 미션이 종료되었습니다." }),
} as const;

// One button, so Tab stays on 확인; Escape and 확인 close. Focus moves in on
// open and returns to whatever opened it.
export function StampDialog({ state, imageSrc, onClose, fallbackFocus }: {
  state: StampDialogState;
  imageSrc: (fileId: string) => string;
  onClose: () => void;
  // Stable places to return focus to when the opener is gone, disabled or was never focused (a full-screen
  // scanner closes before the modal opens): tried in order.
  fallbackFocus?: Array<{ current: HTMLElement | null }>;
}) {
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const fallbackRef = useRef(fallbackFocus);
  fallbackRef.current = fallbackFocus;
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    buttonRef.current?.focus();
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") { event.preventDefault(); onCloseRef.current(); }
      else if (event.key === "Tab") { event.preventDefault(); buttonRef.current?.focus(); }
    }
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      const usable = (element: HTMLElement | null) => element !== null && element !== document.body && element.isConnected &&
        !(element as HTMLButtonElement).disabled;
      const target = usable(opener) ? opener : (fallbackRef.current ?? []).map((ref) => ref.current).find(usable) ?? null;
      target?.focus();
    };
  }, []);
  const copy = state.kind === "success" ? COPY.success(state.boothName) : COPY[state.kind]();
  return (
    <div className={styles.scrim} onClick={onClose}>
      <div className={styles.dialog} role="dialog" aria-modal="true" aria-labelledby="stamp-dialog-title" aria-describedby="stamp-dialog-body"
        onClick={(event) => event.stopPropagation()}>
        <StampArt src={state.imageId ? imageSrc(state.imageId) : null} faded={state.kind === "ended"} />
        <h2 id="stamp-dialog-title" className={styles.dialogTitle}>{copy.title}</h2>
        <p id="stamp-dialog-body" className={styles.dialogBody}>{copy.body}</p>
        <button type="button" ref={buttonRef} className={styles.confirm} onClick={onClose}>확인</button>
      </div>
    </div>
  );
}

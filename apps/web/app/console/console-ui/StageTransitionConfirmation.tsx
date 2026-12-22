"use client";

import ProductButton from "../../ui/ProductButton";

import { useId, useRef, type ReactNode } from "react";
import ConsoleDialog from "./ConsoleDialog";
import { eventStageLabel } from "../../event-stage";

// One confirmation popup for settings transitions and the close-flow's archive. Callers still own permissions, prerequisites and receipts.
export default function StageTransitionConfirmation({ label, busy, disabled = false, cancelDisabled = false, retry = false, describedBy, onConfirm, onCancel, children }: {
  label: string;
  busy: boolean;
  disabled?: boolean;
  cancelDisabled?: boolean;
  retry?: boolean;
  describedBy?: string;
  onConfirm: () => void;
  onCancel: () => void;
  children?: ReactNode;
}) {
  const confirmRef = useRef<HTMLButtonElement>(null);
  const actionText = busy ? "전환 중입니다" : retry ? "같은 요청 다시 시도" : "전환";
  // Reopened 2026-11-26: every 보관 confirmation says what locks for good, wherever it is opened.
  const locks = label === eventStageLabel("ARCHIVED");
  const lockId = useId();
  return (
    <ConsoleDialog title={`「${label}」 단계로 전환할까요?`} alert busy={busy || cancelDisabled} initialFocusRef={confirmRef} onClose={onCancel}
      footer={<>
        <ProductButton type="button" className="button button-secondary" onClick={onCancel} disabled={busy || cancelDisabled}>취소</ProductButton>
        <ProductButton ref={confirmRef} type="button" className="button button-primary" onClick={onConfirm}
          onKeyDown={event => { if (event.repeat && (event.key === "Enter" || event.key === " ")) event.preventDefault(); }}
          disabled={busy || disabled} aria-describedby={[describedBy, locks ? lockId : undefined].filter(Boolean).join(" ") || undefined} aria-label={`${actionText} · ${label} 단계로`}>
          {actionText}
        </ProductButton>
      </>}>
      {locks ? <p id={lockId}><strong>보관하면 수정, 메시지 발송, 보고서 정정이 영구히 잠기며 되돌릴 수 없습니다.</strong></p> : null}
      {children}
    </ConsoleDialog>
  );
}

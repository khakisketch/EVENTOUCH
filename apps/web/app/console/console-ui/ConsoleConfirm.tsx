"use client";

import ProductButton from "../../ui/ProductButton";
import ConsoleDialog from "./ConsoleDialog";

import { useEffect, useId, useRef } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import styles from "./console-ui.module.css";

// One grammar for the commands that cannot be undone or that leave the
// product: the screen states what will happen, and the operator confirms.
// A native browser dialog loses that context on a phone and on a screen
// reader, so the console no longer uses one for these.
//
// Two presentations share the same copy, buttons and focus rules:
// - "inline" (default): a strip in place under the control that asked.
//   Stage changes, publishing, discarding unsaved input and the like.
// - "dialog": a modal dialog (ConsoleDialog: focus trap, Escape and
//   backdrop cancel, focus back to the control that opened it). Every delete
//   or permanent removal in the console uses this since the owner decision
//   of 2026-12-17 (docs/design-decisions.md, DC1); it changes the earlier
//   "confirm in place" rule for deletes only. While busy, both buttons are
//   disabled and the dialog cannot be dismissed.
//
// Dialog dismissal gates (discarding unsaved input) keep their own contract in
// ConsoleDialog/canClose and are not routed through here.
type ConsoleConfirmProps = {
  summary: ReactNode;
  // Optional extra control for the one decision the command carries (for
  // example "행사장 화면에도 표시"). It belongs between the summary and the
  // buttons so the operator decides it before confirming, not after.
  detail?: ReactNode;
  confirmLabel: string;
  // Another way to carry out the same decision, kept in the button row after the confirm.
  secondary?: ReactNode;
  cancelLabel?: string;
  busy?: boolean;
  // Visual tone of the confirming button only. The default keeps the filled
  // primary; a workspace may pass its own tokenized outline (e.g. a danger
  // outline for deletes) without changing copy, order, handlers or focus.
  confirmClassName?: string;
  // "danger" draws the confirming button as destructive and, unless
  // initialFocus says otherwise, starts on the safe choice.
  tone?: "default" | "danger";
  initialFocus?: "confirm" | "cancel";
  presentation?: "inline" | "dialog";
  // Heading of the dialog presentation (ignored inline).
  dialogTitle?: string;
  onConfirm: () => void;
  onCancel: () => void;
};

export default function ConsoleConfirm({
  summary,
  detail = null,
  confirmLabel,
  secondary = null,
  cancelLabel = "취소",
  busy = false,
  confirmClassName = "button button-primary",
  tone = "default",
  initialFocus,
  presentation = "inline",
  dialogTitle,
  onConfirm,
  onCancel,
}: ConsoleConfirmProps) {
  const confirmRef = useRef<HTMLButtonElement | null>(null);
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const summaryId = useId();
  const focusTarget = initialFocus ?? (tone === "danger" ? "cancel" : "confirm");

  const asDialog = presentation === "dialog";

  useEffect(() => {
    // The dialog presentation hands focus and its return to ConsoleDialog.
    if (asDialog) return;
    const active = document.activeElement;
    returnFocusRef.current = active instanceof HTMLElement && active !== document.body ? active : null;
    // Most reviews focus the confirming action. Discard prompts can instead
    // start on the safe choice while retaining the same return-focus behavior.
    if (focusTarget === "cancel") cancelRef.current?.focus();
    else confirmRef.current?.focus();
  }, [focusTarget, asDialog]);

  // Opening review moves focus to one of the two buttons. A held activation
  // key must not confirm or dismiss the new operation without a separate press.
  function swallowRepeat(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.repeat && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      event.stopPropagation();
    }
  }

  function cancel() {
    const trigger = returnFocusRef.current;
    onCancel();
    // An inline confirmation may disappear along with its focused cancel
    // button. Restore the initiating control only when nothing else has
    // deliberately received focus and the original control still exists.
    window.requestAnimationFrame(() => {
      if (document.activeElement === document.body && trigger?.isConnected && trigger.getClientRects().length && !trigger.matches(":disabled")) {
        trigger.focus({ preventScroll: true });
      }
    });
  }

  const confirmButton = (
      <ProductButton
        ref={confirmRef}
        type="button"
        variant={tone === "danger" ? "destructive" : undefined}
        className={confirmClassName}
        onClick={onConfirm}
        onKeyDown={swallowRepeat}
        disabled={busy}
      >
        {busy ? "처리 중…" : confirmLabel}
      </ProductButton>
  );
  const cancelButton = (
      <ProductButton ref={cancelRef} type="button" className="button button-secondary" onClick={asDialog ? onCancel : cancel} onKeyDown={swallowRepeat} disabled={busy}>
        {cancelLabel}
      </ProductButton>
  );
  // The other console dialogs put the way out first and the command last (BulkCancelDialog);
  // the inline strip keeps its order.
  const buttons = asDialog ? <>{cancelButton}{secondary}{confirmButton}</> : <>{confirmButton}{secondary}{cancelButton}</>;

  if (asDialog) {
    return (
      <ConsoleDialog
        title={dialogTitle ?? (tone === "danger" ? "삭제 확인" : "실행 확인")}
        alert
        description={<p className={styles.confirmSummary}>{summary}</p>}
        busy={busy}
        initialFocusRef={focusTarget === "cancel" ? cancelRef : confirmRef}
        onClose={onCancel}
        footer={buttons}
      >
        {detail}
      </ConsoleDialog>
    );
  }

  return (
    <div className={styles.confirmRegion} role="group" aria-label="실행 확인" aria-describedby={summaryId}>
      <p id={summaryId} className={styles.confirmSummary}>{summary}</p>
      {detail}
      <div className={styles.confirmActions}>{buttons}</div>
    </div>
  );
}

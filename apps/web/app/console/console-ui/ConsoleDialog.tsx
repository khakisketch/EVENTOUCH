"use client";

import ProductButton from "../../ui/ProductButton";

import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import type { ReactNode, RefObject } from "react";
import styles from "./console-ui.module.css";

type ConsoleDialogProps = {
  /** A node is allowed so a short heading can carry a visually hidden qualifier (the drawer's person name). */
  title: ReactNode;
  /**
   * "inspector": a nonmodal side panel on wide screens; the same content is
   * modal on phones. "drawer": always modal (focus trap, scrim), a right-edge
   * panel on wide screens and a bottom sheet on phones. "stage": a full-view
   * modal on a dark scrim for previews (the whole screen on phones). "steps":
   * the one-question popup (StepDialog), which draws its own heading with
   * `titleId` and keeps one size while its questions change; the whole screen
   * on phones.
   */
  presentation?: "modal" | "inspector" | "drawer" | "stage" | "steps";
  /** A confirmation that interrupts to ask before a destructive command (ConsoleConfirm) is an alertdialog. */
  alert?: boolean;
  titleId?: string;
  description?: ReactNode;
  /** Stable id for the description wrapper; defaults to `${headingId}-description`. */
  descriptionId?: string;
  onClose: () => void;
  /** While busy, Escape and backdrop clicks do not close the dialog. */
  busy?: boolean;
  /**
   * Synchronous dismissal gate consulted by the central Escape and backdrop
   * paths before `onClose`. Return false to keep the dialog mounted for
   * in-flight submit refs or dirty-form confirmation. Absent keeps the
   * existing default: closable whenever not busy. A caller Cancel button
   * should consult the same predicate, e.g.
   * `if (!busy && (!canClose || canClose())) onClose()`.
   */
  canClose?: () => boolean;
  initialFocusRef?: RefObject<HTMLElement | null>;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
  /**
   * Opt-in sticky chrome for long forms (event create/duplicate). When true
   * the title row (with an explicit header close using the same
   * busy/canClose gate as Escape/backdrop) sticks to the top and the footer
   * sticks to the bottom of the shared `.dialog` scroller via inline token
   * styles. Default false keeps every existing caller byte-identical.
   */
  stickyChrome?: boolean;
  /** Visible header-close label; defaults to "닫기". */
  closeLabel?: string;
};

const FOCUSABLE_SELECTOR =
  'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], details > summary:first-of-type, [tabindex]:not([tabindex="-1"])';

function isVisible(element: HTMLElement): boolean {
  // A closed disclosure can still report client rects for its hidden fields.
  for (let closed = element.closest("details:not([open])"); closed; closed = closed.parentElement?.closest("details:not([open])") ?? null) {
    if (!closed.querySelector(":scope > summary:first-of-type")?.contains(element)) return false;
  }
  return element.getClientRects().length > 0;
}

// `[tabindex]` also matches a disabled control that carries tabindex="0" (the segmented radios), and
// an inert subtree (the read-only phone preview) is never reachable; neither can take focus, so a
// trap that counted them as the first or last stop would swallow Tab and the initial focus.
function tabStops(dialog: HTMLElement): HTMLElement[] {
  return Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
    .filter((item) => item.tabIndex >= 0 && !item.matches(":disabled") && !item.closest("[inert]") && isVisible(item));
}

function subscribeWideViewport(onChange: () => void) {
  const media = window.matchMedia("(min-width: 1200px)");
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}
function wideViewportSnapshot() { return window.matchMedia("(min-width: 1200px)").matches; }

/**
 * Module-level modal stack: every mounted modal dialog registers here and
 * only the topmost entry owns the shared Escape/Tab listener and the body
 * scroll lock. Docked inspector panels are nonmodal and never join.
 */
type ModalStackEntry = {
  dialog: HTMLDivElement | null;
  /**
   * Body overflow saved by the outermost dialog only; inner entries carry
   * null and never touch the lock on their way out, in any close order.
   */
  restoreOverflow: string | null;
  /**
   * Where focus goes when this dialog leaves while a dialog above it is still
   * mounted (both closing in one commit): the lower dialog hands its opener up
   * so the survivor can restore it when its own return target is gone.
   */
  inheritedFocus: HTMLElement | null;
  /** Paint level above the shared backdrop's own z-index; 0 for the outermost dialog. */
  level: number;
};
// `.dialog-backdrop` in globals.css.
const BACKDROP_Z_INDEX = 60;
const modalDialogStack: ModalStackEntry[] = [];
/** 열려 있는 「하나씩 묻기」 창의 수. 다음 질문이 다른 컴포넌트여도 같은 창이 이어지는 것처럼 보이게 한다. */
let openStepDialogs = 0;

function isModalStackTop(entry: ModalStackEntry): boolean {
  return modalDialogStack.length > 0 && modalDialogStack[modalDialogStack.length - 1] === entry;
}

/**
 * Shared modal shell for console management dialogs. The caller mounts it
 * conditionally and owns all form state, writes, idempotency keys and
 * destructive confirmations; this component owns only the chrome: trapped
 * Tab across actually visible controls, initial focus, Escape/backdrop
 * close (disabled while `busy`, gated by `canClose`), body scroll lock
 * and restoring the previously focused element when it is still connected.
 *
 * Overlapping modals coordinate through a module-level stack: only the
 * topmost entry owns the shared Escape/Tab listener and the body scroll
 * lock, and entries unwind in reverse mount order, so a lower dialog never
 * closes, traps or unlocks beneath the dialog above it.
 *
 * Visuals reuse the shared dialog tokens; no new modal dependency.
 */
export default function ConsoleDialog({
  title,
  presentation = "modal",
  alert = false,
  titleId,
  description,
  descriptionId,
  onClose,
  busy = false,
  canClose,
  initialFocusRef,
  children,
  footer,
  wide = false,
  stickyChrome = false,
  closeLabel = "닫기",
}: ConsoleDialogProps) {
  const wideViewport = useSyncExternalStore(subscribeWideViewport, wideViewportSnapshot, () => false);
  const docked = presentation === "inspector" && wideViewport;
  const drawer = presentation === "drawer";
  const stage = presentation === "stage";
  const steps = presentation === "steps";
  // 앞 질문의 창이 아직 떠 있을 때 그려지면 새로 뜨는 움직임을 다시 보이지 않는다(질문마다 배경이 깜박이지 않게).
  const [continued] = useState(() => steps && openStepDialogs > 0);
  useLayoutEffect(() => {
    if (!steps) return;
    openStepDialogs += 1;
    return () => { openStepDialogs -= 1; };
  }, [steps]);
  const fallbackId = useId();
  const headingId = titleId ?? `console-dialog-${fallbackId}`;
  const descriptionElementId = descriptionId ?? `${headingId}-description`;
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const busyRef = useRef(busy);
  busyRef.current = busy;
  const canCloseRef = useRef(canClose);
  canCloseRef.current = canClose;
  const initialFocusRefHolder = useRef(initialFocusRef);
  initialFocusRefHolder.current = initialFocusRef;

  // Stack registration for the modal presentations: only the topmost modal
  // dialog answers Escape, Tab and backdrop. Docked inspectors are nonmodal
  // and never join, so their ref stays null and the gate below passes.
  const stackEntryRef = useRef<ModalStackEntry | null>(null);

  function requestClose() {
    if (busyRef.current) return;
    if (canCloseRef.current && !canCloseRef.current()) return;
    // A dialog covered by another modal dialog never closes beneath it:
    // Escape, backdrop and header-close all route through this one path.
    const covered = stackEntryRef.current;
    if (covered !== null && !isModalStackTop(covered)) return;
    onCloseRef.current();
  }
  const requestCloseRef = useRef(requestClose);
  requestCloseRef.current = requestClose;

  // The shared shell keeps the literal role="dialog" that the source contracts pin; a confirmation
  // promotes itself to alertdialog before paint.
  useLayoutEffect(() => {
    if (alert) dialogRef.current?.setAttribute("role", "alertdialog");
  }, [alert]);

  useEffect(() => {
    const dialog = dialogRef.current;
    const previouslyFocused = document.activeElement as HTMLElement | null;

    const focusInitial = () => {
      const requested = initialFocusRefHolder.current?.current;
      const usableRequested =
        requested &&
        dialog?.contains(requested) &&
        isVisible(requested) &&
        !requested.matches(":disabled")
          ? requested
          : null;
      const initialTarget = usableRequested ?? (dialog ? tabStops(dialog)[0] ?? dialog : null);
      if (initialTarget && isVisible(initialTarget)) {
        initialTarget.focus();
      } else {
        dialog?.focus();
      }
    };

    if (docked) {
      // A docked inspector is nonmodal: no scroll lock, no stack entry, no Tab trap.
      // It takes focus when it opens and answers Escape only while focus is inside it.
      stackEntryRef.current = null;
      focusInitial();
      const onDockedKeyDown = (event: KeyboardEvent) => {
        if (event.key !== "Escape" || modalDialogStack.length > 0 || !dialog?.contains(document.activeElement)) return;
        event.preventDefault();
        requestCloseRef.current();
      };
      document.addEventListener("keydown", onDockedKeyDown);
      return () => {
        document.removeEventListener("keydown", onDockedKeyDown);
        if (previouslyFocused && previouslyFocused.isConnected && (dialog?.contains(document.activeElement) || document.activeElement === document.body)) {
          previouslyFocused.focus();
        }
      };
    }

    // Register on the modal stack before locking: only the topmost dialog
    // owns the shared Escape/Tab listener, and the body stays locked while
    // any modal dialog is open. The entry is removed on unmount wherever it
    // sits, so dialogs closing out of order never disturb the routing of
    // the dialogs still open; the saved page value restores only once the
    // last modal dialog leaves.
    const entry: ModalStackEntry = {
      dialog,
      restoreOverflow: modalDialogStack.length === 0 ? document.body.style.overflow : null,
      inheritedFocus: null,
      level: modalDialogStack.length === 0 ? 0 : modalDialogStack[modalDialogStack.length - 1].level + 1,
    };
    // Backdrops share one z-index, so a confirmation rendered earlier in the page than the sheet that
    // asked for it would open behind that sheet: the dialog opened last always paints on top.
    if (entry.level > 0 && dialog?.parentElement) dialog.parentElement.style.zIndex = String(BACKDROP_Z_INDEX + entry.level);
    // A modal inside a closed <details> is invisible and has no tab stops, yet it locks the page.
    // Callers must mount it outside any collapsible container.
    if (process.env.NODE_ENV !== "production" && dialog?.closest("details:not([open])")) {
      console.error("ConsoleDialog is mounted inside a closed <details>: render it outside the collapsible container.");
    }
    stackEntryRef.current = entry;
    modalDialogStack.push(entry);
    document.body.style.overflow = "hidden";

    focusInitial();

    const onKeyDown = (event: KeyboardEvent) => {
      // A covered dialog never answers Escape or Tab while another modal
      // dialog is above it.
      if (!isModalStackTop(entry)) return;
      if (event.key === "Escape") {
        event.preventDefault();
        requestCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const dialog = entry.dialog;
      if (!dialog) return;
      const items = tabStops(dialog);
      if (!items.length) {
        // No tabbable controls: hold focus on the container so Tab can
        // never reach the page behind the dialog.
        event.preventDefault();
        dialog.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      // Focus on the container itself or anywhere outside the dialog wraps
      // too; otherwise the container's own next Tab escapes behind the page.
      const outside = active === dialog || !(active instanceof Node && dialog.contains(active));
      if (event.shiftKey && (active === first || outside)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || outside)) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      const index = modalDialogStack.indexOf(entry);
      if (index !== -1) modalDialogStack.splice(index, 1);
      if (stackEntryRef.current === entry) stackEntryRef.current = null;
      // Removed from underneath another dialog: pass our opener up so it is not lost.
      if (index !== -1 && index < modalDialogStack.length && !modalDialogStack[index].inheritedFocus) {
        modalDialogStack[index].inheritedFocus = entry.inheritedFocus ?? previouslyFocused;
      }
      // The outer dialog may leave first: hand its saved page value to a survivor.
      if (entry.restoreOverflow !== null && modalDialogStack.length > 0) modalDialogStack[0].restoreOverflow = entry.restoreOverflow;
      const previousOverflow = entry.restoreOverflow ?? "";
      // Each mount saves its own previous value and only the last remaining
      // entry restores it, so nested dialogs unwind without unlocking the
      // outer lock early; the survivors reassert the lock after the splice.
      if (modalDialogStack.length === 0) {
        document.body.style.overflow = previousOverflow;
      } else {
        document.body.style.overflow = "hidden";
      }
      // Only the dialog that still owns the top restores focus on its own
      // unmount; a dialog removed from underneath leaves focus with the
      // dialog above it instead of yanking it back to the page behind.
      if (index === modalDialogStack.length) {
        const target = previouslyFocused && previouslyFocused.isConnected ? previouslyFocused : entry.inheritedFocus;
        if (target && target.isConnected) target.focus();
      }
    };
  }, [docked]);

  return (
    <div
      className={docked ? styles.inspectorHost : drawer ? `dialog-backdrop ${styles.drawerBackdrop}` : stage ? `dialog-backdrop ${styles.stageBackdrop}` : steps ? `dialog-backdrop ${styles.stepsBackdrop}` : "dialog-backdrop"}
      data-continued={continued || undefined}
      onClick={(event) => {
        if (!docked && event.target === event.currentTarget) requestClose();
      }}
    >
      <div
        ref={dialogRef}
        className={docked ? styles.inspectorPanel : drawer ? `dialog ${styles.drawerPanel}` : stage ? `dialog ${styles.stagePanel}` : steps ? `dialog ${styles.stepsPanel}${wide ? ` ${styles.stepsWide}` : ""}` : wide ? `dialog ${styles.dialogWide}` : "dialog"}
        data-framed={drawer && !stickyChrome ? true : undefined}
        role="dialog"
        aria-modal={docked ? undefined : true}
        aria-labelledby={headingId}
        aria-describedby={description || (steps && descriptionId) ? descriptionElementId : undefined}
        tabIndex={-1}
      >
        {steps ? null : stickyChrome ? (
          <div
            style={{
              position: "sticky",
              top: "calc(var(--s5) * -1)",
              zIndex: 2,
              margin: "calc(var(--s5) * -1) calc(var(--s5) * -1) 0",
              padding: "var(--s5) clamp(var(--s3), 4vw, var(--s5)) var(--s3)",
              background: "var(--paper)",
              borderBottom: "1px solid var(--line)",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "var(--s3)",
            }}
          >
            <h2 id={headingId} style={{ margin: 0 }}>{title}</h2>
            <ProductButton
              type="button"
              className="button button-secondary"
              style={{ flex: "none" }}
              onClick={() => requestClose()}
              disabled={busy}
            >
              {closeLabel}
            </ProductButton>
          </div>
        ) : (
          <h2 id={headingId}>{title}</h2>
        )}
        {description ? <div className={styles.dialogDescription} id={descriptionElementId}>{description}</div> : null}
        {children}
        {footer ? (
          stickyChrome ? (
            <div
              className="dialog-actions"
              style={{
                position: "sticky",
                bottom: "calc(var(--s5) * -1)",
                zIndex: 2,
                margin: "0 calc(var(--s5) * -1) calc(var(--s5) * -1)",
                padding: "var(--s3) clamp(var(--s3), 4vw, var(--s5)) var(--s5)",
                background: "var(--paper)",
                borderTop: "1px solid var(--line)",
              }}
            >
              {footer}
            </div>
          ) : (
            <div className="dialog-actions">{footer}</div>
          )
        ) : null}
      </div>
    </div>
  );
}

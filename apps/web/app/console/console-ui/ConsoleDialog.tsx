"use client";


import { createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { MouseEvent, ReactNode, RefObject } from "react";
import { BackIcon, XIcon } from "./ConsoleIcons";
import styles from "./console-ui.module.css";

/**
 * 작업 중인 조직이 바뀌어 화면이 잠겼는지. 열려 있던 창이 그 안내와 되돌리는 버튼을 덮지 않도록 잠긴 동안에는 감추고,
 * 풀리면 쓰던 그대로 다시 보인다.
 */
export const DialogsHeldContext = createContext(false);

type ConsoleDialogProps = {
  /** A node is allowed so a short heading can carry a visually hidden qualifier (the participant's name). */
  title: ReactNode;
  /**
   * Every window is a centred popup (owner 2026-12-28: no side panels).
   * Without this the window is the ordinary one: title, ✕ and buttons stay
   * while the body scrolls, in one width (`wide` for a preview or a table
   * beside the form).
   * "stage": a full-view modal on a dark scrim for previews (the whole screen
   * on phones). "steps": the one-question popup (StepDialog), which draws its
   * own heading with `titleId` and keeps one size while its questions change;
   * the whole screen on phones.
   */
  presentation?: "stage" | "steps";
  /** A confirmation that interrupts to ask before a destructive command (ConsoleConfirm) is an alertdialog. */
  alert?: boolean;
  titleId?: string;
  description?: ReactNode;
  /** Stable id for the description wrapper; defaults to `${headingId}-description`. */
  descriptionId?: string;
  onClose: () => void;
  /** 앞에서 하나를 묻고 이어서 뜬 보통 창: 제목 앞의 ‹로 그 질문으로 돌아간다. */
  onBack?: () => void;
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
  /** What this window shows now (the question of a StepDialog). When it changes, the second half of a double press is dropped. */
  shows?: string;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
};

/**
 * 잇달아 두 번 누른 것의 둘째 누름은 방금 열린 창이나 바뀐 질문을 보고 누른 것이 아니다: 보내기·지우기가 보이기도 전에 눌리거나
 * 창이 열리자마자 닫히지 않게 버린다. 마우스는 몇 번째 누름인지 브라우저가 세어 주고(detail), 손가락은 세어 주지 않아 시간만 본다.
 * 같은 질문에서도 버튼이 사라지면 다른 버튼이 그 자리로 온다(「1명 빼기」 → 「보내기」): 같은 자리를 잇달아 눌렀는데 처음과 다른 것이면 버린다.
 */
const SECOND_CLICK_MS = 500;
const SECOND_TAP_MS = 350;
/** 이 안이면 같은 자리다. 누르는 것끼리는 44px 넘게 떨어져 있다. */
const SAME_PLACE_PX = 24;

/** 눌린 것. 이름표(label)를 누르면 브라우저가 그 칸도 누르므로 둘을 하나로 본다. */
const pressedOn = (target: Element): Element | null => target.closest("label")?.control ?? target.closest("button, a, input, select, textarea");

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

/**
 * Module-level modal stack: every mounted modal dialog registers here and
 * only the topmost entry owns the shared Escape/Tab listener and the body
 * scroll lock.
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

/** 창을 연 단추. 창이 떠 있는 동안 새로 그려졌으면(화면 폭이 바뀌어 단추가 사라졌다 돌아온 때) 같은 id의 단추로 돌아간다. */
function stillThere(opener: HTMLElement | null | undefined): HTMLElement | null {
  if (!opener) return null;
  return opener.isConnected ? opener : opener.id ? document.getElementById(opener.id) : null;
}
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
  presentation,
  alert = false,
  titleId,
  description,
  descriptionId,
  onClose,
  onBack,
  busy = false,
  canClose,
  initialFocusRef,
  shows,
  children,
  footer,
  wide = false,
}: ConsoleDialogProps) {
  const stage = presentation === "stage";
  const steps = presentation === "steps";
  /** 제목 줄(오른쪽 위 ✕)과 아래 단추 줄이 늘 보이는 보통 창. */
  const framed = !stage && !steps;
  // 앞 질문의 창이 아직 떠 있을 때 그려지면 새로 뜨는 움직임을 다시 보이지 않는다(질문마다 배경이 깜박이지 않게).
  const inSteps = steps || onBack !== undefined;
  const [continued] = useState(() => inSteps && openStepDialogs > 0);
  useLayoutEffect(() => {
    if (!inSteps) return;
    openStepDialogs += 1;
    return () => { openStepDialogs -= 1; };
  }, [inSteps]);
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
  const held = useContext(DialogsHeldContext);
  const heldRef = useRef(held);
  heldRef.current = held;

  // Stack registration: only the topmost dialog answers Escape, Tab and backdrop.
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

  const drawnAt = useRef(0);
  const pressed = useRef<{ at: number; x: number; y: number; on: Element | null }>({ at: -Infinity, x: 0, y: 0, on: null });
  const tapping = useRef(false);
  useLayoutEffect(() => { drawnAt.current = performance.now(); }, [shows]);
  function dropSecondPress(event: MouseEvent<HTMLDivElement>) {
    // 자판으로 누른 것은 detail이 0이다: 새 질문에서 초점이 옮겨 가 있어 버릴 것이 없다.
    const limit = event.detail > 1 ? SECOND_CLICK_MS : event.detail === 1 && tapping.current ? SECOND_TAP_MS : 0;
    const now = performance.now(), before = pressed.current, on = pressedOn(event.target as Element);
    const slid = now - before.at < limit && on !== before.on && Math.hypot(event.clientX - before.x, event.clientY - before.y) < SAME_PLACE_PX;
    if (now - drawnAt.current >= limit && !slid) { pressed.current = { at: now, x: event.clientX, y: event.clientY, on }; return; }
    event.preventDefault();
    event.stopPropagation();
  }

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
      const stops = dialog ? tabStops(dialog) : [];
      const initialTarget = usableRequested ?? stops.find((item) => !item.hasAttribute("data-dialog-close")) ?? stops[0] ?? dialog;
      if (initialTarget && isVisible(initialTarget)) {
        initialTarget.focus();
      } else {
        dialog?.focus();
      }
    };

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
      // dialog is above it, and a held one leaves the keyboard to the page.
      if (heldRef.current || !isModalStackTop(entry)) return;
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
        (stillThere(previouslyFocused) ?? stillThere(entry.inheritedFocus))?.focus();
      }
    };
  }, []);

  // 감춘 동안에는 뒤 화면을 굴리고 누를 수 있어야 한다. 다시 보일 때 맨 위 창이 초점을 돌려받는다.
  useEffect(() => {
    if (!held) return;
    document.body.style.overflow = modalDialogStack[0]?.restoreOverflow ?? "";
    return () => {
      if (!modalDialogStack.length) return;
      document.body.style.overflow = "hidden";
      if (stackEntryRef.current && isModalStackTop(stackEntryRef.current)) dialogRef.current?.focus();
    };
  }, [held]);

  return (
    <div
      hidden={held}
      className={stage ? `dialog-backdrop ${styles.stageBackdrop}` : steps ? `dialog-backdrop ${styles.stepsBackdrop}` : `dialog-backdrop ${styles.framedBackdrop}`}
      data-continued={continued || undefined}
      onPointerDownCapture={(event) => { tapping.current = event.pointerType === "touch"; }}
      onClickCapture={dropSecondPress}
      onClick={(event) => {
        if (event.target === event.currentTarget) requestClose();
      }}
    >
      <div
        ref={dialogRef}
        className={["dialog", stage ? styles.stagePanel : steps ? styles.stepsPanel : styles.framedPanel, steps && wide ? styles.stepsWide : "", framed && wide ? styles.dialogWide : ""].filter(Boolean).join(" ")}
        role="dialog"
        aria-modal={true}
        aria-labelledby={headingId}
        aria-describedby={description || (steps && descriptionId) ? descriptionElementId : undefined}
        tabIndex={-1}
      >
        {framed ? (
          <div className={styles.dialogTop}>
            {onBack ? <button type="button" className={`${styles.dialogClose} ${styles.dialogBack}`} aria-label="이전 질문" onClick={onBack} disabled={busy}><BackIcon /></button> : null}
            <h2 id={headingId}>{title}</h2>
            <button type="button" className={styles.dialogClose} aria-label="닫기" data-dialog-close="" onClick={() => requestClose()} disabled={busy}><XIcon /></button>
          </div>
        ) : steps ? null : <h2 id={headingId}>{title}</h2>}
        {description ? <div className={styles.dialogDescription} id={descriptionElementId}>{description}</div> : null}
        {children}
        {footer ? <div className="dialog-actions">{footer}</div> : null}
      </div>
    </div>
  );
}

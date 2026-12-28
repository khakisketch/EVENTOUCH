"use client";

import { useEffect, useRef } from "react";

const ADVANCE_KEYS = ["ArrowRight", " ", "Spacebar", "PageDown", "Enter"];

function typingTarget(target: EventTarget | null, key: string): boolean {
  const element = target instanceof HTMLElement ? target : null;
  if (!element) return false;
  if (element.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(element.tagName)) return true;
  // A focused button/link already activates itself with Enter or Space: pressing it here would fire twice.
  return (key === "Enter" || key === " ") && ["BUTTON", "A", "SUMMARY"].includes(element.tagName);
}

// The console shell always holds a hidden role=dialog (the operator menu): only a dialog that is really shown blocks the keys.
function openDialog(): boolean {
  return Array.from(document.querySelectorAll<HTMLElement>("dialog[open], [role=dialog]:not([hidden])")).some(
    (element) => element.getAttribute("aria-hidden") !== "true" && !element.closest("[hidden], [inert]") && element.getClientRects().length > 0
  );
}

/**
 * Keyboard / presenter-clicker advance (Right arrow, Space, Page Down, Enter) shared by the quiz run and the
 * lucky-number reveal. Ignores key auto-repeat, modified keys, text fields and open dialogs; the caller
 * guards against double sends. `advance` may change on every render. `inDialog`: the caller is itself the open
 * popup (이벤트 진행), so an open dialog is no reason to stay silent.
 */
export function useAdvanceKeys(active: boolean, advance: () => void, inDialog = false) {
  const advanceRef = useRef(advance);
  advanceRef.current = advance;
  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      if (!ADVANCE_KEYS.includes(event.key)) return;
      if (typingTarget(event.target, event.key) || (!inDialog && openDialog())) return;
      event.preventDefault();
      advanceRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, inDialog]);
}

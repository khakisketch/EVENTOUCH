import { useEffect, useRef } from "react";

// 노트북 데스크 단축키 (UX 개선 11호, owner 2026-11-29). A USB scanner types the ticket as fast letter keys and ends
// with Enter, so no letter, digit or symbol key is ever a shortcut. Only F2, F3, Enter and the up/down arrows are
// (Esc already closes the open sheet). Typing in any field switches every shortcut off, an open dialog does too,
// and Enter or an arrow right after typed characters is treated as the scanner's own ending, never as a command.
export type DeskKeyName = "F2" | "F3" | "Enter" | "ArrowUp" | "ArrowDown";
export type DeskKeyContext = {
  /** Focus is in a field that takes text. */
  editing: boolean;
  /** Focus is on something that already acts on Enter or the arrows (a button, a link, a list). */
  control: boolean;
  /** A modal dialog or sheet is open. */
  modal: boolean;
  repeat: boolean;
  modifier: boolean;
  /** Milliseconds since the last printable key. */
  sinceGlyphMs: number;
};

export const SCANNER_BURST_MS = 1000;

export function deskShortcut(key: string, context: DeskKeyContext): DeskKeyName | null {
  if (context.repeat || context.modifier || context.editing || context.modal) return null;
  if (key === "F2" || key === "F3") return key;
  if (key !== "Enter" && key !== "ArrowUp" && key !== "ArrowDown") return null;
  if (context.control || context.sinceGlyphMs < SCANNER_BURST_MS) return null;
  return key;
}

const FIELD = "input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]), textarea, select, [contenteditable=''], [contenteditable='true']";
const CONTROL = "button, a[href], summary, input[type=checkbox], input[type=radio], input[type=button], input[type=submit], [role=switch], [role=tab], [role=option], [role=menuitem]";

export function useDeskShortcuts(enabled: boolean, handlers: Partial<Record<DeskKeyName, () => void>>) {
  const latest = useRef(handlers);
  latest.current = handlers;
  useEffect(() => {
    if (!enabled) return;
    let lastGlyph = -Infinity;
    const onKey = (event: KeyboardEvent) => {
      if (event.key.length === 1) lastGlyph = event.timeStamp;
      if (event.defaultPrevented) return;
      const target = event.target instanceof Element ? event.target : null;
      const action = deskShortcut(event.key, {
        editing: Boolean(target?.closest(FIELD)),
        control: Boolean(target?.closest(CONTROL)),
        modal: Boolean(document.querySelector("[aria-modal='true']")),
        repeat: event.repeat,
        modifier: event.ctrlKey || event.metaKey || event.altKey,
        sinceGlyphMs: event.timeStamp - lastGlyph,
      });
      const run = action ? latest.current[action] : undefined;
      if (!run) return;
      event.preventDefault();
      run();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled]);
}

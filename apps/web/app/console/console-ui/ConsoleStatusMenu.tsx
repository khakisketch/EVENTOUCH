"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import Link from "next/link";
import styles from "./console-status-menu.module.css";

export type StatusMenuItem = {
  key: string;
  href: string;
  label: string;
  /** One quiet line under the label: what happens on the next screen. */
  hint?: string;
};

type ConsoleStatusMenuProps = {
  /** What the trigger is called for assistive tech, read after the visible pill ("단계 메뉴"). */
  menuLabel: string;
  /** The visible pill (a StatusPill or the quiet intake text); the chevron is added here. */
  trigger: ReactNode;
  title: string;
  /** Short plain lines: what this state means and what the next move changes. */
  lines: string[];
  /** A guard that blocks the next move, with its reason; shown before the items. */
  guard?: string;
  /** Empty when the viewer may read the state but has no move of their own: the popover then only explains. */
  items: StatusMenuItem[];
  /** Hook for tests and scripts: `data-status-menu="stage" | "intake"`. */
  kind: string;
};

/**
 * A status pill that opens a small menu (the APG menu-button pattern, the same keys as the 참가자 화면 ⋯ menu):
 * Enter/Space/click open it on the first item, ArrowDown/ArrowUp on the closed trigger open it on the first/last
 * item, Arrow/Home/End move between items, Esc closes and returns focus to the trigger, Tab and an outside click
 * close it. A state without any next move should render the plain pill instead of this component.
 * The items are links: the writes (confirm steps, receipts, recovery) stay where they live.
 */
export default function ConsoleStatusMenu({ menuLabel, trigger, title, lines, guard, items, kind }: ConsoleStatusMenuProps) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const startAtRef = useRef<"first" | "last">("first");
  const menuId = useId();
  const triggerId = useId();
  const describedId = useId();
  const guardId = `${describedId}-guard`;
  const lineId = (index: number) => `${describedId}-line-${index}`;
  const hasItems = items.length > 0;
  // Read with the menu: its title, what each state means and the guard that blocks the move.
  const describedBy = [describedId, ...lines.map((_, index) => lineId(index)), ...(guard ? [guardId] : [])].join(" ");

  const enabled = () => Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
  const close = (restoreFocus: boolean) => {
    setOpen(false);
    if (restoreFocus) triggerRef.current?.focus();
  };

  // Keep the popover inside the viewport: a pill that sits right of the page edge on a phone shifts it left.
  useLayoutEffect(() => {
    const popover = popoverRef.current;
    if (!open || !popover) return;
    popover.style.transform = "";
    const rect = popover.getBoundingClientRect();
    const overflow = rect.right - (window.innerWidth - 8);
    if (overflow > 0) popover.style.transform = `translateX(${-Math.ceil(overflow)}px)`;
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const list = enabled();
    (list[startAtRef.current === "last" ? list.length - 1 : 0] ?? menuRef.current)?.focus();
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !wrapRef.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, [open]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!open) {
      if ((event.key === "ArrowDown" || event.key === "ArrowUp") && event.target === triggerRef.current) {
        event.preventDefault();
        startAtRef.current = event.key === "ArrowUp" ? "last" : "first";
        setOpen(true);
      }
      return;
    }
    // Focus goes back to the trigger first and the browser's own Tab then moves on from there, so focus can never
    // fall to the start of the document when the popover unmounts.
    if (event.key === "Tab") { close(true); return; }
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close(true);
      return;
    }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const list = enabled();
    if (!list.length) return;
    const current = list.indexOf(document.activeElement as HTMLElement);
    let next = 0;
    if (event.key === "ArrowDown") next = current < 0 ? 0 : (current + 1) % list.length;
    else if (event.key === "ArrowUp") next = current <= 0 ? list.length - 1 : current - 1;
    else if (event.key === "End") next = list.length - 1;
    list[next].focus();
  }

  return (
    <div className={styles.wrap} ref={wrapRef} onKeyDown={onKeyDown} data-status-menu={kind}>
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        className={styles.trigger}
        aria-haspopup={hasItems ? "menu" : "dialog"}
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => {
          if (open) { close(true); return; }
          startAtRef.current = "first";
          setOpen(true);
        }}
      >
        {trigger}
        <span className="sr-only">, {menuLabel}</span>
        <span aria-hidden="true" className={styles.chevron} />
      </button>
      {open ? (
        <div className={styles.popover} ref={popoverRef}>
          <p className={styles.title} id={describedId}>{title}</p>
          {lines.map((line, index) => <p key={line} id={lineId(index)} className={styles.line}>{line}</p>)}
          {guard ? <p className={styles.guard} id={guardId} role="note">{guard}</p> : null}
          <div className={styles.menu} id={menuId} role={hasItems ? "menu" : "group"} aria-labelledby={triggerId} aria-describedby={describedBy} ref={menuRef} tabIndex={-1}>
            {items.map((item) => (
              <Link
                key={item.key}
                href={item.href}
                role="menuitem"
                tabIndex={-1}
                className={styles.item}
                onClick={() => setOpen(false)}
              >
                <span className={styles.itemLabel}>{item.label}</span>
                {item.hint ? <span className={styles.itemHint}>{item.hint}</span> : null}
              </Link>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

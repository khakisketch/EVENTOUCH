"use client";

// 참가자 상세 시트의 「더 보기」 메뉴 (2026-11-28 결정). 드물게 쓰는 작업을 접어 둔다.
// 열면 첫 항목으로 포커스, 방향키·Home·End로 이동, Esc·Tab·바깥 클릭으로 닫힘,
// 닫히면 (바깥 클릭을 뺀) 트리거로 포커스가 돌아온다. 아래 공간이 모자라면 위로 펼친다.
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import ProductButton from "../../../../ui/ProductButton";
import { MoreIcon } from "../../../console-ui/ConsoleIcons";
import styles from "./participants.module.css";

export type SheetMenuItem = { key: string; label: string; disabled?: boolean; onSelect: () => void };

// 본문 경계를 모를 때(다른 화면) 시트 맨 위 줄이 메뉴를 가리는 만큼(px).
const TOP_CLEARANCE = 56;
const MENU_GAP = 8;

export default function SheetMoreMenu({ items, restoreFocus = false }: { items: SheetMenuItem[]; /** 이 메뉴의 항목이 연 대화상자가 막 닫혀 시트가 돌아왔다: 트리거로 초점을 돌린다. */ restoreFocus?: boolean }) {
  const [open, setOpen] = useState(false);
  const [placement, setPlacement] = useState<"bottom" | "top">("bottom");
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const triggerId = useId();

  useEffect(() => {
    if (!restoreFocus) return;
    const frame = window.requestAnimationFrame(() => triggerRef.current?.focus({ preventScroll: true }));
    return () => window.cancelAnimationFrame(frame);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function enabledItems(): HTMLButtonElement[] {
    return Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? []);
  }

  function close(restoreFocus: boolean) {
    setOpen(false);
    if (restoreFocus) triggerRef.current?.focus();
  }

  useLayoutEffect(() => {
    if (!open) return;
    const trigger = triggerRef.current;
    const menu = menuRef.current;
    if (!trigger || !menu) return;
    const dialog = trigger.closest<HTMLElement>('[role="dialog"]');
    const footer = dialog?.querySelector<HTMLElement>(":scope > .dialog-actions");
    // 메뉴가 스크롤 본문 안에서 펼쳐지므로 본문의 위·아래 경계가 한계다(머리·이전/다음 줄과 푸터는 본문 밖이다).
    const body = trigger.closest<HTMLElement>("[data-sheet-body]");
    const rect = trigger.getBoundingClientRect();
    const bottomLimit = body ? body.getBoundingClientRect().bottom : footer ? footer.getBoundingClientRect().top : window.innerHeight;
    const topLimit = body ? body.getBoundingClientRect().top : (dialog ? Math.max(0, dialog.getBoundingClientRect().top) : 0) + TOP_CLEARANCE;
    const below = bottomLimit - rect.bottom;
    const above = rect.top - topLimit;
    const need = menu.offsetHeight + MENU_GAP;
    setPlacement(below < need && above > below ? "top" : "bottom");
    (enabledItems()[0] ?? menu).focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !wrapRef.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, [open]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!open) return;
    if (event.key === "Tab") {
      close(true);
      return;
    }
    if (event.key === "Escape") {
      // 시트 전체가 닫히지 않도록 여기서 멈춘다. Next.js는 React 이벤트를 document에 붙이므로
      // ConsoleDialog의 document keydown 리스너와 같은 자리다. stopPropagation 으로는 막히지 않아
      // (React 리스너가 먼저 등록돼 먼저 실행되는 점을 이용해) 즉시 전파 중단으로 막는다.
      event.preventDefault();
      event.stopPropagation();
      event.nativeEvent.stopImmediatePropagation();
      close(true);
      return;
    }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    // 열려 있는 동안의 방향키는 참가자 이동이 아니라 메뉴 이동이다.
    event.preventDefault();
    event.stopPropagation();
    const list = enabledItems();
    if (!list.length) return;
    const current = list.indexOf(document.activeElement as HTMLButtonElement);
    let next = 0;
    if (event.key === "ArrowDown") next = current < 0 ? 0 : (current + 1) % list.length;
    else if (event.key === "ArrowUp") next = current <= 0 ? list.length - 1 : current - 1;
    else if (event.key === "End") next = list.length - 1;
    list[next].focus();
  }

  return (
    <div className={styles.moreMenu} ref={wrapRef} onKeyDown={onKeyDown}>
      <ProductButton ref={triggerRef} id={triggerId} type="button" variant="ghost" aria-haspopup="menu" aria-expanded={open}
        aria-controls={open ? menuId : undefined} endContent={<MoreIcon />}
        onClick={() => (open ? close(true) : setOpen(true))}>더 보기</ProductButton>
      {open ? (
        <div className={styles.moreMenuList} id={menuId} role="menu" aria-labelledby={triggerId} data-placement={placement} ref={menuRef} tabIndex={-1}>
          {items.map((item) => (
            <button key={item.key} type="button" role="menuitem" tabIndex={-1} className={styles.moreMenuItem} disabled={item.disabled}
              onClick={() => {
                close(true);
                item.onSelect();
              }}>{item.label}</button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from "react";
import { fillsSlide, moveRect, resizeRect, type Handle, type Rect } from "../../../../../lib/report-slide-model.cjs";
import type { ReportElement, ReportSlide } from "../../../../../lib/report-slides.cjs";

// 슬라이드 위 요소를 끌어 옮기고 크기를 바꾸는 손동작: 사진 보고서 편집기와 전광판 장면 편집기가 같이 쓴다.

export const DRAG_THRESHOLD = 3;

/** 누른 곳에서 얼마나 움직였는지(화면 px) 손을 뗄 때까지 알린다. 누르기만 한 떨림(3px 미만)은 알리지 않는다. */
export function followPointer(event: PointerEvent<HTMLElement>, onMove: (dx: number, dy: number) => void) {
  const start = { x: event.clientX, y: event.clientY };
  let moved = false;
  const move = (ev: globalThis.PointerEvent) => {
    const dx = ev.clientX - start.x;
    const dy = ev.clientY - start.y;
    if (!moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
    moved = true;
    onMove(dx, dy);
  };
  const stop = () => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", stop);
    window.removeEventListener("pointercancel", stop);
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", stop);
  window.addEventListener("pointercancel", stop);
}

/**
 * 누른 요소에서 끌기를 시작한다. 이동량은 슬라이드 상자 기준 퍼센트로 바꿔 onRect 에 현재 위치·크기를 준다.
 * 누른 곳이 슬라이드 안이 아니거나 상자가 0이면 시작하지 않고 false 를 돌려준다.
 */
export function beginElementDrag(event: PointerEvent<HTMLElement>, rect: Rect, handle: Handle | undefined, onRect: (next: Rect) => void): boolean {
  const target = event.currentTarget as HTMLElement;
  const frame = target.closest("[data-slide-frame]") as HTMLElement | null;
  const box = frame?.getBoundingClientRect();
  if (!box || box.width === 0 || box.height === 0) return false;
  target.closest<HTMLElement>("[data-el-id]")?.focus({ preventScroll: true });
  const unit = { x: 100 / box.width, y: 100 / box.height };
  followPointer(event, (dx, dy) => onRect(handle ? resizeRect(rect, handle, dx * unit.x, dy * unit.y) : moveRect(rect, dx * unit.x, dy * unit.y)));
  return true;
}

/** 방향키 한 번의 이동량(퍼센트). 방향키가 아니거나 Ctrl/⌘ 가 눌려 있으면 null. */
export function arrowDelta(event: KeyboardEvent<HTMLElement>, step: number, shiftStep: number): [number, number] | null {
  if (event.ctrlKey || event.metaKey) return null;
  const amount = event.shiftKey ? shiftStep : step;
  switch (event.key) {
    case "ArrowLeft": return [-amount, 0];
    case "ArrowRight": return [amount, 0];
    case "ArrowUp": return [0, -amount];
    case "ArrowDown": return [0, amount];
    default: return null;
  }
}

/** 글이나 값을 적는 칸. 여기서 누른 지우기 키는 그 칸의 것이다. */
const WRITING = "input, textarea, select, [contenteditable]";

/**
 * Delete·Backspace를 편집기 어디에서 눌러도 받는다: 요소를 고른 뒤 오른쪽 판의 버튼을 눌러 초점이 옮겨 가도 고른 것이 지워진다.
 * 글을 적는 중이거나, 초점이 편집기 밖에 있거나, 위에 다른 창이 떠 있으면 듣지 않는다. from = 누를 때 초점이 있던 곳.
 */
export function useDeleteKey(root: RefObject<HTMLElement | null>, active: boolean, onDelete: (from: Element) => void) {
  const drop = useRef(onDelete);
  drop.current = onDelete;
  useEffect(() => {
    if (!active) return;
    const press = (event: globalThis.KeyboardEvent) => {
      const [box, from] = [root.current, event.target];
      if ((event.key !== "Delete" && event.key !== "Backspace") || event.repeat || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      if (!box || !(from instanceof Element) || !(from === document.body || box.contains(from)) || from.closest(WRITING)) return;
      if ([...document.querySelectorAll('[aria-modal="true"]')].some((dialog) => !dialog.contains(box))) return;
      event.preventDefault();
      drop.current(from);
    };
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  }, [root, active]);
}

/** 그 자리에 놓여 있는 사진 칸(끌어온 사진이 들어갈 곳). 올린 쪽의 바탕 그림과 기본 로고는 사진 칸이 아니다. */
export function photoCellAt(at: Element | null, slide: ReportSlide | undefined, moving?: ReportElement | null): string | null {
  // 움직이는 동안은 덮은 층이 슬라이드를 가린다: 거기에 떨어뜨리면 움직이던 사진을 바꾼다.
  if (moving && at?.closest("[data-photo-mover]")) return moving.id;
  const id = at?.closest<HTMLElement>("[data-edit]")?.dataset.elId;
  const element = slide?.elements?.find((item) => item.id === id);
  return element?.kind === "image" && !element.asset && !fillsSlide(element) ? element.id : null;
}

/** 좁은 화면(휴대폰)이면 true: 편집 대신 미리보기만 보여 준다. */
export function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const media = window.matchMedia("(max-width: 720px)");
    const update = () => setNarrow(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return narrow;
}

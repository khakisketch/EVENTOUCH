"use client";

import { useEffect, useState, type KeyboardEvent, type PointerEvent } from "react";
import { moveRect, resizeRect, type Handle, type Rect } from "../../../../../lib/report-slide-model.cjs";

// 슬라이드 위 요소를 끌어 옮기고 크기를 바꾸는 손동작: 사진 보고서 편집기와 전광판 장면 편집기가 같이 쓴다.

export const DRAG_THRESHOLD = 3;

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
  const start = { x: event.clientX, y: event.clientY };
  const unit = { x: 100 / box.width, y: 100 / box.height };
  let moved = false;
  const move = (ev: globalThis.PointerEvent) => {
    const dx = ev.clientX - start.x;
    const dy = ev.clientY - start.y;
    if (!moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
    moved = true;
    onRect(handle ? resizeRect(rect, handle, dx * unit.x, dy * unit.y) : moveRect(rect, dx * unit.x, dy * unit.y));
  };
  const stop = () => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", stop);
    window.removeEventListener("pointercancel", stop);
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", stop);
  window.addEventListener("pointercancel", stop);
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

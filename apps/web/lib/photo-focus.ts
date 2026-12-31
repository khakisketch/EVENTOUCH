import { PHOTO_ZOOM_MAX, type PhotoFocus, type ReportElement } from "./report-slides.cjs";
import type { Handle } from "./report-slide-model.cjs";

// 사진 칸 안에서 사진이 놓인 자리(owner 2026-12-30: 캔바처럼 칸은 고정하고 사진만 움직인다).
// 사진은 늘 칸을 가득 채운다: 아무리 옮기고 줄여도 칸에 빈 곳이 생기지 않는다.
// x·y는 CSS object-position의 퍼센트이고 zoom 1은 칸을 꼭 채우는 크기다. 길이는 모두 슬라이드의 논리 px다.

export type Size = { width: number; height: number };
export type PhotoBox = Size & { left: number; top: number };

/** 자리를 정하지 않은 사진. */
export const CENTERED: PhotoFocus = { x: 50, y: 50, zoom: 1 };

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
// 저장하는 값(서버도 소수 둘째 자리까지)과 움직이는 동안 보이는 값이 같게 한다.
const round2 = (value: number) => Math.round(value * 100) / 100;

/** 칸의 왼쪽 위를 0으로 한 사진 전체의 자리. */
export function photoBox(cell: Size, photo: Size, { x, y, zoom }: PhotoFocus): PhotoBox {
  const scale = Math.max(cell.width / photo.width, cell.height / photo.height) * zoom;
  const width = photo.width * scale;
  const height = photo.height * scale;
  return { left: ((cell.width - width) * x) / 100, top: ((cell.height - height) * y) / 100, width, height };
}

/** 사진을 left·top에 놓는다. 칸이 비는 만큼은 되밀고, 움직일 길이가 없는 쪽은 그대로 둔다. */
function settle(cell: Size, photo: Size, focus: PhotoFocus, left: number, top: number): PhotoFocus {
  const { width, height } = photoBox(cell, photo, focus);
  const along = (room: number, at: number, was: number) => (room < 0.5 ? was : round2(clamp((-at / room) * 100, 0, 100)));
  return { x: along(width - cell.width, left, focus.x), y: along(height - cell.height, top, focus.y), zoom: focus.zoom };
}

const zoomed = (focus: PhotoFocus, zoom: number): PhotoFocus => ({ ...focus, zoom: round2(clamp(zoom, 1, PHOTO_ZOOM_MAX)) });

export function dragPhoto(cell: Size, photo: Size, focus: PhotoFocus, dx: number, dy: number): PhotoFocus {
  const box = photoBox(cell, photo, focus);
  return settle(cell, photo, focus, box.left + dx, box.top + dy);
}

/** 칸 가운데에 보이던 것이 가운데에 남게 키우고 줄인다. */
export function zoomPhoto(cell: Size, photo: Size, focus: PhotoFocus, zoom: number): PhotoFocus {
  const box = photoBox(cell, photo, focus);
  const next = zoomed(focus, zoom);
  const ratio = next.zoom / focus.zoom;
  const about = (middle: number, at: number) => middle - (middle - at) * ratio;
  return settle(cell, photo, next, about(cell.width / 2, box.left), about(cell.height / 2, box.top));
}

/** 사진의 모서리를 끈다: 맞은편 모서리는 제자리에 남고 비율은 그대로다. */
export function pullPhotoCorner(cell: Size, photo: Size, focus: PhotoFocus, handle: Handle, dx: number, dy: number): PhotoFocus {
  const box = photoBox(cell, photo, focus);
  const west = handle.endsWith("w"), north = handle.startsWith("n");
  const grown = ((west ? -dx : dx) * box.width + (north ? -dy : dy) * box.height) / (box.width ** 2 + box.height ** 2);
  const next = zoomed(focus, focus.zoom * (1 + grown));
  const { width, height } = photoBox(cell, photo, next);
  return settle(cell, photo, next, west ? box.left + box.width - width : box.left, north ? box.top + box.height - height : box.top);
}

/** 칸 안에 사진을 그 자리대로 그리는 CSS. 편집기·미리보기·PDF·대형 화면·저장한 파일이 같이 쓴다. 칸이 넘친 곳을 자른다. */
export function photoFocusStyle(element: Pick<ReportElement, "fit" | "focus">): { objectPosition?: string; transform?: string; transformOrigin?: string } {
  const focus = element.fit === "contain" ? undefined : element.focus;
  if (!focus) return {};
  const spot = `${Number(focus.x)}% ${Number(focus.y)}%`;
  return { objectPosition: spot, ...(focus.zoom > 1 ? { transform: `scale(${Number(focus.zoom)})`, transformOrigin: spot } : {}) };
}

import type { Handle, Rect } from "./report-slide-model.cjs";

export type TextBox = Rect & { align: "left" | "center" | "right"; valign: "top" | "middle" | "bottom" };
export type FitBase = TextBox & { wide: boolean; floor: number };
export type Canvas = { width: number; height: number };
/** 글이 차지하는 크기(px). null이면 줄을 바꾸지 않고 한 줄로 둔 크기. */
export type Measure = (width: number | null) => { width: number; height: number };
export const EDGE: number;
export function startBox(box: TextBox, canvas: Canvas, measure: Measure): FitBase;
export function fitBox(base: FitBase, canvas: Canvas, measure: Measure): Rect & { over: boolean };
export function holdBox(rect: Rect, handle: Handle | undefined, canvas: Canvas, measure: Measure, leastWidth: number): Rect;

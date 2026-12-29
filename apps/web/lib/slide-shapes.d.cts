export type ShapeId = "rect" | "round" | "ellipse" | "triangle" | "diamond" | "hexagon" | "star" | "heart" | "bubble" | "arrow-right" | "arrow-left";
export type ShapeChoice = { key: string; name: string; shape: ShapeId; size: [number, number] };
export const SHAPES: readonly ShapeId[];
export const SHAPE_NAMES: Readonly<Record<ShapeId, string>>;
/** 100 x 100 칸에 그린 선. 없는 도형(사각형·둥근 사각형·원)은 CSS로 그린다. */
export const SHAPE_PATHS: Readonly<Partial<Record<ShapeId, string>>>;
export const SHAPE_CHOICES: readonly ShapeChoice[];
export const ROUND_CORNER: number;
export function shapeBox(key: string, canvas: { width: number; height: number }): { shape: ShapeId; x: number; y: number; w: number; h: number };

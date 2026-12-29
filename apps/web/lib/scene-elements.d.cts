import type { ReportElement, SlideImageRef } from "./report-slides.cjs";

export type LiveKind = "qr" | "clock" | "venue" | "logo";
/** A scene element is a report element, plus `live` ones the screen fills in itself. */
export type SceneElement = ReportElement;
export type StartFrameId = "welcome" | "notice" | "break" | "image" | "guide" | "soon" | "thanks" | "partners" | "wifi" | "person" | "qr";
export type LegacyScene = {
  template?: string; title?: string; body?: string; background?: string;
  image?: (SlideImageRef & { type?: string; size?: number }) | null;
  show?: Partial<Record<LiveKind, boolean>>;
};
export const MAX_SCENE_ELEMENTS: number;
export const SCENE_TEXT_MAX: number;
export const SCENE_NAME_MAX: number;
export const LIVE_KINDS: readonly LiveKind[];
export const LIVE_LABELS: Readonly<Record<LiveKind, string>>;
export const SCENE_ELEMENT_KINDS: readonly string[];
export const START_FRAMES: readonly StartFrameId[];
export const START_FRAME_LABELS: Readonly<Record<StartFrameId, string>>;
export const START_FRAME_HINTS: Readonly<Record<StartFrameId, string>>;
export const DEFAULT_BACKGROUND: string;
export function inkFor(background: string): "light" | "dark";
export function legacyElements(scene: LegacyScene, options?: { placeholder?: boolean }): SceneElement[];
/** name = 목록에 적을 처음 이름. 옛 틀 네 가지는 비어 있다(장면의 첫 글이 이름이 된다). */
export function startFrame(template: string): { template: string; name: string; background: string; elements: SceneElement[] };
export function blankScene(): { template: string; name: string; background: string; elements: SceneElement[] };
export function sceneName(name: unknown, elements: SceneElement[]): string;

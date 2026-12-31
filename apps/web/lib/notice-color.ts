import { contrastRatio, readableInk } from "./attendee-home";

// A notice's own block color and text color (owner 2026-12-14: free choice). "" means the default (the plain block's
// ground / an ink that reads on it). Mirrors server/notice-color.js: the server refuses a pair below 3:1, so the editor
// says so first and the attendee card never has to draw an unreadable one.
export const NOTICE_MIN_CONTRAST = 3;
/** The plain block (home/notice-blocks.module.css): 5% ink on paper. A text color chosen alone is read on it. */
export const NOTICE_GROUND = "#f4f4f4";
const HEX = /^#[0-9a-fA-F]{6}$/;

/** A valid "#rrggbb" lower-cased, or "" for anything else (absent, null, malformed). */
export function noticeHex(value: unknown): string {
  return typeof value === "string" && HEX.test(value.trim()) ? value.trim().toLowerCase() : "";
}

/** Why a pair cannot be saved, or null. */
export function noticeColorProblem(color: string, textColor: string): string | null {
  if (textColor && contrastRatio(textColor, color || NOTICE_GROUND) < NOTICE_MIN_CONTRAST) {
    return "글자색과 배경색이 비슷해 읽기 어렵습니다. 더 다른 색을 고르세요.";
  }
  return null;
}

/** The ink a card with this background and chosen text color is drawn in: the chosen one, else one that reads. */
export function noticeInk(color: string, textColor: string): string {
  if (textColor && (!color || contrastRatio(textColor, color) >= NOTICE_MIN_CONTRAST)) return textColor;
  return color ? readableInk(color) : "";
}

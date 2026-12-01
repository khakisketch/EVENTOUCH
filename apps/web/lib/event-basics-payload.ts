// The one place that reads an event's basics from a bootstrap response and builds the event.basics.save payload.
// 행사 설정 (기본 정보) and 참가자 › 신청 및 접수 (접수 정책) both send event.basics.save: the command carries
// every basics value plus the concurrency baseline `expectedBasics`, so a screen that changes one part must send the
// other parts exactly as loaded. Pure module (no React, no imports): tests load it directly.

export type Basics = {
  name: string;
  slug: string;
  clientId: string;
  date: string;
  start: string;
  end: string;
  capacity: string;
  price: string;
  // Display-only progress shape: '' means unspecified (absent key), never an invented default.
  format: string;
  approvalRequired: boolean;
  allowReentry: boolean;
  verificationRequired: boolean;
};

/** The intake policy: the part of the basics that 신청 및 접수 owns (capacity is kept as the typed text). */
export type IntakePolicy = Pick<Basics, "capacity" | "approvalRequired" | "allowReentry" | "verificationRequired">;

export const CAPACITY_MAX = 10_000_000;
export const CAPACITY_MESSAGE = "정원은 0 이상 1천만 이하의 숫자로 입력해 주세요. 제한이 없으면 0을 입력합니다.";

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** The basics as the server stored them (event row + workspace flags). Defaults mirror the stored defaults. */
export function readBasics(event: Record<string, unknown>, workspace: Record<string, unknown>): Basics {
  return {
    name: text(event.name),
    slug: text(event.slug),
    clientId: text(event.clientId),
    date: text(event.date),
    start: text(event.start) || "09:00",
    end: text(event.end) || "18:00",
    capacity: String(Number(event.capacity) || 0),
    price: String(Number(workspace.price) || 0),
    format: ["offline", "online", "hybrid"].includes(text(event.format)) ? text(event.format) : "",
    approvalRequired: workspace.approvalRequired === true,
    allowReentry: workspace.allowReentry !== false,
    verificationRequired: workspace.verificationRequired === true,
  };
}

/**
 * 정원 to send, or null when the box cannot be saved: empty, text, negative, fractional or absurdly large
 * (0 means 제한 없음, never a stand-in for a bad entry). A value the operator did not touch is sent as it was stored,
 * so an older record with an odd stored capacity does not block unrelated edits.
 */
export function capacityToSave(draft: string, saved: string): number | null {
  if (draft === saved) return Number(draft) || 0;
  const value = draft.trim();
  if (!/^\d{1,8}$/.test(value)) return null;
  const parsed = Number(value);
  return parsed <= CAPACITY_MAX ? parsed : null;
}

/** The baseline the server compares against (expectedBasics): the saved basics with numeric capacity and price. */
export function basicsPayload(basics: Basics) {
  return { ...basics, capacity: Number(basics.capacity) || 0, price: Number(basics.price) || 0 };
}

/** The event.basics.save payload for `basics` (already validated capacity) against the saved baseline. No `stage` key. */
export function basicsSavePayload(basics: Basics, saved: Basics, capacity: number) {
  return {
    name: basics.name,
    slug: basics.slug,
    clientId: basics.clientId,
    date: basics.date,
    start: basics.start,
    end: basics.end,
    capacity,
    // price/format are not edited on screen but the stored values are kept.
    price: Number(basics.price) || 0,
    format: basics.format,
    approvalRequired: basics.approvalRequired,
    allowReentry: basics.allowReentry,
    verificationRequired: basics.verificationRequired,
    expectedBasics: basicsPayload(saved),
  };
}

/**
 * 접수 정책 저장: only the policy fields come from the form, every other value is the loaded one.
 * Returns null when the capacity box is invalid (the caller shows CAPACITY_MESSAGE).
 */
export function intakePolicySavePayload(saved: Basics, policy: IntakePolicy) {
  const capacity = capacityToSave(policy.capacity, saved.capacity);
  if (capacity === null) return null;
  return basicsSavePayload({ ...saved, ...policy }, saved, capacity);
}

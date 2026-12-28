// The one place that reads an event's basics from a bootstrap response and builds the event.basics.save payload.
// 행사 설정 (기본 정보) and 참가자 › 참가 접수 (접수 정책) both send event.basics.save: the command carries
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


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

/** The basics draft with the intake policy taken from the saved baseline (the policy has no input on 행사 설정). */
export function policyFromSaved(draft: Basics, saved: Basics): Basics {
  return { ...draft, capacity: saved.capacity, approvalRequired: saved.approvalRequired, allowReentry: saved.allowReentry, verificationRequired: saved.verificationRequired };
}

export type PolicyField = keyof IntakePolicy;
export const POLICY_FIELDS: readonly PolicyField[] = ["capacity", "approvalRequired", "allowReentry", "verificationRequired"];
export const POLICY_FIELD_LABEL: Record<PolicyField, string> = { capacity: "정원", approvalRequired: "확정 방식", allowReentry: "재입장", verificationRequired: "연락처 인증" };

export function policyOf(basics: Basics): IntakePolicy {
  return { capacity: basics.capacity, approvalRequired: basics.approvalRequired, allowReentry: basics.allowReentry, verificationRequired: basics.verificationRequired };
}

/**
 * Three-way merge of the policy form after a re-read. `base` is the baseline the draft was written against, `latest` the server
 * now. A field the operator did not touch takes the latest value (it is never reverted by the next save); a touched field keeps
 * the draft; when a touched field also changed on the server to something else it is a conflict the operator must resolve
 * (the draft is kept meanwhile). `changedElsewhere` names every field whose server value differs from what the draft now shows
 * after the merge or from the base, for the notice.
 */
// "060" and "60" are the same capacity: compare numerically so they never make a fake conflict.
function samePolicyValue(field: PolicyField, a: string | boolean, b: string | boolean): boolean {
  if (field === "capacity" && typeof a === "string" && typeof b === "string" && /^\s*\d{1,8}\s*$/.test(a) && /^\s*\d{1,8}\s*$/.test(b)) return Number(a) === Number(b);
  return a === b;
}

export function mergePolicyDraft(base: IntakePolicy, draft: IntakePolicy, latest: IntakePolicy) {
  const merged = { ...latest } as IntakePolicy;
  const conflicts: PolicyField[] = [];
  const changedElsewhere: PolicyField[] = [];
  for (const field of POLICY_FIELDS) {
    const touched = !samePolicyValue(field, draft[field], base[field]);
    const serverChanged = !samePolicyValue(field, latest[field], base[field]);
    if (touched) {
      (merged as Record<PolicyField, string | boolean>)[field] = draft[field];
      if (serverChanged && !samePolicyValue(field, draft[field], latest[field])) conflicts.push(field);
    }
    if (serverChanged && !samePolicyValue(field, draft[field], latest[field])) changedElsewhere.push(field);
  }
  return { merged, conflicts, changedElsewhere };
}

/**
 * Conflicts still open across a later re-read: a field the operator has not resolved stays a conflict while the draft still
 * differs from the latest server value (an unrelated reload must not release the lock and let the next save overwrite it).
 */
export function carryPolicyConflicts(open: readonly PolicyField[], merged: IntakePolicy, latest: IntakePolicy, fresh: readonly PolicyField[]): PolicyField[] {
  const carried = open.filter((field) => !samePolicyValue(field, merged[field], latest[field]));
  return POLICY_FIELDS.filter((field) => fresh.includes(field) || carried.includes(field));
}

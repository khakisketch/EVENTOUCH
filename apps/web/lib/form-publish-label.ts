// The one label (and write lock) of form.publish (V3.3 V27, W11). form.publish publishes the draft AND opens intake, so the
// wording depends on the stage, whether intake is open and whether the draft differs from what is published. 행사 페이지 ›
// 신청 양식 is the only place that publishes a form (W11): it shows the button while there is a change; 참가자 › 참가 접수
// uses the table only for 「접수 열기」 (the open of a closed intake publishes the draft with it). This module also holds the
// intake status words both screens show, so they cannot drift. Pure module (no imports): tests load it directly.

export type FormPublishInput = {
  stage: string;
  registrationOpen: boolean;
  /** The draft differs from the published form (unpublished field changes or an edited consent text). */
  hasChanges: boolean;
};

export type FormPublishLabel = { label: string; disabled: boolean; reason: string | null };

export const ENDED_PUBLISH_REASON = "종료된 행사에서는 양식을 게시할 수 없습니다. 접수를 닫은 뒤 보관하세요.";
export const ARCHIVED_PUBLISH_REASON = "보관된 행사는 읽기 전용입니다.";
export const UNKNOWN_STAGE_PUBLISH_REASON = "행사 단계를 확인할 수 없어 양식을 게시할 수 없습니다.";

export function formPublishLabel({ stage, registrationOpen, hasChanges }: FormPublishInput): FormPublishLabel {
  const current = stage.toUpperCase();
  if (current === "ENDED") return { label: "양식 게시", disabled: true, reason: ENDED_PUBLISH_REASON };
  if (current === "ARCHIVED") return { label: "양식 게시", disabled: true, reason: ARCHIVED_PUBLISH_REASON };
  if (!["DRAFT", "READY", "LIVE"].includes(current)) return { label: "양식 게시", disabled: true, reason: UNKNOWN_STAGE_PUBLISH_REASON };
  if (current === "DRAFT") {
    // 기획 단계의 게시는 접수 대기다(운영 준비로 바뀌면 열린다).
    const label = registrationOpen && hasChanges ? "변경 게시" : "양식 게시";
    return { label, disabled: false, reason: null };
  }
  if (!registrationOpen) return { label: "양식 게시·접수 열기", disabled: false, reason: null };
  return { label: hasChanges ? "변경 게시" : "양식 다시 게시", disabled: false, reason: null };
}

/** The one intake status word (참가 접수 band pill, 신청 양식 line): open to the public, published but waiting for the stage, or closed. */
export function intakeStatusLabel({ stage, registrationOpen }: { stage: string; registrationOpen: boolean }): "접수 중" | "접수 대기" | "접수 닫힘" {
  const current = stage.toUpperCase();
  if (registrationOpen && (current === "READY" || current === "LIVE")) return "접수 중";
  if (registrationOpen && current === "DRAFT") return "접수 대기";
  return "접수 닫힘";
}

/** 「자동 확정 · 정원 200」: the saved policy in one phrase (capacity 0 or unreadable = 제한 없음). */
export function intakePolicyLine({ approvalRequired, capacity }: { approvalRequired: boolean; capacity: string }): string {
  const seats = Number(capacity) || 0;
  return `${approvalRequired ? "운영자 승인" : "자동 확정"} · ${seats > 0 ? `정원 ${seats}` : "정원 제한 없음"}`;
}

export type FormFieldShape = { id: string; label: string; type: string; required: boolean; options?: readonly string[] };

/**
 * How many entries of the saved draft differ from the published form: each added, removed or edited field counts one, and
 * a different order of the fields both forms share counts one more. null when the published form could not be read
 * (the caller then only knows the versions differ).
 */
export function countFormChanges(draft: readonly FormFieldShape[], published: readonly FormFieldShape[] | null): number | null {
  if (!published) return null;
  const byId = new Map(published.map((field) => [field.id, field]));
  let changes = 0;
  for (const field of draft) {
    const live = byId.get(field.id);
    if (!live) { changes += 1; continue; }
    if (live.label !== field.label || live.type !== field.type || live.required !== field.required ||
        JSON.stringify(live.options ?? []) !== JSON.stringify(field.options ?? [])) changes += 1;
  }
  const draftIds = new Set(draft.map((field) => field.id));
  changes += published.filter((field) => !draftIds.has(field.id)).length;
  const sharedOrder = (fields: readonly FormFieldShape[], other: Set<string>) => fields.filter((field) => other.has(field.id)).map((field) => field.id).join("\u0000");
  if (sharedOrder(draft, new Set(published.map((field) => field.id))) !== sharedOrder(published, draftIds)) changes += 1;
  return changes;
}

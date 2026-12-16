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

/** 「자동 확정 · 정원 200명」: the saved policy in one phrase (capacity 0 or unreadable = 제한 없음). */
export function intakePolicyLine({ approvalRequired, capacity }: { approvalRequired: boolean; capacity: string }): string {
  const seats = Number(capacity) || 0;
  return `${approvalRequired ? "운영자 승인" : "자동 확정"} · ${seats > 0 ? `정원 ${seats}명` : "정원 제한 없음"}`;
}

/** 「접수 열기」 is offered only where it can open: a closed intake of a 운영 준비·진행 중 행사 (a 기획 단계 publishes in 신청 양식). */
export function canOpenIntake({ stage, registrationOpen }: { stage: string; registrationOpen: boolean }): boolean {
  const current = stage.toUpperCase();
  return !registrationOpen && (current === "READY" || current === "LIVE");
}

/** The sentence shown after a successful form.publish, by what the publish did at that stage and intake state. */
export function formPublishSuccessMessage({ stage, registrationOpen }: { stage: string; registrationOpen: boolean }): string {
  const current = stage.toUpperCase();
  if (current === "DRAFT") return "양식을 게시했습니다. 진행 단계에서 운영 준비 단계로 전환하면 접수가 열립니다.";
  if (!registrationOpen) return "양식을 게시하고 접수를 열었습니다.";
  return "양식을 게시했습니다. 참가자 신청서에 적용됩니다.";
}

export type FormSyncInput = {
  fields: readonly FormFieldShape[];
  /** null when the published copy could not be read. */
  publishedFields: readonly FormFieldShape[] | null;
  formVersion: number;
  publishedVersion: number;
};
/**
 * How the saved draft stands against the published form, in one verdict both screens use (W11):
 * unpublished (nothing published yet), unreadable (published, but its items cannot be read), changed (the draft differs by items
 * or by a newer draft version; `changes` is the item count or null when only the versions differ) or same.
 */
export type FormSync = { state: "unpublished" | "unreadable" | "changed" | "same"; changes: number | null };

export function formSyncState({ fields, publishedFields, formVersion, publishedVersion }: FormSyncInput): FormSync {
  if (publishedVersion === 0) return { state: "unpublished", changes: null };
  if (publishedFields === null) return { state: "unreadable", changes: null };
  const changes = countFormChanges(fields, publishedFields);
  if ((changes ?? 0) > 0) return { state: "changed", changes };
  if (formVersion > publishedVersion) return { state: "changed", changes: null };
  return { state: "same", changes: 0 };
}

/** 「신청 양식 N개 항목 · …」: the one summary line 참가 접수 links to 신청 양식 with. */
export function formSummaryLink(sync: FormSync, fieldCount: number): string {
  const tail = sync.state === "unpublished" ? "아직 게시 전"
    : sync.state === "unreadable" ? "게시본 확인 필요"
    : sync.state === "changed" ? (sync.changes ? `변경 ${sync.changes}건 (게시 전)` : "변경 있음 (게시 전)")
    : "게시본과 같음";
  return `신청 양식 ${fieldCount}개 항목 · ${tail} ›`;
}

/** The status pill of 신청 양식 (tone: wait = something to publish or to check). */
export function formSyncPill(sync: FormSync, consentDirty: boolean): { tone: "wait" | "ok"; text: string } {
  if (sync.state === "unreadable") return { tone: "wait", text: "게시본 확인 필요" };
  if (sync.state === "unpublished") return { tone: "wait", text: "아직 게시 전" };
  if (sync.state === "changed" || consentDirty) return { tone: "wait", text: "게시 안 된 변경 있음" };
  return { tone: "ok", text: "게시된 양식과 같음" };
}

/**
 * Whether 신청 양식 offers the publish button (the only place that publishes): a change or a draft edit of the consent notice;
 * an unreadable published copy (the publish rebuilds it); a 기획 단계 intake that is not waiting yet (the publish sets it
 * 접수 대기 even when nothing changed). A publish without any of these changes nothing on the server.
 */
export function formPublishOffered({ stage, registrationOpen, sync, consentDirty }: { stage: string; registrationOpen: boolean; sync: FormSync; consentDirty: boolean }): boolean {
  if (consentDirty || sync.state !== "same") return true;
  return stage.toUpperCase() === "DRAFT" && !registrationOpen;
}

export type FormFieldShape = { id: string; label: string; type: string; required: boolean; options?: readonly string[]; showAtDesk?: boolean };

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
    if (live.label !== field.label || live.type !== field.type || live.required !== field.required || (live.showAtDesk === true) !== (field.showAtDesk === true) ||
        JSON.stringify(live.options ?? []) !== JSON.stringify(field.options ?? [])) changes += 1;
  }
  const draftIds = new Set(draft.map((field) => field.id));
  changes += published.filter((field) => !draftIds.has(field.id)).length;
  const sharedOrder = (fields: readonly FormFieldShape[], other: Set<string>) => fields.filter((field) => other.has(field.id)).map((field) => field.id).join("\u0000");
  if (sharedOrder(draft, new Set(published.map((field) => field.id))) !== sharedOrder(published, draftIds)) changes += 1;
  return changes;
}

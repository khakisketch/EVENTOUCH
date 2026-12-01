// How a rejected write is read, shared by every screen that sends the settings/intake/form commands (行사 설정, 참가자 ›
// 신청 및 접수, 행사 페이지 › 신청 양식), so they recover identically: a lost response keeps the idempotency id, a
// definitive 4xx drops it, and a confirmed version conflict is recognised even on a retry (the guard runs inside the
// locked command, after receipt replay). Pure module (no imports): tests load it directly.

/** Every command whose unsettled receipt makes these screens wait on each other. */
export const SETTINGS_RECEIPT_COMMANDS: ReadonlySet<string> = new Set([
  "event.update", "event.basics.save", "event.features", "form.publish", "form.close", "event.stage", "contact.save",
  "field.save", "field.move", "field.delete",
]);

export const FORM_CONFLICT_FIELDS: readonly string[] = ["expectedFormVersion", "expectedConsentVersion", "expectedConsentText"];
const FORM_VERSION_COMMANDS = new Set(["form.publish", "field.save", "field.move", "field.delete"]);

export const UNSUPPORTED_BASICS_SERVER_MESSAGE =
  "현재 서버에서는 행사 정보를 안전하게 저장할 수 없습니다. 관리자에게 서버 업데이트를 요청하세요. 입력한 내용은 유지됩니다.";

// Timeouts, temporary limits and 5xx leave the outcome unknown: the server may have applied the command before the response
// was lost. A missing or unparsable body is equally ambiguous. Definitive 4xx responses (validation, conflicts, auth) mean
// the command did not apply, so a corrected retry needs a fresh id.
export function isAmbiguousFailure(status: number, body: unknown): boolean {
  return [408, 425, 429].includes(status) || status >= 500 || body === null;
}

export type RejectionKind = "basics-conflict" | "features-conflict" | "form-conflict" | "definitive" | "unconfirmed";

export function classifyRejection({ command, status, ok, data, retry }: {
  command: string; status: number; ok: boolean; data: Record<string, unknown> | null; retry: boolean;
}): { kind: RejectionKind; unsupportedServer: boolean } {
  const field = typeof data?.field === "string" ? data.field : "";
  if (FORM_VERSION_COMMANDS.has(command) && status === 409 && FORM_CONFLICT_FIELDS.includes(field)) return { kind: "form-conflict", unsupportedServer: false };
  if ((command === "event.update" || command === "event.basics.save") && status === 409 && data?.code === "EVENT_BASICS_CHANGED") return { kind: "basics-conflict", unsupportedServer: false };
  if (command === "event.features" && status === 409 && data?.code === "EVENT_FEATURES_CHANGED") return { kind: "features-conflict", unsupportedServer: false };
  if (!retry && !ok && !isAmbiguousFailure(status, data)) {
    return { kind: "definitive", unsupportedServer: command === "event.basics.save" && status === 400 && field === "command" };
  }
  return { kind: "unconfirmed", unsupportedServer: false };
}

// What the roster's 참가자 추가 dialog asks for: the published application form,
// read from the operator bootstrap the roster already loads. The server
// validates the same published version under the event lock, so this reader
// only has to say "ready" or "unavailable" and never guess.
export type RosterAddField = {
  id: string;
  label: string;
  type: "text" | "email" | "select" | "checkbox";
  required: boolean;
  options: string[];
};
export type RosterAddForm =
  | {
      kind: "ready";
      version: number;
      // The dialog's own 소속 and 이메일 inputs carry these published settings.
      company: { label: string; required: boolean };
      email: { label: string; required: boolean };
      fields: RosterAddField[];
    }
  | { kind: "unavailable" };
export type RosterAddAnswers = Record<string, string | boolean>;

const TYPES = ["text", "email", "select", "checkbox"] as const;
// Asked by the dialog's own inputs, never as extra questions.
const OWN_IDS = new Set(["name", "phone", "company", "email"]);
const RESERVED_IDS = new Set(["__proto__", "constructor", "prototype"]);

export function readRosterAddForm(workspace: Record<string, unknown>): RosterAddForm {
  const unavailable: RosterAddForm = { kind: "unavailable" };
  const version = workspace.publishedVersion;
  const published = workspace.publishedFields;
  // A list the server could not read as a list is not an empty form.
  if (workspace.rosterExportFieldsAvailable !== true || !Array.isArray(published) ||
      workspace.rosterExportFieldCount !== published.length ||
      typeof version !== "number" || !Number.isSafeInteger(version) || version < 0 ||
      (version === 0 && published.length !== 0) ||
      (version > 0 && workspace.rosterAddPublishedFieldsPresent !== true)) return unavailable;
  const seen = new Set<string>();
  const fields: RosterAddField[] = [];
  let company = { label: "소속", required: false };
  let email = { label: "이메일", required: false };
  for (const item of published) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return unavailable;
    const field = item as Record<string, unknown>;
    const rawType = field.id === "phone" && field.type === "tel" ? "text" : field.type;
    const type = TYPES.find((candidate) => candidate === rawType);
    if (typeof field.id !== "string" || !field.id || field.id !== field.id.trim() || field.id.length > 100 || seen.has(field.id) || RESERVED_IDS.has(field.id) ||
        typeof field.label !== "string" || !field.label.trim() || !type ||
        (field.required !== undefined && typeof field.required !== "boolean")) return unavailable;
    if (OWN_IDS.has(field.id) && type !== "text" && !(field.id === "email" && type === "email")) return unavailable;
    seen.add(field.id);
    const required = field.required === true;
    const label = field.label.trim();
    if (field.id === "company") company = { label, required };
    else if (field.id === "email") email = { label, required };
    if (OWN_IDS.has(field.id)) continue;
    let options: string[] = [];
    if (type === "select") {
      if (!Array.isArray(field.options) || !field.options.length ||
          !field.options.every((option): option is string => typeof option === "string" && option !== "")) return unavailable;
      options = field.options;
    }
    fields.push({ id: field.id, label, type, required, options });
  }
  return { kind: "ready", version, company, email, fields };
}

// The saved form is newer than the published one the dialog asks. Read only when both versions are real numbers in the same
// bootstrap; anything else says nothing rather than guess.
export function rosterAddFormAhead(workspace: Record<string, unknown>): boolean {
  const saved = workspace.formVersion;
  const published = workspace.publishedVersion;
  return typeof saved === "number" && Number.isSafeInteger(saved) && typeof published === "number" && Number.isSafeInteger(published) && published > 0 && saved > published;
}

/**
 * 소속을 어떻게 받을지(소유자 2026-12-30: 상세 창보다 먼저 「소속이 있나요?」만 묻는다).
 * ask 아직 묻는 중 · field 소속 칸을 채운다 · none 「없음」으로 둔다.
 * 신청 양식이 소속을 꼭 받는 행사에는 「소속 없음」이 없어 묻지 않는다. 결과를 모르는 요청(sent)은 다시 묻지 않고 보낸 그대로 보인다.
 */
export function rosterAddCompany(form: RosterAddForm, has: boolean | null, sent: boolean): "ask" | "field" | "none" {
  if (form.kind === "ready" && form.company.required) return "field";
  if (has === null) return sent ? "field" : "ask";
  return has ? "field" : "none";
}

export function rosterAddHasAnswers(answers: RosterAddAnswers): boolean {
  return Object.values(answers).some((value) => value === true || (typeof value === "string" && value.trim() !== ""));
}

// Only what the operator filled in on a question this published form asks. A
// value left over for a question that is gone, or a choice that is no longer
// offered, is dropped; the server stores the rest as empty.
export function rosterAddAnswerPayload(form: Extract<RosterAddForm, { kind: "ready" }>, answers: RosterAddAnswers): RosterAddAnswers {
  const payload: RosterAddAnswers = {};
  for (const field of form.fields) {
    const value = answers[field.id];
    if (field.type === "checkbox") {
      if (value === true) payload[field.id] = true;
    } else if (typeof value === "string" && value.trim() && (field.type !== "select" || field.options.includes(value))) {
      payload[field.id] = value.trim();
    }
  }
  return payload;
}

// A republished question can reuse an ID without retaining its meaning.
export function reconcileRosterAddAnswers(previous: RosterAddForm | undefined, next: RosterAddForm, answers: RosterAddAnswers): RosterAddAnswers {
  if (next.kind !== "ready" || previous?.kind !== "ready") return {};
  const previousTypes = new Map(previous.fields.map(({ id, type }) => [id, type]));
  return Object.fromEntries(next.fields.flatMap(({ id, type, options }) => {
    const value = answers[id];
    if (!Object.hasOwn(answers, id) || previousTypes.get(id) !== type ||
        (type === "select" && (typeof value !== "string" || !options.includes(value)))) return [];
    return [[id, value]];
  }));
}

// The first required published question still empty, in form order, so the
// dialog can say which one instead of leaving the register button dead.
export function rosterAddMissing(
  form: Extract<RosterAddForm, { kind: "ready" }>,
  draft: { /** 「소속 있음」을 골랐다. */ hasCompany?: boolean; company: string; email: string; answers: RosterAddAnswers },
): { id: string; label: string } | null {
  if ((form.company.required || draft.hasCompany) && !draft.company.trim()) return { id: "company", label: form.company.label };
  if (form.email.required && !draft.email.trim()) return { id: "email", label: form.email.label };
  const payload = rosterAddAnswerPayload(form, draft.answers);
  const field = form.fields.find((item) => item.required && payload[item.id] === undefined);
  return field ? { id: field.id, label: field.label } : null;
}

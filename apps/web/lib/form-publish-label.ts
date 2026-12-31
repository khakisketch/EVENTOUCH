// How the saved application form stands against the one participants see. Pure module (no imports): tests load it directly.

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

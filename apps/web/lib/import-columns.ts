// Links an event's extra form fields to the columns of an import file.
// The file is usually an export of this roster, whose headers are the
// published labels, with "라벨 (항목ID)" for a repeated or built-in label.

export type ImportColumnField = { id: string; label: string };

const normalize = (value: string): string => value.toLowerCase().replace(/[\s_]/g, "");
const headerParts = (value: string): string[] => normalize(value).split(/[/·,]/).filter(Boolean);

// The trailing "(id)" of an export header, case-sensitive and independent of the label in front of it.
function headerFieldId(header: string): string | null {
  const match = /\s\(([^()]+)\)\s*$/.exec(header);
  return match ? match[1] : null;
}

/**
 * Field id -> column index (as a string). `taken` holds columns the standard fields already use.
 * `publishedLabels` maps a field id to the label the last export carried, so a field renamed but not yet
 * published still finds its column. A column is never used for two fields.
 */
export function detectExtraColumns(
  headers: readonly string[],
  fields: readonly ImportColumnField[],
  taken: ReadonlySet<string>,
  publishedLabels: Readonly<Record<string, string>> = {},
): Record<string, string> {
  const next: Record<string, string> = {};
  const used = new Set(taken);
  const pass = (matches: (head: string, field: ImportColumnField) => boolean) => {
    for (const field of fields) {
      if (Object.hasOwn(next, field.id)) continue;
      const at = headers.findIndex((head, index) => !used.has(String(index)) && matches(head, field));
      if (at >= 0) { next[field.id] = String(at); used.add(String(at)); }
    }
  };
  const labelsOf = (field: ImportColumnField) => [field.label, publishedLabels[field.id]].filter((label): label is string => Boolean(label));
  pass((head, field) => headerFieldId(head) === field.id);
  pass((head, field) => labelsOf(field).some((label) => head.trim() === label.trim()));
  pass((head, field) => labelsOf(field).some((label) => {
    const key = normalize(label);
    return normalize(head) === key || headerParts(head).includes(key);
  }));
  return next;
}

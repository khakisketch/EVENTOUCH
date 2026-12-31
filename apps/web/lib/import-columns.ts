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

/** 양식에 없는 열 하나: 신청 질문으로 추가할 수 있다. picked = 처음부터 골라 둔다. */
export type NewQuestionColumn = { index: number; label: string; sample: string; picked: boolean };
const QUESTION_LABEL_MAX = 60;
// 우리 명단을 내려받은 파일에 함께 있는 열. 답이 아니라 지금 상태라서 질문이 될 수 없다.
const STATE_COLUMNS = new Set(["등록상태", "현장상태"]);
// 줄 번호와 내부 메모는 참가자에게 물을 말이 아니다: 보여 주기만 하고 골라 두지 않는다.
const INTERNAL_COLUMNS = new Set(["번호", "no", "no.", "#", "순번", "연번", "순서", "관리번호", "비고", "메모", "내부메모", "참고", "참고사항", "특이사항", "담당자", "주민번호", "주민등록번호"]);

/** 아직 아무 데도 연결되지 않은, 제목이 있는 열. 같은 제목이 또 있으면 앞의 것만 묻는다. */
export function newQuestionColumns(headers: readonly string[], rows: ReadonlyArray<{ cells: readonly string[] }>, used: ReadonlySet<string>): NewQuestionColumn[] {
  const seen = new Set<string>();
  return headers.flatMap((head, index) => {
    const label = head.replace(/\s+/g, " ").trim().slice(0, QUESTION_LABEL_MAX).trim();
    const key = normalize(label);
    if (!key || used.has(String(index)) || STATE_COLUMNS.has(key) || seen.has(key)) return [];
    seen.add(key);
    const values = new Set<string>();
    for (const row of rows) {
      const value = (row.cells[index] ?? "").trim();
      if (value) values.add(value);
      if (values.size === 3) break;
    }
    return [{ index, label, sample: [...values].join(", "), picked: values.size > 0 && !INTERNAL_COLUMNS.has(key) }];
  });
}

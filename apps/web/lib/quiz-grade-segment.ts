// Manual quiz grading as one three-way value per response: 정답 / 오답 / 자동.
// "자동" is the saved state "no manual grade", so the segment always shows
// which one is current instead of leaning on a disabled button.

export type GradeChoice = "CORRECT" | "INCORRECT" | "AUTO";

export const GRADE_CHOICES: ReadonlyArray<{ grade: GradeChoice; short: string; action: string }> = [
  { grade: "CORRECT", short: "정답", action: "정답 처리" },
  { grade: "INCORRECT", short: "오답", action: "오답 처리" },
  { grade: "AUTO", short: "자동", action: "자동 비교로 복원" },
];

/** Saved manual grade (null/undefined = none) to the segment value. */
export function segmentValue(manualGrade: "CORRECT" | "INCORRECT" | null | undefined): GradeChoice {
  return manualGrade === "CORRECT" || manualGrade === "INCORRECT" ? manualGrade : "AUTO";
}

/** The one-line state under the answer. */
export function gradeStateText(value: GradeChoice): string {
  return value === "CORRECT" ? "수동 채점: 정답" : value === "INCORRECT" ? "수동 채점: 오답" : "자동 비교 사용 중";
}

/** Accessible name of one option; unchanged from the three-button layout. */
export function gradeOptionName(position: number, grade: GradeChoice): string {
  const choice = GRADE_CHOICES.find((item) => item.grade === grade);
  return `응답 ${position} ${choice ? choice.action : ""}`.trim();
}

// 2, 4, 5 and 9 are read without a final consonant (이, 사, 오, 구).
function eul(position: number): "을" | "를" {
  return [2, 4, 5, 9].includes(Math.abs(position) % 10) ? "를" : "을";
}

/** Status line after a grade was saved. */
export function gradeSavedText(position: number, grade: GradeChoice): string {
  if (grade === "AUTO") return `응답 ${position}${eul(position)} 자동 비교로 되돌렸습니다`;
  return `응답 ${position}${eul(position)} ${grade === "CORRECT" ? "정답" : "오답"}으로 채점했습니다`;
}

/** Error line: what failed, why when known, and what to do next. */
export function gradeFailureText(position: number, message: string | undefined, uncertain: boolean): string {
  if (uncertain) return `응답 ${position} 채점 결과를 확인하지 못했습니다. 「같은 채점 다시 확인」을 눌러 결과를 확인하세요.`;
  const cause = message ? ` ${message}` : "";
  return `응답 ${position} 채점을 저장하지 못했습니다.${cause} 잠시 뒤 같은 항목을 다시 눌러 주세요.`;
}

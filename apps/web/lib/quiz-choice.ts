// 객관식 퀴즈의 보기 규칙(서버 규칙은 server/commands/engagement.js saveModule): 보기 2~6개, 서로 달라야 하고 정답은 그 안의 하나.

export const CHOICE_MIN = 2;
export const CHOICE_MAX = 6;

/** 저장 전 확인: 막힌 이유를 운영자 말로, 막힌 곳이 없으면 null. */
export function choiceIssue(options: string[], correctIndex: number): string | null {
  const filled = options.map((item) => item.trim());
  const used = filled.filter(Boolean);
  if (used.length < CHOICE_MIN) return "보기를 2개 이상 쓰세요.";
  if (used.length > CHOICE_MAX) return `보기는 ${CHOICE_MAX}개까지 쓸 수 있습니다.`;
  if (new Set(used.map((item) => item.replace(/\s+/g, "").toLowerCase())).size !== used.length) return "같은 보기가 있습니다. 서로 다르게 쓰세요.";
  if (!filled[correctIndex]) return "정답으로 고른 보기가 비어 있습니다.";
  return null;
}

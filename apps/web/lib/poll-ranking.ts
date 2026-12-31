// 순위 투표: 득표 많은 순으로 줄 세운다. 같은 득표는 같은 순위를 나누고(1, 1, 3), 같은 순위끼리는 만든 순서를 지킨다.
// 대형 화면(app/screen/[slug]/board-engage.tsx)과 콘솔 결과가 같은 규칙을 쓴다.

export type RankRow = { name: string; count: number; rank: number; index: number };

export function rankRows(options: readonly string[], counts: readonly number[]): RankRow[] {
  const rows = options.map((name, index) => ({ name, count: Math.max(0, Number(counts[index]) || 0), index }));
  rows.sort((a, b) => b.count - a.count || a.index - b.index);
  return rows.map((row) => ({ ...row, rank: 1 + rows.filter((other) => other.count > row.count).length }));
}

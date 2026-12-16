"use client";

import { asRecord, text } from "../../../../../lib/json-guards";
import styles from "./programs.module.css";

export type QuizRankRow = { participantId: string; name: string; score: number; answered: number; rank: number };
export type QuizRankingData = { quizCount: number; rows: QuizRankRow[] };

// The server computes the ranking; this only reads it defensively.
export function parseQuizRanking(value: unknown): QuizRankingData {
  const record = asRecord(value);
  const rows = record && Array.isArray(record.rows) ? record.rows.flatMap((row): QuizRankingData["rows"] => {
    const item = asRecord(row);
    if (!item || typeof item.participantId !== "string" || !Number.isSafeInteger(item.score) || !Number.isSafeInteger(item.rank)) return [];
    return [{ participantId: item.participantId, name: text(item.name), score: Number(item.score), answered: Number(item.answered) || 0, rank: Number(item.rank) }];
  }) : [];
  return { quizCount: record && Number.isSafeInteger(record.quizCount) ? Number(record.quizCount) : 0, rows };
}

/** Read-only: the server computes the ranking (server/quiz-score.js); the screen only lists it. */
export default function QuizRanking({ ranking }: { ranking: QuizRankingData }) {
  if (!ranking.rows.length) return null;
  return (
    <details className={styles.resultDisclosure} data-quiz-ranking>
      <summary data-disclosure-indicator="">퀴즈 순위 · {ranking.rows.length}명</summary>
      <p className={styles.detail}>정답 수가 많은 순서이고, 같으면 마지막 답을 먼저 낸 분이 앞입니다. 정답이 있는 퀴즈 {ranking.quizCount}개 기준이며, 수동 채점이 반영됩니다. 참가자에게는 순위를 보여 주지 않습니다.</p>
      <ol className={styles.resultList}>
        {ranking.rows.slice(0, 50).map((row) => (
          <li key={row.participantId}>{row.rank}위 · {row.name || "이름 미등록"} · 정답 {row.score}/{ranking.quizCount}</li>
        ))}
      </ol>
      {ranking.rows.length > 50 ? <p className={styles.detail}>상위 50명까지 보입니다.</p> : null}
    </details>
  );
}

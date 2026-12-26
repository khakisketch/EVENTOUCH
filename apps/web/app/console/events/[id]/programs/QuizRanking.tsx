"use client";

import ProductButton from "../../../../ui/ProductButton";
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
export default function QuizRanking({ ranking, onShow, showDisabled, onAir }: {
  ranking: QuizRankingData;
  /** 대형 화면에 순위 띄우기(대형 화면을 쓸 수 있을 때만). */
  onShow?: () => void;
  showDisabled?: boolean;
  /** 지금 대형 화면이 퀴즈 순위를 보이고 있다. */
  onAir?: boolean;
}) {
  if (!ranking.rows.length) return null;
  return (
    <details className={styles.resultDisclosure} data-quiz-ranking open /* 2026-12-22: 순위가 있으면 펼쳐 「대형 화면에 순위 띄우기」가 바로 보인다 */>
      <summary data-disclosure-indicator="">퀴즈 순위 · {ranking.rows.length}명</summary>
      <p className={styles.detail}>정답 수가 많은 순서이고, 같으면 마지막 답을 먼저 낸 분이 앞입니다. 정답이 있는 퀴즈 {ranking.quizCount}개 기준이며, 수동 채점이 반영됩니다. 참가자 폰에는 순위를 보여 주지 않습니다. 라이브 이벤트 현황의 「퀴즈 순위」 카드로 대형 화면에 띄우면 1~3위 시상대와 10위까지 이름이 나갑니다.</p>
      {onShow ? (
        <ProductButton type="button" variant="secondary" disabled={showDisabled || onAir} onClick={onShow} data-quiz-rank-show="">
          {onAir ? "대형 화면에 순위 띄우는 중" : "대형 화면에 순위 띄우기"}
        </ProductButton>
      ) : null}
      <ol className={styles.resultList}>
        {ranking.rows.slice(0, 50).map((row) => (
          <li key={row.participantId}>{row.rank}위 · {row.name || "이름 미등록"} · 정답 {row.score}/{ranking.quizCount}</li>
        ))}
      </ol>
      {ranking.rows.length > 50 ? <p className={styles.detail}>상위 50명까지 보입니다.</p> : null}
    </details>
  );
}

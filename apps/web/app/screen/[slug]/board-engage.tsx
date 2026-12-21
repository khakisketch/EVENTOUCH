import type React from "react";
import { rankRows } from "../../../lib/poll-ranking";
import styles from "./engage-stage.module.css";

// 대형 화면의 객관식 보기와 순위 투표 시상대. 공개 투영만 읽는다: 보기와 득표 수는 처음부터 공개이고,
// 객관식 정답과 보기별 응답 수는 정답을 공개한 뒤에만 들어온다(server/public-events.js).

const LETTERS = ["A", "B", "C", "D", "E", "F"];

export function QuizOptionGrid({ options, reveal, answers: given, counts, total }: {
  options: readonly string[];
  /** 정답을 공개했을 때만 값이 있다(공개한 문항 자체를 넘기면 정답 목록을 여기서 읽는다). */
  reveal?: { answer: string; answers: readonly string[] } | null;
  answers?: readonly string[] | null;
  counts?: readonly number[];
  total?: number;
}) {
  const shown = options.slice(0, 6);
  const answers = given ?? (reveal ? (reveal.answers.length ? reveal.answers : [reveal.answer]) : null);
  const revealed = answers !== null;
  const sum = total ?? (counts ? counts.reduce((a, b) => a + b, 0) : 0);
  return (
    <ol className={styles.options} data-option-count={shown.length} data-revealed={revealed ? "true" : undefined} aria-label="보기">
      {shown.map((option, index) => {
        const correct = revealed && answers.includes(option);
        const count = counts?.[index] ?? 0;
        const percent = sum > 0 ? Math.round((count / sum) * 100) : 0;
        return (
          <li key={option} className={styles.option} data-correct={correct ? "true" : undefined} data-dim={revealed && !correct ? "true" : undefined}>
            <span className={styles.letter} aria-hidden="true">{LETTERS[index]}</span>
            <span className={styles.optionText}>{option}</span>
            {revealed && counts ? <span className={styles.optionCount}>{count}명 · {percent}%</span> : null}
            {correct ? <span className={styles.correctMark}>정답</span> : null}
          </li>
        );
      })}
    </ol>
  );
}

const PODIUM_ORDER = [1, 0, 2];

export function RankingBoard({ options, counts, closed }: { options: readonly string[]; counts: readonly number[]; closed: boolean }): React.ReactElement {
  const rows = rankRows(options, counts);
  const total = rows.reduce((sum, row) => sum + row.count, 0);
  if (total === 0) return <p className={styles.rankEmpty} role="status">아직 투표가 없습니다</p>;
  const top = rows.slice(0, 3);
  const rest = rows.slice(3, 9);
  return (
    <div className={styles.ranking} data-closed={closed ? "true" : undefined}>
      <ol className={styles.podium} aria-label="순위 상위 3팀">
        {PODIUM_ORDER.flatMap((place) => {
          const row = top[place];
          return row ? [(
            <li key={row.index} className={styles.step} data-rank={Math.min(row.rank, 3)} data-place={place + 1}>
              <span className={styles.rankNo}>{row.rank}위</span>
              <span className={styles.rankName}>{row.name}</span>
              <strong className={styles.rankVotes}>{row.count}표</strong>
            </li>
          )] : [];
        })}
      </ol>
      {rest.length ? (
        <ol className={styles.restList} start={4} aria-label="그 밖의 순위">
          {rest.map((row) => (
            <li key={row.index} className={styles.restRow}>
              <span className={styles.restRank}>{row.rank}위</span>
              <span className={styles.restName}>{row.name}</span>
              <strong>{row.count}표</strong>
            </li>
          ))}
        </ol>
      ) : null}
      {rows.length > top.length + rest.length ? <p className={styles.rankMore}>외 {rows.length - top.length - rest.length}개</p> : null}
    </div>
  );
}

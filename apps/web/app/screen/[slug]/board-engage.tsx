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
      <ol className={styles.podium} aria-label="득표 상위 3팀">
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
        <ol className={styles.restList} start={4} aria-label="그 밖의 득표순">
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

// 퀴즈 순위 공개: 정답 수가 많은 순(서버 규칙 server/quiz-score.js, 같은 순위는 공동). 서버가 띄웠을 때만 상위 10명을 보낸다.
// 이름·소속은 럭키드로우 당첨자 공개와 같이 서버가 보낸 그대로 보인다.
export type QuizRankRowView = { rank: number; name: string; company: string; score: number };
/** title: 퀴즈 하나의 순위일 때 그 퀴즈 이름(행사 전체 순위면 빈 값). */
export type QuizRankView = { title: string; quizCount: number; rows: QuizRankRowView[] };

export function parseQuizRank(value: unknown): QuizRankView | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const source = value as Record<string, unknown>;
  const rows = Array.isArray(source.rows) ? source.rows.flatMap((item): QuizRankRowView[] => {
    if (typeof item !== "object" || item === null) return [];
    const row = item as Record<string, unknown>;
    if (!Number.isSafeInteger(row.rank) || !Number.isSafeInteger(row.score)) return [];
    return [{ rank: Number(row.rank), name: typeof row.name === "string" ? row.name : "", company: typeof row.company === "string" ? row.company : "", score: Number(row.score) }];
  }).slice(0, 10) : [];
  return { title: typeof source.title === "string" ? source.title : "", quizCount: Number.isSafeInteger(source.quizCount) ? Number(source.quizCount) : 0, rows };
}

export function QuizRankBoard({ rank }: { rank: QuizRankView }): React.ReactElement {
  const top = rank.rows.slice(0, 3);
  const rest = rank.rows.slice(3, 10);
  const score = (row: QuizRankRowView) => rank.quizCount ? `정답 ${row.score}/${rank.quizCount}` : `정답 ${row.score}`;
  return (
    <div className={styles.ranking} data-closed="true" data-quiz-rank="">
      <ol className={styles.podium} aria-label="퀴즈 순위 상위 3명">
        {PODIUM_ORDER.flatMap((place) => {
          const row = top[place];
          return row ? [(
            <li key={`${place}-${row.rank}`} className={styles.step} data-rank={Math.min(row.rank, 3)} data-place={place + 1}>
              <span className={styles.rankNo}>{row.rank}위</span>
              <span className={styles.rankName}>{row.name || "이름 미등록"}{row.company ? <small className={styles.rankCompany}> {row.company}</small> : null}</span>
              <strong className={styles.rankVotes}>{score(row)}</strong>
            </li>
          )] : [];
        })}
      </ol>
      {rest.length ? (
        <ol className={styles.restList} start={4} aria-label="퀴즈 순위 4~10위">
          {rest.map((row, index) => (
            <li key={`${index}-${row.rank}`} className={styles.restRow}>
              <span className={styles.restRank}>{row.rank}위</span>
              <span className={styles.restName}>{row.name || "이름 미등록"}{row.company ? <small className={styles.rankCompany}> {row.company}</small> : null}</span>
              <strong>{score(row)}</strong>
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}

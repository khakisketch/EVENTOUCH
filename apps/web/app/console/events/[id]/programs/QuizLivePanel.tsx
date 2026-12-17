"use client";

import { useEffect, useState } from "react";
import ProductButton from "../../../../ui/ProductButton";
import ConsoleConfirm from "../../../console-ui/ConsoleConfirm";
import ConsoleFeedback from "../../../console-ui/ConsoleFeedback";
import { lowQuizContrast } from "../../../../../lib/quiz-answer";
import styles from "./programs.module.css";

export type QuizLiveState = {
  active: boolean;
  moduleIds: string[];
  index: number;
  phase: "INTRO" | "QUESTION" | "CLOSED" | "REVEAL" | "END";
  revision: number;
};
export type QuizConfig = { menuTitle: string; textColor: string; bgColor: string };
type QuizModule = { id: string; title: string; order: number };

const PHASE_LABEL: Record<QuizLiveState["phase"], string> = {
  INTRO: "시작 화면", QUESTION: "문제 접수 중", CLOSED: "접수 마감", REVEAL: "정답 공개", END: "종료",
};

export function parseQuizLive(value: unknown): QuizLiveState | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const item = value as Record<string, unknown>;
  const phase = item.phase;
  if (phase !== "INTRO" && phase !== "QUESTION" && phase !== "CLOSED" && phase !== "REVEAL" && phase !== "END") return null;
  return {
    active: item.active === true,
    moduleIds: Array.isArray(item.moduleIds) ? item.moduleIds.filter((id): id is string => typeof id === "string") : [],
    index: Number.isSafeInteger(item.index) ? Number(item.index) : 0,
    phase,
    revision: Number.isSafeInteger(item.revision) ? Number(item.revision) : 0,
  };
}

export function parseQuizConfig(value: unknown): QuizConfig {
  const item = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const text = (field: string) => typeof item[field] === "string" ? item[field] as string : "";
  return { menuTitle: text("menuTitle"), textColor: text("textColor"), bgColor: text("bgColor") };
}

function nextLabel(live: QuizLiveState): string {
  const last = live.index + 1 >= live.moduleIds.length;
  if (live.phase === "INTRO") return "첫 문항 열기";
  if (live.phase === "QUESTION") return "접수 마감";
  if (live.phase === "CLOSED") return "정답 공개";
  return last ? "퀴즈 끝내기" : "다음 문항 열기";
}

export default function QuizLivePanel({ quizzes, live, config, responseCounts, locked, screenHref, send, reload }: {
  quizzes: QuizModule[];
  live: QuizLiveState | null;
  config: QuizConfig;
  responseCounts: Record<string, number>;
  locked: boolean;
  screenHref: string | null;
  send: (command: string, payload: Record<string, unknown>) => Promise<Record<string, unknown>>;
  reload: () => Promise<unknown>;
}) {
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [draft, setDraft] = useState<QuizConfig>(config);
  const [selected, setSelected] = useState<string[]>([]);
  // End and delete are confirmed in place (ConsoleConfirm), never through a native dialog.
  const [confirming, setConfirming] = useState<"end" | "delete" | null>(null);
  const ordered = [...quizzes].sort((a, b) => (a.order || 1e9) - (b.order || 1e9));
  const active = live?.active === true;
  const revision = live?.revision ?? 0;
  const currentId = active && live ? live.moduleIds[live.index] : undefined;
  const current = quizzes.find((quiz) => quiz.id === currentId);
  const disabled = locked || busy;

  // A persistent lock (receipt, retry, permission, archive) that appears while a confirm is open
  // closes it and says so: a modal held busy by a lock that never ends would trap the operator.
  useEffect(() => {
    if (!confirming || !locked) return;
    setConfirming(null);
    setNotice(null);
    setFailure("처리 중이거나 최신 상태를 확인하지 못해 확인을 닫았습니다. 잠금이 풀리면 다시 시도하세요.");
  }, [confirming, locked]);

  async function run(command: string, payload: Record<string, unknown>, done: string) {
    if (disabled) return;
    setBusy(true); setFailure(null); setNotice(null);
    try {
      await send(command, payload);
      setNotice(done);
      await reload();
    } catch (error) {
      setFailure(error instanceof Error ? error.message : "처리하지 못했습니다.");
      await reload();
    } finally { setBusy(false); }
  }

  function move(id: string, by: -1 | 1) {
    const ids = ordered.map((quiz) => quiz.id);
    const at = ids.indexOf(id);
    const to = at + by;
    if (at < 0 || to < 0 || to >= ids.length) return;
    [ids[at], ids[to]] = [ids[to], ids[at]];
    void run("module.reorder", { ids }, "문항 순서를 바꿨습니다.");
  }

  const dirtyConfig = draft.menuTitle !== config.menuTitle || draft.textColor !== config.textColor || draft.bgColor !== config.bgColor;
  const lowContrast = lowQuizContrast(draft.textColor, draft.bgColor);

  return (
    <section className={styles.quizPanel} aria-label="퀴즈 진행">
      <h2>퀴즈 진행</h2>
      {active && live ? (
        <div className={styles.quizStatus} role="status">
          <p><strong>{PHASE_LABEL[live.phase]}</strong>{live.phase !== "INTRO" && current ? ` · ${live.index + 1}/${live.moduleIds.length} ${current.title}` : ""}</p>
          {current && live.phase !== "INTRO" ? <p className={styles.detail}>받은 응답 {responseCounts[current.id] ?? 0}건</p> : null}
          <div className={styles.quizActions}>
            <ProductButton type="button" variant="primary" disabled={disabled}
              onClick={() => void run("quiz.live.next", { expectedRevision: revision }, `${PHASE_LABEL[live.phase]} 다음 단계로 넘겼습니다.`)}>{nextLabel(live)}</ProductButton>
            <ProductButton type="button" variant="ghost" disabled={disabled}
              onClick={() => setConfirming("end")}>종료</ProductButton>
            {screenHref ? <a className={styles.quizLink} href={screenHref} target="_blank" rel="noreferrer">전광판 열기</a> : null}
          </div>
          {confirming === "end" ? <ConsoleConfirm
            summary="퀴즈 진행을 끝낼까요? 열려 있는 문항은 접수가 마감됩니다."
            confirmLabel="진행 끝내기"
            busy={disabled}
            onConfirm={() => { setConfirming(null); void run("quiz.live.end", { expectedRevision: revision }, "퀴즈 진행을 끝냈습니다."); }}
            onCancel={() => setConfirming(null)}
          /> : null}
          <p className={styles.detail}>전광판에서 Space·→ 로 다음 단계, ← 로 이전 화면을 볼 수 있습니다. 운영자 로그인이 된 같은 브라우저에서만 진행됩니다.</p>
        </div>
      ) : (
        <div className={styles.quizStatus}>
          <p className={styles.detail}>문항을 순서대로 한 문항씩 열고, 마감하고, 정답을 공개합니다. 시작하면 전광판은 퀴즈 시작 화면을 보여 줍니다.</p>
          <div className={styles.quizActions}>
            <ProductButton type="button" variant="primary" disabled={disabled || !ordered.length}
              onClick={() => void run("quiz.live.start", { expectedRevision: revision }, "퀴즈 진행을 시작했습니다.")}>퀴즈 진행 시작</ProductButton>
            {screenHref ? <a className={styles.quizLink} href={screenHref} target="_blank" rel="noreferrer">전광판 열기</a> : null}
          </div>
        </div>
      )}
      {failure ? <ConsoleFeedback kind="error">{failure}</ConsoleFeedback> : null}
      {notice ? <p className={styles.detail} role="status">{notice}</p> : null}

      <details className={styles.resultDisclosure}>
        <summary data-disclosure-indicator="">문항 순서·선택 삭제 · {ordered.length}개</summary>
        <ol className={styles.quizOrder}>
          {ordered.map((quiz, index) => (
            <li key={quiz.id}>
              <label>
                <input type="checkbox" checked={selected.includes(quiz.id)} disabled={disabled || active}
                  onChange={(event) => setSelected((ids) => event.target.checked ? [...ids, quiz.id] : ids.filter((id) => id !== quiz.id))} />
                <span>{index + 1}. {quiz.title}</span>
              </label>
              <span className={styles.quizMoves}>
                <ProductButton type="button" variant="ghost" aria-label={`${quiz.title} 위로`} disabled={disabled || active || index === 0} onClick={() => move(quiz.id, -1)}>위로</ProductButton>
                <ProductButton type="button" variant="ghost" aria-label={`${quiz.title} 아래로`} disabled={disabled || active || index === ordered.length - 1} onClick={() => move(quiz.id, 1)}>아래로</ProductButton>
              </span>
            </li>
          ))}
        </ol>
        <p className={styles.detail}>응답이 접수된 문항은 삭제할 수 없습니다.</p>
        <ProductButton type="button" variant="ghost" disabled={disabled || active || !selected.length}
          onClick={() => setConfirming("delete")}>선택 삭제</ProductButton>
        {confirming === "delete" && selected.length ? <ConsoleConfirm
          summary={`선택한 문항 ${selected.length}개를 삭제할까요? 삭제한 문항은 되돌릴 수 없습니다.`}
          confirmLabel={`${selected.length}개 삭제`}
          tone="danger"
          presentation="dialog"
          busy={busy}
          onConfirm={() => { setConfirming(null); void run("module.delete", { ids: selected }, "선택한 문항을 삭제했습니다.").then(() => setSelected([])); }}
          onCancel={() => setConfirming(null)}
        /> : null}
      </details>

      <details className={styles.resultDisclosure}>
        <summary data-disclosure-indicator="">퀴즈 화면 설정</summary>
        <div className={styles.quizConfig}>
          <label htmlFor="quiz-menu-title">참가자 메뉴 이름</label>
          <input id="quiz-menu-title" maxLength={20} value={draft.menuTitle} placeholder="퀴즈" onChange={(event) => setDraft({ ...draft, menuTitle: event.target.value })} />
          <label htmlFor="quiz-text-color">글자색 · #rrggbb</label>
          <input id="quiz-text-color" maxLength={7} value={draft.textColor} placeholder="#111111" onChange={(event) => setDraft({ ...draft, textColor: event.target.value })} />
          <label htmlFor="quiz-bg-color">배경색 · #rrggbb</label>
          <input id="quiz-bg-color" maxLength={7} value={draft.bgColor} placeholder="#ffffff" onChange={(event) => setDraft({ ...draft, bgColor: event.target.value })} />
          {lowContrast ? <p className={styles.fieldError} role="note">글자색과 배경색의 대비가 낮아 읽기 어려울 수 있습니다. 저장은 할 수 있습니다.</p> : null}
          <ProductButton type="button" variant="secondary" disabled={disabled || !dirtyConfig}
            onClick={() => void run("quiz.config.save", { ...draft }, "퀴즈 화면 설정을 저장했습니다.")}>설정 저장</ProductButton>
        </div>
      </details>
    </section>
  );
}

"use client";

// 퀴즈 여러 문제 한 번에 만들기 (owner 2026-12-22): 큰 창에 문제 카드를 쌓고, 한 번에 저장한다.
// 서버는 quiz.bulk.save 하나로 전부 만들거나 하나도 만들지 않는다(server/commands/engagement.js saveQuizBulk).

import { useRef, useState } from "react";
import ProductButton from "../../../../ui/ProductButton";
import ConsoleDialog from "../../../console-ui/ConsoleDialog";
import { useConsoleDraftGuard } from "../../../console-draft-guard";
import { CHOICE_MAX, CHOICE_MIN, choiceIssue } from "../../../../../lib/quiz-choice";
import styles from "./quiz-bulk.module.css";

export const QUIZ_BULK_MAX = 30;
const ANSWERS_MAX = 20;
const LETTERS = ["A", "B", "C", "D", "E", "F"];

type Card = { key: number; title: string; kind: "text" | "choice"; answers: string[]; options: string[]; correct: number };
type CardError = { field: "title" | "answers" | "options" | "card"; message: string };
export type QuizBulkResult = { ok: true } | { ok: false; message: string; field: string | null };
export type QuizBulkPayload = { questions: Array<Record<string, unknown>>; setTitle?: string };

function emptyCard(key: number): Card {
  return { key, title: "", kind: "text", answers: [""], options: ["", ""], correct: 0 };
}
function cardIsBlank(card: Card): boolean {
  return !card.title.trim() && card.answers.every((item) => !item.trim()) && card.options.every((item) => !item.trim());
}
function cardIssue(card: Card): CardError | null {
  if (!card.title.trim()) return { field: "title", message: "문제를 쓰세요." };
  if (card.kind === "choice") {
    const issue = choiceIssue(card.options, card.correct);
    return issue ? { field: "options", message: issue } : null;
  }
  return card.answers.some((item) => item.trim()) ? null : { field: "answers", message: "정답을 1개 이상 쓰세요." };
}

/** 붙여넣은 줄 → 카드. 「문제 | 정답1, 정답2」로 쓰면 정답까지 채운다. */
export function cardsFromLines(text: string, nextKey: () => number): Card[] {
  return text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line) => {
    const bar = line.indexOf("|");
    const title = (bar >= 0 ? line.slice(0, bar) : line).trim();
    const answers = bar >= 0 ? line.slice(bar + 1).split(",").map((item) => item.trim()).filter(Boolean) : [];
    return { ...emptyCard(nextKey()), title: title.slice(0, 100), answers: answers.length ? answers.slice(0, ANSWERS_MAX) : [""] };
  });
}

export default function QuizBulkDialog({ locked, setsFull, onSubmit, onClose }: {
  locked: boolean;
  /** 묶음이 한도(20개)까지 차 있으면 새 묶음을 만들 수 없다. */
  setsFull: boolean;
  onSubmit: (payload: QuizBulkPayload) => Promise<QuizBulkResult>;
  onClose: () => void;
}) {
  const keyRef = useRef(1);
  const nextKey = () => (keyRef.current += 1);
  const [cards, setCards] = useState<Card[]>(() => [emptyCard(1)]);
  const [errors, setErrors] = useState<Record<number, CardError>>({});
  const [topError, setTopError] = useState<string | null>(null);
  const [group, setGroup] = useState(true);
  const [setTitle, setSetTitle] = useState("퀴즈");
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [busy, setBusy] = useState(false);
  const sendingRef = useRef(false);
  const firstFocusRef = useRef<HTMLInputElement>(null);

  const dirty = cards.some((card) => !cardIsBlank(card)) || pasteText.trim() !== "";
  useConsoleDraftGuard(dirty, "작성 중인 퀴즈 문제가 있습니다.");
  const canClose = () => !sendingRef.current && (!dirty || window.confirm("작성 중인 퀴즈 문제가 있습니다. 닫을까요?"));
  const groupName = group && !setsFull && cards.filter((card) => !cardIsBlank(card)).length > 1 ? setTitle.trim() : "";

  function patch(key: number, next: Partial<Card>) {
    setCards((all) => all.map((card) => (card.key === key ? { ...card, ...next } : card)));
    setErrors((all) => { if (!all[key]) return all; const { [key]: _drop, ...rest } = all; return rest; });
  }
  function focusCard(key: number, field: CardError["field"]) {
    window.requestAnimationFrame(() => {
      const card = document.getElementById(`qb-card-${key}`);
      const target = card?.querySelector<HTMLElement>(field === "answers" ? '[data-qb="answers"]' : field === "options" ? '[data-qb="options"]' : '[data-qb="title"]') ?? card;
      card?.scrollIntoView({ block: "center" });
      target?.focus({ preventScroll: true });
    });
  }
  function addCard(after?: number, copy?: Card) {
    if (cards.length >= QUIZ_BULK_MAX) return;
    const fresh = copy ? { ...copy, key: nextKey(), answers: [...copy.answers], options: [...copy.options] } : emptyCard(nextKey());
    setCards((all) => {
      const at = after === undefined ? all.length : all.findIndex((card) => card.key === after) + 1;
      return [...all.slice(0, at), fresh, ...all.slice(at)];
    });
    focusCard(fresh.key, "title");
  }
  function move(key: number, by: -1 | 1) {
    setCards((all) => {
      const at = all.findIndex((card) => card.key === key);
      const to = at + by;
      if (at < 0 || to < 0 || to >= all.length) return all;
      const next = [...all];
      [next[at], next[to]] = [next[to], next[at]];
      return next;
    });
  }
  function remove(key: number) {
    const card = cards.find((item) => item.key === key);
    if (!card || cards.length <= 1) { if (card) patch(key, { ...emptyCard(key) }); return; }
    if (!cardIsBlank(card) && !window.confirm("이 문제를 지울까요?")) return;
    setCards((all) => all.filter((item) => item.key !== key));
  }
  function applyPaste() {
    const added = cardsFromLines(pasteText, nextKey).slice(0, QUIZ_BULK_MAX);
    if (!added.length) { setTopError("붙여넣은 문제가 없습니다. 한 줄에 한 문제씩 쓰세요."); return; }
    setTopError(null);
    setCards((all) => {
      const base = all.length === 1 && cardIsBlank(all[0]) ? [] : all;
      return [...base, ...added].slice(0, QUIZ_BULK_MAX);
    });
    setPasteText(""); setPasteOpen(false);
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || sendingRef.current || locked) return;
    setTopError(null);
    const used = cards.filter((card) => !cardIsBlank(card));
    if (!used.length) { setTopError("문제를 1개 이상 쓰세요."); focusCard(cards[0].key, "title"); return; }
    const found: Record<number, CardError> = {};
    for (const card of used) { const issue = cardIssue(card); if (issue) found[card.key] = issue; }
    const firstBad = used.find((card) => found[card.key]);
    if (firstBad) { setErrors(found); focusCard(firstBad.key, found[firstBad.key].field); return; }
    setErrors({});
    const payload: QuizBulkPayload = {
      questions: used.map((card) => card.kind === "choice"
        ? { title: card.title.trim(), quizKind: "choice", options: card.options.map((item) => item.trim()).filter(Boolean), answer: card.options[card.correct].trim() }
        : { title: card.title.trim(), quizKind: "text", answers: card.answers.map((item) => item.trim()).filter(Boolean) }),
      ...(groupName ? { setTitle: groupName } : {}),
    };
    sendingRef.current = true; setBusy(true);
    try {
      const result = await onSubmit(payload);
      if (result.ok) return;
      const match = result.field ? /^questions\.(\d+)(?:\.(\w+))?$/.exec(result.field) : null;
      const card = match ? used[Number(match[1])] : null;
      if (card) {
        const raw = match?.[2];
        const field: CardError["field"] = raw === "title" ? "title" : raw === "answers" ? "answers" : raw === "options" || raw === "answer" ? "options" : "card";
        setErrors({ [card.key]: { field, message: result.message } });
        focusCard(card.key, field);
      } else setTopError(result.message);
    } finally { sendingRef.current = false; setBusy(false); }
  }

  return (
    <ConsoleDialog title="퀴즈 만들기" titleId="quiz-bulk-title" wide stickyChrome onClose={onClose} busy={busy} canClose={canClose} initialFocusRef={firstFocusRef}
      description="문제를 여러 개 쓰고 한 번에 저장합니다. 저장하면 「준비 중」 퀴즈로 생기고, 라이브 이벤트에서 시작합니다."
      footer={<>
        <span className={styles.count} aria-live="polite">문제 {cards.filter((card) => !cardIsBlank(card)).length}개</span>
        <ProductButton type="button" variant="ghost" disabled={busy} onClick={() => { if (!busy && canClose()) onClose(); }}>취소</ProductButton>
        <ProductButton type="submit" form="quiz-bulk-form" variant="primary" disabled={busy || locked}>
          {busy ? "저장 중…" : `${cards.filter((card) => !cardIsBlank(card)).length || ""}문제 한 번에 만들기`.trim()}
        </ProductButton>
      </>}>
      <form id="quiz-bulk-form" className={styles.form} noValidate onSubmit={(event) => void submit(event)}>
        <div className={styles.tools}>
          <ProductButton type="button" variant="secondary" disabled={busy || cards.length >= QUIZ_BULK_MAX} onClick={() => addCard()}>＋ 문제 추가</ProductButton>
          <ProductButton type="button" variant="ghost" aria-expanded={pasteOpen} aria-controls="qb-paste" disabled={busy} onClick={() => setPasteOpen((open) => !open)}>문제 여러 줄 붙여넣기</ProductButton>
        </div>
        {pasteOpen ? (
          <div id="qb-paste" className={styles.paste}>
            <label htmlFor="qb-paste-text">한 줄에 한 문제 · 정답도 함께 쓰려면 「문제 | 정답1, 정답2」</label>
            <textarea id="qb-paste-text" data-resize-none="true" rows={5} value={pasteText} placeholder={"대한민국의 수도는? | 서울\n가장 큰 행성은? | 목성, 주피터"} onChange={(event) => setPasteText(event.target.value)} />
            <div className={styles.row}>
              <ProductButton type="button" variant="primary" disabled={busy || !pasteText.trim()} onClick={applyPaste}>카드로 추가</ProductButton>
              <ProductButton type="button" variant="ghost" onClick={() => { setPasteText(""); setPasteOpen(false); }}>닫기</ProductButton>
            </div>
          </div>
        ) : null}
        {topError ? <p className={styles.error} role="alert">{topError}</p> : null}
        <ol className={styles.cards} aria-label="퀴즈 문제 목록">
          {cards.map((card, index) => {
            const error = errors[card.key];
            const label = `문제 ${index + 1}`;
            const id = `qb-${card.key}`;
            return (
              <li key={card.key} id={`qb-card-${card.key}`} className={styles.card} data-invalid={error ? "" : undefined} tabIndex={-1}>
                <div className={styles.cardHead}>
                  <h3 className={styles.cardTitle}>{label}</h3>
                  <div className={styles.row}>
                    <ProductButton type="button" variant="ghost" aria-label={`${label} 위로`} disabled={busy || index === 0} onClick={() => move(card.key, -1)}>↑</ProductButton>
                    <ProductButton type="button" variant="ghost" aria-label={`${label} 아래로`} disabled={busy || index === cards.length - 1} onClick={() => move(card.key, 1)}>↓</ProductButton>
                    <ProductButton type="button" variant="ghost" aria-label={`${label} 복제`} disabled={busy || cards.length >= QUIZ_BULK_MAX} onClick={() => addCard(card.key, card)}>복제</ProductButton>
                    <ProductButton type="button" variant="ghost" aria-label={`${label} 삭제`} disabled={busy} onClick={() => remove(card.key)}>삭제</ProductButton>
                  </div>
                </div>
                <div className={styles.field}>
                  <label htmlFor={`${id}-title`}>문제</label>
                  <input id={`${id}-title`} ref={index === 0 ? firstFocusRef : undefined} data-qb="title" maxLength={100} value={card.title} placeholder="예) 대한민국의 수도는?"
                    aria-invalid={error?.field === "title" || undefined} aria-describedby={error ? `${id}-error` : undefined}
                    onChange={(event) => patch(card.key, { title: event.target.value })} />
                </div>
                <fieldset className={styles.kind}>
                  <legend>방식</legend>
                  {(["text", "choice"] as const).map((kind) => (
                    <label key={kind} className={styles.kindOption}>
                      <input type="radio" name={`${id}-kind`} checked={card.kind === kind} onChange={() => patch(card.key, { kind })} />
                      <span>{kind === "text" ? "주관식" : "객관식"}</span>
                    </label>
                  ))}
                </fieldset>
                {card.kind === "text" ? (
                  <div className={styles.field}>
                    <span className={styles.fieldLabel} id={`${id}-answers`}>정답 · 여러 개 등록 가능(대소문자·띄어쓰기는 무시)</span>
                    {card.answers.map((answer, at) => (
                      <div key={at} className={styles.row}>
                        <input data-qb={at === 0 ? "answers" : undefined} maxLength={100} value={answer} placeholder="예) 서울" aria-label={`${label} 정답 ${at + 1}`}
                          aria-invalid={error?.field === "answers" || undefined} aria-describedby={error ? `${id}-error` : undefined}
                          onChange={(event) => patch(card.key, { answers: card.answers.map((item, to) => (to === at ? event.target.value : item)) })} />
                        {card.answers.length > 1 ? <ProductButton type="button" variant="ghost" aria-label={`${label} 정답 ${at + 1} 삭제`} onClick={() => patch(card.key, { answers: card.answers.filter((_, to) => to !== at) })}>삭제</ProductButton> : null}
                      </div>
                    ))}
                    {card.answers.length < ANSWERS_MAX ? <div><ProductButton type="button" variant="ghost" onClick={() => patch(card.key, { answers: [...card.answers, ""] })}>정답 추가</ProductButton></div> : null}
                  </div>
                ) : (
                  <div className={styles.field} role="radiogroup" aria-labelledby={`${id}-options`}>
                    <span className={styles.fieldLabel} id={`${id}-options`}>보기 · 2~6개를 쓰고 정답 보기 옆의 「정답」을 고르세요</span>
                    {card.options.map((option, at) => (
                      <div key={at} className={styles.row}>
                        <span aria-hidden="true" className={styles.letter}>{LETTERS[at]}</span>
                        <input data-qb={at === 0 ? "options" : undefined} maxLength={200} value={option} placeholder={`보기 ${LETTERS[at]}`} aria-label={`${label} 보기 ${LETTERS[at]}`}
                          aria-invalid={error?.field === "options" || undefined} aria-describedby={error ? `${id}-error` : undefined}
                          onChange={(event) => patch(card.key, { options: card.options.map((item, to) => (to === at ? event.target.value : item)) })} />
                        <label className={styles.correct}>
                          <input type="radio" name={`${id}-correct`} checked={card.correct === at} aria-label={`${label} 보기 ${LETTERS[at]}을 정답으로`} onChange={() => patch(card.key, { correct: at })} />
                          <span>정답</span>
                        </label>
                        {card.options.length > CHOICE_MIN ? (
                          <ProductButton type="button" variant="ghost" aria-label={`${label} 보기 ${LETTERS[at]} 삭제`}
                            onClick={() => patch(card.key, { options: card.options.filter((_, to) => to !== at), correct: card.correct === at ? 0 : card.correct > at ? card.correct - 1 : card.correct })}>삭제</ProductButton>
                        ) : null}
                      </div>
                    ))}
                    {card.options.length < CHOICE_MAX ? <div><ProductButton type="button" variant="ghost" onClick={() => patch(card.key, { options: [...card.options, ""] })}>보기 추가</ProductButton></div> : null}
                  </div>
                )}
                {error ? <p className={styles.error} id={`${id}-error`} role="alert">{label}: {error.message}</p> : null}
              </li>
            );
          })}
        </ol>
        <div><ProductButton type="button" variant="secondary" disabled={busy || cards.length >= QUIZ_BULK_MAX} onClick={() => addCard()}>＋ 문제 추가</ProductButton>
          {cards.length >= QUIZ_BULK_MAX ? <span className={styles.hint}> 한 번에 {QUIZ_BULK_MAX}문제까지 만들 수 있습니다.</span> : null}</div>
        <div className={styles.group}>
          <label className={styles.kindOption}>
            <input type="checkbox" checked={group && !setsFull} disabled={setsFull || busy} onChange={(event) => setGroup(event.target.checked)} />
            <span>쓴 순서대로 하나의 묶음으로 저장 · 라이브 이벤트에서 이 순서로 진행합니다(문제가 2개 이상일 때)</span>
          </label>
          {setsFull ? <p className={styles.hint}>퀴즈 묶음이 가득 차 있어(20개) 새 묶음은 만들 수 없습니다.</p> : null}
          {group && !setsFull ? (
            <div className={styles.field}>
              <label htmlFor="qb-set-title">묶음 이름</label>
              <input id="qb-set-title" maxLength={40} value={setTitle} onChange={(event) => setSetTitle(event.target.value)} />
            </div>
          ) : null}
        </div>
      </form>
    </ConsoleDialog>
  );
}

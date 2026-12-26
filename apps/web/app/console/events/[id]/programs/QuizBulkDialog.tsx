"use client";

// 퀴즈 여러 문제 한 번에 만들기 (owner 2026-12-22): 큰 창에 문제 카드를 쌓고, 한 번에 저장한다.
// 서버는 quiz.bulk.save 하나로 전부 만들거나 하나도 만들지 않는다(server/commands/engagement.js saveQuizBulk).

import { eulParticle } from "../../../../../lib/korean-particle.cjs";
import { useRef, useState } from "react";
import ProductButton from "../../../../ui/ProductButton";
import ConsoleDialog from "../../../console-ui/ConsoleDialog";
import { useActionConfirm } from "../../../console-ui/useActionConfirm";
import { useConsoleDraftGuard } from "../../../console-draft-guard";
import { CHOICE_MAX, CHOICE_MIN, choiceIssue } from "../../../../../lib/quiz-choice";
import styles from "./quiz-bulk.module.css";

export const QUIZ_BULK_MAX = 30;
/** 퀴즈 하나(묶음)에 넣을 수 있는 문제 수(서버 한도). */
const QUIZ_SET_MAX_CARDS = 50;
const ANSWERS_MAX = 20;
const LETTERS = ["A", "B", "C", "D", "E", "F"];

export type QuizCard = { key: number; /** 저장된 문제의 id(고치기). */ id?: string; /** 받은 답이 있어 못 바꾸는 문제. */ locked?: boolean; title: string; kind: "text" | "choice"; answers: string[]; options: string[]; correct: number };
type CardError = { field: "title" | "answers" | "options" | "card"; message: string };
export type QuizBulkResult = { ok: true } | { ok: false; message: string; field: string | null; /** 응답을 놓쳐 저장됐는지 모른다. */ unsure?: boolean };
export type QuizBulkPayload = { questions: Array<Record<string, unknown>>; setTitle?: string };

type Card = QuizCard;
/** 라이브 이벤트 현황의 팝업: 이름 붙은 퀴즈 하나를 만들거나 통째로 고친다. */
export type QuizBoardMode = {
  heading: string;
  /** null이면 이름 칸이 없다(묶음 없는 전체 문제). */
  title: string | null;
  cards: QuizCard[];
  /** 저장할 수 없는 까닭(진행 중 등). */
  blocked?: string;
  /** 새로 만들 때만 「저장하고 띄우기」가 있다. */
  canLaunch: boolean;
  onSave: (title: string, cards: QuizCard[], launch: boolean) => Promise<QuizBulkResult>;
};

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

export default function QuizBulkDialog({ locked, setsFull, onSubmit, onClose, board }: {
  locked: boolean;
  /** 묶음이 한도(20개)까지 차 있으면 새 묶음을 만들 수 없다. */
  setsFull: boolean;
  onSubmit?: (payload: QuizBulkPayload) => Promise<QuizBulkResult>;
  onClose: () => void;
  board?: QuizBoardMode;
}) {
  const maxCards = board ? QUIZ_SET_MAX_CARDS : QUIZ_BULK_MAX;
  const keyRef = useRef(Math.max(1, ...(board?.cards.map((card) => card.key) ?? [])));
  const launchRef = useRef(false);
  const nextKey = () => (keyRef.current += 1);
  const [cards, setCards] = useState<Card[]>(() => (board?.cards.length ? board.cards : [emptyCard(1)]));
  const [initial] = useState(() => JSON.stringify([board?.title ?? "", cards]));
  const [errors, setErrors] = useState<Record<number, CardError>>({});
  const [topError, setTopError] = useState<string | null>(null);
  const [group, setGroup] = useState(true);
  const [setTitle, setSetTitle] = useState(board ? board.title ?? "" : "퀴즈");
  const [titleError, setTitleError] = useState<string | null>(null);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [busy, setBusy] = useState(false);
  // 응답을 놓쳤으면 내용을 잠가 같은 요청만 다시 보낸다(현황 팝업). 내용을 바꿔 보내면 같은 퀴즈가 두 번 생길 수 있다.
  const [unsure, setUnsure] = useState(false);
  const frozen = busy || unsure;
  const sendingRef = useRef(false);
  const firstFocusRef = useRef<HTMLInputElement>(null);

  const dirty = board ? JSON.stringify([board.title === null ? "" : setTitle, cards]) !== initial : cards.some((card) => !cardIsBlank(card)) || pasteText.trim() !== "";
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
    if (cards.length >= maxCards) return;
    const fresh = copy ? { ...copy, id: undefined, locked: undefined, key: nextKey(), answers: [...copy.answers], options: [...copy.options] } : emptyCard(nextKey());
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
  const removeConfirm = useActionConfirm();
  function remove(key: number) {
    const card = cards.find((item) => item.key === key);
    if (card?.locked) return;
    if (!card || cards.length <= 1) { if (card) patch(key, { ...emptyCard(key) }); return; }
    const drop = () => setCards((all) => all.filter((item) => item.key !== key));
    if (cardIsBlank(card)) { drop(); return; }
    removeConfirm.ask({ summary: "이 문제를 지울까요?", confirmLabel: "문제 삭제", danger: true, run: drop });
  }
  function applyPaste() {
    const added = cardsFromLines(pasteText, nextKey).slice(0, QUIZ_BULK_MAX);
    if (!added.length) { setTopError("붙여넣은 문제가 없습니다. 한 줄에 한 문제씩 쓰세요."); return; }
    setTopError(null);
    setCards((all) => {
      const base = all.length === 1 && cardIsBlank(all[0]) ? [] : all;
      return [...base, ...added].slice(0, maxCards);
    });
    setPasteText(""); setPasteOpen(false);
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || sendingRef.current || locked) return;
    setTopError(null); setTitleError(null);
    if (board && board.title !== null && !setTitle.trim()) { setTitleError("퀴즈 이름을 쓰세요."); document.getElementById("qb-board-title")?.focus(); return; }
    const used = cards.filter((card) => !cardIsBlank(card));
    if (!used.length) { setTopError("문제를 1개 이상 쓰세요."); focusCard(cards[0].key, "title"); return; }
    const found: Record<number, CardError> = {};
    for (const card of used) { const issue = card.locked ? null : cardIssue(card); if (issue) found[card.key] = issue; }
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
      const result = board ? await board.onSave(setTitle.trim(), used, launchRef.current) : onSubmit ? await onSubmit(payload) : { ok: true as const };
      if (result.ok) return;
      setUnsure(Boolean(board && result.unsure));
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
    <>
    <ConsoleDialog title={board?.heading ?? "퀴즈 만들기"} titleId="quiz-bulk-title" wide stickyChrome onClose={onClose} busy={busy} canClose={canClose} initialFocusRef={firstFocusRef}
      description={board ? undefined : "문제를 여러 개 쓰고 한 번에 저장합니다. 저장하면 「준비 중」 퀴즈로 생기고, 라이브 이벤트에서 시작합니다."}
      footer={<>
        <span className={styles.count} aria-live="polite">문제 {cards.filter((card) => !cardIsBlank(card)).length}개</span>
        <ProductButton type="button" variant="ghost" disabled={busy} onClick={() => { if (!busy && canClose()) onClose(); }}>취소</ProductButton>
        {board ? (
          <>
            {board.canLaunch && !unsure ? <ProductButton type="submit" form="quiz-bulk-form" variant="secondary" disabled={busy || locked} onClick={() => { launchRef.current = false; }}>저장만 하기</ProductButton> : null}
            <ProductButton type="submit" form="quiz-bulk-form" variant="primary" disabled={busy || locked || Boolean(board.blocked)} onClick={() => { if (!unsure) launchRef.current = board.canLaunch; }} data-editor-save="">
              {busy ? "저장 중…" : unsure ? "다시 확인" : board.canLaunch ? "저장하고 띄우기" : "저장"}
            </ProductButton>
          </>
        ) : <ProductButton type="submit" form="quiz-bulk-form" variant="primary" disabled={busy || locked}>
          {busy ? "저장 중…" : `${cards.filter((card) => !cardIsBlank(card)).length || ""}문제 한 번에 만들기`.trim()}
        </ProductButton>}
      </>}>
      <form id="quiz-bulk-form" className={styles.form} noValidate onSubmit={(event) => void submit(event)}>
        {board?.blocked ? <p className={styles.error} role="note">{board.blocked}</p> : null}
        {board && board.title !== null ? (
          <div className={styles.field}>
            <label htmlFor="qb-board-title">퀴즈 이름</label>
            <input id="qb-board-title" maxLength={40} disabled={unsure} value={setTitle} placeholder="예) 점심 퀴즈" aria-invalid={titleError ? true : undefined} aria-describedby={titleError ? "qb-board-title-error" : undefined}
              onChange={(event) => { setSetTitle(event.target.value); setTitleError(null); }} />
            {titleError ? <p className={styles.error} id="qb-board-title-error" role="alert">{titleError}</p> : null}
          </div>
        ) : null}
        <div className={styles.tools}>
          {board ? null : <ProductButton type="button" variant="secondary" disabled={busy || cards.length >= QUIZ_BULK_MAX} onClick={() => addCard()}>＋ 문제 추가</ProductButton>}
          <ProductButton type="button" variant="ghost" aria-expanded={pasteOpen} aria-controls="qb-paste" disabled={frozen} onClick={() => setPasteOpen((open) => !open)}>문제 여러 줄 붙여넣기</ProductButton>
        </div>
        {pasteOpen ? (
          <div id="qb-paste" className={styles.paste}>
            <label htmlFor="qb-paste-text">한 줄에 한 문제 · 정답도 함께 쓰려면 「문제 | 정답1, 정답2」</label>
            <textarea id="qb-paste-text" data-resize-none="true" rows={5} value={pasteText} placeholder={"대한민국의 수도는? | 서울\n가장 큰 행성은? | 목성, 주피터"} onChange={(event) => setPasteText(event.target.value)} />
            <div className={styles.row}>
              <ProductButton type="button" variant="primary" disabled={frozen || !pasteText.trim()} onClick={applyPaste}>카드로 추가</ProductButton>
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
                    <ProductButton type="button" variant="ghost" aria-label={`${label} 위로`} disabled={frozen || index === 0} onClick={() => move(card.key, -1)}>↑ 위로</ProductButton>
                    <ProductButton type="button" variant="ghost" aria-label={`${label} 아래로`} disabled={frozen || index === cards.length - 1} onClick={() => move(card.key, 1)}>↓ 아래로</ProductButton>
                    <ProductButton type="button" variant="ghost" aria-label={`${label} 복제`} disabled={frozen || cards.length >= maxCards} onClick={() => addCard(card.key, card)}>복사</ProductButton>
                    <ProductButton type="button" variant="ghost" aria-label={`${label} 삭제`} disabled={frozen || card.locked} onClick={() => remove(card.key)}>삭제</ProductButton>
                  </div>
                </div>
                {card.locked ? <p className={styles.hint}>받은 답이 있어 내용은 바꿀 수 없습니다. 순서만 바꿀 수 있습니다.</p> : null}
                <fieldset className={styles.cardBody} disabled={card.locked || frozen}>
                <legend className="sr-only">{label} 내용</legend>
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
                          <input type="radio" name={`${id}-correct`} checked={card.correct === at} aria-label={`${label} 보기 ${LETTERS[at]}${eulParticle(LETTERS[at])} 정답으로`} onChange={() => patch(card.key, { correct: at })} />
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
                </fieldset>
                {error ? <p className={styles.error} id={`${id}-error`} role="alert">{label}: {error.message}</p> : null}
              </li>
            );
          })}
        </ol>
        <div><ProductButton type="button" variant="secondary" disabled={frozen || cards.length >= maxCards} onClick={() => addCard()}>＋ 문제 추가</ProductButton>
          {cards.length >= maxCards ? <span className={styles.hint}> 한 번에 {maxCards}문제까지 만들 수 있습니다.</span> : null}</div>
        {board ? null : <div className={styles.group}>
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
        </div>}
      </form>
    </ConsoleDialog>
    {removeConfirm.dialog}
    </>
  );
}

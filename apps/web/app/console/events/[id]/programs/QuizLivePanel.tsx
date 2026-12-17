"use client";

import { useEffect, useRef, useState } from "react";
import ProductButton from "../../../../ui/ProductButton";
import ProductSelect from "../../../../ui/ProductSelect";
import ConsoleConfirm from "../../../console-ui/ConsoleConfirm";
import ConsoleFeedback from "../../../console-ui/ConsoleFeedback";
import { lowQuizContrast } from "../../../../../lib/quiz-answer";
import { useScreensView } from "./use-screens";
import styles from "./programs.module.css";

export type QuizLiveState = {
  active: boolean;
  moduleIds: string[];
  index: number;
  phase: "INTRO" | "QUESTION" | "CLOSED" | "REVEAL" | "END";
  revision: number;
  /** Set when the run was started from a 퀴즈 묶음 (null/absent = 전체 문항). */
  setId?: string;
  setTitle?: string;
};
export type QuizSet = { id: string; title: string; moduleIds: string[] };
export type QuizConfig = { menuTitle: string; textColor: string; bgColor: string };
type QuizModule = { id: string; title: string; order: number; revealed?: boolean; answers?: string[] };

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
    ...(typeof item.setId === "string" && item.setId ? { setId: item.setId, setTitle: typeof item.setTitle === "string" ? item.setTitle : "" } : {}),
  };
}

export function parseQuizSets(value: unknown): QuizSet[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return [];
    const item = entry as Record<string, unknown>;
    if (typeof item.id !== "string" || !item.id) return [];
    return [{
      id: item.id,
      title: typeof item.title === "string" ? item.title : "",
      moduleIds: Array.isArray(item.moduleIds) ? item.moduleIds.filter((id): id is string => typeof id === "string") : [],
    }];
  });
}

export function parseQuizConfig(value: unknown): QuizConfig {
  const item = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const text = (field: string) => typeof item[field] === "string" ? item[field] as string : "";
  return { menuTitle: text("menuTitle"), textColor: text("textColor"), bgColor: text("bgColor") };
}

// `more`: unrevealed questions added during the run that the queue has not picked up yet (an all-questions run only).
// Two presses per question, like slides: show the question, then show the answer; the next press moves on.
function isLastQuestion(live: QuizLiveState, more: number): boolean {
  return live.index + 1 >= live.moduleIds.length && more === 0;
}

function nextLabel(live: QuizLiveState, more: number): string {
  if (live.phase === "INTRO") return "첫 문제 보이기";
  if (live.phase === "QUESTION" || live.phase === "CLOSED") return "정답 보이기";
  return isLastQuestion(live, more) ? "마지막 — 퀴즈 끝내기" : "다음 문제";
}

function typingTarget(target: EventTarget | null, key: string): boolean {
  const element = target instanceof HTMLElement ? target : null;
  if (!element) return false;
  if (element.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(element.tagName)) return true;
  // A focused button/link already activates itself with Enter or Space: pressing it here would fire twice.
  return (key === "Enter" || key === " ") && ["BUTTON", "A", "SUMMARY"].includes(element.tagName);
}

export default function QuizLivePanel({ eventId, quizzes, sets, live, config, responseCounts, locked, screenHref, send, reload }: {
  eventId: string;
  quizzes: QuizModule[];
  sets: QuizSet[];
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
  const [setName, setSetName] = useState("");
  const [runSetId, setRunSetId] = useState("");
  // 보여 줄 화면: null = 손대지 않음(기본값을 쓴다).
  const [pickMain, setPickMain] = useState<boolean | null>(null);
  const [pickScreens, setPickScreens] = useState<string[] | null>(null);
  // End and delete are confirmed in place (ConsoleConfirm), never through a native dialog.
  const [confirming, setConfirming] = useState<"end" | "delete" | null>(null);
  const ordered = [...quizzes].sort((a, b) => (a.order || 1e9) - (b.order || 1e9));
  const active = live?.active === true;
  const revision = live?.revision ?? 0;
  const currentId = active && live ? live.moduleIds[live.index] : undefined;
  const current = quizzes.find((quiz) => quiz.id === currentId);
  const more = active && live && !live.setId
    ? quizzes.filter((quiz) => !quiz.revealed && !live.moduleIds.slice(0, live.index + 1).includes(quiz.id) && !live.moduleIds.includes(quiz.id)).length
    : 0;
  const disabled = locked || busy;
  const screensRead = useScreensView(eventId, true, !active);
  const liveScreens = screensRead.read === "ready" && screensRead.view ? screensRead.view.screens.filter((screen) => !screen.revokedAt) : [];
  const defaultScreens = liveScreens.filter((screen) => screen.content.kind === "quiz").map((screen) => screen.id);
  const chosenScreens = (pickScreens ?? defaultScreens).filter((id) => liveScreens.some((screen) => screen.id === id));
  // 이미 「퀴즈 진행」을 보이는 스크린이 있으면 대형 화면은 기본으로 끈다. 아무것도 고르지 않았으면 대형 화면이 기본이다.
  const chosenMain = pickMain ?? chosenScreens.length === 0;
  const chosenSet = sets.find((set) => set.id === runSetId) ?? null;
  // 목록에서 사라진 묶음(다른 창에서 삭제)을 고른 채로 두지 않는다.
  const effectiveSetId = chosenSet ? chosenSet.id : "";
  const liveCount = (set: QuizSet) => set.moduleIds.filter((id) => quizzes.some((quiz) => quiz.id === id)).length;
  const startBlocked = chosenSet ? liveCount(chosenSet) === 0 : !ordered.length;

  // A persistent lock (receipt, retry, permission, archive) that appears while a confirm is open
  // closes it and says so: a modal held busy by a lock that never ends would trap the operator.
  useEffect(() => {
    if (!confirming || !locked) return;
    setConfirming(null);
    setNotice(null);
    setFailure("처리 중이거나 최신 상태를 확인하지 못해 확인을 닫았습니다. 잠금이 풀리면 다시 시도하세요.");
  }, [confirming, locked]);

  // A key auto-repeat or a clicker double press must not send two commands for one revision.
  const pressing = useRef(false);
  async function run(command: string, payload: Record<string, unknown>, done: string) {
    if (disabled || pressing.current) return;
    pressing.current = true;
    setBusy(true); setFailure(null); setNotice(null);
    try {
      await send(command, payload);
      setNotice(done);
      await reload();
    } catch (error) {
      setFailure(error instanceof Error ? error.message : "처리하지 못했습니다.");
      await reload();
    } finally { pressing.current = false; setBusy(false); }
  }

  function move(id: string, by: -1 | 1) {
    const ids = ordered.map((quiz) => quiz.id);
    const at = ids.indexOf(id);
    const to = at + by;
    if (at < 0 || to < 0 || to >= ids.length) return;
    [ids[at], ids[to]] = [ids[to], ids[at]];
    void run("module.reorder", { ids }, "문항 순서를 바꿨습니다.");
  }

  function advance() {
    if (!active || !live) return;
    if (live.phase === "REVEAL" && isLastQuestion(live, more)) { setConfirming("end"); return; }
    void run("quiz.live.next", { expectedRevision: revision }, `${nextLabel(live, more)} 단계로 넘겼습니다.`);
  }
  const advanceRef = useRef(advance);
  advanceRef.current = advance;
  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      if (!["ArrowRight", " ", "Spacebar", "PageDown", "Enter"].includes(event.key)) return;
      if (typingTarget(event.target, event.key) || document.querySelector("dialog[open], [role=dialog]")) return;
      event.preventDefault();
      advanceRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active]);

  const dirtyConfig = draft.menuTitle !== config.menuTitle || draft.textColor !== config.textColor || draft.bgColor !== config.bgColor;
  const lowContrast = lowQuizContrast(draft.textColor, draft.bgColor);

  return (
    <section className={styles.quizPanel} id="quiz-live-panel" tabIndex={-1} aria-label="퀴즈 진행">
      <h2>퀴즈 진행</h2>
      {active && live ? (
        <div className={styles.quizStatus} role="status">
          {live.setId ? <p className={styles.detail}>진행 중인 묶음 · <strong>{live.setTitle || "이름 없는 묶음"}</strong></p> : null}
          {current && live.phase !== "INTRO" ? (
            <div className={styles.quizNow}>
              <p className={styles.quizNowCount}>{live.index + 1} / {live.moduleIds.length}</p>
              <p className={styles.quizNowTitle}>{current.title}</p>
              <p className={styles.detail}>정답(운영자 확인용) · {(current.answers ?? []).join(" · ") || "없음"} · 받은 응답 {responseCounts[current.id] ?? 0}건</p>
            </div>
          ) : <p><strong>{PHASE_LABEL[live.phase]}</strong> · 첫 문제를 보이면 선택한 화면과 휴대폰에 문제가 나갑니다.</p>}
          <div className={styles.quizActions}>
            <ProductButton type="button" variant="primary" className={styles.quizMain} disabled={disabled}
              onClick={advance}>{nextLabel(live, more)}</ProductButton>
            <ProductButton type="button" variant="ghost" disabled={disabled}
              onClick={() => setConfirming("end")}>퀴즈 끝내기</ProductButton>
            {screenHref ? <a className={styles.quizLink} href={screenHref} target="_blank" rel="noreferrer">전광판 열기</a> : null}
          </div>
          <p className={styles.detail}>→ · Space · 클리커로도 넘길 수 있습니다</p>
          {confirming === "end" ? <ConsoleConfirm
            summary="퀴즈 진행을 끝낼까요? 열려 있는 문항은 접수가 마감됩니다."
            confirmLabel="진행 끝내기"
            busy={disabled}
            onConfirm={() => { setConfirming(null); void run("quiz.live.end", { expectedRevision: revision }, "퀴즈 진행을 끝냈습니다."); }}
            onCancel={() => setConfirming(null)}
          /> : null}
        </div>
      ) : (
        <div className={styles.quizStatus}>
          <p className={styles.detail}>버튼을 누를 때마다 질문, 정답, 다음 질문 순서로 넘어갑니다. 시작하면 고른 화면에 퀴즈 시작 화면이 나옵니다.</p>
          <div className={styles.quizPick}>
            <label htmlFor="quiz-run-set">진행할 문항</label>
            <ProductSelect id="quiz-run-set" value={effectiveSetId} disabled={disabled} onChange={(event) => setRunSetId(event.target.value)}>
              <option value="">전체 문항 · {ordered.length}개</option>
              {sets.map((set) => <option key={set.id} value={set.id}>{set.title || "이름 없는 묶음"} · {liveCount(set) ? `${liveCount(set)}개` : "비어 있음"}</option>)}
            </ProductSelect>
            {chosenSet && liveCount(chosenSet) === 0 ? <p className={styles.fieldError} role="note">이 묶음은 문항이 없어 시작할 수 없습니다. 문항을 다시 담아 저장하세요.</p> : null}
          </div>
          {screensRead.read === "ready" ? (
            <fieldset className={styles.quizScreens}>
              <legend>보여 줄 화면</legend>
              <label><input type="checkbox" checked={chosenMain} disabled={disabled} onChange={(event) => setPickMain(event.target.checked)} /><span>행사 대형 화면</span></label>
              {liveScreens.map((screen) => (
                <label key={screen.id}>
                  <input type="checkbox" checked={chosenScreens.includes(screen.id)} disabled={disabled}
                    onChange={(event) => setPickScreens(event.target.checked ? [...chosenScreens, screen.id] : chosenScreens.filter((id) => id !== screen.id))} />
                  <span>{screen.name} · {screen.presence.connected ? "연결됨" : "연결 안 됨"}</span>
                </label>
              ))}
              {!chosenMain && !chosenScreens.length ? <p className={styles.detail}>화면을 고르지 않으면 휴대폰에서만 진행됩니다.</p> : null}
            </fieldset>
          ) : null}
          <div className={styles.quizActions}>
            <ProductButton type="button" variant="primary" disabled={disabled || startBlocked}
              onClick={() => void run("quiz.live.start", { expectedRevision: revision, ...(chosenSet ? { setId: chosenSet.id } : {}), ...(screensRead.read === "ready" ? { screens: { main: chosenMain, screenIds: chosenScreens } } : {}) }, "퀴즈 진행을 시작했습니다.")}>퀴즈 진행 시작</ProductButton>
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
        <div className={styles.quizPick}>
          <label htmlFor="quiz-set-name">체크한 문항을 묶음으로 저장 · 묶음 이름</label>
          <input id="quiz-set-name" maxLength={40} value={setName} placeholder="예: 입장 퀴즈" disabled={disabled || active}
            onChange={(event) => setSetName(event.target.value)} />
          <ProductButton type="button" variant="secondary" disabled={disabled || active || !selected.length || !setName.trim()}
            onClick={() => void run("quiz.set.save", { title: setName.trim(), moduleIds: ordered.map((quiz) => quiz.id).filter((id) => selected.includes(id)) }, "묶음으로 저장했습니다.").then(() => { setSetName(""); setSelected([]); })}>묶음으로 저장</ProductButton>
        </div>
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
        <summary data-disclosure-indicator="">퀴즈 묶음 · {sets.length}개</summary>
        {sets.length ? (
          <ul className={styles.quizSets}>
            {sets.map((set) => <QuizSetRow key={`${set.id}:${set.title}:${set.moduleIds.join(",")}`} set={set} quizzes={quizzes}
              running={active && live?.setId === set.id} disabled={disabled} run={run} />)}
          </ul>
        ) : <p className={styles.detail}>아직 묶음이 없습니다. 문항을 체크하고 이름을 붙여 저장하면 묶음이 만들어집니다.</p>}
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

function QuizSetRow({ set, quizzes, running, disabled, run }: {
  set: QuizSet;
  quizzes: QuizModule[];
  running: boolean;
  disabled: boolean;
  run: (command: string, payload: Record<string, unknown>, done: string) => Promise<void>;
}) {
  const [title, setTitle] = useState(set.title);
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const titleOf = (id: string) => quizzes.find((quiz) => quiz.id === id)?.title ?? "";
  const ids = set.moduleIds.filter((id) => titleOf(id));
  const locked = disabled || running;

  function move(id: string, by: -1 | 1) {
    const next = [...ids];
    const at = next.indexOf(id);
    const to = at + by;
    if (at < 0 || to < 0 || to >= next.length) return;
    [next[at], next[to]] = [next[to], next[at]];
    void run("quiz.set.save", { id: set.id, title: set.title, moduleIds: next }, "묶음의 문항 순서를 바꿨습니다.");
  }

  return (
    <li className={styles.quizSet}>
      <p><strong>{set.title || "이름 없는 묶음"}</strong> · {ids.length ? `${ids.length}문항` : "비어 있음"}{running ? " · 진행 중" : ""}</p>
      {ids.length ? (
        <ol className={styles.quizOrder}>
          {ids.map((id, index) => (
            <li key={id}>
              <span>{index + 1}. {titleOf(id)}</span>
              <span className={styles.quizMoves}>
                <ProductButton type="button" variant="ghost" aria-label={`${titleOf(id)} 위로`} disabled={locked || index === 0} onClick={() => move(id, -1)}>위로</ProductButton>
                <ProductButton type="button" variant="ghost" aria-label={`${titleOf(id)} 아래로`} disabled={locked || index === ids.length - 1} onClick={() => move(id, 1)}>아래로</ProductButton>
              </span>
            </li>
          ))}
        </ol>
      ) : <p className={styles.detail}>문항이 모두 삭제되어 비어 있습니다. 이 묶음은 시작할 수 없으니 삭제하고 다시 만드세요.</p>}
      {editing ? (
        <div className={styles.quizPick}>
          <label htmlFor={`quiz-set-title-${set.id}`}>묶음 이름</label>
          <input id={`quiz-set-title-${set.id}`} maxLength={40} value={title} onChange={(event) => setTitle(event.target.value)} />
          <div className={styles.quizActions}>
            <ProductButton type="button" variant="secondary" disabled={locked || !title.trim() || !ids.length}
              onClick={() => void run("quiz.set.save", { id: set.id, title: title.trim(), moduleIds: ids }, "묶음 이름을 바꿨습니다.").then(() => setEditing(false))}>이름 저장</ProductButton>
            <ProductButton type="button" variant="ghost" onClick={() => { setEditing(false); setTitle(set.title); }}>취소</ProductButton>
          </div>
        </div>
      ) : (
        <div className={styles.quizActions}>
          <ProductButton type="button" variant="ghost" disabled={locked} onClick={() => setEditing(true)}>이름 바꾸기</ProductButton>
          <ProductButton type="button" variant="ghost" disabled={locked} onClick={() => setRemoving(true)}>묶음 삭제</ProductButton>
        </div>
      )}
      {running ? <p className={styles.detail}>진행 중인 묶음은 바꾸거나 지울 수 없습니다.</p> : null}
      {removing ? <ConsoleConfirm
        summary={`‘${set.title || "이름 없는 묶음"}’ 묶음을 삭제할까요? 문항은 그대로 남습니다.`}
        confirmLabel="묶음 삭제"
        tone="danger"
        busy={disabled}
        onConfirm={() => { setRemoving(false); void run("quiz.set.delete", { id: set.id }, "묶음을 삭제했습니다."); }}
        onCancel={() => setRemoving(false)}
      /> : null}
    </li>
  );
}

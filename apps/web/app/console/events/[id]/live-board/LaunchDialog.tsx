"use client";

// 라이브 이벤트 현황의 실행 팝업 (owner 2026-12-22): 카드를 누르면 「어느 화면에 띄울까요?」 → 「실행」 한 번에 필요한 열기·시작·띄우기를
// 기존 명령으로 차례대로 보내고, 같은 팝업이 조작 패널(종류별 큰 버튼 1~2개 + 화면에서 내리기)로 바뀐다.
// 화면은 여러 개를 함께 고른다(체크): 발표 화면(HDMI, 이 기기에서 새 창) · 행사 대형 화면 · 연결한 독립 스크린들 · 참가자 휴대폰.
// 고른 대형 화면 모두에 띄우고(행사 대형 화면은 display.set, 독립 스크린들은 screen.content.set 한 번), 참가자 휴대폰을 고르면
// 참가자 화면이 그 이벤트를 바로 띄운다(attendee.spotlight.set). 마지막 선택은 이 브라우저에 기억한다(localStorage, 서버 값 아님).
// 권한·개정 검사·영수증은 서버 명령이 그대로 맡는다.

import { eunParticle } from "../../../../../lib/korean-particle.cjs";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import ProductButton from "../../../../ui/ProductButton";
import ConsoleConfirm from "../../../console-ui/ConsoleConfirm";
import ConsoleDialog from "../../../console-ui/ConsoleDialog";
import { followScreenText } from "../programs/follow-screens";
import ConsoleNotice from "../../../console-ui/ConsoleNotice";
import StatusPill, { type StatusPillTone } from "../../../console-ui/StatusPill";
import {
  CARD_KIND_LABEL, CARD_STATE_LABEL, allowedTargets, controls, defaultTargets, friendlyError, isProgramCard, launchSteps, lowerSteps, mainShows, openQuizIds,
  parseTargetKeys, phonesShow, screensShowing, showWhere, spread, targetKey, targetKeys,
  type BoardCard, type BoardScreen, type BoardSource, type Control, type Step, type Target,
} from "./live-board-model";
import { openPresentation } from "./ScreenConnection";
import ScreenPreview from "./ScreenPreview";
import { downloadTextFile, responsesCsv, responsesFilename } from "../programs/ProgramDetailParts";
import type { RunOutcome } from "./use-run-command";
import styles from "./live-board.module.css";

/** 연결한 독립 스크린 한 대(이름·연결 상태)와 현황 모델이 쓰는 모양. */
export type ScreenChoice = BoardScreen & { connection: { tone: StatusPillTone; label: string } };

/**
 * 무대 추첨의 「돌리기/멈추기」 자리(draws/DrawRunControls). 없으면 기존 추첨·칸 공개 버튼을 쓴다.
 * 들어온 컴포넌트는 같은 명령 길(send)과 끝난 뒤 다시 읽기(onDone)를 받는다.
 */
export type DrawRunSlot = (props: { programId: string; moduleId: string; showOnScreen: boolean; send: Send; onDone: () => void }) => ReactNode;

type Send = (command: string, payload: Record<string, unknown>) => Promise<RunOutcome>;

const STATE_TONE: Record<BoardCard["state"], StatusPillTone> = { ready: "info", live: "ok", onAir: "live", done: "neutral" };

function storageKey(eventId: string): string { return `eventouch:liveBoard:target:${eventId}`; }
export function rememberedTargets(eventId: string): Target[] {
  try { return parseTargetKeys(window.localStorage.getItem(storageKey(eventId))); } catch { return []; }
}
function remember(eventId: string, targets: Target[]) {
  try { window.localStorage.setItem(storageKey(eventId), targetKeys(targets)); } catch { /* 저장이 막혀도 이번 실행에는 쓴다 */ }
}

export function targetName(target: Target, screens: ScreenChoice[]): string {
  if (target.kind === "hdmi") return "발표 화면";
  if (target.kind === "main") return "행사 대형 화면";
  if (target.kind === "phones") return "참가자 휴대폰";
  return screens.find((screen) => screen.id === target.id)?.name || "독립 스크린";
}

const TARGET_HINT: Record<Target["kind"], string> = {
  hdmi: "HDMI로 연결한 프로젝터·TV. 이 기기에서 새 창으로 엽니다",
  main: "다른 기기에서 행사 대형 화면 주소로 연 화면",
  screen: "이 스크린에도 띄웁니다",
  phones: "참가자 화면에 이 이벤트가 바로 뜹니다",
};

function TargetIcon({ kind }: { kind: Target["kind"] }) {
  return (
    <svg className={styles.pickIcon} viewBox="0 0 24 24" aria-hidden="true">
      {kind === "phones" ? <><rect x="7" y="3" width="10" height="18" rx="2" /><path d="M11 18h2" /></>
        : kind === "screen" ? <><rect x="3" y="8" width="18" height="12" rx="2" /><path d="M8 3l4 5 4-5" /></>
        : <><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M12 16v4M8 20h8" /></>}
    </svg>
  );
}

export default function LaunchDialog({ eventId, eventSlug, card, source, screens, following = 0, screenOn, canRun, send, replacing, onChanged, onFollow, onClose, onSettings, onLuckyDraw, drawRunSlot }: {
  eventId: string;
  eventSlug: string;
  card: BoardCard;
  source: BoardSource;
  screens: ScreenChoice[];
  /** 행사 대형 화면을 따라가는 독립 스크린 수: 대형 화면에 띄우면 함께 바뀐다고 알린다(기획서 6.3). */
  following?: number;
  screenOn: boolean;
  /** 이 계정이 진행 명령을 보낼 수 있는지. */
  canRun: boolean;
  send: Send;
  /** 지금 대형 화면·참가자 휴대폰에 떠 있는 다른 카드 이름(띄우면 내려간다고 알린다). */
  replacing?: { main?: string; phones?: string };
  /** 명령이 끝나면 현황을 다시 읽는다. */
  onChanged: () => void;
  /** 장면 ←/→처럼 조작이 다른 카드로 옮겨 갈 때. */
  onFollow: (key: string) => void;
  onClose: () => void;
  /** 「설정」 팝업으로 바꿔 연다. 설정할 것이 없으면 없다. */
  onSettings?: () => void;
  /** 럭키번호 카드의 「무대 추첨 만들기」: 만들기 팝업을 연다(만들 권한이 있을 때만 준다). */
  onLuckyDraw?: () => void;
  drawRunSlot?: DrawRunSlot;
}) {
  const allowed = useMemo(() => allowedTargets(card, screenOn, screens), [card, screenOn, screens]);
  const [targets, setTargets] = useState<Target[]>(() => defaultTargets(rememberedTargets(eventId), allowed));
  // 준비된 카드는 화면 고르기부터, 이미 진행 중·화면에 띄운·끝난 카드는 조작 패널부터 연다.
  const [mode, setMode] = useState<"pick" | "control">(card.state === "ready" ? "pick" : "control");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // 되돌릴 수 없는 마감 버튼은 한 번 묻고 실행한다.
  const [asking, setAsking] = useState<Control | null>(null);
  /** Q&A: 지금 답변을 쓰고 있는 질문. */
  const [answering, setAnswering] = useState<{ id: string; text: string } | null>(null);
  const pressing = useRef(false);

  // 고른 화면이 사라지면(스크린 회수 등) 남은 것만, 하나도 남지 않으면 기본 선택으로.
  useEffect(() => {
    const kept = targets.filter((item) => allowed.some((entry) => targetKey(entry) === targetKey(item)));
    if (kept.length === targets.length) return;
    setTargets(kept.length ? kept : defaultTargets(rememberedTargets(eventId), allowed));
  }, [allowed, targets, eventId]);

  const chosen = (item: Target) => targets.some((entry) => targetKey(entry) === targetKey(item));
  function toggle(item: Target) {
    setTargets((current) => (current.some((entry) => targetKey(entry) === targetKey(item))
      ? current.filter((entry) => targetKey(entry) !== targetKey(item))
      : allowed.filter((entry) => targetKey(entry) === targetKey(item) || current.some((kept) => targetKey(kept) === targetKey(entry)))));
  }

  // show 단계는 고른 대형 화면들에 한 번씩: 행사 대형 화면은 display.set, 독립 스크린들은 screen.content.set 한 번.
  async function showOn(display: Record<string, unknown>, where: { main: boolean; screenIds: string[] }): Promise<RunOutcome | null> {
    let last: RunOutcome | null = null;
    if (where.main) {
      last = await send("display.set", display);
      if (!last.ok) return last;
    }
    if (where.screenIds.length) {
      const picked = where.screenIds.flatMap((id) => { const screen = screens.find((item) => item.id === id); return screen ? [screen] : []; });
      if (picked.length !== where.screenIds.length) { setFailure("고른 스크린을 찾을 수 없습니다. 화면 목록을 다시 확인하세요."); return null; }
      last = await send("screen.content.set", { targets: picked.map((item) => item.id), expected: Object.fromEntries(picked.map((item) => [item.id, item.revision])), content: { kind: "program", display } });
      const results = last.ok && Array.isArray(last.data.results) ? last.data.results as Array<{ applied?: unknown }> : [];
      if (last.ok && results.some((row) => row.applied !== true)) { setFailure("스크린이 그사이 바뀌었습니다. 다시 실행해 주세요."); onChanged(); return null; }
    }
    return last;
  }

  async function runSteps(steps: Step[], where: { main: boolean; screenIds: string[] }): Promise<boolean> {
    let revision: number | null = null;
    for (const step of steps) {
      let outcome: RunOutcome | null;
      if ("show" in step) {
        outcome = await showOn(step.show, where);
        if (outcome === null) return false;
      } else {
        const payload = revision !== null && step.command === "draw.program.run" ? { ...step.payload, expectedRevision: revision } : step.payload;
        outcome = await send(step.command, payload);
        if (outcome.ok && step.takesRevision) {
          const program = typeof outcome.data.program === "object" && outcome.data.program !== null ? outcome.data.program as Record<string, unknown> : null;
          if (program && typeof program.revision === "number") revision = program.revision;
        }
      }
      if (!outcome.ok) {
        setFailure(outcome.status === 409 && /CHANGED$/.test(outcome.code) ? "다른 곳에서 바뀌어 최신 상태로 다시 불러왔습니다. 한 번 더 눌러 주세요." : friendlyError(outcome.status, outcome.code, outcome.message));
        onChanged();
        return false;
      }
    }
    return true;
  }

  async function guarded(work: () => Promise<void>) {
    if (pressing.current || !canRun) return;
    pressing.current = true; setBusy(true); setFailure(null); setNotice(null);
    try { await work(); } finally { pressing.current = false; setBusy(false); }
  }

  function launch() {
    if (!targets.length) return;
    const picked = targets;
    void guarded(async () => {
      // 발표 화면 창은 누른 직후에 연다(브라우저가 나중에 여는 창은 막는다).
      if (picked.some((item) => item.kind === "hdmi") && eventSlug) {
        const opened = await openPresentation(eventSlug);
        if (opened.blocked) setNotice("브라우저가 발표 화면 창을 막았습니다. 주소창 오른쪽의 팝업 허용을 누른 뒤 「화면 연결」에서 발표 화면을 여세요.");
        else if (!opened.already) setNotice(opened.placed ? "발표 화면을 다른 모니터에 열었습니다. 그 창에서 「전체화면」을 눌러 주세요." : "발표 화면 창을 열었습니다. 창을 HDMI 화면으로 옮기고 「전체화면」을 눌러 주세요.");
      }
      remember(eventId, picked);
      const where = spread(picked);
      const ok = await runSteps(launchSteps(card, source, picked), { main: where.main, screenIds: where.screenIds });
      onChanged();
      if (ok) setMode("control");
    });
  }

  function press(control: Control, confirmed = false) {
    if (control.disabled || !control.steps.length) return;
    if (control.confirm && !confirmed) { setAsking(control); return; }
    const picked = targets;
    void guarded(async () => {
      const ok = await runSteps(control.steps, showWhere(picked));
      if (ok && card.kind === "scene") {
        const shown = control.steps.find((step): step is { show: Record<string, unknown> } => "show" in step);
        if (shown && typeof shown.show.sceneId === "string") onFollow(`scene:${shown.show.sceneId}`);
      }
      onChanged();
    });
  }

  function lower() {
    void guarded(async () => {
      const steps = lowerSteps(card, source, screens);
      if (!steps.length) { setNotice("지금 이 이벤트를 보이는 화면이 없습니다."); return; }
      const ok = await runSteps(steps, { main: false, screenIds: [] });
      onChanged();
      if (ok) setNotice(card.kind === "quiz" ? "퀴즈를 끝내고 모든 화면에서 내렸습니다." : "모든 화면에서 내렸습니다. 대형 화면은 대기 화면으로 돌아갑니다.");
    });
  }

  // Q&A 승인·숨기기: 프로그램 화면과 같은 question.manage(검토한 상태를 함께 보내 바뀌었으면 409).
  function manageQuestion(question: NonNullable<BoardSource["qaQuestions"]>[number], approved: boolean, answer = question.answer) {
    void guarded(async () => {
      const outcome = await send("question.manage", { id: question.id, answer, approved, expectedText: question.text, expectedQuestion: { text: question.text, answer: question.answer, approved: question.approved } });
      if (!outcome.ok) setFailure(friendlyError(outcome.status, outcome.code, outcome.message));
      else setAnswering(null);
      onChanged();
    });
  }

  function downloadResponses() {
    const id = card.key.slice(card.key.indexOf(":") + 1);
    const module = { id, type: card.kind, questions: source.surveyNames?.[id] ?? [] } as unknown as Parameters<typeof responsesCsv>[0];
    downloadTextFile(responsesCsv(module, source.responseRows ?? []), responsesFilename("", card.title));
  }

  function mask() {
    void guarded(async () => {
      const outcome = await send("display.set", { hidden: !source.display.hidden, expectedDisplay: source.display });
      if (!outcome.ok) setFailure(friendlyError(outcome.status, outcome.code, outcome.message));
      onChanged();
    });
  }

  const kindLabel = CARD_KIND_LABEL[card.kind];
  const title = mode === "pick" ? `「${card.title}」 어느 화면에 띄울까요?` : card.title;
  const onPhones = phonesShow(card, source);
  const where = [
    mainShows(card, source) ? "행사 대형 화면" : "",
    ...screensShowing(card, screens, source).map((id) => screens.find((screen) => screen.id === id)?.name || "독립 스크린"),
    onPhones ? "참가자 휴대폰" : "",
  ].filter(Boolean);
  const shownSomewhere = where.length > 0;
  const quizRunning = card.kind === "quiz" && card.state === "live";
  const chosenNames = targets.map((item) => targetName(item, screens));
  const replaced = [...new Set([
    spread(targets).main ? replacing?.main : undefined,
    spread(targets).phones ? replacing?.phones : undefined,
  ].filter(Boolean))];

  let body: ReactNode;
  if (mode === "pick") {
    body = (
      <div className={styles.controls}>
        <p className={styles.panelLead}>{kindLabel} · 여러 곳을 함께 고를 수 있습니다.</p>
        {allowed.length === 0 ? <ConsoleNotice tone="warning" role="status">대형 화면 기능이 꺼져 있어 띄울 화면이 없습니다. 기본 설정에서 대형 화면 기능을 켜세요.</ConsoleNotice> : (
          <fieldset className={styles.pickList} data-launch-targets="">
            <legend className="sr-only">띄울 화면</legend>
            {allowed.map((item) => {
              const screen = item.kind === "screen" ? screens.find((entry) => entry.id === item.id) : undefined;
              return (
                <label key={targetKey(item)} className={styles.pick} data-launch-target={targetKey(item)}>
                  <input type="checkbox" name="launch-target" checked={chosen(item)} onChange={() => toggle(item)} />
                  <TargetIcon kind={item.kind} />
                  <span className={styles.pickText}>
                    <span className={styles.pickTitle}>{item.kind === "hdmi" ? "발표 화면 (HDMI)" : targetName(item, screens)}</span>
                    <span className={styles.pickHint}>{TARGET_HINT[item.kind]}</span>
                  </span>
                  {screen ? <StatusPill tone={screen.connection.tone} dot size="sm">{screen.connection.label}</StatusPill> : null}
                </label>
              );
            })}
          </fieldset>
        )}
        {card.reach === "phones" ? <p className={styles.controlHint}>「{kindLabel}」 이벤트는 참가자 휴대폰에서 진행합니다. 대형 화면에는 띄우지 않습니다.</p> : null}
        {card.kind === "quiz" && card.state !== "live" && openQuizIds(source).length ? <p className={styles.replaced} data-launch-closing="">따로 열려 있는 퀴즈 문제 {openQuizIds(source).length}개는 마감하고 시작합니다.</p> : null}
        {spread(targets).main && following > 0 ? <p className={styles.controlHint} data-launch-follow="">{followScreenText({ count: following, failed: false }, "대형 화면을 ")}.</p> : null}
        {replaced.length ? <p className={styles.replaced}>지금 떠 있는 「{replaced.join("」, 「")}」{eunParticle(replaced[replaced.length - 1])} 자동으로 내려갑니다.</p> : null}
        {!canRun ? <p className={styles.controlHint}>이 계정에는 진행 권한이 없어 실행할 수 없습니다.</p>
          : targets.length === 0 && allowed.length > 0 ? <p className={styles.controlHint} data-launch-none="">띄울 화면을 하나 이상 고르세요.</p>
          : <p className={styles.controlHint}>{chosenNames.join(" · ")}에 띄웁니다.</p>}
      </div>
    );
  } else {
    const list = controls(card, source, targets);
    const program = isProgramCard(card) ? source.drawPrograms.find((item) => `draw:${item.id}` === card.key) : undefined;
    // 다 뽑기 전에 마감해 둔 추첨은 「돌리기」 대신 「추첨 다시 열기」를 보인다.
    const closedEarly = Boolean(program && program.status === "CLOSED" && program.winners < program.quota);
    const slot = program && drawRunSlot && !program.reveal && !closedEarly
      ? drawRunSlot({ programId: program.id, moduleId: source.drawModuleOf[program.id] ?? "", showOnScreen: spread(targets).main, send, onDone: onChanged })
      : null;
    const moduleId = card.key.slice(card.key.indexOf(":") + 1);
    // An entry draw counts its entries; a draw among the people inside takes none, so it shows no number.
    const pickModule = card.kind === "pick" ? source.modules.find((item) => item.id === moduleId) : undefined;
    const count = card.kind === "poll" || card.kind === "survey" ? source.responseCounts?.[moduleId] ?? 0 : pickModule?.entry ? pickModule.entries : null;
    const answers = (source.responseRows ?? []).filter((item) => item.moduleId === moduleId);
    const resultRows = !answers.length ? []
      : card.kind === "poll" ? (source.pollOptions?.[moduleId] ?? []).map((option) => {
        const votes = answers.filter((item) => item.answer === option).length;
        const part = Math.round((votes / answers.length) * 100);
        return { label: option, part, value: `${votes}표 · ${part}%` };
      })
      : card.kind === "survey" ? (source.surveyNames?.[moduleId] ?? []).flatMap((name) => {
        const marks = answers.map((item) => Number(item.ratings[name])).filter((value) => Number.isFinite(value) && value > 0);
        const mean = marks.length ? marks.reduce((sum, value) => sum + value, 0) / marks.length : 0;
        return marks.length ? [{ label: name, part: Math.round(mean * 20), value: `${mean.toFixed(1)} / 5` }] : [];
      }) : [];
    const qa = card.kind === "qa" ? source.modules.find((item) => item.id === moduleId) : undefined;
    const live = card.kind === "quiz" && card.state !== "ready" && source.quizLive?.active ? source.quizLive : null;
    const question = live && live.phase !== "INTRO" ? source.quizzes.find((quiz) => quiz.id === live.moduleIds[live.index]) : undefined;
    const preview = screenOn && eventSlug && card.reach === "screen";
    const questions = card.kind === "qa" ? (source.qaQuestions ?? []).filter((item) => item.moduleId === moduleId) : [];
    const pending = questions.filter((item) => !item.approved);
    const approvedList = questions.filter((item) => item.approved).sort((a, b) => b.likes - a.likes);
    const questionRow = (item: (typeof questions)[number]) => (
      <li key={item.id} className={styles.question} data-launch-question={item.id}>
        <p className={styles.questionText}>{item.text}</p>
        <div className={styles.questionMeta}>
          <span>{item.name || "익명"} · 좋아요 {item.likes}</span>
          <span className={styles.whereActions}>
            {answering?.id === item.id ? null : <ProductButton type="button" variant="ghost" disabled={!canRun || busy} onClick={() => setAnswering({ id: item.id, text: item.answer })}>{item.answer ? "답변 고치기" : "답변 쓰기"}</ProductButton>}
            <ProductButton type="button" variant="secondary" className={item.approved ? undefined : styles.approve} disabled={!canRun || busy} onClick={() => manageQuestion(item, !item.approved)}>
              {item.approved ? "숨기기" : "승인"}
            </ProductButton>
          </span>
        </div>
        {answering?.id === item.id ? (
          <div className={styles.answer}>
            <label htmlFor={`qa-answer-${item.id}`}>답변</label>
            <textarea id={`qa-answer-${item.id}`} data-resize-none="true" rows={3} maxLength={2000} value={answering.text} onChange={(event) => setAnswering({ id: item.id, text: event.target.value })} />
            <span className={styles.whereActions}>
              <ProductButton type="button" variant="primary" disabled={!canRun || busy} onClick={() => manageQuestion(item, item.approved, answering.text.trim())}>답변 저장</ProductButton>
              <ProductButton type="button" variant="ghost" disabled={busy} onClick={() => setAnswering(null)}>취소</ProductButton>
            </span>
          </div>
        ) : item.answer ? <p className={styles.controlHint}>답변 · {item.answer}</p> : null}
      </li>
    );
    body = (
      <div className={styles.controls}>
        <div className={styles.whereRow}>
          <p className={styles.panelLead} data-launch-status="">
            <StatusPill tone={STATE_TONE[card.state]} dot={card.state === "onAir"} size="sm">{CARD_STATE_LABEL[card.state]}</StatusPill>
            <strong>{shownSomewhere ? `${where.join(" · ")}에 띄움` : quizRunning ? "참가자 휴대폰에서 진행 중" : card.detail}</strong>
          </p>
          <span className={styles.whereActions}>
            {allowed.length > 0 ? <ProductButton type="button" variant="ghost" disabled={busy} onClick={() => setMode("pick")}>화면 바꾸기</ProductButton> : null}
            <ProductButton type="button" variant="secondary" disabled={!canRun || busy || !(shownSomewhere || quizRunning)} onClick={lower} data-launch-lower="">
              {quizRunning ? "퀴즈 끝내고 내리기" : "화면에서 내리기"}
            </ProductButton>
          </span>
        </div>
        <div className={styles.stageGrid} data-preview={preview ? "true" : undefined}>
          {preview ? (
            <div className={styles.stageLeft}>
              <p className={styles.controlHint}>대형 화면에 지금 이렇게 보입니다</p>
              <ScreenPreview slug={eventSlug} />
            </div>
          ) : null}
          <div className={styles.stageRight}>
            {mainShows(card, source) && source.display.hidden ? <p className={styles.replaced} role="status">지금 대형 화면을 가려 두었습니다. 진행은 계속됩니다.</p> : null}
            {count !== null ? <p className={styles.count}><b>{count}</b>{card.kind === "pick" ? "명이 응모했습니다" : "명이 답했습니다"}</p> : null}
            {qa ? <p className={styles.count}><b>{qa.approved}</b>개의 질문을 승인했습니다</p> : null}
            {live && question ? (
              <div className={styles.quizNow}>
                <p className={styles.controlHint}>{live.index + 1} / {live.moduleIds.length} 문제 · 답 {source.responseCounts?.[question.id] ?? 0}건</p>
                <p><strong>{question.title}</strong></p>
                <p>정답(진행자만 봅니다) · <strong>{question.answers?.join(" · ") || "없음"}</strong></p>
              </div>
            ) : null}
            {slot ? <div className={styles.slot} data-draw-run-slot="">{slot}</div> : null}
            {!slot ? list.map((control) => (
              <div key={control.id} className={styles.controls}>
                <ProductButton type="button" variant={control.primary ? "primary" : "secondary"} size="lg" className={control.primary ? styles.bigButton : styles.subButton} busy={busy && control.primary}
                  disabled={!canRun || busy || Boolean(control.disabled) || (control.action ? !onLuckyDraw : !control.steps.length)} onClick={() => (control.action && onLuckyDraw ? onLuckyDraw() : press(control))} data-launch-control={control.id}>
                  {control.action && !onLuckyDraw ? "럭키번호 추첨이 아직 없습니다" : control.label}
                </ProductButton>
                {control.hint ? <p className={styles.controlHint}>{control.hint}</p> : null}
              </div>
            )) : null}
            {card.kind === "poll" || card.kind === "survey" ? (
              <ProductButton type="button" variant="ghost" className={styles.subButton} disabled={!count} onClick={downloadResponses} data-launch-download="">응답 엑셀로 받기</ProductButton>
            ) : null}
            {mainShows(card, source) ? (
              <ProductButton type="button" variant="secondary" className={styles.subButton} disabled={!canRun || busy} onClick={mask} data-launch-mask="">{source.display.hidden ? "화면 다시 보이기" : "화면 가리기"}</ProductButton>
            ) : null}
            {onSettings ? <ProductButton type="button" variant="ghost" className={styles.subButton} disabled={busy} onClick={onSettings} data-launch-settings="">설정</ProductButton> : null}
          </div>
        </div>
        {resultRows.length ? (
          <section aria-label="결과">
            <h3 className={styles.questionHead}>결과</h3>
            <ul className={styles.results}>
              {resultRows.map((row) => <li key={row.label}><span>{row.label}</span><span className={styles.resultBar} aria-hidden="true"><i style={{ inlineSize: `${row.part}%` }} /></span><b>{row.value}</b></li>)}
            </ul>
          </section>
        ) : null}
        {card.kind === "qa" ? (
          <div className={styles.questionColumns} data-launch-questions="">
            <section>
              <h3 className={styles.questionHead}>확인할 새 질문 {pending.length}개</h3>
              {pending.length ? <ul className={styles.questionList}>{pending.map(questionRow)}</ul> : <p className={styles.controlHint}>새 질문이 없습니다.</p>}
            </section>
            <section>
              <h3 className={styles.questionHead}>승인한 질문 {approvedList.length}개 · 좋아요순</h3>
              {approvedList.length ? <ul className={styles.questionList}>{approvedList.map(questionRow)}</ul> : <p className={styles.controlHint}>승인하면 화면에 보입니다.</p>}
            </section>
          </div>
        ) : null}
      </div>
    );
  }

  const footer = (
    <div className={styles.footer}>
      {mode === "pick" ? (
        <>
          <ProductButton type="button" variant="ghost" disabled={busy} onClick={onClose}>취소</ProductButton>
          <ProductButton type="button" variant="primary" size="lg" busy={busy} disabled={!canRun || targets.length === 0} onClick={launch} data-launch-run="">
            {targets.length ? `${targets.length}곳에 띄우기` : "띄우기"}
          </ProductButton>
        </>
      ) : <ProductButton type="button" variant="ghost" disabled={busy} onClick={onClose}>닫기</ProductButton>}
    </div>
  );

  return (
    <ConsoleDialog title={title} onClose={onClose} busy={busy} footer={footer} wide={mode === "control"} description={mode === "control" && targets.length ? `${kindLabel} · 고른 화면: ${chosenNames.join(" · ")}` : undefined}>
      <div aria-live="polite" aria-atomic="true">
        {notice ? <p className={styles.muted} role="status">{notice}</p> : null}
        {failure ? <p className={styles.fail} role="alert">{failure}</p> : null}
      </div>
      {body}
      {asking ? <ConsoleConfirm summary={asking.confirm ?? ""} confirmLabel={asking.label} dialogTitle={asking.label} busy={busy}
        onConfirm={() => { const control = asking; setAsking(null); press(control, true); }} onCancel={() => setAsking(null)} /> : null}
    </ConsoleDialog>
  );
}

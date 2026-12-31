"use client";

// 띄운 뒤: 지금 무엇이 어디에 나오는지 말하고 다음 할 일을 버튼 하나로 준다. 무엇을 말하고 무엇을 보낼지는 run-view.ts가 정한다.

import { useEffect, useRef, useState } from "react";
import StepDialog, { type StepAction } from "../../../console-ui/StepDialog";
import { StepChoice, StepNote } from "../../../console-ui/StepParts";
import { programSpinning, spinTarget, type StageDraw } from "../live/live-schedule";
import TvPreview, { screenSrc } from "../to-screen/TvPreview";
import { targetNames, placeWords, tvState } from "../to-screen/to-screen-model";
import type { RunResult, Tvs } from "../to-screen/use-tvs";
import AnswersStep from "./AnswersStep";
import QuestionsStep from "./QuestionsStep";
import { idOf, isOver, nextTier, quizIdsOf, shownTargets, type BoardCard, type BoardPick, type BoardSource, type Step, type Target } from "./live-board-model";
import { runView, type RunAct, type RunButton } from "./run-view";
import { useAdvanceKeys } from "./use-advance-keys";
import screen from "../to-screen/to-screen.module.css";
import styles from "./live-board.module.css";

type Ask = Extract<RunAct, { do: "ask" }>;
/** 이 창 안에서 묻는 것: 질문 고르기의 「그만 받기」는 화면의 버튼이 아니라서 처음 만든 대로 묻는다. */
type Asking = { act: Ask; fixed?: true };

export default function RunStep({ eventId, slug, card, source, stageDraw, tvs, canSpin, settling, run, onChanged, onFollow, onLower, onWhere, onRewards, onClose }: {
  eventId: string; slug: string; card: BoardCard; source: BoardSource; stageDraw: StageDraw; tvs: Tvs; canSpin: boolean;
  /** 보낸 뒤 최신 상태를 읽는 중. */ settling: boolean;
  run: (steps: Step[], targets?: Target[]) => Promise<RunResult>;
  onChanged: () => void; onFollow: (key: string) => void; onLower: () => void;
  /** 다른 화면에 띄우러 가기. tvId = 끊긴 TV를 바꾸러 갈 때. */ onWhere: (tvId?: string) => void;
  onRewards: () => void; onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // 응답을 놓친 요청: 서버에는 반영됐을 수 있어, 새로 읽은 내용이 바뀌어 있으면 그 안내를 거둔다.
  const unsure = useRef(false);
  const [asking, setAsking] = useState<Asking | null>(null);
  const [absent, setAbsent] = useState<{ picks: BoardPick[]; chosen: BoardPick | null } | null>(null);
  const [picking, setPicking] = useState(false);
  const [reading, setReading] = useState("");
  const [armedAt, setArmedAt] = useState<number | null>(null);
  const [localSpin, setLocalSpin] = useState<{ startedAt: string; endsMs: number; /** 돌리기 시작할 때 이미 뽑혀 있던 사람 수. */ winners: number } | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const program = card.kind === "draw" ? source.drawPrograms.find((item) => item.id === idOf(card.key)) ?? null : null;
  // 멈춘 응답을 놓쳐도 새로 읽은 당첨자가 늘어 있으면 이미 멈춘 것이다: 결과를 보인다.
  const spinning = Boolean(program && (programSpinning(stageDraw, program.id, nowMs) || (localSpin && localSpin.endsMs > nowMs && localSpin.winners === program.winners)));
  // 돌리기에는 끝나는 시각이 있다: 끝나면 저절로 「돌리기」로 돌아온다.
  useEffect(() => {
    if (!spinning) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [spinning]);

  const shown = shownTargets(card, source, tvs.screens);
  const pinned = shown.flatMap((item) => (item.kind === "screen" ? tvs.list.filter((tv) => tv.id === item.id) : []));
  const lost = pinned.filter((tv) => tvState(tv) !== "on");
  const main = shown.some((item) => item.kind === "main");
  const onTv = main || pinned.length > 0;
  const steady = targetNames(shown.filter((item) => item.kind !== "screen" || !lost.some((tv) => tv.id === item.id)), tvs.screens);
  const view = runView(card, source, {
    shown: shown.length > 0, onTv, canSpin, spinning, armedAt, next: nextTier, over: isOver(card, source), quizIds: quizIdsOf(card, source),
  });
  const waiting = busy || settling;
  // 묻는 동안 다른 사람이 바꾸면 지금 상태로 보내고, 더는 물을 일이 아니면(이미 됐으면) 질문을 거두고 지금 상태를 보인다.
  const askable = [view.primary, view.second, view.aside, view.link].flatMap((button) => (button?.act.do === "ask" ? [button.act] : []));
  const ask = !asking || asking.fixed ? asking?.act ?? null : askable.find((act) => act.question === asking.act.question && act.of === asking.act.of) ?? null;
  const settled = asking !== null && ask === null && !waiting;
  useEffect(() => {
    if (!settled) return;
    setError("");
    setAsking(null);
  }, [settled]);
  const seen = [view.title, program?.revision, program?.winners, card.state, card.now].join("|");
  useEffect(() => {
    if (!unsure.current) return;
    unsure.current = false;
    setError("");
  }, [seen]);

  async function send(steps: Step[]): Promise<RunResult | null> {
    if (busy) return null;
    setBusy(true);
    setError("");
    try {
      const result = await run(steps, shown.filter((item) => item.kind !== "phones"));
      unsure.current = !result.ok && result.uncertain;
      if (!result.ok) setError(result.message);
      onChanged();
      return result;
    } finally { setBusy(false); }
  }
  const spun = () => (program ? spinTarget(stageDraw, program.id) ?? (localSpin ? { programId: program.id, startedAt: localSpin.startedAt } : null) : null);

  async function press(button: RunButton | undefined) {
    if (!button || waiting || button.disabled) return;
    const { act } = button;
    if (act.do === "steps") { const result = await send(act.steps); if (result?.ok && act.follow) onFollow(act.follow); return; }
    if (act.do === "ask") { setError(""); setAsking({ act }); return; }
    if (act.do === "arm") { const at = program?.winners ?? 0; const result = act.steps.length ? await send(act.steps) : null; if (!act.steps.length || result?.ok) setArmedAt(at); return; }
    if (act.do === "absent") { setError(""); setAbsent({ picks: act.picks, chosen: act.picks.length === 1 ? act.picks[0] : null }); return; }
    if (act.do === "questions") { setPicking(true); return; }
    if (act.do === "answers") { setReading(act.quizId); return; }
    if (act.do === "lower") { onLower(); return; }
    if (act.do === "where") { onWhere(); return; }
    if (act.do === "rewards") { onRewards(); return; }
    if (act.do === "close") { onClose(); return; }
    if (!program) return;
    if (act.do === "spin") {
      const result = await send([{ command: "draw.spin.start", payload: { programId: program.id, expectedRevision: program.revision, expectedWinners: program.winners } }]);
      const spin = result?.ok ? (result.data[0]?.spin as { startedAt?: unknown; expiresAt?: unknown } | undefined) : undefined;
      if (typeof spin?.startedAt === "string") {
        const length = Date.parse(String(spin.expiresAt)) - Date.parse(spin.startedAt);
        setNowMs(Date.now());
        setLocalSpin({ startedAt: spin.startedAt, endsMs: Date.now() + (Number.isFinite(length) ? length : 60000), winners: program.winners });
      }
      return;
    }
    if (act.do === "cancelSpin") { const spin = spun(); const result = await send([{ command: "draw.spin.cancel", payload: { programId: program.id, ...(spin ? { startedAt: spin.startedAt } : {}) } }]); if (result && (result.ok || !result.uncertain)) setLocalSpin(null); return; }
    if (act.do !== "stop") return;
    const spin = spun();
    const result = await send([{ command: "draw.program.run", payload: { id: program.id, expectedRevision: program.revision, count: act.count, ...(spin ? { expectedSpin: spin, ...(main ? { showOnScreen: true } : {}) } : {}) } }]);
    // 응답을 놓쳤으면 「멈추기」를 그대로 둔다: 다시 눌러도 같은 요청이라 당첨은 한 번이다.
    if (result && (result.ok || !result.uncertain)) setLocalSpin(null);
    if (result?.ok) setArmedAt(null);
  }

  async function redraw(pick: BoardPick) {
    if (!program) return;
    const ready: Step[] = onTv ? [{ show: { type: "draw", moduleId: program.moduleId, ready: true, programId: program.id } }] : [];
    const result = await send([{ command: "draw.program.cancel-winner", payload: { id: program.id, expectedRevision: program.revision, winnerIndex: pick.index } }, ...ready]);
    if (result?.ok) { setAbsent(null); setArmedAt(program.winners - 1); }
  }

  // 무대 앞에서 키보드나 발표용 리모컨만으로: 돌리고 멈추고, 문제를 넘긴다.
  useAdvanceKeys(Boolean(view.keys) && !asking && !absent && !picking && !reading, () => void press(view.primary), true);

  if (picking) {
    const module = source.modules.find((item) => item.id === idOf(card.key));
    const back = () => { setError(""); setPicking(false); };
    return (
      <QuestionsStep questions={source.questions.filter((question) => question.moduleId === module?.id)} open={module?.status === "OPEN"} shown={shown.length > 0} busy={waiting} error={error} onBack={back} onClose={onClose}
        act={async (steps) => Boolean((await send(steps))?.ok)}
        onStop={() => { back(); setAsking({ fixed: true, act: { do: "ask", question: "질문을 그만 받을까요?", sub: "그만 받으면 더 보낼 수 없습니다. 고른 질문은 그대로 나옵니다.", stay: "계속 받기", go: "그만 받기", steps: [{ command: "module.status", payload: { id: module?.id, status: "CLOSED" } }] } }); }} />
    );
  }
  const read = reading ? source.quizzes.find((item) => item.id === reading) : undefined;
  if (read) return <AnswersStep quiz={read} canGrade settling={settling} act={send} onBack={() => { setError(""); setReading(""); }} onClose={onClose} />;
  if (ask) {
    return (
      <StepDialog stepKey={`ask-${ask.question}`} small question={ask.question} sub={ask.sub} busy={waiting} error={error} onClose={onClose}
        secondary={{ label: ask.stay, onPress: () => { setError(""); setAsking(null); } }}
        primary={{ label: ask.go, onPress: () => void send(ask.steps).then((result) => { if (result?.ok) setAsking(null); }) }} />
    );
  }
  if (absent && !absent.chosen) {
    return (
      <StepDialog stepKey="absent" question="누가 자리에 없나요?" onBack={() => setAbsent(null)} onClose={onClose}>
        {absent.picks.map((pick) => <StepChoice key={pick.index} title={pick.name} note={pick.tier || undefined} go onPress={() => setAbsent({ ...absent, chosen: pick })} />)}
      </StepDialog>
    );
  }
  if (absent?.chosen) {
    const { chosen } = absent;
    return (
      <StepDialog stepKey={`absent-${chosen.index}`} small question={`${chosen.name}님의 당첨을 취소할까요?`} sub="취소하고 그 자리를 다시 뽑습니다. 이분도 다시 뽑힐 수 있습니다." busy={busy} error={error} onClose={onClose}
        secondary={{ label: "그대로 두기", onPress: () => { setError(""); setAbsent(null); } }} primary={{ label: "취소하고 다시 뽑기", onPress: () => void redraw(chosen) }} />
    );
  }

  const live = pinned.find((tv) => tvState(tv) === "on");
  const preview = live ? { src: screenSrc(eventId, slug, live.id), off: false } : main ? { src: screenSrc(eventId, slug, null), off: false } : lost[0] ? { src: screenSrc(eventId, slug, lost[0].id), off: true } : null;
  const act = (button: RunButton | undefined): StepAction | undefined => (button ? { label: button.label, disabled: button.disabled || settling, onPress: () => void press(button) } : undefined);
  const masked = main && source.display.hidden;
  return (
    <StepDialog stepKey={`run-${card.key}`} form={false} question={view.title} busy={busy} error={error} onClose={onClose} primary={act(view.primary)} secondary={act(view.second)} link={act(view.link)}>
      <div className={styles.places} data-run-places="">
        {steady.length ? <p className={screen.air}>{placeWords(steady)}에 나오는 중</p> : null}
        {lost.length ? (
          <div className={screen.actions}>
            <p className={screen.air} data-off="">{placeWords(lost.map((tv) => tv.name))} 연결 끊김</p>
            <button type="button" className={screen.quiet} onClick={() => onWhere(lost[0].id)}>다른 TV로 바꾸기</button>
          </div>
        ) : null}
        {!shown.length ? <p className={screen.air} data-idle="">지금은 아무 화면에도 나오지 않습니다</p> : null}
        {masked ? (
          <div className={screen.actions}>
            <p className={screen.air} data-off="">행사 대형 화면은 가려져 있습니다</p>
            <button type="button" className={screen.quiet} disabled={waiting} onClick={() => void send([{ command: "display.set", payload: { hidden: false, expectedDisplay: source.display } }])}>다시 보이기</button>
          </div>
        ) : null}
      </div>
      {preview ? <TvPreview src={preview.src} off={preview.off} /> : null}
      <div className={styles.runWords} data-plain={!preview || undefined} aria-live="polite">
        {view.note ? <StepNote align={preview ? "center" : undefined}>{view.note}</StepNote> : null}
        {view.hint ? <p className={styles.hint}>{view.hint}</p> : null}
        {lost.length && !steady.length ? <StepNote align={preview ? "center" : undefined}>TV를 다시 켜면 저절로 이어집니다.</StepNote> : null}
      </div>
      {view.aside ? <button type="button" className={styles.wide} disabled={waiting} onClick={() => void press(view.aside)}>{view.aside.label}</button> : null}
    </StepDialog>
  );
}

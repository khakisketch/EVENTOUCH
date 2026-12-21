"use client";

// 경품 추첨을 「돌리기」「멈추기」 두 큰 버튼으로 움직인다(owner 2026-12-22).
// 돌리기: 대형 화면에 그 추첨을 띄우고(아직이면) 번호를 돌린다(draw.spin.start). 당첨은 정하지 않는다.
// 멈추기: 서버가 그 순간 당첨자를 뽑는다(draw.program.run + expectedSpin). 화면은 서버가 정한 당첨자로 감속해 멈추고, 같은 회전에
//   멈추기를 두 번(또는 두 운영자가) 눌러도 당첨은 한 번이다(회전에 묶인 영수증). 이 컴포넌트는 새 명령도 새 데이터 모양도 만들지 않는다.
// 이 화면 밖(라이브 이벤트 현황의 실행 팝업 등)에서도 그대로 쓰도록 스스로 읽고 스스로 보낸다: eventId·programId만 받는다.

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import ProductButton from "../../../../ui/ProductButton";
import { loginHrefForLocation } from "../../../../auth-redirect";
import { consoleFetch } from "../../../../../lib/console-api";
import { canWriteEvent } from "../../../../../lib/event-capabilities";
import { parseLiveModel, type LiveDrawProgram, type LiveModel } from "../live/live-model";
import { boardShowsProgram, programSpinning, spinTarget } from "../live/live-schedule";
import { useLiveCommand } from "../live/useLiveCommand";
import styles from "./draw-run-controls.module.css";

type Loaded = { model: LiveModel; winners: string[] };
type State = { kind: "loading" } | { kind: "failed"; message: string } | ({ kind: "ready" } & Loaded);

const POLL_MS = 6000;
const MAX_PER_RUN = 20;

function records(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter((item): item is Record<string, unknown> => typeof item === "object" && item !== null && !Array.isArray(item)) : [];
}

/** 이 프로그램의 유효한 당첨자 이름, 뽑은 순서대로(취소된 당첨은 뺀다). */
function winnerNames(bootstrap: Record<string, unknown>, eventId: string, programId: string): string[] {
  const workspaces = bootstrap.workspaces;
  const workspace = typeof workspaces === "object" && workspaces !== null ? (workspaces as Record<string, unknown>)[eventId] : null;
  const program = records(typeof workspace === "object" && workspace !== null ? (workspace as Record<string, unknown>).drawPrograms : null).find((item) => item.id === programId);
  return records(program?.winners).filter((winner) => !winner.cancelled).map((winner) => (typeof winner.name === "string" ? winner.name : ""));
}

export default function DrawRunControls({ eventId, programId, onDone }: { eventId: string; programId: string; onDone?: () => void }) {
  const router = useRouter();
  const [state, setState] = useState<State>({ kind: "loading" });
  const [tick, setTick] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [count, setCount] = useState(1);
  // 멈추기로 막 뽑은 사람: 그 전 당첨 수(before)와 뽑은 수(count). 새로 돌리면 지운다.
  const [drew, setDrew] = useState<{ before: number; count: number } | null>(null);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  const cmd = useLiveCommand(eventId, () => { setTick((value) => value + 1); onDoneRef.current?.(); }, () => setTick((value) => value + 1));

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    (async () => {
      try {
        const endpoint = `/api/events/${encodeURIComponent(eventId)}/bootstrap`;
        const [meRes, bootRes] = await Promise.all([
          consoleFetch("/api/auth/me", { cache: "no-store" }),
          consoleFetch(endpoint, { cache: "no-store", signal: controller.signal }),
        ]);
        if (cancelled) return;
        if (meRes.status === 401 || bootRes.status === 401) { router.push(loginHrefForLocation(window.location.pathname, window.location.search)); return; }
        const me = (await meRes.json().catch(() => null)) as { user?: { id?: unknown; role?: unknown } | null } | null;
        const data = (await bootRes.json().catch(() => null)) as { state?: Record<string, unknown> | null } | null;
        if (cancelled) return;
        const bootstrap = data?.state;
        const user = me?.user && typeof me.user === "object" ? me.user : null;
        if (!bootRes.ok || !bootstrap || !user) throw new Error("read failed");
        const model = parseLiveModel(bootstrap, eventId, { role: typeof user.role === "string" ? user.role : "", userId: typeof user.id === "string" ? user.id : "" });
        if (!model) { setState({ kind: "failed", message: "행사를 찾을 수 없습니다." }); return; }
        setState({ kind: "ready", model, winners: winnerNames(bootstrap, eventId, programId) });
      } catch {
        if (!cancelled) setState((current) => (current.kind === "ready" ? current : { kind: "failed", message: "추첨 정보를 불러오지 못했습니다." }));
      }
    })();
    return () => { cancelled = true; controller.abort(); };
  }, [eventId, programId, tick, router]);

  // 보이는 동안만 다시 읽는다(다른 운영자가 돌리거나 멈춘 것을 따라가려고).
  useEffect(() => {
    if (state.kind !== "ready") return;
    const timer = window.setTimeout(() => { if (document.visibilityState === "visible") setTick((value) => value + 1); }, POLL_MS);
    return () => window.clearTimeout(timer);
  }, [state, tick]);

  const program: LiveDrawProgram | null = state.kind === "ready" ? state.model.drawPrograms.find((item) => item.id === programId) ?? null : null;
  const spinEndsMs = state.kind === "ready" ? state.model.stageDraw.spin?.localEndsMs ?? 0 : 0;
  useEffect(() => {
    setNow(Date.now());
    const wait = spinEndsMs ? spinEndsMs - Date.now() : Number.NaN;
    if (!(wait > 0)) return;
    const timer = window.setTimeout(() => setNow(Date.now()), wait + 50);
    return () => window.clearTimeout(timer);
  }, [spinEndsMs]);

  const model = state.kind === "ready" ? state.model : null;
  const remaining = program ? Math.max(0, program.quota - program.winners) : 0;
  const countLimit = Math.max(1, Math.min(MAX_PER_RUN, remaining));
  const runCount = Math.min(Math.max(1, count), countLimit);
  const capabilities = model ? { role: model.role, userId: model.userId, memberships: model.memberships, eventId } : null;
  const screenOn = Boolean(model?.features.includes("screen"));
  const canRun = Boolean(capabilities && canWriteEvent(capabilities, "draw.program.run"));
  const canSpin = Boolean(capabilities && screenOn && canWriteEvent(capabilities, "draw.spin.start"));
  const canShow = Boolean(capabilities && screenOn && canWriteEvent(capabilities, "display.set"));
  const board = model ? { screenOn, hidden: model.screenHidden, display: model.display, stageDraw: model.stageDraw } : null;
  const onBoard = Boolean(program && board && boardShowsProgram(board, program));
  const spinning = Boolean(model && program && programSpinning(model.stageDraw, program.id, now));
  const open = program?.status === "OPEN";
  const blocker = !program ? "이 추첨을 찾을 수 없습니다."
    : !canRun ? "이 계정은 추첨을 실행할 수 없습니다."
    : !open ? "운영 중인 추첨이 아닙니다. 「운영 시작」 뒤에 쓸 수 있어요."
    : remaining <= 0 ? "당첨 인원이 모두 찼습니다."
    : screenOn && !canSpin ? "이 계정은 대형 화면을 돌릴 수 없어 「바로 뽑기」만 쓸 수 있습니다." : "";
  const runnable = Boolean(program) && canRun && open && remaining > 0;
  const locked = cmd.locked;

  async function start() {
    if (!program || !model || locked || spinning) return;
    setDrew(null);
    if (!screenOn || !canSpin) { await draw(false); return; }
    // 대형 화면이 이 추첨을 보이고 있지 않으면 먼저 띄운다(한 번에 돌리기까지 가도록).
    if (!onBoard) {
      if (!canShow) { cmd.setFailure("대형 화면에 이 추첨이 떠 있지 않습니다. 화면을 띄울 수 있는 계정이 먼저 띄워 주세요."); return; }
      const shown = await cmd.send({
        command: "display.set", payload: { type: "draw", moduleId: program.moduleId, ready: true, programId: program.id },
        label: `“${program.name}” 대형 화면에 띄우기`, successMessage: "대형 화면에 추첨 화면을 띄웠습니다.",
      });
      if (!shown) return;
    }
    await cmd.send({
      command: "draw.spin.start", payload: { programId: program.id, expectedRevision: program.revision }, label: `“${program.name}” 돌리기`,
      successMessage: "대형 화면에서 번호가 돌고 있습니다. 「멈추기」를 누르면 당첨자가 정해집니다.",
    });
  }

  // toStage=true: 돌고 있는 회전을 멈추며 뽑는다(expectedSpin이 그 회전에 묶는다). false: 화면 없이 바로 뽑는다.
  async function draw(toStage: boolean) {
    if (!program || !model || locked) return;
    const target = toStage ? spinTarget(model.stageDraw, program.id) : null;
    if (toStage && !target) { cmd.setFailure("회전이 이미 끝났습니다. 다시 돌려 주세요."); setTick((value) => value + 1); return; }
    const before = state.kind === "ready" ? state.winners.length : 0;
    const ok = await cmd.send({
      command: "draw.program.run",
      payload: { id: program.id, count: runCount, expectedRevision: program.revision, ...(toStage ? { showOnScreen: true, expectedSpin: target } : {}) },
      label: `“${program.name}” ${runCount}명 뽑기`,
      successMessage: toStage ? `멈췄습니다. 당첨자 ${runCount}명이 대형 화면에 나옵니다.` : `${runCount}명을 뽑았습니다.`,
    });
    if (ok) setDrew({ before, count: runCount });
  }

  async function cancel() {
    if (!program || !model || locked) return;
    const target = spinTarget(model.stageDraw, program.id);
    await cmd.send({
      command: "draw.spin.cancel", payload: { programId: program.id, ...(target ? { startedAt: target.startedAt } : {}) },
      label: `“${program.name}” 돌리기 취소`, successMessage: "회전을 멈췄습니다. 추첨은 하지 않았습니다.",
    });
  }

  // Space = 돌리기 / 멈추기. 입력칸·버튼·링크 위에서는 그 요소가 Space를 쓰도록 둔다.
  const keyRef = useRef<(event: KeyboardEvent) => void>(() => undefined);
  keyRef.current = (event) => {
    if (event.code !== "Space" || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    const target = event.target instanceof HTMLElement ? event.target : null;
    if (target?.closest("input, textarea, select, button, a, [contenteditable='true'], [role='dialog'] [role='switch']")) return;
    if (locked || !program) return;
    event.preventDefault();
    if (spinning) void draw(true);
    else if (runnable) void start();
  };
  useEffect(() => {
    const handler = (event: KeyboardEvent) => keyRef.current(event);
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  if (state.kind === "loading") return <p className={styles.note} role="status">추첨 정보를 불러오고 있습니다.</p>;
  if (state.kind === "failed") {
    return (
      <div className={styles.root}>
        <p className={styles.error} role="alert">{state.message}</p>
        <ProductButton type="button" variant="secondary" onClick={() => setTick((value) => value + 1)}>다시 불러오기</ProductButton>
      </div>
    );
  }
  if (!program) return <p className={styles.note} role="status">이 추첨을 찾을 수 없습니다.</p>;

  const justDrawn = drew && state.winners.length >= drew.before + drew.count ? state.winners.slice(drew.before, drew.before + drew.count).filter(Boolean) : [];
  const live = spinning ? "대형 화면에서 번호가 돌아가는 중입니다."
    : justDrawn.length ? `당첨: ${justDrawn.join(", ")}`
    : "";

  return (
    <div className={styles.root} data-draw-run-controls="" data-spinning={spinning ? "true" : undefined}>
      <p className="sr-only" role="status" aria-live="polite" data-draw-run-live="">{live}</p>
      {program.tierLine ? <p className={styles.tiers} data-draw-tier-line="">{program.tierLine}</p> : null}
      {spinning ? <p className={styles.spinning} aria-hidden="true">돌아가는 중…</p> : null}
      {justDrawn.length && !spinning ? (
        <p className={styles.winner} aria-hidden="true">당첨 <b>{justDrawn.join(" · ")}</b></p>
      ) : null}
      {remaining > 1 && !spinning && runnable ? (
        <div className={styles.count} role="group" aria-label="한 번에 뽑을 인원">
          <span>한 번에</span>
          <ProductButton type="button" variant="ghost" aria-label="인원 줄이기" disabled={locked || runCount <= 1} onClick={() => setCount(runCount - 1)}>−</ProductButton>
          <output aria-live="off"><b>{runCount}</b>명</output>
          <ProductButton type="button" variant="ghost" aria-label="인원 늘리기" disabled={locked || runCount >= countLimit} onClick={() => setCount(runCount + 1)}>+</ProductButton>
        </div>
      ) : null}
      <div className={styles.actions}>
        {spinning ? (
          <>
            <ProductButton type="button" variant="primary" size="lg" className={styles.big} data-draw-stop="" disabled={locked || !canRun} onClick={() => void draw(true)}>
              {cmd.busy ? "당첨자 정하는 중" : runCount > 1 ? `멈추기 · ${runCount}명 뽑기` : "멈추기"}
            </ProductButton>
            <ProductButton type="button" variant="ghost" data-draw-cancel="" disabled={locked} onClick={() => void cancel()}>돌리기 취소</ProductButton>
          </>
        ) : (
          <ProductButton type="button" variant="primary" size="lg" className={styles.big} data-draw-start="" disabled={locked || !runnable} onClick={() => void start()}>
            {cmd.busy ? "준비하는 중" : screenOn && canSpin ? "돌리기" : `바로 뽑기${runCount > 1 ? ` · ${runCount}명` : ""}`}
          </ProductButton>
        )}
      </div>
      <p className={styles.hint}>
        {blocker || (spinning ? "「멈추기」(또는 스페이스바)를 누르는 순간 서버가 당첨자를 정합니다." : screenOn && canSpin ? "「돌리기」(또는 스페이스바)를 누르면 대형 화면에서 번호가 돌아갑니다." : "대형 화면 없이 바로 당첨자를 뽑습니다.")}
      </p>
      {cmd.notice && !spinning ? <p className={styles.note} role="status">{cmd.notice}</p> : null}
      {cmd.failure ? <p className={styles.error} role="alert">{cmd.failure}</p> : null}
      {cmd.pending ? (
        <div className={styles.recovery} role="group" aria-label="처리 확인">
          <p role="alert">{cmd.pending.label} 요청이 반영됐을 수 있습니다. {cmd.recoveryError ?? ""}</p>
          <div className={styles.actions}>
            <ProductButton type="button" variant="secondary" disabled={cmd.checking} onClick={() => void cmd.check()}>{cmd.checking ? "확인 중…" : "서버 처리 확인"}</ProductButton>
            <ProductButton type="button" variant="secondary" disabled={cmd.checking} onClick={() => void cmd.retry()}>같은 요청 다시 시도</ProductButton>
            <ProductButton type="button" variant="ghost" disabled={cmd.checking} onClick={() => cmd.abandon()}>확인 전 그만두기</ProductButton>
          </div>
        </div>
      ) : null}
    </div>
  );
}

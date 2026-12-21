"use client";

// 라이브 진행: 행사장 화면 연결을 한 번 고르고, 「다음 ▶」 버튼 하나로 오늘 순서를 진행한다 (owner 2026-12-21).
// 새 쓰기는 live.run.save(순서·진행 위치) 하나뿐이다. 퀴즈·추첨·화면 출력은 기존 명령(quiz.live.*, draw.program.run,
// draw.reveal.next, display.set)을 같은 입력으로 보내고, 서버의 권한·개정 검사·영수증이 그대로 적용된다.
// 발표용 리모컨(→, Space, PageDown)도 같은 「다음」이다.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import ProductButton from "../../../../ui/ProductButton";
import ProductLink from "../../../../ui/ProductLink";
import { loginHrefForLocation } from "../../../../auth-redirect";
import { consoleFetch, subscribeConsoleFreshness } from "../../../../../lib/console-api";
import { canWriteEvent } from "../../../../../lib/event-capabilities";
import ConsoleEmptyState from "../../../console-ui/ConsoleEmptyState";
import ConsoleNotice from "../../../console-ui/ConsoleNotice";
import ConsolePage from "../../../console-ui/ConsolePage";
import ConsoleStatePanel, { type ConsoleStateReason } from "../../../console-ui/ConsoleStatePanel";
import DeviceFrame from "../../../console-ui/DeviceFrame";
import StatusPill from "../../../console-ui/StatusPill";
import { currentDisplayLabel } from "../live/live-schedule";
import { parseLiveModel, type LiveModel } from "../live/live-model";
import { followingCount } from "../programs/screens-model";
import { useScreensView } from "../programs/use-screens";
import { useAdvanceKeys } from "../programs/use-advance-keys";
import { ConnectionDialog, CONNECTION_LABEL, HdmiPanel, UrlPanel, useConnectionMode } from "./LiveRunConnection";
import {
  finishPatch, friendlyRunError, itemState, movedOrder, orderedItems, parseRunSource, planNext,
  type RunSource, type RunState,
} from "./live-run-model";
import { useRunCommand, type RunOutcome } from "./use-run-command";
import SceneStudio from "./SceneStudio";
import { parseScenes } from "../../../../../lib/screen-scenes";
import styles from "./live-run.module.css";

type State =
  | { kind: "loading" }
  | { kind: "failed"; message: string; reason?: ConsoleStateReason }
  | { kind: "ready"; model: LiveModel; source: RunSource };

const POLL_MS = 10000;
const READ_TIMEOUT_MS = 8000;
const CONFLICT = "다른 곳에서 바뀌어 최신 상태로 다시 불러왔습니다.";
const STATE_LABEL: Record<RunState, string> = { done: "끝남", current: "지금", ready: "준비됨" };

export default function LiveRunWorkspace({ eventId }: { eventId: string }) {
  const router = useRouter();
  const [state, setState] = useState<State>({ kind: "loading" });
  const [reloadTick, setReloadTick] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const pressing = useRef(false);
  const sourceRef = useRef<RunSource | null>(null);
  // 만들기 화면의 「만들고 지금 진행」이 `?item=<항목 키>`로 넘긴 항목: 「다음」이 그 항목부터 한다(저장은 「다음」을 누를 때).
  const [focus, setFocus] = useState<string | null>(null);
  const focusRef = useRef<string | null>(null);
  useEffect(() => {
    const url = new URL(window.location.href);
    const item = url.searchParams.get("item");
    if (!item) return;
    focusRef.current = item;
    setFocus(item);
    url.searchParams.delete("item");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
  }, []);
  const send = useRunCommand(eventId);
  const { mode, choose } = useConnectionMode(eventId);
  const screens = useScreensView(eventId, true, true);
  const reload = useCallback(() => setReloadTick((tick) => tick + 1), []);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 15000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => subscribeConsoleFreshness(reload), [reload]);
  // 처음 열 때(고른 적이 없을 때)만 연결 방법을 묻는다.
  useEffect(() => { if (mode === null) setDialogOpen(true); }, [mode]);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), READ_TIMEOUT_MS);
    async function load() {
      try {
        const [meRes, bootRes] = await Promise.all([
          consoleFetch("/api/auth/me", { cache: "no-store" }),
          consoleFetch(`/api/events/${encodeURIComponent(eventId)}/bootstrap`, { cache: "no-store", signal: controller.signal }),
        ]);
        if (cancelled) return;
        if (meRes.status === 401 || bootRes.status === 401) { router.push(loginHrefForLocation(window.location.pathname, window.location.search)); return; }
        if (bootRes.status === 403 || bootRes.status === 404) {
          setState({ kind: "failed", message: bootRes.status === 404 ? "행사를 찾을 수 없습니다." : "행사에 대한 접근 권한을 확인하세요.", reason: bootRes.status === 404 ? "notFound" : "forbidden" });
          return;
        }
        const me = (await meRes.json().catch(() => null)) as { user?: { id?: unknown; role?: unknown } | null } | null;
        const data = (await bootRes.json().catch(() => null)) as { state?: Record<string, unknown> | null } | null;
        if (cancelled) return;
        const user = me?.user && typeof me.user === "object" ? me.user : null;
        if (!bootRes.ok || !data?.state || !user) throw new Error("read failed");
        const model = parseLiveModel(data.state, eventId, { role: typeof user.role === "string" ? user.role : "", userId: typeof user.id === "string" ? user.id : "" });
        const source = model ? parseRunSource(data.state, eventId, { features: model.features, drawPrograms: model.drawPrograms, display: model.display }) : null;
        if (!model || !source) { setState({ kind: "failed", message: "행사를 찾을 수 없습니다.", reason: "notFound" }); return; }
        sourceRef.current = source;
        setState({ kind: "ready", model, source });
      } catch {
        if (cancelled) return;
        // 읽기에 실패해도 마지막으로 읽은 화면은 지우지 않는다.
        setState((current) => current.kind === "ready" ? current : { kind: "failed", message: "라이브 진행 정보를 불러오지 못했습니다." });
      } finally { window.clearTimeout(timeout); }
    }
    void load();
    return () => { cancelled = true; controller.abort(); window.clearTimeout(timeout); };
  }, [eventId, router, reloadTick]);

  useEffect(() => {
    if (state.kind !== "ready") return;
    const timer = window.setTimeout(() => { if (document.visibilityState === "visible") reload(); }, POLL_MS);
    return () => window.clearTimeout(timer);
  }, [state, reload]);

  const ready = state.kind === "ready" ? state : null;
  const model = ready?.model ?? null;
  const source = ready?.source ?? null;
  const screenOn = Boolean(model?.features.includes("screen"));
  const canAct = Boolean(model && screenOn && canWriteEvent({ role: model.role, userId: model.userId, memberships: model.memberships, eventId }, "live.run.save")
    && canWriteEvent({ role: model.role, userId: model.userId, memberships: model.memberships, eventId }, "display.set"));
  const runSource = useMemo(() => (source ? { ...source, focus } : null), [source, focus]);
  const items = useMemo(() => (runSource ? orderedItems(runSource) : []), [runSource]);
  const plan = useMemo(() => (runSource ? planNext(runSource) : null), [runSource]);

  function fail(outcome: Extract<RunOutcome, { ok: false }>) {
    if (outcome.status === 409 && /CHANGED$/.test(outcome.code)) setFailure(CONFLICT);
    else setFailure(friendlyRunError(outcome.status, outcome.code, outcome.message));
    reload();
  }

  async function saveRun(patch: Record<string, unknown>): Promise<boolean> {
    const base = sourceRef.current;
    if (!base) return false;
    const outcome = await send("live.run.save", { expectedRevision: base.liveRun.revision, ...patch });
    if (!outcome.ok) { fail(outcome); return false; }
    return true;
  }

  // 「다음」 한 번: 지금 항목에서 할 일 하나를 기존 명령으로 보내고, 항목이 끝나면 진행 위치를 저장한다.
  const press = useCallback(async () => {
    const stored = sourceRef.current;
    if (!stored || !canAct || pressing.current) return;
    const base = { ...stored, focus: focusRef.current };
    const step = planNext(base);
    if (!step.act) return;
    pressing.current = true;
    setBusy(true); setFailure(null); setNotice(null);
    try {
      const act = step.act;
      let finished = act.t === "finish";
      let outcome: RunOutcome | null = null;
      // 닫힌 럭키드로우 무대·투표는 먼저 연다: 운영자가 무대 이벤트를 따로 열 필요가 없다.
      if ((act.t === "drawRun" || act.t === "show") && act.openModuleId) {
        const opened = await send("module.status", { id: act.openModuleId, status: "OPEN" });
        if (!opened.ok) { fail(opened); return; }
      }
      // 준비 중인 럭키드로우는 진행 중으로 연다(럭키드로우 화면의 「운영 시작」과 같은 명령). 연 뒤의 개정 번호로 추첨한다.
      let drawRevision = act.t === "drawRun" ? act.revision : 0;
      if (act.t === "drawRun" && act.openProgram) {
        const opened = await send("draw.program.save", { id: act.programId, status: "OPEN", published: true });
        if (!opened.ok) { fail(opened); return; }
        const program = typeof opened.data.program === "object" && opened.data.program !== null ? opened.data.program as Record<string, unknown> : null;
        if (program && typeof program.revision === "number") drawRevision = program.revision;
      }
      if (act.t === "quizStart") {
        outcome = await send("quiz.live.start", { expectedRevision: base.quizLive?.revision ?? 0, ...(act.setId ? { setId: act.setId } : {}), screens: { main: true, screenIds: [] } });
        // 모든 문항이 이미 끝난 묶음이면 이 순서는 지나간 것으로 본다.
        if (!outcome.ok && outcome.code === "QUIZ_LIVE_EMPTY") { outcome = null; finished = true; setNotice("이 퀴즈는 모든 문항이 이미 끝나 다음 순서로 넘어갑니다."); }
      } else if (act.t === "quizNext") {
        outcome = await send("quiz.live.next", { expectedRevision: base.quizLive?.revision ?? 0 });
        const live = outcome.ok && typeof outcome.data.quizLive === "object" && outcome.data.quizLive !== null ? outcome.data.quizLive as Record<string, unknown> : null;
        if (live && live.active === false) finished = true;
      } else if (act.t === "drawRun") {
        outcome = await send("draw.program.run", { id: act.programId, count: 1, expectedRevision: drawRevision, showOnScreen: true });
      } else if (act.t === "drawReveal") {
        outcome = await send("draw.reveal.next", { id: act.programId, outcomeId: act.outcomeId, expectedRevealed: act.expectedRevealed });
      } else if (act.t === "show") {
        outcome = await send("display.set", act.display);
      } else if (act.t === "status") {
        // 간단 추첨 응모 받기·마감, Q&A 질문 받기, 만족도 받기·마감: 목록의 「시작」·「응모 마감」과 같은 명령.
        outcome = await send("module.status", { id: act.moduleId, status: act.status });
      } else if (act.t === "pickRun") {
        outcome = await send("draw.run", { id: act.moduleId, count: 1 });
      } else if (act.t === "pickPublish") {
        // 결과는 운영자가 「결과 공개」를 누를 때 공개하고 같은 결과를 대형 화면에 올린다(상세 화면의 공개·띄우기와 같은 두 명령).
        const published = await send("draw.publish", { id: act.moduleId, expectedDrawId: act.drawId });
        if (!published.ok) { fail(published); return; }
        outcome = await send("display.set", { type: "draw", moduleId: act.moduleId, drawId: act.drawId });
      }
      if (outcome && !outcome.ok) { fail(outcome); return; }
      if (step.itemKey) {
        if (finished) await saveRun(finishPatch(base, step.itemKey));
        else if (base.liveRun.current !== step.itemKey) await saveRun({ current: step.itemKey });
      }
      // 넘겨받은 항목은 이제 저장된 진행 위치가 이어받는다.
      if (focusRef.current) { focusRef.current = null; setFocus(null); }
      reload();
    } finally { pressing.current = false; setBusy(false); }
  }, [canAct, send, reload]);

  useAdvanceKeys(canAct && !dialogOpen && Boolean(plan?.act), () => { void press(); });

  async function move(key: string, by: -1 | 1) {
    if (!canAct || pressing.current) return;
    const order = movedOrder(items, key, by);
    if (!order) return;
    pressing.current = true; setBusy(true); setFailure(null); setNotice(null);
    try { if (await saveRun({ order })) reload(); } finally { pressing.current = false; setBusy(false); }
  }

  async function screenCommand(payload: Record<string, unknown>, done: string) {
    if (!canAct || pressing.current || !source) return;
    pressing.current = true; setBusy(true); setFailure(null); setNotice(null);
    try {
      const outcome = await send("display.set", payload);
      if (!outcome.ok) { fail(outcome); return; }
      setNotice(done);
      reload();
    } finally { pressing.current = false; setBusy(false); }
  }

  async function restart() {
    if (!canAct || pressing.current) return;
    pressing.current = true; setBusy(true); setFailure(null); setNotice(null);
    try { if (await saveRun({ done: [], current: null })) { setNotice("처음 순서부터 다시 시작할 수 있습니다."); reload(); } } finally { pressing.current = false; setBusy(false); }
  }

  if (state.kind === "loading") {
    return (
      <ConsolePage pageId="liveRun" eventId={eventId}>
        <ConsoleStatePanel kind="loading" shape="split" message="라이브 진행을 불러오고 있습니다." />
      </ConsolePage>
    );
  }
  if (state.kind === "failed" || !model || !source) {
    return (
      <ConsolePage pageId="liveRun" eventId={eventId}>
        <ConsoleStatePanel kind="failed" message={state.kind === "failed" ? state.message : "라이브 진행 정보를 불러오지 못했습니다."} reason={state.kind === "failed" ? state.reason : undefined} onRetry={reload} />
      </ConsolePage>
    );
  }
  const base = `/console/events/${encodeURIComponent(eventId)}`;
  if (!screenOn) {
    return (
      <ConsolePage pageId="liveRun" eventId={eventId} eventName={model.eventName || undefined}>
        <ConsoleEmptyState kind="empty" title="대형 화면 기능이 꺼져 있습니다" description="기능을 켜면 행사장 화면을 이 화면에서 「다음」 버튼으로 진행할 수 있습니다."
          action={<ProductLink variant="ghost" href={`${base}/settings#settings-features`}>기본 설정에서 켜기</ProductLink>} />
      </ConsolePage>
    );
  }

  const slug = model.eventSlug;
  const showHdmi = mode === "hdmi" || mode === "both";
  const showUrl = mode === "url" || mode === "both";
  const following = screens.read === "ready" && screens.view ? followingCount(screens.view.screens) : 0;
  const screenLines = [
    showHdmi ? "HDMI 화면에 나갑니다" : null,
    showUrl ? (following > 0 ? `연결한 화면 ${following}대에 함께 바뀝니다` : "주소로 연 대형 화면에 나갑니다") : null,
  ].filter((line): line is string => line !== null);
  // 퀴즈 시작 안내 장면과 대기 화면은 운영자 말로 부른다(「출력 확인 필요」·「유휴 화면」 대신).
  const rawNow = currentDisplayLabel(model.display, model.displayOptions);
  const nowLabel = source.quizLive?.active && source.quizLive.phase === "INTRO" ? "퀴즈 시작 안내" : rawNow === "유휴 화면" ? "대기 화면" : rawNow;
  const idle = model.display.type === "idle";
  const allDone = items.length > 0 && !plan?.act;
  const canMakeScenes = Boolean(canWriteEvent({ role: model.role, userId: model.userId, memberships: model.memberships, eventId }, "scene.save"));
  const scenes = parseScenes(source.sceneRaw);
  const sceneSection = canMakeScenes || scenes.length > 0 ? (
    <section className={styles.section} aria-labelledby="run-scenes-heading">
      <h2 id="run-scenes-heading" className={styles.sectionTitle}>전광판 장면</h2>
      <SceneStudio
        eventId={eventId} eventSlug={slug} scenes={scenes} onAirId={model.display.type === "scene" ? source.displaySnapshot.sceneId ?? "" : ""}
        logoFileId={source.logoFileId ?? ""} venueName={source.venueName ?? ""} canEdit={canMakeScenes} canShow={canAct} send={send}
        onChanged={reload} onNotice={(text) => { setFailure(null); setNotice(text); }}
      />
    </section>
  ) : null;

  const connection = mode ? (
    <section className={`${styles.section} ${styles.connect}`} aria-label="행사장 화면 연결">
      {showHdmi ? <HdmiPanel slug={slug} /> : null}
      {showUrl ? <UrlPanel eventId={eventId} slug={slug} screens={screens.read === "ready" && screens.view ? screens.view.screens : null} options={model.displayOptions} nowMs={nowMs} /> : null}
    </section>
  ) : null;

  return (
    <ConsolePage pageId="liveRun" eventId={eventId} eventName={model.eventName || undefined}>
      <div className={styles.run} data-live-run>
        <div className={styles.bar}>
          <span className={styles.barLabel}>행사장 화면 연결</span>
          {mode ? <StatusPill tone="info" size="sm">{CONNECTION_LABEL[mode]}</StatusPill> : null}
          <ProductButton type="button" variant="ghost" size="sm" aria-haspopup="dialog" onClick={() => setDialogOpen(true)}>{mode ? "바꾸기" : "연결 방법 정하기"}</ProductButton>
        </div>
        <div aria-live="polite" aria-atomic="true">
          {notice ? <p className={styles.muted}>{notice}</p> : null}
          {failure ? <p className={styles.fail} role="alert">{failure}</p> : null}
        </div>
        {!canAct ? <ConsoleNotice tone="info" role="status">이 계정에는 진행 권한이 없어 조회만 할 수 있습니다. 필요하면 담당 행사 운영자에게 요청하세요.</ConsoleNotice> : null}

        {items.length === 0 ? (
          <ConsoleEmptyState kind="empty" title="아직 진행할 라이브 항목이 없습니다" description="하나 만들면 여기 오늘 순서에 올라오고, 「다음」 버튼으로 바로 진행합니다."
            action={(
              <span className={styles.subActions}>
                {/* 빈 화면에서 바로 만들기: 기본값이 채워진 만들기 창이 열린다. */}
                <ProductLink variant="ghost" href={`${base}/draws?new=program`}>럭키드로우 만들기</ProductLink>
                <ProductLink variant="ghost" href={`${base}/programs/quiz?create=quiz`}>퀴즈 만들기</ProductLink>
                <ProductLink variant="ghost" href={`${base}/programs/poll?create=poll`}>투표 만들기</ProductLink>
              </span>
            )} />
        ) : null}
        {items.length === 0 ? connection : (
          <div className={styles.layout}>
            <section className={`${styles.section} ${styles.stage}`} aria-labelledby="run-stage-heading">
              <h2 id="run-stage-heading" className={styles.sectionTitle}>지금 화면</h2>
              <p className={styles.nowLine}>
                <span>{nowLabel}</span>
                {model.screenHidden ? <StatusPill tone="wait" size="sm">가려 둠</StatusPill> : null}
              </p>
              {slug ? (
                <div className={styles.frameFit}>
                  <DeviceFrame variant="screen" fixed maxDisplayWidth={960} scrollLabel="행사 대형 화면 실시간 미리보기">
                    <iframe className={styles.preview} src={`/screen/${encodeURIComponent(slug)}`} title="행사 대형 화면 실시간 미리보기" tabIndex={-1} loading="lazy" />
                  </DeviceFrame>
                </div>
              ) : null}
              {canAct && plan ? (
                <div className={styles.nextWrap}>
                  <ProductButton type="button" variant="primary" size="lg" className={styles.next} busy={busy} disabled={!plan.act} onClick={() => void press()} data-live-run-next>
                    {plan.act ? `다음 ▶ ${plan.label}` : plan.label}
                  </ProductButton>
                  {plan.hint ? <p className={styles.muted} role="note">{plan.hint}</p> : null}
                  <div className={styles.subActions}>
                    <ProductButton type="button" variant="ghost" disabled={busy}
                      onClick={() => void screenCommand({ hidden: !model.screenHidden, expectedDisplay: source.displaySnapshot }, model.screenHidden ? "화면을 다시 보이게 했습니다." : "화면을 가렸습니다.")}>
                      {model.screenHidden ? "다시 보이기" : "화면 가리기"}
                    </ProductButton>
                    <ProductButton type="button" variant="ghost" disabled={busy || idle} onClick={() => void screenCommand({ type: "idle" }, "대기 화면으로 바꿨습니다.")}>대기 화면으로</ProductButton>
                    {allDone ? <ProductButton type="button" variant="ghost" disabled={busy} onClick={() => void restart()}>처음부터 다시</ProductButton> : null}
                  </div>
                  <p className={styles.muted} data-live-run-targets>{screenLines.length ? screenLines.join(" · ") : "연결 방법을 정하면 어느 화면이 바뀌는지 알려 드립니다."}</p>
                  <p className={styles.muted}>리모컨의 → · Space · PageDown 키도 「다음」입니다.</p>
                </div>
              ) : null}
            </section>

            <section className={`${styles.section} ${styles.orderSection}`} aria-labelledby="run-order-heading">
              <h2 id="run-order-heading" className={styles.sectionTitle}>오늘 순서</h2>
              <ol className={styles.orderList}>
                {items.map((item, index) => {
                  const itemStateNow = itemState(runSource ?? source, items, item.key);
                  return (
                    <li key={item.key} className={styles.orderRow} data-state={itemStateNow} data-run-item={item.key} aria-current={itemStateNow === "current" ? "step" : undefined}>
                      <span className={styles.orderNo}>{index + 1}</span>
                      <span className={styles.orderText}>
                        <span className={styles.orderTitle}>{item.title}</span>
                        <span className={styles.orderDetail}>{item.detail}</span>
                      </span>
                      <span className={styles.orderSide}>
                        <StatusPill tone={itemStateNow === "current" ? "ok" : "neutral"} size="sm">{STATE_LABEL[itemStateNow]}</StatusPill>
                        {canAct ? (
                          <>
                            <ProductButton type="button" variant="ghost" className={styles.moveButton} aria-label={`${item.title} 위로 옮기기`} disabled={busy || index === 0} onClick={() => void move(item.key, -1)}>▲</ProductButton>
                            <ProductButton type="button" variant="ghost" className={styles.moveButton} aria-label={`${item.title} 아래로 옮기기`} disabled={busy || index === items.length - 1} onClick={() => void move(item.key, 1)}>▼</ProductButton>
                          </>
                        ) : null}
                      </span>
                    </li>
                  );
                })}
              </ol>
              <p className={styles.muted}>새로 만든 항목은 맨 아래에 붙습니다.</p>
            </section>
            {connection}
          </div>
        )}
        {sceneSection}
      </div>
      {dialogOpen ? <ConnectionDialog current={mode ?? null} onChoose={(next) => { choose(next); setDialogOpen(false); }} onClose={() => setDialogOpen(false)} /> : null}
    </ConsolePage>
  );
}

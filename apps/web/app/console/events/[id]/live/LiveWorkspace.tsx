"use client";

// 현장 모드: the day-of control room (owner decision 2026-11-20, proposal C).
// One dark screen to keep open beside the stage: today's order on the left, what
// the venue screen shows now with the big controls in the middle, live response
// and what is waiting on the right. It is a view and control surface over data
// and commands that already exist; it adds no server command and no data shape
// (the stage spin, draw.spin.start/cancel, is the draws screen's command).
// Writes keep the gates of their source screens (programs, draws, rewards,
// display.set), and read-only operators see the same screen without controls.

import { eulParticle } from "../../../../../lib/korean-particle.cjs";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import ProductButton from "../../../../ui/ProductButton";
import ProductLink from "../../../../ui/ProductLink";
import { loginHrefForLocation } from "../../../../auth-redirect";
import { consoleFetch, subscribeConsoleFreshness } from "../../../../../lib/console-api";
import { useLiveReload } from "../../../../../lib/live-changes";
import { canWriteEvent } from "../../../../../lib/event-capabilities";
import { useConsoleDraftGuard } from "../../../console-draft-guard";
import ConsolePage from "../../../console-ui/ConsolePage";
import ConsoleStatePanel, { type ConsoleStateReason } from "../../../console-ui/ConsoleStatePanel";
import { RefreshIcon } from "../../../console-ui/ConsoleIcons";
import ConsoleDialog from "../../../console-ui/ConsoleDialog";
import LiveStyleEditor, { parseStoredLiveStyle } from "./LiveStyleEditor";
import { displayChoices, displayKey, displayPayload, liveCues, currentDisplayLabel, quizPin, quizPinsMatch, quizRotates, QUIZ_STALE_MS, type QuizReread } from "./live-schedule";
import { parseLiveModel, type LiveModel, type LiveModule } from "./live-model";
import { useLiveCommand } from "./useLiveCommand";
import { followScreenSuffix, useFollowScreenCount } from "../programs/follow-screens";
import CheckinStats from "./CheckinStats";
import { LiveCuesPane, LiveScreenBlock, LiveSidePane, LiveStagePane, type LiveConfirm } from "./LivePanes";
import styles from "./live.module.css";

type State =
  | { kind: "loading" }
  | { kind: "failed"; message: string; reason?: ConsoleStateReason }
  | { kind: "ready"; model: LiveModel; readAt: Date };

const POLL_VISIBLE_MS = 10000;
const POLL_FAILED_MS = 20000;
const READ_TIMEOUT_MS = 8000;
const FULL_READ_EVERY = 6;

const TIME = new Intl.DateTimeFormat("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false });
const TIME_SECONDS = new Intl.DateTimeFormat("ko-KR", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });

export default function LiveWorkspace({ eventId }: { eventId: string }) {
  const router = useRouter();
  // 대형 화면을 따라가는 독립 스크린 수: 출력 적용 곁에 알리고, 보내기 직전에 한 번 다시 읽는다.
  const followScreens = useFollowScreenCount(eventId);
  const [state, setState] = useState<State>({ kind: "loading" });
  const [reloadTick, setReloadTick] = useState(0);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const [selectedId, setSelectedId] = useState("");
  const [displayChoice, setDisplayChoice] = useState("");
  const [confirm, setConfirm] = useState<LiveConfirm | null>(null);
  const [counts, setCounts] = useState<Record<string, string>>({});
  // 화면 꾸미기 서랍: null이면 닫힘, "default" 또는 프로그램 id. 프로그램 상세의 「화면 꾸미기」 링크는 #style=<id>로 들어온다.
  const [styleScope, setStyleScope] = useState<string | null>(null);
  useEffect(() => {
    const match = /^#style(?:=(.+))?$/u.exec(window.location.hash);
    if (match) setStyleScope(match[1] ? decodeURIComponent(match[1]) : "default");
  }, []);
  // A quiz confirmation that met old data asks for one fresh read: `seq` is the read count then.
  const [readDone, setReadDone] = useState(0);
  const [recheck, setRecheck] = useState<{ seq: number } | null>(null);
  const versionRef = useRef<{ eventId: string; version: string; reads: number } | null>(null);
  const forceFullRef = useRef(true);

  const cmd = useLiveCommand(
    eventId,
    () => { forceFullRef.current = true; setReloadTick((tick) => tick + 1); window.dispatchEvent(new CustomEvent("eventouch:shell-reload")); },
    () => { forceFullRef.current = true; setReloadTick((tick) => tick + 1); },
  );

  // The clock drives the cue states; a minute is the schedule's own resolution.
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 15000);
    return () => window.clearInterval(timer);
  }, []);

  // Any committed write (here or in another tab) asks for a fresh full read.
  useEffect(() => subscribeConsoleFreshness(() => {
    forceFullRef.current = true;
    setReloadTick((tick) => tick + 1);
  }), []);

  // A new event never keeps the last event's picks.
  useEffect(() => {
    setSelectedId(""); setDisplayChoice(""); setConfirm(null); setRecheck(null); setCounts({});
    versionRef.current = null; forceFullRef.current = true;
  }, [eventId]);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), READ_TIMEOUT_MS);
    async function load() {
      setRefreshing(true);
      try {
        const previous = versionRef.current?.eventId === eventId ? versionRef.current : null;
        const full = forceFullRef.current || !previous?.version || previous.reads >= FULL_READ_EVERY;
        forceFullRef.current = false;
        const endpoint = `/api/events/${encodeURIComponent(eventId)}/bootstrap`;
        const [meRes, bootRes] = await Promise.all([
          consoleFetch("/api/auth/me", { cache: "no-store" }),
          consoleFetch(full ? endpoint : `${endpoint}?ifVersion=${encodeURIComponent(previous!.version)}`, { cache: "no-store", signal: controller.signal }),
        ]);
        if (cancelled) return;
        if (meRes.status === 401 || bootRes.status === 401) {
          router.push(loginHrefForLocation(window.location.pathname, window.location.search));
          return;
        }
        if (bootRes.status === 403 || bootRes.status === 404) {
          setState({ kind: "failed", message: bootRes.status === 404 ? "행사를 찾을 수 없습니다." : "행사에 대한 접근 권한을 확인하세요.", reason: bootRes.status === 404 ? "notFound" : "forbidden" });
          return;
        }
        const me = (await meRes.json().catch(() => null)) as { user?: { id?: unknown; role?: unknown } | null } | null;
        const data = (await bootRes.json().catch(() => null)) as { state?: Record<string, unknown> | null } | null;
        if (cancelled) return;
        const bootstrap = data?.state;
        const user = me?.user && typeof me.user === "object" ? me.user : null;
        if (!bootRes.ok || !bootstrap || !user) throw new Error("read failed");
        if (!full && previous && bootstrap.unchanged === true && bootstrap.refreshVersion === previous.version) {
          versionRef.current = { eventId, version: previous.version, reads: previous.reads + 1 };
          setState((current) => current.kind === "ready" ? { kind: "ready", model: current.model, readAt: new Date() } : current);
          setRefreshError(null);
          return;
        }
        const model = parseLiveModel(bootstrap, eventId, {
          role: typeof user.role === "string" ? user.role : "",
          userId: typeof user.id === "string" ? user.id : "",
        });
        if (!model) {
          setState({ kind: "failed", message: "행사를 찾을 수 없습니다.", reason: "notFound" });
          return;
        }
        versionRef.current = { eventId, version: model.refreshVersion, reads: 1 };
        setState({ kind: "ready", model, readAt: new Date() });
        setRefreshError(null);
      } catch {
        if (cancelled) return;
        // A failed refresh never wipes the screen: keep what was read and say so.
        setRefreshError(controller.signal.aborted ? "서버 응답이 늦어 최신 내용을 확인하지 못했습니다." : "연결하지 못해 최신 내용을 확인하지 못했습니다.");
        setState((current) => current.kind === "ready" ? current : { kind: "failed", message: "현장 모드 정보를 불러오지 못했습니다." });
      } finally {
        window.clearTimeout(timeout);
        if (!cancelled) { setRefreshing(false); setReadDone((count) => count + 1); }
      }
    }
    void load();
    return () => { cancelled = true; controller.abort(); window.clearTimeout(timeout); };
  }, [eventId, router, reloadTick]);

  useLiveReload(eventId, () => setReloadTick((tick) => tick + 1), { held: refreshing, always: true });

  // Visibility-aware polling: nothing runs in a hidden tab, and coming back to
  // the tab reads at once instead of waiting out the interval.
  useEffect(() => {
    if (state.kind !== "ready" || refreshing) return;
    let timer: number | undefined;
    function schedule() {
      window.clearTimeout(timer);
      if (document.visibilityState !== "visible") return;
      timer = window.setTimeout(() => setReloadTick((tick) => tick + 1), refreshError ? POLL_FAILED_MS : POLL_VISIBLE_MS);
    }
    function wake() {
      if (document.visibilityState === "visible") setReloadTick((tick) => tick + 1);
      else window.clearTimeout(timer);
    }
    schedule();
    document.addEventListener("visibilitychange", wake);
    return () => { window.clearTimeout(timer); document.removeEventListener("visibilitychange", wake); };
  }, [state.kind, refreshing, refreshError, reloadTick]);

  const model = state.kind === "ready" ? state.model : null;
  const unappliedDisplay = Boolean(model && displayChoice && displayChoice !== displayKey(model.display));
  useConsoleDraftGuard(
    unappliedDisplay || Boolean(cmd.pending) || cmd.busy,
    "행사장 화면에 아직 적용하지 않은 출력 선택이나 확인하지 못한 요청이 있습니다. 페이지를 떠나면 선택은 사라집니다.",
  );

  // A stage spin ends on the server clock (DRAW_SPIN_MAX_MS): at that moment the program fold redraws, so
  // 「멈추고 추첨」 turns back into 「추첨 시작」 without waiting for the 15 s clock. The end is measured on this
  // device's clock (read moment + the server's remainingMs, live-schedule.ts readStageDraw).
  const spinEndsMs = model?.stageDraw.spin?.localEndsMs ?? 0;
  useEffect(() => {
    const wait = spinEndsMs ? spinEndsMs - Date.now() : Number.NaN;
    if (!(wait > 0)) return;
    const timer = window.setTimeout(() => setNow(new Date()), wait + 50);
    return () => window.clearTimeout(timer);
  }, [spinEndsMs]);

  const modules = model?.modules ?? [];
  const selected: LiveModule | null = useMemo(() => {
    if (!modules.length) return null;
    return modules.find((module) => module.id === selectedId)
      ?? modules.find((module) => module.status === "OPEN")
      ?? modules.find((module) => module.status === "DRAFT")
      ?? modules[0];
  }, [modules, selectedId]);

  if (state.kind === "loading") {
    return (
      <ConsolePage pageId="live" eventId={eventId}>
        <ConsoleStatePanel kind="loading" shape="cards" message="현장 모드를 불러오고 있습니다." />
      </ConsolePage>
    );
  }
  if (state.kind === "failed" || !model) {
    return (
      <ConsolePage pageId="live" eventId={eventId}>
        <ConsoleStatePanel kind="failed" message={state.kind === "failed" ? state.message : "현장 모드 정보를 불러오지 못했습니다."} reason={state.kind === "failed" ? state.reason : undefined} onRetry={() => { forceFullRef.current = true; setReloadTick((tick) => tick + 1); }} />
      </ConsolePage>
    );
  }

  const base = `/console/events/${encodeURIComponent(eventId)}`;

  // Before 진행 중 nothing here can run, so say how to get there.
  if (model.stage === "DRAFT" || model.stage === "READY") {
    return (
      <ConsolePage pageId="live" eventId={eventId} eventName={model.eventName || undefined}>
        <section className={styles.gate} aria-labelledby="live-gate-heading" data-live-gate="before">
          <h2 id="live-gate-heading">행사를 진행 중 단계로 바꾸면 사용할 수 있습니다</h2>
          <p>현장 모드는 행사 당일에 무대 옆에서 켜 두는 진행 화면입니다. 지금은 {model.stage === "DRAFT" ? "준비 중" : "운영 준비"} 단계입니다.</p>
          <ProductLink variant="primary" href={`${base}#event-stage`}>행사 홈에서 단계 바꾸기</ProductLink>
        </section>
      </ConsolePage>
    );
  }

  const live = model.stage === "LIVE";
  const capabilities = { role: model.role, userId: model.userId, memberships: model.memberships, eventId };
  const screenOn = model.features.includes("screen");
  const can = {
    display: live && screenOn && canWriteEvent(capabilities, "display.set"),
    programs: live && canWriteEvent(capabilities, "module.status"),
    draws: live && canWriteEvent(capabilities, "draw.program.run"),
    spin: live && screenOn && canWriteEvent(capabilities, "draw.spin.start"),
    rewards: live && model.rewardsOn && canWriteEvent(capabilities, "reward.fulfill"),
    style: screenOn && canWriteEvent(capabilities, "live.style.save"),
  };
  const anyControl = can.display || can.programs || can.draws || can.rewards;
  const cues = liveCues(model.programs, model.eventDate, now);
  const choices = displayChoices(model.displayOptions);
  const currentKey = displayKey(model.display);
  // The stored output can name a closed quiz; the screen then rotates instead of drawing it.
  const rotating = screenOn && quizRotates(model.display, model.displayOptions);
  const sceneState = !screenOn ? "off" : model.display.type === "idle" || rotating ? "idle" : "live";
  const readAt = state.readAt;
  const storedDisplay = model.display;
  const reread: QuizReread = !recheck ? "none" : readDone <= recheck.seq ? "reading" : refreshError ? "failed" : "done";

  function changeConfirm(next: LiveConfirm | null) {
    setConfirm(next);
    setRecheck(null);
  }

  // Old data never decides a consequential click: ask for one fresh read, send nothing.
  function startRecheck() {
    setRecheck({ seq: readDone });
    forceFullRef.current = true;
    setReloadTick((tick) => tick + 1);
  }

  async function applyDisplay() {
    const payload = displayPayload(displayChoice);
    if (!payload || !model) return;
    const follow = await followScreens.refresh();
    const ok = await cmd.send({
      command: "display.set", payload, label: "행사장 화면 출력 변경",
      successMessage: `${payload.type === "idle" ? "행사장 화면을 유휴 화면으로 바꿨습니다." : "행사장 화면 출력을 바꿨습니다."}${followScreenSuffix(follow)}`,
    });
    if (ok) setDisplayChoice("");
  }

  async function runConfirmed(next: LiveConfirm) {
    let ok = false;
    const target = modules.find((module) => module.id === ("moduleId" in next ? next.moduleId : ""));
    // A quiz confirmation sends only what its words described: if the quiz, the stored
    // output or the screen gate changed since it opened, the panel asks again instead.
    // This is a UI guard, not a compare-and-set; the server's gates and receipts are unchanged.
    if ((next.kind === "status" || next.kind === "reveal") && !can.programs) {
      // The permission went away after the confirmation opened: nothing is sent.
      changeConfirm(null);
      cmd.setFailure("이 계정은 지금 진행 상태를 바꿀 수 없어 보내지 않았습니다.");
      return;
    }
    if ((next.kind === "status" || next.kind === "reveal") && next.pin) {
      const current = target ? quizPin(target, storedDisplay, screenOn, can.display) : null;
      if (!current || !quizPinsMatch(next.pin, current)) return;
      if (refreshError || Date.now() - readAt.getTime() > QUIZ_STALE_MS) { startRecheck(); return; }
    }
    // Pin the panel being acted on before the status changes. Without this the
    // implicit 「first OPEN」 pick moves to the next running item the moment a
    // quiz closes, and the follow-up 「결과 공개 · 정답」 disappears from view.
    if (target) setSelectedId(target.id);
    if (next.kind === "status" && target) {
      ok = await cmd.send({
        command: "module.status", payload: { id: target.id, status: next.to }, label: `“${target.title}” ${next.to === "OPEN" ? "열기" : "마감"}`,
        successMessage: next.to === "OPEN" ? `“${target.title}”${eulParticle(target.title)} 열었습니다.` : `“${target.title}”${eulParticle(target.title)} 마감했습니다.`,
      });
    } else if (next.kind === "reveal" && target) {
      ok = await cmd.send({
        command: "module.reveal",
        payload: { id: target.id, ...(next.showOnScreen ? { showOnScreen: true } : {}) },
        label: `“${target.title}” 정답 공개`,
        successMessage: next.showOnScreen ? "퀴즈 정답을 공개하고 행사장 화면에 표시했습니다." : "퀴즈 정답을 공개했습니다.",
      });
    } else if (next.kind === "draw-run" && target) {
      ok = await cmd.send({ command: "draw.run", payload: { id: target.id, count: next.count }, label: `“${target.title}” 추첨`, successMessage: "추첨을 실행했습니다. 결과를 확인하고 공개하세요." });
    } else if (next.kind === "draw-publish" && target) {
      ok = await cmd.send({ command: "draw.publish", payload: { id: target.id, expectedDrawId: next.drawId }, label: `“${target.title}” 럭키드로우 결과 공개`, successMessage: "럭키드로우 결과를 공개했습니다." });
    } else if (next.kind === "program-run") {
      const program = model?.drawPrograms.find((item) => item.id === next.programId);
      if (program) {
        ok = await cmd.send({
          command: "draw.program.run",
          // 「멈추고 추첨」 names the spin it stops: the server draws only while that spin still turns (one spin, one result).
          payload: { id: program.id, count: next.count, expectedRevision: program.revision, ...(next.toStage ? { showOnScreen: true } : {}), ...(next.toStage && next.expectedSpin ? { expectedSpin: next.expectedSpin } : {}) },
          label: `“${program.name}” 추첨`,
          successMessage: next.toStage ? `${next.count}명을 추첨해 행사장 화면에 표시했습니다.` : `${next.count}명을 추첨했습니다.`,
        });
      }
    }
    if (ok || !cmd.pending) changeConfirm(null);
  }

  // 무대 회전: 당첨을 정하지 않으므로 확인 없이 보낸다. 결과는 「멈추고 추첨」(program-run, toStage)의 확인을 거친다.
  async function spin(programId: string, start: boolean) {
    const program = model?.drawPrograms.find((item) => item.id === programId);
    if (!program) return;
    // A cancel names the spin it stops, so a stale panel never stops a newer spin of the same program.
    const running = model?.stageDraw.spin && model.stageDraw.spin.programId === program.id ? model.stageDraw.spin.startedAt : "";
    await cmd.send(start
      ? { command: "draw.spin.start", payload: { programId: program.id, expectedRevision: program.revision }, label: `“${program.name}” 추첨 회전 시작`,
          successMessage: "행사장 화면에서 추첨 번호가 돌기 시작했습니다. 「멈추고 추첨」을 누르면 당첨자를 뽑아 화면에 보입니다." }
      : { command: "draw.spin.cancel", payload: { programId: program.id, ...(running ? { startedAt: running } : {}) }, label: `“${program.name}” 추첨 회전 취소`,
          successMessage: "행사장 화면의 회전을 멈췄습니다. 추첨은 하지 않았습니다." });
  }

  // 칸 공개: 화면이 본 공개 칸 수를 함께 보내, 리모컨을 두 번 눌러도 칸이 두 번 넘어가지 않는다.
  async function reveal(programId: string, all: boolean) {
    const program = model?.drawPrograms.find((item) => item.id === programId);
    if (!program || !program.reveal) return;
    const { outcomeId, revealed, values } = program.reveal;
    await cmd.send({
      command: all ? "draw.reveal.all" : "draw.reveal.next",
      payload: { id: program.id, outcomeId, expectedRevealed: revealed },
      label: `“${program.name}” ${all ? "남은 칸 모두 공개" : "다음 칸 공개"}`,
      successMessage: all ? "남은 칸을 모두 공개했습니다." : revealed + 1 >= values.length ? "마지막 칸을 공개했습니다. 결과가 모두 보입니다." : `${revealed + 1}번째 칸을 공개했습니다.`,
    });
  }

  async function showResults(module: LiveModule) {
    const quiz = module.type === "quiz";
    const follow = await followScreens.refresh();
    await cmd.send({
      command: "display.set",
      payload: { type: module.type, moduleId: module.id },
      label: `“${module.title}” ${quiz ? "문제를" : "결과를"} 행사장 화면에 표시`,
      successMessage: `${quiz ? "문제를 행사장 화면에 표시했습니다." : "결과를 행사장 화면에 표시했습니다."}${followScreenSuffix(follow)}`,
    });
  }

  async function fulfill(rewardId: string, name: string, who: string) {
    await cmd.send({ command: "reward.fulfill", payload: { id: rewardId }, label: `${who} · ${name} 지급`, successMessage: `${who}님께 ${name} 지급을 기록했습니다.` });
  }

  const entryPct = model.approved ? Math.round(((model.everIn ?? 0) / model.approved) * 100) : 0;
  const displayLabel = currentDisplayLabel(model.display, model.displayOptions);

  // Entry figures and the freshness line sit with what they belong to (the folded
  // 입장 section, the screen block) so the top bar stays name, clock, screen state.
  const entry = (
    <div className={styles.entryBlock}>
      {model.approved !== null ? (
        <span className={styles.entry} role="img" aria-label={`누적 입장 ${model.everIn ?? 0}명, 승인 ${model.approved}명, 승인 대비 ${entryPct}%, 지금 안에 ${model.inside}명${model.capacity ? `, 정원 ${model.capacity}명` : ""}${model.waiting ? `, 도착 대기 ${model.waiting}명` : ""}`}>
          <span aria-hidden="true">누적 입장 <b>{model.everIn ?? 0}</b> / 승인 {model.approved} ({entryPct}%)<em> · 지금 안에 {model.inside}</em><em>{model.capacity ? ` · 정원 ${model.capacity}` : ""}</em>{model.waiting ? <em> · 도착 대기 {model.waiting}</em> : null}</span>
          <i className={styles.entryBar} aria-hidden="true"><i style={{ width: `${Math.min(100, entryPct)}%` }} /></i>
        </span>
      ) : <span className={styles.entry}>입장 현황을 읽을 수 없습니다</span>}
      <span className={styles.entryLinks}>
        <ProductLink variant="ghost" size="sm" href={`${base}/participants`}>명단 보기</ProductLink>
        {/* 2026-12-02 freeze (H10): the /staff link is hidden while the staff entry is deferred. */}
      </span>
      <CheckinStats eventId={eventId} eventName={model.eventName} readAt={readAt} />
    </div>
  );
  const fresh = (
    <p className={styles.fresh}>
      <span>마지막 갱신 <time dateTime={readAt.toISOString()}>{TIME_SECONDS.format(readAt)}</time></span>
      <ProductButton
        type="button" variant="ghost" size="sm" className={styles.refresh} busy={refreshing}
        icon={<RefreshIcon />}
        onClick={() => { forceFullRef.current = true; setReloadTick((tick) => tick + 1); }}
      >지금 확인</ProductButton>
    </p>
  );

  return (
    <ConsolePage pageId="live" eventId={eventId} eventName={model.eventName || undefined}>
      <div className={styles.room} data-live-room data-stage={model.stage}>
        <header className={styles.top}>
          <div className={styles.topMain}>
            <strong className={styles.eventName}>{model.eventName || "이름 없는 행사"}</strong>
            <span className={styles.clock}><time dateTime={now.toISOString()}>{TIME.format(now)}</time></span>
          </div>
          <div className={styles.topSide}>
            <span className={styles.onair} data-state={sceneState}>
              <i aria-hidden="true" />
              {!screenOn ? "행사장 화면 꺼짐" : sceneState === "idle" ? "행사장 화면 대기 중" : "행사장 화면 송출 중"}
            </span>
            {can.style ? <ProductButton type="button" variant="ghost" className={styles.backLink} onClick={() => setStyleScope("default")}>화면 꾸미기</ProductButton> : null}
            <ProductLink variant="ghost" className={styles.backLink} href={base}>관리 화면으로</ProductLink>
          </div>
        </header>

        {cmd.notice ? <div className={styles.status} aria-live="polite" aria-atomic="true"><p className={styles.noticeLine}>{cmd.notice}</p></div> : <div className={styles.status} aria-live="polite" aria-atomic="true" />}
        {refreshError ? (
          <p className={styles.warn} role="alert" data-live-refresh-error>
            {refreshError} 마지막으로 읽은 내용을 보고 있습니다.
            <ProductButton type="button" variant="ghost" size="sm" onClick={() => { forceFullRef.current = true; setReloadTick((tick) => tick + 1); }}>다시 시도</ProductButton>
          </p>
        ) : null}
        {cmd.failure ? <p className={styles.fail} role="alert">{cmd.failure}</p> : null}
        {!live ? <p className={styles.banner} role="status">행사가 {model.stage === "ENDED" ? "끝났습니다" : "보관되었습니다"}. 현장 모드는 읽기 전용입니다.</p> : null}
        {live && !anyControl ? <p className={styles.banner} role="status">이 계정에는 현장 진행 권한이 없어 조회만 할 수 있습니다. 필요하면 담당 행사 운영자에게 요청하세요.</p> : null}
        {cmd.pending ? (
          <section className={styles.recovery} aria-labelledby="live-recovery-heading" data-live-recovery>
            <h2 id="live-recovery-heading" tabIndex={-1}>처리 확인 필요 · {cmd.pending.label}</h2>
            <p>이전 요청이 반영됐을 수 있습니다. 서버 확인은 요청을 다시 보내지 않습니다.</p>
            {cmd.recoveryError ? <p role="alert">{cmd.recoveryError}</p> : null}
            <div className={styles.recoveryActions}>
              <ProductButton type="button" variant="secondary" disabled={cmd.busy || cmd.checking || cmd.abandoning} onClick={() => void cmd.check()}>{cmd.checking ? "확인 중…" : "서버 처리 확인"}</ProductButton>
              <ProductButton type="button" variant="secondary" disabled={cmd.busy || cmd.checking || cmd.abandoning || !anyControl} onClick={() => void cmd.retry()}>같은 요청 다시 시도</ProductButton>
              <ProductButton type="button" variant="ghost" disabled={cmd.busy || cmd.checking || cmd.abandoning} onClick={() => cmd.setAbandoning(true)}>확인 전 그만두기</ProductButton>
            </div>
            {cmd.abandoning ? (
              <p className={styles.abandon} role="group" aria-label="확인 그만두기">
                이미 반영된 처리는 취소되지 않습니다. 확인을 그만두고 최신 내용을 확인할까요?
                <ProductButton type="button" variant="primary" onClick={() => cmd.abandon()}>확인 그만두기</ProductButton>
                <ProductButton type="button" variant="ghost" onClick={() => cmd.setAbandoning(false)}>취소</ProductButton>
              </p>
            ) : null}
          </section>
        ) : cmd.otherReceipt ? (
          <p className={styles.warn} role="alert">이전 요청의 처리 결과를 화면 위의 안내에서 먼저 확인하세요. 서버 확인은 요청을 다시 보내지 않습니다.</p>
        ) : null}

        <div className={styles.grid}>
          <LiveCuesPane model={model} eventId={eventId} cues={cues.cues} cueDate={cues.date} now={now} selectedId={selected?.id ?? ""} onSelect={(id) => { setSelectedId(id); changeConfirm(null); }} />
          <LiveStagePane
            model={model}
            eventId={eventId}
            selected={selected}
            onSelect={(id) => { setSelectedId(id); changeConfirm(null); }}
            screenOn={screenOn}
            canDisplay={can.display}
            canPrograms={can.programs}
            canDraws={can.draws}
            locked={cmd.locked}
            busy={cmd.busy}
            confirm={confirm}
            onConfirm={changeConfirm}
            onRun={(next) => void runConfirmed(next)}
            reread={reread}
            onRecheck={startRecheck}
            onShowResults={(module) => void showResults(module)}
            counts={counts}
            onCount={(key, value) => setCounts((current) => ({ ...current, [key]: value }))}
            canSpin={can.spin}
            nowMs={now.getTime()}
            onSpin={(programId) => void spin(programId, true)}
            onCancelSpin={(programId) => void spin(programId, false)}
            onReveal={(programId, all) => void reveal(programId, all)}
          />
          <LiveSidePane
            model={model}
            eventId={eventId}
            selected={selected}
            cues={cues.cues}
            canRewards={can.rewards}
            locked={cmd.locked}
            onSelect={(id) => { setSelectedId(id); changeConfirm(null); }}
            entry={entry}
            onFulfill={(reward) => void fulfill(reward.id, reward.name, reward.who)}
            screen={(
              <LiveScreenBlock
                model={model}
                screenOn={screenOn}
                displayLabel={displayLabel}
                choices={choices}
                displayChoice={displayChoice}
                onDisplayChoice={setDisplayChoice}
                currentKey={currentKey}
                canDisplay={can.display}
                locked={cmd.locked}
                busy={cmd.busy}
                onApplyDisplay={() => void applyDisplay()}
                followScreens={followScreens}
                fresh={fresh}
              />
            )}
          />
        </div>
      </div>
      {styleScope !== null && can.style ? (
        <ConsoleDialog title="화면 꾸미기" presentation="drawer" onClose={() => setStyleScope(null)} description="행사장 대형 화면과 독립 스크린의 모든 라이브 장면에 적용됩니다. 비워 두면 원래 화면입니다.">
          <LiveStyleEditor
            eventId={eventId} eventName={model.eventName} eventSlug={model.eventSlug}
            modules={model.modules.map((module) => ({ id: module.id, title: module.title, type: module.type }))}
            stored={parseStoredLiveStyle(model.liveStyleRaw)} initialScope={styleScope} disabled={cmd.locked}
            legacyNote={model.legacyLook.draw || model.legacyLook.quiz ? "예전 럭키드로우 스타일과 퀴즈 색은 여기서 비워 둔 칸에 그대로 쓰입니다." : null}
            onSaved={() => { forceFullRef.current = true; setReloadTick((tick) => tick + 1); }} onClose={() => setStyleScope(null)}
          />
        </ConsoleDialog>
      ) : null}
    </ConsolePage>
  );
}

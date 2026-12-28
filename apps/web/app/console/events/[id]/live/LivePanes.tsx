"use client";

// The three panes of 현장 모드. They only draw what LiveWorkspace hands them and
// call back for every write; the command, its confirmation copy and its gates
// are the ones of the programs, draws, rewards and display.set screens.

import { eulParticle } from "../../../../../lib/korean-particle.cjs";
import { useEffect, useRef, useState, type ReactNode } from "react";
import ProductButton from "../../../../ui/ProductButton";
import ProductLink from "../../../../ui/ProductLink";
import { participationTypeLabel } from "../../../../../lib/participation-work";
import ConsoleConfirm from "../../../console-ui/ConsoleConfirm";
import DeviceFrame from "../../../console-ui/DeviceFrame";
import { ArrowRightIcon, ExternalLinkIcon } from "../../../console-ui/ConsoleIcons";
import StatusPill, { type StatusPillTone } from "../../../console-ui/StatusPill";
import {
  boardShowsProgram, programSpinning, spinTarget,
  currentDisplayLabel, drawCountIssue, quizGuard, quizPin, quizRevealShow, quizRotates, quizScene, quizScreenMode, titlesMatch,
  type LiveCue, type QuizPin, type QuizReread,
} from "./live-schedule";
import type { LiveDrawProgram, LiveModel, LiveModule, LiveReveal, LiveReward } from "./live-model";
import { FollowScreenNote } from "../programs/follow-screens";
import { useAdvanceKeys } from "../live-board/use-advance-keys";
import styles from "./live.module.css";

// `pin` is what a quiz confirmation was opened against (see quizPin in live-schedule.ts).
export type LiveConfirm =
  | { kind: "status"; moduleId: string; to: "OPEN" | "CLOSED"; pin?: QuizPin }
  | { kind: "reveal"; moduleId: string; showOnScreen: boolean; pin?: QuizPin }
  | { kind: "draw-run"; moduleId: string; count: number }
  | { kind: "draw-publish"; moduleId: string; drawId: string }
  | { kind: "program-run"; programId: string; count: number; toStage: boolean; expectedSpin?: { programId: string; startedAt: string } };

// Room width (px) from which the three panes sit side by side; keep in step with live.module.css.
// Below it the stage and the venue screen sit side by side and the order folds under them.
const LIVE_THREE_PANES = 1080;

const STATUS_LABEL: Record<string, string> = { DRAFT: "준비 중", OPEN: "진행 중", CLOSED: "마감" };
const CUE_LABEL: Record<string, string> = { done: "지난 일정", current: "지금", next: "다음", upcoming: "예정" };

function statusLabel(module: LiveModule): string {
  return STATUS_LABEL[module.status] ?? "상태 확인 필요";
}

// OPEN reads green, DRAFT is work waiting for the operator (amber), CLOSED is done (quiet).
function statusTone(module: LiveModule): StatusPillTone {
  return module.status === "OPEN" ? "on-dark-ok" : module.status === "DRAFT" ? "on-dark-wait" : "on-dark";
}

function timeRange(cue: LiveCue): string {
  if (cue.start && cue.end) return `${cue.start}–${cue.end}`;
  return cue.start || cue.end || "시간 미정";
}

function receivedUnit(type: string): string {
  if (type === "qa") return "개 질문";
  if (type === "photo") return "장 사진";
  if (type === "board") return "개 게시글";
  if (type === "draw") return "건";
  return "명 응답";
}

/* ───────────────────────── left: 진행 순서 ───────────────────────── */

export function LiveCuesPane({ model, eventId, cues, cueDate, now, selectedId, onSelect }: {
  model: LiveModel; eventId: string; cues: LiveCue[]; cueDate: string; now: Date; selectedId: string; onSelect: (id: string) => void;
}) {
  // Wide screens always show the order; narrower ones fold it under one line so
  // the screen preview and the big buttons come first.
  const [open, setOpen] = useState(false);
  const paneRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    // Same threshold as the three-pane layout in live.module.css (room width, not viewport).
    const room = paneRef.current?.closest("[data-live-room]");
    if (!room || typeof ResizeObserver === "undefined") return;
    // Crossing the threshold sets the default (open when wide, folded when narrow); a hand choice holds in between.
    let wide: boolean | null = null;
    const apply = () => {
      const next = room.clientWidth >= LIVE_THREE_PANES;
      if (next === wide) return;
      wide = next;
      setOpen(next);
    };
    apply();
    const observer = new ResizeObserver(apply);
    observer.observe(room);
    return () => observer.disconnect();
  }, []);

  const current = cues.find((cue) => cue.status === "current");
  const next = cues.find((cue) => cue.status === "next");
  const taken = new Set<string>();
  const linked = new Map<string, LiveModule[]>();
  for (const cue of cues) {
    const mine = model.modules.filter((module) => !taken.has(module.id) && titlesMatch(cue.title, module.title));
    mine.forEach((module) => taken.add(module.id));
    linked.set(cue.id, mine);
  }
  // Events that are open now belong to the cue on stage even without a title match.
  const openLoose = model.modules.filter((module) => module.status === "OPEN" && !taken.has(module.id));
  const anchor = current ?? null;
  if (anchor) linked.set(anchor.id, [...(linked.get(anchor.id) ?? []), ...openLoose]);
  const looseOutside = anchor ? [] : openLoose;
  const base = `/console/events/${encodeURIComponent(eventId)}`;
  const nowLabel = now.toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false });

  const chips = (modules: LiveModule[]) => modules.length ? (
    <ul className={styles.cueEvents} aria-label="이 순서의 참여 프로그램">
      {modules.map((module) => (
        <li key={module.id}>
          <button type="button" className={styles.cueEvent} data-status={module.status} aria-pressed={module.id === selectedId} onClick={() => onSelect(module.id)}>
            <span className={styles.chipTitle}>{module.title}</span>
            <span className={styles.chipMeta}>{participationTypeLabel(module.type)} <StatusPill tone={statusTone(module)} size="sm" dot>{statusLabel(module)}</StatusPill></span>
          </button>
        </li>
      ))}
    </ul>
  ) : null;

  return (
    <section ref={paneRef} className={`${styles.pane} ${styles.paneCues}`} aria-labelledby="live-cues-heading" data-live-pane="cues">
      <details className={styles.cuesFold} open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
        <summary className={styles.cuesSummary}>
          <h2 id="live-cues-heading" className={styles.paneTitle}>진행 순서</h2>
          <span className={styles.cuesNow}>
            {current ? <>지금 <b>{current.title}</b></> : next ? <>다음 <b>{next.start} {next.title}</b></> : cues.length ? "일정이 모두 끝났습니다" : "등록된 일정 없음"}
          </span>
        </summary>
        {cues.length ? (
          <ol className={styles.cueList}>
            {cues.map((cue) => (
              <li key={cue.id} className={styles.cue} data-status={cue.status} aria-current={cue.status === "current" ? "step" : undefined}>
                <time dateTime={cue.start ? `${cue.date}T${cue.start}` : undefined}>{cue.start || "--:--"}</time>
                <div className={styles.cueBody}>
                  <span className={styles.cueState}>{CUE_LABEL[cue.status]}</span>
                  <strong>{cue.title}</strong>
                  <span className={styles.cuePlace}>{cue.place || "장소 미정"} · {timeRange(cue)}</span>
                  {chips(linked.get(cue.id) ?? [])}
                </div>
              </li>
            ))}
          </ol>
        ) : (
          <p className={styles.empty}>
            {cueDate ? `${cueDate} ` : ""}등록된 프로그램 일정이 없습니다.
            <ProductLink variant="ghost" href={`${base}/content/program`}>일정 추가<ArrowRightIcon /></ProductLink>
          </p>
        )}
        {looseOutside.length ? (
          <div className={styles.loose}>
            <h3 className={styles.miniTitle}>일정 밖에서 진행 중</h3>
            {chips(looseOutside)}
          </div>
        ) : null}
        <p className={styles.paneFoot}>기준 시각 {nowLabel} · 이 기기의 시계</p>
      </details>
    </section>
  );
}

/* ───────────────────────── center: 지금 진행 ───────────────────────── */

// A quiz action is still the one the operator was asked about: the module must
// be in the state the action starts from.
function quizActionValid(next: LiveConfirm, module: LiveModule | undefined): boolean {
  if (!module) return false;
  if (next.kind === "reveal") return module.published && !module.revealed && (module.status === "OPEN" || module.status === "CLOSED");
  if (next.kind === "status") return next.to === "CLOSED" ? module.status === "OPEN" : module.status !== "OPEN" && !module.revealed;
  return true;
}

// 공개 순서: 첫 칸, 마지막 칸, 가운데 왼쪽부터(서버 규칙과 같다). 운영자는 모든 칸을 미리 본다.
function revealOrder(count: number): number[] {
  return count <= 1 ? Array.from({ length: count }, (_, index) => index) : [0, count - 1, ...Array.from({ length: count - 2 }, (_, index) => index + 1)];
}

function RevealBlock({ program, reveal, locked, onReveal }: { program: LiveDrawProgram; reveal: LiveReveal; locked: boolean; onReveal: (programId: string, all: boolean) => void }) {
  const total = reveal.values.length;
  const open = new Set(revealOrder(total).slice(0, reveal.revealed));
  const last = reveal.revealed >= total - 1;
  return (
    <div className={styles.revealBlock} data-live-reveal={program.id} role="group" aria-label={`${program.name} 칸 공개`}>
      <p className={styles.revealHint}>{reveal.by === "name" ? "이름을" : "번호를"} 한 칸씩 공개합니다. 아래는 운영자에게만 보입니다.</p>
      <ol className={styles.revealCells}>
        {reveal.values.map((value, index) => (
          <li key={index} className={styles.revealCell} data-open={open.has(index) ? "true" : undefined}>
            <span className={styles.revealCellValue}>{value || "빈 칸"}</span>
            <span className={styles.revealCellState}>{open.has(index) ? "공개됨" : "대기"}</span>
          </li>
        ))}
      </ol>
      <div className={styles.revealActions}>
        <ProductButton type="button" variant="primary" size="lg" disabled={locked} data-reveal="next" onClick={() => onReveal(program.id, false)}>
          {last ? "마지막 칸 공개" : "다음 칸 공개"} ({Math.min(reveal.revealed + 1, total)}/{total})
        </ProductButton>
        {!last ? <ProductButton type="button" variant="ghost" size="lg" disabled={locked} data-reveal="all" onClick={() => onReveal(program.id, true)}>모두 공개</ProductButton> : null}
      </div>
      <p className={styles.revealHint}>키보드 오른쪽 화살표·스페이스·Page Down·Enter, 발표용 리모컨으로도 넘길 수 있습니다.</p>
    </div>
  );
}

export function LiveStagePane(props: {
  model: LiveModel; eventId: string; selected: LiveModule | null; onSelect: (id: string) => void;
  screenOn: boolean;
  canDisplay: boolean; canPrograms: boolean; canDraws: boolean; locked: boolean; busy: boolean;
  confirm: LiveConfirm | null; onConfirm: (next: LiveConfirm | null) => void; onRun: (next: LiveConfirm) => void;
  /** A quiz confirmation asked for a fresh read: waiting, failed or answered. */
  reread: QuizReread; onRecheck: () => void;
  onShowResults: (module: LiveModule) => void;
  counts: Record<string, string>; onCount: (key: string, value: string) => void;
  /** Stage spin (draw.spin.start/cancel): allowed, the clock it ends on, and the two sends. */
  canSpin: boolean; nowMs: number;
  onSpin: (programId: string) => void; onCancelSpin: (programId: string) => void;
  /** Cell-by-cell reveal of a drawn name or number (draw.reveal.next / draw.reveal.all). */
  onReveal: (programId: string, all: boolean) => void;
}) {
  const { model, eventId, selected, screenOn, locked, confirm } = props;
  const [error, setError] = useState<{ key: string; message: string } | null>(null);
  const [programsOpen, setProgramsOpen] = useState(false);
  const base = `/console/events/${encodeURIComponent(eventId)}`;
  const selectedPicked = model.display.moduleId === selected?.id && model.display.type !== "idle";
  const selectedApprovedQuestions = model.displayOptions.modules.find((module) => module.id === selected?.id)?.approvedQuestions ?? model.displayOptions.approvedQuestions;
  const programConfirm = confirm?.kind === "program-run";
  // The result being revealed (one at a time): the keyboard and a clicker press 「다음 칸 공개」.
  const revealing = props.canDraws ? model.drawPrograms.find((item) => item.reveal !== null) ?? null : null;
  useAdvanceKeys(Boolean(revealing) && !locked && !confirm, () => { if (revealing) props.onReveal(revealing.id, false); });

  function askCount(key: string, max: number, make: (count: number) => LiveConfirm) {
    const count = Number(props.counts[key] ?? "1");
    if (!Number.isInteger(count) || count < 1 || count > Math.min(20, max)) {
      setError({ key, message: `인원은 1~${Math.min(20, max)}명으로 입력하세요.` });
      return;
    }
    setError(null);
    props.onConfirm(make(count));
  }

  // A quiz confirmation remembers what it was opened against (see quizPin); the two
  // actions that start from a quiz's state carry it, everything else is unchanged.
  function askStatus(module: LiveModule, to: "OPEN" | "CLOSED") {
    props.onConfirm({ kind: "status", moduleId: module.id, to, ...(module.type === "quiz" ? { pin: quizPin(module, model.display, screenOn, props.canDisplay) } : {}) });
  }
  function revealConfirm(module: LiveModule, pin: QuizPin, previous?: Extract<LiveConfirm, { kind: "reveal" }>): LiveConfirm {
    return { kind: "reveal", moduleId: module.id, showOnScreen: quizRevealShow(pin, previous), pin };
  }

  // The stored output (what display.set holds) is not what the screen draws: a closed,
  // unrevealed quiz that is still the stored output leaves the screen on its rotation.
  function screenPhrase(module: LiveModule): string {
    if (module.type !== "quiz") return selectedPicked ? "행사장 화면에 나가는 중" : "";
    if (!module.published) return "";
    const mode = quizScreenMode(module, model.display, screenOn, props.canDisplay);
    if (mode === "off") return "행사장 화면 꺼짐";
    if (mode === "same") {
      const scene = quizScene(module);
      return scene === "problem" ? "행사장 화면에 문제 표시 중" : scene === "answer" ? "행사장 화면에 정답 표시 중" : scene === "closed" ? "행사장 화면에 응답 마감 표시 중" : "행사장 화면 자동 순환 중";
    }
    return model.display.type === "idle" ? "행사장 화면은 자동 순환 중" : "행사장 화면은 다른 출력 중";
  }

  function summary(next: LiveConfirm): ReactNode {
    const module = model.modules.find((item) => "moduleId" in next && item.id === next.moduleId);
    const same = module?.type === "quiz" && quizScreenMode(module, model.display, screenOn, props.canDisplay) === "same";
    if (next.kind === "status") return next.to === "OPEN"
      ? `“${module?.title}”${eulParticle(module?.title)} 열까요? 참가자가 바로 참여할 수 있습니다.${same ? " 행사장 화면에 문제 장면이 다시 나옵니다." : ""}`
      : `“${module?.title}”${eulParticle(module?.title)} 마감할까요? 마감하면 참가자가 더 이상 참여할 수 없습니다.${same && module?.status === "OPEN" ? " 행사장 화면은 자동 순환으로 돌아가고, 정답은 아직 공개되지 않습니다." : ""}`;
    if (next.kind === "reveal") return `“${module?.title}” 퀴즈 정답을 공개할까요? 공개하면 콘텐츠가 종료됩니다.${module?.status === "OPEN" ? " 응답 접수도 함께 마감됩니다." : ""}`;
    if (next.kind === "draw-run") return `“${module?.title}” 추첨을 ${next.count}명으로 실행할까요? 이미 당첨된 참가자는 제외됩니다.`;
    if (next.kind === "draw-publish") {
      const names = module?.pendingDrawNames.slice(0, 3).join(", ") || "없음";
      const others = Math.max(0, (module?.pendingDrawNames.length ?? 0) - 3);
      return `당첨자 ${names}${others ? ` 외 ${others}명` : ""}의 결과를 참가자에게 공개할까요?`;
    }
    const program = model.drawPrograms.find((item) => item.id === next.programId);
    if (!program) return "";
    const remaining = program.quota - program.winners;
    const overlap = program.overlap === "EVENT" ? "행사 안에서 이미 당첨된 참가자와 업체는 제외됩니다."
      : program.overlap === "PROGRAM" ? "이 프로그램에서 이미 당첨된 참가자와 업체만 제외됩니다." : "중복 당첨을 허용합니다.";
    return `“${program.name}”에서 ${next.count}명을 ${next.toStage ? "추첨하고 행사장 화면에 결과를 표시" : "럭키드로우"}할까요? 현재 ${program.winners}명 당첨 · ${remaining}명 남음. ${overlap}`;
  }

  const confirmLabel = (next: LiveConfirm) => next.kind === "status" ? (next.to === "OPEN" ? "연다" : "마감한다")
    : next.kind === "reveal" || next.kind === "draw-publish" ? "공개한다" : "실행한다";

  const GUARD_NOTE = {
    reading: "최신 내용을 확인하는 중입니다. 아직 보내지 않았습니다.",
    failed: "최신 내용을 확인하지 못해 보내지 않았습니다. 다시 시도하세요.",
    changed: "그 사이 상태가 바뀌어 보내지 않았습니다. 바뀐 내용으로 다시 확인하세요.",
    reread: "최신 내용을 다시 읽었습니다. 바뀐 것은 없습니다. 내용을 확인하고 한 번 더 누르세요.",
  } as const;

  // What a reveal does to the venue screen: no checkbox where unchecking would change
  // nothing (this quiz is already the stored output), a plain replacement choice otherwise.
  function revealDetail(next: Extract<LiveConfirm, { kind: "reveal" }>, module: LiveModule): ReactNode {
    const mode = quizScreenMode(module, model.display, screenOn, props.canDisplay);
    if (mode === "same") return <p className={styles.screenNote}>이 퀴즈가 행사장 화면의 출력으로 저장돼 있어, 공개하면 화면이 정답 장면으로 바뀝니다.</p>;
    if (mode !== "replace" && mode !== "idle") return null;
    return (
      <label className={styles.confirmOption}>
        <input type="checkbox" checked={next.showOnScreen} disabled={props.busy}
          onChange={(event) => props.onConfirm({ ...next, showOnScreen: event.target.checked })} />
        <span>{mode === "replace"
          ? `행사장 화면에도 정답 표시 · ${quizRotates(model.display, model.displayOptions) ? "지금 도는 자동 순환 대신 나갑니다" : `지금 나가는 “${currentDisplayLabel(model.display, model.displayOptions)}”${eulParticle(currentDisplayLabel(model.display, model.displayOptions))} 바꿉니다`}`
          : "행사장 화면에도 정답 표시 · 자동 순환 대신 나갑니다"}</span>
      </label>
    );
  }

  const confirmBox = (next: LiveConfirm | null, scope: (value: LiveConfirm) => boolean) => {
    if (!next || !scope(next)) return null;
    const module = "moduleId" in next ? model.modules.find((item) => item.id === next.moduleId) : undefined;
    const pinned = next.kind === "status" || next.kind === "reveal" ? next.pin : undefined;
    if (pinned && !quizActionValid(next, module)) {
      // 닫기는 원래 누르려던 확인 버튼이 사라진 뒤다. 무대로 돌아가 다음 할 일에 포커스를 둔다.
      const closeGuard = () => {
        props.onConfirm(null);
        const pane = document.querySelector<HTMLElement>('[data-live-pane="stage"]');
        const target = pane?.querySelector<HTMLElement>('select, button:not([disabled]), a[href]') ?? pane;
        target?.focus?.();
      };
      return <GuardGone onClose={closeGuard} />;
    }
    const current = pinned && module ? quizPin(module, model.display, screenOn, props.canDisplay) : null;
    const guard = pinned && current ? quizGuard(pinned, current, props.reread) : "ok";
    const note = guard === "ok" ? null : <p className={styles.guardNote} role="status">{GUARD_NOTE[guard]}</p>;
    const detail = guard !== "changed" && next.kind === "reveal" && module ? revealDetail(next, module) : null;
    return (
      <ConsoleConfirm
        summary={summary(next)}
        detail={note || detail ? <>{note}{detail}</> : undefined}
        confirmLabel={guard === "changed" ? "바뀐 내용으로 다시 확인" : guard === "failed" ? "다시 시도" : confirmLabel(next)}
        busy={props.busy || guard === "reading"}
        onConfirm={() => {
          if (guard === "changed" && current && module && (next.kind === "reveal" || next.kind === "status")) props.onConfirm(next.kind === "reveal" ? revealConfirm(module, current, next) : { ...next, pin: current });
          else if (guard === "failed") props.onRecheck();
          else props.onRun(next);
        }}
        onCancel={() => props.onConfirm(null)}
      />
    );
  };

  const programs = model.drawPrograms;
  const writable = props.canPrograms;
  const type = selected?.type ?? "";
  const countKey = selected?.id ?? "";
  const drawReceived = selected ? model.received[selected.id] ?? 0 : 0;
  // 추첨 실행이 막히거나 눌러도 실행되지 않는 이유 (버튼 옆 한 줄). 누른 뒤의 오류 알림이 떠 있으면 같은 말을 두 번 하지 않는다.
  const drawIssue = type === "draw" && selected ? (selected.status !== "OPEN" ? "진행 중인 추첨만 실행할 수 있습니다. 먼저 열어 주세요." : drawCountIssue(props.counts[countKey] ?? "1", drawReceived)) : null;
  // The quiz that takes responses: its one primary is 마감하고 정답 공개; a closed one keeps 결과 공개 · 정답.
  const quizReveal = type === "quiz" && Boolean(selected?.published) && !selected?.revealed && (selected?.status === "OPEN" || selected?.status === "CLOSED");
  const phrase = selected ? screenPhrase(selected) : "";
  // 목록은 지금 고른 이벤트도 함께 그린다(aria-pressed로 위치를 보여 준다). 접기는 다른
  // 이벤트가 있을 때만 열고, 머리말의 수는 실제로 그려지는 목록을 센다.
  const others = model.modules.filter((module) => module.id !== selected?.id);
  const listedOpen = model.modules.filter((module) => module.status === "OPEN").length;

  return (
    <section className={`${styles.pane} ${styles.paneStage}`} aria-labelledby="live-stage-heading" data-live-pane="stage">
      <h2 id="live-stage-heading" className={styles.paneTitle}>지금 진행</h2>

      {revealing && revealing.reveal ? <RevealBlock program={revealing} reveal={revealing.reveal} locked={locked} onReveal={props.onReveal} /> : null}

      {selected ? (
        <div className={styles.eventPanel} data-live-event={selected.id} data-status={selected.status}>
          <div className={styles.eventHead}>
            <div>
              <h3 className={styles.eventTitle} title={selected.title}>{selected.title}</h3>
              <p className={styles.eventMeta}>
                {participationTypeLabel(selected.type)} <StatusPill tone={statusTone(selected)} size="sm" dot>{statusLabel(selected)}</StatusPill>
                {phrase ? ` · ${phrase}` : ""}
                {` · 받은 ${model.received[selected.id] ?? 0}${receivedUnit(selected.type)}`}
              </p>
            </div>
          </div>

          {writable ? (
            <div className={styles.bigRow}>
              {quizReveal ? (
                <>
                  <ProductButton type="button" variant="primary" size="lg" disabled={locked} onClick={() => props.onConfirm(revealConfirm(selected, quizPin(selected, model.display, screenOn, props.canDisplay)))}>
                    {selected.status === "OPEN" ? "마감하고 정답 공개" : "결과 공개 · 정답"}
                  </ProductButton>
                  <ProductButton type="button" variant="secondary" size="lg" disabled={locked} onClick={() => askStatus(selected, selected.status === "OPEN" ? "CLOSED" : "OPEN")}>
                    {selected.status === "OPEN" ? "응답만 마감" : "다시 열기"}
                  </ProductButton>
                  {selected.status === "OPEN" && props.canDisplay && screenOn && !selectedPicked ? (
                    <ProductButton type="button" variant="ghost" size="lg" disabled={locked} onClick={() => props.onShowResults(selected)}>문제를 화면에 표시</ProductButton>
                  ) : null}
                </>
              ) : selected.status === "OPEN" ? (
                <ProductButton type="button" variant={type === "draw" ? "secondary" : "primary"} size="lg" disabled={locked} onClick={() => props.onConfirm({ kind: "status", moduleId: selected.id, to: "CLOSED" })}>마감</ProductButton>
              ) : type === "quiz" && selected.revealed ? (
                // The answer is public; reopening would take answers while it shows (server: QUIZ_REVEALED).
                <p className={styles.hintLine}>정답을 공개한 퀴즈입니다. 이어서 진행하려면 새 퀴즈를 만드세요.</p>
              ) : (
                <ProductButton type="button" variant={selected.status === "DRAFT" ? "primary" : "secondary"} size="lg" disabled={locked} onClick={() => askStatus(selected, "OPEN")}>
                  {selected.status === "CLOSED" ? "다시 열기" : "열기"}
                </ProductButton>
              )}
              {(type === "poll" || type === "qa") && selected.published && props.canDisplay && screenOn ? (
                <ProductButton type="button" variant="secondary" size="lg" disabled={locked || selectedPicked || (type === "qa" && selectedApprovedQuestions === 0)} title={selectedPicked ? "이미 행사장 화면에 나가고 있습니다" : type === "qa" && selectedApprovedQuestions === 0 ? "이 Q&A에 승인된 질문이 있어야 화면에 표시할 수 있습니다" : undefined} onClick={() => props.onShowResults(selected)}>
                  결과 공개 · 화면에 표시
                </ProductButton>
              ) : null}
              {type === "draw" && props.canDraws ? (
                <>
                  <label className={styles.countField} htmlFor={`live-count-${selected.id}`}>
                    <span>당첨 인원</span>
                    <input id={`live-count-${selected.id}`} type="number" min={1} max={20} inputMode="numeric" value={props.counts[countKey] ?? "1"} disabled={locked}
                      aria-invalid={error?.key === countKey || drawIssue !== null} aria-describedby={error?.key === countKey ? "live-count-error" : "live-draw-hint"}
                      onChange={(event) => { setError(null); props.onCount(countKey, event.target.value); }} />
                  </label>
                  <ProductButton type="button" variant={selected.pendingDrawId ? "secondary" : "primary"} size="lg" disabled={locked || selected.status !== "OPEN"} aria-describedby="live-draw-hint" title={selected.status !== "OPEN" ? "진행 중인 추첨만 실행할 수 있습니다. 먼저 여세요." : undefined}
                    onClick={() => askCount(countKey, drawReceived > 0 ? drawReceived : 20, (count) => ({ kind: "draw-run", moduleId: selected.id, count }))}>추첨 실행</ProductButton>
                  {selected.pendingDrawId ? (
                    <ProductButton type="button" variant="primary" size="lg" disabled={locked} onClick={() => props.onConfirm({ kind: "draw-publish", moduleId: selected.id, drawId: selected.pendingDrawId })}>결과 공개 · 최신 추첨</ProductButton>
                  ) : null}
                </>
              ) : null}
            </div>
          ) : (
            <p className={styles.hintLine}>이 계정은 진행 상태를 바꿀 수 없습니다. 상태와 응답만 볼 수 있습니다.</p>
          )}
          {writable && type === "draw" && props.canDraws ? <p id="live-draw-hint" className={styles.hintLine} role="status">{error?.key === countKey ? "" : drawIssue ?? ""}</p> : null}
          {error?.key === countKey ? <p id="live-count-error" className={styles.fail} role="alert">{error.message}</p> : null}
          {confirmBox(confirm, (value) => "moduleId" in value && value.moduleId === selected.id)}
        </div>
      ) : (
        <p className={styles.empty}>
          진행할 참여 프로그램이 없습니다.
          <ProductLink variant="ghost" href={`${base}/programs`}>참여 프로그램 보기<ArrowRightIcon /></ProductLink>
        </p>
      )}

      {others.length ? (
        <details className={styles.fold} data-live-fold="events">
          <summary className={styles.foldSummary}>
            <h3 className={styles.foldTitle} id="live-events-heading">무대 이벤트</h3>
            <span className={styles.foldHint}>{model.modules.length}개{listedOpen ? ` · 진행 중 ${listedOpen}개` : ""}</span>
          </summary>
          <ul className={styles.pick} aria-labelledby="live-events-heading">
            {model.modules.map((module) => (
              <li key={module.id}>
                <button type="button" className={styles.pickItem} data-status={module.status} aria-pressed={module.id === selected?.id} onClick={() => props.onSelect(module.id)}>
                  <span className={styles.chipTitle}>{module.title}</span>
                  <span className={styles.chipMeta}>{participationTypeLabel(module.type)} <StatusPill tone={statusTone(module)} size="sm" dot>{statusLabel(module)}</StatusPill></span>
                </button>
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      {programs.length ? (
        <details className={styles.fold} data-live-fold="programs" open={programsOpen || programConfirm} onToggle={(event) => setProgramsOpen(event.currentTarget.open)}>
          <summary className={styles.foldSummary} onClick={(event) => { if (programConfirm) event.preventDefault(); }}>
            <h3 className={styles.foldTitle} id="live-programs-heading">럭키드로우 프로그램</h3>
            <span className={styles.foldHint}>{programs.length}개</span>
          </summary>
          <div className={styles.foldTools}>
            <ProductLink variant="ghost" href={`${base}/draws`}>럭키드로우 관리<ArrowRightIcon /></ProductLink>
          </div>
          <ul className={styles.programs} aria-labelledby="live-programs-heading">
            {programs.slice(0, 5).map((program: LiveDrawProgram) => {
              const remaining = program.quota - program.winners;
              const done = remaining <= 0;
              // 행사장 화면이 이 프로그램의 추첨 장면을 보이면 첫 버튼이 무대 회전이 된다(추첨 시작 → 멈추고 추첨).
              // 이 화면의 주 버튼은 무대 칸에 있으므로 회전 버튼도 이 접기의 기존 자리·역할을 그대로 쓴다.
              const onBoard = props.canSpin && props.canDisplay && !done && boardShowsProgram({ screenOn, hidden: model.screenHidden, display: model.display, stageDraw: model.stageDraw }, program);
              const spinning = onBoard && programSpinning(model.stageDraw, program.id, props.nowMs);
              const stopSpin = spinning ? spinTarget(model.stageDraw, program.id) : null;
              return (
                <li key={program.id} className={styles.program} data-done={done ? "true" : undefined}>
                  <div className={styles.programCopy}>
                    <strong>{program.name}</strong>
                    <span>{program.winners} / {program.quota}명 당첨{done ? " · 추첨 완료" : ` · ${remaining}명 남음`}</span>
                  </div>
                  {props.canDraws && !done ? (
                    <div className={styles.programActions}>
                      <label className={styles.countField} htmlFor={`live-count-${program.id}`}>
                        <span className="sr-only">{program.name} 인원</span>
                        <input id={`live-count-${program.id}`} type="number" min={1} max={Math.min(20, remaining)} inputMode="numeric" value={props.counts[program.id] ?? "1"} disabled={locked}
                          aria-invalid={error?.key === program.id} aria-describedby={error?.key === program.id ? `live-count-error-${program.id}` : undefined}
                          onChange={(event) => props.onCount(program.id, event.target.value)} />
                        <span aria-hidden="true">명</span>
                      </label>
                      <ProductButton type="button" variant="secondary" size="lg" disabled={locked} data-draw-spin={spinning ? "stop" : onBoard ? "start" : undefined}
                        onClick={() => spinning ? askCount(program.id, remaining, (count) => ({ kind: "program-run", programId: program.id, count, toStage: true, ...(stopSpin ? { expectedSpin: stopSpin } : {}) }))
                          : onBoard ? props.onSpin(program.id)
                          : askCount(program.id, remaining, (count) => ({ kind: "program-run", programId: program.id, count, toStage: false }))}>
                        {spinning ? "멈추고 추첨" : onBoard ? "추첨 시작" : "추첨 실행"}
                      </ProductButton>
                      {props.canDisplay ? (spinning
                        ? <ProductButton type="button" variant="ghost" size="lg" disabled={locked} data-draw-spin="cancel" onClick={() => props.onCancelSpin(program.id)}>회전 취소</ProductButton>
                        : <ProductButton type="button" variant="ghost" size="lg" disabled={locked} onClick={() => askCount(program.id, remaining, (count) => ({ kind: "program-run", programId: program.id, count, toStage: true }))}>추첨하고 화면에 표시</ProductButton>
                      ) : null}
                    </div>
                  ) : null}
                  {error?.key === program.id ? <p id={`live-count-error-${program.id}`} className={styles.fail} role="alert">{error.message}</p> : null}
                  {confirmBox(confirm, (value) => value.kind === "program-run" && value.programId === program.id)}
                </li>
              );
            })}
          </ul>
        </details>
      ) : null}
    </section>
  );
}

/* ───────────────────────── right, first: 행사장 화면 (small preview + output) ───────────────────────── */

// The venue screen sits small at the top of the right pane so the output choice
// is in view next to the stage controls; the guests' screen itself opens in its
// own window, which goes full screen on the external monitor. The named target
// (same site, so no rel) brings a second click back to that one tab.
export function LiveScreenBlock(props: {
  model: LiveModel; screenOn: boolean; displayLabel: string; choices: Array<{ value: string; label: string }>;
  displayChoice: string; onDisplayChoice: (value: string) => void; currentKey: string;
  canDisplay: boolean; locked: boolean; busy: boolean; onApplyDisplay: () => void;
  /** 이 화면을 따라가는 독립 스크린 수(없으면 null). */
  followScreens?: { count: number | null; failed: boolean };
  /** When the screen state was last read, with its refresh control. */
  fresh?: ReactNode;
}) {
  const { model, screenOn, choices, displayChoice, currentKey, locked } = props;
  const changed = displayChoice !== "" && displayChoice !== currentKey;
  // The stored output can name a closed quiz, which the screen does not draw: it rotates.
  const dotState = !screenOn ? "off" : model.display.type === "idle" || quizRotates(model.display, model.displayOptions) ? "idle" : "live";
  return (
    <section aria-labelledby="live-screen-heading" className={styles.block} data-live-screen>
      <div className={styles.rowHead}>
        <h2 className={styles.paneTitle} id="live-screen-heading">행사장 화면</h2>
        {screenOn && model.eventSlug ? (
          <ProductLink variant="ghost" size="sm" href={`/screen/${encodeURIComponent(model.eventSlug)}`} target={`eventouch-screen-${encodeURIComponent(model.eventSlug)}`}>
            송출 창 열기<ExternalLinkIcon /><span className="sr-only"> (새 탭)</span>
          </ProductLink>
        ) : null}
      </div>
      <div className={styles.tv} data-live-tv>
        <div className={styles.tvGlass} aria-hidden="true">
          <DeviceFrame variant="screen" fixed maxDisplayWidth={820} className={styles.tvDevice}>
            {screenOn && model.eventSlug ? (
              <iframe
                key={currentKey}
                className={styles.tvFrame}
                src={`/screen/${encodeURIComponent(model.eventSlug)}`}
                title="행사장 화면 미리보기"
                tabIndex={-1}
                loading="lazy"
              />
            ) : (
              <div className={styles.tvOff}>
                <strong>아직 화면에 띄운 것이 없습니다</strong>
                <span>「이벤트 진행」에서 무언가를 띄우면 이곳에 그 화면이 보입니다.</span>
              </div>
            )}
          </DeviceFrame>
        </div>
        <p className={styles.tvLabel}><span className={styles.tvDot} data-state={dotState} aria-hidden="true" />현재 출력 · <strong>{props.displayLabel}</strong></p>
      </div>
      {screenOn && props.canDisplay ? (
        <div className={styles.outputRow}>
          <label className="sr-only" htmlFor="live-display-pick">행사장 화면 출력 선택</label>
          <select id="live-display-pick" className={styles.select} value={displayChoice} disabled={locked} onChange={(event) => props.onDisplayChoice(event.target.value)}>
            <option value="">출력 고르기</option>
            {choices.map((choice) => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
          </select>
          <ProductButton
            type="button" variant="secondary" size="lg" busy={props.busy && changed}
            disabled={locked || !changed}
            title={!displayChoice ? "출력을 먼저 고르세요" : !changed ? "이미 적용된 출력입니다" : undefined}
            onClick={props.onApplyDisplay}
          >
            {changed && displayChoice.startsWith("idle") ? "유휴로 내리기" : "출력 적용"}
          </ProductButton>
        </div>
      ) : null}
      {changed ? <p className={styles.hintLine} role="status">선택한 출력은 아직 적용되지 않았습니다. ‘출력 적용’을 누르면 행사장 화면에 나옵니다.</p> : null}
      {props.canDisplay && screenOn ? <FollowScreenNote follow={props.followScreens ?? { count: null, failed: false }} className={styles.hintLine} /> : null}
      {props.fresh}
    </section>
  );
}

/* ───────────────────────── right: 실시간 응답 · 다음 · 검토 · 경품 ───────────────────────── */

export function LiveSidePane({ model, eventId, selected, cues, canRewards, locked, onSelect, onFulfill, screen, entry }: {
  model: LiveModel; eventId: string; selected: LiveModule | null; cues: LiveCue[]; canRewards: boolean; locked: boolean;
  screen?: ReactNode;
  /** Entry figures and their links (built by the workspace, shown under 입장). */
  entry?: ReactNode;
  onSelect: (id: string) => void; onFulfill: (reward: LiveReward) => void;
}) {
  const base = `/console/events/${encodeURIComponent(eventId)}`;
  const received = selected ? model.received[selected.id] ?? 0 : 0;
  const countsPeople = selected ? ["poll", "quiz", "survey"].includes(selected.type) : false;
  const sharePct = countsPeople && model.everIn ? Math.min(100, Math.round((received / model.everIn) * 100)) : null;
  const tally = selected ? model.tallies[selected.id] : undefined;
  const tallyTotal = tally ? tally.reduce((sum, value) => sum + value, 0) : 0;
  const next = cues.find((cue) => cue.status === "next");
  const nextModule = next ? model.modules.find((module) => module.status === "DRAFT" && titlesMatch(next.title, module.title)) : undefined;
  const waiting = model.modules.filter((module) => module.status === "DRAFT" && module.id !== nextModule?.id).slice(0, 4);
  const tasks = model.participation.tasks;
  // Handing over a prize cannot be undone and the next person's row moves up
  // into the same spot, so the row asks first, in place, as the 경품 지급 screen does.
  const [pendingRewardId, setPendingRewardId] = useState<string | null>(null);
  // What waits for the operator stays visible on the closed fold.
  const moreHint = [
    model.approved !== null ? `입장 ${model.everIn ?? 0}/${model.approved}` : "",
    model.rewardsOn && model.rewardsWaiting.length ? `경품 대기 ${model.rewardsWaiting.length}` : "",
    model.rewardsOn && model.rewardsAttention ? `경품 확인 필요 ${model.rewardsAttention}` : "",
    tasks.length ? "검토할 항목 있음" : "",
  ].filter(Boolean).join(" · ");

  return (
    <aside className={`${styles.pane} ${styles.paneSide}`} aria-label="행사장 화면과 실시간 현황" data-live-pane="side">
      {screen}
      <details className={styles.fold} data-live-fold="more">
        <summary className={styles.foldSummary}>
          <h2 className={styles.foldTitle}>다음 순서 · 입장 · 응답 · 경품</h2>
          <span className={styles.foldHint}>{moreHint || "열어서 보기"}</span>
        </summary>
        <section aria-labelledby="live-next-heading" className={styles.block}>
          <h2 id="live-next-heading" className={styles.paneTitle}>다음에 할 일</h2>
          {next || waiting.length ? (
            <ul className={styles.todo}>
              {next ? (nextModule ? (
                <li>
                  <button type="button" className={styles.todoButton} onClick={() => onSelect(nextModule.id)}>
                    <span>{next.title}</span><em>{next.start || "시간 미정"} · {participationTypeLabel(nextModule.type)} 대기</em>
                  </button>
                </li>
              ) : <li><span>{next.title}</span><em>{next.start || "시간 미정"}</em></li>) : null}
              {waiting.map((module) => (
                <li key={module.id}>
                  <button type="button" className={styles.todoButton} onClick={() => onSelect(module.id)}>
                    <span>{module.title}</span><em>대기 · {participationTypeLabel(module.type)}</em>
                  </button>
                </li>
              ))}
            </ul>
          ) : <p className={styles.empty}>예정된 일정과 대기 중인 이벤트가 없습니다.</p>}
        </section>

        {entry ? (
          <section aria-labelledby="live-entry-heading" className={styles.block}>
            <h2 id="live-entry-heading" className={styles.paneTitle}>입장</h2>
            {entry}
          </section>
        ) : null}

        <section aria-labelledby="live-response-heading" className={styles.block}>
          <h2 id="live-response-heading" className={styles.paneTitle}>실시간 응답</h2>
          {selected ? (
            <>
              <p className={styles.bigFigure}><b>{received}</b><span>{receivedUnit(selected.type)}</span></p>
              <p className={styles.figureNote}>{selected.title} · {statusLabel(selected)}{sharePct !== null ? ` · 입장자의 ${sharePct}%` : ""}</p>
              {sharePct !== null ? <i className={styles.meter} aria-hidden="true"><i style={{ width: `${sharePct}%` }} /></i> : null}
              {tally && tallyTotal > 0 ? (
                <ul className={styles.tally} aria-label="선택지별 응답">
                  {selected.options.map((option, index) => {
                    const pct = Math.round(((tally[index] ?? 0) / tallyTotal) * 100);
                    return (
                      <li key={`${option}-${index}`}>
                        <span>{option}</span>
                        <i aria-hidden="true"><i style={{ width: `${pct}%` }} /></i>
                        <b>{tally[index] ?? 0}<small> · {pct}%</small></b>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
            </>
          ) : <p className={styles.empty}>선택한 참여 프로그램이 없습니다.</p>}
        </section>

        <section aria-labelledby="live-review-heading" className={styles.block}>
          <h2 id="live-review-heading" className={styles.paneTitle}>검토 대기</h2>
          {tasks.length ? (
            <ul className={styles.todo}>
              {tasks.map((task) => (
                <li key={task.key}>
                  <span>{task.title}<small>{task.hint}</small></span>
                  <ProductLink variant="ghost" href={`${base}/programs?review=${task.review}&from=live`}>{task.count}<span className="sr-only"> · {task.action}</span><ArrowRightIcon /></ProductLink>
                </li>
              ))}
            </ul>
          ) : <p className={styles.empty}>검토할 질문이나 참여 응답이 없습니다.</p>}
        </section>

        {model.rewardsOn ? (
          <section aria-labelledby="live-reward-heading" className={styles.block}>
            <div className={styles.rowHead}>
              <h2 id="live-reward-heading" className={styles.paneTitle}>경품 지급 대기{model.rewardsWaiting.length ? <span className={styles.count}>{model.rewardsWaiting.length}</span> : null}</h2>
              <ProductLink variant="ghost" href={`${base}/rewards`}>전체 보기<ArrowRightIcon /></ProductLink>
            </div>
            {model.rewardsWaiting.length ? (
              <ul className={styles.todo} data-live-rewards>
                {model.rewardsWaiting.slice(0, 5).map((reward) => (
                  <li key={reward.id} className={styles.rewardItem}>
                    <span className={styles.rewardWho}>{reward.who}<small>{reward.name}</small></span>
                    {canRewards ? (
                      <ProductButton type="button" variant="secondary" className={styles.rewardAct} disabled={locked} aria-label={`${reward.who} ${reward.name} 지급 처리`} onClick={() => setPendingRewardId(reward.id)}>지급 처리</ProductButton>
                    ) : null}
                    {canRewards && pendingRewardId === reward.id ? (
                      <div className={styles.rewardConfirm}>
                        <ConsoleConfirm
                          summary={`${reward.who}님께 ${reward.name}${eulParticle(reward.name)} 지급할까요? 처리한 뒤에는 취소할 수 없습니다.`}
                          confirmLabel="지급 처리하기"
                          cancelLabel="돌아가기"
                          busy={locked}
                          onConfirm={() => { setPendingRewardId(null); onFulfill(reward); }}
                          onCancel={() => setPendingRewardId(null)}
                        />
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : <p className={styles.empty}>지급을 기다리는 경품이 없습니다.</p>}
            {model.rewardsWaiting.length > 5 ? <p className={styles.paneFoot}>외 {model.rewardsWaiting.length - 5}건은 경품 지급에서 확인하세요.</p> : null}
            {model.rewardsAttention ? (
              <p className={styles.attention}><ProductLink variant="ghost" href={`${base}/rewards`}>확인 필요 {model.rewardsAttention}건<ArrowRightIcon /></ProductLink></p>
            ) : null}
          </section>
        ) : null}
      </details>
    </aside>
  );
}

/**
 * 확인 상자를 대신하는 안내. 원래 누르려던 버튼이 사라지므로 포커스를 닫기로 옮겨
 * 키보드 사용자가 화면 맨 위로 되돌아가지 않게 한다(WCAG 2.4.3).
 */
function GuardGone({ onClose }: { onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    // 폴링으로 상태가 바뀌어 안내가 뜰 때, 이미 다른 곳에서 입력 중이면 포커스를 빼앗지 않는다.
    const active = document.activeElement;
    if (!active || active === document.body || active === document.documentElement) closeRef.current?.focus();
  }, []);
  return (
    <div className={styles.guardGone} role="group" aria-label="실행 확인">
      <p role="alert">그 사이 이 퀴즈의 상태가 바뀌어 이 작업은 보내지 않았습니다. 바뀐 상태를 확인하세요.</p>
      <ProductButton ref={closeRef} type="button" variant="ghost" onClick={onClose}>닫기</ProductButton>
    </div>
  );
}

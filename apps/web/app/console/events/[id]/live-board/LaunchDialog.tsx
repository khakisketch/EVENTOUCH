"use client";

// 라이브 이벤트 현황의 실행 팝업 (owner 2026-12-22): 카드를 누르면 「어느 화면에 띄울까요?」 → 「실행」 한 번에 필요한 열기·시작·띄우기를
// 기존 명령으로 차례대로 보내고, 같은 팝업이 조작 패널(종류별 큰 버튼 1~2개 + 화면에서 내리기)로 바뀐다.
// 화면 선택: 발표 화면(HDMI, 이 기기에서 새 창) · 행사 대형 화면(주소로 연 화면) · 연결한 독립 스크린 · 참가자 휴대폰만.
// 마지막 선택은 이 브라우저에 기억한다(localStorage, 서버 값 아님). 권한·개정 검사·영수증은 서버 명령이 그대로 맡는다.

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import ProductButton from "../../../../ui/ProductButton";
import ProductLink from "../../../../ui/ProductLink";
import ConsoleDialog from "../../../console-ui/ConsoleDialog";
import ConsoleNotice from "../../../console-ui/ConsoleNotice";
import StatusPill, { type StatusPillTone } from "../../../console-ui/StatusPill";
import {
  CARD_KIND_LABEL, CARD_STATE_LABEL, allowedTargets, controls, defaultTarget, friendlyError, launchSteps, lowerSteps, mainShows,
  parseTargetKey, screensShowing, targetKey,
  type BoardCard, type BoardScreen, type BoardSource, type Control, type Step, type Target,
} from "./live-board-model";
import { openPresentation } from "./ScreenConnection";
import type { RunOutcome } from "./use-run-command";
import styles from "./live-board.module.css";

/** 연결한 독립 스크린 한 대(이름·연결 상태)와 현황 모델이 쓰는 모양. */
export type ScreenChoice = BoardScreen & { connection: { tone: StatusPillTone; label: string } };

/**
 * 무대 럭키드로우의 「돌리기/멈추기」 자리(feat/draw-split이 만드는 컴포넌트가 들어온다). 없으면 기존 추첨·칸 공개 버튼을 쓴다.
 * 들어온 컴포넌트는 같은 명령 길(send)과 끝난 뒤 다시 읽기(onDone)를 받는다.
 */
export type DrawRunSlot = (props: { programId: string; moduleId: string; showOnScreen: boolean; send: Send; onDone: () => void }) => ReactNode;

type Send = (command: string, payload: Record<string, unknown>) => Promise<RunOutcome>;

const STATE_TONE: Record<BoardCard["state"], StatusPillTone> = { ready: "info", live: "ok", onAir: "live", done: "neutral" };

function storageKey(eventId: string): string { return `eventouch:liveBoard:target:${eventId}`; }
export function rememberedTarget(eventId: string): Target | null {
  try { return parseTargetKey(window.localStorage.getItem(storageKey(eventId))); } catch { return null; }
}
function remember(eventId: string, target: Target) {
  try { window.localStorage.setItem(storageKey(eventId), targetKey(target)); } catch { /* 저장이 막혀도 이번 실행에는 쓴다 */ }
}

export function targetName(target: Target, screens: ScreenChoice[]): string {
  if (target.kind === "hdmi") return "발표 화면";
  if (target.kind === "main") return "행사 대형 화면";
  if (target.kind === "phones") return "참가자 휴대폰";
  return screens.find((screen) => screen.id === target.id)?.name || "독립 스크린";
}

export default function LaunchDialog({ eventId, eventSlug, card, source, screens, screenOn, canRun, send, onChanged, onFollow, onClose, drawRunSlot }: {
  eventId: string;
  eventSlug: string;
  card: BoardCard;
  source: BoardSource;
  screens: ScreenChoice[];
  screenOn: boolean;
  /** 이 계정이 진행 명령을 보낼 수 있는지. */
  canRun: boolean;
  send: Send;
  /** 명령이 끝나면 현황을 다시 읽는다. */
  onChanged: () => void;
  /** 장면 ←/→처럼 조작이 다른 카드로 옮겨 갈 때. */
  onFollow: (key: string) => void;
  onClose: () => void;
  drawRunSlot?: DrawRunSlot;
}) {
  const allowed = useMemo(() => allowedTargets(card, screenOn, screens), [card, screenOn, screens]);
  const [target, setTarget] = useState<Target | null>(() => defaultTarget(rememberedTarget(eventId), allowed));
  // 준비된 카드는 화면 고르기부터, 이미 진행 중·화면에 띄운·끝난 카드는 조작 패널부터 연다.
  const [mode, setMode] = useState<"pick" | "control">(card.state === "ready" ? "pick" : "control");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const pressing = useRef(false);
  const base = `/console/events/${encodeURIComponent(eventId)}`;

  // 고른 화면이 사라지면(스크린 회수 등) 첫 선택지로.
  useEffect(() => {
    if (target && allowed.some((item) => targetKey(item) === targetKey(target))) return;
    setTarget(defaultTarget(rememberedTarget(eventId), allowed));
  }, [allowed, target, eventId]);

  async function runSteps(steps: Step[], where: Target): Promise<boolean> {
    let revision: number | null = null;
    for (const step of steps) {
      let outcome: RunOutcome;
      if ("show" in step) {
        if (where.kind === "screen") {
          const screen = screens.find((item) => item.id === where.id);
          if (!screen) { setFailure("고른 스크린을 찾을 수 없습니다. 화면 목록을 다시 확인하세요."); return false; }
          outcome = await send("screen.content.set", { targets: [screen.id], expected: { [screen.id]: screen.revision }, content: { kind: "program", display: step.show } });
          const results = outcome.ok && Array.isArray(outcome.data.results) ? outcome.data.results as Array<{ applied?: unknown }> : [];
          if (outcome.ok && results.some((row) => row.applied !== true)) { setFailure("스크린이 그사이 바뀌었습니다. 다시 실행해 주세요."); onChanged(); return false; }
        } else {
          outcome = await send("display.set", step.show);
        }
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
    if (!target) return;
    const chosen = target;
    void guarded(async () => {
      // 발표 화면 창은 누른 직후에 연다(브라우저가 나중에 여는 창은 막는다).
      if (chosen.kind === "hdmi" && eventSlug) {
        const opened = await openPresentation(eventSlug);
        if (opened.blocked) setNotice("브라우저가 발표 화면 창을 막았습니다. 주소창 오른쪽의 팝업 허용을 누른 뒤 「화면 연결」에서 발표 화면을 여세요.");
        else if (!opened.already) setNotice(opened.placed ? "발표 화면을 다른 모니터에 열었습니다. 그 창에서 「전체화면」을 눌러 주세요." : "발표 화면 창을 열었습니다. 창을 HDMI 화면으로 옮기고 「전체화면」을 눌러 주세요.");
      }
      remember(eventId, chosen);
      const ok = await runSteps(launchSteps(card, source, chosen), chosen);
      onChanged();
      if (ok) setMode("control");
    });
  }

  function press(control: Control) {
    if (!target || control.disabled || !control.steps.length) return;
    const chosen = target;
    void guarded(async () => {
      const ok = await runSteps(control.steps, chosen.kind === "phones" ? { kind: "main" } : chosen);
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
      const ok = await runSteps(steps, { kind: "main" });
      onChanged();
      if (ok) setNotice(card.kind === "quiz" ? "퀴즈를 끝내고 화면에서 내렸습니다." : "화면에서 내렸습니다. 대형 화면은 대기 화면으로 돌아갑니다.");
    });
  }

  const kindLabel = CARD_KIND_LABEL[card.kind];
  const title = mode === "pick" && card.reach !== "stage" ? "어느 화면에 띄울까요?" : card.title;
  const where = [mainShows(card, source) ? "행사 대형 화면" : "", ...screensShowing(card, screens, source).map((id) => screens.find((screen) => screen.id === id)?.name || "독립 스크린")].filter(Boolean);
  const shownSomewhere = where.length > 0;
  const quizRunning = card.kind === "quiz" && card.state === "live";

  let body: ReactNode;
  if (card.reach === "stage") {
    const href = card.kind === "teamVote" ? `${base}/draws/vote` : `${base}/draws#draws-${card.kind}`;
    body = (
      <div className={styles.controls}>
        <p className={styles.panelLead}><StatusPill tone={STATE_TONE[card.state]} size="sm">{CARD_STATE_LABEL[card.state]}</StatusPill><span>{card.detail}</span></p>
        <p className={styles.controlHint}>{kindLabel}은(는) 럭키드로우 화면에서 열고 진행합니다.</p>
        <ProductLink variant="primary" className={styles.bigButton} href={href}>럭키드로우 화면에서 진행</ProductLink>
      </div>
    );
  } else if (mode === "pick") {
    const groups: Array<{ label: string; items: Target[] }> = [
      { label: "이 기기", items: allowed.filter((item) => item.kind === "hdmi") },
      { label: "연결된 대형 화면", items: allowed.filter((item) => item.kind === "main" || item.kind === "screen") },
      { label: "대형 화면 없이", items: allowed.filter((item) => item.kind === "phones") },
    ].filter((group) => group.items.length > 0);
    body = (
      <div className={styles.controls}>
        <p className={styles.panelLead}><strong>{kindLabel} · {card.title}</strong></p>
        {allowed.length === 0 ? <ConsoleNotice tone="warning" role="status">대형 화면 기능이 꺼져 있어 띄울 화면이 없습니다. 기본 설정에서 대형 화면 기능을 켜세요.</ConsoleNotice> : (
          <fieldset className={styles.pickList} data-launch-targets="">
            <legend className="sr-only">띄울 화면</legend>
            {groups.map((group) => (
              <div key={group.label} className={styles.pickList}>
                <p className={styles.pickGroup} aria-hidden="true">{group.label}</p>
                {group.items.map((item) => {
                  const screen = item.kind === "screen" ? screens.find((entry) => entry.id === item.id) : undefined;
                  const hint = item.kind === "hdmi" ? "HDMI로 연결한 프로젝터·TV. 이 기기에서 새 창으로 엽니다"
                    : item.kind === "main" ? "다른 기기에서 행사 대형 화면 주소로 연 화면"
                    : item.kind === "phones" ? "대형 화면은 그대로 두고 참가자 휴대폰에서만 진행합니다"
                    : "이 스크린에만 띄웁니다";
                  return (
                    <label key={targetKey(item)} className={styles.pick} data-launch-target={targetKey(item)}>
                      <input type="radio" name="launch-target" checked={target !== null && targetKey(target) === targetKey(item)} onChange={() => setTarget(item)} />
                      <span className={styles.pickText}>
                        <span className={styles.pickTitle}>{item.kind === "hdmi" ? "발표 화면 (HDMI)" : targetName(item, screens)}</span>
                        <span className={styles.pickHint}>{hint}</span>
                      </span>
                      {screen ? <StatusPill tone={screen.connection.tone} dot size="sm">{screen.connection.label}</StatusPill> : null}
                    </label>
                  );
                })}
              </div>
            ))}
          </fieldset>
        )}
        {card.kind === "survey" ? <p className={styles.controlHint}>만족도는 참가자 휴대폰에 띄웁니다. 결과는 만족도 평가 화면에 모입니다.</p> : null}
        <ProductButton type="button" variant="primary" size="lg" className={styles.bigButton} busy={busy} disabled={!canRun || !target} onClick={launch} data-launch-run="">실행</ProductButton>
        {!canRun ? <p className={styles.controlHint}>이 계정에는 진행 권한이 없어 실행할 수 없습니다.</p> : null}
      </div>
    );
  } else {
    const list = target ? controls(card, source, target) : [];
    const program = card.kind === "draw" ? source.drawPrograms.find((item) => `draw:${item.id}` === card.key) : undefined;
    const slot = card.kind === "draw" && drawRunSlot && program && !program.reveal
      ? drawRunSlot({ programId: program.id, moduleId: source.drawModuleOf[program.id] ?? "", showOnScreen: target?.kind !== "phones", send, onDone: onChanged })
      : null;
    body = (
      <div className={styles.controls}>
        <p className={styles.panelLead} data-launch-status="">
          <StatusPill tone={STATE_TONE[card.state]} dot={card.state === "onAir"} size="sm">{CARD_STATE_LABEL[card.state]}</StatusPill>
          <span>{shownSomewhere ? `${where.join(" · ")}에 띄움` : quizRunning ? "참가자 휴대폰에서 진행 중" : card.detail}</span>
        </p>
        {slot ? <div className={styles.slot} data-draw-run-slot="">{slot}</div> : null}
        {!slot ? list.map((control) => (
          <div key={control.id} className={styles.controls}>
            <ProductButton type="button" variant={control.primary ? "primary" : "secondary"} size="lg" className={styles.bigButton} busy={busy && control.primary}
              disabled={!canRun || busy || Boolean(control.disabled) || !control.steps.length} onClick={() => press(control)} data-launch-control={control.id}>
              {control.label}
            </ProductButton>
            {control.hint ? <p className={styles.controlHint}>{control.hint}</p> : null}
          </div>
        )) : null}
      </div>
    );
  }

  const footer = card.reach === "stage" ? undefined : (
    <div className={styles.footer}>
      <span className={styles.footerStart}>
        {mode === "control" && card.reach === "screen" ? (
          <ProductButton type="button" variant="secondary" disabled={!canRun || busy || !(shownSomewhere || quizRunning)} onClick={lower} data-launch-lower="">
            {quizRunning ? "퀴즈 끝내고 내리기" : "화면에서 내리기"}
          </ProductButton>
        ) : null}
        {mode === "control" && allowed.length > 1 ? <ProductButton type="button" variant="ghost" disabled={busy} onClick={() => setMode("pick")}>다른 화면 고르기</ProductButton> : null}
      </span>
      <ProductButton type="button" variant="ghost" disabled={busy} onClick={onClose}>닫기</ProductButton>
    </div>
  );

  return (
    <ConsoleDialog title={title} onClose={onClose} busy={busy} footer={footer} description={mode === "control" && target && card.reach === "screen" ? `${kindLabel} · 조작은 ${targetName(target, screens)} 기준입니다.` : undefined}>
      <div aria-live="polite" aria-atomic="true">
        {notice ? <p className={styles.muted} role="status">{notice}</p> : null}
        {failure ? <p className={styles.fail} role="alert">{failure}</p> : null}
      </div>
      {body}
    </ConsoleDialog>
  );
}

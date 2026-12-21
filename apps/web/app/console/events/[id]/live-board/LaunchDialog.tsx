"use client";

// 라이브 이벤트 현황의 실행 팝업 (owner 2026-12-22): 카드를 누르면 「어느 화면에 띄울까요?」 → 「실행」 한 번에 필요한 열기·시작·띄우기를
// 기존 명령으로 차례대로 보내고, 같은 팝업이 조작 패널(종류별 큰 버튼 1~2개 + 화면에서 내리기)로 바뀐다.
// 화면은 여러 개를 함께 고른다(체크): 발표 화면(HDMI, 이 기기에서 새 창) · 행사 대형 화면 · 연결한 독립 스크린들 · 참가자 휴대폰.
// 고른 대형 화면 모두에 띄우고(행사 대형 화면은 display.set, 독립 스크린들은 screen.content.set 한 번), 참가자 휴대폰을 고르면
// 참가자 화면이 그 이벤트를 바로 띄운다(attendee.spotlight.set). 마지막 선택은 이 브라우저에 기억한다(localStorage, 서버 값 아님).
// 권한·개정 검사·영수증은 서버 명령이 그대로 맡는다.

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import ProductButton from "../../../../ui/ProductButton";
import ConsoleDialog from "../../../console-ui/ConsoleDialog";
import ConsoleNotice from "../../../console-ui/ConsoleNotice";
import StatusPill, { type StatusPillTone } from "../../../console-ui/StatusPill";
import {
  CARD_KIND_LABEL, CARD_STATE_LABEL, allowedTargets, controls, defaultTargets, friendlyError, isProgramCard, launchSteps, lowerSteps, mainShows,
  parseTargetKeys, phonesShow, screensShowing, showWhere, spread, targetKey, targetKeys,
  type BoardCard, type BoardScreen, type BoardSource, type Control, type Step, type Target,
} from "./live-board-model";
import { openPresentation } from "./ScreenConnection";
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
  const [targets, setTargets] = useState<Target[]>(() => defaultTargets(rememberedTargets(eventId), allowed));
  // 준비된 카드는 화면 고르기부터, 이미 진행 중·화면에 띄운·끝난 카드는 조작 패널부터 연다.
  const [mode, setMode] = useState<"pick" | "control">(card.state === "ready" ? "pick" : "control");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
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

  function press(control: Control) {
    if (control.disabled || !control.steps.length) return;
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

  const kindLabel = CARD_KIND_LABEL[card.kind];
  const title = mode === "pick" ? "어느 화면에 띄울까요?" : card.title;
  const onPhones = phonesShow(card, source);
  const where = [
    mainShows(card, source) ? "행사 대형 화면" : "",
    ...screensShowing(card, screens, source).map((id) => screens.find((screen) => screen.id === id)?.name || "독립 스크린"),
    onPhones ? "참가자 휴대폰" : "",
  ].filter(Boolean);
  const shownSomewhere = where.length > 0;
  const quizRunning = card.kind === "quiz" && card.state === "live";
  const chosenNames = targets.map((item) => targetName(item, screens));

  let body: ReactNode;
  if (mode === "pick") {
    const groups: Array<{ label: string; items: Target[] }> = [
      { label: "이 기기", items: allowed.filter((item) => item.kind === "hdmi") },
      { label: "연결된 대형 화면", items: allowed.filter((item) => item.kind === "main" || item.kind === "screen") },
      { label: "참가자", items: allowed.filter((item) => item.kind === "phones") },
    ].filter((group) => group.items.length > 0);
    body = (
      <div className={styles.controls}>
        <p className={styles.panelLead}><strong>{kindLabel} · {card.title}</strong></p>
        {allowed.length === 0 ? <ConsoleNotice tone="warning" role="status">대형 화면 기능이 꺼져 있어 띄울 화면이 없습니다. 기본 설정에서 대형 화면 기능을 켜세요.</ConsoleNotice> : (
          <fieldset className={styles.pickList} data-launch-targets="">
            <legend className={styles.pickLegend}>띄울 화면 · 여러 개를 함께 고를 수 있습니다</legend>
            {groups.map((group) => (
              <div key={group.label} className={styles.pickList}>
                <p className={styles.pickGroup} aria-hidden="true">{group.label}</p>
                {group.items.map((item) => {
                  const screen = item.kind === "screen" ? screens.find((entry) => entry.id === item.id) : undefined;
                  return (
                    <label key={targetKey(item)} className={styles.pick} data-launch-target={targetKey(item)}>
                      <input type="checkbox" name="launch-target" checked={chosen(item)} onChange={() => toggle(item)} />
                      <span className={styles.pickText}>
                        <span className={styles.pickTitle}>{item.kind === "hdmi" ? "발표 화면 (HDMI)" : targetName(item, screens)}</span>
                        <span className={styles.pickHint}>{TARGET_HINT[item.kind]}</span>
                      </span>
                      {screen ? <StatusPill tone={screen.connection.tone} dot size="sm">{screen.connection.label}</StatusPill> : null}
                    </label>
                  );
                })}
              </div>
            ))}
          </fieldset>
        )}
        {card.reach === "phones" ? <p className={styles.controlHint}>{kindLabel}은(는) 참가자 휴대폰에서 진행합니다. 대형 화면에는 띄우지 않습니다.</p> : null}
        <ProductButton type="button" variant="primary" size="lg" className={styles.bigButton} busy={busy} disabled={!canRun || targets.length === 0} onClick={launch} data-launch-run="">
          {targets.length > 1 ? `${targets.length}곳에 실행` : "실행"}
        </ProductButton>
        {!canRun ? <p className={styles.controlHint}>이 계정에는 진행 권한이 없어 실행할 수 없습니다.</p>
          : targets.length === 0 && allowed.length > 0 ? <p className={styles.controlHint} data-launch-none="">띄울 화면을 하나 이상 고르세요.</p>
          : <p className={styles.controlHint}>{chosenNames.join(" · ")}에 띄웁니다.</p>}
      </div>
    );
  } else {
    const list = controls(card, source, targets);
    const program = isProgramCard(card) ? source.drawPrograms.find((item) => `draw:${item.id}` === card.key) : undefined;
    const slot = program && drawRunSlot && !program.reveal
      ? drawRunSlot({ programId: program.id, moduleId: source.drawModuleOf[program.id] ?? "", showOnScreen: spread(targets).main, send, onDone: onChanged })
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

  const footer = (
    <div className={styles.footer}>
      <span className={styles.footerStart}>
        {mode === "control" ? (
          <ProductButton type="button" variant="secondary" disabled={!canRun || busy || !(shownSomewhere || quizRunning)} onClick={lower} data-launch-lower="">
            {quizRunning ? "퀴즈 끝내고 내리기" : "화면에서 내리기"}
          </ProductButton>
        ) : null}
        {mode === "control" && allowed.length > 0 ? <ProductButton type="button" variant="ghost" disabled={busy} onClick={() => setMode("pick")}>화면 다시 고르기</ProductButton> : null}
      </span>
      <ProductButton type="button" variant="ghost" disabled={busy} onClick={onClose}>닫기</ProductButton>
    </div>
  );

  return (
    <ConsoleDialog title={title} onClose={onClose} busy={busy} footer={footer} description={mode === "control" && targets.length ? `${kindLabel} · 고른 화면: ${chosenNames.join(" · ")}` : undefined}>
      <div aria-live="polite" aria-atomic="true">
        {notice ? <p className={styles.muted} role="status">{notice}</p> : null}
        {failure ? <p className={styles.fail} role="alert">{failure}</p> : null}
      </div>
      {body}
    </ConsoleDialog>
  );
}

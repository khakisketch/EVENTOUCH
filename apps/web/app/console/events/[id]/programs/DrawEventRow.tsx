// A stage draw, rank vote, roulette or lucky-number item as a row of the
// 참여 프로그램 list. It reads the same operator bootstrap as every other row;
// running it (draw run, 무대 터치, 결과 공개, settings) stays on the draws
// stage, reachable from the opened row with its existing #hash selection.
// A stage draw with a published result also carries 대형 화면에 띄우기 / 내리기
// (the display.set 현장 모드 sends), decided by the parent.

import type { ReactNode } from "react";
import ProductButton from "../../../../ui/ProductButton";
import ProductLink from "../../../../ui/ProductLink";
import { eventPill, lifecycleSegments, lifecycleSteps, type DrawEvent, type EventFacts } from "../../../../../lib/participation-events";
import ProgramTypeIcon from "./ProgramIcons";
import StatusPill from "../../../console-ui/StatusPill";
import { EventStepper, LifecycleMeter, eventPillTone } from "./EventLifecycle";
import { ScreenAction, type ScreenActionProps } from "./ScreenControls";
import styles from "./programs.module.css";

const STATE_LABEL: Record<string, string> = { DRAFT: "준비 중", OPEN: "진행 중", CLOSED: "종료" };
// The link goes to the draws screen, where the item is run: name the job, not the room.
const RUN_LABEL: Record<DrawEvent["kind"], string> = { stage: "추첨 실행", lucky: "추첨 실행", vote: "투표 진행", roulette: "룰렛 진행" };

// The one button at the top of an opened row. It is the orange primary only while the stage has something to run and this account can run it
// (draw.run, event not archived, type switched on); otherwise it is a plain secondary way in, never a promise the stage cannot keep.
function stageButton(event: DrawEvent, runnable: boolean): { label: string; primary: boolean } {
  if (event.status === "CLOSED") return { label: "무대에서 결과 보기", primary: false };
  if (!runnable) return { label: "무대에서 보기", primary: false };
  // Lucky numbers have no run of their own (the draw is a stage program): the stage's one job here is assigning numbers.
  if (event.kind === "lucky") return event.configured ? { label: "무대에서 번호 확인", primary: false } : { label: "무대에서 번호 배정", primary: true };
  if (event.status === "DRAFT") return { label: "무대에서 준비·시작", primary: true };
  return { label: `무대에서 ${RUN_LABEL[event.kind]}`, primary: true };
}

export default function DrawEventRow({ event, eventId, featureOn, canRun, screenAction, closeHref, selected = true, previewSlot = null, screenControls = null, onRemove, removeDisabled = false }: {
  /** 무대 럭키드로우 삭제(owner 2026-12-22). */
  onRemove?: () => void;
  removeDisabled?: boolean;
  selected?: boolean;
  /** 통합 작업판: the selected row's large-screen preview (under the name line) and the screen utility group (under the action line). */
  previewSlot?: ReactNode;
  screenControls?: ReactNode;
  event: DrawEvent;
  eventId: string;
  featureOn: boolean;
  canRun: boolean;
  /** 대형 화면에 띄우기 / 내리기; null when this item or account cannot. */
  screenAction: ScreenActionProps | null;
  closeHref: (target: string) => string;
}) {
  const facts: EventFacts = { status: event.status, configured: event.configured, hasResult: event.hasResult, rewardCount: event.rewardCount };
  let pill = eventPill(facts);
  // Lucky numbers have no open/close of their own: say what is true.
  if (event.kind === "lucky" && event.status === "DRAFT") pill = event.configured ? { tone: "ready", label: "번호 배정됨" } : { tone: "prep", label: "번호 미배정" };
  const state = event.status === "OPEN" ? "live" : event.status === "CLOSED" ? "done" : "prep";
  const base = `/console/events/${encodeURIComponent(eventId)}`;
  // The ranked vote has its own address (순위 투표, v1.2); the other stage items stay on 무대 진행.
  const stageHref = closeHref(event.kind === "vote" ? `${base}/draws/vote` : `${base}/draws${event.hash}`);
  // 경품 지급 is not an event-close destination, so the link is plain (closeHref would throw while a close handoff is active).
  const rewardsHref = `${base}/rewards`;
  const button = stageButton(event, canRun && featureOn);
  // One orange per row: the stage link owns it while it has something to run; otherwise the named screen button does, and comes first.
  const screenButton = screenAction && !screenAction.onAir ? <ScreenAction action={screenAction} primary={!button.primary} /> : null;
  const id = `event-row-${event.key.replace(/[^A-Za-z0-9_-]/gu, "-")}`;
  return (
    <li hidden={!selected} className={styles.moduleCard} data-status={event.status} data-kind={event.kind} data-feature-off={featureOn ? undefined : "true"} data-stage-link="true" data-screen-action={screenAction ? "true" : undefined}>
      <details open={selected} className={styles.moduleDetails}>
        <summary className={styles.moduleSummary}>
          <ProgramTypeIcon type={event.icon} state={state} />
          <span className={styles.moduleName}>
            <h3 className={styles.moduleTitle} id={id} tabIndex={-1}>{event.title}</h3>
            <span className={styles.moduleLine}>
              <span>{event.line}</span>
              {event.schedule ? <span>{event.schedule}</span> : null}
              {event.rewardCount !== null && event.rewardCount > 0 ? <span>경품 {event.rewardCount}</span> : null}
              {!featureOn ? <b className={styles.moduleWarn}>이 유형이 꺼져 있습니다</b> : null}
              <span className="sr-only"> · {STATE_LABEL[event.status] ?? "상태 확인 필요"}</span>
            </span>
          </span>
          <LifecycleMeter segments={lifecycleSegments(facts)} />
          <span className={styles.moduleCount}>{event.status !== "DRAFT" || event.count > 0 ? <><b>{event.count}</b>{event.unit}</> : null}</span>
          <StatusPill tone={eventPillTone(pill.tone)} dot={pill.tone === "live"} align="end">{pill.label}</StatusPill>
        </summary>
        {previewSlot}
        <div className={styles.rowActions}>
          {screenButton && !button.primary ? screenButton : null}
          <ProductLink variant={button.primary ? "primary" : "secondary"} href={stageHref} aria-describedby={id}>{button.label}</ProductLink>
          {screenButton && button.primary ? screenButton : null}
          {event.key.startsWith("stage:") ? <ProductLink variant="ghost" href={`${base}/live#style=${encodeURIComponent(event.key.slice(6))}`}>화면 꾸미기</ProductLink> : null}
          {onRemove ? <ProductButton type="button" variant="ghost" data-program-remove="" disabled={removeDisabled} onClick={onRemove}>삭제</ProductButton> : null}
        </div>
        {screenControls}
        <div className={styles.moduleBody}>
          <EventStepper steps={lifecycleSteps(facts)} rewardsHref={rewardsHref} rewardCount={event.rewardCount} />
          {!featureOn ? (
            <p className={styles.featureOff} role="note">
              이 유형이 꺼져 있습니다.{" "}
              <ProductLink href={closeHref(`${base}/settings#settings-features`)}>행사 설정</ProductLink>에서 기능을 먼저 켜세요.
            </p>
          ) : null}
          <ul className={styles.factList} aria-label={`${event.title} 현황`}>
            {event.facts.map((fact) => <li key={fact}>{fact}</li>)}
          </ul>
        </div>
      </details>
    </li>
  );
}

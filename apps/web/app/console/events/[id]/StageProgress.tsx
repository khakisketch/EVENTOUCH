"use client";

// 개요의 「진행 단계」 (owner 2026-12-14): 기획 → 운영 준비 → 진행 중 → 종료 → 보관 막대는 고정이고, 단계를 누르면
// 그 단계에서 한 것·빠진 것이 열린다. 빠진 게 있는 단계는 막대에 「빠진 것 N」이 붙고, 항목마다 이어서 하러 가는
// 링크가 있다. 단계 전환 자체(2단계 확인·영수증)는 행사 설정의 한 곳에서만 실행하고, 여기서는 그리로 안내한다.
import { useEffect, useRef, useState } from "react";
import Link from "../../../ui/ProductLink";
import { roParticle } from "../../../../lib/korean-particle.cjs";
import { CheckIcon } from "../../console-ui/ConsoleIcons";
import StageTransition from "./StageTransition";
import styles from "./stage-progress.module.css";

export type StageItem = {
  key: string;
  /** done 했음 · warn 빠뜨림/주의(넘어갈 수는 있음) · block 이것 때문에 못 넘어감 · info 알림. */
  state: "done" | "warn" | "block" | "info";
  label: string;
  text: string;
  action?: string;
  href?: string;
};
export type StageEntry = { id: string; label: string; items: StageItem[] };

const MARK = { done: "✓", warn: "!", block: "✗", info: "i" } as const;
const MARK_LABEL = { done: "했음", warn: "빠짐", block: "막힘", info: "참고" } as const;

export default function StageProgress({ stages, currentId, nextBlocked, eventId, canChangeStage, onStageChanged, openRequest = 0 }: {
  stages: StageEntry[];
  currentId: string;
  /** Why the move to the next stage cannot happen yet (a server rule), or null. */
  nextBlocked: { text: string; action: string; href: string } | null;
  eventId: string;
  /** 이 계정이 단계를 바꿀 수 있는가(event.stage 쓰기 권한). 아직 모르면 null — 버튼을 눌러 볼 수 없게 둔다. */
  canChangeStage: boolean | null;
  /** The stage changed: the overview reloads. */
  onStageChanged: (message: string) => void;
  /** Counts presses of a link to this card on the same page: the address may already say #event-stage. */
  openRequest?: number;
}) {
  const currentIndex = stages.findIndex((stage) => stage.id === currentId);
  const next = stages[currentIndex + 1] ?? null;
  // Closed by default (owner 2026-12-14: 누르기 전에는 진행 단계만 보여 달라); a tap opens that stage's items.
  const [openId, setOpenId] = useState<string | null>(null);
  const cardRef = useRef<HTMLElement>(null);
  // A link to #event-stage (the 마감 흐름, 현장 모드, 준비 카드) opens the stage you are about to enter and brings the card into view:
  // the home is drawn after its data arrives, so the browser's own jump finds nothing to land on.
  const [arrival, setArrival] = useState(0);
  useEffect(() => {
    if (!openRequest && window.location.hash !== "#event-stage") return;
    if (next) setOpenId(next.id);
    setArrival((count) => count + 1);
  }, [next?.id, openRequest]);
  // One render later, with the opened panel drawn: before that the page can be too short to bring the card up.
  useEffect(() => {
    if (arrival) cardRef.current?.scrollIntoView({ block: "start" });
  }, [arrival]);
  const open = stages.find((stage) => stage.id === openId) ?? null;
  const openIndex = open ? stages.indexOf(open) : -1;
  const missing = (stage: StageEntry, index: number) => index <= currentIndex
    ? stage.items.filter((item) => item.state === "warn" || item.state === "block").length : 0;

  return (
    <section id="event-stage" ref={cardRef} className={styles.card} aria-labelledby="stage-progress-heading">
      <div className={styles.head}>
        <h2 id="stage-progress-heading">진행 단계</h2>
        <span>지금 · {stages[currentIndex]?.label ?? "단계 미정"}</span>
      </div>
      <ol className={styles.steps}>
        {stages.map((stage, index) => {
          const state = index < currentIndex ? "done" : index === currentIndex ? "current" : "next";
          const count = missing(stage, index);
          return (
            <li key={stage.id} data-state={state}>
              <button type="button" aria-expanded={openId === stage.id} aria-controls={`stage-panel-${stage.id}`}
                aria-current={index === currentIndex ? "step" : undefined}
                onClick={() => setOpenId(openId === stage.id ? null : stage.id)}>
                <span className={styles.bar} aria-hidden="true" />
                <span className={styles.name}>{stage.label}</span>
                {count ? <span className={styles.missing}>빠진 것 {count}</span> : null}
              </button>
            </li>
          );
        })}
      </ol>
      {open ? (
        <div id={`stage-panel-${open.id}`} className={styles.panel} role="region" aria-label={`${open.label} 단계`}>
          <p className={styles.panelTitle}>
            {openIndex < currentIndex ? `「${open.label}」에서 한 것` : openIndex === currentIndex ? `「${open.label}」 지금 할 것` : `「${open.label}」${roParticle(open.label)} 가려면`}
          </p>
          {open.items.length ? (
            <ul className={styles.items}>
              {open.items.map((item) => (
                <li key={item.key} data-state={item.state}>
                  <span className={styles.mark} role="img" aria-label={MARK_LABEL[item.state]}>{item.state === "done" ? <CheckIcon /> : MARK[item.state]}</span>
                  <span className={styles.copy}><strong>{item.label}</strong><small>{item.text}</small></span>
                  {item.href && item.action ? <Link className={styles.go} href={item.href}>{item.action}<span aria-hidden="true"> ›</span></Link> : null}
                </li>
              ))}
            </ul>
          ) : <p className={styles.none}>이 단계에서 따로 확인할 것은 없습니다.</p>}
          {next && open.id === next.id ? (
            <div className={styles.foot}>
              {nextBlocked ? (
                <>
                  <p role="note"><strong>아직 못 바꿔요.</strong> {nextBlocked.text}</p>
                  <Link className={styles.action} variant="secondary" href={nextBlocked.href}>{nextBlocked.action}</Link>
                </>
              ) : canChangeStage === false ? (
                <p role="note"><strong>단계를 바꿀 권한이 없어요.</strong> 행사 설정 권한이 있는 운영자에게 요청하세요.</p>
              ) : (
                <>
                  <p>{next.id === "ENDED" || next.id === "ARCHIVED" ? "되돌릴 수 없어요. 바꾸기 전에 한 번 더 확인해요." : "바꾸기 전에 한 번 더 확인해요."}</p>
                  <StageTransition eventId={eventId} nextStage={next.id} disabled={canChangeStage !== true} onDone={onStageChanged} />
                </>
              )}
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

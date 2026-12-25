"use client";

// 대형 화면 window (W26, list form since W58): the live preview, then everything that can be
// shown, one row each. 보여주기 only asks; the confirmation under that row is the one send,
// through the parent's changeScreen (the same display.set body the 현장 모드 picker and the
// row buttons send, same receipt path). Opening or choosing never sends. No new command:
// the preview is the real /screen/{slug} iframe (existing public projection), and the viewer
// window uses an event-specific name.

import { roParticle } from "../../../../../lib/korean-particle.cjs";
import { useEffect, useRef, useState } from "react";
import ProductButton from "../../../../ui/ProductButton";
import ProductLink from "../../../../ui/ProductLink";
import ConsoleConfirm from "../../../console-ui/ConsoleConfirm";
import DeviceFrame from "../../../console-ui/DeviceFrame";
import { ExternalLinkIcon } from "../../../console-ui/ConsoleIcons";
import { displayChoices, displayPayload, currentDisplayLabel, quizRotates, type LiveDisplay, type LiveDisplayOptions } from "../live/live-schedule";
import { reviewedDisplaySnapshot, targetOnAir, type ProgramScreen, type ScreenTarget } from "./program-display";
import styles from "./programs.module.css";

export type ScreenPanelProps = {
  screen: ProgramScreen;
  canDisplay: boolean;
  /** Same lock as every other write on this screen (archived, scope, unfinished earlier write). */
  locked: boolean;
  busyKey: string | null;
  settingsHref: string;
  /** Server-known display read of the newest load (stale while a send runs). */
  display: LiveDisplay;
  options: LiveDisplayOptions;
  /** Names the stored output's key ("idle|" when the rotation runs). */
  currentKey: string;
  /** null = 자동 순환. `expected` is the screen the operator saw when asking; the server refuses if it moved on. */
  onSend: (target: ScreenTarget | null, expected: ReturnType<typeof reviewedDisplaySnapshot>) => void;
};

/** The picker's own body for one value: the same display.set body the rows send. Idle is the parent's null (its own idle output). */
function targetOf(screen: ProgramScreen, value: string, label: string): ScreenTarget | null {
  if (!screen.screenOn || value === "idle|") return null;
  const payload = displayPayload(value);
  return payload ? { key: value, payload, title: label } : null;
}

export default function ScreenManagementPanel(props: ScreenPanelProps) {
  const { screen, canDisplay, locked, busyKey, settingsHref, display, options, currentKey, onSend } = props;
  const choices = screen.screenOn ? displayChoices(options) : [];
  // Asking only: a row's 보여주기 opens its confirmation, and only that confirmation sends. The
  // question keeps the screen it was asked about, and is dropped for good once anything under it moves.
  const [asked, setAsked] = useState<{ value: string; label: string; slug: string; expected: ReturnType<typeof reviewedDisplaySnapshot> } | null>(null);
  const [withdrawn, setWithdrawn] = useState(false);
  const askable = asked !== null && !locked && canDisplay && asked.slug === screen.slug
    // The photo row's label carries a live count, so only its value has to hold.
    && choices.some((choice) => choice.value === asked.value && (choice.value === "photo|" || choice.label === asked.label))
    && JSON.stringify(asked.expected) === JSON.stringify(reviewedDisplaySnapshot(screen));
  const askedValue = askable ? asked.value : null;
  const nowHeadingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (asked === null || askable) return;
    setAsked(null);
    setWithdrawn(true);
    if (document.activeElement === document.body) nowHeadingRef.current?.focus();
  }, [asked, askable]);
  // The confirmation opens under its row. The drawer's footer lies over the end of the scroll
  // area, so "nearest" would leave the buttons behind it: bring it to the middle.
  const confirmRef = useRef<HTMLDivElement>(null);
  useEffect(() => { confirmRef.current?.scrollIntoView?.({ block: "center" }); }, [askedValue]);
  const idle = display.type === "idle";
  const isCurrent = (choice: { value: string; label: string }) => {
    if (choice.value === "idle|") return idle;
    const target = targetOf(screen, choice.value, choice.label);
    return target !== null && targetOnAir(screen, target);
  };
  const busy = busyKey !== null;

  const viewerHref = `/screen/${encodeURIComponent(screen.slug)}`;
  return (
    <div className={styles.screenManage}>
      <h2 id="screen-manage-title" className="sr-only" tabIndex={-1}>대형 화면 관리</h2>
      {!screen.screenOn ? (
        <p className={styles.screenManageNote} role="note">
          대형 화면 기능이 꺼져 있어 화면을 바꿀 수 없습니다. <ProductLink variant="ghost" href={settingsHref}>행사 설정에서 켜기</ProductLink>
        </p>
      ) : (
        <>
          <div className={styles.screenManageGrid}>
            <section className={styles.screenNow} aria-labelledby="screen-now-heading">
              <h3 id="screen-now-heading" ref={nowHeadingRef} tabIndex={-1} className={styles.screenSectionTitle}>지금 화면</h3>
              {busy ? <p className={styles.screenManageNote} role="status">처리 중…</p> : null}
              <p className={styles.screenManageLead}>
                <strong>{idle ? "자동 순환 (공지 · 프로그램)" : currentDisplayLabel(display, options)}</strong>
                {quizRotates(display, options) ? <span> · 선택한 퀴즈는 마감돼 화면은 자동 순환 중입니다</span> : null}
              </p>
              <DeviceFrame variant="screen" fixed maxDisplayWidth={640} scrollLabel="대형 화면 미리보기">
                {screen.slug ? (
                  <iframe
                    key={currentKey}
                    className={styles.screenPreview}
                    src={viewerHref}
                    title="대형 화면 미리보기"
                    tabIndex={-1}
                    loading="lazy"
                  />
                ) : null}
              </DeviceFrame>
              {screen.slug ? (
                <p className={styles.screenManageNote}>
                  <ProductLink variant="ghost" href={viewerHref} target={`eventouch-screen-${encodeURIComponent(screen.slug)}`}>
                    대형 화면 창 열기·다시 찾기<ExternalLinkIcon /><span className="sr-only"> (같은 행사 관객 창으로 열립니다)</span>
                  </ProductLink>
                </p>
              ) : null}
              <p className={styles.screenManageNote}>위는 미리보기입니다. 연결한 모니터에 실제로 보이는지는 직접 확인해 주세요.</p>
            </section>
            <section className={styles.screenNext} aria-labelledby="screen-next-heading">
              <h3 id="screen-next-heading" className={styles.screenSectionTitle}>다른 화면 보여주기</h3>
              <p className={styles.screenManageNote}>프로그램은 목록의 「시작」으로도 바로 띄울 수 있습니다. 여기서는 지금 화면을 다른 것으로 바꿉니다.</p>
              <ul className={styles.screenList}>
                {choices.map((choice) => (
                  <li key={choice.value}>
                    <div className={styles.screenRow}>
                      <span>{choice.label}</span>
                      {isCurrent(choice) ? (
                        <span className={styles.screenOnAir}><i className={styles.screenDot} data-state="live" aria-hidden="true" />나가는 중</span>
                      ) : (
                        <ProductButton type="button" variant="ghost" aria-label={`보여주기: ${choice.label}`} aria-expanded={askedValue === choice.value}
                          disabled={locked || busy || !canDisplay} onClick={() => { setWithdrawn(false); setAsked({ value: choice.value, label: choice.label, slug: screen.slug, expected: reviewedDisplaySnapshot(screen) }); }}>보여주기</ProductButton>
                      )}
                    </div>
                    {asked && askedValue === choice.value && !isCurrent(choice) ? (
                      <div ref={confirmRef}>
                        <ConsoleConfirm
                          summary={`‘${choice.label}’${roParticle(choice.label)} 대형 화면을 바꿀까요? 진행 중인 프로그램은 종료되지 않습니다.${screen.hidden ? " 화면을 가린 상태라 복원하면 보입니다." : ""}`}
                          confirmLabel="바꾸기"
                          onConfirm={() => {
                            const target = choice.value === "idle|" ? null : targetOf(screen, choice.value, choice.label);
                            // A choice that cannot be built must not fall through to 자동 순환.
                            if (choice.value !== "idle|" && !target) return;
                            setAsked(null);
                            nowHeadingRef.current?.focus();
                            onSend(target, asked.expected);
                          }}
                          onCancel={() => setAsked(null)}
                        />
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
              {withdrawn ? <p className={styles.screenManageNote} role="status">화면 상태가 바뀌어 확인을 닫았습니다. 다시 눌러 주세요.</p> : null}
              {choices.length === 1 && idle ? (
                <p className={styles.screenManageNote} role="note">아직 바꿀 화면이 없습니다. 프로그램을 시작하거나 공지를 게시하면 여기에 나타납니다.</p>
              ) : null}
            </section>
          </div>
        </>
      )}
    </div>
  );
}

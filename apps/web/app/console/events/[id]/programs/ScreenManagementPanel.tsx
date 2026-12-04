"use client";

// 대형 화면 관리 tab (W26, 2026-12-04): the venue screen's own work board inside 참여 프로그램.
// Current output preview, next-output staging, explicit send, idle return, viewer-window reopen.
// It stages a choice locally and only sends on an explicit press through the parent's changeScreen
// (the same display.set body the 현장 모드 picker and the row buttons send, same receipt path).
// No new command: the preview is the real /screen/{slug}
// iframe (existing public projection), the viewer window uses an event-specific name.
// A tab move never sends.

import { useEffect, useState } from "react";
import ProductButton from "../../../../ui/ProductButton";
import ProductLink from "../../../../ui/ProductLink";
import DeviceFrame from "../../../console-ui/DeviceFrame";
import { ExternalLinkIcon } from "../../../console-ui/ConsoleIcons";
import { displayChoices, displayPayload, currentDisplayLabel, quizRotates, type LiveDisplay, type LiveDisplayOptions } from "../live/live-schedule";
import { targetOnAir, type ProgramScreen, type ScreenTarget } from "./program-display";
import styles from "./programs.module.css";

/** The tab strip finds the 대형 화면 관리 panel through this sr-only heading (ProgramsWorkspace registers it). */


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
  /** The same reread-and-compare changeScreen every screen write on this page uses. */
  onSend: (target: ScreenTarget | null, options?: { takeDown?: ScreenTarget }) => void;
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
  // Staging only: the tab, the select and the program links never send. The two buttons below are the only sends.
  const [staged, setStaged] = useState<{ value: string; label: string } | null>(null);
  useEffect(() => setStaged(null), [currentKey, screen.slug]);
  const stagedChoice = choices.find((choice) => choice.value === staged?.value && choice.label === staged.label) ?? null;
  const idle = display.type === "idle";
  const isCurrent = (choice: { value: string; label: string }) => {
    if (choice.value === "idle|") return idle;
    const target = targetOf(screen, choice.value, choice.label);
    return target !== null && targetOnAir(screen, target);
  };
  const changed = stagedChoice !== null && !isCurrent(stagedChoice);
  const busy = busyKey !== null;

  const selectId = "screen-manage-pick";
  const viewerHref = `/screen/${encodeURIComponent(screen.slug)}`;
  return (
    <div className={styles.screenManage}>
      <h2 id="screen-manage-title" className="sr-only" tabIndex={-1}>대형 화면 관리</h2>
      {!screen.screenOn ? (
        <p className={styles.screenManageNote} role="note">
          대형 화면 기능이 꺼져 있어 송출을 준비할 수 없습니다. <ProductLink variant="ghost" href={settingsHref}>행사 설정에서 켜기</ProductLink>
        </p>
      ) : (
        <>
          <div className={styles.screenManageGrid}>
            <section className={styles.screenNow} aria-labelledby="screen-now-heading">
              <h3 id="screen-now-heading" className={styles.screenSectionTitle}>현재 송출</h3>
              <p className={styles.screenManageLead}>
            <strong>{idle ? "자동 순환 (공지 · 프로그램)" : currentDisplayLabel(display, options)}</strong>
            {quizRotates(display, options) ? <span> · 선택한 퀴즈는 마감돼 화면은 자동 순환 중입니다</span> : null}
          </p>
              <DeviceFrame variant="screen" fixed maxDisplayWidth={640} scrollLabel="대형 화면 미리보기">
                {screen.slug ? (
                  <iframe
                    key={currentKey}
                    className={styles.screenPreview}
                    src={`/screen/${encodeURIComponent(screen.slug)}`}
                    title="대형 화면 미리보기"
                    tabIndex={-1}
                    loading="lazy"
                  />
                ) : null}
              </DeviceFrame>
              <p className={styles.screenManageNote}>실제 관객 페이지의 미리보기입니다. 외부 모니터의 연결 상태와 실제 표시 여부는 직접 확인해 주세요.</p>
            </section>
            <section className={styles.screenNext} aria-labelledby="screen-next-heading">
              <h3 id="screen-next-heading" className={styles.screenSectionTitle}>다음에 내보낼 화면</h3>
              <label className={styles.screenPickLabel} htmlFor={selectId}>출력 선택</label>
              <select
                id={selectId}
                className={styles.screenPick}
                value={stagedChoice ? stagedChoice.value : ""}
                disabled={locked || busy || !canDisplay}
                onChange={(event) => setStaged(choices.find((choice) => choice.value === event.target.value) ?? null)}
              >
                <option value="">출력을 고르세요</option>
                {choices.map((choice) => (
                  <option key={choice.value} value={choice.value}>
                    {isCurrent(choice) ? `송출 중 · ${choice.label}` : choice.label}
                  </option>
                ))}
              </select>
              {!stagedChoice ? (
                <p className={styles.screenManageNote} role="note">
                  고르기만 해서는 송출되지 않습니다. 아래 ‘송출하기’를 눌러야 관객 화면에 나갑니다.
                </p>
              ) : (
                <p className={styles.screenManageNote}>
                  준비된 출력: <strong>{stagedChoice.label}</strong>
                  {isCurrent(stagedChoice) ? " · 지금 나가는 화면과 같습니다." : " · 아직 송출되지 않았습니다."}
                </p>
              )}
              <div className={styles.screenActions}>
                <ProductButton
                  type="button"
                  variant="primary"
                  size="lg"
                  disabled={locked || busy || !canDisplay || !changed}
                  title={!stagedChoice ? "출력을 먼저 고르세요" : !changed ? "이미 나가고 있는 화면입니다" : undefined}
                  aria-busy={busy || undefined}
                  onClick={() => {
                    if (!stagedChoice) return;
                    onSend(stagedChoice.value === "idle|" ? null : targetOf(screen, stagedChoice.value, stagedChoice.label));
                  }}
                >
                  {busy ? "처리 중…" : "송출하기"}
                </ProductButton>
                <ProductButton
                  type="button"
                  variant="ghost"
                  disabled={locked || busy || !canDisplay || idle}
                  aria-busy={busy || undefined}
                  onClick={() => onSend(null)}
                >
                  {busy ? "처리 중…" : "기본 안내로 돌리기"}
                </ProductButton>
              </div>
              {screen.slug ? (
                <p className={styles.screenManageNote}>
                  <ProductLink variant="ghost" href={viewerHref} target={`eventouch-screen-${encodeURIComponent(screen.slug)}`}>
                    관객 창 열기·다시 찾기<ExternalLinkIcon /><span className="sr-only"> (같은 행사 관객 창으로 열립니다)</span>
                  </ProductLink>
                </p>
              ) : null}
            </section>
          </div>
        </>
      )}
    </div>
  );
}

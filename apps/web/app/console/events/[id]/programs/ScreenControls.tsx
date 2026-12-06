// 대형 화면 controls of the programs screen: one quiet row button
// (띄우기 / 내리기) and the line that says what the screen shows now. Both only
// render what the parent decides; the command, its receipt and its recovery are
// the parent's postCommand, the same display.set 현장 모드 sends.

import ProductButton from "../../../../ui/ProductButton";
import ProductLink from "../../../../ui/ProductLink";
import { ExternalLinkIcon } from "../../../console-ui/ConsoleIcons";
import { screenNowLabel, type ProgramScreen } from "./program-display";
import styles from "./programs.module.css";

export type ScreenActionProps = {
  /** What the row would put on the screen (names the button for assistive tech). */
  title: string;
  onAir: boolean;
  replacing?: boolean;
  disabled: boolean;
  busy: boolean;
  /** `focusStatus`: the button may vanish with its result, so focus moves to the screen status line. */
  onToggle: (focusStatus?: boolean) => void;
};

export function ScreenAction({ action, primary = false }: { action: ScreenActionProps; primary?: boolean }) {
  const label = action.onAir ? "화면에서 내리기" : action.replacing ? "이 화면으로 교체" : "대형 화면에 띄우기";
  return (
    <ProductButton
      type="button"
      variant={primary ? "primary" : "ghost"}
      className={primary ? undefined : `${styles.rowAction} ${styles.rowActionQuiet}`}
      data-screen-action={action.onAir ? "off" : "on"}
      aria-label={`${action.busy ? "처리 중" : label}: ${action.title}`}
      aria-busy={action.busy || undefined}
      disabled={action.disabled}
      onClick={() => action.onToggle()}
    >
      {action.busy ? "처리 중…" : label}
    </ProductButton>
  );
}

export function ScreenLine({ screen, canDisplay, disabled, busy, settingsHref, onTakeDown, onPickOther }: {
  screen: ProgramScreen;
  canDisplay: boolean;
  disabled: boolean;
  busy: boolean;
  settingsHref: string;
  onTakeDown: () => void;
  /** Opens the event-wide screen control, where something else can be shown. Never sends by itself. */
  onPickOther: () => void;
}) {
  if (!screen.screenOn) {
    return (
      <p className={styles.screenLine} data-screen-line="off" role="note">
        <span>대형 화면 기능이 꺼져 있어 프로그램을 띄울 수 없습니다.</span>
        <ProductLink variant="ghost" href={settingsHref}>행사 설정에서 켜기</ProductLink>
      </p>
    );
  }
  const idle = screen.display.type === "idle";
  return (
    <div className={styles.screenLine} data-screen-line="on">
      <p id="program-screen-status" role="status" tabIndex={-1} aria-busy={busy || undefined}>
        <i className={styles.screenDot} data-state={idle ? "idle" : "live"} aria-hidden="true" />
        대형 화면: <b>{screenNowLabel(screen)}</b>
      </p>
      {!idle && canDisplay ? <ProductButton type="button" variant="ghost" disabled={disabled} aria-busy={busy || undefined} onClick={onTakeDown}>{busy ? "처리 중…" : "화면에서 내리기"}</ProductButton> : null}
      {canDisplay ? <ProductButton type="button" variant="ghost" aria-haspopup="dialog" onClick={onPickOther}>다른 화면 보여주기</ProductButton> : null}
      {screen.slug ? (
        <ProductLink variant="ghost" href={`/screen/${encodeURIComponent(screen.slug)}`} target={`eventouch-screen-${encodeURIComponent(screen.slug)}`}>
          대형 화면 열기<ExternalLinkIcon /><span className="sr-only"> (새 탭)</span>
        </ProductLink>
      ) : null}
    </div>
  );
}

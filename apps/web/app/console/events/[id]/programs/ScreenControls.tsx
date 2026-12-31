// 대형 화면 control of the programs screen: one row button (띄우기 / 내리기).
// It only renders what the parent decides; the command, its receipt and its
// recovery are the parent's postCommand, the same display.set 현장 모드 sends.

import ProductButton from "../../../../ui/ProductButton";
import { screenActionLabel } from "./program-display";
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

export function ScreenAction({ action, primary = false, label: namedLabel }: { action: ScreenActionProps; primary?: boolean; /** 시안의 정해진 문구(예: 「투표 결과 화면에 띄우기」). 없으면 프로그램 이름을 넣은 기본 문구. */ label?: string }) {
  // The button names the program it puts on air, so the target is never confused with what is on air now.
  const label = action.onAir ? "화면에서 내리기" : namedLabel ?? screenActionLabel(action.title, action.replacing === true);
  return (
    <ProductButton
      type="button"
      variant={primary ? "primary" : "ghost"}
      className={primary ? styles.screenNamed : `${styles.rowAction} ${styles.rowActionQuiet} ${styles.screenNamed}`}
      data-screen-action={action.onAir ? "off" : "on"}
      aria-label={action.busy ? `처리 중: ${label}` : namedLabel && !action.onAir ? `${action.title}: ${label}` : undefined}
      aria-busy={action.busy || undefined}
      disabled={action.disabled}
      onClick={() => action.onToggle()}
    >
      {action.busy ? "처리 중…" : label}
    </ProductButton>
  );
}

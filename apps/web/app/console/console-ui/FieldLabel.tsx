import type { ReactNode } from "react";
import styles from "./console-ui.module.css";

/**
 * 칸의 이름. 꼭 채워야 하는지는 이름 옆의 작은 글자가 말한다(owner 2026-12-28, 시안 05).
 * 보조 기술에는 칸의 `required`가 같은 것을 말하므로 작은 글자는 읽지 않는다.
 * 체크 칸은 칸을 이름 앞에 함께 넣는다: <FieldLabel …><input type="checkbox" /> 점심 신청</FieldLabel>
 */
export default function FieldLabel({ htmlFor, required, children }: { htmlFor: string; required: boolean; children: ReactNode }) {
  return <label htmlFor={htmlFor} className={styles.fieldLabel}>{children}<small aria-hidden="true">{required ? "필수" : "선택"}</small></label>;
}

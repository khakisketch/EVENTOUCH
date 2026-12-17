"use client";

// 공지 색 고르기 (owner 2026-12-14: 자유 선택, 그리고 「너무 어렵다」 → 한 칸으로 단순화). 평소에는 접혀 있고
// (「색 바꾸기 · 선택」), 열면 이름 붙은 색 조합을 한 번에 고른다. 두 색을 따로 정하고 싶을 때만 「직접 고르기」.
// 조합을 고르면 배경색과 글자색이 함께 정해져 읽기 어려운 짝이 나오지 않는다. 직접 고른 짝은 noticeColorProblem 이 막는다.
import { useId } from "react";
import { noticeColorProblem, noticeHex, noticeInk } from "../../../../lib/notice-color";
import styles from "./notice-color-picker.module.css";

const COMBOS: ReadonlyArray<{ name: string; color: string; text: string }> = [
  { name: "기본", color: "", text: "" },
  { name: "파랑", color: "#2563eb", text: "#ffffff" },
  { name: "초록", color: "#16a34a", text: "#ffffff" },
  { name: "빨강", color: "#e11d48", text: "#ffffff" },
  { name: "노랑", color: "#f5c518", text: "#111827" },
  { name: "검정", color: "#111827", text: "#ffffff" },
];

export default function NoticeColorPicker({ color, textColor, title, body, disabled = false, onChange }: {
  color: string; textColor: string; title: string; body: string; disabled?: boolean;
  onChange: (next: { color: string; textColor: string }) => void;
}) {
  const bgId = useId();
  const textId = useId();
  const problem = noticeColorProblem(color, textColor);
  const ink = noticeInk(color, textColor);
  const combo = COMBOS.find((entry) => entry.color === color && entry.text === textColor);
  const summary = combo ? combo.name : "직접 고른 색";
  return (
    <details className={styles.picker} data-notice-colors="">
      <summary className={styles.summary}>
        <span className={styles.summaryTitle}>공지 색 바꾸기 <small>(선택)</small></span>
        <span className={styles.summaryNow}>
          <span className={styles.chip} style={{ background: color || "var(--brand)", color: ink || "var(--on-brand)" }} aria-hidden="true">가</span>
          {summary}
        </span>
      </summary>
      <div className={styles.body}>
        <p className={styles.lead}>마음에 드는 색을 누르세요. 안 고르면 행사 색으로 나가요.</p>
        <div className={styles.combos} role="group" aria-label="색 조합">
          {COMBOS.map((entry) => {
            const on = entry.color === color && entry.text === textColor;
            return (
              <button key={entry.name} type="button" className={styles.combo} aria-pressed={on} disabled={disabled}
                onClick={() => onChange({ color: entry.color, textColor: entry.text })}>
                <span className={styles.sample} style={{ background: entry.color || "var(--brand)", color: entry.text || "var(--on-brand)" }} aria-hidden="true">가나다</span>
                <span className={styles.comboName}>{entry.name}{on ? " ✓" : ""}</span>
              </button>
            );
          })}
        </div>
        <details className={styles.custom}>
          <summary>직접 고르기</summary>
          <div className={styles.customRow}>
            <label htmlFor={bgId}>배경색
              <input id={bgId} type="color" value={color || "#c8441e"} disabled={disabled} onChange={(event) => onChange({ color: noticeHex(event.target.value), textColor })} />
            </label>
            <label htmlFor={textId}>글자색
              <input id={textId} type="color" value={textColor || "#ffffff"} disabled={disabled} onChange={(event) => onChange({ color, textColor: noticeHex(event.target.value) })} />
            </label>
          </div>
        </details>
        {problem ? <p className={styles.problem} role="alert">{problem}</p> : null}
        <div className={styles.preview} style={{ background: color || "var(--brand)", color: ink || "var(--on-brand)" }} aria-hidden="true">
          <b>{title.trim() || "공지 제목"}</b>
          <span>{body.trim().slice(0, 60) || "공지 내용이 여기에 보여요."}</span>
        </div>
        <p className={styles.hint}>이렇게 보여요. 사진이 들어간 공지는 색이 적용되지 않아요.</p>
      </div>
    </details>
  );
}

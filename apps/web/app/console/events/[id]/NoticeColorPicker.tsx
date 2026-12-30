"use client";

// 공지 색 고르기 (owner 2026-12-14: 자유 선택, 「너무 어렵다」 → 이름 붙은 색 조합을 한 번에 고른다). 이 질문만 있는 단계라
// 접지 않고 다 보인다(2026-12-28). 조합을 고르면 배경색과 글자색이 함께 정해져 읽기 어려운 짝이 나오지 않는다.
// 따로 고른 두 색은 noticeColorProblem 이 막는다(까닭은 부르는 창이 보인다). 아래 미리보기는 참가자가 보는 블록 그대로다(2026-12-30).
import { useId } from "react";
import { NOTICE_GROUND, noticeHex } from "../../../../lib/notice-color";
import NoticeBlocks from "../../../event/[slug]/home/NoticeBlocks";
import { firstWords } from "./notices/notice-model";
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
  return (
    <div className={styles.picker} data-notice-colors="">
      <div className={styles.combos} role="group" aria-label="색 조합">
        {COMBOS.map((entry) => (
          <button key={entry.name} type="button" className={styles.combo} aria-pressed={entry.color === color && entry.text === textColor} disabled={disabled}
            onClick={() => onChange({ color: entry.color, textColor: entry.text })}>
            <span className={styles.sample} style={{ background: entry.color || NOTICE_GROUND, color: entry.text || "var(--ink)" }} aria-hidden="true">가나다</span>
            <span className={styles.comboName}>{entry.name}</span>
          </button>
        ))}
      </div>
      <div className={styles.custom} role="group" aria-label="직접 고르기">
        <b>직접 고르기</b>
        <label htmlFor={bgId}>배경색
          <input id={bgId} type="color" value={color || NOTICE_GROUND} disabled={disabled} onChange={(event) => onChange({ color: noticeHex(event.target.value), textColor })} />
        </label>
        <label htmlFor={textId}>글자색
          <input id={textId} type="color" value={textColor || "#1e2026"} disabled={disabled} onChange={(event) => onChange({ color, textColor: noticeHex(event.target.value) })} />
        </label>
      </div>
      <div aria-hidden="true">
        <NoticeBlocks notices={[{ id: "preview", title: title.trim() || "공지 제목", body: firstWords(body) || "공지 내용", color, textColor }]} readerName="홍길동" imageSrc={() => ""} />
      </div>
    </div>
  );
}

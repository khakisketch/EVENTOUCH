"use client";

// One row of the program list (2026-12-21 owner: 라이브 이벤트 화면을 codex 시안대로, mockup 12): icon tile, title, 유형, 참여 상태 chip, 응답 count and the
// way in (「진행 보기 ›」 once it is open or closed, 「설정 ›」 while it is still a draft). Pure view: the row is one button that selects the program,
// exactly as before; the chip words come from the stored status, nothing new is read.

import ProductButton from "../../../../ui/ProductButton";
import ProgramTypeIcon from "./ProgramIcons";
import styles from "./programs.module.css";

export type ProgramRowItem = {
  key: string;
  title: string;
  /** ProgramTypeIcon type */
  icon: string;
  typeLabel: string;
  /** Stored status: DRAFT · OPEN · CLOSED (anything else reads as 확인 필요). */
  status: string;
  /** The module type or draw kind, for the human 참여 상태 word. */
  kind: string;
  count: number | null;
  unit: string;
  onAir: boolean;
};

/** 참여 상태 in the operator's words: 응답 중 / 질문 접수 중 / 준비 중 / 마감. */
export function participationStateLabel(item: Pick<ProgramRowItem, "status" | "kind">): string {
  if (item.status === "DRAFT") return "준비 중";
  if (item.status === "CLOSED") return "마감";
  if (item.status === "OPEN") {
    if (item.kind === "qa") return "질문 접수 중";
    if (item.kind === "photo" || item.kind === "board") return "접수 중";
    if (["draw", "stage", "roulette", "lucky"].includes(item.kind)) return "추첨 진행 중";
    return "응답 중";
  }
  return "확인 필요";
}

export default function ProgramListRow({ item, selected, disabled, onChoose, onRemove }: {
  item: ProgramRowItem; selected: boolean; disabled: boolean; onChoose: () => void;
  /** 행 끝에 보이는 「삭제」(owner 2026-12-22: 「⋯」 메뉴에 숨기지 않는다). 누르면 콘솔 전체 확인 팝업. 지울 수 없는 종류·권한이면 없다. */
  onRemove?: () => void;
}) {
  const stateLabel = participationStateLabel(item);
  const tone = item.status === "OPEN" ? "live" : item.status === "CLOSED" ? "done" : "wait";
  return (
    <li className={onRemove ? styles.programRowItem : undefined}>
      <button type="button" className={styles.programRow} data-program-row="" aria-pressed={selected} id={`program-choice-${item.key}`} disabled={disabled} onClick={onChoose}>
        <ProgramTypeIcon type={item.icon} />
        <strong className={styles.programRowTitle}>{item.title}</strong>
        <span className={styles.programRowType}>{item.typeLabel}</span>
        <span className={styles.programRowState}><span className={styles.programChip} data-tone={tone}>{stateLabel}</span>{item.onAir ? <span className={styles.programChip} data-tone="air">화면 표시 중</span> : null}</span>
        <span className={styles.programRowCount}>{item.count && item.count > 0 ? <b>{item.count}{item.unit}</b> : <b aria-label="응답 없음">—</b>}</span>
        <span className={styles.programRowGo} aria-hidden="true">{item.status === "DRAFT" ? "설정" : "진행 보기"} ›</span>
      </button>
      {onRemove ? (
        <span className={styles.programRowMenu}>
          <ProductButton type="button" variant="ghost" className={styles.programRowRemove} data-program-remove="" aria-label={`${item.title} 삭제`} disabled={disabled} onClick={onRemove}>삭제</ProductButton>
        </span>
      ) : null}
    </li>
  );
}

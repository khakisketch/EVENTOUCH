"use client";

import { DropdownMenu } from "@astryxdesign/core/DropdownMenu";
import { MoreIcon } from "./ConsoleIcons";
import styles from "./row-menu.module.css";

export type RowMenuItem = { key: string; label: string; onSelect: () => void; danger?: boolean; disabled?: boolean };

/**
 * 줄·카드 오른쪽 끝의 ⋯(owner 2026-12-28: 주된 버튼 하나만 보이고 나머지는 여기 안에). 되돌릴 수 없는 것은 맨 아래 빨간 글자로 둔다.
 * 들어갈 것이 하나뿐이면 메뉴를 만들지 않고 그 버튼을 그대로 보이는 것이 규칙이다(부르는 쪽이 정한다).
 */
export default function RowMenu({ name, items, className, large = false }: { /** 무엇의 메뉴인지: 「커피 추첨 더 보기」로 읽힌다. */ name: string; items: RowMenuItem[]; className?: string; /** 참가자 화면: 누르는 자리 48px. */ large?: boolean }) {
  if (!items.length) return null;
  const ordered = [...items.filter((item) => !item.danger), ...items.filter((item) => item.danger)];
  return (
    <DropdownMenu className={large ? `${styles.menu} ${styles.large}` : styles.menu} placement="below" alignment="end" menuWidth={176}
      items={ordered.map((item) => ({ id: item.key, label: item.label, onClick: item.onSelect, isDisabled: item.disabled, variant: item.danger ? "destructive" as const : "default" as const }))}
      renderTrigger={(props) => <button type="button" {...props} className={[styles.trigger, large && styles.large, className].filter(Boolean).join(" ")} aria-label={`${name} 더 보기`} data-row-menu=""><MoreIcon /></button>} />
  );
}

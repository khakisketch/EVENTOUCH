"use client";

// 참가자 명단의 겉모양 조각: 필터 창, 고른 사람에게 할 일을 담은 아래 줄, 쪽 넘기기.
// 값·권한·실행은 모두 ParticipantList가 갖고, 여기는 그리기만 한다.

import type { ReactNode } from "react";
import ProductButton from "../../../../ui/ProductButton";
import ProductLink from "../../../../ui/ProductLink";
import ConsoleDialog from "../../../console-ui/ConsoleDialog";
import { XIcon } from "../../../console-ui/ConsoleIcons";
import RowMenu from "../../../console-ui/RowMenu";
import styles from "./participants.module.css";
import { many } from "../../../../../lib/count-words";

export type FilterGroup = { key: string; label: string; value: string; options: { value: string; label: string }[]; onChange: (value: string) => void };

/** 필터 창. 고르는 대로 뒤의 명단이 바뀌고, 단추는 몇 명이 남는지 말한다. */
export function FilterDialog({ groups, found, dirty, onReset, onClose }: { groups: FilterGroup[]; found: number; dirty: boolean; onReset: () => void; onClose: () => void }) {
  return (
    <ConsoleDialog title="필터" onClose={onClose}
      footer={<>
        {dirty ? <ProductButton type="button" id="roster-filter-reset" variant="secondary" onClick={onReset}>모두 지우기</ProductButton> : null}
        <ProductButton type="button" id="roster-filter-done" variant="primary" onClick={onClose}>{`${found}명 보기`}</ProductButton>
      </>}>
      <div className={styles.filters} id="roster-filters">
        {groups.map((group) => (
          <div key={group.key} className={styles.filterGroup}>
            <h3 id={`roster-filter-${group.key}`}>{group.label}</h3>
            {/* 한 묶음에서 하나만: 네이티브 radio를 칩처럼 그린다. */}
            <div role="radiogroup" aria-labelledby={`roster-filter-${group.key}`} className={styles.filterChips}>
              {group.options.map((option) => (
                <label key={option.value} className={styles.filterChip}>
                  <input type="radio" name={`roster-${group.key}`} value={option.value} checked={group.value === option.value} onChange={() => group.onChange(option.value)} />
                  <span>{option.label}</span>
                </label>
              ))}
            </div>
          </div>
        ))}
      </div>
    </ConsoleDialog>
  );
}

export type SelectionAction = {
  key: string;
  label: string;
  icon?: ReactNode;
  /** 이 줄의 주된 버튼. 휴대폰에서는 이것만 밖에 보이고 나머지는 ⋯ 안에 들어간다. */
  main?: boolean;
  danger?: boolean;
  disabled?: boolean;
  id?: string;
  /** 누구에게 하는지: 보기에서 벗어난 사람이 섞이면 대상이 달라서 버튼 이름에 함께 적는다. */
  scope?: string;
  /** 다른 화면으로 가는 일이면 그 주소. ⋯ 안에서는 onPress가 옮긴다. */
  href?: string;
  onPress: () => void;
};

/** 고른 사람에게 할 일. 목록이 밀리지 않도록 화면 아래에 떠 있다. */
export function SelectionBar({ count, scope, notes, phone, actions, all, onClear }: {
  count: number; scope?: string; notes: string[]; phone: boolean; actions: SelectionAction[]; /** 보기에 남은 사람까지 모두 고르기. */ all?: { label: string; onPress: () => void } | null; onClear: () => void;
}) {
  const shown = phone ? actions.filter((action) => action.main) : actions;
  const folded = phone ? actions.filter((action) => !action.main) : [];
  const words = (action: SelectionAction) => action.scope ? `${action.label} · ${action.scope}` : action.label;
  return (
    <div className={styles.selection} role="group" aria-label="고른 참가자에게 할 일" data-selection-bar="">
      <div className={styles.selectionTop}>
        <p role="status" id="roster-selection-count" className={styles.selectionCount}><b>{`${many(count, "명")} 선택`}</b>{scope ? <small>{scope}</small> : null}</p>
        {all ? <button type="button" className={styles.selectionText} onClick={all.onPress}>{all.label}</button> : null}
        <span className={styles.selectionActions}>
          {shown.map((action) => action.href !== undefined && !action.disabled
            ? <ProductLink key={action.key} id={action.id} variant="secondary" href={action.href} data-tone={action.main ? "main" : undefined}>{action.icon}{words(action)}</ProductLink>
            : <ProductButton key={action.key} id={action.id} type="button" variant="secondary" icon={action.icon} disabled={action.disabled} data-tone={action.main ? "main" : undefined} onClick={action.onPress}>{words(action)}</ProductButton>)}
          {folded.length ? <RowMenu className={styles.selectionMenu} name="고른 참가자" items={folded.map((action) => ({ key: action.key, label: words(action), danger: action.danger, disabled: action.disabled, onSelect: action.onPress }))} /> : null}
          <button type="button" className={styles.selectionClear} aria-label="선택 해제" onClick={onClear}><XIcon /></button>
        </span>
      </div>
      {notes.map((note) => <p key={note} className={styles.selectionNote} role="status">{note}</p>)}
    </div>
  );
}

/** 25명씩(소속별로 볼 때는 25곳씩) 넘겨 본다. */
export function RosterPager({ from, to, total, unit = "명", page, pages, onPage }: { from: number; to: number; total: number; unit?: "명" | "곳"; page: number; pages: number; onPage: (page: number) => void }) {
  return (
    <nav aria-label="참가자 목록 쪽" className={styles.pager}>
      <span role="status" id="roster-page-position">{`${from}–${to} / ${many(total, unit)}`}</span>
      <span>
        <ProductButton type="button" id="roster-previous-page" variant="secondary" disabled={page <= 1} onClick={() => onPage(page - 1)}>이전</ProductButton>
        <span className={styles.pagerNow}><span className="sr-only">지금 </span>{page} / {pages}<span className="sr-only">쪽</span></span>
        <ProductButton type="button" id="roster-next-page" variant="secondary" disabled={page >= pages} onClick={() => onPage(page + 1)}>다음</ProductButton>
      </span>
    </nav>
  );
}

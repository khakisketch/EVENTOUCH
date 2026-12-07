"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import Link from "../../ui/ProductLink";
import NavLinkPending from "../NavLinkPending";
import { BangIcon, ChevronRightIcon, DocumentIcon, GiftIcon, ListIcon, MessageIcon, PencilIcon, QuestionIcon, UploadIcon, UsersIcon } from "./ConsoleIcons";
import styles from "./console-task-queue.module.css";

/** `note` is the one-line judgment under the name in the overview rows; other variants read `hint`. */
export type ConsoleTask = { key: string; title: string; count: string | null; hint: string; action: string; href: string; note?: string };

/** Tasks that never fold away (V3.3 V18): they are exceptions that must stay in view, so they do not count toward the fold. */
export const NEVER_FOLD_TASK_KEYS: readonly string[] = ["cancellation-review", "message-attention", "reward-attention"];
const FOLD_AFTER = 3;

const ROW_ICONS: Record<string, ReactNode> = {
  "cancellation-review": <BangIcon />,
  approval: <UsersIcon />,
  "waitlist-review": <ListIcon />,
  "message-attention": <MessageIcon />,
  qa: <QuestionIcon />,
  photo: <UploadIcon />,
  post: <PencilIcon />,
  "reward-waiting": <GiftIcon />,
  "reward-attention": <GiftIcon />,
  reports: <DocumentIcon />,
};

/** Every count reads the same: a big number and a small unit ("3명", "3개", "1건"). A leading word ("질문 3개") stays in the accessible name but is not drawn. */
function countParts(count: string): { lead: string; value: string; unit: string } {
  const match = /^(\D*?)(\d+)(.*)$/u.exec(count);
  return match ? { lead: match[1].trim(), value: match[2], unit: match[3] } : { lead: "", value: count, unit: "" };
}

export default function ConsoleTaskQueue({ items, label, empty = "확인할 항목이 없습니다.", variant, notice }: {
  items: ConsoleTask[]; label: string; empty?: string; variant?: "rows"; notice?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const listId = useId();
  const listRef = useRef<HTMLUListElement>(null);
  const moreFocused = useRef(false);
  // A refresh can remove the focused fold button (the folded tasks were handled); focus goes to the list, not the page body.
  useEffect(() => {
    if (moreFocused.current && document.activeElement === document.body) listRef.current?.focus();
  });
  if (variant === "rows") {
    // One row per task, the whole row is the link: icon, name, one judgment line, count, chevron. Zero primary actions.
    // `notice` is the partial-data warning; it never replaces the all-clear line with a lookalike. The warning mark is
    // decoration, and the status slot is always rendered so a notice that appears after a refresh is announced.
    // More than three ordinary tasks fold behind one button; the never-fold keys stay in place and are not counted.
    let ordinary = 0;
    const folded = items.filter((item) => !NEVER_FOLD_TASK_KEYS.includes(item.key) && ++ordinary > FOLD_AFTER);
    const visible = expanded ? items : items.filter((item) => !folded.includes(item));
    return <>
      {items.length ? <ul className={styles.rows} aria-label={label} id={listId} ref={listRef} tabIndex={-1}>
        {visible.map((item) => {
          const judgment = item.note ?? item.hint;
          const parts = item.count ? countParts(item.count) : null;
          return <li key={item.key} data-task={item.key} data-attention={NEVER_FOLD_TASK_KEYS.includes(item.key) ? "" : undefined}>
            <Link variant="ghost" className={styles.row} href={item.href}>
              <span className={styles.rowIcon} aria-hidden="true">{ROW_ICONS[item.key] ?? <ListIcon />}</span>
              <span className={styles.rowCopy}>
                <span className={styles.rowName}>{item.title}</span>
                {judgment ? <span className={styles.rowNote}>{judgment}</span> : null}
              </span>
              {parts ? <span className={styles.rowCount}>{parts.lead ? <span className="sr-only">{parts.lead} </span> : null}<strong>{parts.value}</strong>{parts.unit ? <span>{parts.unit}</span> : null}</span> : null}
              <ChevronRightIcon className={styles.rowChevron} />
              <NavLinkPending edge />
            </Link>
          </li>;
        })}
      </ul> : notice ? null : <p className={styles.empty} role="status">{empty}</p>}
      {folded.length ? (
        <button type="button" className={styles.more} aria-expanded={expanded} aria-controls={listId}
          onFocus={() => { moreFocused.current = true; }} onBlur={(event) => { if (event.relatedTarget || event.currentTarget.isConnected) moreFocused.current = false; }}
          onClick={() => setExpanded((open) => !open)}>
          {expanded ? "간단히 보기" : `나머지 ${folded.length}개 보기`}
          <ChevronRightIcon className={styles.moreChevron} />
        </button>
      ) : null}
      <div className={styles.liveStatus} role="status">
        {notice ? <p className={styles.liveNotice}><span className={styles.liveMark} aria-hidden="true">!</span>{notice}</p> : null}
      </div>
    </>;
  }
  if (!items.length) return <p className={styles.empty} role="status">{empty}</p>;
  return <ul className={styles.queue} aria-label={label}>
    {items.map((item, index) => <li key={item.key} data-task={item.key}>
      <div className={styles.copy}>
        <div className={styles.head}><p>{item.title}</p>{item.count ? <span>{item.count}</span> : null}</div>
        {item.hint ? <p className={styles.hint}>{item.hint}</p> : null}
      </div>
      <Link variant={index === 0 ? "primary" : "ghost"} className={styles.action} href={item.href}>{item.action}<NavLinkPending edge /></Link>
    </li>)}
  </ul>;
}

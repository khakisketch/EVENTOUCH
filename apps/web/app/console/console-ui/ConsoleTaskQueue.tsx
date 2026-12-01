import Link from "../../ui/ProductLink";
import { ChevronRightIcon } from "./ConsoleIcons";
import styles from "./console-task-queue.module.css";

/** `lead`·`tail`·`note` shape the live overview row ("신청 3명 검토" = lead + count + tail); other consumers ignore them. */
export type ConsoleTask = { key: string; title: string; count: string | null; hint: string; action: string; href: string; lead?: string; tail?: string; note?: string };

export default function ConsoleTaskQueue({ items, label, empty = "확인할 항목이 없습니다.", variant, notice }: {
  items: ConsoleTask[]; label: string; empty?: string; variant?: "live-overview"; notice?: string;
}) {
  if (variant === "live-overview") {
    // One thin row per task: the whole row is the link, the count is told once, the chevron says "opens".
    // `notice` is the partial-data warning; it never replaces the all-clear line with a lookalike.
    // The link holds only the action and count, so its name is exactly what is seen; the note sits beside it in the row and
    // describes it. A stretched ::after makes the whole row the target. The warning mark is decoration, and the status
    // slot is always rendered so a notice that appears after a refresh is announced.
    return <>
      {items.length ? <ul className={styles.liveQueue} aria-label={label}>
        {items.map((item) => <li key={item.key} data-task={item.key}>
          <Link variant="ghost" className={styles.liveRow} href={item.href} aria-describedby={item.note ? `task-note-${item.key}` : undefined}>
            <span className={styles.liveLabel}>{item.lead ?? item.title}{item.count ? <strong>{item.count}</strong> : null}{item.tail ?? ""}</span>
            <ChevronRightIcon className={styles.liveChevron} />
          </Link>
          {item.note ? <span className={styles.liveNote} id={`task-note-${item.key}`}>{item.note}</span> : null}
        </li>)}
      </ul> : notice ? null : <p className={styles.empty} role="status">{empty}</p>}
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
      <Link variant={index === 0 ? "primary" : "ghost"} className={styles.action} href={item.href}>{item.action}</Link>
    </li>)}
  </ul>;
}

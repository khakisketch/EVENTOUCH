import Link from "next/link";
import { forwardRef, type ReactElement, type ReactNode } from "react";
import AttendeeIcon, { type AttendeeIconName } from "./AttendeeIcon";
import styles from "./AttendeeListRow.module.css";

// A row of a menu or list: an icon tile in the event's soft color (a solid
// accent disc on an a2 ground), the title with its meta line and a chevron.
// The whole row is one target of at least 56px: a link with href, a button with
// onClick, or a static row without either. A disabled row is never a link. Rows belong in an AttendeeList
// inside a card; `large` rows are the screen itself (the home's four menus and the 프로그램 screen, owner 2026-12-29).
export function AttendeeList({ children, label, className }: { children: ReactNode; label?: string; className?: string }) {
  // role="list" keeps the list semantics when list-style is removed.
  return <ul className={className ? `${styles.list} ${className}` : styles.list} role="list" aria-label={label}>{children}</ul>;
}

type RowProps = {
  icon: AttendeeIconName | ReactElement;
  title: ReactNode;
  meta?: ReactNode;
  href?: string;
  /** Opens as a page of its own, like the bottom menu: on a slow venue network the browser itself shows that something is loading. */
  fullPage?: boolean;
  onClick?: (button: HTMLButtonElement) => void;
  disabled?: boolean;
  /** Replaces the chevron, e.g. a count or a status word. */
  trailing?: ReactNode;
  className?: string;
  /** One row to a line, 88px, a quiet icon box and a hairline between rows. */
  large?: boolean;
  /** Something can be done here now: the line under the title takes the event color. */
  active?: boolean;
  /** The console's picture of the row: drawn the same, nothing to press. */
  picture?: boolean;
};

// The ref reaches the row's button so a caller can return focus to the row it opened from (the 참여하기 hub does).
// data-* attributes land on the row itself.
const AttendeeListRow = forwardRef<HTMLButtonElement, RowProps>(function AttendeeListRow({ icon, title, meta, href, fullPage, onClick, disabled, trailing, className, large, active, picture, ...data }, ref) {
  const body = (
    <>
      <span className={styles.tile} aria-hidden="true">{typeof icon === "string" ? <AttendeeIcon name={icon} size={22} /> : icon}</span>
      <span className={styles.text}>
        <span className={styles.title}>{title}</span>
        {meta ? <span className={styles.meta}>{meta}</span> : null}
      </span>
      {trailing ? <span className={styles.trailing}>{trailing}</span> : href || onClick || picture ? <span className={styles.chevron} aria-hidden="true"><AttendeeIcon name="chevron" size={20} /></span> : null}
    </>
  );
  const row = { ...data, className: className ? `${styles.row} ${className}` : styles.row, "data-large": large || undefined, "data-active": active || undefined };
  if (href && !disabled && !picture) {
    return <li className={styles.item}>{fullPage ? <a {...row} href={href}>{body}</a> : <Link {...row} href={href}>{body}</Link>}</li>;
  }
  // A disabled row with an address is a disabled button: it keeps the row's look and carries no link to follow.
  if (!picture && (onClick || href)) {
    return <li className={styles.item}><button {...row} ref={ref} type="button" onClick={onClick ? (event) => onClick(event.currentTarget) : undefined} disabled={disabled}>{body}</button></li>;
  }
  return <li className={styles.item}><div {...row}>{body}</div></li>;
});

export default AttendeeListRow;

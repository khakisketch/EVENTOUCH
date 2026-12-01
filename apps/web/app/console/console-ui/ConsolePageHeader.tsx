import { Heading } from "@astryxdesign/core/Heading";
import type { ReactNode } from "react";
import Link from "../../ui/ProductLink";
import styles from "./console-ui.module.css";

export type ConsoleEventMeta = {
  clientName?: string;
  date?: string;
  start?: string;
  end?: string;
  venue?: string;
};

export type ConsolePageBack = {
  href: string;
  /** The link name only; the "‹" mark is drawn here and hidden from assistive tech. */
  label: string;
};

type ConsolePageHeaderProps = {
  title: string;
  back?: ConsolePageBack;
  /** Plain event name under the title on phones only (the rail names the event on wide screens). */
  eventName?: string;
  badges?: ReactNode;
  /** Page-level actions; reviewed submissions remain beside their task form. */
  actions?: ReactNode;
  /**
   * One small state control (e.g. the 참가자 화면 publish chip). Without a view switch it sits beside the title.
   * With one it is drawn twice, beside the title (phones) and after the switch (wide screens); CSS hides one copy,
   * so only the visible one is reachable.
   */
  titleAddon?: ReactNode;
  /** The bundle's view switch: its own cell, first in the wide-screen top row and under the event name on phones. */
  titleSwitch?: ReactNode;
  /**
   * Wide screens: the rail or the view switch already names this page, so the visible title is hidden (the h1
   * stays for assistive tech) and the header is one top row with no rule under it: switch, chip and badges
   * on the left, buttons on the right; a header with none of them disappears. Phones keep the title and
   * the event name because the rail is collapsed there.
   */
  railNamed?: boolean;
  className?: string;
};

function formatDate(value: string): string {
  const date = value.trim();
  if (!date) return "";
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  return match ? `${match[1]}.${match[2]}.${match[3]}` : date;
}

export function formatConsoleEventMeta(meta: ConsoleEventMeta): string | undefined {
  const time = [meta.start?.trim(), meta.end?.trim()].filter(Boolean).join("–");
  const values = [
    meta.clientName?.trim(),
    formatDate(meta.date ?? ""),
    time,
    meta.venue?.trim(),
  ].filter((value): value is string => Boolean(value));
  return values.length ? values.join(" · ") : undefined;
}

export default function ConsolePageHeader({
  title,
  back,
  eventName,
  badges,
  actions,
  titleAddon,
  titleSwitch,
  railNamed,
  className,
}: ConsolePageHeaderProps) {
  const classNames = [styles.pageHeader, className].filter(Boolean).join(" ");

  return (
    <header className={classNames} data-rail-named={railNamed ? "true" : undefined} data-title-addon={titleAddon ? "true" : undefined}>
      <div className={styles.pageIdentity}>
        {back ? (
          <Link className={styles.backLink} href={back.href}>
            <span aria-hidden="true">‹</span>
            {back.label}
          </Link>
        ) : null}
        <div className={styles.pageTitleRow}>
          {titleAddon ? (
            <div className={styles.pageTitleGroup}>
              <Heading level={1}>{title}</Heading>
              {titleSwitch ? <div className={styles.pageChipTitle}>{titleAddon}</div> : titleAddon}
            </div>
          ) : <Heading level={1}>{title}</Heading>}
          {titleSwitch ? <div className={styles.pageSwitch}>{titleSwitch}</div> : null}
          {titleSwitch && titleAddon ? <div className={styles.pageChipAfter}>{titleAddon}</div> : null}
          {actions ? <div className={styles.pageActions}>{actions}</div> : null}
        </div>
        {eventName ? (
          <div className={styles.pageSubline}>
            <p className={styles.pageMeta}>{eventName}</p>
          </div>
        ) : null}
        {badges ? <div className={styles.pageBadges}>{badges}</div> : null}
      </div>
    </header>
  );
}

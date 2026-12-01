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
  label: string;
};

type ConsolePageHeaderProps = {
  title: string;
  back?: ConsolePageBack;
  /** Plain event name shown before the meta line on phones only (the rail names the event on wide screens). */
  eventName?: string;
  meta?: ReactNode;
  badges?: ReactNode;
  /** Page-level actions; reviewed submissions remain beside their task form. */
  actions?: ReactNode;
  /** One small state control that sits right beside the title (e.g. the 참가자 화면 publish chip). */
  titleAddon?: ReactNode;
  /** A small view switch drawn in the title row after the title (and chip), instead of a row of its own below the header. */
  titleSwitch?: ReactNode;
  /**
   * Wide screens: the rail already names this page and the event, so the visible title and date line are
   * hidden (the h1 stays for assistive tech). Badges and actions stay as one slim row; a header with none
   * of them disappears. Phones keep everything because the rail is collapsed there.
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
  meta,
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
            {back.label}
          </Link>
        ) : null}
        <div className={styles.pageTitleRow}>
          {titleAddon || titleSwitch ? (
            <div className={styles.pageTitleGroup}>
              <Heading level={1}>{title}</Heading>
              {titleAddon}
              {titleSwitch}
            </div>
          ) : <Heading level={1}>{title}</Heading>}
          {actions ? <div className={styles.pageActions}>{actions}</div> : null}
        </div>
        {meta || eventName ? (
          <div className={styles.pageSubline} data-name-only={meta ? undefined : "true"}>
            <p className={styles.pageMeta}>
              {eventName ? <span className={styles.pageEventName}>{eventName}{meta ? " · " : ""}</span> : null}
              {meta}
            </p>
          </div>
        ) : null}
        {badges ? <div className={styles.pageBadges}>{badges}</div> : null}
      </div>
    </header>
  );
}

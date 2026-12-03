import { Heading } from "@astryxdesign/core/Heading";
import type { ReactNode } from "react";
import Link from "../../ui/ProductLink";
import styles from "./console-ui.module.css";
import { BackIcon } from "./ConsoleIcons";

export type ConsoleEventMeta = {
  clientName?: string;
  date?: string;
  start?: string;
  end?: string;
  venue?: string;
};

export type ConsolePageBack = {
  href: string;
  /** The parent menu name; mobile uses it as the back link accessible name. */
  label: string;
  /** Drawn in place but not reachable by pointer, keyboard or assistive tech (the first-entry skeleton). */
  inert?: boolean;
};

type ConsolePageHeaderProps = {
  title: string;
  back?: ConsolePageBack;
  /** Plain event name above the title on phones only (the rail names the event on wide screens). */
  eventName?: string;
  /** Draw the event-name line (empty) even before the name is known. */
  reserveEventLine?: boolean;
  /** False when the title already is the event name (the overview): phones draw no event-name line above it. */
  eventLine?: boolean;
  /** The one muted description line under the title (per menu parent, V3.3). */
  description?: ReactNode;
  badges?: ReactNode;
  /** Page-level actions; reviewed submissions remain beside their task form. */
  actions?: ReactNode;
  /** One small state control (e.g. the 참가자 화면 publish chip), drawn once, right beside the title. */
  titleAddon?: ReactNode;
  /** The screen's underline tabs: their own row under the description, with the hairline below them. */
  titleSwitch?: ReactNode;
  /** "Entered" screens (a back link and a title) keep one hairline under the header. */
  entered?: boolean;
  /**
   * Phones only: draw the actions as their own line under the description (several buttons that no menu can take) instead of
   * on the title row's right (W10, 2026-12-02: the default, the page's one action beside the title).
   */
  actionsBelow?: boolean;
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
  reserveEventLine,
  eventLine,
  description,
  badges,
  actions,
  titleAddon,
  titleSwitch,
  entered,
  actionsBelow,
  className,
}: ConsolePageHeaderProps) {
  const classNames = [styles.pageHeader, className].filter(Boolean).join(" ");

  return (
    <header className={classNames} data-entered={entered || back ? "true" : undefined} data-actions={actionsBelow || entered || back ? "below" : undefined} data-event-line={eventLine === false ? "off" : undefined}>
      <div className={styles.pageIdentity}>
        {back ? (
          <nav className={styles.pageBreadcrumb} aria-label="현재 위치">
            {eventName ? <><span className={styles.breadcrumbEvent}>{eventName}</span><span aria-hidden="true">/</span></> : null}
            <Link className={styles.backLink} href={back.href} inert={back.inert} aria-hidden={back.inert ? "true" : undefined} tabIndex={back.inert ? -1 : undefined}>{back.label}</Link>
            <span aria-hidden="true">/</span><span aria-current="page">{title}</span>
          </nav>
        ) : null}
        {eventName || reserveEventLine ? (
          <div className={styles.pageSubline}>
            <p className={styles.pageMeta} aria-hidden={eventName ? undefined : "true"}>{eventName || "\u00a0"}</p>
          </div>
        ) : null}
        <div className={styles.pageTitleRow}>
          {back || titleAddon ? (
            <div className={styles.pageTitleGroup}>
              {back ? <Link className={styles.mobileBack} href={back.href} aria-label={`${back.label} 화면으로 돌아가기`} inert={back.inert} aria-hidden={back.inert ? "true" : undefined} tabIndex={back.inert ? -1 : undefined}><BackIcon /></Link> : null}
              <Heading level={1}>{title}</Heading>
              {titleAddon}
            </div>
          ) : <Heading level={1}>{title}</Heading>}
          {actions ? <div className={styles.pageActions}>{actions}</div> : null}
        </div>
        {description ? <p className={styles.pageDescription}>{description}</p> : null}
        {titleSwitch ? <div className={styles.pageSwitch}>{titleSwitch}</div> : null}
        {badges ? <div className={styles.pageBadges}>{badges}</div> : null}
      </div>
    </header>
  );
}

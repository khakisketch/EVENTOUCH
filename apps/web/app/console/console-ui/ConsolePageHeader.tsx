import { Heading } from "@astryxdesign/core/Heading";
import type { ReactNode } from "react";
import Link from "../../ui/ProductLink";
import styles from "./console-ui.module.css";
import { BackIcon } from "./ConsoleIcons";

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
  /** The one muted description line under the title (per menu parent, V3.3). */
  description?: ReactNode;
  badges?: ReactNode;
  /** Page-level actions; reviewed submissions remain beside their task form. */
  actions?: ReactNode;
  /** One small state control (e.g. the 참가자 화면 publish chip), drawn once, right beside the title. */
  titleAddon?: ReactNode;
  /** The screen's underline tabs: their own row under the description, with the hairline below them. */
  titleSwitch?: ReactNode;
  /** The tab row of the menu the page belongs to (SectionTabs). It never moves between the pages of one menu. */
  sections?: ReactNode;
  /** "Entered" screens (a back link and a title) keep one hairline under the header. */
  entered?: boolean;
  /**
   * Phones only: draw the actions as their own line under the description (several buttons that no menu can take) instead of
   * on the title row's right (W10, 2026-12-02: the default, the page's one action beside the title).
   */
  actionsBelow?: boolean;
  className?: string;
};

export default function ConsolePageHeader({
  title,
  back,
  description,
  badges,
  actions,
  titleAddon,
  titleSwitch,
  sections,
  entered,
  actionsBelow,
  className,
}: ConsolePageHeaderProps) {
  const classNames = [styles.pageHeader, className].filter(Boolean).join(" ");

  return (
    <header className={classNames} data-entered={entered ? "true" : undefined} data-actions={actionsBelow || entered ? "below" : undefined}>
      <div className={styles.pageIdentity}>
        {back ? (
          <nav className={styles.pageBreadcrumb} aria-label="현재 위치">
            <Link className={styles.backLink} href={back.href} inert={back.inert} aria-hidden={back.inert ? "true" : undefined} tabIndex={back.inert ? -1 : undefined}><BackIcon />{back.label}</Link>
          </nav>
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
        {sections ? <div className={styles.pageSections}>{sections}</div> : null}
        {badges ? <div className={styles.pageBadges}>{badges}</div> : null}
      </div>
    </header>
  );
}

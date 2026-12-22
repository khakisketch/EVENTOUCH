"use client";

/*
 * SectionTabs (2026-12-21, owner: 메뉴를 codex 시안 8개로): the tab row at the top of every page of a rail section. The rail has 8
 * items; the pages of an item are these tabs, so every page stays within two clicks (rail item, then tab). The row is a `nav`
 * of plain links (the console draft guard still asks before an unsaved screen is left); the current tab is `aria-current="page"`.
 * On a phone the row scrolls sideways inside itself (never the page) and every tab is at least 44px tall.
 */
import { createContext, useContext, type ReactNode } from "react";
import Link from "../../ui/ProductLink";
import NavLinkPending from "../NavLinkPending";
import styles from "./section-tabs.module.css";

export type SectionTabPage = { pageId: string; label: string; href: string; badge?: React.ReactNode };
/** `pages` > 1: the tab holds several screens; the chips under the row switch between them. `current`: the tab shown as selected. */
export type SectionTab = { pageId: string; label: string; href: string; badge?: React.ReactNode; current?: boolean; pages?: readonly SectionTabPage[]; currentPageId?: string };

/** `inRail`: the open rail already lists these same screens, so on a wide screen the row would only repeat it (문자·알림톡, owner mockup 2026-12-23). A phone, where the rail is closed, keeps the row. */
export default function SectionTabs({ label, tabs, currentPageId, inRail }: { label: string; tabs: readonly SectionTab[]; currentPageId: string | undefined; inRail?: boolean }) {
  if (tabs.length < 2) return null;
  const openTab = tabs.find((tab) => tab.current ?? tab.pageId === currentPageId);
  const chips = openTab?.pages && openTab.pages.length > 1 ? openTab.pages : null;
  return (
    <>
    <nav className={styles.nav} aria-label={label} data-section-tabs="" data-in-rail={inRail || undefined}>
      <ul className={styles.track}>
        {tabs.map((tab) => {
          const current = tab === openTab;
          return (
            <li key={tab.pageId}>
              <Link href={tab.href} className={styles.tab} aria-current={current ? "page" : undefined} data-selected={current ? "true" : undefined}>
                <span>{tab.label}</span>{tab.badge}<NavLinkPending />
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
    {chips ? (
      <ul className={styles.pages} aria-label={`${openTab?.label} 화면`} data-section-pages="">
        {chips.map((page) => (
          <li key={page.pageId}>
            <Link href={page.href} className={styles.pageChip} aria-current={page.pageId === currentPageId ? "page" : undefined}>{page.label}{page.badge}</Link>
          </li>
        ))}
      </ul>
    ) : null}
    </>
  );
}

/**
 * The shell owns the tab row's data, the page header owns its place (2026-12-21 A, codex mockup: the row sits UNDER the title and
 * its one description line, not above them). The shell puts the finished row in this context; ConsolePage draws it right below the header.
 */
export const SectionTabsContext = createContext<ReactNode>(null);

export function SectionTabsSlot() {
  return <>{useContext(SectionTabsContext)}</>;
}

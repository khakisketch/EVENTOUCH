"use client";

/*
 * SectionTabs: the tab row at the top of every page of a menu (owner 2026-12-28, 시안: 메뉴 여덟 개, 안에 든 화면은 화면 위 탭). Every page
 * stays within two clicks: the menu, then the tab. The row is a `nav` of plain links (the console draft guard still asks before an
 * unsaved screen is left); the current tab is `aria-current="page"`. On a phone the row scrolls sideways inside itself (never the
 * page) and every tab is at least 44px tall. A menu with one page (행사 홈, 입장·퇴장, 행사 설정) draws no row.
 */
import { createContext, useContext, type ReactNode } from "react";
import Link from "../../ui/ProductLink";
import NavLinkPending from "../NavLinkPending";
import styles from "./section-tabs.module.css";

export type SectionTab = { pageId: string; label: string; href: string; badge?: ReactNode };

export default function SectionTabs({ label, tabs, currentPageId }: { label: string; tabs: readonly SectionTab[]; currentPageId: string | undefined }) {
  if (tabs.length < 2) return null;
  return (
    <nav className={styles.nav} aria-label={label} data-section-tabs="">
      <ul className={styles.track}>
        {tabs.map((tab) => {
          const current = tab.pageId === currentPageId;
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
  );
}

/**
 * The shell owns the tab row's data, the page header owns its place: the row sits under the title and its one description line.
 * The shell puts the finished row in this context; ConsolePage draws it right below the header.
 */
export const SectionTabsContext = createContext<ReactNode>(null);

export function SectionTabsSlot() {
  return <>{useContext(SectionTabsContext)}</>;
}

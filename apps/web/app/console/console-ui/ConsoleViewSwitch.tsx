"use client";

/*
 * 화면 안의 밑줄 탭 한 줄(팀·권한: 구성원 | 행사별 권한 | 연동·활동).
 * 메뉴 한 칸에 든 화면들의 탭(보고서 | 현장 사진 | 통계)은 셸이 그린다(SectionTabs).
 */
import type { ReactNode } from "react";
import styles from "./console-view-switch.module.css";

/** `ConsoleSectionNav mode="tabs" variant="switch"`를 담는 틀. 화면 안의 탭은 모두 이 모양과 높이다. */
export function ConsoleWorkTabs({ ariaLabel, children }: { ariaLabel: string; children: ReactNode }) {
  return (
    <nav className={styles.switch} aria-label={ariaLabel} data-console-view-switch="">
      <div className={styles.track}>{children}</div>
    </nav>
  );
}

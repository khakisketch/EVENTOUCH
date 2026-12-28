"use client";

/*
 * 화면 안의 밑줄 탭 한 줄(팀·권한: 구성원 | 행사별 권한 | 연동·활동)과, 셸이 읽은 행사·계정 사실을 화면에 건네는 문맥.
 * 메뉴 한 칸에 든 화면들의 탭(보고서 | 현장 사진 | 통계)은 셸이 그린다(SectionTabs).
 */
import { createContext, type ReactNode } from "react";
import styles from "./console-view-switch.module.css";

export type ConsoleViewContextValue = {
  /** null until the shell has read this event: a segment that depends on a feature is drawn while it is unknown (tabs keep their final place while loading). */
  eventFeatures: readonly string[] | null;
  /** null until the shell has read the account. */
  canManageEvidencePhotos: boolean | null;
  /** The event's name once the shell has read this very event and the viewer may open it; null otherwise (a loading header then keeps the menu title). */
  eventName: string | null;
  /** Whether the signed-in account is a 현장 스태프; null until the shell has read the account (a screen that hides a tab from STAFF keeps it hidden until then). */
  staffViewer: boolean | null;
};
/** 지금 행사의 참가자 페이지 주소 조각과, 참가자 페이지를 열 수 있는 단계인지. 셸이 읽기 전이면 null. */
export type ConsoleEventView = { eventSlug: string | null; eventPublic: boolean | null };

export const ConsoleViewContext = createContext<ConsoleViewContextValue & Partial<ConsoleEventView>>({ eventFeatures: null, canManageEvidencePhotos: null, eventName: null, staffViewer: null, eventSlug: null, eventPublic: null });

/** `ConsoleSectionNav mode="tabs" variant="switch"`를 담는 틀. 화면 안의 탭은 모두 이 모양과 높이다. */
export function ConsoleWorkTabs({ ariaLabel, children }: { ariaLabel: string; children: ReactNode }) {
  return (
    <nav className={styles.switch} aria-label={ariaLabel} data-console-view-switch="">
      <div className={styles.track}>{children}</div>
    </nav>
  );
}

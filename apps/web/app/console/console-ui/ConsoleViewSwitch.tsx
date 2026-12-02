"use client";

/*
 * ConsoleViewSwitch — the two- or four-way switch of a rail item's screens
 * (reopened 2026-12-01, owner: MVP 운영 단순화, 메뉴 8개; drawn as underline tabs since 2026-12-02, V3.3 V9:
 * screen-level work tabs are underline tabs, list filters stay capsules). A rail item that holds more than one
 * screen shows the same switch on each of them, in the same place: the header's switch slot
 * (ConsolePage titleSwitch), first in the top row and before the state chip, also while the screen loads or fails
 * (reopened 2026-12-01, owner: 공통 부분 일관성):
 *   행사 페이지   안내 내용 | 화면 디자인 | 신청 양식  (/content, /page, /form)
 *   참가자        명단 | 신청 및 접수                (/participants, /participants/registration)
 *   결과 보고서   행사 마감 | 보고서 | 현장 사진 | 기간 분석  (/reports 안의 두 칸 + /photos, /analysis)
 *   현장 관리     입퇴장·데스크 | 경품              (/operations, /rewards)
 * 결과 보고서의 앞 두 칸(행사 마감·보고서)은 보고서 화면 안의 탭이라 `tabs`로 받는 한 줄이다
 * (ConsoleSectionNav variant="switch", 방향키·aria-selected·주소 조각은 그쪽이 맡는다). 보고서 화면이 아직
 * 불러오는 중이거나 실패했을 때는 `tabs` 없이 보고서 칸이 링크로 남는다.
 * Each other segment is a plain same-tab link to a screen that keeps its own route, so the console
 * draft guard still asks before an unsaved screen is left and Tab/Enter reach every segment.
 * The current screen is `aria-current="page"`. A segment for a screen the operator cannot use
 * (경품 off, no photo permission) is not drawn, and a switch with one segment draws nothing.
 * It reads the shell's event features and photo permission from `ConsoleViewContext`.
 * `ConsoleRouteTabs` draws the same row for an address before its screen (or the account) is known (W2, 2026-12-02): inert,
 * so nothing in it can be pressed until the real screen takes over in the same place.
 */
import Link from "next/link";
import { createContext, useContext, type ReactNode } from "react";
import { consolePageHref, type ConsolePageId } from "../console-navigation";
import { eventCloseHref } from "../console-event-close";
import styles from "./console-view-switch.module.css";

export type ConsoleViewContextValue = {
  /** null until the shell has read this event: a segment that depends on a feature is drawn while it is unknown (tabs keep their final place while loading). */
  eventFeatures: readonly string[] | null;
  /** null until the shell has read the account. */
  canManageEvidencePhotos: boolean | null;
};

export const ConsoleViewContext = createContext<ConsoleViewContextValue>({ eventFeatures: null, canManageEvidencePhotos: null });

/** `href` overrides the page address for a segment that opens a part of a page (never the current screen). */
type SwitchItem = { pageId: ConsolePageId; label: string; show?: boolean; href?: string };

function ConsoleViewSwitch({ eventId, current, items, ariaLabel, tabs, roomy, inert }: {
  eventId: string;
  current: ConsolePageId;
  items: readonly SwitchItem[];
  ariaLabel: string;
  /** In-page tab segments (two of them) drawn before the link segments. */
  tabs?: ReactNode;
  /** Desk screens keep the 44px segments on every pointer (the 36px slim segment is only for the other screens). */
  roomy?: boolean;
  /** The row of a screen that has not loaded yet (ConsoleRouteTabs): drawn in place, not reachable by pointer, keyboard or assistive tech. */
  inert?: boolean;
}) {
  const shown = items.filter((item) => item.pageId === current || item.show !== false);
  if (shown.length + (tabs ? 2 : 0) < 2) return null;
  return (
    <nav className={styles.switch} aria-label={ariaLabel} data-console-view-switch="" data-roomy={roomy ? "true" : undefined} inert={inert} aria-hidden={inert ? "true" : undefined}>
      <div className={styles.track}>
        {tabs ?? null}
        {shown.map((item) => {
          const href = item.href ?? consolePageHref(item.pageId, eventId);
          if (!href) return null;
          const selected = item.pageId === current && !item.href;
          return (
            <Link key={item.label} href={href} className={styles.segment} data-selected={selected ? "true" : undefined}
              aria-current={selected ? "page" : undefined}>{item.label}</Link>
          );
        })}
      </div>
    </nav>
  );
}

/**
 * The same underline tab row for a screen's own work tabs (팀·권한 구성원 | 행사별 권한 | 연동·활동, and the screens
 * that adopt the one tab rule): a plain frame for `ConsoleSectionNav mode="tabs" variant="switch"`, so every
 * screen-level tab in the console shares one shape, height and hairline.
 */
export function ConsoleWorkTabs({ ariaLabel, children }: { ariaLabel: string; children: ReactNode }) {
  return (
    <nav className={styles.switch} aria-label={ariaLabel} data-console-view-switch="">
      <div className={styles.track}>{children}</div>
    </nav>
  );
}

/** 행사 페이지: what the attendee page says | how it looks | the application form the attendee fills. */
export function EventPageSwitch({ eventId, current, inert }: { eventId: string; current: "content" | "attendeePage" | "form"; inert?: boolean }) {
  return (
    <ConsoleViewSwitch eventId={eventId} current={current} ariaLabel="행사 페이지 화면" inert={inert}
      items={[{ pageId: "content", label: "안내 내용" }, { pageId: "attendeePage", label: "화면 디자인" }, { pageId: "form", label: "신청 양식" }]} />
  );
}

/** 참가자: the roster | how applications are received (접수 열기·닫기, 확정 방식, 정원). */
export function ParticipantsViewSwitch({ eventId, current, inert }: { eventId: string; current: "participants" | "participantRegistration"; inert?: boolean }) {
  return (
    <ConsoleViewSwitch eventId={eventId} current={current} ariaLabel="참가자 화면" inert={inert}
      items={[{ pageId: "participants", label: "명단" }, { pageId: "participantRegistration", label: "신청 및 접수" }]} />
  );
}

/** 결과 보고서: event close | the report | evidence photos | period analysis. `tabs` replaces the first two links on the report screen. */
export function ReportViewSwitch({ eventId, current, tabs, inert }: { eventId: string; current: "reports" | "photos" | "analysis"; tabs?: ReactNode; inert?: boolean }) {
  const { canManageEvidencePhotos } = useContext(ConsoleViewContext);
  return (
    <ConsoleViewSwitch eventId={eventId} current={current} ariaLabel="결과 보고서 화면" tabs={tabs} inert={inert}
      items={[
        // The two report-screen tabs stand in for these two links; on 현장 사진·기간 분석 (and while the report loads) they are links.
        ...(tabs ? [] : [{ pageId: "reports" as const, label: "행사 마감", href: eventCloseHref(eventId) }, { pageId: "reports" as const, label: "보고서" }]),
        { pageId: "photos", label: "현장 사진", show: canManageEvidencePhotos !== false },
        { pageId: "analysis", label: "기간 분석" },
      ]} />
  );
}

/** 현장 관리: entry, desks and booths | prize handout. Drawn only when 경품 is on for the event. */
export function OnsiteViewSwitch({ eventId, current, inert }: { eventId: string; current: "operations" | "rewards"; inert?: boolean }) {
  const { eventFeatures } = useContext(ConsoleViewContext);
  return (
    <ConsoleViewSwitch eventId={eventId} current={current} ariaLabel="현장 관리 화면" roomy inert={inert}
      items={[
        { pageId: "operations", label: "입퇴장·데스크" },
        { pageId: "rewards", label: "경품", show: eventFeatures === null || eventFeatures.includes("reward") },
      ]} />
  );
}

/**
 * In-screen work tabs (행사 설정, 참여 프로그램, 메시지) that only exist once their workspace has mounted: the labels the workspace
 * draws for them, so the row can be held in its final place first. Keep them equal to the workspaces' own tab items
 * (tests/web-first-entry-header.test.cjs reads both).
 */
const PENDING_WORK_TABS: Partial<Record<ConsolePageId, { ariaLabel: string; labels: readonly string[] }>> = {
  settings: { ariaLabel: "행사 설정 화면", labels: ["기본 정보", "운영 기능", "진행 단계"] },
  programs: { ariaLabel: "참여 프로그램 화면", labels: ["전체 프로그램", "응답·검토"] },
  messages: { ariaLabel: "메시지 화면", labels: ["발송 내역", "예약 발송", "자동 안내", "템플릿"] },
};

/**
 * The tab row an address is going to show, for the skeleton drawn while the account and the screen are still unknown (W2,
 * V12/V38): same segments, same place as the screen's own loading and ready states. What the account may use is not known yet,
 * so a segment that depends on it is drawn (see ConsoleViewContext) and the whole row is inert.
 */
export function ConsoleRouteTabs({ pageId, eventId }: { pageId: ConsolePageId; eventId: string }): ReactNode {
  switch (pageId) {
    case "participants":
    case "participantRegistration":
      return <ParticipantsViewSwitch eventId={eventId} current={pageId} inert />;
    case "content":
    case "attendeePage":
    case "form":
      return <EventPageSwitch eventId={eventId} current={pageId} inert />;
    case "operations":
    case "rewards":
      return <OnsiteViewSwitch eventId={eventId} current={pageId} inert />;
    case "reports":
    case "photos":
    case "analysis":
      return <ReportViewSwitch eventId={eventId} current={pageId} inert />;
    default: {
      const work = PENDING_WORK_TABS[pageId];
      if (!work) return null;
      return (
        <nav className={styles.switch} aria-label={work.ariaLabel} data-console-view-switch="" inert aria-hidden="true">
          <div className={styles.track}>
            <div className={styles.tabs}>
              {work.labels.map((label, index) => (
                <span key={label} className={styles.segment} data-selected={index === 0 ? "true" : undefined}>{label}</span>
              ))}
            </div>
          </div>
        </nav>
      );
    }
  }
}

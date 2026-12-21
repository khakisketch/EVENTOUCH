"use client";

/*
 * ConsoleViewSwitch: the switch of the screens that share one menu row (v1.2, owner 2026-12-17; first drawn 2026-12-01, underline
 * tabs since 2026-12-02, V3.3 V9: screen-level work tabs are underline tabs, list filters stay capsules). The event menu is the
 * proposal's sidebar (EVENT_MENU_GROUPS), so a switch exists only where a row holds more than one screen, in the header's switch
 * slot (ConsolePage titleSwitch), first in the top row and before the state chip, also while the screen loads or fails:
 *   참가자 현황          현황 | 기간 분석                         (/, /analysis)
 *   럭키드로우           추첨 목록 | 무대 진행 | 경품 지급        (/programs/draw, /draws, /rewards)
 *   투표/설문            투표 목록 | 순위 투표                    (/programs/poll, /draws/vote)
 *   참가자 양식 설정      신청 양식 | 참가 접수                    (/form, /participants/registration)
 *   결과 보고서          행사 마감 | 보고서 (보고서 화면 안의 탭)    (/reports)
 * 결과 보고서의 두 칸은 보고서 화면 안의 탭이라 `tabs`로 받는 한 줄이다 (ConsoleSectionNav variant="switch", 방향키·aria-selected·주소
 * 조각은 그쪽이 맡는다). 보고서 화면이 아직 불러오는 중이거나 실패했을 때는 두 칸이 링크로 남는다.
 * Each other segment is a plain same-tab link to a screen that keeps its own route, so the console draft guard still asks before an
 * unsaved screen is left and Tab/Enter reach every segment. The current screen is `aria-current="page"`. A segment for a screen the
 * operator cannot use (무대 진행 without 추첨, 경품 off) is not drawn, and a switch with one segment draws nothing. It reads the shell's
 * event features and photo permission from `ConsoleViewContext`.
 * `ConsoleRouteTabs` draws the same row for an address before its screen (or the account) is known (W2, 2026-12-02): inert, so
 * nothing in it can be pressed until the real screen takes over in the same place.
 */
import Link from "next/link";
import { createContext, Fragment, useContext, type ReactNode } from "react";
import { consolePageHref, type ConsolePageId } from "../console-navigation";
import NavLinkPending from "../NavLinkPending";
import { MESSAGE_TEMPLATE_WORK_TABS, SETTINGS_WORK_TABS, type WorkTabsSpec } from "./console-work-tabs";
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

/** `href` overrides the page address for a segment that opens a part of a page (never the current screen). */
type SwitchItem = { pageId: ConsolePageId; label: string; show?: boolean; href?: string };

function ConsoleViewSwitch({ eventId, current, items, ariaLabel, tabs, roomy, inert, hideOnPhone }: {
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
  /** Phones (≤480px) leave the row out: the screen offers its second part as a link in the body instead (the 320px first screen is short). */
  hideOnPhone?: boolean;
}) {
  const shown = items.filter((item) => item.pageId === current || item.show !== false);
  if (shown.length + (tabs ? 2 : 0) < 2) return null;
  return (
    <nav className={styles.switch} aria-label={ariaLabel} data-console-view-switch="" data-roomy={roomy ? "true" : undefined} data-phone-hidden={hideOnPhone ? "true" : undefined} inert={inert} aria-hidden={inert ? "true" : undefined}>
      <div className={styles.track}>
        {tabs ?? null}
        {shown.map((item) => {
          const href = item.href ?? consolePageHref(item.pageId, eventId);
          if (!href) return null;
          const selected = item.pageId === current && !item.href;
          return (
            <Link key={item.label} href={href} className={styles.segment} data-selected={selected ? "true" : undefined}
              aria-current={selected ? "page" : undefined} tabIndex={inert ? -1 : undefined}>{item.label}{inert ? null : <NavLinkPending edge />}</Link>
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

/**
 * 참가자 양식 설정 (v1.2): 신청 양식 | 참가 접수. The two screens are one menu row; 참가 접수 (접수 열기·닫기, 확정 방식, 정원)
 * has no row of its own in the proposal's sidebar, so it is this row's second tab.
 */
export function FormViewSwitch({ eventId, current, inert }: { eventId: string; current: "form" | "participantRegistration"; inert?: boolean }) {
  return (
    <ConsoleViewSwitch eventId={eventId} current={current} ariaLabel="참가자 양식 설정 화면" inert={inert}
      items={[{ pageId: "form", label: "신청 양식" }, { pageId: "participantRegistration", label: "참가 접수" }]} />
  );
}

/** 참가자 현황 (v1.2): 현황 | 기간 분석. 기간 분석 has no row in the proposal's sidebar, so it is the dashboard's second tab. */
export function OverviewViewSwitch({ eventId, current, inert }: { eventId: string; current: "overview" | "analysis"; inert?: boolean }) {
  return (
    <ConsoleViewSwitch eventId={eventId} current={current} ariaLabel="행사 홈 화면" inert={inert} hideOnPhone={current === "overview"}
      items={[{ pageId: "overview", label: "현황" }, { pageId: "analysis", label: "기간 분석" }]} />
  );
}

/**
 * 결과 보고서: 행사 마감 | 보고서. On the report screen the two are its own in-page tabs (`tabs`, ConsoleSectionNav
 * variant="switch": arrow keys, aria-selected and the address fragment are theirs). While the report loads or fails, the same two
 * segments stand as links so the row keeps its place. 현장 사진 관리 is its own menu row and 기간 분석 a tab of 참가자 현황.
 */
export function ReportViewSwitch({ eventId, current, tabs, inert }: { eventId: string; current: "reports"; tabs?: ReactNode; inert?: boolean }) {
  return (
    <ConsoleViewSwitch eventId={eventId} current={current} ariaLabel="결과 보고서 화면" tabs={tabs} inert={inert}
      items={tabs ? [] : [
        { pageId: "reports", label: "행사 마감", href: `${consolePageHref("reports", eventId) ?? ""}#event-close` },
        { pageId: "reports", label: "보고서" },
      ]} />
  );
}

/** 럭키드로우: 추첨 목록 | 경품 추첨 | 모바일 룰렛 | 럭키 번호 | 경품 지급 (one screen each, 2026-12-22); 경품 지급 appears while the 경품 feature is on. */
export function LuckyDrawViewSwitch({ eventId, current, inert }: { eventId: string; current: "programsDraw" | "draws" | "drawsRoulette" | "drawsLucky" | "rewards"; inert?: boolean }) {
  const { eventFeatures } = useContext(ConsoleViewContext);
  return (
    <ConsoleViewSwitch eventId={eventId} current={current} ariaLabel="럭키드로우 화면" inert={inert}
      items={[
        { pageId: "programsDraw", label: "럭키드로우 목록", show: eventFeatures === null || eventFeatures.includes("draw") },
        { pageId: "draws", label: "경품 추첨", show: eventFeatures === null || eventFeatures.includes("draw") },
        { pageId: "drawsRoulette", label: "모바일 룰렛", show: eventFeatures === null || eventFeatures.includes("draw") },
        { pageId: "drawsLucky", label: "럭키 번호", show: eventFeatures === null || eventFeatures.includes("draw") },
        { pageId: "rewards", label: "경품 지급", show: eventFeatures === null || eventFeatures.includes("reward") },
      ]} />
  );
}

/** 투표/설문 (v1.2): 투표 목록 | 순위 투표. 순위 투표 is the rank vote of the draws screen. */
export function PollViewSwitch({ eventId, current, inert }: { eventId: string; current: "programsPoll" | "drawsVote"; inert?: boolean }) {
  return (
    <ConsoleViewSwitch eventId={eventId} current={current} ariaLabel="투표/설문 화면" inert={inert}
      items={[{ pageId: "programsPoll", label: "투표 목록" }, { pageId: "drawsVote", label: "팀 투표" }]} />
  );
}

/**
 * The tab row of the screen a menu row lights, by page: 럭키드로우, 투표/설문, 참가자 양식 설정, 참가자 현황 and 결과 보고서 hold more than
 * one screen, so each draws its switch in the header's one `titleSwitch` slot, loading and failed states included.
 */
export function pageViewSwitch(pageId: ConsolePageId, eventId: string, inert?: boolean): ReactNode {
  switch (pageId) {
    case "programsDraw":
    case "draws":
    case "drawsRoulette":
    case "drawsLucky":
    case "rewards":
      return <LuckyDrawViewSwitch eventId={eventId} current={pageId} inert={inert} />;
    case "programsPoll":
    case "drawsVote":
      return <PollViewSwitch eventId={eventId} current={pageId} inert={inert} />;
    case "form":
    case "participantRegistration":
      return <FormViewSwitch eventId={eventId} current={pageId} inert={inert} />;
    case "overview":
    case "analysis":
      return <OverviewViewSwitch eventId={eventId} current={pageId} inert={inert} />;
    case "reports":
      return <ReportViewSwitch eventId={eventId} current={pageId} inert={inert} />;
    default:
      return null;
  }
}

/** In-screen work tabs (행사 설정, 참여 프로그램, 메시지) held in place ahead of their workspace; the definitions are shared with it. */
const PENDING_WORK_TABS: Partial<Record<ConsolePageId, WorkTabsSpec>> = {
  settings: SETTINGS_WORK_TABS,
  messageTemplates: MESSAGE_TEMPLATE_WORK_TABS,
};

/**
 * The tab row an address is going to show, for the skeleton drawn while the account and the screen are still unknown (W2,
 * V12/V38): same segments, same place as the screen's own loading and ready states. What the account may use is not known yet,
 * so a segment that depends on it is drawn (see ConsoleViewContext) and the whole row is inert. The compose screen is not a
 * tabbed screen: its skeleton keeps its header at its final place but draws no tab row.
 */
export function ConsoleRouteTabs({ pageId, eventId }: { pageId: ConsolePageId; eventId: string }): ReactNode {
  if (pageId === "messageCompose") return null;
  const bundle = pageViewSwitch(pageId, eventId, true);
  if (bundle) return bundle;
  const work = PENDING_WORK_TABS[pageId];
  if (!work) return null;
  return (
    <nav className={styles.switch} aria-label={work.ariaLabel} data-console-view-switch="" inert aria-hidden="true">
      <div className={styles.track}>
        <div className={styles.tabs}>
          {work.tabs.map((tab, index) => (
            <span key={tab.id} className={styles.segment} data-selected={index === 0 ? "true" : undefined}>{tab.label}</span>
          ))}
        </div>
      </div>
    </nav>
  );
}

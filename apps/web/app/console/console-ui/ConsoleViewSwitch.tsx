"use client";

/*
 * ConsoleViewSwitch — the two- or four-way switch of a rail item's screens
 * (reopened 2026-12-01, owner: MVP 운영 단순화, 메뉴 8개; drawn as underline tabs since 2026-12-02, V3.3 V9:
 * screen-level work tabs are underline tabs, list filters stay capsules). A rail item that holds more than one
 * screen shows the same switch on each of them, in the same place: the header's switch slot
 * (ConsolePage titleSwitch), first in the top row and before the state chip, also while the screen loads or fails
 * (reopened 2026-12-01, owner: 공통 부분 일관성):
 *   행사 페이지   안내 내용 | 화면 디자인 | 신청 양식  (/content, /page, /form)
 *   참가자        명단 | 참가 접수                (/participants, /participants/registration)
 *   결과 보고서   행사 마감 | 보고서 | 현장 사진 | 기간 분석  (/reports 안의 두 칸 + /photos, /analysis)
 *   행사 운영     접수·입장 | 프로그램 | 부스 | 경품 지급  (/operations, /programs, /booths, /rewards)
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
import { createContext, Fragment, useContext, type ReactNode } from "react";
import { consolePageHref, PROGRAM_TAB_FEATURES, type ConsolePageId } from "../console-navigation";
import NavLinkPending from "../NavLinkPending";
import { MESSAGE_WORK_TABS, PROGRAMS_WORK_TABS, SETTINGS_WORK_TABS, type WorkTabsSpec } from "./console-work-tabs";
import styles from "./console-view-switch.module.css";
import { CalendarIcon, MapPinIcon, MegaphoneIcon } from "../admin-icons";
import { DocumentIcon, PencilIcon } from "./ConsoleIcons";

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

export const ConsoleViewContext = createContext<ConsoleViewContextValue>({ eventFeatures: null, canManageEvidencePhotos: null, eventName: null, staffViewer: null });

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

export type EventContentTab = "notice" | "program" | "venue";
const CONTENT_PAGE_ANCHORS: Record<EventContentTab, string> = { notice: "#content-notices", program: "#content-program", venue: "#content-venue" };

/** One editing index across the three existing routes; content tabs stay mounted. */
export function EventPageSwitch({ eventId, current, contentTab = "notice", onContentTab, counts, dirtyTabs, inert }: {
  eventId: string;
  current: "content" | "attendeePage" | "form";
  contentTab?: EventContentTab;
  onContentTab?: (tab: EventContentTab) => void;
  counts?: Partial<Record<EventContentTab, number>>;
  dirtyTabs?: Partial<Record<EventContentTab, boolean>>;
  inert?: boolean;
}) {
  const contentHref = consolePageHref("content", eventId)!;
  const entries = [
    { id: "home", label: "홈", href: consolePageHref("attendeePage", eventId)!, icon: <PencilIcon />, selected: current === "attendeePage" },
    ...(["notice", "program", "venue"] as const).map((id) => ({ id, label: { notice: "공지", program: "일정", venue: "장소" }[id], href: contentHref + CONTENT_PAGE_ANCHORS[id], icon: id === "notice" ? <MegaphoneIcon /> : id === "program" ? <CalendarIcon /> : <MapPinIcon />, selected: current === "content" && contentTab === id })),
    { id: "form", label: "신청 양식", href: consolePageHref("form", eventId)!, icon: <DocumentIcon />, selected: current === "form" },
  ];
  return <nav className={styles.eventIndex} aria-label="편집할 페이지" inert={inert} aria-hidden={inert ? true : undefined}>
    <span className={styles.indexGroup}>행사 안내</span>
    {entries.map((item) => {
      const content = item.id === "notice" || item.id === "program" || item.id === "venue" ? item.id : null;
      const children = <>{item.icon}<span>{item.label}</span>{content && dirtyTabs?.[content] ? <span className={styles.indexDirty} aria-label="저장하지 않은 변경" /> : content && counts?.[content] !== undefined ? <span className={styles.indexCount}>{counts[content]}</span> : null}</>;
      const props = { className: styles.indexEntry, "aria-current": item.selected ? "page" as const : undefined, id: content ? `content-tab-${content}` : undefined };
      const entry = current === "content" && onContentTab && content
        ? <button {...props} type="button" onClick={() => onContentTab(content)}>{children}</button>
        : <Link {...props} href={item.href} tabIndex={inert ? -1 : undefined}>{children}{inert ? null : <NavLinkPending edge />}</Link>;
      return <Fragment key={item.id}>{item.id === "form" ? <span className={styles.indexGroup}>참가 신청</span> : null}{entry}</Fragment>;
    })}
  </nav>;
}

/** 참가자: the roster | how applications are received (접수 열기·닫기, 확정 방식, 정원). */
export function ParticipantsViewSwitch({ eventId, current, inert }: { eventId: string; current: "participants" | "participantRegistration"; inert?: boolean }) {
  return (
    <ConsoleViewSwitch eventId={eventId} current={current} ariaLabel="참가자 화면" inert={inert}
      items={[{ pageId: "participants", label: "명단" }, { pageId: "participantRegistration", label: "참가 접수" }]} />
  );
}

/** 결과 보고서: event close | the report | evidence photos | period analysis. `tabs` replaces the first two links on the report screen. */
export function ReportViewSwitch({ eventId, current, tabs, inert }: { eventId: string; current: "reports" | "photos" | "analysis"; tabs?: ReactNode; inert?: boolean }) {
  const { canManageEvidencePhotos } = useContext(ConsoleViewContext);
  return (
    <ConsoleViewSwitch eventId={eventId} current={current} ariaLabel="결과 보고서 화면" tabs={tabs} inert={inert}
      items={[
        // The two report-screen tabs stand in for these two links; on 현장 사진·기간 분석 (and while the report loads) they are links.
        ...(tabs ? [] : [{ pageId: "reports" as const, label: "보고서" }]),
        { pageId: "photos", label: "현장 사진", show: canManageEvidencePhotos !== false },
        { pageId: "analysis", label: "기간 분석" },
      ]} />
  );
}

/**
 * 행사 운영 (X1·X2, 2026-12-08): 접수·입장 | 프로그램 | 부스 | 경품 지급. Each tab is judged by its own feature, so a booth-only or
 * reward-only event never gets a tab that leads to another screen: 프로그램 by the participation features, 부스 by `stamp`,
 * 경품 지급 by `reward`. The screen being shown always keeps its own tab (a direct address to a feature that is off still reads
 * its safe notice under a matching tab).
 */
export function OnsiteViewSwitch({ eventId, current, inert }: { eventId: string; current: "operations" | "programs" | "booths" | "rewards"; inert?: boolean }) {
  const { eventFeatures } = useContext(ConsoleViewContext);
  return (
    <ConsoleViewSwitch eventId={eventId} current={current} ariaLabel="행사 운영 화면" roomy inert={inert}
      items={[
        { pageId: "operations", label: "접수·입장" },
        { pageId: "programs", label: "프로그램", show: eventFeatures === null || eventFeatures.some(feature => PROGRAM_TAB_FEATURES.includes(feature)) },
        { pageId: "booths", label: "부스", show: eventFeatures === null || eventFeatures.includes("stamp") },
        { pageId: "rewards", label: "경품 지급", show: eventFeatures === null || eventFeatures.includes("reward") },
      ]} />
  );
}

/** HD5: 계정 역할을 아직 모를 때 접수·입장 탭 줄이 있을 자리만 지킨다(글자 없음). 스태프에게 다른 현장 탭이 비치지 않고, 운영자는 역할을 읽은 뒤 같은 자리에 탭을 본다. */
export function OnsiteViewSwitchPlaceholder() {
  return (
    <nav className={styles.switch} data-console-view-switch="" data-roomy="true" data-switch-placeholder="" inert aria-hidden="true">
      <div className={styles.track}><span className={styles.segment}>&nbsp;</span></div>
    </nav>
  );
}

/** In-screen work tabs (행사 설정, 참여 프로그램, 메시지) held in place ahead of their workspace; the definitions are shared with it. */
const PENDING_WORK_TABS: Partial<Record<ConsolePageId, WorkTabsSpec>> = {
  settings: SETTINGS_WORK_TABS,
  programs: PROGRAMS_WORK_TABS,
  messages: MESSAGE_WORK_TABS,
};

/**
 * The tab row an address is going to show, for the skeleton drawn while the account and the screen are still unknown (W2,
 * V12/V38): same segments, same place as the screen's own loading and ready states. What the account may use is not known yet,
 * so a segment that depends on it is drawn (see ConsoleViewContext) and the whole row is inert. The compose screen is not a
 * tabbed screen: its skeleton keeps its header at its final place but draws no tab row.
 */
export function ConsoleRouteTabs({ pageId, eventId }: { pageId: ConsolePageId; eventId: string }): ReactNode {
  if (pageId === "messageCompose") return null;
  switch (pageId) {
    case "participants":
    case "participantRegistration":
      return <ParticipantsViewSwitch eventId={eventId} current={pageId} inert />;
    case "content":
    case "attendeePage":
    case "form":
      return null; // 행사 페이지 uses the body index instead.
    case "operations":
    case "programs":
    case "booths":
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
              {work.tabs.map((tab, index) => (
                <span key={tab.id} className={styles.segment} data-selected={index === 0 ? "true" : undefined}>{tab.label}</span>
              ))}
            </div>
          </div>
        </nav>
      );
    }
  }
}

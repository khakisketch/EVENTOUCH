import { VStack } from "@astryxdesign/core/VStack";
import { Suspense, type ReactNode } from "react";
import { CONSOLE_PAGES, LIVE_BOARD_SETTING_PAGE_IDS, MENU_USE_FEATURE, consolePageDescription, railPageFor, type ConsolePageId } from "../console-navigation";
import ConsolePageHeader, { type ConsolePageBack } from "./ConsolePageHeader";
import styles from "./console-ui.module.css";
import EventCloseReturn from "./EventCloseReturn";
import FeatureUseSwitch from "./FeatureUseSwitch";
import { SectionTabsSlot } from "./SectionTabs";
import type { CloseSnapshot } from "../console-event-close";

type ConsolePageProps = {
  pageId: ConsolePageId;
  /** A nested task may keep its parent menu active while naming its own page. */
  title?: string;
  /** Replaces the menu-parent description line (the overview reads the event's date, time and place there). */
  description?: ReactNode;
  /** False when the title is the event name itself (the overview): phones draw no separate event-name line above it. */
  eventLine?: boolean;
  eventId?: string;
  eventName?: string;
  /** "Entered" screens (명단 가져오기 · 추첨·투표) name the screen they came from with one link above the title. */
  back?: ConsolePageBack;
  /** Shared header state; pass-through to the header badges slot. */
  badges?: ReactNode;
  /** Page-level actions such as creation; contextual writes stay with their task. */
  headerActions?: ReactNode;
  /** One small state control (chip), right beside the title. */
  titleAddon?: ReactNode;
  /** The screen's underline tabs (bundle switch or work tabs): one slot under the description, the same place on every screen of the bundle. */
  titleSwitch?: ReactNode;
  toolbar?: ReactNode;
  feedback?: ReactNode;
  sectionNav?: ReactNode;
  /** Optional local task index beside the page body on wide screens. */
  sectionLayout?: "stack" | "sidebar";
  children: ReactNode;
  className?: string;
  closeSnapshot?: CloseSnapshot;
  closeNoticeStatus?: string;
  closeArchiveControl?: ReactNode;
  closeArchiveOpen?: boolean;
};

/** "Entered" screens (no menu row, no tab) keep a hairline under their back link and title; 현장 모드 as before. 무대 진행 and 순위 투표 are tabs since v1.2. */
const ENTERED_PAGE_IDS: readonly ConsolePageId[] = ["participantImport", "live"];

/** The event-close linear flow knows the screens by their old names: the v1.2 menu rows are those screens at thin addresses. */
function closePageFor(pageId: ConsolePageId): string {
  if (pageId === "participantRegistration") return "registration";
  if (pageId === "participantOnsite") return "participants";
  if (pageId === "drawsVote" || pageId === "drawsRoulette" || pageId === "drawsLucky") return "draws";
  if (pageId === "messageTemplates" || pageId === "messageScheduled") return "messages";
  if (pageId.startsWith("programs")) return "programs";
  return pageId;
}

/**
 * Phones draw a header's one action on the title row's right (W10, 2026-12-02). These screens carry several header buttons
 * (게시 검토 + 공지 작성, 초안 저장 + 더 보기 + 게시 검토, 새로고침 + 게시 검토 + 프로그램 만들기) that no existing 더 보기 menu can take, so
 * they keep the buttons as one line under the description. The 행사 페이지 screens share a bundle (one tab y), so 신청 양식 follows
 * its siblings; the same ids get the room for the publish-state chip while loading (ConsoleRouteSkeleton imports this list).
 */
export const ACTIONS_BELOW_PAGE_IDS: readonly ConsolePageId[] = [
  "content", "contentProgram", "contentVenue", "attendeePage", "form", "reports",
  "programs", "programsDraw", "programsPoll", "programsQuiz", "programsQa", "programsSurvey", "programsPhoto", "programsBoard", "screensStatus",
];

/**
 * Shared menu-page frame: one title from the registry, one body rhythm.
 * Domain bodies differ inside; the chrome around them does not.
 *
 * Reopened 2026-12-02 (owner: V3.3 반영): every screen draws its title (h1), one muted description line per
 * menu parent, the right-side actions and the underline tabs. Ordinary menu pages omit breadcrumbs.
 * W21: entered subtasks show a desktop breadcrumb or a phone back control beside the title.
 * Phones keep the plain event name above the title (no date line anywhere).
 *
 * Hook-free: title and href resolution are pure registry lookups.
 */
// console-ui.module.css W49: 이 화면들의 머리 행동은 화면 아래에 붙는 막대다.

export default function ConsolePage({
  pageId,
  title,
  description: descriptionOverride,
  eventLine,
  eventId,
  eventName,
  back: backProp,
  badges,
  headerActions,
  titleAddon,
  titleSwitch,
  toolbar,
  feedback,
  sectionNav,
  sectionLayout = "stack",
  children,
  className,
  closeSnapshot,
  closeNoticeStatus,
  closeArchiveControl,
  closeArchiveOpen,
}: ConsolePageProps) {
  const page = CONSOLE_PAGES[pageId];
  // 라이브 이벤트 현황의 설정 화면(2026-12-22)은 현황에서 들어오는 화면이다: 위에 「라이브 이벤트 현황」 돌아가기.
  const boardHref = !backProp && LIVE_BOARD_SETTING_PAGE_IDS.includes(pageId) && eventId ? `/console/events/${encodeURIComponent(eventId)}/live-board` : undefined;
  const back = boardHref ? { href: boardHref, label: CONSOLE_PAGES.liveBoard.label } : backProp;
  const entered = ENTERED_PAGE_IDS.includes(pageId) || Boolean(back);
  // A bundle shows one title on every screen of it: the name of the menu row that holds the screen (경품 → 행사 운영,
  // 현장 사진·기간 분석 → 결과 보고서). Entered screens name themselves.
  const headingTitle = entered ? page.title : CONSOLE_PAGES[railPageFor(pageId)].title;
  // A nested task naming its own page (title) or an entered screen (back link) has no menu-parent description.
  const description = entered || title ? undefined : consolePageDescription(pageId);
  const trimmedName = page.scope === "event" && eventId?.trim() ? eventName?.trim() || undefined : undefined;

  const classNames = [styles.page, className].filter(Boolean).join(" ");

  return (
    <VStack gap={5} className={classNames} data-console-page={pageId}>
      <ConsolePageHeader
        title={title ?? headingTitle}
        eventName={trimmedName}
        // Phones: an event screen keeps the event-name line while the name is still loading, so the title and tabs do not jump.
        reserveEventLine={page.scope === "event" && Boolean(eventId?.trim())}
        description={descriptionOverride ?? description}
        eventLine={eventLine}
        back={back}
        badges={badges}
        // 「참가자 화면 보기」「대형 화면 보기」는 위 바로 옮겼다(2026-12-21): 머리 오른쪽에는 그 화면의 주 동작만 둔다.
        actions={headerActions}
        titleAddon={titleAddon}
        titleSwitch={titleSwitch}
        entered={entered}
        actionsBelow={ACTIONS_BELOW_PAGE_IDS.includes(pageId)}
      />
      {page.scope === "event" && eventId?.trim() ? <SectionTabsSlot /> : null}
      {eventId && ["settings", "participants", "participantOnsite", "participantRegistration", "programs", "programsDraw", "programsPoll", "programsQuiz", "programsQa", "programsSurvey", "programsPhoto", "programsBoard", "draws", "drawsVote", "drawsRoulette", "drawsLucky", "messages", "messageTemplates", "messageScheduled", "messageCompose"].includes(pageId) ? (
        <Suspense fallback={null}><EventCloseReturn eventId={eventId} pageId={closePageFor(pageId)} snapshot={closeSnapshot} noticeStatus={closeNoticeStatus} archiveControl={closeArchiveControl} archiveOpen={closeArchiveOpen} /></Suspense>
      ) : null}
      {eventId && !title && MENU_USE_FEATURE[pageId] ? <FeatureUseSwitch eventId={eventId} pageId={pageId} /> : null}
      {toolbar ?? null}
      {feedback ?? null}
      {sectionLayout === "sidebar" ? (
        <div className={styles.pageWithIndex}>
          {sectionNav ?? null}
          <div className={styles.pageFlow}>{children}</div>
        </div>
      ) : (
        <>
          {sectionNav ?? null}
          <div className={styles.pageFlow}>{children}</div>
        </>
      )}
    </VStack>
  );
}

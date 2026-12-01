import { VStack } from "@astryxdesign/core/VStack";
import { Suspense, type ReactNode } from "react";
import { CONSOLE_PAGES, type ConsolePageId } from "../console-navigation";
import ConsolePageHeader, { type ConsolePageBack } from "./ConsolePageHeader";
import styles from "./console-ui.module.css";
import EventCloseReturn from "./EventCloseReturn";
import type { CloseSnapshot } from "../console-event-close";

type ConsolePageProps = {
  pageId: ConsolePageId;
  /** A nested task may keep its parent menu active while naming its own page. */
  title?: string;
  eventId?: string;
  eventName?: string;
  /** "Entered" screens (명단 가져오기 · 추첨·투표 · 신청 항목) name the screen they came from with one link above the title. */
  back?: ConsolePageBack;
  /** Shared header state (stage/intake/D-day); pass-through to the header badges slot. */
  badges?: ReactNode;
  /** Page-level actions such as creation; contextual writes stay with their task. */
  headerActions?: ReactNode;
  /** One small state control (chip): beside the title, or after the view switch when the screen has one. */
  titleAddon?: ReactNode;
  /** The screen-bundle view switch: one slot in the header, the same place on every screen of the bundle. */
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

/** Screens without a menu item or switch tab of their own keep a visible title: entered ones with a back link, 현장 모드 as before. */
const ENTERED_PAGE_IDS: readonly ConsolePageId[] = ["participantImport", "draws", "live"];

/**
 * Shared menu-page frame: one title from the registry, one body rhythm.
 * Domain bodies differ inside; the chrome around them does not.
 *
 * Event pages render no breadcrumb row: on wide screens the rail already
 * names the event and links to its overview. Phones collapse the rail, so
 * the header keeps the plain event name under the title there (no date line anywhere).
 *
 * Hook-free: title and href resolution are pure registry lookups.
 */
export default function ConsolePage({
  pageId,
  title,
  eventId,
  eventName,
  back,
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
  // On wide screens the rail or the view switch names every screen except the "entered" ones, so their title is
  // hidden (CSS) and the header is one top row: state chip and view switch left, buttons right.
  const railNamed = !title && !ENTERED_PAGE_IDS.includes(pageId);
  const trimmedName = page.scope === "event" && eventId?.trim() ? eventName?.trim() || undefined : undefined;

  const classNames = [styles.page, className].filter(Boolean).join(" ");

  return (
    <VStack gap={5} className={classNames} data-console-page={pageId}>
      <ConsolePageHeader
        title={title ?? page.title}
        eventName={trimmedName}
        back={back}
        badges={badges}
        actions={headerActions}
        titleAddon={titleAddon}
        titleSwitch={titleSwitch}
        railNamed={railNamed}
      />
      {eventId && ["settings", "participants", "programs", "draws", "messages"].includes(pageId) ? (
        <Suspense fallback={null}><EventCloseReturn eventId={eventId} pageId={pageId} snapshot={closeSnapshot} noticeStatus={closeNoticeStatus} archiveControl={closeArchiveControl} archiveOpen={closeArchiveOpen} /></Suspense>
      ) : null}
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

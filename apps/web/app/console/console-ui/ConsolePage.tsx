import { VStack } from "@astryxdesign/core/VStack";
import { Suspense, type ReactNode } from "react";
import { CONSOLE_PAGES, RAIL_HIDDEN_PAGE_IDS, type ConsolePageId } from "../console-navigation";
import ConsolePageHeader from "./ConsolePageHeader";
import styles from "./console-ui.module.css";
import EventCloseReturn from "./EventCloseReturn";
import type { CloseSnapshot } from "../console-event-close";

type ConsolePageProps = {
  pageId: ConsolePageId;
  /** A nested task may keep its parent menu active while naming its own page. */
  title?: string;
  eventId?: string;
  eventName?: string;
  meta?: ReactNode;
  /** Shared header state (stage/intake/D-day); pass-through to the header badges slot. */
  badges?: ReactNode;
  /** Page-level actions such as creation; contextual writes stay with their task. */
  headerActions?: ReactNode;
  /** One small state control right beside the title. */
  titleAddon?: ReactNode;
  /** A view switch drawn in the title row (keeps the title visible on wide screens like a chip does). */
  titleSwitch?: ReactNode;
  /** A frame element that belongs under the title, before the page body. */
  afterHeader?: ReactNode;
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

/**
 * Shared menu-page frame: one title from the registry, one body rhythm.
 * Domain bodies differ inside; the chrome around them does not.
 *
 * Event pages render no breadcrumb row: on wide screens the rail already
 * names the event and links to its overview. Phones collapse the rail, so
 * the header keeps the plain event name in front of its meta line there.
 *
 * Hook-free: title and href resolution are pure registry lookups.
 */
export default function ConsolePage({
  pageId,
  title,
  eventId,
  eventName,
  meta,
  badges,
  headerActions,
  titleAddon,
  titleSwitch,
  afterHeader,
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
  // A page that is a rail item and keeps its registry title is named by the rail on wide screens: its title row and
  // date line are hidden there (CSS), leaving only badges and actions. Nested pages and pages with a title chip keep theirs.
  const railNamed = !title && !titleAddon && !titleSwitch && !RAIL_HIDDEN_PAGE_IDS.includes(pageId);
  const trimmedName = page.scope === "event" && eventId?.trim() ? eventName?.trim() || undefined : undefined;

  const classNames = [styles.page, className].filter(Boolean).join(" ");

  return (
    <VStack gap={5} className={classNames} data-console-page={pageId}>
      <ConsolePageHeader
        title={title ?? page.title}
        eventName={trimmedName}
        meta={meta}
        badges={badges}
        actions={headerActions}
        titleAddon={titleAddon}
        titleSwitch={titleSwitch}
        railNamed={railNamed}
      />
      {afterHeader ?? null}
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

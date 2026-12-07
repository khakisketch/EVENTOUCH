"use client";

import { CONSOLE_PAGES, consolePageHref, type ConsolePageId } from "../console-navigation";
import { useEventCloseHandoff } from "../use-event-close-handoff";
import ConsolePage, { ACTIONS_BELOW_PAGE_IDS } from "./ConsolePage";
import ConsoleSkeleton, { ConsolePageSkeleton, type ConsoleSkeletonShape } from "./ConsoleSkeleton";
import { ConsoleRouteTabs, EventPageSwitch } from "./ConsoleViewSwitch";
import participantStyles from "../events/[id]/participants/participants.module.css";
import styles from "./console-skeleton.module.css";

/**
 * Skeleton for the first paint of a console address (W2, 2026-12-02; V12/V38): a direct visit or a reload shows the shell's
 * skeleton while the account and its role are still unknown. The address already says which screen this is, so the screen's
 * own header is drawn at its final place (title, description line, tab row) and only the body is placeholder blocks. Nothing
 * moves when the role arrives and the screen takes over (the same ConsolePage header, the same tab row).
 *
 * What the screens draw while they load is repeated here on purpose, because that is the shape the header keeps until it is
 * ready: the overview's blank description (its title becomes the event name), the room for the publish-state chip beside the
 * 행사 페이지 and 참여 프로그램 titles (phones keep its 44px title row; the chip itself arrives with its own read), the roster's
 * screens (`participants/import`, `messages/compose`) and their readable heads. Tabs are inert (ConsoleRouteTabs); the back link only leads to the
 * screen it names. Hook-free.
 */
// The screens with a publish-state chip are the ones whose header keeps its buttons under the description: one list (ConsolePage).
const CHIP_PAGE_IDS: readonly ConsolePageId[] = ACTIONS_BELOW_PAGE_IDS;
const PAGE_CLASS: Partial<Record<ConsolePageId, string>> = { participants: participantStyles.workbenchPage };
const ENTERED_PARENT: Partial<Record<ConsolePageId, ConsolePageId>> = { participantImport: "participants", messageCompose: "messages", draws: "programs" };

/**
 * The body shape each screen draws for itself while its data loads (its own `ConsoleStatePanel kind="loading" shape=...`), by registry
 * id, so the first paint of an address and the screen that takes over share one body. A page added to the registry must be listed here
 * (the type requires it) and the contract test ties every entry to the screen's own loading shape.
 */
export const ROUTE_SKELETON_SHAPES: Record<ConsolePageId, ConsoleSkeletonShape> = {
  events: "cards",
  clients: "list",
  team: "list",
  overview: "overview",
  participants: "list",
  participantRegistration: "form",
  participantImport: "form",
  messages: "list",
  messageCompose: "form",
  operations: "list",
  live: "cards",
  programs: "list",
  booths: "list",
  draws: "list",
  photos: "cards",
  content: "split",
  attendeePage: "split",
  form: "form",
  rewards: "list",
  settings: "form",
  reports: "overview",
  analysis: "overview",
};

export default function ConsoleRouteSkeleton({ pageId, eventId }: { pageId?: ConsolePageId; eventId?: string | null }) {
  const id = eventId?.trim() || undefined;
  const closeHref = useEventCloseHandoff(id ?? "");
  // An address the registry does not know, or an event screen without its event id, has no header to hold.
  if (!pageId || (CONSOLE_PAGES[pageId].scope === "event" && !id)) return <ConsolePageSkeleton shape="list" />;
  const parent = ENTERED_PARENT[pageId];
  const parentPath = parent ? consolePageHref(parent, id) : undefined;
  // The screens' own rule: only 추첨·투표 carries the event-close return (ImportWizard's link is the plain roster address).
  const parentHref = parentPath && pageId === "draws" ? closeHref(parentPath) : parentPath;
  return (
    <div aria-busy="true">
      <p className={styles.visuallyHidden} role="status">
        화면을 불러오고 있습니다.
      </p>
      <ConsolePage
        pageId={pageId}
        eventId={id}
        titleSwitch={id ? <ConsoleRouteTabs pageId={pageId} eventId={id} /> : undefined}
        sectionLayout={pageId === "content" || pageId === "attendeePage" || pageId === "form" ? "sidebar" : undefined}
        sectionNav={id && (pageId === "content" || pageId === "attendeePage" || pageId === "form") ? <EventPageSwitch eventId={id} current={pageId} inert /> : undefined}
        titleAddon={CHIP_PAGE_IDS.includes(pageId) ? <span aria-hidden="true" /> : undefined}
        className={PAGE_CLASS[pageId]}
        back={parent && parentHref ? { href: parentHref, label: CONSOLE_PAGES[parent].label, inert: true } : undefined}
        eventLine={pageId === "overview" ? false : undefined}
        description={pageId === "overview" ? "\u00a0" : pageId === "messageCompose" ? "발송 대상과 내용을 확인한 후 메시지를 보냅니다." : undefined}
      >
        <ConsoleSkeleton shape={ROUTE_SKELETON_SHAPES[pageId]} />
      </ConsolePage>
    </div>
  );
}

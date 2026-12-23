"use client";

import { Avatar } from "@astryxdesign/core/Avatar";

import ProductButton from "../ui/ProductButton";

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { createPortal } from "react-dom";
import Link from "../ui/ProductLink";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { loginHrefForLocation } from "../auth-redirect";
import { CONSOLE_PAGES, EVENT_MENU_GROUPS, SECTION_TAB_GROUPS, consolePageHref, eventMenuShortcuts, isMenuPageVisible, matchesEventMenu, railLabel, railPageFor, resolveConsolePage, sectionOf, visibleSectionPages, type ConsolePageId, type EventMenuGroup } from "./console-navigation";
import { MENU_ICONS, SECTION_ICONS } from "./menu-icons";
import SectionTabs, { SectionTabsContext } from "./console-ui/SectionTabs";
import barStyles from "./console-ui/console-eventbar.module.css";
import { BackIcon, BarsIcon, BrandMarkIcon, BroadcastIcon, ExternalLinkIcon, HelpCircleIcon, MonitorIcon, PhoneIcon, SearchIcon, SidePanelIcon } from "./console-ui/ConsoleIcons";
import { ConsoleViewContext } from "./console-ui/ConsoleViewSwitch";
import EventMenuSearch from "./console-ui/EventMenuSearch";
import EventSwitcher from "./console-ui/EventSwitcher";
import ConsoleRouteSkeleton from "./console-ui/ConsoleRouteSkeleton";
import NavLinkPending, { NAV_STATUS_ID } from "./NavLinkPending";
import { useConsoleLeaveConfirmation, useConsoleLeaving } from "./console-draft-guard";
import { consoleFetch, invalidateConsoleReads, SESSION_EXPIRED_EVENT, subscribeConsoleFreshness, warmConsoleRead } from "../../lib/console-api";
import ConsoleNotice from "./console-ui/ConsoleNotice";
import freshnessStyles from "./console-ui/freshness.module.css";
import OrganizationSwitcher, { OrganizationContextNotice } from "../OrganizationSwitcher";
import { ensureOperatorContext, getOperatorContextSnapshot, isOrganizationContextBlock, isOrganizationSelectionRequired, resetOperatorContext } from "../../lib/operator-context";
import { useOperatorContextSnapshot } from "../../lib/use-operator-context";
import { clearOperatorReceipts } from "../../lib/operator-receipts";
import EventScreenControl, { BroadcastBarPlaceholder } from "./EventScreenControl";
import { canWriteEvent } from "../../lib/event-capabilities";
import OperatorReceiptRecovery from "../ui/OperatorReceiptRecovery";

type JsonRecord = Record<string, unknown>;
type ShellData = {
  userName: string;
  role: string;
  roleLabel: string;
  /** The viewer's role in the current event (the rail's user block names it, as the mockup does): 행사 관리자 / 행사 담당자 / 현장 스태프. */
  eventRoleLabel: string;
  canSeeEvents: boolean;
  canSeeClients: boolean;
  canManageTeam: boolean;
  canManageEvidencePhotos: boolean;
  canDisplay: boolean;
  canScreenPolicy: boolean;
  scopedEventId: string | null;
  currentEventFeatures: string[];
  currentEventName: string | null;
  canAccessCurrentEvent: boolean;
  currentEventMeta: {
    slug: string;
    stage: string;
    date: string;
    venue: string;
    pending: number;
    messageAttention: number;
    manualDue: number;
    invalidScheduled: boolean;
    scheduledMessages: number | null;
    messageRefreshVersion: string;
  } | null;
  /** Approvals waiting per event; ended and archived queues are left out. */
  pendingByEvent: Record<string, number>;
};

/** The features of an event not read yet: one array, so the context built from it stays the same object. */
const NO_EVENT_FEATURES: string[] = [];

function stageLabel(stage: string): string {
  switch (stage) {
    case "DRAFT": return "기획";
    case "READY": return "운영 준비";
    case "LIVE": return "진행 중";
    case "ENDED": return "종료";
    case "ARCHIVED": return "보관";
    default: return "단계 미정";
  }
}

function stageTone(stage: string): string {
  switch (stage) {
    case "LIVE": return "live";
    case "DRAFT":
    case "READY": return "planned";
    case "ENDED":
    case "ARCHIVED": return "ended";
    default: return "unknown";
  }
}

function isApprovalQueueRelevant(stage: string): boolean {
  return !["ENDED", "ARCHIVED"].includes(stage.toUpperCase());
}

function formatShortDate(date: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return "일정 미정";
  return `${match[1]}.${match[2]}.${match[3]}`;
}

function record(value: unknown): JsonRecord | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as JsonRecord
    : null;
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function EventsIcon() {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <rect x="3.75" y="5.25" width="16.5" height="15" rx="2" />
      <path d="M8 3.75v3M16 3.75v3M3.75 9.25h16.5M8 13h3M8 16.5h3" />
    </svg>
  );
}

function ClientsIcon() {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <path d="M4 20.25h16M6.25 20V4.75h11.5V20M9 8h2M13 8h2M9 11.5h2M13 11.5h2M10 20v-4.25h4V20" />
    </svg>
  );
}

function TeamIcon() {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <circle cx="9" cy="8" r="3" />
      <path d="M3 20.25c0-3.15 2.7-5.25 6-5.25s6 2.1 6 5.25M16 5.5a3 3 0 0 1 0 5.8M18 20.25c0-2.4-1-4.2-3-5" />
    </svg>
  );
}

function AttendeePageIcon() {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <rect x="7" y="3.75" width="10" height="16.5" rx="2" />
      <path d="M10.5 17.5h3" />
    </svg>
  );
}

function ScreenIcon() {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <rect x="3.75" y="4.75" width="16.5" height="11.5" rx="2" />
      <path d="M9 20.25h6M12 16.25v4" />
    </svg>
  );
}

// Menu intent (2026-11-23): the data read of the screen a link opens can start
// as soon as the pointer rests on the link, or a finger touches it, so it runs
// alongside the route payload instead of after it. Only event screens read
// event bootstrap data; the overview and message screens read the variant with
// recipient review, every other event screen the plain one.
const WARM_HOVER_DELAY_MS = 80;

function warmUrlForHref(href: string | null): string | null {
  if (!href) return null;
  const match = /^\/console\/events\/([^/?#]+)(?:\/([^/?#]+))?/.exec(href);
  if (!match) return null;
  const page = match[2];
  return `/api/events/${match[1]}/bootstrap${!page || page === "messages" ? "?messageRecipientReview=1" : ""}`;
}

function menuLinkHref(target: EventTarget | null): string | null {
  if (!(target instanceof Element)) return null;
  const anchor = target.closest("a[href]");
  return anchor ? anchor.getAttribute("href") : null;
}

// The slide deck of a report opens in its own tab, full screen and printable:
// no rail, header or notices around it.
const REPORT_SLIDES_PATH = /^\/console\/events\/[^/]+\/reports\/[^/]+\/slides\/?$/;

export default function ConsoleShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() ?? "";
  if (REPORT_SLIDES_PATH.test(pathname)) return <>{children}</>;
  return <ConsoleShellFrame>{children}</ConsoleShellFrame>;
}

function ConsoleShellFrame({ children }: { children: React.ReactNode }) {
  const organization = useOperatorContextSnapshot();
  const pathname = usePathname() ?? "/console";
  const router = useRouter();
  const searchParams = useSearchParams();
  const confirmLeave = useConsoleLeaveConfirmation();
  const leaving = useConsoleLeaving();
  const currentPage = resolveConsolePage(pathname);
  const eventId = currentPage?.eventId ?? null;
  const currentPageId = currentPage?.pageId;
  // Pages without a rail item light the item that holds them (기간 분석 → 결과 보고서).
  const isHome = currentPage?.pageId === "events";
  const isClients = currentPage?.pageId === "clients";
  const isTeam = currentPage?.pageId === "team";
  const isEventPath = Boolean(eventId);
  const eventBasePath = eventId ? consolePageHref("overview", eventId) ?? "" : "";

  // Rail width: expanded on ordinary pages, collapsed on the live stage. The default comes
  // from the route during render, so a /live deep link never paints the wide rail first.
  // A manual choice holds only inside the mode it was made in; crossing the boundary
  // returns to that mode's default. No storage.
  const railDefaultCollapsed = currentPageId === "live";
  const [railChoice, setRailChoice] = useState<{ base: boolean; collapsed: boolean } | null>(null);
  const railCollapsed = railChoice && railChoice.base === railDefaultCollapsed ? railChoice.collapsed : railDefaultCollapsed;
  const [railTip, setRailTip] = useState<{ label: string; top: number; left: number } | null>(null);
  useEffect(() => { setRailChoice(null); }, [railDefaultCollapsed]);

  const [shellData, setShellData] = useState<ShellData | null>(null);
  const [shellTick, setShellTick] = useState(0);
  const [messageSummary, setMessageSummary] = useState<{ eventId: string; status: "blocked" | "clear" | "unknown"; due: boolean } | null>(null);
  const messageRevisionReloadRef = useRef("");
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [pageRevision, setPageRevision] = useState(0);
  // Visible when the shell's own navigation/permission data could not load:
  // pages keep their own errors, but the rail must not silently pretend.
  const [shellError, setShellError] = useState(false);
  const [operatorMenuOpen, setOperatorMenuOpen] = useState(false);
  const [operatorMenuPosition, setOperatorMenuPosition] = useState<CSSProperties | null>(null);
  const [globalMenuOpen, setGlobalMenuOpen] = useState(false);
  const [eventMenuQuery, setEventMenuQuery] = useState("");
  // Desktop rail only: the menu search opens from the magnifier on the logo row.
  const [railSearchOpen, setRailSearchOpen] = useState(false);
  // Section open/closed choices (2026-12-21 owner: 메뉴를 여닫기로): per browser; a section not chosen yet is open only while it holds the current page.
  const [sectionChoice, setSectionChoice] = useState<Record<string, boolean>>({});
  const sectionChoiceLoaded = useRef(false);
  const railSearchTriggerRef = useRef<HTMLButtonElement>(null);
  const [portalReady, setPortalReady] = useState(false);
  const [logoutPending, setLogoutPending] = useState(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);
  const operatorTriggerRef = useRef<HTMLButtonElement>(null);
  const mobileOperatorTriggerRef = useRef<HTMLButtonElement>(null);
  const lastOperatorTriggerRef = useRef<HTMLButtonElement>(null);
  const operatorMenuRef = useRef<HTMLDivElement>(null);
  const globalTriggerRef = useRef<HTMLButtonElement>(null);
  const globalMenuRef = useRef<HTMLElement>(null);
  const globalScrollRef = useRef<HTMLDivElement>(null);
  const desktopNavRef = useRef<HTMLElement>(null);
  const asideRef = useRef<HTMLElement>(null);
  const [menuHasMore, setMenuHasMore] = useState(false);
  const menuFocusPendingRef = useRef(false);
  const globalFocusPendingRef = useRef(false);

  useEffect(() => {
    setPortalReady(true);
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function loadShellData() {
      try {
        const workingContext = await ensureOperatorContext();
        if (getOperatorContextSnapshot().changed) return;
        // Staff keep their assigned-desk hub as the default home, but an
        // explicitly opened event workspace stays readable: every screen
        // degrades to its server-scoped read-only state through the same
        // per-screen gates (the roster names this for non-writers). Only the
        // event-less console home bounces staff back to /staff.
        if (workingContext.role === "STAFF" && !eventId) { router.replace("/staff"); return; }
        const bootstrapResponse = await consoleFetch("/api/console/directory", { cache: "no-store" });
        if (cancelled) return;
        if (bootstrapResponse.status === 401) {
          router.replace(
            loginHrefForLocation(
              typeof window !== "undefined" ? window.location.pathname : pathname,
              typeof window !== "undefined" ? window.location.search : ""
            )
          );
          return;
        }
        const bootstrapPayload: unknown = await bootstrapResponse.json().catch(() => null);
        const state = record(record(bootstrapPayload)?.directory);
        const user = record(state?.viewer);
        if (!bootstrapResponse.ok || !user) {
          if (!cancelled) { messageRevisionReloadRef.current = ""; setShellError(true); }
          return;
        }

        const userId = workingContext.userId;
        const role = workingContext.role;
        if (!bootstrapResponse.ok || !state) {
          // Navigation/permission context is unusable; the shell says so.
          if (!cancelled) { messageRevisionReloadRef.current = ""; setShellError(true); }
          return;
        }
        const accounts = Array.isArray(state?.accounts)
          ? state.accounts.map(record).filter((item): item is JsonRecord => item !== null)
          : [];
        const account = accounts.find((item) => item.id === userId);
        // The viewer block carries the session's own grants; another member's
        // account row is hidden from non-owners and reads as an empty list.
        const rawOrgPermissions = Array.isArray(user.orgPermissions) ? user.orgPermissions : account?.orgPermissions;
        const orgPermissions = Array.isArray(rawOrgPermissions)
          ? rawOrgPermissions.filter((value): value is string => typeof value === "string")
          : [];
        const isOrganizationOwner = role === "AGENCY" || account?.orgOwner === true || user.orgOwner === true;
        const hasOrgPermission = (permission: string) =>
          isOrganizationOwner || orgPermissions.includes(permission);
        const memberships = Array.isArray(state?.memberships)
          ? state.memberships.map(record).filter((item): item is JsonRecord => item !== null)
          : [];
        const events = Array.isArray(state?.events)
          ? state.events.map(record).filter((item): item is JsonRecord => item !== null)
          : [];
        const currentEvent = eventId
          ? events.find((item) => item.id === eventId)
          : undefined;
        const hasCurrentMembership = memberships.some(
          (item) => item.accountId === userId && item.eventId === eventId
        );
        const canAccessCurrentEvent = Boolean(currentEvent) &&
          (isOrganizationOwner || (role === "MANAGER" && hasCurrentMembership));
        // Sidebar switching needs the same signals as the home cards: stage,
        // date, venue, and pending approvals. The server already scopes the
        // list to what this account may see.
        const pendingOf = (eventId: string): number => {
          const event = events.find((item) => item.id === eventId);
          return typeof event?.pending === "number" ? event.pending : 0;
        };
        const messageAttentionOf = (eventId: string): number => {
          const event = events.find((item) => item.id === eventId);
          return typeof event?.messageAttention === "number" ? event.messageAttention : 0;
        };
        const venueOf = (eventId: string): string => {
          return text(events.find((item) => item.id === eventId)?.venue);
        };
        const summarize = (item: JsonRecord) => ({
          id: text(item.id),
          name: text(item.name).trim() || text(item.id),
          stage: text(item.stage),
          date: text(item.date),
          venue: venueOf(text(item.id)),
          pending: pendingOf(text(item.id)),
        });
        const currentEventMeta = currentEvent
          ? {
              ...summarize(currentEvent),
              slug: text(currentEvent.slug),
              messageAttention: messageAttentionOf(text(currentEvent.id)),
              manualDue: typeof currentEvent.manualDue === "number" ? currentEvent.manualDue : 0,
              invalidScheduled: currentEvent.invalidScheduled === true,
              scheduledMessages: typeof currentEvent.scheduledMessages === "number" ? currentEvent.scheduledMessages : null,
              messageRefreshVersion: text(currentEvent.messageRefreshVersion),
            }
          : null;
        // The event card and the switch list read the same approval counts;
        // ended and archived events have no queue left to work.
        const pendingByEvent = Object.fromEntries(events
          .map((item) => ({ id: text(item.id), stage: text(item.stage), pending: pendingOf(text(item.id)) }))
          .filter((item) => item.id && item.pending > 0 && isApprovalQueueRelevant(item.stage))
          .map((item) => [item.id, item.pending]));
        const roleLabel = role === "STAFF"
          ? "현장 스태프"
          : role === "MANAGER"
            ? "조직 구성원"
            : role === "AGENCY"
              ? "조직 소유자"
              : "운영자";

        const currentMembership = memberships.find((item) => item.accountId === userId && item.eventId === eventId);
        const membershipWrite = Array.isArray(currentMembership?.write) ? currentMembership.write : null;
        const eventRoleLabel = role === "STAFF"
          ? "현장 스태프"
          : role === "MANAGER" && membershipWrite && !membershipWrite.includes("all")
            ? "행사 담당자"
            : "행사 관리자";

        if (!cancelled) {
          setShellError(false);
          setShellData({
            userName: workingContext.userName.trim() || "운영자",
            role,
            roleLabel,
            eventRoleLabel,
            canSeeEvents:
              isOrganizationOwner || role === "MANAGER" ||
              orgPermissions.includes("events.view") || orgPermissions.includes("events.all"),
            canSeeClients: hasOrgPermission("clients.manage"),
            canManageTeam: hasOrgPermission("team.manage"),
            canDisplay: canWriteEvent({role, userId, memberships, eventId}, "display.set"),
            canScreenPolicy: canWriteEvent({role, userId, memberships, eventId}, "screen.publicFields"),
            canManageEvidencePhotos: role === "AGENCY" || (role === "MANAGER" && hasCurrentMembership),
            scopedEventId: eventId,
            currentEventFeatures: Array.isArray(currentEvent?.features)
              ? currentEvent.features.filter((value): value is string => typeof value === "string")
              : [],
            currentEventName: currentEvent ? text(currentEvent.name).trim() || "선택한 행사" : null,
            canAccessCurrentEvent,
            currentEventMeta,
            pendingByEvent,
          });
        }
      } catch (error) {
        if (isOrganizationSelectionRequired(error)) {
          if (!cancelled) { setShellError(false); setShellData(null); }
          return;
        }
        if (isOrganizationContextBlock(error)) return;
        if (typeof error === "object" && error !== null && "status" in error && error.status === 401) {
          router.replace(loginHrefForLocation(window.location.pathname, window.location.search));
          return;
        }
        // The routed screen owns its data error; the shell advertises its
        // own degraded state and offers a retry instead of hiding silently.
        if (!cancelled) { messageRevisionReloadRef.current = ""; setShellError(true); }
      }
    }
    loadShellData();
    return () => {
      cancelled = true;
    };
  }, [eventId, router, shellTick, organization.context?.contextVersion]);

  // Any console read or write that answers 401 raises one signal (see
  // lib/console-api.ts). Screens keep their own recovery text; the shell
  // sends the operator to the login screen with this address as the way back.
  useEffect(() => {
    const goToLogin = () => {
      router.replace(loginHrefForLocation(window.location.pathname, window.location.search));
    };
    window.addEventListener(SESSION_EXPIRED_EVENT, goToLogin);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, goToLogin);
  }, [router]);

  useEffect(() => {
    if (!eventId || shellData?.scopedEventId !== eventId || !shellData.canAccessCurrentEvent ||
        !["AGENCY", "MANAGER"].includes(shellData.role) ||
        (!shellData.currentEventMeta?.scheduledMessages && !shellData.currentEventMeta?.messageRefreshVersion)) {
      setMessageSummary(null);
      return;
    }
    const baselineVersion = shellData.currentEventMeta?.messageRefreshVersion ?? "";
    let cancelled = false;
    let running = false;
    // When no reservation exists, the directory's same-snapshot version
    // makes the first and subsequent unchanged checks lightweight too.
    let version = shellData.currentEventMeta?.scheduledMessages === 0 ? baselineVersion : "";
    let known = Boolean(version);
    const versionOnly = shellData.currentEventMeta?.scheduledMessages === 0 && Boolean(baselineVersion);
    let blocked = false;
    let nextScheduledAt: number | null = null;
    const controller = new AbortController();
    async function refresh() {
      if (running || document.visibilityState === "hidden") return;
      running = true;
      const requestController = new AbortController();
      const cancelRequest = () => requestController.abort();
      controller.signal.addEventListener("abort", cancelRequest, { once: true });
      const timeout = window.setTimeout(cancelRequest, 8000);
      try {
        const suffix = version ? `${versionOnly ? "&messageVersionOnly=1" : ""}&ifVersion=${encodeURIComponent(version)}` : "";
        const response = await consoleFetch(`/api/events/${encodeURIComponent(eventId!)}/bootstrap?messageAttentionSummary=1${suffix}`, { cache: "no-store", signal: requestController.signal });
        const payload: unknown = await response.json().catch(() => null);
        if (cancelled) return;
        if (requestController.signal.aborted) throw new Error("summary timed out");
        const state = record(record(payload)?.state);
        if (!response.ok || !state) throw new Error("summary unavailable");
        if (versionOnly && state.changed === true && text(state.refreshVersion) && text(state.refreshVersion) !== baselineVersion) {
          const reloadKey = `${eventId}:${text(state.refreshVersion)}`;
          if (messageRevisionReloadRef.current !== reloadKey) {
            messageRevisionReloadRef.current = reloadKey;
            setMessageSummary({ eventId: eventId!, status: "unknown", due: false });
            setShellTick((tick) => tick + 1);
          }
          return;
        }
        let observedAt: number;
        if (state.unchanged === true && known) {
          observedAt = Date.parse(text(state.messageReadObservedAt));
        } else {
          const summary = record(state.messageAttentionSummary);
          if (summary?.available !== true || typeof summary.blocked !== "boolean" ||
              !(summary.nextScheduledAt === null || (typeof summary.nextScheduledAt === "number" && Number.isFinite(summary.nextScheduledAt)))) throw new Error("summary unavailable");
          observedAt = Date.parse(text(summary.observedAt));
          blocked = summary.blocked;
          nextScheduledAt = summary.nextScheduledAt;
          version = text(state.refreshVersion);
          if (!version) throw new Error("summary version unavailable");
          known = true;
          // A different operator may have changed any directory badge, not
          // just scheduled messages. Refresh its snapshot once per version.
          const reloadKey = `${eventId}:${version}`;
          if (baselineVersion && version !== baselineVersion && messageRevisionReloadRef.current !== reloadKey) {
            messageRevisionReloadRef.current = reloadKey;
            setShellTick((tick) => tick + 1);
          }
        }
        if (!Number.isFinite(observedAt)) throw new Error("summary clock unavailable");
        setMessageSummary({ eventId: eventId!, status: blocked ? "blocked" : "clear", due: nextScheduledAt !== null && nextScheduledAt <= observedAt });
      } catch {
        if (!cancelled) { version = ""; known = false; setMessageSummary({ eventId: eventId!, status: "unknown", due: false }); }
      } finally {
        window.clearTimeout(timeout);
        controller.signal.removeEventListener("abort", cancelRequest);
        running = false;
      }
    }
    void refresh();
    const timer = window.setInterval(refresh, 30000);
    return () => { cancelled = true; controller.abort(); window.clearInterval(timer); };
  }, [eventId, shellData?.scopedEventId, shellData?.canAccessCurrentEvent, shellData?.role, shellData?.currentEventMeta?.scheduledMessages, shellData?.currentEventMeta?.messageRefreshVersion, shellTick, organization.context?.contextVersion]);

  useEffect(() => {
    // Screens that own a retry (e.g. the event home) notify the shell so a
    // recovered connection restores navigation together with page content.
    const reload = () => setShellTick((tick) => tick + 1);
    window.addEventListener("eventouch:shell-reload", reload);
    return () => window.removeEventListener("eventouch:shell-reload", reload);
  }, []);

  useEffect(() => subscribeConsoleFreshness(({ source }) => {
    setShellTick((tick) => tick + 1);
    if (source !== "write") setUpdateAvailable(true);
  }), []);

  useEffect(() => setUpdateAvailable(false), [pathname]);

  const userName = shellData?.userName ?? "운영자";
  // One character everywhere: word initials read oddly for Korean names ("디확").
  // First letter or digit: the avatar drops punctuation, so "(주)홍길동" must not start with "(".
  const userInitial = (userName.match(/[\p{L}\p{N}]/u)?.[0] ?? "운").toUpperCase();
  const canSeeEvents = shellData?.canSeeEvents ?? false;
  const canSeeClients = shellData?.canSeeClients ?? false;
  const canManageTeam = shellData?.canManageTeam ?? false;
  // The top "메뉴" trigger only exists when at least one permitted
  // destination exists. An event is a destination too: an event-scoped
  // operator without the organization roots still needs the event hubs.
  // Loading or denied states render no trigger and no fallback access: the
  // gates inside the link renderers stay authoritative.
  const showGlobalTrigger = canSeeEvents || canSeeClients || canManageTeam || Boolean(eventId && shellData?.canAccessCurrentEvent);
  const showCurrentEvent = Boolean(
    isEventPath && shellData?.scopedEventId === eventId && shellData?.canAccessCurrentEvent && shellData.currentEventName
  );
  // This is a display gate only; server reads and command authorization remain authoritative.
  const showOperatorNavBadges = Boolean(
    shellData && ["AGENCY", "MANAGER"].includes(shellData.role)
  );
  const eventMeta = shellData?.currentEventMeta ?? null;
  // 라이브 이벤트 화면 위의 「현재 송출」 줄이 설 자리(EventScreenControl의 broadcastBar와 같은 화면).
  const broadcastBarWaiting = Boolean(isEventPath && !shellData && !shellError && currentPage?.pageId && currentPage.pageId !== "liveBoard" && sectionOf(currentPage.pageId)?.id === "live");
  const eventFeatures = shellData?.currentEventFeatures ?? NO_EVENT_FEATURES;
  const showPendingApprovalBadge = Boolean(
    showOperatorNavBadges && eventMeta && eventMeta.pending > 0 && isApprovalQueueRelevant(eventMeta.stage)
  );
  const showMessageAttentionBadge = Boolean(
    showOperatorNavBadges && eventMeta && (eventMeta.messageAttention > 0 || eventMeta.invalidScheduled || (messageSummary?.eventId === eventId && messageSummary.status === "blocked"))
  );
  const showManualDueBadge = Boolean(showOperatorNavBadges && eventMeta && (eventMeta.manualDue > 0 || (messageSummary?.eventId === eventId && messageSummary.due)));
  const showMessageSummaryUnknown = Boolean(showOperatorNavBadges && messageSummary?.eventId === eventId && messageSummary.status === "unknown");
  // One object per change, not per render: every screen under the shell reads it, and most renders of the shell change none of these.
  const scopedHere = shellData?.scopedEventId === eventId;
  const canManageEvidencePhotos = shellData?.canManageEvidencePhotos ?? null;
  // What decides which menu rows are drawn; the rows a hidden page hangs under (경품 지급 without 추첨) depend on it too.
  const menuContext = useMemo(() => ({ features: eventFeatures, canManageEvidencePhotos: Boolean(canManageEvidencePhotos) }), [eventFeatures, canManageEvidencePhotos]);
  const railPageId = currentPageId ? railPageFor(currentPageId, menuContext) : undefined;
  // 2026-12-21 (owner): the rail lists 8 sections; the page lights the section that holds it, and its pages are the tab row.
  const currentSection = currentPageId ? sectionOf(currentPageId, menuContext) : undefined;
  const currentSectionId = currentSection?.id;
  const sectionOpen = (id: string) => sectionChoice[id] ?? id === currentSectionId;
  const toggleSection = (id: string) => setSectionChoice((prev) => ({ ...prev, [id]: !(prev[id] ?? id === currentSectionId) }));
  useEffect(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem("eventouch:rail:open") ?? "{}") as Record<string, unknown>;
      const next: Record<string, boolean> = {};
      for (const [key, value] of Object.entries(saved)) if (typeof value === "boolean") next[key] = value;
      setSectionChoice((prev) => ({ ...next, ...prev }));
    } catch { /* unreadable storage: the defaults stay */ }
    sectionChoiceLoaded.current = true;
  }, []);
  // Going into a section always opens it.
  useEffect(() => {
    if (currentSectionId) setSectionChoice((prev) => (prev[currentSectionId] ? prev : { ...prev, [currentSectionId]: true }));
  }, [currentSectionId]);
  useEffect(() => {
    if (!sectionChoiceLoaded.current) return;
    try { window.localStorage.setItem("eventouch:rail:open", JSON.stringify(sectionChoice)); } catch { /* private mode: not saved */ }
  }, [sectionChoice]);
  const staffViewer = shellData ? shellData.role === "STAFF" : null;
  const shellEventName = showCurrentEvent ? shellData?.currentEventName ?? null : null;
  const viewContext = useMemo(
    () => ({ eventFeatures: scopedHere ? eventFeatures : null, canManageEvidencePhotos, eventName: shellEventName, staffViewer,
      eventSlug: scopedHere ? shellData?.currentEventMeta?.slug ?? null : null,
      eventPublic: scopedHere && eventMeta ? ["READY", "LIVE", "ENDED"].includes(eventMeta.stage ?? "") : null }),
    [scopedHere, eventFeatures, canManageEvidencePhotos, shellEventName, staffViewer, shellData?.currentEventMeta?.slug, eventMeta],
  );
  const switcherPending = showOperatorNavBadges ? shellData?.pendingByEvent : undefined;
  const otherEventsPending = Object.entries(switcherPending ?? {})
    .reduce((sum, [id, count]) => (id === eventId ? sum : sum + count), 0);

  useEffect(() => {
    if (!currentPage) return;
    const name = showCurrentEvent ? shellData?.currentEventName : null;
    document.title = [CONSOLE_PAGES[currentPage.pageId].title, name, "EVENTOUCH"].filter(Boolean).join(" · ");
  }, [currentPage?.pageId, showCurrentEvent, shellData?.currentEventName]);

  function getVisibleOperatorTrigger() {
    const mobileTrigger = mobileOperatorTriggerRef.current;
    if (mobileTrigger?.getClientRects().length) return mobileTrigger;
    return operatorTriggerRef.current;
  }

  function closeOperatorMenu(restoreFocus = false) {
    menuFocusPendingRef.current = false;
    setOperatorMenuOpen(false);
    setOperatorMenuPosition(null);
    if (restoreFocus) {
      window.requestAnimationFrame(() => {
        const lastTrigger = lastOperatorTriggerRef.current;
        const visibleLastTrigger = lastTrigger?.getClientRects().length ? lastTrigger : null;
        (visibleLastTrigger ?? getVisibleOperatorTrigger())?.focus();
      });
    }
  }

  // Top global menu (mobile "메뉴"): a non-modal disclosure, not a dialog.
  // No focus trap; Tab keeps its normal order. Escape restores focus to the
  // trigger, an outside pointer closes without stealing the target's focus.
  function closeGlobalMenu(restoreFocus = false) {
    globalFocusPendingRef.current = false;
    setGlobalMenuOpen(false);
    if (restoreFocus) {
      window.requestAnimationFrame(() => {
        const trigger = globalTriggerRef.current;
        if (trigger?.getClientRects().length) trigger.focus();
      });
    }
  }

  function closeRailSearch(restoreFocus = false) {
    setEventMenuQuery("");
    setRailSearchOpen(false);
    if (restoreFocus) railSearchTriggerRef.current?.focus();
  }

  function updateOperatorMenuPosition() {
    const trigger = getVisibleOperatorTrigger();
    const menu = operatorMenuRef.current;
    if (!trigger || !menu) return;
    const rect = trigger.getBoundingClientRect();
    const gutter = 8;
    const maxHeight = Math.max(120, window.innerHeight - gutter * 4);
    const menuHeight = Math.min(menu.scrollHeight, maxHeight);
    const isMobileShell = window.matchMedia("(max-width: 768px)").matches;
    const width = Math.min(320, window.innerWidth - gutter * 2);
    const left = isMobileShell
      ? window.innerWidth - width - gutter
      : Math.min(Math.max(gutter, rect.left), window.innerWidth - width - gutter);
    const spaceAbove = rect.top - gutter;
    const spaceBelow = window.innerHeight - rect.bottom - gutter;
    const openBelow = spaceBelow >= menuHeight + gutter || spaceBelow >= spaceAbove;
    const top = openBelow
      ? rect.bottom + gutter
      : rect.top - menuHeight - gutter;
    setOperatorMenuPosition({
      position: "fixed",
      top: Math.max(gutter, top),
      left,
      width,
      maxHeight,
    });
  }

  useEffect(() => {
    if (!operatorMenuOpen) return;
    updateOperatorMenuPosition();
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      const isOperatorTrigger =
        target instanceof Node &&
        (operatorTriggerRef.current?.contains(target) || mobileOperatorTriggerRef.current?.contains(target));
      // Moving to the top "메뉴" trigger hands focus to the global menu:
      // close here without pulling focus back to the account trigger, so
      // the global menu's first link ends focused instead of racing it.
      const isGlobalTrigger =
        target instanceof Node && globalTriggerRef.current?.contains(target);
      if (
        target instanceof Node &&
        !operatorMenuRef.current?.contains(target) &&
        !isOperatorTrigger
      ) {
        closeOperatorMenu(isGlobalTrigger ? false : true);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeOperatorMenu(true);
        return;
      }
      if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
      if (!operatorMenuRef.current?.contains(document.activeElement)) return;
      if (document.activeElement?.matches("input, select, textarea")) return;
      const items = Array.from(
        operatorMenuRef.current?.querySelectorAll<HTMLElement>(
          '.operator-menu-item:not(:disabled)'
        ) ?? []
      );
      if (!items.length) return;
      event.preventDefault();
      const currentIndex = items.indexOf(document.activeElement as HTMLElement);
      const nextIndex = event.key === "Home"
        ? 0
        : event.key === "End"
          ? items.length - 1
          : (currentIndex + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
      items[nextIndex]?.focus();
    };
    window.addEventListener("resize", updateOperatorMenuPosition);
    window.addEventListener("scroll", updateOperatorMenuPosition, true);
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    const observer = new ResizeObserver(updateOperatorMenuPosition);
    if (operatorMenuRef.current) observer.observe(operatorMenuRef.current);
    return () => {
      window.removeEventListener("resize", updateOperatorMenuPosition);
      window.removeEventListener("scroll", updateOperatorMenuPosition, true);
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      observer.disconnect();
    };
  }, [operatorMenuOpen]);

  useEffect(() => {
    if (!operatorMenuOpen || !operatorMenuPosition || !menuFocusPendingRef.current) return;
    menuFocusPendingRef.current = false;
    const frame = window.requestAnimationFrame(() => {
      operatorMenuRef.current
        ?.querySelector<HTMLElement>('select:not(:disabled), input:not(:disabled), button:not(:disabled), a[href]')
        ?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [operatorMenuOpen, operatorMenuPosition]);

  useEffect(() => {
    // The menu closes on arrival, never on click: when the draft guard
    // cancels a leave, the pathname is unchanged so the menu, its focus and
    // the link state stay exactly as they were.
    // Shortcut results exist only while searching, so focus on one returns to
    // the search button just like focus inside the field.
    globalFocusPendingRef.current = false;
    setGlobalMenuOpen(false);
    const searchHadFocus = Boolean(document.activeElement?.closest("#rail-event-menu-search, #rail-event-menu-results [data-event-menu-shortcut]"));
    closeRailSearch(searchHadFocus);
  }, [pathname, organization.context?.organizationId]);

  // Audit S4 (2026-11-24): on a short window the rail scrolls, and the current
  // page can sit under the edge shadow. Bring it into view when the page or the
  // loaded menu changes (never while typing in the menu search, never moving
  // focus). `nearest` leaves an already visible item exactly where it is.
  useEffect(() => {
    const active = desktopNavRef.current?.querySelector<HTMLElement>('[aria-current="page"]');
    active?.scrollIntoView({ block: "nearest" });
  }, [pathname, railPageId, shellData?.currentEventName, railCollapsed]);

  useEffect(() => {
    const menu = globalScrollRef.current;
    if (!globalMenuOpen || !menu) { setMenuHasMore(false); return; }
    const update = () => setMenuHasMore(menu.scrollHeight - menu.scrollTop - menu.clientHeight > 8);
    update();
    menu.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    observer?.observe(menu);
    return () => {
      menu.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      observer?.disconnect();
    };
  }, [globalMenuOpen, eventMenuQuery, shellData]);

  useEffect(() => {
    if (!globalMenuOpen) return;
    const onResize = () => {
      // The trigger only exists at phone widths; leaving that range closes
      // the popup without reaching for a trigger that is no longer visible.
      if (window.matchMedia("(min-width: 769px)").matches) {
        globalFocusPendingRef.current = false;
        setGlobalMenuOpen(false);
      }
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [globalMenuOpen]);

  useEffect(() => {
    if (!globalMenuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (
        target instanceof Node &&
        !globalMenuRef.current?.contains(target) &&
        !globalTriggerRef.current?.contains(target)
      ) {
        globalFocusPendingRef.current = false;
        setGlobalMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      if (event.key === "Escape") {
        event.preventDefault();
        closeGlobalMenu(true);
        return;
      }
      if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
      if (!globalMenuRef.current?.contains(document.activeElement)) return;
      if (document.activeElement?.matches("input")) return;
      const items = Array.from(
        globalMenuRef.current?.querySelectorAll<HTMLElement>(
          "a[href]"
        ) ?? []
      );
      if (!items.length) return;
      event.preventDefault();
      const currentIndex = items.indexOf(document.activeElement as HTMLElement);
      const nextIndex = event.key === "Home"
        ? 0
        : event.key === "End"
          ? items.length - 1
          : (currentIndex + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
      items[nextIndex]?.focus();
    };
    const onFocusIn = (event: FocusEvent) => {
      // Non-modal: Tab keeps its normal order and leaves the popup, which
      // must not linger over the form underneath. Only Escape restores
      // focus to the trigger; leaving never does.
      const target = event.target;
      if (
        target instanceof Node &&
        !globalMenuRef.current?.contains(target) &&
        !globalTriggerRef.current?.contains(target)
      ) {
        globalFocusPendingRef.current = false;
        setGlobalMenuOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("focusin", onFocusIn);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("focusin", onFocusIn);
    };
  }, [globalMenuOpen]);

  useEffect(() => {
    if (!globalMenuOpen || !globalFocusPendingRef.current) return;
    globalFocusPendingRef.current = false;
    const frame = window.requestAnimationFrame(() => {
      const menu = globalMenuRef.current;
      if (!menu || menu.hidden || menu.contains(document.activeElement)) return;
      menu.querySelector<HTMLElement>("a[href]")?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [globalMenuOpen]);

  async function logout() {
    if (logoutPending || !confirmLeave()) return;
    setLogoutError(null);
    setLogoutPending(true);
    try {
      const response = await consoleFetch("/api/auth/logout", { method: "POST" });
      if (!response.ok) {
        setLogoutError("로그아웃하지 못했습니다. 다시 시도하세요.");
        return;
      }
      clearOperatorReceipts();
      resetOperatorContext();
      invalidateConsoleReads();
      router.replace("/login");
      router.refresh();
    } catch {
      setLogoutError("연결을 확인한 뒤 다시 로그아웃하세요.");
    } finally {
      setLogoutPending(false);
    }
  }

  function handleOperatorMenuTrigger(event: React.MouseEvent<HTMLButtonElement>) {
    lastOperatorTriggerRef.current = event.currentTarget;
    setLogoutError(null);
    // The two popups are mutually exclusive.
    globalFocusPendingRef.current = false;
    setGlobalMenuOpen(false);
    if (operatorMenuOpen) {
      closeOperatorMenu();
    } else {
      menuFocusPendingRef.current = true;
      setOperatorMenuOpen(true);
    }
  }

  function handleGlobalMenuTrigger() {
    if (globalMenuOpen) {
      closeGlobalMenu();
    } else {
      setEventMenuQuery("");
      setRailSearchOpen(false);
      // The two popups are mutually exclusive.
      menuFocusPendingRef.current = false;
      setOperatorMenuOpen(false);
      setOperatorMenuPosition(null);
      globalFocusPendingRef.current = true;
      setGlobalMenuOpen(true);
    }
  }

  function handleGlobalMenuNavigate(event: React.MouseEvent<HTMLElement>) {
    // Capture precedes Next Link's bubble onClick, which marks navigation
    // defaultPrevented before a parent bubble handler can see it. Handle
    // Only handle links within the current page; different paths stay with
    // the shared draft guard and pathname effect regardless of React's
    // delegated/native capture ordering. A cancelled leave keeps the menu,
    // focus and input intact.
    //
    // Native section navigation should also work from the mobile disclosure.
    if (
      event.defaultPrevented || event.button !== 0 ||
      event.metaKey || event.ctrlKey || event.shiftKey || event.altKey
    ) return;
    const target = event.target instanceof Element ? event.target : null;
    const maybeLink = target?.closest("a[href]");
    if (!(maybeLink instanceof HTMLAnchorElement)) return;
    const link = maybeLink;
    if (!link || link.hasAttribute("download") || (link.target && link.target !== "_self")) return;
    let url: URL;
    try {
      url = new URL(link.getAttribute("href") ?? link.href, window.location.href);
    } catch {
      return;
    }
    if (url.origin !== window.location.origin) return;
    if (url.pathname !== window.location.pathname) return;
    if (link.hasAttribute("data-event-menu-shortcut") && url.hash && url.search === window.location.search) {
      closeGlobalMenu();
      const section = document.getElementById(url.hash.slice(1));
      if (!section) return;
      event.preventDefault();
      window.location.hash = url.hash;
      section.scrollIntoView({ block: "start" });
      section.setAttribute("tabindex", "-1");
      section.focus({ preventScroll: true });
      return;
    }
    // Same destination: no navigation will arrive to close the menu, so
    // close here and stay put without a same-page scroll reset.
    event.preventDefault();
    closeGlobalMenu(true);
  }

  /** On an event screen the top row is the way back to the list (「← 전체 행사」); on organization screens it is the 행사 row of the list. */
  function renderEventsLink(id: string, back = false) {
    const label = back ? "전체 행사" : CONSOLE_PAGES.events.label;
    return canSeeEvents ? (
      <Link
        id={id}
        className={`console-nav-item console-nav-root-item${isHome ? " active" : isEventPath ? " active-path" : ""}`}
        href={consolePageHref("events")!}
        aria-current={isHome ? "page" : isEventPath ? "location" : undefined}
        data-rail-tip={label}
      >
        {back ? <BackIcon /> : <EventsIcon />}
        <span className="console-nav-label">{label}</span>
        <NavLinkPending />
      </Link>
    ) : null;
  }

  function renderClientsLink(id: string) {
    return canSeeClients ? (
      <Link
        id={id}
        className={`console-nav-item console-nav-root-item${isClients ? " active" : ""}`}
        href={consolePageHref("clients")!}
        aria-current={isClients ? "page" : undefined}
        data-rail-tip={CONSOLE_PAGES.clients.label}
      >
        <ClientsIcon />
        <span className="console-nav-label">{CONSOLE_PAGES.clients.label}</span>
        <NavLinkPending />
      </Link>
    ) : null;
  }

  function renderTeamLink(id: string) {
    return canManageTeam ? (
      <Link
        id={id}
        className={`console-nav-item console-nav-root-item${isTeam ? " active" : ""}`}
        href={consolePageHref("team")!}
        aria-current={isTeam ? "page" : undefined}
        data-rail-tip={CONSOLE_PAGES.team.label}
      >
        <TeamIcon />
        <span className="console-nav-label">{CONSOLE_PAGES.team.label}</span>
        <NavLinkPending />
      </Link>
    ) : null;
  }

  /**
   * Organization screens (행사 · 고객사 · 팀·권한): one vertical list, each permitted link a full row. Event screens
   * draw no 고객사 / 팀·권한 foot (the account popover keeps 팀·권한); their top row is the 행사 link alone.
   */
  function renderOrgList(eventsLinkId: string, clientsLinkId: string, teamLinkId: string) {
    return canSeeEvents || canSeeClients || canManageTeam ? (
      <div className="console-nav-group console-rail-org" role="group" aria-label="조직 메뉴">
        {renderEventsLink(eventsLinkId)}
        {renderClientsLink(clientsLinkId)}
        {renderTeamLink(teamLinkId)}
      </div>
    ) : null;
  }

  /**
   * The rail's foot on event screens: the attendee page and the venue screen open in a new tab (V3.3 V13). They are
   * plain links, not broadcast commands; the venue screen link is absent while the event's 대형 화면 feature is off.
   * Only READY, LIVE and ENDED events have public pages (server/public-events.js): before that each row is disabled
   * with its reason (aria-disabled, no href) instead of a link to a page that answers 404.
   */
  function renderRailOpenLinks() {
    const slug = shellData?.currentEventMeta?.slug;
    if (!showCurrentEvent || !eventId || !slug) return null;
    const screenOn = eventFeatures.includes("screen");
    const isPublic = ["READY", "LIVE", "ENDED"].includes(eventMeta?.stage ?? "");
    // Only an archived event is closed for good; every other non-public stage is still being prepared.
    const reason = eventMeta?.stage === "ARCHIVED" ? "보관된 행사의 참가자 페이지는 열 수 없습니다." : "행사 준비를 마친 뒤 열 수 있습니다.";
    const row = (label: string, icon: React.JSX.Element, href: string, target: string, rel?: string) => isPublic ? (
      <Link className="console-nav-item console-rail-open" href={href} target={target} rel={rel} data-rail-tip={`${label} (새 탭)`}>
        {icon}
        <span className="console-nav-label">{label}<span className="sr-only"> (새 탭)</span></span>
        <ExternalLinkIcon className="console-rail-open-mark" />
      </Link>
    ) : (
      <button type="button" className="console-nav-item console-rail-open" aria-disabled="true" data-rail-tip={`${label} · ${reason}`} title={reason}>
        {icon}
        <span className="console-nav-label">{label}<span className="sr-only">. {reason}</span></span>
      </button>
    );
    return (
      <div className="console-rail-foot" role="group" aria-label="참가자 페이지와 대형 화면">
        {row("참가자 페이지 열기", <AttendeePageIcon />, `/event/${encodeURIComponent(slug)}`, "_blank", "noopener noreferrer")}
        {/* W38: one 대형 화면 entry. It opens the control drawer (현재 송출, 가리기, 관객 창 열기); nothing is sent by opening it. */}
        {screenOn ? <button type="button" className="console-nav-item console-rail-open" aria-haspopup="dialog" data-rail-tip="대형 화면"
          onClick={() => window.dispatchEvent(new CustomEvent("eventouch:open-screen-control", { detail: { eventId } }))}>
          <ScreenIcon /><span className="console-nav-label">대형 화면</span>
        </button> : null}
      </div>
    );
  }

  function pageHref(pageId: ConsolePageId): string | undefined {
    if (!eventId) return undefined;
    if (pageId === "participants") {
      return showPendingApprovalBadge
        ? `${eventBasePath}/participants?status=PENDING`
        : `${eventBasePath}/participants`;
    }
    if (pageId === "messages") {
      return showMessageAttentionBadge
        ? `${eventBasePath}/messages?attention=1#history-heading`
        : `${eventBasePath}/messages`;
    }
    return consolePageHref(pageId, eventId);
  }

  function isPageVisible(pageId: ConsolePageId): boolean {
    return isMenuPageVisible(pageId, menuContext);
  }

  // The event menu is the proposal's seven groups (EVENT_MENU_GROUPS, v1.2); a row of a permission the
  // account lacks is left out (the feature rows always stay: their screen carries the 사용함/사용안함 switch) and a group with no row left goes with it. A search also offers the screens that live under a row
  // (기간 분석, 명단 가져오기, 무대 진행, 경품 지급 …) as shortcuts, each with its own visibility.
  const itemsForQuery = (query: string) => {
    const visibleIds = EVENT_MENU_GROUPS.flatMap((group) => group.items).filter((id) => isPageVisible(id));
    return {
      groups: EVENT_MENU_GROUPS
        .map((group): EventMenuGroup => ({ ...group, items: group.items.filter((id) => isPageVisible(id) && matchesEventMenu(id, query)) }))
        .filter((group) => group.items.length > 0),
      shortcuts: visibleIds.flatMap((id) => eventMenuShortcuts(id, eventId ?? undefined, query, menuContext).filter((shortcut) => !shortcut.pageId || isPageVisible(shortcut.pageId))),
    };
  };
  const matchingItems = itemsForQuery(eventMenuQuery);
  // The collapsed rail has no search field: it always lists every page, never a stale search's shortcuts.
  const railItems = !railCollapsed && railSearchOpen ? matchingItems : itemsForQuery("");
  const menuResultCount = matchingItems.groups.reduce((sum, group) => sum + group.items.length, 0) + matchingItems.shortcuts.length;


  function renderPageBadges(pageId: ConsolePageId) {
    if (pageId === "participants" && showPendingApprovalBadge) {
      return (
        <span className="nav-badge" role="img" aria-label={`승인 대기 ${eventMeta?.pending ?? 0}건`}>
          {eventMeta?.pending}
        </span>
      );
    }
    if (pageId === "messages") {
      if (showManualDueBadge) return <span className="nav-badge" role="img" aria-label="보내기를 기다리는 예약이 있습니다" title="보내기를 기다리는 예약이 있습니다.">확인</span>;
      return showMessageAttentionBadge ? (
        <span className="nav-badge" role="img" aria-label="발송 기록에 확인할 항목이 있습니다" title="확인할 발송 기록이 있습니다.">확인</span>
      ) : showMessageSummaryUnknown ? (
        <span className="nav-badge" role="img" aria-label="예약 발송 상태를 확인하지 못했습니다" title="예약 발송 상태를 확인하지 못했습니다. 발송 기록에서 확인해 주세요.">상태 확인</span>
      ) : null;
    }
    return null;
  }

  function renderShortcuts(shortcuts: ReturnType<typeof eventMenuShortcuts>, className: string) {
    return shortcuts.map(({ label, href }) => <Link key={href} className={className}
      href={href} data-event-menu-shortcut="" aria-current={pathname === href ? "page" : undefined}>{label}<NavLinkPending /></Link>);
  }

  function renderRailPages(pages: readonly ConsolePageId[]) {
    return pages.map((pageId) => {
      const href = pageHref(pageId);
      if (!href) return null;
      const RailIcon = MENU_ICONS[pageId];
      return <Link key={pageId} className={`console-nav-item console-workspace-link${railPageId === pageId ? " active" : ""}`}
        href={href} aria-current={railPageId === pageId ? "page" : undefined} data-rail-tip={railLabel(pageId)}>
        {RailIcon ? <RailIcon /> : null}<span className="console-nav-label">{railLabel(pageId)}</span>{renderPageBadges(pageId)}<NavLinkPending />
      </Link>;
    });
  }

  /** A section's badge: the first page of it that has one (승인 대기 on 참가자·출입, 확인 on 문자·알림톡). */
  function renderSectionBadges(group: EventMenuGroup) {
    for (const pageId of group.items) {
      const badge = renderPageBadges(pageId);
      if (badge) return badge;
    }
    return null;
  }

  /** A section opens its first visible page; a pending-approval badge sends 참가자·출입 to the pending list, as the old row did. */
  function sectionHref(group: EventMenuGroup): string | undefined {
    const first = group.items.find((id) => isPageVisible(id));
    return first ? pageHref(first) : undefined;
  }

  /**
   * The 8 sections as a tree (2026-12-21 owner: 메뉴에 모든 기능을 여닫기로). A section with 2+ visible pages is a disclosure: its header only
   * opens/closes (a closed list is `hidden`, so it adds no tab stops) and the list holds every visible page. A section with one page
   * (행사 홈) is a plain link. The collapsed rail (icons only) keeps one link per section to its first page. `variant` picks rail or phone menu classes.
   */
  function renderSections(groups: readonly EventMenuGroup[], variant: "rail" | "menu") {
    const rail = variant === "rail";
    return groups.map((group) => {
      const href = sectionHref(group);
      if (!href) return null;
      const SectionIcon = SECTION_ICONS[group.id];
      const active = currentSection?.id === group.id;
      const divider = group.id === "settings" ? <div className={rail ? "console-nav-divider" : "console-menu-divider"} role="separator" /> : null;
      const itemClass = rail ? `console-nav-item console-workspace-link${active ? " active" : ""}` : "console-menu-subitem";
      const pages = group.items.filter((id) => isPageVisible(id) && pageHref(id));
      const expandable = pages.length >= 2 && !(rail && railCollapsed);
      if (!expandable) {
        const link = (
          <Link className={itemClass} href={href} aria-current={active ? "page" : undefined} data-rail-tip={rail ? group.label : undefined} data-menu-section={group.id}>
            {SectionIcon ? <SectionIcon /> : null}{rail ? <span className="console-nav-label">{group.label}</span> : <span>{group.label}</span>}{renderSectionBadges(group)}<NavLinkPending />
          </Link>
        );
        return <Fragment key={group.id}>{divider}{link}</Fragment>;
      }
      const open = sectionOpen(group.id);
      const listId = `${variant}-section-${group.id}`;
      return (
        <Fragment key={group.id}>
          {divider}
          <div className="console-section" data-menu-section={group.id} data-section-open={open ? "true" : "false"} data-section-current={active ? "true" : undefined}>
            <button type="button" className={`${itemClass} console-section-toggle`} aria-expanded={open} aria-controls={listId} data-rail-tip={rail ? group.label : undefined}
              data-section-toggle={group.id} onClick={() => toggleSection(group.id)}>
              {SectionIcon ? <SectionIcon /> : null}{rail ? <span className="console-nav-label">{group.label}</span> : <span>{group.label}</span>}{renderSectionBadges(group)}
              <svg className="console-section-chevron" viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="M6 8l4 4 4-4" /></svg>
            </button>
            <div id={listId} className="console-section-pages" role="group" aria-label={`${group.label} 화면`} hidden={!open}>
              {pages.map((pageId) => {
                const current = railPageId === pageId;
                return (
                  <Link key={pageId} className={`${rail ? "console-nav-item console-workspace-link" : "console-menu-subitem"} console-section-page${current ? " active" : ""}`}
                    href={pageHref(pageId) as string} aria-current={current ? "page" : undefined} data-section-page={pageId}>
                    <span>{railLabel(pageId)}</span>{renderPageBadges(pageId)}<NavLinkPending />
                  </Link>
                );
              })}
            </div>
          </div>
        </Fragment>
      );
    });
  }

  const searchingMenu = eventMenuQuery.trim() !== "";

  function renderEventHubs() {
    const searching = !railCollapsed && railSearchOpen && searchingMenu;
    return (
      <div key="items" className="console-hub-groups" role="group" aria-label="행사 메뉴">
        {searching && railItems.shortcuts.length ? (
          <div className="console-nav-group" role="group" aria-label="바로가기">{renderShortcuts(railItems.shortcuts, "console-nav-item console-workspace-link")}</div>
        ) : null}
        {searching ? (
          // A search lists the matching pages themselves (flat, no headings); without one the rail shows the 8 sections.
          <div className="console-nav-group" role="group" aria-label="찾은 메뉴">{railItems.groups.flatMap((group) => renderRailPages(group.items))}</div>
        ) : (
          <div className="console-nav-group" role="group" aria-label="행사 메뉴 묶음">{renderSections(railItems.groups, "rail")}</div>
        )}
      </div>
    );
  }

  /** The current-event card, shared by the rail and the phone drawer; it is the switch control's face. */
  function renderEventCard() {
    const stage = eventMeta?.stage ?? "";
    return (
      <span className="console-event-card">
        <span className="console-event-text">
          <strong className="console-event-name" title={shellData?.currentEventName ?? undefined}>{shellData?.currentEventName}</strong>
          <span className="console-event-facts" title={eventMeta?.venue ? `장소: ${eventMeta.venue}` : undefined}>
            <span className="console-event-stage" data-tone={stageTone(stage)}>
              <span className={`nav-stage-dot nav-stage-${stageTone(stage)}`} aria-hidden="true" />
              <span className="console-event-stage-label">{stageLabel(stage)}</span>
            </span>
            <span className="nav-event-meta">
              {formatShortDate(eventMeta?.date ?? "")}
            </span>
          </span>
        </span>
        {otherEventsPending > 0 ? (
          <span className="console-event-count" role="img" aria-label={`다른 행사 승인 대기 ${otherEventsPending}건`} title={`다른 행사 승인 대기 ${otherEventsPending}건`}>
            {otherEventsPending}
          </span>
        ) : null}
      </span>
    );
  }

  /** Phone menu and desktop rail share the complete permitted event map. */
  function renderMobileEventMenu() {
    if (!showCurrentEvent || !eventId) return null;
    return (
      <div className="console-menu-event">
        <p className="console-menu-section-label">현재 행사</p>
        <EventSwitcher eventId={eventId} pageId={currentPageId ?? "overview"} variant="drawer" pending={switcherPending} resetKey={globalMenuOpen ? pathname : "closed"}>
          {renderEventCard()}
        </EventSwitcher>
        <div className="console-menu-body">
          <EventMenuSearch query={eventMenuQuery} onChange={setEventMenuQuery} resultCount={menuResultCount} resultsId="mobile-event-menu-results" />
          <div id="mobile-event-menu-results" className="console-menu-hubs">
            {matchingItems.shortcuts.length ? (
              <div className="console-menu-hub-group" role="group" aria-label="바로가기">
                <div className="console-menu-subnav">{renderShortcuts(matchingItems.shortcuts, "console-menu-subitem console-menu-shortcut")}</div>
              </div>
            ) : null}
            {searchingMenu ? (
              <div className="console-menu-hub-group" role="group" aria-label="찾은 메뉴">
                <div className="console-menu-subnav">
                  {matchingItems.groups.flatMap((group) => group.items).map((pageId) => {
                    const pageLink = pageHref(pageId);
                    if (!pageLink) return null;
                    const active = railPageId === pageId;
                    const RailIcon = MENU_ICONS[pageId];
                    return (
                      <Link key={pageId} className="console-menu-subitem" href={pageLink} aria-current={active ? "page" : undefined}>
                        {RailIcon ? <RailIcon /> : null}
                        <span>{railLabel(pageId)}</span>
                        {renderPageBadges(pageId)}
                        <NavLinkPending />
                      </Link>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="console-menu-hub-group" role="group" aria-label="행사 메뉴 묶음">
                <div className="console-menu-subnav">{renderSections(matchingItems.groups, "menu")}</div>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  function renderEventBranch(eventsLinkId: string) {
    return showCurrentEvent && eventId ? (
      <div
        className="nav-event-branch"
        role="group"
        aria-labelledby={eventsLinkId}
      >
        {/* 2026-12-21 (codex mockup): the event name and its switch moved to the top bar (renderEventBar); the rail is only the 8 sections. */}
        {railSearchOpen && !railCollapsed ? (
          <div id="rail-event-menu-search">
            <EventMenuSearch query={eventMenuQuery} onChange={setEventMenuQuery} resultCount={menuResultCount} resultsId="rail-event-menu-results" onDismiss={() => closeRailSearch(true)} />
          </div>
        ) : null}
        <div id="rail-event-menu-results" className="console-hub-list">{renderEventHubs()}</div>
      </div>
    ) : isEventPath && !shellData && !shellError ? (
      // First paint of an event page: the shell data (event name, stage, menu
      // badges) is still in flight. Hold the card and a few menu rows so the
      // rail does not pop in and push everything down (2026-11-23).
      <div className="nav-event-skeleton" aria-hidden="true">
        <span className="nav-skeleton-block nav-skeleton-card" />
        {[0, 1, 2, 3].map((key) => (
          <span key={key} className="nav-skeleton-block nav-skeleton-row" />
        ))}
      </div>
    ) : null;
  }

  /** The human stage word of the top bar chip: 준비 중 / 진행 중 / 종료 (never the raw code). */
  function barStage(stage: string): { label: string; tone: string } {
    if (stage === "LIVE") return { label: "진행 중", tone: "live" };
    if (stage === "DRAFT" || stage === "READY") return { label: "준비 중", tone: "planned" };
    if (stage === "ENDED") return { label: "종료", tone: "ended" };
    if (stage === "ARCHIVED") return { label: "보관", tone: "ended" };
    return { label: "단계 미정", tone: "unknown" };
  }

  /** Top bar of every event page (2026-12-21, codex mockup): collapse button, event name with its switcher, stage chip, 도움말, 참가자 페이지 열기. */
  function renderEventBar() {
    // While the event's name is on its way the bar keeps its place, so the page does not jump down when it arrives.
    if (isEventPath && !shellData && !shellError) return <div className={barStyles.bar} aria-hidden="true" />;
    if (!showCurrentEvent || !eventId) return null;
    const stage = barStage(eventMeta?.stage ?? "");
    const slug = eventMeta?.slug;
    const isPublic = ["READY", "LIVE", "ENDED"].includes(eventMeta?.stage ?? "");
    const screenOn = eventFeatures.includes("screen");
    const screenOff = Boolean(shellData) && !screenOn;
    const reason = eventMeta?.stage === "ARCHIVED" ? "보관된 행사의 참가자 페이지는 열 수 없습니다." : "행사 준비를 마친 뒤 열 수 있습니다.";
    return (
      <header className={barStyles.bar} aria-label="행사 정보" data-event-bar="">
        <ProductButton type="button" variant="ghost" className={barStyles.toggle} aria-label={railCollapsed ? "사이드 메뉴 펼치기" : "사이드 메뉴 접기"}
          aria-expanded={!railCollapsed} aria-controls="console-rail-nav" icon={<SidePanelIcon />} onClick={() => toggleRail()} />
        <EventSwitcher eventId={eventId} pageId={currentPageId ?? "overview"} variant="bar" pending={switcherPending} resetKey={pathname}>
          <span className={barStyles.name} title={shellData?.currentEventName ?? undefined}>{shellData?.currentEventName}</span>
        </EventSwitcher>
        <span className={barStyles.chip} data-tone={stage.tone}>
          {stage.tone === "live" ? <BroadcastIcon className={barStyles.chipIcon} /> : <span className={barStyles.dot} aria-hidden="true" />}{stage.label}
        </span>
        <span className={barStyles.spacer} />
        <div className={barStyles.tools}>
          <Link className={barStyles.tool} href="/help" target="_blank" rel="noopener noreferrer"><HelpCircleIcon />도움말<span className="sr-only"> (새 탭)</span></Link>
          <span className={barStyles.divider} aria-hidden="true" />
          {/* 2026-12-21 (A): 「참가자 화면 보기」「대형 화면 보기」 moved here from every page header; the page header keeps only its own action. */}
          {screenOn ? (
            <button type="button" className={barStyles.tool} aria-haspopup="dialog" data-event-screen-open=""
              onClick={() => window.dispatchEvent(new CustomEvent("eventouch:open-screen-control", { detail: { eventId } }))}>
              <MonitorIcon />대형 화면 보기
            </button>
          ) : screenOff ? (
            <Link className={barStyles.tool} href={`/console/events/${encodeURIComponent(eventId)}/settings#settings-features`}
              title="행사 설정 › 운영 기능에서 「행사장 출력」을 켜면 대형 화면을 쓸 수 있습니다.">
              <MonitorIcon />대형 화면 켜기
            </Link>
          ) : null}
          {slug && isPublic ? (
            <Link className={barStyles.tool} href={`/event/${encodeURIComponent(slug)}`} target="_blank" rel="noopener noreferrer">
              <PhoneIcon />참가자 페이지 열기<ExternalLinkIcon /><span className="sr-only"> (새 탭)</span>
            </Link>
          ) : slug ? (
            <button type="button" className={`${barStyles.tool}`} aria-disabled="true" title={reason}><PhoneIcon />참가자 페이지 열기<span className="sr-only">. {reason}</span></button>
          ) : null}
        </div>
      </header>
    );
  }

  /** The tab row of the section the page belongs to: its visible pages, in menu order (2026-12-21). */
  function renderSectionTabs() {
    if (!showCurrentEvent || !eventId || !currentSection) return null;
    const pages = visibleSectionPages(currentSection, menuContext).flatMap((pageId) => {
      const href = pageHref(pageId);
      return href ? [{ pageId, label: railLabel(pageId), href, badge: renderPageBadges(pageId) }] : [];
    });
    const groups = SECTION_TAB_GROUPS[currentSection.id];
    if (!groups) return <SectionTabs label={`${currentSection.label} 화면`} tabs={pages} currentPageId={railPageId} inRail={currentSection.id === "messages" && !railCollapsed} />;
    // 시안의 탭 이름: 탭 하나가 화면 여러 개를 품을 수 있다(탭 아래 칩으로 전환). 보이는 화면이 없는 탭은 그리지 않는다.
    const view = searchParams?.get("view") === "design" ? "design" : "compose";
    const tabs = groups.flatMap((group) => {
      const held = pages.filter((page) => group.pages.includes(page.pageId as ConsolePageId));
      if (!held.length) return [];
      const href = group.view ? `${held[0].href}${held[0].href.includes("?") ? "&" : "?"}view=${group.view}` : held[0].href;
      return [{
        pageId: held[0].pageId, label: group.label, href, pages: held,
        current: held.some((page) => page.pageId === railPageId) && (!group.view || group.view === view),
        badge: held.map((page) => page.badge).find(Boolean),
      }];
    });
    return <SectionTabs label={`${currentSection.label} 화면`} tabs={tabs} currentPageId={railPageId} />;
  }

  const organizationPermissionSummary = shellData
    ? [
        canSeeEvents ? "행사" : null,
        canSeeClients ? "고객사" : null,
        canManageTeam ? "팀·권한" : null,
      ].filter((label): label is string => label !== null).join(" · ") || "조직 메뉴 권한 없음"
    : "확인 중";

  const warmTimerRef = useRef<number | null>(null);
  const cancelWarm = () => {
    if (warmTimerRef.current !== null) window.clearTimeout(warmTimerRef.current);
    warmTimerRef.current = null;
  };
  const warmFor = (target: EventTarget | null, delay: number) => {
    const url = warmUrlForHref(menuLinkHref(target));
    cancelWarm();
    if (!url) return;
    if (delay <= 0) warmConsoleRead(url);
    else warmTimerRef.current = window.setTimeout(() => warmConsoleRead(url), delay);
  };
  useEffect(() => cancelWarm, []);

  // Collapsed rail: the reduced label shows on hover and keyboard focus beside the icon.
  // The rail clips its own overflow, so the tip is a fixed element outside the scroll area.
  useEffect(() => {
    const aside = asideRef.current;
    setRailTip(null);
    if (!aside || !railCollapsed) return;
    const show = (event: Event) => {
      const item = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-rail-tip]") : null;
      if (!item) { setRailTip(null); return; }
      const rect = item.getBoundingClientRect();
      const next = { label: item.dataset.railTip ?? "", top: rect.top + rect.height / 2, left: rect.right + 8 };
      setRailTip((prev) => (prev && prev.label === next.label && prev.top === next.top && prev.left === next.left ? prev : next));
    };
    const hide = () => setRailTip(null);
    aside.addEventListener("scroll", hide, true);
    aside.addEventListener("pointerover", show);
    aside.addEventListener("focusin", show);
    aside.addEventListener("pointerout", hide);
    aside.addEventListener("focusout", hide);
    return () => {
      aside.removeEventListener("scroll", hide, true);
      aside.removeEventListener("pointerover", show);
      aside.removeEventListener("focusin", show);
      aside.removeEventListener("pointerout", hide);
      aside.removeEventListener("focusout", hide);
    };
  }, [railCollapsed]);
  function toggleRail() {
    setEventMenuQuery("");
    setRailSearchOpen(false);
    setRailTip(null);
    setRailChoice({ base: railDefaultCollapsed, collapsed: !railCollapsed });
  }

  const menuItems = portalReady
    ? createPortal(
        <>
        <div
          ref={operatorMenuRef}
          id="operator-menu"
          className="operator-menu"
          role="dialog"
          aria-label="운영자 메뉴"
          hidden={!operatorMenuOpen}
          style={operatorMenuOpen ? operatorMenuPosition ?? { visibility: "hidden" } : undefined}
        >
          <div className="operator-menu-profile" role="group" aria-label="계정 정보">
            <div className="operator-menu-profile-heading">
              <span className="operator-avatar operator-menu-profile-avatar" aria-hidden="true">{userInitial}</span>
              <div className="operator-menu-profile-identity">
                <strong>{userName}</strong>
                <span>{shellData?.roleLabel ?? "운영자"}</span>
              </div>
            </div>
            <p className="operator-menu-permissions">
              <strong>조직 메뉴 권한</strong>
              <span>{organizationPermissionSummary}</span>
            </p>
          </div>
          <div className="operator-organization-panel"><OrganizationSwitcher confirmLeave={confirmLeave} /></div>
          <Link className="operator-menu-item" href="/account/email">
            <span>내 계정 이메일 인증</span>
            <NavLinkPending edge />
          </Link>
          <Link className="operator-menu-item" href="/account/password">
            <span>비밀번호 변경</span>
            <NavLinkPending edge />
          </Link>
          <Link className="operator-menu-item" href="/help" target="_blank" rel="noopener noreferrer" aria-label="도움말·문의 (새 탭)">
            <span>도움말·문의</span>
          </Link>
          {canManageTeam ? (
            <Link
              className="operator-menu-item"
              href={consolePageHref("team")!}
            >
              <span>{CONSOLE_PAGES.team.label}</span>
              <NavLinkPending edge />
            </Link>
          ) : null}
          {canManageTeam ? (
            <div className="operator-menu-divider" aria-hidden="true" />
          ) : null}
          <ProductButton
            type="button"
            className="operator-menu-item operator-menu-logout"
            onClick={logout}
            disabled={logoutPending}
          >
            <span>{logoutPending ? "로그아웃 중…" : "로그아웃"}</span>
          </ProductButton>
          {logoutError ? <p className="operator-menu-error" role="alert">{logoutError}</p> : null}
        </div>
        {/* Same <body> portal: the sticky rail is its own stacking context and would put the tip under the page. */}
        {railCollapsed && railTip ? (
          <span className="console-rail-tip" aria-hidden="true" style={{ top: railTip.top, left: railTip.left }}>{railTip.label}</span>
        ) : null}
        </>,
        document.body
      )
    : null;


  return (
    <div className="console-shell" data-rail={railCollapsed ? "collapsed" : "expanded"} data-eventbar={showCurrentEvent ? "true" : undefined}>
      <div id={NAV_STATUS_ID} className="sr-only" role="status" />
      {/* The collapse handle straddles the rail edge. It sits outside the rail so the rail neither
          clips it nor has to be raised over the page (and over dialogs rendered inside it). */}
      <ProductButton
        type="button"
        variant="ghost"
        className="console-rail-toggle"
        aria-label="사이드 메뉴"
        tooltip={railCollapsed ? "메뉴 펼치기" : "메뉴 접기"}
        aria-expanded={!railCollapsed}
        aria-controls="console-rail-nav"
        icon={<span className="console-rail-handle" aria-hidden="true" />}
        onClick={toggleRail}
      />
      <aside
        ref={asideRef}
        className="console-sidebar"
        aria-label="운영 콘솔"
        onPointerOver={(event) => warmFor(event.target, event.pointerType === "mouse" ? WARM_HOVER_DELAY_MS : 0)}
        onPointerOut={cancelWarm}
        onFocus={(event) => warmFor(event.target, 0)}
        onTouchStart={(event) => warmFor(event.target, 0)}
        onKeyDown={(event) => {
          // An Escape that only ends Hangul composition stays with the input.
          if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
          // The switch list stops its own Escape; the search field closes through onDismiss.
          if (event.key !== "Escape" || event.defaultPrevented || !railSearchOpen) return;
          event.preventDefault();
          closeRailSearch(true);
        }}
      >
        {showGlobalTrigger ? (
          <div className="console-global-nav">
            <ProductButton
              ref={globalTriggerRef}
              type="button"
              className="console-global-trigger"
              aria-label="메뉴"
              aria-expanded={globalMenuOpen}
              aria-controls="console-global-menu"
              onClick={handleGlobalMenuTrigger}
            >
              <BarsIcon className="console-global-trigger-bars" />
            </ProductButton>
            <nav
              ref={globalMenuRef}
              id="console-global-menu"
              className="console-global-menu"
              aria-label="주요 메뉴"
              hidden={!globalMenuOpen}
              onClickCapture={handleGlobalMenuNavigate}
            >
              {isEventPath ? renderEventsLink("workspace-events-link-global", true) : renderOrgList("workspace-events-link-global", "workspace-clients-link-global", "workspace-team-link-global")}
              <div ref={globalScrollRef} className="console-menu-scroll">
                {renderMobileEventMenu()}
                {/* Reopened 2026-11-21 (owner: 메뉴 서랍 시안 A+B): a zero-height sticky row paints a fade
                    and a "더 있음" cue while the menu still scrolls; it adds nothing to the scroll height.
                    It sits inside the scrolling middle, so it never covers the pinned organization row. */}
                {menuHasMore ? (
                  <div className="console-menu-more" aria-hidden="false">
                    <button type="button" className="console-menu-more-button" onClick={() => globalScrollRef.current?.scrollBy({ top: 240, behavior: "smooth" })}>
                      메뉴 더 보기
                    </button>
                  </div>
                ) : null}
              </div>
              {renderRailOpenLinks()}
            </nav>
          </div>
        ) : null}
        <div className="console-brand-row">
          <Link className="console-brand" href="/console">
            <span className="console-wordmark"><BrandMarkIcon className="console-brand-mark" />EVENTOUCH</span>
            <NavLinkPending edge />
          </Link>
          {showCurrentEvent && !railCollapsed ? (
            <ProductButton
              ref={railSearchTriggerRef}
              type="button"
              variant="ghost"
              className="console-rail-search"
              aria-label="메뉴 찾기"
              aria-expanded={railSearchOpen}
              aria-controls="rail-event-menu-search"
              icon={<SearchIcon />}
              onClick={() => (railSearchOpen ? closeRailSearch() : setRailSearchOpen(true))}
            />
          ) : null}
        </div>

        <ProductButton
          ref={mobileOperatorTriggerRef}
          type="button"
          className="operator-block operator-menu-trigger operator-mobile-trigger"
          aria-label={`계정 메뉴, ${userName}, ${isEventPath ? shellData?.eventRoleLabel : shellData?.roleLabel ?? "역할 확인 중"}`}
          aria-haspopup="dialog"
          aria-expanded={operatorMenuOpen}
          aria-controls="operator-menu"
          onClick={handleOperatorMenuTrigger}
        >
          <Avatar className="operator-avatar" name={userInitial} size={32} shape="circle" tooltip={false} aria-hidden="true" />
        </ProductButton>

        <nav ref={desktopNavRef} className="side-nav desktop-side-nav" id="console-rail-nav" aria-label="주요 메뉴">
          {isEventPath ? renderEventsLink("workspace-events-link", true) : renderOrgList("workspace-events-link", "workspace-clients-link", "workspace-team-link")}
          {/* Only the event card and its menu scroll; 행사 above and the new-tab links below stay put. */}
          <div className="console-rail-scroll">{renderEventBranch("workspace-events-link")}</div>
          {/* Event screens end with two new-tab links (참가자 페이지 · 대형 화면); organization screens have no foot. */}
          {renderRailOpenLinks()}
        </nav>

        <div className="sidebar-bottom">
          <ProductButton
            ref={operatorTriggerRef}
            type="button"
            className="operator-block operator-menu-trigger"
            data-rail-tip={userName}
            icon={<Avatar className="operator-avatar" name={userInitial} size={32} shape="circle" tooltip={false} aria-hidden="true" />}
            endContent={<span className="operator-menu-caret" aria-hidden="true" />}
            aria-haspopup="dialog"
            aria-expanded={operatorMenuOpen}
            aria-controls="operator-menu"
            onClick={handleOperatorMenuTrigger}
          >
            <span className="operator-identity">
              <strong>{userName}</strong>{" "}
              <small>{isEventPath ? shellData?.eventRoleLabel ?? "역할 확인 중" : `${shellData?.roleLabel ?? "역할 확인 중"} · ${organization.context?.organizationName ?? "조직"}`}</small>
            </span>
          </ProductButton>
        </div>
      </aside>

      {menuItems}

      <div className="console-content-shell">
        {renderEventBar()}
        <main id="main-content" className="console-main" tabIndex={-1}>
          <OrganizationContextNotice confirmLeave={confirmLeave} />
          <OperatorReceiptRecovery currentEventId={eventId} currentEventName={shellData?.currentEventName} />
          {!organization.context && organization.loading && !organization.error ? (
            // The organization context is still on its way (it starts as
            // loading). Say nothing about choosing a company yet: that
            // screen only applies once the answer is "none selected", and
            // showing it first made every reload flash a wrong-looking gate
            // (2026-11-23). The address already names the screen, so its title,
            // description and tab row are drawn at their final place meanwhile
            // (W2, 2026-12-02): nothing moves when the role arrives.
            <>{broadcastBarWaiting ? <BroadcastBarPlaceholder /> : null}<ConsoleRouteSkeleton pageId={currentPage?.pageId} eventId={eventId} /></>
          ) : !organization.context ? <section className={freshnessStyles.selectionRequired}>
            <h1>작업할 조직을 선택하세요</h1>
            <p>소속 조직과 그곳에서 맡은 역할을 확인한 뒤 이동합니다.</p>
            <OrganizationSwitcher />
          </section> : <>
          {shellError ? (
            <ConsoleNotice tone="warning" role="alert" className={freshnessStyles.notice}
              action={{ label: "다시 시도", onClick: () => setShellTick((tick) => tick + 1) }}>
              메뉴 정보를 불러오지 못했습니다. 화면 일부가 제한되어 보일 수 있습니다.
            </ConsoleNotice>
          ) : null}
          {updateAvailable && !organization.changed && !["participants", "overview", "events"].includes(currentPage?.pageId ?? "") ? (
            <ConsoleNotice tone="info" role="status" className={freshnessStyles.notice}
              action={{ label: "최신 내용 불러오기", onClick: () => {
                if (!confirmLeave()) return;
                invalidateConsoleReads();
                setPageRevision((value) => value + 1);
                setUpdateAvailable(false);
              } }}>
              다른 작업의 변경이 있을 수 있습니다. 작성 중인 입력은 그대로 유지했습니다.
            </ConsoleNotice>
          ) : null}
          <fieldset disabled={organization.changed} className={freshnessStyles.contextLock}>
            <legend className="sr-only">{organization.context.organizationName} 작업 화면{organization.changed ? " · 작업 중인 조직이 바뀌어 잠김" : ""}</legend>
            <ConsoleViewContext.Provider value={viewContext}><SectionTabsContext.Provider value={renderSectionTabs()}>
              {broadcastBarWaiting ? <BroadcastBarPlaceholder /> : null}
              {showCurrentEvent && eventId && eventFeatures.includes("screen") && !organization.changed ? <EventScreenControl key={`${organization.context.organizationId}:${eventId}`} eventId={eventId} canDisplay={Boolean(shellData?.canDisplay && eventMeta?.stage !== "ARCHIVED")} canScreenPolicy={Boolean(shellData?.canScreenPolicy && eventMeta?.stage !== "ARCHIVED")} broadcastBar={currentSection?.id === "live" && currentPageId !== "liveBoard"} eventEnded={eventMeta?.stage === "ENDED"} /> : null}
              <div key={`${eventId ?? "organization"}:${pageRevision}`} className="console-route-content" inert={leaving} aria-busy={leaving || undefined}>{children}</div>
            </SectionTabsContext.Provider></ConsoleViewContext.Provider>
          </fieldset>
          </>}
        </main>
      </div>
    </div>
  );
}

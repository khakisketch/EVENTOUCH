"use client";

import { roParticle } from "../../../../lib/korean-particle.cjs";
import ProductButton from "../../../ui/ProductButton";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import Link from "../../../ui/ProductLink";
import { loginHrefForLocation } from "../../../auth-redirect";
import { eventStageLabel } from "../../../event-stage";
import { OverviewViewSwitch } from "../../console-ui/ConsoleViewSwitch";
import ConsolePage from "../../console-ui/ConsolePage";
import ConsoleFeedback from "../../console-ui/ConsoleFeedback";
import ConsoleSection from "../../console-ui/ConsoleSection";
import ConsoleRefreshButton from "../../console-ui/ConsoleRefreshButton";
import ConsoleTaskQueue, { type ConsoleTask } from "../../console-ui/ConsoleTaskQueue";
import { participationSnapshot, type ParticipationSnapshot } from "../../../../lib/participation-work";
import ConsoleStatePanel, { type ConsoleStateReason } from "../../console-ui/ConsoleStatePanel";
import ConsoleAvatar from "../../console-ui/ConsoleAvatar";
import ConsoleEmptyState from "../../console-ui/ConsoleEmptyState";
import ListRow from "../../console-ui/ListRow";
import StatusPill from "../../console-ui/StatusPill";
import { CheckIcon, ChevronRightIcon, MegaphoneIcon, PlusIcon, RefreshIcon } from "../../console-ui/ConsoleIcons";
import { CalendarIcon, MapPinIcon } from "../../admin-icons";
import { eventCloseHref, readCloseSnapshot } from "../../console-event-close";
import styles from "./event-overview.module.css";
import board from "./event-overview-board.module.css";
import { consoleFetch, subscribeConsoleFreshness } from "../../../../lib/console-api";
import { useLiveReload } from "../../../../lib/live-changes";
import { hasValidScheduledInstant, messageNeedsAttention } from "../../../../lib/message-attention";
import { attendanceNeedsReview, attendanceNotEntered } from "../../../../lib/attendance-state.cjs";
import { cancellationNeedsReview } from "../../../../lib/cancellation-state.cjs";
import { countRewardAttention } from "../../../../lib/reward-status";
import OverviewSchedule from "./OverviewSchedule";
import StageProgress, { type StageEntry, type StageItem } from "./StageProgress";
import { stageTransitionGuard } from "../../console-ui/stage-guards";
import { canWriteEvent } from "../../../../lib/event-capabilities";

type CheckRow = {
  id: string;
  name: string;
  action: string;
  at: string;
  deskName: string;
};

type ScheduledProgram = {
  id: string;
  title: string;
  date: string;
  start: string;
  end: string;
  place: string;
  published: boolean;
};

// Calendar-day buckets for the operator's situational awareness. Applications
// count participants (cancelled excluded) and entries count unique
// participants with an uncorrected IN record in the period.
type PeriodCounts = {
  today: { applications: number; entries: number };
  yesterday: { applications: number; entries: number };
  last7: { applications: number; entries: number };
};

type Overview = {
  name: string;
  slug: string;
  clientName: string;
  date: string;
  start: string;
  end: string;
  venue: string;
  stage: string;
  capacity: number;
  capacityKnown: boolean;
  registered: number;
  approved: number;
  pendingApproval: number;
  waitlist: number;
  waitlistOpportunity: { count: number; remaining: number | null; uncertain: boolean; excluded: number } | null;
  everIn: number;
  // Same numerator as 현장 모드: only 승인 참가자 who entered. The live board
  // divides by approved so both screens show one denominator; the finished
  // summary keeps the 신청 기준 entryRate that reports use.
  everInApproved: number;
  confirmedNotEntered: number;
  attendanceReview: number;
  cancellationReview: number;
  participantsAvailable: boolean;
  checksAvailable: boolean;
  modulesAvailable: boolean;
  entryRate: number;
  periods: PeriodCounts;
  // Applications per calendar day, oldest first, ending today (14 days). Same definition as periods.
  applicationTrend: number[];
  // Arbitrary-range analysis reuses the exact same definitions: cancelled
  // excluded applications (by createdAt) and uncorrected IN entries deduped
  // per participant (no cancelled filter on checks). Raw values only; the
  // range UI buckets them locally without refetching.
  recent: CheckRow[];
  registrationOpen: boolean;
  openEntryDeskCount: number;
  // 보관 전 확인(stage-guards)에 쓰는 마감 자료: 읽지 못한 보관 전제 이름과 진행 중(OPEN) 참여 프로그램 수.
  // 단계 전환이 행사 설정에서 개요로 옮겨 왔으므로(2026-12-14) 설정 화면이 쓰던 값을 그대로 읽는다.
  archiveUnavailable: string[];
  openModules: number;
  formVersion: number;
  pagePublished: boolean;
  pageDraftDiffers: boolean;
  surveyResponseCount: number | null;
  reportCount: number;
  publishedReportCount: number;
  draftReportCount: number;
  programs: ScheduledProgram[];
  participation: ParticipationSnapshot;
  updatedAt: string;
  canManageEvent: boolean;
  // 단계 전환 권한(event.stage)을 가르는 이 행사의 멤버십. 표시용이며 서버가 매 명령을 다시 확인한다.
  memberships: Array<{ accountId: string; eventId: string; write?: unknown }>;
  messageAttention: number;
  messageAttentionBase: number;
  messageDueAt: number[];
  allMessageDueAt: number[];
  messageClockAt: number;
  messageReviewIncomplete: boolean;
  // 확인 필요 prizes, or null while the 경품 feature is off or unreadable.
  rewardAttention: number | null;
  // 지급 대기 prizes (same bucket as 현장 모드 rewardsWaiting), or null while 경품 is off or unreadable.
  rewardWaiting: number | null;
  messageConnection: "connected" | "disconnected" | "unknown";
};

type OverviewState =
  | { kind: "loading" }
  | { kind: "failed"; message: string; reason?: ConsoleStateReason }
  | { kind: "ready"; overview: Overview };

type Metric = {
  label: string;
  value: string | number;
  detail: string;
  href: string;
};

const STAGE_ORDER = ["DRAFT", "READY", "LIVE", "ENDED", "ARCHIVED"];
const CHECK_TIME_FORMAT = new Intl.DateTimeFormat("ko-KR", {
  month: "numeric",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});
const UPDATED_TIME_FORMAT = new Intl.DateTimeFormat("ko-KR", {
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});
const LIVE_CHECK_TIME_FORMAT = new Intl.DateTimeFormat("ko-KR", {
  hour: "2-digit", minute: "2-digit", hour12: false,
});
const LIVE_CHECK_INTERVAL_MS = 15000;
const LIVE_FULL_READ_INTERVAL_MS = 60000;
const OVERVIEW_READ_TIMEOUT_MS = 8000;

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function records(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value)
    ? value.flatMap((item) => {
        const result = asRecord(item);
        return result ? [result] : [];
      })
    : [];
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function number(value: unknown): number {
  const result = Number(value);
  return Number.isFinite(result) ? result : 0;
}

function formatEventDate(value: string): string {
  if (!value) return "일정 미정";
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return match ? `${match[1]}.${match[2]}.${match[3]}` : value;
}

const KOREAN_WEEKDAY = ["일", "월", "화", "수", "목", "금", "토"];
function formatEventDateLong(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return formatEventDate(value);
  const weekday = KOREAN_WEEKDAY[new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))).getUTCDay()];
  return `${match[1]}년 ${Number(match[2])}월 ${Number(match[3])}일 (${weekday})`;
}

function formatCheckTime(value: string): string {
  if (!value) return "시각 정보 없음";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : CHECK_TIME_FORMAT.format(date);
}

const CHECK_CLOCK_FORMAT = new Intl.DateTimeFormat("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false });
const CHECK_DAY_FORMAT = new Intl.DateTimeFormat("ko-KR", { month: "numeric", day: "numeric" });

// Today's records show only the clock; older ones add a small date line.
function checkClock(value: string, now: Date): { clock: string; day: string | null } | null {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return null;
  return {
    clock: CHECK_CLOCK_FORMAT.format(date),
    day: localDateKey(date) === localDateKey(now) ? null : CHECK_DAY_FORMAT.format(date),
  };
}

function relativeAgo(value: string, now: Date): string | null {
  const minutes = Math.floor((now.getTime() - new Date(value).getTime()) / 60_000);
  if (!Number.isFinite(minutes) || minutes < 0 || minutes >= 24 * 60) return null;
  if (minutes < 1) return "방금 전";
  return minutes < 60 ? `${minutes}분 전` : `${Math.floor(minutes / 60)}시간 전`;
}

function localDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function timeInMinutes(value: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  return hour * 60 + minute;
}

function upcomingPrograms(programs: ScheduledProgram[], now: Date): ScheduledProgram[] {
  const today = localDateKey(now);
  const minuteNow = now.getHours() * 60 + now.getMinutes();
  const ordered = programs
    .filter((program) => /^\d{4}-\d{2}-\d{2}$/.test(program.date) && program.date >= today)
    .slice()
    .sort((left, right) =>
      left.date.localeCompare(right.date) ||
      (timeInMinutes(left.start) ?? -1) - (timeInMinutes(right.start) ?? -1) ||
      left.title.localeCompare(right.title, "ko")
    );
  const todayPrograms = ordered.filter((program) => program.date === today);
  const currentIndex = todayPrograms.findIndex((program) => {
    const start = timeInMinutes(program.start);
    const end = timeInMinutes(program.end);
    return start !== null && start <= minuteNow && (end === null || end >= minuteNow);
  });

  if (currentIndex >= 0) {
    const current = todayPrograms[currentIndex];
    const next = ordered
      .filter((program) => {
        if (program.id === current.id) return false;
        if (program.date > today) return true;
        const start = timeInMinutes(program.start);
        return program.date === today && start !== null && start > minuteNow;
      })
      .slice(0, 2);
    return [current, ...next];
  }

  return ordered
    .filter((program) => {
      if (program.date > today) return true;
      const start = timeInMinutes(program.start);
      return program.date === today && (start === null || start >= minuteNow);
    })
    .slice(0, 3);
}

function formatProgramTime(program: ScheduledProgram): string {
  if (program.start && program.end) return `${program.start}–${program.end}`;
  return program.start || program.end || "시간 미정";
}

type RunbookStatus = "done" | "current" | "upcoming";
type RunbookCue = ScheduledProgram & { status: RunbookStatus };

/**
 * The overview's runbook is the event day's full program order, not only the
 * current/next pair. A future event shows every cue as upcoming; today's
 * event marks completed and current cues against the browser clock. No
 * server-derived live flag is invented here: status is display-only.
 */
function runbookCues(programs: ScheduledProgram[], eventDate: string, now: Date): RunbookCue[] {
  const today = localDateKey(now);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(eventDate) ? eventDate : today;
  const minuteNow = now.getHours() * 60 + now.getMinutes();
  const isToday = date === today;
  const isPast = date < today;
  return programs
    .filter((program) => program.date === date)
    .slice()
    .sort((left, right) =>
      (timeInMinutes(left.start) ?? -1) - (timeInMinutes(right.start) ?? -1) ||
      left.title.localeCompare(right.title, "ko")
    )
    .map((program) => {
      let status: RunbookStatus = "upcoming";
      if (isPast) status = "done";
      if (isToday) {
        const start = timeInMinutes(program.start);
        const end = timeInMinutes(program.end);
        if (start !== null && end !== null && end < minuteNow) status = "done";
        else if (start !== null && start <= minuteNow && (end === null || end >= minuteNow)) status = "current";
      }
      return { ...program, status };
    });
}

function getReportStatus(overview: Overview): string {
  if (overview.reportCount === 0) return "미작성";
  if (overview.publishedReportCount > 0 && overview.draftReportCount > 0) {
    return `공유 ${overview.publishedReportCount} · 작성 중 ${overview.draftReportCount}`;
  }
  if (overview.publishedReportCount > 0) return "공유됨";
  if (overview.draftReportCount === overview.reportCount) return "작성 중";
  return "상태 확인 필요";
}

function metricsForStage(overview: Overview, stage: string, base: string): Metric[] {
  const participantsHref = `${base}/participants`;

  switch (stage) {
    case "DRAFT":
    case "READY":
      // Exactly three peer counts. 정원/대기는 별도 설정 메타 행으로 둔다.
      return [
        { label: "신청", value: overview.registered, detail: overview.cancellationReview ? "신청 상태 기준" : "취소 제외 등록", href: participantsHref },
        { label: overview.cancellationReview ? "승인 상태" : "참가 확정", value: overview.approved, detail: overview.cancellationReview ? "취소 확인 필요 인원 포함" : "승인된 참가자", href: `${participantsHref}?status=APPROVED` },
        { label: "승인 대기", value: overview.pendingApproval, detail: "검토가 필요한 신청", href: `${participantsHref}?status=PENDING` },
      ];
    default:
      return [];
  }
}

// 첫 기록이 들어오면 얇은 줄이 목록 카드로 바뀌며 이 버튼이 다시 만들어진다. 방금 누른 버튼이면 새 버튼이 포커스를 이어받는다.
let recentRefreshPressedAt = 0;

function RecentRefreshButton({ onClick, busy }: { onClick: () => void; busy: boolean }) {
  useEffect(() => {
    if (recentRefreshPressedAt && Date.now() - recentRefreshPressedAt < 15_000 && document.activeElement === document.body) {
      document.getElementById("event-recent-refresh")?.focus();
    }
    recentRefreshPressedAt = 0;
  }, []);
  return (
    <ProductButton
      id="event-recent-refresh"
      type="button"
      variant="ghost"
      className={styles.refreshButton}
      onClick={() => { recentRefreshPressedAt = Date.now(); onClick(); }}
      busy={busy}
      aria-label="출입 기록 새로고침"
      title="출입 기록 새로고침"
    >
      <RefreshIcon />
    </ProductButton>
  );
}

export default function EventOverview({ eventId }: { eventId: string }) {
  const router = useRouter();
  // The shell's name for this very event (null until it has read it): the loading header already carries the final title.
  const [state, setState] = useState<OverviewState>({ kind: "loading" });
  const [reloadRequest, setReloadRequest] = useState({ sequence: 0, automatic: false });
  const [stageRequest, setStageRequest] = useState(0);
  const lastFullRead = useRef<{ eventId: string; version: string | null; at: number } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  // 단계 전환 버튼의 표시 권한을 가르려고 세션의 역할·계정 id를 한 번 읽는다(서버가 매 명령에서 다시 확인한다).
  const [sessionActor, setSessionActor] = useState<{ role: string; userId: string } | null>(null);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await consoleFetch("/api/auth/me", { cache: "no-store" });
        if (!res.ok || cancelled) return;
        const user = asRecord(asRecord(await res.json().catch(() => null))?.user);
        if (cancelled || !user) return;
        setSessionActor({ role: text(user.role), userId: text(user.id) });
      } catch { /* 알 수 없으면 단계 전환 버튼을 열지 않는다 */ }
    })();
    return () => { cancelled = true; };
  }, []);
  const lastShellAttention = useRef<{ eventId: string; count: number; due: number } | null>(null);

  const monitoring = state.kind === "ready" && state.overview.stage === "LIVE" && state.overview.canManageEvent;
  const attentionCount = state.kind === "ready" ? state.overview.messageAttention : null;
  const dueCount = state.kind === "ready" ? state.overview.allMessageDueAt.filter((at) => at <= state.overview.messageClockAt).length : null;

  useEffect(() => {
    if (attentionCount === null || dueCount === null) return;
    const previous = lastShellAttention.current;
    lastShellAttention.current = { eventId, count: attentionCount, due: dueCount };
    if (previous && previous.eventId === eventId && (previous.count !== attentionCount || previous.due !== dueCount)) {
      window.dispatchEvent(new CustomEvent("eventouch:shell-reload"));
    }
  }, [eventId, attentionCount, dueCount]);

  useEffect(() => subscribeConsoleFreshness(() => {
    setReloadRequest(({ sequence }) => ({ sequence: sequence + 1, automatic: false }));
  }), []);

  useLiveReload(eventId, () => setReloadRequest(({ sequence }) => ({ sequence: sequence + 1, automatic: true })), { held: refreshing, always: true });

  useEffect(() => {
    if (!monitoring || refreshing) return;
    let timer: number | undefined;
    function schedule() {
      window.clearTimeout(timer);
      if (document.visibilityState !== "visible") return;
      const delay = !lastFullRead.current?.version ? LIVE_FULL_READ_INTERVAL_MS
        : refreshError ? LIVE_CHECK_INTERVAL_MS * 2 : LIVE_CHECK_INTERVAL_MS;
      timer = window.setTimeout(() => {
        if (document.visibilityState === "visible") {
          setReloadRequest((current) => current.sequence === reloadRequest.sequence
            ? { sequence: current.sequence + 1, automatic: true } : current);
        }
      }, delay);
    }
    schedule();
    document.addEventListener("visibilitychange", schedule);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [monitoring, refreshing, refreshError, reloadRequest]);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), OVERVIEW_READ_TIMEOUT_MS);
    async function load() {
      setRefreshing(true);
      try {
        const previous = lastFullRead.current;
        // Regular full reads also refresh time-based items such as overdue
        // messages, whose display can change without an event write.
        const version = reloadRequest.automatic && previous?.eventId === eventId
          && performance.now() - previous.at < LIVE_FULL_READ_INTERVAL_MS ? previous.version : null;
        const endpoint = `/api/events/${encodeURIComponent(eventId)}/bootstrap`;
        const res = await consoleFetch(version ? `${endpoint}?ifVersion=${encodeURIComponent(version)}&messageRecipientReview=1` : `${endpoint}?messageRecipientReview=1`, {
          cache: "no-store", signal: controller.signal,
        });
        if (cancelled) return;
        if (res.status === 401) {
          router.push(
            loginHrefForLocation(window.location.pathname, window.location.search)
          );
          return;
        }
        if (res.status === 403 || res.status === 404) {
          lastFullRead.current = null;
          setState({ kind: "failed", message: res.status === 404 ? "행사를 찾을 수 없습니다." : "행사에 대한 접근 권한을 확인하세요.", reason: res.status === 404 ? "notFound" : "forbidden" });
          return;
        }
        const data = (await res.json().catch(() => null)) as {
          state?: {
            unchanged?: unknown;
            refreshVersion?: unknown;
            events?: unknown;
            clients?: unknown;
            accounts?: unknown;
            memberships?: unknown;
            integrations?: unknown;
            messageSchedule?: unknown;
            messageReadObservedAt?: unknown;
            recipientReviewVersions?: unknown;
            workspaces?: Record<string, Record<string, unknown> | undefined>;
          } | null;
        } | null;
        if (cancelled) return;
        if (controller.signal.aborted) throw controller.signal.reason;
        const bootstrap = data?.state;
        if (!res.ok || !bootstrap) {
          const message = "행사 홈을 불러오지 못했습니다. 다시 시도하세요.";
          setRefreshError(message);
          setState((current) => current.kind === "ready" ? current : { kind: "failed", message });
          return;
        }
        if (version && bootstrap.unchanged === true && bootstrap.refreshVersion === version) {
          const updatedAt = new Date().toISOString();
          const observed = Date.parse(text(bootstrap.messageReadObservedAt));
          const messageClockAt = Number.isFinite(observed) ? observed : Date.now();
          setState((current) => current.kind === "ready" ? { kind: "ready", overview: {
            ...current.overview,
            messageAttention: current.overview.messageAttentionBase + current.overview.messageDueAt.filter((at) => at <= messageClockAt).length,
            messageClockAt,
            updatedAt,
          } } : current);
          setRefreshError(null);
          return;
        }
        const event = records(bootstrap.events).find((item) => item.id === eventId);
        const workspace = bootstrap.workspaces?.[eventId];
        if (!event || !workspace) {
          const message = "행사를 찾을 수 없습니다.";
          setRefreshError(message);
          setState((current) => current.kind === "ready" ? current : { kind: "failed", message });
          return;
        }

        const accounts = records(bootstrap.accounts);
        // Bootstrap returns only the staff account to STAFF users; managers
        // and agency owners receive their operator account in this projection.
        // This display gate never replaces the server's command authorization.
        const canManageEvent = accounts.some((account) =>
          ["AGENCY", "MANAGER"].includes(text(account.role))
        );
        const closeSnapshot = readCloseSnapshot(event, workspace);
        const clients = records(bootstrap.clients);
        const client = clients.find((item) => item.id === event.clientId);
        const sourceAvailability = asRecord(workspace.reportSourceAvailability);
        const completeRecords = (value: unknown) => Array.isArray(value) && records(value).length === value.length;
        const participantsAvailable = (canManageEvent ? sourceAvailability?.participants === true : workspace.participantsAvailable === true) && completeRecords(workspace.participants);
        const checksAvailable = (canManageEvent ? sourceAvailability?.checks === true : workspace.checksAvailable === true) && completeRecords(workspace.checks);
        const modulesAvailable = closeSnapshot.modulesAvailable;
        const participantRows = records(workspace.participants).filter(
          (person) => String(person.status || "").toUpperCase() !== "CANCELLED"
        );
        const approved = participantRows.filter((person) => person.status === "APPROVED");
        const waitlistRows = participantRows.filter((person) => person.status === "WAITLIST");
        const waiting = waitlistRows.filter((person) => typeof person.id === "string" && person.id.trim() !== "" &&
          (person.cancelled === undefined || person.cancelled === false));
        const waitlistUncertain = waitlistRows.some((person) => typeof person.id !== "string" || person.id.trim() === "" ||
          (person.cancelled !== undefined && typeof person.cancelled !== "boolean"));
        const capacityValue = event.capacity;
        const capacityKnown = (typeof capacityValue === "number" && Number.isSafeInteger(capacityValue) && capacityValue >= 0) ||
          (typeof capacityValue === "string" && /^\d+$/.test(capacityValue) && Number.isSafeInteger(Number(capacityValue)));
        const statusesKnown = participantsAvailable && records(workspace.participants).every((person) =>
          typeof person.id === "string" && person.id.trim() !== "" &&
          ["APPROVED", "PENDING", "WAITLIST", "CANCELLED"].includes(text(person.status)) &&
          (person.cancelled === undefined || typeof person.cancelled === "boolean")
        );
        const capacityCount = capacityKnown ? Number(capacityValue) : 0;
        const availableSeats = capacityCount > 0 ? Math.max(0, capacityCount - approved.length) : null;
        const waitlistOpportunity = (waiting.length || waitlistUncertain) && participantsAvailable &&
          (!capacityKnown || !statusesKnown || waitlistUncertain || capacityCount === 0 || (availableSeats !== null && availableSeats > 0))
          ? { count: waiting.length, remaining: availableSeats, uncertain: !capacityKnown || !statusesKnown || waitlistUncertain,
              excluded: participantRows.filter((person) => person.status === "WAITLIST" && cancellationNeedsReview(person)).length }
          : null;
        const everIn = participantRows.filter((person) => person.everIn === true).length;
        const everInApproved = approved.filter((person) => person.everIn === true).length;
        const registered = participantRows.length;
        const modules = records(workspace.modules);
        const responseRows = records(workspace.responses);
        const surveyModuleIds = new Set(
          modules.filter((module) => module.type === "survey").map((module) => text(module.id)).filter(Boolean)
        );
        const surveyResponseCount = surveyModuleIds.size
          ? responseRows.filter((response) => surveyModuleIds.has(text(response.moduleId))).length
          : null;
        const reportRows = records(workspace.reports);
        const publishedReportCount = reportRows.filter((report) => report.status === "PUBLISHED").length;
        const draftReportCount = reportRows.filter((report) => report.status === "DRAFT").length;
        const deskMap = new Map<string, string>();
        records(workspace.desks).forEach((desk) => {
          if (typeof desk.id === "string") deskMap.set(desk.id, desk.deletedAt ? `${text(desk.name)} (삭제됨)` : text(desk.name));
        });
        // Same condition as the server's 진행 중 전환: one running entry desk (assignment is optional).
        const openEntryDeskCount = records(workspace.desks).filter(
          (desk) => desk.open !== false && text(desk.action).toUpperCase() === "IN"
        ).length;
        const programRows: ScheduledProgram[] = records(workspace.program).flatMap((program, index) => {
          const title = text(program.title);
          if (!title) return [];
          return [{
            id: text(program.id) || `program-${index}`,
            title,
            date: text(program.date),
            start: text(program.start),
            end: text(program.end),
            place: text(program.place),
            published: program.published === true,
          }];
        });
        const checkRecords = records(workspace.checks)
          .filter((check) => typeof check.id === "string" && check.id && check.corrected !== true)
          .map((check) => ({
            id: String(check.id),
            name: text(check.name),
            action: text(check.action),
            at: text(check.at),
            deskName: check.source === "REVIEWED_EXIT" ? "운영자 확인" : deskMap.get(text(check.deskId)) ?? text(check.deskName),
            participantId: text(check.participantId),
          }))
          .sort((left, right) => {
            const leftTime = Date.parse(left.at);
            const rightTime = Date.parse(right.at);
            return (Number.isNaN(rightTime) ? 0 : rightTime) - (Number.isNaN(leftTime) ? 0 : leftTime);
          });
        const checks: CheckRow[] = checkRecords.slice(0, 8);
        const workspaceVenue = asRecord(workspace.venue);
        const pageExperience = asRecord(workspace.pageExperience);
        const now = new Date();
        const messageRows = records(workspace.messages).filter((message) => typeof message.id === "string");
        const schedule = asRecord(bootstrap.messageSchedule);
        const blocked = new Set(records(schedule?.blocked).filter((item) => typeof item.id === "string").map((item) => String(item.id)));
        const hasRealReservations = messageRows.some((message) => message.status === "SCHEDULED" && message.simulate !== true);
        const messageReviewIncomplete = hasRealReservations && (!Array.isArray(schedule?.blocked) || !asRecord(bootstrap.recipientReviewVersions));
        // A reservation can become due even when the server revision is
        // unchanged. Keep only validated timestamps, not message contents,
        // so the next lightweight refresh can update the count locally.
        let messageAttentionBase = 0;
        const messageDueAt: number[] = [];
        const allMessageDueAt: number[] = [];
        for (const message of messageRows) {
          if (message.status === "SCHEDULED" && typeof message.scheduled === "string" && hasValidScheduledInstant(message.scheduled)) {
            allMessageDueAt.push(Date.parse(message.scheduled));
          }
          if (messageNeedsAttention(message, Number.NEGATIVE_INFINITY, blocked.has(text(message.id)))) {
            messageAttentionBase += 1;
          } else if (message.status === "SCHEDULED" && typeof message.scheduled === "string") {
            messageDueAt.push(Date.parse(message.scheduled));
          }
        }
        const observed = Date.parse(text(schedule?.observedAt));
        const messageClockAt = Number.isFinite(observed) ? observed : Date.now();
        const messageAttention = messageAttentionBase + messageDueAt.filter((at) => at <= messageClockAt).length;
        const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const tomorrowStart = new Date(todayStart);
        tomorrowStart.setDate(todayStart.getDate() + 1);
        const yesterdayStart = new Date(todayStart);
        yesterdayStart.setDate(todayStart.getDate() - 1);
        const weekStart = new Date(todayStart);
        weekStart.setDate(todayStart.getDate() - 6);
        const within = (value: string, start: Date, end: Date) => {
          const time = Date.parse(value);
          return Number.isFinite(time) && time >= start.getTime() && time < end.getTime();
        };
        const entriesIn = (start: Date, end: Date) => new Set(
          checkRecords
            .filter((check) => check.action === "IN" && within(check.at, start, end))
            .map((check) => check.participantId || check.id)
        ).size;
        const applicationsIn = (start: Date, end: Date) => participantRows
          .filter((person) => within(text(person.createdAt), start, end))
          .length;
        const periods: PeriodCounts = {
          today: {
            applications: applicationsIn(todayStart, tomorrowStart),
            entries: entriesIn(todayStart, tomorrowStart),
          },
          yesterday: {
            applications: applicationsIn(yesterdayStart, todayStart),
            entries: entriesIn(yesterdayStart, todayStart),
          },
          last7: {
            applications: applicationsIn(weekStart, tomorrowStart),
            entries: entriesIn(weekStart, tomorrowStart),
          },
        };

        const applicationTrend = Array.from({ length: 14 }, (_, index) => {
          const start = new Date(todayStart);
          start.setDate(todayStart.getDate() - (13 - index));
          const end = new Date(start);
          end.setDate(start.getDate() + 1);
          return applicationsIn(start, end);
        });

        lastFullRead.current = { eventId, version: text(bootstrap.refreshVersion) || null, at: performance.now() };
        setState({
          kind: "ready",
          overview: {
            name: text(event.name) || "이름 없는 행사",
            slug: text(event.slug),
            clientName: text(client?.name),
            date: text(event.date),
            start: text(event.start),
            end: text(event.end),
            venue: text(workspaceVenue?.name) || text(event.venue),
            stage: text(event.stage),
            capacity: number(event.capacity),
            capacityKnown,
            registered,
            approved: approved.length,
            pendingApproval: participantRows.filter((person) => person.status === "PENDING").length,
            waitlist: participantRows.filter((person) => person.status === "WAITLIST").length,
            waitlistOpportunity,
            everIn,
            everInApproved,
            confirmedNotEntered: approved.filter(attendanceNotEntered).length,
            attendanceReview: participantRows.filter((person) => attendanceNeedsReview(person)).length,
            cancellationReview: participantRows.filter(cancellationNeedsReview).length,
            participantsAvailable,
            checksAvailable,
            modulesAvailable,
            entryRate: registered ? Math.round((everIn / registered) * 100) : 0,
            periods,
            applicationTrend,
            recent: checks,
            registrationOpen: workspace.registrationOpen === true,
            openEntryDeskCount,
            archiveUnavailable: [!closeSnapshot.participantsAvailable ? "참가자" : "", !closeSnapshot.registrationAvailable ? "접수" : "", !closeSnapshot.modulesAvailable ? "참여 프로그램" : ""].filter(Boolean),
            openModules: closeSnapshot.openModules.length,
            formVersion: number(workspace.publishedVersion),
            pagePublished: Boolean(text(pageExperience?.publishedAt)),
            pageDraftDiffers: number(pageExperience?.draftVersion) !== number(pageExperience?.publishedVersion),
            surveyResponseCount,
            reportCount: reportRows.length,
            publishedReportCount,
            draftReportCount,
            programs: programRows,
            participation: participationSnapshot(workspace, Array.isArray(event.features) ? event.features.filter((feature): feature is string => typeof feature === "string") : []),
            updatedAt: now.toISOString(),
            canManageEvent,
            memberships: Array.isArray(bootstrap.memberships)
              ? bootstrap.memberships.flatMap((value) => {
                  const item = asRecord(value);
                  if (!item || typeof item.accountId !== "string" || typeof item.eventId !== "string") return [];
                  return [{ accountId: item.accountId, eventId: item.eventId, write: item.write }];
                })
              : [],
            messageAttention,
            messageAttentionBase,
            messageDueAt,
            allMessageDueAt,
            messageClockAt,
            messageReviewIncomplete,
            rewardAttention: Array.isArray(event.features) && event.features.includes("reward")
              ? countRewardAttention(workspace)?.attention ?? null : null,
            rewardWaiting: Array.isArray(event.features) && event.features.includes("reward")
              ? countRewardAttention(workspace)?.waiting ?? null : null,
            messageConnection: asRecord(bootstrap.integrations)?.connected === true ? "connected"
              : asRecord(bootstrap.integrations)?.connected === false ? "disconnected" : "unknown",
          },
        });
        setRefreshError(null);
      } catch {
        if (!cancelled) {
          const message = controller.signal.aborted ? "행사 홈 확인이 지연되고 있습니다. 다시 시도하세요." : "연결하지 못했습니다. 다시 시도하세요.";
          setRefreshError(message);
          setState((current) => current.kind === "ready" ? current : { kind: "failed", message });
        }
      } finally {
        window.clearTimeout(timeout);
        if (!cancelled) setRefreshing(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
      controller.abort();
      window.clearTimeout(timeout);
    };
  }, [eventId, router, reloadRequest]);

  function reloadOverview() {
    requestOverviewReload();
    window.dispatchEvent(new CustomEvent("eventouch:shell-reload"));
  }

  function requestOverviewReload() {
    setReloadRequest(({ sequence }) => ({ sequence: sequence + 1, automatic: false }));
  }

  const currentStage = state.kind === "ready" ? state.overview.stage.toUpperCase() : "";

  if (state.kind === "loading") {
    return (
      <ConsolePage pageId="overview" eventId={eventId} titleSwitch={<OverviewViewSwitch eventId={eventId} current="overview" />} eventLine={false} description={"\u00a0"}>
        <ConsoleStatePanel
          kind="loading" shape="overview"
          message="행사 홈을 불러오고 있습니다."
        />
      </ConsolePage>
    );
  }
  if (state.kind === "failed") {
    return (
      <ConsolePage pageId="overview" eventId={eventId} titleSwitch={<OverviewViewSwitch eventId={eventId} current="overview" />} eventLine={false} description={"\u00a0"}>
        <ConsoleStatePanel
          kind="failed"
          message={state.message}
          reason={state.reason}
          onRetry={requestOverviewReload}
        />
      </ConsolePage>
    );
  }

  const overview = state.overview;
  const stageKnown = STAGE_ORDER.includes(currentStage);
  const stageText = stageKnown ? eventStageLabel(currentStage) : "단계 미정";
  const showApprovalAlert = overview.participantsAvailable && overview.pendingApproval > 0 && !["ENDED", "ARCHIVED"].includes(currentStage);
  const live = currentStage === "LIVE";
  const preparing = ["DRAFT", "READY"].includes(currentStage);
  const finished = ["ENDED", "ARCHIVED"].includes(currentStage);
  const base = `/console/events/${encodeURIComponent(eventId)}`;
  const metrics = metricsForStage(overview, currentStage, base);
  const entryProgress = Math.max(0, Math.min(100, overview.entryRate));
  const entryTrack = (
    <div className={styles.entryTrack} role="progressbar"
      aria-label={`입장 진행 ${overview.everIn}/${overview.registered}명, ${overview.cancellationReview ? "신청 상태 기준" : "취소 제외"} 등록 대비 ${overview.entryRate}%`}
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={entryProgress}>
      <span className={styles.entryFill} style={{ width: `${entryProgress}%` }} />
    </div>
  );
  const approvedRosterHref = `${base}/participants?status=APPROVED`;
  const notEnteredRosterHref = `${approvedRosterHref}&attendance=NOT_ENTERED`;
  const entryBasis = overview.cancellationReview ? <p className={styles.entryBasis}>신청 상태 기준 · 취소 기록 확인 필요 인원 포함</p> : null;
  // 진행 중 카드는 현장 모드와 같은 분모(참가 확정)를 쓴다. 신청 수와 승인 대기 ·
  // 대기 명단은 카드에 싣지 않아, 22/70(31%)와 22/58(38%)처럼 갈리던 숫자를 없앤다.
  const liveEntryRate = overview.approved ? Math.round((overview.everInApproved / overview.approved) * 100) : 0;
  const liveEntryProgress = Math.max(0, Math.min(100, liveEntryRate));
  // Reopened 2026-12-02 (owner, E3): the card says its own basis ("/ 참가 확정 N명"); the foot speaks only to explain the
  // count basis when a cancellation review is pending. Waiting approvals stay in 「지금 할 일」, and no desk count or
  // waitlist line fills the foot.
  const liveEntryBasis = overview.cancellationReview ? <p className={styles.entryBasis}>취소 기록 확인 필요 인원 포함</p> : null;
  // One legend ties the figures to the bar; a single link opens the roster that matters now.
  // Archived events are read-only, so they point at the confirmed roster instead of the no-shows.
  const entryLegend = (showNotEntered: boolean) => (
    <div className={styles.liveRosterLinks}>
      <p className={styles.liveLegend}>
        <span><i className={styles.legendDot} aria-hidden="true" />입장 <strong>{overview.everIn}명</strong></span>
        {showNotEntered ? <span><i className={`${styles.legendDot} ${styles.legendDotOpen}`} aria-hidden="true" />{overview.cancellationReview ? "승인 상태 중 미입장" : "확정자 중 미입장"} <strong>{overview.confirmedNotEntered}명</strong></span> : null}
      </p>
      <Link href={showNotEntered ? notEnteredRosterHref : approvedRosterHref} aria-label={showNotEntered ? "미입장 명단 보기" : "참가 확정 명단 보기"}>
        <span className={styles.rosterGo}>명단 보기<span aria-hidden="true">›</span></span>
      </Link>
    </div>
  );
  const now = new Date();
  const runbookDate = /^\d{4}-\d{2}-\d{2}$/.test(overview.date)
    ? overview.date
    : localDateKey(now);
  const schedule = overview.canManageEvent
    ? upcomingPrograms(overview.programs.filter((program) => program.date !== runbookDate), now)
    : [];
  const runbookIsToday = runbookDate === localDateKey(now);
  // Owner 2026-12-14 ("끝나게 되면 끝났다고 뭐가 되어야 되는데"): the stage never moves by itself, so an event still
  // 진행 중 after its end time says so. The card only points at the existing 단계 전환 (with its confirmation); nothing closes here.
  const endedAt = /^\d{4}-\d{2}-\d{2}$/.test(overview.date) && /^\d{2}:\d{2}$/.test(overview.end)
    ? new Date(`${overview.date}T${overview.end}:00`).getTime() : Number.NaN;
  const timeOver = currentStage === "LIVE" && Number.isFinite(endedAt) && now.getTime() > endedAt;
  const runbook = overview.canManageEvent
    ? runbookCues(overview.programs, runbookDate, now)
    : [];

  // 준비 단계의 다음 행동 판단 재료. 공개·접수·디자인은 서로 독립적이다:
  // DRAFT는 비공개, READY부터 기본 디자인으로 공개되며, 접수는 양식 게시로
  // 열리고, 꾸미기 미게시는 미완료가 아니라 선택 사항이다.
  const stageIndex = STAGE_ORDER.indexOf(currentStage);
  const nextStage = stageIndex >= 0 && stageIndex < STAGE_ORDER.length - 1
    ? STAGE_ORDER[stageIndex + 1]
    : null;
  const nextStageText = nextStage ? eventStageLabel(nextStage) : "없음";
  const liveBlocked = overview.openEntryDeskCount === 0;
  // A published form alone cannot receive applications while the event is
  // still private, and an ended event cannot receive them either. Distinguish
  // the saved intake setting from what an attendee can actually do.
  const publicIntakeOpen = ["READY", "LIVE"].includes(currentStage) && overview.registrationOpen;
  // V3.3 V7 (2026-12-02): the header is the event name and one line of its date, time and place; no stage, intake or D-day pill.
  // The day count lives in the schedule's day heads and the intake state in the 참가 접수 check. When published schedule items
  // fall on other days, the saved event day stays the date and the range is told after it ("· 일정 MM.DD–MM.DD", with the year
  // when the range crosses years); no end date is guessed. With no saved date the line says 일정 미정 unless a range says more.
  const scheduleDays = [...new Set([...(overview.date ? [overview.date] : []), ...overview.programs.filter((program) => program.published).map((program) => program.date)]
    .filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date)))].sort();
  const firstDay = scheduleDays[0];
  const lastDay = scheduleDays[scheduleDays.length - 1];
  const rangeDay = (date: string) => (firstDay.slice(0, 4) === lastDay.slice(0, 4) ? date.slice(5) : date).replace(/-/g, ".");
  const scheduleRange = scheduleDays.length > 1 ? `일정 ${rangeDay(firstDay)}–${rangeDay(lastDay)}` : "";
  const eventTime = overview.start && overview.end ? `${overview.start}–${overview.end}` : overview.start ? `${overview.start} 시작` : overview.end ? `${overview.end} 종료` : "";
  // 시안: 「2026년 12월 18일 (금)」. 날짜 형식이 아니면 받은 값을 그대로 둔다.
  const eventDay = overview.date ? formatEventDateLong(overview.date) : scheduleRange ? "" : "일정 미정";
  const eventDayLine = [eventDay, eventTime, scheduleRange].filter(Boolean).join(" · ");
  // V3.3 prototype: a calendar mark before the date·time and a pin before the place (decorative; the text carries the meaning).
  // Phones put the two on their own lines.
  const eventMeta = eventDayLine || overview.venue ? (
    <span className={styles.metaLine}>
      {eventDayLine ? <span className={styles.metaItem}><CalendarIcon />{eventDayLine}</span> : null}
      {eventDayLine && overview.venue ? " " : null}
      {overview.venue ? <span className={styles.metaItem}><MapPinIcon />{overview.venue}</span> : null}
    </span>
  ) : undefined;
  const updatedLabel = monitoring ? (refreshError ? "마지막 확인" : "자동 확인") : "갱신";
  const updatedTime = (monitoring ? LIVE_CHECK_TIME_FORMAT : UPDATED_TIME_FORMAT).format(new Date(overview.updatedAt));
  // 공지 올리기 sits first in the header while attendees can still read notices (not once archived).
  const headerActions = overview.canManageEvent ? (
      <>
        <span className={`${styles.overviewUpdated} console-header-updated`}>
          <ConsoleRefreshButton label="새로고침" text={`${updatedTime} 기준 새로고침`} hint={`${updatedLabel} ${updatedTime}`} busy={refreshing && !reloadRequest.automatic} onRefresh={reloadOverview} />
        </span>
      </>
      ) : null;
  // 참가자 페이지 공유(열기·복사·QR 인쇄)는 참가자 화면의 행사 안내 QR 창이 맡는다. 비가역 마감은 본문 마감 구역의 단일 진입점으로만 둔다.

  // "지금 할 일" ledger: open items as quiet tiles with secondary actions.
  // The overview keeps zero primary actions by contract: navigation and
  // work queues stay secondary links so the single-primary rule applies to
  // committing workspaces, not this status surface.
  type NowItem = ConsoleTask;
  const nowItems: NowItem[] = [];
  if (overview.canManageEvent && currentStage !== "ARCHIVED") {
    if (overview.participantsAvailable && overview.cancellationReview > 0 && !finished) {
      nowItems.push({ key: "cancellation-review", title: "취소 기록 확인", count: `${overview.cancellationReview}명`, hint: "신청 상태와 다른 취소 기록을 확인하세요.", action: "티켓 확인 필요 명단", href: `${base}/participants?ticket=review` });
    }
    if (showApprovalAlert) {
      nowItems.push({
        key: "approval",
        title: "승인 대기",
        count: `${overview.pendingApproval}명`,
        hint: live ? "신청 내역을 확인하고 참가를 확정하세요." : "",
        action: "승인 대기 처리",
        href: `${base}/participants?status=PENDING`,
      });
    }
    if ((preparing || live) && overview.waitlistOpportunity) {
      const opportunity = overview.waitlistOpportunity;
      nowItems.push({
        key: "waitlist-review",
        title: "대기 명단 확인",
        count: opportunity.count ? `${opportunity.count}명${opportunity.uncertain ? " 이상" : ""}` : null,
        hint: (opportunity.uncertain
          ? "정원 또는 참가 상태를 확인한 뒤 대기 명단을 검토하세요."
          : opportunity.remaining === null
            ? "정원 제한 없음 · 운영자가 직접 확정합니다."
            : `${overview.cancellationReview ? "승인 상태" : "확정"} ${overview.approved}명 기준 ${opportunity.remaining}자리 · 자동 확정되지 않습니다.${overview.pendingApproval ? " 승인 대기는 별도입니다." : ""}`) +
          (opportunity.excluded ? ` 취소 기록 확인 ${opportunity.excluded}명은 제외했습니다.` : ""),
        action: "대기 명단 보기",
        href: `${base}/participants?status=WAITLIST`,
      });
    }
    if (overview.messageAttention > 0 || overview.messageReviewIncomplete) {
      nowItems.push({
        key: "message-attention",
        title: "발송 확인 필요",
        count: overview.messageAttention > 0 ? `${overview.messageAttention}건${overview.messageReviewIncomplete ? " 이상" : ""}` : null,
        hint: overview.messageReviewIncomplete ? "일부 예약 상태를 확인하지 못했습니다. 발송 기록 전체를 확인하세요." : "발송 결과와 예약 상태를 확인하세요.",
        action: "발송 확인",
        href: overview.messageReviewIncomplete ? `${base}/messages` : `${base}/messages?attention=1`,
      });
    }
    // 접수와 현장 준비(데스크)는 준비 화면의 체크 카드가 맡는다. 같은 일을 두 번 띄우지 않는다.
    // 진행 중 전환은 준비 카드의 버튼이 맡는다(2026-11-27). 같은 일을 할 일 목록에 다시 띄우지 않는다.
    for (const task of overview.modulesAvailable ? overview.participation.tasks : []) {
      nowItems.push({ ...task, href: `${base}/programs?review=${task.review}&from=overview` });
    }
    if (currentStage === "ENDED") {
      nowItems.push({
        key: "reports",
        title: "결과 보고서",
        count: null,
        hint: `보고서 ${getReportStatus(overview)}.`,
        action: "결과 보고서 보기",
        href: `${base}/reports`,
      });
    }
    // Reopened 2026-11-24 (owner: 경품 대기 한 줄): 지급 대기 prizes during the event use the
    // same count as 현장 모드. A ghost link, never a new primary.
    if (live && overview.rewardWaiting !== null && overview.rewardWaiting > 0) {
      nowItems.push({
        key: "reward-waiting",
        title: "경품 지급 대기",
        count: `${overview.rewardWaiting}건`,
        hint: "",
        action: "경품 지급",
        href: `${base}/rewards`,
      });
    }
    // Last on purpose: a quiet row that never outranks the stage's own work.
    if (overview.rewardAttention !== null && overview.rewardAttention > 0) {
      nowItems.push({
        key: "reward-attention",
        title: "경품 확인 필요",
        count: `${overview.rewardAttention}건`,
        hint: "수령자나 참가 상태를 확인해야 지급할 수 있는 경품이 있습니다.",
        action: "경품 지급",
        href: `${base}/rewards`,
      });
    }
  }

  // 끝난 행사의 입장·퇴장 화면은 「끝난 행사입니다」뿐이다: 그리로 보내지 않고 결과 보고서로 보낸다.
  const fieldOperationsLink = finished ? null : (
    <Link variant={live ? "primary" : "ghost"} href={`${base}/operations`}>입장·퇴장 열기</Link>
  );
  const homeAction = finished
    ? <Link className={board.homeOpen} href={`${base}/reports`}>결과 보고서 보기<span aria-hidden="true"> →</span></Link>
    : <Link className={board.homeOpen} href={`${base}/operations`}>입장·퇴장 열기<span aria-hidden="true"> →</span></Link>;

  // 준비·진행 중 개요의 「지금 할 일」(V3.3 V17): 한 줄에 업무명, 판단 한 줄, 건수, 이동. 조건·순서·목적지는 위 목록 그대로다.
  // 판단에 필요한 설명만 남기고, 대응표에 없는 작업 키는 기존 안내(hint)를 그대로 읽는다.
  const boardStage = preparing || live;
  const rowJudgment: Record<string, (item: NowItem) => string> = {
    "cancellation-review": () => "신청 상태와 다른 취소 기록",
    approval: () => "확정 전 신청",
    "waitlist-review": (item) => item.hint,
    "message-attention": (item) => (overview.messageReviewIncomplete ? item.hint : "발송 결과와 예약 상태"),
    qa: (item) => item.hint,
    photo: () => "공개 전 사진",
    post: () => "공개 전 게시글",
    "reward-waiting": () => "수령 대기",
    "reward-attention": (item) => item.hint,
  };
  const queueItems: NowItem[] = boardStage ? nowItems.map((item) => ({ ...item, note: (rowJudgment[item.key] ?? ((row: NowItem) => row.hint))(item) })) : nowItems;
  // 일부 자료를 확인하지 못했을 때: 빈 상태(초록)와 구별되는 경고이고, 알려진 항목이 있어도 가리지 않는다.
  // 경품 읽기 실패는 서버가 깨진 rewards를 []로 정규화해 현재 응답으로는 구별할 수 없으므로 여기에 넣지 않는다.
  const queuePartial = !(overview.participantsAvailable && overview.modulesAvailable);
  const queuePartialText = "일부 업무 자료를 확인할 수 없어 할 일을 모두 판단할 수 없습니다.";
  const nowSection = (
    <ConsoleSection headingId="event-now-heading" title="지금 할 일" className={boardStage ? board.workColumn : styles.regionQueue}
      action={boardStage ? (nowItems.length ? <span className={styles.queueCount}>{nowItems.length}건</span> : undefined) : (
        <div className={styles.queueActions}>
          {nowItems.length ? <span className={styles.queueCount}>{nowItems.length}가지</span> : null}
          {fieldOperationsLink}
        </div>
      )}>
      <ConsoleTaskQueue items={queueItems} label="지금 할 일"
        empty={boardStage ? "지금 처리할 일이 없습니다." : queuePartial ? queuePartialText : "지금 확인할 운영 항목이 없습니다."}
        variant={boardStage ? "rows" : undefined} notice={boardStage && queuePartial ? queuePartialText : undefined} />
    </ConsoleSection>
  );


  // ---- 행사 전: 준비도. 한 번에 "다 준비됐나"에 답하고, 비어 있는 항목은 카드로 따로 띄운다. ----
  type ReadyItem = { key: string; label: string; state: "done" | "todo" | "optional"; text: string; action: string; href: string };
  const readyItems: ReadyItem[] = [
    {
      key: "intake",
      label: "참가 접수",
      state: publicIntakeOpen ? "done" : "todo",
      text: publicIntakeOpen ? `접수 중 · 양식 버전 ${overview.formVersion}` : currentStage === "DRAFT"
        ? (overview.registrationOpen ? "양식 게시됨 · 접수 대기 · 운영 준비로 전환하면 공개됩니다" : "양식을 게시하고 접수를 여세요") : "접수가 닫혀 있습니다",
      action: currentStage === "DRAFT" && overview.registrationOpen ? "운영 준비 단계 확인" : "접수 설정",
      href: currentStage === "DRAFT" && overview.registrationOpen ? `${base}#event-stage` : `${base}/participants/registration`,
    },
    {
      key: "desk",
      label: "현장 준비",
      state: !liveBlocked ? "done" : currentStage === "READY" ? "todo" : "optional",
      text: liveBlocked ? "가동 중인 입장 데스크가 없습니다" : `입장 데스크 ${overview.openEntryDeskCount}개 가동`,
      action: "입장·퇴장 확인",
      href: `${base}/operations`,
    },
    {
      key: "program",
      label: "프로그램 일정",
      state: overview.programs.length ? "done" : "optional",
      text: overview.programs.length ? `${overview.programs.length}개 등록` : "등록된 프로그램이 없습니다",
      action: "일정 관리",
      href: `${base}/content/program`,
    },
    {
      key: "page",
      label: "참가자 화면",
      state: overview.pagePublished ? "done" : "optional",
      text: overview.pagePublished ? (overview.pageDraftDiffers ? "게시됨 · 새 초안 있음" : "게시됨") : "기본 디자인 사용 중 · 꾸미기는 선택 사항입니다",
      action: "디자인 편집",
      href: `${base}/page`,
    },
    {
      key: "message",
      label: "안내 발송",
      state: overview.messageConnection === "connected" ? "done" : "optional",
      text: overview.messageConnection === "connected" ? "발송 연결됨 · 도달은 별도 확인" : overview.messageConnection === "disconnected" ? "미연결 · 실제 발송 불가" : "발송 연결 상태 확인 필요",
      action: "발송 확인",
      href: `${base}/messages`,
    },
  ];
  const readyRequired = readyItems.filter((item) => item.state === "todo");
  // Reopened 2026-11-24 (owner: 링 필수 기준): required = 접수, and from 운영 준비 the 현장 준비; the rest is 선택.
  // The ring, its accessible name and the supporting line all count required items, like the headline.
  const requiredKeys = currentStage === "READY" ? ["intake", "desk"] : ["intake"];
  const requiredItems = readyItems.filter((item) => requiredKeys.includes(item.key));
  const optionalItems = readyItems.filter((item) => !requiredKeys.includes(item.key));
  const requiredDone = requiredItems.filter((item) => item.state === "done").length;
  const optionalDone = optionalItems.filter((item) => item.state === "done").length;
  const readyPercent = requiredItems.length ? Math.round((requiredDone / requiredItems.length) * 100) : 0;
  // The go-live switch needs more than the required checks: readable participants, no pending approvals, no scheduled send already due.
  const goLiveReady = currentStage === "READY" && overview.participantsAvailable && !liveBlocked && !showApprovalAlert
    && !overview.allMessageDueAt.some((at) => at <= overview.messageClockAt);
  const draftReady = currentStage === "DRAFT" && readyRequired.length === 0;
  // READY with every required check done but the switch still held back (V22: one remaining action is always shown): name what holds it.
  const messagesDue = overview.allMessageDueAt.some((at) => at <= overview.messageClockAt);
  const holdBack = currentStage === "READY" && readyRequired.length === 0 && !goLiveReady
    ? !overview.participantsAvailable ? { text: "참가자 자료를 확인할 수 없습니다", action: "참가자 확인", href: `${base}/participants` }
      : showApprovalAlert ? { text: "확정을 기다리는 신청이 있습니다", action: "승인 대기 처리", href: `${base}/participants?status=PENDING` }
      : messagesDue ? { text: "실행 시각이 지난 예약 발송이 있습니다", action: "발송 확인", href: `${base}/messages?attention=1` }
      : null
    : null;
  const readyHeadline = readyRequired.length
    ? `${currentStage === "DRAFT" ? "접수를 열기까지" : `${nextStageText} 단계로 넘어가기까지`} ${readyRequired.length}가지 남았습니다`
    : holdBack ? `${nextStageText} 단계로 넘어가기 전에 확인할 것이 있습니다`
    : currentStage === "DRAFT" ? "접수를 열 준비가 됐습니다" : "진행 중으로 전환할 준비가 됐습니다";
  const readySub = holdBack ? holdBack.text : `선택 항목 ${optionalDone}/${optionalItems.length} 완료`;
  const nextTodo = readyRequired[0] ?? null;
  const countsUnavailable = !overview.participantsAvailable;

  // Reopened 2026-11-27 (owner: 화살표가 너무 많고 아래 영역이 쓸모없다): one readiness card holds the
  // stage steps, the ring, the go-live action and the checklist; a second card holds the counts and the
  // 14-day signup trend. Nothing below repeats them, so the page ends inside the first screen.
  // 「진행 단계」 카드 (owner 2026-12-14): 단계마다 한 것·빠진 것. 준비 항목(readyItems)을 그 단계에 나눠 담는다.
  const stageItemOf = (key: string, stageAt: number): StageItem | null => {
    const item = readyItems.find((entry) => entry.key === key);
    if (!item) return null;
    const passedOrNow = stageAt <= stageIndex;
    const blocks = key === "desk" && currentStage === "READY" && item.state !== "done";
    return { key, label: item.label, text: item.text, action: item.state === "done" ? undefined : item.action, href: item.state === "done" ? undefined : item.href,
      state: item.state === "done" ? "done" : blocks ? "block" : passedOrNow ? "warn" : "info" };
  };
  const pick = (keys: string[], stageAt: number) => keys.flatMap((key) => stageItemOf(key, stageAt) ?? []);
  const stageEntries: StageEntry[] = [
    { id: "DRAFT", label: eventStageLabel("DRAFT"), items: pick(["intake"], 0) },
    { id: "READY", label: eventStageLabel("READY"), items: pick(["desk", "program", "page", "message"], 1) },
    { id: "LIVE", label: eventStageLabel("LIVE"), items: [{
      key: "time", label: "행사 시간", state: timeOver ? "warn" : "info",
      text: timeOver ? `${overview.end}에 끝나는 행사인데 아직 진행 중이에요. 끝낼 때가 됐어요.` : [formatEventDateLong(overview.date), eventTime].filter(Boolean).join(" · "),
    }] },
    { id: "ENDED", label: eventStageLabel("ENDED"), items: [
      { key: "intake-closed", label: "참가 접수", state: overview.registrationOpen ? "warn" : "done", text: overview.registrationOpen ? "접수 설정이 아직 열려 있어요" : "접수가 닫혀 있어요",
        action: overview.registrationOpen ? "접수 설정" : undefined, href: overview.registrationOpen ? `${base}/participants/registration` : undefined },
      { key: "report", label: "결과 보고서", state: "info", text: `보고서 ${getReportStatus(overview)}`, action: "행사 마감", href: eventCloseHref(eventId) },
    ] },
    { id: "ARCHIVED", label: eventStageLabel("ARCHIVED"), items: [] },
  ];
  const nextStageId = stageIndex >= 0 ? STAGE_ORDER[stageIndex + 1] ?? null : null;
  // 행사 설정에서 옮겨 온 전환과 같은 사전 확인: 보관 전제를 읽지 못했거나 열린 참여 프로그램이 있으면 확인 단계 전에 막는다(서버가 다시 확인).
  const stageGuard = stageTransitionGuard({ next: nextStageId, openEntryDeskCount: overview.openEntryDeskCount, archiveDataUnavailable: overview.archiveUnavailable.length > 0, registrationOpen: overview.registrationOpen, openModules: overview.openModules });
  const stageBlockedBy = stageGuard === "NO_ENTRY_DESK" ? { text: "입장 데스크를 하나 이상 가동하세요.", action: "입장 데스크 열기", href: `${base}/operations` }
    : stageGuard === "ARCHIVE_DATA_UNAVAILABLE" ? { text: `${overview.archiveUnavailable.join(" · ")} 상태를 확인할 수 없어 보관할 수 없어요. 새로고침해도 계속되면 조직 관리자에게 문의하세요.`, action: "마감 조건 확인", href: eventCloseHref(eventId) }
    : stageGuard === "ARCHIVE_OPEN_WORK" ? { text: "접수를 닫고, 진행 중인 참여 프로그램도 모두 닫아야 해요.", ...(overview.registrationOpen ? { action: "접수 설정", href: `${base}/participants/registration` } : { action: "참여 프로그램 닫기", href: `${base}/programs` }) } : null;
  const stageCard = stageIndex >= 0 ? (
    <StageProgress key={currentStage} stages={stageEntries} currentId={currentStage} nextBlocked={stageBlockedBy} eventId={eventId}
      canChangeStage={sessionActor ? canWriteEvent({ role: sessionActor.role, userId: sessionActor.userId, memberships: overview.memberships, eventId }, "event.stage") : null} onStageChanged={() => reloadOverview()} openRequest={stageRequest} />
  ) : null;

  const trend = overview.applicationTrend;
  const trendMax = Math.max(1, ...trend);
  const capacityPercent = overview.capacityKnown && overview.capacity > 0 ? Math.min(100, Math.round((overview.registered / overview.capacity) * 100)) : null;
  const prepHero = preparing ? (
    <section className={board.prepBoard} aria-labelledby="event-prep-heading">
      <h2 id="event-prep-heading" className="sr-only">준비 현황과 주요 지표</h2>
      <div className={board.prepHero}>
        <div className={board.cardHead}>
          <h3 className={board.cardTitle}>행사 준비</h3>
          {goLiveReady || draftReady ? null : <Link className={board.stepLink} href={`${base}#event-stage`} onClick={() => setStageRequest((count) => count + 1)}>단계 설정<span aria-hidden="true">›</span></Link>}
        </div>
        <div className={board.prepTop}>
          <p className={board.prepFraction}><strong>{requiredDone}</strong><span>/{requiredItems.length} 필수 준비</span></p>
          <div className={board.prepCopy}>
            <p className={board.headline}>{readyHeadline}</p>
            <p className={board.sub}>{readySub}</p>
          </div>
        </div>
        <div className={board.readyTrack} role="progressbar" aria-label={`필수 항목 ${requiredItems.length}개 중 ${requiredDone}개 완료, 선택 항목 ${optionalItems.length}개 중 ${optionalDone}개 완료`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={readyPercent}>
          <span style={{ width: `${readyPercent}%` }} />
        </div>
        <div className={board.checkRegion} role="region" aria-labelledby="event-readiness-heading">
          <h4 id="event-readiness-heading" className="sr-only">행사 준비 확인</h4>
          <ul className={board.checkGrid}>
            {readyItems.map((item) => (
              <li key={item.key} data-state={item.state}>
                <Link variant="ghost" className={board.checkCell} href={item.href}>
                  <span className={board.checkMark} data-state={item.state} role="img" aria-label={item.state === "done" ? "완료" : item.state === "todo" ? "필요" : "선택"}>
                    {item.state === "done" ? <CheckIcon /> : item.state === "todo" ? <span aria-hidden="true">!</span> : null}
                  </span>
                  <span className={board.checkCopy}><strong>{item.label}</strong><small>{item.text}</small></span>
                  <ChevronRightIcon className={board.checkChevron} />
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <div className={board.prepFoot}>
          <div className={board.footCopy}>
            {optionalDone < optionalItems.length ? <p>선택 항목은 나중에 해도 됩니다.</p> : null}
            {(goLiveReady || draftReady) && overview.messageConnection === "disconnected" ? (
              <p className={board.prepNotice} role="note">안내 발송은 아직 연결되지 않아 문자·알림톡이 실제로 나가지 않습니다. 전환은 그대로 할 수 있습니다.</p>
            ) : null}
          </div>
          {goLiveReady || draftReady ? (
            <Link className={board.footAction} variant="secondary" href={`${base}#event-stage`} onClick={() => setStageRequest((count) => count + 1)}>{goLiveReady ? "진행 중으로 전환" : `${nextStageText}${roParticle(nextStageText)} 전환`}</Link>
          ) : nextTodo || holdBack ? (
            <Link className={`${board.stepLink} ${board.footAction}`} href={(nextTodo ?? holdBack)!.href}>{(nextTodo ?? holdBack)!.action}<span aria-hidden="true">›</span></Link>
          ) : null}
        </div>
      </div>
      <div className={board.countCard}>
        <div className={board.cardHead}>
          <h3 className={board.cardTitle}>참가 신청</h3>
          <Link className={board.stepLink} href={`${base}/participants`}>참가자 관리<span aria-hidden="true">›</span></Link>
        </div>
        {countsUnavailable ? (
          <p className={styles.restrictedNote}>집계를 표시할 수 없습니다.</p>
        ) : (
          <>
            <Link className={board.countMain} href={metrics[0].href}>
              <strong>{overview.registered}</strong>
              <span>명 {metrics[0].label}{overview.capacityKnown && overview.capacity > 0 ? ` · 정원 ${overview.capacity}명` : overview.capacityKnown ? " · 정원 제한 없음" : ""}</span>
            </Link>
            {capacityPercent !== null ? (
              <div className={board.capacity}>
                <div className={board.capacityTrack} role="progressbar" aria-label={`정원 ${overview.capacity}명 대비 ${capacityPercent}%`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={capacityPercent}>
                  <span style={{ width: `${capacityPercent}%` }} />
                </div>
                <p>정원의 {capacityPercent}% · {Math.max(0, overview.capacity - overview.registered)}자리 남음</p>
              </div>
            ) : !overview.capacityKnown ? (
              <p className={styles.metricConfig}>정원을 확인할 수 없습니다. <Link href={`${base}/settings`}>행사 설정 확인</Link></p>
            ) : null}
            <div className={board.minis}>
              {metrics.slice(1).map((metric) => (
                <Link className={board.mini} href={metric.href} key={metric.label} data-attention={metric.label === "승인 대기" && overview.pendingApproval > 0 ? "true" : undefined}>
                  <strong>{metric.value}</strong><span>{metric.label}</span>
                </Link>
              ))}
              <Link className={board.mini} href={`${base}/participants?status=WAITLIST`}>
                <strong>{overview.waitlist}</strong><span>대기 명단</span>
              </Link>
            </div>
            {overview.checksAvailable ? (
              <div className={board.trend}>
                <p className={board.trendHead}>최근 14일 신청</p>
                <div className={board.bars} role="img" aria-label={`최근 14일 일별 신청 ${trend.join(", ")}명, 오늘이 마지막`}>
                  {trend.map((count, index) => (
                    <span key={index} style={{ "--h": `${Math.round((count / trendMax) * 100)}%` } as CSSProperties} data-today={index === trend.length - 1 ? "true" : undefined} />
                  ))}
                </div>
                <p className={board.trendLine}>
                  <span>오늘 신청 <strong>{overview.periods.today.applications}명</strong> · 최근 7일 신청 <strong>{overview.periods.last7.applications}명</strong></span>
                  <Link className={board.trendLink} href={`${base}/analysis`}>기간 분석 보기<span aria-hidden="true">›</span></Link>
                </p>
              </div>
            ) : null}
          </>
        )}
        {overview.checksAvailable && overview.attendanceReview > 0 ? (
          <p className={styles.metricConfig}>
            일부 출입 기록이 명확하지 않아 입장 수와 입장률이 실제와 다를 수 있습니다.
            {" "}<Link href={`${base}/participants?attendance=REVIEW`}>출입 기록 확인 필요 {overview.attendanceReview}명</Link>
          </p>
        ) : null}
      </div>
    </section>
  ) : null;

  // ---- 행사 중: 상황판. 누적 입장을 가장 크게, 신청·확정·승인 대기·미입장은 카드로. ----
  const liveAvailable = overview.participantsAvailable && overview.checksAvailable;
  const liveBoard = live ? (
    <section className={board.live} aria-labelledby="event-metrics-heading">
      <h2 id="event-metrics-heading" className="sr-only">입장 진행</h2>
      {!liveAvailable ? (
        // A read failure is not an empty count: the card says 확인 불가 instead of a 0, and the page feedback names what could not be read.
        <div className={board.liveMain}>
          <div className={board.liveDark}>
            <div className={board.liveTop}>
              <p className={board.liveLabel}>누적 입장</p>
              {fieldOperationsLink}
            </div>
            <p className={board.liveCount}><strong className={board.liveUnknown}>확인 불가</strong></p>
            <p className={board.liveLabel}>집계를 표시할 수 없습니다. 출입·참가자 자료를 확인하세요.</p>
          </div>
        </div>
      ) : (
        <>
          <div className={board.liveMain}>
            <div className={board.liveDark}>
              <div className={board.liveTop}>
                <p className={board.liveLabel}>누적 입장</p>
                {fieldOperationsLink}
              </div>
              <p className={board.liveCount}>
                <strong>{overview.everInApproved}<span>명</span></strong>
                <span className={board.liveTotal}>/ 참가 확정 {overview.approved}명</span>
                <span className={board.liveRate}>{liveEntryRate}%</span>
              </p>
              <div className={board.liveTrack} role="progressbar"
                aria-label={`입장 진행 ${overview.everInApproved}/${overview.approved}명, 참가 확정 대비 ${liveEntryRate}%`}
                aria-valuemin={0} aria-valuemax={100} aria-valuenow={liveEntryProgress}>
                <span style={{ width: `${liveEntryProgress}%` }} />
              </div>
            </div>
            {liveEntryBasis ? <div className={board.liveFoot}>{liveEntryBasis}</div> : null}
          </div>
          {overview.attendanceReview > 0 ? (
            <p className={`${styles.metricConfig} ${board.liveNote}`}>
              일부 출입 기록이 명확하지 않아 입장 수와 입장률이 실제와 다를 수 있습니다.
              {" "}<Link href={`${base}/participants?attendance=REVIEW`}>출입 기록 확인 필요 {overview.attendanceReview}명</Link>
            </p>
          ) : null}
        </>
      )}
    </section>
  ) : null;

  // ---- 행사 홈 (2026-12-21, owner: codex 시안): 누적 입장 큰 카드 + 신청·참가 확정·승인 대기·미입장 4칸, 위에 단계 표시. 모든 단계에서 같다. ----
  const homeStep = currentStage === "DRAFT" ? 1 : currentStage === "READY" ? 2 : currentStage === "LIVE" ? 3 : finished ? 4 : 0;
  const homeSteps = ["기획", "준비", "진행", "종료"];
  const homeStepper = homeStep ? (
    <ol className={board.homeSteps} aria-label="행사 진행 단계">
      {homeSteps.map((label, index) => (
        <li key={label} data-state={index + 1 < homeStep ? "done" : index + 1 === homeStep ? "now" : "next"} aria-current={index + 1 === homeStep ? "step" : undefined}>
          <span className={board.homeStepNo} aria-hidden="true">{index + 1}</span>{label}
        </li>
      ))}
    </ol>
  ) : null;
  const homeAvailable = overview.participantsAvailable && overview.checksAvailable;
  const homeStat = (label: string, value: number, href: string, attention = false) => (
    <Link className={board.homeStat} href={href} data-attention={attention ? "true" : undefined}>
      <span className={board.homeStatLabel}>{label}</span>
      <strong>{overview.participantsAvailable ? value : "—"}<small>{overview.participantsAvailable ? "명" : ""}</small></strong>
      {overview.participantsAvailable ? null : <span className="sr-only">확인 불가</span>}
    </Link>
  );
  const homeBoard = (
    <section className={board.home} aria-labelledby="event-metrics-heading">
      <h2 id="event-metrics-heading" className="sr-only">입장 현황과 참가자 집계</h2>
      {homeStepper}
      <div className={board.homeGrid}>
        <div className={board.homeEntry}>
          <p className={board.liveLabel}>누적 입장</p>
          {homeAvailable ? (
            <>
              <p className={board.liveCount}>
                <strong>{overview.everInApproved}<span>명</span></strong>
                <span className={board.homeRate}>입장률 {liveEntryRate}%</span>
              </p>
              <div className={board.homeTrack} role="progressbar"
                aria-label={`입장 진행 ${overview.everInApproved}/${overview.approved}명, 참가 확정 대비 ${liveEntryRate}%`}
                aria-valuemin={0} aria-valuemax={100} aria-valuenow={liveEntryProgress}>
                <span style={{ width: `${liveEntryProgress}%` }} />
              </div>
              <div className={board.homeEntryFoot}>
                <p className={board.liveLabel}>{overview.approved ? `참가 확정 ${overview.approved}명 중 ${overview.everInApproved}명 입장` : "아직 참가 확정된 참가자가 없습니다."}</p>
                {homeAction}
              </div>
            </>
          ) : (
            <>
              <p className={board.liveCount}><strong className={board.liveUnknown}>확인 불가</strong></p>
              <div className={board.homeEntryFoot}>
                <p className={board.liveLabel}>집계를 표시할 수 없습니다. 새로고침해도 계속되면 조직 관리자에게 문의하세요.</p>
                {homeAction}
              </div>
            </>
          )}
        </div>
        <div className={board.homeStats}>
          {homeStat("신청", overview.registered, `${base}/participants`)}
          {homeStat("참가 확정", overview.approved, approvedRosterHref)}
          {homeStat("승인 대기", overview.pendingApproval, `${base}/participants?status=PENDING`, overview.pendingApproval > 0)}
          {homeStat("미입장", overview.confirmedNotEntered, notEnteredRosterHref)}
        </div>
      </div>
      {homeAvailable && overview.attendanceReview > 0 ? (
        <p className={`${styles.metricConfig} ${board.liveNote}`}>
          일부 출입 기록이 명확하지 않아 입장 수와 입장률이 실제와 다를 수 있습니다.
          {" "}<Link href={`${base}/participants?attendance=REVIEW`}>출입 기록 확인 필요 {overview.attendanceReview}명</Link>
        </p>
      ) : null}
    </section>
  );

  // 기록이 0건이면 최근 출입은 얇은 한 줄이다(준비 단계 운영자는 줄 자체가 없다). 확인 불가는 빈 상태가 아니다.
  const recentThin = overview.checksAvailable && overview.recent.length === 0;

  return (
    <ConsolePage pageId="overview" eventId={eventId} titleSwitch={<OverviewViewSwitch eventId={eventId} current="overview" />}
      description={eventMeta} eventLine={false} headerActions={headerActions}
      feedback={(overview.participantsAvailable && overview.cancellationReview > 0) || !overview.participantsAvailable || !overview.checksAvailable || !overview.modulesAvailable ? <>
        {overview.canManageEvent && (!overview.participantsAvailable || !overview.checksAvailable || !overview.modulesAvailable) ? <ConsoleFeedback kind="warning">{[!overview.participantsAvailable ? "참가자" : "", !overview.checksAvailable ? "출입 기록" : "", !overview.modulesAvailable ? "참여 프로그램" : ""].filter(Boolean).join(" · ")} 자료를 확인할 수 없어 일부 현황을 표시할 수 없습니다. 새로고침해도 계속되면 조직 관리자에게 문의하세요.</ConsoleFeedback> : null}
        {overview.participantsAvailable && overview.cancellationReview > 0 ? <ConsoleFeedback kind="warning">취소 기록과 신청 상태가 다른 {overview.cancellationReview}명이 등록 집계에 포함돼 있습니다. 참가 여부를 확인해야 하며 승인 상태·입장 집계에도 반영될 수 있습니다. {finished ? "종료 이후에는 참가자 상태를 변경할 수 없습니다. " : ""}<Link href={`${base}/participants?ticket=review`}>티켓 확인 필요 명단 보기</Link></ConsoleFeedback> : null}
      </> : undefined}>
      <div className={overview.canManageEvent ? (boardStage ? board.boardLayout : [styles.overviewCanvas, styles.cardDeck, currentStage === "ARCHIVED" ? styles.overviewArchived : ""].filter(Boolean).join(" ")) : styles.overviewSingle} data-stage={preparing ? "prep" : live ? "live" : "done"}>
      {refreshError ? <p className={`${styles.refreshAlert} state-error`} role="alert">{refreshError} 이전에 불러온 내용은 유지됩니다.</p> : null}
      {overview.canManageEvent ? (
        <>
          {currentStage !== "ARCHIVED" ? (
            <Link href={`${base}/content#content-notice-new`} className={styles.noticeBar} data-notice-bar>
              <MegaphoneIcon />
              <span>새 공지 올리기</span>
            </Link>
          ) : null}
          {homeBoard}
          {finished ? (
            <ConsoleSection headingId="event-close-status-heading" title={currentStage === "ARCHIVED" ? "보관된 행사 마감 확인" : "행사 마감"} description="자동으로 단계를 바꾸지 않습니다." className={styles.regionStatus}>
              <div className={styles.closeStatus}>
                <p>공개 접수 종료{overview.registrationOpen ? " · 접수 설정 열림" : ""} · 보고서 {getReportStatus(overview)} · {stageText}</p>
                <Link className="button button-secondary" href={eventCloseHref(eventId)}>{currentStage === "ARCHIVED" ? "행사 마감 확인" : "행사 마감 시작"}</Link>
              </div>
            </ConsoleSection>
          ) : null}
          {boardStage ? (
            <div className={board.workGrid}>
              {nowSection}
              <OverviewSchedule programs={overview.programs} eventDate={runbookDate} eventStart={overview.start} eventEnd={overview.end} now={now}
                title={runbookIsToday ? "오늘의 일정" : "행사 일정"} contentHref={`${base}/content/program`} />
            </div>
          ) : currentStage !== "ARCHIVED" ? nowSection : null}
          {!boardStage ? <ConsoleSection
            headingId="event-summary-heading"
            title={currentStage === "LIVE" ? "입장 진행" : currentStage === "ENDED" || currentStage === "ARCHIVED" ? "최종 요약" : "주요 지표"}
            className={styles.regionMetrics}
            action={currentStage === "LIVE" ? fieldOperationsLink : undefined}
          >
            <div className={finished ? styles.entryMetricsLayout : undefined}>
            {!overview.participantsAvailable || ((live || finished) && !overview.checksAvailable) ? (
              <p className={styles.restrictedNote}>집계를 표시할 수 없습니다.</p>
            ) : finished ? (
              <div className={styles.entryProgress}>
              <div className={styles.endTop}>
              <div className={board.ring} style={{ "--p": overview.entryRate } as CSSProperties} role="img" aria-label={`최종 입장률 ${overview.entryRate}%`}>
                <div><strong>{overview.entryRate}%</strong><span>최종 입장률</span></div>
              </div>
              <div className={styles.entrySummary}>
                <div className={styles.entryMain}>
                  <span className={styles.metricLabel}>최종 누적 입장</span>
                  <div className={styles.entryValues}>
                    <strong className={styles.entryCount}>
                      {overview.everIn}<span> / {overview.registered}명</span>
                    </strong>
                    <span className={styles.entrySeparator} aria-hidden="true">·</span>
                    <strong className={styles.entryRate}>{overview.entryRate}%</strong>
                  </div>
                </div>
                {currentStage === "ARCHIVED" ? (
                  <span className={styles.readOnlyNote}>보관된 행사는 읽기 전용입니다.</span>
                ) : null}
              </div>
              </div>
              {entryTrack}
              {entryBasis}
              {entryLegend(currentStage !== "ARCHIVED")}
                <div className={styles.summaryFacts}>
                  {currentStage === "ARCHIVED" ? (
                    <Link className={styles.summaryFact} href={`${base}/participants`}>
                      <span>{overview.cancellationReview ? "신청 상태 기준 등록" : "취소 제외 등록"}</span>
                      <strong>{overview.registered}명</strong>
                    </Link>
                  ) : null}
                  {overview.surveyResponseCount !== null ? (
                    <Link className={styles.summaryFact} href={`${base}/reports`}>
                      <span>설문 응답</span>
                      <strong>{overview.surveyResponseCount}건</strong>
                    </Link>
                  ) : null}
                  <Link className={styles.summaryFact} href={`${base}/reports`}>
                    <span>보고서 상태</span>
                    <strong>{getReportStatus(overview)}</strong>
                  </Link>
                </div>
            </div>
          ) : (
            <p className={styles.restrictedNote}>확인 가능한 단계 지표가 없습니다.</p>
          )}

            {overview.checksAvailable && overview.attendanceReview > 0 ? (
              <p className={styles.metricConfig}>
                일부 출입 기록이 명확하지 않아 입장 수와 입장률이 실제와 다를 수 있습니다.
                {" "}<Link href={`${base}/participants?attendance=REVIEW`}>출입 기록 확인 필요 {overview.attendanceReview}명</Link>
              </p>
            ) : null}
            </div>
        </ConsoleSection> : null}
          {!boardStage ? <>
          <ConsoleSection
            headingId="event-runbook-heading"
            title={runbookIsToday ? "오늘의 일정" : "행사 일정"}
            description={runbook.length ? <span className={styles.runbookMeta}>{runbookIsToday ? `${UPDATED_TIME_FORMAT.format(now)} 기준` : formatEventDate(runbookDate)}</span> : undefined}
            action={runbook.length ? (
              <Link variant="ghost" href={`${base}/content/program`}>프로그램 일정</Link>
            ) : (
              <Link variant="ghost" className={styles.addIconLink} href={`${base}/content/program`} aria-label="일정 추가" title="일정 추가">
                <PlusIcon />
              </Link>
            )}
            className={[styles.regionRunbook, runbook.length ? undefined : styles.runbookIdle].filter(Boolean).join(" ")}
          >
            {runbook.length ? (
              <ol className={styles.runbookList}>
                {runbook.map((cue) => (
                  <li
                    key={cue.id}
                    className={`${styles.runbookCue} ${styles[cue.status]}`}
                    aria-current={cue.status === "current" ? "step" : undefined}
                  >
                    <time dateTime={cue.start ? `${cue.date}T${cue.start}` : undefined}>{cue.start || "--:--"}</time>
                    <span className={styles.runbookDot} aria-hidden="true" />
                    <div className={styles.runbookCopy}>
                      <strong>{cue.title}</strong>
                      <span>{cue.place || "장소 미정"} · {formatProgramTime(cue)}</span>
                    </div>
                    <StatusPill className={styles.runbookStatus} tone={cue.status === "current" ? "live" : cue.status === "done" ? "ok" : "neutral"} dot={cue.status === "current"}>
                      {cue.status === "current" ? "현재 시간" : cue.status === "done" ? "지난 일정" : "예정"}
                    </StatusPill>
                  </li>
                ))}
              </ol>
            ) : (
              <p className={styles.runbookEmpty}>
                행사일에 등록된 프로그램이 없습니다.
              </p>
            )}
          </ConsoleSection>
          {schedule.length > 0 ? (
          <aside className={`${styles.rail} ${styles.regionSecondary}`}>
          {schedule.length > 0 ? (
            <ConsoleSection
              headingId="event-schedule-heading"
              title="현재·다음 일정"
              description="다른 행사일의 예정된 일정입니다."
              className={styles.scheduleRail}
            >
              <ol className={styles.programList}>
                {schedule.map((program) => (
                  <li key={program.id}>
                    <div className={styles.programTime}>
                      <span>{formatEventDate(program.date)}</span>
                      <span>{formatProgramTime(program)}</span>
                    </div>
                    <div className={styles.programInfo}>
                      <strong>{program.title}</strong>
                      {program.place ? <span>{program.place}</span> : null}
                    </div>
                    <StatusPill tone="neutral">예정</StatusPill>
                  </li>
                ))}
              </ol>
            </ConsoleSection>
          ) : null}
          </aside>
          ) : null}
          </> : null}
          {/* 단계 카드와 준비 현황은 시안의 첫 화면 아래로 내려 갔다(2026-12-21): 단계 전환·준비 점검은 그대로 여기서 한다. */}
          {stageCard}
          {prepHero}
      </>
      ) : (
        <p className={styles.restrictedNote}>행사 지표는 행사 운영자에게 표시됩니다.</p>
      )}

      {overview.canManageEvent ? null : recentThin ? (
        // G5 (2026-12-02): no records is one thin line: title, a short note, refresh. Only the assigned-desk view draws recent
        // entries now (V3.3 V20): the manager's overview no longer lists them, and its read failure shows on the entry card.
        <div className={`${styles.recentCompact} ${styles.regionRecent}`}>
          <h2 id="event-recent-heading" className={styles.recentCompactTitle}>배정 데스크 최근 출입</h2>
          <span className={styles.recentCompactMeta}>
            <span aria-hidden="true">· </span>아직 기록이 없습니다 · <time dateTime={overview.updatedAt}>마지막 갱신 {UPDATED_TIME_FORMAT.format(new Date(overview.updatedAt))}</time>
          </span>
          <RecentRefreshButton onClick={reloadOverview} busy={refreshing} />
          {refreshing ? <p className={styles.refreshStatus} role="status">최신 내용을 불러오고 있습니다.</p> : null}
        </div>
      ) : (
      <ConsoleSection
        headingId="event-recent-heading"
        title="배정 데스크 최근 출입"
        className={styles.regionRecent}
        description={<time dateTime={overview.updatedAt}>마지막 갱신 {UPDATED_TIME_FORMAT.format(new Date(overview.updatedAt))}</time>}
        action={(
          <div className={styles.recentActions}>
            <span className={styles.recentCount}>{overview.checksAvailable ? `${overview.recent.length}건` : "확인 불가"}</span>
            <RecentRefreshButton onClick={reloadOverview} busy={refreshing} />
          </div>
        )}
      >
        {refreshing ? <p className={styles.refreshStatus} role="status">최신 내용을 불러오고 있습니다.</p> : null}
        {!overview.checksAvailable ? <ConsoleEmptyState kind="error-soft" title="출입 기록을 확인할 수 없습니다" description="새로고침해도 계속되면 조직 관리자에게 문의하세요." /> : overview.recent.length ? (
          <ul className={styles.activityList}>
            {overview.recent.map((check) => {
              const when = checkClock(check.at, now);
              const ago = relativeAgo(check.at, now);
              const where = [check.deskName, ago].filter(Boolean).join(" · ");
              const kind = check.action === "IN" ? "입장" : check.action === "OUT" ? "퇴장" : "기록";
              return (
                <ListRow
                  as="li"
                  key={check.id}
                  density="dense"
                  leading={<ConsoleAvatar name={check.name || "?"} tone={check.action === "IN" ? "ok" : "neutral"} />}
                  title={<span className={styles.checkLine}><strong>{check.name || "이름 없음"}</strong><StatusPill tone={check.action === "IN" ? "ok" : "neutral"} size="sm">{kind}</StatusPill></span>}
                  meta={where || undefined}
                  trailing={(
                    <time className={styles.checkTime} dateTime={check.at || undefined}>
                      {when ? <><span>{when.clock}</span>{when.day ? <small>{when.day}</small> : null}</> : formatCheckTime(check.at)}
                    </time>
                  )}
                />
              );
            })}
          </ul>
        ) : null}
      </ConsoleSection>
      )}
      {overview.canManageEvent && !preparing && !live ? (
        <div className={styles.regionAnalysis}>
          <div className={styles.periodLine}>
            {overview.participantsAvailable && overview.checksAvailable ? (
              <>
                <p className={styles.periodTitle}>{preparing ? "신청 흐름" : "신청·입장 흐름"}</p>
                <div className={styles.periodStats}>
                  <span className={styles.periodStat}><small>오늘 신청</small><strong>{overview.periods.today.applications}<em>명</em></strong></span>
                  {preparing ? (
                    <span className={styles.periodStat}><small>어제 신청</small><strong>{overview.periods.yesterday.applications}<em>명</em></strong></span>
                  ) : (
                    <span className={styles.periodStat}><small>오늘 입장</small><strong>{overview.periods.today.entries}<em>명</em></strong></span>
                  )}
                  <span className={styles.periodStat}><small>최근 7일 신청</small><strong>{overview.periods.last7.applications}<em>명</em></strong></span>
                </div>
              </>
            ) : <span className={styles.periodMuted}>참가자 또는 출입 기록을 확인할 수 없어 기간 집계를 표시할 수 없습니다.</span>}
            <Link className={styles.periodLink} href={`${base}/analysis`}>
              <span className={styles.rosterGo}>기간 분석 보기<span aria-hidden="true">›</span></span>
            </Link>
          </div>
        </div>
      ) : null}
      </div>
      {/* The 현황 | 기간 분석 tab row is left out on phones (the first screen is short): 기간 분석 is this link there. */}
      <Link variant="ghost" className={styles.phoneAnalysisLink} href={`${base}/analysis`}>기간 분석 열기</Link>
    </ConsolePage>
  );
}

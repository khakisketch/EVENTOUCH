"use client";

import ProductButton from "../../../../ui/ProductButton";
import ValidatedForm from "../../../../ui/ValidatedForm";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { loginHrefForLocation } from "../../../../auth-redirect";
import ConsolePage from "../../../console-ui/ConsolePage";
import ConsoleFeedback from "../../../console-ui/ConsoleFeedback";
import ConsoleNotice from "../../../console-ui/ConsoleNotice";
import ConsoleFormActions from "../../../console-ui/ConsoleFormActions";
import ConsoleConfirm from "../../../console-ui/ConsoleConfirm";
import RowMenu, { type RowMenuItem } from "../../../console-ui/RowMenu";
import StepDialog from "../../../console-ui/StepDialog";
import { StepChoice, StepList, StepNote } from "../../../console-ui/StepParts";
import { DownloadIcon, PlusIcon, XIcon } from "../../../console-ui/ConsoleIcons";
import ConsoleRefreshButton from "../../../console-ui/ConsoleRefreshButton";
import ConsoleEmptyState from "../../../console-ui/ConsoleEmptyState";
import ConsoleStatePanel, { type ConsoleStateReason } from "../../../console-ui/ConsoleStatePanel";
import usePhoneViewport from "../../../console-ui/use-phone-viewport";
import { useConsoleDraftGuard } from "../../../console-draft-guard";
import styles from "./reports.module.css";
import CloseSteps from "../close/CloseSteps";
import { reportTitle } from "../close/close-model";
import ReportSlideEditor, { type EvidenceByKind } from "./ReportSlideEditor";
import type { SlideImageRef } from "../../../../../lib/report-slides.cjs";
import { consoleFetch } from "../../../../../lib/console-api";
import { useLiveReload } from "../../../../../lib/live-changes";
import { canWriteEvent } from "../../../../../lib/event-capabilities";
import { reportAttendanceOf, type ReportAttendance } from "../../../../../lib/report-attendance";
import { abandonOperatorAttempt, acknowledgeOperatorReceipt, confirmsReportCommand, isOrganizationContextBlock } from "../../../../../lib/operator-context";
import { forgetOperatorReceipt, manageOperatorReceipt } from "../../../../../lib/operator-receipts";
import { useEventReceipts } from "../../../../../lib/use-event-receipts";
import { groupSitePhotos, placeSitePhotos, placedSitePhotos, rememberSitePhotos } from "../../../../../lib/report-site-photos.cjs";
import { DEFAULT_ORDER, DEFAULT_RATIO, RATIOS, REPORT_BRAND_COLOR, imageRef, type ReportSlide as SlideData } from "../../../../../lib/report-slides.cjs";
import { buildDefaultSlides, ensureElements } from "../../../../../lib/report-slide-layout.cjs";

type ReportSnapshot = {
  event?: { name?: unknown; date?: unknown; start?: unknown; end?: unknown; venue?: unknown; client?: unknown };
  metrics?: { total?: unknown; pending?: unknown; approved?: unknown; checked?: unknown; inside?: unknown; rate?: unknown; attendanceReview?: unknown;
    arrivedNotEntered?: unknown; attendanceReviewVersion?: unknown; cancellationReview?: unknown };
  groups?: Array<{ name?: unknown; count?: unknown }>;
  booths?: Array<{ name?: unknown; used?: unknown; capacity?: unknown }>;
  programs?: Array<{ name?: unknown; type?: unknown; responses?: unknown }>;
  survey?: Array<{ name?: unknown; count?: unknown; average?: unknown | null; questions?: Array<{ name?: unknown; average?: unknown | null; count?: unknown }> }>;
  photos?: Array<{ image?: unknown; caption?: unknown }>;
  capturedAt?: unknown;
  revision?: unknown;
};

type ReportDraft = { id: string | null; title: string; dirty: boolean };
/** `placed`: site photos this draft already dealt with, so one taken off a slide stays off after saving. */
type SlideDraft = { id: string; slides: SlideData[]; ratio: string; placed: Record<string, string> };

type Report = {
  id: string;
  title: string;
  subtitle: string;
  coverNote: string;
  summary: string;
  sections: string[];
  color: string;
  ratio: string;
  /** Stored deck; null for a report saved before slides existed (the default deck is built from its snapshot). */
  slides: SlideData[] | null;
  sitePhotos?: unknown;
  status: string;
  version: number;
  createdAt: string;
  publishedAt: string;
  familyId?: string;
  snapshot?: ReportSnapshot | null;
};

/** 서버가 준 보고서 하나. 처음 받을 때와 저장한 답을 받을 때 똑같이 읽는다. */
function readReport(item: Record<string, unknown>): Report | null {
  if (typeof item.id !== "string" || !item.id) return null;
  return {
    id: item.id,
    title: text(item.title),
    subtitle: text(item.subtitle),
    coverNote: text(item.coverNote),
    summary: text(item.summary),
    sections: Array.isArray(item.sections)
      ? item.sections.filter((section): section is string => typeof section === "string")
      : [],
    color: /^#[0-9a-f]{6}$/i.test(text(item.color)) ? text(item.color).toUpperCase() : REPORT_BRAND_COLOR,
    ratio: RATIOS.includes(text(item.ratio)) ? text(item.ratio) : DEFAULT_RATIO,
    slides: Array.isArray(item.slides) && item.slides.length ? (item.slides as SlideData[]) : null,
    sitePhotos: item.sitePhotos,
    status: text(item.status) || "DRAFT",
    version: Number(item.version) || 1,
    createdAt: text(item.createdAt),
    publishedAt: text(item.publishedAt),
    familyId: typeof item.familyId === "string" ? item.familyId : undefined,
    snapshot: (typeof item.snapshot === "object" && item.snapshot !== null
      ? (item.snapshot as ReportSnapshot)
      : null),
  };
}

// The deck a report shows: stored slides, else the default deck from its frozen snapshot.
// 2026-12-21 owner: 보고서 전체 자유 편집 — slides saved with fixed slots get their elements
// here (lazy migration); the first edit saves them.
// 2026-12-28 owner: 현장 사진은 자기 구역 슬라이드에 기본으로 올라간다 — a draft shows every site photo, also later ones.
function reportDeck(report: Report, eventName: string, evidence: EvidenceByKind): { slides: SlideData[]; left: number } {
  const ratio = RATIOS.includes(report.ratio) ? report.ratio : DEFAULT_RATIO;
  const slides = report.slides?.length
    ? ensureElements(report.slides, report.snapshot, { ratio })
    : buildDefaultSlides(report.snapshot, { createdAt: report.createdAt, eventName, ratio });
  return report.status === "DRAFT" ? placeSitePhotos(slides, evidence, placedSitePhotos(report), { snapshot: report.snapshot, ratio }) : { slides, left: 0 };
}

const REPORT_SOURCE_LABELS = {
  venue: "행사 장소", participants: "참가자", checks: "입장 기록", responses: "응답",
  modules: "이벤트", groups: "참가자 그룹", booths: "부스", questions: "질문",
  photos: "사진", survey: "설문 응답", draw: "럭키드로우",
} as const;
type ReportSource = keyof typeof REPORT_SOURCE_LABELS;
type ReportSources = Record<ReportSource, boolean>;

function reportSources(value: unknown): ReportSources {
  const source = typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown> : {};
  return Object.fromEntries(Object.keys(REPORT_SOURCE_LABELS).map((key) => [key, source[key] === true])) as ReportSources;
}

type Ready = {
  kind: "ready";
  eventName: string;
  archived: boolean;
  stage: string;
  sources: ReportSources;
  cancellationReviewSupported: boolean;
  metrics: ReportAttendance;
  evidence: EvidenceByKind;
  evidenceSources: Record<string, "UPLOAD" | "ATTENDEE_PHOTO">;
  attendeePhotos: Array<{ id: string; fileId: string; caption: string; imported: boolean }>;
  reports: Report[];
  role: string;
  userId: string;
  memberships: Array<{ accountId: string; eventId: string; write?: unknown }>;
};

type State = { kind: "loading" } | { kind: "failed"; message: string; reason?: ConsoleStateReason } | Ready;
type ReportFailure = { message: string; field?: string; code?: string };
type ReportAttempt = { eventId: string; command: string; payload: Record<string, unknown>; fingerprint: string; commandId: string; successMessage: string; fromDialog: boolean; uncertain: boolean; slides: SlideDraft | null };

const DEFAULT_SLIDE_COUNT = DEFAULT_ORDER.length;

function randomCommandId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `web-${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** 보고서를 만든 뒤 바뀌었는지 알려 줄 숫자. */
const ATTENDANCE_LABELS = [
  ["total", "신청"],
  ["approved", "참가 확정"],
  ["pending", "승인 대기"],
  ["checked", "입장한 사람"],
] as const;

// What the saved figures cannot vouch for. The slides are the client's document, so the operator reads these beside them.
function savedReportWarnings(snapshot: ReportSnapshot | null | undefined): string[] {
  const damaged = (value: unknown) => !Array.isArray(value) || value.some((item) => typeof item !== "object" || item === null || Array.isArray(item));
  const metrics = snapshot?.metrics;
  const lines: string[] = [];
  if (!metrics || typeof metrics !== "object" || Array.isArray(metrics)) lines.push("저장된 참가·입장 집계를 확인할 수 없습니다.");
  else {
    const count = (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
    const attendance = count(metrics.attendanceReview);
    const cancellation = count(metrics.cancellationReview);
    if (attendance === null) lines.push("저장 당시 출입 기록의 확인 필요 여부는 이 보고서에서 확인할 수 없습니다.");
    else {
      if (attendance > 0) lines.push(`출입 기록 확인 필요 ${attendance}명 · 입장 수와 입장률이 실제와 다를 수 있습니다.`);
      if (metrics.attendanceReviewVersion !== 2) lines.push("저장 당시 최근 출입 이력과의 일치 여부는 확인할 수 없습니다.");
    }
    if (cancellation === null) lines.push("취소 기록과 신청 상태를 확인한 결과가 저장되지 않았습니다.");
    else if (cancellation > 0) lines.push(`취소 기록과 신청 상태가 다른 ${cancellation}명이 등록 집계에 포함돼 있습니다.`);
  }
  const programs = damaged(snapshot?.programs);
  const booths = damaged(snapshot?.booths);
  if (programs && booths) lines.push("저장된 이벤트와 부스 정보를 확인할 수 없습니다.");
  else if (programs) lines.push("저장된 이벤트 정보를 확인할 수 없습니다.");
  else if (booths) lines.push("저장된 부스 정보를 확인할 수 없습니다.");
  if (damaged(snapshot?.survey)) lines.push("저장된 만족도 정보를 확인할 수 없습니다.");
  if (damaged(snapshot?.photos)) lines.push("저장된 승인 사진 정보를 확인할 수 없습니다.");
  return lines;
}

function attendanceChanges(report: Report | null | undefined, latest: ReportAttendance) {
  const snapshot = report?.snapshot?.metrics;
  return ATTENDANCE_LABELS.flatMap(([key, label]) => {
    const saved = snapshot?.[key];
    return typeof saved === "number" && Number.isSafeInteger(saved) && saved >= 0 && saved !== latest[key]
      ? [{ label, saved, current: latest[key] }] : [];
  });
}

// Frozen snapshot timestamps render as a compact local wall time so the
// 집계 기준 stays distinct from date-only shared/published stamps.
function capturedLabel(value: unknown): string {
  if (typeof value !== "string" || !value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  return new Intl.DateTimeFormat("ko-KR", {
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hour12: false,
  }).format(date);
}

function reportFragment(id: string): string {
  return `report-${encodeURIComponent(id)}`;
}

export default function ReportsWorkspace({ eventId }: { eventId: string }) {
  const router = useRouter();
  const [state, setState] = useState<State>({ kind: "loading" });
  const [reloadTick, setReloadTick] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshFailure, setRefreshFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ReportFailure | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [editReport, setEditReport] = useState<Report | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [draftPreview, setDraftPreview] = useState<ReportDraft | null>(null);
  const [slideDraft, setSlideDraft] = useState<SlideDraft | null>(null);
  const inlineEdit = createOpen && editReport !== null;
  const [saveSlot, setSaveSlot] = useState<HTMLElement | null>(null);
  // Owner 2026-12-25: the report's name is changed in the row that shows it, not in a field at the foot of the page.
  const [titleSlot, setTitleSlot] = useState<HTMLElement | null>(null);
  // 2026-12-21 owner: 시안 09 — 콘솔 메뉴 없이 슬라이드만 보이는 전체 화면 편집. 같은 편집·저장·이동 가드 흐름을 그대로 쓴다.
  const [focusEdit, setFocusEdit] = useState(false);
  const [restoreSlotEl, setRestoreSlotEl] = useState<HTMLElement | null>(null);
  const [activeSlide, setActiveSlide] = useState(0);
  const draftDirty = Boolean(createOpen && draftPreview?.id === detailId && draftPreview.dirty);
  const inlineSelectionRef = useRef({ id: detailId, locked: false });
  inlineSelectionRef.current = { id: detailId, locked: draftDirty };
  // 이 화면 위에 여는 창: 새로 만들기 · 잠긴 보고서를 새로 만들어 고치기 · 보고서 설정 · 행사 마감.
  const [popup, setPopup] = useState<"make" | "again" | "settings" | "close" | null>(null);
  const phone = usePhoneViewport();
  const detailFocusRef = useRef(false);
  const pendingCommandsRef = useRef(new Map<string, string>());
  const sendingRef = useRef(false);
  const [pendingReport, setPendingReport] = useState<ReportAttempt | null>(null);
  const pendingReportRef = useRef<ReportAttempt | null>(null);
  const activeEventRef = useRef(eventId);
  activeEventRef.current = eventId;
  const [checkingReport, setCheckingReport] = useState(false);
  const [abandonReportConfirm, setAbandonReportConfirm] = useState(false);
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  const otherReportReceipt = useEventReceipts(eventId).some((item) =>
    ["report.create", "report.update", "report.publish", "report.successor"].includes(item.command) && item.commandId !== pendingReportRef.current?.commandId);
  useEffect(() => {
    if (!pendingReport || pendingReport.eventId !== eventId) return;
    return manageOperatorReceipt(pendingReport.commandId);
  }, [eventId, pendingReport]);
  // Tracks a dialog save whose outcome is still unknown (ambiguous failure
  // kept its idempotent key). Dismissal must warn that it may already have
  // applied instead of claiming a cancel.
  const dialogUnresolvedRef = useRef(false);

  // 보관된 행사는 서버가 모든 쓰기를 거부하므로(409) 쓰기 affordance를
  // 잠그고 읽기·내보내기(내용 보기·JSON 저장·인쇄)만 둡니다.
  // 보고서 작성·게시(report.*)는 결과 쓰기 권한이 필요하며, 서버가 매번 다시
  // 확인합니다. 읽기와 마감 단계·조건 확인은 구성원 자격이면 열립니다.
  const reportCapability = state.kind === "ready"
    ? { role: state.role, userId: state.userId, memberships: state.memberships, eventId }
    : null;
  const canWriteReports = reportCapability
    ? canWriteEvent(reportCapability, "report.create")
    : false;
  const permissionWriteLocked = state.kind === "ready" && (state.archived || !canWriteReports);
  const writeLocked = permissionWriteLocked || Boolean(pendingReport) || otherReportReceipt;
  useConsoleDraftGuard(Boolean(pendingReport), "보고서가 이미 저장되었을 수 있습니다. 화면을 떠나면 원래 입력은 복원되지 않습니다.");
  useEffect(() => {
    if (pendingReportRef.current && pendingReportRef.current.eventId !== eventId) {
      pendingReportRef.current = null;
      setPendingReport(null);
      pendingCommandsRef.current.clear();
      dialogUnresolvedRef.current = false;
      setRecoveryError(null);
      setAbandonReportConfirm(false);
    }
  }, [eventId]);
  const hadOtherReportReceipt = useRef(false);
  useEffect(() => {
    if (hadOtherReportReceipt.current && !otherReportReceipt && !pendingReportRef.current) setReloadTick((tick) => tick + 1);
    hadOtherReportReceipt.current = otherReportReceipt && !sendingRef.current;
  }, [eventId, otherReportReceipt]);
  useLiveReload(eventId, () => setReloadTick((tick) => tick + 1), { gapMs: 3000, held: () => state.kind !== "ready" || refreshing || busy || draftDirty || popup !== null || pendingReport !== null
    || sendingRef.current || pendingReportRef.current !== null || otherReportReceipt });

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 12000);
    function readFailed(message: string) {
      setRefreshFailure(message);
      setState((current) => current.kind === "ready" ? current : { kind: "failed", message });
    }
    async function load() {
      setRefreshing(true);
      try {
        const [meRes, res] = await Promise.all([
          consoleFetch("/api/auth/me", { cache: "no-store" }),
          consoleFetch(`/api/events/${encodeURIComponent(eventId)}/bootstrap`, { cache: "no-store", signal: controller.signal }),
        ]);
        if (cancelled) return;
        if (meRes.status === 401 || res.status === 401) {
          router.push(
            loginHrefForLocation(window.location.pathname, window.location.search)
          );
          return;
        }
        const me = (await meRes.json().catch(() => null)) as {
          user?: { id?: unknown; role?: unknown } | null;
        } | null;
        const data = (await res.json().catch(() => null)) as {
          state?: {
            events?: unknown;
            clients?: unknown;
            workspaces?: Record<string, Record<string, unknown>>;
            memberships?: unknown;
          } | null;
        } | null;
        if (cancelled) return;
        const bootstrap = data?.state;
        if (!meRes.ok || !res.ok || !me?.user || !bootstrap) {
          const message = "결과 데이터를 불러오지 못했습니다.";
          const denied = [res.status, meRes.status].find((status) => status === 403 || status === 404);
          if (denied === 404) setState({ kind: "failed", message: "행사를 찾을 수 없습니다.", reason: "notFound" });
          else if (denied === 403) setState({ kind: "failed", message: "행사에 대한 접근 권한을 확인하세요.", reason: "forbidden" });
          else readFailed(message);
          return;
        }
        const role = typeof me.user.role === "string" ? me.user.role : "";
        const userId = typeof me.user.id === "string" ? me.user.id : "";
        // Raw membership grants ride along untouched (omitted write is full
        // access, [] is read-only); the results probe below re-checks report
        // commands through the capability helper. Reads stay open to members.
        const memberships: Array<{ accountId: string; eventId: string; write?: unknown }> = Array.isArray(bootstrap.memberships)
          ? bootstrap.memberships.flatMap((item) => {
              if (typeof item !== "object" || item === null) return [];
              const membership = item as Record<string, unknown>;
              if (typeof membership.accountId !== "string" || typeof membership.eventId !== "string") return [];
              return [{ accountId: membership.accountId, eventId: membership.eventId, write: membership.write }];
            })
          : [];
        const event = (Array.isArray(bootstrap.events) ? bootstrap.events : []).find(
          (item): item is Record<string, unknown> =>
            typeof item === "object" && item !== null &&
            (item as Record<string, unknown>).id === eventId
        );
        const workspace = bootstrap.workspaces?.[eventId];
        if (!event || !workspace) {
          setState({ kind: "failed", message: "행사를 찾을 수 없습니다.", reason: "notFound" });
          return;
        }
        const asList = (value: unknown): Record<string, unknown>[] =>
          Array.isArray(value)
            ? value.filter((item): item is Record<string, unknown> => typeof item === "object" && item !== null && !Array.isArray(item))
            : [];
        // A truncated response must not turn an absent projected list into a
        // credible zero, even if its availability marker survived.
        const sources = reportSources(workspace.reportSourceAvailability);
        for (const key of ["participants", "checks", "responses", "modules", "booths", "questions", "photos"] as const) {
          sources[key] = sources[key] && Array.isArray(workspace[key]) && asList(workspace[key]).length === workspace[key].length;
        }
        sources.groups = sources.groups && Array.isArray(workspace.groups) && workspace.groups.every((group) => typeof group === "string");
        sources.venue = sources.venue && typeof workspace.venue === "object" && workspace.venue !== null && !Array.isArray(workspace.venue);
        sources.survey = sources.survey && sources.modules && sources.responses;
        sources.draw = sources.draw && sources.modules;
        const photos = asList(workspace.photos).filter((photo) => photo.status === "APPROVED");
        if (!cancelled) {
          setRefreshFailure(null);
          setState({
            kind: "ready",
            eventName: text(event.name) || "이름 없는 행사",
            archived: text(event.stage).toUpperCase() === "ARCHIVED",
            stage: text(event.stage).toUpperCase(),
            role,
            userId,
            memberships,
            sources,
            cancellationReviewSupported: workspace.reportCancellationReviewVersion === 1,
            metrics: reportAttendanceOf(workspace.participants),
            // Live evidence photos per section: the picker of the slide editor.
            evidence: groupSitePhotos(workspace.evidencePhotos),
            evidenceSources: Object.fromEntries(asList(workspace.evidencePhotos).flatMap((photo) => {
              const ref = imageRef(photo);
              return ref ? [[ref.fileId, photo.source === "ATTENDEE_PHOTO" ? "ATTENDEE_PHOTO" : "UPLOAD"]] : [];
            })),
            attendeePhotos: photos.flatMap((photo) => {
              const ref = imageRef(photo);
              if (typeof photo.id !== "string" || !ref) return [];
              return [{ id: photo.id, fileId: ref.fileId, caption: text(photo.caption), imported: asList(workspace.evidencePhotos).some((record) => record.sourcePhotoId === photo.id) }];
            }),
            reports: asList(workspace.reports).flatMap((item) => readReport(item) ?? []),
          });
        }
      } catch {
        if (!cancelled) {
          readFailed("연결하지 못했습니다. 다시 시도하세요.");
        }
      } finally {
        window.clearTimeout(timeout);
        if (!cancelled) setRefreshing(false);
      }
    }
    load();
    return () => {
      cancelled = true;
      controller.abort();
      window.clearTimeout(timeout);
    };
  }, [eventId, router, reloadTick]);

  const detail = useMemo(() => {
    if (state.kind !== "ready" || !detailId) return null;
    return state.reports.find((report) => report.id === detailId) ?? null;
  }, [state, detailId]);

  function openReport(id: string) {
    // 방금 풀린 요청은 상태에는 다음에 그릴 때까지 남아 있다. ref로 봐야 확인이 끝난 새 보고서가 열린다.
    if (inlineEdit && (draftDirty || busy || pendingReportRef.current)) return;
    if (inlineEdit && editReport?.id !== id) { setCreateOpen(false); setEditReport(null); setDraftPreview(null); }
    inlineSelectionRef.current = { id, locked: false };
    detailFocusRef.current = true;
    setDetailId(id);
    const url = new URL(window.location.href);
    url.hash = reportFragment(id);
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  }

  useEffect(() => {
    if (state.kind !== "ready" || createOpen || detailId || window.location.hash.startsWith("#report-")) return;
    if (state.reports.length) setDetailId(state.reports[0].id);
  }, [state, createOpen, detailId]);
  useEffect(() => {
    if (inlineEdit && editReport?.id !== detailId && !draftDirty && !busy && !pendingReport) {
      setCreateOpen(false); setEditReport(null); setDraftPreview(null);
    }
  }, [inlineEdit, editReport?.id, detailId, draftDirty, busy, pendingReport]);
  useEffect(() => { if (!createOpen) setSlideDraft(null); }, [createOpen]);
  const autoEditVersion = useRef<string | null>(null);
  const editKey = (report: Report) => `${eventId}:${report.id}:${report.version}`;
  /** 편집기가 붙들 보고서. 어느 판인지 적어 두어, 저장한 뒤 새 판이 오기 전에 옛 판이 다시 열리지 않게 한다. */
  function holdReport(report: Report) {
    autoEditVersion.current = editKey(report);
    setEditReport(report);
  }
  // 다른 보고서를 봤다가 고치던 보고서로 돌아와도 바로 고칠 수 있게, 보고서를 바꿀 때마다 다시 연다.
  useEffect(() => { autoEditVersion.current = null; }, [detailId]);
  useEffect(() => {
    if (!detail || detail.status !== "DRAFT" || writeLocked || createOpen || refreshing) return;
    if (autoEditVersion.current === editKey(detail)) return;
    holdReport(detail);
    setDraftPreview(null);
    setCreateOpen(true);
  }, [detail, eventId, writeLocked, createOpen, refreshing]);
  useEffect(() => {
    if (focusEdit && !inlineEdit) setFocusEdit(false);
  }, [focusEdit, inlineEdit]);

  function openReportEdit(report: Report) {
    if (createOpen || writeLocked) return;
    setDraftPreview(null);
    setEditReport(report);
    setFailure(null);
    dialogUnresolvedRef.current = false;
    setCreateOpen(true);
  }

  // 고른 보고서로 초점을 옮긴다(새로 만들었거나 「보고서 설정」에서 골랐을 때).
  useEffect(() => {
    if (state.kind !== "ready" || !detail || !detailFocusRef.current) return;
    const frame = requestAnimationFrame(() => {
      const heading = document.getElementById("report-detail");
      heading?.setAttribute("tabindex", "-1");
      heading?.focus({ preventScroll: true });
      detailFocusRef.current = false;
    });
    return () => cancelAnimationFrame(frame);
  }, [state, detail]);

  // The open report stays addressable: the hash carries the detail id, so a
  // checklist deep-link round-trip (or a copied URL) restores the same open
  // report instead of dropping the operator back at the list. Section
  // anchors (#reports-*) are never touched; only #report-* is managed here.
  useEffect(() => {
    const readDetail = () => {
      const hash = window.location.hash;
      if (!hash.startsWith("#report-")) return;
      try {
        const match = /^#report-([^#]+)$/.exec(hash);
        if (match?.[1]) {
          const id = decodeURIComponent(match[1]);
          const selection = inlineSelectionRef.current;
          if (selection.locked && selection.id !== id) {
            window.history.replaceState(window.history.state, "", selection.id ? `#${reportFragment(selection.id)}` : "#");
            return;
          }
          setDetailId(id);
        }
        else setDetailId(null);
      } catch {
        setDetailId(null);
      }
    };
    readDetail();
    window.addEventListener("hashchange", readDetail);
    window.addEventListener("popstate", readDetail);
    return () => {
      window.removeEventListener("hashchange", readDetail);
      window.removeEventListener("popstate", readDetail);
    };
  }, [eventId]);
  useEffect(() => {
    try {
      const url = new URL(window.location.href);
      if (detailId) {
        url.hash = reportFragment(detailId);
        window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
      } else if (/^#report-/.test(url.hash)) {
        url.hash = "";
        window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
      }
    } catch {
      // The address bar stays as-is; the open report still renders.
    }
  }, [detailId]);

  // New site photos of one section: the list grows, and an open draft remembers them (one it does not hold was taken off).
  function addSitePhotos(section: string, refs: SlideImageRef[], source: "UPLOAD" | "ATTENDEE_PHOTO") {
    const ids = new Set(refs.map((ref) => ref.fileId));
    setState((current) => current.kind !== "ready" ? current : {
      ...current,
      evidence: { ...current.evidence, [section]: [...refs, ...(current.evidence[section] ?? []).filter((item) => !ids.has(item.fileId))] },
      evidenceSources: { ...current.evidenceSources, ...Object.fromEntries(refs.map((ref) => [ref.fileId, source])) },
    });
    setSlideDraft((current) => current ? { ...current, placed: rememberSitePhotos(current.slides, { [section]: refs }, current.placed) } : current);
  }

  // 「현장 사진」 판의 올리기: 올린 파일을 보고 있는 슬라이드의 구역으로 등록한다. 성공하면 목록에 더하는 함수를 돌려준다.
  async function registerEvidencePhoto(ref: SlideImageRef, section: string): Promise<string | (() => void)> {
    try {
      const response = await consoleFetch(`/api/events/${encodeURIComponent(eventId)}/commands`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ commandId: randomCommandId(), command: "evidence.photo.add", payload: { section, image: ref } }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => null) as { error?: unknown } | null;
        return typeof data?.error === "string" ? data.error : "사진을 현장 사진으로 등록하지 못했습니다. 권한이나 행사 상태를 확인하세요.";
      }
      return () => addSitePhotos(section, [ref], "UPLOAD");
    } catch {
      return "연결하지 못했습니다. 다시 시도하세요.";
    }
  }

  // 「참가자 사진 가져오기」: 승인한 참가자 사진을 보고 있는 슬라이드의 구역으로 복사한다. 서버가 승인·동의·중복을 다시 확인한다.
  async function importAttendeePhotos(photoIds: string[], section: string): Promise<string | { refs: SlideImageRef[]; added: () => void }> {
    try {
      const response = await consoleFetch(`/api/events/${encodeURIComponent(eventId)}/commands`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ commandId: randomCommandId(), command: "evidence.photo.import", payload: { photoIds, consentConfirmed: true, section } }),
      });
      const data = await response.json().catch(() => null) as { error?: unknown; photos?: Array<Record<string, unknown>> } | null;
      if (!response.ok) return typeof data?.error === "string" ? data.error : "사진을 가져오지 못했습니다. 권한이나 행사 상태를 확인하세요.";
      const created = (Array.isArray(data?.photos) ? data.photos : []).flatMap((record) => { const ref = imageRef(record); return ref ? [ref] : []; });
      return {
        refs: created,
        added: () => {
          addSitePhotos(section, created, "ATTENDEE_PHOTO");
          setState((current) => current.kind !== "ready" ? current : {
            ...current, attendeePhotos: current.attendeePhotos.map((photo) => photoIds.includes(photo.id) ? { ...photo, imported: true } : photo),
          });
        },
      };
    } catch {
      return "연결하지 못했습니다. 다시 시도하세요.";
    }
  }

  async function runCommand(
    command: string,
    payload: Record<string, unknown>,
    successMessage: string,
    fromDialog = false,
    slides: SlideDraft | null = null
  ): Promise<boolean> {
    if (sendingRef.current) return false;
    if (permissionWriteLocked) {
      setFailure({ message: "보관한 행사라 볼 수만 있습니다." });
      return false;
    }
    const attempt = JSON.stringify([eventId, command, payload]);
    const prior = pendingReportRef.current;
    if ((prior && prior.fingerprint !== attempt) || (!prior && otherReportReceipt)) {
      setFailure({ message: "이전 보고서 처리 결과를 먼저 확인하세요." });
      return false;
    }
    sendingRef.current = true;
    const commandId = pendingCommandsRef.current.get(attempt) ?? randomCommandId();
    pendingCommandsRef.current.set(attempt, commandId);
    const request: ReportAttempt = prior ?? { eventId, command, payload: structuredClone(payload), fingerprint: attempt, commandId, successMessage, fromDialog, uncertain: false, slides };
    const markUncertain = () => {
      request.uncertain = true;
      if (activeEventRef.current === request.eventId) {
        pendingReportRef.current = request;
        setPendingReport(request);
        dialogUnresolvedRef.current = request.fromDialog;
      }
    };
    setBusy(true);
    setFailure(null);
    setNotice(null);
    try {
      const res = await consoleFetch(`/api/events/${encodeURIComponent(eventId)}/commands`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ commandId, command, payload }),
      });
      const data = (await res.json().catch(() => null)) as {
        error?: unknown;
        field?: unknown;
        code?: unknown;
        report?: { id?: unknown };
      } | null;
      if (activeEventRef.current !== request.eventId) return false;
      if (!res.ok) {
        const attendanceConflict = res.status === 409 && data?.field === "expectedAttendance";
        const uncertain = !attendanceConflict && (request.uncertain || res.status >= 500 || [408, 425, 429].includes(res.status));
        if (uncertain) markUncertain(); else pendingCommandsRef.current.delete(attempt);
        if (attendanceConflict) {
          acknowledgeOperatorReceipt(commandId);
          forgetOperatorReceipt(commandId);
          pendingReportRef.current = null;
          setPendingReport(null);
          dialogUnresolvedRef.current = false;
          setReloadTick((tick) => tick + 1);
        } else if (!uncertain && res.status === 409 && data?.field === "expectedVersion") {
          setReloadTick((tick) => tick + 1);
        }
        setFailure({
          message: uncertain ? "응답을 확인하지 못했습니다. 같은 내용으로 다시 시도하세요." : typeof data?.error === "string" ? data.error : "처리하지 못했습니다.",
          field: !uncertain && typeof data?.field === "string" ? data.field : undefined,
          code: !uncertain && typeof data?.code === "string" ? data.code : undefined,
        });
        return false;
      }
      if (!data || typeof data.report?.id !== "string" || !confirmsReportCommand(command, commandId, payload, data)) {
        markUncertain();
        setFailure({ message: "응답을 확인하지 못했습니다. 같은 내용으로 다시 시도하세요." });
        return false;
      }
      pendingCommandsRef.current.delete(attempt);
      acknowledgeOperatorReceipt(commandId);
      forgetOperatorReceipt(commandId);
      if (activeEventRef.current === request.eventId) {
        pendingReportRef.current = null;
        setPendingReport(null);
        dialogUnresolvedRef.current = false;
      }
      // 서버가 돌려준 보고서를 바로 보인다. 다시 받아 오는 사이에 옛 제목과 옛 슬라이드가 되살아나지 않고, 편집기도 닫히지 않는다.
      const saved = readReport(data.report as Record<string, unknown>);
      if (saved) setState((current) => current.kind !== "ready" ? current : { ...current, reports: current.reports.some((report) => report.id === saved.id)
        ? current.reports.map((report) => report.id === saved.id ? saved : report) : [...current.reports, saved] });
      // 저장하는 사이에 다 올라온 사진은 보낸 것에 없다. 그 사진이 놓인 새 초안은 지우지 않고 다음 저장에 싣는다.
      if (saved && command === "report.update") { holdReport(saved); setDraftPreview(null); setSlideDraft((now) => now === request.slides ? null : now); }
      // 새로 만든 보고서는 바로 연다: 목록에서 찾지 않는다.
      if (command === "report.create" || command === "report.successor") openReport(data.report.id);
      setNotice(successMessage);
      setReloadTick((tick) => tick + 1);
      return true;
    } catch (error) {
      if (activeEventRef.current !== request.eventId) return false;
      if (isOrganizationContextBlock(error) && !request.uncertain) {
        pendingCommandsRef.current.delete(attempt);
        setFailure({ message: "현재 조직을 확인한 뒤 다시 시도하세요." });
      } else {
        markUncertain();
        setFailure({ message: "연결하지 못했습니다. 서버 처리 확인 또는 같은 요청 다시 시도를 선택하세요." });
      }
      return false;
    } finally {
      sendingRef.current = false;
      setBusy(false);
    }
  }

  async function resolveReportAttempt(mode: "status" | "retry") {
    const attempt = pendingReportRef.current;
    if (!attempt || attempt.eventId !== eventId || checkingReport || sendingRef.current) return;
    setCheckingReport(true);
    setRecoveryError(null);
    try {
      if (mode === "retry") {
        const ok = await runCommand(attempt.command, attempt.payload, attempt.successMessage, attempt.fromDialog);
        if (!ok) { setRecoveryError("결과를 아직 확인하지 못했습니다. 원래 요청은 유지됩니다."); return; }
      } else {
        const response = await consoleFetch(`/api/events/${encodeURIComponent(eventId)}/command-receipts/${encodeURIComponent(attempt.commandId)}`, { cache: "no-store" });
        const data = await response.json().catch(() => null) as { status?: unknown; command?: unknown } | null;
        if (activeEventRef.current !== attempt.eventId) return;
        if (response.ok && data?.status === "UNCONFIRMED") {
          setRecoveryError("아직 처리 여부를 확인할 수 없습니다. 잠시 후 다시 확인하세요."); return;
        }
        if (!response.ok || data?.status !== "APPLIED" || data.command !== attempt.command) {
          setRecoveryError(response.status >= 500 || [425, 429].includes(response.status)
            ? "일시적으로 처리 결과를 확인하지 못했습니다. 잠시 후 다시 확인하세요."
            : "결과를 확인하지 못했습니다. 현재 계정과 행사 접근 권한을 확인하세요.");
          return;
        }
        pendingCommandsRef.current.delete(attempt.fingerprint);
        acknowledgeOperatorReceipt(attempt.commandId);
        forgetOperatorReceipt(attempt.commandId);
        pendingReportRef.current = null;
        setPendingReport(null);
        dialogUnresolvedRef.current = false;
        if (attempt.command === "report.create" || attempt.command === "report.successor") openReport(attempt.commandId);
        setNotice("보고서 처리가 서버에 반영된 것을 확인했습니다. 최신 내용을 확인하세요.");
        setReloadTick((tick) => tick + 1);
      }
      if (activeEventRef.current !== attempt.eventId) return;
      // 다시 보내 저장된 것은 runCommand가 이미 편집기에 넣었다. 확인만 한 것은 새 판을 받아 와 다시 연다.
      if (attempt.fromDialog && mode === "status") setCreateOpen(false);
      setPopup(null);
      setFailure(null);
    } catch {
      setRecoveryError("서버에 연결하지 못했습니다. 보고서 요청은 다시 보내지 않았습니다.");
    } finally { setCheckingReport(false); }
  }

  function reportRecovery(): ReactNode {
    if (!pendingReport) return null;
    return <section className={styles.recovery} aria-labelledby="report-recovery-heading">
      <h2 id="report-recovery-heading">보고서 처리 확인 필요</h2>
      <p>서버 확인은 보고서를 다시 만들거나 변경하지 않습니다.</p>
      {recoveryError ? <p role="alert">{recoveryError}</p> : null}
      <div className={styles.recoveryActions}>
        <ProductButton type="button" variant="secondary" disabled={checkingReport || busy || abandonReportConfirm} onClick={() => void resolveReportAttempt("status")}>서버 처리 확인</ProductButton>
        <ProductButton type="button" variant="secondary" disabled={checkingReport || busy || abandonReportConfirm} onClick={() => void resolveReportAttempt("retry")}>같은 요청 다시 시도</ProductButton>
        <ProductButton type="button" variant="secondary" disabled={checkingReport || busy || abandonReportConfirm} onClick={() => setAbandonReportConfirm(true)}>확인 전 그만두기</ProductButton>
      </div>
      {abandonReportConfirm ? <ConsoleConfirm
        summary="이미 반영된 보고서 처리는 취소되지 않습니다. 입력 화면을 닫고 최신 목록을 확인할까요?"
        confirmLabel="확인 그만두기"
        onConfirm={() => {
          const attempt = pendingReportRef.current;
          if (!attempt) return;
          pendingCommandsRef.current.delete(attempt.fingerprint);
          abandonOperatorAttempt(attempt.commandId);
          forgetOperatorReceipt(attempt.commandId);
          pendingReportRef.current = null;
          setPendingReport(null);
          dialogUnresolvedRef.current = false;
          setAbandonReportConfirm(false);
          // 저장이 됐는지 모르므로 최신 보고서를 받아 온 뒤, 그 판이 처음 판 그대로여도 다시 연다.
          if (attempt.fromDialog) { autoEditVersion.current = null; setRefreshing(true); setCreateOpen(false); }
          setPopup(null);
          setFailure(null);
          setNotice("확인을 그만두었습니다. 서버 처리는 취소되지 않았으므로 최신 보고서를 확인하세요.");
          setReloadTick((tick) => tick + 1);
        }}
        onCancel={() => setAbandonReportConfirm(false)}
      /> : null}
    </section>;
  }

  // 2026-12-21 owner: 사진 보고서를 codex 시안대로 — 「화면으로 열기」는 새 탭에서 한 장씩 넘기는 발표 모드(?present=1).
  function openSlides(report: Report, print: boolean, present = false, file = false) {
    const url = `/console/events/${encodeURIComponent(eventId)}/reports/${encodeURIComponent(report.id)}/slides${print ? "?print=1" : present ? "?present=1" : file ? "?file=1" : ""}${present && activeSlide > 0 ? `&slide=${activeSlide + 1}` : ""}`;
    window.open(url, "_blank", "noopener");
  }

  function exportJson(report: Report) {
    const blob = new Blob(
      [JSON.stringify({ ...report, exportedAt: new Date().toISOString() }, null, 2)],
      { type: "application/json" }
    );
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `EVENTOUCH_report_v${report.version}.json`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }

  if (state.kind !== "ready") {
    return (
      <ConsolePage pageId="reports" eventId={eventId}>
        {state.kind === "loading"
          ? <ConsoleStatePanel kind="loading" shape="overview" message="보고서를 불러오고 있습니다." />
          : <ConsoleStatePanel kind="failed" message={state.message} reason={state.reason} onRetry={() => setReloadTick((tick) => tick + 1)} />}
      </ConsolePage>
    );
  }

  const { sources, metrics } = state;
  const attendanceAvailable = sources.participants && sources.checks;
  const reportSourcesAvailable = Object.values(sources).every(Boolean) && state.cancellationReviewSupported;
  const missingSources = (Object.keys(REPORT_SOURCE_LABELS) as ReportSource[])
    .filter((key) => !sources[key] && !(key === "survey" && (!sources.modules || !sources.responses)) && !(key === "draw" && !sources.modules))
    .map((key) => REPORT_SOURCE_LABELS[key]);
  const missingSourceText = [...missingSources, ...(!state.cancellationReviewSupported ? ["취소 기록 검토"] : [])].join(" · ") || "행사";
  const detailWarnings = detail ? savedReportWarnings(detail.snapshot) : [];
  const changed = attendanceAvailable ? attendanceChanges(detail, metrics) : [];
  const cannotMake = writeLocked || !reportSourcesAvailable || draftDirty || busy;
  const canClose = !state.archived && reportCapability !== null && canWriteEvent(reportCapability, "event.stage");
  const closeLabel = state.stage === "ENDED" ? "행사 보관" : "행사 마감";
  const saveFirst = draftDirty ? "저장한 뒤에 쓸 수 있습니다" : undefined;

  const openPopup = (next: typeof popup) => { setFailure(null); setNotice(null); setPopup(next); };
  /** 만들기 창에서 보낸 요청. 결과를 모르면 창을 닫고 위에 남는 「보고서 처리 확인 필요」에서 이어 간다. */
  async function make(command: "report.create" | "report.successor", payload: Record<string, unknown>) {
    const made = await runCommand(command, payload, "보고서를 만들었습니다.");
    if (made || pendingReportRef.current) setPopup(null);
  }
  const makeError = !failure ? "" : failure.field === "expectedAttendance" ? "그사이 숫자가 바뀌었습니다. 바뀐 숫자를 보고 다시 눌러 주세요." : failure.message;

  // Every change of the open deck. The first one starts the draft from the deck on screen.
  function draftSlides(report: Report, patch: { slides?: SlideData[]; ratio?: string }) {
    if (state.kind !== "ready") return;
    const evidence = state.evidence;
    const shown = reportDeck(report, state.eventName, evidence).slides;
    setSlideDraft((current) => {
      const own = current?.id === report.id ? current : { id: report.id, slides: shown, ratio: report.ratio, placed: rememberSitePhotos(shown, evidence, placedSitePhotos(report)) };
      const next = { ...own, ...patch };
      return { ...next, placed: rememberSitePhotos(next.slides, evidence, own.placed) };
    });
  }

  // 보관했거나 권한이 없으면 열려 있던 편집도 닫고 보기만 한다.
  const editing = detail !== null && inlineEdit && editReport?.id === detail.id && !permissionWriteLocked;
  const editor = editing && editReport ? (
    <ReportEditor
      // 바로 아래 슬라이드 편집기도 보고서 id를 key로 쓴다: 같은 key면 React가 폼을 두 번 그린다.
      key={`save-${editReport.id}`}
      onPreview={setDraftPreview}
      slideDraft={slideDraft?.id === editReport.id ? slideDraft : null}
      baseDeck={reportDeck(editReport, state.eventName, state.evidence).slides}
      onSlideDraft={() => setSlideDraft(null)}
      latestDeckOf={(report) => reportDeck(report, state.eventName, state.evidence).slides}
      initial={editReport}
      latest={state.reports.find((item) => item.id === editReport.id) ?? null}
      refreshing={refreshing}
      refreshFailure={refreshFailure}
      busy={busy || checkingReport}
      failure={popup ? null : failure}
      actionSlot={saveSlot}
      titleSlot={titleSlot}
      submitGateRef={sendingRef}
      unresolvedRef={dialogUnresolvedRef}
      locked={writeLocked}
      recovery={pendingReport?.fromDialog ? reportRecovery() : null}
      // 취소하면 고친 것만 버리고 저장된 모습에서 바로 다시 고칠 수 있다.
      onClose={() => { if (!sendingRef.current) { autoEditVersion.current = null; setCreateOpen(false); setDraftPreview(null); } }}
      onRefresh={() => setReloadTick((tick) => tick + 1)}
      onRebase={(report) => { holdReport(report); setFailure(null); }}
      onSubmit={async (payload) => {
        await runCommand("report.update", {
          ...payload,
          ...(payload.slides && slideDraft?.id === editReport.id ? { sitePhotos: rememberSitePhotos(slideDraft.slides, state.evidence, slideDraft.placed) } : {}),
          id: editReport.id, expectedVersion: editReport.version,
        }, "보고서를 저장했습니다.", true, slideDraft);
      }}
    />
  ) : null;

  const menu: RowMenuItem[] = detail ? [
    { key: "present", label: "화면으로 열기", disabled: busy || draftDirty, onSelect: () => openSlides(detail, false, true) },
    { key: "file", label: "파일로 저장", disabled: busy || draftDirty, onSelect: () => openSlides(detail, false, false, true) },
    ...(detail.status === "DRAFT" && !writeLocked && !focusEdit && !phone ? [{ key: "focus", label: "전체 화면으로 고치기", onSelect: () => { openReportEdit(detail); setFocusEdit(true); } }] : []),
    { key: "settings", label: "보고서 설정", onSelect: () => openPopup("settings") },
    ...(canClose ? [{ key: "close", label: closeLabel, disabled: draftDirty || busy, onSelect: () => openPopup("close") }] : []),
  ] : [];

  return (
    <ConsolePage
      pageId="reports"
      eventId={eventId}
      feedback={
        <>
          {failure && !popup && (!editing || failure.field === "expectedVersion") && (failure.field !== "expectedVersion" || !detail) ? <ConsoleFeedback kind="error">{failure.message}</ConsoleFeedback> : null}
          {refreshFailure ? <ConsoleFeedback kind="error">{refreshFailure} 마지막으로 확인한 내용을 보이고 있습니다.</ConsoleFeedback> : null}
          {notice ? <ConsoleFeedback kind="success">{notice}</ConsoleFeedback> : null}
          {otherReportReceipt && !pendingReport ? <ConsoleFeedback kind="warning">이전 보고서의 처리 결과를 위에서 확인한 뒤 변경할 수 있습니다.</ConsoleFeedback> : null}
          {state.archived ? <ConsoleNotice tone="info">보관한 행사입니다. 보고서는 보고 저장할 수만 있습니다.</ConsoleNotice>
            : !canWriteReports ? <ConsoleNotice tone="info">보고서를 보고 저장할 수 있습니다. 만들거나 고치려면 보고서 쓰기 권한이 필요합니다.</ConsoleNotice> : null}
          {!reportSourcesAvailable ? (
            <ConsoleFeedback kind="warning">
              {missingSourceText} 자료를 확인할 수 없어 새 보고서를 만들 수 없습니다. 다시 확인해도 계속되면 조직 관리자에게 문의하세요.{" "}
              <ConsoleRefreshButton label="보고서 자료 다시 확인" busy={refreshing} onRefresh={() => setReloadTick((tick) => tick + 1)} />
            </ConsoleFeedback>
          ) : null}
        </>
      }
    >
      {pendingReport && !pendingReport.fromDialog ? reportRecovery() : null}
      {detail ? (
        <div className={styles.slideDesk} id="report-detail" data-focus={focusEdit && inlineEdit ? "true" : undefined}
          role="region" aria-label={focusEdit && inlineEdit ? "슬라이드 편집 화면" : `${detail.title} 보고서`}>
          <div className={styles.reportBar} data-report-bar>
            {focusEdit && inlineEdit ? <span ref={setRestoreSlotEl} className={styles.restoreSlot} data-restore-slot /> : null}
            <h2 className={styles.reportBarTitle}>{editing ? <span ref={setTitleSlot} className={styles.titleSlot} data-report-title-slot /> : detail.title}</h2>
            {editing ? <p className={styles.coverStatus} data-status={draftDirty ? "draft" : "published"} role="status">{draftDirty ? "저장 전" : "저장됨"}</p> : null}
            {detail.status === "PUBLISHED" ? <p className={styles.coverStatus} data-status="published">잠긴 보고서</p> : null}
            <span className={styles.reportBarEnd}>
              <ProductButton type="button" variant="secondary" icon={<DownloadIcon />} disabled={busy || draftDirty} title={saveFirst} onClick={() => openSlides(detail, true)}>PDF 저장</ProductButton>
              {editing ? <span ref={setSaveSlot} className={styles.saveSlot} data-report-save-slot /> : null}
              {detail.status === "PUBLISHED" && !writeLocked ? <ProductButton type="button" variant="primary" disabled={busy} onClick={() => openPopup("again")}>새로 만들어 고치기</ProductButton> : null}
              <RowMenu name={detail.title} items={menu} />
              {focusEdit && inlineEdit ? <ProductButton type="button" variant="ghost" icon={<XIcon />} disabled={draftDirty || busy} title={draftDirty ? "저장하거나 취소한 뒤에 닫을 수 있습니다" : undefined} onClick={() => setFocusEdit(false)}>닫기</ProductButton> : null}
            </span>
          </div>
          {editor}
          {detailWarnings.length ? <ConsoleFeedback kind="warning">{detailWarnings.map((line) => <span key={line} className={styles.savedWarning}>{line}</span>)}</ConsoleFeedback> : null}
          {changed.length ? (
            <ConsoleFeedback kind="info">
              이 보고서를 만든 뒤 숫자가 바뀌었습니다. {changed.map(({ label, saved, current }) => `${label} ${saved}명 → ${current}명`).join(", ")}{" "}
              {!cannotMake ? <button type="button" className={styles.inlineLink} onClick={() => openPopup("make")}>지금 숫자로 새로 만들기</button> : null}
            </ConsoleFeedback>
          ) : null}
          <ReportSlideEditor
            key={detail.id}
            eventId={eventId}
            slides={slideDraft?.id === detail.id && inlineEdit ? slideDraft.slides : reportDeck(detail, state.eventName, state.evidence).slides}
            unplacedPhotos={reportDeck(detail, state.eventName, state.evidence).left}
            ratio={slideDraft?.id === detail.id && inlineEdit ? slideDraft.ratio : detail.ratio}
            snapshot={detail.snapshot}
            evidence={state.evidence}
            evidenceSources={state.evidenceSources}
            onRegisterPhoto={writeLocked ? undefined : registerEvidencePhoto}
            attendeePhotos={state.attendeePhotos}
            onImportAttendee={writeLocked ? undefined : importAttendeePhotos}
            readOnly={detail.status === "PUBLISHED" || !editing}
            readOnlyNote={detail.status === "PUBLISHED" && !writeLocked ? "잠긴 보고서입니다. 고치려면 「새로 만들어 고치기」를 누르세요." : undefined}
            disabled={busy || writeLocked}
            createdAt={detail.createdAt}
            eventName={state.eventName}
            restoreSlot={focusEdit && inlineEdit ? restoreSlotEl : undefined}
            onActive={setActiveSlide}
            onAddRequest={detail.status === "DRAFT" && !writeLocked && !inlineEdit ? () => openReportEdit(detail) : undefined}
            onSlides={(slides) => draftSlides(detail, { slides })}
            onRatio={(ratio) => draftSlides(detail, { ratio })}
          />
        </div>
      ) : !state.reports.length ? (
        <ConsoleEmptyState
          title="아직 보고서가 없습니다"
          description={canWriteReports && !state.archived ? "행사 정보와 현장 사진, 신청·입장·만족도 숫자로 채운 슬라이드를 한 번에 만듭니다." : undefined}
          action={
            <>
              {canWriteReports && !state.archived ? <ProductButton type="button" variant="primary" icon={<PlusIcon />} disabled={cannotMake} onClick={() => openPopup("make")}>보고서 만들기</ProductButton> : null}
              {canClose ? <ProductButton type="button" variant="secondary" onClick={() => openPopup("close")}>{closeLabel}</ProductButton> : null}
            </>
          }
        />
      ) : null}

      {popup === "make" ? (
        <StepDialog stepKey="make" question="결과 보고서를 만들까요?" busy={busy} error={makeError} onClose={() => openPopup(null)}
          sub={`행사 정보와 현장 사진, 아래 숫자로 채운 슬라이드 ${DEFAULT_SLIDE_COUNT}장이 만들어집니다. 글과 사진은 만든 뒤에 고칩니다.`}
          primary={{ label: "보고서 만들기", disabled: cannotMake, onPress: () => void make("report.create", { title: reportTitle(state.eventName), expectedAttendance: metrics }) }}>
          <StepList label="보고서에 담길 숫자" items={[["신청", metrics.total], ["참가 확정", metrics.approved], ["입장한 사람", metrics.checked]].map(([label, count]) => ({ key: String(label), title: label, end: <b>{count}명</b> }))} />
          {metrics.pending ? <StepNote>승인 대기 {metrics.pending}명은 확정되지 않은 채로 담깁니다.</StepNote> : null}
          {metrics.attendanceReview ? <StepNote>출입 기록을 확인해야 하는 사람이 {metrics.attendanceReview}명 있어 입장 숫자가 실제와 다를 수 있습니다.</StepNote> : null}
          {metrics.cancellationReview ? <StepNote>취소 기록과 신청 상태가 다른 {metrics.cancellationReview}명이 신청에 들어 있습니다.</StepNote> : null}
        </StepDialog>
      ) : null}
      {popup === "again" && detail ? (
        <StepDialog stepKey="again" question="어느 숫자로 새로 만들까요?" sub="글과 사진은 그대로 옮기고, 잠긴 보고서도 그대로 남습니다." busy={busy} error={makeError} onClose={() => openPopup(null)}>
          <StepChoice title="이 보고서의 숫자 그대로" note={`${capturedLabel(detail.snapshot?.capturedAt)}에 담은 숫자`} disabled={busy} data-choice="snapshot" onPress={() => void make("report.successor", { id: detail.id, source: "snapshot" })} />
          <StepChoice title="지금 숫자로 바꾸기" note={reportSourcesAvailable ? `신청 ${metrics.total}명, 입장 ${metrics.checked}명` : `${missingSourceText} 자료를 확인할 수 없습니다`} disabled={busy || !reportSourcesAvailable} data-choice="current"
            onPress={() => void make("report.successor", { id: detail.id, source: "current", expectedAttendance: metrics })} />
        </StepDialog>
      ) : null}
      {popup === "settings" && detail ? (
        <StepDialog stepKey="settings" question="보고서 설정" onClose={() => openPopup(null)}
          sub={draftDirty ? "고친 내용을 저장하면 다른 보고서를 열 수 있습니다." : `지금 보고서는 ${capturedLabel(detail.snapshot?.capturedAt) || "만든 때"}의 숫자를 담고 있습니다.`}
          primary={permissionWriteLocked ? undefined : { label: "지금 숫자로 새로 만들기", disabled: cannotMake, onPress: () => openPopup("make") }}
          link={{ label: "원본 데이터 저장", disabled: draftDirty, onPress: () => exportJson(detail) }}>
          {state.reports.length > 1 ? state.reports.map((report) => (
            <StepChoice key={report.id} title={report.title} note={`${capturedLabel(report.snapshot?.capturedAt) || "담은 때를 알 수 없음"}의 숫자${report.status === "PUBLISHED" ? " · 잠김" : ""}`}
              selected={report.id === detail.id} disabled={draftDirty || busy} data-choice={report.id} onPress={() => { openReport(report.id); setPopup(null); }} />
          )) : null}
        </StepDialog>
      ) : null}
      {popup === "close" ? <CloseSteps eventId={eventId} can={(command) => reportCapability !== null && canWriteEvent(reportCapability, command)} onClose={() => setPopup(null)} onChanged={() => setReloadTick((tick) => tick + 1)} onReport={openReport} /> : null}
    </ConsolePage>
  );
}

/**
 * 고치고 있는 보고서의 저장. 제목 칸과 「취소 · 수정 저장」은 슬라이드 위 한 줄에 그리고(폼은 id로 잇는다),
 * 아래에는 겹친 저장이나 오류처럼 말할 것이 있을 때만 상자를 보인다.
 */
function ReportEditor({
  onPreview, slideDraft, baseDeck, onSlideDraft, latestDeckOf, initial, latest, refreshing, refreshFailure, busy, failure,
  actionSlot, titleSlot, submitGateRef, unresolvedRef, locked, recovery, onClose, onRefresh, onRebase, onSubmit,
}: {
  onPreview: (draft: ReportDraft) => void;
  slideDraft: { slides: SlideData[]; ratio: string } | null;
  baseDeck: SlideData[];
  onSlideDraft: () => void;
  latestDeckOf: (report: Report) => SlideData[];
  initial: Report;
  latest: Report | null;
  refreshing: boolean;
  refreshFailure: string | null;
  busy: boolean;
  failure: ReportFailure | null;
  actionSlot: HTMLElement | null;
  titleSlot: HTMLElement | null;
  submitGateRef: { current: boolean };
  unresolvedRef: { current: boolean };
  locked: boolean;
  recovery: ReactNode;
  onClose: () => void;
  onRefresh: () => void;
  onRebase: (report: Report) => void;
  onSubmit: (payload: Record<string, unknown>) => Promise<void>;
}) {
  const [title, setTitle] = useState(initial.title);
  const saveRef = useRef<HTMLButtonElement>(null);

  const deckText = (deck: SlideData[] | null, ratio: string | undefined) => JSON.stringify([deck, ratio]);
  const slidesChanged = Boolean(slideDraft && deckText(slideDraft.slides, slideDraft.ratio) !== deckText(baseDeck, initial.ratio));
  const deckLabel = (deck: SlideData[] | null, ratio: string | undefined) => `슬라이드 ${deck?.length ?? 0}장 · ${ratio ?? DEFAULT_RATIO}`;
  const versionChanged = Boolean(latest && (latest.version !== initial.version || latest.status !== initial.status));
  const needsReview = !latest || versionChanged || failure?.field === "expectedVersion";
  const published = latest?.status === "PUBLISHED";
  // A newer save by someone else may still hold fixed slots: compare it as elements, like baseDeck.
  const latestDeck = latest ? latestDeckOf(latest) : null;
  const changedFields = latest && versionChanged ? [
    { label: "보고서 제목", base: initial.title, server: latest.title, mine: title, show: (value: string) => value, useServer: () => setTitle(latest.title) },
    {
      label: "슬라이드", base: deckText(baseDeck, initial.ratio), server: deckText(latestDeck, latest.ratio),
      mine: deckText(slideDraft?.slides ?? baseDeck, slideDraft?.ratio ?? initial.ratio),
      show: (value: string) => { const [deck, ratio] = JSON.parse(value) as [SlideData[] | null, string | undefined]; return deckLabel(deck, ratio); },
      useServer: () => onSlideDraft(),
    },
  ].filter((field) => field.base !== field.server) : [];
  const overlaps = changedFields.filter((field) => field.mine !== field.base && field.mine !== field.server);

  function applyLatest(keepMine: boolean) {
    if (!latest || latest.status !== "DRAFT" || locked || busy || refreshing) return;
    for (const field of changedFields) {
      if (!keepMine || !overlaps.includes(field)) field.useServer();
    }
    onRebase(latest);
    window.requestAnimationFrame(() => saveRef.current?.focus());
  }

  const pristine = title === initial.title && !slidesChanged;
  useConsoleDraftGuard(!pristine, "작성 중인 보고서 내용이 있습니다.");
  useLayoutEffect(() => {
    onPreview({ id: initial.id, title, dirty: !pristine });
  }, [initial, title, pristine, onPreview]);

  // 고친 것이 없으면 다른 사람이 저장한 내용을 그대로 따라간다. 겹친 저장은 고치던 것이 있을 때만 묻는다.
  const follow = pristine && versionChanged && latest?.status === "DRAFT" && !busy ? latest : null;
  useEffect(() => {
    if (!follow) return;
    setTitle(follow.title);
    onRebase(follow);
    // onRebase는 그리는 때마다 새로 만들어진다: 따라갈 보고서가 바뀔 때만 옮긴다.
  }, [follow]);

  // 보내는 중에는 닫지 않고, 결과를 모르는 저장은 이미 반영됐을 수 있다고 알리고, 고친 것이 있으면 한 번 묻는다.
  function mayCancel(): boolean {
    if (submitGateRef.current || busy) return false;
    return window.confirm(unresolvedRef.current
      ? "보고서 저장 결과를 아직 확인하지 못했습니다. 이미 저장되었을 수 있습니다. 결과를 확인하지 않고 닫을까요?"
      : "고친 내용을 버리고 저장된 보고서로 돌아갈까요?");
  }

  const error = failure && !(needsReview && failure.field === "expectedVersion") ? failure.message : null;
  const speaks = needsReview || error !== null || recovery !== null;
  return (
    <>
      {actionSlot ? createPortal(
        <ConsoleFormActions>
          {!pristine ? <ProductButton type="button" variant="secondary" disabled={busy} onClick={() => { if (mayCancel()) onClose(); }}>취소</ProductButton> : null}
          <ProductButton type="submit" ref={saveRef} form="report-edit-form" variant="primary" disabled={busy || locked || needsReview || pristine}>{busy ? "저장 중입니다" : "수정 저장"}</ProductButton>
        </ConsoleFormActions>, actionSlot) : null}
      {titleSlot ? createPortal(
        <input id="report-title" type="text" form="report-edit-form" className={styles.barTitleInput} aria-label="보고서 제목"
          maxLength={100} value={title} disabled={locked || busy || published} onChange={(event) => setTitle(event.target.value)}
          aria-invalid={failure?.field === "title" || undefined} aria-describedby={error && failure?.field === "title" ? "report-dialog-error" : undefined} required />,
        titleSlot) : null}
      <ValidatedForm
        id="report-edit-form"
        className={styles.editorNotice}
        data-quiet={speaks ? undefined : ""}
        onSubmit={(event) => {
          event.preventDefault();
          if (busy || locked || needsReview || pristine) return;
          // 서버도 앞뒤 빈칸을 뗀다. 여기서 같게 해야 저장한 뒤 「저장됨」이 된다.
          const named = title.trim();
          setTitle(named);
          void onSubmit({ title: named, ...(slidesChanged && slideDraft ? { slides: slideDraft.slides, ratio: slideDraft.ratio } : {}) });
        }}
      >
        {needsReview ? (
          <div className={styles.reportVersionReview}>
            {published ? <p role="status">이 보고서는 잠겨서 고칠 수 없습니다. 적은 내용은 이 화면에서 복사할 수 있습니다.</p>
              : versionChanged && latest ? (
                <>
                  <p role="status">다른 사람이 이 보고서를 먼저 저장했습니다. 고치던 내용은 그대로 남아 있습니다.</p>
                  {overlaps.length ? <dl className={styles.reportConflicts}>
                    {overlaps.map(({ label, server, mine, show }) => (
                      <div key={label}>
                        <dt>{label}</dt><dd>먼저 저장한 것 · {show(server) || "비어 있음"}</dd><dd>내가 고친 것 · {show(mine) || "비어 있음"}</dd>
                      </div>
                    ))}
                  </dl> : null}
                  <div className={styles.recoveryActions}>
                    <ProductButton type="button" variant="secondary" disabled={busy || locked || refreshing} onClick={() => applyLatest(false)}>
                      {overlaps.length ? "먼저 저장한 것으로 맞추기" : "최근 변경 반영"}
                    </ProductButton>
                    {overlaps.length ? <ProductButton type="button" variant="secondary" disabled={busy || locked || refreshing} onClick={() => applyLatest(true)}>내가 고친 것 쓰기</ProductButton> : null}
                  </div>
                </>
              ) : (
                <>
                  <p role="status">보고서가 바뀌었습니다. 최신 내용을 확인한 뒤 이어서 고칠 수 있습니다.</p>
                  {refreshFailure ? <p role="status">{refreshFailure} 고치던 내용은 그대로 남아 있습니다.</p> : null}
                  <ProductButton type="button" variant="secondary" disabled={refreshing || busy} onClick={onRefresh}>{refreshing ? "최신 내용 확인 중" : "최신 내용 다시 확인"}</ProductButton>
                </>
              )}
          </div>
        ) : null}
        {error ? <p id="report-dialog-error" role="alert" className={styles.alert}>{error}</p> : null}
        {recovery}
      </ValidatedForm>
    </>
  );
}

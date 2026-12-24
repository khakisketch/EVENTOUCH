"use client";

import ProductButton from "../../../../ui/ProductButton";

import ConsoleChoiceGroup from "../../../console-ui/ConsoleChoiceGroup";
import ValidatedForm from "../../../../ui/ValidatedForm";


import { useEffect, useMemo, useRef, useState } from "react";
import { FEATURES_CHANGED_EVENT } from "../../../console-ui/FeatureUseSwitch";
import type { ReactNode } from "react";
import ProductLink from "../../../../ui/ProductLink";
import { useRouter } from "next/navigation";
import { loginHrefForLocation } from "../../../../auth-redirect";
import { readAssignAccountParam } from "../../../console-handoff";
import { useConsoleDraftGuard } from "../../../console-draft-guard";
import ConsoleDialog from "../../../console-ui/ConsoleDialog";
import ConsoleConfirm from "../../../console-ui/ConsoleConfirm";
import { useActionConfirm } from "../../../console-ui/useActionConfirm";
import ConsoleFeedback from "../../../console-ui/ConsoleFeedback";
import ConsoleFormActions from "../../../console-ui/ConsoleFormActions";
import { CONSOLE_PAGES, consolePageHref } from "../../../console-navigation";
import ConsolePage from "../../../console-ui/ConsolePage";
import { formatConsoleEventMeta } from "../../../console-ui/ConsolePageHeader";
import ConsoleEmptyState from "../../../console-ui/ConsoleEmptyState";
import ConsoleSection from "../../../console-ui/ConsoleSection";
import StatusPill from "../../../console-ui/StatusPill";
import StatCard, { StatRow } from "../../../console-ui/StatCard";
import DeviceFrame from "../../../console-ui/DeviceFrame";
import ConsoleStatePanel, { type ConsoleStateReason } from "../../../console-ui/ConsoleStatePanel";
import uiStyles from "../../../console-ui/console-ui.module.css";
import styles from "./operations.module.css";
import { DeskCard, LocationRow, RunSwitch, StaffFaces, StatusDot, type Staffer } from "./LocationParts";
import DeskPoster, { BoothPoster, BoothPostersAll } from "./DeskPoster";
import BoothTable, { type BoothTableRow } from "./BoothTable";
import boothTableStyles from "./booth-table.module.css";
import DeskAccessLink from "./DeskAccessLink";
import { deskAccessEligible } from "./desk-access";
import CheckinImportDialog from "./CheckinImportDialog";
import { ChevronRightIcon } from "../../../console-ui/ConsoleIcons";
import { consoleFetch } from "../../../../../lib/console-api";
import { fitImage } from "../../../../../lib/image-fit";
import { canWriteEvent } from "../../../../../lib/event-capabilities";
import { abandonOperatorAttempt, acknowledgeOperatorReceipt, confirmsOperationsCommand, isOrganizationContextBlock } from "../../../../../lib/operator-context";
import { forgetOperatorReceipt, manageOperatorReceipt } from "../../../../../lib/operator-receipts";
import { useEventReceipts } from "../../../../../lib/use-event-receipts";
import { boothScheduleTime } from "../../../../../lib/booth-availability";
import { axisName, mapDescription, parseMapPercent, percentText, placementMessage, positionText, type MapAxis } from "../../../../../lib/booth-map-position";
import { cancelledParticipantIds, deskBoardStats, processedAgo, type DeskBoardStats } from "../../../../../lib/desk-board";

type Desk = { id: string; name: string | null; action: string | null; mode: string; open: boolean; nametag?: boolean };
type DeskConflict = { kind: "edit" | "toggle"; id: string; latest: Desk | null; loading: boolean; error: string | null; incomplete?: boolean };
type Booth = {
  id: string;
  name: string;
  zone: string;
  status: string;
  capacity: number;
  limit: number;
  used: number;
  startsAt: string;
  endsAt: string;
  ticketKind: "NONE" | "INCREASE" | "DECREASE";
  ticketQty: number;
  // Uploaded stamp image of the attendee stamp board; null = the default badge.
  stampImageId: string | null;
  // This booth's own 인증 방식; "" follows the event default (stampMode).
  authMode: "" | "SELF" | "STAFF";
};
type BoothConflict = { id: string; latest: Booth | null; loading: boolean; error: string | null };
type Assignment = { id: string; accountId: string; type: string; targetId: string };
type Account = { id: string; name: string; role: string; active: boolean };

type BoothMapPoint = { boothId: string; x: number; y: number };
type BoothMapDraft = { version: number; image: { fileId: string; name: string; width: number; height: number }; points: BoothMapPoint[] };
type BoothMapState = {
  draft: BoothMapDraft | null;
  published: (BoothMapDraft & { publishedAt: string }) | null;
};

// The participant map is the published one only; a draft that differs from it
// can be saved for hours without ever reaching the floor, so the screen names
// that gap instead of showing a bare "초안 저장" success.
function mapMatchesPublished(boothMap: BoothMapState): boolean {
  const { draft, published } = boothMap;
  if (!draft || !published) return false;
  if (draft.image.fileId !== published.image.fileId) return false;
  if (draft.points.length !== published.points.length) return false;
  const publishedByBooth = new Map(published.points.map((point) => [point.boothId, point]));
  return draft.points.every((point) => {
    const counterpart = publishedByBooth.get(point.boothId);
    return (
      counterpart !== undefined &&
      Math.abs(counterpart.x - point.x) < 1e-6 &&
      Math.abs(counterpart.y - point.y) < 1e-6
    );
  });
}

type State =
  | { kind: "loading" }
  | { kind: "failed"; message: string; reason?: ConsoleStateReason }
  | {
      kind: "ready";
      eventName: string;
      eventSlug: string;
      stage: string;
      role: string;
      userId: string;
      memberships: Array<{ accountId: string; eventId: string; write?: unknown }>;
      eventMeta?: string;
      eventId: string;
      stampEnabled: boolean;
      stampMode: "STAFF" | "SELF" | null;
      visitsCount: number | null;
      /** Distinct visitors (server read); null when the server did not send it. */
      visitors: { total: number; byBooth: Record<string, number> } | null;
      /** Photo participation card: new (pending) photos and whether the photo program is taking photos. */
      photoCard: { pending: number; total: number; open: boolean; coverFileId: string } | null;
      // Per-event stamp-tour prize (null: no goal, the default) and recent stamps for correction.
      stampGoal: { count: number; prize: string } | null;
      rewardEnabled: boolean;
      visits: BoothVisitRow[];
      /** Gacha tickets every attendee starts with (event setting, default 0). */
      ticketInitial: number;
      boothMap: BoothMapState;
      desks: Desk[];
      booths: Booth[];
      assignments: Assignment[];
      accounts: Account[];
      // 진행 중 데스크 보드의 처리 수·마지막 처리(출입 기록에서 계산, 읽을 수 없으면 available:false).
      deskStats: DeskBoardStats;
    };

type Failure = { message: string; field?: string };
type BoothVisitRow = { id: string; boothId: string; name: string; at: string; corrected: boolean; reason: string; delta: number | null; balanceAfter: number | null };
type OperationAttempt = { eventId: string; command: string; payload: Record<string, unknown>; successMessage: string; fingerprint: string; commandId: string };
const OPERATION_COMMANDS = new Set(["desk.save", "desk.set-open", "desk.delete", "desk.duplicate", "booth.save", "booth.delete", "booth.mode", "booth.map.save", "booth.map.publish", "booth.map.unpublish", "staff.assign", "staff.unassign", "stamp.goal.save", "booth.visit-correct"]);

function stampImageIdOf(value: unknown): string | null {
  const id = value && typeof value === "object" ? (value as { fileId?: unknown }).fileId : null;
  return typeof id === "string" && /^[A-Za-z0-9_-]{1,160}$/.test(id) ? id : null;
}

// The server keeps stamp images to PNG/JPEG under 500KB (same rule as the venue map).
const STAMP_IMAGE_MAX_BYTES = 499999;
type StampImageEdit =
  | { action: "keep" }
  | { action: "set"; fileId: string; previewUrl: string }
  | { action: "clear" };

function randomCommandId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `web-${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

const DESK_ACTION_LABEL: Record<string, string> = { IN: "입장", OUT: "퇴장" };
const BOOTH_STATUS_LABEL: Record<string, string> = {
  WAITING: "대기",
  OPEN: "진행",
  CLOSED: "종료",
};
const BOOTH_TIME_FORMAT = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul", year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
const BOOTH_TIME_FORMAT_SECONDS = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul", year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});
const BOOTH_TIME_FORMAT_MILLISECONDS = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul", year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", fractionalSecondDigits: 3, hourCycle: "h23",
});
function boothTimeLabel(value: string): string {
  if (!value) return "미지정";
  if (/^__invalid_booth_(?:time|text)__:/.test(value)) return "시간 형식 확인 필요";
  // A timezone-less legacy value is interpreted differently by each device.
  // Show the stored value instead of presenting an inferred time as Korean.
  if (!/(?:Z|[+-]\d{2}:?\d{2})$/i.test(value)) {
    return Number.isFinite(boothScheduleTime(`${value}+09:00`))
      ? `시간대 확인 필요 (${value})` : `시간 형식 확인 필요 (${value})`;
  }
  const parsed = boothScheduleTime(value);
  if (parsed === null || !Number.isFinite(parsed)) return `시간 형식 확인 필요 (${value})`;
  const formatter = parsed % 1000 !== 0 ? BOOTH_TIME_FORMAT_MILLISECONDS : parsed % 60000 !== 0 ? BOOTH_TIME_FORMAT_SECONDS : BOOTH_TIME_FORMAT;
  return `${formatter.format(parsed)} (한국 시간)`;
}

type BoothTimeEdit = { action: "keep" | "set" | "clear"; value: string };
// Only an explicitly zoned timestamp has a known instant. Unzoned or broken
// legacy values are shown as stored and are never guessed into the editor.
function boothTimeInput(value: string): string {
  const parsed = boothScheduleTime(value);
  if (parsed === null || !Number.isFinite(parsed)) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(parsed));
  const part = (name: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === name)?.value || "";
  return `${part("year")}-${part("month")}-${part("day")}T${part("hour")}:${part("minute")}`;
}

function boothTimeFromInput(value: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const [, y, m, d, h, min] = match;
  const year = Number(y), month = Number(m), day = Number(d), hour = Number(h), minute = Number(min);
  const check = new Date(0);
  check.setUTCFullYear(year, month - 1, day);
  check.setUTCHours(hour, minute, 0, 0);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day ||
      check.getUTCHours() !== hour || check.getUTCMinutes() !== minute) return null;
  return `${value}:00+09:00`;
}

function boothTimeInputDescription(value: string): string {
  if (!boothTimeFromInput(value)) return "";
  const [date, time] = value.split("T");
  const [year, month, day] = date.split("-");
  return `${Number(year)}년 ${Number(month)}월 ${Number(day)}일 ${time} (한국 시간)`;
}

function boothTimeNeedsReview(value: string): boolean {
  return Boolean(value) && !Number.isFinite(boothScheduleTime(value));
}

function boothScheduleNeedsReview(start: string, end: string): boolean {
  const startValue = boothScheduleTime(start), endValue = boothScheduleTime(end);
  return boothTimeNeedsReview(start) || boothTimeNeedsReview(end) ||
    (startValue !== null && endValue !== null && Number.isFinite(startValue) && Number.isFinite(endValue) && startValue >= endValue);
}

// Keys that scroll the document when the focus is not inside an editable
// field. Releasing the explicit-jump pin on exactly these (plus wheel and
// touch) hands control back to the scroll spy on genuine user scrolling,
// while programmatic jumps — which fire none of them — keep the chosen
// section without any timeout.

// 진행 중 보드 아래에 접혀 있는 설정 구역의 앵커(딥링크·팀 화면 핸드오프).
const SETUP_ANCHORS = new Set(["ops-desks", "ops-staff", "ops-scan", "ops-booths", "ops-booth-mode", "ops-stamp-goal", "ops-booth-map"]);

function StepPill({ n, tone, children }: { n: number; tone: "ok" | "warn" | "todo" | "wait" | "day"; children: ReactNode }) {
  // ok = done, warn/todo = work waiting on a person (amber), wait/day = not yet (quiet).
  const pillTone = tone === "ok" ? "ok" : tone === "warn" || tone === "todo" ? "wait" : "neutral";
  return <StatusPill tone={pillTone} className={styles.stepPill}><b className={styles.stepNo} aria-hidden="true">{n}</b>{children}</StatusPill>;
}

/**
 * 진행 중에는 설정 2단계가 접힌 한 줄(펼치면 단계 카드가 그대로)로 내려간다.
 * 준비·종료·보관 단계는 접지 않고 children을 그대로 보여 준다.
 */
function SetupFold({ live, open, onToggle, remaining, children }: {
  live: boolean;
  open: boolean;
  onToggle: (open: boolean) => void;
  remaining: number;
  children: ReactNode;
}) {
  if (!live) return <>{children}</>;
  return (
    <div className={styles.setupFolds}>
      <details className={styles.setupFold} open={open} onToggle={(event) => onToggle((event.target as HTMLDetailsElement).open)}>
        <summary className={styles.foldSummary}>
          <span className={styles.foldText}>
            <b>설정 2단계</b>
            <span className={styles.foldDetail}> · 데스크 만들기, 입장 처리</span>
          </span>
          <span className={styles.foldState} data-state={remaining ? "todo" : "done"}>{remaining ? `${remaining}단계 남음` : "모두 완료"}</span>
          <span className={styles.foldChevron} aria-hidden="true"><ChevronRightIcon /></span>
        </summary>
        <div className={styles.foldBody}>{children}</div>
      </details>
    </div>
  );
}

// The server stops certifying silently once a booth's stock is used up
// (operations.js boothUnavailableMessage), so the row says so first.
function boothStockWarning(capacity: number, used: number): string | null {
  if (!(capacity > 0)) return null;
  const left = Math.max(0, capacity - used);
  if (left === 0) return "수량 소진 · 더 이상 인증을 받을 수 없습니다. 상세에서 수량을 늘리세요.";
  return left <= Math.max(1, Math.floor(capacity / 10)) ? `수량 ${left}개 남음 · 곧 인증이 멈춥니다.` : null;
}

/**
 * `receiveHref`: the setup view (`?setup=1`) offers its way back to the receiving screen as the first header button, so its switch stays in the top row like the other 현장 관리 screens.
 * `view` (X3, 2026-12-08): "desks" is the reception setup view (desks, entry); "booths" is the 부스 tab (booth list, 인증 방식,
 * 스탬프 완주 경품, 부스 지도). Both views are this one workspace, so commands, receipts, conflicts and recovery are never copied.
 */
export default function OperationsWorkspace({ eventId, publicBase = null, receiveHref, view = "desks", modeHint, part = "list" }: { eventId: string; publicBase?: string | null; receiveHref?: string; view?: "desks" | "booths"; modeHint?: "SELF" | "STAFF";
  /** Which part of the 부스 view this menu row shows (2026-12-25): the booth list with its 인증 방식, the 완주 경품, or the 지도. */
  part?: "list" | "goal" | "map" }) {
  const router = useRouter();
  const confirmAction = useActionConfirm();
  const boothsView = view === "booths";
  // v1.2: 부스 이용 인증형 (`/booths`, stampMode SELF) and 스탭 인증형 (`/booths/staff`, STAFF) are two menu rows of this one screen.
  const pageId = boothsView ? (part === "goal" ? "boothsGoal" : part === "map" ? "boothsMap" : modeHint === "STAFF" ? "boothsStaff" : "booths") : "operations";
  const [state, setState] = useState<State>({ kind: "loading" });
  const [reloadTick, setReloadTick] = useState(0);
  // 화면 위 「사용함/사용안함」 스위치가 기능을 바꾸면 이 화면의 기능 상태도 다시 읽는다. 다시 읽지 않으면 켠 기능을 꺼진 것으로 막는다.
  useEffect(() => {
    const refresh = () => { setReloadTick((tick) => tick + 1); };
    window.addEventListener(FEATURES_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(FEATURES_CHANGED_EVENT, refresh);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId]);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [deskOpen, setDeskOpen] = useState(false);
  const [editingDesk, setEditingDesk] = useState<Desk | null>(null);
  const [deskConflict, setDeskConflict] = useState<DeskConflict | null>(null);
  const deskConflictRef = useRef<DeskConflict | null>(null);
  const deskReadRef = useRef<AbortController | null>(null);
  useEffect(() => () => { deskReadRef.current?.abort(); deskReadRef.current = null; }, []);
  const [boothOpen, setBoothOpen] = useState(false);
  const [editingBooth, setEditingBooth] = useState<Booth | null>(null);
  const [boothConflict, setBoothConflict] = useState<BoothConflict | null>(null);
  const boothConflictRef = useRef<BoothConflict | null>(null);
  const boothReadRef = useRef<AbortController | null>(null);
  useEffect(() => () => { boothReadRef.current?.abort(); boothReadRef.current = null; }, []);
  const [assignOpen, setAssignOpen] = useState(false);
  // Row-level assignment preset (UI only): a desk/booth row opens the same
  // AssignDialog with its type+target already chosen, so the operator only
  // picks staff and submits. The team screen instead hands off a person
  // (accountId) with no target, so the operator only picks where and
  // submits. Null means the generic #ops-staff dialog with
  // its existing defaults. The dialog unmounts on close, so each open starts
  // from its own preset and never inherits a stale target.
  const [assignPreset, setAssignPreset] = useState<{ type?: string; targetId?: string; accountId?: string } | null>(null);
  const [detail, setDetail] = useState<{ type: "DESK" | "BOOTH"; id: string } | null>(null);
  const [deskStopPending, setDeskStopPending] = useState<Desk | null>(null);
  // Desk delete/duplicate and the check-in file import (IO-D05, IO-D07).
  const [selectedDeskIds, setSelectedDeskIds] = useState<string[]>([]);
  const [selectMode, setSelectMode] = useState(false);
  const [deskDeletePending, setDeskDeletePending] = useState<Desk[] | null>(null);
  const [boothDeletePending, setBoothDeletePending] = useState<Booth | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  // 중지 확인은 누른 자리(진행 중 보드 또는 설정의 목록)에 뜬다.
  const [deskStopOrigin, setDeskStopOrigin] = useState<"board" | "list">("list");
  // Team handoff notice (UI only): says why a requested ?assignAccount=
  // did not open the dialog (staff assignment is frozen). Reads, never writes.
  const [assignHandoffNotice, setAssignHandoffNotice] = useState<string | null>(null);
  // The handoff applies once per event, after the workspace loads.
  const assignHandoffAppliedRef = useRef<string | null>(null);
  const [mapUploading, setMapUploading] = useState(false);
  const [mapUploadUncertain, setMapUploadUncertain] = useState(false);
  const [mapUploadError, setMapUploadError] = useState<string | null>(null);
  const [mapUploadAbandonConfirm, setMapUploadAbandonConfirm] = useState(false);
  const [mapWarning, setMapWarning] = useState<string | null>(null);
  const mapUploadRef = useRef<{ eventId: string; file: File; commandId: string; uncertain: boolean } | null>(null);
  const mapUploadGateRef = useRef(false);
  const [mapPlacing, setMapPlacing] = useState<string>("");
  const [mapDraftPoints, setMapDraftPoints] = useState<BoothMapPoint[] | null>(null);
  // Number-entry twin of the image click: typed percents stay text until 「이 위치로 지정」.
  const [mapInput, setMapInput] = useState({ x: "", y: "" });
  const [mapInputErrors, setMapInputErrors] = useState<{ x?: string; y?: string }>({});
  const [mapPlacedNotice, setMapPlacedNotice] = useState("");
  const mapOpenerRef = useRef<HTMLButtonElement | null>(null);
  const mapInputRefs = useRef<{ x: HTMLInputElement | null; y: HTMLInputElement | null }>({ x: null, y: null });
  useEffect(() => { if (mapPlacing) mapInputRefs.current.x?.focus(); }, [mapPlacing]);
  const [mapImageOverride, setMapImageOverride] = useState<BoothMapDraft["image"] | null>(null);
  const [stampModePending, setStampModePending] = useState<{ mode: "SELF" | "STAFF"; expectedMode: "SELF" | "STAFF" } | null>(null);
  const [mapUnpublishPending, setMapUnpublishPending] = useState(false);
  const [deskDirty, setDeskDirty] = useState(false);
  const [boothDirty, setBoothDirty] = useState(false);
  const [assignDirty, setAssignDirty] = useState(false);
  // Before-the-day presets (auth mode, booth map) start folded on every
  // viewport so the same-day work (desks, output, assignments) reads first.
  // The operator opens a preset by hand or by jumping straight to its anchor;
  // a viewport change never overwrites that choice, and unsaved work keeps
  // its preset open.
  const [presetOpen, setPresetOpen] = useState({ mode: true, map: true });
  // 진행 중에는 설정 2단계가 접힌 한 줄로 내려간다. 앵커로 들어오면 펼친다.
  const [setupOpen, setSetupOpen] = useState(true);
  const liveBoard = state.kind === "ready" && state.stage === "LIVE" && !boothsView;
  const boothsReady = boothsView && state.kind === "ready";
  // "N분 전" 표시용 시계. 서버 시각이 아니라 화면 표시용이라 30초마다만 갱신한다.
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (!liveBoard) return undefined;
    setNowMs(Date.now());
    const timer = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, [liveBoard]);

  // An unconfirmed write keeps its exact payload and id. New writes stay
  // blocked until status is checked, the same request is retried, or the
  // operator explicitly stops checking it.
  const commandIdCache = useRef(new Map<string, string>());
  const [pendingOperation, setPendingOperation] = useState<OperationAttempt | null>(null);
  const pendingOperationRef = useRef<OperationAttempt | null>(null);
  const [checkingOperation, setCheckingOperation] = useState(false);
  const [operationRecoveryError, setOperationRecoveryError] = useState<string | null>(null);
  const [abandonOperationConfirm, setAbandonOperationConfirm] = useState(false);
  const eventReceipts = useEventReceipts(eventId);
  const otherOperationReceipt = eventReceipts.some((entry) => OPERATION_COMMANDS.has(entry.command) && entry.commandId !== pendingOperation?.commandId && ![...commandIdCache.current.values()].includes(entry.commandId));
  const activeOperationsEventRef = useRef(eventId);
  activeOperationsEventRef.current = eventId;
  useEffect(() => pendingOperation && state.kind === "ready" ? manageOperatorReceipt(pendingOperation.commandId) : undefined, [pendingOperation, state.kind]);
  const previousOperationsEventRef = useRef(eventId);
  useEffect(() => {
    if (previousOperationsEventRef.current === eventId) return;
    previousOperationsEventRef.current = eventId;
    pendingOperationRef.current = null;
    setPendingOperation(null);
    setOperationRecoveryError(null);
    setAbandonOperationConfirm(false);
    commandIdCache.current.clear();
    mapUploadRef.current = null;
    mapUploadGateRef.current = false;
    setMapUploading(false);
    setMapUploadUncertain(false);
    setMapUploadError(null);
    setMapUploadAbandonConfirm(false);
    setMapWarning(null);
    deskReadRef.current?.abort();
    deskReadRef.current = null;
    deskConflictRef.current = null;
    setDeskConflict(null);
    boothReadRef.current?.abort();
    boothReadRef.current = null;
    boothConflictRef.current = null;
    setBoothConflict(null);
  }, [eventId]);
  const hadOtherOperationReceiptRef = useRef(false);
  useEffect(() => {
    if (hadOtherOperationReceiptRef.current && !otherOperationReceipt && !pendingOperation) {
      setNotice("최신 현장 운영 내용을 다시 불러옵니다.");
      reload();
    }
    hadOtherOperationReceiptRef.current = otherOperationReceipt;
  }, [otherOperationReceipt, pendingOperation]);
  // Synchronous in-flight gate: `busy` flips only after rerender, so
  // same-turn double submits (including dialog saves) would overlap.
  const commandBusyRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        // The actor comes from the session (/api/auth/me), concurrent with
        // the scoped event bootstrap: this console 403s STAFF writes on the
        // server, so the write affordances below gate per command scope
        // (desks/staff onsite, booths/map booth, no display: that moved to 현장 모드) through
        // the capability helper on the raw membership grants.
        const [meRes, bootRes] = await Promise.all([
          consoleFetch("/api/auth/me", { cache: "no-store" }),
          consoleFetch(`/api/events/${encodeURIComponent(eventId)}/bootstrap`, { cache: "no-store" }),
        ]);
        if (cancelled) {
          // 다시 읽기로 버린 응답도 본문을 닫는다. 읽지 않은 본문은 연결을 열어 둔 채 남는다.
          void meRes.body?.cancel().catch(() => undefined);
          void bootRes.body?.cancel().catch(() => undefined);
          return;
        }
        if (meRes.status === 401 || bootRes.status === 401) {
          router.push(
            loginHrefForLocation(window.location.pathname, window.location.search)
          );
          return;
        }
        const meData = (await meRes.json().catch(() => null)) as {
          user?: { id?: unknown; role?: unknown } | null;
        } | null;
        const meUser =
          meData?.user && typeof meData.user === "object"
            ? (meData.user as Record<string, unknown>)
            : null;
        const role = typeof meUser?.role === "string" ? meUser.role : "";
        const myId = typeof meUser?.id === "string" ? meUser.id : "";
        const res = bootRes;
        const data = (await res.json().catch(() => null)) as {
          state?: {
            events?: unknown;
            clients?: unknown;
            accounts?: unknown;
            memberships?: unknown;
            workspaces?: Record<string, {
              venue?: unknown;
              desks?: unknown;
              booths?: unknown;
              assignments?: unknown;
              checks?: unknown;
              participants?: unknown;
              checksAvailable?: unknown;
              reportSourceAvailability?: unknown;
              visits?: unknown;
              ticketInitial?: unknown;
              boothVisitsAvailable?: unknown;
              boothVisitors?: unknown;
              stampGoal?: unknown;
              stampMode?: unknown;
              boothMap?: unknown;
              notices?: unknown;
              modules?: unknown;
              photos?: unknown;
              questions?: unknown;
              posts?: unknown;
            }>;
          } | null;
        } | null;
        const bootstrap = data?.state;
        if (!res.ok || !meUser || !bootstrap) {
          setState({ kind: "failed", message: "현장 운영 정보를 불러오지 못했습니다." });
          return;
        }
        const event = Array.isArray(bootstrap.events)
          ? bootstrap.events.find(
              (item): item is Record<string, unknown> =>
                typeof item === "object" &&
                item !== null &&
                (item as Record<string, unknown>).id === eventId
            )
          : undefined;
        const workspace = bootstrap.workspaces?.[eventId];
        if (!event || !workspace) {
          setState({ kind: "failed", message: "행사를 찾을 수 없습니다.", reason: "notFound" });
          return;
        }
        const desks: Desk[] = Array.isArray(workspace.desks)
          ? workspace.desks.flatMap((item) => {
              if (typeof item !== "object" || item === null) return [];
              const desk = item as Record<string, unknown>;
              if (typeof desk.id !== "string" || !desk.id) return [];
              // A deleted desk stays in the record for old check rows but is not a desk to work with.
              if (desk.deletedAt) return [];
              return [{
                id: desk.id,
                name: typeof desk.name === "string" ? desk.name : null,
                action: typeof desk.action === "string" ? desk.action : null,
                mode: text(desk.mode) || "desk",
                open: desk.open !== false,
                nametag: desk.nametag !== false,
              }];
            })
          : [];
        const booths: Booth[] = Array.isArray(workspace.booths)
          ? workspace.booths.flatMap((item) => {
              if (typeof item !== "object" || item === null) return [];
              const booth = item as Record<string, unknown>;
              if (typeof booth.id !== "string" || !booth.id) return [];
              return [{
                id: booth.id,
                name: text(booth.name),
                zone: text(booth.zone),
                status: text(booth.status) || "WAITING",
                capacity: Number(booth.capacity) || 0,
                limit: Number(booth.limit) || 1,
                used: Number(booth.used) || 0,
                startsAt: text(booth.startsAt),
                endsAt: text(booth.endsAt),
                ticketKind: booth.ticketKind === "INCREASE" || booth.ticketKind === "DECREASE" ? booth.ticketKind : "NONE",
                ticketQty: Math.min(99, Math.max(1, Math.trunc(Number(booth.ticketQty)) || 1)),
                stampImageId: stampImageIdOf(booth.stampImage),
                authMode: booth.authMode === "SELF" || booth.authMode === "STAFF" ? booth.authMode : "",
              }];
            })
          : [];
        const assignments: Assignment[] = Array.isArray(workspace.assignments)
          ? workspace.assignments.flatMap((item) => {
              if (typeof item !== "object" || item === null) return [];
              const assignment = item as Record<string, unknown>;
              if (typeof assignment.id !== "string" || !assignment.id) return [];
              return [{
                id: assignment.id,
                accountId: text(assignment.accountId),
                type: text(assignment.type) || "DESK",
                targetId: text(assignment.targetId),
              }];
            })
          : [];
        // Same readability rule as 운영 현황: operators read the report source flag, a staff projection
        // reads its own flag, and a list with a malformed row is not a record to count from.
        const canManageChecks = Array.isArray(bootstrap.accounts) && bootstrap.accounts.some((item) =>
          item && typeof item === "object" && ["AGENCY", "MANAGER"].includes(text((item as Record<string, unknown>).role)));
        const sourceAvailability = workspace.reportSourceAvailability && typeof workspace.reportSourceAvailability === "object"
          ? workspace.reportSourceAvailability as Record<string, unknown>
          : null;
        const deskStats = deskBoardStats(
          workspace.checks,
          canManageChecks ? sourceAvailability?.checks === true : workspace.checksAvailable === true,
          desks,
          cancelledParticipantIds(workspace.participants),
        );
        const features = Array.isArray(event.features)
          ? event.features.filter((feature): feature is string => typeof feature === "string")
          : [];
        const parseBoothMap = (value: unknown): BoothMapState => {
          const source = value && typeof value === "object" && !Array.isArray(value)
            ? (value as Record<string, unknown>)
            : {};
          const parseOne = (raw: unknown): BoothMapDraft | null => {
            const map = raw && typeof raw === "object" && !Array.isArray(raw)
              ? (raw as Record<string, unknown>)
              : null;
            if (!map) return null;
            const image = map.image && typeof map.image === "object"
              ? (map.image as Record<string, unknown>)
              : null;
            if (!image || typeof image.fileId !== "string" || !image.fileId) return null;
            const points: BoothMapPoint[] = Array.isArray(map.points)
              ? map.points.flatMap((item) => {
                  if (typeof item !== "object" || item === null) return [];
                  const point = item as Record<string, unknown>;
                  if (typeof point.boothId !== "string") return [];
                  const x = Number(point.x);
                  const y = Number(point.y);
                  if (!Number.isFinite(x) || !Number.isFinite(y)) return [];
                  return [{ boothId: point.boothId, x, y }];
                })
              : [];
            return {
              version: Number(map.version) || 0,
              image: {
                fileId: image.fileId,
                name: text(image.name),
                width: Number(image.width) || 0,
                height: Number(image.height) || 0,
              },
              points,
            };
          };
          const published = parseOne(source.published);
          return {
            draft: parseOne(source.draft),
            published: published
              ? { ...published, publishedAt: text((source.published as Record<string, unknown>)?.publishedAt) }
              : null,
          };
        };
        const accounts: Account[] = Array.isArray(bootstrap.accounts)
          ? bootstrap.accounts.flatMap((item) => {
              if (typeof item !== "object" || item === null) return [];
              const account = item as Record<string, unknown>;
              if (typeof account.id !== "string" || !account.id) return [];
              return [{
                id: account.id,
                name: text(account.name) || account.id,
                role: text(account.role),
                active: account.active !== false,
              }];
            })
            : [];
        const clientName = Array.isArray(bootstrap.clients)
          ? bootstrap.clients
              .map((item) => item && typeof item === "object" ? item as Record<string, unknown> : null)
              .find((client) => client?.id === event.clientId)?.name
          : "";
        const eventMemberships: Array<{ accountId: string; eventId: string; write?: unknown }> = Array.isArray(bootstrap.memberships)
          ? bootstrap.memberships.flatMap((item) => {
              if (typeof item !== "object" || item === null) return [];
              const membership = item as Record<string, unknown>;
              if (typeof membership.accountId !== "string" || typeof membership.eventId !== "string") return [];
              return [{ accountId: membership.accountId, eventId: membership.eventId, write: membership.write }];
            })
          : [];
        const venue = workspace.venue && typeof workspace.venue === "object"
          ? workspace.venue as Record<string, unknown>
          : {};
        setState({
          kind: "ready",
          eventName: text(event.name),
          eventSlug: text(event.slug),
          stage: text(event.stage).toUpperCase(),
          role,
          userId: myId,
          memberships: eventMemberships,
          eventMeta: formatConsoleEventMeta({
            clientName: text(clientName),
            date: text(event.date),
            start: text(event.start),
            end: text(event.end),
            venue: text(venue.name),
          }),
          eventId,
          stampEnabled: features.includes("stamp"),
          stampMode: workspace.stampMode === "SELF" || workspace.stampMode === "STAFF" ? workspace.stampMode : null,
          // Corrected stamps no longer lock the mode (server: activeVisits).
          visitsCount: workspace.boothVisitsAvailable === true && Array.isArray(workspace.visits)
            ? workspace.visits.filter((item: unknown) => !(typeof item === "object" && item !== null && (item as { corrected?: unknown }).corrected === true)).length : null,
          visitors: (() => {
            const raw = typeof workspace.boothVisitors === "object" && workspace.boothVisitors !== null ? workspace.boothVisitors as Record<string, unknown> : null;
            if (!raw || typeof raw.total !== "number") return null;
            const per = typeof raw.byBooth === "object" && raw.byBooth !== null ? raw.byBooth as Record<string, unknown> : {};
            return { total: raw.total, byBooth: Object.fromEntries(Object.entries(per).filter(([, value]) => typeof value === "number")) as Record<string, number> };
          })(),
          photoCard: (() => {
            const photos = Array.isArray(workspace.photos) ? workspace.photos as Array<Record<string, unknown>> : [];
            const modules = Array.isArray(workspace.modules) ? workspace.modules as Array<Record<string, unknown>> : [];
            const photoModule = modules.find((item) => item && item.type === "photo");
            if (!photoModule && !photos.length) return null;
            const cover = photos.find((item) => item && item.status === "APPROVED" && typeof (item.image as { fileId?: unknown } | undefined)?.fileId === "string");
            return {
              pending: photos.filter((item) => item && (item.status === "PENDING" || item.status === undefined)).length,
              total: photos.length,
              open: Boolean(photoModule) && photoModule!.status === "OPEN",
              coverFileId: cover ? String((cover.image as { fileId: string }).fileId) : "",
            };
          })(),
          stampGoal: (() => {
            const goal = typeof workspace.stampGoal === "object" && workspace.stampGoal !== null ? workspace.stampGoal as Record<string, unknown> : null;
            const count = Number(goal?.count);
            return goal && Number.isSafeInteger(count) && count >= 1 && typeof goal.prize === "string" && goal.prize.trim() ? { count, prize: goal.prize } : null;
          })(),
          rewardEnabled: features.includes("reward"),
          visits: Array.isArray(workspace.visits) ? workspace.visits.flatMap((item: unknown) => {
            const visit = typeof item === "object" && item !== null ? item as Record<string, unknown> : null;
            if (!visit || typeof visit.id !== "string" || !visit.id) return [];
            const correction = typeof visit.correction === "object" && visit.correction !== null ? visit.correction as Record<string, unknown> : null;
            return [{ id: visit.id, boothId: text(visit.boothId), name: text(visit.name), at: text(visit.at), corrected: visit.corrected === true, reason: text(correction?.reason),
              delta: typeof visit.delta === "number" ? visit.delta : null, balanceAfter: typeof visit.balanceAfter === "number" ? visit.balanceAfter : null }];
          }) : [],
          ticketInitial: Math.min(999, Math.max(0, Math.trunc(Number(workspace.ticketInitial)) || 0)),
          boothMap: parseBoothMap(workspace.boothMap),
          desks,
          booths,
          assignments,
          accounts,
          deskStats,
        });
      } catch {
        if (!cancelled) {
          setState({ kind: "failed", message: "연결하지 못했습니다. 다시 시도하세요." });
        }
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [eventId, router, reloadTick]);

  // A jump straight to a preset anchor unfolds that preset: native anchors
  // land on the always-visible section heading, but the folded body would
  // stay hidden without this. The ids below are the rendered headingId
  // values (there is no ops-stamp-mode section). Dirty or in-flight presets
  // stay open regardless (see the needs-attention flags at render time),
  // so unsaved work never hides behind a folded summary.
  useEffect(() => {
    const applyHash = () => {
      const hash = window.location.hash;
      if (hash === "#ops-booth-mode") {
        setPresetOpen((prev) => (prev.mode ? prev : { ...prev, mode: true }));
      } else if (hash === "#ops-booth-map") {
        setPresetOpen((prev) => (prev.map ? prev : { ...prev, map: true }));
      }
      // 진행 중 보드 아래의 접힌 설정: 설정 앵커를 가리키면 펼치고 그 자리로 스크롤한다.
      const anchor = hash.slice(1);
      if (liveBoard && SETUP_ANCHORS.has(anchor)) {
        setSetupOpen(true);
        window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
          document.getElementById(anchor)?.scrollIntoView({ block: "start" });
        }));
      } else if (boothsReady && part === "list" && (anchor === "ops-stamp-goal" || anchor === "ops-booth-map")) {
        // 완주 경품 and 지도 have their own menu rows (2026-12-25): an old #ops- address is carried to that page.
        router.replace(consolePageHref(anchor === "ops-stamp-goal" ? "boothsGoal" : "boothsMap", eventId) ?? "");
      } else if (boothsReady && SETUP_ANCHORS.has(anchor)) {
        // The 부스 tab shows every booth section unfolded; an old #ops-booth* address lands on its section once it has loaded.
        window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
          document.getElementById(anchor)?.scrollIntoView({ block: "start" });
        }));
      }
    };
    applyHash();
    window.addEventListener("hashchange", applyHash);
    return () => window.removeEventListener("hashchange", applyHash);
  }, [liveBoard, boothsReady]);

  // Event switch resets the handoff slice (never a key remount): a stale
  // handoff notice or an already-consumed marker from the previous event
  // must not leak into this one.
  useEffect(() => {
    assignHandoffAppliedRef.current = null;
    setAssignHandoffNotice(null);
  }, [eventId]);

  // Team -> operations handoff (frozen 2026-12-02, H9): an old ?assignAccount= address is read once, removed
  // from the address with history.replaceState (other params and the hash survive), and only says that staff
  // assignment is not offered now. It opens no dialog, writes nothing and leaves focus where it is.
  useEffect(() => {
    if (state.kind !== "ready") return;
    if (assignHandoffAppliedRef.current === eventId) return;
    assignHandoffAppliedRef.current = eventId;
    let requested = "";
    try {
      requested = readAssignAccountParam(window.location.search);
    } catch {
      return;
    }
    if (!requested) return;
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete("assignAccount");
      const next = `${url.pathname}${url.search ? `?${url.searchParams.toString()}` : ""}${url.hash}`;
      window.history.replaceState(null, "", next);
    } catch {
      // The notice still applies; only the shareable URL keeps the param.
    }
    setAssignHandoffNotice("지금은 현장 스태프 배정을 제공하지 않습니다.");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, eventId]);

  // Draft-guard dirty state, evaluated before every early return below. Only
  // true diffs and truthful pending intent: dialog input diffs, unsaved map
  // points/image overrides, in-flight uploads,
  // and command receipts kept after ambiguous responses. Merely opening a
  // pristine dialog is not dirty — its own canClose already closes those
  // silently — so a reload with a pristine dialog warns nothing.
  useConsoleDraftGuard(
    deskDirty ||
      Boolean(deskConflict) ||
      Boolean(boothConflict) ||
      boothDirty ||
      assignDirty ||
      mapDraftPoints !== null ||
      mapImageOverride !== null ||
      mapUploading ||
      mapUploadUncertain ||
      commandBusyRef.current ||
      commandIdCache.current.size > 0,
    mapUploadUncertain
      ? "지도 파일이 이미 올라갔을 수 있습니다. 화면을 떠나면 같은 파일 요청을 다시 시도할 수 없습니다."
      : "작성 중인 현장 운영 내용이나 저장하지 않은 지도가 있습니다. 페이지를 떠나면 사라집니다."
  );

  const staffAccounts = useMemo(
    () => (state.kind === "ready"
      ? state.accounts.filter((account) => account.role === "STAFF" && account.active)
      : []),
    [state]
  );

  function reload() {
    setReloadTick((tick) => tick + 1);
    window.dispatchEvent(new CustomEvent("eventouch:shell-reload"));
  }

  async function runCommand(
    command: string,
    payload: Record<string, unknown>,
    successMessage: string | ((result: Record<string, unknown>) => string),
    retry?: OperationAttempt
  ) {
    if (busy || commandBusyRef.current) return false;
    const held = pendingOperationRef.current;
    if ((held && (!retry || retry.commandId !== held.commandId)) || otherOperationReceipt) {
      setFailure({ message: "이전 현장 운영 요청의 처리 결과를 먼저 확인하세요." });
      return false;
    }
    // Archived and unauthorized writes never reach the server from here;
    // the server stays authoritative either way.
    if (commandBlocked(command)) return false;
    commandBusyRef.current = true;
    setBusy(true);
    setFailure(null);
    setNotice(null);
    const frozenPayload = retry?.payload ?? JSON.parse(JSON.stringify(payload)) as Record<string, unknown>;
    const fingerprint = retry?.fingerprint ?? `${command}:${JSON.stringify(frozenPayload)}`;
    const commandId = retry?.commandId ?? commandIdCache.current.get(fingerprint) ?? randomCommandId();
    commandIdCache.current.set(fingerprint, commandId);
    const attempt: OperationAttempt = retry ?? { eventId, command, payload: frozenPayload, successMessage: typeof successMessage === "string" ? successMessage : "", fingerprint, commandId };
    const markUnconfirmed = () => {
      pendingOperationRef.current = attempt;
      setPendingOperation(attempt);
      setOperationRecoveryError("처리 결과를 확인하지 못했습니다. 서버 처리 확인 또는 같은 요청 다시 시도를 선택하세요.");
    };
    try {
      const res = await consoleFetch(`/api/events/${encodeURIComponent(attempt.eventId)}/commands`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ commandId, command: attempt.command, payload: attempt.payload }),
      });
      const data = (await res.json().catch(() => null)) as {
        error?: unknown;
        field?: unknown;
        code?: unknown;
      } | null;
      if (activeOperationsEventRef.current !== attempt.eventId) return false;
      if (!res.ok) {
        if (res.status === 409 && attempt.command === "booth.mode-reviewed" &&
            ["BOOTH_MODE_CHANGED", "BOOTH_VISITS_UNAVAILABLE", "BOOTH_VISITS_EXIST", "BOOTH_MODE_UNAVAILABLE"].includes(String(data?.code))) {
          // These guards run only after receipt replay, so the attempt was not committed.
          commandIdCache.current.delete(fingerprint);
          abandonOperatorAttempt(commandId);
          forgetOperatorReceipt(commandId);
          pendingOperationRef.current = null;
          setPendingOperation(null);
          setOperationRecoveryError(null);
          setAbandonOperationConfirm(false);
          setFailure({ message: typeof data?.error === "string" ? data.error : "부스 인증 상태를 다시 확인하세요." });
          reload();
          return false;
        }
        if (res.status === 409 && attempt.command === "booth.save" &&
            typeof attempt.payload.id === "string" && data?.code === "BOOTH_CHANGED") {
          // Only this locked guard proves that even a retried request did not
          // commit. Generic denials after a lost response remain uncertain.
          commandIdCache.current.delete(fingerprint);
          abandonOperatorAttempt(commandId);
          forgetOperatorReceipt(commandId);
          pendingOperationRef.current = null;
          setPendingOperation(null);
          setOperationRecoveryError(null);
          setAbandonOperationConfirm(false);
          setFailure(null);
          const conflict: BoothConflict = { id: attempt.payload.id, latest: null, loading: false, error: null };
          boothConflictRef.current = conflict;
          setBoothConflict(conflict);
          window.requestAnimationFrame(() => document.getElementById("booth-conflict-heading")?.focus());
          return false;
        }
        const deskConflictKind = res.status === 409 && typeof attempt.payload.id === "string" &&
          ((attempt.command === "desk.save" && data?.code === "DESK_CHANGED") ? "edit" :
            (attempt.command === "desk.set-open" && (data?.code === "DESK_OPEN_CHANGED" || data?.code === "DESK_CHANGED" || data?.code === "DESK_INCOMPLETE")) ? "toggle" : null);
        if (deskConflictKind) {
          // These codes are returned only after locked receipt replay. They
          // settle even a lost-response retry; generic denials do not.
          commandIdCache.current.delete(fingerprint);
          abandonOperatorAttempt(commandId);
          forgetOperatorReceipt(commandId);
          pendingOperationRef.current = null;
          setPendingOperation(null);
          setOperationRecoveryError(null);
          setAbandonOperationConfirm(false);
          setFailure(null);
          const conflict: DeskConflict = { kind: deskConflictKind, id: String(attempt.payload.id), latest: null, loading: false, error: null, incomplete: data?.code === "DESK_INCOMPLETE" };
          deskConflictRef.current = conflict;
          setDeskConflict(conflict);
          window.requestAnimationFrame(() => document.getElementById("desk-conflict-heading")?.focus());
          return false;
        }
        const uncertain = Boolean(retry) || res.status >= 500 || [408, 425, 429].includes(res.status);
        if (!uncertain) {
          commandIdCache.current.delete(fingerprint);
          setFailure({
            message: typeof data?.error === "string" ? data.error : "처리하지 못했습니다.",
            field: typeof data?.field === "string" ? data.field : undefined,
          });
                } else {
          markUnconfirmed();
        }
        return false;
      }
      if (!confirmsOperationsCommand(attempt.command, attempt.payload, data)) {
        markUnconfirmed();
        return false;
      }
      commandIdCache.current.delete(fingerprint);
      acknowledgeOperatorReceipt(commandId);
      forgetOperatorReceipt(commandId);
      pendingOperationRef.current = null;
      setPendingOperation(null);
      setOperationRecoveryError(null);
      setAbandonOperationConfirm(false);
      // A message may depend on what the server did (e.g. a prize already handed over).
      setNotice(typeof successMessage === "function" && !retry ? successMessage((data ?? {}) as Record<string, unknown>) : attempt.successMessage || (typeof successMessage === "string" ? successMessage : "처리했습니다."));
      reload();
      return true;
    } catch (error) {
      if (activeOperationsEventRef.current !== attempt.eventId) return false;
      if (!retry && isOrganizationContextBlock(error)) {
        commandIdCache.current.delete(fingerprint);
        setFailure({ message: "현재 조직을 확인한 뒤 다시 시도하세요." });
      } else {
        markUnconfirmed();
      }
      return false;
    } finally {
      commandBusyRef.current = false;
      setBusy(false);
    }
  }

  function finishRecoveredOperation(attempt: OperationAttempt) {
    if (attempt.command === "desk.save") { setDeskDirty(false); setDeskOpen(false); setEditingDesk(null); }
    if (attempt.command === "booth.save") { setBoothDirty(false); setBoothOpen(false); setEditingBooth(null); }
    if (attempt.command === "staff.assign") { setAssignDirty(false); setAssignOpen(false); setAssignPreset(null); }
    if (attempt.command === "booth.map.save") { setMapDraftPoints(null); setMapImageOverride(null); setMapPlacing(""); setMapWarning(null); }
    if (attempt.command === "booth.map.publish") setMapDraftPoints(null);
  }

  async function checkOperation() {
    const attempt = pendingOperationRef.current;
    if (!attempt || attempt.eventId !== activeOperationsEventRef.current || busy || commandBusyRef.current) return;
    commandBusyRef.current = true;
    setCheckingOperation(true);
    setOperationRecoveryError(null);
    try {
      const response = await consoleFetch(`/api/events/${encodeURIComponent(attempt.eventId)}/command-receipts/${encodeURIComponent(attempt.commandId)}`, { cache: "no-store" });
      const data = await response.json().catch(() => null) as { status?: unknown; command?: unknown } | null;
      if (activeOperationsEventRef.current !== attempt.eventId) return;
      if (response.ok && data?.status === "APPLIED" && data.command === attempt.command) {
        commandIdCache.current.delete(attempt.fingerprint);
        acknowledgeOperatorReceipt(attempt.commandId);
        forgetOperatorReceipt(attempt.commandId);
        pendingOperationRef.current = null;
        setPendingOperation(null);
        setAbandonOperationConfirm(false);
        finishRecoveredOperation(attempt);
        setFailure(null);
        setNotice("현장 운영 처리가 서버에 반영된 것을 확인했습니다. 최신 내용을 확인하세요.");
        reload();
      } else {
        setOperationRecoveryError(response.ok && data?.status === "UNCONFIRMED"
          ? "아직 처리 여부를 확인할 수 없습니다. 잠시 후 다시 확인하세요."
          : "처리 결과를 확인하지 못했습니다. 현재 계정과 행사 접근 권한을 확인한 뒤 다시 확인하세요.");
      }
    } catch {
      if (activeOperationsEventRef.current === attempt.eventId) setOperationRecoveryError("서버에 연결하지 못했습니다. 요청은 다시 보내지 않았습니다.");
    } finally {
      commandBusyRef.current = false;
      setCheckingOperation(false);
    }
  }

  async function retryOperation() {
    const attempt = pendingOperationRef.current;
    if (!attempt || checkingOperation || attempt.eventId !== activeOperationsEventRef.current) return;
    if (otherOperationReceipt) { setOperationRecoveryError("다른 현장 운영 요청도 미확인 상태입니다. 공통 처리 결과에서 먼저 확인하세요."); return; }
    setOperationRecoveryError(null);
    if (await runCommand(attempt.command, attempt.payload, attempt.successMessage, attempt)) finishRecoveredOperation(attempt);
  }

  async function readLatestDesk() {
    const conflict = deskConflictRef.current;
    if (!conflict || deskReadRef.current) return;
    const controller = new AbortController();
    deskReadRef.current = controller;
    const timeout = window.setTimeout(() => controller.abort(), 12000);
    const loading = { ...conflict, latest: null, loading: true, error: null };
    deskConflictRef.current = loading;
    setDeskConflict(loading);
    try {
      const response = await consoleFetch(`/api/events/${encodeURIComponent(eventId)}/bootstrap`, { cache: "no-store", signal: controller.signal });
      const data = await response.json() as { state?: { events?: unknown; workspaces?: Record<string, { desks?: unknown }> } };
      const bootstrap = data?.state;
      const event = Array.isArray(bootstrap?.events) && bootstrap.events.some((item) => item && typeof item === "object" && item.id === eventId);
      const desks = bootstrap?.workspaces?.[eventId]?.desks;
      if (!response.ok || !event || !Array.isArray(desks)) throw new Error("invalid response");
      const raw = desks.find((item) => item && typeof item === "object" && item.id === conflict.id) as Record<string, unknown> | undefined;
      if (!raw || !(typeof raw.name === "string" || raw.name === null) ||
          !(typeof raw.action === "string" || raw.action === null) ||
          typeof raw.mode !== "string" || !raw.mode || typeof raw.open !== "boolean") throw new Error("invalid desk");
      if (controller.signal.aborted || activeOperationsEventRef.current !== eventId || deskReadRef.current !== controller) return;
      const latest: Desk = { id: conflict.id, name: raw.name as string | null, action: raw.action as string | null, mode: text(raw.mode), open: raw.open === true };
      const resolved = { ...conflict, latest, loading: false, error: null };
      deskConflictRef.current = resolved;
      setDeskConflict(resolved);
    } catch {
      if (activeOperationsEventRef.current !== eventId || deskReadRef.current !== controller) return;
      const failed = { ...conflict, latest: null, loading: false, error: "최신 데스크를 불러오지 못했습니다. 작성 중인 내용은 그대로 있습니다. 다시 시도하세요." };
      deskConflictRef.current = failed;
      setDeskConflict(failed);
    } finally {
      window.clearTimeout(timeout);
      if (deskReadRef.current === controller) deskReadRef.current = null;
    }
  }

  function resolveDeskConflict() {
    const conflict = deskConflictRef.current;
    if (!conflict?.latest || activeOperationsEventRef.current !== eventId) return;
    const latest = conflict.latest;
    setState((current) => current.kind === "ready" ? { ...current, desks: current.desks.map((desk) => desk.id === latest.id ? latest : desk) } : current);
    if (conflict.kind === "edit") setEditingDesk(latest);
    deskConflictRef.current = null;
    setDeskConflict(null);
    setNotice(conflict.kind === "toggle" ? (conflict.incomplete
      ? "최신 데스크를 확인했습니다. 편집에서 이름·작업 방향·화면 방식을 확인해 주세요."
      : "최신 데스크 상태를 확인했습니다. 가동 상태는 직접 변경해 주세요.") : null);
    window.requestAnimationFrame(() => document.getElementById(conflict.kind === "edit" ? "desk-name" : "ops-desks")?.focus());
  }

  async function readLatestBooth() {
    const conflict = boothConflictRef.current;
    if (!conflict || boothReadRef.current) return;
    const controller = new AbortController();
    boothReadRef.current = controller;
    const timeout = window.setTimeout(() => controller.abort(), 12000);
    const loading = { ...conflict, latest: null, loading: true, error: null };
    boothConflictRef.current = loading;
    setBoothConflict(loading);
    try {
      const response = await consoleFetch(`/api/events/${encodeURIComponent(eventId)}/bootstrap`, { cache: "no-store", signal: controller.signal });
      const data = await response.json() as { state?: { events?: unknown; workspaces?: Record<string, { booths?: unknown }> } };
      const bootstrap = data?.state;
      const event = Array.isArray(bootstrap?.events) && bootstrap.events.some((item) => item && typeof item === "object" && item.id === eventId);
      const booths = bootstrap?.workspaces?.[eventId]?.booths;
      if (!response.ok || !event || !Array.isArray(booths)) throw new Error("invalid response");
      const raw = booths.find((item) => item && typeof item === "object" && item.id === conflict.id) as Record<string, unknown> | undefined;
      if (!raw || [raw.name, raw.zone, raw.status, raw.startsAt, raw.endsAt].some((value) => typeof value !== "string") ||
          ![raw.capacity, raw.limit, raw.used].every((value) => typeof value === "number" && Number.isFinite(value))) throw new Error("invalid booth");
      if (controller.signal.aborted || activeOperationsEventRef.current !== eventId || boothReadRef.current !== controller) return;
      const latest: Booth = { id: conflict.id, name: text(raw.name), zone: text(raw.zone), status: text(raw.status),
        capacity: Number(raw.capacity), limit: Number(raw.limit), used: Number(raw.used), startsAt: text(raw.startsAt), endsAt: text(raw.endsAt),
        ticketKind: raw.ticketKind === "INCREASE" || raw.ticketKind === "DECREASE" ? raw.ticketKind : "NONE",
        ticketQty: Math.min(99, Math.max(1, Math.trunc(Number(raw.ticketQty)) || 1)), stampImageId: stampImageIdOf(raw.stampImage),
        authMode: raw.authMode === "SELF" || raw.authMode === "STAFF" ? raw.authMode : "" };
      const resolved = { ...conflict, latest, loading: false, error: null };
      boothConflictRef.current = resolved;
      setBoothConflict(resolved);
    } catch {
      if (activeOperationsEventRef.current !== eventId || boothReadRef.current !== controller) return;
      const failed = { ...conflict, latest: null, loading: false, error: "최신 부스를 불러오지 못했습니다. 작성 중인 내용은 그대로 있습니다. 다시 시도하세요." };
      boothConflictRef.current = failed;
      setBoothConflict(failed);
    } finally {
      window.clearTimeout(timeout);
      if (boothReadRef.current === controller) boothReadRef.current = null;
    }
  }

  function resolveBoothConflict() {
    const latest = boothConflictRef.current?.latest;
    if (!latest || activeOperationsEventRef.current !== eventId) return;
    setState((current) => current.kind === "ready" ? { ...current, booths: current.booths.map((booth) => booth.id === latest.id ? latest : booth) } : current);
    setEditingBooth(latest);
    boothConflictRef.current = null;
    setBoothConflict(null);
    window.requestAnimationFrame(() => document.getElementById("booth-name")?.focus());
  }

  async function saveBoothMapDraft() {
    if (mapUploadUncertain || mapUploading) return;
    const image = mapImageOverride ?? boothMap.draft?.image ?? null;
    if (!image) {
      setFailure({ message: "배치도 이미지를 먼저 올리세요." });
      return;
    }
    const ok = await runCommand(
      "booth.map.save",
      {
        expectedDraftVersion: boothMap.draft?.version ?? 0,
        fileId: image.fileId,
        points: mapPoints,
      },
      "부스 지도 초안을 저장했습니다."
    );
    if (ok) {
      setMapDraftPoints(null);
      setMapImageOverride(null);
      setMapPlacing("");
      setMapWarning(null);
    }
  }

  async function publishBoothMap() {
    if (mapUploadUncertain || mapUploading) return;
    const ok = await runCommand(
      "booth.map.publish",
      { expectedDraftVersion: boothMap.draft?.version ?? 0 },
      "부스 지도를 게시했습니다. 참가자 화면에 보입니다."
    );
    if (ok) setMapDraftPoints(null);
  }

  function requestUnpublishBoothMap() {
    setMapUnpublishPending(true);
  }

  async function confirmUnpublishBoothMap() {
    if (!mapUnpublishPending || mapUploadUncertain || mapUploading) return;
    await runCommand(
      "booth.map.unpublish",
      { expectedPublishedVersion: boothMap.published?.version ?? 0 },
      "부스 지도를 내렸습니다."
    );
    setMapUnpublishPending(false);
  }

  function requestStampMode(mode: "SELF" | "STAFF") {
    if (!stampMode || visitsCount === null || mode === stampMode) return;
    setStampModePending({ mode, expectedMode: stampMode });
  }

  async function confirmStampMode() {
    const review = stampModePending;
    if (review === null) return;
    await runCommand("booth.mode-reviewed", { ...review, acknowledge: true }, "부스 인증 방식을 바꿨습니다.");
    setStampModePending(null);
  }

  const receiveLink = receiveHref ? <ProductLink variant="ghost" href={receiveHref}>← 접수 화면으로</ProductLink> : undefined;
  if (state.kind === "loading") {
    return (
      <ConsolePage pageId={pageId} headerActions={receiveLink} eventId={eventId}>
        <ConsoleStatePanel kind="loading" shape="list" message="현장 운영 정보를 불러오고 있습니다." />
      </ConsolePage>
    );
  }
  if (state.kind === "failed") {
    return (
      <ConsolePage pageId={pageId} headerActions={receiveLink} eventId={eventId}>
        <ConsoleStatePanel kind="failed" message={state.message} reason={state.reason} onRetry={() => setReloadTick((tick) => tick + 1)} />
      </ConsolePage>
    );
  }
  const { desks, booths, assignments, accounts, stampEnabled } = state;
  // 보관된 행사는 서버가 모든 쓰기를 거부하므로 쓰기 affordance를 미리
  // 잠그고 이유를 밝힌다. 조회·기록 확인은 그대로 둔다.
  const archived = state.stage === "ARCHIVED";
  const archivedReason = "보관된 행사는 읽기 전용입니다";
  // Write gates mirror the server scope map per section: desks and staff
  // assignment are onsite, booths/map/mode are booth (the venue-display picker moved
  // to 현장 모드). Archived events reject every command server-side,
  // and STAFF console writes 403 server-side (their staff work routes are
  // separate and unaffected). Reads, placement previews and downloads keep
  // working. Neither gate invents access; the server re-checks every command.
  const capabilities = { role: state.role, userId: state.userId, memberships: state.memberships, eventId };
  const canWriteOnsite = canWriteEvent(capabilities, "desk.save");
  const canWriteBooth = canWriteEvent(capabilities, "booth.save");
  const operationLocked = Boolean(pendingOperation) || otherOperationReceipt || busy || checkingOperation;
  const operationLockReason = pendingOperation || otherOperationReceipt ? "이전 현장 운영 요청의 처리 결과를 먼저 확인하세요" : "현장 운영 요청을 처리 중입니다";
  const onsiteBlocked = archived || !canWriteOnsite || operationLocked;
  const onsiteNoWriteReason = operationLocked ? operationLockReason : archived
    ? archivedReason
    : "현장 운영을 변경할 운영 권한이 없습니다";
  const boothBlocked = archived || !canWriteBooth || operationLocked;
  const boothNoWriteReason = operationLocked ? operationLockReason : archived
    ? archivedReason
    : "부스·스탬프 지도를 변경할 부스 권한이 없습니다. 필요하면 담당 행사 운영자에게 요청하세요.";
  const mapControlsBlocked = boothBlocked || mapUploadUncertain || mapUploading;
  // Per-command guard for the shared writer: the button gates above already
  // prevent the call, this only mirrors the same scope map. Called after
  // render, so the render-scope gates it closes over are initialized.
  function commandBlocked(command: string): boolean {
    if (archived) return true;
    return !canWriteEvent(capabilities, command);
  }

  function operationRecovery(): ReactNode {
    if (!pendingOperation) return null;
    return <section className={styles.recovery} aria-labelledby="operations-recovery-heading">
      <h2 id="operations-recovery-heading" className={styles.conflictTitle}>현장 운영 처리 확인 필요</h2>
      <p>이전 요청이 반영됐을 수 있습니다. 서버 확인은 요청을 다시 보내지 않습니다.</p>
      {commandBlocked(pendingOperation.command) ? <p>현재 권한으로 같은 요청을 다시 보낼 수 없습니다. 서버 처리 확인이나 담당자 확인을 이용하세요.</p> : null}
      {operationRecoveryError ? <p role="alert">{operationRecoveryError}</p> : null}
      <div className={styles.recoveryActions}>
        <ProductButton type="button" className="button button-secondary" disabled={busy || checkingOperation || abandonOperationConfirm} onClick={() => void checkOperation()}>{checkingOperation ? "확인 중…" : "서버 처리 확인"}</ProductButton>
        <ProductButton type="button" className="button button-secondary" disabled={busy || checkingOperation || abandonOperationConfirm || commandBlocked(pendingOperation.command)} onClick={() => void retryOperation()}>같은 요청 다시 시도</ProductButton>
        <ProductButton type="button" className="button button-secondary" disabled={busy || checkingOperation || abandonOperationConfirm} onClick={() => setAbandonOperationConfirm(true)}>확인 전 그만두기</ProductButton>
      </div>
      {abandonOperationConfirm ? <ConsoleConfirm
        summary="이미 반영된 처리는 취소되지 않습니다. 확인을 그만두고 최신 현장 운영 내용을 확인할까요?"
        confirmLabel="확인 그만두기"
        onConfirm={() => {
          const attempt = pendingOperationRef.current;
          if (!attempt) return;
          commandIdCache.current.delete(attempt.fingerprint);
          abandonOperatorAttempt(attempt.commandId);
          forgetOperatorReceipt(attempt.commandId);
          pendingOperationRef.current = null;
          setPendingOperation(null);
          setOperationRecoveryError(null);
          setAbandonOperationConfirm(false);
          setFailure({ message: "이전 처리가 반영됐을 수 있습니다. 최신 현장 운영 내용을 확인한 뒤 다시 진행하세요." });
        }}
        onCancel={() => setAbandonOperationConfirm(false)}
      /> : null}
    </section>;
  }
  const accountName = new Map(accounts.map((account) => [account.id, account.name]));
  const deskName = new Map(desks.map((desk) => [desk.id, desk.name]));
  const boothName = new Map(booths.map((booth) => [booth.id, booth.name]));

  const stampMode = state.stampMode;
  const visitsCount = state.visitsCount;
  const boothMap = state.boothMap;
  // Same-day sections state their status in the description slot; the
  // before-the-day presets state theirs in the folded summary instead, the
  // always-visible keyboard-operable reading point for those rows.
  // Counts reuse the loaded rows; an empty roster stays quiet and lets the
  // section's existing guidance speak instead.
  const deskOpenCount = desks.filter((desk) => desk.open).length;
  const boothOpenCount = booths.filter((booth) => booth.status === "OPEN").length;
  const modeValueLabel = stampMode === "SELF" ? "참가자 셀프 스캔" : stampMode === "STAFF" ? "스태프 확인" : "확인 필요";
  const boothMapHasUnpublishedDraft = Boolean(boothMap.draft) && !mapMatchesPublished(boothMap);
  const mapStatusText = boothMap.published
    ? (boothMapHasUnpublishedDraft
        ? "게시 중 · 새 초안 미게시"
        : `게시 중 · v${boothMap.published.version} ${boothMap.published.points.length}개 위치`)
    : boothMap.draft
      ? "초안만 있음 · 미게시"
      : "미게시";
  const boothSummary = stampEnabled && booths.length
    ? `운영 ${boothOpenCount} / 전체 ${booths.length}`
    : stampEnabled
      ? "등록된 부스 없음"
      : "부스 인증 기능 꺼짐";
  // Who is on duty at a place, as the loaded accounts name them.
  const staffAt = (type: "DESK" | "BOOTH", targetId: string): Staffer[] => assignments
    .filter((assignment) => assignment.type === type && assignment.targetId === targetId)
    .map((assignment) => ({ assignmentId: assignment.id, accountId: assignment.accountId, name: accountName.get(assignment.accountId) ?? "알 수 없는 계정" }));
  const staffLabel = (list: Staffer[]) => (list.length ? `담당 ${list.map((person) => person.name).join(", ")}` : "");
  const selectedDesks = desks.filter((desk) => selectedDeskIds.includes(desk.id));
  const deskDeleteConfirm = deskDeletePending ? (
    <ConsoleConfirm
      summary={`${deskDeletePending.length === 1 ? `${deskDeletePending[0].name || "데스크"}를` : `데스크 ${deskDeletePending.length}곳을`} 삭제할까요? 출입 기록과 참가자 상태는 그대로 남습니다. 삭제한 데스크로는 더 이상 입장·퇴장을 처리할 수 없고, 담당 스태프 배정과 기다리는 도착은 정리됩니다.`}
      confirmLabel="삭제"
      busy={busy}
      tone="danger"
      presentation="dialog"
      onConfirm={() => {
        const targets = deskDeletePending;
        setDeskDeletePending(null);
        setDetail(null);
        void runCommand(
          "desk.delete",
          { ids: targets.map((desk) => desk.id),
            expectedDesks: targets.map((desk) => ({ id: desk.id, name: desk.name, action: desk.action, mode: desk.mode, open: desk.open })) },
          targets.length === 1 ? `${targets[0].name || "데스크"}를 삭제했습니다.` : `데스크 ${targets.length}곳을 삭제했습니다.`
        ).then((ok) => { if (ok) { setSelectedDeskIds([]); setSelectMode(false); } });
      }}
      onCancel={() => setDeskDeletePending(null)}
    />
  ) : null;
  const boothDeleteConfirm = boothDeletePending ? (
    <ConsoleConfirm
      summary={`“${boothDeletePending.name || "이름 없는 부스"}”을(를) 삭제할까요? 참가자 휴대폰의 스탬프판과 부스 지도에서도 사라집니다.${boothDeletePending.used ? ` 이미 받은 인증 ${boothDeletePending.used}회 기록과 경품은 그대로 남습니다.` : ""}${state.kind === "ready" && state.stampGoal && state.stampGoal.count > booths.length - 1 ? ` 완주 기준이 ${state.stampGoal.count}곳이라 남은 부스로는 완주할 수 없습니다. 삭제한 뒤 완주 기준을 낮춰 주세요.` : ""}`}
      confirmLabel="삭제"
      busy={busy}
      tone="danger"
      presentation="dialog"
      onConfirm={() => {
        const booth = boothDeletePending;
        setBoothDeletePending(null);
        setDetail(null);
        void runCommand("booth.delete", { id: booth.id, expectedName: booth.name }, `“${booth.name || "부스"}”을(를) 삭제했습니다.`);
      }}
      onCancel={() => setBoothDeletePending(null)}
    />
  ) : null;
  const deskStopConfirm = deskStopPending ? (
    <ConsoleConfirm
      summary={`${deskStopPending.name || "데스크"}를 중지할까요? 중지하면 이 데스크로 입장·퇴장을 처리할 수 없습니다.`}
      confirmLabel="가동 중지"
      busy={busy}
      onConfirm={() => {
        const desk = deskStopPending;
        setDeskStopPending(null);
        void runCommand(
          "desk.set-open",
          { id: desk.id, open: false, expectedOpen: desk.open,
            expectedDesk: { name: desk.name, action: desk.action, mode: desk.mode, open: desk.open } },
          `${desk.name || "데스크"}를 중지했습니다.`
        );
      }}
      onCancel={() => setDeskStopPending(null)}
    />
  ) : null;
  // A preset holding unsaved work or a pending confirmation stays open even
  // when folded: the folded summary already names the state, but the
  // recovery action lives in the body.
  const modeNeedsAttention = stampModePending !== null || stampMode === null || visitsCount === null;
  const mapNeedsAttention =
    mapDraftPoints !== null || mapImageOverride !== null || mapUploading || mapUnpublishPending;

  const mapPoints = mapDraftPoints ?? boothMap.draft?.points ?? [];
  const pointFor = (boothId: string) => mapPoints.find((point) => point.boothId === boothId) ?? null;

  function commitMapPoint(boothId: string, x: number, y: number) {
    const next = mapPoints.filter((point) => point.boothId !== boothId);
    next.push({ boothId, x, y });
    setMapDraftPoints(next);
    setMapPlacing("");
    setMapInputErrors({});
    setMapPlacedNotice(placementMessage(boothName.get(boothId) ?? "부스", { x, y }));
  }
  function toggleMapPlacing(boothId: string, opener: HTMLButtonElement) {
    if (mapPlacing === boothId) {
      setMapPlacing("");
      opener.focus();
      return;
    }
    const point = pointFor(boothId);
    mapOpenerRef.current = opener;
    setMapInput({ x: point ? String(percentText(point.x)) : "", y: point ? String(percentText(point.y)) : "" });
    setMapInputErrors({});
    setMapPlacedNotice("");
    setMapPlacing(boothId);
  }
  function applyMapInput() {
    if (!mapPlacing || mapControlsBlocked || busy) return;
    const x = parseMapPercent(mapInput.x, "x");
    const y = parseMapPercent(mapInput.y, "y");
    if (!x.ok || !y.ok) {
      setMapInputErrors({ ...(x.ok ? {} : { x: x.message }), ...(y.ok ? {} : { y: y.message }) });
      (x.ok ? mapInputRefs.current.y : mapInputRefs.current.x)?.focus();
      return;
    }
    commitMapPoint(mapPlacing, x.value, y.value);
    mapOpenerRef.current?.focus();
  }

  // Booth-map draft edits stay local until 저장; mapDraftPoints holds the
  // working set, and each placement is normalized to 0..1 so the published
  // map scales to any board size.
  async function uploadMapImage(file: File) {
    if (boothBlocked || mapUploadGateRef.current) return;
    if (mapUploadRef.current && mapUploadRef.current.file !== file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      setFailure({ message: "배치도는 PNG·JPG·WebP 이미지를 사용하세요." });
      return;
    }
    // A phone or plan export is usually bigger than the 600KB limit: shrink it here instead of refusing.
    // A retry of an unconfirmed upload already holds the shrunk file and keeps it untouched.
    let source = file;
    let shrunk = false;
    if (!mapUploadRef.current) {
      mapUploadGateRef.current = true;
      setMapUploading(true);
      const fitted = await fitImage(file);
      mapUploadGateRef.current = false;
      setMapUploading(false);
      if ("error" in fitted) {
        setFailure({ message: fitted.error });
        return;
      }
      source = fitted.file;
      shrunk = fitted.file !== file;
    }
    const attempt = mapUploadRef.current ?? { eventId, file: source, commandId: randomCommandId(), uncertain: false };
    mapUploadRef.current = attempt;
    mapUploadGateRef.current = true;
    setMapUploading(true);
    setFailure(null);
    setMapUploadError(null);
    try {
      const res = await consoleFetch(
        `/api/events/${encodeURIComponent(attempt.eventId)}/files?name=${encodeURIComponent(attempt.file.name)}&commandId=${encodeURIComponent(attempt.commandId)}`,
        { method: "POST", headers: { "content-type": attempt.file.type }, body: attempt.file }
      );
      const data = (await res.json().catch(() => null)) as {
        file?: { fileId?: unknown; name?: unknown; type?: unknown; size?: unknown; width?: unknown; height?: unknown };
        error?: unknown;
      } | null;
      if (activeOperationsEventRef.current !== attempt.eventId) return;
      const fileId = typeof data?.file?.fileId === "string" ? data.file.fileId : "";
      const width = Number(data?.file?.width);
      const height = Number(data?.file?.height);
      if (!res.ok || !/^[A-Za-z0-9_-]{1,160}$/.test(fileId) || data?.file?.name !== attempt.file.name ||
          data?.file?.type !== attempt.file.type || data?.file?.size !== attempt.file.size ||
          !Number.isInteger(width) || width < 1 || !Number.isInteger(height) || height < 1) {
        const definitive = !attempt.uncertain && !res.ok && res.status >= 400 && res.status < 500 && ![408, 425, 429].includes(res.status);
        if (definitive) {
          mapUploadRef.current = null;
          setFailure({ message: typeof data?.error === "string" ? data.error : "배치도를 올리지 못했습니다." });
        } else {
          attempt.uncertain = true;
          setMapUploadUncertain(true);
          setMapUploadError("업로드 결과를 확인하지 못했습니다. 같은 파일 요청을 다시 시도하세요.");
        }
        return;
      }
      mapUploadRef.current = null;
      setMapUploadUncertain(false);
      setMapUploadAbandonConfirm(false);
      if (shrunk) setNotice("배치도를 자동으로 줄여 올렸습니다.");
      const previousImage = mapImageOverride ?? boothMap.draft?.image ?? null;
      if (previousImage && previousImage.fileId !== fileId && mapPoints.length) {
        // The server refuses an image swap with leftover points; clear them
        // here so the operator learns before the save round-trip.
        setMapDraftPoints([]);
        setMapWarning("배치도를 교체했습니다. 부스 위치를 다시 지정한 뒤 저장하세요.");
        setMapImageOverride({
          fileId,
          name: typeof data?.file?.name === "string" ? data.file.name : attempt.file.name,
          width,
          height,
        });
        return;
      }
      setMapImageOverride({
        fileId,
        name: typeof data?.file?.name === "string" ? data.file.name : attempt.file.name,
        width,
        height,
      });
    } catch (error) {
      if (activeOperationsEventRef.current !== attempt.eventId) return;
      if (!attempt.uncertain && isOrganizationContextBlock(error)) {
        mapUploadRef.current = null;
        setFailure({ message: "현재 조직을 확인한 뒤 다시 시도하세요." });
      } else {
        attempt.uncertain = true;
        setMapUploadUncertain(true);
        setMapUploadError("업로드 결과를 확인하지 못했습니다. 같은 파일 요청을 다시 시도하세요.");
      }
    } finally {
      mapUploadGateRef.current = false;
      if (activeOperationsEventRef.current === attempt.eventId) setMapUploading(false);
    }
  }

  return (
    <ConsolePage
      pageId={pageId}
      eventId={eventId}
      eventName={state.eventName || undefined}
      headerActions={receiveLink}
      feedback={(
        <>
          {state.stage === "ARCHIVED" ? (
            <ConsoleFeedback kind="warning">
              보관된 행사는 읽기 전용입니다. 이 화면은 볼 수 있지만 추가·변경·게시할 수 없습니다.
            </ConsoleFeedback>
          ) : !canWriteOnsite && !canWriteBooth ? (
            <ConsoleFeedback kind="warning">
              현장 운영을 변경할 운영 권한이 없습니다. 현황 조회는 그대로 볼 수 있습니다.
            </ConsoleFeedback>
          ) : null}
          {!boothsView && canWriteBooth && !canWriteOnsite ? (
            <ConsoleFeedback kind="warning">
              데스크 변경은 현장 운영 권한이 없습니다.
              {stampEnabled ? <> 부스는 <ProductLink className={styles.inlineLink} href={`/console/events/${encodeURIComponent(eventId)}/booths`}>부스 이용 인증형</ProductLink>에서 변경할 수 있습니다.</> : null}
            </ConsoleFeedback>
          ) : null}
          {boothsView && modeHint && stampMode !== null && stampMode !== modeHint ? (
            <ConsoleFeedback kind="info">
              지금은 {modeHint === "SELF" ? "스탭 인증형" : "부스 이용 인증형"}으로 운영 중입니다. 스탬프 투어는 한 번에 한 방식만 진행할 수 있습니다.
              {" "}방식은 아래 「부스 인증 방식」에서 바꿀 수 있고, 진행 중인 방식의 화면은 <ProductLink className={styles.inlineLink} href={consolePageHref(modeHint === "SELF" ? "boothsStaff" : "booths", eventId) ?? ""}>{CONSOLE_PAGES[modeHint === "SELF" ? "boothsStaff" : "booths"].label}</ProductLink>입니다.
            </ConsoleFeedback>
          ) : null}
          {boothsView && canWriteOnsite && !canWriteBooth ? (
            <ConsoleFeedback kind="warning">
              부스·스탬프 지도 변경은 부스 권한이 없습니다. 현황 조회는 그대로 볼 수 있습니다.
            </ConsoleFeedback>
          ) : null}
          {failure && !(deskOpen || boothOpen || assignOpen) ? (
            <ConsoleFeedback kind="error">{failure.message}</ConsoleFeedback>
          ) : null}
          {notice ? <ConsoleFeedback kind="success">{notice}</ConsoleFeedback> : null}
          {assignHandoffNotice ? <ConsoleFeedback kind="warning">{assignHandoffNotice}</ConsoleFeedback> : null}
        </>
      )}
    >

      {pendingOperation && !((deskOpen && pendingOperation.command === "desk.save") || (boothOpen && pendingOperation.command === "booth.save") || (assignOpen && pendingOperation.command === "staff.assign")) ? operationRecovery() : null}
      {otherOperationReceipt ? <ConsoleFeedback kind="warning">이전 현장 운영 요청의 처리 결과를 화면 위에서 먼저 확인하세요. 서버 확인은 요청을 다시 보내지 않습니다.</ConsoleFeedback> : null}

      {liveBoard ? (
        <ConsoleSection
          headingId="ops-board"
          title="데스크 보드"
          description={!state.deskStats.available
            ? "출입 기록을 확인할 수 없어 처리 수를 표시하지 않습니다."
            : desks.length
              ? `${deskOpenCount} / ${desks.length} 가동`
              : undefined}
          className={styles.anchorSection}
        >
          {desks.length ? (
            <ul className={styles.deskBoard}>
              {desks.map((desk) => {
                const deskIncomplete = !desk.name?.trim() || !["IN", "OUT"].includes(desk.action || "") || !["desk", "kiosk", "tablet"].includes(desk.mode);
                const deskStaff = staffAt("DESK", desk.id);
                const deskLabel = desk.name || "이름 확인이 필요한 데스크";
                const toggleBlocked = busy || onsiteBlocked || Boolean(deskConflict) || (!desk.open && deskIncomplete);
                const tally = state.deskStats.available ? state.deskStats.byDesk[desk.id] ?? { count: 0, lastAt: null } : null;
                return (
                  <DeskCard
                    key={desk.id}
                    name={desk.name || "이름 확인 필요"}
                    note={deskIncomplete ? "정보 확인 필요" : desk.action === "OUT" ? "퇴장" : null}
                    tone={deskIncomplete ? "warn" : desk.open ? "on" : "off"}
                    dim={!desk.open}
                    count={tally ? tally.count : null}
                    last={tally ? processedAgo(tally.lastAt, nowMs) : null}
                    staff={deskStaff}
                    onOpen={() => setDetail({ type: "DESK", id: desk.id })}
                    poster={desk.action === "IN" && !deskIncomplete ? (
                      <DeskPoster eventName={state.eventName} slug={state.eventSlug} deskId={desk.id} deskName={desk.name || "입장 데스크"} nametag={desk.nametag !== false} publicBase={publicBase}
                        trigger={(open) => <ProductButton type="button" variant="ghost" className={styles.posterButton} aria-label={`${deskLabel} 안내판 인쇄`} onClick={open}>안내판 인쇄</ProductButton>} />
                    ) : null}
                    control={(
                      <RunSwitch
                        name={deskLabel}
                        on={desk.open}
                        disabled={toggleBlocked}
                        reason={onsiteBlocked ? onsiteNoWriteReason : !desk.open && deskIncomplete ? "이름과 방향·화면 방식을 먼저 확인하세요" : undefined}
                        onToggle={() => {
                          if (desk.open) { setDeskStopOrigin("board"); setDeskStopPending(desk); return; }
                          confirmAction.ask({ summary: `“${desk.name || "데스크"}”을(를) 가동할까요? 이 데스크로 ${desk.action === "OUT" ? "퇴장" : "입장"}을 처리할 수 있습니다.`, confirmLabel: "데스크 가동", run: () => {
                                void runCommand("desk.set-open", { id: desk.id, open: true, expectedOpen: desk.open, expectedDesk: { name: desk.name, action: desk.action, mode: desk.mode, open: desk.open } }, `${desk.name || "데스크"}를 가동했습니다.`);
                              } });
                        }}
                      />
                    )}
                  />
                );
              })}
            </ul>
          ) : (
            <ConsoleEmptyState title="등록된 데스크가 없습니다" description="아래 설정 2단계에서 데스크를 만드세요." />
          )}
          {deskStopOrigin === "board" ? deskStopConfirm : null}
        </ConsoleSection>
      ) : null}

      {/* A modal never goes inside SetupFold: during LIVE its fold is closed and the dialog would be invisible. */}
      {confirmAction.dialog}
      {deskDeleteConfirm}
      {boothDeleteConfirm}

      <SetupFold
        live={liveBoard}
        open={setupOpen}
        onToggle={setSetupOpen}
        remaining={desks.some((desk) => desk.open && desk.action === "IN") ? 0 : 1}
      >
      <div className={styles.steps}>
          {!boothsView ? (<>
          <ConsoleSection
            headingId="ops-desks"
            title="입장 데스크 만들기"
            heading="rule"
            description={<StepPill n={1} tone={desks.length ? "ok" : "todo"}>{desks.length ? `완료 · 데스크 ${desks.length}곳${deskOpenCount === desks.length ? "" : ` (가동 ${deskOpenCount}곳)`}` : "데스크를 만드세요"}</StepPill>}
            className={`${styles.anchorSection} ${styles.stepSection}${desks.length ? "" : ` ${styles.stepAmber}`}`}
            action={(
              <>
                <ProductButton
                  type="button"
                  variant={desks.length ? "ghost" : "primary"}
                  disabled={onsiteBlocked || Boolean(deskConflict)}
                  title={onsiteBlocked ? onsiteNoWriteReason : undefined}
                  onClick={() => { setEditingDesk(null); setDeskOpen(true); setFailure(null); }}
                >
                  데스크 추가
                </ProductButton>
              </>
            )}
          >
            {deskConflict?.kind === "toggle" ? <section className={styles.deskConflict} aria-labelledby="desk-conflict-heading">
          <h3 id="desk-conflict-heading" className={styles.conflictTitle} tabIndex={-1}>{deskConflict.incomplete ? "데스크 정보를 확인해야 합니다" : "다른 작업에서 데스크 상태가 변경됐습니다"}</h3>
          <p>{deskConflict.incomplete ? "가동 요청은 반영되지 않았습니다. 최신 데스크를 확인하고 편집에서 이름·작업 방향·화면 방식을 확인해 주세요." : "이번 요청은 반영되지 않았습니다. 최신 상태를 확인한 뒤 직접 가동하거나 중지해 주세요."}</p>
          {deskConflict.error ? <p role="alert">{deskConflict.error}</p> : null}
          {deskConflict.latest ? <>
            <p>최신 상태: <strong>{deskConflict.latest.name || "이름 확인 필요"} · {DESK_ACTION_LABEL[deskConflict.latest.action || ""] || "방향 확인 필요"} · {deskConflict.latest.mode === "tablet" ? "태블릿" : deskConflict.latest.mode === "kiosk" ? "키오스크" : deskConflict.latest.mode === "desk" ? "데스크" : "화면 방식 확인 필요"} · {deskConflict.latest.open ? "가동 설정" : "중지됨"}</strong></p>
            <ProductButton type="button" className="button button-secondary" onClick={resolveDeskConflict} disabled={operationLocked}>최신 상태 적용</ProductButton>
          </> : <ProductButton type="button" className="button button-secondary" onClick={() => void readLatestDesk()} disabled={deskConflict.loading || operationLocked}>{deskConflict.loading ? "최신 상태 확인 중…" : "최신 데스크 확인"}</ProductButton>}
        </section> : null}
            {desks.length ? (
              <ul className={styles.locations}>
                {desks.map((desk) => {
                  const deskIncomplete = !desk.name?.trim() || !["IN", "OUT"].includes(desk.action || "") || !["desk", "kiosk", "tablet"].includes(desk.mode);
                  const deskStaff = staffAt("DESK", desk.id);
                  const deskLabel = desk.name || "이름 확인이 필요한 데스크";
                  const toggleBlocked = busy || onsiteBlocked || Boolean(deskConflict) || (!desk.open && deskIncomplete);
                  return (
                    <LocationRow
                      key={desk.id}
                      name={desk.name || "이름 확인 필요"}
                      sub={`${DESK_ACTION_LABEL[desk.action || ""] ?? "방향 확인 필요"}${desk.mode === "tablet" ? " · 태블릿" : desk.mode === "kiosk" ? " · 키오스크" : desk.mode === "desk" ? "" : " · 화면 방식 확인 필요"} · ${desk.open ? "가동 중" : "중지됨"}`}
                      staff={deskStaff}
                      staffSummary={staffLabel(deskStaff)}
                      warning={deskIncomplete ? "정보 확인 필요" : null}
                      dim={!desk.open}
                      kind={desk.mode === "tablet" ? "tablet" : "desk"}
                      tone={deskIncomplete ? "warn" : desk.open ? "on" : "off"}
                      openLabel="상세"
                      onOpen={() => setDetail({ type: "DESK", id: desk.id })}
                      control={(
                        <span className={selectMode ? styles.deskRowSelect : styles.deskRowActions}>
                          {!selectMode ? <>
                            <ProductButton type="button" variant="ghost" disabled={busy || onsiteBlocked} title={onsiteBlocked ? onsiteNoWriteReason : undefined} aria-label={`${deskLabel} 편집`}
                              onClick={() => { setEditingDesk(desk); setDeskOpen(true); setFailure(null); }}>편집</ProductButton>
                            <ProductButton type="button" variant="destructive" disabled={busy || onsiteBlocked || Boolean(deskConflict)} title={onsiteBlocked ? onsiteNoWriteReason : undefined} aria-label={`${deskLabel} 삭제`}
                              onClick={() => setDeskDeletePending([desk])}>삭제</ProductButton>
                          </> : null}
                          {selectMode ? (
                            <label className={styles.deskSelect}>
                              <input type="checkbox" checked={selectedDeskIds.includes(desk.id)} disabled={busy || onsiteBlocked}
                                onChange={(event) => setSelectedDeskIds((current) => event.target.checked ? [...current, desk.id] : current.filter((id) => id !== desk.id))} />
                              <span>선택</span>
                              <span className="sr-only"> {deskLabel}</span>
                            </label>
                          ) : null}
                          <RunSwitch
                            name={deskLabel}
                            on={desk.open}
                            disabled={toggleBlocked}
                            reason={onsiteBlocked ? onsiteNoWriteReason : !desk.open && deskIncomplete ? "이름과 방향·화면 방식을 먼저 확인하세요" : undefined}
                            onToggle={() => {
                              if (desk.open) { setDeskStopOrigin("list"); setDeskStopPending(desk); return; }
                              confirmAction.ask({ summary: `“${desk.name || "데스크"}”을(를) 가동할까요? 이 데스크로 ${desk.action === "OUT" ? "퇴장" : "입장"}을 처리할 수 있습니다.`, confirmLabel: "데스크 가동", run: () => {
                                void runCommand("desk.set-open", { id: desk.id, open: true, expectedOpen: desk.open, expectedDesk: { name: desk.name, action: desk.action, mode: desk.mode, open: desk.open } }, `${desk.name || "데스크"}를 가동했습니다.`);
                              } });
                            }}
                          />
                        </span>
                      )}
                    />
                  );
                })}
              </ul>
            ) : (
              <ConsoleEmptyState title="등록된 데스크가 없습니다" description="진행 중으로 바꾸려면 가동 중인 입장 데스크가 하나 필요합니다." />
            )}
            {desks.length ? (
              <div className={styles.deskTools}>
                {selectMode ? (
                  <>
                    <span className={styles.deskToolsCount} role="status">{selectedDesks.length}개 선택됨</span>
                    <ProductButton type="button" variant="ghost" disabled={busy || onsiteBlocked || Boolean(deskConflict) || !selectedDesks.length} title={onsiteBlocked ? onsiteNoWriteReason : undefined}
                      onClick={() => setDeskDeletePending(selectedDesks)}>
                      선택 삭제
                    </ProductButton>
                    <ProductButton type="button" variant="ghost" disabled={busy} onClick={() => { setSelectMode(false); setSelectedDeskIds([]); }}>취소</ProductButton>
                  </>
                ) : (
                  <>
                    <ProductButton type="button" variant="ghost" disabled={busy || onsiteBlocked} title={onsiteBlocked ? onsiteNoWriteReason : undefined}
                      onClick={() => setSelectMode(true)}>
                      여러 개 선택
                    </ProductButton>
                    <ProductButton type="button" variant="ghost" disabled={busy || onsiteBlocked} title={onsiteBlocked ? onsiteNoWriteReason : undefined}
                      onClick={() => { setFailure(null); setImportOpen(true); }}>
                      출입 기록 파일로 등록
                    </ProductButton>
                  </>
                )}
              </div>
            ) : null}
            {liveBoard && deskStopOrigin === "board" ? null : deskStopConfirm}
          </ConsoleSection>

          <ConsoleSection
            headingId="ops-scan"
            title="입장 처리"
            heading="rule"
            description={<StepPill n={2} tone="day">당일</StepPill>}
            className={`${styles.anchorSection} ${styles.stepSection}`}
          >
            <div className={styles.scanStep}>
              <div className={styles.scanCopy}>
                <ol className={styles.scanList}>
                  <li><b>이 기기</b>: 위쪽 &lsquo;접수 화면으로&rsquo;를 눌러 데스크를 열고 처리합니다.</li>
                  <li>USB 스캐너나 카메라로 티켓 QR을 찍거나, 명단에서 찾아 처리합니다.</li>
                </ol>
              </div>
              <div className={styles.scanPhone} aria-hidden="true">
                <DeviceFrame variant="phone" fixed maxDisplayWidth={196} viewportHeight={500}>
                  <div className={styles.phoneScreen}>
                    <small>{desks[0]?.name || "입장 데스크"} · {DESK_ACTION_LABEL[desks[0]?.action || "IN"] ?? "입장"}</small>
                    <strong>QR을 비춰 주세요</strong>
                    <span className={styles.phoneCamera}>카메라</span>
                    <span className={styles.phoneButtons}><i>번호 입력</i><i>명단 찾기</i></span>
                  </div>
                </DeviceFrame>
              </div>
            </div>
          </ConsoleSection>
          </>) : null}

          {boothsView && stampEnabled && part !== "list" ? null : boothsView && stampEnabled ? (
          <ConsoleSection
            headingId="ops-booths"
            title="부스"
            heading="rule"
            description={boothSummary}
            className={`${styles.anchorSection} ${styles.stepSection}`}
            action={(
              <ProductButton
                type="button"
                variant="primary"
                disabled={busy || boothBlocked}
                title={boothBlocked ? boothNoWriteReason : undefined}
                onClick={() => { setEditingBooth(null); setBoothOpen(true); setFailure(null); }}
              >
                부스 추가
              </ProductButton>
            )}
          >
            {booths.length ? (
              <StatRow columns={3} ariaLabel="부스 현황" className={styles.boothStats}>
                <StatCard label="운영 중" value={boothOpenCount} unit="곳" detail={`전체 ${booths.length}곳`} tone={boothOpenCount ? "ok" : "default"} />
                <StatCard label="누적 방문" value={booths.reduce((sum, booth) => sum + booth.used, 0)} unit="회" />
                <StatCard label="방문 참가자" value={state.visitors ? state.visitors.total : "확인 필요"} unit={state.visitors ? "명" : undefined} detail="한 사람은 한 번만 셉니다" />
              </StatRow>
            ) : null}
            {booths.length ? (
              <div className={boothTableStyles.layout}>
                <div className={boothTableStyles.listColumn}>
                  <div className={boothTableStyles.listHead}>
                    <h3>부스 목록 <span>{booths.length}곳</span></h3>
                    {!boothBlocked ? (
                      <BoothPostersAll eventName={state.eventName} slug={state.eventSlug} publicBase={publicBase}
                        booths={booths.filter((booth) => (booth.authMode || stampMode) === "SELF" && booth.status !== "CLOSED").map((booth) => ({ id: booth.id, name: booth.name, zone: booth.zone }))} />
                    ) : null}
                  </div>
                  <BoothTable
                    onOpen={(id) => setDetail({ type: "BOOTH", id })}
                    blocked={busy || boothBlocked}
                    blockedReason={boothBlocked ? boothNoWriteReason : undefined}
                    onEdit={(id) => { const booth = booths.find((item) => item.id === id); if (booth) { setEditingBooth(booth); setBoothOpen(true); setFailure(null); } }}
                    onDelete={(id) => setBoothDeletePending(booths.find((item) => item.id === id) ?? null)}
                    rows={booths.map((booth): BoothTableRow => {
                      const boothStaff = staffAt("BOOTH", booth.id);
                      const effective = booth.authMode || stampMode;
                      const needsReview = boothScheduleNeedsReview(booth.startsAt, booth.endsAt);
                      return {
                        id: booth.id,
                        name: booth.name,
                        code: `${booth.zone || "구역 미지정"}${booth.ticketKind === "INCREASE" ? ` · 이용권 +${booth.ticketQty}` : booth.ticketKind === "DECREASE" ? ` · 이용권 -${booth.ticketQty}` : ""}`,
                        modeLabel: effective === "SELF" ? "셀프 스캔" : effective === "STAFF" ? "운영자 확인" : "확인 필요",
                        inherited: !booth.authMode,
                        visits: booth.used,
                        visitors: state.visitors ? (state.visitors.byBooth[booth.id] ?? 0) : null,
                        stock: booth.capacity ? `잔여 ${Math.max(0, booth.capacity - booth.used)} / ${booth.capacity}` : "잔여 제한 없음",
                        status: booth.status,
                        statusLabel: BOOTH_STATUS_LABEL[booth.status] ?? "상태 미정",
                        tone: booth.status === "OPEN" ? "good" : booth.status === "WAITING" ? "wait" : "muted",
                        warning: needsReview ? "운영 시간 확인 필요 · 확인 전에는 부스 인증을 받을 수 없습니다." : boothStockWarning(booth.capacity, booth.used),
                        staff: boothStaff,
                        staffSummary: staffLabel(boothStaff),
                        poster: effective === "SELF" && !boothBlocked && state.stage !== "ENDED" && (booth.status === "OPEN" || booth.status === "WAITING") ? (
                          <BoothPoster eventName={state.eventName} slug={state.eventSlug} boothId={booth.id} boothName={booth.name} zone={booth.zone} publicBase={publicBase} />
                        ) : null,
                      };
                    })}
                  />
                </div>
                {state.photoCard ? (
                  <aside className={boothTableStyles.photoCard} aria-label="포토 참여">
                    {state.photoCard.coverFileId ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img className={boothTableStyles.photoCover} alt="" src={`/api/events/${encodeURIComponent(eventId)}/files/${encodeURIComponent(state.photoCard.coverFileId)}`} />
                    ) : null}
                    <div className={boothTableStyles.photoBody}>
                      <div className={boothTableStyles.photoTitle}>
                        <h3>포토 참여</h3>
                        <StatusPill tone={state.photoCard.open ? "ok" : "neutral"} size="sm" dot>{state.photoCard.open ? "접수 중" : "접수 전"}</StatusPill>
                      </div>
                      <p>참가자가 올린 사진을 확인하고 보고서에 쓸 장면을 골라보세요.</p>
                      <div className={boothTableStyles.photoFoot}>
                        <strong>새 사진 {state.photoCard.pending}장</strong>
                        <ProductLink variant="ghost" href={consolePageHref("programsPhoto", eventId) ?? ""}>사진 확인</ProductLink>
                      </div>
                    </div>
                  </aside>
                ) : null}
              </div>
            ) : (
              <ConsoleEmptyState title="등록된 부스가 없습니다" description={boothBlocked ? undefined : "「부스 추가」로 첫 부스를 만들면 참가자가 스탬프를 받을 수 있습니다."} />
            )}
            <p className={styles.hint} data-booth-photo-link="true">
              참가자가 올린 사진은 <ProductLink className={styles.inlineLink} href={consolePageHref("programsPhoto", eventId) ?? ""}>포토 이벤트</ProductLink>에서 확인합니다.
            </p>
            {stampMode !== "SELF" && booths.length ? (
              <p className={styles.hint}>
                스태프 확인 방식입니다. 운영자는 입장·퇴장 현황 화면에서 참가자 티켓을 확인해 부스 인증을 처리합니다.
                <ProductLink variant="ghost" href={`/console/events/${encodeURIComponent(eventId)}/operations`}>입장·퇴장 현황에서 처리</ProductLink>
              </p>
            ) : null}
          </ConsoleSection>
          ) : boothsView ? (
            <p className={styles.optionalNote}>
              부스 인증이 필요한 행사는 행사 설정의 기능에서 켜세요.
              <ProductLink variant="ghost" href={`/console/events/${encodeURIComponent(eventId)}/settings#settings-features`}>부스 인증 기능 켜기</ProductLink>
            </p>
          ) : null}
      </div>

      {boothsView ? (
      <div className={styles.presetGrid}>
      {stampEnabled && part === "list" ? (
        <ConsoleSection headingId="ops-booth-mode" title="부스 인증 방식" className={styles.anchorSection}>
          {/* Before-the-day preset: starts folded with the current value
              in the folded summary; the draws setup-details same grammar. */}
          <details className={styles.presetFold} open={presetOpen.mode || modeNeedsAttention} onToggle={(event) => setPresetOpen((prev) => ({ ...prev, mode: (event.target as HTMLDetailsElement).open }))}>
            <summary className={styles.presetSummary} data-disclosure-indicator="">인증 방식 · {modeValueLabel}</summary>
            <div className={styles.presetBody}>
          <p className={styles.hint}>
            {stampMode === "SELF"
              ? "참가자가 부스 QR을 직접 스캔합니다. 부스마다 QR을 붙여 주세요."
              : stampMode === "STAFF" ? "스태프가 참가자 티켓을 확인해 처리합니다. 운영자는 접수 화면에서 직접 처리합니다." : "현재 인증 방식을 확인할 수 없습니다. 조직 관리자에게 문의하세요."}
            {visitsCount ? ` · 이미 인증 ${visitsCount}건이라 방식을 바꿀 수 없습니다.` : ""}
          </p>
          {visitsCount === null ? <ConsoleFeedback kind="warning">부스 인증 기록을 확인할 수 없습니다. 인증 방식을 변경하기 전에 조직 관리자에게 문의하세요.</ConsoleFeedback> : null}
          <div className={styles.buttonRow}>
            <ProductButton
              type="button"
              className={`button ${stampMode === "STAFF" ? "button-primary" : "button-secondary"}`}
              disabled={busy || visitsCount === null || visitsCount > 0 || stampMode === null || stampMode === "STAFF" || boothBlocked}
              title={boothBlocked ? boothNoWriteReason : undefined}
              aria-pressed={stampMode === "STAFF"}
              onClick={() => requestStampMode("STAFF")}
            >
              스태프 확인
            </ProductButton>
            <ProductButton
              type="button"
              className={`button ${stampMode === "SELF" ? "button-primary" : "button-secondary"}`}
              disabled={busy || visitsCount === null || visitsCount > 0 || stampMode === null || stampMode === "SELF" || boothBlocked}
              title={boothBlocked ? boothNoWriteReason : undefined}
              aria-pressed={stampMode === "SELF"}
              onClick={() => requestStampMode("SELF")}
            >
              참가자 셀프 스캔
            </ProductButton>
          </div>
          {stampModePending ? (
            <ConsoleConfirm
              summary={(
                <>
                  인증 방식을 &lsquo;{stampModePending.mode === "SELF" ? "참가자가 부스 QR을 직접 스캔" : "스태프가 참가자 티켓을 확인"}&rsquo;(으)로 바꿀까요?
                  <br />
                  인증 기록이 있으면 바꿀 수 없습니다.
                </>
              )}
              confirmLabel="인증 방식 바꾸기"
              busy={busy}
              onConfirm={() => void confirmStampMode()}
              onCancel={() => setStampModePending(null)}
            />
          ) : null}
            </div>
          </details>
        </ConsoleSection>
      ) : null}

      {stampEnabled && part === "goal" ? (
        <ConsoleSection headingId="ops-stamp-goal" title="스탬프 완주 경품" className={styles.anchorSection}>
          <StampGoalForm
            goal={state.stampGoal}
            boothCount={booths.length}
            rewardEnabled={state.rewardEnabled}
            busy={busy}
            blocked={boothBlocked}
            reason={boothBlocked ? boothNoWriteReason : undefined}
            onSave={(count, prize) => runCommand("stamp.goal.save", { count, prize }, (result) => !prize ? "완주 경품을 껐습니다."
              : `완주 경품을 저장했습니다. 부스 ${count}곳을 인증하면 「${prize}」가 지급 대기로 등록됩니다.${Number(result.minted) > 0 ? ` 이미 기준을 채운 ${Number(result.minted)}명에게 지금 등록했습니다.` : ""}`)}
          />
          {state.rewardEnabled ? <p className={styles.hint}>완주 경품의 지급 처리는 <ProductLink className={styles.inlineLink} href={consolePageHref("rewards", eventId) ?? "#"}>{CONSOLE_PAGES.rewards.title}</ProductLink>에서 합니다.</p> : null}
          <TicketInitialForm
            value={state.ticketInitial}
            busy={busy}
            blocked={boothBlocked}
            reason={boothBlocked ? boothNoWriteReason : undefined}
            onSave={(ticketInitial) => runCommand("stamp.goal.save", { ticketInitial }, `시작 이용권을 ${ticketInitial}장으로 저장했습니다.`)}
          />
        </ConsoleSection>
      ) : null}

      {stampEnabled && part === "map" ? (
        <ConsoleSection headingId="ops-booth-map" title="부스 지도" className={styles.anchorSection}>
          {/* Before-the-day preset: starts folded with the publish state
              in the folded summary so an unposted draft is never missed. */}
          <details className={styles.presetFold} open={part === "map" || presetOpen.map || mapNeedsAttention || mapUploadUncertain} onToggle={(event) => setPresetOpen((prev) => ({ ...prev, map: (event.target as HTMLDetailsElement).open }))}>
            <summary className={styles.presetSummary} data-disclosure-indicator="">부스 지도 · {mapStatusText}</summary>
            <div className={styles.presetBody}>
          <p className={styles.hint}>
            배치도를 올리고, 부스를 골라 이미지를 누르거나 숫자를 적어 위치를 정합니다. 게시해야 참가자 화면에 보입니다.
          </p>
          {mapWarning ? <ConsoleFeedback kind="warning">{mapWarning}</ConsoleFeedback> : null}
          <div className={styles.buttonRow}>
            <label className={`button button-secondary ${mapControlsBlocked ? styles.uploadDisabled : ""}`} aria-disabled={mapControlsBlocked} title={mapUploadUncertain ? "먼저 파일 업로드 결과를 확인하세요" : boothBlocked ? boothNoWriteReason : undefined}>
              {mapUploading ? "올리는 중…" : boothMap.draft ? "배치도 교체" : "배치도 올리기"}
              <input
                type="file"
                className="sr-only"
                accept="image/png,image/jpeg,image/webp"
                disabled={mapUploading || busy || mapControlsBlocked}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) { setMapUnpublishPending(false); setMapPlacing(""); void uploadMapImage(file); }
                  event.target.value = "";
                }}
              />
            </label>
            {mapImageOverride || boothMap.draft ? (
              <>
                <ProductButton type="button" className="button button-primary" disabled={busy || mapUploading || mapControlsBlocked} title={mapUploadUncertain ? "먼저 파일 업로드 결과를 확인하세요" : boothBlocked ? boothNoWriteReason : undefined} onClick={() => void saveBoothMapDraft()}>
                  초안 저장
                </ProductButton>
                <ProductButton type="button" className="button button-secondary" disabled={busy || !boothMap.draft || mapControlsBlocked} title={mapUploadUncertain ? "먼저 파일 업로드 결과를 확인하세요" : boothBlocked ? boothNoWriteReason : !boothMap.draft ? "초안을 먼저 저장하세요" : undefined} onClick={() => confirmAction.ask({ summary: `부스 지도를 게시할까요?${boothMap.published ? " 참가자에게 보이던 지도가 바뀝니다." : " 참가자 화면에 보입니다."}`, confirmLabel: "지도 게시", run: () => { void publishBoothMap(); } })}>
                  게시
                </ProductButton>
              </>
            ) : null}
            {boothMap.published ? (
              <ProductButton type="button" className="button button-secondary" disabled={busy || mapControlsBlocked} title={mapUploadUncertain ? "먼저 파일 업로드 결과를 확인하세요" : boothBlocked ? boothNoWriteReason : undefined} onClick={() => requestUnpublishBoothMap()}>
                게시 내리기
              </ProductButton>
            ) : null}
          </div>
          {mapUploadUncertain ? <section className={styles.recovery} aria-labelledby="operations-map-upload-heading">
            <h3 id="operations-map-upload-heading" className={styles.conflictTitle}>지도 파일 확인 필요</h3>
            <p>파일이 이미 올라갔을 수 있습니다. 같은 파일 요청을 다시 시도해 결과를 확인하세요. 선택한 파일은 이 화면에만 유지되므로 새로고침하거나 떠나면 같은 요청을 다시 시도할 수 없습니다.</p>
            {mapUploadError ? <p role="alert">{mapUploadError}</p> : null}
            <div className={styles.recoveryActions}>
              <ProductButton type="button" className="button button-secondary" disabled={mapUploading || boothBlocked || mapUploadAbandonConfirm} onClick={() => { const attempt = mapUploadRef.current; if (attempt) void uploadMapImage(attempt.file); }}>같은 파일 요청 다시 시도</ProductButton>
              <ProductButton type="button" className="button button-secondary" disabled={mapUploading || mapUploadAbandonConfirm} onClick={() => setMapUploadAbandonConfirm(true)}>확인 전 그만두기</ProductButton>
            </div>
            {mapUploadAbandonConfirm ? <ConsoleConfirm
              summary="확인을 그만둬도 이미 업로드된 파일이 서버에 남을 수 있습니다. 지도에는 자동으로 적용되지 않습니다. 그만둘까요?"
              confirmLabel="확인 그만두기"
              onConfirm={() => { mapUploadRef.current = null; setMapUploadUncertain(false); setMapUploadError(null); setMapUploadAbandonConfirm(false); }}
              onCancel={() => setMapUploadAbandonConfirm(false)}
            /> : null}
          </section> : null}
          {mapUnpublishPending ? (
            <ConsoleConfirm
              summary={(
                <>
                  게시된 부스 지도를 내릴까요?
                  <br />
                  참가자 화면에서 사라집니다.
                </>
              )}
              confirmLabel="게시 내리기"
              tone="danger"
              busy={busy}
              onConfirm={() => void confirmUnpublishBoothMap()}
              onCancel={() => setMapUnpublishPending(false)}
            />
          ) : null}
          {(() => {
            const image = mapImageOverride ?? boothMap.draft?.image ?? null;
            if (!image) {
              return <ConsoleEmptyState title="아직 배치도가 없습니다" description="배치도 올리기로 시작하세요." />;
            }
            const previewX = parseMapPercent(mapInput.x, "x");
            const previewY = parseMapPercent(mapInput.y, "y");
            const mapPreview = previewX.ok && previewY.ok ? { x: previewX.value, y: previewY.value } : null;
            return (
              <div className={styles.mapWrap}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  className={styles.mapImage}
                  src={`/api/events/${encodeURIComponent(eventId)}/files/${encodeURIComponent(image.fileId)}`}
                  alt="부스 배치도"
                  aria-describedby="operations-map-positions"
                  onClick={(event) => {
                    if (!mapPlacing || mapControlsBlocked) return;
                    const rect = event.currentTarget.getBoundingClientRect();
                    const x = (event.clientX - rect.left) / rect.width;
                    const y = (event.clientY - rect.top) / rect.height;
                    commitMapPoint(mapPlacing, Math.min(1, Math.max(0, x)), Math.min(1, Math.max(0, y)));
                  }}
                />
                {mapPoints.map((point) => {
                  const booth = booths.find((item) => item.id === point.boothId);
                  return (
                    <span
                      key={point.boothId}
                      className={styles.mapPoint}
                      style={{ left: `${point.x * 100}%`, top: `${point.y * 100}%` }}
                      aria-hidden="true"
                    >
                      {booth?.name ?? "부스"}
                    </span>
                  );
                })}
                {mapPlacing && mapPreview ? (
                  <span
                    className={`${styles.mapPoint} ${styles.mapPointPreview}`}
                    style={{ left: `${mapPreview.x * 100}%`, top: `${mapPreview.y * 100}%` }}
                    aria-hidden="true"
                  >
                    {boothName.get(mapPlacing) ?? "부스"} (미리보기)
                  </span>
                ) : null}
                <p id="operations-map-positions" className="sr-only">
                  {mapDescription(booths.map((booth) => ({ name: booth.name, point: pointFor(booth.id) })))}
                </p>
              </div>
            );
          })()}
          {booths.length ? (
            <ul className={uiStyles.collection}>
              {booths.map((booth) => {
                const point = pointFor(booth.id);
                return (
                  <li key={booth.id} className={uiStyles.recordRow}>
                    <div className={uiStyles.recordMain}>
                      <strong>{booth.name}</strong>
                      <p className={uiStyles.recordMeta}>{point ? `위치 지정됨 · ${positionText(point)}` : "위치 미지정"}</p>
                    </div>
                    <div className={uiStyles.recordActions}>
                      <ProductButton
                        type="button"
                        className="button button-secondary"
                        disabled={busy || mapControlsBlocked}
                        title={boothBlocked ? boothNoWriteReason : undefined}
                        onClick={(event) => toggleMapPlacing(booth.id, event.currentTarget)}
                      >
                        {mapPlacing === booth.id ? "지정 취소" : point ? "다시 지정" : "위치 지정"}
                      </ProductButton>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : null}
          {mapPlacing ? (
            <fieldset className={styles.placeBox}>
              <legend>{boothName.get(mapPlacing) ?? "부스"} 위치</legend>
              <p id="operations-map-place-hint" className={styles.hint}>
                이미지를 누르거나 숫자를 입력하세요. 왼쪽 위가 0, 오른쪽 아래가 100입니다.
              </p>
              <div className={styles.placeFields}>
                {(["x", "y"] as MapAxis[]).map((axis) => (
                  <div key={axis} className={styles.placeField}>
                    <label htmlFor={`operations-map-${axis}`}>{axisName(axis)} (0~100%)</label>
                    <input
                      id={`operations-map-${axis}`}
                      ref={(node) => { mapInputRefs.current[axis] = node; }}
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      value={mapInput[axis]}
                      disabled={busy || mapControlsBlocked}
                      aria-invalid={mapInputErrors[axis] ? true : undefined}
                      aria-describedby={mapInputErrors[axis] ? `operations-map-${axis}-error operations-map-place-hint` : "operations-map-place-hint"}
                      onChange={(event) => {
                        setMapInput((current) => ({ ...current, [axis]: event.target.value }));
                        setMapInputErrors((current) => ({ ...current, [axis]: undefined }));
                      }}
                      onKeyDown={(event) => {
                        if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
                        event.preventDefault();
                        applyMapInput();
                      }}
                    />
                    {mapInputErrors[axis] ? <p id={`operations-map-${axis}-error`} className={styles.placeError}>{mapInputErrors[axis]}</p> : null}
                  </div>
                ))}
                <ProductButton
                  type="button"
                  variant="secondary"
                  disabled={busy || mapControlsBlocked}
                  title={boothBlocked ? boothNoWriteReason : undefined}
                  onClick={applyMapInput}
                >
                  이 위치로 지정
                </ProductButton>
              </div>
              <p className={styles.hint}>숫자를 바꾸면 지도에 점선 미리보기가 움직입니다. 「이 위치로 지정」을 눌러야 초안에 들어갑니다.</p>
            </fieldset>
          ) : null}
          <p role="status" className={mapPlacedNotice ? "notice" : "sr-only"}>{mapPlacedNotice}</p>
          {boothMap.published ? (
            <p className={styles.hint}>
              게시본 v{boothMap.published.version} · {boothMap.published.points.length}개 위치
              {boothMap.published.publishedAt ? ` · ${boothMap.published.publishedAt.slice(0, 10)}` : ""}
            </p>
          ) : null}
          {boothMap.draft && !mapMatchesPublished(boothMap) ? (
            <p className="notice" role="status">
              초안이 아직 게시되지 않았습니다.{" "}
              {boothMap.published ? "참가자에게는 이전 게시본이 보입니다." : "참가자에게는 아직 배치도가 보이지 않습니다."}
            </p>
          ) : null}
            </div>
          </details>
        </ConsoleSection>
      ) : null}
      </div>
      ) : null}
      </SetupFold>

      {importOpen ? (
        <CheckinImportDialog
          eventId={eventId}
          desks={desks.map((desk) => ({ id: desk.id, name: desk.name || "", action: desk.action || "" }))}
          onClose={() => setImportOpen(false)}
          onApplied={(message) => { setNotice(message); reload(); }}
        />
      ) : null}
      {deskOpen ? (
        <DeskDialog
          busy={busy}
          blocked={operationLocked}
          recovery={pendingOperation?.command === "desk.save" ? operationRecovery() : null}
          failure={failure}
          initial={editingDesk}
          conflict={deskConflict?.kind === "edit" ? deskConflict : null}
          onReadLatest={() => void readLatestDesk()}
          onResolveConflict={resolveDeskConflict}
          onClose={() => {
            deskReadRef.current?.abort(); deskReadRef.current = null;
            deskConflictRef.current = null; setDeskConflict(null);
            setDeskDirty(false); setDeskOpen(false); setEditingDesk(null);
          }}
          onDirtyChange={setDeskDirty}
          onSubmit={async (payload) => {
            const ok = await runCommand("desk.save", payload, "데스크를 저장했습니다.");
            if (ok) { setDeskDirty(false); setDeskOpen(false); setEditingDesk(null); }
          }}
        />
      ) : null}
      {boothOpen ? (
        <BoothDialog
          eventId={eventId}
          busy={busy}
          blocked={operationLocked}
          recovery={pendingOperation?.command === "booth.save" ? operationRecovery() : null}
          failure={failure}
          initial={editingBooth}
          defaultMode={stampMode}
          conflict={boothConflict}
          onReadLatest={() => void readLatestBooth()}
          onResolveConflict={resolveBoothConflict}
          onClose={() => {
            boothReadRef.current?.abort(); boothReadRef.current = null;
            boothConflictRef.current = null; setBoothConflict(null);
            setBoothDirty(false); setBoothOpen(false); setEditingBooth(null);
          }}
          onDirtyChange={setBoothDirty}
          onSubmit={async (payload) => {
            const ok = await runCommand("booth.save", payload, "부스를 저장했습니다.");
            if (ok) { setBoothDirty(false); setBoothOpen(false); setEditingBooth(null); }
          }}
        />
      ) : null}
      {detail ? (() => {
        const desk = detail.type === "DESK" ? desks.find((item) => item.id === detail.id) ?? null : null;
        const booth = detail.type === "BOOTH" ? booths.find((item) => item.id === detail.id) ?? null : null;
        const target = desk ?? booth;
        if (!target) return null;
        const blocked = detail.type === "DESK" ? onsiteBlocked : boothBlocked;
        return (
          <LocationDialog
            title={desk ? desk.name || "이름 확인 필요" : booth!.name}
            sub={desk ? `${DESK_ACTION_LABEL[desk.action || ""] ?? "방향 확인 필요"} · ${desk.open ? "가동 중" : "중지됨"}` : `${booth!.zone || "구역 미지정"} · ${BOOTH_STATUS_LABEL[booth!.status] ?? "상태 미정"}`}
            kind={detail.type === "DESK" ? "데스크" : "부스"}
            staff={staffAt(detail.type, detail.id)}
            busy={busy}
            blocked={blocked}
            reason={blocked ? (detail.type === "DESK" ? onsiteNoWriteReason : boothNoWriteReason) : undefined}
            releaseBlocked={onsiteBlocked}
            releaseReason={onsiteBlocked ? onsiteNoWriteReason : undefined}
            onClose={() => setDetail(null)}
            poster={desk && desk.action === "IN" ? (
              <DeskPoster eventName={state.eventName} slug={state.eventSlug} deskId={desk.id} deskName={desk.name || "입장 데스크"} nametag={desk.nametag !== false} publicBase={publicBase}
                trigger={(open) => <ProductButton type="button" variant="ghost" className={styles.posterButton} onClick={open}>안내판 인쇄</ProductButton>} />
            ) : null}
            // 접수를 받을 수 있는 단계(READY·LIVE)에서만 접속 주소를 보인다. 준비 중·종료·보관 행사의 주소는 열어도 받을 수 없다.
            access={desk && (state.stage === "READY" || state.stage === "LIVE") && deskAccessEligible(desk) && (desk.action === "IN" || desk.action === "OUT") ? (
              <DeskAccessLink eventId={eventId} deskId={desk.id} deskName={desk.name || "데스크"} action={desk.action} publicBase={publicBase} />
            ) : null}
            onEdit={() => {
              setDetail(null);
              if (desk) { setEditingDesk(desk); setDeskOpen(true); } else if (booth) { setEditingBooth(booth); setBoothOpen(true); }
              setFailure(null);
            }}
            onRelease={(assignmentId) => confirmAction.ask({ summary: "이 스태프의 담당 배정을 해제할까요?", confirmLabel: "배정 해제", danger: true, run: () => { void runCommand("staff.unassign", { id: assignmentId }, "배정을 해제했습니다."); } })}
            onDuplicate={desk ? () => {
              setDetail(null);
              confirmAction.ask({ summary: `“${desk.name || "데스크"}”을(를) 복제할까요? 새 데스크는 중지 상태로 만들어집니다.`, confirmLabel: "데스크 복제", run: () => {
                void runCommand("desk.duplicate", { id: desk.id, expectedDesk: { name: desk.name, action: desk.action, mode: desk.mode, open: desk.open } },
                  "데스크를 복제했습니다. 복제한 데스크는 중지 상태입니다.");
              } });
            } : undefined}
            onDelete={() => { setDetail(null); if (desk) setDeskDeletePending([desk]); else if (booth) setBoothDeletePending(booth); }}
            extra={booth ? (
              <BoothVisitList
                visits={state.visits.filter((visit) => visit.boothId === booth.id).slice(0, 30)}
                busy={busy}
                blocked={blocked}
                reason={blocked ? boothNoWriteReason : undefined}
                onCorrect={(visit, why) => runCommand("booth.visit-correct", { visitId: visit.id, reason: why }, (result) =>
                  `${visit.name || "참가자"}님의 인증을 정정했습니다. 부스 수량이 1 돌아왔습니다.${result.rewardCancelled === true ? " 완주 기준에 못 미쳐 완주 경품도 취소했습니다." : ""}${result.rewardReceived === true ? " 완주 경품은 이미 지급됐습니다. 현장에서 회수하고 경품 지급에서 수령 취소하세요." : ""}`)}
              />
            ) : null}
          />
        );
      })() : null}
      {assignOpen ? (
        <AssignDialog
          busy={busy}
          blocked={operationLocked}
          recovery={pendingOperation?.command === "staff.assign" ? operationRecovery() : null}
          failure={failure}
          staffAccounts={staffAccounts}
          desks={desks}
          booths={stampEnabled ? booths : []}
          initialType={assignPreset?.type ?? (desks.length ? "DESK" : "BOOTH")}
          initialTargetId={assignPreset?.targetId ?? ""}
          initialAccountId={assignPreset?.accountId}
          onClose={() => { setAssignDirty(false); setAssignOpen(false); }}
          onDirtyChange={setAssignDirty}
          onSubmit={async (payload) => {
            const ok = await runCommand("staff.assign", payload, "스태프를 배정했습니다.");
            if (ok) { setAssignDirty(false); setAssignOpen(false); setAssignPreset(null); }
          }}
        />
      ) : null}
    </ConsolePage>
  );
}

function LocationDialog({ title, sub, kind, staff, busy, blocked, reason, releaseBlocked, releaseReason, poster, access, extra, onClose, onEdit, onRelease, onDuplicate, onDelete }: {
  onDuplicate?: () => void;
  onDelete?: () => void;
  poster?: ReactNode;
  /** 가동 중인 데스크의 운영자용 접속 주소(참가자 안내판과 구분되는 모양). */
  access?: ReactNode;
  extra?: ReactNode;
  title: string;
  sub: string;
  kind: "데스크" | "부스";
  staff: Staffer[];
  busy: boolean;
  blocked: boolean;
  reason?: string;
  /** staff.unassign needs the 현장 운영 permission on desks and booths alike, not the booth one. */
  releaseBlocked: boolean;
  releaseReason?: string;
  onClose: () => void;
  onEdit: () => void;
  onRelease: (assignmentId: string) => void;
}) {
  return (
    <ConsoleDialog title={title} description={sub} onClose={onClose} busy={busy}>
      {poster}
      {access}
      {/* 2026-12-02 freeze (H9): an existing assignment can only be released; adding one is not offered. */}
      {staff.length ? (
        <section aria-label={`${kind} 담당 스태프`}>
          <ul className={styles.dutyList}>
            {staff.map((person) => (
              <li key={person.assignmentId} className={styles.dutyRow}>
                <StaffFaces staff={[person]} />
                <span className={styles.dutyName}>{person.name}</span>
                <ProductButton
                  type="button"
                  variant="destructive"
                  disabled={busy || releaseBlocked}
                  title={releaseBlocked ? releaseReason : undefined}
                  aria-label={`${person.name} 배정 해제`}
                  onClick={() => onRelease(person.assignmentId)}
                >
                  해제
                </ProductButton>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {extra}
      <ConsoleFormActions>
        <ProductButton type="button" variant="ghost" disabled={busy || blocked} title={blocked ? reason : undefined} onClick={onEdit}>{kind} 편집</ProductButton>
        {onDuplicate ? <ProductButton type="button" variant="ghost" disabled={busy || blocked} title={blocked ? reason : undefined} onClick={onDuplicate}>복제</ProductButton> : null}
        {onDelete ? <ProductButton type="button" variant="ghost" disabled={busy || blocked} title={blocked ? reason : undefined} onClick={onDelete}>삭제</ProductButton> : null}
      </ConsoleFormActions>
    </ConsoleDialog>
  );
}

// Default: no goal. Typing a prize turns it on, with every booth as the goal;
// the event team can lower the count (e.g. 5 of 8 booths) or clear the prize.
function StampGoalForm({ goal, boothCount, rewardEnabled, busy, blocked, reason, onSave }: {
  goal: { count: number; prize: string } | null;
  boothCount: number;
  rewardEnabled: boolean;
  busy: boolean;
  blocked: boolean;
  reason?: string;
  onSave: (count: number, prize: string) => Promise<boolean>;
}) {
  const [prize, setPrize] = useState(goal?.prize ?? "");
  const [count, setCount] = useState(String(goal?.count ?? Math.max(1, boothCount)));
  // Reset only when the saved goal changes, never on a booth-list reload mid-typing.
  useEffect(() => { setPrize(goal?.prize ?? ""); setCount(String(goal?.count ?? Math.max(1, boothCount))); }, [goal?.prize, goal?.count]); // eslint-disable-line react-hooks/exhaustive-deps
  const countValue = Number(count);
  const confirmAction = useActionConfirm();
  const countValid = Number.isSafeInteger(countValue) && countValue >= 1 && countValue <= 100;
  const changed = prize.trim() !== (goal?.prize ?? "") || (prize.trim() !== "" && countValue !== goal?.count);
  return (
    <div className={styles.stampGoal}>
      {confirmAction.dialog}
      <p className={styles.hint}>
        {goal ? `지금: 부스 ${goal.count}곳을 인증하면 「${goal.prize}」를 1인 1회 지급 대기로 등록합니다.` : "지금은 꺼져 있습니다. 경품 이름을 넣으면 켜집니다. 기본 기준은 전체 부스 수입니다."}
      </p>
      {!rewardEnabled ? <ConsoleFeedback kind="warning">경품 지급 기능이 꺼져 있어 완주해도 경품이 등록되지 않습니다. 행사 설정에서 경품 지급을 켜세요.</ConsoleFeedback> : null}
      {goal && goal.count > boothCount ? <ConsoleFeedback kind="warning">완주 기준({goal.count}곳)이 등록된 부스 수({boothCount}곳)보다 많습니다. 기준을 낮추세요.</ConsoleFeedback> : null}
      <ValidatedForm className={styles.stampGoalForm} onSubmit={(event) => { event.preventDefault(); if (!busy && !blocked && countValid && changed) void onSave(countValue, prize.trim()); }}>
        <div className="form-field">
          <label htmlFor="stamp-goal-count">완주 기준 (부스 수)</label>
          <input id="stamp-goal-count" type="number" inputMode="numeric" min={1} max={100} value={count} disabled={busy || blocked} aria-invalid={!countValid || undefined} onChange={(event) => setCount(event.target.value)} />
        </div>
        <div className="form-field">
          <label htmlFor="stamp-goal-prize">완주 경품</label>
          <input id="stamp-goal-prize" type="text" maxLength={80} value={prize} placeholder="예) 브랜드 텀블러" disabled={busy || blocked} onChange={(event) => setPrize(event.target.value)} />
        </div>
        <ConsoleFormActions>
          {goal ? <ProductButton type="button" variant="ghost" disabled={busy || blocked} title={reason} onClick={() => confirmAction.ask({ summary: "완주 경품을 끌까요? 앞으로 완주해도 경품이 등록되지 않습니다. 이미 등록된 경품은 남습니다.", confirmLabel: "완주 경품 끄기", danger: true, run: () => { void onSave(goal.count, ""); } })}>완주 경품 끄기</ProductButton> : null}
          {/* The one commit of this form; disabled until something changed. */}
          <ProductButton type="submit" variant="primary" disabled={busy || blocked || !countValid || !changed || !prize.trim()} title={reason}>저장</ProductButton>
        </ConsoleFormActions>
      </ValidatedForm>
    </div>
  );
}

// 이용권 every attendee starts with. Booths then add to or take from this amount.
function TicketInitialForm({ value, busy, blocked, reason, onSave }: {
  value: number; busy: boolean; blocked: boolean; reason?: string; onSave: (value: number) => Promise<boolean>;
}) {
  const [text, setText] = useState(String(value));
  useEffect(() => { setText(String(value)); }, [value]);
  const parsed = Number(text);
  const valid = text.trim() !== "" && Number.isInteger(parsed) && parsed >= 0 && parsed <= 999;
  return (
    <div className={styles.stampGoal}>
      <p className={styles.hint}>참가자가 처음 가지고 시작하는 이용권 수입니다. 기본은 0장이고, 부스를 이용할 때마다 부스에 정한 만큼 늘거나 줄어듭니다.</p>
      <ValidatedForm className={styles.stampGoalForm} onSubmit={(event) => { event.preventDefault(); if (!busy && !blocked && valid && parsed !== value) void onSave(parsed); }}>
        <div className="form-field">
          <label htmlFor="ticket-initial">시작 이용권 (장)</label>
          <input id="ticket-initial" type="number" inputMode="numeric" min={0} max={999} value={text} disabled={busy || blocked} aria-invalid={!valid || undefined} onChange={(event) => setText(event.target.value)} />
        </div>
        <ConsoleFormActions>
          <ProductButton type="submit" variant="ghost" disabled={busy || blocked || !valid || parsed === value} title={reason}>저장</ProductButton>
        </ConsoleFormActions>
      </ValidatedForm>
    </div>
  );
}

// Recent stamps at one booth. A wrong scan is corrected with a reason, never
// deleted: the row stays, marked 정정됨, and the booth stock comes back.
function BoothVisitList({ visits, busy, blocked, reason, onCorrect }: {
  visits: BoothVisitRow[];
  busy: boolean;
  blocked: boolean;
  reason?: string;
  onCorrect: (visit: BoothVisitRow, why: string) => Promise<boolean>;
}) {
  const [target, setTarget] = useState<string | null>(null);
  const [why, setWhy] = useState("");
  const time = (at: string) => { const date = new Date(at); return Number.isNaN(date.getTime()) ? "" : date.toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Seoul" }); };
  return (
    <section aria-label="최근 부스 인증" className={styles.visitSection}>
      <h3 className={styles.visitHeading}>최근 인증</h3>
      {visits.length ? (
        <ul className={styles.visitList}>
          {visits.map((visit) => (
            <li key={visit.id} className={styles.visitRow} data-corrected={visit.corrected || undefined}>
              <span className={styles.visitName}>{visit.name || "이름 확인 필요"} · {time(visit.at)}{visit.delta !== null && visit.balanceAfter !== null ? ` · ${visit.delta > 0 ? "+" : "-"}${Math.abs(visit.delta)} (인증 당시 잔액 ${visit.balanceAfter}장)` : ""}</span>
              {visit.corrected ? (
                <span className={styles.visitNote}>정정됨{visit.reason ? ` · ${visit.reason}` : ""}</span>
              ) : target === visit.id ? (
                <span className={styles.visitCorrect}>
                  <label className="sr-only" htmlFor={`visit-reason-${visit.id}`}>정정 사유</label>
                  <input id={`visit-reason-${visit.id}`} type="text" maxLength={200} value={why} placeholder="정정 사유 (예: 다른 사람 티켓)" disabled={busy} onChange={(event) => setWhy(event.target.value)} />
                  <ProductButton type="button" variant="destructive" disabled={busy || blocked || !why.trim()} onClick={async () => { if (await onCorrect(visit, why.trim())) { setTarget(null); setWhy(""); } }}>정정</ProductButton>
                  <ProductButton type="button" variant="ghost" disabled={busy} onClick={() => { setTarget(null); setWhy(""); }}>취소</ProductButton>
                </span>
              ) : (
                <ProductButton type="button" variant="ghost" disabled={busy || blocked} title={reason} aria-label={`${visit.name || "참가자"} 인증 정정`} onClick={() => { setTarget(visit.id); setWhy(""); }}>정정</ProductButton>
              )}
            </li>
          ))}
        </ul>
      ) : <p className={styles.dutyEmpty}>아직 인증이 없습니다.</p>}
    </section>
  );
}

function DialogError({ failure, id }: { failure: Failure | null; id: string }) {
  if (!failure) return null;
  return <p role="alert" id={id}>{failure.message}</p>;
}

function DeskDialog({
  busy,
  blocked,
  recovery,
  failure,
  initial,
  conflict,
  onReadLatest,
  onResolveConflict,
  onClose,
  onSubmit,
  onDirtyChange,
}: {
  busy: boolean;
  blocked: boolean;
  recovery: ReactNode;
  failure: Failure | null;
  initial?: Desk | null;
  conflict: DeskConflict | null;
  onReadLatest: () => void;
  onResolveConflict: () => void;
  onClose: () => void;
  onSubmit: (payload: Record<string, unknown>) => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [action, setAction] = useState(initial ? initial.action || "" : "IN");
  const [mode, setMode] = useState(initial ? initial.mode : "desk");
  const [confirmDirection, setConfirmDirection] = useState(false);
  // Whether this entry desk prints a name tag; without one, arriving or scanning is the entry.
  const [nametag, setNametag] = useState(initial?.nametag !== false);
  const directionChanged = Boolean(initial) && ["IN", "OUT"].includes(action) && initial?.action !== action;
  const dirty =
    name !== (initial?.name ?? "") ||
    action !== (initial ? initial.action ?? "" : "IN") ||
    mode !== (initial?.mode ?? "desk") ||
    nametag !== (initial?.nametag !== false) ||
    confirmDirection;
  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);
  // Dismissal gate for Escape/backdrop/Cancel: dirty input asks once instead
  // of silently discarding. In-flight submits stay locked by `busy`.
  const canClose = () => {
    if (!dirty && !blocked && !conflict) return true;
    return window.confirm(blocked ? "처리 결과를 아직 확인하지 못했습니다. 닫아도 서버 처리는 취소되지 않으며 원래 요청은 유지됩니다. 닫을까요?" : "작성 중인 내용이 사라집니다. 닫을까요?");
  };
  return (
    <ConsoleDialog title={initial ? "데스크 편집" : "데스크 추가"} onClose={onClose} busy={busy} canClose={canClose}>
      <ValidatedForm
        className={uiStyles.formStack}
        onSubmit={(event) => {
          event.preventDefault();
          if (conflict) return;
          // The server derives open from the payload; an edit that omits it
          // would silently reopen a stopped desk, so the current state rides
          // along. A direction change forces the desk closed server-side.
          const payload: Record<string, unknown> = initial
            ? { id: initial.id, name, action, mode, open: initial.open,
                expectedDesk: { name: initial.name, action: initial.action, mode: initial.mode, open: initial.open } }
            : { name, action, mode, open: true };
          if (directionChanged && confirmDirection) payload.confirmDirectionChange = true;
          payload.nametag = nametag;
          onSubmit(payload);
        }}
      >
        {conflict ? <section className={styles.deskConflict} aria-labelledby="desk-conflict-heading">
          <h3 id="desk-conflict-heading" className={styles.conflictTitle} tabIndex={-1}>다른 작업에서 데스크 정보가 변경됐습니다</h3>
          <p>이번 저장은 반영되지 않았습니다. 작성 중인 내용은 그대로 있습니다. 최신 데스크를 확인해 주세요.</p>
          {conflict.error ? <p role="alert">{conflict.error}</p> : null}
          {conflict.latest ? <>
            <table className={styles.deskComparison}>
              <caption>최신 데스크와 내 작성 내용 비교</caption>
              <thead><tr><th scope="col">항목</th><th scope="col">최신 데스크</th><th scope="col">내 작성 내용</th></tr></thead>
              <tbody>
                <tr><th scope="row">이름</th><td>{conflict.latest.name || "이름 확인 필요"}</td><td>{name || "입력 필요"}</td></tr>
                <tr><th scope="row">작업</th><td>{DESK_ACTION_LABEL[conflict.latest.action || ""] || "방향 확인 필요"}</td><td>{DESK_ACTION_LABEL[action] || "방향 선택 필요"}</td></tr>
                <tr><th scope="row">화면</th><td>{conflict.latest.mode === "tablet" ? "태블릿" : conflict.latest.mode === "kiosk" ? "키오스크" : conflict.latest.mode === "desk" ? "데스크" : "화면 방식 확인 필요"}</td><td>{mode === "tablet" ? "태블릿" : mode === "kiosk" ? "키오스크" : mode === "desk" ? "데스크" : "화면 방식 선택 필요"}</td></tr>
              </tbody>
            </table>
            <p>가동 상태는 최신 상태({conflict.latest.open ? "가동 중" : "중지됨"})를 따릅니다. 작업 방향을 바꾸면 데스크가 중지됩니다.</p>
            <div className={styles.buttonRow}>
              <ProductButton type="button" className="button button-secondary" onClick={() => { setConfirmDirection(false); onResolveConflict(); }}>내 작성 내용으로 계속</ProductButton>
              <ProductButton type="button" className="button button-secondary" onClick={() => {
                setName(conflict.latest!.name || ""); setAction(conflict.latest!.action || ""); setMode(conflict.latest!.mode);
                setConfirmDirection(false); onResolveConflict();
              }}>최신 정보 사용</ProductButton>
            </div>
            <p>선택만으로 저장되지 않습니다. 내용을 확인한 뒤 직접 저장해 주세요.</p>
          </> : <ProductButton type="button" className="button button-secondary" onClick={onReadLatest} disabled={conflict.loading || blocked || busy}>{conflict.loading ? "최신 정보 확인 중…" : "최신 데스크 확인"}</ProductButton>}
        </section> : null}
        <fieldset className={styles.dialogFields} disabled={blocked || busy || Boolean(conflict)}>
        <legend className="sr-only">데스크 정보</legend>
        <div>
          <label htmlFor="desk-name">데스크 이름</label>
          <input
            id="desk-name"
            type="text"
            value={name}
            onChange={(event) => setName(event.target.value)}
            aria-invalid={failure?.field === "name" || undefined}
            aria-describedby={failure ? "desk-dialog-error" : undefined}
            required
          />
        </div>
        <div>
          <ConsoleChoiceGroup id="desk-action" label="작업" value={action} onChange={setAction}
            hint={!['IN', 'OUT'].includes(action) ? "입장 또는 퇴장 방향을 직접 선택해 주세요." : undefined}
            options={[{ value: "IN", label: "입장" }, { value: "OUT", label: "퇴장" }]} />
        </div>
        <div>
          <ConsoleChoiceGroup id="desk-mode" label="화면" value={mode} onChange={setMode}
            hint={!['desk', 'kiosk', 'tablet'].includes(mode) ? "사용할 화면 방식을 직접 선택해 주세요." : undefined}
            options={[{ value: "desk", label: "데스크" }, { value: "kiosk", label: "키오스크" }, { value: "tablet", label: "태블릿" }]} />
        </div>
        {action === "IN" ? (
          <div>
            <ConsoleChoiceGroup id="desk-nametag" label="명찰" value={nametag ? "PRINT" : "NONE"} onChange={(value) => setNametag(value === "PRINT")}
              hint={nametag ? "티켓을 찍으면 바로 입장하고, 네임택은 필요할 때 직접 출력합니다." : "도착한 사람은 데스크에서 눌러 입장시키고, 티켓을 찍으면 바로 입장입니다."}
              options={[{ value: "PRINT", label: "출력함" }, { value: "NONE", label: "없음" }]} />
          </div>
        ) : null}
        {directionChanged ? (
          <div className={`${uiStyles.checkRow} ${styles.confirmRow}`}>
            <input
              id="desk-direction-confirm"
              type="checkbox"
              checked={confirmDirection}
              onChange={(event) => setConfirmDirection(event.target.checked)}
            />
            <label htmlFor="desk-direction-confirm">
              입장·퇴장 방향을 바꾸면 기존 기록과 섞일 수 있습니다. 확인했습니다.
            </label>
          </div>
        ) : null}
        </fieldset>
        <DialogError failure={failure} id="desk-dialog-error" />
        {recovery}
        <ConsoleFormActions>
          <ProductButton type="button" className="button button-secondary" onClick={() => { if (canClose()) onClose(); }} disabled={busy}>
            취소
          </ProductButton>
          <ProductButton type="submit" className="button button-primary" disabled={busy || blocked || Boolean(conflict) || !name.trim() || !["IN", "OUT"].includes(action) || !["desk", "kiosk", "tablet"].includes(mode) || (directionChanged && !confirmDirection)}>
            {busy ? "저장 중입니다" : "데스크 저장"}
          </ProductButton>
        </ConsoleFormActions>
      </ValidatedForm>
    </ConsoleDialog>
  );
}

function BoothDialog({
  eventId,
  busy,
  blocked,
  recovery,
  failure,
  initial,
  defaultMode,
  conflict,
  onReadLatest,
  onResolveConflict,
  onClose,
  onSubmit,
  onDirtyChange,
}: {
  eventId: string;
  busy: boolean;
  blocked: boolean;
  recovery: ReactNode;
  failure: Failure | null;
  initial?: Booth | null;
  /** The event-wide 인증 방식 a booth follows when it has none of its own. */
  defaultMode: "STAFF" | "SELF" | null;
  conflict: BoothConflict | null;
  onReadLatest: () => void;
  onResolveConflict: () => void;
  onClose: () => void;
  onSubmit: (payload: Record<string, unknown>) => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [zone, setZone] = useState(initial?.zone ?? "");
  const [status, setStatus] = useState(initial?.status ?? "WAITING");
  const [capacity, setCapacity] = useState(String(initial?.capacity ?? 0));
  const [limit, setLimit] = useState(String(initial?.limit ?? 1));
  const [ticketKind, setTicketKind] = useState<Booth["ticketKind"]>(initial?.ticketKind ?? "INCREASE");
  const [ticketQty, setTicketQty] = useState(String(initial?.ticketQty ?? 1));
  // `used` is the booth's count of active (uncorrected) visits, the same set the server locks on.
  const ticketLocked = Boolean(initial && initial.used > 0);
  const [authMode, setAuthMode] = useState<Booth["authMode"]>(initial?.authMode ?? "");
  // Owner 2026-12-25: a new booth asks its 인증 방식 first, on a step of its own, then the rest. Editing keeps one form.
  const [step, setStep] = useState<1 | 2>(initial ? 2 : 1);
  const pickStep = !initial && step === 1;
  const modeName = (mode: "SELF" | "STAFF" | null) => mode === "SELF" ? "셀프 스캔" : mode === "STAFF" ? "운영자 확인" : "확인 필요";
  const [startTime, setStartTime] = useState<BoothTimeEdit>(() => ({ action: "keep", value: boothTimeInput(initial?.startsAt ?? "") }));
  const [endTime, setEndTime] = useState<BoothTimeEdit>(() => ({ action: "keep", value: boothTimeInput(initial?.endsAt ?? "") }));
  const [timeError, setTimeError] = useState("");
  const [stampImage, setStampImage] = useState<StampImageEdit>({ action: "keep" });
  const [imageUploading, setImageUploading] = useState(false);
  const [imageError, setImageError] = useState("");
  const startDescription = boothTimeInputDescription(startTime.value);
  const endDescription = boothTimeInputDescription(endTime.value);
  const storedStart = boothScheduleTime(initial?.startsAt);
  const storedEnd = boothScheduleTime(initial?.endsAt);
  const storedOrderInvalid = storedStart !== null && storedEnd !== null && Number.isFinite(storedStart) &&
    Number.isFinite(storedEnd) && storedStart >= storedEnd;
  const dirty =
    name !== (initial?.name ?? "") ||
    zone !== (initial?.zone ?? "") ||
    status !== (initial?.status ?? "WAITING") ||
    capacity !== String(initial?.capacity ?? 0) ||
    limit !== String(initial?.limit ?? 1) ||
    ticketKind !== (initial?.ticketKind ?? "INCREASE") || ticketQty !== String(initial?.ticketQty ?? 1) ||
    authMode !== (initial?.authMode ?? "") ||
    startTime.action !== "keep" || endTime.action !== "keep" || stampImage.action !== "keep" || imageUploading;
  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);
  useEffect(() => () => {
    if (stampImage.action === "set") URL.revokeObjectURL(stampImage.previewUrl);
  }, [stampImage]);
  async function chooseStampImage(file: File | undefined) {
    if (!file) return;
    setImageError("");
    if (!["image/png", "image/jpeg"].includes(file.type)) {
      setImageError("스탬프 이미지는 PNG 또는 JPG 파일을 사용하세요.");
      return;
    }
    setImageUploading(true);
    try {
      // A phone photo is usually over 500KB: shrink it here instead of refusing it.
      const fitted = await fitImage(file, STAMP_IMAGE_MAX_BYTES);
      if ("error" in fitted) { setImageError(fitted.error); return; }
      const upload = fitted.file;
      const res = await consoleFetch(
        `/api/events/${encodeURIComponent(eventId)}/files?name=${encodeURIComponent(upload.name)}&commandId=${encodeURIComponent(randomCommandId())}`,
        { method: "POST", headers: { "content-type": upload.type }, body: upload }
      );
      const data = (await res.json().catch(() => null)) as { file?: { fileId?: unknown }; error?: unknown } | null;
      const fileId = typeof data?.file?.fileId === "string" ? data.file.fileId : "";
      if (!res.ok || !/^[A-Za-z0-9_-]{1,160}$/.test(fileId)) {
        setImageError(typeof data?.error === "string" ? data.error : "이미지를 올리지 못했습니다. 같은 파일을 다시 선택하세요.");
        return;
      }
      setStampImage({ action: "set", fileId, previewUrl: URL.createObjectURL(upload) });
    } catch {
      setImageError("이미지를 올리지 못했습니다. 연결을 확인하고 같은 파일을 다시 선택하세요.");
    } finally {
      setImageUploading(false);
    }
  }
  const hasCustomStampImage = stampImage.action === "set" || (stampImage.action === "keep" && Boolean(initial?.stampImageId));
  const stampPreview = stampImage.action === "set" ? stampImage.previewUrl
    : stampImage.action === "keep" && initial?.stampImageId ? `/api/events/${encodeURIComponent(eventId)}/files/${encodeURIComponent(initial.stampImageId)}` : null;
  const canClose = () => {
    if (!dirty && !blocked && !conflict) return true;
    return window.confirm(blocked ? "처리 결과를 아직 확인하지 못했습니다. 닫아도 서버 처리는 취소되지 않으며 원래 요청은 유지됩니다. 닫을까요?" : "작성 중인 내용이 사라집니다. 닫을까요?");
  };
  return (
    <ConsoleDialog title={initial ? "부스 편집" : pickStep ? "부스 추가 · 1/2 인증 방식" : "부스 추가 · 2/2 부스 정보"} onClose={onClose} busy={busy} canClose={canClose}>
      <ValidatedForm
        className={uiStyles.formStack}
        onSubmit={(event) => {
          event.preventDefault();
          if (conflict) return;
          if (pickStep) return;
          const changedTime = startTime.action !== "keep" || endTime.action !== "keep";
          const startValue = startTime.action === "set" ? boothTimeFromInput(startTime.value) : startTime.action === "clear" ? "" : initial?.startsAt ?? "";
          const endValue = endTime.action === "set" ? boothTimeFromInput(endTime.value) : endTime.action === "clear" ? "" : initial?.endsAt ?? "";
          if (startValue === null || endValue === null) {
            setTimeError("날짜와 시간을 모두 입력하거나 해당 시간 지우기를 선택하세요.");
            window.requestAnimationFrame(() => document.getElementById(startValue === null ? "booth-starts" : "booth-ends")?.focus());
            return;
          }
          if (changedTime && ((startTime.action === "keep" && boothTimeNeedsReview(startValue)) ||
              (endTime.action === "keep" && boothTimeNeedsReview(endValue)))) {
            setTimeError("기존 시간의 시간대나 형식을 확인할 수 없습니다. 시작과 종료를 각각 입력하거나 지워 주세요.");
            window.requestAnimationFrame(() => document.getElementById(startTime.action === "keep" && boothTimeNeedsReview(startValue) ? "booth-starts" : "booth-ends")?.focus());
            return;
          }
          if (changedTime && startValue && endValue && Date.parse(startValue) >= Date.parse(endValue)) {
            setTimeError("종료 시간은 시작 시간보다 늦어야 합니다.");
            window.requestAnimationFrame(() => document.getElementById("booth-ends")?.focus());
            return;
          }
          setTimeError("");
          onSubmit({
            ...(initial ? { id: initial.id } : null),
            name,
            zone,
            status,
            capacity: Number(capacity) || 0,
            limit: Number(limit) || 1,
            ...(ticketLocked ? null : { ticketKind, ticketQty: Number(ticketQty) || 1 }),
            ...(authMode !== (initial?.authMode ?? "") ? { authMode } : null),
            ...(stampImage.action === "set" ? { stampImage: { fileId: stampImage.fileId } } : stampImage.action === "clear" ? { stampImage: null } : null),
            ...(startTime.action !== "keep" ? { startsAt: startValue } : null),
            ...(endTime.action !== "keep" ? { endsAt: endValue } : null),
            ...(initial ? { expectedBooth: { name: initial.name, zone: initial.zone, status: initial.status,
              capacity: initial.capacity, limit: initial.limit, startsAt: initial.startsAt, endsAt: initial.endsAt,
              ticketKind: initial.ticketKind, ticketQty: initial.ticketQty, stampImage: initial.stampImageId } } : null),
          });
        }}
      >
        {conflict ? <section className={styles.deskConflict} aria-labelledby="booth-conflict-heading">
          <h3 id="booth-conflict-heading" className={styles.conflictTitle} tabIndex={-1}>다른 작업에서 부스 정보가 변경됐습니다</h3>
          <p>이번 저장은 반영되지 않았습니다. 작성 중인 내용은 그대로 있습니다. 최신 정보와 비교해 주세요.</p>
          {conflict.error ? <p role="alert">{conflict.error}</p> : null}
          {conflict.latest ? <>
            <table className={styles.deskComparison}>
              <caption>최신 부스와 내 작성 내용 비교</caption>
              <thead><tr><th scope="col">항목</th><th scope="col">최신 부스</th><th scope="col">내 작성 내용</th></tr></thead>
              <tbody>
                {[
                  { label: "이름", latest: conflict.latest.name, draft: name, changed: conflict.latest.name !== name },
                  { label: "구역", latest: conflict.latest.zone || "미지정", draft: zone || "미지정", changed: conflict.latest.zone !== zone },
                  { label: "상태", latest: BOOTH_STATUS_LABEL[conflict.latest.status] || conflict.latest.status, draft: BOOTH_STATUS_LABEL[status] || status, changed: conflict.latest.status !== status },
                  { label: "수량", latest: conflict.latest.capacity || "제한 없음", draft: Number(capacity) || "제한 없음", changed: conflict.latest.capacity !== Number(capacity) },
                  { label: "1인 횟수", latest: conflict.latest.limit, draft: limit, changed: conflict.latest.limit !== Number(limit) },
                  { label: "스탬프 이미지", latest: conflict.latest.stampImageId ? "올린 이미지" : "기본 이미지",
                    draft: stampImage.action === "keep" ? `${conflict.latest.stampImageId ? "올린 이미지" : "기본 이미지"} (최신값 유지)` : stampImage.action === "clear" ? "기본 이미지로 되돌림" : "새로 올린 이미지",
                    changed: stampImage.action !== "keep" },
                  { label: "시작 시간", latest: boothTimeLabel(conflict.latest.startsAt),
                    draft: startTime.action === "keep" ? `${boothTimeLabel(conflict.latest.startsAt)} (최신값 유지)` : startTime.action === "clear" ? "지움" : (boothTimeFromInput(startTime.value) ? boothTimeLabel(boothTimeFromInput(startTime.value)!) : "입력 확인 필요"),
                    changed: startTime.action !== "keep" },
                  { label: "종료 시간", latest: boothTimeLabel(conflict.latest.endsAt),
                    draft: endTime.action === "keep" ? `${boothTimeLabel(conflict.latest.endsAt)} (최신값 유지)` : endTime.action === "clear" ? "지움" : (boothTimeFromInput(endTime.value) ? boothTimeLabel(boothTimeFromInput(endTime.value)!) : "입력 확인 필요"),
                    changed: endTime.action !== "keep" },
                ].map(({ label, latest, draft, changed }) => <tr key={label} className={changed ? styles.comparisonChanged : undefined}>
                  <th scope="row">{label}{changed ? <span className={styles.comparisonDifference}>다름</span> : null}</th><td>{latest}</td><td>{draft}</td>
                </tr>)}
              </tbody>
            </table>
            <p>내 작성 내용으로 계속한 뒤 저장하면 위의 내 작성 내용이 적용됩니다. 직접 바꾸지 않은 시간은 최신 설정을 유지합니다.</p>
            <div className={styles.buttonRow}>
              <ProductButton type="button" className="button button-secondary" disabled={blocked || busy} onClick={() => {
                if (startTime.action === "keep") setStartTime({ action: "keep", value: boothTimeInput(conflict.latest!.startsAt) });
                if (endTime.action === "keep") setEndTime({ action: "keep", value: boothTimeInput(conflict.latest!.endsAt) });
                setTimeError(""); onResolveConflict();
              }}>내 작성 내용으로 계속</ProductButton>
              <ProductButton type="button" className="button button-secondary" disabled={blocked || busy} onClick={() => {
                setName(conflict.latest!.name); setZone(conflict.latest!.zone); setStatus(conflict.latest!.status);
                setCapacity(String(conflict.latest!.capacity)); setLimit(String(conflict.latest!.limit));
                setStampImage({ action: "keep" }); setImageError("");
                setStartTime({ action: "keep", value: boothTimeInput(conflict.latest!.startsAt) });
                setEndTime({ action: "keep", value: boothTimeInput(conflict.latest!.endsAt) });
                setTimeError(""); onResolveConflict();
              }}>최신 정보 사용</ProductButton>
            </div>
            <p>선택만으로 저장되지 않습니다. 내용을 확인한 뒤 직접 저장해 주세요.</p>
          </> : <ProductButton type="button" className="button button-secondary" onClick={onReadLatest} disabled={conflict.loading || blocked || busy}>{conflict.loading ? "최신 정보 확인 중…" : "최신 부스 확인"}</ProductButton>}
        </section> : null}
        <fieldset className={styles.dialogFields} data-booth-step={initial ? undefined : step} disabled={blocked || busy || Boolean(conflict)}>
        <legend className="sr-only">{pickStep ? "인증 방식" : "부스 정보"}</legend>
        {pickStep ? (
          <div data-booth-step-one="">
            <ConsoleChoiceGroup id="booth-auth-mode" label="이 부스의 인증 방식" layout="compare" value={authMode} onChange={(value) => setAuthMode(value as Booth["authMode"])}
              options={[
                { value: "", label: `행사 기본값 (${modeName(defaultMode)})`, description: "행사 전체에 정해 둔 방식을 따릅니다." },
                { value: "SELF", label: "셀프 스캔", description: "참가자가 부스에 붙은 QR을 자기 휴대폰으로 찍습니다." },
                { value: "STAFF", label: "운영자 확인", description: "스태프가 참가자 티켓을 확인해 인증합니다." },
              ]} />
          </div>
        ) : null}
        {!initial && !pickStep ? (
          <p className={styles.hint} data-booth-step-summary="">
            인증 방식: <strong>{authMode ? modeName(authMode) : `행사 기본값 (${modeName(defaultMode)})`}</strong>
          </p>
        ) : null}
        <div>
          <label htmlFor="booth-name">부스 이름</label>
          <input
            id="booth-name"
            type="text"
            value={name}
            onChange={(event) => setName(event.target.value)}
            aria-invalid={failure?.field === "name" || undefined}
            aria-describedby={failure ? "booth-dialog-error" : undefined}
            required
          />
        </div>
        <div>
          <label htmlFor="booth-zone">구역</label>
          <input id="booth-zone" type="text" value={zone} onChange={(event) => setZone(event.target.value)} />
        </div>
        <div>
          <label htmlFor="booth-status">상태</label>
          <select id="booth-status" value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="WAITING">대기중</option>
            <option value="OPEN">진행중</option>
            <option value="CLOSED">종료</option>
          </select>
        </div>
        {initial ? (
          <div>
            <label htmlFor="booth-auth-mode">인증 방식</label>
            <select id="booth-auth-mode" value={authMode} disabled={ticketLocked} aria-describedby="booth-auth-mode-help" onChange={(event) => setAuthMode(event.target.value as Booth["authMode"])}>
              <option value="">행사 기본값 ({defaultMode === "SELF" ? "셀프 스캔" : defaultMode === "STAFF" ? "운영자 확인" : "확인 필요"})</option>
              <option value="SELF">셀프 스캔 · 참가자가 부스 QR을 직접 스캔</option>
              <option value="STAFF">운영자 확인 · 스태프가 참가자 티켓을 확인</option>
            </select>
            <p id="booth-auth-mode-help" className={styles.hint}>{ticketLocked ? "이미 인증 기록이 있는 부스는 인증 방식을 바꿀 수 없습니다." : "이 부스만 다른 방식으로 받을 때 고릅니다. 정하지 않으면 행사 전체 방식을 따릅니다."}</p>
          </div>
        ) : null}
        <div className={styles.stampImageField}>
          <span id="booth-stamp-image-label" className={styles.stampImageLabel}>스탬프 이미지 (선택)</span>
          <div className={styles.stampImageRow}>
            <span className={styles.stampImagePreview} aria-hidden="true">
              {stampPreview ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={stampPreview} alt="" />
              ) : (
                <svg viewBox="0 0 100 100" focusable="false"><circle cx="50" cy="50" r="44" fill="#2F6B4F" /><circle cx="50" cy="50" r="31" fill="#fff" /><circle cx="50" cy="50" r="27" fill="#2F6B4F" /><path d="M36 51.5 46 61 65 40" fill="none" stroke="#fff" strokeWidth="7.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
              )}
            </span>
            <div className={styles.stampImageControls}>
              {/* Same pattern as the venue map upload: a labelled button around a visually hidden file input. */}
              <label className={`button button-secondary ${styles.stampImagePick}`} aria-disabled={imageUploading || undefined}>
                {imageUploading ? "올리는 중…" : hasCustomStampImage ? "이미지 바꾸기" : "이미지 선택"}
                <input id="booth-stamp-image" type="file" className="sr-only" accept="image/png,image/jpeg" disabled={imageUploading}
                  aria-describedby="booth-stamp-image-help" onChange={(event) => { void chooseStampImage(event.target.files?.[0]); event.target.value = ""; }} />
              </label>
              {hasCustomStampImage ? <ProductButton type="button" className="button button-quiet" disabled={imageUploading}
                onClick={() => { setStampImage({ action: "clear" }); setImageError(""); }}>기본 이미지로 되돌리기</ProductButton> : null}
            </div>
          </div>
          <p id="booth-stamp-image-help">{imageUploading ? "이미지를 올리는 중입니다…" : stampImage.action === "clear" ? "저장하면 기본 이미지로 돌아갑니다." : "정사각형 PNG·JPG를 권장합니다. 올리지 않으면 기본 스탬프 이미지가 보입니다. 저장해야 참가자 화면에 반영됩니다."}</p>
          {imageError ? <p role="alert">{imageError}</p> : null}
        </div>
        <div className={uiStyles.formGrid}>
          <div>
            <label htmlFor="booth-capacity">수량 (0=제한 없음)</label>
            <input
              id="booth-capacity"
              type="number"
              min={0}
              inputMode="numeric"
              value={capacity}
              onChange={(event) => setCapacity(event.target.value)}
            />
          </div>
          <div>
            <label htmlFor="booth-limit">참가자 1인 이용 횟수 (스탬프 칸 수)</label>
            <input
              id="booth-limit"
              type="number"
              min={1}
              max={99}
              inputMode="numeric"
              value={limit}
              onChange={(event) => setLimit(event.target.value)}
            />
          </div>
        </div>
        <div className={uiStyles.formGrid}>
          <div>
            <label htmlFor="booth-ticket-kind">이용권</label>
            <select id="booth-ticket-kind" value={ticketKind} disabled={ticketLocked} onChange={(event) => setTicketKind(event.target.value as Booth["ticketKind"])}>
              <option value="NONE">없음</option>
              <option value="INCREASE">증가</option>
              <option value="DECREASE">감소</option>
            </select>
          </div>
          <div>
            <label htmlFor="booth-ticket-qty">1회 수량 (장)</label>
            <input id="booth-ticket-qty" type="number" min={1} max={99} inputMode="numeric" value={ticketQty}
              disabled={ticketLocked || ticketKind === "NONE"} onChange={(event) => setTicketQty(event.target.value)} />
          </div>
          {ticketLocked ? <p role="note">인증 기록이 있는 부스는 이용권 유형과 수량을 바꿀 수 없습니다.</p> : null}
        </div>
        <div>
          <p id="booth-time-help">운영 시간은 한국 시간입니다. 설정하지 않은 시작·종료에는 해당 시간 제한이 없습니다. 직접 변경한 시간만 저장됩니다.</p>
          {initial && (boothTimeNeedsReview(initial.startsAt) || boothTimeNeedsReview(initial.endsAt) || storedOrderInvalid) ? <p role="note">
            기존 운영 시간을 확인하기 전에는 부스 인증을 받을 수 없습니다. {storedOrderInvalid ? "저장된 종료가 시작보다 늦지 않습니다. " : ""}새 값을 입력하거나 지우고 저장해 주세요. 기존 값은 자동으로 바뀌지 않습니다.
          </p> : null}
          <label htmlFor="booth-starts">시작 시간 (선택)</label>
          {initial?.startsAt && boothTimeNeedsReview(initial.startsAt) ? <p>저장된 시작: {boothTimeLabel(initial.startsAt)}. 새 값을 입력하거나 지우기 전에는 그대로 유지됩니다.</p> : null}
          {storedStart !== null && Number.isFinite(storedStart) && storedStart % 60000 !== 0 ? <p>저장된 시작에는 초 단위가 있습니다. 수정하지 않으면 그대로 유지하고, 수정하면 입력한 분부터 적용합니다.</p> : null}
          <input id="booth-starts" type="datetime-local" value={startTime.value} aria-describedby={["booth-time-help", startDescription ? "booth-starts-confirm" : "", timeError ? "booth-time-error" : ""].filter(Boolean).join(" ")}
            aria-invalid={Boolean(timeError) || undefined} onChange={(event) => { setStartTime({ action: "set", value: event.target.value }); setTimeError(""); }} />
          {startDescription ? <p id="booth-starts-confirm">{startTime.action === "set" ? "변경할 시간" : "화면에 표시된 시간"}: {startDescription}</p> : null}
          {initial?.startsAt || startTime.value || startTime.action !== "keep" ? <ProductButton type="button" className="button button-quiet" onClick={() => { setStartTime({ action: "clear", value: "" }); setTimeError(""); }}>시작 시간 지우기</ProductButton> : null}
          {startTime.action === "clear" ? <p role="status">저장하면 시작 시간 제한을 지웁니다.</p> : null}
        </div>
        <div>
          <label htmlFor="booth-ends">종료 시간 (선택)</label>
          {initial?.endsAt && boothTimeNeedsReview(initial.endsAt) ? <p>저장된 종료: {boothTimeLabel(initial.endsAt)}. 새 값을 입력하거나 지우기 전에는 그대로 유지됩니다.</p> : null}
          {storedEnd !== null && Number.isFinite(storedEnd) && storedEnd % 60000 !== 0 ? <p>저장된 종료에는 초 단위가 있습니다. 수정하지 않으면 그대로 유지하고, 수정하면 입력한 분부터 적용합니다.</p> : null}
          <input id="booth-ends" type="datetime-local" value={endTime.value} aria-describedby={["booth-time-help", endDescription ? "booth-ends-confirm" : "", timeError ? "booth-time-error" : ""].filter(Boolean).join(" ")}
            aria-invalid={Boolean(timeError) || undefined} onChange={(event) => { setEndTime({ action: "set", value: event.target.value }); setTimeError(""); }} />
          {endDescription ? <p id="booth-ends-confirm">{endTime.action === "set" ? "변경할 시간" : "화면에 표시된 시간"}: {endDescription}</p> : null}
          {initial?.endsAt || endTime.value || endTime.action !== "keep" ? <ProductButton type="button" className="button button-quiet" onClick={() => { setEndTime({ action: "clear", value: "" }); setTimeError(""); }}>종료 시간 지우기</ProductButton> : null}
          {endTime.action === "clear" ? <p role="status">저장하면 종료 시간 제한을 지웁니다.</p> : null}
        </div>
        {timeError ? <p id="booth-time-error" role="alert">{timeError}</p> : null}
        </fieldset>
        <DialogError failure={failure} id="booth-dialog-error" />
        {recovery}
        <ConsoleFormActions>
          {!initial && step === 2 ? (
            <ProductButton type="button" variant="ghost" onClick={() => setStep(1)} disabled={busy}>이전</ProductButton>
          ) : (
            <ProductButton type="button" className="button button-secondary" onClick={() => { if (canClose()) onClose(); }} disabled={busy}>
              취소
            </ProductButton>
          )}
          {pickStep ? (
            <ProductButton type="button" className="button button-primary" disabled={busy || blocked || Boolean(conflict)}
              onClick={() => { setStep(2); window.requestAnimationFrame(() => document.getElementById("booth-name")?.focus()); }}>다음</ProductButton>
          ) : (
            <ProductButton type="submit" className="button button-primary" disabled={busy || blocked || Boolean(conflict) || !name.trim() || imageUploading}>
              {busy ? "저장 중입니다" : imageUploading ? "이미지 올리는 중" : "부스 저장"}
            </ProductButton>
          )}
        </ConsoleFormActions>
      </ValidatedForm>
    </ConsoleDialog>
  );
}

function AssignDialog({
  busy,
  blocked,
  recovery,
  failure,
  staffAccounts,
  desks,
  booths,
  initialType,
  initialTargetId,
  initialAccountId,
  onClose,
  onSubmit,
  onDirtyChange,
}: {
  busy: boolean;
  blocked: boolean;
  recovery: ReactNode;
  failure: Failure | null;
  staffAccounts: Account[];
  desks: Desk[];
  booths: Booth[];
  initialType: string;
  initialTargetId?: string;
  initialAccountId?: string;
  onClose: () => void;
  onSubmit: (payload: Record<string, unknown>) => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const [accountId, setAccountId] = useState(initialAccountId ?? "");
  const [type, setType] = useState(initialType);
  // Row-level opens preselect their target, team handoffs preselect their
  // person; the dialog never submits on its
  // own, so the operator still picks staff and confirms. The pristine preset
  // (no staff chosen yet) is not dirty, keeping the canClose gate truthful.
  const [targetId, setTargetId] = useState(initialTargetId ?? "");
  const dirty = accountId !== (initialAccountId ?? "") || type !== initialType || targetId !== (initialTargetId ?? "");
  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);
  const canClose = () => {
    if (!dirty && !blocked) return true;
    return window.confirm(blocked ? "처리 결과를 아직 확인하지 못했습니다. 닫아도 서버 처리는 취소되지 않으며 원래 요청은 유지됩니다. 닫을까요?" : "작성 중인 내용이 사라집니다. 닫을까요?");
  };
  const targets = type === "DESK" ? desks : booths;
  const currentTarget = targets.some((target) => target.id === targetId) ? targetId : "";
  // A preset target can go stale while the dialog is open (deleted desk or
  // booth, or booths hidden after the feature switch): the save button would
  // only sit disabled with no reason, so the mismatch reads out loud.
  const targetStale = targetId !== "" && currentTarget === "";
  return (
    <ConsoleDialog title="스태프 배정" onClose={onClose} busy={busy} canClose={canClose}>
      <ValidatedForm
        className={uiStyles.formStack}
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit({ accountId, type, targetId: currentTarget });
        }}
      >
        <fieldset className={styles.dialogFields} disabled={blocked || busy}>
        <legend className="sr-only">스태프 배정 정보</legend>
        <div>
          <label htmlFor="assign-account">현장 스태프</label>
          <select
            id="assign-account"
            value={accountId}
            onChange={(event) => setAccountId(event.target.value)}
            aria-invalid={failure?.field === "accountId" || undefined}
            aria-describedby={failure ? "assign-dialog-error" : undefined}
            required
          >
            <option value="">선택하세요</option>
            {staffAccounts.map((account) => (
              <option key={account.id} value={account.id}>{account.name}</option>
            ))}
          </select>
          {!staffAccounts.length ? (
            <p className="notice" role="status">
              배정할 수 있는 활성 현장 스태프 계정이 없습니다.{" "}
              <ProductLink href="/console/team">팀·권한에서 현장 스태프 초대</ProductLink>하면
              수락한 계정을 여기서 데스크·부스로 지정할 수 있습니다.
              초대 수락 후 다시 여세요. 닫기 전 고른 데스크·부스 대상은 유지됩니다.
            </p>
          ) : null}
        </div>
        <div>
          <label htmlFor="assign-type">업무 종류</label>
          <select
            id="assign-type"
            value={type}
            onChange={(event) => {
              setType(event.target.value);
              setTargetId("");
            }}
          >
            <option value="DESK">데스크</option>
            {booths.length ? <option value="BOOTH">부스</option> : null}
          </select>
        </div>
        <div>
          <label htmlFor="assign-target">담당 대상</label>
          <select
            id="assign-target"
            value={currentTarget}
            onChange={(event) => setTargetId(event.target.value)}
            aria-invalid={failure?.field === "targetId" || undefined}
            aria-describedby={failure ? "assign-dialog-error" : undefined}
            required
          >
            <option value="">선택하세요</option>
            {targets.map((target) => (
              <option key={target.id} value={target.id}>
                {target.name}
                {"mode" in target && target.mode === "tablet" ? " (태블릿)" : "mode" in target && target.mode === "kiosk" ? " (키오스크)" : ""}
                {"action" in target ? ` · ${DESK_ACTION_LABEL[target.action || ""] ?? "방향 확인 필요"}` : ""}
              </option>
            ))}
          </select>
          {targetStale ? (
            <p className="notice" role="alert">
              선택한 담당 대상을 찾을 수 없습니다. 삭제되었거나 부스 인증 방식이 바뀌어 목록에서 빠졌습니다.
              담당 대상을 다시 선택하세요.
            </p>
          ) : null}
        </div>
        </fieldset>
        <DialogError failure={failure} id="assign-dialog-error" />
        {recovery}
        <ConsoleFormActions>
          <ProductButton type="button" className="button button-secondary" onClick={() => { if (canClose()) onClose(); }} disabled={busy}>
            취소
          </ProductButton>
          <ProductButton
            type="submit"
            className="button button-primary"
            disabled={busy || blocked || !accountId || !currentTarget}
          >
            {busy ? "배정 중입니다" : "배정 저장"}
          </ProductButton>
        </ConsoleFormActions>
      </ValidatedForm>
    </ConsoleDialog>
  );
}

"use client";

import ProductButton from "../ui/ProductButton";

import ValidatedForm from "../ui/ValidatedForm";
import NameTagPrint, { NAMETAG_PAPERS, readNameTagPreferences, saveNameTagPreference, type NameTagIdentity, type NameTagPaper } from "../ui/NameTagPrint";
import { SUFFIX_GAP_MS, createScanBuffer, fieldScanAction, type ScanMeta } from "./scanner-input";
import { deskForDirection, readDeviceDesk, readDevicePreferences, rememberDeviceDesk, saveDevicePreferences } from "./device-desk";
import { DESK_HOLD_REFUSED_NOTICE, deskHoldActive, deskHoldNote, deskHoldStep } from "./desk-hold";
import { useDeskShortcuts, type DeskKeyName } from "./desk-shortcuts";
import DeskRecentPanel from "./DeskRecentPanel";
import { maskPhone, registrationTypeLabel, useDeskParticipant } from "./use-desk-participant";
import { deskCounts } from "./desk-counts";
import { ArrivalList, ArrivalNow, ArrivalPrinter, sendDeskCommand, useCurrentArrival, useDeskArrivals, type DeskArrival } from "./DeskArrivals";
import { GatePosters } from "../console/events/[id]/operations/DeskPoster";
import { useConsoleDraftGuard } from "../console/console-draft-guard";


import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import ProductLink from "../ui/ProductLink";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import QRCode from "react-qr-code";
import { loginHrefForLocation } from "../auth-redirect";
import { boothModeOf, buildStaffScopes, checksTaken, consoleScope, resolveStaffScopeId, type StaffScope } from "./staff-scope";
import { readStaffBootstrap, staffReadErrorMessage } from "./staff-bootstrap";
import {
  buildCorrectionPending,
  isCorrectionLocked,
  type CorrectionPending,
} from "./correction-retry";
import {
  describeWorkingOrg,
  isSelectionRequiredError,
  resolveStaffLeave,
} from "./staff-org-guard";
import {
  abandonOperatorAttempt,
  ensureOperatorContext,
  isOrganizationContextBlock,
  operatorFetch,
} from "../../lib/operator-context";
import { OrganizationContextNotice } from "../OrganizationSwitcher";
import StaffAccountMenu from "./StaffAccountMenu";
import { BackIcon, BangIcon, CheckIcon, ClockIcon, CopyIcon, GiftIcon, InfoIcon, KeyIcon, ListIcon, MoreIcon, RefreshIcon, SearchIcon, UserPlusIcon, XIcon } from "../console/console-ui/ConsoleIcons";
import RowMenu, { type RowMenuItem } from "../console/console-ui/RowMenu";
import Switch from "../console/console-ui/Switch";
import { CameraIcon } from "./StaffIcons";
import { StaffNote, StaffPill, type StaffPillTone } from "./StaffStatus";
import { useOperatorContextSnapshot } from "./use-operator-context";
import { useLiveReload } from "../../lib/live-changes";
import { STAFF_OFFLINE_MESSAGE, STAFF_SLOW_MESSAGE, useStaffConnection } from "./use-staff-connection";
import { useEventReceipts } from "../../lib/use-event-receipts";
import { forgetOperatorReceipt } from "../../lib/operator-receipts";
import OperatorReceiptRecovery from "../ui/OperatorReceiptRecovery";
import { boothCanAttempt, boothOperatingStatus, boothScheduleTime, isBoothContextChanged } from "../../lib/booth-availability";
import { readServerClock, type ServerClock } from "../../lib/server-clock";
import { randomCommandId } from "../../lib/command-id";
import prizeStyles from "./staff-event-work.module.css";
import cameraStyles from "../camera-scan.module.css";
import ConsoleDialog, { DialogsHeldContext } from "../console/console-ui/ConsoleDialog";
import ConsoleEmptyState from "../console/console-ui/ConsoleEmptyState";
import { useActionConfirm } from "../console/console-ui/useActionConfirm";
import { playScanFeedback, primeScanFeedback, type ScanTone } from "./scan-feedback";
import { resendableStatus, scanAnswerMs, scanResendDelay } from "./scan-resend";

// The scanner (and its decoder) loads only when the operator opens it: the
// field screen never pays for jsQR until the first scan.
const CameraScan = dynamic(() => import("../CameraScan"), {
  ssr: false,
  loading: () => <p className={prizeStyles.cameraLoading} role="status">카메라를 준비하고 있습니다.</p>,
});

// A staff screen can stay open across an assigned booth's start or end.
// Recalculate at the next boundary without fetching or changing any write
// state; the server still decides whether each actual visit is accepted.
function useBoothScheduleClock(booths: StaffScope["booths"] | undefined, active: boolean, clock: ServerClock | null) {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!active || !booths) return;
    let timer: number | undefined;
    const update = () => {
      window.clearTimeout(timer);
      const current = readServerClock(clock);
      setTick((value) => value + 1);
      let delay = 60_000;
      for (const booth of booths) {
        if (!current) break;
        if (booth.status !== "OPEN" && booth.status !== "WAITING") continue;
        const start = boothScheduleTime(booth.startsAt);
        const end = boothScheduleTime(booth.endsAt);
        const uncertainty = current.uncertaintyMs;
        for (const boundary of [start === null ? null : start - uncertainty, start === null ? null : start + uncertainty,
          end === null ? null : end - uncertainty, end === null ? null : end + uncertainty + 1]) {
          if (boundary !== null && Number.isFinite(boundary) && boundary > current.now) {
            delay = Math.min(delay, boundary - current.now + 20);
          }
        }
      }
      timer = window.setTimeout(update, delay);
    };
    const onVisible = () => { if (document.visibilityState === "visible") update(); };
    update();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", update);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", update);
    };
  }, [active, booths, clock]);
  return readServerClock(clock);
}

type DeskReward = { id: string; name: string; status: string; method: string; issue?: string };
type RewardLookup = { ticket: string } | { participantId: string; verificationId: string };
class SettledRewardError extends Error {
  constructor(message: string, readonly status: "RECEIVED" | "CANCELLED") {
    super(message);
  }
}
/** 서버의 REWARD_DESK_CHANGED와 같은 말. */
const REWARD_DESK_ONLY = "받고 있는 퇴장 출입구에서만 경품을 처리할 수 있습니다.";
class RewardContextError extends Error {
  constructor(message: string, readonly reason: "desk" | "identity") { super(message); }
}

type ManualHandoffCandidate = { person: DeskParticipant; count: number; sameNameCount: number };

function StaffIdentityHandoff({
  eventId,
  eventName,
  placeName,
  actionLabel,
  candidate,
  disabled,
}: {
  eventId: string;
  eventName: string;
  placeName: string;
  actionLabel: string;
  candidate: ManualHandoffCandidate;
  disabled: boolean;
}) {
  const [fallbackVisible, setFallbackVisible] = useState(false);
  const [copyStatus, setCopyStatus] = useState("");
  const fallbackRef = useRef<HTMLTextAreaElement>(null);
  const person = candidate.person;
  const company = person.company.trim() || "소속 미입력";
  const handoffPath = `/console/events/${encodeURIComponent(eventId)}/participants`;
  const handoffText = [
    "현장 참가자 확인 요청",
    `행사: ${eventName}`,
    `업무 위치: ${placeName} · ${actionLabel}`,
    `명단 확인 대상: ${person.name} · ${company}`,
    `같은 이름 후보: ${candidate.sameNameCount}명 · 같은 이름·소속 후보: ${candidate.count}명`,
    `행사 참가자 명단: ${typeof window === "undefined" ? handoffPath : new URL(handoffPath, window.location.origin).href}`,
    "요청: 참가자 명단에서 이름·소속·마스킹된 연락처를 확인해 대상을 특정해 주세요. 대상 확인 후 티켓이 없거나 사용할 수 없으면 참가자 상세에서 검토 재발급하고, 새 QR·코드를 참가자에게 전달해 주세요. 스태프는 이 업무 화면에서 새 QR·코드를 다시 스캔합니다.",
  ].join("\n");

  useEffect(() => {
    if (!fallbackVisible) return;
    fallbackRef.current?.focus();
    fallbackRef.current?.select();
  }, [fallbackVisible]);

  async function copyHandoff() {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("clipboard unavailable");
      await navigator.clipboard.writeText(handoffText);
      setFallbackVisible(false);
      setCopyStatus("확인 요청을 복사했습니다. 현장 책임자에게 직접 전달하세요.");
    } catch {
      setFallbackVisible(true);
      setCopyStatus("자동 복사를 할 수 없습니다. 아래 문구가 선택됐습니다. 직접 복사해 책임자에게 전달하세요.");
    }
  }

  return (
    <section className={prizeStyles.manualHandoffCandidate} aria-label={`${person.name} 책임자 확인 요청`}>
      <p><strong>{person.name}</strong> · {company} · 같은 이름 {candidate.sameNameCount}명 · 같은 이름·소속 {candidate.count}명</p>
      <ProductButton type="button" variant="primary" aria-label={`${person.name} ${company} 책임자 확인 요청 복사`} disabled={disabled} onClick={() => void copyHandoff()}>
        책임자 확인 요청 복사
      </ProductButton>
      {copyStatus ? <p role="status">{copyStatus}</p> : null}
      {fallbackVisible ? (
        <label className={prizeStyles.manualHandoffFallback}>
          책임자에게 전달할 확인 요청
          <textarea ref={fallbackRef} readOnly rows={8} value={handoffText} onFocus={(event) => event.currentTarget.select()} />
        </label>
      ) : null}
    </section>
  );
}

function canHandOutReward(reward: DeskReward): boolean {
  const method = reward.method.trim().toUpperCase();
  return !method || method === "ONSITE";
}
/** 퇴장하는 사람을 세울 경품인지: 지금 건넬 것과 확인이 필요한 것. 이미 받았거나 취소된 것, 운영자가 따로 보내는 기프티콘은 세우지 않는다. */
function awaitsHandout(reward: DeskReward): boolean {
  return canHandOutReward(reward) && reward.status !== "RECEIVED" && reward.status !== "CANCELLED";
}

type RewardParticipant = { id: string; name: string; company: string; verificationId: string; ticket: string };
type DeskParticipant = { id: string; name: string; company: string; group: string; status: string; inside: boolean | null; everIn: boolean | null; attendanceReview: boolean | null };
type AppliedReceiptDetail = { eventId?: string; commandId?: string; command?: string; userId?: string; organizationId?: string };
type DeskDirection = "IN" | "OUT";
type DeskDirectionReview = { from: DeskDirection | null; to: DeskDirection | null };

function deskDirection(value: unknown): DeskDirection | null {
  return value === "IN" || value === "OUT" ? value : null;
}

type ScanPlace = { task: "desk" | "booth"; placeName: string; actionLabel: string };
type PendingScan = {
  eventId: string;
  assignmentId: string;
  command: "check.scan" | "booth.visit";
  payload: { deskId: string; expectedAction: "IN" | "OUT" } & ({ ticket: string } | { participantId: string; expectedIdentity: { name: string; company: string } })
    | { boothId: string; ticket: string };
  commandId: string;
  attempt: string;
  place: ScanPlace;
  targetLabel?: string;
  uncertain: boolean;
  firstSentAt: number;
  sends: number;
};

const SCAN_HISTORY_NOTICES = {
  CORRECTED: "이 출입 기록은 이미 정정됐습니다.",
  SUPERSEDED: "이 요청 이후 다른 출입이 기록됐습니다.",
  PARTICIPANT_CHANGED: "이 요청 이후 참가 상태가 바뀌었습니다.",
  UNAVAILABLE: "이 기록이 현재 출입 상태에 해당하는지 확인할 수 없습니다.",
};
type ScanRecordStatus = keyof typeof SCAN_HISTORY_NOTICES;

type ScanResult =
  | { kind: "idle" }
  | { kind: "ok"; participantId: string; name: string; action: string; reentry: boolean; booth?: string; place: ScanPlace; checkId?: string; correctionChanged?: true; recordStatus?: ScanRecordStatus; stampGoalPrize?: string }
  | { kind: "failed"; message: string; uncertain: boolean; place: ScanPlace; requestTicket: string; requestTarget?: string; resendIn?: number | null; resent?: boolean; deskRefreshRequired?: boolean; sourceRefreshRequired?: boolean; manualRefreshRequired?: boolean; boothLimitReached?: boolean; alreadyIn?: boolean; alreadyOut?: boolean; alreadyName?: string; alreadyAt?: string; attendanceReviewRequired?: boolean; eligibilityReviewRequired?: boolean; admissionHold?: { waiting: boolean; canApprove?: boolean; name?: string; company?: string; code?: string }; signedOut?: boolean };

function parseRewardList(value: unknown): DeskReward[] | null {
  if (!Array.isArray(value)) return null;
  const rewards: DeskReward[] = [];
  const ids = new Set<string>();
  for (const item of value) {
    if (typeof item !== "object" || item === null || Array.isArray(item)) return null;
    const reward = item as Record<string, unknown>;
    if (typeof reward.id !== "string" || !reward.id || ids.has(reward.id) ||
        typeof reward.name !== "string" || !reward.name || typeof reward.status !== "string" || typeof reward.method !== "string") return null;
    ids.add(reward.id);
    rewards.push({ id: reward.id, name: reward.name, status: reward.status, method: reward.method });
  }
  return rewards;
}

// Recent checks read in queue order; a bare name is not enough to verify the
// last scan while a line is moving.
function formatCheckTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "시각 확인 중";
  // "오후 3:14", not "오후 03:14": a leading zero on the hour reads as a typo to the person at the door.
  return new Intl.DateTimeFormat("ko-KR", { hour: "numeric", minute: "2-digit" }).format(date);
}

// When a ticket is scanned in again the server names who is already inside and
// when they got in. Both are optional extras: a missing or odd value leaves the
// plain "이미 입장했습니다" notice.
function alreadyInDetails(value: unknown): { alreadyName?: string; alreadyAt?: string } {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  const details = value as { name?: unknown; firstCheckedInAt?: unknown };
  const name = typeof details.name === "string" ? details.name.trim() : "";
  const at = typeof details.firstCheckedInAt === "string" && !Number.isNaN(new Date(details.firstCheckedInAt).getTime()) ? details.firstCheckedInAt : "";
  return { ...(name ? { alreadyName: name } : {}), ...(at ? { alreadyAt: at } : {}) };
}

// The exit counterpart names who already left and when.
function alreadyOutDetails(value: unknown): { alreadyName?: string; alreadyAt?: string } {
  if (typeof value !== "object" || value === null) return {};
  const details = value as { name?: unknown; lastCheckedOutAt?: unknown };
  return alreadyInDetails({ name: details.name, firstCheckedInAt: details.lastCheckedOutAt });
}

// Refusals that wait for the event lead (ADMISSION_HOLDS in server/commands/operations.js).
const ADMISSION_HOLD_CODES = ["TICKET_APPROVAL_PENDING", "TICKET_WAITLISTED", "TICKET_PAYMENT_REQUIRED"];

// A hold names the blocked person only when this desk request may approve them
// (AGENCY, or a MANAGER with participant.status). Plain staff keeps the old
// generic card, so nothing about who is pending spreads further than the work.
function admissionHoldDetails(value: unknown, code = ""): { waiting: boolean; canApprove: boolean; name: string; company: string; code: string } {
  const details = typeof value === "object" && value !== null ? value as { waiting?: unknown; canApprove?: unknown; participant?: unknown } : null;
  const person = typeof details?.participant === "object" && details.participant !== null
    ? details.participant as { name?: unknown; company?: unknown }
    : null;
  const name = typeof person?.name === "string" ? person.name.trim() : "";
  return {
    waiting: details?.waiting === true,
    canApprove: details?.canApprove === true && name !== "",
    name,
    company: typeof person?.company === "string" ? person.company.trim() : "",
    code,
  };
}

// How often an idle, visible desk screen re-reads its staff scope (HD8).
const DESK_POLL_MS = 15000;
const SCAN_RESENDING_MESSAGE = "연결되면 저절로 이어집니다.";

function deskFromAddress(): { id: string; direction: DeskDirection | null } {
  const query = new URLSearchParams(window.location.search);
  return { id: query.get("desk") ?? "", direction: deskDirection(query.get("as") ?? "") };
}

function rememberDeskInAddress(id: string, direction: DeskDirection) {
  const address = new URL(window.location.href);
  address.searchParams.set("desk", id);
  address.searchParams.set("as", direction);
  window.history.replaceState(window.history.state, "", address);
}

// A direction change that is still waiting for an answer must be asked again after a reload.
function forgetConfirmedDirection(id: string) {
  const address = new URL(window.location.href);
  if (address.searchParams.get("desk") !== id || !address.searchParams.has("as")) return;
  address.searchParams.delete("as");
  window.history.replaceState(window.history.state, "", address);
}

// The console's 출입 관리 opens straight onto one desk: the first running entry desk, else the
// first running one. A computer that already worked here goes back to its own desk (HD9); on
// reload the address carries the choice.
function mainDesk(scope: StaffScope) {
  const own = readDeviceDesk(scope.eventId);
  const ownDesk = own.as ? scope.desks.find((desk) => desk.id === own[own.as as "IN" | "OUT"] && desk.open !== false && desk.action === own.as) : undefined;
  if (ownDesk) return ownDesk;
  const running = scope.desks.filter((desk) => desk.open !== false);
  return running.find((desk) => desk.action === "IN") ?? running[0] ?? scope.desks[0];
}

// The desk to start on: the one the address names with a confirmed direction, or the only
// one there is. Without that, several desks stay the person's choice.
function initialDesk(scope: StaffScope) {
  const address = deskFromAddress();
  const named = address.direction ? address.id : "";
  // 주소가 데스크를 가리키는데 이 행사 범위에 없으면(삭제됐거나 배정 밖) 다른 데스크를 대신 고르지 않는다. 화면이 안내를 보인다.
  if (address.id && !scope.desks.some((desk) => desk.id === address.id)) return undefined;
  return scope.desks.find((desk) => desk.id === named) ?? (scope.desks.length === 1 ? scope.desks[0] : undefined);
}

// 처음 불러올 때 주소의 ?desk=가 가리킨 데스크가 범위에 없으면 그 id. 없으면 빈 문자열.
function addressDeskMissing(scope: StaffScope): string {
  const id = deskFromAddress().id;
  return id && !scope.desks.some((desk) => desk.id === id) ? id : "";
}

function identityKey(person: Pick<DeskParticipant, "name" | "company">): string {
  return `${person.name.trim().toLowerCase()}\u0000${person.company.trim().toLowerCase()}`;
}

// The browser cannot tell whether a printer is attached, so automatic printing starts off and
// only a staff member who turned it on on this computer keeps it on.
const KIOSK_PRINT_STEPS = [
  "이 컴퓨터의 기본 프린터를 명찰 프린터로 정합니다.",
  "Chrome을 모두 닫습니다.",
  "Chrome 바로가기의 속성에서 「대상」 맨 뒤에 한 칸 띄고 --kiosk-printing 을 붙입니다.",
  "그 바로가기로 다시 엽니다. 행사 전에 실제 프린터로 한 장 뽑아 보세요.",
] as const;
const AUTO_PRINT_OFF_HINT = "명찰 프린터가 연결된 컴퓨터에서만 켜세요.";
const AUTO_PRINT_ON_HINT = "이 컴퓨터의 기본 프린터로 바로 보냅니다. 프린터가 없으면 끄세요.";

async function readNameTagIdentity(eventId: string, participantId: string, confirmedName: string,
  checkId: string | undefined, context: string, signal: AbortSignal): Promise<NameTagIdentity> {
  const unavailable = "최신 참가자 정보를 확인하지 못했습니다. 연결과 업무 권한을 확인한 뒤 다시 시도하세요.";
  try {
    const { status, state } = await readStaffBootstrap(new AbortController(), signal);
    if (status !== 200 || !state || !Array.isArray(state.events)) throw new Error(unavailable);
    const event = state.events.find((item) => item?.id === eventId);
    const workspace = state.workspaces?.[eventId];
    if (!event || typeof event.name !== "string" || !workspace || workspace.participantsAvailable !== true ||
        workspace.checksAvailable !== true || !Array.isArray(workspace.participants) || !Array.isArray(workspace.assignments) ||
        // Still allowed to run a desk here: a staff desk assignment, or an operator's field permission.
        !buildStaffScopes(state.events, state.workspaces ?? {}, state).some((item) => item.eventId === eventId && item.assignments.length > 0)) {
      throw new Error(unavailable);
    }
    const matches = workspace.participants.filter((item): item is Record<string, unknown> =>
      typeof item === "object" && item !== null && !Array.isArray(item) && (item as Record<string, unknown>).id === participantId);
    const person = matches[0];
    if (matches.length !== 1 || typeof person.name !== "string" || typeof person.company !== "string" ||
        typeof person.status !== "string" || typeof person.inside !== "boolean") throw new Error(unavailable);
    // A name tag can be printed again later (also after the person left): it needs an approved person
    // and, below, an uncorrected IN record. Printing never changes anyone's inside/outside state.
    if (person.name !== confirmedName || person.status !== "APPROVED" || person.revoked === true) {
      throw new Error("참가자 정보나 입장 상태가 바뀌었습니다. 현장 책임자에게 확인해 주세요.");
    }
    if (checkId && (!Array.isArray(workspace.checks) || !workspace.checks.some((item) =>
      item && item.id === checkId && item.participantId === participantId && item.action === "IN" && item.corrected === false))) {
      throw new Error("입장 기록을 확인하지 못했습니다. 현장 책임자에게 확인해 주세요.");
    }
    return { name: confirmedName, company: person.company, eventName: event.name, context };
  } catch (failure) {
    if (signal.aborted) throw failure;
    if (failure instanceof Error && (failure.message === unavailable || failure.message.startsWith("참가자 정보나") || failure.message.startsWith("입장 기록을"))) throw failure;
    throw new Error(unavailable);
  }
}

// Timers and one-shot feedback live in tiny components so the long screen
// body gains no hooks after its early returns: mounting starts them, a new
// result (a new key) restarts them, unmounting cancels them.
function AutoAdvance({ ms, onAdvance }: { ms: number; onAdvance: () => void }) {
  const advance = useRef(onAdvance);
  advance.current = onAdvance;
  useEffect(() => {
    const timer = window.setTimeout(() => advance.current(), ms);
    return () => window.clearTimeout(timer);
  }, [ms]);
  return null;
}

// A USB or Bluetooth scanner types the ticket and presses Enter. It works without any
// field focused, so the desk never opens a drawer between two people.
const DESK_HOLD_PANEL = '[aria-label="스캔 결과 상세"][data-hold]';
// 코드 칸(#staff-ticket, #reward-lookup-ticket)과 이름 검색(#staff-manual-search)에 포커스가 있어도 키를 스캔 버퍼에 먹인다(HD7). 한글 입력기가 켜진 채 찍으면
// 칸에는 한글이 쌓이지만, 물리 키로 되살린 코드는 맞다. 스캐너 속도의 티켓 모양 버스트만 칸의 제출 대신 직접 처리한다(규칙은 scanner-input.ts의 fieldScanAction).
const SCAN_FIELDS = new Set(["staff-ticket", "reward-lookup-ticket", "staff-manual-search"]);
// 가로챈 스캔 직후 입력기가 늦게 확정하는 한글이 칸에 남지 않게, 그 짧은 시간 동안 세 칸의 onChange는 무시한다(칸은 상태 값으로 되돌아간다).
let fieldScanHandledAtMs = -Infinity;
function lateImeInput(): boolean { return performance.now() - fieldScanHandledAtMs <= SUFFIX_GAP_MS; }
function ScannerKeys({ onScan, onFieldScan }: { onScan: (code: string) => void; onFieldScan: (fieldId: string, code: string) => void }) {
  const handler = useRef(onScan);
  handler.current = onScan;
  const fieldHandler = useRef(onFieldScan);
  fieldHandler.current = onFieldScan;
  useEffect(() => {
    // 티켓 모양이 아닌 긴 입력(오독·다른 바코드)이 Enter로 끝나면 그 Enter가 포커스된 버튼을 누르지 않게 한다(H03: 「다음 참가자」).
    let misread = false;
    const read = createScanBuffer(500, () => { misread = true; });
    const fieldMeta: ScanMeta = { maxGap: Infinity, avgGap: Infinity, stale: false };
    const readField = createScanBuffer(500, undefined, fieldMeta);
    // 사람이 치다 만 글자가 다른 칸의 스캔에 섞이지 않게, 포커스가 칸으로 올 때마다 버퍼를 비운다.
    const onFocusIn = (event: FocusEvent) => { if (event.target instanceof HTMLInputElement && SCAN_FIELDS.has(event.target.id)) readField.reset(); };
    let fieldHandledAt = -Infinity;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target;
      if (target instanceof HTMLInputElement && SCAN_FIELDS.has(target.id)) {
        const ends = event.code === "Enter" || event.code === "NumpadEnter" || event.code === "Tab";
        // 한글 입력기는 Enter에서 조합을 확정하며 키 입력을 한 번 더 보내기도 한다(229·isComposing). 같은 스캔의 뒤꼬리는 삼킨다.
        if (ends && event.timeStamp - fieldHandledAt <= SUFFIX_GAP_MS) { event.preventDefault(); event.stopPropagation(); return; }
        const scan = readField(event);
        if (!scan || fieldScanAction(scan, target.value, fieldMeta, target.id === "staff-manual-search") !== "intercept") return;
        event.preventDefault();
        event.stopPropagation();
        fieldHandledAt = event.timeStamp;
        fieldScanHandledAtMs = performance.now();
        // 조합 중인 한글이 나중에 칸에 확정되어 코드를 덮지 않게, 먼저 포커스를 빼 확정시킨 뒤 바로 칸으로 되돌린다.
        // 되돌린 포커스가 제출 시점의 포커스(scanFocusAtSubmitRef)가 되어, 영문 상태와 똑같이 결과 뒤 주 동작 버튼으로 옮겨 간다.
        target.blur();
        target.focus();
        fieldHandler.current(target.id, scan);
        return;
      }
      // The code fields and a written reason keep their own typing and Enter.
      if (target instanceof HTMLTextAreaElement ||
          (target instanceof HTMLInputElement && (target.id === "staff-ticket" || target.id === "reward-lookup-ticket" ||
            target.id === "staff-manual-search" || target.id === "staff-reentry-reason" || target.id === "correct-reason"))) return;
      // H03: Enter·Tab을 누르고 있어 생기는 되풀이가 「명찰 인쇄」·「다음 참가자」를 연달아 누르지 않게 한다(한 명씩 처리 중에만).
      if (event.repeat && (event.key === "Enter" || event.key === "Tab") && document.querySelector(DESK_HOLD_PANEL)) { event.preventDefault(); return; }
      misread = false;
      const code = read(event);
      if (misread && !(target instanceof HTMLInputElement || target instanceof HTMLSelectElement || (target instanceof HTMLElement && target.isContentEditable))) event.preventDefault();
      if (!code) return;
      event.preventDefault();
      event.stopPropagation();
      handler.current(code);
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("focusin", onFocusIn, true);
    return () => { window.removeEventListener("keydown", onKey, true); window.removeEventListener("focusin", onFocusIn, true); };
  }, []);
  return null;
}

// 노트북 데스크 단축키: the rules (which keys, when they stay off) live in desk-shortcuts.ts; this only mounts them.
function DeskKeys({ enabled, handlers }: { enabled: boolean; handlers: Partial<Record<DeskKeyName, () => void>> }) {
  useDeskShortcuts(enabled, handlers);
  return null;
}

// 한 명씩 처리 중 주 동작 버튼이 바뀌거나(인쇄 → 다음 참가자) 다시 켜지면(자동 출력 대기 → 전송) 포커스가 몸통에 떨어져 있을 때 새 주 동작으로 옮긴다.
// 조기 return 뒤에서 훅을 늘리지 않으려고 작은 컴포넌트로 둔다.
function HoldFocus({ stepKey, result, panel, target, onRelease }: { stepKey: string; result: unknown; panel: React.RefObject<HTMLElement | null>; target: React.MutableRefObject<HTMLButtonElement | null>; onRelease: () => void }) {
  // 보류가 어떤 길로든 끝나면(다음 참가자, 정정, 키오스크 전환, 데스크 변경) 남은 거절 안내를 지운다.
  useEffect(() => { if (!stepKey) onRelease(); }, [stepKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!stepKey) return;
    const node = target.current;
    const active = document.activeElement;
    if (active && active !== document.body && active !== node) return;
    showHeld(panel.current);
    if (node && !node.disabled) node.focus({ preventScroll: true });
  }, [stepKey, result, panel, target]);
  return null;
}

/** 붙잡고 있는 결과의 이름을 보이게 한다. 휴대폰에서는 페이지가 움직인다: 아래에 붙은 버튼 줄이 이름을 가리지 않을 만큼만, 이미 다 보이면 그대로. */
function showHeld(panel: HTMLElement | null) {
  if (!panel) return;
  panel.scrollTop = 0;
  panel.scrollIntoView({ block: panel.getBoundingClientRect().top < 0 ? "start" : "nearest", behavior: "instant" });
}

// 경품 하나를 건네면 누르던 버튼이 사라진다. 갈 곳을 잃은 포커스를 남은 경품의 버튼으로, 다 건넸으면 「다음 참가자」로 옮긴다.
function PrizeFocus({ left, next }: { left: number; next: React.MutableRefObject<HTMLButtonElement | null> }) {
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const active = document.activeElement;
      if (left && active && active !== document.body) return;
      const button = left ? next.current?.closest('[role="dialog"]')?.querySelector<HTMLButtonElement>("li button:not(:disabled)") : null;
      (button ?? next.current)?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [left, next]);
  return null;
}

function ScanFeedback({ tone, enabled }: { tone: ScanTone; enabled: boolean }) {
  useEffect(() => { playScanFeedback(tone, enabled); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

// Sends an unanswered scan again by itself (see scan-resend.ts): after its wait, or at once when the device comes back
// online. A small component, so no hook is added after the early returns.
function ScanResend({ wait, paused, onSend }: { wait: number; paused: boolean; onSend: () => void }) {
  const sendRef = useRef(onSend); sendRef.current = onSend;
  useEffect(() => {
    if (paused) return;
    const send = () => sendRef.current();
    const timer = window.setTimeout(send, wait);
    window.addEventListener("online", send);
    return () => { window.clearTimeout(timer); window.removeEventListener("online", send); };
  }, [wait, paused]);
  return null;
}

// `embedded` is the console's 입장·퇴장 screen: same work, light face, no staff header.
export type EmbeddedDesk = {
  slug: string; publicBase: string | null; setupHref: string;
  /** 제목 줄의 ⋯ 자리와, 그 안에 함께 넣을 것(입장·퇴장 화면이 정한다). */ menuSlot?: HTMLElement | null; menuItems?: RowMenuItem[];
  /** 현장 등록 주소. 권한이 없으면 없다. */ onsiteHref?: string | null;
};

export default function StaffEventWork({ eventId, embedded }: { eventId: string; embedded?: EmbeddedDesk }) {
  const router = useRouter();
  const targetEventId = resolveStaffScopeId(eventId);
  const pendingScanIdRef = useRef(new Map<string, string>());
  const pendingScanRef = useRef<PendingScan | null>(null);
  const scanBusyRef = useRef(false);
  const loadRequestRef = useRef<AbortController | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  // A read or write was refused because the login ended mid-shift. Nothing is redirected or
  // cleared; the next successful read lifts it.
  const [sessionExpired, setSessionExpired] = useState(false);
  const [scope, setScope] = useState<StaffScope | null>(null);
  const [missingAssignment, setMissingAssignment] = useState(false);
  const [assignmentStale, setAssignmentStale] = useState(false);
  const [deskDirectionReviews, setDeskDirectionReviews] = useState<Record<string, DeskDirectionReview>>({});
  const [confirmingDirection, setConfirmingDirection] = useState(false);
  const confirmedDeskDirectionsRef = useRef(new Map<string, DeskDirection>());
  const deskDirectionReviewsRef = useRef<Record<string, DeskDirectionReview>>({});
  const lastLoadedScopeRef = useRef<StaffScope | null>(null);
  const directionConfirmRef = useRef(false);
  const [task, setTask] = useState<"desk" | "booth">("desk");
  const [deskId, setDeskId] = useState("");
  // 주소(?desk=)의 데스크를 찾지 못했다(삭제·배정 밖). 데스크를 직접 고르면 사라진다.
  const [missingDeskId, setMissingDeskId] = useState("");
  const selectedDeskIdRef = useRef("");
  selectedDeskIdRef.current = deskId;
  const [boothId, setBoothId] = useState("");
  const [boothStatusStale, setBoothStatusStale] = useState(false);
  const [serverClock, setServerClock] = useState<ServerClock | null>(null);
  const boothClock = useBoothScheduleClock(scope?.booths, task === "booth", serverClock);
  const [ticket, setTicket] = useState("");
  const [cameraOpen, setCameraOpen] = useState(false);
  const cameraButtonRef = useRef<HTMLButtonElement | null>(null);
  const [kiosk, setKiosk] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [fullscreenAvailable, setFullscreenAvailable] = useState(false);
  useEffect(() => {
    setFullscreenAvailable(Boolean(document.fullscreenEnabled));
    const onChange = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);
  // Only from a tap: a browser refuses full screen without a user action. Esc leaves it the browser's own way.
  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen({ navigationUI: "hide" });
    } catch {
      // Refused by the browser or policy: the desk keeps working in the window.
    }
  }
  const [nametagResult, setNametagResult] = useState<ScanResult | null>(null);
  // 이 결과에서 인쇄 창을 연 적이 있다(H03). 종이가 나왔다는 증거가 아니라 「인쇄 시도」 표시일 뿐이다.
  const [printAttemptResult, setPrintAttemptResult] = useState<ScanResult | null>(null);
  const deskHoldRef = useRef(false);
  // 한 명씩 처리 중 거절이 같은 문구로 되풀이돼도 다시 읽히고 소리가 나게 거절마다 번호를 올린다.
  const [refusalSeq, setRefusalSeq] = useState(0);
  const overlayInnerRef = useRef<HTMLDivElement | null>(null);
  const [result, setResult] = useState<ScanResult>({ kind: "idle" });
  const historicalScan = result.kind === "ok" && result.recordStatus;
  const nametagOpen = result.kind === "ok" && !historicalScan && result === nametagResult;
  const [correctReason, setCorrectReason] = useState("");
  const [correctNotice, setCorrectNotice] = useState<string | null>(null);
  // An unconfirmed correction keeps its full identity: event, assignment,
  // record, payload, and command id. While the outcome is unknown the reason
  // field locks and the desk/task/kiosk/scan controls lock with it, so the
  // pending request can never be silently swapped underneath the retry.
  const [correctUnknown, setCorrectUnknown] = useState(false);
  const correctingRef = useRef(false);
  const pendingCorrectRef = useRef<CorrectionPending | null>(null);
  const [boothCopyNotice, setBoothCopyNotice] = useState<string | null>(null);
  // Copy feedback for the ticket/booth code typed into the scan form. Kept
  // separate from the SELF-mode QR copy notice so each message stays next to
  // the button that produced it.
  const [ticketCopyNotice, setTicketCopyNotice] = useState<string | null>(null);
  const [correcting, setCorrecting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  useConsoleDraftGuard(Boolean(embedded) && ((result.kind === "failed" && Boolean(result.uncertain)) || correctUnknown),
    "처리 결과를 확인하지 못한 요청이 있습니다. 이 화면을 떠나면 같은 요청으로 다시 확인할 수 없습니다.");
  const [directory, setDirectory] = useState<Record<string, string>>({});
  const [deskParticipants, setDeskParticipants] = useState<DeskParticipant[]>([]);
  const [manualQuery, setManualQuery] = useState("");
  const [manualVisibleLimit, setManualVisibleLimit] = useState(10);
  // 입력 방식: 스캔(카메라+코드)과 명단 찾기를 같은 위계의 전환으로 둔다.
  // 접힌 details 뒤에 숨기지 않는다: 카메라 고장 순간에 발견 비용이 가장 크기 때문이다.
  // 카메라 API 자체가 없으면 처음부터 명단 모드로 시작한다.
  // Field layout: "roster" is the name-search sheet. A device with no camera
  // API says so on the stage and offers the search there instead of starting
  // with the sheet open.
  const [entryMode, setEntryMode] = useState<"scan" | "roster">("scan");
  const [noCamera, setNoCamera] = useState(false);
  useEffect(() => {
    if (typeof navigator !== "undefined" && !navigator.mediaDevices?.getUserMedia) setNoCamera(true);
  }, []);
  // Other sheets and field preferences. Sheets open only on demand; the scan
  // screen itself carries no list or form.
  const [sheet, setSheet] = useState<null | "code" | "recent" | "correct" | "rewards" | "arrivals" | "more" | "kiosk">(null);
  // The last successful scan stays correctable after the result hands itself
  // back to the camera: the correction opens from 최근 처리.
  const [lastScan, setLastScan] = useState<Extract<ScanResult, { kind: "ok" }> | null>(null);
  const [soundOn, setSoundOn] = useState(true);
  const [autoNext, setAutoNext] = useState(true);
  // 노트북 데스크의 결과도 스스로 넘기기로 했는지(받기 설정). 끄면 「다음 참가자」를 누를 때까지 남는다(HD1).
  const [deskAuto, setDeskAuto] = useState(false);
  const changeSound = (on: boolean) => { setSoundOn(on); saveDevicePreferences({ sound: on }); };
  const changeAutoNext = (on: boolean) => { setAutoNext(on); setDeskAuto(on); saveDevicePreferences({ auto: on }); };
  // Laptop desk (2026-11-25): at 1024px and up the screen adds a side panel, keeps a result
  // until the next ticket, and can print the name tag by itself.
  const [wide, setWide] = useState(false);
  // A laptop (wide, mouse or trackpad) works with a scanner, the poster and name search; its
  // camera points at the operator, so it is not offered there (owner decision 2026-11-25).
  const [finePointer, setFinePointer] = useState(false);
  // U7: the console 접수 bar hides the badge-printer option at phone widths, so a saved "auto print"
  // preference must not keep printing there with no switch to turn it off.
  const [phoneWidth, setPhoneWidth] = useState(false);
  const laptop = wide && finePointer;
  const [autoPrint, setAutoPrint] = useState(false);
  const [paper, setPaper] = useState<NameTagPaper>("a4");
  const autoPrintRef = useRef(false);
  autoPrintRef.current = autoPrint && wide;
  const [printJob, setPrintJob] = useState<{ result: ScanResult; status: "pending" | "sent" | "failed" } | null>(null);
  const [scannerNotice, setScannerNotice] = useState("");
  const [operatorViewer, setOperatorViewer] = useState(false);
  useEffect(() => {
    const saved = readNameTagPreferences();
    setAutoPrint(saved.auto);
    setPaper(saved.paper);
    const device = readDevicePreferences();
    setSoundOn(device.sound);
    setDeskAuto(device.auto);
    const media = window.matchMedia("(min-width: 1024px)");
    const pointer = window.matchMedia("(pointer: fine)");
    const phone = window.matchMedia("(max-width: 768px)");
    const update = () => { setWide(media.matches); setFinePointer(pointer.matches); setPhoneWidth(phone.matches); };
    update();
    media.addEventListener("change", update);
    pointer.addEventListener("change", update);
    phone.addEventListener("change", update);
    return () => { media.removeEventListener("change", update); pointer.removeEventListener("change", update); phone.removeEventListener("change", update); };
  }, []);
  // The desk's waiting list (laptop) and the staff line scan (phone, opened from the desk's QR).
  const [selectedArrival, setSelectedArrival] = useState("");
  const [arrivalBusy, setArrivalBusy] = useState(false);
  const [arrivalMessage, setArrivalMessage] = useState("");
  const [handed, setHanded] = useState("");
  const [forcedPrint, setForcedPrint] = useState("");
  const clearForcedPrint = useCallback(() => setForcedPrint(""), []);
  const stationRef = useRef("");
  if (!stationRef.current) stationRef.current = randomCommandId().replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64);
  // Tags this tab already printed from the list: scanning that person's pass must not print again.
  const printedParticipantsRef = useRef(new Set<string>());
  const [phoneLinkOpen, setPhoneLinkOpen] = useState(false);
  const [posterOpen, setPosterOpen] = useState(false);
  // 입장/퇴장 switch (owner decision 2026-11-25): one desk, and the switch decides what every scan means.
  const [switching, setSwitching] = useState(false);
  const [switchError, setSwitchError] = useState("");
  const arrivalDesk = scope?.desks.find((item) => item.id === deskId);
  // The screen the desk was set up for (콘솔 > 현장 운영): 데스크 / 키오스크 / 태블릿. The kiosk switch in the
  // 더 보기 menu stays a session toggle; its starting value comes from the desk.
  const deskMode: "desk" | "kiosk" | "tablet" = arrivalDesk?.mode === "kiosk" || arrivalDesk?.mode === "tablet" ? arrivalDesk.mode : "desk";
  useEffect(() => { setKiosk(deskMode === "kiosk"); }, [deskMode, deskId]);
  const arrivalAssignment = scope?.assignments.find((item) => item.targetId === deskId)?.id ?? "";
  // Desk mode only: no request at all on kiosk and tablet. Called here, above the loading and error returns, so the hook order never changes between renders.
  const deskInfo = useDeskParticipant(deskMode === "desk" && result.kind === "ok" && result.action !== "STAMP" && !historicalScan && !result.correctionChanged && deskId && arrivalAssignment
    ? { eventId: targetEventId, deskId, assignmentId: arrivalAssignment, participantId: result.participantId } : null);
  // 경품을 건넸다고 기록하기 전에 묻는 창. 누르는 순간의 화면 상태로 실행하도록 최신 함수를 부른다.
  const rewardAsk = useActionConfirm();
  const collectRewardRef = useRef<(reward: DeskReward, personId: string) => void>(() => {});
  // A desk without name tags may be a phone: someone there still has to confirm each arrival.
  const arrivalsOn = (wide || arrivalDesk?.nametag === false) && task === "desk" && scope?.stage === "LIVE" &&
    arrivalDesk?.action === "IN" && arrivalDesk.open !== false;
  // The console screen also watches an exit desk: phones record exits there without this laptop.
  const exitsOn = Boolean(embedded) && task === "desk" && scope?.stage === "LIVE" &&
    arrivalDesk?.action === "OUT" && arrivalDesk.open !== false;
  const arrivals = useDeskArrivals(targetEventId, deskId, arrivalAssignment, arrivalsOn || exitsOn);
  const arrivalCard = useCurrentArrival(arrivalsOn ? arrivals.view : null, selectedArrival);
  const [leftNow, setLeftNow] = useState("");
  const seenLeftRef = useRef<string | null>(null);
  const latestLeft = exitsOn ? arrivals.view?.left?.[0] : undefined;
  const exitsRead = exitsOn && Boolean(arrivals.view);
  useEffect(() => {
    if (!exitsRead) { seenLeftRef.current = null; setLeftNow(""); return; }
    const id = latestLeft?.id ?? "";
    // The first read is history, not something that just happened.
    if (seenLeftRef.current !== null && id && id !== seenLeftRef.current) setLeftNow(latestLeft?.name ?? "");
    seenLeftRef.current = id;
  }, [exitsRead, latestLeft?.id, latestLeft?.name]);
  useEffect(() => {
    if (!leftNow) return;
    const timer = window.setTimeout(() => setLeftNow(""), 1600);
    return () => window.clearTimeout(timer);
  }, [leftNow]);
  useEffect(() => { setSelectedArrival(""); setArrivalMessage(""); setHanded(""); }, [deskId]);
  useEffect(() => {
    if (!handed) return;
    const timer = window.setTimeout(() => setHanded(""), 1600);
    return () => window.clearTimeout(timer);
  }, [handed]);
  for (const item of arrivals.view?.arrivals ?? []) if (item.printedAt) printedParticipantsRef.current.add(item.participantId);
  const soundOnRef = useRef(true);
  soundOnRef.current = soundOn;
  const resultSeqRef = useRef<{ last: ScanResult | null; seq: number }>({ last: null, seq: 0 });
  // Any result (done, failed or unconfirmed) takes the front: the code and
  // name-search sheets close so the verdict is not hidden behind them.
  useEffect(() => {
    if (result.kind === "idle") return;
    setSheet((current) => (current === "code" ? null : current));
    setEntryMode("scan");
  }, [result]);
  // H03: 지금 참가자를 「다음 참가자」로 넘기기 전에 들어온 입력(스캔·코드·명단·도착 카드)은 줄 세우지 않고 안내와 함께 돌려보낸다.
  function refuseHeld() {
    setScannerNotice(DESK_HOLD_REFUSED_NOTICE);
    setRefusalSeq((value) => value + 1);
  }
  function chooseEntryMode(next: "scan" | "roster") {
    if (deskHoldRef.current) { refuseHeld(); return; }
    setEntryMode(next);
    if (next === "roster") window.requestAnimationFrame(() => document.getElementById("staff-manual-search")?.focus({ preventScroll: false }));
  }
  const [rewardEnabled, setRewardEnabled] = useState(false);
  const [rewardTarget, setRewardTarget] = useState<RewardParticipant | null>(null);
  const [targetRewards, setTargetRewards] = useState<DeskReward[]>([]);
  // 퇴장을 찍은 사람이 받을 경품은 스스로 뜨는 창으로 보인다(소유자 2026-12-29). ✕로 닫거나 응답을 모르게 되면 결과 아래의 자세한 자리로 돌아간다.
  const [prizeView, setPrizeView] = useState<"none" | "page" | "window">("none");
  const prizeDoneRef = useRef<HTMLButtonElement | null>(null);
  const [rewardDataLoaded, setRewardDataLoaded] = useState(false);
  const [rewardLookupTicket, setRewardLookupTicket] = useState("");
  const [rewardLookupLoading, setRewardLookupLoading] = useState(false);
  // The last successfully scanned desk ticket, kept so the prize lookup can
  // replay it with one touch: an exit scan that missed its reward response
  // must not force the operator to retype the same ticket. Client memory
  // only; no new server field is involved.
  const [lastScannedTicket, setLastScannedTicket] = useState("");
  const [rewardCollectingId, setRewardCollectingId] = useState<string | null>(null);
  const rewardRequestRef = useRef<symbol | null>(null);
  const [rewardError, setRewardError] = useState<string | null>(null);
  const [rewardDeskError, setRewardDeskError] = useState<string | null>(null);
  const [rewardNotice, setRewardNotice] = useState<string | null>(null);
  /** 경품 요청을 거절당한 뒤 이어서 쓸 칸이나 버튼. 잠겼던 칸이 다시 열린 화면이 그려진 뒤에 초점을 옮긴다: 다음 프레임에 맞추면 아직 잠겨 있을 때가 있다. */
  const [rewardFocus, setRewardFocus] = useState<{ id: string } | null>(null);
  useEffect(() => {
    if (rewardFocus && document.activeElement === document.body) document.getElementById(rewardFocus.id)?.focus();
  }, [rewardFocus]);
  const pendingRewardCommandsRef = useRef(new Map<string, { id: string; uncertain: boolean; command: "reward.lookup" | "reward.collect"; payload: Record<string, unknown> }>());
  const eventReceipts = useEventReceipts(targetEventId);
  // Connection strip (audit S3): informs only, never changes scan handling.
  const connection = useStaffConnection(submitting || rewardCollectingId !== null);
  const previousOtherReceipt = useRef({ eventId: targetEventId, pending: false });
  const [receiptRefreshNeeded, setReceiptRefreshNeeded] = useState(false);
  const [receiptRefreshing, setReceiptRefreshing] = useState(false);
  const receiptRefreshRef = useRef(false);
  const appliedReceiptQueueRef = useRef<AppliedReceiptDetail[]>([]);
  /** about: 이 말이 가리키는 요청. 그 요청이 끝나 목록에서 사라지면 말도 함께 거둔다. */
  const [receiptNotice, setReceiptNotice] = useState<{ text: string; about?: string } | null>(null);
  const [scanStatusChecking, setScanStatusChecking] = useState(false);
  const currentEventRef = useRef(targetEventId); currentEventRef.current = targetEventId;
  const ownReceiptIds = new Set([pendingScanRef.current?.commandId, pendingCorrectRef.current?.commandId, ...[...pendingRewardCommandsRef.current.values()].map((entry) => entry.id)]);
  const inlineScanReceiptId = result.kind === "failed" && result.uncertain ? pendingScanRef.current?.commandId : undefined;
  const tapFocusSeqRef = useRef(0);
  const otherReceipt = eventReceipts.some((entry) => ["check.scan", "booth.visit", "check.correct", "reward.lookup", "reward.collect"].includes(entry.command) && !ownReceiptIds.has(entry.commandId));
  const receiptLock = otherReceipt || receiptRefreshNeeded || (previousOtherReceipt.current.eventId === targetEventId && previousOtherReceipt.current.pending && !otherReceipt);
  function drainAppliedReceipts() {
    const next = appliedReceiptQueueRef.current.shift();
    if (next) window.setTimeout(() => window.dispatchEvent(new CustomEvent("eventouch:operator-receipt-applied", { detail: next })), 0);
  }
  const scopeRef = useRef<StaffScope | null>(null);
  const boothQrRef = useRef<HTMLDivElement | null>(null);
  // The primary next step after a successful scan, focused on success so
  // keyboard and screen-reader users land on the next action.
  const nextParticipantRef = useRef<HTMLButtonElement | null>(null);
  const directionReviewControlRef = useRef<HTMLButtonElement | null>(null);
  const correctionConflictRef = useRef<HTMLParagraphElement | null>(null);
  const scanInputRef = useRef<HTMLDivElement | null>(null);
  const scanFailureRef = useRef<HTMLElement | null>(null);
  const retryFailedRef = useRef<HTMLButtonElement | null>(null);
  const scanFocusAtSubmitRef = useRef<Element | null>(null);
  const scanEditRevisionRef = useRef(0);
  const scanEditAtSubmitRef = useRef(0);
  scopeRef.current = scope;

  // Compare every previously selected desk with the last direction the staff
  // member chose or explicitly confirmed. A refresh may follow a successful
  // scan, so changing the selector alone must not authorize the next action.
  function noteDeskDirections(next: StaffScope, reset: boolean, start?: StaffScope["desks"][number]) {
    if (reset) {
      confirmedDeskDirectionsRef.current.clear();
      const initialReviews: Record<string, DeskDirectionReview> = {};
      const desk = start;
      if (desk) {
        const direction = deskDirection(desk.action);
        if (direction) {
          confirmedDeskDirectionsRef.current.set(desk.id, direction);
          // An auto-selected desk has not been confirmed yet, so ask once. The answer is
          // kept only in this tab's address (never in device storage): a reload does not
          // ask again, and a direction that changed since then still does.
          const confirmed = deskFromAddress();
          const known = confirmed.id === desk.id ? confirmed.direction : null;
          if (known !== direction) {
            initialReviews[desk.id] = { from: known, to: direction };
            forgetConfirmedDirection(desk.id);
          }
        }
      }
      deskDirectionReviewsRef.current = initialReviews;
      setDeskDirectionReviews(initialReviews);
      return;
    }
    const reviews = { ...deskDirectionReviewsRef.current };
    for (const [id, from] of confirmedDeskDirectionsRef.current) {
      const desk = next.desks.find((item) => item.id === id);
      const to = deskDirection(desk?.action);
      if (to !== from || reviews[id]) {
        reviews[id] = { from: reviews[id] ? reviews[id].from : from, to };
        forgetConfirmedDirection(id);
      }
    }
    deskDirectionReviewsRef.current = reviews;
    setDeskDirectionReviews(reviews);
    if (reviews[selectedDeskIdRef.current]) setCameraOpen(false);
  }

  function selectDeskDirection(id: string, next: StaffScope) {
    if (!id) return;
    const kept = confirmedDeskDirectionsRef.current.get(id);
    if (kept) {
      // Going back to a desk: the address follows the choice, and an open question stays open.
      rememberDeskInAddress(id, kept);
      if (deskDirectionReviewsRef.current[id]) forgetConfirmedDirection(id);
      return;
    }
    const direction = deskDirection(next.desks.find((desk) => desk.id === id)?.action);
    if (direction) {
      confirmedDeskDirectionsRef.current.set(id, direction);
      rememberDeskInAddress(id, direction);
    }
  }
  // Shared operator context: the active organization, role, and whether
  // another tab changed the organization underneath this screen.
  const orgSnapshot = useOperatorContextSnapshot();
  const orgChanged = orgSnapshot.changed;
  // The shared switcher dispatches this only after an explicitly confirmed,
  // successful select, immediately before the native role-home navigation.
  // From that point our own beforeunload warnings would only duplicate the
  // browser prompt — suppress them. Nothing is cleared here: the result is
  // known and the navigation owns the rest.
  const confirmedExitRef = useRef(false);
  useEffect(() => {
    const markConfirmedExit = () => {
      confirmedExitRef.current = true;
    };
    window.addEventListener("eventouch:organization-confirmed-exit", markConfirmedExit);
    return () => {
      window.removeEventListener("eventouch:organization-confirmed-exit", markConfirmedExit);
    };
  }, []);

  function focusTicketField() {
    window.requestAnimationFrame(() => {
      const field = document.getElementById("staff-ticket");
      if (field instanceof HTMLInputElement) field.focus();
    });
  }

  // A success clears the just-processed input so the old value can never be
  // resent, and folds the scan input away: the result block next to it owns
  // the "다음 참가자" step. That step restores the input for the next person.
  function allowContextChange(): boolean {
    if (!correctReason.trim()) return true;
    if (!window.confirm("작성 중인 정정 사유가 있습니다. 계속하면 이 사유가 지워집니다. 이동할까요?")) return false;
    setCorrectReason("");
    setManualQuery("");
    return true;
  }

  function prepareNextParticipant() {
    if (writeLocked || (activeTask === "desk" && deskDirectionReviewsRef.current[deskId]) || scanBusyRef.current || pendingScanRef.current || pendingCorrectRef.current || receiptRefreshRef.current || [...pendingRewardCommandsRef.current.values()].some((entry) => entry.command === "reward.collect" && entry.uncertain)) return;
    if (!allowContextChange()) return;
    setTicket("");
    setManualQuery("");
    setTicketCopyNotice(null);
    setScannerNotice("");
    setResult({ kind: "idle" });
    focusTicketField();
  }

  // A failed scan keeps the typed code in place: the operator pressed
  // "다시 시도" because the same ticket should go again, not because the
  // input was wrong. Clearing it here would force a retype of a long code
  // while the line waits. Only a success folds the input away.
  function retryFailedScan() {
    if (pendingScanRef.current) return;
    setResult({ kind: "idle" });
    if (result.kind === "failed" && result.requestTarget) {
      setEntryMode("roster");
      window.requestAnimationFrame(() => document.getElementById("staff-manual-search")?.focus());
    } else focusTicketField();
  }

  // Client-side copy of the code typed into the scan form. Long ET:BOOTH
  // codes truncate inside the single-line input, so the full value stays
  // readable below the field and travels through the clipboard instead of
  // retyping. No server call: the code itself never changes.
  async function copyTicketCode() {
    const code = ticket.trim();
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setTicketCopyNotice("입력한 코드를 복사했습니다.");
    } catch {
      setTicketCopyNotice("복사에 실패했습니다. 코드 전체를 선택해 직접 복사하세요.");
    }
  }

  // Organization-switch gate for this screen: busy or uncertain writes block
  // even if the operator would confirm, so an unconfirmed receipt can never
  // move into another organization. Unsaved input asks once with the
  // existing wording; cancel preserves every draft, selection, and retained
  // id in place. Recovery itself is explicit in the parent notice/switcher.
  // The block reads this screen's own in-flight/retained refs — not the
  // adapter's uncertain registry, which also retains definitively answered
  // receipts as a cross-version rebind guard.
  function staffLeaveState(): {
    busyWrites: boolean;
    uncertainWrites: boolean;
    unsavedDraft: boolean;
  } {
    return {
      busyWrites:
        submitting ||
        scanBusyRef.current ||
        correcting ||
        correctingRef.current ||
        rewardLookupLoading ||
        rewardCollectingId !== null,
      uncertainWrites:
        correctUnknown ||
        pendingCorrectRef.current !== null ||
        pendingScanRef.current !== null ||
        pendingRewardCommandsRef.current.size > 0,
      unsavedDraft:
        ticket.trim() !== "" ||
        correctReason.trim() !== "" ||
        rewardLookupTicket.trim() !== "" ||
        cameraOpen ||
        nametagOpen,
    };
  }

  function confirmLeaveStaff(): boolean {
    const verdict = resolveStaffLeave(staffLeaveState());
    if (!verdict.allow) return false;
    if (verdict.needsConfirm) {
      return window.confirm("입력 중인 내용이 있습니다. 조직을 전환하면 이 화면의 입력이 유지되지 않을 수 있습니다. 그래도 전환하시겠습니까?");
    }
    return true;
  }

  // Account-page gate for this screen: the same verdict inputs as the
  // organization switch, but the confirm names leaving for the account page
  // — never an organization switch. Busy or uncertain work blocks silently
  // (the in-flight or unknown-verdict work is visible on screen); a draft
  // asks once with the account wording; cancel keeps everything.
  function confirmLeaveAccountPage(): boolean {
    const verdict = resolveStaffLeave(staffLeaveState());
    if (!verdict.allow) return false;
    if (verdict.needsConfirm) {
      return window.confirm("입력 중인 내용이 있습니다. 내 계정 페이지로 이동하면 이 화면의 입력이 유지되지 않을 수 있습니다. 그래도 이동하시겠습니까?");
    }
    return true;
  }

  // Live at-risk check for navigation warnings: retained receipts (refs) plus
  // the current draft/selection state.
  function staffWorkAtRisk(): boolean {
    return (
      pendingCorrectRef.current !== null ||
      pendingScanRef.current !== null ||
      pendingRewardCommandsRef.current.size > 0 ||
      submitting ||
      correcting ||
      ticket.trim() !== "" ||
      correctReason.trim() !== "" ||
      rewardLookupTicket.trim() !== "" ||
      cameraOpen
    );
  }

  function orgLineText(): string {
    return describeWorkingOrg(
      orgSnapshot.context,
      orgSnapshot.loading,
      !orgSnapshot.context && !orgSnapshot.loading && isSelectionRequiredError(orgSnapshot.error)
    );
  }

  // Background reads (quiet) only look: they never show the refreshing state, never raise an error banner,
  // and give way to anything the operator is doing, because a later scan or command owns its own refresh.
  function quietBlocked(): boolean {
    return Boolean(
      document.visibilityState !== "visible" || loadRequestRef.current || scanBusyRef.current || pendingScanRef.current ||
      pendingCorrectRef.current || receiptRefreshRef.current || directionConfirmRef.current ||
      [...pendingRewardCommandsRef.current.values()].some((entry) => entry.uncertain)
    );
  }

  async function load(silent = false, signal?: AbortSignal, quiet = false): Promise<boolean> {
    if (!silent && pendingScanRef.current) return false;
    if (quiet && quietBlocked()) return false;
    const requestedEvent = targetEventId;
    loadRequestRef.current?.abort();
    const controller = new AbortController();
    loadRequestRef.current = controller;
    const isCurrent = () => currentEventRef.current === requestedEvent && loadRequestRef.current === controller;
    // A post-scan refresh must not unmount the result the operator just
    // read: only the first load takes over the screen.
    setRefreshing(silent && !quiet);
    if (!silent) {
      setLoading(true);
      setMissingAssignment(false);
      setScope(null);
      setLoadError(null);
    }
    try {
      // 조용한 읽기는 이 행사 하나만 읽는다(에이전시 계정의 전체 조직 읽기를 15초마다 하지 않는다). 모양은 /api/bootstrap과 같다.
      const { status, state, clock } = await readStaffBootstrap(controller, signal, quiet ? requestedEvent : undefined);
      if (!isCurrent()) return false;
      // A scan or command that started while this read was in the air owns the next refresh.
      if (quiet && (scanBusyRef.current || pendingScanRef.current || pendingCorrectRef.current || receiptRefreshRef.current || directionConfirmRef.current)) return false;
      if (status === 401) {
        lastLoadedScopeRef.current = null;
        if (silent) { setSessionExpired(true); setLoadError("업무 정보를 다시 확인하려면 로그인과 행사 접근 권한을 확인하세요."); return false; }
        router.push(
          loginHrefForLocation(window.location.pathname, window.location.search)
        );
        return false;
      }
      if (!state) {
        if (quiet) return false;
        lastLoadedScopeRef.current = null;
        setLoadError("업무 정보를 불러오지 못했습니다.");
        return false;
      }
      const scopes = buildStaffScopes(
        Array.isArray(state.events) ? state.events : [],
        state.workspaces ?? {},
        state
      );
      const viewerRole = (state.viewer as { role?: unknown } | undefined)?.role;
      setOperatorViewer(viewerRole === "AGENCY" || viewerRole === "MANAGER");
      const found = scopes.find((item) => item.eventId === targetEventId) ?? null;
      const next = found && embedded ? consoleScope(found) : found;
      if (!next) {
        lastLoadedScopeRef.current = null;
        // Assignment revoked, wrong event, or signed in as an operator
        // without desk work: stay on a stable explanation, never a loop.
        if (silent && scopeRef.current) {
          setAssignmentStale(true);
          setCameraOpen(false);
          setLoadError("현재 이 행사의 업무 배정을 확인할 수 없습니다. 운영자에게 확인하세요.");
        } else {
          setScope(null);
          setMissingAssignment(true);
        }
        return false;
      }
      lastLoadedScopeRef.current = next;
      setSessionExpired(false);
      // Read the address before the direction check edits it: the same desk is asked about and selected.
      // An address that already names a desk (a reload, a question still open) is left alone.
      if (embedded && !silent && !deskFromAddress().id) {
        const main = mainDesk(next);
        const direction = deskDirection(main?.action);
        if (main && direction) rememberDeskInAddress(main.id, direction);
      }
      const start = silent ? undefined : initialDesk(next);
      noteDeskDirections(next, !silent, start);
      const startDirection = deskDirection(start?.action);
      if (start && startDirection && next.operator) rememberDeviceDesk(next.eventId, start.id, startDirection);
      setScope(next);
      // 행사 단위 조용한 읽기(HD8) 응답에는 서버 시각이 없다. 시각을 모르는 읽기로 앞서 맞춘 부스 시계를 지우지 않는다.
      if (clock || !quiet) setServerClock(clock);
      setBoothStatusStale(false);
      setLoadError(null);
      setMissingAssignment(false);
      setAssignmentStale(false);
      const eventRecord = Array.isArray(state.events)
        ? state.events.find((item) => item && item.id === targetEventId)
        : undefined;
      setRewardEnabled(Array.isArray(eventRecord?.features) && eventRecord.features.includes("reward"));
      // Name directory for nametags: the staff projection already carries
      // names and companies for desk work, so no extra read is needed.
      const directoryMap: Record<string, string> = {};
      const nextParticipants: DeskParticipant[] = [];
      const roster = state.workspaces?.[targetEventId]?.participants;
      if (Array.isArray(roster)) {
        for (const entry of roster) {
          if (typeof entry === "object" && entry !== null) {
            const person = entry as Record<string, unknown>;
            if (typeof person.id === "string" && person.id) {
              directoryMap[person.id] = typeof person.company === "string" ? person.company : "";
              if (typeof person.name === "string" && person.name.trim()) nextParticipants.push({
                id: person.id,
                name: person.name,
                company: typeof person.company === "string" ? person.company : "",
                group: typeof person.group === "string" ? person.group : "",
                status: typeof person.status === "string" ? person.status : "",
                inside: typeof person.inside === "boolean" ? person.inside : null,
                everIn: typeof person.everIn === "boolean" ? person.everIn : null,
                attendanceReview: typeof person.attendanceReview === "boolean" ? person.attendanceReview : null,
              });
            }
          }
        }
      }
      if (next.participantsAvailable) {
        setDirectory(directoryMap);
        setDeskParticipants(nextParticipants);
      }
      if (!silent) {
        // A single assigned desk is not a choice. Keep its name and IN/OUT
        // explanation visible in the existing selector; never pick between
        // multiple desks or submit a scan on the staff member's behalf.
        // The console's "이 기기에서 열기" link (and a reload of this tab) names the desk.
        setDeskId(start?.id ?? "");
        setMissingDeskId(start ? "" : addressDeskMissing(next));
        // 부스 설정의 「티켓 찍기」는 주소로 부스를 정해서 연다.
        const addressBooth = embedded ? new URLSearchParams(window.location.search).get("booth") : null;
        const openBooth = next.booths.find((booth) => booth.id === addressBooth)?.id ?? "";
        setBoothId(openBooth);
        // Console (H0·H8): with no desk running, a booth confirmed by staff is the work this screen was opened for.
        const consoleBoothFirst = Boolean(embedded) && next.booths.length > 0 && !next.desks.some((desk) => desk.open !== false);
        setTask(!openBooth && next.desks.length && !consoleBoothFirst ? "desk" : "booth");
        setResult({ kind: "idle" });
        setManualQuery("");
        setRewardTarget(null);
        setTargetRewards([]);
        setRewardLookupTicket("");
        setRewardError(null);
        setRewardNotice(null);
      }
      // A silent refresh keeps the operator's desk selection and the result
      // just read; only the scope data (recent checks) updates underneath.
      return true;
    } catch (error) {
      if (!isCurrent()) return false;
      // A background read that fails keeps the last good screen; the next tick or a scan tells the truth.
      if (quiet) return false;
      lastLoadedScopeRef.current = null;
      setLoadError(staffReadErrorMessage(error));
      return false;
    } finally {
      if (isCurrent()) {
        loadRequestRef.current = null;
        setLoading(false);
        setRefreshing(false);
      }
    }
  }

  useEffect(() => {
    confirmedDeskDirectionsRef.current.clear();
    deskDirectionReviewsRef.current = {};
    setDeskDirectionReviews({});
    lastLoadedScopeRef.current = null;
    directionConfirmRef.current = false;
    setConfirmingDirection(false);
    pendingScanIdRef.current.clear();
    pendingScanRef.current = null;
    setBoothStatusStale(false);
    setSessionExpired(false);
    pendingRewardCommandsRef.current.clear();
    rewardRequestRef.current = null;
    pendingCorrectRef.current = null;
    setCorrectUnknown(false);
    setReceiptNotice(null); setReceiptRefreshNeeded(false); setReceiptRefreshing(false); receiptRefreshRef.current = false; appliedReceiptQueueRef.current = [];
    setRewardTarget(null);
    setTargetRewards([]);
    setRewardDataLoaded(false);
    setRewardLookupTicket("");
    setRewardLookupLoading(false);
    setRewardCollectingId(null);
    setLastScannedTicket("");
    setRewardError(null);
    setRewardNotice(null);
    setRewardDeskError(null);
    // Seed the shared organization context; the bootstrap below stays the
    // assignment source and the server preserves its shape.
    // Selection and transport failures already surface through the shared
    // context banner, not as an unrelated unhandled runtime exception.
    void ensureOperatorContext().catch(() => {});
    void load();
    return () => {
      loadRequestRef.current?.abort();
      loadRequestRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetEventId]);

  // HD8: another screen (a second tab, a phone) may switch this desk's direction. The staff scope is
  // otherwise only re-read after scans, so a visible, idle desk screen re-reads it quietly: every 15 s,
  // when the tab gets focus, and when it becomes visible again. A changed direction then goes through
  // the same direction review as any other change; nothing here touches the held result or typed input.
  const quietReloadRef = useRef<() => void>(() => {});
  const lastQuietLoadOkRef = useRef(0);
  quietReloadRef.current = () => {
    if (loading || refreshing || switching || submitting || correcting || confirmingDirection || !scope || !deskId) return;
    // 명단 찾기에서 행을 고르는 중이거나 도착·경품 명령이 진행 중이면 건너뛴다(행이 손가락 밑에서 밀리지 않게).
    if (entryMode === "roster" || arrivalBusy || rewardCollectingId !== null) return;
    // 포커스·가시성 이벤트가 15초 타이머와 겹쳐도 마지막 성공한 읽기 뒤 15초 안에는 다시 읽지 않는다.
    if (Date.now() - lastQuietLoadOkRef.current < DESK_POLL_MS) return;
    void load(true, undefined, true).then((ok) => { if (ok) lastQuietLoadOkRef.current = Date.now(); });
  };
  useEffect(() => {
    const tick = () => quietReloadRef.current();
    const onVisible = () => { if (document.visibilityState === "visible") tick(); };
    const timer = window.setInterval(tick, DESK_POLL_MS);
    window.addEventListener("focus", tick);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", tick);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  // HD10 (owner 2026-12-28): what another laptop or phone did shows here within a second or two, never after an F5. The same
  // quiet read as above, asked for by the change itself; it waits while this screen is in the middle of something.
  useLiveReload(targetEventId, () => load(true, undefined, true).then((ok) => { if (ok) lastQuietLoadOkRef.current = Date.now(); return ok; }), {
    always: true, gapMs: 1000,
    held: () => loading || refreshing || switching || submitting || correcting || confirmingDirection || !scope || entryMode === "roster"
      || arrivalBusy || rewardCollectingId !== null || quietBlocked(),
  });

  // A reload keeps only a scoped pointer. Do not start a new staff task until
  // its status is checked or explicitly dismissed and the assignment and
  // recent records have been read again.
  useEffect(() => {
    if (previousOtherReceipt.current.eventId === targetEventId && previousOtherReceipt.current.pending && !otherReceipt) {
      const event = targetEventId;
      receiptRefreshRef.current = true; setReceiptRefreshNeeded(true); setReceiptRefreshing(true);
      let refreshed = false;
      void load(true).then((ok) => { refreshed = ok; if (currentEventRef.current === event && ok) setReceiptRefreshNeeded(false); })
        .finally(() => { if (currentEventRef.current === event) { receiptRefreshRef.current = false; setReceiptRefreshing(false); if (refreshed) drainAppliedReceipts(); } });
    }
    previousOtherReceipt.current = { eventId: targetEventId, pending: otherReceipt };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetEventId, otherReceipt]);

  // The shared panel has already checked this exact account/event/command.
  // Reconcile only the matching in-memory request, and keep it locked if the
  // current assignment and records cannot be refreshed.
  useEffect(() => {
    const onApplied = (event: Event) => {
      const detail = (event as CustomEvent<AppliedReceiptDetail>).detail;
      const context = orgSnapshot.context;
      if (!detail || detail.eventId !== targetEventId || !context || detail.userId !== context.userId || detail.organizationId !== context.organizationId) return;
      if (receiptRefreshRef.current) {
        if (!appliedReceiptQueueRef.current.some((entry) => entry.commandId === detail.commandId)) appliedReceiptQueueRef.current.push(detail);
        return;
      }
      const scan = pendingScanRef.current;
      const correction = pendingCorrectRef.current;
      const rewardEntry = [...pendingRewardCommandsRef.current.entries()].find(([, value]) => value.id === detail.commandId && value.command === detail.command);
      const scanMatch = Boolean(scan && scan.commandId === detail.commandId && scan.command === detail.command);
      const correctionMatch = correction?.commandId === detail.commandId && detail.command === "check.correct";
      if (!scanMatch && !correctionMatch && !rewardEntry) return;
      // The shared receipt status confirms the command name only. It does not
      // identify the booth, so keep the frozen scan until replay verifies the
      // returned visit against the request instead of silently clearing it.
      if ((scanMatch && scan?.command === "booth.visit") || rewardEntry) {
        setReceiptNotice({ text: rewardEntry ? "경품 대상을 확인하려면 아래에서 같은 요청을 다시 확인하세요." : "대상 확인을 위해 아래에서 같은 요청을 다시 확인하세요.", about: detail.commandId });
        return;
      }
      const selectedEvent = targetEventId;
      receiptRefreshRef.current = true; setReceiptRefreshing(true);
      let refreshed = false;
      void load(true).then((ok) => {
        if (currentEventRef.current !== selectedEvent) return;
        if (!ok) {
          if (!appliedReceiptQueueRef.current.some((entry) => entry.commandId === detail.commandId)) appliedReceiptQueueRef.current.push(detail);
          setReceiptRefreshNeeded(true); setReceiptNotice({ text: "서버 처리는 확인됐지만 업무 정보를 갱신하지 못했습니다. 업무 정보를 다시 확인하세요." }); return;
        }
        refreshed = true;
        if (scanMatch && scan && pendingScanRef.current?.commandId === scan.commandId) {
          pendingScanIdRef.current.delete(scan.attempt); pendingScanRef.current = null;
          if ("ticket" in scan.payload) {
            const scannedTicket = scan.payload.ticket;
            setTicket((current) => current === scannedTicket ? "" : current);
          }
          else setManualQuery("");
          setResult({ kind: "idle" }); setReceiptNotice({ text: "서버 처리를 확인했습니다. 최신 현장 기록을 확인하세요." });
        }
        if (correctionMatch && correction && pendingCorrectRef.current?.commandId === correction.commandId) {
          pendingCorrectRef.current = null; setCorrectUnknown(false); setCorrectReason(""); setResult({ kind: "idle" });
          setCorrectNotice("서버에서 정정 처리를 확인했습니다. 최신 현장 기록을 확인하세요.");
        }
        setReceiptRefreshNeeded(false);
      }).finally(() => { if (currentEventRef.current === selectedEvent) { receiptRefreshRef.current = false; setReceiptRefreshing(false); if (refreshed) drainAppliedReceipts(); } });
    };
    window.addEventListener("eventouch:operator-receipt-applied", onApplied);
    return () => window.removeEventListener("eventouch:operator-receipt-applied", onApplied);
  });

  useEffect(() => {
    if (!kiosk || loading) return;
    const input = document.getElementById("staff-ticket");
    if (input instanceof HTMLInputElement) input.focus();
  }, [kiosk, loading, task, deskId, boothId]);

  // A refresh or tab close during an unconfirmed correction drops the
  // retained id: warn with the platform dialog while the outcome is unknown.
  // In-app back navigation gets its own confirm on the back link below.
  useEffect(() => {
    if (!correctUnknown && !submitting && !(result.kind === "failed" && result.uncertain) &&
        !ticket.trim() && !correctReason.trim() && !rewardLookupTicket.trim() && !pendingRewardCommandsRef.current.size) return;
    const warn = (event: BeforeUnloadEvent) => {
      // After an explicitly confirmed, successful organization switch the
      // navigation owns the exit: never double-prompt on top of it.
      if (confirmedExitRef.current) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
    };
  }, [correctUnknown, result, submitting, ticket, correctReason, rewardLookupTicket, rewardError, rewardNotice, rewardCollectingId]);
  // Same for an other-tab organization change with work at risk: the
  // retained receipts and drafts live in this tab only. Console draft
  // guards are separate; the staff-local dialog stays.
  useEffect(() => {
    if (!orgChanged) return;
    const warnChanged = (event: BeforeUnloadEvent) => {
      // Suppressed after a confirmed exit exactly like the correction
      // warning above: the successful switch owns the navigation.
      if (confirmedExitRef.current) return;
      if (
        pendingCorrectRef.current !== null ||
        pendingScanIdRef.current.size > 0 ||
        pendingRewardCommandsRef.current.size > 0 ||
        ticket.trim() !== "" ||
        correctReason.trim() !== "" ||
        rewardLookupTicket.trim() !== ""
      ) {
        event.preventDefault();
      }
    };
    window.addEventListener("beforeunload", warnChanged);
    return () => {
      window.removeEventListener("beforeunload", warnChanged);
    };
  }, [orgChanged, ticket, correctReason, rewardLookupTicket]);
  // The booth QR is shown to the participant, so it has to be fully on
  // screen: scroll it into view whenever a booth is picked.
  // Booth QR scroll respects reduced motion: a smooth glide is decoration,
  // not the task, and must not move under a motion-sensitive operator.
  useEffect(() => {
    if (!boothId || task !== "booth") return;
    const node = boothQrRef.current;
    if (!node) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    node.scrollIntoView({ block: "center", behavior: calm ? "auto" : "smooth" });
  }, [boothId, task]);

  // Do not reopen a camera implicitly if a booth later becomes available
  // again after a time or status change.
  useEffect(() => {
    if (task !== "booth" || !cameraOpen) return;
    const booth = scope?.booths.find((item) => item.id === boothId);
    if (!booth || !boothCanAttempt(boothOperatingStatus(booth, boothClock?.now ?? null, boothClock?.uncertaintyMs))) setCameraOpen(false);
  }, [boothClock, boothId, cameraOpen, scope, task]);

  // The console's 부스 choice exists only while booths are confirmed by staff; if a refresh ends that
  // (mode switched to SELF, booths gone), the desk work returns so exits and arrivals keep following `task`.
  useEffect(() => {
    if (!embedded || task !== "booth" || !scope || !scope.desks.length) return;
    if (!scope.booths.length) setTask("desk");
  }, [embedded, task, scope]);

  // After a successful scan the next step is the "다음 참가자" button in the
  // result block, so focus moves there instead of staying on the folded
  // input. Failures keep focus where the retry happens.
  useEffect(() => {
    if (result.kind !== "ok") return;
    if (result.correctionChanged || result.recordStatus) {
      correctionConflictRef.current?.focus();
      return;
    }
    const active = document.activeElement;
    // Do not pull someone back from another task while a response is late.
    // The removed scan input leaves body focused, which is safe to recover.
    if (active && active !== document.body && active !== scanFocusAtSubmitRef.current && !scanInputRef.current?.contains(active)) return;
    const node = deskDirectionReviewsRef.current[deskId] ? directionReviewControlRef.current : nextParticipantRef.current;
    // 한 명씩 처리 중에는 이름이 위에서 밀려나지 않게 스크롤 없이 포커스한다(주 동작 패널은 아래에 붙어 있다).
    if (node) node.focus({ preventScroll: deskHoldRef.current });
  }, [result]);

  // A completed scan request must not leave its result below a short screen.
  // Only move focus when the operator is still in the scan task (or the
  // camera has just closed); never interrupt work they deliberately moved to.
  useEffect(() => {
    if (result.kind !== "failed") return;
    const active = document.activeElement;
    if (scanEditRevisionRef.current !== scanEditAtSubmitRef.current) return;
    if (active && active !== document.body && (active !== scanFocusAtSubmitRef.current || !scanInputRef.current?.contains(active))) return;
    // The result has its own scroll area. Reveal the panel first, then move
    // only as far as needed inside it to show the focused recovery action.
    scanFailureRef.current?.scrollIntoView({ block: "center", behavior: "instant" });
    retryFailedRef.current?.scrollIntoView({ block: "nearest", behavior: "instant" });
    retryFailedRef.current?.focus({ preventScroll: true });
  }, [result]);

  if (embedded && (loading || (scope && scope.eventId !== targetEventId))) {
    return <p className={`loading-state ${prizeStyles.consoleState}`} role="status">접수 화면을 불러오고 있습니다.</p>;
  }
  if (embedded && (!scope || missingAssignment)) {
    return (
      <section className={prizeStyles.consoleState}>
        <p role="alert">{loadError ?? "이 행사의 접수 화면을 열 수 없습니다. 현장 운영 권한을 확인하세요."}</p>
        <ProductButton type="button" variant="primary" onClick={() => load()}>다시 불러오기</ProductButton>
        <ProductLink variant="ghost" href={embedded.setupHref}>출입구 설정</ProductLink>
      </section>
    );
  }
  if (loading || (scope && scope.eventId !== targetEventId)) {
    return (
      <>
        <StaffAccountMenu tone="dark" confirmLeave={confirmLeaveStaff} confirmLeaveAccount={confirmLeaveAccountPage} />
        <p className={`loading-state ${prizeStyles.hubLoading}`} role="status">업무 정보를 불러오고 있습니다.</p>
      </>
    );
  }
  if (missingAssignment || (!scope && loadError)) {
    return (
      <>
        <StaffAccountMenu tone="dark" confirmLeave={confirmLeaveStaff} confirmLeaveAccount={confirmLeaveAccountPage} />
        <p className={prizeStyles.orgLine}>{orgLineText()}</p>
        {orgChanged ? <OrganizationContextNotice confirmLeave={confirmLeaveStaff} /> : null}
        <section className={`staff-workspace state-panel ${prizeStyles.hubState}`}>
          <span className={prizeStyles.hubTile} data-tone="danger" aria-hidden="true"><BangIcon /></span>
          <p role="alert" className={prizeStyles.hubNote}>{loadError ?? (operatorViewer ? "이 행사에 열 수 있는 출입구가 없습니다. 행사의 「입장·퇴장」에서 출입구를 만들거나, 입장·퇴장 쓰기 권한이 있는지 확인하세요." : "이 행사에 대한 업무 배정이 없습니다. 운영자에게 문의하세요.")}</p>
          <div className={prizeStyles.hubActions}>
            <ProductButton type="button" className="button button-secondary" onClick={() => load()}>
              다시 불러오기
            </ProductButton>
            <ProductLink className="button button-secondary" href={operatorViewer ? `/console/events/${encodeURIComponent(targetEventId)}/operations` : "/staff"}>
              {operatorViewer ? "운영 콘솔로" : "내 업무로"}
            </ProductLink>
          </div>
        </section>
      </>
    );
  }
  if (!scope) {
    return (
      <>
        <StaffAccountMenu tone="dark" confirmLeave={confirmLeaveStaff} confirmLeaveAccount={confirmLeaveAccountPage} />
        <section className={`staff-workspace state-panel ${prizeStyles.hubState}`}>
          <span className={prizeStyles.hubTile} data-tone="warn" aria-hidden="true"><ClockIcon /></span>
          <p role="status" className={prizeStyles.hubNote}>배정된 업무가 없습니다. 내 업무 목록에서 배정을 확인하거나, 현장 책임자에게 배정을 요청하세요.</p>
          <div className={prizeStyles.hubActions}>
            <ProductLink className="button button-secondary" href="/staff">내 업무 보기</ProductLink>
          </div>
        </section>
      </>
    );
  }

  function clearRewardPanel() {
    setPrizeView("none");
    setRewardTarget(null);
    setTargetRewards([]);
    setRewardDataLoaded(false);
    setRewardError(null);
    setRewardNotice(null);
  }

  const activeScope: StaffScope = scope;
  const hasDeskWork = activeScope.desks.length > 0;
  const hasBoothWork = activeScope.booths.length > 0;
  // The console's 현장 관리 receiving screen is the entry desk. Only when booths are confirmed by staff
  // (2026-12-02 H8: staff entry frozen, so the operator does that work here) can the operator pick 부스 too.
  const embeddedBoothChoice = Boolean(embedded) && hasDeskWork && hasBoothWork;
  const activeTask: "desk" | "booth" = embedded && hasDeskWork && !(embeddedBoothChoice && task === "booth") ? "desk" :
    task === "booth" && hasBoothWork ? "booth" : hasDeskWork ? "desk" : "booth";
  const assignment = activeTask === "desk"
    ? activeScope.assignments.find((item) => item.targetId === deskId) ?? null
    : activeScope.boothAssignments.find((item) => item.targetId === boothId) ?? null;
  const selectedDesk = activeScope.desks.find((desk) => desk.id === deskId) ?? null;
  const directionReview = activeTask === "desk" ? deskDirectionReviews[deskId] : undefined;
  // "바뀐" is only true when the direction really changed; the first visit and an unchanged
  // direction still ask for a confirmation but must not claim a change.
  const directionChanged = Boolean(directionReview && directionReview.from !== null && directionReview.from !== directionReview.to);
  // The SELF booth QR is shown to the participant, so its visible caption
  // names the booth: with several booths on one screen the wrong code is a
  // one-tap mistake the camera cannot catch.
  const selectedBooth = activeTask === "booth"
    ? activeScope.booths.find((booth) => booth.id === boothId) ?? null
    : null;
  // The selected booth's own 인증 방식 wins over the event's.
  const boothMode = boothModeOf(selectedBooth ?? {}, activeScope.stampMode);
  const isExitDesk = activeTask === "desk" && selectedDesk?.action === "OUT";
  const deskClosed = activeTask === "desk" && selectedDesk?.open === false;
  const deskRefreshRequired = activeTask === "desk" && (Boolean(rewardDeskError) || result.kind === "failed" && (result.deskRefreshRequired || result.sourceRefreshRequired));
  const boothStatus = selectedBooth ? boothOperatingStatus(selectedBooth, boothClock?.now ?? null, boothClock?.uncertaintyMs) : null;
  const hasBoothScheduleIssue = activeTask === "booth" && activeScope.booths.some((booth) => boothOperatingStatus(booth, boothClock?.now ?? null, boothClock?.uncertaintyMs) === "운영 시간 확인 필요");
  const hasBoothClockUncertainty = activeTask === "booth" && activeScope.booths.some((booth) => boothOperatingStatus(booth, boothClock?.now ?? null, boothClock?.uncertaintyMs) === "인증 시 시간 확인");
  const boothRefreshRequired = boothStatusStale && result.kind === "failed" && result.place.task === "booth" && !result.uncertain;
  const boothLimitReached = result.kind === "failed" && result.boothLimitReached === true;
  // An unavailable booth puts recovery above the next scan. The ticket
  // stays in local state while the scanner and its fallback are out of view.
  const boothAvailable = activeScope.stampAvailable && !boothStatusStale && !loadError;
  const scanInputHasWork = activeTask === "desk" ||
    (boothMode !== "SELF" && boothAvailable && !boothLimitReached && (!boothStatus || boothCanAttempt(boothStatus) || Boolean(ticket.trim())));
  const deskChecks = activeTask === "desk" ? activeScope.checks.filter((check) => check.action !== "STAMP") : [];
  // 최근 처리는 모든 노트북이 함께 본다(HD12). 참가자가 보는 화면(키오스크·태블릿)에는 그 출입구를 지난 사람만 둔다.
  const publicDesk = !embedded && deskMode !== "desk";
  const recentChecks = activeScope.operator && publicDesk ? deskChecks.filter((check) => check.deskId === deskId) : deskChecks;
  const sheetChecks = checksTaken(recentChecks, isExitDesk);
  const deskSourcesAvailable = activeScope.participantsAvailable && activeScope.checksAvailable;
  const boothVisits = activeTask === "booth"
    ? activeScope.boothVisits.filter((visit) => !selectedBooth || visit.boothId === selectedBooth.id).slice(0, 10)
    : [];
  // Arrival actions (handover, approve, cancel, print) run on the desk the last fresh read named.
  // They stay off while the direction is unconfirmed, the read disagrees with the selector,
  // the desk is not ready, a scan or correction is still uncertain, the list is still
  // reading, or the list read failed.
  function arrivalActionable(): boolean {
    // H03 (HD3): 한 명씩 처리 중에는 도착 카드의 Enter·입장 처리도 꺼진다.
    if (deskHold) return false;
    const scanUncertain = result.kind === "failed" && result.uncertain;
    return Boolean(arrivalsOn && ready && selectedDesk && arrivalDesk?.id === deskId && assignment &&
      arrivals.view && arrivals.view.desk.id === deskId && !arrivals.error &&
      arrivals.view.eventId === targetEventId && (arrivals.view.assignmentId ?? "") === arrivalAssignment &&
      selectedDesk.action === arrivalDesk.action && selectedDesk.open !== false && arrivalDesk.open !== false &&
      directionMatchesView() && !directionReview && !confirmingDirection &&
      !pendingScanRef.current && !pendingCorrectRef.current && !correctUnknown && !scanUncertain &&
      !refreshing && result.kind === "idle" && !sessionExpired && !arrivals.expired);
  }
  function directionMatchesView(): boolean {
    const readAction = arrivals.view?.desk.action;
    return readAction === "IN" || readAction === "OUT"
      ? readAction === selectedDesk?.action && arrivalDesk?.action === selectedDesk?.action
      : true;
  }
  function arrivalHoldReason(): string {
    if (!arrivalsOn) return "";
    if (!arrivalActionable()) {
      if (directionReview || confirmingDirection || !directionMatchesView()) return directionChanged ? "바뀐 출입구 방향을 먼저 확인해 주세요." : "출입구 방향을 먼저 확인해 주세요.";
      if (refreshing) return "도착 목록을 다시 확인하는 중입니다. 잠시 뒤 다시 시도해 주세요.";
      if (pendingScanRef.current || pendingCorrectRef.current || correctUnknown || (result.kind === "failed" && result.uncertain)) return "진행 중인 처리가 먼저 끝나야 합니다.";
      if (!ready || !selectedDesk || arrivalDesk?.id !== deskId || !assignment) return "출입구 상태를 먼저 확인해 주세요.";
      if (result.kind !== "idle") return "스캔 결과를 먼저 정리해 주세요.";
      if (arrivals.error || !arrivals.view || arrivals.view.desk.id !== deskId) return "도착 목록을 다시 확인한 뒤 진행해 주세요.";
      if (sessionExpired || arrivals.expired) return "로그인이 만료됐습니다. 다시 로그인한 뒤 진행해 주세요.";
    }
    return "";
  }
  const ready = activeTask === "desk"
    ? Boolean(assignment && selectedDesk && deskDirection(selectedDesk.action) && !deskClosed && !deskRefreshRequired && !directionReview && !confirmingDirection && deskSourcesAvailable)
    : Boolean(assignment && boothAvailable && !boothLimitReached && boothCanAttempt(boothStatus) && !refreshing);
  const scanHint = directionReview ? (directionChanged ? "바뀐 출입구 방향을 확인한 뒤 진행하세요." : "출입구 방향을 확인한 뒤 진행하세요.") : activeTask === "desk" && !deskSourcesAvailable ? "참가자 명단과 출입 기록을 확인한 뒤 진행하세요." : deskClosed || deskRefreshRequired ? "출입구 상태를 확인한 뒤 진행하세요." : !ready
    ? activeTask === "desk" ? "출입구를 먼저 선택하세요." : boothStatus && !boothCanAttempt(boothStatus) ? `선택한 부스가 ${boothStatus} 상태입니다. 운영 중인 부스를 선택하세요.` : "운영 중인 부스를 먼저 선택하세요."
    : "카메라로 QR을 스캔하거나 티켓 코드를 입력하세요.";
  // 아직 고르지 않은 것과 멈춘 것은 다르다: 고르기 전에는 멈췄다고 말하지 않는다.
  const gateUnchosen = activeTask === "desk" && !selectedDesk && deskSourcesAvailable && !deskClosed && !deskRefreshRequired;
  // Operating context at the action: after any scroll, the operator still
  // sees which desk/booth and action the scan below will commit to. Shown
  // only when the scan is actionable (ready + selected); the select and the
  // direction hint stay the single sources otherwise.
  const scanContext = !ready
    ? null
    : activeTask === "desk"
      ? (selectedDesk ? `현재 ${selectedDesk.name} · ${selectedDesk.action === "OUT" ? "퇴장" : "입장"}` : null)
      : (selectedBooth ? `현재 ${selectedBooth.name} · 부스 인증` : null);
  // The scan input owns exactly one context line: the commit target when
  // actionable, otherwise the missing-selection guidance (a degenerate
  // ready-without-selection falls back to the how-to). It stays mounted in
  // the failed state too, so the input always names where the next submit
  // will go — separate from the failed verdict's request snapshot below.
  // The id stays mounted with the input so the camera button and code field
  // descriptors resolve.
  const scanLine = scanContext ?? scanHint;
  // While a correction is in flight or unconfirmed, the desk, task, kiosk,
  // and scan controls lock so the retained identity cannot be silently
  // swapped underneath the retry. The retry control itself stays enabled.
  const correctionLocked = isCorrectionLocked(correcting, correctUnknown);
  // An other-tab organization change locks new writes synchronously while
  // every draft, ticket, selection, record, and retained id stays in place.
  // No automatic navigation or role-home redirect happens; the notice above
  // the work body owns the explicit recovery. The unconfirmed-correction
  // retry keeps resolving through the frozen request organization, never
  // switching the old receipt into the new organization.
  const pendingCollection = [...pendingRewardCommandsRef.current.values()].find((entry) => entry.command === "reward.collect" && entry.uncertain);
  const pendingLookup = [...pendingRewardCommandsRef.current.values()].find((entry) => entry.command === "reward.lookup" && entry.uncertain);
  const rewardCollectUncertain = Boolean(pendingCollection);
  const rewardSnapshotCurrent = rewardDataLoaded && !rewardLookupLoading;
  const writeLocked = correctionLocked || orgChanged || assignmentStale || rewardCollectUncertain || receiptLock || receiptRefreshing || rewardLookupLoading || rewardCollectingId !== null;
  const scanUnknown = result.kind === "failed" && result.uncertain && pendingScanRef.current !== null;
  // The unanswered scan is being sent again by itself: the screen says so instead of asking for a press.
  const scanResendWait = scanUnknown && result.kind === "failed" ? result.resendIn ?? null : null;
  const manualRefreshRequired = result.kind === "failed" && result.manualRefreshRequired === true;
  const scanControlsLocked = writeLocked || scanUnknown || confirmingDirection;
  const manualSearchTerm = manualQuery.trim().toLocaleLowerCase();
  const manualMatches = manualSearchTerm
    ? deskParticipants.filter((person) => {
        const name = person.name.trim().toLocaleLowerCase();
        return manualSearchTerm.length === 1 ? name === manualSearchTerm : name.includes(manualSearchTerm);
      }) : [];
  const manualIdentityCounts = new Map<string, number>();
  const manualNameCounts = new Map<string, number>();
  for (const person of deskParticipants) {
    const key = identityKey(person);
    manualIdentityCounts.set(key, (manualIdentityCounts.get(key) ?? 0) + 1);
    const normalizedName = person.name.trim().toLocaleLowerCase();
    manualNameCounts.set(normalizedName, (manualNameCounts.get(normalizedName) ?? 0) + 1);
  }
  const manualHandoffGroups = [...manualMatches.reduce((groups, person) => {
    const key = identityKey(person);
    const count = manualIdentityCounts.get(key) ?? 0;
    if (person.company.trim() && count < 2) return groups;
    if (!groups.has(key)) groups.set(key, {
      person,
      count,
      sameNameCount: manualNameCounts.get(person.name.trim().toLocaleLowerCase()) ?? 0,
    });
    return groups;
  }, new Map<string, ManualHandoffCandidate>()).values()];

  async function submitTicket(code: string, retrySame = false, person?: DeskParticipant, resent = false) {
    const activeAssignment = assignment;
    // The row button hands over a person from the loaded roster. Only an approved person whose name and
    // company are still unique in that roster goes through; anything else needs the 책임자 check.
    const manualCurrent = !retrySame && activeTask === "desk" && person ? deskParticipants.find((item) => item.id === person.id && identityKey(item) === identityKey(person)) : undefined;
    const manualPerson = manualCurrent && manualCurrent.status === "APPROVED" && manualCurrent.company.trim() !== "" && deskParticipants.filter((item) => identityKey(item) === identityKey(manualCurrent)).length === 1 ? manualCurrent : undefined;
    // Synchronous write lock: no new scan starts while a correction is
    // unresolved or another tab changed the organization.
    if (scanBusyRef.current || submitting || receiptRefreshRef.current || rewardRequestRef.current || writeLocked || (!retrySame && pendingScanRef.current) || (retrySame && !pendingScanRef.current) || (!retrySame && (!ready || !activeAssignment || (!code.trim() && !manualPerson)))) return;
    scanFocusAtSubmitRef.current = document.activeElement;
    scanEditAtSubmitRef.current = scanEditRevisionRef.current;
    scanBusyRef.current = true;
    setSubmitting(true);
    // The camera stays open (the next person is scanned without restarting
    // it); detections are ignored while this request is in flight because the
    // scanner is suspended and scanBusyRef guards the submit. An open code or
    // name-search sheet stays until the result arrives (see the effect on
    // `result`), so its read-only code and "처리 중입니다" stay in view.
    if (!retrySame) setResult({ kind: "idle" });
    setTicketCopyNotice(null);
    clearRewardPanel();
    // Bind a retry to the exact ticket AND desk/booth assignment. A gateway
    // error can happen after commit; a different person's scan is not a retry.
    const isDesk = retrySame ? pendingScanRef.current?.command === "check.scan" : activeTask === "desk";
    // Request-bound location: the verdict below names the desk/booth this
    // request committed to, never the currently selected value. Any later
    // desk/booth/task controls lock while an outcome is unknown; a replay
    // uses the retained snapshot even if current data changes in a refresh.
    const requestPlace: ScanPlace = retrySame ? pendingScanRef.current!.place : isDesk
      ? { task: "desk", placeName: selectedDesk?.name ?? "", actionLabel: selectedDesk?.action === "OUT" ? "퇴장" : "입장" }
      : { task: "booth", placeName: selectedBooth?.name ?? "", actionLabel: "부스 인증" };
    const expectedAction = requestPlace.actionLabel === "퇴장" ? "OUT" : "IN";
    const payload: PendingScan["payload"] = retrySame ? pendingScanRef.current!.payload : isDesk
      ? manualPerson ? { deskId, expectedAction, participantId: manualPerson.id, expectedIdentity: { name: manualPerson.name, company: manualPerson.company } } : { deskId, expectedAction, ticket: code.trim() }
      : { boothId, ticket: code.trim() };
    const attempt = retrySame ? pendingScanRef.current!.attempt : JSON.stringify([activeScope.eventId, activeAssignment!.id, activeTask, payload]);
    const commandId = retrySame ? pendingScanRef.current!.commandId : pendingScanIdRef.current.get(attempt) ?? randomCommandId();
    const pending: PendingScan = retrySame ? pendingScanRef.current! : {
      eventId: activeScope.eventId, assignmentId: activeAssignment!.id,
      command: isDesk ? "check.scan" : "booth.visit", payload, commandId, attempt, place: requestPlace, uncertain: false, firstSentAt: Date.now(), sends: 0,
      targetLabel: manualPerson ? `${manualPerson.name} · ${manualPerson.company || "소속 미입력"}` : undefined,
    };
    const requestTicket = "ticket" in pending.payload ? pending.payload.ticket : "";
    pendingScanRef.current = pending;
    pending.sends += 1;
    pendingScanIdRef.current.set(attempt, commandId);
    // Bound the temporary editing lock even when the network stops responding.
    // An abort never proves failure: the retained command ID is used to retry.
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 15000);
    // The answer itself is given up sooner than the refresh after it: the same request goes out again by itself.
    const answerTimeout = window.setTimeout(() => controller.abort(), scanAnswerMs(pending.sends));
    try {
      const res = await operatorFetch(`/api/events/${encodeURIComponent(pending.eventId)}/commands`, {
        method: "POST",
        signal: controller.signal,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          commandId: pending.commandId,
          command: pending.command,
          assignmentId: pending.assignmentId,
          payload: pending.payload,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        error?: unknown;
        code?: unknown;
        id?: unknown;
        checkId?: unknown;
        recordStatus?: unknown;
        name?: unknown;
        action?: unknown;
        reentry?: unknown;
        booth?: unknown;
        visitId?: unknown;
        boothId?: unknown;
        participantId?: unknown;
        stampGoal?: unknown;
        rewards?: unknown;
        rewardVerificationId?: unknown;
        details?: unknown;
      } | null;
      window.clearTimeout(answerTimeout);
      if (!res.ok) {
        if (res.status === 401) setSessionExpired(true);
        // These verdicts are produced only after the server has locked the
        // event and checked the receipt for this exact scan. A committed
        // scan would have replayed instead; ordinary 403/409 responses do
        // not provide that guarantee and must retain an uncertain attempt.
        const deskChanged = isDesk && res.status === 409 &&
          (data?.code === "DESK_ACTION_CHANGED" || data?.code === "DESK_CLOSED");
        const manualChanged = isDesk && "participantId" in pending.payload && res.status === 409 && data?.code === "MANUAL_IDENTITY_CHANGED";
        const attendanceReviewRequired = isDesk && res.status === 409 && data?.code === "CHECK_ATTENDANCE_REVIEW_REQUIRED";
        const sourceUnavailable = isDesk && res.status === 409 && data?.code === "CHECK_SOURCE_UNAVAILABLE";
        const admissionHold = isDesk && res.status === 409 && typeof data?.code === "string" && ADMISSION_HOLD_CODES.includes(data.code);
        const eligibilityReviewRequired = isDesk && res.status === 409 && typeof data?.code === "string" && (["TICKET_STATUS_CONFLICT", "CHECK_OUT_REVIEW_REQUIRED"].includes(data.code) || admissionHold);
        const alreadyOut = isDesk && res.status === 409 && data?.code === "ALREADY_CHECKED_OUT";
        const alreadyIn = isDesk && res.status === 409 && data?.code === "ALREADY_CHECKED_IN";
        const uncertain = !alreadyIn && !alreadyOut && !deskChanged && !manualChanged && !attendanceReviewRequired && !eligibilityReviewRequired && !sourceUnavailable && (pending.uncertain || res.status >= 500 || [408, 425, 429].includes(res.status));
        if (uncertain) pending.uncertain = true;
        if (!uncertain) {
          pendingScanIdRef.current.delete(attempt);
          pendingScanRef.current = null;
          if (alreadyIn || alreadyOut || deskChanged || manualChanged || attendanceReviewRequired || eligibilityReviewRequired || sourceUnavailable) { abandonOperatorAttempt(pending.commandId); forgetOperatorReceipt(pending.commandId); }
        }
        if (!isDesk && !uncertain && isBoothContextChanged(data?.code)) setBoothStatusStale(true);
        const boothLimitReached = !isDesk && !uncertain && data?.code === "BOOTH_LIMIT_REACHED";
        if (boothLimitReached) setTicket((current) => current.trim() === requestTicket ? "" : current);
        setResult({
          kind: "failed",
          uncertain,
          boothLimitReached,
          alreadyIn: isDesk && res.status === 409 && data?.code === "ALREADY_CHECKED_IN",
          // Only an answer that never came is sent again; a real refusal waits for the operator.
          resendIn: uncertain && resendableStatus(res.status) ? scanResendDelay(pending.sends, Date.now() - pending.firstSentAt) : null,
          resent,
          ...(isDesk && res.status === 409 && data?.code === "ALREADY_CHECKED_IN" ? alreadyInDetails(data?.details) : {}),
          alreadyOut,
          ...(alreadyOut ? alreadyOutDetails(data?.details) : {}),
          ...(admissionHold ? { admissionHold: admissionHoldDetails(data?.details, typeof data?.code === "string" ? data.code : "") } : {}),
          signedOut: res.status === 401,
          attendanceReviewRequired,
          eligibilityReviewRequired,
          deskRefreshRequired: deskChanged,
          sourceRefreshRequired: sourceUnavailable,
          manualRefreshRequired: manualChanged,
          place: requestPlace,
          requestTicket,
          requestTarget: pending.targetLabel,
          message: uncertain
            ? pending.targetLabel ? "처리 응답을 확인하지 못했습니다. 같은 참가자 요청을 다시 확인하세요." : "처리 응답을 확인하지 못했습니다. 같은 업무·티켓으로 다시 시도하세요."
            : typeof data?.error === "string" ? data.error : "처리하지 못했습니다.",
        });
        return;
      }
      if (!data || typeof data.name !== "string" ||
        (isDesk && (typeof data.id !== "string" || !data.id || data.checkId !== pending.commandId ||
          !("expectedAction" in pending.payload) || data.action !== pending.payload.expectedAction)) ||
        ("participantId" in pending.payload && data.id !== pending.payload.participantId) ||
        (!isDesk && (typeof data.booth !== "string" || data.visitId !== pending.commandId ||
          !("boothId" in pending.payload) || data.boothId !== pending.payload.boothId ||
          typeof data.participantId !== "string" || !data.participantId))) {
        pending.uncertain = true;
        setResult({ kind: "failed", uncertain: true, place: requestPlace, requestTicket, requestTarget: pending.targetLabel, message: pending.targetLabel ? "처리 응답을 확인하지 못했습니다. 같은 참가자 요청을 다시 확인하세요." : "처리 응답을 확인하지 못했습니다. 같은 업무·티켓으로 다시 시도하세요." });
        return;
      }
      pendingScanIdRef.current.delete(attempt);
      pendingScanRef.current = null;
      const scanAction = isDesk
        ? typeof data?.action === "string" ? data.action : ""
        : "STAMP";
      const participantId = typeof data?.id === "string" ? data.id : "";
      const participantName = typeof data?.name === "string" ? data.name : "";
      const recordStatus = isDesk && typeof data.recordStatus === "string"
        ? Object.hasOwn(SCAN_HISTORY_NOTICES, data.recordStatus) ? data.recordStatus as ScanRecordStatus : "UNAVAILABLE"
        : undefined;
      if (isDesk) setLastScannedTicket(recordStatus ? "" : requestTicket);
      if (isDesk && !recordStatus && scanAction === "OUT" && participantId && rewardEnabled) {
        // An operator needs no staff proof: the server sends none and checks the event permission.
        const operatorCheck = activeScope.operator && data.rewardVerificationId === undefined;
        const verificationId = data.rewardVerificationId === pending.commandId || operatorCheck ? pending.commandId : "";
        setRewardTarget({ id: participantId, name: participantName, company: directory[participantId] ?? "", verificationId, ticket: requestTicket });
        const rewards = parseRewardList(data?.rewards);
        setTargetRewards(rewards ?? []);
        setRewardDataLoaded(Boolean(verificationId) && rewards !== null);
        if (!rewards) setRewardError("경품 목록을 확인하지 못했습니다. 경품 다시 확인을 눌러주세요.");
        setPrizeView(!rewards || rewards.some(awaitsHandout) ? "window" : "none");
      }
      // Keep the input protected until the bounded refresh finishes too: the
      // success action must never look available while the busy guard rejects it.
      const refreshed = await load(true, controller.signal);
      if (refreshed && "participantId" in pending.payload) forgetOperatorReceipt(pending.commandId);
      const okResult: Extract<ScanResult, { kind: "ok" }> = {
        kind: "ok",
        participantId,
        name: participantName,
        action: scanAction,
        checkId: isDesk ? pending.commandId : undefined,
        recordStatus,
        reentry: data?.reentry === true,
        booth: typeof data?.booth === "string" ? data.booth : "",
        place: requestPlace,
        // This stamp completed the tour and minted the prize (a replayed receipt repeats the same notice).
        ...(!isDesk && typeof data?.stampGoal === "object" && data.stampGoal !== null && (data.stampGoal as { minted?: unknown }).minted === true &&
          typeof (data.stampGoal as { prize?: unknown }).prize === "string" ? { stampGoalPrize: (data.stampGoal as { prize: string }).prize } : {}),
      };
      setResult(okResult);
      setLastScan(okResult);
      // 재입장(퇴장했다가 다시 들어온 사람)은 처음 입장 때 명찰을 받았으니 저절로 뽑지 않는다. 이 탭이 뽑은 기억이 없어도
      // (다른 데스크·새로 고침) 서버가 알려 준 재입장이면 건너뛴다. 잃어버린 명찰은 「명찰 인쇄」로 직접 뽑는다.
      setPrintJob(autoPrintRef.current && isDesk && !recordStatus && scanAction === "IN" && participantId && !okResult.reentry &&
          selectedDesk?.nametag !== false && !printedParticipantsRef.current.has(participantId)
        ? { result: okResult, status: "pending" } : null);
      setHanded("");
      setScannerNotice("");
      setTicket("");
      setManualQuery("");
    } catch {
      pending.uncertain = true;
      setResult({ kind: "failed", uncertain: true, resendIn: scanResendDelay(pending.sends, Date.now() - pending.firstSentAt), resent, place: requestPlace, requestTicket, requestTarget: pending.targetLabel, message: pending.targetLabel ? "연결하지 못했습니다. 같은 참가자 요청을 다시 확인하세요." : "연결하지 못했습니다. 같은 업무·티켓으로 다시 시도하세요." });
    } finally {
      window.clearTimeout(timeout);
      window.clearTimeout(answerTimeout);
      scanBusyRef.current = false;
      setSubmitting(false);
    }
  }

  function resendScan() {
    const pending = pendingScanRef.current;
    if (!pending || result.kind !== "failed") return;
    // A laptop that slept past the limit must not admit someone late: the operator decides from here.
    if (scanResendDelay(pending.sends, Date.now() - pending.firstSentAt) === null) { setResult({ ...result, resendIn: null }); return; }
    void submitTicket(result.requestTicket, true, undefined, true);
  }

  async function onScan(event: React.FormEvent) {
    event.preventDefault();
    // H03: 코드 칸에 스캐너가 쳐 넣은 입력도 보류 중에는 새 입장을 시작하지 않는다(스캐너 핸들러·명단 행·도착 카드와 같은 거절).
    if (deskHoldRef.current) { refuseHeld(); return; }
    await submitTicket(ticket);
  }

  async function refreshDeskStatus() {
    if (refreshing || submitting || writeLocked || scanUnknown) return;
    if (!(await load(true)) || currentEventRef.current !== targetEventId) return;
    if (rewardDeskError) setRewardDeskError(null);
    if (result.kind === "failed" && (result.deskRefreshRequired || result.sourceRefreshRequired)) {
      setResult((current) => current === result ? { kind: "idle" } : current);
    }
    document.getElementById("staff-desk")?.focus();
  }

  async function confirmChangedDeskDirection(startCamera = false) {
    const id = deskId;
    const shown = deskDirectionReviewsRef.current[id];
    if (!shown || !shown.to || directionConfirmRef.current || submitting || writeLocked || scanUnknown || pendingScanRef.current || receiptRefreshRef.current) return;
    directionConfirmRef.current = true;
    setConfirmingDirection(true);
    try {
      if (!(await load(true)) || currentEventRef.current !== targetEventId || selectedDeskIdRef.current !== id) return;
      const latest = lastLoadedScopeRef.current;
      const desk = latest?.desks.find((item) => item.id === id);
      const current = deskDirection(desk?.action);
      const review = deskDirectionReviewsRef.current[id];
      if (!desk || desk.open === false || !latest?.assignments.some((item) => item.targetId === id) ||
          !current || current !== shown.to || !review || review.from !== shown.from || review.to !== shown.to) return;
      confirmedDeskDirectionsRef.current.set(id, current);
      const remaining = { ...deskDirectionReviewsRef.current };
      delete remaining[id];
      deskDirectionReviewsRef.current = remaining;
      setDeskDirectionReviews(remaining);
      rememberDeskInAddress(id, current);
      setSwitchError("");
      // The one start button confirms the direction and opens the camera; the camera is the next thing to use.
      if (startCamera) setCameraOpen(true);
      else window.requestAnimationFrame(() => document.getElementById("staff-desk")?.focus());
    } finally {
      directionConfirmRef.current = false;
      if (currentEventRef.current === targetEventId) setConfirmingDirection(false);
    }
  }

  async function refreshManualRoster() {
    if (refreshing || submitting || writeLocked || scanUnknown) return;
    if (!(await load(true)) || currentEventRef.current !== targetEventId) return;
    setResult((current) => current.kind === "failed" && current.manualRefreshRequired ? { kind: "idle" } : current);
    // The name search is a sheet now: bring it back so the refreshed list is in front of the operator.
    setEntryMode("roster");
    window.requestAnimationFrame(() => document.getElementById("staff-manual-search")?.focus());
  }

  async function refreshBoothStatus() {
    if (refreshing || submitting || scanControlsLocked || scanBusyRef.current) return;
    setCameraOpen(false);
    setBoothCopyNotice(null);
    if (!(await load(true)) || currentEventRef.current !== targetEventId) return;
    if (boothRefreshRequired) setResult((current) => current === result ? { kind: "idle" } : current);
    document.getElementById("staff-booth")?.focus();
  }

  async function postRewardCommand(command: "reward.lookup" | "reward.collect", payload: Record<string, unknown>) {
    if (assignmentStale) throw new Error("현재 업무 배정을 확인한 뒤 다시 시도하세요.");
    if (orgChanged) {
      throw new Error("다른 탭에서 조직이 전환됐습니다. 위 안내에서 전환을 먼저 확인하세요.");
    }
    if (!assignment || activeTask !== "desk") throw new Error("배정된 출입구를 먼저 선택하세요.");
    const attempt = JSON.stringify([activeScope.eventId, assignment.id, command, payload]);
    let pending = pendingRewardCommandsRef.current.get(attempt);
    if (!pending) { pending = { id: randomCommandId(), uncertain: false, command, payload }; pendingRewardCommandsRef.current.set(attempt, pending); }
    const commandId = pending.id;
    const retrying = pending.uncertain;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 15000);
    try {
      const response = await operatorFetch(`/api/events/${encodeURIComponent(activeScope.eventId)}/commands`, {
        method: "POST",
        signal: controller.signal,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ commandId, command, assignmentId: assignment.id, payload }),
      }).catch((error: unknown) => {
        if (isOrganizationContextBlock(error) && !pending.uncertain) {
          pendingRewardCommandsRef.current.delete(attempt);
          throw new Error("조직 전환을 먼저 확인하세요. 요청은 보내지 않았습니다.");
        }
        pending.uncertain = true;
        throw new Error(command === "reward.collect"
          ? "수령 처리 응답을 확인하지 못했습니다. 같은 요청을 다시 확인하거나 위에서 서버 처리를 확인하세요."
          : "경품 조회 응답을 확인하지 못했습니다. 다시 조회하세요.");
      });
      const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
      if (!response.ok) {
        if (response.status === 401) setSessionExpired(true);
        const uncertain = pending.uncertain || response.status >= 500 || [408, 425, 429].includes(response.status);
        if (!uncertain) pendingRewardCommandsRef.current.delete(attempt);
        else pending.uncertain = true;
        if (uncertain) throw new Error(command === "reward.collect"
          ? "이전 경품 요청의 처리 여부를 확인하지 못했습니다. 같은 요청으로 다시 확인하세요."
          : "최신 경품 상태를 확인하지 못했습니다. 다시 조회하세요.");
        const message = typeof data?.error === "string" ? data.error : "경품 요청을 처리하지 못했습니다.";
        if (data?.code === "REWARD_DESK_CHANGED") throw new RewardContextError(message, "desk");
        if (data?.code === "REWARD_VERIFICATION_CHANGED") throw new RewardContextError(message, "identity");
        if (command === "reward.collect" && response.status === 409) {
          if (data?.code === "REWARD_ALREADY_RECEIVED") throw new SettledRewardError(message, "RECEIVED");
          if (data?.code === "REWARD_CANCELLED") throw new SettledRewardError(message, "CANCELLED");
        }
        throw new Error(message);
      }
      if (!data || Array.isArray(data)) {
        pending.uncertain = true;
        throw new Error("경품 응답을 확인하지 못했습니다. 같은 요청으로 다시 시도하세요.");
      }
      return { data, attempt, retrying, commandId };
    } finally {
      window.clearTimeout(timeout);
    }
  }

  async function readRewardSnapshot(payload: RewardLookup) {
    const { data, attempt, retrying, commandId } = await postRewardCommand("reward.lookup", payload);
    const person = typeof data.participant === "object" && data.participant !== null
      ? data.participant as Record<string, unknown>
      : null;
    const rewards = parseRewardList(data.rewards);
    if (!person || typeof person.id !== "string" || !person.id || typeof person.name !== "string" || !person.name || rewards === null ||
        data.rewardRequestVersion !== 1 || !(data.rewardVerificationId === commandId || (activeScope.operator && data.rewardVerificationId === undefined)) || ("participantId" in payload && person.id !== payload.participantId)) {
      const pending = pendingRewardCommandsRef.current.get(attempt);
      if (pending) pending.uncertain = true;
      throw new Error("경품 조회 응답을 확인하지 못했습니다. 다시 조회하세요.");
    }
    pendingRewardCommandsRef.current.delete(attempt);
    return {
      target: { id: person.id, name: person.name, company: typeof person.company === "string" ? person.company : "", verificationId: commandId, ticket: "ticket" in payload ? payload.ticket : "" },
      rewards, retrying,
    };
  }

  function invalidateRewardContext(error: RewardContextError) {
    clearRewardPanel();
    if (error.reason === "desk") setRewardDeskError(error.message);
    else {
      setRewardLookupTicket("");
      setLastScannedTicket("");
      setRewardError(error.message);
    }
    setRewardFocus({ id: error.reason === "desk" ? "staff-reward-desk-recheck" : "reward-lookup-ticket" });
  }

  function rewardLookupRefused() {
    return !rewardEnabled || !isExitDesk || !ready || Boolean(rewardRequestRef.current) || scanBusyRef.current ||
      Boolean(pendingScanRef.current) || Boolean(pendingCorrectRef.current) || receiptRefreshRef.current || rewardCollectUncertain || receiptLock;
  }
  async function loadRewards(payload: RewardLookup, refresh = false) {
    if (rewardLookupRefused()) return;
    const request = Symbol("reward-lookup");
    rewardRequestRef.current = request;
    setRewardLookupLoading(true);
    if (!refresh && "ticket" in payload) {
      setRewardLookupTicket(payload.ticket);
      clearRewardPanel();
    } else {
      setRewardError(null);
      setRewardNotice(null);
    }
    try {
      const response = await readRewardSnapshot(payload);
      if (rewardRequestRef.current !== request || currentEventRef.current !== targetEventId) return;
      // A recovered read receipt can contain the snapshot from before another desk acted.
      const latest = response.retrying ? await readRewardSnapshot(payload) : response;
      if (rewardRequestRef.current !== request || currentEventRef.current !== targetEventId) return;
      setRewardTarget(latest.target);
      setTargetRewards(latest.rewards);
      setPrizeView((view) => (view === "window" ? view : latest.rewards.length ? "page" : "none"));
      setRewardDataLoaded(true);
      setRewardNotice(refresh ? `${latest.target.name}님의 경품 정보를 다시 확인했습니다.` : `${latest.target.name}님의 경품을 확인했습니다.`);
    } catch (error) {
      if (rewardRequestRef.current === request && currentEventRef.current === targetEventId) {
        if (error instanceof RewardContextError) invalidateRewardContext(error);
        else {
          setRewardDataLoaded(false);
          setRewardError(error instanceof Error ? error.message : "경품을 조회하지 못했습니다.");
        }
      }
    } finally {
      if (rewardRequestRef.current === request) {
        rewardRequestRef.current = null;
        setRewardLookupLoading(false);
      }
    }
  }

  async function lookupRewardsByTicket(event: React.FormEvent, ticketOverride?: string) {
    event.preventDefault();
    const lookupTicket = (ticketOverride ?? rewardLookupTicket).trim();
    if (lookupTicket) await loadRewards({ ticket: lookupTicket });
  }

  async function refreshTargetRewards() {
    if (!rewardTarget) return;
    await loadRewards(rewardTarget.ticket ? { ticket: rewardTarget.ticket }
      : { participantId: rewardTarget.id, verificationId: rewardTarget.verificationId }, true);
  }

  function askCollect(reward: DeskReward, retrying: boolean) {
    if (!rewardTarget) return;
    const { id, name } = rewardTarget;
    if (retrying) { void collectReward(reward, id); return; }
    rewardAsk.ask({ question: `${name}님이 「${reward.name}」 경품을 받았다고 기록할까요?`, summary: "「수령 완료」로 바뀐 것을 보고 경품을 건네세요.", confirmLabel: "수령 확인", run: () => collectRewardRef.current(reward, id) });
  }
  async function collectReward(reward: DeskReward, personId: string) {
    if (rewardTarget?.id !== personId) return;
    if (rewardRequestRef.current || scanBusyRef.current || pendingScanRef.current || pendingCorrectRef.current || receiptRefreshRef.current || receiptLock) return;
    if (pendingCollection && pendingCollection.payload.id !== reward.id) return;
    // 묻는 사이에 이 출입구가 멈췄거나 방향이 바뀌었으면 보내지 않고, 서버가 거절할 때와 같은 말로 알린다.
    if (!pendingCollection && (!isExitDesk || deskClosed)) { invalidateRewardContext(new RewardContextError(REWARD_DESK_ONLY, "desk")); return; }
    if (!rewardTarget?.verificationId || !assignment || !ready || !rewardDataLoaded || !canHandOutReward(reward) || reward.status !== "READY") return;
    const request = Symbol("reward-collect");
    rewardRequestRef.current = request;
    setRewardCollectingId(reward.id);
    setRewardError(null);
    setRewardNotice(null);
    try {
      const { data, attempt } = await postRewardCommand("reward.collect", { id: reward.id, verificationId: rewardTarget.verificationId, expectedParticipantId: rewardTarget.id });
      if (rewardRequestRef.current !== request || currentEventRef.current !== targetEventId) return;
      const result = typeof data.reward === "object" && data.reward !== null
        ? data.reward as Record<string, unknown>
        : null;
      if (!result || result.id !== reward.id || result.participantId !== rewardTarget.id || result.status !== "RECEIVED" || data.rewardRequestVersion !== 1) {
        const pending = pendingRewardCommandsRef.current.get(attempt); if (pending) pending.uncertain = true;
        throw new Error("수령 결과를 확인하지 못했습니다. 같은 요청으로 다시 확인하세요.");
      }
      pendingRewardCommandsRef.current.delete(attempt);
      setTargetRewards((items) => items.map((item) => item.id === reward.id ? { ...item, status: "RECEIVED" } : item));
      setRewardNotice(`${reward.name} · 수령 완료`);
    } catch (error) {
      if (rewardRequestRef.current !== request || currentEventRef.current !== targetEventId) return;
      if (error instanceof SettledRewardError) {
        setTargetRewards((items) => items.map((item) => item.id === reward.id
          ? { ...item, status: error.status, issue: `${error.message} 지급 기록을 운영자에게 확인하세요.` }
          : item));
      } else if (error instanceof RewardContextError) {
        invalidateRewardContext(error);
      } else {
        setRewardError(error instanceof Error ? error.message : "경품 수령 처리를 확인하지 못했습니다.");
        // 결과를 모르는 요청은 창 밖의 확인 자리(서버 처리 확인 · 확인 중단)에서 풀어야 한다.
        if ([...pendingRewardCommandsRef.current.values()].some((entry) => entry.uncertain)) setPrizeView("page");
      }
    } finally {
      if (rewardRequestRef.current === request) {
        rewardRequestRef.current = null;
        setRewardCollectingId(null);
      }
    }
  }

  // A valid QR for the wrong person is accepted instantly, so the latest
  // record of this session carries its own correction. The server still
  // enforces desk scope and authorship; other records stay read-only here.
  const correctTarget = result.kind === "ok" ? result : lastScan;
  const correctableCheck = deskSourcesAvailable && correctTarget && correctTarget.checkId && !correctTarget.correctionChanged && !correctTarget.recordStatus
    ? activeScope.checks.find(
        (check) => check.id === correctTarget.checkId && check.participantId === correctTarget.participantId && check.corrected !== true && check.deskId === deskId
      ) ?? null
    : null;

  async function correctLatest(event: React.FormEvent, retrySame = false) {
    event.preventDefault();
    if (pendingScanRef.current || receiptRefreshRef.current || rewardRequestRef.current) return;
    // Synchronous double-click guard: `correcting` state lands a render
    // late, so two rapid submits would otherwise both fire in the same tick.
    if (correctingRef.current || correcting) return;
    const stored = pendingCorrectRef.current;
    let pending: CorrectionPending;
    if (retrySame && stored) {
      // Replay the stored request verbatim: same event, assignment, record,
      // payload, and command id — never the currently selected context.
      pending = stored;
    } else {
      // The outcome is still unknown: resolve the stored request first
      // instead of minting a second correction for another target.
      if (correctUnknown) return;
      if (rewardCollectUncertain || receiptLock || rewardLookupLoading || rewardCollectingId !== null) return;
      // No new correction starts after an other-tab organization change;
      // the retained retry below still resolves through the frozen request
      // organization in the shared adapter.
      if (orgChanged || assignmentStale) return;
      if (!correctableCheck || !assignment || !correctReason.trim()) return;
      pending = buildCorrectionPending({
        eventId: activeScope.eventId,
        assignmentId: assignment.id,
        checkId: correctableCheck.id,
        reason: correctReason.trim(),
        stored,
      });
      // Mint and retain before the first await: a rapid second attempt (or a
      // render between ticks) reuses this identity instead of minting another.
      pendingCorrectRef.current = pending;
    }
    correctingRef.current = true;
    setCorrecting(true);
    setCorrectNotice(null);
    try {
      const res = await operatorFetch(`/api/events/${encodeURIComponent(pending.eventId)}/commands`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          commandId: pending.commandId,
          command: "check.correct",
          assignmentId: pending.assignmentId,
          payload: { id: pending.checkId, reason: pending.reason },
        }),
      });
      const data = (await res.json()) as { error?: unknown; code?: unknown; check?: { id?: unknown; corrected?: unknown; correction?: { id?: unknown } } } | null;
      if (!res.ok) {
        if (res.status === 401) setSessionExpired(true);
        if (res.status === 409 && data?.code === "CHECK_CORRECTION_STALE") {
          pendingCorrectRef.current = null;
          forgetOperatorReceipt(pending.commandId);
          setCorrectUnknown(false);
          setCorrectReason("");
          clearRewardPanel();
          setResult((current) => current.kind === "ok" && current.checkId === pending.checkId
            ? { ...current, correctionChanged: true } : current);
          setLastScan(null);
          setSheet(null);
          await load(true);
          return;
        }
        const uncertain = correctUnknown || res.status >= 500 || [408, 425, 429].includes(res.status);
        if (uncertain) {
          setCorrectUnknown(true);
          setCorrectNotice("정정 응답을 확인하지 못했습니다. 대상·사유를 바꾸지 말고 같은 요청으로 다시 시도하세요.");
        } else {
          if (pendingCorrectRef.current?.key === pending.key) pendingCorrectRef.current = null;
          setCorrectUnknown(false);
          setCorrectNotice(typeof data?.error === "string" ? data.error : "정정하지 못했습니다.");
        }
        return;
      }
      if (data?.check?.id !== pending.checkId || data.check.corrected !== true || data.check.correction?.id !== pending.commandId) {
        setCorrectUnknown(true);
        setCorrectNotice("정정 응답을 확인하지 못했습니다. 대상·사유를 바꾸지 말고 같은 요청으로 다시 시도하세요.");
        return;
      }
      if (pendingCorrectRef.current?.key === pending.key) pendingCorrectRef.current = null;
      setCorrectUnknown(false);
      setCorrectNotice("기록을 정정했습니다. 현재 입장 상태에 반영되었습니다.");
      setCorrectReason("");
      setLastScan(null);
      setSheet(null);
      setResult({ kind: "idle" });
      await load(true);
    } catch {
      // Offline or dropped connection: the server may still have committed,
      // so the retained id stays for a same-request replay. Nothing is queued.
      setCorrectUnknown(true);
      setCorrectNotice("연결하지 못했습니다. 대상·사유를 바꾸지 말고 같은 요청으로 다시 시도하세요.");
    } finally {
      correctingRef.current = false;
      setCorrecting(false);
    }
  }

  const walkIn = result.kind === "ok" && result.action === "IN" && !result.correctionChanged && !historicalScan;
  const selfBooth = activeTask === "booth" && boothMode === "SELF";
  const cameraMounted = !selfBooth && cameraOpen && ready && !orgChanged && !scanUnknown && !laptop;
  // H03 (docs/design-decisions.md HD1): 노트북·콘솔 데스크 모드는 성공 결과가 「다음 참가자」 전까지 남는다. 휴대폰 카메라 띠·키오스크·태블릿은 지금 그대로.
  const deskHold = !deskAuto && deskHoldActive({
    deskMode, kiosk, activeTask, cameraMounted, resultKind: result.kind,
    action: result.kind === "ok" ? result.action : undefined,
    historicalScan: Boolean(historicalScan), correctionChanged: result.kind === "ok" && result.correctionChanged === true,
  });
  deskHoldRef.current = deskHold;
  // The prize panel keeps the result open while there is something to hand over, to
  // recheck, or an error to read (a rejected handout clears the target but leaves its message).
  const rewardHold = rewardEnabled && isExitDesk && Boolean(assignment) && result.kind === "ok" && !historicalScan
    && (rewardTarget ? (prizeView !== "none" && targetRewards.length > 0) || !rewardDataLoaded || Boolean(rewardError) : Boolean(rewardError) || rewardLookupTicket.trim() !== "");
  const prizesLeft = targetRewards.filter(awaitsHandout).length;
  // 주황 단추는 하나: 지금 건넬 첫 경품. 나머지는 흰 단추로 두고, 하나를 건네면 다음 것이 주황이 된다.
  const nextPrizeId = targetRewards.find((reward) => canHandOutReward(reward) && reward.status === "READY")?.id;
  const prizeWindowOpen = rewardHold && prizeView === "window" && rewardTarget !== null && sheet === null
    && !rewardCollectUncertain && !correctionLocked && !receiptLock;
  // A plain success carries nothing to read or do: it hands back to the
  // camera by itself (or on a tap). Anything that needs a decision holds.
  const plainSuccess = result.kind === "ok" && !result.correctionChanged && !historicalScan && !correctionLocked && !rewardCollectUncertain
    && !directionReview && !nametagOpen && !writeLocked && !correctUnknown && !rewardHold && sheet === null && entryMode !== "roster" && !deskHold;
  const infoFailure = result.kind === "failed" && !result.uncertain && (result.alreadyIn === true || result.alreadyOut === true || boothLimitReached);
  const infoAuto = infoFailure && !writeLocked && sheet === null && entryMode !== "roster";
  // The scanned person's desk information (phone masked, registration type, the fields marked 「데스크에 표시」)
  // shows on the result itself, so the operator never opens 최근 처리 to see who was just let in. A read only:
  // a failed read never touches the committed scan.
  // Staff-desk laptop only (owner decision): kiosk and tablet screens face the participant, so the read is never made there.
  const showDeskInfo = deskMode === "desk" && result.kind === "ok" && result.action !== "STAMP" && !historicalScan && !result.correctionChanged
    && activeTask === "desk" && Boolean(assignment) && Boolean(selectedDesk);
  const deskInfoRows: { label: string; value: string }[] = deskInfo.status === "ready" ? [
    { label: "연락처", value: maskPhone(deskInfo.detail.phone) },
    ...(registrationTypeLabel(deskInfo.detail.registrationType) ? [{ label: "등록 유형", value: registrationTypeLabel(deskInfo.detail.registrationType) }] : []),
    ...deskInfo.detail.extras,
  ] : [];
  const stageTone = result.kind === "ok"
    ? (plainSuccess || !(correctionLocked || result.correctionChanged || historicalScan) ? "ok" : "warn")
    : result.kind === "failed"
      ? (infoFailure ? "info" : result.uncertain || result.attendanceReviewRequired || result.eligibilityReviewRequired || result.manualRefreshRequired || result.deskRefreshRequired || result.sourceRefreshRequired ? "warn" : "bad")
      : "idle";
  if (resultSeqRef.current.last !== result) resultSeqRef.current = { last: result, seq: resultSeqRef.current.seq + 1 };
  const resultSeq = resultSeqRef.current.seq;
  const cameraOffered = !laptop && !selfBooth && !noCamera;
  const printCurrent = printJob && printJob.result === result ? printJob : null;
  const printPending = printCurrent?.status === "pending";
  // H03: 명찰을 이미 다룬 결과인가 = 자동 출력이 인쇄 창으로 보냈거나, 이 탭이 이미 뽑았거나, 직원이 인쇄 창을 연 적이 있다.
  // 어느 것도 종이가 나왔다는 증거는 아니다. 그래서 완료 안내는 직원에게 확인을 맡긴다.
  const holdInput = {
    action: result.kind === "ok" ? result.action : undefined,
    nametag: selectedDesk?.nametag,
    printed: result.kind === "ok" && (printCurrent?.status === "sent" || printedParticipantsRef.current.has(result.participantId) || printAttemptResult === result),
    reentry: result.kind === "ok" && result.reentry,
  };
  // 정정·경품·방향 확인처럼 다른 결정이 결과를 붙잡고 있으면 기존 「다음 참가자」 패널이 먼저다.
  const holdOtherDecision = correctionLocked || rewardCollectUncertain || Boolean(directionReview) || writeLocked || correctUnknown || rewardHold;
  const holdPrint = deskHold && !holdOtherDecision && deskHoldStep(holdInput) === "print";
  // 거절 안내는 결과 칸 안(주 동작 바로 위)에 둔다. 화면 맨 위에 끼우면 스테이지가 밀려 「인쇄 없이 다음」이 화면 밖으로 나간다.
  const holdRefusalInPanel = deskHold && !plainSuccess && scannerNotice === DESK_HOLD_REFUSED_NOTICE;
  // 한 명씩 처리 안내(인쇄하세요 / 명찰을 확인하고 전달하세요)도 주 동작 바로 위에 둔다. 스크롤 영역에 두면 붙어 있는 패널 밑으로 가려진다.
  const holdNoteInPanel = deskHold && !plainSuccess && !holdOtherDecision && result.kind === "ok"
    && !(result.recordStatus === "UNAVAILABLE" || (activeTask === "desk" && !deskSourcesAvailable));
  // 자동 출력이 인쇄 단계를 지나가면(출력 대기 → 전송) 주 동작 버튼이 바뀌거나 다시 켜진다. 포커스가 몸통에 떨어졌다면 새 주 동작으로 옮긴다.
  // 경품 창을 닫으면 그 목록이 버튼 줄에 붙어 줄이 커진다: 휴대폰에서 이름이 가리지 않게 결과를 다시 들인다.
  const holdStepKey = deskHold ? `${holdPrint ? "print" : "done"}${printPending ? "-pending" : ""}${rewardHold && !prizeWindowOpen ? "-prizes" : ""}` : "";
  // With the camera on, a plain success is a band at the top and the camera keeps reading, so a
  // line of people is not held up by the result. A new ticket replaces the band; anything that
  // needs a decision, and a name tag print in progress, still take the whole stage and hold.
  const successBand = plainSuccess && autoNext && cameraMounted && !printCurrent;
  // Information to read on the result needs longer than a bare name: at least 5 s while it is shown (or loading).
  const autoMs = autoNext ? (plainSuccess ? (showDeskInfo ? 5000 : successBand ? 3000 : 1500) : infoAuto ? 3000 : 0) : 0;
  // Two or more running entry desks: the console screen says which one this device receives.
  const multiPlace = activeScope.desks.filter((desk) => desk.open !== false && desk.action === "IN").length >= 2;
  const counted = deskCounts(deskParticipants);
  // The same count as the side header and the recent panel (desk-counts.ts), not the waiting list's own poll.
  const insideNow = activeScope.participantsAvailable ? counted.inside : arrivals.view ? arrivals.view.entered : null;
  function changeDesk(id: string) {
    if (!allowContextChange()) return;
    selectedDeskIdRef.current = id;
    selectDeskDirection(id, activeScope);
    setDeskId(id);
    setCameraOpen(false);
    setResult({ kind: "idle" });
    clearRewardPanel();
    const direction = deskDirection(activeScope.desks.find((desk) => desk.id === id)?.action);
    if (direction && activeScope.operator) rememberDeviceDesk(targetEventId, id, direction);
  }
  const scanSuspended = submitting || (result.kind !== "idle" && !successBand) || writeLocked || sheet !== null || entryMode === "roster";
  // On a laptop desk, or while a waiting person is on the card, the camera is one fallback among
  // the others, not the main action.
  const deskCameraTile = (wide && activeTask === "desk") || Boolean(arrivalCard.arrival);
  // Where the camera button is the bar's main action, it also confirms the desk direction: one tap
  // instead of a confirm and then a start. The direction stays named on the button.
  const directionStart = Boolean(directionReview?.to && selectedDesk && !deskClosed && !embedded && !deskCameraTile && !cameraMounted && cameraOffered && activeTask === "desk" && result.kind === "idle");
  const directionLabel = directionReview?.to === "OUT" ? "퇴장" : "입장";
  // With a scanner and no camera running, the result stays until the next ticket replaces it.
  // The console screen goes back to waiting by itself, so the next arrival can take the stage.
  const holdForNextScan = wide && !cameraMounted && !embedded;
  // 스캔을 지금 받을 수 없으면 알림을 띄우고 true. 전역 스캐너(onScannerCode)와 코드 칸 스캔(onFieldScan)이 같은 거절을 쓴다.
  function scanRefused(): boolean {
    const held = result.kind === "failed" && Boolean(result.uncertain || result.manualRefreshRequired || result.deskRefreshRequired || result.sourceRefreshRequired);
    if (held || writeLocked || submitting || scanBusyRef.current || pendingScanRef.current || receiptRefreshRef.current || rewardRequestRef.current || printPending || sheet === "correct" || sheet === "rewards" || rewardHold) {
      // 한 명씩 처리 중이면 같은 거절 자리(주 동작 위 패널)·소리·재안내를 쓴다(자동 출력 대기, 정정·경품 창, 경품 보류).
      if (deskHold) refuseHeld();
      else setScannerNotice(scanResendWait !== null
        ? "방금 찍은 티켓은 처리하지 않았습니다. 앞 사람 처리가 끝나면 다시 찍어 주세요."
        : "방금 찍은 티켓은 처리하지 않았습니다. 화면의 안내를 먼저 끝낸 뒤 다시 찍어 주세요.");
      return true;
    }
    // H03: 지금 참가자를 「다음 참가자」로 넘기기 전의 스캔은 줄 세우지 않고 돌려보낸다(자격 문자열을 메모리에 쌓지 않고, 다른 사람에게 늦게 입장이 찍히지 않게).
    if (deskHold) {
      refuseHeld();
      return true;
    }
    if (!ready) {
      setScannerNotice(`방금 찍은 티켓은 처리하지 않았습니다. ${scanHint}`);
      return true;
    }
    return false;
  }
  // 코드 칸·이름 검색에서 스캐너 속도로 들어온 티켓 모양 입력(HD7). 한글 입력기가 칸에 쌓은 글자는 처리 뒤 남기지 않는다.
  function onFieldScan(fieldId: string, code: string) {
    if (fieldId === "staff-manual-search") {
      // 명단 찾기에 찍힌 티켓은 이름이 아니다: 전역 스캔과 같은 길로 처리하고 검색어를 비운다(현장 등록으로 오해하지 않게).
      onScannerCode(code);
      setManualQuery("");
      return;
    }
    if (fieldId === "reward-lookup-ticket") {
      if (rewardLookupRefused()) {
        setScannerNotice("방금 찍은 티켓은 처리하지 않았습니다. 화면의 안내를 먼저 끝낸 뒤 다시 찍어 주세요.");
        if (!rewardRequestRef.current) setRewardLookupTicket("");
        return;
      }
      void loadRewards({ ticket: code.trim() });
      return;
    }
    if (selfBooth) return;
    if (scanRefused()) {
      // 칸에 남은 한글을 지운다. 처리 중이거나 결과를 확인 중인 요청의 코드는 그대로 둔다.
      if (!scanBusyRef.current && !submitting && !pendingScanRef.current) { scanEditRevisionRef.current += 1; setTicket(""); }
      return;
    }
    setScannerNotice("");
    scanEditRevisionRef.current += 1;
    setTicket(code);
    void submitTicket(code);
  }
  function onScannerCode(code: string) {
    if (selfBooth) return;
    if (scanRefused()) return;
    setScannerNotice("");
    setSheet(null);
    setEntryMode("scan");
    setManualQuery("");
    primeScanFeedback();
    setTicket(code);
    void submitTicket(code);
  }
  const waiting = arrivalCard.arrival;
  // 노트북 데스크 단축키 (UX 개선 11호): a laptop at a desk, nothing open on top of it. Enter lives on the arrival card.
  const deskKeys = laptop && activeTask === "desk" && !sheet && !phoneLinkOpen && !posterOpen && !deskHold;
  const canSwitchDirection = Boolean(selectedDesk && !directionReview && (embedded || operatorViewer) && !switching && !scanControlsLocked && !submitting && !writeLocked);
  // Whether the explicit switched-card confirm applies at all: the embedded console receiving
  // screen only. On /staff the same operator already owns the scan task, so a fast next person
  // after their own handling must not be asked again.
  const requireSwitchConfirm = Boolean(embedded);
  const switchedUnconfirmed = requireSwitchConfirm && arrivalCard.replaced;
  const arrowArrival = arrivalsOn && result.kind === "idle" && !arrivalBusy && !writeLocked && arrivalActionable() && !switchedUnconfirmed && (arrivals.view?.arrivals.length ?? 0) > 1;
  function stepArrival(step: 1 | -1) {
    if (!arrivalActionable() || switchedUnconfirmed) return;
    const list = arrivals.view?.arrivals ?? [];
    const at = list.findIndex((item) => item.id === waiting?.id);
    const next = list[Math.min(list.length - 1, Math.max(0, (at < 0 ? (step > 0 ? -1 : list.length) : at) + step))];
    if (!next || next.id === waiting?.id) return;
    setSelectedArrival(next.id); setArrivalMessage(""); setHanded("");
  }
  // IO-D02: a desk scan admits at once, name tag or not. The phone line scan (sending the ticket to a laptop to wait
  // for a handover) is gone; the arrival list (poster arrivals) stays its own path.
  // HD9: the switch moves this screen to a desk of the other direction. It never turns the shared desk around,
  // so another laptop at the same desk keeps receiving.
  async function switchDirection(next: "IN" | "OUT") {
    const desk = selectedDesk;
    // 스태프 계정은 배정된 데스크만 다룬다. 서버가 막기 전에 화면이 먼저 꺼 둔다.
    if (!desk || switching || writeLocked || !operatorViewer) return;
    setSwitching(true);
    setSwitchError("");
    // This screen may be stale (a desk was edited in 접수 설정): choose from the real state.
    const fresh = await load(true);
    const desks = lastLoadedScopeRef.current?.desks ?? [];
    const now = deskDirection(desks.find((item) => item.id === desk.id)?.action);
    if (!fresh) {
      setSwitchError("출입구 상태를 다시 읽지 못했습니다. 연결을 확인하고 다시 눌러 주세요.");
      setSwitching(false);
      return;
    }
    if (desk.action === next || now === next) {
      // Already there, or the desk itself was changed meanwhile: a changed direction opens the review.
      if (now === next && !deskDirectionReviewsRef.current[desk.id]) setSwitchError(`이미 ${next === "IN" ? "입장" : "퇴장"} 받는 화면입니다.`);
      setSwitching(false);
      return;
    }
    const mode = desk.mode || "desk";
    let targetId = deskForDirection(desks, next, readDeviceDesk(targetEventId)[next], mode)?.id ?? "";
    if (!targetId) {
      // No desk works in that direction yet: add one instead of turning this one around.
      const sent = await sendDesk("desk.save", "", {
        name: next === "IN" ? "입구" : "출구", action: next, mode, open: true, nametag: desk.nametag !== false,
      });
      const created = sent.ok ? (sent.data.desk as { id?: unknown } | undefined)?.id : undefined;
      if (typeof created !== "string" || !created) {
        setSwitchError((!sent.ok && sent.message) || "방향을 바꾸지 못했습니다. 다시 시도해 주세요.");
        setSwitching(false);
        return;
      }
      targetId = created;
    }
    // This screen chose the direction itself, so it starts confirmed in the new one.
    rememberDeviceDesk(targetEventId, targetId, next);
    rememberDeskInAddress(targetId, next);
    window.location.reload();
  }
  // Every desk command shares the login check; the request ids live with sendDeskCommand.
  async function sendDesk(command: string, assignmentId: string, payload: Record<string, unknown>) {
    const sent = await sendDeskCommand(targetEventId, command, assignmentId, payload);
    if (!sent.ok && sent.status === 401) setSessionExpired(true);
    return sent;
  }
  async function runArrival(kind: "handover" | "approve" | "readmit" | "cancel",
    arrival: DeskArrival, work: () => Promise<{ ok: boolean; message?: string }>) {
    if (arrivalBusy || writeLocked || switching || !arrivalActionable() || switchedUnconfirmed) return;
    setArrivalBusy(true);
    setArrivalMessage("");
    const outcome = await work();
    if (!outcome.ok) setArrivalMessage(outcome.message ?? "처리하지 못했습니다.");
    await arrivals.refresh();
    // Only the completed target is released: a card that switched itself meanwhile still needs confirming.
    if (outcome.ok) arrivalCard.release(arrival.id);
    setArrivalBusy(false);
  }
  async function handOver(arrival: DeskArrival, reentryReason?: string) {
    // Bind to the desk the last fresh read named: a switch or refresh meanwhile must not
    // hand this person over at another desk. The arrival id comes from the same read.
    const atDesk = arrivalDesk?.id === deskId ? arrivalDesk : null;
    const atEntry = arrivalsOn && atDesk && arrivalAssignment;
    if (!atEntry || arrivals.view?.desk.id !== deskId) return { ok: false as const, message: "출입구 상태를 다시 확인한 뒤 진행해 주세요." };
    const sent = await sendDesk("arrival.handover", arrivalAssignment, { deskId: atDesk.id, arrivalId: arrival.id, ...(reentryReason ? { reentryReason } : {}) });
    if (!sent.ok) return sent;
    setSelectedArrival("");
    setHanded(arrival.name);
    primeScanFeedback();
    playScanFeedback("ok", soundOnRef.current);
    // The entry can be corrected from 최근 처리 like any scan.
    setLastScan({ kind: "ok", participantId: arrival.participantId, name: arrival.name, action: "IN", reentry: Boolean(reentryReason),
      checkId: typeof sent.data.checkId === "string" ? sent.data.checkId : undefined,
      place: { task: "desk", placeName: selectedDesk?.name ?? "", actionLabel: "입장" } });
    void load(true);
    return sent;
  }
  async function approveAndHandOver(arrival: DeskArrival) {
    // Only the status shown on the card is approved: a cancellation made meanwhile stays cancelled.
    // Re-check the latest scope before handing over: an approval without a following entry is a
    // partial success, so report it and stop instead of pretending the person entered.
    const approved = await sendDesk("participant.status", arrivalAssignment,
      { id: arrival.participantId, status: "APPROVED", expectedStatus: arrival.review });
    if (!approved.ok) return approved;
    if (!(await load(true)) || currentEventRef.current !== targetEventId || selectedDeskIdRef.current !== deskId) {
      return { ok: false as const, message: "승인은 됐지만 입장을 확인하지 못했습니다. 도착 목록을 다시 확인한 뒤 입장 처리를 눌러 주세요." };
    }
    return handOver(arrival);
  }
  const resultPerson = result.kind === "ok" && result.action !== "STAMP"
    ? deskParticipants.find((person) => person.id === result.participantId) : undefined;
  const sameName = result.kind === "failed" && result.alreadyName
    ? deskParticipants.filter((person) => person.name.trim() === result.alreadyName) : [];
  const alreadyPerson = sameName.length === 1 ? sameName[0] : undefined;
  const affiliationOf = (person?: DeskParticipant) => [person?.company, person?.group].filter(Boolean).join(" · ");
  const approved = { length: counted.approved };
  const insideCount = counted.inside;
  const placeTitle = activeTask === "desk" ? (selectedDesk?.name ?? "출입구") : (selectedBooth?.name ?? "부스");
  // The standing status (counts + newest-first list + detail + manual name tag): one element, shown in
  // the side column on a wide screen and under the bar everywhere else, kiosk and tablet included.
  const deskPlaceName = (check: { deskId: string; deskName?: string }) => activeScope.desks.find((desk) => desk.id === check.deskId)?.name ?? check.deskName ?? "";
  const renderDeskPanel = (look: "card" | "bare" | "plain") => activeTask === "desk" && selectedDesk && assignment && activeScope.checksAvailable ? (
    <DialogsHeldContext.Provider value={orgChanged}>
    <DeskRecentPanel look={look} correctId={correctableCheck?.id ?? ""} onCorrect={() => setSheet("correct")} eventId={targetEventId} deskId={selectedDesk.id} assignmentId={assignment.id} eventName={activeScope.eventName}
      checks={recentChecks} exit={isExitDesk} placeName={deskPlaceName}
      counts={{
        inside: activeScope.participantsAvailable ? counted.inside : null,
        everIn: activeScope.participantsAvailable ? counted.everIn : null,
        handled: deskChecks.filter((check) => check.deskId === selectedDesk.id && !check.corrected).length,
      }}
      canPrint={selectedDesk.nametag !== false} busy={writeLocked || scanControlsLocked} refreshing={refreshing}
      onRefresh={() => { void refreshDeskStatus(); void arrivals.refresh(); }}
      resolvePrint={(check, signal) => readNameTagIdentity(targetEventId, check.participantId, check.name, check.id, `${deskPlaceName(check)} · 입장`, signal)} />
    </DialogsHeldContext.Provider>
  ) : null;
  const deskPanel = renderDeskPanel(embedded ? "plain" : "card");
  // 콘솔의 입장·퇴장 화면: 지금 안에 있는 사람 수와 최근 처리. 넓은 화면에서는 옆 칸, 좁으면 아래에 둔다.
  const consoleStatus = embedded && activeTask === "desk" ? (
    <>
      <p className={prizeStyles.consoleCount}><strong>{insideNow ?? "–"}</strong><span>명이 지금 행사장 안에</span></p>
      {arrivals.error ? <p className={prizeStyles.sideHint} role="status">{arrivals.error}</p> : null}
      {deskPanel ?? <p className={prizeStyles.sideHint}>출입 기록을 확인할 수 없습니다.</p>}
    </>
  ) : null;
  const waitingCount = arrivalsOn ? arrivals.view?.arrivals.length ?? 0 : 0;
  const menuItems: RowMenuItem[] = [
    ...(embedded?.menuItems ?? []).filter((item) => item.key === "tv"),
    { key: "settings", label: "받기 설정", onSelect: () => setSheet("more") },
    ...(activeTask === "desk" && selectedDesk ? [{ key: "poster", label: "안내판 인쇄", onSelect: () => setPosterOpen(true) }] : []),
    // The staff screen of this desk in its own window (second monitor, kiosk, tablet). The same login and assignment apply; the direction in the address is only what the window asks to confirm.
    ...(selectedDesk ? [{ key: "window", label: "새 창으로 열기", onSelect: () => { window.open(`/staff/events/${encodeURIComponent(targetEventId)}?desk=${encodeURIComponent(selectedDesk.id)}&as=${selectedDesk.action === "OUT" ? "OUT" : "IN"}`, "_blank", "noopener"); } }] : []),
    ...(fullscreenAvailable ? [{ key: "fullscreen", label: fullscreen ? "전체 화면 끝내기" : "전체 화면", onSelect: () => void toggleFullscreen() }] : []),
    ...(embedded?.menuItems ?? []).filter((item) => item.key !== "tv"),
  ];
  // Signing in again opens a new tab, so this screen keeps its typed input and unconfirmed requests.
  const signedOut = sessionExpired || arrivals.expired;
  const relogin = signedOut ? (
    <ProductLink variant="ghost" href={loginHrefForLocation(window.location.pathname, window.location.search)} target="_blank" rel="noreferrer">
      다시 로그인<span className="sr-only"> (새 탭)</span>
    </ProductLink>
  ) : null;
  const signedOutLine = signedOut ? <p className={prizeStyles.nextStep}>로그인이 만료됐습니다. {relogin}</p> : null;
  const alreadyDone = result.kind === "failed" && Boolean(result.alreadyIn || result.alreadyOut);
  const failKicker = boothLimitReached ? "인증 한도 도달" : result.kind === "failed" && result.admissionHold?.canApprove ? "승인이 필요합니다" : result.kind === "failed" && result.alreadyOut ? "이미 퇴장했습니다" : result.kind === "failed" && result.alreadyIn ? "이미 입장했습니다" : result.kind === "failed" && result.uncertain ? "처리 결과를 확인하지 못했습니다" : result.kind === "failed" && result.attendanceReviewRequired ? "출입 기록 확인이 필요합니다" : result.kind === "failed" && result.eligibilityReviewRequired ? "참가 상태 확인이 필요합니다" : "처리하지 못했습니다";
  // 승인 권한이 있는 사람에게는 "행사 책임자에게 요청하세요"가 자기 자신을 가리키므로,
  // 막힌 이유만 말하고 다음 길은 아래 안내와 버튼이 맡는다.
  const approverHoldMessage = result.kind === "failed" && result.admissionHold?.canApprove
    ? result.admissionHold.code === "TICKET_WAITLISTED" ? "대기 명단에 있어 입장 처리하지 않았습니다." : "승인 대기 중이라 입장 처리하지 않았습니다."
    : null;
  const resultActions = result.kind === "failed" ? (
    <div className={prizeStyles.nextActions}>
            {relogin}
            {result.uncertain ? (
              <ProductButton type="button" ref={retryFailedRef} className={scanResendWait !== null ? "button button-secondary" : "button button-primary"} disabled={writeLocked || submitting || scanStatusChecking} onClick={() => { void submitTicket(result.requestTicket, true); }}>
                같은 요청 재확인
              </ProductButton>
            ) : null}
            {result.uncertain && inlineScanReceiptId ? <OperatorReceiptRecovery inline currentEventId={targetEventId} onlyCommandId={inlineScanReceiptId} disabled={writeLocked || submitting || receiptRefreshing} onCheckingChange={setScanStatusChecking} /> : null}
            {result.manualRefreshRequired ? (
              <ProductButton type="button" ref={retryFailedRef} className="button button-primary" disabled={refreshing || writeLocked || submitting} onClick={() => void refreshManualRoster()}>
                {refreshing ? "명단 확인 중" : "참가자 명단 다시 확인"}
              </ProductButton>
            ) : result.sourceRefreshRequired ? (
              <ProductButton type="button" ref={retryFailedRef} className="button button-primary" disabled={refreshing || writeLocked || submitting} onClick={() => void refreshDeskStatus()}>
                {refreshing ? "업무 정보 확인 중" : "업무 정보 다시 확인"}
              </ProductButton>
            ) : result.deskRefreshRequired ? (
              <ProductButton type="button" ref={retryFailedRef} className="button button-primary" disabled={refreshing || writeLocked || submitting} onClick={() => void refreshDeskStatus()}>
                {refreshing ? "출입구 상태 확인 중" : "출입구 상태 다시 확인"}
              </ProductButton>
            ) : boothRefreshRequired ? (
              <ProductButton type="button" ref={retryFailedRef} className="button button-primary" disabled={refreshing || writeLocked || submitting} onClick={() => void refreshBoothStatus()}>
                {refreshing ? "부스 상태 확인 중" : "부스 상태 다시 확인"}
              </ProductButton>
            ) : boothLimitReached || result.attendanceReviewRequired || result.eligibilityReviewRequired ? (
              <>
                {result.admissionHold?.canApprove && result.admissionHold.name ? (
                  <ProductLink variant="secondary" href={`/console/events/${encodeURIComponent(activeScope.eventId)}/participants?status=PENDING&q=${encodeURIComponent(result.admissionHold.name)}`}>
                    명단에서 승인
                  </ProductLink>
                ) : null}
                <ProductButton type="button" ref={retryFailedRef} className="button button-primary" disabled={writeLocked} onClick={prepareNextParticipant}>
                  다음 참가자
                </ProductButton>
              </>
            ) : !result.uncertain ? <ProductButton type="button" ref={retryFailedRef} className="button button-primary" disabled={writeLocked} onClick={retryFailedScan}>
              확인
            </ProductButton> : (
              <ProductButton type="button" className="button button-secondary" disabled={submitting || scanStatusChecking} onClick={() => {
                if (!window.confirm("처리됐을 수 있는 요청의 결과를 아직 확인하지 못했습니다. 확인을 중단하면 이 화면에서 요청을 다시 확인할 수 없을 수 있습니다. 운영자에게 기록을 확인한 뒤 계속하세요. 확인을 중단하시겠습니까?")) return;
                if (pendingScanRef.current) {
                  pendingScanIdRef.current.delete(pendingScanRef.current.attempt);
                  abandonOperatorAttempt(pendingScanRef.current.commandId); forgetOperatorReceipt(pendingScanRef.current.commandId);
                }
                pendingScanRef.current = null;
                setResult({ kind: "idle" });
              }}>확인 중단하고 다른 업무</ProductButton>
            )}
    </div>
  ) : null;
  collectRewardRef.current = (reward, personId) => { void collectReward(reward, personId); };
  // 퇴장을 찍으면 스스로 뜨는 창에, 닫으면 결과 아래에, 「경품 조회」 창에도 나온다. 창에는 이미 제목이 있고, 누구인지 아는 창에는 찾는 칸이 없다.
  const rewardPanel = rewardEnabled && isExitDesk && assignment ? (
    <section className={`${prizeStyles.workSection} ${prizeStyles.prizeWorkspace}`} data-in-window={prizeWindowOpen || undefined} aria-label="경품 확인 및 수령">
          {sheet === "rewards" || prizeWindowOpen ? null : <div className={prizeStyles.prizeHeader}><h2>경품 확인·수령</h2></div>}
          {prizeWindowOpen ? null : <ValidatedForm className={prizeStyles.lookupForm} onSubmit={lookupRewardsByTicket}>
            <div className="form-field">
              <label htmlFor="reward-lookup-ticket">티켓 코드</label>
              <input
                id="reward-lookup-ticket"
                type="text"
                autoComplete="off"
                placeholder="티켓을 찍거나 코드를 입력하세요"
                value={rewardLookupTicket}
                disabled={scanUnknown || rewardLookupLoading || rewardCollectUncertain || receiptLock || receiptRefreshing || rewardCollectingId !== null}
                onChange={(event) => {
                  if (rewardRequestRef.current || lateImeInput()) return;
                  setRewardLookupTicket(event.target.value);
                  clearRewardPanel();
                }}
              />
            </div>
            <ProductButton type="submit" className="button button-secondary" disabled={scanUnknown || rewardLookupLoading || assignmentStale || rewardCollectUncertain || receiptLock || receiptRefreshing || rewardCollectingId !== null || !ready || !rewardLookupTicket.trim()}>
              {rewardLookupLoading ? "조회 중입니다" : "경품 조회"}
            </ProductButton>
            {lastScannedTicket ? (
              <ProductButton
                type="button"
                className="button button-secondary"
                disabled={scanUnknown || rewardLookupLoading || assignmentStale || rewardCollectUncertain || receiptLock || receiptRefreshing || rewardCollectingId !== null || !ready}
                onClick={(event) => lookupRewardsByTicket(event, lastScannedTicket)}
              >
                마지막 스캔 티켓으로 조회
              </ProductButton>
            ) : null}
          </ValidatedForm>}
          {pendingLookup ? <StaffNote tone="warn" role="status">
            <p>앞서 조회한 결과를 받지 못했습니다. 같은 티켓으로 다시 조회하거나 확인을 그만둘 수 있습니다.</p>
            <ProductButton type="button" className="button button-secondary" disabled={rewardLookupLoading || rewardCollectingId !== null} onClick={() => {
              const entry = [...pendingRewardCommandsRef.current.entries()].find(([, item]) => item.command === "reward.lookup" && item.uncertain);
              if (!entry) return;
              abandonOperatorAttempt(entry[1].id);
              forgetOperatorReceipt(entry[1].id);
              pendingRewardCommandsRef.current.delete(entry[0]);
              setRewardDataLoaded(false);
              setRewardError(null);
              setRewardNotice("이전 조회 확인을 중단했습니다. 티켓으로 다시 조회하세요. 조회 중단은 경품 지급을 기록하지 않습니다.");
            }}>이전 조회 확인 중단</ProductButton>
          </StaffNote> : null}
          {rewardError && !rewardTarget ? <StaffNote tone="danger" role="alert">{rewardError}</StaffNote> : null}
          {rewardTarget ? (
            <div className={prizeStyles.prizeTarget}>
              {prizeWindowOpen && rewardSnapshotCurrent && !rewardError ? null : <div className={prizeStyles.prizeTargetHead}>
                <div className={prizeStyles.targetIdentity}>
                  <strong>{rewardTarget.name}</strong>
                  {rewardTarget.company ? <span>{rewardTarget.company}</span> : null}
                </div>
                <ProductButton type="button" className="button button-secondary" disabled={!ready || rewardLookupLoading || scanUnknown || assignmentStale || rewardCollectUncertain || receiptLock || receiptRefreshing || rewardCollectingId !== null} onClick={refreshTargetRewards}>
                  {rewardLookupLoading ? "다시 확인 중" : "경품 다시 확인"}
                </ProductButton>
              </div>}
              {!rewardDataLoaded && !rewardLookupLoading ? (
                rewardError ? <StaffNote tone="danger" role="alert">{rewardError}</StaffNote>
                  : <ConsoleEmptyState kind="empty" title="최신 수령 상태를 확인하려면 ‘경품 다시 확인’을 누르세요." />
              ) : null}
              {targetRewards.length ? (
                <ul className={prizeStyles.rewardList}>
                  {targetRewards.map((reward) => {
                    const onsite = canHandOutReward(reward);
                    const received = onsite && reward.status === "RECEIVED";
                    const readyReward = onsite && reward.status === "READY";
                    const pending = onsite && reward.status === "PENDING";
                    const statusLabel = !onsite ? (reward.method.trim().toUpperCase() === "GIFT" ? "기프티콘 · 운영자 확인" : "지급 방식 확인 필요")
                      : received ? "수령 완료"
                      : readyReward ? "수령 대기"
                      : pending ? "운영자 수령자 지정 필요"
                      : reward.status === "CANCELLED" ? "취소"
                      : "상태 확인 필요";
                    const pillTone: StaffPillTone = !rewardSnapshotCurrent ? "neutral"
                      : received && !reward.issue ? "ok"
                      : readyReward || pending ? "wait"
                      : reward.status === "CANCELLED" || !onsite ? "neutral"
                      : "wait";
                    const retrying = pendingRewardCommandsRef.current.has(JSON.stringify([
                      activeScope.eventId,
                      assignment.id,
                      "reward.collect",
                      { id: reward.id, verificationId: rewardTarget.verificationId, expectedParticipantId: rewardTarget.id },
                    ]));
                    return (
                      <li key={reward.id} className={prizeStyles.rewardItem}>
                        <div className={prizeStyles.rewardInfo}>
                          <strong>{reward.name}</strong>
                          <StaffPill tone={pillTone}>
                            {rewardSnapshotCurrent ? statusLabel : `이전 조회 · ${statusLabel}`}
                          </StaffPill>
                          {reward.issue && rewardSnapshotCurrent ? <StaffNote tone="danger" role="alert">{reward.issue}</StaffNote> : null}
                        </div>
                        {readyReward ? (
                          <ProductButton type="button" variant={reward.id === nextPrizeId ? "primary" : "secondary"} disabled={!ready || !rewardSnapshotCurrent || scanUnknown || orgChanged || assignmentStale || receiptLock || receiptRefreshing || (rewardCollectUncertain && pendingCollection?.payload.id !== reward.id) || rewardCollectingId !== null} onClick={() => askCollect(reward, retrying)}>
                            {rewardCollectingId === reward.id ? "수령 확인 중" : retrying ? "같은 요청으로 다시 확인" : "수령 확인"}
                          </ProductButton>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              ) : rewardDataLoaded ? (
                <ConsoleEmptyState kind="empty" title="이 참가자에게 등록된 경품이 없습니다." />
              ) : null}
              {rewardDataLoaded && targetRewards.some((reward) => reward.status === "PENDING") ? <p className={prizeStyles.prizeNote}>수령자를 먼저 지정해야 합니다. 운영자에게 확인을 요청하세요.</p> : null}
            </div>
          ) : rewardError || rewardDeskError ? null : result.kind === "ok" && result.action === "OUT" && !historicalScan ? (
            <ConsoleEmptyState kind="empty" title="퇴장 스캔 결과의 경품을 불러오지 못했습니다. 티켓으로 다시 조회하세요." />
          ) : null}
          {signedOutLine}
          {rewardNotice ? prizeWindowOpen ? <p className="sr-only" role="status">{rewardNotice}</p> : <StaffNote tone="ok" role="status">{rewardNotice}</StaffNote> : null}
          {rewardError && rewardTarget && rewardDataLoaded ? <StaffNote tone="danger" role="alert">{rewardError}</StaffNote> : null}
          {!prizeWindowOpen && rewardTarget && targetRewards.some((reward) => canHandOutReward(reward) && reward.status === "READY") ? <p className={prizeStyles.prizeNote}>「수령 확인」을 누르고 「수령 완료」로 바뀐 뒤에 경품을 건네세요.</p> : null}
        </section>
  ) : null;
  const codeForm = (
    <ValidatedForm className={`scan-form ${prizeStyles.sheetForm}`} onSubmit={onScan}>
      <div className="form-field">
        <label htmlFor="staff-ticket">티켓 코드</label>
        <input
          id="staff-ticket"
          type="text"
          autoComplete="off"
          placeholder="카메라가 안 되면 코드를 직접 입력하세요"
          value={ticket}
          aria-describedby={submitting ? "staff-scan-hint staff-scan-wait" : result.kind === "failed" ? "staff-scan-hint staff-scan-retry-hint" : "staff-scan-hint"}
          disabled={writeLocked}
          readOnly={submitting}
          onChange={(event) => { if (!scanBusyRef.current && !lateImeInput()) { scanEditRevisionRef.current += 1; setTicket(event.target.value); } }}
        />
      </div>
      {activeTask === "booth" && ticket ? (
        <p className={prizeStyles.ticketFullCode} data-ticket-full-code>
          <span className={prizeStyles.ticketFullCodeLabel}>입력한 코드 전체</span>
          <code>{ticket}</code>
        </p>
      ) : null}
      {activeTask === "booth" ? (
        <ProductButton type="button" variant="ghost" disabled={!ticket.trim() || submitting} onClick={copyTicketCode} icon={<CopyIcon />}>코드 복사</ProductButton>
      ) : null}
      {ticketCopyNotice ? <p role="status" className={prizeStyles.nextStep}>{ticketCopyNotice}</p> : null}
      <ProductButton variant="primary" type="submit" disabled={submitting || writeLocked || !ready || !ticket.trim()}>
        {submitting ? "처리 중입니다" : activeTask === "booth" ? "부스 인증" : isExitDesk ? "퇴장 처리" : "입장 처리"}
      </ProductButton>
    </ValidatedForm>
  );
  const correctionForm = (
            <ValidatedForm className={`correction-form ${prizeStyles.sheetForm}`} onSubmit={(event) => { void correctLatest(event); }}>
          <p className="staff-direction-hint">이 참가자의 가장 최근 기록 하나만 되돌립니다.</p>
          <div className="form-field">
            <label htmlFor="correct-reason">정정 사유</label>
            <input
              id="correct-reason"
              type="text"
              maxLength={300}
              placeholder="예: 다른 분 티켓을 잘못 스캔함"
              value={correctReason}
              disabled={scanControlsLocked}
              onChange={(event) => setCorrectReason(event.target.value)}
            />
          </div>
          {signedOutLine}
          {correctUnknown ? (
            <p className={prizeStyles.nextStep} role="alert">응답을 확인하기 전까지 정정 대상·사유를 바꾸지 마세요. 같은 정정 요청으로 다시 시도하면 중복 정정 없이 확인할 수 있습니다.</p>
          ) : null}
          {correctUnknown ? (
            <ProductButton
              className="button button-primary"
              type="button"
              disabled={correcting}
              onClick={(event) => { void correctLatest(event, true); }}
            >
              {correcting ? "확인 중입니다" : "같은 요청으로 다시 시도"}
            </ProductButton>
          ) : (
            <ProductButton variant="primary" className={prizeStyles.correctSubmit} type="submit" disabled={scanUnknown || correcting || orgChanged || assignmentStale || rewardCollectUncertain || receiptLock || receiptRefreshing || rewardLookupLoading || rewardCollectingId !== null || !correctReason.trim()}>
              {correcting ? "정정 중입니다" : "최신 기록 정정"}
            </ProductButton>
          )}
        </ValidatedForm>
  );

  return (
    <>
    <section data-desk-mode={deskMode} className={`staff-workspace ${prizeStyles.fieldApp}${kiosk ? " kiosk-mode" : ""}${embedded ? ` ${prizeStyles.consoleDesk}` : ""}`} aria-label={`${activeScope.eventName} 현장 업무`} data-tone={stageTone} data-wide={wide && activeTask === "desk" ? "true" : undefined} data-direction={embedded ? (isExitDesk ? "OUT" : "IN") : undefined}>
      {!connection.online ? <StaffNote id="staff-connection-offline" tone="danger" role="alert">{STAFF_OFFLINE_MESSAGE}</StaffNote>
        : connection.slow ? <StaffNote id="staff-connection-slow" tone="warn" role="status">{STAFF_SLOW_MESSAGE}</StaffNote> : null}
      {embedded ? null : (
      <div className={`staff-event-context ${prizeStyles.eventContext}`}>
        <ProductLink
          className="staff-back-link"
          href={activeScope.operator ? `/console/events/${encodeURIComponent(targetEventId)}/operations` : "/staff"}
          onClick={(event) => {
            let confirmed = false;
            if (
              (pendingScanRef.current !== null || pendingRewardCommandsRef.current.size > 0) &&
              !window.confirm("확인하지 못한 요청이 있습니다. 떠나면 같은 요청으로 다시 확인할 수 없습니다. 그래도 떠나시겠습니까?")
            ) {
              event.preventDefault();
              return;
            }
            if (pendingScanRef.current !== null || pendingRewardCommandsRef.current.size > 0) confirmed = true;
            // Leaving with an unconfirmed correction drops the retained id:
            // confirm first so the operator can stay and replay it instead.
            if (
              correctUnknown &&
              !window.confirm("정정 응답을 아직 확인하지 못했습니다. 떠나면 같은 요청으로 다시 시도할 수 없습니다. 그래도 떠나시겠습니까?")
            ) {
              event.preventDefault();
              return;
            }
            if (correctUnknown) confirmed = true;
            // Same after an other-tab organization change with work at risk:
            // leaving unmounts this tab's retained drafts and receipts.
            if (
              !confirmed && orgChanged &&
              staffWorkAtRisk() &&
              !window.confirm("다른 탭에서 조직이 전환됐습니다. 떠나면 확인 중인 정정·입력을 잃을 수 있습니다. 그래도 떠나시겠습니까?")
            ) {
              event.preventDefault();
              return;
            }
            if (!confirmed && !orgChanged && (ticket.trim() || correctReason.trim() || rewardLookupTicket.trim()) &&
                !window.confirm("입력 중인 내용이 있습니다. 떠나면 사라집니다. 이동할까요?")) event.preventDefault();
          }}
        >
          <BackIcon />
          <span className={prizeStyles.backLabel}>{activeScope.operator ? "운영 콘솔" : "내 업무"}</span>
        </ProductLink>
        <span className={prizeStyles.eventWorkTitle}>{activeScope.eventName}</span>
        <details className={prizeStyles.moreMenu}>
          <summary className={prizeStyles.moreSummary} aria-label="계정·조직·키오스크">
            <MoreIcon />
          </summary>
          <div className={prizeStyles.moreBody}>
            <p className={prizeStyles.orgLine}>{orgLineText()}</p>
            <ProductButton
              type="button"
              role="switch"
              aria-checked={kiosk}
              className={`${prizeStyles.kioskSwitch} ${kiosk ? prizeStyles.kioskSwitchOn : ""}`}
              disabled={scanControlsLocked || submitting}
              onClick={() => {
                if (!allowContextChange()) return;
                setKiosk((current) => !current);
                setResult({ kind: "idle" });
                clearRewardPanel();
              }}
            >
              <span className={prizeStyles.kioskSwitchTrack} aria-hidden="true">
                <span className={prizeStyles.kioskSwitchThumb} />
              </span>
              <span>키오스크</span>
            </ProductButton>
            {fullscreenAvailable ? (
              <ProductButton type="button" variant="ghost" aria-pressed={fullscreen} onClick={() => void toggleFullscreen()}>{fullscreen ? "전체 화면 끝내기" : "전체 화면"}</ProductButton>
            ) : null}
            <ProductButton
              type="button"
              variant="ghost"
              role="switch"
              aria-checked={autoNext}
              className={`${prizeStyles.kioskSwitch} ${autoNext ? prizeStyles.kioskSwitchOn : ""}`}
              onClick={() => setAutoNext((current) => !current)}
            >
              <span className={prizeStyles.kioskSwitchTrack} aria-hidden="true">
                <span className={prizeStyles.kioskSwitchThumb} />
              </span>
              <span>결과 자동 넘김</span>
            </ProductButton>
            {cameraOpen ? (
              <ProductButton type="button" variant="ghost" disabled={submitting || scanControlsLocked} onClick={() => setCameraOpen(false)}>카메라 끄기</ProductButton>
            ) : null}
            <StaffAccountMenu compact receipts={false} confirmLeave={confirmLeaveStaff} confirmLeaveAccount={confirmLeaveAccountPage} excludeReceiptCommandId={inlineScanReceiptId} />
          </div>
        </details>
      </div>
      )}
      {/* The shared 처리 결과 확인 panel stays in the page flow: the notices say "위의 처리 결과 확인". */}
      {/* The console shell already shows this panel above its pages. */}
      {embedded ? null : <div className={prizeStyles.fieldReceipts}><OperatorReceiptRecovery excludeCommandId={inlineScanReceiptId} /></div>}
      {orgChanged ? <OrganizationContextNotice confirmLeave={confirmLeaveStaff} /> : null}
      {otherReceipt ? <StaffNote tone="warn" role="alert">이전 현장 처리의 결과를 위의 처리 결과 확인에서 확인한 뒤 새 업무를 진행하세요.</StaffNote> : null}
      {receiptRefreshNeeded ? <StaffNote tone="warn" role="alert">최신 업무 정보를 불러온 뒤 다시 진행할 수 있습니다. <ProductButton type="button" className="button button-secondary" disabled={receiptRefreshing} onClick={() => {
        if (receiptRefreshRef.current) return; const selectedEvent = targetEventId;
        receiptRefreshRef.current = true; setReceiptRefreshing(true);
        let refreshed = false;
        void load(true).then((ok) => { refreshed = ok; if (currentEventRef.current === selectedEvent && ok) { setReceiptRefreshNeeded(false); setReceiptNotice({ text: "최신 업무 정보를 불러왔습니다. 미확인 요청이 남았다면 같은 요청을 확인하세요." }); } })
          .finally(() => { if (currentEventRef.current === selectedEvent) { receiptRefreshRef.current = false; setReceiptRefreshing(false); if (refreshed) drainAppliedReceipts(); } });
      }}>업무 정보 다시 확인</ProductButton></StaffNote> : null}
      {receiptNotice && (!receiptNotice.about || eventReceipts.some((entry) => entry.commandId === receiptNotice.about)) ? <StaffNote tone="info" role="status">{receiptNotice.text}</StaffNote> : null}
      {signedOut ? <StaffNote tone="warn" role="alert">
        로그인이 만료됐습니다. 새 탭에서 다시 로그인한 뒤 이 화면으로 돌아오세요. 여기 입력한 내용은 그대로 남습니다. {relogin}{" "}
        <ProductButton type="button" variant="ghost" disabled={refreshing} onClick={() => { void load(true); void arrivals.refresh(); }}>{refreshing ? "로그인 확인 중" : "로그인 확인"}</ProductButton>
      </StaffNote> : null}
      {missingDeskId && !deskId ? <StaffNote tone="warn" role="alert">주소의 출입구를 찾을 수 없습니다. 출입구를 선택하세요.</StaffNote> : null}
      {scannerNotice && !holdRefusalInPanel && !prizeWindowOpen ? <StaffNote key={`notice-${refusalSeq}`} tone="warn" role="alert">{scannerNotice}</StaffNote> : null}
      {rewardCollectUncertain ? <StaffNote tone="warn" role="alert">
        <p>경품 수령 결과를 확인할 때까지 다른 현장 업무를 잠급니다. 아래에서 같은 요청을 다시 확인하세요. 서버 처리 확인만으로는 대상을 확인할 수 없습니다.</p>
        <ProductButton type="button" className="button button-secondary" disabled={rewardCollectingId !== null || receiptRefreshing} onClick={() => {
          const entry = [...pendingRewardCommandsRef.current.entries()].find(([, item]) => item.command === "reward.collect" && item.uncertain);
          if (!entry || !window.confirm("확인을 중단해도 이미 처리된 경품 수령은 취소되지 않습니다. 운영자에게 경품 내역을 확인한 뒤 계속하세요. 확인을 중단할까요?")) return;
          abandonOperatorAttempt(entry[1].id);
          forgetOperatorReceipt(entry[1].id);
          pendingRewardCommandsRef.current.delete(entry[0]);
          setRewardDataLoaded(false);
          setRewardNotice(null);
          setRewardError("확인을 중단했습니다. 이미 처리됐을 수 있으니 운영자에게 경품 내역을 확인하세요.");
        }}>확인 중단하고 내역 확인</ProductButton>
      </StaffNote> : null}
      {assignmentStale ? <StaffNote tone="warn" role="alert">{loadError || "현재 업무 배정을 확인할 수 없습니다."} 새 현장 처리는 잠겼으며 입력과 마지막 결과는 유지됩니다. {!receiptRefreshNeeded ? <ProductButton type="button" className="button button-secondary" disabled={refreshing} onClick={() => void load(true)}>{refreshing ? "배정 확인 중" : "배정 다시 확인"}</ProductButton> : null}</StaffNote> : null}
      {kiosk ? (
        <StaffNote tone="info" role="status">
          공용 태블릿용 큰 화면입니다. 무인 셀프 체크인은 지원하지 않습니다.
        </StaffNote>
      ) : null}
      {embeddedBoothChoice ? (
        <div className={prizeStyles.consoleTask} role="group" aria-label="업무 종류">
          {([["desk", "출입구"], ["booth", "부스"]] as const).map(([value, label]) => (
            <button key={value} type="button" data-value={value} aria-pressed={activeTask === value}
              disabled={scanControlsLocked || submitting}
              onClick={() => {
                if (activeTask === value || !allowContextChange()) return;
                setTask(value);
                setCameraOpen(false);
                setResult({ kind: "idle" });
                clearRewardPanel();
              }}>{label}</button>
          ))}
        </div>
      ) : null}
      {embedded ? (
        <div className={prizeStyles.consoleTop}>
          {/* 스태프 계정은 배정된 데스크의 방향을 바꿀 수 없다(desk.save는 현장 운영 권한). 방향은 아래의 「입장 받는 중」이 알린다. */}
          {activeTask === "desk" && selectedDesk && !directionReview && operatorViewer ? (
            <div className={prizeStyles.modeSwitch} role="group" aria-label="찍으면 처리할 일">
              {(["IN", "OUT"] as const).map((value) => (
                <button key={value} type="button" data-value={value} aria-pressed={selectedDesk.action === value}
                  disabled={switching || scanControlsLocked || submitting || writeLocked}
                  aria-keyshortcuts={deskKeys && selectedDesk.action !== value ? "F3" : undefined}
                  onClick={() => void switchDirection(value)}>{value === "IN" ? "입장" : "퇴장"}</button>
              ))}
            </div>
          ) : null}
          {activeTask === "desk" && multiPlace && selectedDesk ? <p className={prizeStyles.consolePlace}>받는 곳 · {selectedDesk.name}</p> : null}
        </div>
      ) : null}
      <div className={prizeStyles.fieldContext}>
      {hasDeskWork && hasBoothWork && !embedded ? (
        <div className={`staff-task-switch ${prizeStyles.taskSwitch}`} role="group" aria-label="업무 종류">
          <ProductButton
            type="button"
            className="button button-secondary"
            aria-pressed={activeTask === "desk"}
            disabled={scanControlsLocked || submitting}
            onClick={() => {
              if (activeTask === "desk" || !allowContextChange()) return;
              setTask("desk");
              setResult({ kind: "idle" });
              clearRewardPanel();
            }}
          >
            출입구
          </ProductButton>
          <ProductButton
            type="button"
            className="button button-secondary"
            aria-pressed={activeTask === "booth"}
            disabled={scanControlsLocked || submitting}
            onClick={() => {
              if (activeTask === "booth" || !allowContextChange()) return;
              setTask("booth");
              setResult({ kind: "idle" });
              clearRewardPanel();
            }}
          >
            부스
          </ProductButton>
        </div>
      ) : null}
      {activeTask === "desk" ? (
        <section className={prizeStyles.workSection} aria-label="처리 위치 선택">
        <div className="staff-select-field">
          {!embedded && operatorViewer && selectedDesk && !directionReview ? (
            <div className={prizeStyles.directionSwitch} role="group" aria-label="찍으면 처리할 일">
              {(["IN", "OUT"] as const).map((value) => (
                <button key={value} type="button" aria-pressed={selectedDesk.action === value}
                  disabled={switching || scanControlsLocked || submitting || writeLocked}
                  onClick={() => void switchDirection(value)}>{value === "IN" ? "입장" : "퇴장"}</button>
              ))}
            </div>
          ) : null}
          {switchError ? <p className="staff-direction-hint" role="alert">{switchError}</p> : null}
          <label htmlFor="staff-desk" hidden={embedded ? Boolean(selectedDesk) : activeScope.desks.length === 1 && operatorViewer && Boolean(selectedDesk)}>출입구</label>
          <select
            hidden={embedded ? Boolean(selectedDesk) : activeScope.desks.length === 1 && operatorViewer && Boolean(selectedDesk)}
            id="staff-desk"
            value={deskId}
            disabled={scanControlsLocked || submitting}
            onChange={(event) => changeDesk(event.target.value)}
          >
            <option value="">선택하세요</option>
            {activeScope.desks.map((desk) => (
              <option key={desk.id} value={desk.id}>
                {desk.name} · {desk.action === "OUT" ? "퇴장" : "입장"}{desk.open === false ? " · 멈춤" : ""}
              </option>
            ))}
          </select>
          {directionReview && directionStart ? (
            <p id="staff-direction-start-hint" className="staff-direction-hint" role={directionChanged ? "alert" : "status"}>
              {directionChanged
                ? `이전에 확인한 방향은 ${directionReview.from === "OUT" ? "퇴장" : "입장"}입니다. 현재 방향은 ${directionLabel}입니다.`
                : `${selectedDesk?.name ?? "출입구"} · 이 방향이 맞으면 눌러 주세요.`}
              {loadError ? ` ${loadError}` : ""}
            </p>
          ) : directionReview ? (
            <section className={prizeStyles.directionReview} aria-labelledby="staff-direction-review-title">
              <div role="alert">
                <strong id="staff-direction-review-title" className={prizeStyles.directionTitle}><span className={prizeStyles.directionMark} aria-hidden="true"><BangIcon /></span>출입구 방향을 확인해 주세요</strong>
                <p>{directionReview.from === null ? "시작하기 전에 업무 방향을 확인해 주세요." : directionReview.from === directionReview.to ? `방향은 그대로 ${directionReview.to === "IN" ? "입장" : "퇴장"}입니다. 계속하려면 확인해 주세요.` : `이전에 확인한 방향은 ${directionReview.from === "IN" ? "입장" : "퇴장"}입니다. ${directionReview.to ? `현재 방향은 ${directionReview.to === "IN" ? "입장" : "퇴장"}입니다.` : "지금 출입구 방향이나 배정을 확인할 수 없습니다."}`}</p>
                <p>업무 방향을 확인하기 전까지 다음 참가자 처리는 잠깁니다. {result.kind === "ok" ? "마지막 처리 결과는 유지됩니다." : "입력한 내용은 유지됩니다."}</p>
                {deskClosed ? <p>지금은 받지 않는 출입구입니다. 운영자에게 확인하세요.</p> : null}
                {loadError ? <p>{loadError}</p> : null}
              </div>
              {directionReview.to && selectedDesk && !deskClosed ? (
                <ProductButton type="button" ref={directionReviewControlRef} className="button button-secondary" disabled={confirmingDirection || refreshing || submitting || writeLocked || scanUnknown} onClick={() => void confirmChangedDeskDirection()}>
                  {confirmingDirection ? "최신 방향 확인 중" : `${directionReview.to === "IN" ? "입장" : "퇴장"} 업무 확인`}
                </ProductButton>
              ) : (
                <ProductButton type="button" ref={directionReviewControlRef} className="button button-secondary" disabled={refreshing || submitting || writeLocked || scanUnknown} onClick={() => void load(true)}>
                  {refreshing ? "출입구 상태 확인 중" : "출입구 상태 다시 확인"}
                </ProductButton>
              )}
            </section>
          ) : null}
          {rewardDeskError ? (
            <>
              <p className="staff-direction-hint" role="alert">{loadError || rewardDeskError}</p>
              <ProductButton id="staff-reward-desk-recheck" type="button" className="button button-secondary" disabled={refreshing || writeLocked} onClick={() => void refreshDeskStatus()}>
                {refreshing ? "출입구 상태 확인 중" : "출입구 상태 다시 확인"}
              </ProductButton>
            </>
          ) : deskClosed && !deskRefreshRequired && !directionReview ? (
            <>
              <p className="staff-direction-hint" role="status">
                {loadError || "지금은 받지 않는 출입구입니다. 운영자가 「다시 받기」를 누른 뒤 상태를 확인하세요."}
              </p>
              <ProductButton type="button" className="button button-secondary" disabled={refreshing || writeLocked || scanUnknown || submitting} onClick={() => void refreshDeskStatus()}>
                {refreshing ? "출입구 상태 확인 중" : "출입구 상태 다시 확인"}
              </ProductButton>
            </>
          ) : deskId && !deskRefreshRequired && !directionReview && !operatorViewer ? (
            <p className="staff-direction-hint" role="status">
              {selectedDesk ? `이 출입구는 ${selectedDesk.action === "OUT" ? "퇴장" : "입장"}을 처리합니다.` : ""}
            </p>
          ) : null}
        </div>
        </section>
      ) : (
        <section className={prizeStyles.workSection} aria-label="운영 부스 선택">
        <div className="staff-select-field">
          <label htmlFor="staff-booth">부스</label>
          <select
            id="staff-booth"
            value={boothId}
            aria-describedby={[hasBoothScheduleIssue ? "staff-booth-schedule-help" : "", hasBoothClockUncertainty ? "staff-booth-clock-help" : ""].filter(Boolean).join(" ") || undefined}
            disabled={scanControlsLocked || submitting}
            onChange={(event) => {
              if (!allowContextChange()) return;
              setBoothId(event.target.value);
              setBoothCopyNotice(null);
              setCameraOpen(false);
              setResult({ kind: "idle" });
              clearRewardPanel();
            }}
          >
            <option value="">선택하세요</option>
            {activeScope.booths.map((booth) => {
              const status = boothOperatingStatus(booth, boothClock?.now ?? null, boothClock?.uncertaintyMs);
              return <option key={booth.id} value={booth.id} disabled={!boothCanAttempt(status)}>
                {booth.name}{status === "운영 중" ? "" : ` (${status})`}
              </option>;
            })}
          </select>
          {hasBoothScheduleIssue ? <p id="staff-booth-schedule-help" className="staff-direction-hint">운영 시간을 확인해야 하는 부스는 행사 운영자에게 문의하세요.</p> : null}
          {hasBoothClockUncertainty ? <p id="staff-booth-clock-help" className="staff-direction-hint" role="status">운영 시각을 확인할 수 없어 인증할 때 서버에서 확인합니다.</p> : null}
          {!activeScope.stampAvailable ? <p className="staff-direction-hint" role="status">현재 행사에서는 부스 인증을 진행하지 않습니다.</p> :
            boothStatus && boothStatus !== "운영 중" ? <p className="staff-direction-hint" role="status">선택한 부스 · {boothStatus}</p> : null}
          {!boothRefreshRequired && !assignmentStale ? (
            <>
              {loadError && !receiptRefreshNeeded ? <p className="staff-direction-hint" role="alert">{loadError}</p> : null}
              {boothStatusStale && !loadError ? <p className="staff-direction-hint" role="status">부스 상태가 바뀌었습니다. 상태를 다시 확인하세요.</p> : null}
              <ProductButton type="button" className="button button-secondary" disabled={refreshing || scanControlsLocked || submitting} onClick={() => void refreshBoothStatus()}>
                {refreshing ? "부스 상태 확인 중" : "부스 상태 다시 확인"}
              </ProductButton>
            </>
          ) : null}
        </div>
        </section>
      )}
      </div>
      {correctionLocked ? (
        <StaffNote tone="info" role="status">정정 응답을 확인하는 중입니다. 출입구·스캔 전환은 잠겨 있습니다.</StaffNote>
      ) : null}
      {orgChanged ? (
        <StaffNote tone="warn" role="status">다른 탭에서 조직이 전환됐습니다. 입력한 티켓·사유와 선택·기록은 그대로 유지됩니다. 스캔·정정·경품 쓰기는 잠시 잠겨 있습니다. 위 안내에서 전환을 먼저 확인하세요. 정정 응답 확인이 남아 있다면 같은 요청으로 다시 시도할 수 있습니다.</StaffNote>
      ) : null}
      {activeTask === "desk" && !deskSourcesAvailable ? (
        <div className={prizeStyles.directionReview} role="alert">
          <p className={prizeStyles.directionLine}><span className={prizeStyles.directionMark} aria-hidden="true"><BangIcon /></span><span>{[!activeScope.participantsAvailable ? "참가자 명단" : "", !activeScope.checksAvailable ? "출입 기록" : ""].filter(Boolean).join(" · ")}을 확인할 수 없어 출입을 잠시 멈췄습니다. 다시 확인해도 계속되면 현장 책임자에게 문의하세요.</span></p>
          <ProductButton type="button" className="button button-secondary" disabled={refreshing || submitting || writeLocked || scanUnknown} onClick={() => void load(true)}>
            {refreshing ? "확인 중" : "업무 정보 다시 확인"}
          </ProductButton>
        </div>
      ) : null}
      {loadError && !signedOut && activeTask === "desk" && !assignmentStale && !receiptRefreshNeeded && !deskClosed && !deskRefreshRequired ? (
        <StaffNote tone="warn" role="status">
          {loadError}{" "}
          <ProductButton type="button" className="button button-secondary" disabled={refreshing} onClick={() => void load(true)}>
            {refreshing ? "불러오는 중" : "다시 불러오기"}
          </ProductButton>
        </StaffNote>
      ) : null}
      {correctNotice ? <StaffNote tone={correctUnknown ? "warn" : "info"} role={correctUnknown ? "alert" : "status"}>{correctNotice}</StaffNote> : null}
      {scanLine ? <p id="staff-scan-hint" className="sr-only" role="status">{scanLine}</p> : null}
      {submitting ? <StaffNote id="staff-scan-wait" tone="info" role="status">처리 결과를 확인하고 있습니다. 확인이 끝나면 티켓과 업무를 다시 바꿀 수 있습니다.</StaffNote> : null}

      <div className={prizeStyles.fieldStage} data-tone={stageTone} data-camera={cameraMounted || undefined}>
        {selfBooth && activeScope.stampAvailable ? (
          <div className={prizeStyles.selfStage}>
      {activeTask === "booth" && activeScope.stampAvailable && boothMode === "SELF" && (!selectedBooth || ready) ? (
        <StaffNote tone="info" role="status">
          참가자가 직접 인증하는 방식입니다. QR을 보여주고 참가자 홈 &gt; 부스 인증에서 카메라로 바로 인증하도록 안내하세요.
          이 화면에서 티켓을 대신 처리하지 않습니다.
        </StaffNote>
      ) : null}
      {activeTask === "booth" && boothMode === "SELF" && ready && !writeLocked ? (
        <div className="staff-booth-code">
          <p>이 QR을 참가자에게 보여주세요. 참가자는 참가자 홈 &gt; 부스 인증에서 카메라로 찍어 바로 인증하고, 카메라를 쓸 수 없으면 아래 코드를 직접 입력합니다.</p>
          <p className={prizeStyles.boothQrCaption}>{selectedBooth?.name ?? "부스"} 인증 QR</p>
          <div
            className={prizeStyles.boothQr}
            role="img"
            aria-label={`${selectedBooth?.name ?? "부스"} 인증 QR`}
            ref={boothQrRef}
          >
            <QRCode value={`ET:BOOTH:${activeScope.eventId}:${boothId}`} size={220} />
          </div>
          <p>
            <ProductButton
              type="button"
              className="button button-secondary"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(`ET:BOOTH:${activeScope.eventId}:${boothId}`);
                  setBoothCopyNotice("부스 코드를 복사했습니다.");
                } catch {
                  setBoothCopyNotice("복사에 실패했습니다. 아래 코드를 선택해 복사하세요.");
                }
              }} icon={<CopyIcon />}
            >

              코드 복사
            </ProductButton>
          </p>
          {boothCopyNotice ? <p role="status">{boothCopyNotice}</p> : null}
          <p className={prizeStyles.boothCode}><code>{`ET:BOOTH:${activeScope.eventId}:${boothId}`}</code></p>
        </div>
      ) : null}
          </div>
        ) : null}
        {cameraMounted ? (
          <CameraScan
            variant="field"
            facing={deskMode === "tablet" && activeTask === "desk" ? "user" : "environment"}
            guide={deskMode === "tablet" && activeTask === "desk"}
            focusOrigin={cameraButtonRef.current}
            suspended={scanSuspended}
            busy={submitting}
            manualHint={activeTask === "desk" ? "참가자 명단에서 확인하거나 현장 책임자에게 도움을 요청하세요." : "티켓 코드가 없다면 현장 책임자에게 도움을 요청하세요."}
            onUseManual={activeTask === "desk" ? () => chooseEntryMode("roster") : undefined}
            onDetected={(code) => {
              if (scanBusyRef.current || submitting || writeLocked) return;
              setTicket(code);
              submitTicket(code);
            }}
            onClose={() => setCameraOpen(false)}
            tools={
              <button type="button" className={cameraStyles.tool} aria-pressed={soundOn} aria-label={soundOn ? "소리·진동 끄기" : "소리·진동 켜기"} onClick={() => changeSound(!soundOn)}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 10v4h3l4 3V7l-4 3z" />{soundOn ? <path d="M16 9a4 4 0 010 6M18.5 6.5a8 8 0 010 11" /> : <path d="M16 9l5 6M21 9l-5 6" />}</svg>
              </button>
            }
          />
        ) : !selfBooth && (embedded || laptop) && activeTask === "desk" ? (
          <div className={prizeStyles.modeIdle}>
            <p className={prizeStyles.modeTitle}>{ready ? `${isExitDesk ? "퇴장" : "입장"} 받는 중` : gateUnchosen ? "출입구를 고르세요" : "잠시 멈췄습니다"}</p>
            <p className={prizeStyles.modeHint}>
              {ready ? (
                cameraOffered ? "카메라를 켜거나 스캐너로 찍으면 여기에 나옵니다." : "티켓 QR을 스캐너로 찍으면 여기에 나옵니다."
              ) : gateUnchosen ? "고르면 바로 찍을 수 있습니다." : scanHint}
            </p>
          </div>
        ) : !selfBooth ? (
          <div className={prizeStyles.stageIdle}>
            <div className={prizeStyles.idleFrame} aria-hidden="true"><i /><i /><i /><i /></div>
            <p className={prizeStyles.idleText}>
              {ready && wide ? "티켓 QR을 찍어 주세요" : noCamera ? "이 기기에서는 카메라를 쓸 수 없습니다. 명단에서 찾거나 코드를 입력해 처리하세요." : ready || directionStart ? "카메라가 꺼져 있습니다" : scanHint}
            </p>
          </div>
        ) : null}

        {result.kind === "idle" && leftNow ? (
          <div className={prizeStyles.handed} role="status"><span>퇴장 완료</span><strong>{leftNow}</strong></div>
        ) : null}

        {result.kind === "idle" && arrivalsOn && arrivals.view && handed ? (
          <div className={prizeStyles.handed} role="status"><span>입장 완료</span><strong>{handed}</strong></div>
        ) : result.kind === "idle" && arrivals.view && waiting && (selectedArrival || !cameraMounted) ? (
          <ArrivalNow view={arrivals.view} arrival={waiting} replaced={switchedUnconfirmed} busy={arrivalBusy || writeLocked || switching || !arrivalActionable()} message={arrivalHoldReason() || arrivalMessage} keys={deskKeys}
            onHand={() => void runArrival("handover", waiting, () => handOver(waiting))}
            onApprove={() => void runArrival("approve", waiting, () => approveAndHandOver(waiting))}
            onReadmit={(reason) => void runArrival("readmit", waiting, () => handOver(waiting, reason))}
            onPrint={() => { if (arrivalActionable() && !switchedUnconfirmed) setForcedPrint(waiting.id); else setArrivalMessage(arrivalHoldReason()); }}
            onConfirm={() => arrivalCard.confirm()}
            onCancel={() => void runArrival("cancel", waiting, async () => {
              const atDesk = arrivalDesk?.id === deskId ? arrivalDesk : null;
              if (!arrivalsOn || !atDesk || arrivals.view?.desk.id !== deskId) return { ok: false as const, message: "출입구 상태를 다시 확인한 뒤 진행해 주세요." };
              const sent = await sendDesk("arrival.cancel", arrivalAssignment, { deskId: atDesk.id, arrivalId: waiting.id });
              if (sent.ok) setSelectedArrival("");
              return sent;
            })} />
        ) : null}

        {result.kind === "ok" ? (
          <div className={prizeStyles.overlay} data-tone={stageTone} data-band={successBand || undefined} role="region" aria-label="스캔 결과">
            <h2 className="sr-only">{historicalScan ? "이전 출입 기록" : "방금 처리한 참가자"}</h2>
            <p className="scan-result scan-success sr-only" role="status">
              {result.correctionChanged ? "이 출입구의 처리 기록 · " : correctionLocked ? "마지막 확인: " : ""}
              {result.name} ·{" "}
              {result.action === "STAMP" ? `부스 인증${result.booth ? ` · ${result.booth}` : ""}` : result.action === "IN" ? "입장" : "퇴장"}
              {result.reentry ? " (재입장)" : ""}
            </p>
            <div className={prizeStyles.overlayInner} ref={overlayInnerRef} role="region" aria-label="스캔 결과 상세" data-tap={plainSuccess || undefined} data-hold={deskHold || undefined}>
            {plainSuccess ? <button type="button" ref={(node) => {
              nextParticipantRef.current = node;
              // The tap target appears once the code sheet has closed: take focus then, once per result.
              if (node && tapFocusSeqRef.current !== resultSeq && (!document.activeElement || document.activeElement === document.body)) { tapFocusSeqRef.current = resultSeq; node.focus({ preventScroll: true }); }
            }} className={prizeStyles.overlayTap} aria-label="다음 참가자" onClick={prepareNextParticipant} /> : null}
            <div className={prizeStyles.overlayBody}>
              <span className={prizeStyles.badge} data-tone={stageTone} aria-hidden="true">{stageTone === "ok" ? <CheckIcon /> : <BangIcon />}</span>
              <p className={prizeStyles.kicker}>
                {successBand && affiliationOf(resultPerson) ? `${affiliationOf(resultPerson)} · ` : ""}
                {historicalScan ? "이전 출입 기록" : result.action === "STAMP" ? "스탬프 인증됨" : result.action === "IN" ? (result.reentry ? "재입장 처리됨" : "입장 처리됨") : "퇴장 처리됨"}
              </p>
              <p className={prizeStyles.bigName} aria-hidden="true">{result.name}</p>
              {affiliationOf(resultPerson) && !successBand ? <p className={prizeStyles.affiliation}>{affiliationOf(resultPerson)}</p> : null}
              {successBand ? null : <p className={prizeStyles.subLine}>
                {result.action === "STAMP" ? (result.booth || result.place.placeName) : [result.place.placeName, result.place.actionLabel].filter(Boolean).join(" · ")}
              </p>}
              {showDeskInfo && deskInfo.status === "ready" ? (
                <dl className={prizeStyles.deskInfo} aria-label="참가자 정보">
                  {deskInfoRows.map((row, index) => (
                    <div key={`${row.label}-${index}`}><dt>{row.label}</dt><dd>{row.value || "입력 없음"}</dd></div>
                  ))}
                </dl>
              ) : showDeskInfo && deskInfo.status === "error" ? (
                <p className={prizeStyles.deskInfoNote} role="status">참가자 정보를 불러오지 못했습니다. {result.action === "OUT" ? "퇴장" : "입장"} 처리는 완료됐습니다.</p>
              ) : showDeskInfo ? (
                <p className={prizeStyles.deskInfoNote} role="status">참가자 정보를 불러오는 중입니다.</p>
              ) : null}
              {result.stampGoalPrize ? <p className={prizeStyles.reason} role="status">스탬프 완주 · 「{result.stampGoalPrize}」 지급 대기로 등록했습니다. 경품 지급 데스크로 안내하세요.</p> : null}
              {historicalScan ? (
                <p className={prizeStyles.reason} ref={correctionConflictRef} tabIndex={-1}>{SCAN_HISTORY_NOTICES[historicalScan]}</p>
              ) : result.correctionChanged ? (
                <p className={prizeStyles.reason} role="alert" ref={correctionConflictRef} tabIndex={-1}>출입 기록이 바뀌어 이 요청은 중단했습니다. 추가 정정은 현장 책임자에게 요청하세요.</p>
              ) : null}
              {printCurrent && !(deskHold && printCurrent.status === "sent") ? (
                <p className={prizeStyles.printState} role="status">{printCurrent.status === "pending" ? "명찰 인쇄를 준비하고 있습니다." : printCurrent.status === "sent" ? "인쇄 창에 출력을 보냈습니다. 종이 명찰이 나왔는지 확인하세요." : "명찰을 인쇄하지 못했습니다. 아래 「명찰 인쇄」에서 확인하세요."}</p>
              ) : null}
              {!plainSuccess && !holdNoteInPanel ? (
                <p className={prizeStyles.reason} data-hold={deskHold || undefined}>{correctionLocked ? "정정 결과를 먼저 확인하세요. 위 기록은 정정 전 마지막으로 확인한 스캔입니다." : rewardCollectUncertain ? "경품 수령 결과를 확인한 뒤 다음 참가자를 처리하세요." : directionReview ? (directionChanged ? "바뀐 출입구 방향을 확인한 뒤 다음 참가자를 처리하세요." : "출입구 방향을 확인한 뒤 다음 참가자를 처리하세요.") : result.recordStatus === "UNAVAILABLE" || (activeTask === "desk" && !deskSourcesAvailable) ? "현장 책임자에게 참가자와 최근 출입 기록 확인을 요청한 뒤 다음 참가자를 처리하세요." : rewardHold ? "경품을 전달한 뒤 다음 참가자를 스캔하세요." : deskHold ? deskHoldNote(holdInput) : "다음 참가자를 스캔하세요."}</p>
              ) : null}
            </div>
            <div className={prizeStyles.overlayFoot}>
              {plainSuccess && autoMs && !holdForNextScan && !printPending ? <div className={prizeStyles.timer} aria-hidden="true"><i style={{ animationDuration: `${autoMs}ms` }} /></div> : null}
              {plainSuccess && !successBand ? <p className={prizeStyles.tapHint}>{holdForNextScan ? "다음 티켓을 찍으면 바로 바뀝니다" : "탭하면 바로 다음 스캔"}</p> : null}
              <div className={prizeStyles.linkRow}>
                {(correctableCheck || correctUnknown) && !successBand ? (
                  <ProductButton type="button" variant="ghost" className={prizeStyles.dangerLink} disabled={scanControlsLocked && !correctUnknown} onClick={() => setSheet("correct")}>잘못 스캔했어요</ProductButton>
                ) : null}
                {walkIn && !holdPrint && (!successBand || selectedDesk?.nametag !== false) ? (
                  <ProductButton type="button" variant="ghost" disabled={writeLocked} aria-expanded={nametagOpen} onClick={() => setNametagResult(result)}>명찰 인쇄</ProductButton>
                ) : null}
              </div>
            </div>
            {result.kind === "ok" && !plainSuccess ? (
              <div className={prizeStyles.overlayPanel} data-hold={deskHold || undefined}>
                {holdRefusalInPanel ? <p key={`refusal-${refusalSeq}`} className={prizeStyles.holdRefusal} role="alert">{scannerNotice}</p> : null}
                {holdNoteInPanel ? <p className={prizeStyles.holdNote}>{deskHoldNote(holdInput)}</p> : null}
                <div className={prizeStyles.nextActions}>
                  {holdPrint ? (
                    <>
                      <ProductButton type="button" ref={nextParticipantRef} variant="primary" disabled={printPending} aria-expanded={nametagOpen} onClick={() => setNametagResult(result)}>
                        명찰 인쇄
                      </ProductButton>
                      <ProductButton type="button" variant="ghost" disabled={printPending || confirmingDirection} onClick={prepareNextParticipant}>인쇄 없이 다음</ProductButton>
                    </>
                  ) : (
                    <ProductButton type="button" ref={nextParticipantRef} variant="primary" disabled={writeLocked || Boolean(directionReview) || confirmingDirection} onClick={prepareNextParticipant}>
                      다음 참가자
                    </ProductButton>
                  )}
                </div>
                {rewardHold && !prizeWindowOpen ? rewardPanel : null}
              </div>
            ) : null}
          {printCurrent && printCurrent.status !== "failed" && walkIn && !nametagOpen ? (
            // Laid out off screen so the label can be measured; only the print output shows it.
            <div className={prizeStyles.printOffstage} inert>
              <NameTagPrint identity={{ name: result.name, company: "", eventName: activeScope.eventName, context: `${result.place.placeName} · 입장` }}
                resolveIdentity={(signal) => readNameTagIdentity(targetEventId, result.participantId, result.name,
                  result.checkId, `${result.place.placeName} · 입장`, signal)}
                onAutoSettled={(sent) => setPrintJob((current) => current && current.result === result ? { result, status: sent ? "sent" : "failed" } : current)} />
            </div>
          ) : null}
          {nametagOpen ? (
            <NameTagPrint identity={{
              name: result.name,
              company: "",
              eventName: activeScope.eventName,
              context: `${result.place.placeName} · 입장`,
            }} resolveIdentity={(signal) => readNameTagIdentity(targetEventId, result.participantId, result.name,
              result.checkId, `${result.place.placeName} · 입장`, signal)}
            // 인쇄 창을 연 사실만 적는다. 명령은 보내지 않고, 종이가 나왔다고 보지도 않는다(H03, 기획서 5.3).
            onPrintAttempt={() => setPrintAttemptResult(result)} onClose={() => {
              setNametagResult(null);
              window.requestAnimationFrame(() => {
                // 한 명씩 처리 중에는 이 참가자의 다음 동작(인쇄 또는 다음 참가자)으로, 아니면 티켓 칸으로 돌아간다.
                const hold = deskHoldRef.current ? nextParticipantRef.current : null;
                // 미리보기가 닫힌 뒤에도 이름이 위에서 밀려나 있지 않게 결과 칸을 맨 위로 되돌린다.
                if (hold) { showHeld(overlayInnerRef.current); hold.focus({ preventScroll: true }); return; }
                const field = document.getElementById("staff-ticket");
                if (field instanceof HTMLInputElement) field.focus();
              });
            }} />
          ) : null}
            </div>
          </div>
        ) : null}

        {result.kind === "failed" ? (
          <div ref={scanFailureRef as React.RefObject<HTMLDivElement>} className={prizeStyles.overlay} data-tone={stageTone} role="region" aria-label={result.uncertain ? "스캔 결과 미확인과 복구" : "스캔 실패와 복구"}>
            <div className={prizeStyles.overlayInner} role="region" aria-label={result.uncertain ? "스캔 결과 미확인" : "스캔 실패"} data-tap={infoAuto || undefined}>
            {infoAuto ? <button type="button" className={prizeStyles.overlayTap} aria-label="다음 참가자" onClick={prepareNextParticipant} /> : null}
            <div className={prizeStyles.overlayBody}>
              <span className={prizeStyles.badge} data-tone={stageTone} aria-hidden="true">{stageTone === "info" ? <InfoIcon /> : stageTone === "bad" ? <XIcon /> : <BangIcon />}</span>
              <h2 className={prizeStyles.kicker}>{scanResendWait !== null ? "연결이 끊겨 다시 보내고 있습니다" : failKicker}</h2>
              {alreadyDone && result.alreadyName ? <p className={prizeStyles.bigName}>{result.alreadyName}</p> : null}
              {result.kind === "failed" && result.admissionHold?.name ? <p className={prizeStyles.bigName}>{result.admissionHold.name}</p> : null}
              {result.kind === "failed" && result.admissionHold?.name ? (
                <p className={prizeStyles.subLine}>{result.admissionHold.company || "소속 미입력"}</p>
              ) : null}
              <p className={`${boothLimitReached || alreadyDone ? "scan-result notice" : "scan-result scan-failure"} ${alreadyDone && result.alreadyName ? (embedded ? "sr-only" : prizeStyles.quietMessage) : prizeStyles.bigMessage}`} role={boothLimitReached || alreadyDone ? "status" : "alert"}>{scanResendWait !== null ? SCAN_RESENDING_MESSAGE : approverHoldMessage ?? result.message}</p>
              {alreadyDone && (result.alreadyName || result.alreadyAt) ? (
                <p className={prizeStyles.subLine}>{[affiliationOf(alreadyPerson), result.alreadyAt ? result.alreadyOut ? `${formatCheckTime(result.alreadyAt)} 퇴장` : `${formatCheckTime(result.alreadyAt)} 입장` : ""].filter(Boolean).join(" · ")}</p>
              ) : null}
              {result.place.placeName && !embedded ? (
                <p className={prizeStyles.subLine}>처리 위치: {result.place.placeName} · {result.place.actionLabel}</p>
              ) : null}
              {result.requestTarget && !(embedded && (result.alreadyName || result.admissionHold?.name)) ? <p className={prizeStyles.subLine}>확인한 참가자: {result.requestTarget}</p> : null}
              <p id="staff-scan-retry-hint" className={prizeStyles.reason}>
            {scanResendWait !== null
              ? "누르지 않아도 됩니다. 같은 사람이 두 번 처리되지 않습니다. 끝날 때까지 다음 티켓은 찍지 마세요."
              : result.signedOut
              ? result.uncertain
                ? "새 탭에서 다시 로그인한 뒤 돌아와 같은 요청 재확인을 누르세요. 그때까지 다른 스캔과 업무 전환은 잠깁니다."
                : "새 탭에서 다시 로그인한 뒤 돌아와 확인을 누르고 다시 처리하세요. 입력한 내용은 남아 있습니다."
              : result.uncertain
              ? "다른 스캔과 업무 전환이 잠깁니다. 서버 확인은 요청을 다시 보내지 않습니다. 같은 요청 재확인은 아직 처리되지 않았다면 처리할 수 있습니다."
              : result.manualRefreshRequired
              ? loadError || "최신 명단을 불러온 뒤 이름과 소속을 다시 확인하세요."
              : result.sourceRefreshRequired
              ? loadError || "참가자 명단과 출입 기록을 다시 확인하세요. 입력과 참가자 선택은 유지됩니다."
              : result.deskRefreshRequired
              ? loadError || "출입구 상태를 다시 불러오세요. 입력과 참가자 선택은 유지됩니다."
              : boothRefreshRequired
              ? loadError || "부스 상태를 확인한 뒤 안내에 따라 진행하세요."
              : boothLimitReached
              ? "같은 부스에서 다음 참가자의 티켓을 확인하세요."
              : result.attendanceReviewRequired
              ? "현장 책임자가 참가자와 최근 출입 기록을 확인한 뒤 처리해 주세요."
              : result.admissionHold
              ? result.admissionHold.canApprove
                ? "명단에서 승인한 뒤 같은 티켓을 다시 찍거나, 명단의 「입장 처리」를 누르세요."
                : result.admissionHold.waiting
                ? arrivalsOn ? "‘기다리는 사람’ 목록에서 이 참가자를 선택해 확인하세요." : "접수 노트북의 ‘기다리는 사람’ 목록에도 있습니다. 행사 책임자에게 알려 주세요."
                : "행사 책임자의 확인이 끝난 뒤 같은 티켓을 다시 처리하세요."
              : result.eligibilityReviewRequired
              ? "현장 책임자가 참가 상태와 출입 기록을 확인한 뒤 처리해 주세요."
              : result.alreadyIn
              ? "본인이 맞다면 그대로 들어가셔도 됩니다."
              : result.alreadyOut
              ? "추가 처리 없이 보내 드려도 됩니다."
              : result.requestTarget
              ? "참가자 정보와 처리 위치를 확인하거나 현장 책임자에게 문의하세요."
              : result.message.includes("다시 시도")
              ? "카메라가 안 되면 티켓 코드를 직접 입력하세요."
              : "이 티켓은 처리되지 않았습니다. 문제가 계속되면 현장 책임자에게 확인을 요청하세요. 카메라가 안 되면 티켓 코드를 직접 입력하세요."}
              </p>
            </div>
            {infoAuto && autoMs ? <div className={prizeStyles.overlayFoot}><div className={prizeStyles.timer} aria-hidden="true"><i style={{ animationDuration: `${autoMs}ms`, background: "var(--info)" }} /></div><p className={prizeStyles.tapHint}>탭하면 바로 다음 스캔</p></div> : null}
            {!infoAuto ? <div className={prizeStyles.overlayPanel}>{resultActions}</div> : null}
            </div>
          </div>
        ) : null}
      </div>

      {wide && consoleStatus ? (
        <aside className={prizeStyles.consoleSide} aria-label="지금 상황">
          {waitingCount > 0 ? (
            <ArrivalList view={arrivals.view} error="" selected={waiting?.id ?? ""} keys={deskKeys}
              onSelect={(id) => { if (deskHold) { refuseHeld(); return; } setSelectedArrival(id); setArrivalMessage(""); setHanded(""); if (result.kind !== "idle") prepareNextParticipant(); }} />
          ) : null}
          {consoleStatus}
        </aside>
      ) : null}
      {wide && activeTask === "desk" && !embedded ? (
        <aside className={prizeStyles.deskSide} aria-label="출입구 현황">
          {activeScope.participantsAvailable ? (
            <p className={prizeStyles.sideCount}><strong>{insideCount}</strong><span>/ {approved.length}명 입장 중</span></p>
          ) : <p className={prizeStyles.sideHint}>인원을 확인할 수 없습니다.</p>}
          {arrivalsOn ? (
            <ArrivalList view={arrivals.view} error={arrivals.error} selected={waiting?.id ?? ""} keys={deskKeys}
              onSelect={(id) => { if (deskHold) { refuseHeld(); return; } setSelectedArrival(id); setArrivalMessage(""); setHanded(""); if (result.kind !== "idle") prepareNextParticipant(); }} />
          ) : null}
          {renderDeskPanel("bare")}
          <p className={prizeStyles.sideHint}>USB 스캐너로 티켓을 찍으면 바로 {isExitDesk ? "퇴장" : "입장"}합니다.</p>
          {arrivalsOn && selectedDesk?.nametag !== false ? (
            <ProductButton type="button" variant="ghost" onClick={() => setPhoneLinkOpen(true)}>휴대폰 연결</ProductButton>
          ) : null}
          {!isExitDesk && selectedDesk?.nametag !== false ? (
            <div className={prizeStyles.sidePrint}>
              <label className={prizeStyles.sideToggle}>
                <input type="checkbox" checked={autoPrint} aria-describedby="nametag-auto-hint" onChange={(event) => { setAutoPrint(event.target.checked); saveNameTagPreference({ auto: event.target.checked }); }} />
                <span>명찰 자동 인쇄</span>
              </label>
              <p id="nametag-auto-hint" className={prizeStyles.sideHint}>{autoPrint ? AUTO_PRINT_ON_HINT : AUTO_PRINT_OFF_HINT}</p>
              <label className={prizeStyles.sidePaper}>
                <span>명찰 용지</span>
                <select value={paper} onChange={(event) => { const next = event.target.value as NameTagPaper; setPaper(next); saveNameTagPreference({ paper: next }); }}>
                  {Object.entries(NAMETAG_PAPERS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </label>
              <ProductButton type="button" variant="ghost" onClick={() => setSheet("kiosk")}>인쇄 창 없이 바로 뽑기</ProductButton>
            </div>
          ) : null}
        </aside>
      ) : null}
      {embedded ? null : (
      <div className={prizeStyles.fieldBar} data-mode={result.kind}>
        {result.kind === "idle" && scanInputHasWork ? (
          <>
            {directionStart ? (
              <ProductButton
                ref={directionReviewControlRef}
                type="button"
                variant="primary"
                className={prizeStyles.scanPrimary}
                icon={<CameraIcon />}
                disabled={confirmingDirection || refreshing || submitting || writeLocked || scanUnknown}
                aria-describedby="staff-direction-start-hint"
                onClick={() => { primeScanFeedback(); setResult({ kind: "idle" }); void confirmChangedDeskDirection(true); }}
              >
                {confirmingDirection ? "최신 방향 확인 중" : directionChanged ? `${directionLabel}으로 바꿔 시작` : `${directionLabel} 받기 시작 · 카메라 켜기`}
              </ProductButton>
            ) : !deskCameraTile && !cameraMounted && cameraOffered ? (
              <ProductButton
                ref={cameraButtonRef}
                type="button"
                variant={deskHold ? "ghost" : "primary"}
                className={prizeStyles.scanPrimary}
                icon={<CameraIcon />}
                disabled={!ready || writeLocked || submitting}
                aria-describedby="staff-scan-hint"
                onClick={() => { if (deskHold) { refuseHeld(); return; } primeScanFeedback(); setResult({ kind: "idle" }); setCameraOpen(true); }}
              >
                카메라 켜기
              </ProductButton>
            ) : null}
            {!selfBooth && noCamera && activeTask === "desk" ? (
              <ProductButton type="button" variant="primary" disabled={scanControlsLocked || submitting || deskHold} onClick={() => chooseEntryMode("roster")}>명단에서 찾기</ProductButton>
            ) : null}
            {arrivalsOn && !wide ? (
              <ProductButton type="button" variant="ghost" disabled={writeLocked} onClick={() => setSheet("arrivals")}>
                기다리는 사람 {arrivals.view?.arrivals.length ?? 0}명
              </ProductButton>
            ) : null}
            <div className={prizeStyles.bar3} role="group" aria-label="입력 방식">
              {deskCameraTile && !cameraMounted && cameraOffered ? (
                <button ref={cameraButtonRef} type="button" disabled={!ready || writeLocked || submitting || deskHold} aria-describedby="staff-scan-hint"
                  onClick={() => { primeScanFeedback(); setResult({ kind: "idle" }); setCameraOpen(true); }}><CameraIcon />카메라 켜기</button>
              ) : null}
              <button type="button" disabled={writeLocked || submitting || deskHold} onClick={() => setSheet("code")}><KeyIcon />코드 입력</button>
              {activeTask === "desk" ? <button type="button" aria-pressed={entryMode === "roster"} disabled={scanControlsLocked || submitting || deskHold} onClick={() => chooseEntryMode("roster")}><ListIcon />명단 찾기</button> : null}
              {rewardEnabled && isExitDesk && assignment ? <button type="button" disabled={scanUnknown || receiptLock} onClick={() => setSheet("rewards")}><GiftIcon />경품 조회</button> : null}
              <button type="button" onClick={() => setSheet("recent")}><ClockIcon />최근 처리</button>
            </div>
          </>
        ) : null}
        {selfBooth && result.kind === "idle" ? (
          <div className={prizeStyles.bar3} role="group" aria-label="입력 방식">
            <button type="button" onClick={() => setSheet("recent")}><ClockIcon />최근 처리</button>
          </div>
        ) : null}
      </div>
      )}
      {embedded ? (
        <div className={prizeStyles.consoleBar}>
          {cameraOffered && !cameraMounted ? (
            <ProductButton ref={cameraButtonRef} type="button" variant={arrivalCard.arrival || deskHold ? "ghost" : "primary"} icon={<CameraIcon />}
              disabled={!ready || writeLocked || submitting || deskHold} aria-describedby="staff-scan-hint"
              onClick={() => { primeScanFeedback(); setResult({ kind: "idle" }); setCameraOpen(true); }}>카메라 켜기</ProductButton>
          ) : null}
          {waitingCount > 0 && !wide ? (
            <ProductButton type="button" variant="secondary" disabled={writeLocked} onClick={() => setSheet("arrivals")}>기다리는 사람 {waitingCount}명</ProductButton>
          ) : null}
          {activeTask === "desk" ? (
            <ProductButton type="button" variant="secondary" icon={<SearchIcon />} disabled={scanControlsLocked || submitting || !selectedDesk || deskHold} aria-keyshortcuts={deskKeys ? "F2" : undefined} onClick={() => chooseEntryMode("roster")}>이름으로 찾기</ProductButton>
          ) : (
            <ProductButton type="button" variant="secondary" icon={<ClockIcon />} onClick={() => setSheet("recent")}>최근 처리</ProductButton>
          )}
          {activeTask === "desk" && embedded.onsiteHref ? <ProductLink variant="secondary" href={embedded.onsiteHref}><UserPlusIcon />현장 등록</ProductLink> : null}
          <ProductButton type="button" variant="secondary" disabled={writeLocked || submitting || deskHold} onClick={() => setSheet("code")}>코드 직접 입력</ProductButton>
          {rewardEnabled && isExitDesk && assignment ? (
            <ProductButton type="button" variant="secondary" icon={<GiftIcon />} disabled={scanUnknown || receiptLock} onClick={() => setSheet("rewards")}>경품 조회</ProductButton>
          ) : null}
          {cameraMounted ? (
            <ProductButton type="button" variant="secondary" disabled={submitting || scanControlsLocked} onClick={() => { setCameraOpen(false); }}>카메라 끄기</ProductButton>
          ) : null}
          {activeTask === "desk" && !isExitDesk && selectedDesk && selectedDesk.nametag !== false ? (
            <label className={prizeStyles.barToggle}>
              <input type="checkbox" checked={autoPrint} aria-describedby="nametag-auto-hint-bar" onChange={(event) => { setAutoPrint(event.target.checked); saveNameTagPreference({ auto: event.target.checked }); }} />
              <span>명찰 자동 인쇄</span>
              <span id="nametag-auto-hint-bar" className="sr-only">{autoPrint ? AUTO_PRINT_ON_HINT : AUTO_PRINT_OFF_HINT}</span>
            </label>
          ) : null}
        </div>
      ) : null}
      {embedded?.menuSlot ? createPortal(<RowMenu name="입장·퇴장" items={menuItems} />, embedded.menuSlot) : null}
      {embedded && posterOpen && selectedDesk ? (
        <GatePosters eventName={activeScope.eventName} slug={embedded.slug} publicBase={embedded.publicBase} onClose={() => setPosterOpen(false)}
          gates={[{ id: selectedDesk.id, name: selectedDesk.name || (selectedDesk.action === "OUT" ? "퇴장" : "입장"), leaving: selectedDesk.action === "OUT", nametag: selectedDesk.nametag !== false }]} />
      ) : null}
      {arrivalsOn ? (
        <ArrivalPrinter eventId={targetEventId} assignmentId={arrivalAssignment} deskId={deskId}
          action={arrivalDesk?.action ?? ""} open={arrivalDesk?.open !== false}
          enabled={!printPending && !nametagOpen && arrivalActionable() && !switchedUnconfirmed}
          station={stationRef.current} arrival={autoPrint && !(embedded && phoneWidth) ? (waiting?.id ?? "") : ""} fresh={arrivalActionable() && !refreshing && !writeLocked && !switching && !arrivalBusy}
          view={arrivalsOn ? arrivals.view : null} forced={forcedPrint} onForcedHandled={clearForcedPrint}
          onDone={(participantId) => { printedParticipantsRef.current.add(participantId); }} />
      ) : null}
      <DialogsHeldContext.Provider value={orgChanged}>
      {!embedded && phoneLinkOpen && selectedDesk ? (
        <ConsoleDialog title="휴대폰 연결" onClose={() => setPhoneLinkOpen(false)}>
          <div className={prizeStyles.phoneLink}>
            <QRCode value={`${window.location.origin}/staff/events/${encodeURIComponent(targetEventId)}?desk=${encodeURIComponent(selectedDesk.id)}&as=${selectedDesk.action === "OUT" ? "OUT" : "IN"}`} size={220} title="휴대폰 연결 QR" />
            <p>직원 휴대폰 카메라로 찍고 로그인하면 {selectedDesk.name}에 연결됩니다. {`휴대폰으로 찍으면 바로 ${selectedDesk.action === "OUT" ? "퇴장" : "입장"}합니다.${selectedDesk.action === "IN" && selectedDesk.nametag !== false ? " 명찰은 필요할 때 직접 출력합니다." : ""}`}</p>
          </div>
        </ConsoleDialog>
      ) : null}
      {autoMs && !holdForNextScan && !printPending ? <AutoAdvance key={`advance-${resultSeq}`} ms={autoMs} onAdvance={prepareNextParticipant} /> : null}
      <ScannerKeys onScan={onScannerCode} onFieldScan={onFieldScan} />
      <DeskKeys enabled={deskKeys && arrivalActionable() && !switchedUnconfirmed} handlers={{
        F2: embedded && entryMode === "scan" && !scanControlsLocked && !submitting && selectedDesk ? () => chooseEntryMode("roster") : undefined,
        // F3 switches the desk direction, not the arrival: it must stay available on a 퇴장 desk
        // and while a switched-in arrival waits for confirm (only the arrival move is gated).
        F3: canSwitchDirection && !arrivalBusy ? () => void switchDirection(selectedDesk?.action === "OUT" ? "IN" : "OUT") : undefined,
        ArrowUp: arrowArrival ? () => stepArrival(-1) : undefined,
        ArrowDown: arrowArrival ? () => stepArrival(1) : undefined,
      }} />
      <HoldFocus stepKey={holdStepKey} result={result} panel={overlayInnerRef} target={nextParticipantRef} onRelease={() => setScannerNotice((current) => (current === DESK_HOLD_REFUSED_NOTICE ? "" : current))} />
      {refusalSeq > 0 && scannerNotice === DESK_HOLD_REFUSED_NOTICE ? <ScanFeedback key={`refused-${refusalSeq}`} tone="bad" enabled={soundOn} /> : null}
      {result.kind !== "idle" ? <ScanFeedback key={`tone-${resultSeq}`} tone={result.kind === "ok" ? "ok" : infoFailure ? "info" : "bad"} enabled={soundOn && !(scanResendWait !== null && result.kind === "failed" && result.resent)} /> : null}
      {scanResendWait !== null && result.kind === "failed" ? <ScanResend key={`resend-${resultSeq}`} wait={scanResendWait} paused={writeLocked || submitting || scanStatusChecking}
        onSend={resendScan} /> : null}

      {sheet === "code" ? (
        <ConsoleDialog title="티켓 코드 입력" onClose={() => setSheet(null)} busy={submitting}>
          {codeForm}
        </ConsoleDialog>
      ) : null}
      {entryMode === "roster" && activeTask === "desk" ? (
        <ConsoleDialog title="명단에서 찾기" onClose={() => { setEntryMode("scan"); }} busy={submitting}>
        <section className={prizeStyles.manualSearch} aria-label="참가자 명단 찾기">
          <div className={prizeStyles.manualSearchBody}>
            <div className={prizeStyles.manualSearchHeading}>
              <label htmlFor="staff-manual-search">참가자 이름</label>
              <ProductButton type="button" className={`button button-quiet ${prizeStyles.manualRefresh}`} aria-label="참가자 명단 새로고침" title="참가자 명단 새로고침"
                disabled={!ready || scanControlsLocked || submitting || refreshing || manualRefreshRequired}
                onClick={() => void load(true)}><RefreshIcon /></ProductButton>
            </div>
            <input id="staff-manual-search" type="search" autoComplete="off" value={manualQuery} disabled={!ready || writeLocked || submitting || manualRefreshRequired}
              onChange={(event) => { if (lateImeInput()) return; setManualQuery(event.target.value); setManualVisibleLimit(10); }}
              aria-describedby="staff-manual-search-help" />
            <p id="staff-manual-search-help">두 글자부터 찾습니다.</p>
            <p role="status">{refreshing ? "명단을 다시 확인하고 있습니다." : loadError ? "최신 명단을 확인하지 못했습니다. 표시된 출입 상태는 이전 확인 기준입니다." : ""}</p>
            {signedOutLine}
            {manualSearchTerm && deskSourcesAvailable ? (
              <div>
                <p role="status">{manualMatches.length ? `${manualMatches.length}명 검색됨${manualMatches.length > manualVisibleLimit ? ` · ${manualVisibleLimit}명 표시` : ""}` : "일치하는 참가자가 없습니다. 이름을 다시 확인하고, 명단에 없는 분이면 현장 책임자에게 현장 등록을 요청하세요."}</p>
                {manualHandoffGroups.length ? (
                  <section id="staff-manual-handoff" className={prizeStyles.manualHandoff} aria-label="현장 책임자 확인 요청">
                    <h3>이름·소속 확인이 필요합니다</h3>
                    <p>확인 요청을 복사해 현장 책임자에게 직접 전달하세요. 행사와 처리 위치, 확인할 이름이 포함됩니다.</p>
                    {manualHandoffGroups.map((candidate) => (
                      <StaffIdentityHandoff
                        key={candidate.person.id}
                        eventId={activeScope.eventId}
                        eventName={activeScope.eventName}
                        placeName={selectedDesk?.name ?? "출입구"}
                        actionLabel={selectedDesk?.action === "OUT" ? "퇴장" : "입장"}
                        candidate={candidate}
                        disabled={!ready || writeLocked || submitting || manualRefreshRequired}
                      />
                    ))}
                    <ProductButton id="staff-manual-handoff-return" type="button" variant="ghost" className={prizeStyles.manualHandoffReturn} disabled={scanControlsLocked || submitting}
                      onClick={() => setEntryMode("scan")}>책임자 확인 후 스캔 화면으로 돌아가기</ProductButton>
                  </section>
                ) : null}
                <ul className={prizeStyles.manualResults} aria-label="참가자 검색 결과">
                  {manualMatches.slice(0, manualVisibleLimit).map((person, index) => {
                    const ambiguous = deskParticipants.filter((item) => identityKey(item) === identityKey(person)).length > 1;
                    const needsAssistance = ambiguous || !person.company.trim();
                    const presenceTone = person.attendanceReview !== false || person.inside === null ? "review" : person.inside ? "inside" : "outside";
                    const presenceLabel = person.attendanceReview === true ? "출입 기록 확인 필요" : presenceTone === "review" ? "출입 상태 확인 불가" : presenceTone === "inside" ? "입장 중" : "입장 중 아님";
                    return <li key={person.id} id={`staff-manual-result-${index}`} tabIndex={-1}>
                      <div>
                        <strong>{person.name}</strong>
                        <span className={prizeStyles.manualCompany}>{person.company || "소속 미입력"}{person.group ? ` · ${person.group}` : ""}</span>
                        <span className={prizeStyles.manualPills}>
                          <StaffPill tone={person.status === "APPROVED" ? "ok" : person.status === "CANCELLED" ? "danger" : "wait"}>{person.status === "APPROVED" ? "참가 확정" : person.status === "PENDING" ? "승인 대기" : person.status === "WAITLIST" ? "대기 명단" : person.status === "CANCELLED" ? "신청 취소" : "상태 확인 필요"}</StaffPill>
                          <StaffPill tone={presenceTone === "inside" ? "ok" : presenceTone === "review" ? "wait" : "neutral"}>{presenceLabel}</StaffPill>
                        </span>
                        {needsAssistance ? <span className={prizeStyles.manualWarning}>{ambiguous ? "같은 이름·소속이 있습니다." : "소속 정보가 없습니다."} 책임자에게 확인하세요.</span> : null}
                      </div>
                      {operatorViewer && (person.status === "PENDING" || person.status === "WAITLIST") ? (
                        <span className={prizeStyles.manualNext}>
                          <small className={prizeStyles.manualCompany}>{person.status === "WAITLIST" ? "대기 명단 · 승인 후 입장" : "승인 후 입장"}</small>
                          <ProductLink variant="ghost" href={`/console/events/${encodeURIComponent(activeScope.eventId)}/participants?status=${person.status}&q=${encodeURIComponent(person.name)}`}>
                            명단에서 승인
                          </ProductLink>
                        </span>
                      ) : !isExitDesk && (person.status === "PENDING" || person.status === "WAITLIST") ? (
                        // Staff cannot approve: say who can, instead of a dead disabled button.
                        <small className={prizeStyles.manualNext}>책임자 승인 후 입장</small>
                      ) : (
                        <ProductButton type="button" variant="secondary" disabled={!ready || writeLocked || submitting || manualRefreshRequired || needsAssistance || person.status !== "APPROVED" || deskHold}
                          aria-label={`${person.name} ${person.company || "소속 미입력"} ${isExitDesk ? "퇴장" : "입장"} 처리`}
                          onClick={() => void submitTicket("", false, person)}>{isExitDesk ? "퇴장" : "입장"}</ProductButton>
                      )}
                    </li>;
                  })}
                </ul>
                {manualMatches.length > manualVisibleLimit ? <ProductButton type="button" className="button button-secondary" disabled={writeLocked || submitting || manualRefreshRequired} onClick={() => {
                  const nextIndex = manualVisibleLimit;
                  setManualVisibleLimit((current) => current + 10);
                  window.requestAnimationFrame(() => document.getElementById(`staff-manual-result-${nextIndex}`)?.focus());
                }}>{Math.min(10, manualMatches.length - manualVisibleLimit)}명 더 보기</ProductButton> : null}
              </div>
            ) : null}
          </div>
        </section>
        </ConsoleDialog>
      ) : null}
      {sheet === "more" && embedded ? (
        <ConsoleDialog title="받기 설정" onClose={() => setSheet(null)} description="이 기기에만 적용됩니다.">
          <div className={prizeStyles.setRows}>
            {activeTask === "desk" && activeScope.desks.length > 1 ? (
              <label className={prizeStyles.setRow}>
                <span><b>받는 곳</b><small>이 기기에서 찍으면 이곳의 기록으로 남습니다.</small></span>
                <select value={deskId} disabled={scanControlsLocked || submitting} onChange={(event) => { changeDesk(event.target.value); setSheet(null); }}>
                  {activeScope.desks.map((desk) => (
                    <option key={desk.id} value={desk.id}>{desk.name} · {desk.action === "OUT" ? "퇴장" : "입장"}{desk.open === false ? " · 받지 않음" : ""}</option>
                  ))}
                </select>
              </label>
            ) : null}
            {activeTask === "desk" && selectedDesk && selectedDesk.nametag !== false ? (
              <label className={prizeStyles.setRow}>
                <span><b>명찰 용지</b><small>명찰 프린터에 넣은 종이 크기입니다.</small></span>
                <select value={paper} onChange={(event) => { const next = event.target.value as NameTagPaper; setPaper(next); saveNameTagPreference({ paper: next }); }}>
                  {Object.entries(NAMETAG_PAPERS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </label>
            ) : null}
            <div className={prizeStyles.setRow}>
              <span><b>소리</b><small>찍을 때마다 소리로 알려 줍니다.</small></span>
              <Switch label="소리" on={soundOn} onChange={changeSound} />
            </div>
            <div className={prizeStyles.setRow}>
              <span><b>결과 자동 넘김</b><small>결과를 보여 준 뒤 바로 다음 사람을 받습니다.</small></span>
              <Switch label="결과 자동 넘김" on={cameraOffered ? autoNext : deskAuto} onChange={changeAutoNext} />
            </div>
            {activeTask === "desk" && selectedDesk && selectedDesk.nametag !== false && laptop ? (
              <div className={prizeStyles.setRow}>
                <span><b>인쇄 창 없이 바로 뽑기</b><small>컴퓨터에서 한 번 해 두면 됩니다.</small></span>
                <ProductButton type="button" variant="secondary" onClick={() => setSheet("kiosk")}>방법 보기</ProductButton>
              </div>
            ) : null}
            {laptop && activeTask === "desk" && operatorViewer ? (
              <div className={prizeStyles.setRow}>
                <span><b>단축키</b><small>F2 이름으로 찾기 · F3 입장·퇴장 바꾸기</small></span>
              </div>
            ) : null}
          </div>
        </ConsoleDialog>
      ) : null}
      {sheet === "kiosk" ? (
        <ConsoleDialog title="인쇄 창 없이 바로 뽑기" onClose={() => setSheet(null)}
          footer={embedded ? <ProductButton type="button" variant="secondary" onClick={() => setSheet("more")}>받기 설정으로</ProductButton> : undefined}>
          <ol className={prizeStyles.setSteps}>{KIOSK_PRINT_STEPS.map((step) => <li key={step}>{step}</li>)}</ol>
        </ConsoleDialog>
      ) : null}
      {sheet === "arrivals" && arrivalsOn ? (
        <ConsoleDialog title="기다리는 사람" onClose={() => setSheet(null)}>
          <ArrivalList view={arrivals.view} error={arrivals.error} selected={waiting?.id ?? ""} titled={false}
            onSelect={(id) => { if (deskHold) { refuseHeld(); return; } setSelectedArrival(id); setArrivalMessage(""); setHanded(""); setSheet(null); if (result.kind !== "idle") prepareNextParticipant(); }} />
        </ConsoleDialog>
      ) : null}
      {sheet === "recent" ? (
        <ConsoleDialog title="최근 처리" onClose={() => setSheet(null)}>
          <section className={prizeStyles.workSection} aria-label="최근 처리 기록">
            {correctableCheck && correctTarget ? (
              <div className={prizeStyles.lastScan}>
                <p><strong>{correctTarget.name}</strong> · 방금 {correctTarget.action === "IN" ? "입장" : correctTarget.action === "OUT" ? "퇴장" : "처리"}</p>
                <ProductButton type="button" variant="ghost" className={prizeStyles.dangerLink} disabled={scanControlsLocked} onClick={() => setSheet("correct")}>잘못 처리했어요</ProductButton>
              </div>
            ) : null}
      <h2 className="sr-only">최근 처리 · {activeTask === "booth" ? "부스" : "출입구"}</h2>
      <p className={prizeStyles.nextStep}>{activeTask === "booth" ? "이 부스에서 인증한 기록입니다. 방금 한 것이 맨 위에 있습니다." : `${activeScope.operator && !publicDesk ? "모든 출입구" : "이 출입구"}의 ${isExitDesk ? "퇴장" : "입장"} 기록입니다. 방금 한 것이 맨 위에 있습니다.`}</p>
      {boothVisits.length ? (
        <ul className="activity-list">
          {boothVisits.map((visit) => (
            <li key={visit.id} className={prizeStyles.recentRow}>
              <span>{activeScope.booths.find((booth) => booth.id === visit.boothId)?.name || "부스"} · {visit.corrected ? "정정됨" : "인증 완료"}</span>
              {visit.at ? <time dateTime={visit.at}>{formatCheckTime(visit.at)}</time> : null}
            </li>
          ))}
        </ul>
      ) : activeTask === "desk" && !activeScope.checksAvailable ? (
        <ConsoleEmptyState kind="error-soft" icon={<BangIcon />} title="출입 기록을 확인할 수 없습니다. 업무 정보를 다시 확인하세요." />
      ) : sheetChecks.length ? (
        <ul className="activity-list">
          {sheetChecks.slice(0, 10).map((check) => {
            const actionLabel = check.action === "IN" ? "입장" : check.action === "OUT" ? "퇴장" : check.action === "STAMP" ? "부스 인증" : check.action;
            const placeName = activeScope.desks.find((desk) => desk.id === check.deskId)?.name
              ?? activeScope.booths.find((booth) => booth.id === check.deskId)?.name
              ?? "";
            return (
              <li key={check.id} className={prizeStyles.recentRow}>
                <span className={prizeStyles.recentName}>
                  <strong>{check.name}</strong>
                  <span>{actionLabel}{placeName ? ` · ${placeName}` : ""}{check.corrected ? " (정정됨)" : ""}</span>
                </span>
                {check.at ? <time dateTime={check.at}>{formatCheckTime(check.at)}</time> : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <ConsoleEmptyState kind="empty" icon={<ClockIcon />} title={activeTask === "desk" ? `아직 ${isExitDesk ? "퇴장" : "입장"}한 사람이 없습니다.` : "아직 처리 기록이 없습니다."} />
      )}
          </section>
        </ConsoleDialog>
      ) : null}
      {sheet === "correct" && (correctableCheck || correctUnknown) ? (
        <ConsoleDialog title="입장·퇴장 기록 정정" onClose={() => setSheet(null)} busy={correcting} canClose={() => !correcting}>
          <section className={prizeStyles.workSection} aria-label="기록 정정">
            {correctTarget ? <p className={prizeStyles.nextStep}><strong>{correctTarget.name}</strong> · {correctTarget.action === "IN" ? "입장" : correctTarget.action === "OUT" ? "퇴장" : "처리"} 기록을 정정합니다.</p> : null}
            <div className={prizeStyles.reasonChips} role="group" aria-label="정정 사유 예시">
              {["잘못 스캔했어요", "다른 사람이에요"].map((reason) => (
                <button key={reason} type="button" aria-pressed={correctReason === reason} disabled={scanControlsLocked || correctUnknown} onClick={() => setCorrectReason(reason)}>{reason}</button>
              ))}
            </div>
            {correctionForm}
          </section>
        </ConsoleDialog>
      ) : null}
      {sheet === "rewards" && rewardEnabled && isExitDesk && assignment ? (
        <ConsoleDialog title="경품 확인·수령" onClose={() => setSheet(null)} busy={rewardLookupLoading || rewardCollectingId !== null}>
          {rewardPanel}
        </ConsoleDialog>
      ) : null}
      {prizeWindowOpen && rewardTarget ? (
        <ConsoleDialog
          title={`${rewardTarget.name}님${!rewardDataLoaded ? "의 경품을 확인하지 못했습니다" : prizesLeft ? "이 받을 경품이 있습니다" : "의 경품을 모두 건넸습니다"}`}
          description={!rewardDataLoaded ? "퇴장은 처리했습니다." : prizesLeft ? "퇴장 처리했습니다. 「수령 확인」을 누른 뒤 경품을 건네 주세요." : "퇴장 처리했습니다."}
          onClose={() => setPrizeView("page")} busy={rewardLookupLoading || rewardCollectingId !== null}
          footer={<ProductButton type="button" ref={prizeDoneRef} variant={rewardDataLoaded && !prizesLeft ? "primary" : "secondary"} disabled={writeLocked || confirmingDirection} onClick={prepareNextParticipant}>
            {rewardDataLoaded && !prizesLeft ? "다음 참가자" : "건네지 않고 다음"}
          </ProductButton>}>
          {scannerNotice ? <StaffNote key={`prize-notice-${refusalSeq}`} tone="warn" role="alert">방금 찍은 티켓은 처리하지 않았습니다. {rewardDataLoaded && !prizesLeft ? "「다음 참가자」를 누른 뒤 다시 찍어 주세요." : `${rewardTarget.name}님의 경품부터 처리한 뒤 다시 찍어 주세요.`}</StaffNote> : null}
          {rewardPanel}
          {rewardDataLoaded ? <PrizeFocus left={prizesLeft} next={prizeDoneRef} /> : null}
        </ConsoleDialog>
      ) : null}
      {rewardAsk.dialog}
      </DialogsHeldContext.Provider>
    </section>
    {/* Below the scanner screen, never inside it: the first paint of the scanner, its hint and the bar stay as they were. */}
    {!wide && activeTask === "desk" && (consoleStatus ?? deskPanel) ? <div className={prizeStyles.deskBelow}>{consoleStatus ?? deskPanel}</div> : null}
    </>
  );
}

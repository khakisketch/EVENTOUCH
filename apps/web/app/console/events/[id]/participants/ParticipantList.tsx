"use client";
import ProductButton from "../../../../ui/ProductButton";

import ValidatedForm from "../../../../ui/ValidatedForm";


import { Fragment, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import ProductLink from "../../../../ui/ProductLink";
import { loginHrefForLocation } from "../../../../auth-redirect";
import { consoleFetch, subscribeConsoleFreshness } from "../../../../../lib/console-api";
import { many } from "../../../../../lib/count-words";
import { useLiveReload } from "../../../../../lib/live-changes";
import { abandonOperatorAttempt } from "../../../../../lib/operator-context";
import { forgetOperatorReceipt } from "../../../../../lib/operator-receipts";
import { canWriteEvent } from "../../../../../lib/event-capabilities";
import { eulParticle } from "../../../../../lib/korean-particle.cjs";
import { matchesAttendance } from "../../../../../lib/participant-attendance";
import { exportAnswers, exportFields, exportFieldsComplete, exportParticipantComplete, participantCsv, participantExportFilename, participantExportRows, type ExportField } from "../../../../../lib/participant-export";
import { attendanceNeedsReview } from "../../../../../lib/attendance-state.cjs";
import { useEventReceipts } from "../../../../../lib/use-event-receipts";
import ConsolePage from "../../../console-ui/ConsolePage";
import ConsoleNotice from "../../../console-ui/ConsoleNotice";
import ConsoleDialog from "../../../console-ui/ConsoleDialog";
import FieldLabel from "../../../console-ui/FieldLabel";
import FindField from "../../../console-ui/FindField";
import RowMenu, { type RowMenuItem } from "../../../console-ui/RowMenu";
import StepDialog, { QUIT_MAKING, QUIT_UNSURE } from "../../../console-ui/StepDialog";
import { StepChoice, StepInput } from "../../../console-ui/StepParts";
import usePhoneViewport from "../../../console-ui/use-phone-viewport";
import NameTagPrint, { type NameTagIdentity } from "../../../../ui/NameTagPrint";
import ConsoleStatePanel, { type ConsoleStateReason } from "../../../console-ui/ConsoleStatePanel";
import ConsoleConfirm from "../../../console-ui/ConsoleConfirm";
import { useActionConfirm } from "../../../console-ui/useActionConfirm";
import ConsoleChoiceGroup from "../../../console-ui/ConsoleChoiceGroup";
import uiStyles from "../../../console-ui/console-ui.module.css";
import { BuildingIcon, CheckIcon, ChevronRightIcon, FilterIcon, LinkIcon, MessageIcon, PersonIcon, PlusIcon, UploadIcon, UsersIcon } from "../../../console-ui/ConsoleIcons";
import { useConsoleDraftGuard, useConsoleLeaveConfirmation } from "../../../console-draft-guard";
import { buildMessageHandoffHref } from "../../../console-handoff";
import styles from "./participants.module.css";
import ParticipantEditor from "./ParticipantEditor";
import ImportWizard from "./import/ImportWizard";
import CompanyField from "./CompanyField";
import CompanyRoster from "./CompanyRoster";
import GroupSteps from "./GroupSteps";
import { FilterDialog, RosterPager, SelectionBar, type FilterGroup, type SelectionAction } from "./roster-parts";
import RosterAddAnswers from "./RosterAddAnswers";
import { registerUrl } from "../form/form-model";
import { rosterAddFormAhead, readRosterAddForm, reconcileRosterAddAnswers, rosterAddAnswerPayload, rosterAddCompany, rosterAddHasAnswers, rosterAddMissing, type RosterAddAnswers as AddAnswers, type RosterAddForm } from "../../../../../lib/roster-add-form";
import { emailLooksValid } from "../../../../../lib/contact-normalize.cjs";
import BulkCancelDialog from "./BulkCancelDialog";
import { CONFIRM_TEXT_NOTE, sendsConfirmText, statusAsk, statusDone } from "./status-words";
import TicketReissue from "./TicketReissue";
import PersonErase from "./PersonErase";
import ReviewedExit from "./ReviewedExit";
import { EntryOutcome, EntrySheetBlock, entryState, formatEntryTime, readEntryDesks, readEntryRecords, readRememberedDesk, useOnsiteEntry, type EntryContext, type EntryDesk, type EntryRecords } from "./OnsiteEntry";
import CancellationConflictReview from "./CancellationConflictReview";
import { sheetPrimaryAction, sheetPrimaryReason, type SheetPrimaryAction } from "../../../../../lib/participant-sheet-action";
import { participantSheetWrites } from "../../../../../lib/participant-sheet-view";
import { groupByCompany } from "../../../../../lib/roster-companies";
import CountTabs from "../../../console-ui/CountTabs";
import { Seg } from "../../../console-ui/Seg";
import ConsoleAvatar from "../../../console-ui/ConsoleAvatar";
import ConsoleEmptyState from "../../../console-ui/ConsoleEmptyState";
import StatusPill, { type StatusPillTone } from "../../../console-ui/StatusPill";

type Person = {
  id: string;
  name: string;
  ticketRevision: number;
  ticketReview: TicketReview;
  cancellationConflictReview: string | null;
  ticketNeedsExplicitReissue: boolean;
  status: string;
  paymentStatus: string;
  phone: string;
  company: string;
  email: string;
  group: string;
  inside: boolean;
  everIn: boolean;
  presenceUnknown: boolean;
  attendanceReview: boolean;
  answers: Record<string, string | boolean>;
  consent: { version: number | null; at: string; noticeText: string | null } | null;
  // 개인정보 삭제(익명화)된 참가자. 이름이 ‘삭제된 참가자’로 바뀌어 있다.
  erased: boolean;
};
type TicketReview = "valid" | "cancelled" | "expired" | "revoked" | "unavailable" | "unknown";

function ticketReviewValue(value: unknown): TicketReview {
  return value === "valid" || value === "cancelled" || value === "expired" || value === "revoked" || value === "unavailable"
    ? value : "unknown";
}

function ticketReviewLabel(value: TicketReview): string {
  switch (value) {
    case "expired": return "티켓 만료";
    case "revoked": return "티켓 철회";
    case "unavailable": return "티켓 정보 확인 필요";
    case "unknown": return "상태 확인 안 됨";
    case "cancelled": return "취소 기록 확인 필요";
    default: return "티켓 유효";
  }
}
type BulkApprovalAttempt = { commandId: string; ids: string[]; names: string[]; reissueNames: string[]; sourceStatus: "PENDING" | "WAITLIST" };
type BulkApprovalRetry = { attempt: BulkApprovalAttempt; message: string };
type Membership = { accountId: string; eventId: string; write?: unknown };
type GroupPerson = { id: string; name: string; group: string; company: string; phone: string };
type GroupAttempt = { eventId: string; fingerprint: string; commandId: string; group: string; ids: string[]; names: string[]; people: GroupPerson[]; expectedGroups: Array<{ id: string; group: string }>; uncertain: boolean };
type GroupConflict = { before: GroupPerson[]; latest: GroupPerson[] | null; groups: string[]; loading: boolean; error: string | null };

type ListState =
  | { kind: "loading" }
  | { kind: "failed"; message: string; reason?: ConsoleStateReason }
  | {
      kind: "ready";
      eventName: string;
      eventStage: string;
      eventSlug: string;
      // Public intake is really open: the form is published (registrationOpen)
      // and the stage lets it accept (READY or LIVE).
      intakeOpen: boolean;
      people: Person[];
      publishedFields: ExportField[];
      // The published application form the 참가자 추가 dialog asks, read from the same bootstrap.
      addForm: RosterAddForm;
      // The saved application form is newer than the published one: 참가자 추가 asks the published one.
      addFormAhead: boolean;
      exportIssue: "fields" | "roster" | "answers" | null;
      groups: string[];
      role: string;
      userId: string;
      memberships: Membership[];
      // 참가자별 경품 목록(읽기 전용). 서버가 목록을 주지 않으면 null이고, 그때는 등록 행동만 보인다.
      personRewards: Record<string, Array<{ id: string; name: string; status: string }>> | null;
      // 현장 입장 처리 (2026-11-24): open IN desks and the latest entry per person; null = not readable.
      entryDesks: EntryDesk[] | null;
      entryRecords: EntryRecords | null;
      /** 확정하면 안내 문자가 저절로 나간다: 승인하기 전에 알린다. */
      confirmText: boolean;
    };

const STATUSES = ["PENDING", "APPROVED", "WAITLIST", "CANCELLED"] as const;

// Match the staff preview's fail-closed verification, using this event's
// scoped roster and the same permission gate as the inspector. Never print
// the inspector's potentially old copy after a failed or incomplete read.
async function readRosterNameTagIdentity(eventId: string, participantId: string, signal: AbortSignal): Promise<NameTagIdentity> {
  const unavailable = "최신 참가자 정보를 확인하지 못했습니다. 연결과 업무 권한을 확인한 뒤 다시 시도하세요.";
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal.aborted) abort();
  else signal.addEventListener("abort", abort, { once: true });
  const timeout = window.setTimeout(abort, 8000);
  try {
    const meResponse = await consoleFetch("/api/auth/me", { cache: "no-store", signal: controller.signal });
    if (!meResponse.ok) throw new Error(unavailable);
    const me = await meResponse.json() as { user?: { id?: unknown; role?: unknown } };
    if (typeof me?.user?.id !== "string" || typeof me.user.role !== "string") throw new Error(unavailable);
    const response = await consoleFetch(`/api/events/${encodeURIComponent(eventId)}/bootstrap`, { cache: "no-store", signal: controller.signal });
    if (!response.ok) throw new Error(unavailable);
    const body = await response.json() as { state?: { events?: unknown; workspaces?: Record<string, Record<string, unknown>>; memberships?: unknown } };
    const state = body?.state;
    if (controller.signal.aborted || !state || !Array.isArray(state.events) || !Array.isArray(state.memberships)) throw new Error(unavailable);
    const events = state.events.filter((item): item is Record<string, unknown> =>
      typeof item === "object" && item !== null && !Array.isArray(item) && (item as Record<string, unknown>).id === eventId);
    const event = events[0];
    const workspace = state.workspaces?.[eventId];
    if (events.length !== 1 || typeof event.name !== "string" || !event.name.trim() || typeof event.stage !== "string" ||
        !workspace || !Array.isArray(workspace.participants)) throw new Error(unavailable);
    const capabilities = { role: me.user.role, userId: me.user.id, eventId, memberships: state.memberships };
    const stage = event.stage.toUpperCase();
    if (!["DRAFT", "READY", "LIVE", "ENDED", "ARCHIVED"].includes(stage)) throw new Error(unavailable);
    if (!["DRAFT", "READY", "LIVE"].includes(stage) ||
        !(canWriteEvent(capabilities, "participant.status") || canWriteEvent(capabilities, "participant.update"))) {
      throw new Error("행사 상태나 업무 권한이 바뀌었습니다. 창을 닫고 다시 확인해 주세요.");
    }
    const matches = workspace.participants.filter((item): item is Record<string, unknown> =>
      typeof item === "object" && item !== null && !Array.isArray(item) && (item as Record<string, unknown>).id === participantId);
    const person = matches[0];
    if (matches.length !== 1 || typeof person.name !== "string" || !person.name.trim() ||
        typeof person.company !== "string" || typeof person.status !== "string") throw new Error(unavailable);
    if (person.status !== "APPROVED") throw new Error("참가 확정 상태가 바뀌었습니다. 창을 닫고 명단을 확인해 주세요.");
    return { name: person.name, company: person.company, eventName: event.name };
  } catch (failure) {
    if (signal.aborted) throw failure;
    if (failure instanceof Error && (failure.message === unavailable || failure.message.startsWith("행사 상태나") || failure.message.startsWith("참가 확정"))) throw failure;
    throw new Error(unavailable);
  } finally {
    window.clearTimeout(timeout);
    signal.removeEventListener("abort", abort);
  }
}

function RosterNameTag({ eventId, person, eventName }: { eventId: string; person: Person; eventName: string }) {
  const [open, setOpen] = useState(false);
  const [identityChanged, setIdentityChanged] = useState(false);
  return <>
    <ProductButton type="button" variant="secondary" className={styles.printButton} onClick={() => { setIdentityChanged(false); setOpen(true); }}>명찰 인쇄</ProductButton>
    {open ? <ConsoleDialog title={`${person.name}님 명찰 인쇄`} onClose={() => setOpen(false)}>
      {identityChanged ? <p role="status">상세 창을 연 뒤 이름, 소속 또는 행사명이 변경됐습니다. 아래 최신 정보를 확인해 주세요.</p> : null}
      <NameTagPrint identity={{ name: person.name, company: person.company, eventName }} resolveIdentity={async (signal) => {
        try {
          const latest = await readRosterNameTagIdentity(eventId, person.id, signal);
          if (!signal.aborted) setIdentityChanged(latest.name !== person.name || latest.company !== person.company || latest.eventName !== eventName);
          return latest;
        } catch (error) {
          if (!signal.aborted) setIdentityChanged(false);
          throw error;
        }
      }} />
    </ConsoleDialog> : null}
  </>;
}

function consentTime(value: string): string {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return "시각 확인 불가";
  return new Intl.DateTimeFormat("ko-KR", { year: "numeric", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(date);
}

// Display-only attendance filter over existing check-in data: inside is the
// live presence flag, everIn records any entry so far. No new API, no new
// business rules — the overview links here with
// ?status=APPROVED&attendance=NOT_ENTERED to show confirmed non-entered
// people, a normal working state rather than an urgent error.
const ATTENDANCE = ["NOT_ENTERED", "INSIDE", "LEFT", "REVIEW"] as const;

function attendanceLabel(attendance: string): string {
  switch (attendance) {
    case "NOT_ENTERED":
      return "아직 안 옴";
    case "INSIDE":
      return "입장 중";
    case "LEFT":
      return "퇴장";
    case "REVIEW":
      return "출입 기록 확인 필요";
    default:
      return "전체";
  }
}


/** Pending approval is the only amber state; waitlist reads as info, cancelled as danger. */
function statusTone(status: string): StatusPillTone {
  switch (status) {
    case "APPROVED": return "ok";
    case "PENDING": return "wait";
    case "WAITLIST": return "info";
    case "CANCELLED": return "danger";
    default: return "neutral";
  }
}

function avatarTone(status: string): "ok" | "wait" | "info" | "neutral" {
  switch (status) {
    case "APPROVED": return "ok";
    case "PENDING": return "wait";
    case "WAITLIST": return "info";
    default: return "neutral";
  }
}

function statusLabel(status: string): string {
  switch (status) {
    case "APPROVED":
      return "참가 확정";
    case "WAITLIST":
      return "대기 명단";
    case "CANCELLED":
      return "신청 취소";
    case "PENDING":
      return "승인 대기";
    default:
      return "상태 확인 필요";
  }
}

function isKnownStatus(status: string): status is (typeof STATUSES)[number] {
  return (STATUSES as readonly string[]).includes(status);
}

// Approval-time identity check: names collide, so the row carries the
// company and a masked contact next to the name. Full digits stay in the
// CSV export and the server, never on this screen.
// Name, company and phone text match as typed. A query made only of digits and
// phone separators ("010-1234", "010 1234 5678") is also compared by digits, so
// the hyphens or spaces an operator types or pastes do not hide the person.
function matchesRosterQuery(person: { name: string; company: string; phone: string }, search: string): boolean {
  if (!search) return true;
  const haystack = `${person.name} ${person.company} ${person.phone}`.toLocaleLowerCase("ko-KR");
  if (haystack.includes(search)) return true;
  if (!/^[\d\s\-().+]+$/.test(search)) return false;
  const digits = search.replace(/\D/g, "");
  return digits.length > 0 && person.phone.replace(/\D/g, "").includes(digits);
}

// Same-name people are told apart on the phone row by the last four digits only; the full number stays masked.
function phoneTail(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  return digits.length >= 4 ? `뒷자리 ${digits.slice(-4)}` : "";
}

// The tail is redundant when the org slot already falls back to showing the phone number.
function phoneTailUnlessShown(person: { phone: string; company: string; group: string }): string {
  const tail = phoneTail(person.phone);
  const digits = person.phone.replace(/\D/g, "");
  return tail && !identityOrg(person).replace(/\D/g, "").includes(digits.slice(-4)) ? tail : "";
}

function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 8) return "연락처 확인 필요";
  return `${digits.slice(0, 3)}-****-${digits.slice(-4)}`;
}

function identityOrg(person: { company: string; group: string }): string {
  return [person.company.trim() || "소속 없음", groupWord(person)].filter(Boolean).join(" · ");
}

// 소속과 따로 정해 둔 그룹(VIP·스태프). 따로 정하지 않은 「일반」은 적지 않는다.
function groupWord(person: { group: string }): string {
  return person.group.trim() === "일반" ? "" : person.group.trim();
}

// 안쪽 대화상자가 닫혀 시트가 다시 그려질 때, 그 대화상자를 연 버튼이 다시 그려지면 초점을 돌려준다.
function focusOnMount(element: HTMLElement | null) {
  if (element) window.requestAnimationFrame(() => element.focus({ preventScroll: true }));
}

// 티켓 칸의 값은 서버가 계산한 티켓 검토 상태다. 값만 말하고 이유와 다음 행동은 칸 아래 안내가 맡는다.
// 승인·대기 명단에 있는 사람의 티켓은 참가 확정 뒤에야 전달·사용하므로 「확정 후 발급」으로 읽는다(V3.3 시안). 이미 있던 티켓을
// 무효로 만든 사람(재발급 필요)은 그 사실이 다르므로 기존 문구를 둔다.
function ticketCellValue(person: { ticketReview: TicketReview; status: string; erased: boolean; ticketNeedsExplicitReissue?: boolean }): { text: string; warn: boolean; sub: string } {
  if (person.erased) return { text: "사용 불가", warn: false, sub: "" };
  const status = person.status.toUpperCase();
  switch (person.ticketReview) {
    case "valid":
      if ((status === "PENDING" || status === "WAITLIST") && !person.ticketNeedsExplicitReissue) return { text: "확정 후 발급", warn: false, sub: "" };
      return { text: "유효", warn: false, sub: status === "APPROVED" ? "입장에 사용" : status === "CANCELLED" ? "" : "참가 확정 후 사용" };
    case "expired": return { text: "만료", warn: true, sub: "" };
    case "revoked": return { text: "철회", warn: true, sub: "" };
    case "cancelled": return status === "CANCELLED" ? { text: "취소됨", warn: false, sub: "" } : { text: "확인 필요", warn: true, sub: "" };
    default: return { text: "확인 불가", warn: true, sub: "" };
  }
}

// 경품 구역은 부트스트랩이 이미 주는 경품 기록을 참가자별로 묶어 읽기만 한다(새 서버 읽기 없음).
function readPersonRewards(items: unknown[]): Record<string, Array<{ id: string; name: string; status: string }>> {
  const byPerson: Record<string, Array<{ id: string; name: string; status: string }>> = Object.create(null);
  for (const item of items) {
    if (typeof item !== "object" || item === null || Array.isArray(item)) continue;
    const reward = item as Record<string, unknown>;
    if (typeof reward.id !== "string" || typeof reward.participantId !== "string" || !reward.participantId) continue;
    (byPerson[reward.participantId] ??= []).push({ id: reward.id, name: typeof reward.name === "string" && reward.name.trim() ? reward.name.trim() : "경품", status: typeof reward.status === "string" ? reward.status : "" });
  }
  return byPerson;
}

function rewardStatusLabel(status: string): string {
  switch (status) {
    case "READY": return "지급 대기";
    case "RECEIVED": return "수령 완료";
    case "NEEDS_CONNECTION": return "연결 필요";
    case "CANCELLED": return "취소";
    case "FAILED": return "지급 실패";
    case "PENDING": return "수령자 지정 대기";
    default: return "상태 확인 필요";
  }
}

// 신청 정보에는 지금 게시된 신청 항목의 답만 라벨·값으로 보인다. 게시에서 빠진 항목의 답은 저장만 되고 여기서 보이지 않는다.
function sheetAnswerRows(person: { answers: Record<string, string | boolean> }, fields: ExportField[]): Array<{ id: string; label: string; text: string }> {
  return fields.map((field) => {
    const value = person.answers[field.id];
    const text = typeof value === "boolean" ? (value ? "예" : "아니요") : typeof value === "string" && value.trim() ? value.trim() : "미입력";
    return { id: field.id, label: field.label, text };
  });
}

// 명단 표에 붙는 추가 신청 항목 값. 빈 값은 "—", 체크 항목은 예/아니요.
function listAnswerText(person: { answers: Record<string, string | boolean> }, field: ExportField): string {
  const value = Object.hasOwn(person.answers, field.id) ? person.answers[field.id] : undefined;
  if (typeof value === "boolean") return value ? "예" : "아니요";
  return typeof value === "string" && value.trim() ? value.trim() : "—";
}

// 화면에서만 쓰는 출입 말이다. 내보내는 파일은 자기 말(「미도착」)을 그대로 쓴다.
function presenceLabel(person: { inside: boolean; everIn: boolean; status: string; presenceUnknown: boolean }): string {
  if (person.presenceUnknown) return "확인 필요";
  if (person.inside === true) return "입장 중";
  if (person.everIn === true) return "퇴장";
  return person.status === "CANCELLED" ? "—" : "아직 안 옴";
}

// 줄에 붙는 작은 확인 거리. 없으면 아무것도 적지 않는다.
function rowFlags(person: { status: string; erased: boolean; email: string; ticketReview: TicketReview; ticketNeedsExplicitReissue: boolean }): string[] {
  const waiting = person.status === "PENDING" || person.status === "WAITLIST";
  return [
    ...(person.erased || emailLooksValid(person.email) ? [] : ["이메일 확인 필요"]),
    ...(waiting && person.ticketReview === "cancelled" ? ["취소 기록 확인 필요"] : []),
    ...(waiting && person.ticketNeedsExplicitReissue ? ["승인 뒤 티켓 재발급 필요"] : []),
  ];
}

// Sentence form of the same state for the details sheet's 출입 section.
function presenceSentence(person: { inside: boolean; everIn: boolean; status: string; presenceUnknown: boolean }): string {
  if (person.presenceUnknown) return "현재 위치를 알 수 없습니다.";
  if (person.inside === true) return "지금 행사장 안에 있습니다.";
  if (person.everIn === true) return "입장했다가 퇴장했습니다.";
  if (person.status === "CANCELLED") return "신청이 취소되어 출입 대상이 아닙니다.";
  return person.status === "APPROVED" ? "아직 입장한 기록이 없습니다." : "참가 확정 전이라 출입 대상이 아닙니다.";
}

// One compact page of rows: search, filters, counts, selection, group
// assignment and the message handoff keep their filter-wide meanings — only
// the rendered slice and the prev/next position change here.
const PAGE_SIZE = 25;

function randomCommandId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `web-${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
}

function isDefinitiveClientError(status: number): boolean {
  // 4xx (except 408/425/429) proves the server saw and rejected this exact
  // request, so retrying the same command id cannot help. 5xx, 408/425/429, network
  // failures and malformed success bodies stay ambiguous: the write may have
  // landed, so the retry must replay the SAME command id.
  return status >= 400 && status < 500 && ![408, 425, 429].includes(status);
}

function readRosterFilters(search: string): { status: string; group: string; query: string; attendance: string; ticket: string; byCompany: boolean } {
  try {
    const params = new URLSearchParams(search);
    const rawStatus = params.get("status") ?? "";
    const rawAttendance = params.get("attendance") ?? "";
    return {
      status: (STATUSES as readonly string[]).includes(rawStatus) ? rawStatus : "",
      group: (params.get("group") ?? "").trim(),
      query: params.get("query") ?? params.get("q") ?? "",
      attendance: (ATTENDANCE as readonly string[]).includes(rawAttendance) ? rawAttendance : "",
      ticket: params.get("ticket") === "review" ? "review" : "",
      byCompany: params.get("view") === "company",
    };
  } catch {
    return { status: "", group: "", query: "", attendance: "", ticket: "", byCompany: false };
  }
}

function participantRecordMatches(value: unknown, id: string, status?: string): boolean {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  if (record.id !== id) return false;
  if (
    status !== undefined &&
    String(record.status ?? "").toUpperCase() !== status.toUpperCase()
  ) return false;
  return true;
}

// v1.2 (owner, 2026-12-17): 참가자 등록(현장 등록) is its own menu row. `/participants/register` is this same roster screen; it opens the
// 「참가자 추가」 form as soon as the roster is ready (the old `?onsite=1` handoff did the same, for a live event only).
export default function ParticipantList({ eventId, publicBase = null, register = false }: { eventId: string; /** 참가자에게 알리는 주소. */ publicBase?: string | null; register?: boolean }) {
  const listPageId = register ? "participantOnsite" : "participants";
  const [importOpen, setImportOpen] = useState(false);
  const router = useRouter();
  const confirmAction = useActionConfirm();
  const activeEventRef = useRef(eventId);
  activeEventRef.current = eventId;
  const [state, setState] = useState<ListState>({ kind: "loading" });
  const [notice, setNotice] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  // The failure text a capacity refusal produced; the 정원 조정 link shows only while that text is the one on screen.
  const [capacityFailure, setCapacityFailure] = useState<string | null>(null);
  const [reviewedExitTarget, setReviewedExitTarget] = useState<string | null>(null);
  const [reconcileTarget, setReconcileTarget] = useState<string | null>(null);
  const [cancellationConflictTarget, setCancellationConflictTarget] = useState<string | null>(null);
  const [statusFeedbackId, setStatusFeedbackId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  /** 누른 내보내기. 명단을 다시 읽는 사이에 누르면 그 읽기가 끝난 뒤의 명단으로 만든다. */
  const [wantedExport, setWantedExport] = useState<"xlsx" | "csv" | null>(null);
  /** 다시 읽지 못해 지금 명단이 최신인지 모른다. 읽는 동안에는 켜지지 않는다: 입장이 이어지는 행사에서 내보내기가 깜박였다. */
  const [rosterUnavailable, setRosterUnavailable] = useState(false);
  const rosterUnavailableRef = useRef(false);
  const rosterReadingRef = useRef(false);
  const rosterGenerationRef = useRef(0);
  const rosterReadIdRef = useRef(0);
  const exportGateRef = useRef(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [groupFilter, setGroupFilter] = useState("");
  const [attendanceFilter, setAttendanceFilter] = useState("");
  const [ticketFilter, setTicketFilter] = useState("");
  // 「한 명씩 | 소속별」(소유자 2026-12-30: 소속이 곧 그룹). 펴고 접은 소속은 이 화면에 있는 동안만 기억한다.
  const [byCompany, setByCompany] = useState(false);
  const [companyOpen, setCompanyOpen] = useState<Record<string, boolean>>({});
  // 그룹·출입·티켓 필터는 「필터」가 여는 가운데 창에 있다. 창을 닫아도 고른 값은 남는다(「모두 지우기」만 지운다).
  const [filtersOpen, setFiltersOpen] = useState(false);
  // 세로로 든 태블릿은 옆 메뉴를 빼면 표가 들어갈 자리가 없어 이름이 눌린다: 휴대폰과 같은 줄 모양으로 보인다.
  const phoneView = usePhoneViewport(900);
  const confirmLeave = useConsoleLeaveConfirmation();
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [groupDialogOpen, setGroupDialogOpen] = useState(false);
  const [groupDraft, setGroupDraft] = useState("");
  // The name being typed for a group that does not exist yet; null while an existing group is picked.
  const [groupNew, setGroupNew] = useState<string | null>(null);
  const [groupBusy, setGroupBusy] = useState(false);
  const [groupUncertain, setGroupUncertain] = useState(false);
  const [groupError, setGroupError] = useState<string | null>(null);
  // Group assignment acts on the selection reviewed when the dialog opened.
  // A background refresh must not silently update that selection or baseline.
  const groupPeopleRef = useRef<GroupPerson[] | null>(null);
  const [groupConflict, setGroupConflict] = useState<GroupConflict | null>(null);
  const groupConflictRef = useRef<GroupConflict | null>(null);
  const groupReadRef = useRef<AbortController | null>(null);
  const [rewardTarget, setRewardTarget] = useState<Person | null>(null);
  // 경품 이름만 묻는다. 건네는 방법은 늘 현장 수령이다(기프티콘은 아직 실제로 보낼 수 없다).
  const [rewardDraft, setRewardDraft] = useState("");
  const [rewardBusy, setRewardBusy] = useState(false);
  const [rewardUncertain, setRewardUncertain] = useState(false);
  const [rewardError, setRewardError] = useState<{ message: string; field: string | null } | null>(null);
  // Cancelling a registration voids the ticket, so it always asks first; the row menu and the details popup share it.
  const [cancelConfirm, setCancelConfirm] = useState<{ id: string; name: string } | null>(null);
  // 참가자가 동의한 안내 글. 길어서 상세 창 안에 펼치지 않고 따로 연다.
  const [consentOpen, setConsentOpen] = useState(false);
  // 상태 변경 실패 안내는 시트 위쪽(주 행동 아래)에 있고 상태 선택은 맨 아래라, 실패하면 안내가 보이게 맞춘다.
  useEffect(() => {
    if (!failure || !statusFeedbackId) return;
    const frame = window.requestAnimationFrame(() => document.getElementById("roster-inspector-status-error")?.scrollIntoView({ block: "nearest" }));
    return () => window.cancelAnimationFrame(frame);
  }, [failure, statusFeedbackId]);
  // Row details open on demand on every viewport; the one-tap approval
  // stays directly visible on PENDING rows.
  const [toolsOpenId, setToolsOpenId] = useState<string | null>(null);
  // 추가 관리의 안쪽 대화상자(재발급·삭제·출입 확인·더 보기 항목)를 연 버튼. 대화상자가 닫히고 시트가 돌아오면 그 버튼으로 초점을 돌린다.
  const sheetReturnRef = useRef<string | null>(null);
  const [editTargetId, setEditTargetId] = useState<string | null>(null);
  const [eraseTarget, setEraseTarget] = useState<{ id: string; name: string } | null>(null);
  const [ticketTarget, setTicketTarget] = useState<(Pick<Person, "id" | "name" | "ticketRevision"> & { company: string; maskedPhone: string }) | null>(null);
  const [bulkCancelTargets, setBulkCancelTargets] = useState<Array<{ id: string; name: string; status: string; inside: boolean; company: string; phone: string }> | null>(null);
  const inspectorHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const inspectorStatusRef = useRef<HTMLSelectElement | null>(null);
  const inspectorReturnFocusRef = useRef<HTMLButtonElement | null>(null);
  // Moving between people keeps the pressed previous/next button focused;
  // otherwise the sheet's heading takes focus (opening, arrow keys).
  const sheetNavFocusRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!toolsOpenId) sheetNavFocusRef.current = null;
    else if (!sheetNavFocusRef.current && inspectorHeadingRef.current) {
      inspectorHeadingRef.current.focus({ preventScroll: true });
    }
  }, [toolsOpenId]);
  // Pagination position only: filters, counts, selection, group assignment
  // and the message handoff keep their filter-wide meanings.
  const [page, setPage] = useState(1);
  const [nameSort, setNameSort] = useState<"original" | "ascending" | "descending">("original");
  // Bulk approval: the server already applies one status to many ids, so the
  // roster can settle a pile of waiting applications in one action.
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkRetry, setBulkRetry] = useState<BulkApprovalRetry | null>(null);
  // Preserve both the receipt and the exact target payload, even if the
  // operator changes filters, selection or refreshes the visible list.
  const pendingBulkRef = useRef<BulkApprovalAttempt | null>(null);
  // Bulk-approval follow-up (UI only): the ids just approved, so the
  // operator can message exactly them. Set only on proven success;
  // cleared on every new attempt, every other success notice, and every
  // event switch, so a failed or stale attempt never offers the link.
  const [approvedHandoffIds, setApprovedHandoffIds] = useState<string[] | null>(null);
  // Adding one participant by hand is a first-class way to work, not a
  // side door: no file, no import wizard.
  const [addOpen, setAddOpen] = useState(false);
  const registerOpenedRef = useRef(false);
  const [addFormRead, setAddFormRead] = useState<"checking" | "ready" | "failed">("checking");
  const addFormReadSequence = useRef(0);
  const addFormBasis = useRef<{ eventId: string; form: RosterAddForm } | null>(null);
  const addNameRef = useRef<HTMLInputElement>(null);
  // 사전 등록 is the default before the event runs; during it, people are added at the door.
  const addDefaultType = state.kind === "ready" && state.eventStage.toUpperCase() !== "LIVE" ? "PRE" : "ONSITE";
  const [addDraft, setAddDraft] = useState<{ name: string; phone: string; company: string; email: string; registrationType: string; answers: AddAnswers }>(
    { name: "", phone: "", company: "", email: "", registrationType: addDefaultType, answers: {} });
  useEffect(() => {
    setAddDraft((draft) => draft.registrationType !== addDefaultType && !draft.name && !draft.phone && !draft.company && !draft.email && !rosterAddHasAnswers(draft.answers)
      ? { ...draft, registrationType: addDefaultType } : draft);
  }, [addDefaultType]);
  async function refreshAddForm() {
    const sequence = ++addFormReadSequence.current;
    setAddFormRead("checking");
    const ok = await load(true);
    if (activeEventRef.current === eventId && addFormReadSequence.current === sequence) {
      setAddFormRead(ok ? "ready" : "failed");
    }
  }

  // 「소속이 있나요?」의 답(소유자 2026-12-30: 상세 창보다 먼저, 이것만 묻는다). null이면 아직 묻는 중이다.
  const [addHasCompany, setAddHasCompany] = useState<boolean | null>(null);
  function openAddDialog() {
    setAddOpen(true);
    if (pendingAddRef.current) return;
    setAddHasCompany(null);
    void refreshAddForm();
  }
  function answerCompany(has: boolean) {
    setAddHasCompany(has);
    if (!has) setAddDraft((draft) => ({ ...draft, company: "" }));
  }
  const addDirty = addDraft.name.trim() !== "" || addDraft.phone.trim() !== "" || addDraft.company.trim() !== "" || addDraft.email.trim() !== "" || rosterAddHasAnswers(addDraft.answers) || addDraft.registrationType !== addDefaultType;
  const [addBusy, setAddBusy] = useState(false);
  const [addUnconfirmed, setAddUnconfirmed] = useState(false);
  const [addError, setAddError] = useState<{ message: string; field: string | null; capacity?: boolean } | null>(null);
  // One command id per distinct registration: a lost response replays the
  // same receipt instead of adding the person twice.
  // `payload` is the exact request the attempt was first sent with (form version
  // and answers included), so a retry replays it even if the form was re-read.
  const pendingAddRef = useRef<{ fingerprint: string; commandId: string; payload: Record<string, unknown> } | null>(null);
  // Same-request retry state: an ambiguous write (network loss, 5xx, 408/425/429, or
  // an unparseable success body) keeps its command id so the retry replays
  // the original request instead of duplicating it. A definitive 4xx clears
  // the id. Failed inputs and selections stay on screen for the retry.
  const [statusRetry, setStatusRetry] = useState<{ person: Person; status: string } | null>(null);
  // Freshness: silent-reload progress, and a silent failure that keeps the
  // ready list (with its selection) instead of replacing it with the failed panel.
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const filtersReadyRef = useRef(false);
  const skipFirstSyncRef = useRef(true);
  // Synchronous same-turn in-flight gate: state flags (savingId/groupBusy/
  // rewardBusy) flip only on re-render, so a double activation in one turn
  // would slip past them. One shared ref is enough — status/group/reward
  // must never overlap. The fingerprint receipt ids are untouched by this.
  const writeBusyRef = useRef(false);
  const bulkBusyRef = useRef(false);
  const pendingStatusRef = useRef<{ fingerprint: string; commandId: string; uncertain: boolean } | null>(null);
  const pendingGroupRef = useRef<GroupAttempt | null>(null);
  const groupExecutionRef = useRef<{ eventId: string; commandId: string } | null>(null);
  const pendingRewardRef = useRef<{ fingerprint: string; commandId: string; target: Person; name: string; method: string; uncertain: boolean } | null>(null);
  // 현장 입장 처리 (2026-11-24): the person just registered at the door, so the success notice can
  // offer 바로 입장 처리. Tied to the notice text: any other notice makes the button go away.
  const [noticeEntry, setNoticeEntry] = useState<{ id: string; notice: string } | null>(null);
  const entry = useOnsiteEntry({
    eventId,
    gate: writeBusyRef,
    onRefresh: () => load(true),
    onDone: (info) => {
      setFailure(null);
      setApprovedHandoffIds(null);
      setNoticeEntry(null);
      setNotice(`${info.name}님을 입장 처리했습니다 · ${info.deskName}`);
    },
  });
  const eventReceipts = useEventReceipts(eventId);
  const externalReceipt = (command: string, ownIds: Array<string | undefined>) => eventReceipts.some((item) => item.command === command && !ownIds.includes(item.commandId));
  const unconfirmedAdd = externalReceipt("participant.create", [pendingAddRef.current?.commandId]);
  // A registration handoff opens the existing form; it never submits or bypasses its read/receipt checks.
  useEffect(() => {
    if (state.kind !== "ready" || unconfirmedAdd || addOpen) return;
    const url = new URL(window.location.href);
    // ?onsite=1 은 입장·퇴장에서, ?add=1 은 「양식 설정 › 한 명씩 추가」에서 온다.
    const handoff = (state.eventStage === "LIVE" && url.searchParams.get("onsite") === "1") || url.searchParams.get("add") === "1";
    // The register address opens the form once per visit; a form closed afterwards stays closed.
    if (!handoff && !(register && !registerOpenedRef.current)) return;
    const trigger = document.querySelector<HTMLButtonElement>('button[aria-label="참가자 추가"]');
    if (!trigger || trigger.disabled) return;
    if (handoff) {
      url.searchParams.delete("onsite");
      url.searchParams.delete("add");
      window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    }
    registerOpenedRef.current = true;
    trigger.click();
  }, [state, unconfirmedAdd, addOpen, register]);

  const unconfirmedStatus = externalReceipt("participant.status", [pendingStatusRef.current?.commandId, pendingBulkRef.current?.commandId]) ||
    externalReceipt("participant.bulk-cancel", []);
  const unconfirmedGroup = externalReceipt("group.assign", [pendingGroupRef.current?.commandId]);
  const unconfirmedReward = externalReceipt("reward.create", [pendingRewardRef.current?.commandId]);
  const unconfirmedUpdate = externalReceipt("participant.update", []);
  const unconfirmedTicket = externalReceipt("ticket.reissue", []) || externalReceipt("ticket.reissue-reviewed", []);
  const unconfirmedExit = externalReceipt("check.reviewed-exit", []);
  // Another screen's unresolved scan blocks only the entry buttons, not the whole roster.
  const unconfirmedEntry = externalReceipt("check.scan", [entry.pending?.commandId]);
  const unconfirmedReconciliation = externalReceipt("check.reconcile", []);
  const unconfirmedCancellationConflict = externalReceipt("participant.resolve-cancellation-conflict", []);
  const unresolvedRosterReceipt = unconfirmedAdd || unconfirmedStatus || unconfirmedGroup || unconfirmedReward || unconfirmedUpdate || unconfirmedTicket || unconfirmedExit || unconfirmedReconciliation || unconfirmedCancellationConflict;
  const previousReceiptScope = useRef({ eventId, pending: false });
  const [receiptNeedsRefresh, setReceiptNeedsRefresh] = useState(false);
  const [receiptRefreshing, setReceiptRefreshing] = useState(false);
  const receiptRefreshLock = receiptNeedsRefresh || (previousReceiptScope.current.eventId === eventId && previousReceiptScope.current.pending && !unresolvedRosterReceipt);
  useEffect(() => {
    if (previousReceiptScope.current.eventId === eventId && previousReceiptScope.current.pending && !unresolvedRosterReceipt) {
      setReceiptNeedsRefresh(true); setReceiptRefreshing(true);
      void load(true).then((ok) => { if (activeEventRef.current === eventId && ok) setReceiptNeedsRefresh(false); }).finally(() => { if (activeEventRef.current === eventId) setReceiptRefreshing(false); });
    }
    previousReceiptScope.current = { eventId, pending: unresolvedRosterReceipt };
    // Reload only when a scoped pointer leaves the shared recovery panel.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId, unresolvedRosterReceipt]);

  // Unsaved dialog work guards navigation (not filters, query or selection):
  // true field diffs versus opening snapshots, plus unsettled or pending
  // writes whose outcome is unconfirmed. Lists themselves are never dirty.
  const groupDiffers = groupDialogOpen && (groupDraft !== "" || Boolean(groupNew?.trim()));
  const rewardDiffers = rewardDraft.trim() !== "";
  useConsoleDraftGuard(
    addDirty ||
      addUnconfirmed ||
      groupDiffers ||
      groupConflict !== null ||
      rewardDiffers ||
      bulkRetry !== null ||
      bulkBusy ||
      pendingStatusRef.current !== null ||
      pendingGroupRef.current !== null ||
      pendingRewardRef.current !== null ||
      writeBusyRef.current,
    addUnconfirmed ? "참가자 등록 결과가 아직 확인되지 않았습니다. 화면을 벗어나면 같은 요청으로 다시 확인할 수 없습니다." : bulkRetry ? "승인 결과가 아직 확인되지 않았습니다. 화면을 벗어나면 같은 요청으로 다시 확인할 수 없습니다." : "작성 중인 참가자·그룹·경품 내용이 사라질 수 있습니다."
  );

  // Filters init from the URL (status allowlisted; group/query raw) and sync
  // back bidirectionally. Sync uses native history.replaceState — never
  // router navigation — so typing in the search box cannot trigger a route
  // refresh or refetch. Unrelated params are preserved; back/forward restores
  // the view through popstate without touching the selection.
  useEffect(() => {
    activeEventRef.current = eventId;
    try {
      const initial = readRosterFilters(window.location.search);
      setStatusFilter(initial.status);
      setGroupFilter(initial.group);
      setQuery(initial.query);
      setAttendanceFilter(initial.attendance);
      setTicketFilter(initial.ticket);
      setByCompany(initial.byCompany);
      // 필터가 담긴 링크로 들어와도 겹침 카드는 열지 않는다(목록을 가리지 않는다). 좁아진
      // 이유는 「필터 · N개 적용 중」 알약이 적용된 값과 함께 보여 준다.
    } catch {
      // Keep the unfiltered list.
    }
    // Event switch resets explicit local workspace state (never a key
    // remount on metadata): stale dialogs, retries and banners from the
    // previous event must not leak into this one. Filters come from the URL.
    setSelectedIds([]);
    setEditTargetId(null);
    setTicketTarget(null);
    setEraseTarget(null);
    setCancellationConflictTarget(null);
    setBulkCancelTargets(null);
    setReceiptNeedsRefresh(false);
    setReceiptRefreshing(false);
    setGroupDialogOpen(false);
    setGroupDraft("");
    setGroupNew(null);
    groupPeopleRef.current = null;
    groupReadRef.current?.abort(); groupReadRef.current = null;
    groupConflictRef.current = null; setGroupConflict(null);
    setGroupError(null);
    setRewardTarget(null);
    setRewardError(null);
    setStatusRetry(null);
    setBulkRetry(null);
    pendingBulkRef.current = null;
    pendingStatusRef.current = null;
    if (groupExecutionRef.current) { groupExecutionRef.current = null; writeBusyRef.current = false; setGroupBusy(false); }
    pendingGroupRef.current = null;
    pendingRewardRef.current = null;
    setGroupUncertain(false);
    setRewardUncertain(false);
    setNotice(null);
    setNoticeEntry(null);
    setFailure(null);
    setRefreshError(null);
    setRosterUnavailable(false);
    setWantedExport(null);
    rosterUnavailableRef.current = false;
    rosterReadingRef.current = false;
    rosterGenerationRef.current += 1;
    setRefreshing(false);
    setApprovedHandoffIds(null);
    setPage(1);
    setNameSort("original");
    setCompanyOpen({});
    // Scrub invalid allowlisted values so the URL never contradicts the
    // unfiltered view; unrelated params are preserved.
    try {
      const params = new URLSearchParams(window.location.search);
      const rawStatus = params.get("status") ?? "";
      if (rawStatus && !(STATUSES as readonly string[]).includes(rawStatus)) {
        params.delete("status");
      }
      const rawAttendance = params.get("attendance") ?? "";
      if (rawAttendance && !(ATTENDANCE as readonly string[]).includes(rawAttendance)) {
        params.delete("attendance");
      }
      const scrubbed = params.toString();
      const current = new URLSearchParams(window.location.search).toString();
      if (scrubbed !== current) {
        window.history.replaceState(
          null,
          "",
          `${window.location.pathname}${scrubbed ? `?${scrubbed}` : ""}${window.location.hash}`
        );
      }
    } catch {
      // Filtering still works; only the shareable URL keeps the stale value.
    }
    const onPopState = () => {
      try {
        const next = readRosterFilters(window.location.search);
        setStatusFilter(next.status);
        setGroupFilter(next.group);
        setQuery(next.query);
        setAttendanceFilter(next.attendance);
        setTicketFilter(next.ticket);
        setByCompany(next.byCompany);
      } catch {
        // Keep the current view.
      }
    };
    window.addEventListener("popstate", onPopState);
    filtersReadyRef.current = true;
    return () => {
      window.removeEventListener("popstate", onPopState);
      if (activeEventRef.current === eventId) activeEventRef.current = "";
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId]);

  useEffect(() => {
    if (!filtersReadyRef.current) return;
    // Skip the mount pass: the init effect above owns the first read, so the
    // sync must not strip a shared URL before that state lands.
    if (skipFirstSyncRef.current) {
      skipFirstSyncRef.current = false;
      return;
    }
    try {
      const params = new URLSearchParams(window.location.search);
      if (statusFilter) params.set("status", statusFilter);
      else params.delete("status");
      if (groupFilter) params.set("group", groupFilter);
      else params.delete("group");
      if (attendanceFilter) params.set("attendance", attendanceFilter);
      else params.delete("attendance");
      if (ticketFilter) params.set("ticket", ticketFilter);
      else params.delete("ticket");
      if (byCompany) params.set("view", "company");
      else params.delete("view");
      if (query.trim()) params.set("query", query.trim());
      else {
        params.delete("query");
        params.delete("q");
      }
      const next = params.toString();
      const current = new URLSearchParams(window.location.search).toString();
      if (next !== current) {
        window.history.replaceState(
          null,
          "",
          `${window.location.pathname}${next ? `?${next}` : ""}${window.location.hash}`
        );
      }
    } catch {
      // Filtering still works; only shareable URLs lose the sync.
    }
  }, [statusFilter, groupFilter, attendanceFilter, ticketFilter, query, byCompany]);

  // Any filter or search change restarts at the first page; the checkbox
  // selection (including hidden and other-page rows) is untouched.
  useEffect(() => {
    setPage(1);
  }, [query, statusFilter, groupFilter, attendanceFilter, ticketFilter, byCompany]);

  async function load(silent = false): Promise<boolean> {
    const selectedEvent = eventId;
    const readId = ++rosterReadIdRef.current;
    const isCurrent = () => activeEventRef.current === selectedEvent && rosterReadIdRef.current === readId;
    const keepReady = silent && state.kind === "ready";
    if (!silent) { setState({ kind: "loading" }); setRefreshing(false); rosterReadingRef.current = false; }
    if (keepReady) {
      setRefreshing(true);
      // An export started during a refresh must not use the previous read: it waits for this one (wantedExport).
      rosterGenerationRef.current += 1;
      rosterUnavailableRef.current = true;
      rosterReadingRef.current = true;
    }
    try {
      const [meRes, bootRes] = await Promise.all([
        consoleFetch("/api/auth/me", { cache: "no-store" }),
        consoleFetch(`/api/events/${encodeURIComponent(eventId)}/bootstrap`, { cache: "no-store" }),
      ]);
      if (!isCurrent()) return false;
      if (meRes.status === 401 || bootRes.status === 401) {
        router.push(
          loginHrefForLocation(window.location.pathname, window.location.search)
        );
        return false;
      }
      const me = (await meRes.json().catch(() => null)) as {
        user?: { id?: unknown; role?: unknown } | null;
      } | null;
      const boot = (await bootRes.json().catch(() => null)) as {
        state?: {
          events?: unknown;
          clients?: unknown;
          workspaces?: Record<string, Record<string, unknown>>;
          memberships?: unknown;
        } | null;
      } | null;
      if (!isCurrent()) return false;
      const bootstrap = boot?.state;
      if (!meRes.ok || !bootRes.ok || !me?.user || !bootstrap) {
        if (keepReady) {
          setRosterUnavailable(true);
          setRefreshError("최신 명단을 불러오지 못해 조금 전 명단을 보여 주고 있습니다. 내려받기는 다시 불러온 뒤에 할 수 있습니다.");
          return false;
        }
        // A scoped 403/404 means the event is outside this identity's
        // readable scope (revoked assignment, wrong org), not a transient
        // failure. The reason travels with the state so the panel offers the
        // event list instead of a retry that cannot succeed.
        const gone = bootRes.status === 404 || bootRes.status === 403;
        setState(gone
          ? { kind: "failed", message: "행사를 찾을 수 없거나 접근 권한이 없습니다.", reason: bootRes.status === 404 ? "notFound" : "forbidden" }
          : { kind: "failed", message: "참가자 목록을 불러오지 못했습니다.", reason: "error" });
        return false;
      }
      const role = typeof me.user.role === "string" ? me.user.role : "";
      const myId = typeof me.user.id === "string" ? me.user.id : "";
      // Raw membership grants ride along untouched: the render gates below
      // re-check them per command (명단 vs 결과), mirroring the server's
      // single event-permissions map. Omitted write reads as full access,
      // an explicit [] as read-only — never invented here.
      const memberships: Membership[] = Array.isArray(bootstrap.memberships)
        ? bootstrap.memberships.flatMap((item) => {
            if (typeof item !== "object" || item === null) return [];
            const membership = item as Record<string, unknown>;
            if (typeof membership.accountId !== "string") return [];
            if (typeof membership.eventId !== "string") return [];
            return [{ accountId: membership.accountId, eventId: membership.eventId, write: membership.write }];
          })
        : [];
      const event = Array.isArray(bootstrap.events)
        ? bootstrap.events.find(
            (item): item is Record<string, unknown> =>
              typeof item === "object" &&
              item !== null &&
              (item as Record<string, unknown>).id === eventId
          )
        : undefined;
      if (!event || !bootstrap.workspaces?.[eventId]) {
        setState({ kind: "failed", message: "행사를 찾을 수 없거나 접근 권한이 없습니다.", reason: "forbidden" });
        return false;
      }
      const eventSlug = typeof event.slug === "string" ? event.slug : "";
      const workspace = (bootstrap.workspaces?.[eventId] ?? {}) as Record<string, unknown>;
      const participants = workspace.participants;
      const availability = typeof workspace.reportSourceAvailability === "object" && workspace.reportSourceAvailability !== null && !Array.isArray(workspace.reportSourceAvailability)
        ? workspace.reportSourceAvailability as Record<string, unknown> : {};
      const participantCount = workspace.rosterExportParticipantCount;
      const participantCountKnown = typeof participantCount === "number" && Number.isSafeInteger(participantCount) && participantCount >= 0;
      const ids = new Set<string>();
      const rosterAvailable = (role === "STAFF" ? workspace.participantsAvailable === true : availability.participants === true) &&
        Array.isArray(participants) && (!participantCountKnown || participantCount === participants.length) && participants.every((person) => {
          if (typeof person !== "object" || person === null || Array.isArray(person)) return false;
          const id = (person as Record<string, unknown>).id;
          if (typeof id !== "string" || !id.trim() || id !== id.trim() || ids.has(id)) return false;
          ids.add(id);
          return true;
        });
      if (!rosterAvailable) {
        rosterGenerationRef.current += 1;
        rosterUnavailableRef.current = true;
        setRosterUnavailable(true);
        if (keepReady) {
          setRefreshError("참가자 명단을 확인할 수 없어 이전에 확인한 목록을 표시합니다. 내려받기는 최신 명단 확인 후 이용할 수 있습니다. 다시 시도해도 계속되면 조직 관리자에게 문의하세요.");
          return false;
        }
        setState({ kind: "failed", message: "참가자 명단을 완전히 확인할 수 없습니다. 다시 시도해도 계속되면 조직 관리자에게 문의하세요." });
        setRefreshError(null);
        return false;
      }
      const groups = Array.isArray(workspace.groups)
        ? workspace.groups.filter((value): value is string => typeof value === "string")
        : [];
      const consentNotices = Array.isArray(workspace.consentNotices) ? workspace.consentNotices : [];
      const people: Person[] = Array.isArray(participants)
        ? participants.flatMap((item) => {
            if (typeof item !== "object" || item === null) return [];
            const person = item as Record<string, unknown>;
            if (typeof person.id !== "string" || !person.id) return [];
            const consent = typeof person.consent === "object" && person.consent !== null && !Array.isArray(person.consent)
              ? person.consent as Record<string, unknown> : null;
            const consentVersion = typeof consent?.version === "number" && Number.isSafeInteger(consent.version) && consent.version > 0
              ? consent.version : null;
            const matchingNotices = typeof consent?.noticeId === "string" && consent.noticeId && consentVersion !== null
              ? consentNotices.filter((entry) => typeof entry === "object" && entry !== null && !Array.isArray(entry) &&
                  (entry as Record<string, unknown>).id === consent.noticeId && (entry as Record<string, unknown>).version === consentVersion)
              : [];
            const notice = matchingNotices.length === 1 ? matchingNotices[0] as Record<string, unknown> : null;
            return [{
              id: person.id,
              name: typeof person.name === "string" ? person.name : "",
              ticketRevision: typeof person.ticketRevision === "number" && Number.isSafeInteger(person.ticketRevision) && person.ticketRevision >= 0
                ? person.ticketRevision : 0,
              ticketReview: ticketReviewValue(person.ticketReview),
              cancellationConflictReview: typeof person.cancellationConflictReview === "string" && /^[a-f0-9]{64}$/.test(person.cancellationConflictReview) ? person.cancellationConflictReview : null,
              ticketNeedsExplicitReissue: person.ticketNeedsExplicitReissue === true,
              erased: person.erased === true,
              status: typeof person.status === "string" ? person.status : "",
              paymentStatus:
                typeof person.paymentStatus === "string" ? person.paymentStatus : "",
              phone: typeof person.phone === "string" ? person.phone : "",
              company: typeof person.company === "string" ? person.company : "",
              email: typeof person.email === "string" ? person.email : "",
              group: typeof person.group === "string" && person.group.trim() ? person.group : "일반",
              inside: person.inside === true,
              everIn: person.everIn === true,
              presenceUnknown: (person.attendanceReview === true && person.inside !== true) || typeof person.inside !== "boolean" ||
                (person.inside !== true && Object.hasOwn(person, "everIn") && typeof person.everIn !== "boolean"),
              attendanceReview: attendanceNeedsReview(person),
              answers: exportAnswers(person.answers),
              consent: consent ? {
                version: consentVersion,
                at: typeof consent.at === "string" ? consent.at : "",
                noticeText: typeof notice?.text === "string" && notice.text ? notice.text : null,
              } : null,
            }];
          })
        : [];
      const fieldsComplete = workspace.rosterExportFieldsAvailable === true && exportFieldsComplete(workspace.publishedFields) &&
        Array.isArray(workspace.publishedFields) && workspace.rosterExportFieldCount === workspace.publishedFields.length;
      const publishedFields = fieldsComplete ? exportFields(workspace.publishedFields) : [];
      const exportIssue = !fieldsComplete ? "fields" : !participantCountKnown ? "roster" : participants.every((person) => exportParticipantComplete(person, publishedFields)) ? null : "answers";
      const addForm = readRosterAddForm(workspace);
      if (!pendingAddRef.current && addForm.kind === "ready") {
        const previous = addFormBasis.current?.eventId === selectedEvent ? addFormBasis.current.form : undefined;
        addFormBasis.current = { eventId: selectedEvent, form: addForm };
        setAddDraft((draft) => rosterAddHasAnswers(draft.answers)
          ? { ...draft, answers: reconcileRosterAddAnswers(previous, addForm, draft.answers) } : draft);
      }
      setState({
        kind: "ready",
        eventName:
          event && typeof event.name === "string" ? event.name : eventId,
        // Stage mirrors the server write gates: participant.* commands stop
        // at ENDED/ARCHIVED, domain commands (group.assign, reward.*) at
        // ARCHIVED. The UI hides what the server would reject; reads,
        // exports and CSV stay available on every stage.
        eventStage: typeof event?.stage === "string" ? event.stage : "",
        eventSlug,
        intakeOpen: workspace.registrationOpen === true && ["READY", "LIVE"].includes(typeof event?.stage === "string" ? event.stage.toUpperCase() : ""),
        people,
        publishedFields,
        addForm,
        addFormAhead: rosterAddFormAhead(workspace),
        exportIssue,
        groups,
        role,
        userId: myId,
        memberships,
        personRewards: Array.isArray(workspace.rewards) ? readPersonRewards(workspace.rewards) : null,
        entryDesks: readEntryDesks(workspace),
        entryRecords: readEntryRecords(workspace),
        confirmText: sendsConfirmText(workspace),
      });
      rosterGenerationRef.current += 1;
      rosterUnavailableRef.current = false;
      setRosterUnavailable(false);
      setRefreshError(null);
      // Drop selections for people who no longer exist; selections for
      // filtered-out people stay so they survive filter changes.
      const known = new Set(people.map((person) => person.id));
      setSelectedIds((current) => current.filter((id) => known.has(id)));
      return true;
    } catch {
      if (!isCurrent()) return false;
      if (keepReady) {
        setRosterUnavailable(true);
        setRefreshError("최신 명단을 불러오지 못해 조금 전 명단을 보여 주고 있습니다. 내려받기는 다시 불러온 뒤에 할 수 있습니다.");
        return false;
      }
      setState({ kind: "failed", message: "연결하지 못했습니다. 다시 시도하세요." });
      return false;
    } finally {
      if (isCurrent()) { rosterReadingRef.current = false; setRefreshing(false); }
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId]);

  // Focus/tab-visible/successful-write freshness: re-read only when there is
  // no unsaved work on screen. Dialog drafts (add/group/reward), an
  // in-flight or ambiguous write, and a pending status retry all block the
  // reload so focus never drops input or hides the retry. Query, filters and
  // selection survive the silent reload by design (load never touches them).
  // Re-subscribed every render so the guard closure stays fresh.
  const refreshIfIdleRef = useRef<(poll: boolean) => void>(() => undefined);
  useEffect(() => {
    const refreshIfIdle = (poll: boolean) => {
      if (poll && refreshing) return;
      if (writeBusyRef.current || pendingStatusRef.current || pendingBulkRef.current) return;
      if (groupBusy || addBusy || rewardBusy || bulkBusy) return;
      if (statusRetry) return;
      if (groupDialogOpen || addOpen || rewardTarget || editTargetId || bulkCancelTargets || ticketTarget || eraseTarget || cancellationConflictTarget || cancelConfirm) return;
      void load(true);
    };
    refreshIfIdleRef.current = refreshIfIdle;
    return subscribeConsoleFreshness(() => refreshIfIdle(false));
  });
  // Someone admitted, approved or edited on another device shows here within a second or two, under the same guard.
  useLiveReload(eventId, () => refreshIfIdleRef.current(true), { held: refreshing });
  // 누른 내보내기를 최신 명단으로 만든다. 다시 읽는 중이면 끝난 뒤에 다시 온다(읽기가 끝나면 화면이 새로 그려진다).
  useEffect(() => {
    if (!wantedExport || exporting || rosterReadingRef.current) return;
    setWantedExport(null);
    if (wantedExport === "csv") exportCsv();
    else void exportXlsx();
  });
  // 진행 중 명단 자동 갱신 (UX 개선 10호, owner 2026-11-29): while the event is live and this tab is visible, the roster
  // re-reads every 15 seconds under the same guard, so someone admitted on another device leaves 미입장 by itself.
  const rosterLive = state.kind === "ready" && state.eventStage.toUpperCase() === "LIVE";
  useEffect(() => {
    if (!rosterLive) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") refreshIfIdleRef.current(true);
    }, 15000);
    return () => window.clearInterval(timer);
  }, [rosterLive]);

  // Manual refresh keeps the same silent contract as the focus reload: the
  // ready list and its selection stay until the new read lands.
  async function refreshQuietly() {
    if (refreshing) return;
    if (state.kind !== "ready") {
      await load();
      return;
    }
    await load(true);
  }

  async function approveSelected(retry = false, sourceStatus: "PENDING" | "WAITLIST" = "PENDING") {
    if (bulkBusyRef.current || writeBusyRef.current) return;
    if (unconfirmedStatus) { setFailure("이전 참가자 상태 변경을 먼저 서버에서 확인하세요."); return; }
    if (!retry && pendingStatusRef.current?.uncertain) { setFailure("이전 참가자 상태 변경을 먼저 확인하세요."); return; }
    const hadUncertainAttempt = retry && pendingBulkRef.current !== null && bulkRetry !== null;
    let attempt = retry ? pendingBulkRef.current : null;
    if (!retry) {
      // Never replace an unresolved receipt with a new selection. Its retry
      // stays available separately until the server confirms the outcome.
      if (pendingBulkRef.current) return;
      const ids = effectiveSelection.filter((id) => {
        const person = state.kind === "ready" ? state.people.find((item) => item.id === id) : undefined;
        return person && person.status === sourceStatus && person.ticketReview !== "cancelled";
      });
      if (!ids.length) {
        setNotice(sourceStatus === "WAITLIST" ? "선택한 참가자 중 대기 명단에 있는 사람이 없습니다." : "선택한 참가자 중 승인 대기 중인 사람이 없습니다.");
        return;
      }
      const names = ids.map((id) => state.kind === "ready" ? state.people.find((person) => person.id === id)?.name ?? "" : "");
      const reissueNames = ids.flatMap((id) => {
        const person = state.kind === "ready" ? state.people.find((item) => item.id === id) : undefined;
        return person?.ticketNeedsExplicitReissue ? [person.name] : [];
      });
      attempt = { commandId: randomCommandId(), ids, names, reissueNames, sourceStatus };
      pendingBulkRef.current = attempt;
    }
    if (!attempt) return;
    const { ids } = attempt;
    setApprovedHandoffIds(null);
    writeBusyRef.current = true;
    bulkBusyRef.current = true;
    setBulkBusy(true);
    setNotice(null);
    setFailure(null);
    try {
      const res = await consoleFetch(
        `/api/events/${encodeURIComponent(eventId)}/commands`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            commandId: attempt.commandId,
            command: "participant.status",
            payload: { ids, status: "APPROVED", expectedStatus: attempt.sourceStatus },
          }),
        }
      );
      const data = await res.json().catch(() => null) as { error?: unknown; code?: unknown; participants?: unknown[] } | null;
      if (!res.ok) {
        const message = typeof data?.error === "string" ? data.error : "승인 결과를 확인하지 못했습니다.";
        if (res.status === 409 && ["PARTICIPANT_STATUS_CHANGED", "TICKET_STATUS_CONFLICT"].includes(String(data?.code))) {
          pendingBulkRef.current = null;
          setBulkRetry(null);
          abandonOperatorAttempt(attempt.commandId);
          forgetOperatorReceipt(attempt.commandId);
          setFailure(message);
          await load(true);
        } else if (isDefinitiveClientError(res.status) && !hadUncertainAttempt) {
          pendingBulkRef.current = null;
          setBulkRetry(null);
          setFailure(message);
          if (data?.code === "CAPACITY_FULL") setCapacityFailure(message);
        } else {
          setBulkRetry({ attempt, message });
        }
        return;
      }
      if (!Array.isArray(data?.participants) || data.participants.length !== ids.length ||
          !ids.every((id) => data.participants!.some((entry) => participantRecordMatches(entry, id, "APPROVED")))) {
        setBulkRetry({ attempt, message: "응답을 확인하지 못했습니다." });
        return;
      }
      pendingBulkRef.current = null;
      setBulkRetry(null);
      // Proven success only: failures and lost responses return above, so
      // the follow-up link below always names exactly this approval.
      setApprovedHandoffIds(ids);
      const applied = ids.length;
      // Name who was approved: a count alone cannot be checked against the
      // list the operator is looking at.
      const approvedNames = attempt.names.filter((name) => name.trim().length > 0);
      const nameSummary = approvedNames.length
        ? ` ${approvedNames.slice(0, 3).join(", ")}${approvedNames.length > 3 ? ` 외 ${many(approvedNames.length - 3, "명")}` : ""}.`
        : "";
      // A pending-only filter would hide the people just approved, so the
      // result must be visible in the list the operator is looking at.
      if (statusFilter === attempt.sourceStatus) setStatusFilter("");
      const reissueNotice = attempt.reissueNames.length ? ` 이 가운데 ${many(attempt.reissueNames.length, "명")}은 예전 티켓을 쓸 수 없으니 새 티켓을 발급해 전달해 주세요.` : "";
      const resultMessage = attempt.sourceStatus === "WAITLIST" ? `대기 명단 ${applied}명의 참가를 확정했습니다.` : `${applied}명의 참가를 승인했습니다.`;
      setNotice(`${resultMessage}${nameSummary}${reissueNotice}`);
      // A selection made after the uncertain request belongs to the next
      // task and must not disappear when the earlier receipt is resolved.
      setSelectedIds((current) => current.filter((id) => !ids.includes(id)));
      await load(true);
    } catch {
      setBulkRetry({ attempt, message: "연결하지 못했습니다." });
    } finally {
      writeBusyRef.current = false;
      bulkBusyRef.current = false;
      setBulkBusy(false);
    }
  }

  async function createParticipant() {
    if (addBusy || writeBusyRef.current || unconfirmedAdd) return;
    const name = addDraft.name.trim();
    const phone = addDraft.phone.trim();
    if (!name || !phone) {
      setAddError({ message: "이름과 연락처를 입력하세요.", field: !name ? "name" : "phone" });
      return;
    }
    const fingerprint = JSON.stringify([
      "participant.create",
      eventId,
      name,
      phone,
      addDraft.company.trim(),
      addDraft.email.trim(),
      addDraft.registrationType,
      Object.entries(addDraft.answers)
        .filter(([, value]) => value === true || (typeof value === "string" && value.trim() !== ""))
        .map(([id, value]) => [id, typeof value === "string" ? value.trim() : value])
        .sort(([a], [b]) => (String(a) < String(b) ? -1 : 1)),
    ]);
    if (pendingAddRef.current && pendingAddRef.current.fingerprint !== fingerprint) {
      setAddUnconfirmed(true);
      setAddError({ message: "등록 결과를 먼저 같은 요청으로 다시 확인하세요.", field: null });
      return;
    }
    let attempt = pendingAddRef.current?.fingerprint === fingerprint ? pendingAddRef.current : null;
    if (!attempt) {
      // A new attempt freezes the published form version and the answers it was reviewed with.
      const form = state.kind === "ready" ? state.addForm : null;
      if (addFormRead !== "ready" || refreshing || !form || form.kind !== "ready") {
        setAddError({ message: "신청 항목을 확인한 뒤 등록하세요.", field: null });
        return;
      }
      const missing = rosterAddMissing(form, { ...addDraft, hasCompany: addHasCompany === true });
      if (missing) {
        setAddError({ message: `${missing.label} 항목을 입력하세요.`, field: missing.id });
        return;
      }
      attempt = {
        fingerprint,
        commandId: randomCommandId(),
        payload: {
          name,
          phone,
          company: addDraft.company.trim(),
          email: addDraft.email.trim(),
          registrationType: addDraft.registrationType,
          expectedPublishedVersion: form.version,
          answers: rosterAddAnswerPayload(form, addDraft.answers),
        },
      };
    }
    pendingAddRef.current = attempt;
    writeBusyRef.current = true;
    setAddBusy(true);
    setAddError(null);
    try {
      const res = await consoleFetch(
        `/api/events/${encodeURIComponent(eventId)}/commands`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            commandId: attempt.commandId,
            command: "participant.create",
            payload: attempt.payload,
          }),
        }
      );
      const data = await res.json().catch(() => null) as {
        error?: unknown;
        field?: unknown;
        participant?: { id?: unknown; name?: unknown; phone?: unknown };
      } | null;
      if (res.status === 409 && (data as { code?: unknown } | null)?.code === "PARTICIPANT_FORM_CHANGED") {
        // The server answers a committed command id from its receipt before it checks the form
        // version, so this refusal proves the id never wrote anything: drop it, keep the typed
        // values, and re-read the published form for the next attempt.
        abandonOperatorAttempt(attempt.commandId);
        forgetOperatorReceipt(attempt.commandId);
        pendingAddRef.current = null;
        setAddUnconfirmed(false);
        setAddError({ message: typeof data?.error === "string" ? data.error : "신청 양식이 변경되었습니다. 최신 항목을 확인한 뒤 다시 등록하세요.", field: null });
        await refreshAddForm();
        return;
      }
      if (!res.ok) {
        // Ambiguous outcomes (the server may have applied the create before
        // the response was lost) keep the frozen id so the retry replays the
        // same receipt instead of duplicating the person. A definitive
        // rejection clears a first attempt only; it cannot settle an older
        // ambiguous one. The same submit button retries either way.
        const ambiguous = res.status >= 500 || [408, 425, 429].includes(res.status);
        // Once an earlier attempt may have committed, a later 4xx (for
        // example throttling) says nothing about that earlier outcome.
        const stillUnconfirmed = addUnconfirmed || ambiguous;
        if (!stillUnconfirmed) pendingAddRef.current = null;
        setAddUnconfirmed(stillUnconfirmed);
        setAddError({
          message: stillUnconfirmed
            ? "응답을 확인하지 못했습니다. 같은 내용으로 다시 시도하세요."
            : typeof data?.error === "string" ? data.error : "참가자를 추가하지 못했습니다.",
          field: typeof data?.field === "string" ? data.field : null,
          capacity: !stillUnconfirmed && (data as { code?: unknown } | null)?.code === "CAPACITY_FULL",
        });
        return;
      }
      if (!data || typeof data.participant?.id !== "string" || !data.participant.id ||
          data.participant.name !== name || data.participant.phone !== phone.replace(/\D/g, "")) {
        setAddUnconfirmed(true);
        setAddError({ message: "응답을 확인하지 못했습니다. 같은 내용으로 다시 시도하세요.", field: null });
        return;
      }
      pendingAddRef.current = null;
      setAddUnconfirmed(false);
      const addedId = data.participant.id;
      const addedOnsite = addDraft.registrationType === "ONSITE" && state.kind === "ready" && state.eventStage.toUpperCase() === "LIVE" &&
        (data.participant as { status?: unknown }).status === "APPROVED";
      const added = typeof data?.participant?.name === "string" ? data.participant.name : name;
      // Over capacity at an approval event the person lands on the waitlist, not the roster.
      const waitlisted = (data.participant as { status?: unknown }).status === "WAITLIST";
      setAddDraft({ name: "", phone: "", company: "", email: "", registrationType: addDefaultType, answers: {} });
      setAddOpen(false);
      setApprovedHandoffIds(null);
      setNotice(`${added}님을 등록했습니다.${waitlisted ? " 정원이 차 있어 대기 명단에 넣었습니다. 승인 전에는 입장할 수 없습니다." : ""}`);
      setNoticeEntry(addedOnsite ? { id: addedId, notice: `${added}님을 등록했습니다.` } : null);
      await load(true);
    } catch {
      if (pendingAddRef.current) {
        setAddUnconfirmed(true);
        setAddError({ message: "연결하지 못했습니다. 같은 내용으로 다시 시도하세요.", field: null });
      } else {
        setFailure("참가자는 등록됐습니다. 명단에는 잠시 뒤 나타납니다.");
      }
    } finally {
      writeBusyRef.current = false;
      setAddBusy(false);
    }
  }

  function copyRegistrationLink() {
    if (state.kind !== "ready" || !state.eventSlug) return;
    const link = registerUrl(publicBase ?? window.location.origin, state.eventSlug);
    const copyFailed = () => { setNotice(null); setFailure("링크를 복사하지 못했습니다. 주소창에서 직접 복사해 주세요."); };
    // No clipboard API (plain-http venue LAN, older tablets): say so instead of staying silent.
    if (typeof navigator.clipboard?.writeText !== "function") { copyFailed(); return; }
    void navigator.clipboard
      .writeText(link)
      .then(() => setNotice("참가 신청 링크를 복사했습니다."))
      .catch(copyFailed);
  }

  function changeStatus(person: Person, status: string) {
    if (writeBusyRef.current || savingId || status === person.status) return;
    // Every status change asks first (owner 2026-12-22); cancellation keeps its own text because it voids the ticket.
    if (status === "CANCELLED") {
      setCancelConfirm({ id: person.id, name: person.name });
      return;
    }
    const { question, sub, yes } = statusAsk(person.name, person.status, status);
    confirmAction.ask({
      question,
      summary: [sub, status === "APPROVED" && state.kind === "ready" && state.confirmText ? CONFIRM_TEXT_NOTE : "",
        status === "APPROVED" && person.ticketNeedsExplicitReissue ? "예전 티켓은 쓸 수 없어, 승인한 뒤 새 티켓을 발급해야 합니다." : ""].filter(Boolean).join(" "),
      confirmLabel: yes,
      run: () => { void applyStatus(person, status); },
    });
  }

  async function applyStatus(person: Person, status: string) {
    if (writeBusyRef.current || savingId) return;
    setStatusFeedbackId(person.id);
    if (unconfirmedStatus) { setFailure("이전 참가자 상태 변경을 먼저 서버에서 확인하세요."); return; }
    if (pendingBulkRef.current) { setFailure("이전 일괄 승인 결과를 먼저 확인하세요."); return; }
    const fingerprint = JSON.stringify(["participant.status", eventId, person.id, person.status, status]);
    if (pendingStatusRef.current?.uncertain && pendingStatusRef.current.fingerprint !== fingerprint) {
      setFailure("이전 참가자 상태 변경 결과를 먼저 확인하세요.");
      return;
    }
    writeBusyRef.current = true;
    setSavingId(person.id);
    setNotice(null);
    setFailure(null);
    // One command id per distinct status change: an ambiguous failure keeps
    // the id so the retry below replays the same request (the server receipt
    // replays the original result instead of applying twice).
    const attempt = pendingStatusRef.current?.fingerprint === fingerprint
      ? pendingStatusRef.current
      : { fingerprint, commandId: randomCommandId(), uncertain: false };
    pendingStatusRef.current = attempt;
    try {
      const res = await consoleFetch(
        `/api/events/${encodeURIComponent(eventId)}/commands`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            commandId: attempt.commandId,
            command: "participant.status",
            payload: { id: person.id, status, expectedStatus: person.status },
          }),
        }
      );
      const data = (await res.json().catch(() => null)) as {
        error?: unknown;
        code?: unknown;
        participants?: unknown;
      } | null;
      if (!res.ok) {
        const serverMessage = typeof data?.error === "string" ? data.error : "변경하지 못했습니다.";
        if (res.status === 409 && ["PARTICIPANT_STATUS_CHANGED", "PARTICIPANT_INSIDE", "PARTICIPANT_PRESENCE_UNKNOWN", "TICKET_STATUS_CONFLICT"].includes(String(data?.code))) {
          pendingStatusRef.current = null;
          setStatusRetry(null);
          abandonOperatorAttempt(attempt.commandId);
          forgetOperatorReceipt(attempt.commandId);
          setFailure(serverMessage);
          await load(true);
        } else if (isDefinitiveClientError(res.status) && !attempt.uncertain) {
          pendingStatusRef.current = null;
          setStatusRetry(null);
          setFailure(serverMessage);
          if (data?.code === "CAPACITY_FULL") setCapacityFailure(serverMessage);
        } else {
          attempt.uncertain = true;
          setStatusRetry({ person, status });
          setFailure(`${serverMessage} 다시 시도해도 두 번 처리되지 않습니다.`);
        }
        return;
      }
      if (!Array.isArray(data?.participants) || !data.participants.some((entry) => participantRecordMatches(entry, person.id, status))) {
        // 2xx without this person's updated record: the write may have
        // landed. Keep the id so the retry replays instead of duplicating.
        attempt.uncertain = true;
        setStatusRetry({ person, status });
        setFailure("응답을 확인하지 못했습니다. 다시 시도해도 두 번 처리되지 않습니다.");
        return;
      }
      pendingStatusRef.current = null;
      setStatusRetry(null);
      setStatusFeedbackId(null);
      setApprovedHandoffIds(null);
      setNotice(`${statusDone(person.name, person.status, status)}${status === "APPROVED" && person.ticketNeedsExplicitReissue ? " 예전 티켓은 쓸 수 없으니 새 티켓을 발급해 전달해 주세요." : ""}`);
      await load(true);
    } catch {
      attempt.uncertain = true;
      setStatusRetry({ person, status });
      setFailure("연결하지 못했습니다. 다시 시도해도 두 번 처리되지 않습니다.");
    } finally {
      writeBusyRef.current = false;
      setSavingId(null);
    }
  }

  function closeAdd(): void {
    if (addBusy) return;
    setAddOpen(false);
    setAddError(null);
  }

  // 상세 창에서 연 다른 창이 닫히면 상세 창의 첫 제목으로 돌아온다(줄의 ⋯에서 열었으면 상세 창이 없어 아무 일도 없다).
  function focusInspectorHeading(): void {
    window.requestAnimationFrame(() => inspectorHeadingRef.current?.focus({ preventScroll: true }));
  }

  function closeGroupDialog(): void {
    setGroupDialogOpen(false);
    groupPeopleRef.current = null;
    groupReadRef.current?.abort(); groupReadRef.current = null;
    groupConflictRef.current = null; setGroupConflict(null);
  }

  function closeRewardDialog(): void {
    // Leaving drops the typed name; a request whose outcome is unknown keeps its own copy (pendingRewardRef).
    if (!pendingRewardRef.current) { setRewardDraft(""); setRewardError(null); }
    setRewardTarget(null);
  }

  if (state.kind === "loading") {
    return (
      <ConsolePage pageId={listPageId} eventId={eventId} >
        <ConsoleStatePanel
          kind="loading" shape="list"
          message="참가자 목록을 불러오고 있습니다."
        />
      </ConsolePage>
    );
  }
  if (state.kind === "failed") {
    return (
      <ConsolePage pageId={listPageId} eventId={eventId} >
        {/* ConsoleStatePanel dispatches eventouch:shell-reload and renders 다시 불러오기. */}
        <ConsoleStatePanel
          kind="failed"
          message={state.message}
          reason={state.reason}
          onRetry={() => { void load(); }}
        />
      </ConsolePage>
    );
  }
  // A duplicate-contact refusal names who already holds the number, so the operator
  // can open that person instead of guessing.
  const addPhoneDigits = addDraft.phone.replace(/\D/g, "");
  // A retry of an unconfirmed attempt replays its frozen request, so only a new attempt needs the form.
  const addReady = state.addForm.kind === "ready" ? state.addForm : null;
  const addFormChecking = !pendingAddRef.current && (addFormRead === "checking" || refreshing);
  const addFormBlocked = !pendingAddRef.current && (addFormChecking || addFormRead !== "ready" || !addReady);
  const addCompany = rosterAddCompany(state.addForm, addHasCompany, pendingAddRef.current !== null);
  const existingForAdd = addError?.field === "phone" && addPhoneDigits
    ? state.people.find((person) => person.phone.replace(/\D/g, "") === addPhoneDigits) ?? null : null;
  const search = query.trim().toLocaleLowerCase("ko-KR");
  const visiblePeople = state.people.filter((person) => {
    const matchesQuery = matchesRosterQuery(person, search);
    const matchesGroup = !groupFilter || person.group === groupFilter;
    return matchesQuery && matchesGroup && matchesAttendance(person, attendanceFilter) && (!statusFilter || person.status === statusFilter) &&
      (!ticketFilter || (person.status.toUpperCase() !== "CANCELLED" && ["expired", "revoked", "unavailable", "unknown", "cancelled"].includes(person.ticketReview)));
  });

  // Selection is scoped to what is visible: group assignment only ever
  // touches rows the operator can see and count. The full selection survives
  // filter changes (back/forward never reselects); hidden rows are counted
  // next to the toolbar and the deselect clears everything explicitly.
  const visibleIds = new Set(visiblePeople.map((person) => person.id));
  const knownIds = new Set(state.people.map((person) => person.id));
  const effectiveSelection = selectedIds.filter((id) => visibleIds.has(id));
  const effectiveIds = new Set(effectiveSelection);
  const approvalCandidates = state.people.filter((person) => effectiveIds.has(person.id) && person.status === "PENDING" && person.ticketReview !== "cancelled");
  const waitlistCandidates = state.people.filter((person) => effectiveIds.has(person.id) && person.status === "WAITLIST" && person.ticketReview !== "cancelled");
  const approvalConflicts = state.people.filter((person) => effectiveIds.has(person.id) && ["PENDING", "WAITLIST"].includes(person.status) && person.ticketReview === "cancelled");
  const approvalReissues = [...approvalCandidates, ...waitlistCandidates].filter((person) => person.ticketNeedsExplicitReissue);
  const cancelCandidates = state.people.filter((person) => effectiveIds.has(person.id) && person.status !== "CANCELLED");
  const hiddenSelectedCount = selectedIds.filter(
    (id) => knownIds.has(id) && !visibleIds.has(id)
  ).length;
  // Page slice of the same filtered result: counts above keep meaning the
  // filter total versus the whole roster; the range below names this page.
  // 소속별로 볼 때는 소속이 한 줄이라, 한 쪽에 소속 스물다섯 곳을 담는다.
  const companies = byCompany ? groupByCompany(visiblePeople) : [];
  const rowTotal = byCompany ? companies.length : visiblePeople.length;
  const totalPages = Math.max(1, Math.ceil(rowTotal / PAGE_SIZE));
  const safePage = Math.min(Math.max(1, page), totalPages);
  // People waiting for approval are never re-ordered, so a row does not jump away under the pointer
  // while an operator approves, selects or pages; the 승인 대기 chip is the queue view.
  const orderedPeople = byCompany ? companies.flatMap((company) => company.people) : nameSort === "original" ? visiblePeople : [...visiblePeople].sort((a, b) =>
    nameSort === "ascending" ? a.name.localeCompare(b.name, "ko") : b.name.localeCompare(a.name, "ko")
  );
  const pageCompanies = companies.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const pagePeople = byCompany ? pageCompanies.flatMap((company) => company.people) : orderedPeople.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  // 찾는 중에는 찾은 사람이 바로 보이게 펴 둔다.
  const companyShown = (key: string) => companyOpen[key] ?? Boolean(search);
  // Details open in a centred popup over the list. The selected row stays the single source for details.
  const selectedPerson = toolsOpenId
    ? state.people.find((person) => person.id === toolsOpenId) ?? null
    : null;
  // 소속 spellings in use (cancelled people excluded), for suggestions in add/edit and import.
  const companyCounts = new Map<string, number>();
  for (const person of state.people) {
    const company = person.company.trim();
    if (company && person.status !== "CANCELLED") companyCounts.set(company, (companyCounts.get(company) ?? 0) + 1);
  }
  // 묶을 것이 있을 때만 보기를 고르게 한다: 모두 한 소속이거나 아무도 소속을 적지 않았으면 묶어도 한 줄이다.
  const canGroup = byCompany || new Set(state.people.map((person) => person.company.trim())).size > 1;
  // Quick presets ride the exact same setters as the selects (and therefore
  // the same URL sync, counts and selection scope): they are shortcuts, not
  // a second filter system. Counts ignore status/attendance so the chips
  // show the distribution instead of echoing their own filter.
  const presetBase = state.people.filter((person) => {
    return matchesRosterQuery(person, search) && (!groupFilter || person.group === groupFilter);
  });
  const presetCounts = {
    all: presetBase.length,
    pending: presetBase.filter((person) => person.status === "PENDING").length,
    approved: presetBase.filter((person) => person.status === "APPROVED").length,
    notEntered: presetBase.filter((person) => person.status === "APPROVED" && matchesAttendance(person, "NOT_ENTERED")).length,
    waitlist: presetBase.filter((person) => person.status === "WAITLIST").length,
    cancelled: presetBase.filter((person) => person.status === "CANCELLED").length,
  };
  type RosterPreset = { key: string; label: string; status: string; attendance: string; count: number };
  const rosterPresets: RosterPreset[] = [
    { key: "all", label: "전체", status: "", attendance: "", count: presetCounts.all },
    { key: "pending", label: "승인 대기", status: "PENDING", attendance: "", count: presetCounts.pending },
    { key: "approved", label: "참가 확정", status: "APPROVED", attendance: "", count: presetCounts.approved },
    // 참가 확정된 사람 가운데 아직 안 온 사람.
    { key: "not-entered", label: "미입장", status: "APPROVED", attendance: "NOT_ENTERED", count: presetCounts.notEntered },
    // 상태 선택이 필터에서 빠졌으므로 모든 상태를 탭으로 닿게 한다. 대기 명단은 있을 때만(또는 열려 있을 때만) 보인다.
    ...(presetCounts.waitlist > 0 || statusFilter === "WAITLIST"
      ? [{ key: "waitlist", label: "대기 명단", status: "WAITLIST", attendance: "", count: presetCounts.waitlist }] : []),
    { key: "cancelled", label: "취소", status: "CANCELLED", attendance: "", count: presetCounts.cancelled },
  ];
  function applyRosterPreset(preset: RosterPreset) {
    setStatusFilter(preset.status);
    setAttendanceFilter(preset.attendance);
    setTicketFilter("");
  }
  const pageIds = new Set(pagePeople.map((person) => person.id));
  const pageSelectedCount = selectedIds.filter((id) => pageIds.has(id)).length;
  // Selected under the same filter but on another page: kept, counted here,
  // and still inside the group-assignment scope (effectiveSelection).
  const otherPageSelectedCount = effectiveSelection.length - pageSelectedCount;
  const pageStart = rowTotal ? (safePage - 1) * PAGE_SIZE + 1 : 0;
  const pageEnd = Math.min(safePage * PAGE_SIZE, rowTotal);
  // Disclosure badge: how many of the three advanced selects narrow the list,
  // and under which readable labels. The search box stays visible, so the
  // query is summarized only by the reset label, not the count.
  // 상태는 탭이 맡으므로 이 패널(그룹·출입·티켓)의 개수에는 세지 않는다.
  const advancedActiveCount = [groupFilter, attendanceFilter, ticketFilter].filter(Boolean).length;
  // 「미입장」처럼 고른 칩이 이미 말하는 출입은 필터 단추에 또 세지 않는다.
  const chosenPreset = ticketFilter ? undefined : rosterPresets.find((preset) => statusFilter === preset.status && attendanceFilter === preset.attendance)
    // 상태 위에 출입 필터를 더 걸어도 그 상태가 눌린 채로 있다(필터 단추가 몇 개 걸렸는지 말한다).
    ?? rosterPresets.find((preset) => statusFilter === preset.status && preset.attendance === "");
  const badgeCount = advancedActiveCount - (chosenPreset?.attendance ? 1 : 0);
  const advancedSummary = [
    groupFilter || "",
    attendanceFilter ? attendanceLabel(attendanceFilter) : "",
    ticketFilter ? "티켓 확인 필요" : "",
  ]
    .map((part) => part.trim())
    .filter(Boolean)
    .join(" · ");
  const hasAnyFilter = Boolean(query.trim()) || Boolean(statusFilter) || advancedActiveCount > 0;
  const isAttendanceReviewOnly = attendanceFilter === "REVIEW" && !query.trim() && !statusFilter && !groupFilter && !ticketFilter;
  // Roster→message handoff: the full known selection, including filtered-out
  // hidden rows, travels as ?to=<comma-separated ids>. Visible-only group
  // assignment above is untouched.
  const handoffIds = selectedIds.filter((id) => knownIds.has(id));
  const handoffOverLimit = handoffIds.length > 200;
  const handoffHref = buildMessageHandoffHref(eventId, handoffIds);

  // Reset clears ONLY the search and the three filters: the checkbox
  // selection (including hidden rows) is operator work that survives filter
  // changes, back/forward and this reset alike.
  function clearRosterFilters() {
    setQuery("");
    setStatusFilter("");
    setGroupFilter("");
    setAttendanceFilter("");
    setTicketFilter("");
  }

  function togglePerson(id: string) {
    setSelectedIds((current) =>
      current.includes(id) ? current.filter((value) => value !== id) : [...current, id]
    );
  }

  async function readLatestGroupPeople() {
    const conflict = groupConflictRef.current;
    if (!conflict || groupReadRef.current) return;
    const controller = new AbortController();
    groupReadRef.current = controller;
    const timeout = window.setTimeout(() => controller.abort(), 12000);
    const loading = { ...conflict, latest: null, groups: [], loading: true, error: null };
    groupConflictRef.current = loading; setGroupConflict(loading);
    try {
      const response = await consoleFetch(`/api/events/${encodeURIComponent(eventId)}/bootstrap`, { cache: "no-store", signal: controller.signal });
      const body = await response.json() as { state?: { events?: unknown; workspaces?: Record<string, Record<string, unknown>> } };
      const bootstrap = body?.state;
      const eventExists = Array.isArray(bootstrap?.events) && bootstrap.events.some((event) => event && typeof event === "object" && (event as Record<string, unknown>).id === eventId);
      const workspace = bootstrap?.workspaces?.[eventId];
      if (!response.ok || !eventExists || !workspace || !Array.isArray(workspace.participants) ||
          !Array.isArray(workspace.groups) || workspace.groups.some((group) => typeof group !== "string")) throw new Error("incomplete roster");
      const latest = conflict.before.map((person) => {
        const matches = (workspace.participants as unknown[]).filter((value) => value && typeof value === "object" && (value as Record<string, unknown>).id === person.id);
        if (matches.length !== 1) throw new Error("participant unavailable");
        const item = matches[0] as Record<string, unknown>;
        if (typeof item.name !== "string" || typeof item.group !== "string") throw new Error("incomplete participant");
        return { id: person.id, name: item.name, group: item.group,
          company: typeof item.company === "string" ? item.company : "", phone: typeof item.phone === "string" ? item.phone : "" };
      });
      if (controller.signal.aborted || activeEventRef.current !== eventId || groupReadRef.current !== controller) return;
      const resolved = { ...conflict, latest, groups: workspace.groups as string[], loading: false, error: null };
      groupConflictRef.current = resolved; setGroupConflict(resolved);
    } catch {
      if (activeEventRef.current !== eventId || groupReadRef.current !== controller) return;
      const failed = { ...conflict, latest: null, groups: [], loading: false, error: "최신 명단을 확인하지 못했습니다. 선택과 그룹은 그대로 있습니다. 연결과 참가자 상태를 확인하고 다시 시도하세요." };
      groupConflictRef.current = failed; setGroupConflict(failed);
    } finally {
      window.clearTimeout(timeout);
      if (groupReadRef.current === controller) groupReadRef.current = null;
    }
  }

  function acceptLatestGroups() {
    const conflict = groupConflictRef.current;
    if (!conflict?.latest || activeEventRef.current !== eventId) return;
    const latest = conflict.latest;
    const currentById = new Map(latest.map((person) => [person.id, person]));
    groupPeopleRef.current = latest;
    setState((current) => current.kind === "ready" ? { ...current, groups: conflict.groups,
      people: current.people.map((person) => currentById.has(person.id) ? { ...person, name: currentById.get(person.id)!.name, group: currentById.get(person.id)!.group } : person) } : current);
    if (!conflict.groups.includes(groupDraft)) setGroupDraft("");
    groupConflictRef.current = null; setGroupConflict(null);
    setGroupError(null);
  }

  // A new group is made right before the assignment. A name that exists already (409) is simply used, and the
  // assignment that follows says why it could not be done.
  async function createGroup(name: string): Promise<string | null> {
    try {
      const res = await consoleFetch(`/api/events/${encodeURIComponent(eventId)}/commands`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ commandId: randomCommandId(), command: "group.save", payload: { name } }),
      });
      if (res.ok || res.status === 409) return null;
      const data = (await res.json().catch(() => null)) as { error?: unknown } | null;
      return typeof data?.error === "string" ? data.error : "그룹을 만들지 못했습니다.";
    } catch {
      return "연결하지 못했습니다. 다시 눌러 주세요.";
    }
  }
  async function assignGroup() {
    const group = groupNew === null ? groupDraft : groupNew.trim();
    if (writeBusyRef.current || groupBusy || unconfirmedGroup || groupConflictRef.current || (!pendingGroupRef.current && (!group || !groupPeopleRef.current?.length))) return;
    writeBusyRef.current = true;
    setGroupBusy(true);
    setGroupError(null);
    setNotice(null);
    // Preserve the exact group and participants, even if a closed dialog is
    // reopened after filters or selection have changed.
    const people = groupPeopleRef.current ?? [];
    if (groupNew !== null && !pendingGroupRef.current?.uncertain) {
      const refused = await createGroup(group);
      const left = activeEventRef.current !== eventId;
      if (refused || left) {
        writeBusyRef.current = false;
        setGroupBusy(false);
        if (!left) setGroupError(refused);
        return;
      }
    }
    const fingerprint = JSON.stringify(["group.assign", eventId, group, people.map(({ id, group }) => ({ id, group }))]);
    const attempt = pendingGroupRef.current?.uncertain
      ? pendingGroupRef.current
      : { eventId, fingerprint, commandId: randomCommandId(), group, ids: people.map((person) => person.id), people,
          names: people.map((person) => person.name), expectedGroups: people.map(({ id, group }) => ({ id, group })), uncertain: false };
    pendingGroupRef.current = attempt;
    groupExecutionRef.current = { eventId: attempt.eventId, commandId: attempt.commandId };
    const currentExecution = () => activeEventRef.current === attempt.eventId &&
      groupExecutionRef.current?.eventId === attempt.eventId && groupExecutionRef.current.commandId === attempt.commandId;
    try {
      const res = await consoleFetch(
        `/api/events/${encodeURIComponent(attempt.eventId)}/commands`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            commandId: attempt.commandId,
            command: "group.assign",
            payload: { group: attempt.group, ids: attempt.ids, expectedGroups: attempt.expectedGroups },
          }),
        }
      );
      const data = (await res.json().catch(() => null)) as { error?: unknown; code?: unknown; participantIds?: unknown; group?: unknown } | null;
      if (!currentExecution()) return;
      if (!res.ok) {
        const serverMessage = typeof data?.error === "string" ? data.error : "그룹을 지정하지 못했습니다.";
        if (res.status === 409 && data?.code === "PARTICIPANT_GROUP_CHANGED") {
          // This specific guard is evaluated after receipt lookup, even on a
          // retry, so the original request is definitively not applied.
          abandonOperatorAttempt(attempt.commandId); forgetOperatorReceipt(attempt.commandId);
          pendingGroupRef.current = null; setGroupUncertain(false); setGroupError(null);
          const conflict: GroupConflict = { before: attempt.people, latest: null, groups: [], loading: false, error: null };
          groupConflictRef.current = conflict; setGroupConflict(conflict);
        } else if (isDefinitiveClientError(res.status) && !attempt.uncertain) {
          pendingGroupRef.current = null;
          setGroupUncertain(false);
          setGroupError(serverMessage);
        } else {
          attempt.uncertain = true;
          setGroupUncertain(true);
          setGroupError(serverMessage);
        }
        return;
      }
      // Proven success carries this group's id set back, not just an array.
      const returnedIds = Array.isArray(data?.participantIds)
        ? data.participantIds.map((id) => String(id)).sort().join(",")
        : null;
      const expectedIds = [...attempt.ids].map((id) => String(id)).sort().join(",");
      if (data?.group !== attempt.group || returnedIds === null || returnedIds !== expectedIds) {
        attempt.uncertain = true;
        setGroupUncertain(true);
        setGroupError("응답을 확인하지 못했습니다.");
        return;
      }
      pendingGroupRef.current = null;
      setGroupUncertain(false);
      setApprovedHandoffIds(null);
      setNotice(`${many(attempt.ids.length, "명")}을 ‘${attempt.group}’ 그룹으로 바꿨습니다.`);
      setGroupNew(null);
      setSelectedIds((current) => current.filter((id) => !attempt.ids.includes(id)));
      setGroupDialogOpen(false);
      await load(true);
    } catch {
      if (!currentExecution()) return;
      attempt.uncertain = true;
      setGroupUncertain(true);
      setGroupError("연결하지 못했습니다.");
    } finally {
      if (currentExecution()) {
        groupExecutionRef.current = null;
        writeBusyRef.current = false;
        setGroupBusy(false);
      }
    }
  }

  async function createReward() {
    if (writeBusyRef.current || rewardBusy || unconfirmedReward || !rewardTarget || !rewardDraft.trim()) return;
    writeBusyRef.current = true;
    setRewardBusy(true);
    setRewardError(null);
    setNotice(null);
    const rewardName = rewardDraft.trim();
    // Reward ids are command ids. Keep target and input with an uncertain
    // result so reopening another row cannot accidentally create a duplicate.
    const fingerprint = JSON.stringify(["reward.create", eventId, rewardTarget.id, rewardName]);
    const attempt = pendingRewardRef.current?.uncertain
      ? pendingRewardRef.current
      : { fingerprint, commandId: randomCommandId(), target: rewardTarget, name: rewardName, method: "ONSITE", uncertain: false };
    pendingRewardRef.current = attempt;
    try {
      const res = await consoleFetch(
        `/api/events/${encodeURIComponent(eventId)}/commands`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            commandId: attempt.commandId,
            command: "reward.create",
            payload: {
              participantId: attempt.target.id,
              name: attempt.name,
              method: attempt.method,
            },
          }),
        }
      );
      const data = (await res.json().catch(() => null)) as {
        error?: unknown;
        field?: unknown;
        reward?: unknown;
      } | null;
      if (!res.ok) {
        const definitive = isDefinitiveClientError(res.status) && !attempt.uncertain;
        if (definitive) { pendingRewardRef.current = null; setRewardUncertain(false); }
        else { attempt.uncertain = true; setRewardUncertain(true); }
        setRewardError({
          field: definitive && typeof data?.field === "string" ? data.field : null,
          message: (() => {
            const base = typeof data?.error === "string" ? data.error : "경품을 등록하지 못했습니다.";
            return base;
          })(),
        });
        return;
      }
      if (typeof data?.reward !== "object" || data?.reward === null) {
        attempt.uncertain = true;
        setRewardUncertain(true);
        setRewardError({ field: null, message: "응답을 확인하지 못했습니다." });
        return;
      }
      // Proven success echoes this recipient on the created reward (the
      // reward id itself is the command id), not just any reward object.
      const created = data.reward as Record<string, unknown>;
      if (created.id !== attempt.commandId || created.participantId !== attempt.target.id || created.name !== attempt.name || created.method !== attempt.method) {
        attempt.uncertain = true;
        setRewardUncertain(true);
        setRewardError({ field: null, message: "응답을 확인하지 못했습니다." });
        return;
      }
      pendingRewardRef.current = null;
      setRewardUncertain(false);
      setApprovedHandoffIds(null);
      setNotice(`${attempt.target.name}님에게 줄 ‘${attempt.name}’${eulParticle(attempt.name)} 등록했습니다. 「경품 지급」에서 건네주세요.`);
      setRewardTarget(null);
      setRewardDraft("");
    } catch {
      attempt.uncertain = true;
      setRewardUncertain(true);
      setRewardError({ field: null, message: "연결하지 못했습니다." });
    } finally {
      writeBusyRef.current = false;
      setRewardBusy(false);
    }
  }

  function downloadExport(blob: Blob, filename: string) {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }
  function exportCsv() {
    if (state.kind !== "ready" || rosterUnavailableRef.current || state.exportIssue) return;
    const rows = participantExportRows(orderedPeople, state.publishedFields, statusLabel);
    downloadExport(new Blob([participantCsv(rows)], { type: "text/csv;charset=utf-8" }), participantExportFilename(state.eventName, "csv"));
  }
  async function exportXlsx() {
    if (exportGateRef.current || exporting || state.kind !== "ready" || rosterUnavailableRef.current || state.exportIssue) return;
    exportGateRef.current = true;
    const exportGeneration = rosterGenerationRef.current;
    const exportEventId = eventId;
    setExporting(true);
    setFailure(null);
    try {
      const rows = participantExportRows(orderedPeople, state.publishedFields, statusLabel);
      const XLSX = await import("xlsx");
      if (rosterUnavailableRef.current || rosterGenerationRef.current !== exportGeneration || activeEventRef.current !== exportEventId) {
        if (activeEventRef.current === exportEventId) setWantedExport("xlsx");
        return;
      }
      // Every cell is a string, including numbers, phone numbers and text
      // beginning with '=': no cell receives a formula property.
      const sheet = XLSX.utils.aoa_to_sheet(rows);
      sheet["!cols"] = rows[0].map((header) => ({ wch: Math.max(14, Math.min(28, header.length * 2 + 4)) }));
      const book = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(book, sheet, "참가자");
      const bytes: ArrayBuffer = XLSX.write(book, { bookType: "xlsx", type: "array" });
      downloadExport(new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), participantExportFilename(state.eventName, "xlsx"));
    } catch {
      setFailure("엑셀 파일을 만들지 못했습니다. 다시 시도하거나 CSV로 내려받으세요.");
    } finally { exportGateRef.current = false; setExporting(false); }
  }
  // Write gates mirror the server's single event-permissions map (role +
  // membership + per-command scope, re-checked server-side): the 참가자 probe
  // covers 참가자 추가·상태 변경·가져오기·그룹, the 결과 probe covers 경품 등록.
  // Hidden controls stay hidden; reading a person's details, the filtered count
  // and the export stay on every membership. participant.* writes stop at
  // ENDED/ARCHIVED, domain writes (group.assign, reward.create) at ARCHIVED.
  const capabilities = {
    role: state.role,
    userId: state.userId,
    memberships: state.memberships,
    eventId,
  };
  const canWriteRoster = canWriteEvent(capabilities, "participant.status");
  const canEditParticipant = canWriteEvent(capabilities, "participant.update");
  const canReissueTicket = canWriteEvent(capabilities, "ticket.reissue-reviewed");
  // 삭제 요청은 행사가 끝난 뒤에도 오므로 단계와 무관하게 연다(서버도 보관 행사에서 허용한다).
  const canEraseParticipant = canWriteEvent(capabilities, "participant.erase");
  const canResolveCancellationConflict = canWriteEvent(capabilities, "participant.resolve-cancellation-conflict");
  const canWriteGroup = canWriteEvent(capabilities, "group.assign");
  const canReviewExit = canWriteEvent(capabilities, "check.reviewed-exit") && state.eventStage.toUpperCase() === "LIVE";
  const stageKey = state.eventStage.toUpperCase();
  // 현장 입장 처리: the same grant the server asks for check.scan ("onsite"); the stage, status and desk
  // rules are explained per person by entryState and enforced by the server.
  const entryContext: EntryContext = { eventId, stage: stageKey, canScan: canWriteEvent(capabilities, "check.scan"), desks: state.entryDesks, records: state.entryRecords };
  const participantsLocked = stageKey === "ENDED" || stageKey === "ARCHIVED";
  const archived = stageKey === "ARCHIVED";
  const canMutateStatus = canWriteRoster && !participantsLocked;
  const canAssignGroup = canWriteGroup && !archived;
  // 경품을 등록하면 서버가 경품 기능을 함께 켠다(feature-on-demand.js).
  const canRewardHere = canWriteEvent(capabilities, "reward.create") && !archived;
  const canMessage = canWriteEvent(capabilities, "message.create-reviewed") && !archived;
  const listFields = state.publishedFields;
  const rosterPeople = state.people;
  // 상세를 여는 이름 버튼. 닫을 때 초점이 이리로 돌아온다.
  const nameButtonOf = (personId: string) => Array.from(document.querySelectorAll<HTMLButtonElement>("button[data-roster-detail]"))
    .find((button) => button.dataset.rosterDetail === personId && button.getClientRects().length) ?? null;
  function openDetails(personId: string): void {
    inspectorReturnFocusRef.current = nameButtonOf(personId);
    setToolsOpenId(personId);
  }
  function askEntry(person: Person, desk: EntryDesk) {
    confirmAction.ask({ summary: `${person.name}님을 ‘${desk.name}’에서 입장 처리할까요?`, confirmLabel: "입장 처리", run: () => entry.begin({ id: person.id, name: person.name }, desk) });
  }
  // 방금 현장에서 등록한 사람: 완료 안내 줄에서 바로 입장 처리할 수 있다.
  const justAdded = (() => {
    const person = noticeEntry && notice === noticeEntry.notice ? state.people.find((item) => item.id === noticeEntry.id) : null;
    const entryNow = person ? entryState(person, entryContext) : null;
    const desk = entryNow?.kind === "ready" ? entry.pickDesk(entryNow.desks) : null;
    return person && desk ? { person, desk } : null;
  })();
  // 미입장 행에서 바로 입장 (UX 개선 9호, owner 2026-11-29): only the live 미입장 view gets a row button. With several
  // open entry gates and none chosen yet, the row opens the details, where the gate is picked, instead of guessing one.
  const rowEntryView = stageKey === "LIVE" && statusFilter === "APPROVED" && attendanceFilter === "NOT_ENTERED" && !ticketFilter;
  function rowEntryButton(person: Person) {
    if (!rowEntryView) return null;
    const rowState = entryState(person, entryContext);
    if (rowState.kind !== "ready") return null;
    const desk = entry.pickDesk(rowState.desks);
    const deskChosen = rowState.desks.length === 1 || rowState.desks.some((item) => item.id === entry.chosenDeskId || item.id === readRememberedDesk(eventId));
    return <ProductButton type="button" variant="secondary" aria-label={`${person.name} 입장 처리`}
      disabled={receiptRefreshLock || unconfirmedEntry || entry.busy || entry.blocked || Boolean(entry.pending) || !desk}
      onClick={() => {
        if (deskChosen && desk) { askEntry(person, desk); return; }
        openDetails(person.id);
      }}>
      입장 처리
    </ProductButton>;
  }
  // 기다리는 사람 줄에만 보이는 하나의 주된 버튼. 누르면 먼저 묻는다(changeStatus).
  function rowApproveButton(person: Person) {
    if (!canMutateStatus || !["PENDING", "WAITLIST"].includes(person.status) || person.ticketReview === "cancelled") return null;
    const waitlisted = person.status === "WAITLIST";
    return <ProductButton type="button" variant="secondary" aria-describedby={`roster-name-${person.id}`} disabled={savingId === person.id} onClick={() => changeStatus(person, "APPROVED")}>
      {savingId === person.id ? (waitlisted ? "확정 중…" : "승인 중…") : (waitlisted ? "확정" : "승인")}
    </ProductButton>;
  }
  const primaryOf = (person: Person): SheetPrimaryAction => sheetPrimaryAction({
    status: person.status, ticketReview: person.ticketReview, erased: person.erased,
    attendanceReview: person.attendanceReview, canMutateStatus, canReviewExit,
    entryKind: entryState(person, entryContext).kind,
  });
  // 상세 창과 줄의 ⋯이 같은 규칙으로 할 수 있는 일만 보인다(lib/participant-sheet-view.ts).
  const writesOf = (person: Person) => participantSheetWrites({
    primary: primaryOf(person), status: person.status, ticketReview: person.ticketReview, erased: person.erased,
    attendanceReview: person.attendanceReview, inside: person.inside, cancellationConflictReview: person.cancellationConflictReview,
    canMutateStatus, canReviewExit, canEditParticipant, canReissueTicket, canResolveCancellationConflict, canEraseParticipant, canRewardHere, canMessage,
    participantsLocked, hasEventSlug: Boolean(state.eventSlug),
  });
  // 줄의 나머지 일은 ⋯ 안에 있다(owner 2026-12-28). 볼 수만 있으면 할 일이 하나뿐이라 ⋯을 두지 않고, 이름이나 줄을 눌러 연다.
  function rowItems(person: Person): RowMenuItem[] {
    const writes = writesOf(person);
    const items: RowMenuItem[] = [
      { key: "open", label: "자세히 보기", onSelect: () => openDetails(person.id) },
      ...(writes.showEdit ? [{ key: "edit", label: "정보 고치기", disabled: unconfirmedUpdate || receiptRefreshLock, onSelect: () => setEditTargetId(person.id) }] : []),
      ...(writes.showMessage ? [{ key: "message", label: "메시지 보내기", onSelect: () => { if (confirmLeave()) router.push(buildMessageHandoffHref(eventId, [person.id])); } }] : []),
      ...(writes.showStatusSelect && person.status !== "CANCELLED" ? [{ key: "cancel", label: "신청 취소", danger: true, disabled: unconfirmedStatus || receiptRefreshLock || savingId === person.id, onSelect: () => changeStatus(person, "CANCELLED") }] : []),
    ];
    return items.length > 1 ? items : [];
  }
  function closeInspector(): void {
    sheetNavFocusRef.current = null;
    sheetReturnRef.current = null;
    setToolsOpenId(null);
    window.requestAnimationFrame(() => {
      const trigger = inspectorReturnFocusRef.current;
      if (trigger?.isConnected && trigger.getClientRects().length) trigger.focus({ preventScroll: true });
      else document.getElementById("roster-search")?.focus({ preventScroll: true });
    });
  }
  // Previous/next person in the current filtered, sorted roster (all pages).
  const sheetIndex = toolsOpenId ? orderedPeople.findIndex((person) => person.id === toolsOpenId) : -1;
  function stepSheet(offset: number, source?: HTMLElement | null) {
    if (sheetIndex < 0 || (selectedPerson && savingId === selectedPerson.id)) return;
    const next = orderedPeople[sheetIndex + offset];
    if (!next) return;
    sheetNavFocusRef.current = source ?? null;
    const nextCompany = byCompany ? companies.findIndex((company) => company.key === next.company.trim()) : -1;
    // 접힌 소속으로 넘어가면 그 소속을 편다: 창을 닫았을 때 보던 사람이 목록에 있다.
    if (nextCompany >= 0) setCompanyOpen((current) => ({ ...current, [companies[nextCompany].key]: true }));
    const nextPage = Math.floor((nextCompany >= 0 ? nextCompany : sheetIndex + offset) / PAGE_SIZE) + 1;
    if (nextPage !== safePage) setPage(nextPage);
    setToolsOpenId(next.id);
    window.requestAnimationFrame(() => {
      const trigger = nameButtonOf(next.id);
      if (trigger) {
        inspectorReturnFocusRef.current = trigger;
        trigger.scrollIntoView({ block: "nearest" });
      }
    });
  }
  // 상세 창의 주된 버튼은 상황별로 하나만 있고(lib/participant-sheet-action.ts), 쓸 수 없는 일은 보이지 않는다.
  const sheetAction = selectedPerson ? primaryOf(selectedPerson) : "none";
  const sheetView = selectedPerson ? writesOf(selectedPerson) : null;
  const ticketCell = selectedPerson ? ticketCellValue(selectedPerson) : { text: "", warn: false, sub: "" };
  const ticketNoteShown = Boolean(selectedPerson && !selectedPerson.erased && selectedPerson.ticketReview !== "valid" && (selectedPerson.ticketReview !== "cancelled" || selectedPerson.status.toUpperCase() !== "CANCELLED"));
  const sheetReturnKey = sheetReturnRef.current;
  const personRewardList = selectedPerson ? (state.personRewards?.[selectedPerson.id] ?? []).filter((reward) => reward.status !== "CANCELLED") : [];
  // 최근 입장 기록의 시각·장소는 출입 칸에만 한 번 적는다.
  const recentEntry = selectedPerson ? entryContext.records?.[selectedPerson.id] ?? null : null;
  const moreItems: Array<{ key: string; label: string; disabled?: boolean; onSelect: () => void }> = !selectedPerson || !sheetView ? [] : [
    ...(sheetView.showReviewedExit ? [{ key: "reviewed-exit", label: "확인 후 퇴장 기록", disabled: unconfirmedExit || unconfirmedReconciliation || receiptRefreshLock,
      onSelect: () => { sheetReturnRef.current = "more"; setReviewedExitTarget(selectedPerson.id); } }] : []),
    ...(sheetView.showCancellationConflict
      ? [{ key: "cancellation-conflict", label: "신청 취소 기록 확인", disabled: unconfirmedCancellationConflict || receiptRefreshLock,
        onSelect: () => { sheetReturnRef.current = "more"; setCancellationConflictTarget(selectedPerson.id); } }] : []),
  ];
  const sheetOpen = Boolean(selectedPerson && !rewardTarget && !addOpen && !groupDialogOpen && !editTargetId && !ticketTarget && !eraseTarget && !reviewedExitTarget && !reconcileTarget && !cancellationConflictTarget);
  const sheetBusy = Boolean(selectedPerson && (savingId === selectedPerson.id || entry.busy));
  // Up/Down move through the roster order while focus is in the sheet, except
  // where the arrow keys already mean something (fields, menus, disclosures).
  function sheetArrowKeys(event: React.KeyboardEvent<HTMLElement>) {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    if ((event.target as HTMLElement).closest("input, select, textarea, summary, [contenteditable='true'], [role='listbox']")) return;
    event.preventDefault();
    stepSheet(event.key === "ArrowDown" ? 1 : -1);
  }
  // A remounted sheet (after a nested dialog closes) starts on its heading,
  // never on a button from the previous mount.
  if (!sheetOpen) sheetNavFocusRef.current = null;
  const cancelPerson = cancelConfirm ? state.people.find((person) => person.id === cancelConfirm.id) ?? null : null;

  function selectVisible() {
    const ids = visiblePeople.map((person) => person.id);
    setSelectedIds((current) => [...new Set([...current, ...ids])]);
  }
  function selectPage(on: boolean) {
    const ids = pagePeople.map((person) => person.id);
    setSelectedIds((current) => on ? [...new Set([...current, ...ids])] : current.filter((id) => !pageIds.has(id)));
  }
  function selectPeople(people: Person[], on: boolean) {
    const ids = new Set(people.map((person) => person.id));
    setSelectedIds((current) => on ? [...new Set([...current, ...ids])] : current.filter((id) => !ids.has(id)));
  }
  function clearSelection() {
    setSelectedIds([]);
    const heading = document.getElementById("participants-list-heading");
    heading?.focus({ preventScroll: true });
  }
  function showRosterPage(nextPage: number) {
    setPage(nextPage);
    // Paging is a new slice, not a continuation at the old scroll position.
    // Land before its first row for pointer and keyboard users alike; the
    // page status announces the range and the next Tab enters the new rows.
    window.requestAnimationFrame(() => {
      const heading = document.getElementById("participants-list-heading");
      if (!heading) return;
      heading.scrollIntoView({ behavior: "instant" as ScrollBehavior, block: "start" });
      heading.focus({ preventScroll: true });
    });
  }
  function focusRosterPagination(event: React.MouseEvent<HTMLAnchorElement>) {
    event.preventDefault();
    const next = document.getElementById("roster-next-page") as HTMLButtonElement | null;
    const previous = document.getElementById("roster-previous-page") as HTMLButtonElement | null;
    const target = next && !next.disabled ? next : previous && !previous.disabled ? previous : document.getElementById("roster-search");
    target?.scrollIntoView({ behavior: "instant" as ScrollBehavior, block: "center" });
    target?.focus({ preventScroll: true });
  }
  // The whole row opens the details for pointer users; keyboard and assistive
  // users press the person's name. Controls inside the row keep their own meaning.
  function openDetailsFromRow(event: React.MouseEvent<HTMLElement>, personId: string) {
    if ((event.target as HTMLElement).closest("input, button, a, label, select, textarea, summary, [role='menu']")) return;
    if (window.getSelection()?.toString()) return;
    openDetails(personId);
  }
  function openAdd() {
    setAddError(addUnconfirmed ? { message: "등록 결과가 확인되지 않았습니다. 같은 요청으로 다시 확인하세요.", field: null } : null);
    openAddDialog();
  }
  function openGroupSteps() {
    if (pendingGroupRef.current?.uncertain) setGroupDraft(pendingGroupRef.current.group);
    else {
      setGroupError(null);
      setGroupNew(null);
      setGroupDraft("");
      groupPeopleRef.current = effectiveSelection.flatMap((id) => {
        const person = rosterPeople.find((item) => item.id === id);
        return person ? [{ id: person.id, name: person.name, group: person.group, company: person.company, phone: person.phone }] : [];
      });
    }
    setGroupDialogOpen(true);
  }

  const filterGroups: FilterGroup[] = [
    // 주소로 들어온 그룹이 목록에 없으면(지운 그룹) 그 값도 눌린 칩으로 보여, 무엇이 걸려 있는지 알고 바꿀 수 있게 한다.
    ...(state.groups.length || groupFilter ? [{ key: "group", label: "그룹", value: groupFilter, onChange: setGroupFilter,
      options: [{ value: "", label: "전체" }, ...[...state.groups, ...(groupFilter && !state.groups.includes(groupFilter) ? [groupFilter] : [])].map((group) => ({ value: group, label: group }))] }] : []),
    { key: "attendance", label: "출입", value: attendanceFilter, onChange: setAttendanceFilter,
      options: [{ value: "", label: "전체" }, ...ATTENDANCE.map((attendance) => ({ value: attendance, label: attendanceLabel(attendance) }))] },
    { key: "ticket", label: "티켓", value: ticketFilter, onChange: setTicketFilter, options: [{ value: "", label: "전체" }, { value: "review", label: "티켓 확인 필요" }] },
  ];

  const approvalNote = `${state.confirmText ? ` ${CONFIRM_TEXT_NOTE}` : ""}${approvalReissues.length ? ` 이 가운데 ${many(approvalReissues.length, "명")}은 그 뒤에 새 티켓을 따로 발급해야 합니다.` : ""}`;
  const selectionActions: SelectionAction[] = [
    ...(canMutateStatus && approvalCandidates.length ? [{ key: "approve", id: "roster-approve-selected", label: bulkBusy && pendingBulkRef.current?.sourceStatus === "PENDING" ? "승인 중…" : `승인 ${many(approvalCandidates.length, "명")}`, icon: <CheckIcon />, main: true,
      disabled: bulkBusy || Boolean(bulkRetry) || Boolean(statusRetry) || unconfirmedStatus,
      onPress: () => confirmAction.ask({ summary: `${many(approvalCandidates.length, "명")}의 참가를 승인할까요?${approvalNote}`, confirmLabel: "승인", run: () => { void approveSelected(); } }) }] : []),
    ...(canMutateStatus && waitlistCandidates.length ? [{ key: "waitlist", id: "roster-approve-waitlist", label: bulkBusy && pendingBulkRef.current?.sourceStatus === "WAITLIST" ? "확정 중…" : `대기 명단 확정 ${many(waitlistCandidates.length, "명")}`, icon: <CheckIcon />, main: !approvalCandidates.length,
      disabled: bulkBusy || Boolean(bulkRetry) || Boolean(statusRetry) || unconfirmedStatus,
      onPress: () => confirmAction.ask({ summary: `대기 명단 ${many(waitlistCandidates.length, "명")}의 참가를 확정할까요?${approvalNote}`, confirmLabel: "참가 확정", run: () => { void approveSelected(false, "WAITLIST"); } }) }] : []),
    { key: "group", id: "roster-group-selected", label: "그룹 바꾸기", icon: <UsersIcon />, scope: hiddenSelectedCount ? many(effectiveSelection.length, "명") : undefined,
      disabled: unconfirmedGroup || (!effectiveSelection.length && !pendingGroupRef.current), onPress: openGroupSteps },
    { key: "message", id: "roster-send-message", label: "메시지 보내기", icon: <MessageIcon />, scope: hiddenSelectedCount ? many(handoffIds.length, "명") : undefined,
      disabled: handoffOverLimit, href: handoffHref, onPress: () => { if (confirmLeave()) router.push(handoffHref); } },
    ...(canMutateStatus ? [{ key: "cancel", id: "roster-cancel-selected", label: "신청 취소", danger: true, scope: hiddenSelectedCount ? many(cancelCandidates.length, "명") : undefined,
      disabled: unconfirmedStatus || receiptRefreshLock || bulkBusy || Boolean(bulkRetry) || Boolean(statusRetry) || !cancelCandidates.length || cancelCandidates.length > 1000,
      onPress: () => setBulkCancelTargets(cancelCandidates.map(({ id, name, status, inside, company, phone }) => ({ id, name, status, inside, company, phone: maskPhone(phone) }))) }] : []),
  ];
  const selectionNotes = [
    ...(hiddenSelectedCount ? ["승인·그룹 바꾸기·신청 취소는 지금 보기에 있는 사람에게만, 메시지는 고른 사람 모두에게 갑니다."] : []),
    ...(handoffOverLimit ? ["메시지는 한 번에 200명까지 보낼 수 있습니다. 필터로 나눠 고르세요."] : []),
    ...(cancelCandidates.length > 1000 ? ["신청 취소는 한 번에 1,000명까지 할 수 있습니다. 필터로 나눠 고르세요."] : []),
    ...(canMutateStatus && approvalConflicts.length ? [`취소 기록을 확인해야 하는 ${many(approvalConflicts.length, "명")}은 승인에서 빠집니다. 그 사람의 상세에서 확인하세요.`] : []),
  ];

  // 휴대폰의 한 줄과 표의 한 줄. 「한 명씩」과 「소속별」이 같은 줄을 쓴다: 소속 아래에서는 소속을 되풀이하지 않는다.
  function personCard(person: Person) {
    const answers = byCompany ? "" : listFields.flatMap((field) => { const text = listAnswerText(person, field); return text === "—" ? [] : [`${field.label} ${text}`]; }).join(" · ");
    return (
      <li key={person.id} data-selected={effectiveIds.has(person.id) || undefined} onClick={(event) => openDetailsFromRow(event, person.id)}>
        {canAssignGroup ? <label className={styles.pick}><input type="checkbox" aria-label={`${person.name} 고르기`} checked={effectiveIds.has(person.id)} onChange={() => togglePerson(person.id)} /></label> : null}
        <button type="button" className={styles.card} data-roster-detail={person.id} aria-haspopup="dialog" onClick={() => openDetails(person.id)}>
          <span className={styles.cardTop}><strong id={`roster-name-${person.id}`}>{person.name}</strong><StatusPill tone={statusTone(person.status)} dot>{statusLabel(person.status)}</StatusPill></span>
          <small>{byCompany
            ? [groupWord(person), phoneTail(person.phone), presenceLabel(person)].filter(Boolean).join(" · ")
            : <>{identityOrg(person)}{[phoneTailUnlessShown(person), presenceLabel(person)].filter(Boolean).map((fact) => <Fragment key={fact}>{"\u00a0· "}<span className={styles.oneLine}>{fact}</span></Fragment>)}</>}</small>
          {answers ? <small className={styles.cardMore}>{answers}</small> : null}
          {[...new Set([...rowFlags(person), ...(ticketFilter ? [ticketReviewLabel(person.ticketReview)] : [])])].map((flag) => <small key={flag} className={styles.flag}>{flag}</small>)}
          <span className="sr-only">자세히 보기</span>
        </button>
        <span className={styles.rowActions}>{rowApproveButton(person)}{rowEntryButton(person)}<RowMenu name={person.name} items={rowItems(person)} /></span>
      </li>
    );
  }
  function personRow(person: Person) {
    // 소속별 보기에서는 티켓 확인 거리를 상태 칸에 적는다: 소속 줄과 칸 수를 맞춘다.
    const flags = [...rowFlags(person), ...(byCompany && ticketFilter ? [ticketReviewLabel(person.ticketReview)] : [])];
    const under = byCompany ? groupWord(person) : identityOrg(person);
    return (
      <tr key={person.id} data-selected={effectiveIds.has(person.id) || undefined} data-open={toolsOpenId === person.id || undefined} onClick={(event) => openDetailsFromRow(event, person.id)}>
        {canAssignGroup ? <td className={styles.pickColumn}><label className={styles.pick}>
          <input type="checkbox" aria-label={`${person.name} 고르기`} checked={effectiveIds.has(person.id)} onChange={() => togglePerson(person.id)} />
        </label></td> : null}
        <td className={styles.who}>
          <button type="button" data-roster-detail={person.id} aria-haspopup="dialog" onClick={() => openDetails(person.id)}><strong id={`roster-name-${person.id}`}>{person.name}</strong><span className="sr-only"> 자세히 보기</span></button>
          {under ? <small>{under}</small> : null}
        </td>
        <td className={styles.phone}>{maskPhone(person.phone)}</td>
        <td><StatusPill tone={statusTone(person.status)} dot>{statusLabel(person.status)}</StatusPill>{[...new Set(flags)].map((flag) => <small key={flag} className={styles.flag}>{flag}</small>)}</td>
        <td className={styles.presence}>{presenceLabel(person)}</td>
        {byCompany ? null : <>
          {listFields.map((field) => <td key={field.id} className={styles.answerColumn}><span title={listAnswerText(person, field)}>{listAnswerText(person, field)}</span></td>)}
          {ticketFilter ? <td className={styles.flag}>{ticketReviewLabel(person.ticketReview)}</td> : null}
        </>}
        <td className={styles.actionColumn}><span className={styles.rowActions}>{rowApproveButton(person)}{rowEntryButton(person)}<RowMenu name={person.name} items={rowItems(person)} /></span></td>
      </tr>
    );
  }

  return (
    <ConsolePage
      pageId={listPageId}
      eventId={eventId}
      headerActions={canMutateStatus ? (
        <ProductButton type="button" variant="primary" aria-label="참가자 추가" disabled={unconfirmedAdd} onClick={openAdd} icon={<PlusIcon />}>참가자 추가</ProductButton>
      ) : undefined}
    >
      {/* 방금 끝난 일(또는 안 된 까닭) 한 줄은 스크롤을 따라 위에 붙는다(console-ui.module.css의 .pageFlow > [aria-live]). */}
      <div aria-live="polite" aria-atomic="true">
        {failure && !(sheetOpen && selectedPerson?.id === statusFeedbackId) ? (
          <ConsoleNotice tone="danger" role="alert" action={
            statusRetry ? { label: savingId === statusRetry.person.id ? "다시 시도 중…" : "다시 시도", disabled: savingId === statusRetry.person.id, onClick: () => void applyStatus(statusRetry.person, statusRetry.status) }
              : failure === capacityFailure ? { label: "정원 고치기", href: `/console/events/${encodeURIComponent(eventId)}/form` }
                : { label: "닫기", onClick: () => setFailure(null) }
          }>{failure}</ConsoleNotice>
        ) : notice ? (
          <ConsoleNotice tone="success" role="status" action={
            approvedHandoffIds?.length ? { label: "메시지 보내기", id: "roster-approved-message", href: buildMessageHandoffHref(eventId, approvedHandoffIds) }
              : justAdded ? { label: entry.busy ? "입장 처리 중…" : "바로 입장 처리", disabled: receiptRefreshLock || unconfirmedEntry || entry.busy || entry.blocked || Boolean(entry.pending), onClick: () => askEntry(justAdded.person, justAdded.desk) }
                : { label: "닫기", onClick: () => setNotice(null) }
          }>{notice}</ConsoleNotice>
        ) : null}
      </div>
      {entry.outcome && !(sheetOpen && selectedPerson?.id === entry.outcome.participantId) ? <EntryOutcome entry={entry} /> : null}
      {bulkRetry ? (
        <ConsoleNotice tone="danger" role="alert" id="roster-bulk-retry-message" action={{ label: bulkBusy ? "확인 중…" : "다시 확인하기", disabled: bulkBusy, onClick: () => void approveSelected(true) }}>
          {bulkRetry.message} {bulkRetry.attempt.ids.length}명
          {bulkRetry.attempt.names.length ? ` (${bulkRetry.attempt.names.slice(0, 3).join(", ")}${bulkRetry.attempt.names.length > 3 ? ` 외 ${many(bulkRetry.attempt.names.length - 3, "명")}` : ""})` : ""}을 {bulkRetry.attempt.sourceStatus === "WAITLIST" ? "확정했는지" : "승인했는지"} 아직 확인하지 못했습니다. 같은 요청을 다시 보내 확인하며, 두 번 처리되지 않습니다.
        </ConsoleNotice>
      ) : null}
      {groupUncertain && pendingGroupRef.current && !groupDialogOpen ? (
        <ConsoleNotice tone="warning" role="status" action={{ label: "다시 확인하기", onClick: openGroupSteps }}>
          {`${many(pendingGroupRef.current.ids.length, "명")}을 ‘${pendingGroupRef.current.group}’ 그룹으로 바꿨는지 아직 확인하지 못했습니다.`}
        </ConsoleNotice>
      ) : null}
      {rewardUncertain && pendingRewardRef.current && !rewardTarget ? (
        <ConsoleNotice tone="warning" role="status" action={{ label: "다시 확인하기", onClick: () => { if (pendingRewardRef.current) setRewardTarget(pendingRewardRef.current.target); } }}>
          {`${pendingRewardRef.current.target.name}님의 경품이 등록됐는지 아직 확인하지 못했습니다.`}
        </ConsoleNotice>
      ) : null}
      {unresolvedRosterReceipt ? <ConsoleNotice tone="warning" role="status">앞서 한 일의 결과를 위의 「처리 결과 확인」에서 먼저 확인하면 같은 일을 다시 할 수 있습니다.</ConsoleNotice> : null}
      {receiptRefreshLock ? (
        <ConsoleNotice tone="warning" role="status" action={receiptRefreshing ? undefined : { label: "다시 불러오기", onClick: () => { setReceiptRefreshing(true); void load(true).then((ok) => { if (ok) setReceiptNeedsRefresh(false); }).finally(() => setReceiptRefreshing(false)); } }}>
          최신 명단을 불러온 뒤 고칠 수 있습니다.
        </ConsoleNotice>
      ) : null}
      {refreshError ? <ConsoleNotice tone="warning" role="status" action={{ label: refreshing ? "불러오는 중…" : "다시 불러오기", disabled: refreshing, onClick: () => void refreshQuietly() }}>{refreshError}</ConsoleNotice> : null}
      {state.exportIssue ? (
        <ConsoleNotice tone="warning" id="roster-export-unavailable" action={{ label: refreshing ? "확인 중…" : "다시 확인", disabled: refreshing, onClick: () => void refreshQuietly() }}>
          {state.exportIssue === "fields" ? "신청 양식을 읽을 수 없어" : state.exportIssue === "roster" ? "명단 전체를 읽을 수 없어" : "일부 참가자의 답을 읽을 수 없어"} 명단을 내보낼 수 없습니다. 다시 확인해도 같으면 조직 관리자에게 알려 주세요.
        </ConsoleNotice>
      ) : null}
      {archived ? <ConsoleNotice tone="info">보관한 행사라 볼 수만 있습니다. 내보내기는 할 수 있습니다.</ConsoleNotice>
        : !canWriteRoster ? <ConsoleNotice tone="info">이 계정은 볼 수만 있습니다. 명단을 바꾸려면 담당 운영자에게 권한을 요청하세요.</ConsoleNotice>
          : participantsLocked ? <ConsoleNotice tone="info">끝난 행사라 참가자를 바꿀 수 없습니다. 그룹 바꾸기와 내보내기는 할 수 있습니다.</ConsoleNotice> : null}
      <div className={styles.page}>
        {state.people.length ? (
          <>
            <div className={styles.bar}>
              <FindField id="roster-search" label="이름·소속·연락처로 찾기" placeholder="이름·소속·연락처" value={query} onValue={setQuery} className={styles.find} />
              <ProductButton type="button" id="roster-filter-toggle" variant="secondary" aria-haspopup="dialog" icon={<FilterIcon />} onClick={() => setFiltersOpen(true)}>
                필터{badgeCount > 0 ? <>{" "}<span className={styles.filterCount}>{badgeCount}</span><span className="sr-only"> 걸림: {advancedSummary}</span></> : null}
              </ProductButton>
              <span className={styles.tools}>
                {canMutateStatus && !phoneView ? <ProductButton id="roster-import-open" type="button" variant="secondary" icon={<UploadIcon />} onClick={() => setImportOpen(true)}>명단 가져오기</ProductButton> : null}
                <RowMenu name="명단" items={[
                  ...(canMutateStatus && phoneView ? [{ key: "import", label: "명단 가져오기", onSelect: () => setImportOpen(true) }] : []),
                  { key: "xlsx", label: exporting ? "엑셀 만드는 중…" : `엑셀 내보내기 · ${many(visiblePeople.length, "명")}`, disabled: exporting || rosterUnavailable || Boolean(state.exportIssue), onSelect: () => setWantedExport("xlsx") },
                  { key: "csv", label: `CSV 내보내기 · ${many(visiblePeople.length, "명")}`, disabled: rosterUnavailable || Boolean(state.exportIssue), onSelect: () => setWantedExport("csv") },
                ]} />
              </span>
            </div>
            <CountTabs
              ariaLabel="명단 보기"
              value={chosenPreset?.key ?? null}
              onChange={(key) => { const preset = rosterPresets.find((item) => item.key === key); if (preset) applyRosterPreset(preset); }}
              items={rosterPresets.map((preset) => ({
                key: preset.key,
                label: preset.label,
                // 0은 적지 않는다: 볼 사람이 있을 때만 숫자가 붙는다.
                count: preset.key === "all" || preset.count > 0 ? preset.count : undefined,
                srLabel: `${preset.label} ${many(preset.count, "명")}`,
              }))}
              aside={
                // 나중에 나타나는 수도 읽히도록 자리는 늘 둔다.
                <span role="status">{badgeCount > 0 || search ? `${many(visiblePeople.length, "명")} 찾음` : ""}</span>
              }
            />
          </>
        ) : null}
        {ticketFilter && visiblePeople.some((person) => person.ticketReview === "unknown") ? <ConsoleNotice tone="warning" role="status">일부 티켓의 상태를 읽지 못해 확인할 사람에 함께 넣었습니다.</ConsoleNotice> : null}
        {visiblePeople.length ? (
          <div>
            <h2 id="participants-list-heading" className="sr-only" tabIndex={-1}>참가자 목록</h2>
            {totalPages > 1 ? <a className="skip-link" href="#roster-next-page" data-skip-to="roster-next-page" onClick={focusRosterPagination}>쪽 넘기기로 건너뛰기</a> : null}
            {canGroup || (phoneView && canAssignGroup) ? (
              <div className={styles.viewRow}>
                {canGroup ? <Seg label="명단 보는 방법" value={byCompany ? "company" : "person"} onChange={(value) => setByCompany(value === "company")}
                  options={[{ value: "person", name: "한 명씩" }, { value: "company", name: "소속별" }]} /> : null}
                {phoneView && canAssignGroup && !byCompany ? (
                  <label className={styles.pickAll}>
                    <input type="checkbox" checked={pagePeople.length > 0 && pageSelectedCount === pagePeople.length}
                      ref={(input) => { if (input) input.indeterminate = pageSelectedCount > 0 && pageSelectedCount < pagePeople.length; }}
                      onChange={(event) => selectPage(event.target.checked)} />
                    이 쪽 {pagePeople.length}명 모두 고르기
                  </label>
                ) : null}
              </div>
            ) : null}
            {byCompany ? (
              <CompanyRoster groups={pageCompanies} phone={phoneView} came={["LIVE", "ENDED", "ARCHIVED"].includes(stageKey)} picked={canAssignGroup ? effectiveIds : null}
                isOpen={companyShown} onToggle={(key) => setCompanyOpen((current) => ({ ...current, [key]: !companyShown(key) }))}
                onPick={selectPeople} renderPerson={phoneView ? personCard : personRow} />
            ) : phoneView ? (
              <ul className={styles.cards}>{pagePeople.map(personCard)}</ul>
            ) : (
              <div className={styles.tableWrap} tabIndex={0} role="region" aria-label="참가자 명단 표">
                <table className={styles.table}>
                  <caption className="sr-only">참가자 목록. 연락처는 가운데를 가리고, 이름을 누르면 자세히 볼 수 있습니다.</caption>
                  <thead>
                    <tr>
                      {canAssignGroup ? <th scope="col" className={styles.pickColumn}>
                        <label className={styles.pick}>
                          <input type="checkbox" aria-label="이 쪽 모두 고르기" checked={pagePeople.length > 0 && pageSelectedCount === pagePeople.length}
                            ref={(input) => { if (input) input.indeterminate = pageSelectedCount > 0 && pageSelectedCount < pagePeople.length; }}
                            onChange={(event) => selectPage(event.target.checked)} />
                        </label>
                      </th> : null}
                      <th scope="col" aria-sort={nameSort === "original" ? undefined : nameSort}>
                        <button type="button" className={styles.sort} onClick={() => { setNameSort((current) => current === "ascending" ? "descending" : "ascending"); setPage(1); }}>
                          참가자<svg aria-hidden="true" viewBox="0 0 16 16" width="16" height="16" fill="none"><path d={nameSort === "descending" ? "M8 3v10m-4-4 4 4 4-4" : nameSort === "ascending" ? "M8 13V3m-4 4 4-4 4 4" : "M5.5 6.5L8 4l2.5 2.5M5.5 9.5L8 12l2.5-2.5"} stroke="currentColor" strokeWidth="1.5" /></svg>
                          <span className="sr-only">이름순으로 늘어놓기</span>
                        </button>
                      </th>
                      <th scope="col">연락처</th><th scope="col">신청 상태</th><th scope="col">출입</th>
                      {listFields.map((field) => <th scope="col" key={field.id} className={styles.answerColumn} title={field.label}>{field.label}</th>)}
                      {ticketFilter ? <th scope="col">확인할 것</th> : null}
                      <th scope="col" className={styles.actionColumn}><span className="sr-only">할 일</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {pagePeople.map(personRow)}
                  </tbody>
                </table>
              </div>
            )}
            {totalPages > 1 ? <RosterPager from={pageStart} to={pageEnd} total={rowTotal} unit={byCompany ? "곳" : "명"} page={safePage} pages={totalPages} onPage={showRosterPage} /> : null}
          </div>
        ) : state.people.length ? (
          <ConsoleEmptyState
            kind="filtered"
            icon={isAttendanceReviewOnly ? <CheckIcon /> : undefined}
            title={isAttendanceReviewOnly ? "확인할 출입 기록이 없습니다" : "조건에 맞는 참가자가 없습니다"}
            description={isAttendanceReviewOnly ? undefined : "찾는 말이나 필터를 바꿔 보세요."}
            action={hasAnyFilter ? <ProductButton type="button" variant="secondary" onClick={() => { clearRosterFilters(); window.requestAnimationFrame(() => document.getElementById("roster-search")?.focus({ preventScroll: true })); }}>전체 보기</ProductButton> : undefined}
          />
        ) : (
          <ConsoleEmptyState
            title={participantsLocked ? "참가자가 없습니다" : "아직 참가자가 없습니다"}
            description={participantsLocked ? undefined : state.intakeOpen
              ? "명단 파일을 가져오거나, 신청 링크를 보내 참가자가 직접 신청하게 하세요."
              : "명단 파일을 가져오거나 한 명씩 추가하세요. 직접 신청하게 하려면 「양식 설정」에서 신청을 여세요."}
            action={canMutateStatus ? (
              <span className={styles.emptyActions}>
                <ProductButton type="button" variant="secondary" onClick={() => setImportOpen(true)} icon={<UploadIcon />}>명단 가져오기</ProductButton>
                {state.intakeOpen ? <ProductButton type="button" variant="ghost" onClick={copyRegistrationLink} icon={<LinkIcon />}>신청 링크 복사</ProductButton> : null}
              </span>
            ) : undefined}
          />
        )}
        {canAssignGroup && (effectiveSelection.length > 0 || hiddenSelectedCount > 0) ? (
          <SelectionBar count={handoffIds.length} phone={phoneView} actions={selectionActions} notes={selectionNotes} onClear={clearSelection}
            scope={[hiddenSelectedCount ? `지금 보기에 ${many(effectiveSelection.length, "명")}` : "", hiddenSelectedCount ? `보기 밖 ${many(hiddenSelectedCount, "명")}` : "", !hiddenSelectedCount && otherPageSelectedCount > 0 ? `다른 쪽 ${many(otherPageSelectedCount, "명")} 포함` : ""].filter(Boolean).join(" · ") || undefined}
            all={visiblePeople.length > effectiveSelection.length ? { label: `${many(visiblePeople.length, "명")} 모두 고르기`, onPress: selectVisible } : null} />
        ) : null}
      </div>
      {confirmAction.dialog}
      {filtersOpen ? <FilterDialog groups={filterGroups} found={visiblePeople.length} dirty={advancedActiveCount > 0} onClose={() => setFiltersOpen(false)}
        onReset={() => { setGroupFilter(""); setAttendanceFilter(""); setTicketFilter(""); }} /> : null}
      {importOpen ? <ImportWizard eventId={eventId} knownCompanies={state.people.filter((person) => person.status !== "CANCELLED").map((person) => person.company)} onDismiss={() => setImportOpen(false)} onCommitted={() => void load(true)} /> : null}
      {sheetOpen && selectedPerson && sheetView ? (
        <ConsoleDialog title={<>참가자 상세<span className="sr-only"> · {selectedPerson.name}</span></>} titleId={`participant-details-${selectedPerson.id}`}
          initialFocusRef={sheetNavFocusRef.current ? sheetNavFocusRef : inspectorHeadingRef} busy={sheetBusy} onClose={closeInspector}
          footer={sheetIndex >= 0 && orderedPeople.length > 1 ? (
            <div className={styles.sheetNav} onKeyDown={sheetArrowKeys}>
              <span role="status">{sheetIndex + 1} / {orderedPeople.length}</span>
              <ProductButton type="button" variant="ghost" aria-label="이전 참가자" icon={<ChevronRightIcon className={styles.back} />}
                disabled={sheetIndex < 1 || sheetBusy} onClick={(event) => stepSheet(-1, event.currentTarget)}>이전</ProductButton>
              <ProductButton type="button" variant="ghost" aria-label="다음 참가자" endContent={<ChevronRightIcon />}
                disabled={sheetIndex >= orderedPeople.length - 1 || sheetBusy} onClick={(event) => stepSheet(1, event.currentTarget)}>다음</ProductButton>
            </div>
          ) : undefined}>
          <div className={styles.sheet} data-sheet-body="" onKeyDown={sheetArrowKeys}>
            <div className={styles.sheetIdentity}>
              <ConsoleAvatar className={styles.sheetAvatar} name={selectedPerson.name} tone={avatarTone(selectedPerson.status)} size="lg" />
              <div className={styles.sheetWho}>
                <h3>{selectedPerson.name}</h3>
                <p>{identityOrg(selectedPerson)}</p>
              </div>
              <StatusPill tone={statusTone(selectedPerson.status)} dot>{statusLabel(selectedPerson.status)}</StatusPill>
            </div>
            <div className={styles.sheetCells} role="group" aria-label="출입과 티켓">
              <div>
                <span>출입</span>
                <strong data-tone={selectedPerson.inside ? "positive" : selectedPerson.presenceUnknown ? "warn" : undefined}>{presenceLabel(selectedPerson)}</strong>
                {recentEntry ? <small>최근 처리 {[formatEntryTime(recentEntry.at), recentEntry.deskName].filter(Boolean).join(" · ")}</small> : null}
              </div>
              <div>
                <span>티켓</span>
                <strong data-tone={ticketCell.warn ? "warn" : undefined}>{ticketCell.text}</strong>
                {ticketCell.sub ? <small>{ticketCell.sub}</small> : null}
              </div>
            </div>
            {ticketNoteShown ? <p role="note" className={styles.sheetNote} id={`ticket-state-note-${selectedPerson.id}`}>
              {selectedPerson.ticketReview === "expired" ? "티켓의 기한이 지났습니다." : selectedPerson.ticketReview === "revoked" ? "티켓을 쓸 수 없게 했습니다." : selectedPerson.ticketReview === "cancelled" ? "신청 상태와 취소 기록이 서로 다릅니다." : "티켓 상태를 읽지 못했습니다."}
              {selectedPerson.ticketReview === "unknown" ? " 잠시 뒤 다시 확인하세요."
                : selectedPerson.ticketReview === "cancelled" ? (sheetView.showCancellationConflict ? " 참가자에게 물어본 뒤 아래 「신청 취소 기록 확인」을 누르세요." : " 행사 담당자나 조직 관리자에게 알려 주세요.")
                  : sheetView.showReissue ? " 필요하면 아래 「티켓 재발급」을 누르세요." : " 행사 담당자에게 알려 주세요."}
            </p> : null}
            {sheetAction === "approve" ? (
              <ProductButton type="button" variant="primary" className={styles.sheetPrimary} disabled={savingId === selectedPerson.id} onClick={() => changeStatus(selectedPerson, "APPROVED")}>
                {savingId === selectedPerson.id ? (selectedPerson.status === "WAITLIST" ? "확정 중…" : "승인 중…") : (selectedPerson.status === "WAITLIST" ? "참가 확정" : "참가 승인")}
              </ProductButton>
            ) : null}
            {sheetAction === "reconcile" ? (
              <div className={styles.sheetPrimaryBlock}>
                <ProductButton type="button" variant="primary" className={styles.sheetPrimary} aria-describedby={`sheet-primary-reason-${selectedPerson.id}`}
                  disabled={unconfirmedExit || unconfirmedReconciliation || receiptRefreshLock} onClick={() => setReconcileTarget(selectedPerson.id)}>출입 상태 확인</ProductButton>
                <p className={styles.sheetNote} id={`sheet-primary-reason-${selectedPerson.id}`}>{sheetPrimaryReason(sheetAction, selectedPerson.presenceUnknown)}</p>
              </div>
            ) : null}
            <EntrySheetBlock person={selectedPerson} state={entryState(selectedPerson, entryContext)} entry={entry} eventId={eventId}
              locked={receiptRefreshLock || unconfirmedEntry || savingId === selectedPerson.id} />
            {failure && selectedPerson.id === statusFeedbackId ? (
              <ConsoleNotice tone="danger" role="alert" id="roster-inspector-status-error" action={
                statusRetry ? { label: savingId === statusRetry.person.id ? "다시 시도 중…" : "다시 시도", disabled: savingId === statusRetry.person.id, onClick: () => void applyStatus(statusRetry.person, statusRetry.status) }
                  : failure === capacityFailure ? { label: "정원 고치기", href: `/console/events/${encodeURIComponent(eventId)}/form` } : undefined
              }>{failure}</ConsoleNotice>
            ) : null}
            {unresolvedRosterReceipt || receiptRefreshLock ? (
              <p role="note" className={styles.sheetNote}>앞서 한 일의 결과를 확인하는 중이라 일부는 지금 누를 수 없습니다. 이 창을 닫고 명단 위 안내에서 먼저 확인해 주세요.</p>
            ) : null}
            <section className={styles.sheetSection} aria-labelledby={`sheet-info-${selectedPerson.id}`}>
              <div className={styles.sheetHead}>
                <h3 id={`sheet-info-${selectedPerson.id}`} ref={inspectorHeadingRef} tabIndex={-1}>신청 정보</h3>
                {sheetView.showEdit ? <ProductButton type="button" variant="ghost" aria-label="신청 정보 고치기" endContent={<ChevronRightIcon />}
                  disabled={unconfirmedUpdate || receiptRefreshLock} onClick={() => setEditTargetId(selectedPerson.id)}>고치기</ProductButton> : null}
              </div>
              {selectedPerson.erased ? <p role="note" className={styles.sheetNote}>개인정보를 삭제한 참가자입니다. 이름·연락처·신청 답은 남아 있지 않고 티켓은 쓸 수 없습니다.</p> : null}
              <dl className={styles.sheetFacts}>
                {selectedPerson.erased ? null : <>
                  <div>
                    <dt>연락처</dt>
                    <dd className={styles.sheetContact}>
                      <span>{maskPhone(selectedPerson.phone)}</span>
                      {sheetView.showMessage ? <ProductLink variant="secondary" href={buildMessageHandoffHref(eventId, [selectedPerson.id])}><MessageIcon />메시지 보내기</ProductLink> : null}
                    </dd>
                  </div>
                  <div>
                    <dt>이메일</dt>
                    <dd>
                      {selectedPerson.email.trim() || "적지 않음"}
                      {selectedPerson.email.trim() && !emailLooksValid(selectedPerson.email) ? <small className={styles.flag}>형식 확인 필요</small> : null}
                    </dd>
                  </div>
                  {state.exportIssue === "fields" ? null : sheetAnswerRows(selectedPerson, state.publishedFields).map((row) => (
                    <div key={row.id}><dt>{row.label}</dt><dd>{row.text}</dd></div>
                  ))}
                </>}
                <div>
                  <dt>정보 수집 동의</dt>
                  <dd className={styles.sheetContact}>
                    <span>{selectedPerson.consent
                      ? `${consentTime(selectedPerson.consent.at)}${selectedPerson.consent.version !== null ? ` · ${selectedPerson.consent.version}번째 안내` : ""}${selectedPerson.consent.noticeText === null ? " · 그때의 안내 글은 남아 있지 않습니다." : ""}`
                      : "기록 없음"}</span>
                    {selectedPerson.consent?.noticeText != null ? <ProductButton type="button" variant="ghost" aria-label="동의한 안내 보기" endContent={<ChevronRightIcon />} onClick={() => setConsentOpen(true)}>안내 보기</ProductButton> : null}
                  </dd>
                </div>
              </dl>
              {!selectedPerson.erased && state.exportIssue === "fields" ? <p role="note" className={styles.sheetNote}>신청서의 다른 답을 읽지 못했습니다. 명단 위의 「다시 확인」을 눌러 주세요.</p> : null}
            </section>
            <section className={styles.sheetSection} aria-labelledby={`sheet-onsite-${selectedPerson.id}`}>
              <div className={styles.sheetHead}>
                <h3 id={`sheet-onsite-${selectedPerson.id}`}>현장 기록</h3>
                <ProductLink variant="ghost" href={`/console/events/${encodeURIComponent(eventId)}/operations`}>입장·퇴장<ChevronRightIcon /></ProductLink>
              </div>
              <p>{presenceSentence(selectedPerson)}</p>
              {selectedPerson.attendanceReview && !selectedPerson.presenceUnknown && sheetAction !== "reconcile" ? (
                <p role="note" className={styles.sheetNote}>지금 상태와 그동안의 입장 기록이 서로 다릅니다.</p>
              ) : null}
              {selectedPerson.status === "APPROVED" && (canMutateStatus || (canEditParticipant && !participantsLocked)) ? (
                <RosterNameTag key={selectedPerson.id} eventId={eventId} person={selectedPerson} eventName={state.eventName} />
              ) : null}
            </section>
            {sheetView.showReward || personRewardList.length ? (
              <section className={styles.sheetSection} aria-labelledby={`sheet-reward-${selectedPerson.id}`}>
                <div className={styles.sheetHead}>
                  <h3 id={`sheet-reward-${selectedPerson.id}`}>경품{personRewardList.length ? ` ${many(personRewardList.length, "개")}` : ""}</h3>
                  {sheetView.showReward ? <ProductButton type="button" variant="ghost" endContent={<ChevronRightIcon />} disabled={unconfirmedReward}
                    onClick={() => setRewardTarget(pendingRewardRef.current?.uncertain ? pendingRewardRef.current.target : selectedPerson)}>경품 등록</ProductButton> : null}
                </div>
                {personRewardList.length ? (
                  <ul className={styles.sheetRewards}>
                    {personRewardList.map((reward) => <li key={reward.id}><span>{reward.name}</span><span>{rewardStatusLabel(reward.status)}</span></li>)}
                  </ul>
                ) : null}
              </section>
            ) : null}
            {sheetView.showReconcileRow || sheetView.showReissue || moreItems.length || sheetView.showStatusSelect || sheetView.showErase ? <section className={styles.sheetSection} key={`manage-${selectedPerson.id}`} aria-labelledby={`sheet-manage-${selectedPerson.id}`}
              ref={(element) => { if (element) sheetReturnRef.current = null; }}>
              <h3 id={`sheet-manage-${selectedPerson.id}`}>더 할 수 있는 일</h3>
              <div className={styles.sheetActions}>
                {sheetView.showReconcileRow ? <ProductButton type="button" variant="ghost" ref={sheetReturnKey === "reconcile" ? focusOnMount : undefined} disabled={unconfirmedExit || unconfirmedReconciliation || receiptRefreshLock}
                  onClick={() => { sheetReturnRef.current = "reconcile"; setReconcileTarget(selectedPerson.id); }}>출입 상태 확인</ProductButton> : null}
                {sheetView.showReissue ? (
                  <ProductButton type="button" variant="ghost" ref={sheetReturnKey === "ticket" ? focusOnMount : undefined} disabled={unconfirmedTicket || receiptRefreshLock || selectedPerson.ticketReview === "unknown"}
                    aria-describedby={selectedPerson.ticketReview === "unknown" ? `ticket-state-note-${selectedPerson.id}` : undefined} onClick={() => {
                      if (writeBusyRef.current) return;
                      sheetReturnRef.current = "ticket";
                      setTicketTarget({
                        id: selectedPerson.id,
                        name: selectedPerson.name,
                        ticketRevision: selectedPerson.ticketRevision,
                        company: selectedPerson.company,
                        maskedPhone: maskPhone(selectedPerson.phone),
                      });
                    }}>티켓 재발급</ProductButton>
                ) : null}
                {moreItems.map((item, index) => <ProductButton key={item.key} type="button" variant="ghost" ref={index === 0 && sheetReturnKey === "more" ? focusOnMount : undefined} disabled={item.disabled} onClick={item.onSelect}>{item.label}</ProductButton>)}
              </div>
              {sheetView.showStatusSelect ? (
                <label className={styles.sheetStatus}>
                  신청 상태
                  <select
                    ref={inspectorStatusRef}
                    aria-describedby={failure && selectedPerson.id === statusFeedbackId ? "roster-inspector-status-error" : undefined}
                    value={isKnownStatus(selectedPerson.status) ? selectedPerson.status : ""}
                    disabled={savingId === selectedPerson.id}
                    onChange={(event) => changeStatus(selectedPerson, event.target.value)}
                  >
                    {!isKnownStatus(selectedPerson.status) ? (
                      <option value="" disabled>상태 확인 필요</option>
                    ) : null}
                    {STATUSES.map((status) => (
                      <option key={status} value={status} disabled={selectedPerson.ticketReview === "cancelled" && selectedPerson.status !== "CANCELLED" && status !== "CANCELLED" && status !== selectedPerson.status}>
                        {statusLabel(status)}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              {failure && selectedPerson.id === statusFeedbackId ? null : selectedPerson.presenceUnknown && canMutateStatus ? (
                sheetAction === "reconcile" ? null : <p role="note" className={styles.sheetNote}>출입 기록을 읽지 못했습니다. {sheetView.showReconcileRow ? "「출입 상태 확인」을 눌러 확인해 주세요." : "입장·퇴장 권한이 있는 사람에게 알려 주세요."}</p>
              ) : selectedPerson.inside && canMutateStatus ? (
                <p role="note" className={styles.sheetNote}>지금 안에 있는 사람입니다. 신청 상태를 바꾸거나 취소하려면 먼저 퇴장 처리해 주세요.</p>
              ) : null}
              {sheetView.showErase ? (
                <ProductButton type="button" variant="destructive" className={styles.erase} ref={sheetReturnKey === "erase" ? focusOnMount : undefined} disabled={unresolvedRosterReceipt || receiptRefreshLock}
                  onClick={() => { sheetReturnRef.current = "erase"; setEraseTarget({ id: selectedPerson.id, name: selectedPerson.name }); }}>개인정보 삭제</ProductButton>
              ) : null}
            </section> : null}
          </div>
        </ConsoleDialog>
      ) : null}
      {consentOpen && sheetOpen && selectedPerson?.consent?.noticeText ? (
        <ConsoleDialog title="동의한 안내" onClose={() => setConsentOpen(false)}>
          <p className={styles.consentNotice}>{selectedPerson.consent.noticeText}</p>
        </ConsoleDialog>
      ) : null}
      {/* 신청 취소는 줄의 ⋯에서도 상세 창에서도 같은 창으로 먼저 묻는다. */}
      {cancelConfirm && cancelPerson ? (
        <ConsoleConfirm
          summary={`${cancelPerson.name}님의 신청을 취소할까요? 받은 티켓은 쓸 수 없게 됩니다. ${cancelPerson.ticketReview === "cancelled" ? "취소 기록을 확인하기 전에는 다시 승인할 수 없습니다." : "되돌리려면 다시 승인해야 합니다."}`}
          confirmLabel="신청 취소"
          tone="danger"
          cancelLabel="그대로 두기"
          busy={savingId === cancelPerson.id}
          onConfirm={() => { setCancelConfirm(null); void applyStatus(cancelPerson, "CANCELLED"); }}
          onCancel={() => setCancelConfirm(null)}
        />
      ) : null}
      {editTargetId ? <ParticipantEditor key={`${eventId}-${editTargetId}`} eventId={eventId} participantId={editTargetId} companyCounts={companyCounts} onClose={() => { setEditTargetId(null); focusInspectorHeading(); }} onRefresh={() => load(true)} /> : null}
      {reviewedExitTarget ? <ReviewedExit key={`${eventId}-${reviewedExitTarget}`} eventId={eventId} participantId={reviewedExitTarget}
        onRefresh={() => load(true)} onClose={() => { setReviewedExitTarget(null); focusInspectorHeading(); }}
        onDone={() => { setReviewedExitTarget(null); setFailure(null); setNotice("퇴장 기록을 저장했습니다."); focusInspectorHeading(); }} /> : null}
      {reconcileTarget ? <ReviewedExit key={`${eventId}-reconcile-${reconcileTarget}`} eventId={eventId} participantId={reconcileTarget} mode="reconcile"
        onRefresh={() => load(true)} onClose={() => { setReconcileTarget(null); focusInspectorHeading(); }}
        onDone={() => { setReconcileTarget(null); setFailure(null); setNotice(`${selectedPerson?.name ? `${selectedPerson.name}님` : "참가자"}의 출입 상태를 바로잡았습니다.`); closeInspector(); }} /> : null}
      {cancellationConflictTarget ? <CancellationConflictReview key={`${eventId}-cancellation-${cancellationConflictTarget}`} eventId={eventId} participantId={cancellationConflictTarget}
        onRefresh={() => load(true)} onClose={() => { setCancellationConflictTarget(null); focusInspectorHeading(); }}
        onDone={() => { setCancellationConflictTarget(null); setFailure(null); setNotice("신청 취소 기록을 확인했습니다. 예전 티켓은 쓸 수 없습니다. 필요하면 새 티켓을 발급해 보내세요."); }} /> : null}
      {eraseTarget ? <PersonErase key={`${eventId}-erase-${eraseTarget.id}`} eventId={eventId} person={eraseTarget}
        onRefresh={() => load(true)} onClose={() => setEraseTarget(null)}
        onDone={(name) => { setEraseTarget(null); setFailure(null); setNotice(`${name}님의 개인정보를 삭제했습니다. 명단에는 ‘삭제된 참가자’로 남습니다.`); closeInspector(); }} /> : null}
      {ticketTarget ? <TicketReissue key={`${eventId}-${ticketTarget.id}`} eventId={eventId} slug={state.eventSlug} person={ticketTarget}
        onRefresh={() => load(true)} onClose={() => setTicketTarget(null)}
        onIssued={(ticketRevision) => setState((current) => current.kind === "ready" ? {
          ...current,
          people: current.people.map((person) => person.id === ticketTarget.id && person.ticketRevision < ticketRevision
            ? { ...person, ticketRevision } : person),
        } : current)} /> : null}
      {bulkCancelTargets ? <BulkCancelDialog key={`${eventId}-cancel`} eventId={eventId} targets={bulkCancelTargets} onClose={() => setBulkCancelTargets(null)} onRefresh={() => load(true)} onResolved={(ids) => {
        setSelectedIds((current) => current.filter((id) => !ids.includes(id))); setBulkCancelTargets(null); setNotice(`${many(ids.length, "명")}의 신청을 취소했습니다.`);
      }} /> : null}
      {addOpen && addCompany === "ask" ? (
        <StepDialog stepKey="company" small question="소속이 있나요?" onClose={closeAdd}>
          <StepChoice title="소속 있음" note={`회사·학교·단체를 ${companyCounts.size ? "고릅니다" : "적습니다"}`} icon={<BuildingIcon />} go flat data-choice="yes" onPress={() => answerCompany(true)} />
          <StepChoice title="소속 없음" note="「없음」으로 등록합니다" icon={<PersonIcon />} go flat data-choice="no" onPress={() => answerCompany(false)} />
        </StepDialog>
      ) : addOpen ? (
        <ConsoleDialog
          title="참가자 추가"
          initialFocusRef={addNameRef}
          onBack={addHasCompany === null || addUnconfirmed || addReady?.company.required ? undefined : () => { setAddError(null); setAddHasCompany(null); }}
          onClose={closeAdd}
          busy={addBusy}
          canClose={() => !addBusy}
          footer={
            <>
              <ProductButton type="button" variant="ghost" disabled={addBusy} onClick={closeAdd}>취소</ProductButton>
              <ProductButton type="submit" form="participant-add-form" variant="primary" busy={addBusy} disabled={addFormBlocked}>{addUnconfirmed ? "다시 확인하기" : "등록"}</ProductButton>
            </>
          }
        >
          <ValidatedForm id="participant-add-form" className={uiStyles.formStack} onSubmit={(event) => { event.preventDefault(); void createParticipant(); }}>
            <fieldset className={`${uiStyles.formStack} ${styles.addFields}`} disabled={addBusy || addUnconfirmed}>
              <legend className="sr-only">참가자 정보</legend>
              <div className={uiStyles.formGrid}>
                <div>
                  <FieldLabel htmlFor="participant-add-name" required>이름</FieldLabel>
                  <input id="participant-add-name" ref={addNameRef} type="text" maxLength={60} autoComplete="off" value={addDraft.name} required
                    aria-invalid={addError?.field === "name" || undefined} onChange={(event) => setAddDraft({ ...addDraft, name: event.target.value })} />
                </div>
                <div>
                  <FieldLabel htmlFor="participant-add-phone" required>연락처</FieldLabel>
                  <input id="participant-add-phone" type="tel" inputMode="numeric" maxLength={20} autoComplete="off" value={addDraft.phone} required
                    aria-invalid={addError?.field === "phone" || undefined} onChange={(event) => setAddDraft({ ...addDraft, phone: event.target.value })} />
                </div>
                <div>
                  {addCompany === "none" ? <>
                    <label htmlFor="participant-add-company">{addReady?.company.label ?? "소속"}</label>
                    <input id="participant-add-company" type="text" readOnly className={styles.companyNone} value="없음" />
                  </> : <>
                    <FieldLabel htmlFor="participant-add-company" required>{addReady?.company.label ?? "소속"}</FieldLabel>
                    <CompanyField id="participant-add-company" value={addDraft.company} counts={companyCounts} required
                      invalid={addError?.field === "company"} onChange={(company) => setAddDraft({ ...addDraft, company })} />
                  </>}
                </div>
                <div>
                  <FieldLabel htmlFor="participant-add-email" required={addReady?.email.required === true}>{addReady?.email.label ?? "이메일"}</FieldLabel>
                  <input id="participant-add-email" type="email" maxLength={120} autoComplete="off" value={addDraft.email} required={addReady?.email.required === true}
                    aria-invalid={addError?.field === "email" || undefined} onChange={(event) => setAddDraft({ ...addDraft, email: event.target.value })} />
                </div>
              </div>
              {addReady && !addFormBlocked ? <RosterAddAnswers fields={addReady.fields} answers={addDraft.answers} errorField={addError?.field ?? null}
                onChange={(id, value) => setAddDraft((draft) => ({ ...draft, answers: { ...draft.answers, [id]: value } }))} /> : null}
              <ConsoleChoiceGroup id="participant-add-type" label="등록 방식" value={addDraft.registrationType}
                onChange={(value) => setAddDraft({ ...addDraft, registrationType: value })}
                options={[{ value: "ONSITE", label: "현장 등록" }, { value: "PRE", label: "사전 등록" }]} />
            </fieldset>
            {addFormBlocked && !addFormChecking ? (
              <ConsoleNotice tone="danger" role="alert" action={{ label: "다시 불러오기", onClick: () => { void refreshAddForm(); } }}>신청 양식을 불러오지 못해 지금은 등록할 수 없습니다.</ConsoleNotice>
            ) : addReady && !addFormBlocked && state.addFormAhead ? (
              <ConsoleNotice tone="info" action={{ label: "양식 설정", href: `/console/events/${encodeURIComponent(eventId)}/form` }}>양식 설정에서 바꾼 항목은 신청을 열면 여기에도 나옵니다.</ConsoleNotice>
            ) : null}
            {addError ? (
              <ConsoleNotice tone="danger" role="alert" action={
                addError.capacity ? { label: "정원 고치기", href: `/console/events/${encodeURIComponent(eventId)}/form` }
                  : existingForAdd ? { label: "그 사람 보기", onClick: () => { closeAdd(); inspectorReturnFocusRef.current = null; setToolsOpenId(existingForAdd.id); } } : undefined
              }>
                {existingForAdd ? <>이미 등록된 연락처입니다. <span className={styles.oneLine}>{`${existingForAdd.name}님(${maskPhone(existingForAdd.phone)})`}</span>이 쓰고 있습니다.</> : addError.message}
              </ConsoleNotice>
            ) : null}
          </ValidatedForm>
        </ConsoleDialog>
      ) : null}
      {groupDialogOpen ? (
        <GroupSteps
          people={groupUncertain && pendingGroupRef.current ? pendingGroupRef.current.people : groupPeopleRef.current ?? []}
          groups={state.groups}
          picked={groupUncertain && pendingGroupRef.current ? pendingGroupRef.current.group : groupDraft}
          making={groupNew}
          left={hiddenSelectedCount}
          unsure={groupUncertain}
          clash={groupConflict}
          busy={groupBusy}
          error={groupError ?? ""}
          onPick={(group) => { setGroupError(null); setGroupDraft(group); }}
          onMake={(name) => { setGroupError(null); setGroupDraft(""); setGroupNew(name); }}
          onAssign={() => void assignGroup()}
          onReadLatest={() => void readLatestGroupPeople()}
          onAcceptLatest={acceptLatestGroups}
          onClose={closeGroupDialog}
        />
      ) : null}
      {rewardTarget ? (
        <StepDialog
          stepKey={rewardUncertain ? "reward-unsure" : "reward"}
          question={rewardUncertain ? `${rewardTarget.name}님의 경품이 등록됐는지 확인하지 못했습니다` : `${rewardTarget.name}님에게 어떤 경품을 주나요?`}
          sub={rewardUncertain ? "같은 요청을 다시 보내 확인합니다. 두 번 등록되지 않습니다." : "「경품 지급」에 받을 경품으로 올라갑니다."}
          onClose={closeRewardDialog}
          quit={rewardUncertain ? QUIT_UNSURE : rewardDraft.trim() ? QUIT_MAKING : null}
          busy={rewardBusy}
          error={rewardError?.message ?? ""}
          primary={{ label: rewardUncertain ? "다시 확인하기" : "등록", onPress: () => void createReward(), disabled: !rewardDraft.trim() }}
        >
          {rewardUncertain ? undefined : <StepInput label="경품 이름" value={rewardDraft} onValue={(name) => { setRewardError(null); setRewardDraft(name); }} maxLength={80} placeholder="예: 텀블러" />}
        </StepDialog>
      ) : null}
    </ConsolePage>
  );
}

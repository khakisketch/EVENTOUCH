"use client";

import { viewHistoryBucket } from "./history-bucket";
import { isBasicTemplate } from "../../../../../lib/basic-templates.cjs";
import { measureMessage, messageContentIssue } from "../../../../../lib/message-composition";
import { findSmsTextIssue } from "../../../../../lib/sms-text-validation.cjs";
import { revealDetailsFor } from "../../../../ui/reveal-details";
import ValidatedForm from "../../../../ui/ValidatedForm";
import ProductButton from "../../../../ui/ProductButton";

import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import ProductLink from "../../../../ui/ProductLink";
import { useRouter, useSearchParams } from "next/navigation";
import { loginHrefForLocation } from "../../../../auth-redirect";
import { readRecipientStatusHandoff } from "../../../console-handoff";
import { useConsoleDraftGuard, useConsoleLeaveConfirmation, UNCONFIRMED_WRITE_CLOSE_MESSAGE } from "../../../console-draft-guard";
import StageTransitionConfirmation from "../../../console-ui/StageTransitionConfirmation";
import ConsoleConfirm from "../../../console-ui/ConsoleConfirm";
import { useActionConfirm } from "../../../console-ui/useActionConfirm";
import ConsoleDialog from "../../../console-ui/ConsoleDialog";
import ConsoleEmptyState from "../../../console-ui/ConsoleEmptyState";
import StatusPill from "../../../console-ui/StatusPill";
import ConsoleNotice from "../../../console-ui/ConsoleNotice";
import ConsoleToast from "../../../console-ui/ConsoleToast";
import ConsolePage from "../../../console-ui/ConsolePage";
import ConsoleSection from "../../../console-ui/ConsoleSection";
import ConsoleRefreshButton from "../../../console-ui/ConsoleRefreshButton";
import { MessageIcon } from "../../../admin-icons";
import ConsoleStatePanel from "../../../console-ui/ConsoleStatePanel";
import { consoleFetch, subscribeConsoleFreshness } from "../../../../../lib/console-api";
import { useLiveReload } from "../../../../../lib/live-changes";
import { hasValidScheduledInstant } from "../../../../../lib/message-attention";
import { fitImage, formatImageBytes } from "../../../../../lib/image-fit";
import { abandonOperatorAttempt, acknowledgeOperatorReceipt, confirmsCharsetReviewedMessageCreate, confirmsProviderCheck, confirmsTemplateSave, confirmsTemplateArchive, isOrganizationContextBlock } from "../../../../../lib/operator-context";
import { forgetOperatorReceipt, manageOperatorReceipt } from "../../../../../lib/operator-receipts";
import { useEventReceipts } from "../../../../../lib/use-event-receipts";
import uiStyles from "../../../console-ui/console-ui.module.css";
import { ArrowRightIcon, ChevronRightIcon, PlusIcon, SearchIcon, UploadIcon } from "../../../console-ui/ConsoleIcons";
import AutoNotifyPanel from "./AutoNotifyPanel";
import CampaignDetailDrawer from "./list/CampaignDetailDrawer";
import OptionCards, { type OptionCard } from "./OptionCards";
import TemplateLibraryList from "./templates/TemplateLibraryList";
import TemplateEditorDrawer from "./templates/TemplateEditorDrawer";
import { AlimtalkCard } from "./templates/AlimtalkParts";
import styles from "./MessagingWorkspace.module.css";
import look from "./MessageScreens.module.css";
import {
  type AudiencePreset,
  type Campaign,
  type CampaignDraft,
  type CampaignFieldError,
  canReloadReservationEdit,
  type ChangeDetails,
  type CommandResult,
  EMPTY_CAMPAIGN,
  ALIMTALK_CATEGORIES,
  alimtalkReviewView,
  EMPTY_TEMPLATE,
  EVENT_OFFSET_CHOICES,
  type EventOffset,
  IMMEDIATE_SEND_NEEDS_CONNECTION,
  MMS_IMAGE_MAX_BYTES,
  type Participant,
  type ProviderCheckAttempt,
  purposeOf,
  type PurposeTemplate,
  readComposeEntryParams,
  RECIPIENT_STATUS_OPTIONS,
  type SendPending,
  type Template,
  type TemplateAttempt,
  type TemplateDraft,
  type WorkspaceState,
  asRecord,
  matchesRecipientFilter,
  messageStatusLabel,
  autoCampaignTitle,
  campaignCharsetIssue,
  canReloadCampaign,
  eventRelativeSchedule,
  familyLabel,
  formatDate,
  formatSavedSchedule,
  formatScheduledInput,
  formatWhenShort,
  immediateRealSendBlocked,
  isNewOrgSimOnly,
  isOverdue,
  keepTextFamily,
  koreaToday,
  maskPhone,
  campaignStatusView,
  parseRecipientChanges,
  parseTemplate,
  participantStatusLabel,
  previewMessageExample,
  campaignFieldsOf,
  templateDraftOf,
  openRevisionOf,
  alimtalkDate,
  eventVariables,
  recipientEligible,
  recipientVersionsMatch,
  scheduleModeDefault,
  scheduleStatusWithTime,
  scheduledInstant,
  serverError,
  statusTone,
  text,
  textFamilyChannel,
} from "./shared/message-model";
import {
  campaignCreateSummary,
  cancelSummary,
  confirmLines,
  retrySummary,
} from "./shared/message-summary";
import {
  applyListFilter,
  countListBuckets,
  LIST_STATUS_BUCKETS,
  listChannelGroup,
  listFamily,
  listNeedsAttention,
  sortListCampaigns,
  type ListChannelFilter,
  type ListFamily,
  type ListFilter,
} from "./shared/message-list-model";
import { clockLabel } from "./shared/clock-label";
import { campaignActions } from "./shared/campaign-actions";
import { parseMessagesBootstrap } from "./shared/use-messages-data";
import {
  CommandFailure,
  commandId,
  fingerprintFor,
  isAmbiguousStatus,
  takeCommandId,
  takeMapCommandId,
} from "./shared/message-commands";

// 오류가 난 칸이 있는 단계: 그 단계를 먼저 보여 준 뒤 칸으로 초점을 옮긴다.

// Same example values as above, with the substituted parts marked so the operator can see
// which words change per person (Reopened 2026-11-24, 시안 A).
// `personName` is the recipient on screen (이름 only; the ticket link and number stay placeholders: no ticket token ever reaches this view).
function previewMessageParts(body: string, eventName: string, eventDate: string, personName = "홍길동", extra: Record<string, string> = {}): ReactNode {
  const values: Record<string, string> = {
    프로그램이름: extra.프로그램이름 || "[프로그램 이름]",
    시간: extra.시간 || "[시간]",
    장소: extra.장소 || "[장소]",
    이름: personName,
    행사명: eventName || "행사명",
    행사일: eventDate || "행사일",
    티켓링크: "[개별 티켓 링크]",
    럭키번호: "[배정된 번호]",
  };
  return body.split(/(\{\{[^{}\s]+\}\})/g).map((part, index) => {
    const key = /^\{\{(.+)\}\}$/.exec(part)?.[1];
    return key ? <mark key={index} className={look.bubbleVar}>{Object.hasOwn(values, key) ? values[key] : extra[key] || `[${key}]`}</mark> : part;
  });
}
// Card glyphs that the shared icon set does not have. Decorative; the card text names the choice.
function PhotoGlyph() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><rect x="3.5" y="5.5" width="17" height="13" rx="2.5" /><circle cx="9" cy="10.5" r="1.4" fill="currentColor" stroke="none" /><path d="m5.5 17 4.5-4 3.5 3 2.5-2 3 3" /></svg>;
}
function KakaoGlyph() {
  return <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M12 3C6.5 3 2 6.8 2 11.5c0 2.7 1.5 5.1 3.8 6.7l-.9 3.3 3.7-1.9c.8.2 1.6.3 2.4.3 5.5 0 10-3.8 10-8.4S17.5 3 12 3z" /></svg>;
}

// 취소·되돌리기 화살표(본문 글 되돌리기). flip = 다시 실행.
function UndoGlyph({ flip = false }: { flip?: boolean }) {
  return <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" style={flip ? { transform: "scaleX(-1)" } : undefined}><path d="M8.5 5 4 9.500l4.5 4.500M4.500 9.500H14a5.500 5.500 0 0 1 0 11h-3" /></svg>;
}
/** 「템플릿 고르기」 목록에서 기본 문구를 저장한 템플릿 id와 구분하는 값의 앞부분. */
/** 발신번호 표기만 바꾼다: 01000000000 → 010-0000-0000. 연동 값은 숫자 그대로 둔다. */
function formatSender(sender: string): string {
  const digits = sender.replace(/\D/g, "");
  const parts = /^02/.test(digits) ? digits.match(/^(02)(\d{3,4})(\d{4})$/) : digits.match(/^(\d{3})(\d{3,4})(\d{4})$/) ?? digits.match(/^(\d{4})(\d{4})$/);
  return parts ? parts.slice(1).join("-") : sender;
}
/** "2026-12-15T18:00" → "12월 15일 오후 6:00"(올해가 아니면 앞에 해를 붙인다). */
function formatDayTime(value: string): string {
  const instant = hasValidScheduledInstant(value) ? value : scheduledInstant(value);
  if (!instant) return value;
  const at = new Date(instant);
  const year = (date: Date) => date.toLocaleDateString("en-CA", { timeZone: "Asia/Seoul", year: "numeric" });
  return at.toLocaleString("ko-KR", { timeZone: "Asia/Seoul", ...(year(at) === year(new Date()) ? {} : { year: "numeric" as const }), month: "long", day: "numeric", hour: "numeric", minute: "2-digit" });
}

// 2026-12-23 owner 시안: 문자·알림톡은 세 줄이다. 보내기(mode="compose") · 보낸 내역(예약 포함, 이 목록) · 템플릿·자동 안내(view="templates", 탭 없이 한 화면).
function MessageWorkbench({ history, templates, autoNotify }: { history: ReactNode; templates: ReactNode; autoNotify: ReactNode }) {
  return <div className={look.workbench}>{history}{autoNotify}{templates}</div>;
}

export type MessagingWorkspaceMode = "list" | "compose";
/** Which list address is open: `/messages`, `/messages/templates`, or the older `/messages/scheduled`, which is 보낸 내역 on its 예약 chip. */
export type MessagingWorkspaceView = "send" | "templates" | "scheduled";
const VIEW_PAGE: Record<MessagingWorkspaceView, "messages" | "messageTemplates"> = { send: "messages", templates: "messageTemplates", scheduled: "messages" };

// 작성 화면을 닫고 목록으로 돌아온 행사 id. 목록이 한 번 읽고 지운다(포커스를 「메시지 작성」 링크로 돌려주기 위함).
let composeClosedEventId: string | null = null;

export default function MessagingWorkspace({ eventId, mode = "list", view = "send" }: { eventId: string; mode?: MessagingWorkspaceMode; view?: MessagingWorkspaceView }) {
  const listPageId = VIEW_PAGE[view];
  const router = useRouter();
  const confirmAction = useActionConfirm();
  const searchParams = useSearchParams();
  const attentionParam = searchParams.get("attention");
  const [state, setState] = useState<WorkspaceState>({ kind: "loading" });
  const [attentionOnly, setAttentionOnly] = useState(false);
  const [templateDraft, setTemplateDraft] = useState<TemplateDraft>(EMPTY_TEMPLATE);
  const [campaignDraft, setCampaignDraft] = useState<CampaignDraft>(EMPTY_CAMPAIGN);
  // Editor-style undo for the message body. Typing that runs straight on (one or two characters
  // within ~1s) is one step; a template, a placeholder or a paste starts a new step. Undo and redo
  // move through those steps and never touch the recipients, schedule or photo.
  const bodyHistory = useRef({ past: [] as string[], future: [] as string[], last: "", at: 0, replaying: false });
  const [, setBodyHistoryTick] = useState(0);
  useEffect(() => {
    const history = bodyHistory.current;
    const body = campaignDraft.body;
    if (history.replaying) { history.replaying = false; history.last = body; return; }
    if (body === history.last) return;
    const now = Date.now();
    const sameTyping = now - history.at < 1000 && Math.abs(body.length - history.last.length) <= 2;
    if (!sameTyping) { history.past.push(history.last); if (history.past.length > 200) history.past.shift(); }
    history.future = [];
    history.last = body;
    history.at = now;
    setBodyHistoryTick((tick) => tick + 1);
  }, [campaignDraft.body]);
  function stepBody(direction: "undo" | "redo") {
    const history = bodyHistory.current;
    const from = direction === "undo" ? history.past : history.future;
    const to = direction === "undo" ? history.future : history.past;
    const next = from.pop();
    if (next === undefined) return;
    to.push(campaignDraft.body);
    history.replaying = true;
    setCampaignDraft((current) => ({ ...current, body: next }));
    setBodyHistoryTick((tick) => tick + 1);
  }
  // 연습 기본값은 연결 상태를 따른다(미연동=켜짐, 연결=꺼짐). 사용자가 체크
  // 상자를 직접 바꾸거나 이전 발송을 다시 쓴 뒤에는 그 값을 존중한다.
  const simulateTouchedRef = useRef(false);
  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const [pendingTemplateUse, setPendingTemplateUse] = useState<Template | null>(null);
  const [templateQuery, setTemplateQuery] = useState("");
  const [templateScope, setTemplateScope] = useState("ACTIVE");
  const [templateResetConfirm, setTemplateResetConfirm] = useState(false);
  const [templateEditConfirm, setTemplateEditConfirm] = useState<Template | null>(null);
  // W17 list-flat/editor-drawer: the drawer mounts only while explicitly
  // opened (편집/내용 보기/새로 작성); the editor state itself stays at page
  // level so an unresolved receipt survives dismiss/reopen (K19/K21).
  const [templateEditorOpen, setTemplateEditorOpen] = useState(false);
  const [imagePreviewFailed, setImagePreviewFailed] = useState(false);
  const [imagePreviewRevision, setImagePreviewRevision] = useState(0);
  useEffect(() => { setImagePreviewFailed(false); setImagePreviewRevision(0); }, [campaignDraft.imageFileId]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [templateError, setTemplateError] = useState<string | null>(null);
  const [campaignError, setCampaignError] = useState<string | null>(null);
  const [templateFieldError, setTemplateFieldError] = useState<{ field: string; message: string } | null>(null);
  const [campaignFieldError, setCampaignFieldError] = useState<CampaignFieldError | null>(null);
  const campaignBodyRef = useRef<HTMLTextAreaElement>(null);
  const bodyMarksRef = useRef<HTMLDivElement>(null);
  // 「명단에서 고르기」 팝업: 열 때의 선택을 들고 있다가 취소하면 그대로 되돌린다.
  const [recipientPicker, setRecipientPicker] = useState<{ ids: string[]; preset: AudiencePreset | null } | null>(null);
  // 휴대폰에서만 쓰는 미리보기 팝업(넓은 화면에는 옆에 늘 보인다).
  const [previewOpen, setPreviewOpen] = useState(false);
  const templateBodyRef = useRef<HTMLTextAreaElement | null>(null);
  const scheduleInputRef = useRef<HTMLInputElement>(null);
  const [scheduleBadInput, setScheduleBadInput] = useState(false);
  // 보낼 때: 지금 / 행사 기준 / 날짜·시각. Only the choice lives here; the
  // reservation itself is still campaignDraft.scheduled.
  const [scheduleChoice, setScheduleChoice] = useState<"NOW" | "EVENT" | "DATE">("NOW");
  const [eventOffset, setEventOffset] = useState<EventOffset>({ days: 1, time: "18:00" });
  const [loadedPurpose, setLoadedPurpose] = useState<PurposeTemplate | null>(null);
  const [pendingPurpose, setPendingPurpose] = useState<PurposeTemplate | null>(null);
  const [composeNotice, setComposeNotice] = useState<string | null>(null);
  // A status line clears itself: it confirms what just happened and stops taking space.
  useEffect(() => {
    if (!composeNotice) return;
    const timer = window.setTimeout(() => setComposeNotice(null), 3500);
    return () => window.clearTimeout(timer);
  }, [composeNotice]);
  // Two presets can hold the same people (no one has entered yet); only the
  // one the operator chose reads as chosen.
  const [chosenPreset, setChosenPreset] = useState<AudiencePreset | null>(null);
  useEffect(() => {
    if (campaignFieldError?.field !== "scheduled") return;
    setScheduleChoice(current => current === "EVENT" ? current : "DATE");
    requestAnimationFrame(() => document.getElementById(scheduleChoice === "EVENT" ? "campaign-event-offset" : "campaign-scheduled")?.focus());
  }, [campaignFieldError]);
  const [templateNotice, setTemplateNotice] = useState<string | null>(null);
  // 저장·승인 요청 결과는 템플릿 팝업 맨 위에 나온다. 아래쪽을 보고 있어도 보이도록 그 자리로 올려 준다(고정된 제목 줄에 가리지 않게 가운데 기준).
  useEffect(() => {
    if (!templateNotice && !templateError) return;
    document.getElementById(templateError ? "template-editor-error" : "template-editor-notice")?.scrollIntoView({ block: "center" });
  }, [templateNotice, templateError]);
  const [campaignNotice, setCampaignFeedback] = useState<{ message: string; kind: "success" | "warning" } | null>(null);
  function setCampaignNotice(message: string | null, kind: "success" | "warning" = "success") {
    setCampaignFeedback(message ? { message, kind } : null);
  }
  const [closeNoticeStatus, setCloseNoticeStatus] = useState<string | undefined>(undefined);
  const [archiveConfirm, setArchiveConfirm] = useState(false);
  const [archiveError, setArchiveError] = useState<string | null>(null);
  const [archiveNotice, setArchiveNotice] = useState<string | null>(null);
  const [archiveUnresolved, setArchiveUnresolved] = useState(false);
  const archiveCommandRef = useRef<string | null>(null);
  const confirmLeaveForArchive = useConsoleLeaveConfirmation();
  useConsoleDraftGuard(archiveUnresolved, UNCONFIRMED_WRITE_CLOSE_MESSAGE);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  // Compose submit confirm (payload snapshot + summary) and one history-row
  // confirm at a time. Triggers stay; confirms render in place below them.
  const [sendPending, setSendPending] = useState<SendPending | null>(null);
  const [uncertainCreate, setUncertainCreate] = useState<SendPending | null>(null);
  const [providerCheck, setProviderCheck] = useState<ProviderCheckAttempt | null>(null);
  const [providerCheckChoice, setProviderCheckChoice] = useState<"ACCEPTED" | "NOT_ACCEPTED" | "">("");
  const [providerCheckConfirm, setProviderCheckConfirm] = useState(false);
  const [providerCheckError, setProviderCheckError] = useState<string | null>(null);
  useConsoleDraftGuard(Boolean(providerCheck?.uncertain), UNCONFIRMED_WRITE_CLOSE_MESSAGE);
  useEffect(() => providerCheck?.uncertain ? manageOperatorReceipt(providerCheck.id) : undefined, [providerCheck?.id, providerCheck?.uncertain]);
  const uncertainCreateRef = useRef<SendPending | null>(null);
  const [checkingCreate, setCheckingCreate] = useState(false);
  const [abandonCreateConfirm, setAbandonCreateConfirm] = useState(false);
  const [pendingTemplate, setPendingTemplate] = useState<TemplateAttempt | null>(null);
  const pendingTemplateRef = useRef<TemplateAttempt | null>(null);
  const [checkingTemplate, setCheckingTemplate] = useState(false);
  const [refreshingOtherTemplate, setRefreshingOtherTemplate] = useState(false);
  const [abandonTemplateConfirm, setAbandonTemplateConfirm] = useState(false);
  const templateFocusOriginRef = useRef<Element | null>(null);
  const eventReceipts = useEventReceipts(eventId);
  const otherCreateReceipt = eventReceipts.some((entry) => ["message.create", "message.create-reviewed", "message.create-charset-reviewed"].includes(entry.command) && entry.commandId !== uncertainCreate?.id);
  const activeMessageEventRef = useRef(eventId);
  const loadedMessageEventRef = useRef<string | null>(null);
  const messageClockRef = useRef<{ eventId: string; serverMs: number; receivedAt: number } | null>(null);
  function messageNow(): number {
    const clock = messageClockRef.current;
    return clock && clock.eventId === eventId && typeof performance !== "undefined"
      ? clock.serverMs + Math.max(0, performance.now() - clock.receivedAt)
      : Date.now();
  }
  activeMessageEventRef.current = eventId;
  useEffect(() => uncertainCreate && state.kind === "ready" ? manageOperatorReceipt(uncertainCreate.id) : undefined, [uncertainCreate, state.kind]);
  useEffect(() => pendingTemplate && state.kind === "ready" ? manageOperatorReceipt(pendingTemplate.id) : undefined, [pendingTemplate, state.kind]);
  useEffect(() => {
    if (!pendingTemplate) return;
    const frame = window.requestAnimationFrame(() => {
      const active = document.activeElement;
      if (active && active !== document.body && active !== templateFocusOriginRef.current && active.isConnected) return;
      const heading = document.getElementById("template-recovery-heading");
      heading?.scrollIntoView({ block: "center", behavior: "instant" as ScrollBehavior });
      heading?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [pendingTemplate?.id]);
  const [recipientReviewRequired, setRecipientReviewRequired] = useState(false);
  // Dedicated compose mode (W14): standalone route screen with its own header.
  // Top-level hooks (above the loading/failed early returns) so hook order
  // never shifts between renders.
  const [composeDialogOpen, setComposeDialogOpen] = useState(false);
  // 서버가 거절해 준비한 요청이 사라졌으면 빈 확인 팝업을 남기지 않는다. 이유는 아래 「보내기」 단추 옆에 한 번만 보인다.
  useEffect(() => {
    if (composeDialogOpen && !sendPending && !uncertainCreate && busyAction === null) setComposeDialogOpen(false);
  }, [composeDialogOpen, sendPending, uncertainCreate, busyAction]);
  // Preserve the close-return param the foundation route wrapper passes
  // through the address (the read-only shell reads it the same way). The
  // footer Cancel keeps it via ProductLink; the review dialog closes back to
  // the same screen. Plain const above the early returns: the hooks rule
  // cares about hooks, and the route param never changes during bootstrap.
  // The request that was handed to the server, kept for display while it is in flight or unconfirmed.
  const [executingPending, setExecutingPending] = useState<SendPending | null>(null);
  const [previewIndex, setPreviewIndex] = useState(0);
  // Detail drawer selection: the row opens presentation=drawer. W20: the
  // irreversible confirm is one actual modal — the drawer steps down and the
  // modal rises, so Esc closes one surface and two traps never stack.
  // stagedConfirm holds the staged kind until the modal resolves it.
  const [stagedConfirm, setStagedConfirm] = useState<{ id: string; kind: "retry" | "execute" | "cancel"; edit?: true; fromRow?: true } | null>(null);
  const [detailCampaignId, setDetailCampaignId] = useState<string | null>(null);
  // History folds under the tabs in a native details region. It opens
  // on the attention deep link and after a successful send that needs to
  // show its row; the operator can fold it otherwise.
  const scheduleModeTouchedRef = useRef(false);
  const [photoDrag, setPhotoDrag] = useState(false);
  const errorFocusPendingRef = useRef(false);
  useEffect(() => {
    if (!campaignFieldError) return;
    if (campaignFieldError.field === "title") setTitleOpen(true);
    if (recipientReviewRequired) return;
    errorFocusPendingRef.current = true;
  }, [campaignFieldError, recipientReviewRequired]);
  useEffect(() => {
    if (!campaignFieldError || !errorFocusPendingRef.current) return;
    const focusOrigin = document.activeElement;
    const timer = window.setTimeout(() => {
      const active = document.activeElement;
      if (active && active !== document.body && active !== focusOrigin && active.isConnected) return;
      const ids: Record<string, string> = { ids: "recipient-pick-open", title: "campaign-title", body: "campaign-body", channel: "campaign-channel", smsFallback: "campaign-sms-fallback", templateId: "campaign-template", imageFileId: "campaign-image", scheduled: "campaign-scheduled", campaignVariables: "campaign-var-프로그램이름" };
      const element = document.getElementById(ids[campaignFieldError.field] || "campaign-body");
      if (!element) return;
      errorFocusPendingRef.current = false;
      revealDetailsFor(element);
      element.focus();
      if (typeof campaignFieldError.index === "number" && (element instanceof HTMLTextAreaElement || element instanceof HTMLInputElement)) {
        const code = element.value.codePointAt(campaignFieldError.index) ?? 0;
        element.setSelectionRange(campaignFieldError.index, campaignFieldError.index + (code > 0xffff ? 2 : 1));
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [campaignFieldError]);
  useEffect(() => {
    if (recipientReviewRequired && busyAction === null) {
      document.getElementById("recipient-review-refresh")?.focus();
    }
  }, [busyAction, recipientReviewRequired]);
  useEffect(() => { setPreviewIndex(0); setRecipientPicker(null); setPreviewOpen(false); setExecutingPending(null); scheduleModeTouchedRef.current = false; setTitleOpen(false); setPendingTemplateUse(null); setRecipientGroup(""); setCharsetCandidatesOnly(false); setScheduleChoice("NOW"); setEventOffset({ days: 1, time: "18:00" }); setLoadedPurpose(null); setPendingPurpose(null); setComposeNotice(null); }, [eventId]);

  // 통합 목록 상태 (W16·W17): 예약 이동 탭을 없애고 발송 관리 하나의
  // 목록으로 본다. 버킷·수량·정렬은 shared/message-list-model.ts의 순수
  // 도우미가 정하고, 이 컴포넌트는 상태만 쥔다.
  const [historyBucket, setHistoryBucket] = useState<ListFilter["bucket"]>(viewHistoryBucket(view));
  const [historyChannel, setHistoryChannel] = useState<ListChannelFilter>("ALL");
  const [historyQuery, setHistoryQuery] = useState("");
  // FAILED reload overwrite guard: set when the composer already holds a
  // Reloaded-source summary: info (not success/sent) rendered immediately
  // before the composer title, so the source/counts stay visible where the
  // operator reviews them. Never duplicated into the global campaignNotice.
  const [reloadSummary, setReloadSummary] = useState<string | null>(null);
  const [recipientQuery, setRecipientQuery] = useState("");
  const [recipientStatus, setRecipientStatus] = useState("APPROVED");
  const [recipientGroup, setRecipientGroup] = useState("");
  const [showSelectedOnly, setShowSelectedOnly] = useState(false);
  const [charsetCandidatesOnly, setCharsetCandidatesOnly] = useState(false);
  const [handoffNotice, setHandoffNotice] = useState<string | null>(null);
  const [historyLimit, setHistoryLimit] = useState(10);
  const handoffAppliedRef = useRef<string | null>(null);
  const handoffIdsRef = useRef<string[] | null>(null);
  const historyListRef = useRef<HTMLUListElement | null>(null);
  // First newly revealed campaign to focus after 이전 발송 더 보기: rows
  // insert before the focused button, so without this the final reveal drops
  // focus when the button unmounts.
  const pendingHistoryFocusRef = useRef<number | null>(null);
  // After a successful retry/execute/sync/cancel, focus the next logical
  // history row (or the notice region when none remains).
  const historyActionFocusRef = useRef<string | null>(null);
  const [ambiguousRetryIds, setAmbiguousRetryIds] = useState<string[]>([]);
  const [ambiguousSyncIds, setAmbiguousSyncIds] = useState<string[]>([]);
  const [ambiguousCancelIds, setAmbiguousCancelIds] = useState<string[]>([]);
  const [uploadingImage, setUploadingImage] = useState(false);
  // The record name is automatic; the field opens only when someone wants another name.
  const [titleOpen, setTitleOpen] = useState(false);
  // The chosen photo shows as a thumbnail, so the sender sees what goes out before sending.
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);
  useEffect(() => () => { if (imagePreviewUrl) URL.revokeObjectURL(imagePreviewUrl); }, [imagePreviewUrl]);
  const [uncertainMmsUpload, setUncertainMmsUpload] = useState(false);
  const [mmsUploadError, setMmsUploadError] = useState<string | null>(null);
  const [abandonMmsUploadConfirm, setAbandonMmsUploadConfirm] = useState(false);
  const mmsUploadRef = useRef<{ eventId: string; file: File; commandId: string; uncertain: boolean } | null>(null);
  const mmsUploadGateRef = useRef(false);
  // The file control sits far down the composer. Move focus to the recovery
  // explanation when it appears so an operator does not encounter a locked
  // form without seeing why.
  useEffect(() => {
    if (!uncertainMmsUpload) return;
    const frame = window.requestAnimationFrame(() => {
      const heading = document.getElementById("mms-upload-recovery-heading");
      heading?.scrollIntoView({ behavior: "instant" as ScrollBehavior, block: "center" });
      heading?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [uncertainMmsUpload]);
  // Even a failed new file selection must invalidate an older confirmation.
  const [attachmentRevision, setAttachmentRevision] = useState(0);
  // Re-render clock so a future reservation becomes executable (발송 실행)
  // while the page stays open. No API polling — the operator refreshes
  // status explicitly — and no scheduler worker is implemented.
  const [nowTick, setNowTick] = useState(0);

  // Safe-repeat receipts. The id lives in a ref (not state) so a re-render
  // between submit and response cannot mint a second id for one request.
  // The same command+payload fingerprint reuses the id; any edit produces a
  // new fingerprint and therefore a fresh id. Entries clear only on proven
  // success or a settled non-retryable 4xx; network errors, >=500, 408 and
  // malformed success payloads keep the entry for a same-request retry.
  // The create slot additionally tracks attempted: false at confirm staging
  // (no bytes sent yet), true once executeCampaignCreate actually posts.
  // Guards that must distinguish "staged but unsent" from "transmitted but
  // unconfirmed" (failedReloadBlocked) key on attempted, never on mere
  // slot presence.
  const campaignCreateRef = useRef<{ fingerprint: string; commandId: string; attempted: boolean } | null>(null);
  const reviewSeenRef = useRef<{ eventId: string; waiting: string[] }>({ eventId: "", waiting: [] });
  const templateSaveRef = useRef<{ fingerprint: string; commandId: string } | null>(null);
  useEffect(() => {
    const id = templateSaveRef.current?.commandId;
    return busyAction === "template" && id ? manageOperatorReceipt(id) : undefined;
  }, [busyAction]);
  const otherTemplateReceipt = eventReceipts.some((entry) => ["template.save", "template.archive", "template.review-request", "template.review-check"].includes(entry.command) &&
    entry.commandId !== pendingTemplate?.id && entry.commandId !== templateSaveRef.current?.commandId);
  const retryRefs = useRef(new Map<string, { fingerprint: string; commandId: string }>());
  const syncRefs = useRef(new Map<string, { fingerprint: string; commandId: string }>());
  const cancelRefs = useRef(new Map<string, { fingerprint: string; commandId: string }>());
  const seenHistoryReceiptsRef = useRef(new Set<string>());
  const otherHistoryReceipt = eventReceipts.some((entry) => {
    if (entry.command === "message.record-provider-check") return entry.commandId !== providerCheck?.id;
    const slot = ["message.retry", "message.retry-charset-reviewed"].includes(entry.command) ? retryRefs.current : entry.command === "message.sync" ? syncRefs.current : entry.command === "message.cancel" ? cancelRefs.current : null;
    return slot !== null && ![...slot.values()].some((item) => item.commandId === entry.commandId);
  });
  const previousMessageEventRef = useRef(eventId);
  const hadOtherTemplateReceiptRef = useRef(false);
  const templateRecoveryLocked = Boolean(pendingTemplate || otherTemplateReceipt || refreshingOtherTemplate || (hadOtherTemplateReceiptRef.current && !otherTemplateReceipt));
  useEffect(() => {
    if (previousMessageEventRef.current === eventId) return;
    previousMessageEventRef.current = eventId;
    loadedMessageEventRef.current = null;
    hadOtherTemplateReceiptRef.current = false;
    setRefreshingOtherTemplate(false);
    pendingTemplateRef.current = null;
    setPendingTemplate(null); setCheckingTemplate(false); setAbandonTemplateConfirm(false);
    templateSaveRef.current = null; setTemplateDraft(EMPTY_TEMPLATE); setTemplateError(null);
    setTemplateFieldError(null); setTemplateNotice(null);
    setTemplateQuery(""); setTemplateScope("ACTIVE"); setTemplateResetConfirm(false); setTemplateEditConfirm(null);
    simulateTouchedRef.current = false;
    setCampaignDraft(EMPTY_CAMPAIGN); setSelectedIds([]); setSelectedTemplateId("");
    setRecipientReviewRequired(false);
    setCampaignError(null); setCampaignFieldError(null); setCampaignNotice(null);
    uncertainCreateRef.current = null;
    setUncertainCreate(null);
    setAbandonCreateConfirm(false);
    campaignCreateRef.current = null;
    setSendPending(null);
    retryRefs.current.clear();
    syncRefs.current.clear();
    cancelRefs.current.clear();
    seenHistoryReceiptsRef.current.clear();
    setAmbiguousRetryIds([]);
    setAmbiguousSyncIds([]);
    setAmbiguousCancelIds([]);
    mmsUploadRef.current = null;
    mmsUploadGateRef.current = false;
    setUploadingImage(false);
    setUncertainMmsUpload(false);
    setMmsUploadError(null);
    setAbandonMmsUploadConfirm(false);
  }, [eventId]);
  useEffect(() => {
    if (hadOtherTemplateReceiptRef.current && !otherTemplateReceipt && !pendingTemplate) {
      setRefreshingOtherTemplate(true);
      const previousEvent = eventId;
      void refresh(true).finally(() => { if (activeMessageEventRef.current === previousEvent) setRefreshingOtherTemplate(false); });
    }
    hadOtherTemplateReceiptRef.current = otherTemplateReceipt;
    // A shared, status-only confirmation after reload never repeats the save.
  }, [otherTemplateReceipt, pendingTemplate]);
  useEffect(() => {
    const present = new Set(eventReceipts.map((entry) => entry.commandId));
    for (const entry of eventReceipts) {
      if (["message.retry", "message.retry-charset-reviewed", "message.sync", "message.cancel"].includes(entry.command)) seenHistoryReceiptsRef.current.add(entry.commandId);
    }
    if (busyAction !== null) return;
    let changed = false;
    const prune = (slot: Map<string, { commandId: string }>, ids: string[]) => ids.filter((id) => {
      const request = slot.get(id);
      if (!request || !seenHistoryReceiptsRef.current.has(request.commandId) || present.has(request.commandId)) return true;
      slot.delete(id);
      seenHistoryReceiptsRef.current.delete(request.commandId);
      changed = true;
      return false;
    });
    const retry = prune(retryRefs.current, ambiguousRetryIds);
    const sync = prune(syncRefs.current, ambiguousSyncIds);
    const cancel = prune(cancelRefs.current, ambiguousCancelIds);
    if (retry.length !== ambiguousRetryIds.length) setAmbiguousRetryIds(retry);
    if (sync.length !== ambiguousSyncIds.length) setAmbiguousSyncIds(sync);
    if (cancel.length !== ambiguousCancelIds.length) setAmbiguousCancelIds(cancel);
    if (changed) { setCampaignError(null); void refresh(true); }
  }, [eventReceipts, busyAction, ambiguousRetryIds, ambiguousSyncIds, ambiguousCancelIds]);

  useEffect(() => {
    const onApplied = (event: Event) => {
      const detail = (event as CustomEvent<{ eventId?: string; command?: string; commandId?: string }>).detail;
      if (detail?.eventId !== eventId || detail.command !== "message.retry-charset-reviewed" ||
          ![...retryRefs.current.values()].some(item => item.commandId === detail.commandId)) return;
      // This is only a read of the latest history. The frozen request and
      // receipt remain until the original payload is verified separately.
      void refresh(true);
    };
    window.addEventListener("eventouch:operator-receipt-applied", onApplied);
    return () => window.removeEventListener("eventouch:operator-receipt-applied", onApplied);
  }, [eventId]);

  // Synchronous in-flight gate shared by every command handler. React state
  // updates don't apply until the next render, so two same-turn submissions
  // (double-click, Enter key repeat) would both pass a `busyAction !== null`
  // check and overlap. This ref flips synchronously instead.
  const inFlightRef = useRef(false);
  const seenArchiveReceiptRef = useRef<{ eventId: string; commandId: string } | null>(null);
  useEffect(() => {
    const id = archiveCommandRef.current;
    if (!archiveUnresolved || !id) { seenArchiveReceiptRef.current = null; return; }
    if (eventReceipts.some((entry) => entry.command === "event.stage" && entry.commandId === id)) {
      seenArchiveReceiptRef.current = { eventId, commandId: id };
      return;
    }
    if (seenArchiveReceiptRef.current?.eventId === eventId && seenArchiveReceiptRef.current.commandId === id && busyAction === null) {
      seenArchiveReceiptRef.current = null;
      // A shared status check does not resend the request. Refresh the
      // authoritative event state before clearing the local archive guard.
      void refresh(true);
    }
  }, [archiveUnresolved, eventReceipts, busyAction, eventId]);

  function beginAction(label: string): boolean {
    if (inFlightRef.current) return false;
    inFlightRef.current = true;
    setBusyAction(label);
    return true;
  }

  function endAction() {
    inFlightRef.current = false;
    setBusyAction(null);
  }

  // MMS photo upload: raw bytes to the event file API (the same endpoint the
  // file contract covers). The returned file id is what the campaign sends;
  // bytes never travel through the command path.
  async function uploadMmsImage(file: File) {
    if (inFlightRef.current || mmsUploadGateRef.current || (mmsUploadRef.current && mmsUploadRef.current.file !== file)) return;
    // Retrying the same upload reuses the already-fitted file and its command id.
    let target = file;
    if (!mmsUploadRef.current) {
      mmsUploadGateRef.current = true;
      setUploadingImage(true);
      setCampaignFieldError(null);
      try {
        const fit = await fitImage(file, MMS_IMAGE_MAX_BYTES, { requireJpeg: true });
        if (activeMessageEventRef.current !== eventId) return;
        if ("error" in fit) {
          const tooBig = fit.error.includes("줄이지 못") || fit.error.includes("너무 큽니다");
          setCampaignFieldError({ field: "imageFileId", message: tooBig
            ? `내 파일 ${formatImageBytes(file.size)} · ${formatImageBytes(MMS_IMAGE_MAX_BYTES)} 이하로 줄이지 못했습니다. 더 작은 사진을 선택해 주세요.`
            : fit.error });
          return;
        }
        target = fit.file;
      } finally {
        mmsUploadGateRef.current = false;
        if (activeMessageEventRef.current === eventId) setUploadingImage(false);
      }
    }
    const attempt = mmsUploadRef.current ?? { eventId, file: target, commandId: commandId(), uncertain: false };
    mmsUploadRef.current = attempt;
    mmsUploadGateRef.current = true;
    setUploadingImage(true);
    setCampaignFieldError(null);
    setMmsUploadError(null);
    try {
      const res = await consoleFetch(
        `/api/events/${encodeURIComponent(attempt.eventId)}/files?name=${encodeURIComponent(attempt.file.name)}&commandId=${encodeURIComponent(attempt.commandId)}`,
        { method: "POST", headers: { "content-type": attempt.file.type }, body: attempt.file }
      );
      const data = (await res.json().catch(() => null)) as {
        file?: { fileId?: unknown; name?: unknown; type?: unknown; size?: unknown; width?: unknown; height?: unknown };
        error?: unknown;
      } | null;
      if (activeMessageEventRef.current !== attempt.eventId) return;
      const fileId = typeof data?.file?.fileId === "string" ? data.file.fileId : "";
      if (!res.ok || !/^[A-Za-z0-9_-]{1,160}$/.test(fileId) || data?.file?.name !== attempt.file.name ||
          data?.file?.type !== attempt.file.type || data?.file?.size !== attempt.file.size ||
          !Number.isInteger(data?.file?.width) || Number(data?.file?.width) < 1 ||
          !Number.isInteger(data?.file?.height) || Number(data?.file?.height) < 1) {
        const definitive = !attempt.uncertain && !res.ok && res.status >= 400 && res.status < 500 && ![408, 425, 429].includes(res.status);
        if (definitive) {
          mmsUploadRef.current = null;
          setCampaignFieldError({ field: "imageFileId", message: typeof data?.error === "string" ? data.error : "이미지를 올리지 못했습니다." });
        } else {
          attempt.uncertain = true;
          setUncertainMmsUpload(true);
          setMmsUploadError("업로드 결과를 확인하지 못했습니다. 같은 사진 요청을 다시 시도하세요.");
        }
        return;
      }
      mmsUploadRef.current = null;
      setUncertainMmsUpload(false);
      setAbandonMmsUploadConfirm(false);
      setCampaignDraft((current) => ({
        ...current,
        channel: current.channel === "ALIMTALK" ? "ALIMTALK" : "MMS",
        imageFileId: fileId,
        imageName: typeof data?.file?.name === "string" ? data.file.name : attempt.file.name,
      }));
    } catch (error) {
      if (activeMessageEventRef.current !== attempt.eventId) return;
      if (!attempt.uncertain && isOrganizationContextBlock(error)) {
        mmsUploadRef.current = null;
        setCampaignFieldError({ field: "imageFileId", message: "현재 조직을 확인한 뒤 다시 시도하세요." });
      } else {
        attempt.uncertain = true;
        setUncertainMmsUpload(true);
        setMmsUploadError("업로드 결과를 확인하지 못했습니다. 같은 사진 요청을 다시 시도하세요.");
      }
    } finally {
      mmsUploadGateRef.current = false;
      if (activeMessageEventRef.current === attempt.eventId) setUploadingImage(false);
    }
  }

  // keepOnFailure: a read nobody asked for leaves the screen as it is when it fails.
  async function refresh(silent = false, recheckRecipients = false, background = false) {
    const keepOnFailure = recheckRecipients || background;
    const requestEventId = eventId;
    if (!silent) setState({ kind: "loading" });
    try {
      const [meResponse, bootstrapResponse] = await Promise.all([
        consoleFetch("/api/auth/me", { cache: "no-store" }),
        consoleFetch(`/api/events/${encodeURIComponent(eventId)}/bootstrap?messageRecipientReview=1`, { cache: "no-store" }),
      ]);
      if (activeMessageEventRef.current !== requestEventId) return false;
      if (meResponse.status === 401 || bootstrapResponse.status === 401) {
        if (keepOnFailure) return false;
        if (silent && pendingTemplateRef.current) {
          setTemplateError("서버의 최신 템플릿을 불러오지 못했습니다. 현재 계정과 행사 권한을 확인하세요.");
          return false;
        }
        router.push(
          loginHrefForLocation(window.location.pathname, window.location.search)
        );
        return false;
      }
      const meData = await meResponse.json().catch(() => null) as unknown;
      const bootstrapData = await bootstrapResponse.json().catch(() => null) as unknown;
      if (activeMessageEventRef.current !== requestEventId) return false;
      const bootstrapReceivedAt = typeof performance !== "undefined" ? performance.now() : NaN;
      const parsed = parseMessagesBootstrap({ eventId, meOk: meResponse.ok, bootstrapOk: bootstrapResponse.ok, meData, bootstrapData });
      if (parsed.kind === "invalid") {
        if (keepOnFailure) return false;
        if (silent && pendingTemplateRef.current) { setTemplateError("최신 템플릿을 불러오지 못했습니다. 잠시 후 다시 확인하세요."); return false; }
        setState({ kind: "failed", message: "메시지 정보를 불러오지 못했습니다." });
        return false;
      }
      if (parsed.kind === "notFound") {
        if (keepOnFailure) return false;
        if (silent && pendingTemplateRef.current) { setTemplateError("최신 템플릿을 불러오지 못했습니다. 행사 접근 권한을 확인하세요."); return false; }
        setState({ kind: "failed", message: "행사를 찾을 수 없습니다.", reason: "notFound" });
        return false;
      }
      const { ready } = parsed;
      // New-org simulation lock: a fresh org never inherits the deployment
      // provider, so its composer defaults to (and stays) simulated. Only
      // the flag is forced — title/body/selection/template drafts are
      // untouched — and a later connection never unchecks it (the toggle
      // stays user-owned; see the compose section).
      const scopedIntegrations = ready.integrations;
      const serverMs = Date.parse(ready.messageSchedule?.observedAt ?? "");
      messageClockRef.current = Number.isFinite(serverMs) && Number.isFinite(bootstrapReceivedAt)
        ? { eventId: requestEventId, serverMs, receivedAt: bootstrapReceivedAt } : null;
      if (isNewOrgSimOnly(scopedIntegrations)) {
        setCampaignDraft((current) => (current.simulate && current.scheduleMode === "MANUAL" ? current : { ...current, simulate: true, scheduleMode: "MANUAL" }));
      } else if (!simulateTouchedRef.current) {
        // 사용자가 건드리지 않은 초안만 연결 상태의 기본값을 따른다.
        const simulateByDefault = scopedIntegrations.connected !== true;
        setCampaignDraft((current) => current.simulate === simulateByDefault ? current : { ...current, simulate: simulateByDefault, scheduleMode: simulateByDefault ? "MANUAL" : current.scheduleMode });
      }
      // A deliberate refresh may prove the intended terminal state even
      // when the original receipt response was lost. Resolve only from the
      // authoritative same-event bootstrap, not from closing the panel.
      if (ready.stage === "ARCHIVED" && archiveCommandRef.current) {
        archiveCommandRef.current = null;
        setArchiveUnresolved(false);
        setArchiveConfirm(false);
        setArchiveError(null);
        setArchiveNotice("서버 재조회에서 보관된 행사임을 확인했습니다.");
        window.dispatchEvent(new Event("eventouch:shell-reload"));
      }
      loadedMessageEventRef.current = requestEventId;
      if (recheckRecipients && !parsed.hasRecipientReviewVersions) return false;
      const participants = ready.participants;
      if (recheckRecipients) {
        const available = new Set(participants.filter(person => recipientEligible(person) && person.reviewVersion).map(person => person.id));
        const retained = selectedIds.filter(id => available.has(id));
        setSelectedIds(retained);
        setShowSelectedOnly(retained.length > 0);
        setCharsetCandidatesOnly(false);
        if (!retained.length) {
          setRecipientStatus("ALL");
          setRecipientGroup("");
          setRecipientQuery("");
        }
        const removed = selectedIds.length - retained.length;
        setCampaignNotice(removed > 0 ? `최신 수신자를 불러왔습니다. 발송할 수 없는 ${removed}명을 선택에서 제외했습니다.` : "최신 수신자를 불러왔습니다. 상태와 그룹을 다시 확인하세요.");
      }
      setState(ready);
      return true;
    } catch {
      if (activeMessageEventRef.current !== requestEventId) return false;
      if (keepOnFailure) return false;
      if (silent && pendingTemplateRef.current) { setTemplateError("최신 템플릿을 불러오지 못했습니다. 연결을 확인한 뒤 다시 시도하세요."); return false; }
      setState({ kind: "failed", message: "연결하지 못했습니다. 다시 시도하세요." });
      return false;
    }
  }

  useEffect(() => {
    void refresh();
    setCloseNoticeStatus(undefined);
    setArchiveConfirm(false);
    setArchiveError(null);
    setArchiveNotice(null);
    setArchiveUnresolved(false);
    archiveCommandRef.current = null;
    // Bootstrap is scoped by this event; the session cookie is same-origin.
  }, [eventId]);

  // Event switch resets the handoff/history workspace slice (never a key
  // remount): a stale handoff banner or expanded history from the previous
  // event must not leak into this one. Drafts, filters and selection keep
  // their existing behavior.
  useEffect(() => {
    handoffAppliedRef.current = null;
    setHandoffNotice(null);
    setReloadSummary(null);
    setHistoryLimit(10);
    setHistoryQuery("");
    setHistoryBucket(viewHistoryBucket(view));
    setHistoryChannel("ALL");
    setDetailCampaignId(null);
    pendingHistoryFocusRef.current = null;
  }, [eventId]);

  // `?attention=1` opens 발송 관리 on the 확인 필요 capsule (attention is an
  // overlapping flag, not a second filter). A stale `#scheduled-heading`
  // address from the removed 예약 발송 tab lands on the same list with the
  // 발송 예정 capsule pressed (Q3: quiet redirect, W17). Runs after the
  // attention state settles, on mount and on hash navigation, so a late
  // back/forward or in-page anchor jump cannot leave the old hash applied
  // twice or override the attention view.
  useEffect(() => {
    setAttentionOnly(attentionParam === "1");
  }, [attentionParam]);
  useEffect(() => {
    if (typeof window === "undefined" || attentionParam === "1") return;
    function absorbScheduledHash() {
      let hash = "";
      try { hash = decodeURIComponent(window.location.hash.slice(1)); } catch { return; }
      if (hash !== "scheduled-heading") return;
      setAttentionOnly(false);
      setHistoryBucket("scheduled");
      setHistoryChannel("ALL");
      setHistoryQuery("");
      setHistoryLimit(10);
     
      setDetailCampaignId(null);
      window.history.replaceState(window.history.state, "", "#history-heading");
    }
    absorbScheduledHash();
    window.addEventListener("hashchange", absorbScheduledHash);
    window.addEventListener("popstate", absorbScheduledHash);
    return () => {
      window.removeEventListener("hashchange", absorbScheduledHash);
      window.removeEventListener("popstate", absorbScheduledHash);
    };
  }, [attentionParam, eventId]);

  // Compose success landing (?created=): after a compose-route send, the
  // ledger finds the new row in its own bucket and focuses it. Runs once per
  // id: strip the param so refresh/back never replays the landing. Guarded
  // to list mode only; compose mode never carries ?created. Unknown ids
  // (filtered out, another event, failed refresh) land on the plain list.
  useEffect(() => {
    if (mode !== 'list' || state.kind !== 'ready') return;
    let id = null;
    try { id = new URLSearchParams(window.location.search).get('created'); } catch { return; }
    if (!id) return;
    const strip = () => {
      try {
        const url = new URL(window.location.href);
        url.searchParams.delete('created');
        const next = url.pathname + (url.searchParams.toString() ? '?' + url.searchParams.toString() : '') + url.hash;
        window.history.replaceState(null, '', next);
      } catch { /* landing still applies */ }
    };
    strip();
    const campaign = state.campaigns.find((row) => row.id === id);
    if (!campaign) return;
    // A compose-route send remounts the ledger, dropping the in-memory result
    // notice. Restore both the banner and, on a close handoff (?closeReturn=),
    // the hub basis from the created record.
    const createdStatus = text(campaign.status);
    const createdSimulate = campaign.simulate === true;
    const createdManual = campaign.scheduleMode !== 'AUTO';
    if (createdStatus === 'SCHEDULED' || createdStatus === 'SIMULATED') {
      setCampaignNotice(
        createdStatus === 'SIMULATED'
          ? '연습 기록을 남겼습니다. 참가자에게는 가지 않았습니다.'
          : createdSimulate || createdManual
            ? '예약했습니다. 정한 시각이 지나면 여기서 「지금 보내기」를 눌러야 나갑니다.'
            : '예약했습니다. 정한 시각에 자동으로 나갑니다.',
      );
    } else if (createdStatus === 'SENT' || createdStatus === 'ACCEPTED' || createdStatus === 'SENDING') {
      setCampaignNotice('보냈습니다. 도착 결과는 아래 목록에서 확인하세요.');
    }
    try {
      if (new URLSearchParams(window.location.search).get('closeReturn')) {
        setCloseNoticeStatus(createdStatus || undefined);
      }
    } catch { /* the ledger still lands on the new row */ }
    const bucket = (Object.entries(LIST_STATUS_BUCKETS) as [string, readonly string[]][]).find(([, statuses]) => statuses.includes(campaign.status))?.[0];
    setHistoryBucket(bucket === 'scheduled' || bucket === 'sent' || bucket === 'failed' ? bucket : 'all');
    setHistoryChannel(listFamily(campaign.channel));
    setAttentionOnly(false);
    setHistoryQuery('');
    setHistoryLimit(10);
   
    window.setTimeout(() => {
      const next = document.querySelector<HTMLAnchorElement>('[data-close-linear-next]');
      if (next) { next.focus({ preventScroll: true }); next.scrollIntoView({ block: 'center' }); return; }
      requestAnimationFrame(() => {
        const row = document.getElementById('campaign-' + id);
        if (row) { row.focus({ preventScroll: true }); row.scrollIntoView({ block: 'center' }); return; }
        document.getElementById('message-compose-open')?.focus({ preventScroll: true });
      });
    }, 0);
  }, [mode, state, eventId]);

  // 작성 화면이 열리면 첫 칸(발송 방법)의 제목으로 포커스를 옮기고(V3.3), 취소·뒤로가기로 목록이
  // 다시 그려지면 「메시지 작성」 진입 링크로 돌려준다. 작성 화면은 별도 경로라 두 화면은 서로 다른
  // 마운트다 — 닫힌 행사는 모듈 변수에 남겨 목록이 한 번만 읽는다. 발송 성공(?created=)은 목록이
  // 새 기록 행으로 포커스를 보내므로 여기서 가로채지 않는다. 항목을 불러오는 진입(?copy/?edit/?template)은
  // 이 효과 뒤에 본문으로 포커스를 옮긴다.
  const composeFocusedRef = useRef<string | null>(null);
  useEffect(() => {
    if (mode !== "compose" || state.kind !== "ready" || composeFocusedRef.current === eventId) return;
    const title = document.getElementById("campaign-method-title");
    if (!title) return;
    composeFocusedRef.current = eventId;
    title.focus({ preventScroll: true });
  }, [mode, state.kind, eventId]);
  useEffect(() => {
    if (mode !== "compose") return;
    return () => { composeClosedEventId = eventId; };
  }, [mode, eventId]);
  useEffect(() => {
    if (mode !== "list" || state.kind !== "ready" || composeClosedEventId !== eventId) return;
    composeClosedEventId = null;
    try { if (new URLSearchParams(window.location.search).get("created")) return; } catch { return; }
    const frame = window.requestAnimationFrame(() => document.getElementById("message-compose-open")?.focus({ preventScroll: true }));
    return () => window.cancelAnimationFrame(frame);
  }, [mode, state.kind, eventId]);

  // Keyboard reveal: move focus to the first newly revealed campaign row
  // after 이전 발송 더 보기, including the final reveal where the button
  // disappears. Counts and the attention anchor semantics stay untouched.
  useEffect(() => {
    const target = pendingHistoryFocusRef.current;
    if (target === null) return;
    pendingHistoryFocusRef.current = null;
    const row = historyListRef.current?.querySelectorAll<HTMLElement>("[data-history-row]")[target];
    row?.focus?.();
  }, [historyLimit]);

  // Keep history focus on the row chosen by the completed action.
  useEffect(() => {
    if (state.kind !== "ready") return;
    const id = historyActionFocusRef.current;
    if (!id) return;
    historyActionFocusRef.current = null;
    const row = document.getElementById(`campaign-${id}`);
    if (row) {
      row.scrollIntoView({ block: "nearest" });
      row.focus({ preventScroll: true });
    }
  }, [state]);

  // Roster→message handoff: read ?to=<comma-separated ids> once after the
  // workspace loads, intersect with loaded participants, preselect existing
  // ones (PENDING/WAITLIST included — the operator chose them), report
  // missing/cancelled/duplicates, and turn on the existing selected-only
  // review mode so the operator sees exactly the handoff set. Filters stay
  // untouched. The param is removed with history.replaceState (no router
  // navigation). No auto-send, no new API; without canManage the existing
  // permission feedback stands and the handoff is ignored.
  //
  // W14 compose entry (?copy/?edit/?template): compose mode only. The entry
  // is read against the freshly loaded bootstrap — never from browser
  // storage — and stripped via history.replaceState (applied once, guard
  // below). The roster's 메시지 작성 link lands on the compose route with
  // ?to=?status=, so that handoff also applies there when no ?copy/?edit/
  // ?template entry is present; compose mode never opens the inline composer.
  useEffect(() => {
    if (state.kind !== "ready") return;
    if (handoffAppliedRef.current === eventId) return;
    if (mode === "compose") {
      const entry = readComposeEntryParams(window.location.search);
      const stripEntryParams = () => {
        try {
          const url = new URL(window.location.href);
          url.searchParams.delete("copy");
          url.searchParams.delete("edit");
          url.searchParams.delete("template");
          // The entry wins over a roster handoff: leftover ?to=/?status= must not linger in the shareable URL.
          url.searchParams.delete("to");
          url.searchParams.delete("status");
          const next = `${url.pathname}${url.search ? `?${url.searchParams.toString()}` : ""}${url.hash}`;
          window.history.replaceState(null, "", next);
        } catch {
          // Entry still applies; only the shareable URL keeps the params.
        }
      };
      if (entry) {
        handoffAppliedRef.current = eventId;
        if (!state.canManage || !state.canWriteMessages || state.stage === "ARCHIVED") {
          stripEntryParams();
          return;
        }
        if (entry.kind === "template") {
          loadComposeEntry(entry, state.templates.find((item) => item.id === entry.id) ?? null, stripEntryParams);
        } else {
          loadComposeEntry(entry, state.campaigns.find((item) => item.id === entry.id) ?? null, stripEntryParams);
        }
        return;
      }
      // No entry: fall through to the roster ?to= handoff below (it returns without touching anything when ?to= is absent).
      // A locked writing screen (archived or no write permission) takes no recipients and shows no handoff notice.
      if (!state.canWriteMessages || state.stage === "ARCHIVED") {
        handoffAppliedRef.current = eventId;
        stripEntryParams();
        return;
      }
    }
    let raw: string[] = [];
    try {
      const params = new URLSearchParams(window.location.search);
      const to = params.get("to");
      if (!to) {
        handoffAppliedRef.current = eventId;
        return;
      }
      raw = to.split(",").map((part) => part.trim()).filter(Boolean);
    } catch {
      handoffAppliedRef.current = eventId;
      return;
    }
    const stripHandoffParams = () => {
      try {
        const url = new URL(window.location.href);
        url.searchParams.delete("to");
        url.searchParams.delete("status");
        const next = `${url.pathname}${url.search ? `?${url.searchParams.toString()}` : ""}${url.hash}`;
        window.history.replaceState(null, "", next);
      } catch {
        // Handoff still applies; only the shareable URL keeps the params.
      }
    };
    handoffAppliedRef.current = eventId;
    if (!raw.length) {
      stripHandoffParams();
      return;
    }
    if (!state.canManage) {
      stripHandoffParams();
      return;
    }
    const unique = [...new Set(raw)];
    const byId = new Map(state.participants.map((person) => [person.id, person]));
    const valid: string[] = [];
    let excluded = raw.length - unique.length;
    let conflictExcluded = 0;
    for (const id of unique) {
      const person = byId.get(id);
      if (!person || !recipientEligible(person)) {
        excluded += 1;
        if (person && person.status.toUpperCase() !== "CANCELLED" && person.ticketReview === "cancelled") conflictExcluded += 1;
      }
      else valid.push(id);
    }
    setSelectedIds(valid);
    handoffIdsRef.current = valid;
    if (valid.length > 0) { setShowSelectedOnly(true); setCharsetCandidatesOnly(false); }
    // The approval follow-up names its filter explicitly (?status=); any
    // other ?to= link leaves the filter alone. Unknown values fall back to
    // the composer default. Selection mechanics are untouched: no auto-send.
    const handoffStatus = readRecipientStatusHandoff(window.location.search);
    if (handoffStatus !== null) setRecipientStatus(handoffStatus);
    setHandoffNotice(
      excluded > 0
        ? conflictExcluded ? `명단에서 ${valid.length}명을 인계받았습니다 · 제외 ${excluded}명(취소·삭제·상태 확인 필요)`
          : `명단에서 ${valid.length}명을 인계받았습니다 · 제외 ${excluded}명(취소·삭제)`
        : `명단에서 ${valid.length}명을 인계받았습니다`
    );
    stripHandoffParams();
  }, [state, eventId, mode]);

  // The handoff notice describes the handed-over selection only: once the operator changes who is selected it no longer applies.
  useEffect(() => {
    const handed = handoffIdsRef.current;
    if (!handoffNotice || !handed) return;
    if (handed.length === selectedIds.length && handed.every((id) => selectedIds.includes(id))) return;
    handoffIdsRef.current = null;
    setHandoffNotice(null);
  }, [selectedIds, handoffNotice]);

  useEffect(() => {
    if (!attentionOnly || state.kind !== "ready") return;
   
    let secondFrame = 0;
    const firstFrame = window.requestAnimationFrame(() => {
      secondFrame = window.requestAnimationFrame(() => {
        document.getElementById("history-heading")?.scrollIntoView({ block: "start" });
      });
    });
    return () => {
      window.cancelAnimationFrame(firstFrame);
      window.cancelAnimationFrame(secondFrame);
    };
  }, [attentionOnly, state.kind]);

  // Draft-guard dirty state, evaluated before every early return below. True
  // diffs against the empty compose/template baselines (or the opened saved
  // template when editing), plus pending ambiguous intent and in-flight
  // uploads. Read filters (search/status/selected-only) never count, and a
  // clean post-save screen navigates without a confirm.
  const editingTemplate = state.kind === "ready" && templateDraft.id
    ? state.templates.find((item) => item.id === templateDraft.id)
    : undefined;
  // A changed version of an approved template that is not saved yet is compared with the one it starts from.
  const revisedTemplate = state.kind === "ready" && !templateDraft.id && templateDraft.replaces
    ? state.templates.find((item) => item.id === templateDraft.replaces) : undefined;
  const wordingChanged = (saved: Template) => templateDraft.body !== saved.body ||
    (templateDraft.channel === "ALIMTALK" && ((templateDraft.category ?? saved.category) !== saved.category ||
      JSON.stringify(templateDraft.buttons ?? []) !== JSON.stringify(saved.buttons)));
  const templateDirty = editingTemplate
    ? templateDraft.name !== editingTemplate.name ||
      templateDraft.channel !== editingTemplate.channel ||
      templateDraft.solapiTemplateId !== editingTemplate.solapiTemplateId ||
      wordingChanged(editingTemplate)
    : revisedTemplate ? templateDraft.name !== revisedTemplate.name || wordingChanged(revisedTemplate)
    // Reopened 2026-11-24 (M10): only typed values count as work in progress. Picking the 알림톡 radio alone does not.
    : templateDraft.name !== EMPTY_TEMPLATE.name || templateDraft.body !== EMPTY_TEMPLATE.body || templateDraft.solapiTemplateId !== EMPTY_TEMPLATE.solapiTemplateId;
  const composeDirty =
    campaignDraft.title !== "" ||
    campaignDraft.body !== "" ||
    campaignDraft.scheduled !== "" ||
    campaignDraft.imageFileId !== "" ||
    campaignDraft.simulate !== (state.kind === "ready" && state.integrations.connected !== true) ||
    campaignDraft.channel !== EMPTY_CAMPAIGN.channel ||
    selectedIds.length > 0 ||
    selectedTemplateId !== "";
  const pendingIntent =
    uploadingImage ||
    uncertainMmsUpload ||
    campaignCreateRef.current !== null ||
    templateSaveRef.current !== null ||
    retryRefs.current.size > 0 ||
    syncRefs.current.size > 0 ||
    cancelRefs.current.size > 0 ||
    ambiguousRetryIds.length > 0 ||
    ambiguousSyncIds.length > 0 ||
    ambiguousCancelIds.length > 0;
  useConsoleDraftGuard(
    composeDirty || templateDirty || pendingIntent,
    uncertainMmsUpload
      ? "MMS 사진이 이미 올라갔을 수 있습니다. 화면을 떠나면 같은 사진 요청을 다시 시도할 수 없습니다."
      : "작성 중인 발송 내용이나 응답을 확인하지 못한 발송 요청이 있습니다. 페이지를 떠나면 사라집니다."
  );

  // Shared freshness: history-only silent refresh. Drafts, selections and
  // unconfirmed receipts must never be blindly reloaded.
  const historyGuardDirty =
    composeDirty || templateDirty || pendingIntent || sendPending !== null || stagedConfirm !== null;
  useEffect(() => {
    return subscribeConsoleFreshness(() => {
      if (historyGuardDirty || busyAction !== null || inFlightRef.current || uploadingImage) return;
      void refresh(true);
    });
  }, [eventId, historyGuardDirty, busyAction, uploadingImage]);
  useLiveReload(eventId, () => refresh(true, false, true), { held: () => historyGuardDirty || busyAction !== null || Boolean(inFlightRef.current) || Boolean(uploadingImage) });

  // While Kakao is reading a wording, the screen asks our server for the answer once a minute and says what changed.
  const reviewWaiting = (view === "templates" || mode === "compose") && state.kind === "ready" && state.templates.some((template) =>
    template.channel === "ALIMTALK" && !template.archived && alimtalkReviewView(template).canCheck);
  useEffect(() => {
    if (!reviewWaiting) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "hidden" || historyGuardDirty || busyAction !== null || inFlightRef.current || uploadingImage) return;
      void refresh(true, false, true);
    }, 60_000);
    return () => { window.clearInterval(timer); };
  }, [eventId, reviewWaiting, historyGuardDirty, busyAction, uploadingImage]);
  useEffect(() => {
    if (state.kind !== "ready") return;
    const before = reviewSeenRef.current.eventId === eventId ? reviewSeenRef.current.waiting : [];
    const views = state.templates.filter((template) => template.channel === "ALIMTALK").map((template) => ({ template, view: alimtalkReviewView(template) }));
    reviewSeenRef.current = { eventId, waiting: views.filter((item) => item.view.canCheck).map((item) => item.template.id) };
    // The operator's own press reports its answer itself.
    if (inFlightRef.current) return;
    const settled = views.filter((item) => before.includes(item.template.id) && !item.view.canCheck);
    const approvedNow = settled.filter((item) => item.template.solapiTemplateId).map((item) => `〈${item.template.name}〉`);
    const refused = settled.find((item) => item.view.tone === "danger");
    if (approvedNow.length) setTemplateNotice(`${approvedNow.join(", ")} 문구가 승인됐습니다. 이제 알림톡으로 보낼 수 있습니다.`);
    if (refused) setTemplateError(`〈${refused.template.name}〉 ${refused.view.label}. ${refused.template.review?.reason ?? ""}`.trim());
  }, [state, eventId]);

  const hasFutureScheduled = state.kind === "ready" && state.campaigns.some((campaign) =>
    campaign.status === "SCHEDULED" &&
    campaign.scheduled &&
    hasValidScheduledInstant(campaign.scheduled) &&
    Date.parse(campaign.scheduled) > messageNow()
  );

  useEffect(() => {
    if (!hasFutureScheduled) return;
    const timer = window.setInterval(() => {
      setNowTick((tick) => tick + 1);
    }, 30_000);
    return () => {
      window.clearInterval(timer);
    };
  }, [hasFutureScheduled]);

  async function postCommand(command: string, payload: Record<string, unknown>, id: string): Promise<CommandResult> {
    // Defense in depth: write buttons already disable on archived events,
    // and the server rejects them; this keeps a stale in-flight path from
    // sending after a background refresh flips the stage.
    if (archived) {
      throw new CommandFailure({ message: "보관된 행사는 읽기 전용입니다.", field: null });
    }
    const response = await consoleFetch(`/api/events/${encodeURIComponent(eventId)}/commands`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ commandId: id, command, payload }),
    });
    const data = await response.json().catch(() => null) as unknown;
    if (!response.ok) {
      const failure = serverError(data);
      const scoped = new CommandFailure(failure) as CommandFailure & { status?: number };
      scoped.status = response.status;
      throw scoped;
    }
    return asRecord(data) ?? {};
  }

  async function submitProviderCheck(attempt: ProviderCheckAttempt) {
    if (attempt.eventId !== activeMessageEventRef.current || !beginAction("provider-check")) return;
    setProviderCheckError(null);
    try {
      const result = await postCommand("message.record-provider-check", attempt.payload, attempt.id);
      if (activeMessageEventRef.current !== attempt.eventId) return;
      if (!confirmsProviderCheck(attempt.payload, result)) {
        setProviderCheck({ ...attempt, uncertain: true });
        setProviderCheckError("기록 결과를 확인하지 못했습니다. 같은 요청을 다시 확인하세요.");
        return;
      }
      acknowledgeOperatorReceipt(attempt.id); forgetOperatorReceipt(attempt.id);
      setProviderCheck(null); setProviderCheckChoice(""); setProviderCheckConfirm(false);
      setCampaignNotice("공급사 확인 결과를 운영자 기록으로 저장했습니다. 실제 단말 전달을 확인한 것은 아닙니다.");
      await refresh(true);
    } catch (error) {
      if (activeMessageEventRef.current !== attempt.eventId) return;
      const status = error instanceof CommandFailure ? (error as CommandFailure & { status?: number }).status : undefined;
      if (!attempt.uncertain && typeof status === "number" && !isAmbiguousStatus(status)) {
        setProviderCheckError(error instanceof Error ? error.message : "공급사 확인 기록을 저장하지 못했습니다.");
        setProviderCheckConfirm(false);
      } else {
        setProviderCheck({ ...attempt, uncertain: true });
        setProviderCheckError("기록 결과를 확인하지 못했습니다. 같은 요청을 다시 확인하세요.");
      }
    } finally { endAction(); }
  }

  async function archiveFromCloseFlow() {
    if (state.kind !== "ready" || !state.canManage || state.stage !== "ENDED" || !state.closeSnapshot.archiveAvailable || state.closeSnapshot.registrationOpen || state.closeSnapshot.openModules.length || !archiveConfirm || !beginAction("archive")) return;
    const wasUnresolved = archiveUnresolved && archiveCommandRef.current !== null;
    const id = archiveCommandRef.current ?? commandId();
    archiveCommandRef.current = id;
    setArchiveUnresolved(true);
    setArchiveError(null);
    try {
      const result = await postCommand("event.stage", { stage: "ARCHIVED" }, id);
      const event = asRecord(result.event);
      if (!event || event.id !== eventId || text(event.stage).toUpperCase() !== "ARCHIVED") {
        setArchiveError("보관 응답을 확인하지 못했습니다. 이미 보관됐을 수 있습니다. 같은 요청으로 다시 확인하세요.");
        return;
      }
      archiveCommandRef.current = null;
      setArchiveUnresolved(false);
      setArchiveNotice("행사를 보관했습니다.");
      await refresh(true);
      setArchiveConfirm(false);
      window.dispatchEvent(new Event("eventouch:shell-reload"));
    } catch (error) {
      const status = (error as { status?: number }).status;
      if (!wasUnresolved && typeof status === "number" && !isAmbiguousStatus(status)) {
        archiveCommandRef.current = null;
        setArchiveUnresolved(false);
        setArchiveConfirm(false);
        setArchiveError(error instanceof Error ? error.message : "보관하지 못했습니다.");
        await refresh(true);
      } else {
        setArchiveError("보관 응답을 확인하지 못했습니다. 이미 보관됐을 수 있습니다. 같은 요청으로 다시 확인하세요.");
      }
    } finally {
      endAction();
    }
  }

  function handleCommandError(error: unknown, kind: "template" | "campaign") {
    const message = error instanceof Error ? error.message : "연결하지 못했습니다. 다시 시도하세요.";
    const field = error instanceof CommandFailure ? error.field : null;
    if (kind === "template") {
      setTemplateFieldError(field ? { field, message } : null);
      setTemplateError(field ? null : message);
    } else {
      setCampaignFieldError(field ? { field, message } : null);
      setCampaignError(field ? null : message);
    }
  }

  async function saveTemplate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlightRef.current || pendingTemplateRef.current || templateRecoveryLocked || state.kind !== "ready" || !state.canWriteMessages || state.stage === "ARCHIVED") return;
    setTemplateError(null);
    setTemplateFieldError(null);
    setTemplateNotice(null);
    // Snapshot: a background refresh must not mutate this pending payload.
    // Only the name or note of an approved template changed: Kakao never reads those, so the approved one is saved itself.
    const renamed = revisedTemplate && !wordingChanged(revisedTemplate) ? revisedTemplate : null;
    const payload: Record<string, unknown> = {
      name: templateDraft.name,
      channel: templateDraft.channel,
      body: templateDraft.body,
      solapiTemplateId: renamed ? renamed.solapiTemplateId : templateDraft.solapiTemplateId,
      description: templateDraft.description,
      ...(templateDraft.channel === "ALIMTALK" ? { category: templateDraft.category ?? ALIMTALK_CATEGORIES[0].value,
        // An approval id typed by hand belongs to a template made elsewhere; its buttons live there.
        buttons: templateDraft.solapiTemplateId.trim() && !editingTemplate?.review ? [] : templateDraft.buttons ?? [] } : {}),
    };
    if (renamed) { payload.id = renamed.id; payload.expectedVersion = renamed.version; }
    else if (templateDraft.id) { payload.id = templateDraft.id; payload.expectedVersion = templateDraft.version ?? 0; }
    else if (templateDraft.replaces) payload.replaces = templateDraft.replaces;
    const fingerprint = fingerprintFor("template.save", payload);
    const id = takeCommandId(templateSaveRef, fingerprint);
    const attempt: TemplateAttempt = { eventId, id, command: "template.save", fingerprint, payload, draft: { ...templateDraft } };
    templateFocusOriginRef.current = document.activeElement;
    await executeTemplateSave(attempt, false);
  }

  async function executeTemplateSave(attempt: TemplateAttempt, retry: boolean) {
    if (attempt.eventId !== activeMessageEventRef.current || otherTemplateReceipt || refreshingOtherTemplate ||
        (pendingTemplateRef.current && pendingTemplateRef.current.id !== attempt.id) ||
        state.kind !== "ready" || !state.canWriteMessages || state.stage === "ARCHIVED" || !beginAction("template")) return;
    const wasUnconfirmed = retry && pendingTemplateRef.current?.id === attempt.id;
    // A freshness read may finish before the write response. Keep its frozen
    // owner now so a failed background read cannot replace the workspace.
    pendingTemplateRef.current = attempt;
    const focusOrigin = document.activeElement;
    const markUnconfirmed = () => {
      pendingTemplateRef.current = attempt;
      setPendingTemplate(attempt);
      setTemplateError("결과를 확인하지 못했습니다. 서버에서 확인하거나 원래 요청을 다시 시도하세요.");
      if (wasUnconfirmed) window.requestAnimationFrame(() => {
        const active = document.activeElement;
        if (active && active !== document.body && active !== focusOrigin && active.isConnected) return;
        const heading = document.getElementById("template-recovery-heading");
        heading?.scrollIntoView({ block: "center", behavior: "instant" as ScrollBehavior });
        heading?.focus({ preventScroll: true });
      });
    };
    try {
      const result = await postCommand(attempt.command, attempt.payload, attempt.id);
      if (activeMessageEventRef.current !== attempt.eventId) return;
      const saved = parseTemplate(result.template);
      if (!saved || !(attempt.command === "template.archive" ? confirmsTemplateArchive(attempt.payload, result, attempt.target) : attempt.command === "template.save" ? confirmsTemplateSave(attempt.payload, result) : saved.id === attempt.payload.id && saved.review !== null)) {
        markUnconfirmed();
        return;
      }
      // Keep the original attempt until the refreshed list is available.
      pendingTemplateRef.current = attempt;
      const refreshed = await refresh(true);
      if (activeMessageEventRef.current !== attempt.eventId) return;
      if (!refreshed) { setPendingTemplate(attempt); return; }
      acknowledgeOperatorReceipt(attempt.id); forgetOperatorReceipt(attempt.id);
      templateSaveRef.current = null;
      pendingTemplateRef.current = null; setPendingTemplate(null); setTemplateError(null);
      if (attempt.command !== "template.archive") setTemplateDraft((current) => JSON.stringify(current) === JSON.stringify(attempt.draft) && (attempt.command === "template.save" || current.id === saved.id) ? templateDraftOf(saved) : current);
      if (attempt.command === "template.review-request" || attempt.command === "template.review-check") {
        const view = alimtalkReviewView(saved);
        if (view.tone === "danger") setTemplateError(`〈${saved.name}〉 ${view.label}. ${saved.review?.reason ?? ""}`.trim());
        else setTemplateNotice(saved.solapiTemplateId ? "승인됐습니다. 이제 이 템플릿으로 알림톡을 보낼 수 있습니다." : saved.review?.status === "INSPECTING" ? attempt.command === "template.review-request" ? "카카오에 승인을 요청했습니다. 결과가 나오면 저절로 표시됩니다." : "아직 카카오가 확인하고 있습니다." : "카카오 접수 결과를 아직 확인하지 못했습니다. 잠시 뒤 승인 확인을 눌러 주세요.");
      } else setTemplateNotice(attempt.command === "template.save" ? saved.channel === "ALIMTALK" && !saved.solapiTemplateId ? "템플릿을 저장했습니다. 이어서 「승인 요청」을 누르세요." : "템플릿을 저장했습니다." : saved.archived ? "템플릿을 껐습니다. 「보내기」에 나오지 않습니다." : "템플릿을 켰습니다. 「보내기」에서 고를 수 있습니다.");
    } catch (error) {
      if (activeMessageEventRef.current !== attempt.eventId) return;
      const status = (error as { status?: unknown }).status;
      if (wasUnconfirmed || typeof status === "number" && isAmbiguousStatus(status)) {
        markUnconfirmed();
      } else if (isOrganizationContextBlock(error)) {
        templateSaveRef.current = null;
        pendingTemplateRef.current = null;
        setTemplateError("현재 조직을 확인한 뒤 다시 시도하세요. 요청은 보내지 않았습니다.");
      } else if (error instanceof CommandFailure) {
        templateSaveRef.current = null;
        pendingTemplateRef.current = null;
        // Only the editor has fields to mark; a refused switch or 승인 요청 says its reason on the list.
        if (attempt.command === "template.save") handleCommandError(error, "template");
        else setTemplateError(error.message);
      } else {
        markUnconfirmed();
      }
    } finally {
      endAction();
    }
  }

  async function checkTemplateSave() {
    const attempt = pendingTemplateRef.current;
    if (!attempt || attempt.eventId !== activeMessageEventRef.current || checkingTemplate || !beginAction("template-check")) return;
    setCheckingTemplate(true); setTemplateError(null);
    try {
      const response = await consoleFetch(`/api/events/${encodeURIComponent(attempt.eventId)}/command-receipts/${encodeURIComponent(attempt.id)}`, { cache: "no-store" });
      const result = asRecord(await response.json().catch(() => null));
      if (activeMessageEventRef.current !== attempt.eventId) return;
      if (response.ok && result?.status === "APPLIED" && result.command === attempt.command) {
        if (!await refresh(true) || activeMessageEventRef.current !== attempt.eventId) return;
        acknowledgeOperatorReceipt(attempt.id); forgetOperatorReceipt(attempt.id);
        templateSaveRef.current = null; pendingTemplateRef.current = null; setPendingTemplate(null);
        const settled = attempt.draft.id ? {
          ...attempt.draft, name: attempt.draft.name.trim(), body: attempt.draft.body.trim(),
          solapiTemplateId: attempt.draft.solapiTemplateId.trim(), description: attempt.draft.description.trim(),
          version: typeof attempt.payload.expectedVersion === "number" ? attempt.payload.expectedVersion + 1 : attempt.draft.version,
        } : EMPTY_TEMPLATE;
        if (attempt.command === "template.save") setTemplateDraft((current) => JSON.stringify(current) === JSON.stringify(attempt.draft) ? settled : current);
        setTemplateNotice("서버에 반영된 것을 확인했습니다. 최신 템플릿 목록을 확인하세요.");
      } else setTemplateError(response.ok && result?.status === "UNCONFIRMED"
        ? "아직 처리 여부를 확인할 수 없습니다. 요청이 처리 중이거나 도착하지 않았을 수 있습니다."
        : "결과를 확인하지 못했습니다. 연결과 현재 행사 접근 권한을 확인하세요.");
    } catch {
      if (activeMessageEventRef.current === attempt.eventId) setTemplateError("서버에 연결하지 못했습니다. 저장 요청은 다시 보내지 않았습니다.");
    } finally {
      if (activeMessageEventRef.current === attempt.eventId) setCheckingTemplate(false);
      endAction();
    }
  }

  function applyTemplate(template: Template) {
    setReloadSummary(null);
    if (template.archived) { setTemplateError("꺼 둔 템플릿입니다. 「템플릿 설정」에서 켠 뒤 쓸 수 있습니다."); return; }
    if (mode === "list") {
      // Q-template: the list never composes in place. Open the dedicated
      // compose route with the fresh template id; compose mode applies it
      // against the freshly loaded bootstrap via loadComposeEntry.
      router.push(`/console/events/${encodeURIComponent(eventId)}/messages/compose?template=${encodeURIComponent(template.id)}${searchParams.get("closeReturn") ? `&closeReturn=${encodeURIComponent(searchParams.get("closeReturn") ?? "")}` : ""}`);
      return;
    }
    const purpose = purposeOf(template);
    if (purpose) { applyPurpose(purpose); return; }
    setSelectedTemplateId(template.id); setLoadedPurpose(null);
    setCampaignDraft((current) => ({ ...current, channel: keepTextFamily(current, template.channel), body: template.body, variables: { ...eventVariables(template.body, state.kind === "ready" ? state.eventMeta : {}), ...current.variables } }));
    setPendingTemplateUse(null);
    setCampaignFieldError(null);
    setCampaignError(null);
  }
  function useTemplate(template: Template) {
    if (inFlightRef.current || uncertainCreateRef.current || uncertainMmsUpload) return;
    if (template.archived) { setTemplateError("꺼 둔 템플릿입니다. 「템플릿 설정」에서 켠 뒤 쓸 수 있습니다."); return; }
    if (mode === "list") {
      // Same route as applyTemplate: a typed draft on the list screen must
      // not be silently replaced in place. Compose mode owns ?template=;
      // the list only navigates there (loadComposeEntry re-validates).
      router.push(`/console/events/${encodeURIComponent(eventId)}/messages/compose?template=${encodeURIComponent(template.id)}${searchParams.get("closeReturn") ? `&closeReturn=${encodeURIComponent(searchParams.get("closeReturn") ?? "")}` : ""}`);
      return;
    }
    const purpose = purposeOf(template);
    if (purpose) { requestPurpose(purpose); return; }
    if (hasOwnWriting() && campaignDraft.body !== template.body) {
      setPendingTemplateUse({ ...template });
      return;
    }
    applyTemplate(template);
  }
  function audienceIds(preset: AudiencePreset): string[] {
    if (state.kind !== "ready") return [];
    return state.participants.filter(person => recipientEligible(person) && (
      preset === "pending" ? person.status === "PENDING"
        : person.status === "APPROVED" && (preset === "approved" || person.notEntered)
    )).map(person => person.id);
  }
  // A preset replaces the selection with that whole group; 직접 고르기 keeps
  // today's filter-and-check list for anything finer.
  function selectAudience(preset: AudiencePreset, active: boolean) {
    if (inFlightRef.current || uncertainCreateRef.current || uncertainMmsUpload || messagesLocked) return;
    // 이미 고른 묶음을 다시 누르면 풀린다(2026-12-23 소유자).
    const ids = active ? [] : audienceIds(preset);
    if (!ids.length && !active) return;
    setSelectedIds(ids); setChosenPreset(active ? null : preset);
    setShowSelectedOnly(false); setCharsetCandidatesOnly(false);
    setCampaignFieldError(current => current?.field === "ids" ? null : current);
  }
  function applyPurpose(purpose: PurposeTemplate) {
    setPendingPurpose(null);
    setReloadSummary(null);
    setSelectedTemplateId(""); setPendingTemplateUse(null);
    setCampaignDraft(current => ({ ...current, channel: keepTextFamily(current, "SMS"), body: purpose.body, variables: { ...eventVariables(purpose.body, state.kind === "ready" ? state.eventMeta : {}), ...current.variables } }));
    setLoadedPurpose(purpose);
    setCampaignFieldError(null); setCampaignError(null);
    const filled: string[] = [];
    if (!selectedIds.length && purpose.audience) {
      const ids = audienceIds(purpose.audience);
      if (ids.length) {
        setSelectedIds(ids); setChosenPreset(purpose.audience);
        filled.push(`받는 사람(${purpose.audience === "approved" ? "참가 확정" : purpose.audience === "pending" ? "승인 대기" : "확정자 중 미입장"} ${ids.length}명)`);
      }
    }
    if (!campaignDraft.scheduled && purpose.schedule && state.kind === "ready") {
      const scheduled = eventRelativeSchedule(state.eventDate, purpose.schedule);
      const instant = scheduled ? scheduledInstant(scheduled) : null;
      if (instant && Date.parse(instant) > messageNow()) {
        setScheduleChoice("EVENT"); setEventOffset(purpose.schedule);
        setCampaignDraft(current => ({ ...current, scheduled, scheduleMode: current.scheduled || scheduleModeTouchedRef.current ? current.scheduleMode : defaultScheduleMode() }));
        filled.push(`보낼 때(${formatWhenShort(scheduled)})`);
      }
    }
    setComposeNotice(`〈${purpose.label}〉 문구를 불러왔습니다.${filled.length ? ` ${filled.join("·")}도 채웠습니다.` : ""}`);
    window.requestAnimationFrame(() => campaignBodyRef.current?.focus({ preventScroll: true }));
  }
  // 고른 문구를 그대로 둔 상태면 잃을 글이 없으므로 다른 문구로 바꿀 때 되묻지 않는다.
  function hasOwnWriting(): boolean {
    const body = campaignDraft.body;
    if (!body.trim() || state.kind !== "ready") return false;
    return body !== loadedPurpose?.body && body !== state.templates.find((item) => item.id === selectedTemplateId)?.body;
  }
  function requestPurpose(purpose: PurposeTemplate) {
    if (inFlightRef.current || uncertainCreateRef.current || uncertainMmsUpload || messagesLocked) return;
    if (hasOwnWriting() && campaignDraft.body !== purpose.body) { setPendingPurpose(purpose); return; }
    applyPurpose(purpose);
  }
  // 「내용」의 고르기 하나로 직접 쓰기·켜 둔 템플릿을 모두 고른다. 쓰던 글이 있으면 바꾸기 전에 묻는다.
  function chooseTemplateOption(value: string) {
    if (state.kind !== "ready") return;
    const template = state.templates.find((item) => item.id === value);
    if (!template) { setSelectedTemplateId(""); setLoadedPurpose(null); setPendingTemplateUse(null); return; }
    if (campaignDraft.channel === "ALIMTALK") pickAlimtalkTemplate(template);
    else useTemplate(template);
  }
  function openRecipientPicker(options: { charset?: boolean } = {}) {
    if (inFlightRef.current || uncertainCreateRef.current || uncertainMmsUpload || messagesLocked) return;
    setRecipientPicker({ ids: selectedIds, preset: chosenPreset });
    setRecipientQuery(""); setRecipientGroup(""); setShowSelectedOnly(false);
    setCharsetCandidatesOnly(options.charset === true);
  }
  function cancelRecipientPicker() {
    if (!recipientPicker) return;
    setSelectedIds(recipientPicker.ids); setChosenPreset(recipientPicker.preset);
    setCharsetCandidatesOnly(false); setShowSelectedOnly(false);
    setRecipientPicker(null);
  }
  function finishRecipientPicker() {
    setCharsetCandidatesOnly(false); setShowSelectedOnly(false);
    setCampaignFieldError(current => current?.field === "ids" ? null : current);
    setRecipientPicker(null);
  }
  function chooseSchedule(choice: "NOW" | "EVENT" | "DATE") {
    if (messagesLocked) return;
    setScheduleChoice(choice);
    setScheduleBadInput(false);
    setCampaignFieldError(current => current?.field === "scheduled" ? null : current);
    if (choice === "NOW") { scheduleModeTouchedRef.current = false; setCampaignDraft(current => ({ ...current, scheduled: "", scheduleMode: "MANUAL" })); }
    else if (choice === "EVENT" && state.kind === "ready") setCampaignDraft(current => ({ ...current, scheduled: eventRelativeSchedule(state.eventDate, eventOffset), scheduleMode: current.scheduled || scheduleModeTouchedRef.current ? current.scheduleMode : defaultScheduleMode() }));
  }
  // A reservation goes out by itself where this server can run it; otherwise it waits for 발송 실행.
  function defaultScheduleMode(): "AUTO" | "MANUAL" {
    return state.kind === "ready" ? scheduleModeDefault(state.messageSchedule, state.integrations.connected) : "MANUAL";
  }
  function chooseScheduleMode(mode: "AUTO" | "MANUAL") {
    if (messagesLocked) return;
    // 결정 2 (보안): without a known provider connection nothing may be scheduled to run by itself.
    if (mode === "AUTO" && (state.kind !== "ready" || state.integrations.connected !== true)) return;
    scheduleModeTouchedRef.current = true;
    setCampaignDraft(current => ({ ...current, scheduleMode: mode }));
  }
  // 보내는 방법 cards. 문자 means no photo; 사진 문자 waits for one; 알림톡 sends the approved template text.
  function chooseChannel(next: "SMS" | "MMS" | "ALIMTALK") {
    if (messagesLocked || inFlightRef.current || mmsUploadGateRef.current || uncertainMmsUpload) return;
    if (state.kind !== "ready") return;
    const template = state.templates.find(item => item.id === selectedTemplateId);
    if (template && (template.channel === "ALIMTALK") !== (next === "ALIMTALK")) setSelectedTemplateId("");
    setCampaignFieldError(current => current && ["channel", "imageFileId", "templateId", "smsFallback"].includes(current.field) ? null : current);
    if (next === "SMS" && campaignDraft.imageFileId) {
      setAttachmentRevision(revision => revision + 1);
      setImagePreviewUrl(null);
      setCampaignDraft(current => ({ ...current, channel: "SMS", imageFileId: "", imageName: "" }));
      return;
    }
    setCampaignDraft(current => ({ ...current, channel: next }));
  }
  function attachPhoto(file: File | undefined) {
    if (!file || messagesLocked) return;
    // Any file choice, even a refused one, invalidates a staged send review.
    setAttachmentRevision(revision => revision + 1);
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setCampaignFieldError({ field: "imageFileId", message: "JPG·PNG·WebP 사진만 올릴 수 있습니다." });
      return;
    }
    setImagePreviewUrl(URL.createObjectURL(file));
    void uploadMmsImage(file);
  }
  function removePhoto() {
    if (inFlightRef.current || mmsUploadGateRef.current) return;
    setAttachmentRevision(revision => revision + 1);
    setImagePreviewUrl(null);
    // 사진 문자 stays chosen: the drop zone comes back and a photo is still required.
    setCampaignDraft(current => ({ ...current, imageFileId: "", imageName: "" }));
    setCampaignFieldError(current => current?.field === "imageFileId" ? null : current);
  }
  // 알림톡 card: the approved text is the message. Typed text is replaced only after the existing confirm;
  // swapping between approved texts needs none.
  function pickAlimtalkTemplate(template: Template) {
    if (messagesLocked || state.kind !== "ready") return;
    const bodyIsApprovedText = state.templates.some(item => item.channel === "ALIMTALK" && item.body === campaignDraft.body);
    if (campaignDraft.body.trim() && !bodyIsApprovedText && campaignDraft.body !== template.body) { useTemplate(template); return; }
    setReloadSummary(null);
    setSelectedTemplateId(template.id);
    setCampaignDraft(current => ({ ...current, channel: "ALIMTALK", body: template.body }));
    setPendingTemplateUse(null);
    setCampaignFieldError(current => current?.field === "templateId" ? null : current);
    setCampaignError(null);
  }
  function changeEventOffset(next: EventOffset) {
    setEventOffset(next);
    if (state.kind === "ready") setCampaignDraft(current => ({ ...current, scheduled: eventRelativeSchedule(state.eventDate, next) }));
    setCampaignFieldError(current => current?.field === "scheduled" ? null : current);
  }
  // Inserts {{name}} at the caret of the template body (end of text when nothing is focused).
  function insertTemplateVariable(name: string) {
    const area = (document.getElementById("template-body") ?? templateBodyRef.current) as HTMLTextAreaElement | null;
    const token = `{{${name}}}`;
    const start = area ? area.selectionStart : templateDraft.body.length;
    const end = area ? area.selectionEnd : templateDraft.body.length;
    const next = `${templateDraft.body.slice(0, start)}${token}${templateDraft.body.slice(end)}`;
    if (next.length > 2000) return;
    setTemplateDraft({ ...templateDraft, body: next });
    window.requestAnimationFrame(() => { area?.focus(); area?.setSelectionRange(start + token.length, start + token.length); });
  }

  // 보내기 화면의 「새 템플릿」: 쓰던 메시지 위에 팝업으로 열어 초안·선택이 그대로 남는다.
  function openTemplateManager() {
    if (inFlightRef.current || uploadingImage) return;
    requestNewTemplate();
  }

  async function changeTemplateArchive(template: Template, archived: boolean) {
    if (inFlightRef.current || templateRecoveryLocked || state.kind !== "ready" || !state.canWriteMessages || state.stage === "ARCHIVED") return;
    const current = state.templates.find(item => item.id === template.id);
    setTemplateError(null); setTemplateFieldError(null); setTemplateNotice(null);
    if (!current || current.version !== template.version) {
      setTemplateError("템플릿이 변경됐습니다. 목록을 새로고침한 뒤 다시 확인하세요."); return;
    }
    const payload = { id: template.id, archived, expectedVersion: template.version };
    const fingerprint = fingerprintFor("template.archive", payload);
    const id = takeCommandId(templateSaveRef, fingerprint);
    templateFocusOriginRef.current = document.activeElement;
    await executeTemplateSave({ eventId, id, command: "template.archive", fingerprint, payload, draft: { ...templateDraft }, target: { ...template } }, false);
  }

  async function runTemplateReview(template: Template, command: "template.review-request" | "template.review-check") {
    if (inFlightRef.current || templateRecoveryLocked || state.kind !== "ready" || !state.canWriteMessages || state.stage === "ARCHIVED") return;
    setTemplateError(null); setTemplateFieldError(null); setTemplateNotice(null);
    const payload = command === "template.review-request" ? { id: template.id, expectedVersion: template.version } : { id: template.id };
    const fingerprint = fingerprintFor(command, payload);
    const id = takeCommandId(templateSaveRef, fingerprint);
    templateFocusOriginRef.current = document.activeElement;
    await executeTemplateSave({ eventId, id, command, fingerprint, payload, draft: { ...templateDraft } }, false);
  }
  function askTemplateReview(template: Template) {
    confirmAction.ask({
      summary: `〈${template.name}〉 문구를 카카오에 보내 승인을 요청할까요? 결과가 나올 때까지 이 문구는 바꿀 수 없습니다. ${template.replaces ? "승인되면 지금 쓰는 문구 대신 이 문구를 씁니다. " : ""}참가자에게는 아무것도 보내지 않습니다.`,
      confirmLabel: "승인 요청", run: () => { void runTemplateReview(template, "template.review-request"); },
    });
  }

  function clearTemplateDraft() {
    // 보내기에서 알림톡을 고른 채 여는 새 템플릿은 알림톡으로 시작한다(같은 것을 다시 고르게 하지 않는다).
    setTemplateDraft(view !== "templates" && campaignDraft.channel === "ALIMTALK" ? { ...EMPTY_TEMPLATE, channel: "ALIMTALK" } : EMPTY_TEMPLATE); setTemplateError(null); setTemplateFieldError(null); setTemplateNotice(null); setTemplateResetConfirm(false); setTemplateEditConfirm(null);
  }
  function requestNewTemplate() {
    if (inFlightRef.current || templateRecoveryLocked) return;
    setTemplateEditConfirm(null);
    if (templateDirty) { setTemplateResetConfirm(true); setTemplateEditorOpen(true); } else { clearTemplateDraft(); setTemplateEditorOpen(true); }
  }
  function openTemplateEditor(template: Template) {
    const revision = messagesLocked || state.kind !== "ready" ? undefined : openRevisionOf(state.templates, template);
    setTemplateDraft(messagesLocked ? { ...template } : templateDraftOf(revision ?? template)); setTemplateError(null); setTemplateFieldError(null); setTemplateNotice(null); setTemplateEditConfirm(null);
    setTemplateEditorOpen(true);
  }
  function requestTemplateEdit(template: Template) {
    if (inFlightRef.current || templateRecoveryLocked || template.archived) return;
    setTemplateResetConfirm(false);
    // The confirm lives inside the editor drawer, so the drawer must be open to show it (same as requestNewTemplate with a dirty draft).
    if (templateDirty) { setTemplateEditConfirm({ ...template }); setTemplateEditorOpen(true); } else openTemplateEditor(template);
  }

  function insertPersonalization(name: string) {
    if (inFlightRef.current || uncertainCreateRef.current || uncertainMmsUpload || messagesLocked || campaignDraft.channel === "ALIMTALK") return;
    const textarea = campaignBodyRef.current;
    if (!textarea) return;
    const token = `{{${name}}}`;
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const nextBody = campaignDraft.body.slice(0, start) + token + campaignDraft.body.slice(end);
    if (nextBody.length > 2000) {
      setCampaignFieldError({ field: "body", message: "개인화 정보를 넣으려면 내용을 줄여 주세요. 최대 2,000자까지 작성할 수 있습니다." });
      textarea.focus();
      return;
    }
    setCampaignDraft(current => ({ ...current, body: nextBody }));
    setCampaignFieldError(current => current?.field === "body" ? null : current);
    window.requestAnimationFrame(() => {
      if (activeMessageEventRef.current !== eventId || textarea.value !== nextBody) return;
      textarea.focus();
      textarea.setSelectionRange(start + token.length, start + token.length);
    });
  }

  function toggleRecipient(id: string) {
    setSelectedIds((current) => current.includes(id)
      ? current.filter((selected) => selected !== id)
      : [...current, id]);
    setCampaignFieldError(null);
  }

  function setAllRecipients(checked: boolean, people: Participant[]) {
    const ids = people.map((person) => person.id);
    setSelectedIds((current) => checked
      // Union: selecting a filtered view must not drop recipients chosen
      // in another view. Deselecting removes only the visible ones.
      ? [...new Set([...current, ...ids])]
      : current.filter((selected) => !ids.includes(selected)));
    setCampaignFieldError(null);
  }

  function clearAllRecipients() {
    setSelectedIds([]);
    setCampaignFieldError(null);
  }

  // 기록 이름은 묻지 않고 채운다: 고른 문구나 템플릿 이름 + 날짜. 확인 팝업에서 바꿀 수 있다.
  function autoTitle(draft: CampaignDraft): string {
    const template = state.kind === "ready" ? state.templates.find((item) => item.id === selectedTemplateId) : undefined;
    return autoCampaignTitle(template?.name ?? loadedPurpose?.label ?? "", draft.scheduled, koreaToday());
  }
  function requestCampaignCreate(event?: React.FormEvent<HTMLFormElement>, draft: CampaignDraft = campaignDraft): boolean {
    event?.preventDefault();
    if (inFlightRef.current || uploadingImage || uncertainMmsUpload) return false;
    if (recipientReviewRequired) {
      // The latest recipients must be loaded first: land on the reload button instead of doing nothing.
      window.setTimeout(() => document.getElementById("recipient-review-refresh")?.focus(), 0);
      return false;
    }
    if (uncertainCreateRef.current || otherCreateReceipt) {
      setCampaignError("이전 발송 요청의 서버 처리 결과를 먼저 확인하세요.");
      return false;
    }
    setCampaignError(null);
    setCampaignFieldError(null);
    setCampaignNotice(null);
    if (sendPending && state.kind === "ready" && !recipientVersionsMatch(sendPending, state.participants)) {
      requireRecipientReview();
      return false;
    }
    // A re-submit invalidates any earlier pending summary: validation below
    // either replaces it or leaves it cleared.
    setSendPending(null);
    if (!selectedIds.length) {
      setCampaignFieldError({ field: "ids", message: "받는 사람을 먼저 고르세요." });
      return false;
    }
    const reviewedPeople = new Map(state.kind === "ready" ? state.participants.map(person => [person.id, person]) : []);
    if (selectedIds.some(id => { const person = reviewedPeople.get(id); return !person || !recipientEligible(person); })) {
      requireRecipientReview("발송할 수 없는 수신자가 있습니다. 최신 목록을 불러와 대상을 다시 확인하세요.");
      return false;
    }
    const invalidTickets = draft.body.includes("{{티켓링크}}")
      ? selectedIds.filter(id => reviewedPeople.get(id)?.ticketReview !== "valid").length : 0;
    if (!draft.simulate && invalidTickets) {
      setCampaignError(`티켓을 쓸 수 없거나 확인할 수 없는 사람이 ${invalidTickets}명 있습니다. 참가자 명단에서 티켓을 확인한 뒤 다시 보내세요.`);
      return false;
    }
    const expectedRecipientVersions = selectedIds.map(id => reviewedPeople.get(id)?.reviewVersion ?? "");
    if (expectedRecipientVersions.some(version => !/^[a-f0-9]{64}$/.test(version))) {
      requireRecipientReview("발송 대상의 최신 정보가 필요합니다. 수신자 목록을 다시 불러오세요.");
      return false;
    }
    if (!draft.body.trim()) {
      setCampaignFieldError({ field: draft.channel === "ALIMTALK" ? "templateId" : "body", message: draft.channel === "ALIMTALK" ? "승인된 알림톡 템플릿을 선택하세요." : "메시지 내용을 입력하세요." }); return false;
    }
    // An empty record title is filled, never asked for (Reopened 2026-11-23).
    const campaignTitle = draft.title.trim() ? draft.title : autoTitle(draft);
    const isAlimtalk = draft.channel === "ALIMTALK";
    const boundTemplate = state.kind === "ready"
      ? state.templates.find((template) => template.id === selectedTemplateId)
      : undefined;
    const contentIssue = messageContentIssue(draft, boundTemplate);
    if (contentIssue) { setCampaignFieldError(contentIssue); return false; }
    const charsetIssue = campaignCharsetIssue(draft, state.kind === "ready" ? state.integrations.provider : "");
    if (charsetIssue) { setCampaignFieldError(charsetIssue); return false; }
    if (boundTemplate?.archived) {
      setCampaignFieldError({ field: "templateId", message: "꺼 둔 템플릿입니다. 「템플릿 설정」에서 켜거나 다른 템플릿을 고르세요." });
      return false;
    }
    if (isAlimtalk && !boundTemplate?.solapiTemplateId) {
      setCampaignFieldError({
        field: "templateId",
        message: "알림톡을 쓰려면 승인된 템플릿을 선택해야 합니다.",
      });
      return false;
    }
    const isMms = draft.channel === "MMS";
    if (isMms && !draft.imageFileId) {
      setCampaignFieldError({
        field: "imageFileId",
        message: "사진 문자는 사진을 첨부해야 합니다.",
      });
      return false;
    }
    if (scheduleBadInput || scheduleInputRef.current?.validity.badInput) {
      setCampaignFieldError({ field: "scheduled", message: "예약 날짜와 시간을 모두 입력하거나 지워 주세요." });
      return false;
    }
    const scheduled = draft.scheduled ? scheduledInstant(draft.scheduled) : "";
    if (scheduled === null) {
      setCampaignFieldError({ field: "scheduled", message: "올바른 예약 날짜와 시간을 입력하세요." });
      return false;
    }
    if (scheduled && Date.parse(scheduled) <= messageNow()) {
      setCampaignFieldError({ field: "scheduled", message: "예약 시각은 현재 이후로 설정하세요." });
      return false;
    }
    const scheduledCampaign = Boolean(scheduled);
    // V3.3 결정 2: no known provider connection means an immediate real send is not offered (see immediateRealSendBlocked).
    if (state.kind === "ready" && immediateRealSendBlocked({ connected: state.integrations.connected, simulate: draft.simulate, scheduled: scheduledCampaign })) {
      setCampaignError(IMMEDIATE_SEND_NEEDS_CONNECTION);
      return false;
    }
    // 결정 2 (보안): a leftover automatic-run choice (made while a connection existed) is not registered without one.
    if (scheduledCampaign && !draft.simulate && draft.scheduleMode === "AUTO" && state.kind === "ready" && state.integrations.connected !== true) {
      setCampaignFieldError({ field: "scheduled", message: "발송 연결이 없어 자동으로 보내는 예약은 할 수 없습니다. 직접 보내기로 바꿔 주세요." });
      return false;
    }
    const riskCount = selectedIds.filter(id => {
      const status = reviewedPeople.get(id)?.status;
      return status === "PENDING" || status === "WAITLIST";
    }).length;
    const riskLine = riskCount > 0
      ? `승인 대기·대기 명단에 있는 사람이 ${riskCount}명 들어 있습니다.`
      : "";
    // Snapshot the pending payload: background refresh, later draft edits
    // and error handling must not mutate what this request sends. Drafts
    // and selection clear only on proven success below, never on failure.
    const payload: Record<string, unknown> = {
      ids: [...selectedIds],
      expectedRecipientVersions,
      title: campaignTitle,
      channel: draft.channel,
      body: draft.body,
      simulate: draft.simulate,
    };
    const usedVariables = campaignFieldsOf(draft.body);
    if (usedVariables.length) {
      const missingVariable = usedVariables.find((field) => !(draft.variables?.[field.name] ?? "").trim());
      if (missingVariable) {
        setCampaignFieldError({ field: "campaignVariables", message: `${missingVariable.label} 칸을 채워 주세요.` });
        window.setTimeout(() => document.getElementById(`campaign-var-${missingVariable.name}`)?.focus(), 0);
        return false;
      }
      payload.campaignVariables = Object.fromEntries(usedVariables.map((field) => [field.name, (draft.variables?.[field.name] ?? "").trim()]));
    }
    if (selectedTemplateId) payload.templateId = selectedTemplateId;
    if (isAlimtalk) payload.smsFallback = draft.smsFallback;
    if (scheduled) { payload.scheduled = scheduled; payload.scheduleMode = draft.scheduleMode; }
    // 행사 기준 예약은 규칙도 함께 보내 서버가 행사 날짜 변경을 따라가게 한다.
    if (scheduled && effectiveScheduleChoice === "EVENT") payload.scheduleAnchor = { kind: "EVENT_DATE", days: eventOffset.days, time: eventOffset.time };
    if (isMms) payload.imageFileId = draft.imageFileId;
    const fingerprint = fingerprintFor("message.create-charset-reviewed", payload);
    const id = takeCommandId(campaignCreateRef, fingerprint);
    // Server precedence (content-results.js): scheduled wins over simulate —
    // scheduled+simulate creates a SCHEDULED reservation that never delivers.
    // The confirmation leads with the schedule in every scheduled case and
    // states the simulation outcome explicitly.
    setSendPending({
      eventId,
      payload,
      id,
      reviewedDraft: draft,
      reviewedIds: selectedIds,
      reviewedTemplateId: selectedTemplateId,
      reviewedAttachmentRevision: attachmentRevision,
      reviewedConnected: state.kind === "ready" && state.integrations.connected === true,
      reviewedScheduleChoice: effectiveScheduleChoice,
      reviewedEventOffset: eventOffset,
      summary: campaignCreateSummary({
        channel: draft.channel,
        scheduled: scheduledCampaign,
        simulate: draft.simulate,
        isMms,
        riskLine,
        scheduleStatus: state.kind === "ready" ? scheduleStatusWithTime(state.messageSchedule) : "이 서버의 예약 실행 설정을 확인할 수 없습니다.",
        scheduleMode: draft.scheduleMode,
        smsFallback: draft.smsFallback,
        connected: state.kind === "ready" && state.integrations.connected === true,
        serverCanAuto: defaultScheduleMode() === "AUTO",
        followsEventDate: scheduledCampaign && effectiveScheduleChoice === "EVENT",
      }),
      confirmLabel: scheduledCampaign
        ? (draft.simulate ? "연습 예약하기" : "예약하기")
        : draft.simulate ? "연습 기록 남기기" : "보내기",
    });
    return true;
  }

  function requireRecipientReview(message = "그 사이 참가자 정보가 바뀌었습니다. 최신 명단을 불러온 뒤 다시 보내세요.") {
    setSendPending(null);
    // 확인 팝업이 열려 있으면 닫는다: 이유와 「최신 명단 불러오기」는 화면에 있다.
    setComposeDialogOpen(false);
    setRecipientReviewRequired(true);
    setCampaignFieldError({ field: "ids", message });
  }

  async function reloadReviewedRecipients() {
    if (!beginAction("recipient-review")) return;
    try {
      const refreshed = await refresh(true, true);
      if (activeMessageEventRef.current !== eventId) return;
      if (!refreshed) {
        setCampaignFieldError({ field: "ids", message: "최신 수신자를 불러오지 못했습니다. 연결을 확인한 뒤 다시 시도하세요." });
        return;
      }
      setRecipientReviewRequired(false);
      setCampaignFieldError(null);
      requestAnimationFrame(() => { document.getElementById("recipient-pick-open")?.focus(); });
    } finally {
      endAction();
    }
  }

  async function executeCampaignCreate(pending: SendPending) {
    if (pending.eventId !== activeMessageEventRef.current) return;
    if (!beginAction("campaign")) return;
    setExecutingPending(pending);
    const wasUnconfirmed = uncertainCreateRef.current?.id === pending.id;
    const markUnconfirmed = () => {
      uncertainCreateRef.current = pending;
      setUncertainCreate(pending);
      setCampaignError("발송 요청 결과를 확인하지 못했습니다. 서버 처리 확인 또는 같은 요청 다시 시도를 선택하세요.");
    };
    // The receipt only turns ambiguous once bytes actually leave: mark the
    // staged slot attempted here, keyed on our own commandId identity, so a
    // later FAILED reload blocks only on a real transmission. A same-fingerprint
    // restage reuses the id and keeps the marker; a different payload stages
    // a fresh unattempted id.
    if (campaignCreateRef.current?.commandId === pending.id) {
      campaignCreateRef.current.attempted = true;
    }
    try {
      const result = await postCommand("message.create-charset-reviewed", pending.payload, pending.id);
      if (activeMessageEventRef.current !== pending.eventId) return;
      const created = asRecord(result.message);
      // The server keys the created message by our commandId, so an id that
      // echoes it proves this response belongs to our request. Anything
      // else — including an empty object — is malformed, not success.
      if (!created || created.id !== pending.id || !confirmsCharsetReviewedMessageCreate(pending.id, pending.payload, result)) {
        markUnconfirmed();
        return;
      }
      campaignCreateRef.current = null;
      uncertainCreateRef.current = null;
      setUncertainCreate(null);
      setAbandonCreateConfirm(false);
      acknowledgeOperatorReceipt(pending.id);
      forgetOperatorReceipt(pending.id);
      setCampaignError(null);
      setPreviewIndex(0);
      // Copy follows the returned record's status, not the draft flags:
      // scheduled+simulate comes back SCHEDULED, never SIMULATED.
      const createdStatus = text(created.status);
      setCloseNoticeStatus(createdStatus);
      setCampaignNotice(
        createdStatus === "SCHEDULED"
          ? pending.payload.simulate === true
            ? "연습 예약을 남겼습니다. 참가자에게는 가지 않습니다."
            : created.scheduleMode === "AUTO"
              ? "예약했습니다. 정한 시각에 자동으로 나갑니다."
              : "예약했습니다. 정한 시각이 지나면 여기서 「지금 보내기」를 눌러야 나갑니다."
          : createdStatus === "SIMULATED"
            ? "연습 기록을 남겼습니다. 참가자에게는 가지 않았습니다."
            : "보냈습니다. 도착 결과는 아래 목록에서 확인하세요."
      );
      // 보낸 뒤의 새 초안은 다시 연결 상태의 기본값에서 시작한다.
      simulateTouchedRef.current = false;
      setCampaignDraft(EMPTY_CAMPAIGN);
      if (state.kind === "ready" && state.integrations.connected !== true) setCampaignDraft((current) => ({ ...current, simulate: true }));
      setSelectedTemplateId("");
      setPendingTemplateUse(null);
      setSelectedIds([]);
      setShowSelectedOnly(false);
      setCharsetCandidatesOnly(false);
      // Proven send consumes the reloaded source: its summary must not
      // linger above the next blank composer.
      setReloadSummary(null);
      setScheduleChoice("NOW"); setLoadedPurpose(null); setPendingPurpose(null); setComposeNotice(null);
      // Proven send consumes the draft and returns to the ledger. In compose
      // mode the ledger is a separate route, so replace to it with ?created:
      // back never returns to a refilled compose screen, and closeReturn
      // survives the hop. In list mode the composer just closes in place.
      // Failures never reach here — the draft, selection and receipts stay.
      if (mode === 'compose') {
        const closeValue = searchParams.get('closeReturn');
        router.replace(
          '/console/events/' + encodeURIComponent(pending.eventId) + '/messages?created=' + encodeURIComponent(pending.id) + (closeValue ? '&closeReturn=' + encodeURIComponent(closeValue) : ''),
        );
        return;
      }
      setHistoryQuery("");
      setHistoryBucket("all");
      setHistoryChannel("ALL");
      setAttentionOnly(false);
      setHistoryLimit(10);
      setDetailCampaignId(null);
      await refresh(true);
      // The composer closed above, so the ledger is visible again: unfold
      // so the scroll below lands on the new row.
     
      window.setTimeout(() => {
        const next = document.querySelector<HTMLAnchorElement>("[data-close-linear-next]");
        if (next) {
          next.focus({ preventScroll: true });
          next.scrollIntoView({ block: "center" });
          return;
        }
        // The confirmed submit unmounted with the composer, so land focus
        // on the just-created ledger row (already tabIndex={-1}): keyboard
        // and SR users arrive at the recorded result instead of body text.
        // One frame lets the reopened ledger commit the row first.
        requestAnimationFrame(() => {
          const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
          const row = document.getElementById(`campaign-${pending.id}`);
          if (row) {
            row.focus({ preventScroll: true });
            row.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "center" });
            return;
          }
          // The row may be filtered out or not yet rendered — fall back to
          // the visible create control rather than leaving focus hidden.
          const open = document.getElementById("message-compose-open");
          open?.scrollIntoView({ block: "center" });
          open?.focus({ preventScroll: true });
        });
      }, 0);
    } catch (error) {
      if (activeMessageEventRef.current !== pending.eventId) return;
      const status = (error as { status?: unknown }).status;
      if (error instanceof CommandFailure && status === 409 && error.field === "expectedRecipientVersions") {
        // The server checked the same command receipt before this guard.
        // This rejection also settles a previously unconfirmed attempt.
        campaignCreateRef.current = null;
        uncertainCreateRef.current = null;
        setUncertainCreate(null);
        setAbandonCreateConfirm(false);
        setCampaignError(null);
        forgetOperatorReceipt(pending.id);
        requireRecipientReview();
        // 창이 닫힌 뒤 목록 다시 불러오기 버튼으로 포커스를 옮긴다(닫힘이 포커스를 되돌린 뒤에 실행).
        window.setTimeout(() => document.getElementById("recipient-review-refresh")?.focus(), 0);
      } else if (!wasUnconfirmed && isOrganizationContextBlock(error)) {
        campaignCreateRef.current = null;
        setCampaignError("현재 조직을 확인한 뒤 다시 시도하세요.");
      } else if (!wasUnconfirmed && error instanceof CommandFailure && typeof status === "number" && !isAmbiguousStatus(status)) {
        // A definitive first response cannot resolve an earlier lost one.
        campaignCreateRef.current = null;
        handleCommandError(error, "campaign");
      } else {
        markUnconfirmed();
      }
    } finally {
      setExecutingPending(null);
      endAction();
    }
  }

  async function checkCampaignCreate() {
    const pending = uncertainCreateRef.current;
    if (!pending || pending.eventId !== activeMessageEventRef.current || !beginAction("campaign-check")) return;
    setCheckingCreate(true);
    setCampaignError(null);
    try {
      const response = await consoleFetch(`/api/events/${encodeURIComponent(pending.eventId)}/command-receipts/${encodeURIComponent(pending.id)}`, { cache: "no-store" });
      const data = await response.json().catch(() => null) as { status?: unknown; command?: unknown } | null;
      if (activeMessageEventRef.current !== pending.eventId) return;
      if (response.ok && data?.status === "APPLIED" && data.command === "message.create-charset-reviewed") {
        setCampaignError("서버에 발송 요청 기록이 있습니다. 같은 요청을 다시 확인해 원래 대상과 내용을 확인하세요.");
      } else {
        setCampaignError(response.ok && data?.status === "UNCONFIRMED"
          ? "아직 처리 여부를 확인할 수 없습니다. 잠시 후 다시 확인하세요."
          : "처리 결과를 확인하지 못했습니다. 현재 계정과 행사 접근 권한을 확인한 뒤 다시 확인하세요.");
      }
    } catch {
      if (activeMessageEventRef.current === pending.eventId) setCampaignError("서버에 연결하지 못했습니다. 발송 요청을 다시 보내지 않았습니다.");
    } finally {
      setCheckingCreate(false);
      endAction();
    }
  }

  async function executeRetry(campaign: Campaign, label: "retry" | "execute") {
    if (inFlightRef.current || otherHistoryReceipt || ambiguousSyncIds.includes(campaign.id) || ambiguousCancelIds.includes(campaign.id)) return;
    const wasUnconfirmed = ambiguousRetryIds.includes(campaign.id);
    // Stored mode, not the composer draft: a simulated reservation must
    // never execute under real-delivery/cost/no-undo wording. Per server
    // truth only SCHEDULED rows can carry simulate=true here (SIMULATED
    // rows are terminal, NEEDS_CONNECTION implies simulate=false).
    const storedSimulate = campaign.simulate === true;
    const payload = { id: campaign.id };
    const fingerprint = fingerprintFor("message.retry-charset-reviewed", payload);
    const id = takeMapCommandId(retryRefs, campaign.id, fingerprint);
    if (!beginAction(`retry:${campaign.id}`)) return;
    setCampaignError(null);
    setCampaignNotice(null);
    try {
      const result = await postCommand("message.retry-charset-reviewed", payload, id);
      const message = asRecord(result.message);
      const status = text(message?.status);
      // The retried campaign echoes its own id; require it so a stray
      // payload can't read as success.
      if (!message || message.id !== campaign.id || !status || result.messageCharsetPolicyVersion !== 1) {
        setAmbiguousRetryIds((current) => [...new Set([...current, campaign.id])]);
        setCampaignError("응답을 확인하지 못했습니다. 내용을 바꾸지 않고 같은 요청으로 다시 시도하세요.");
        return;
      }
      retryRefs.current.delete(campaign.id);
      setAmbiguousRetryIds((current) => current.filter((item) => item !== campaign.id));
      const submissionUnconfirmed = Boolean(asRecord(message.providerSubmission));
      setCampaignNotice(
        Number(message.recipientChangeCount) > 0
          ? "수신자 정보가 변경되어 발송을 중단했습니다. 발송 기록에서 최신 대상을 다시 검토하세요."
          : storedSimulate
          ? "연습 기록을 남겼습니다. 참가자에게는 가지 않았습니다."
          : submissionUnconfirmed
            ? "공급사 접수 여부를 아직 확인하지 못했습니다. 발송 기록에서 결과를 다시 조회하세요."
            : `재시도 결과: ${messageStatusLabel(status)}.`,
        submissionUnconfirmed ? "warning" : "success"
      );
      // Next-logical focus: park the following history row before the
      // refresh so keyboard operators land on the next review target.
      if (Number(message.recipientChangeCount) > 0) {
        historyActionFocusRef.current = campaign.id;
        
        setDetailCampaignId(campaign.id);
      } else if (state.kind === "ready") {
        const at = state.campaigns.findIndex((item) => item.id === campaign.id);
        const next = (at >= 0 ? state.campaigns.slice(at + 1).concat(state.campaigns.slice(0, at)) : state.campaigns)
          .find((item) => item.id !== campaign.id) ?? campaign;
        historyActionFocusRef.current = next.id;
      } else {
        historyActionFocusRef.current = campaign.id;
      }
      await refresh(true);
    } catch (error) {
      const status = (error as { status?: unknown }).status;
      if (error instanceof CommandFailure && status === 409 && error.field === "recipientChange") {
        retryRefs.current.delete(campaign.id);
        setAmbiguousRetryIds((current) => current.filter((item) => item !== campaign.id));
        setCampaignError(error.message);
        setDetailCampaignId(campaign.id);
        historyActionFocusRef.current = campaign.id;
        await refresh(true);
      } else if (wasUnconfirmed || typeof status === "number" && isAmbiguousStatus(status)) {
        setAmbiguousRetryIds((current) => [...new Set([...current, campaign.id])]);
        setCampaignError("응답을 확인하지 못했습니다. 내용을 바꾸지 않고 같은 요청으로 다시 시도하세요.");
      } else if (error instanceof CommandFailure) {
        retryRefs.current.delete(campaign.id);
        setAmbiguousRetryIds((current) => current.filter((item) => item !== campaign.id));
        const failure = error.message || "재시도하지 못했습니다.";
        setCampaignError(failure);
      } else {
        setAmbiguousRetryIds((current) => [...new Set([...current, campaign.id])]);
        setCampaignError("응답을 확인하지 못했습니다. 내용을 바꾸지 않고 같은 요청으로 다시 시도하세요.");
      }
    } finally {
      endAction();
    }
  }

  async function syncCampaign(campaign: Campaign) {
    if (inFlightRef.current || otherHistoryReceipt || ambiguousRetryIds.includes(campaign.id) || ambiguousCancelIds.includes(campaign.id)) return;
    const wasUnconfirmed = ambiguousSyncIds.includes(campaign.id);
    const payload = { id: campaign.id };
    const fingerprint = fingerprintFor("message.sync", payload);
    const id = takeMapCommandId(syncRefs, campaign.id, fingerprint);
    if (!beginAction(`sync:${campaign.id}`)) return;
    setCampaignError(null);
    setCampaignNotice(null);
    try {
      const result = await postCommand("message.sync", payload, id);
      const message = asRecord(result.message);
      if (!message || message.id !== campaign.id || typeof message.status !== "string" || !message.status) {
        setAmbiguousSyncIds((current) => [...new Set([...current, campaign.id])]);
        setCampaignError("응답을 확인하지 못했습니다. 내용을 바꾸지 않고 같은 요청으로 다시 시도하세요.");
        return;
      }
      syncRefs.current.delete(campaign.id);
      setAmbiguousSyncIds((current) => current.filter((item) => item !== campaign.id));
      historyActionFocusRef.current = campaign.id;
      if (typeof asRecord(result.sync)?.total !== "number") {
        if (await refresh(true)) {
          setCampaignNotice("발송 기록을 갱신했습니다. 선택한 발송 건의 최신 상태를 확인하세요.");
        }
        return;
      }
      const submissionUnconfirmed = Boolean(asRecord(message.providerSubmission));
      const resultMatchUnconfirmed = Array.isArray(message.deliveries) &&
        message.deliveries.some(delivery => asRecord(delivery)?.resultMatchUnconfirmed === true);
      const awaitingDelivery = message.status === "SENDING";
      setCampaignNotice(
        submissionUnconfirmed
          ? "공급사 접수 여부를 아직 확인하지 못했습니다. 잠시 후 다시 조회하세요."
          : resultMatchUnconfirmed
            ? "일부 수신자의 결과를 구분하지 못했습니다. 발송 상세에서 확인하세요."
            : awaitingDelivery
              ? "발송은 완료됐고 통신사 도착 확인이 남았습니다. 잠시 후 결과 새로고침으로 다시 확인하세요."
              : `결과를 새로고침했습니다. 현재 상태: ${messageStatusLabel(text(message.status))}.`,
        submissionUnconfirmed || resultMatchUnconfirmed || awaitingDelivery ? "warning" : "success"
      );
      await refresh(true);
    } catch (error) {
      const status = (error as { status?: unknown }).status;
      if (error instanceof CommandFailure && error.field === "id" && (status === 404 || status === 409)) {
        syncRefs.current.delete(campaign.id);
        setAmbiguousSyncIds((current) => current.filter((item) => item !== campaign.id));
        abandonOperatorAttempt(id);
        forgetOperatorReceipt(id);
        setCampaignError(error.message);
        await refresh(true);
      } else if (wasUnconfirmed || typeof status === "number" && isAmbiguousStatus(status)) {
        setAmbiguousSyncIds((current) => [...new Set([...current, campaign.id])]);
        setCampaignError("응답을 확인하지 못했습니다. 내용을 바꾸지 않고 같은 요청으로 다시 시도하세요.");
      } else if (error instanceof CommandFailure) {
        syncRefs.current.delete(campaign.id);
        setAmbiguousSyncIds((current) => current.filter((item) => item !== campaign.id));
        const failure = error.message || "발송 결과를 확인하지 못했습니다.";
        setCampaignError(failure);
      } else {
        setAmbiguousSyncIds((current) => [...new Set([...current, campaign.id])]);
        setCampaignError("응답을 확인하지 못했습니다. 내용을 바꾸지 않고 같은 요청으로 다시 시도하세요.");
      }
    } finally {
      endAction();
    }
  }

  async function executeCancel(campaign: Campaign) {
    if (inFlightRef.current || otherHistoryReceipt || ambiguousRetryIds.includes(campaign.id) || ambiguousSyncIds.includes(campaign.id)) return;
    const wasUnconfirmed = ambiguousCancelIds.includes(campaign.id);
    const scheduled = campaign.status === "SCHEDULED";
    // Only SCHEDULED and NEEDS_CONNECTION are offered here. Anything already
    // accepted by the provider (SENDING and beyond) is not cancellable, and
    // the server still authorizes every message.cancel.
    const payload = { id: campaign.id };
    const fingerprint = fingerprintFor("message.cancel", payload);
    const id = takeMapCommandId(cancelRefs, campaign.id, fingerprint);
    if (!beginAction(`cancel:${campaign.id}`)) return;
    setCampaignError(null);
    setCampaignNotice(null);
    try {
      const result = await postCommand("message.cancel", payload, id);
      const message = asRecord(result.message);
      if (!message || message.id !== campaign.id || text(message?.status) !== "CANCELLED") {
        setAmbiguousCancelIds((current) => [...new Set([...current, campaign.id])]);
        setCampaignError("응답을 확인하지 못했습니다. 내용을 바꾸지 않고 같은 요청으로 다시 시도하세요.");
        return;
      }
      cancelRefs.current.delete(campaign.id);
      setAmbiguousCancelIds((current) => current.filter((item) => item !== campaign.id));
      // W20 Q1 reservation edit chain: the response carries the stored
      // CANCELLED row plus the affirmative marker the server just computed.
      // Only an explicit edit intent consumes it: when the operator staged
      // 예약 수정 for this same row, the marker opens compose?edit= with
      // recipients; otherwise the ordinary cancellation notice stands and
      // the receipt + refreshed row drive the next step.
      const cancelled = state.kind === "ready" ? state.campaigns.find((item) => item.id === campaign.id) ?? null : null;
      const markerOk = text(message?.status) === "CANCELLED" && (message as Record<string, unknown>)?.reservationReloadSafe === true;
      const editIntent = stagedConfirm?.kind === "cancel" && stagedConfirm.id === campaign.id && stagedConfirm.edit === true;
      if (editIntent && cancelled && canReloadReservationEdit({ ...cancelled, status: "CANCELLED", reservationReloadSafe: markerOk })) {
        setStagedConfirm(null);
        setCampaignNotice("예약을 취소했습니다. 같은 내용으로 다시 작성합니다.");
        historyActionFocusRef.current = campaign.id;
        await refresh(true);
        router.push(`/console/events/${encodeURIComponent(eventId)}/messages/compose?edit=${encodeURIComponent(campaign.id)}${searchParams.get("closeReturn") ? `&closeReturn=${encodeURIComponent(searchParams.get("closeReturn") ?? "")}` : ""}`);
        return;
      }
      if (editIntent) {
        // Cancellation confirmed but the marker refuses the recipient
        // shortcut: say so in the drawer and keep content-only copy as the
        // next step — never a recipient-carrying edit.
        setStagedConfirm(null);
      }
      setCampaignNotice(
        Number(message.recipientChangeCount) > 0
          ? "기존 요청을 취소했습니다. 내용·대상 불러오기로 새 검토를 시작하세요."
          : scheduled
          ? "예약을 취소했습니다. 이 메시지는 나가지 않습니다."
          : "발송 요청을 취소했습니다. 이후 재시도로 발송되지 않습니다."
      );
      if (Number(message.recipientChangeCount) > 0) {
        setAttentionOnly(false);
        
        historyActionFocusRef.current = campaign.id;
        setDetailCampaignId(campaign.id);
      } else if (state.kind === "ready") {
        const at = state.campaigns.findIndex((item) => item.id === campaign.id);
        const next = (at >= 0 ? state.campaigns.slice(at + 1).concat(state.campaigns.slice(0, at)) : state.campaigns)
          .find((item) => item.id !== campaign.id) ?? null;
        historyActionFocusRef.current = next ? next.id : campaign.id;
      } else {
        historyActionFocusRef.current = campaign.id;
      }
      await refresh(true);
    } catch (error) {
      const status = (error as { status?: unknown }).status;
      if (wasUnconfirmed || typeof status === "number" && isAmbiguousStatus(status)) {
        setAmbiguousCancelIds((current) => [...new Set([...current, campaign.id])]);
        setCampaignError("응답을 확인하지 못했습니다. 내용을 바꾸지 않고 같은 요청으로 다시 시도하세요.");
      } else if (error instanceof CommandFailure) {
        cancelRefs.current.delete(campaign.id);
        setAmbiguousCancelIds((current) => current.filter((item) => item !== campaign.id));
        const failure = error.message || "취소하지 못했습니다.";
        setCampaignError(failure);
      } else {
        setAmbiguousCancelIds((current) => [...new Set([...current, campaign.id])]);
        setCampaignError("응답을 확인하지 못했습니다. 내용을 바꾸지 않고 같은 요청으로 다시 시도하세요.");
      }
    } finally {
      endAction();
    }
  }

  function failedReloadBlocked(): boolean {
    return (
      // Create slot blocks only once actually transmitted: an unsent staged
      // id (or a cancelled confirmation) is not an unconfirmed receipt.
      // After a real post the marker stays until proven success or a
      // settled 4xx clears the slot, so later attempts stay blocked even
      // when no send confirm remains open.
      campaignCreateRef.current?.attempted === true ||
      retryRefs.current.size > 0 ||
      syncRefs.current.size > 0 ||
      cancelRefs.current.size > 0 ||
      ambiguousRetryIds.length > 0 ||
      ambiguousSyncIds.length > 0 ||
      ambiguousCancelIds.length > 0 ||
      otherCreateReceipt || otherHistoryReceipt || uncertainMmsUpload
    );
  }

  // Blocked-reload recovery: the history button that reported the block is
  // far from the composer, so the error text alone strands the operator
  // with no visible reason or next action. Surface the existing
  // campaignError copy, drop any overwrite confirm, then land on the real
  // submit instantly (no auto-submit): the inline error renders immediately
  // after the review bar, so reason and next action stay visible
  // together. Instant only for this discrete error context transfer; the
  // global jump/motion behavior is untouched.
  function reportBlockedReload() {
    if (uncertainMmsUpload) {
      window.requestAnimationFrame(() => document.getElementById("mms-upload-recovery-heading")?.focus());
      return;
    }
    setCampaignError("응답을 확인하지 못한 발송 요청이 있습니다. 결과를 먼저 확인한 뒤 내용을 불러오세요.");
    if (uncertainCreateRef.current) {
      // The original create owns a locked form. Land on its usable recovery
      // controls instead of trying to focus the disabled submit button.
      window.requestAnimationFrame(() => {
        const heading = document.getElementById("message-recovery-heading");
        heading?.scrollIntoView({ behavior: "instant" as ScrollBehavior, block: "start" });
        heading?.focus({ preventScroll: true });
      });
      return;
    }
    window.setTimeout(() => {
      const target = document.getElementById("campaign-submit") ?? document.getElementById("campaign-step-heading");
      target?.scrollIntoView({ behavior: "instant" as ScrollBehavior, block: "center" });
      target?.focus({ preventScroll: true });
    }, 0);
  }

  // Proven-unsent reload (canReloadCampaign) confirmation target: the
  // drawer confirm re-validates the live row, then routes to the dedicated
  // compose screen (?copy=) like ordinary content copy. The compose screen
  // applies content-only rules on arrival (loadComposeEntry); recipients,
  // schedule and confirm state stay cleared there.
  function applyFailedReload(campaign: Campaign) {
    if (state.kind !== "ready") return;
    if (!state.canManage || !state.canWriteMessages || state.stage === "ARCHIVED") return;
    if (inFlightRef.current || uploadingImage) return;
    if (failedReloadBlocked()) {
      reportBlockedReload();
      return;
    }
    const source = state.campaigns.find((item) => item.id === campaign.id);
    if (!source || !canReloadCampaign(source)) {
      setCampaignError("발송 기록이 바뀌었습니다. 상태를 새로고침한 뒤 다시 시도하세요.");
      return;
    }
    setStagedConfirm(null);
    setDetailCampaignId(null);
    const closeValue = searchParams.get("closeReturn");
    router.push(`/console/events/${encodeURIComponent(eventId)}/messages/compose?copy=${encodeURIComponent(source.id)}${closeValue ? `&closeReturn=${encodeURIComponent(closeValue)}` : ""}`);
  }

  // W20 compose entry (compose mode only): ?copy/?edit/?template read against
  // the freshly loaded bootstrap — never from browser storage — then stripped
  // via history.replaceState. ?copy loads content only (recipients cleared),
  // ?edit reloads recipients only behind canReloadReservationEdit (an
  // affirmative server marker + no acceptance trace); a lost receipt falls
  // back to content-only copy with an explicit explanation. ?template
  // reloads against the fresh list (archived/refused). Schedule is always
  // cleared and no confirm state carries over.
  function loadComposeEntry(
    entry: { kind: "copy" | "edit" | "template"; id: string },
    source: Campaign | Template | null,
    strip: () => void,
  ): void {
    if (entry.kind === "template") {
      const template = source as Template | null;
      strip();
      if (!template || template.archived) {
        setTemplateError("꺼 둔 템플릿입니다. 「템플릿 설정」에서 켠 뒤 쓸 수 있습니다.");
        return;
      }
      if (template.channel === "ALIMTALK" && !template.solapiTemplateId) {
        setTemplateError("승인된 알림톡 템플릿을 선택하세요.");
        return;
      }
      // Empty compose draft by construction (W14 ?template lands on a fresh
      // compose), so no overwrite confirm: load directly.
      const purpose = purposeOf(template);
      if (purpose) { applyPurpose(purpose); return; }
      setCampaignDraft((current) => ({ ...current, channel: keepTextFamily(current, template.channel), body: template.body, variables: { ...eventVariables(template.body, state.kind === "ready" ? state.eventMeta : {}), ...current.variables } }));
      setSelectedTemplateId(template.id);
      setPendingTemplateUse(null);
      setCampaignFieldError(null);
      setCampaignError(null);
      return;
    }
    const campaign = source as Campaign | null;
    strip();
    if (!campaign) {
      setCampaignError("발송 기록이 바뀌었습니다. 상태를 새로고침한 뒤 다시 시도하세요.");
      return;
    }
    // 사진 문자였는데 보관된 사진이 없으면 일반 문자로 불러온다. 조용히 바꾸지 않고 알린다(59a83895에서 빠졌던 문장).
    const legacyPhotoLine = campaign.channel === "MMS" && !campaign.imageFileId ? " 기존 사진이 없어 일반 문자로 불러왔습니다. 사진 문자가 필요하면 사진을 다시 첨부하세요." : "";
    // 알림톡은 지금 승인 상태와 맞는 템플릿이 아니면 템플릿을 비운 채 불러오므로, 다시 고르라고 알린다(역시 59a83895에서 빠졌던 문장).
    const reselectLine = (channel: string, templateUsable: boolean) => (channel === "ALIMTALK" && !templateUsable ? " 승인된 알림톡 템플릿을 다시 선택하세요." : "");
    if (entry.kind === "copy") {
      // Q5 ordinary copy: content only, recipients cleared, schedule cleared.
      const allowedChannels = ["SMS", "LMS", "MMS", "ALIMTALK"];
      const storedChannel = allowedChannels.includes(campaign.channel) ? campaign.channel : "SMS";
      const channel = textFamilyChannel(storedChannel, campaign.imageFileId);
      const boundTemplate = campaign.templateId
        ? (state.kind === "ready" ? state.templates.find((template) => template.id === campaign.templateId) : undefined)
        : undefined;
      const templateUsable = Boolean(
        boundTemplate && !boundTemplate.archived && (channel !== "ALIMTALK" || (boundTemplate.channel === "ALIMTALK" && boundTemplate.solapiTemplateId && campaign.body.trim() === boundTemplate.body.trim()))
      );
      const isMms = channel === "MMS";
      simulateTouchedRef.current = true;
      // Simulate safety: copy preserves the stored mode (plan b9: Q5 copies
      // the content, not the connection default). The new-org/refresh default
      // logic owns fresh drafts; a copy never flips the stored mode.
      setCampaignDraft({
        title: campaign.title === "제목 없는 발송" ? "" : campaign.title,
        channel,
        body: campaign.body,
        scheduled: "",
        scheduleMode: "MANUAL",
        simulate: campaign.simulate === true,
        smsFallback: campaign.smsFallback,
        imageFileId: isMms ? campaign.imageFileId : "",
        imageName: isMms ? campaign.imageName : "",
      });
      setSelectedTemplateId(templateUsable && boundTemplate ? boundTemplate.id : "");
      setPendingTemplateUse(null);
      setSelectedIds([]);
      setShowSelectedOnly(false);
      setSendPending(null);
      setCampaignFieldError(null);
      setCampaignError(null);
      setReloadSummary(`〈${campaign.title}〉 내용을 불러왔습니다 · 받는 사람은 비워 두었습니다. 새로 고르세요. 바로 발송되지 않습니다.${legacyPhotoLine}${reselectLine(channel, templateUsable)}`);
      return;
    }
    // ?edit (Q1): the caller cancelled first and reopened with the fresh
    // receipt; refuse live or unsafe rows conservatively. A lost receipt
    // recovers to content-only copy with an explicit explanation — never to
    // a recipient-carrying draft.
    if (!canReloadReservationEdit(campaign)) {
      if (campaign.status === "CANCELLED") {
        setCampaignError("예약 취소는 확인됐지만 안전하게 불러올 수 없습니다. 내용만 복사합니다. 받는 사람은 새로 고르세요.");
      } else {
        setCampaignError("취소가 확인되지 않았습니다. 발송 기록에서 취소를 먼저 확인하세요.");
        return;
      }
      const allowedChannels = ["SMS", "LMS", "MMS", "ALIMTALK"];
      const storedChannel = allowedChannels.includes(campaign.channel) ? campaign.channel : "SMS";
      const channel = textFamilyChannel(storedChannel, campaign.imageFileId);
      const isMms = channel === "MMS";
      simulateTouchedRef.current = true;
      setCampaignDraft({
        title: campaign.title === "제목 없는 발송" ? "" : campaign.title,
        channel,
        body: campaign.body,
        scheduled: "",
        scheduleMode: "MANUAL",
        simulate: campaign.simulate === true,
        smsFallback: campaign.smsFallback,
        imageFileId: isMms ? campaign.imageFileId : "",
        imageName: isMms ? campaign.imageName : "",
      });
      setSelectedTemplateId("");
      setPendingTemplateUse(null);
      setSelectedIds([]);
      setShowSelectedOnly(false);
      setSendPending(null);
      setCampaignFieldError(null);
      setReloadSummary(`〈${campaign.title}〉 내용을 불러왔습니다 · 받는 사람은 비워 두었습니다. 새로 고르세요. 예약 시각은 다시 지정하세요.${legacyPhotoLine}${reselectLine(channel, false)}`);
      return;
    }
    if (state.kind !== "ready") return;
    const byId = new Map(state.participants.map((person) => [person.id, person]));
    const eligible: string[] = [];
    let excluded = 0;
    for (const id of campaign.recipientIds) {
      const person = byId.get(id);
      if (!person || !recipientEligible(person)) excluded += 1;
      else eligible.push(id);
    }
    const allowedChannels = ["SMS", "LMS", "MMS", "ALIMTALK"];
    const storedChannel = allowedChannels.includes(campaign.channel) ? campaign.channel : "SMS";
    const channel = textFamilyChannel(storedChannel, campaign.imageFileId);
    const isMms = channel === "MMS";
    simulateTouchedRef.current = true;
    setCampaignDraft({
      title: campaign.title === "제목 없는 발송" ? "" : campaign.title,
      channel,
      body: campaign.body,
      scheduled: "",
      scheduleMode: "MANUAL",
      simulate: campaign.simulate === true,
      smsFallback: campaign.smsFallback,
      imageFileId: isMms ? campaign.imageFileId : "",
      imageName: isMms ? campaign.imageName : "",
    });
    setSelectedTemplateId("");
    setPendingTemplateUse(null);
    setSelectedIds(eligible);
    setShowSelectedOnly(eligible.length > 0);
    setSendPending(null);
    setCampaignFieldError(null);
    setCampaignError(null);
    setReloadSummary(
      eligible.length === 0
        ? `〈${campaign.title}〉 예약을 불러왔습니다 · 선택 가능한 대상이 없습니다 · 제외 ${excluded}명(취소·삭제). 수신자를 새로 선택하세요. 예약 시각은 다시 지정하세요.${legacyPhotoLine}${reselectLine(channel, false)}`
        : `〈${campaign.title}〉 예약을 불러왔습니다 · 선택 ${eligible.length}명${excluded ? ` · 제외 ${excluded}명(취소·삭제)` : ""}. 새 발송 전 내용·대상을 확인하세요. 예약 시각은 다시 지정하세요.${legacyPhotoLine}${reselectLine(channel, false)}`
    );
  }

  function requestFailedReload(campaign: Campaign) {
    if (inFlightRef.current || uploadingImage) return;
    if (state.kind !== "ready" || !state.canManage || !state.canWriteMessages || state.stage === "ARCHIVED") return;
    // An unconfirmed create/retry/sync/cancel receipt owns its command id
    // for a same-request retry. Replacing the draft first would strand
    // that recovery, so block until it resolves.
    if (failedReloadBlocked()) {
      reportBlockedReload();
      return;
    }
    setCampaignError(null);
    setCampaignFieldError(null);
    setStagedConfirm(null);
    // The list never composes in place: route ordinary reloads through the
    // dedicated compose screen like every other copy path (plan b9/Q5 —
    // recipients and schedule stay cleared, no confirm state carries over).
    // loadComposeEntry performs the same live-row + guard checks on arrival.
    setDetailCampaignId(null);
    const closeValue = searchParams.get("closeReturn");
    router.push(`/console/events/${encodeURIComponent(eventId)}/messages/compose?copy=${encodeURIComponent(campaign.id)}${closeValue ? `&closeReturn=${encodeURIComponent(closeValue)}` : ""}`);
  }

  if (state.kind === "loading" || (state.kind === "ready" && loadedMessageEventRef.current !== eventId)) {
    // Compose mode owns its own loading header (messageCompose, no list tabs);
    // list keeps the existing work-tabs header.
    if (mode === "compose") {
      return (
        <ConsolePage pageId="messageCompose" eventId={eventId}>
          <ConsoleStatePanel
            kind="loading" shape="form"
            message="보내기 화면을 불러오고 있습니다."
          />
        </ConsolePage>
      );
    }
    return (
      <ConsolePage pageId={listPageId} eventId={eventId}>
        <ConsoleStatePanel
          kind="loading" shape="list"
          message="메시지 정보를 불러오고 있습니다."
        />
      </ConsolePage>
    );
  }
  if (state.kind === "failed") {
    if (mode === "compose") {
      // state is narrowed to failed here (message/reason only, no eventName).
      return (
        <ConsolePage pageId="messageCompose" eventId={eventId}>
          {/* ConsoleStatePanel dispatches eventouch:shell-reload and renders 다시 불러오기. */}
          <ConsoleStatePanel
            kind="failed"
            message={state.message}
            reason={state.reason}
            onRetry={() => { void refresh(); }}
          />
        </ConsolePage>
      );
    }
    return (
      <ConsolePage pageId={listPageId} eventId={eventId}>
        {/* ConsoleStatePanel dispatches eventouch:shell-reload and renders 다시 불러오기. */}
        <ConsoleStatePanel
          kind="failed"
          message={state.message}
          reason={state.reason}
          onRetry={() => { void refresh(); }}
        />
      </ConsolePage>
    );
  }

  // 보관된 행사는 서버가 모든 쓰기를 409로 거부하므로 쓰기 affordance를
  // 미리 잠그고 이유를 밝힌다. messages 스코프가 없는 멤버십도 읽기 전용
  // 취급하며, 조회·기록 확인·내보내기는 그대로 둔다.
  const archived = state.stage === "ARCHIVED";
  const archivedReason = "보관된 행사는 읽기 전용입니다";
  const messagesLocked = archived || !state.canWriteMessages;
  const compositionPending = Boolean(uncertainCreate) || busyAction === "campaign" || busyAction === "recipient-review" || checkingCreate || uncertainMmsUpload;
  const reviewRecipientsCurrent = !sendPending || recipientVersionsMatch(sendPending, state.participants);
  const eventDateKnown = Boolean(eventRelativeSchedule(state.eventDate, { days: 0, time: "09:00" }));
  const effectiveScheduleChoice: "NOW" | "EVENT" | "DATE" = scheduleChoice === "EVENT" && eventDateKnown ? "EVENT"
    : campaignDraft.scheduled || scheduleBadInput || scheduleChoice !== "NOW" ? "DATE" : "NOW";
  // React state updates replace the draft and selection, so even editing and
  // then reverting to identical text cannot resurrect an old confirmation.
  const reviewIsCurrent = sendPending !== null &&
    sendPending.reviewedDraft === campaignDraft &&
    sendPending.reviewedIds === selectedIds &&
    sendPending.reviewedTemplateId === selectedTemplateId &&
    sendPending.reviewedAttachmentRevision === attachmentRevision &&
    // the provider state and the schedule card are part of what was reviewed (결정 2, 보안 L1, M4)
    sendPending.reviewedConnected === (state.integrations.connected === true) &&
    sendPending.reviewedScheduleChoice === effectiveScheduleChoice &&
    sendPending.reviewedEventOffset === eventOffset &&
    reviewRecipientsCurrent &&
    !messagesLocked && !uploadingImage && !uncertainMmsUpload;
  // 검토 단계는 방금 보낸(또는 처리 결과를 확인 중인) 요청도 읽기 전용으로 그대로 보여 준다.
  const reviewView = sendPending ?? executingPending ?? uncertainCreate;
  const messagesLockReason = archived ? archivedReason : "메시지 쓰기 권한이 없습니다. 기록은 볼 수 있습니다";
  const activeParticipants = state.participants.filter(recipientEligible);
  const conflictingRecipients = state.participants.filter(person => person.status.toUpperCase() !== "CANCELLED" && person.ticketReview === "cancelled").length;
  const statusFiltered = activeParticipants.filter((person) => matchesRecipientFilter(person, recipientStatus));
  const recipientGroups = [...new Set(activeParticipants.map(person => person.group || "일반"))].sort((a, b) => a.localeCompare(b, "ko-KR"));
  const groupFiltered = recipientGroup ? statusFiltered.filter(person => person.group === recipientGroup) : statusFiltered;
  const recipientSearch = recipientQuery.trim().toLocaleLowerCase("ko-KR");
  const searchedRecipients = !recipientSearch
    ? groupFiltered
    : groupFiltered.filter((person) =>
        `${person.name} ${person.company} ${person.group} ${person.phone}`.toLocaleLowerCase("ko-KR").includes(recipientSearch)
      );
  // 선택 대상만 보기는 상태·그룹·검색 필터를 우회하는 전체 선택 검토 모드다:
  // 체크하는 동안 목록에는 선택된 전원이 뜨고, 필터 입력은 그대로 둔다.
  const selectedSet = new Set(selectedIds);
  const charsetCheckEnabled = state.integrations.provider === "solapi" && !campaignDraft.simulate &&
    (campaignDraft.channel !== "ALIMTALK" || campaignDraft.smsFallback);
  const charsetCandidateIds = new Set(charsetCheckEnabled && campaignDraft.body.includes("{{이름}}")
    ? activeParticipants.filter(person => selectedSet.has(person.id) && findSmsTextIssue(person.name)).map(person => person.id) : []);
  const eventNameCharsetIssue = charsetCheckEnabled && campaignDraft.body.includes("{{행사명}}") && Boolean(findSmsTextIssue(state.eventName));
  const visibleRecipients = charsetCandidatesOnly
    ? activeParticipants.filter(person => charsetCandidateIds.has(person.id))
    : showSelectedOnly
    ? activeParticipants.filter((person) => selectedSet.has(person.id))
    : searchedRecipients;
  const selectedCount = selectedIds.length;
  const selectedPeople = activeParticipants.filter((person) => selectedSet.has(person.id));
  // 「누구에게 보낼까요?」 제목과 요약에 받는 사람 이름을 보인다(고르면 제목이 「홍길동님 외 5명에게 보냅니다」로 바뀐다): 한 명이면 그 이름, 여럿이면 「첫 사람 외 N명」. N은 화면 밖 선택까지 센다.
  const firstSelectedName = selectedPeople.find((person) => person.name?.trim())?.name.trim();
  const selectedNames = selectedCount > 0 && firstSelectedName ? (selectedCount === 1 ? `${firstSelectedName}님` : `${firstSelectedName}님 외 ${selectedCount - 1}명`) : null;
  const ticketLinkInvalidCount = campaignDraft.body.includes("{{티켓링크}}")
    ? selectedPeople.filter(person => person.ticketReview !== "valid").length + selectedCount - selectedPeople.length : 0;
  const visibleSelectedCount = visibleRecipients.filter((person) => selectedSet.has(person.id)).length;
  const selectedPending = selectedPeople.filter((person) => person.status === "PENDING").length;
  const selectedWaitlist = selectedPeople.filter((person) => person.status === "WAITLIST").length;
  const pendingRiskCount = selectedPending + selectedWaitlist;
  const bodyMeasure = measureMessage(campaignDraft.body);
  const bodyKind = campaignDraft.channel === "ALIMTALK" ? "" : campaignDraft.channel === "MMS" ? "사진 문자" : bodyMeasure.bytes <= 90 ? "단문" : "장문";
  // 이름처럼 사람마다 바뀌는 자리가 있으면 실제 글자 수도 사람마다 다르다: 「약」을 붙인다.
  const bodyLengthLabel = `${bodyMeasure.personalized ? "약 " : ""}${bodyMeasure.characters.toLocaleString("ko-KR")}자${bodyKind ? ` · ${bodyKind}` : ""}`;
  const contentIssue = messageContentIssue(campaignDraft, state.templates.find(item => item.id === selectedTemplateId));
  const charsetIssue = campaignCharsetIssue(campaignDraft, state.integrations.provider);

  // Bulk select for the visible (filtered) set only: checking adds the
  // visible recipients without touching other views (union, never replace),
  // unchecking removes only the visible ones. The separate full clear below
  // stays explicit. Same three operations as before, one native control.
  const allVisibleSelected = visibleRecipients.length > 0 && visibleSelectedCount === visibleRecipients.length;
  const someVisibleSelected = visibleSelectedCount > 0 && !allVisibleSelected;
  // Subscribe this render to the 30s clock so a due reservation flips to
  // 발송 실행 while the page stays open. The shared helper owns the
  // overdue definition; ?attention=1 includes overdue SCHEDULED.
  // New-org simulation-only composer: a fresh org never inherits the
  // deployment provider. Distinct from process health and from a legacy
  // org's real NEEDS_CONNECTION attempt path.
  void nowTick;
  const nowMs = messageNow();
  const newOrgSimOnly = state.kind === "ready" && isNewOrgSimOnly(state.integrations);
  const blockedById = new Map(state.messageSchedule?.blocked.map(item => [item.id, item]));
  const overdueCampaigns = state.campaigns.filter((campaign) => isOverdue(campaign, nowMs));
  // Reservations that only run when someone presses 발송 실행 (manual or simulated) and are already due.
  // A reminder the operator scheduled by hand (title carries the purpose label; automatic ones end with "(자동)").
  const scheduledManualReminders = state.campaigns.filter((campaign) => campaign.status === "SCHEDULED" && /리마인드|전날 안내/.test(campaign.title) && !campaign.title.includes("(자동)")).length;
  const autoReminderOn = state.autoNotify.reminder?.enabled === true;
  const manualOverdueCampaigns = overdueCampaigns.filter((campaign) => campaign.simulate || campaign.scheduleMode !== "AUTO");
  // 발송 관리: 하나의 목록에 상태 버킷(발송 예정·완료·실패취소) + 확인 필요
  // 겹침 플래그. W17 고정: 옛 상태 9종 select는 채널 select로 바뀐다.
  // 2026-12-28 owner: 「알림톡 | 문자」로 나누고 그 안에서 상태를 고른다. Until one is picked, the tab holding the first record of the current view opens.
  const historySort = historyBucket === "sent" || (historyBucket === "all" && !attentionOnly) ? "recent-first" : "scheduled-first";
  const firstInView = historyChannel === "ALL" ? sortListCampaigns(applyListFilter(state.campaigns, { bucket: historyBucket, attentionOnly, channel: "ALL", query: "" }, nowMs, blockedById), historySort)[0] ?? state.campaigns[0] : undefined;
  const historyTab: ListFamily = historyChannel === "ALL" ? listFamily(firstInView?.channel ?? "ALIMTALK") : historyChannel;
  const listFilter: ListFilter = { bucket: historyBucket, attentionOnly, channel: historyTab, query: historyQuery };
  const familyCampaigns = (family: ListFamily) => state.campaigns.filter((campaign) => listFamily(campaign.channel) === family);
  const tabCampaigns = familyCampaigns(historyTab);
  const bucketCounts = countListBuckets(tabCampaigns, nowMs, blockedById);
  const visibleCampaigns = sortListCampaigns(applyListFilter(state.campaigns, listFilter, nowMs, blockedById), historySort);
  // Long history reveals incrementally: first 10, then 10 per click. Filters,
  // refresh, retry/sync/cancel and the attention deep link keep their semantics.
  const shownCampaigns = visibleCampaigns.slice(0, historyLimit);
  const remainingCampaigns = visibleCampaigns.length - shownCampaigns.length;
  const scheduledDraft = Boolean(campaignDraft.scheduled);
  // 발송 연결이 없으면 지금 보내기는 연습 기록으로만 남는다(예약은 연결한 뒤 직접 보낼 수 있다).
  const simulateForced = state.integrations.connected !== true && !scheduledDraft && !scheduleBadInput;
  const simulateDraft = campaignDraft.simulate === true || simulateForced;
  const participantsById = new Map(state.participants.map((person) => [person.id, person] as const));
  const reviewTicketInvalid = reviewView && reviewView.reviewedDraft.body.includes("{{티켓링크}}")
    ? reviewView.reviewedIds.filter((id) => participantsById.get(id)?.ticketReview !== "valid").length : 0;
  const autoTitlePreview = autoTitle(campaignDraft);
  const audiencePresets = ([
    { key: "approved", label: "참가 확정 전원" },
    { key: "not-entered", label: "아직 입장 안 한 사람" },
  ] as const).map(preset => {
    const ids = audienceIds(preset.key);
    return { ...preset, count: ids.length, active: chosenPreset === preset.key && ids.length > 0 && ids.length === selectedCount && ids.every(id => selectedSet.has(id)) };
  });
  const chosenAudience = audiencePresets.find((preset) => preset.active);
  const customSelection = selectedCount > 0 && !chosenAudience;
  const eventDayLabel = (days: number) => EVENT_OFFSET_CHOICES.find(choice => choice.days === days)?.label ?? (days > 0 ? `행사 ${days}일 전` : `행사 ${-days}일 후`);
  const whenLabel = scheduleBadInput ? "시각 확인 필요" : campaignDraft.scheduled
    ? (effectiveScheduleChoice === "EVENT" ? `${eventDayLabel(eventOffset.days)} ${clockLabel(eventOffset.time)}` : formatDayTime(campaignDraft.scheduled)) || "시각 확인 필요" : "지금 바로";
  const sendMethodWith = campaignDraft.channel === "ALIMTALK" ? "알림톡으로" : campaignDraft.channel === "MMS" ? "사진 문자로" : "문자로";
  const reviewMethodLabel = campaignDraft.channel === "ALIMTALK" ? `알림톡${campaignDraft.smsFallback ? " · 안 가면 문자로" : ""}` : campaignDraft.channel === "MMS" ? "사진 문자" : `문자 · ${bodyKind}`;
  const reviewAudienceLabel = chosenAudience ? `${chosenAudience.label} ${selectedCount}명` : selectedNames ? `${selectedNames}${selectedCount > 1 ? ` · 모두 ${selectedCount}명` : ""}` : `${selectedCount}명`;
  // Approved = an alimtalk template that carries the provider's approval id and is not archived.
  const approvedAlimtalkTemplates = state.templates.filter(template => template.channel === "ALIMTALK" && Boolean(template.solapiTemplateId) && !template.archived);
  const reviewButtons = campaignDraft.channel === "ALIMTALK" ? approvedAlimtalkTemplates.find((template) => template.id === selectedTemplateId)?.buttons ?? [] : [];
  // 승인 전인 알림톡 템플릿: 승인을 기다리는 중이면 기다리라고, 요청 전·반려면 무엇을 누를지 보내기 화면에서 바로 말한다.
  const waitingAlimtalk = state.templates.filter(template => template.channel === "ALIMTALK" && !template.solapiTemplateId && !template.archived);
  const reviewingAlimtalk = waitingAlimtalk.find(template => alimtalkReviewView(template).canCheck);
  const missingCampaignVariable = campaignFieldsOf(campaignDraft.body).find((field) => !(campaignDraft.variables?.[field.name] ?? "").trim());
  const templateChoice = selectedTemplateId || (loadedPurpose && campaignDraft.channel !== "ALIMTALK" ? loadedPurpose.key : "");
  const pickableTemplates = state.templates.filter(template => campaignDraft.channel === "ALIMTALK"
    ? template.id === selectedTemplateId || approvedAlimtalkTemplates.includes(template)
    : template.channel !== "ALIMTALK" && (!template.archived || template.id === templateChoice));
  // A basic template turned into an alimtalk goes through Kakao like the event's own ones.
  const basicTemplates = campaignDraft.channel === "ALIMTALK" ? [] : pickableTemplates.filter((template) => isBasicTemplate(template.id));
  const ownTemplates = pickableTemplates.filter((template) => !basicTemplates.includes(template));
  const channelCards: OptionCard[] = [
    { value: "SMS", label: "문자", hint: "한글 45자가 넘으면 장문으로 나갑니다", icon: <MessageIcon /> },
    { value: "MMS", label: "사진 문자", hint: "사진 1장을 함께 보냅니다", icon: <PhotoGlyph /> },
    { value: "ALIMTALK", label: "카카오 알림톡", hint: "카카오가 승인한 문구만 보낼 수 있습니다", icon: <KakaoGlyph />, tone: "kakao" },
  ];
  const isPastInput = (value: string) => { const at = value ? scheduledInstant(value) : null; return Boolean(at) && Date.parse(at as string) <= nowMs; };
  const schedulePast = isPastInput(campaignDraft.scheduled);
  const eventResult = state.eventDate ? eventRelativeSchedule(state.eventDate, eventOffset) : "";
  const scheduleCards: OptionCard[] = [
    { value: "NOW", label: "지금" },
    { value: "EVENT", label: eventDayLabel(eventOffset.days), phoneLabel: eventDayLabel(eventOffset.days).replace(/^행사 /, ""), hint: eventResult ? `${formatDayTime(eventResult)}${isPastInput(eventResult) ? " · 이미 지남" : ""}` : "행사일이 없어 쓸 수 없습니다", disabled: !eventDateKnown },
    { value: "DATE", label: "날짜·시각 정하기", phoneLabel: "시각 정하기" },
  ];
  const serverCanAuto = scheduleModeDefault(state.messageSchedule, state.integrations.connected) === "AUTO";
  const alimtalkNeedsTemplate = campaignDraft.channel === "ALIMTALK" && !approvedAlimtalkTemplates.some(template => template.id === selectedTemplateId);
  const recipientReviewNode = recipientReviewRequired ? (
    <div className={uiStyles.formStack}>
      <ConsoleNotice tone="warning" role="status" id="campaign-recipients-error">{campaignFieldError?.message ?? "최신 명단을 불러온 뒤 다시 보내세요."}</ConsoleNotice>
      <div><ProductButton id="recipient-review-refresh" type="button" variant="secondary" onClick={() => void reloadReviewedRecipients()}>
        {busyAction === "recipient-review" ? "불러오는 중" : "최신 명단 불러오기"}
      </ProductButton></div>
    </div>
  ) : null;
  const templateUseDialogNode = (
    <>
                    {pendingTemplateUse ? (
                      <ConsoleDialog title="템플릿으로 바꿀까요?" onClose={() => setPendingTemplateUse(null)} busy={busyAction !== null || uncertainMmsUpload || Boolean(uncertainCreate)}>
                        <div className={styles.modalConfirm}>
                        <ConsoleConfirm presentation="inline"
                        summary={`〈${pendingTemplateUse.name}〉 문구로 바꿉니다. 받는 사람과 사진은 그대로 두며, 발송되지 않습니다.`}
                        confirmLabel="템플릿으로 바꾸기" cancelLabel="현재 내용 유지"
                        busy={busyAction !== null || uncertainMmsUpload || Boolean(uncertainCreate)}
                        onConfirm={() => {
                          const latest = state.templates.find(item => item.id === pendingTemplateUse.id);
                          if (!latest || latest.archived || latest.body !== pendingTemplateUse.body || latest.channel !== pendingTemplateUse.channel || latest.solapiTemplateId !== pendingTemplateUse.solapiTemplateId) {
                            setPendingTemplateUse(null); setCampaignError("템플릿이 변경됐습니다. 최신 템플릿을 다시 선택하세요."); return;
                          }
                          applyTemplate(pendingTemplateUse);
                        }} onCancel={() => setPendingTemplateUse(null)} />
                        </div>
                      </ConsoleDialog>
                    ) : null}
    </>
  );
  // 「N명에게 보내기」: 막히는 이유가 있으면 그 칸으로 가고, 없으면 확인 팝업을 연다. 확인 팝업을 닫으면 준비한 요청을 버린다.
  function composeRequestReview(event?: React.FormEvent<HTMLFormElement>) {
    if (mode !== "compose") return;
    event?.preventDefault();
    if (inFlightRef.current || uploadingImage || uncertainMmsUpload) return;
    // Failure focus: the shared error-focus effect already lands on the real
    // fields; the fallbacks below mirror it for block states that stage no
    // field error (ids/review-block and the read-only refresh button).
    // Open on the explicit staging result: re-submitting an unchanged draft
    // reuses the staged commandId (takeCommandId) and returns false, so the
    // dialog never reopens until the draft or selection actually changes.
    const draft = simulateForced && !campaignDraft.simulate ? { ...campaignDraft, simulate: true, scheduleMode: "MANUAL" as const } : campaignDraft;
    if (draft !== campaignDraft) setCampaignDraft(draft);
    const staged = requestCampaignCreate(event, draft);
    if (staged) {
      setTitleOpen(false);
      setComposeDialogOpen(true);
      return;
    }
    if (recipientReviewRequired) window.setTimeout(() => document.getElementById("recipient-review-refresh")?.focus(), 0);
    if (!selectedIds.length) window.setTimeout(() => document.getElementById("campaign-recipients-title")?.focus({ preventScroll: true }), 0);
  }
  // 확인 팝업에서 바꾸는 두 가지(기록 이름·연습). 바꾼 초안으로 바로 다시 확인하므로 보내는 내용과 보이는 내용이 늘 같다.
  function editReviewedDraft(patch: Partial<Pick<CampaignDraft, "title" | "simulate" | "scheduleMode">>) {
    if (inFlightRef.current || compositionPending) return;
    const next = { ...campaignDraft, ...patch };
    setCampaignDraft(next);
    // 막히는 이유(티켓 확인 등)가 생기면 팝업을 닫아 화면의 안내를 보인다.
    if (!requestCampaignCreate(undefined, next)) setComposeDialogOpen(false);
  }
  function composeCancelReview() {
    if (busyAction !== null || compositionPending) return;
    // Definite failure closure: dismissing the review discards the staged
    // confirmation, its tick, and the staged slot. Clearing the slot forces
    // the next review to stage a fresh commandId, so returning with an
    // unchanged draft still reopens; nothing was transmitted (attempted stays
    // false until executeCampaignCreate posts), so no ambiguity is created.
    campaignCreateRef.current = null;
    setSendPending(null);
    setComposeDialogOpen(false);
    setCampaignFieldError(null);
  }
  // Shared MMS recovery actions: the compose screen and the list both
  // surface the same uncertain-upload recovery; identical buttons, one JSX
  // site. Heading ids stay per-branch (compose vs list) so the
  // aria-labelledby targets stay unique.
  const mmsRecoveryActions = (
    <div className={styles.sendRecoveryActions}>
      <ProductButton type="button" variant="secondary" disabled={uploadingImage || busyAction !== null || messagesLocked || abandonMmsUploadConfirm} onClick={() => { const attempt = mmsUploadRef.current; if (attempt) void uploadMmsImage(attempt.file); }}>같은 사진 요청 다시 시도</ProductButton>
      <ProductButton type="button" variant="secondary" disabled={uploadingImage || busyAction !== null || abandonMmsUploadConfirm} onClick={() => setAbandonMmsUploadConfirm(true)}>확인 전 그만두기</ProductButton>
    </div>
  );

  // One focus-only bypass (WCAG 2.4.1) at the front of the single compose screen: it lands on the review button, or on the
  // review summary that explains why the button is disabled (checked at click time; a disabled button cannot take focus).
  function bypassToCampaignSubmit(event: React.MouseEvent<HTMLAnchorElement>) {
    event.preventDefault();
    const submit = document.getElementById("campaign-submit") as HTMLButtonElement | null;
    (submit && !submit.disabled ? submit : document.getElementById("campaign-submit-warning"))?.focus();
  }

  function renderComposeSections() {
    if (state.kind !== "ready") return null;
    return (
    <div className={look.composePage} data-mode="compose">
      <a id="campaign-submit-bypass" className="skip-link" href="#campaign-submit" data-skip-to="campaign-submit" onClick={bypassToCampaignSubmit}>보내기 버튼으로 건너뛰기</a>
      {uncertainMmsUpload ? <section className={styles.sendRecovery} aria-labelledby="campaign-compose-mms-heading">
        <h2 id="campaign-compose-mms-heading" tabIndex={-1}>MMS 사진 확인 필요</h2>
        <p>사진이 이미 올라갔을 수 있습니다. 같은 사진 요청을 다시 시도해 확인하세요. 이 동작은 메시지를 발송하지 않습니다. 선택한 사진은 이 화면에만 유지됩니다.</p>
        {mmsUploadError ? <p className={styles.fieldError} role="alert">{mmsUploadError}</p> : null}
        {mmsRecoveryActions}
        {abandonMmsUploadConfirm ? <ConsoleConfirm
          summary="확인을 그만둬도 이미 업로드된 사진이 서버에 남을 수 있습니다. 발송할 사진을 다시 선택해야 합니다. 그만둘까요?"
          confirmLabel="확인 그만두기"
          onConfirm={() => {
            mmsUploadRef.current = null;
            setUncertainMmsUpload(false);
            setMmsUploadError(null);
            setAbandonMmsUploadConfirm(false);
            setCampaignDraft((current) => ({ ...current, imageFileId: "", imageName: "" }));
            setCampaignFieldError({ field: "imageFileId", message: "발송할 사진을 다시 선택하세요." });
          }}
          onCancel={() => setAbandonMmsUploadConfirm(false)} /> : null}
      </section> : null}
      <ConsoleToast message={composeNotice ?? ""} />
      {reloadSummary ? (
        <ConsoleNotice tone="info" role="status" id="campaign-reload-summary">{reloadSummary}</ConsoleNotice>
      ) : null}
      <ValidatedForm onSubmit={composeRequestReview}>
        <fieldset className={styles.composeLock} disabled={messagesLocked || compositionPending}>
          <legend className="sr-only">발송 내용과 수신자</legend>
        {/* 2026-12-23 owner 시안: 방법·받는 사람·내용·보낼 때가 한 화면에 모두 보이고, 명단 고르기와 보내기 전 확인은 팝업이다. */}
        <div className={look.sendLayout}>
          <div className={look.sendRows}>
            <section className={look.sendRow} aria-labelledby="campaign-method-title">
              <h2 className={look.sendLabel} id="campaign-method-title" tabIndex={-1}>방법</h2>
              {renderComposeMethodFields()}
            </section>
            <section className={look.sendRow} aria-labelledby="campaign-recipients-title">
              <h2 className={look.sendLabel} id="campaign-recipients-title" tabIndex={-1}>받는 사람</h2>
              <div className={look.sendField}>
                {recipientReviewNode}
                <div className={look.audiencePresets} role="group" aria-labelledby="campaign-recipients-title">
                  {audiencePresets.map(preset => <button key={preset.key} type="button" id={`recipient-preset-${preset.key}`} className={look.audienceCard} aria-pressed={preset.active} disabled={preset.count === 0 || messagesLocked} title={preset.key === "not-entered" ? "입장 기록이 확인된 사람만 셉니다. 입장 여부를 알 수 없는 사람은 포함하지 않습니다." : undefined} onClick={() => selectAudience(preset.key, preset.active)}>
                    <strong>{preset.label}</strong><b>{preset.count}</b>
                  </button>)}
                  <button type="button" id="recipient-pick-open" className={look.audienceCard} aria-haspopup="dialog" data-picked={customSelection ? "true" : undefined} disabled={messagesLocked} aria-describedby={campaignFieldError?.field === "ids" ? "campaign-recipients-error" : undefined} onClick={() => openRecipientPicker()}>
                    <span className={look.audienceText}><strong>명단에서 고르기</strong>{customSelection && selectedNames ? <small>{selectedNames}</small> : null}</span>
                    {customSelection ? <b>{selectedCount}</b> : <ChevronRightIcon />}
                  </button>
                </div>
                {pendingRiskCount > 0 ? (
                  <p className={styles.riskWarning} id="recipient-risk-warning" role="alert">
                    고른 사람 중 승인 대기·대기 명단이 {pendingRiskCount}명 있습니다.
                  </p>
                ) : null}
                {campaignFieldError?.field === "ids" && !recipientReviewRequired ? <p className={styles.fieldError} id="campaign-recipients-error" role="alert">{campaignFieldError.message}</p> : null}
              </div>
            </section>
            <section className={look.sendRow} aria-labelledby="campaign-content-title">
              <h2 className={look.sendLabel} id="campaign-content-title" tabIndex={-1}>내용</h2>
              <div className={look.sendField} id="campaign-content">{renderComposeContentFields()}</div>
            </section>
            <section className={look.sendRow} id="campaign-delivery" aria-labelledby="campaign-delivery-title">
              <h2 className={look.sendLabel} id="campaign-delivery-title" tabIndex={-1}>보낼 때</h2>
              {renderComposeScheduleFields()}
            </section>
          </div>
          {previewOpen ? null : renderPreview(campaignDraft, selectedTemplateId, selectedPeople)}
        </div>
        <div className={look.stepFooter} data-compose="true" data-empty={selectedCount === 0 || undefined}>
          <div className={look.stepNoteBlock}>
            {campaignError && !uncertainCreate ? <p className={styles.fieldError} id="campaign-compose-error" role="alert">{campaignError}</p> : null}
            {ticketLinkInvalidCount > 0 ? <p className={styles.help} role="note">
              티켓을 확인해야 하는 사람 {ticketLinkInvalidCount}명{" "}
              <ProductLink variant="ghost" href={`/console/events/${encodeURIComponent(eventId)}/participants?ticket=review`}>참가자 보기</ProductLink>
            </p> : null}
            <h3 className="sr-only" id="campaign-review-heading" tabIndex={-1}>보내기 전 요약</h3>
            <p className={look.reviewSummary} id="campaign-submit-warning" tabIndex={-1}>
              {messagesLocked ? messagesLockReason : selectedCount === 0 ? "받는 사람을 먼저 고르세요." : scheduleBadInput ? "보낼 날짜와 시각을 확인해 주세요." : missingCampaignVariable ? `${missingCampaignVariable.label} 칸을 채워 주세요.` : <><strong>{selectedCount}명</strong>{simulateDraft ? "의 연습 기록만 남깁니다. 실제로 보내지 않습니다." : `에게 ${scheduledDraft ? `${whenLabel}에` : "지금"} ${sendMethodWith} 보냅니다`}</>}
            </p>
          </div>
          <div className={look.stepActions}>
            <ProductButton
              id="campaign-submit"
              variant="primary"
              size="lg"
              type="submit"
              disabled={selectedCount === 0 || busyAction !== null || uploadingImage || messagesLocked || otherCreateReceipt || uncertainMmsUpload || compositionPending}
              aria-describedby={campaignError && !uncertainCreate ? "campaign-submit-warning campaign-compose-error" : "campaign-submit-warning"}
              title={messagesLocked ? messagesLockReason : selectedCount === 0 ? "받는 사람을 먼저 고르세요." : undefined}
            >
              {busyAction === "campaign" ? "요청 중…" : selectedCount === 0 ? "보내기" : simulateDraft ? "연습 기록 남기기" : scheduledDraft ? `${selectedCount}명에게 예약하기` : `${selectedCount}명에게 보내기`}
            </ProductButton>
          </div>
        </div>
        </fieldset>
      </ValidatedForm>
      {templateUseDialogNode}
      {pendingPurpose ? (
        <ConsoleDialog title="문구를 바꿀까요?" onClose={() => setPendingPurpose(null)} busy={busyAction !== null || uncertainMmsUpload || Boolean(uncertainCreate)}>
          <div className={styles.modalConfirm}>
            <ConsoleConfirm presentation="inline"
              summary={`〈${pendingPurpose.label}〉 문구로 바꿉니다. 받는 사람과 예약은 그대로 두며, 발송되지 않습니다.`}
              confirmLabel="문구 바꾸기" cancelLabel="현재 내용 유지"
              busy={busyAction !== null || uncertainMmsUpload || Boolean(uncertainCreate)}
              onConfirm={() => applyPurpose(pendingPurpose)} onCancel={() => setPendingPurpose(null)} />
          </div>
        </ConsoleDialog>
      ) : null}
      {previewOpen ? (
        <ConsoleDialog title="받는 사람 화면" onClose={() => setPreviewOpen(false)} footer={<ProductButton type="button" variant="secondary" onClick={() => setPreviewOpen(false)}>닫기</ProductButton>}>
          {renderPreview(campaignDraft, selectedTemplateId, selectedPeople)}
        </ConsoleDialog>
      ) : null}
      {recipientPicker ? (
        <ConsoleDialog title="명단에서 고르기" titleId="recipient-picker-title" onClose={cancelRecipientPicker}
          footer={(
            <div className={look.pickerFooter}>
              {showSelectedOnly || charsetCandidatesOnly ? <span /> : <label className={look.selectAllOption}>
                <input
                  type="checkbox"
                  checked={allVisibleSelected}
                  disabled={visibleRecipients.length === 0 || messagesLocked || compositionPending}
                  ref={(node) => { if (node) node.indeterminate = someVisibleSelected; }}
                  onChange={(event) => setAllRecipients(event.target.checked, visibleRecipients)}
                />
                보이는 {visibleRecipients.length}명 모두 고르기
              </label>}
              <div className={look.stepActions}>
                <ProductButton type="button" variant="ghost" onClick={cancelRecipientPicker}>취소</ProductButton>
                <ProductButton id="recipient-pick-done" type="button" variant="primary" disabled={selectedCount === 0 || messagesLocked} onClick={finishRecipientPicker}>{selectedCount}명 고르기 완료</ProductButton>
              </div>
            </div>
          )}>
          <fieldset id="campaign-recipients" className={look.recipientPick} disabled={messagesLocked || compositionPending}>
            <legend className="sr-only">받는 사람 고르기</legend>
            {renderComposeRecipientFields()}
          </fieldset>
        </ConsoleDialog>
      ) : null}
      {composeDialogOpen ? (
        <ConsoleDialog
          title={reviewView ? `${reviewView.reviewedIds.length}명${reviewView.payload.simulate === true ? "의 연습 기록을 남길까요?" : reviewView.payload.scheduled ? "에게 예약할까요?" : "에게 보낼까요?"}` : "보내기 전 확인"}
          onClose={() => { if (busyAction === null && !compositionPending) composeCancelReview(); }}
          busy={busyAction !== null || compositionPending}
          canClose={() => busyAction === null && !compositionPending}
          footer={(
            <div className={look.confirmFooter} role="group" aria-label="실행 확인" aria-describedby="campaign-review-lines">
              {sendPending && !reviewIsCurrent ? (
                <p className={styles.reviewInvalidated} id="campaign-review-status" role="status">그 사이 받는 사람·내용이나 발송 연결이 바뀌었습니다. 「다시 확인하기」를 눌러 주세요.</p>
              ) : !sendPending && busyAction === "campaign" ? (
                <p className={styles.stepNote} id="campaign-review-status" role="status">서버에 요청을 보내고 있습니다.</p>
              ) : !sendPending && !uncertainCreate ? (
                <p className={styles.stepNote} id="campaign-review-status" role="status">확인할 내용이 없습니다. 이 창을 닫고 다시 눌러 주세요.</p>
              ) : null}
              {campaignError && !uncertainCreate ? <p className={styles.fieldError} id="campaign-request-error" role="alert">{campaignError}</p> : null}
              <ProductButton type="button" variant="secondary" size="lg" disabled={busyAction !== null || compositionPending} onClick={composeCancelReview}>취소</ProductButton>
              {sendPending && !reviewIsCurrent ? (
                <ProductButton id="campaign-rereview" type="button" variant="primary" size="lg" disabled={busyAction !== null || compositionPending || messagesLocked} onClick={() => composeRequestReview()}>다시 확인하기</ProductButton>
              ) : (
                <ProductButton id="campaign-final" type="button" variant="primary" size="lg" disabled={!reviewIsCurrent || busyAction !== null || compositionPending} onClick={confirmSend}>
                  {busyAction === "campaign" ? "요청 중…" : reviewView?.confirmLabel ?? "보내기"}
                </ProductButton>
              )}
            </div>
          )}
        >
          {reviewView ? (
            <section className={look.confirmBody} aria-label="발송 요약">
              <dl className={look.reviewFacts}>
                <div><dt>방법</dt><dd>{reviewMethodLabel}</dd></div>
                <div><dt>받는 사람</dt><dd>{reviewAudienceLabel}</dd></div>
                <div><dt>보낼 때</dt><dd>{typeof reviewView.payload.scheduled === "string" ? formatDate(reviewView.payload.scheduled) : "지금 바로"}</dd></div>
                <div><dt>내용</dt><dd className={look.reviewBody}>{previewMessageExample(reviewView.reviewedDraft.body, state.eventName, reviewView.reviewedDraft.channel === "ALIMTALK" ? alimtalkDate(state.eventDate) : state.eventDate, selectedPeople[0]?.name, reviewView.reviewedDraft.variables)}</dd></div>
                {reviewButtons.length ? <div><dt>버튼</dt><dd>{reviewButtons.map((button) => button.name).join(" · ")}</dd></div> : null}
                <div>
                  <dt>기록 이름</dt>
                  <dd className={look.recordName}>
                    {titleOpen && sendPending ? (
                      <input id="campaign-title" aria-label="기록 이름" maxLength={100} value={campaignDraft.title} placeholder={autoTitlePreview} disabled={busyAction !== null || compositionPending}
                        aria-invalid={campaignFieldError?.field === "title"} aria-describedby={campaignFieldError?.field === "title" ? "campaign-title-error" : undefined}
                        onChange={(event) => editReviewedDraft({ title: event.target.value })} />
                    ) : (
                      <>
                        <span>{text(reviewView.payload.title)}</span>
                        <ProductButton type="button" variant="ghost" className={look.quietAction} id="campaign-title-edit" disabled={!sendPending || busyAction !== null || compositionPending} onClick={() => { setTitleOpen(true); window.requestAnimationFrame(() => document.getElementById("campaign-title")?.focus()); }}>바꾸기</ProductButton>
                      </>
                    )}
                  </dd>
                </div>
              </dl>
              {campaignFieldError?.field === "title" ? <p className={styles.fieldError} id="campaign-title-error" role="alert">{campaignFieldError.message}</p> : null}
              <label className={look.simulateOption}>
                <input
                  id="campaign-simulate"
                  type="checkbox"
                  checked={reviewView.payload.simulate === true}
                  disabled={!sendPending || busyAction !== null || compositionPending || newOrgSimOnly || (state.integrations.connected !== true && !reviewView.payload.scheduled)}
                  onChange={(event) => { simulateTouchedRef.current = true; editReviewedDraft({ simulate: event.target.checked, scheduleMode: event.target.checked ? "MANUAL" : campaignDraft.scheduleMode }); }}
                />
                <span>연습으로 기록만 남기고 실제로는 보내지 않기{state.integrations.connected !== true ? <small>{newOrgSimOnly || !reviewView.payload.scheduled ? "발송 연결이 없어 지금은 연습 기록만 남길 수 있습니다." : "발송 연결이 없어 예약은 나중에 직접 보내야 합니다."}</small> : null}</span>
              </label>
              <p className={look.reviewLines} id="campaign-review-lines">{confirmLines(reviewView.summary)}</p>
              {reviewTicketInvalid > 0 ? <p className={styles.help} role="note">
                티켓을 사용할 수 없거나 상태를 확인할 수 없는 사람이 {reviewTicketInvalid}명 있습니다. {reviewView.reviewedDraft.simulate ? "연습 기록은 남길 수 있지만 실제로 보내기 전에 확인하세요." : "실제로 보내기 전에 확인하세요."}
              </p> : null}
            </section>
          ) : null}
          {uncertainCreate ? (
            <section className={styles.sendRecovery} aria-labelledby="campaign-review-recovery-heading">
              <h2 id="campaign-review-recovery-heading" tabIndex={-1}>발송 요청 확인 필요</h2>
              <p>이미 요청이 기록됐을 수 있습니다. 서버 확인은 메시지를 다시 보내지 않습니다. 같은 요청 재시도는 아직 처리되지 않은 경우 발송을 진행할 수 있습니다.</p>
              {campaignError ? <p className={styles.fieldError} role="alert">{campaignError}</p> : null}
              <div className={styles.sendRecoveryActions}>
                <ProductButton type="button" variant="secondary" disabled={busyAction !== null || checkingCreate || abandonCreateConfirm} onClick={() => void checkCampaignCreate()}>{checkingCreate ? "확인 중…" : "서버 처리 확인"}</ProductButton>
                <ProductButton type="button" variant="secondary" disabled={busyAction !== null || checkingCreate || abandonCreateConfirm || messagesLocked} onClick={() => void executeCampaignCreate(uncertainCreate)}>같은 요청 다시 시도</ProductButton>
                <ProductButton type="button" variant="secondary" disabled={busyAction !== null || checkingCreate || abandonCreateConfirm} onClick={() => setAbandonCreateConfirm(true)}>확인 전 그만두기</ProductButton>
              </div>
              {abandonCreateConfirm ? <ConsoleConfirm
                summary="이전 요청이 이미 발송됐을 수 있습니다. 확인을 그만둬도 요청은 취소되지 않습니다. 발송 기록을 확인하기 전 같은 안내를 다시 보내지 마세요."
                confirmLabel="확인 그만두기"
                onConfirm={() => {
                  const attempt = uncertainCreateRef.current;
                  if (!attempt) return;
                  abandonOperatorAttempt(attempt.id);
                  forgetOperatorReceipt(attempt.id);
                  campaignCreateRef.current = null;
                  uncertainCreateRef.current = null;
                  setUncertainCreate(null);
                  setAbandonCreateConfirm(false);
                  setCampaignError("이전 요청이 발송됐을 수 있습니다. 발송 기록을 확인한 뒤 다시 진행하세요.");
                }}
                onCancel={() => setAbandonCreateConfirm(false)} /> : null}
            </section>
          ) : otherCreateReceipt ? (
            <ConsoleNotice tone="warning" role="status">이전에 요청한 발송의 처리 결과를 먼저 확인하세요. 화면 위의 처리 결과 확인에서 서버에 다시 보내지 않고 조회할 수 있습니다.</ConsoleNotice>
          ) : null}
        </ConsoleDialog>
      ) : null}
    </div>
    );
  }
  // The field groups are plain render helpers, not components, so the shared refs and hook-owned state stay in this one owner.
  function renderComposeRecipientFields() {
    const chips: { key: string; label: string; count: number }[] = [
      ...RECIPIENT_STATUS_OPTIONS.map(option => ({ key: option.value, label: option.label, count: activeParticipants.filter(person => matchesRecipientFilter(person, option.value)).length }))
        .filter(option => option.count > 0 || ["ALL", "APPROVED", recipientStatus].includes(option.key)),
      { key: "SELECTED", label: "고른 사람", count: selectedCount },
    ];
    return (
      <>
        <div className={look.recipientFilters}>
          <label htmlFor="recipient-search">
            <span className="sr-only">이름·소속·연락처로 찾기</span>
            <input
              id="recipient-search"
              type="search"
              placeholder="이름·소속·연락처로 찾기"
              value={recipientQuery}
              onChange={(event) => { setRecipientQuery(event.target.value); setShowSelectedOnly(false); setCharsetCandidatesOnly(false); }}
            />
          </label>
          {recipientGroups.length > 1 ? <label htmlFor="recipient-group-filter">
            <span className="sr-only">그룹</span>
            <select id="recipient-group-filter" value={recipientGroup} onChange={event => { setRecipientGroup(event.target.value); setShowSelectedOnly(false); setCharsetCandidatesOnly(false); }}>
              <option value="">모든 그룹</option>
              {recipientGroups.map(group => <option key={group} value={group}>{group}</option>)}
            </select>
          </label> : null}
        </div>
        <div className={look.recipientChips} id="recipient-status-filter" role="group" aria-label="명단 좁혀 보기">
          {chips.map(chip => {
            const pressed = chip.key === "SELECTED" ? showSelectedOnly : !showSelectedOnly && !charsetCandidatesOnly && recipientStatus === chip.key;
            return <button key={chip.key} type="button" id={chip.key === "SELECTED" ? "recipient-selected-only" : undefined} className={look.chip} aria-pressed={pressed}
              onClick={() => { setCharsetCandidatesOnly(false); if (chip.key === "SELECTED") { setShowSelectedOnly(!showSelectedOnly); return; } setShowSelectedOnly(false); setRecipientStatus(chip.key); }}>{chip.label} {chip.count}</button>;
          })}
          {selectedCount > 0 ? <ProductButton type="button" className={styles.textButton} variant="ghost" id="recipient-clear-all" onClick={clearAllRecipients}>모두 해제</ProductButton> : null}
        </div>
        {charsetCandidatesOnly ? <p className={styles.help} role="status">이름에 문자로 보낼 수 없는 글자가 있는 {charsetCandidateIds.size}명입니다. <ProductButton id="recipient-charset-reset" type="button" className={styles.textButton} variant="ghost" onClick={() => setCharsetCandidatesOnly(false)}>전체 명단으로</ProductButton></p> : null}
        {visibleRecipients.length ? (
          <ul className={look.recipientList} aria-label="참가자 선택">
            {visibleRecipients.map((person) => (
              <li key={person.id}>
                <label className={look.recipientRow}>
                  <input
                    type="checkbox"
                    checked={selectedSet.has(person.id)}
                    onChange={() => toggleRecipient(person.id)}
                  />
                  <span className={look.recipientName}>{person.name}</span>
                  <span className={look.recipientMeta} data-recipient-meta>
                    {person.company ? `${person.company} · ` : ""}{person.group} · {maskPhone(person.phone)}{person.status === "APPROVED" ? "" : ` · ${participantStatusLabel(person.status)}`}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        ) : showSelectedOnly ? (
          <ConsoleEmptyState kind="filtered" title="아직 고른 사람이 없습니다." />
        ) : activeParticipants.length ? (
          <ConsoleEmptyState kind="filtered" title="조건에 맞는 사람이 없습니다." />
        ) : (
          <ConsoleEmptyState title="등록된 참가자가 없습니다." />
        )}
        {conflictingRecipients > 0 ? <p className={styles.help} role="note">
          신청 상태와 취소 기록이 일치하지 않는 {conflictingRecipients}명은 명단에서 뺐습니다. {" "}
          <ProductLink className={styles.guideAction} variant="ghost" href={`/console/events/${encodeURIComponent(eventId)}/participants?ticket=review`}>참가자 명단에서 확인</ProductLink>
        </p> : null}
      </>
    );
  }
  function renderComposeMethodFields() {
    return (
      <fieldset id="campaign-how-panel" className={look.sendField} disabled={messagesLocked || compositionPending}>
        <legend className="sr-only">발송 방법</legend>
        <OptionCards
          id="campaign-channel"
          legend="보내는 방법"
          value={campaignDraft.channel === "ALIMTALK" ? "ALIMTALK" : campaignDraft.channel === "MMS" ? "MMS" : "SMS"}
          options={channelCards}
          columns={3}
          segmented
          invalid={campaignFieldError?.field === "channel"}
          describedBy={campaignFieldError?.field === "channel" ? "campaign-channel-error" : undefined}
          onChange={(value) => chooseChannel(value === "ALIMTALK" ? "ALIMTALK" : value === "MMS" ? "MMS" : "SMS")}
        />
        {campaignFieldError?.field === "channel" ? <p className={styles.fieldError} id="campaign-channel-error" role="alert">{campaignFieldError.message}</p> : null}
        {campaignDraft.channel === "ALIMTALK" ? (
          <>
            <label className={look.checkLine}>
              <input id="campaign-sms-fallback" type="checkbox" checked={campaignDraft.smsFallback} aria-invalid={campaignFieldError?.field === "smsFallback" || undefined}
                aria-describedby={campaignFieldError?.field === "smsFallback" ? "campaign-sms-fallback-error" : undefined}
                onChange={(event) => { const smsFallback = event.target.checked; setCampaignDraft((current) => ({ ...current, smsFallback })); setCampaignFieldError(current => current?.field === "smsFallback" ? null : current); }} />
              <span>알림톡이 안 가면 문자로 대신 보내기 <small>문자 요금이 들 수 있습니다.</small></span>
            </label>
            {campaignFieldError?.field === "smsFallback" ? <p id="campaign-sms-fallback-error" className={styles.fieldError} role="alert">{campaignFieldError.message}</p> : null}
          </>
        ) : null}
        {campaignDraft.channel === "MMS" ? (
          <div className={look.photo} data-message-attachment>
            <input
              id="campaign-image"
              className={look.photoInput}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              disabled={uploadingImage || messagesLocked}
              title={messagesLocked ? messagesLockReason : undefined}
              aria-invalid={campaignFieldError?.field === "imageFileId"}
              aria-describedby={campaignFieldError?.field === "imageFileId" ? "campaign-image-error" : "campaign-image-help"}
              onChange={(event) => { attachPhoto(event.target.files?.[0]); event.target.value = ""; }}
            />
            {campaignDraft.imageFileId ? (
              <div className={look.photoRow}>
                <img className={look.photoThumb} src={imagePreviewUrl ?? `/api/events/${encodeURIComponent(eventId)}/files/${encodeURIComponent(campaignDraft.imageFileId)}`} alt="첨부한 사진 미리보기" />
                <span className={look.photoMeta}><strong>{campaignDraft.imageName || "사진 1장"}</strong><small id="campaign-image-help" role="status">사진 문자는 별도 요금이 듭니다.</small></span>
                <label className={look.photoAction} htmlFor="campaign-image">바꾸기</label>
                <ProductButton type="button" variant="ghost" disabled={uploadingImage || messagesLocked || uncertainMmsUpload} onClick={removePhoto}>삭제</ProductButton>
              </div>
            ) : (
              <label
                className={look.drop}
                htmlFor="campaign-image"
                data-over={photoDrag ? "true" : undefined}
                data-busy={uploadingImage ? "true" : undefined}
                onDragOver={(event) => { event.preventDefault(); setPhotoDrag(true); }}
                onDragLeave={() => setPhotoDrag(false)}
                onDrop={(event) => { event.preventDefault(); setPhotoDrag(false); attachPhoto(event.dataTransfer.files?.[0]); }}
              >
                <UploadIcon />
                <strong>{uploadingImage ? "사진을 올리는 중입니다" : "사진 고르기"}</strong>
                <small id="campaign-image-help" role="status">JPG·PNG·WebP 1장 · 사진 문자는 별도 요금이 듭니다.</small>
              </label>
            )}
            {campaignFieldError?.field === "imageFileId" ? <p className={styles.fieldError} id="campaign-image-error" role="alert">{campaignFieldError.message}</p> : null}
          </div>
        ) : null}
      </fieldset>
    );
  }
  function renderComposeContentFields() {
    const alimtalk = campaignDraft.channel === "ALIMTALK";
    return (
      <>
        <div className={look.templatePicker}>
          <label className="sr-only" htmlFor="campaign-template">{alimtalk ? "승인된 알림톡 템플릿" : "템플릿"}</label>
          <select
            id="campaign-template"
            value={templateChoice}
            aria-invalid={campaignFieldError?.field === "templateId"}
            aria-describedby={campaignFieldError?.field === "templateId" ? "campaign-template-error" : undefined}
            onChange={(event) => chooseTemplateOption(event.target.value)}
          >
            <option value="">{alimtalk ? approvedAlimtalkTemplates.length ? "승인된 템플릿을 고르세요" : reviewingAlimtalk ? "카카오 승인을 기다리고 있습니다" : "승인된 템플릿이 없습니다" : "직접 쓰기"}</option>
            {([[alimtalk ? "카카오가 승인한 템플릿" : "저장한 템플릿", ownTemplates], ["기본 문구", basicTemplates]] as const).map(([label, rows]) => rows.length ? <optgroup label={label} key={label}>
              {rows.map((template) => <option value={template.id} key={template.id}>{template.name}{template.archived ? " · 꺼 둠, 다시 고르세요" : ""}</option>)}
            </optgroup> : null)}
          </select>
          <ProductButton type="button" variant="secondary" disabled={busyAction !== null || uploadingImage} onClick={openTemplateManager}>새 템플릿</ProductButton>
        </div>
        {campaignFieldError?.field === "templateId" ? <p className={styles.fieldError} id="campaign-template-error" role="alert">{campaignFieldError.message}</p> : null}
        {alimtalk && approvedAlimtalkTemplates.length === 0 ? <p className={styles.help} id="campaign-template-empty" role="note" tabIndex={-1}>{reviewingAlimtalk
          ? `〈${reviewingAlimtalk.name}〉 템플릿이 카카오 승인을 기다리고 있습니다. 승인되면 여기서 고를 수 있습니다. 새로 만들 필요는 없습니다.`
          : waitingAlimtalk.length
            ? `〈${waitingAlimtalk[0].name}〉 템플릿은 아직 승인 전입니다(${alimtalkReviewView(waitingAlimtalk[0]).label}). 「템플릿 설정」에서 「승인 요청」을 누르세요.`
            : "알림톡은 카카오가 승인한 문구만 보낼 수 있습니다. 「새 템플릿」에서 만들고 승인을 요청하세요."}</p> : null}
        {loadedPurpose?.key === "basic-reminder" && autoReminderOn ? (
          <ConsoleNotice tone="warning" role="status" id="campaign-auto-reminder-overlap">자동 안내에서 전날 안내가 이미 켜져 있습니다. 같은 문자가 두 번 갈 수 있습니다.</ConsoleNotice>
        ) : null}
        {alimtalk && !alimtalkNeedsTemplate ? (
          <p className={look.approvedText} id="campaign-approved-body">
            {campaignDraft.body.split(/(\{\{[^{}]+\}\})/g).map((part, index) => {
              const name = /^\{\{(.+)\}\}$/.exec(part)?.[1];
              return name ? <mark key={index} className={look.approvedVar}>{name}</mark> : part;
            })}
          </p>
        ) : null}
        <label className="sr-only" htmlFor="campaign-body">메시지 내용</label>
        <div className={look.bodyField} hidden={alimtalk}>
          {/* 받는 사람마다 바뀌는 자리는 글자 아래 층에서 색 칸으로 보인다. 입력 값은 {{이름}} 그대로다. */}
          <div className={look.bodyMarks} ref={bodyMarksRef} aria-hidden="true">
            {campaignDraft.body.split(/(\{\{[^{}\n]+\}\})/g).map((part, index) => {
              const name = /^\{\{(.+)\}\}$/.exec(part)?.[1];
              return name ? <mark key={index}><i>{"{{"}</i>{name}<i>{"}}"}</i></mark> : part;
            })}{"\n"}
          </div>
          <textarea data-resize-none="true"
            id="campaign-body"
            ref={campaignBodyRef}
            maxLength={2000}
            rows={5}
            value={campaignDraft.body}
            readOnly={alimtalk}
            placeholder="보낼 내용을 쓰거나 위에서 템플릿을 고르세요."
            aria-invalid={campaignFieldError?.field === "body"}
            aria-describedby={campaignFieldError?.field === "body" ? "campaign-body-error campaign-body-length" : "campaign-body-length"}
            onScroll={(event) => { if (bodyMarksRef.current) bodyMarksRef.current.scrollTop = event.currentTarget.scrollTop; }}
            onChange={(event) => {
              setCampaignDraft({ ...campaignDraft, body: event.target.value });
              setCampaignFieldError(current => current?.field === "body" ? null : current);
            }}
            onKeyDown={(event) => {
              if (alimtalk || !(event.metaKey || event.ctrlKey) || event.altKey) return;
              const key = event.key.toLowerCase();
              if (key === "z" && !event.shiftKey) { event.preventDefault(); stepBody("undo"); }
              else if ((key === "z" && event.shiftKey) || key === "y") { event.preventDefault(); stepBody("redo"); }
            }}
          />
        </div>
        <div className={look.personalizationTools}>
          {alimtalk ? null : <div className={look.recipientChips} role="group" aria-label="받는 사람마다 바뀌는 정보 넣기">
            <span className={look.toolLabel}>넣기</span>
            {["이름", "행사명", "행사일", "티켓링크", "럭키번호"].map(name => {
              const label = name === "티켓링크" ? "티켓 링크" : name;
              return <button key={name} type="button" className={look.chip} aria-label={`${label} 넣기`} disabled={messagesLocked} onClick={() => insertPersonalization(name)}>{label}</button>;
            })}
          </div>}
          <div className={look.bodyTools}>
            {alimtalk ? null : <>
              <ProductButton type="button" variant="ghost" aria-label="실행 취소" title="실행 취소 (Ctrl+Z)" disabled={messagesLocked || bodyHistory.current.past.length === 0} onClick={() => stepBody("undo")} icon={<UndoGlyph />} />
              <ProductButton type="button" variant="ghost" aria-label="다시 실행" title="다시 실행 (Ctrl+Y)" disabled={messagesLocked || bodyHistory.current.future.length === 0} onClick={() => stepBody("redo")} icon={<UndoGlyph flip />} />
            </>}
            <span id="campaign-body-length" className={contentIssue?.field === "body" ? styles.fieldError : styles.help} title={alimtalk ? "알림톡은 1,000자까지 보냅니다." : "한글 45자(영문 90자)까지는 단문, 넘으면 장문입니다. 이름 등을 넣으면 받는 사람마다 길이가 달라집니다."}>{alimtalk && !campaignDraft.body ? "" : bodyLengthLabel}</span>
            <ProductButton type="button" variant="secondary" className={look.previewOpen} id="message-preview-open" onClick={() => setPreviewOpen(true)}>미리보기</ProductButton>
          </div>
        </div>
        {campaignFieldError?.field === "body" ? <p className={styles.fieldError} id="campaign-body-error" role="alert">{campaignFieldError.message}</p> : null}
        {charsetIssue && !campaignFieldError ? <p className={styles.fieldError} role="status">{charsetIssue.message}</p> : null}
        {eventNameCharsetIssue ? <p className={styles.fieldError} role="note">행사명에 문자로 보낼 수 없는 글자가 있습니다. 행사 설정에서 이름을 바꾸거나 여기서 행사명을 지워 주세요.</p> : null}
        {charsetCandidateIds.size ? <p className={styles.fieldError} role="note">이름에 문자로 보낼 수 없는 글자가 있는 사람이 {charsetCandidateIds.size}명 있습니다. {" "}<ProductButton type="button" className={styles.textButton} variant="ghost" onClick={() => openRecipientPicker({ charset: true })}>누구인지 보기</ProductButton></p> : null}
        {campaignDraft.body.includes("{{럭키번호}}") ? <p className={styles.help}>럭키번호는 럭키드로우에서 먼저 나눠 줘야 합니다. <ProductLink className={styles.guideAction} variant="ghost" href={`/console/events/${encodeURIComponent(eventId)}/draws`}>럭키드로우 열기 <ArrowRightIcon /></ProductLink></p> : null}
        {campaignFieldsOf(campaignDraft.body).length ? (
          <div className={look.variableFields} role="group" aria-label="템플릿 칸 입력">
            {campaignFieldsOf(campaignDraft.body).map((field) => (
              <label key={field.name} className={look.variableField} data-variable={field.name}>
                <span>{field.label}</span>
                <input id={`campaign-var-${field.name}`} type="text" maxLength={100} placeholder={field.placeholder} disabled={messagesLocked}
                  value={campaignDraft.variables?.[field.name] ?? ""}
                  aria-invalid={campaignFieldError?.field === "campaignVariables" && !(campaignDraft.variables?.[field.name] ?? "").trim() ? true : undefined}
                  onChange={(event) => {
                    const value = event.target.value;
                    setCampaignDraft((current) => ({ ...current, variables: { ...current.variables, [field.name]: value } }));
                    setCampaignFieldError((current) => current?.field === "campaignVariables" ? null : current);
                  }} />
              </label>
            ))}
            {campaignFieldError?.field === "campaignVariables" ? <p className={styles.fieldError} id="campaign-variables-error" role="alert">{campaignFieldError.message}</p> : null}
          </div>
        ) : null}
      </>
    );
  }
  function renderComposeScheduleFields() {
    return (
      <fieldset id="campaign-schedule" data-compose-delivery="campaign-delivery" className={look.sendField} disabled={messagesLocked || compositionPending}>
        <legend className="sr-only">보낼 때</legend>
        <OptionCards
          id="campaign-schedule-choice"
          legend="보내는 시점"
          value={effectiveScheduleChoice}
          options={scheduleCards}
          columns={3}
          phoneBar
          disabled={messagesLocked}
          onChange={(value) => chooseSchedule(value === "EVENT" ? (eventDateKnown ? "EVENT" : "DATE") : value === "DATE" ? "DATE" : "NOW")}
        />
        {effectiveScheduleChoice === "EVENT" ? <div className={look.eventOffsetRow}>
          <label htmlFor="campaign-event-offset"><span className="sr-only">행사 기준</span>
            <select id="campaign-event-offset" value={eventOffset.days} onChange={(event) => changeEventOffset({ ...eventOffset, days: Number(event.target.value) })}>
              {EVENT_OFFSET_CHOICES.map(choice => <option key={choice.days} value={choice.days}>{choice.label}</option>)}
            </select>
          </label>
          <label htmlFor="campaign-event-time"><span className="sr-only">시각 (한국 시간)</span>
            <input id="campaign-event-time" type="time" step={60} value={eventOffset.time} onChange={(event) => { if (/^([01]\d|2[0-3]):[0-5]\d$/.test(event.target.value)) changeEventOffset({ ...eventOffset, time: event.target.value }); }} />
          </label>
        </div> : null}
        {effectiveScheduleChoice === "DATE" ? <div className={look.dateField}>
          <label className="sr-only" htmlFor="campaign-scheduled">예약 시각 (한국 시간)</label>
          <input
            id="campaign-scheduled"
            ref={scheduleInputRef}
            type="datetime-local"
            step={60}
            value={campaignDraft.scheduled}
            aria-invalid={campaignFieldError?.field === "scheduled"}
            aria-describedby={campaignFieldError?.field === "scheduled" ? "campaign-scheduled-error" : undefined}
            onChange={(event) => {
              setScheduleBadInput(event.target.validity.badInput);
              const value = event.target.value;
              setCampaignDraft(current => ({ ...current, scheduled: value, scheduleMode: !value ? "MANUAL" : current.scheduled || scheduleModeTouchedRef.current ? current.scheduleMode : defaultScheduleMode() }));
              setCampaignFieldError((current) => current?.field === "scheduled" ? null : current);
            }}
            onInput={(event) => {
              if (!event.currentTarget.validity.badInput) {
                setScheduleBadInput(false);
                setCampaignFieldError((current) => current?.field === "scheduled" ? null : current);
              }
            }}
            onKeyUp={(event) => setScheduleBadInput(event.currentTarget.validity.badInput)}
            onBlur={(event) => {
              if (event.target.validity.badInput) {
                setScheduleBadInput(true);
                setCampaignFieldError({ field: "scheduled", message: "날짜와 시각을 모두 넣거나 지워 주세요." });
              }
            }}
          />
        </div> : null}
        {scheduledDraft && !scheduleBadInput && schedulePast ? (
          <p className={styles.riskWarning} id="campaign-schedule-past" role="status">이미 지난 시각입니다({formatScheduledInput(campaignDraft.scheduled)}). 날짜를 바꿔 주세요.</p>
        ) : scheduledDraft && !simulateDraft && !scheduleBadInput ? (
          <div className={look.execution} id="campaign-schedule-mode" role="group" aria-label="예약 실행 방식" data-mode={campaignDraft.scheduleMode} data-ready={campaignDraft.scheduleMode === "AUTO" && serverCanAuto ? "true" : undefined}>
            <p role="note">
              {campaignDraft.scheduleMode === "AUTO"
                ? serverCanAuto
                  ? `${formatScheduledInput(campaignDraft.scheduled)}에 자동으로 나갑니다.${effectiveScheduleChoice === "EVENT" ? " 행사 날짜를 바꾸면 함께 옮겨집니다." : ""}`
                  : `${formatScheduledInput(campaignDraft.scheduled)} 예약. 지금은 서버의 자동 발송이 꺼져 있어, 켜지기 전에는 나가지 않습니다.`
                : `${formatScheduledInput(campaignDraft.scheduled)}가 지나면 「보낸 내역」에서 「지금 보내기」를 눌러야 나갑니다.`}
            </p>
            {campaignDraft.scheduleMode !== "AUTO" && !(state.kind === "ready" && state.integrations.connected) ? (
              <small className={styles.stepReason} id="campaign-auto-blocked-reason">발송 연결이 없어 자동 발송은 쓸 수 없습니다.</small>
            ) : (
              <ProductButton type="button" variant="ghost" className={styles.textButton} onClick={() => chooseScheduleMode(campaignDraft.scheduleMode === "AUTO" ? "MANUAL" : "AUTO")}>
                {campaignDraft.scheduleMode === "AUTO" ? "직접 보내기로 바꾸기" : "자동으로 바꾸기"}
              </ProductButton>
            )}
          </div>
        ) : null}
        {campaignFieldError?.field === "scheduled" ? <p className={styles.fieldError} id="campaign-scheduled-error" role="alert">{campaignFieldError.message}</p> : null}
      </fieldset>
    );
  }

  // 확인 팝업의 「보내기」. 본문·대상·예약·첨부가 바뀌면 reviewIsCurrent가 풀려 눌리지 않고, 요청은 기존 executeCampaignCreate(같은 id·영수증·복구 경로) 하나뿐이다.
  function confirmSend() {
    if (!sendPending || !reviewIsCurrent || compositionPending) return;
    // Re-check at the moment of confirming (the page may have changed since the review was staged): the provider rule, a request
    // still in flight and an earlier unconfirmed create each keep the review on screen with a reason instead of dropping it.
    if (immediateRealSendBlocked({ connected: state.kind === "ready" && state.integrations.connected, simulate: sendPending.payload.simulate === true, scheduled: typeof sendPending.payload.scheduled === "string" })) {
      setCampaignError(IMMEDIATE_SEND_NEEDS_CONNECTION);
      return;
    }
    if (uncertainCreateRef.current || otherCreateReceipt) {
      setCampaignError("이전 발송 요청의 서버 처리 결과를 먼저 확인하세요.");
      return;
    }
    if (inFlightRef.current) {
      setCampaignError("다른 요청을 처리하는 중입니다. 끝난 뒤 다시 눌러 주세요.");
      return;
    }
    const pending = sendPending;
    setSendPending(null);
    void executeCampaignCreate(pending);
  }

  // 수신자별 미리보기 ‹ i/N ›: 화면에 있는 이름만 바꿔 넣고, 티켓 링크·럭키 번호는 자리 표시로 둔다(이 화면에는 실제 티켓 토큰이 오지 않는다).
  function renderPreview(draft: CampaignDraft, templateId: string, people: Participant[]) {
    if (state.kind !== "ready") return null;
    const needsTemplate = draft.channel === "ALIMTALK" && !approvedAlimtalkTemplates.some((template) => template.id === templateId);
    const at = people.length ? Math.min(previewIndex, people.length - 1) : 0;
    const person = people[at];
    const kakao = draft.channel === "ALIMTALK" && !needsTemplate;
    const bubble = (
      <p className={look.bubble} id="message-draft-preview">
        {needsTemplate ? <span className={look.bubbleEmpty}>템플릿을 고르면 여기에 보입니다.</span>
          : draft.body ? previewMessageParts(draft.body, state.eventName, kakao ? alimtalkDate(state.eventDate) : state.eventDate, person?.name, draft.variables) : <span className={look.bubbleEmpty}>내용을 쓰면 여기에 보입니다.</span>}
      </p>
    );
    return (
      <aside className={look.preview} aria-labelledby="message-preview-heading">
          <h3 id="message-preview-heading" className="sr-only">받는 사람 화면</h3>
        <div className={look.phone} data-channel={draft.channel}>
          <div className={look.phoneWho}><b>{draft.channel === "ALIMTALK" ? "알림톡" : state.kind === "ready" && state.integrations.connected && state.integrations.sender ? formatSender(state.integrations.sender) : "문자"}</b><span>받는 사람 화면</span></div>
          <div className={look.thread}>
            {draft.channel === "MMS" && draft.imageFileId ? <div className={look.attachment}>
              <img key={`${draft.imageFileId}-${imagePreviewRevision}`} hidden={imagePreviewFailed} src={`/api/events/${encodeURIComponent(eventId)}/files/${encodeURIComponent(draft.imageFileId)}?preview=${imagePreviewRevision}`} alt={`첨부 사진: ${draft.imageName || "사진 1장"}`} onError={() => setImagePreviewFailed(true)} onLoad={() => setImagePreviewFailed(false)} />
              {imagePreviewFailed ? <p className={styles.help}>첨부 사진 미리보기를 불러오지 못했습니다. <ProductButton type="button" className={styles.textButton} variant="ghost" onClick={() => { setImagePreviewFailed(false); setImagePreviewRevision(value => value + 1); }}>사진 다시 보기</ProductButton></p> : null}
            </div> : null}
            {kakao ? <AlimtalkCard buttons={approvedAlimtalkTemplates.find((template) => template.id === templateId)?.buttons ?? []}>{bubble}</AlimtalkCard> : bubble}
          </div>
        </div>
        {person ? (
          <div className={look.previewPager} role="group" aria-label="받는 사람 넘겨 보기">
            {people.length > 1 ? <button type="button" id="message-preview-prev" aria-label="이전 사람" disabled={at <= 0} onClick={() => setPreviewIndex(at - 1)}>‹</button> : null}
            <span id="message-preview-person">{person.name}{people.length > 1 ? <small id="message-preview-position" role="status">{at + 1}/{people.length}</small> : null}</span>
            {people.length > 1 ? <button type="button" id="message-preview-next" aria-label="다음 사람" disabled={at >= people.length - 1} onClick={() => setPreviewIndex(at + 1)}>›</button> : null}
          </div>
        ) : null}
      </aside>
    );
  }

  // 보낸 내역: 하나의 목록. 줄마다 할 수 있는 일(지금 보내기·예약 취소·자세히)을 단추로 바로 보인다.
  // 실행·취소는 상세 팝업과 같은 조건·같은 확인 팝업(stagedConfirm)을 거친다.
  const historyFiltered = Boolean(historyQuery) || historyBucket !== "all" || attentionOnly;
  const showHistory = (bucket: ListFilter["bucket"], attention = false, channel: ListChannelFilter = historyTab) => {
    setAttentionOnly(attention); setHistoryBucket(bucket); setHistoryChannel(channel); setHistoryLimit(10); setDetailCampaignId(null);
  };
  const historyChips: { key: string; label: string; count: number; pressed: boolean; onPick: () => void }[] = [
    { key: "all", label: "전체", count: tabCampaigns.length, pressed: historyBucket === "all" && !attentionOnly, onPick: () => showHistory("all") },
    { key: "scheduled", label: "예약", count: bucketCounts.scheduled, pressed: historyBucket === "scheduled" && !attentionOnly, onPick: () => showHistory("scheduled") },
    { key: "sent", label: "완료", count: bucketCounts.sent, pressed: historyBucket === "sent" && !attentionOnly, onPick: () => showHistory("sent") },
    { key: "failed", label: "실패·취소", count: bucketCounts.failed, pressed: historyBucket === "failed" && !attentionOnly, onPick: () => showHistory("failed") },
    ...(bucketCounts.attention > 0 || attentionOnly ? [{ key: "attention", label: "확인 필요", count: bucketCounts.attention, pressed: attentionOnly, onPick: () => showHistory("all", true) }] : []),
  ];
  const historyTabs = ([["ALIMTALK", "알림톡"], ["TEXT", "문자"]] as const).map(([family, label]) => {
    const campaigns = familyCampaigns(family);
    return { family, label, count: campaigns.length, attention: countListBuckets(campaigns, nowMs, blockedById).attention };
  });
  const renderHistory = () => (
          <ConsoleSection
            headingId="history-heading"
            title="보낸 내역"
            className={`${styles.historySection} ${styles.bareHead}`}
          >
            {archived && campaignNotice ? <p className={styles.help} role="status">{campaignNotice.message}</p> : null}
            {state.campaigns.length === 0 && !attentionOnly ? (
              <ConsoleEmptyState title="아직 보낸 메시지가 없습니다." description={messagesLocked ? undefined : "「메시지 보내기」에서 첫 안내를 보내 보세요."} />
            ) : (<>
            <div className={look.channelTabs} role="group" aria-label="알림톡과 문자 나눠 보기">
              {historyTabs.map((tab) => <button key={tab.family} type="button" id={`history-tab-${tab.family.toLowerCase()}`} className={look.channelTab} aria-pressed={historyTab === tab.family} onClick={() => showHistory("all", false, tab.family)}>
                {tab.label} {tab.count}{historyTab !== tab.family && tab.attention > 0 ? <small>확인 필요 {tab.attention}</small> : null}
              </button>)}
            </div>
            <div className={look.listTools}>
              <div className={look.chips} role="group" aria-label="발송 상태로 좁혀 보기">
                {historyChips.map((chip) => <button key={chip.key} type="button" id={`history-chip-${chip.key}`} className={look.chip} data-tone={chip.key === "attention" ? "wait" : undefined} aria-pressed={chip.pressed} onClick={chip.onPick}>{chip.label} {chip.count}</button>)}
              </div>
              <label className={look.search}><span className="sr-only">제목으로 찾기</span><SearchIcon /><input id="message-history-search" type="search" placeholder="제목 찾기" value={historyQuery} onChange={(event) => { setHistoryQuery(event.target.value); setHistoryLimit(10); }} /></label>
              <span className="sr-only" role="status">{visibleCampaigns.length}건</span>
            </div>
            {manualOverdueCampaigns.length && !attentionOnly ? (
              <ConsoleNotice tone="warning" role="status" roleOn="body" id="message-overdue-alert"
                action={{ label: "확인하기", onClick: () => { setHistoryQuery(""); showHistory("all", true, listFamily(manualOverdueCampaigns[0].channel)); } }}>
                예약 시각이 지났지만 아직 보내지 않은 메시지가 {manualOverdueCampaigns.length}건 있습니다. 「지금 보내기」를 눌러야 나갑니다.
              </ConsoleNotice>
            ) : null}
            {visibleCampaigns.length ? (
              <>
              <ul className={look.rows} ref={historyListRef} aria-label="보낸 메시지">
                {shownCampaigns.map((campaign) => {
                  const actions = campaignActions(campaign, { nowMs, blocked: blockedById.get(campaign.id), busy: busyAction !== null, messagesLocked, otherHistoryReceipt,
                    retryAmbiguous: ambiguousRetryIds.includes(campaign.id), syncAmbiguous: ambiguousSyncIds.includes(campaign.id), cancelAmbiguous: ambiguousCancelIds.includes(campaign.id) });
                  const resultMatchUnconfirmed = campaign.deliveries.some(delivery => delivery.resultMatchUnconfirmed);
                  const needsCheck = listNeedsAttention(campaign, nowMs, blockedById.has(campaign.id));
                  const failed = campaign.status === "FAILED" || campaign.status === "PARTIAL";
                  const waiting = campaign.status === "SCHEDULED";
                  const view = campaignStatusView(campaign.status);
                  const manualDue = actions.canExecute && (campaign.simulate || campaign.scheduleMode !== "AUTO");
                  const stageFromRow = (kind: "execute" | "cancel") => { setCampaignError(null); setDetailCampaignId(campaign.id); setStagedConfirm({ id: campaign.id, kind, fromRow: true }); };
                  return (
                    <li key={campaign.id} id={`campaign-${campaign.id}`} tabIndex={-1} className={look.row} data-history-row>
                      <div className={look.rowText}>
                        <h3>{campaign.title}</h3>
                        {campaign.body ? <p>{previewMessageExample(campaign.body.split("\n").find((line) => line.trim()) ?? "", state.eventName, state.eventDate, "이름")}</p> : null}
                      </div>
                      <span className={look.rowChannel} data-history-channel>{listChannelGroup(campaign.channel) === "MMS" ? "사진 문자" : familyLabel(campaign.channel)}</span>
                      <span className={look.rowCount} data-history-count>{campaign.recipientIds.length}명</span>
                      <span className={look.rowTime} data-history-time>
                        {waiting ? <time dateTime={campaign.scheduled || undefined}>{hasValidScheduledInstant(campaign.scheduled) ? `${formatDayTime(campaign.scheduled)} 예정` : formatSavedSchedule(campaign.scheduled)}</time> : <time dateTime={campaign.at || undefined}>{hasValidScheduledInstant(campaign.at) ? formatDayTime(campaign.at) : formatDate(campaign.at)}</time>}
                      </span>
                      <span className={look.rowStatus} data-history-status>
                        <StatusPill tone={resultMatchUnconfirmed || (needsCheck && !failed) ? "wait" : waiting ? "info" : statusTone(campaign.status)}>
                          {campaign.submissionUnconfirmed ? "접수 확인 필요" : resultMatchUnconfirmed ? "결과 확인 필요" : campaign.status === "SENT" && campaign.providerKind !== "solapi" ? "전달 근거 미확인" : manualDue ? (blockedById.has(campaign.id) ? "확인 필요" : "보내기를 기다림") : waiting && campaign.simulate ? "연습 예약" : waiting && needsCheck ? "예약 · 확인 필요" : view.label}
                        </StatusPill>
                        {actions.ambiguous ? <StatusPill tone="wait">이전 작업 확인 필요</StatusPill> : !campaign.submissionUnconfirmed && !resultMatchUnconfirmed && view.sub ? <small>{view.sub}</small> : null}
                      </span>
                      <div className={look.rowActions}>
                        {manualDue ? <ProductButton type="button" variant="secondary" disabled={actions.executeDisabled} title={messagesLocked ? messagesLockReason : undefined} aria-label={`${campaign.title} 지금 보내기`} onClick={() => stageFromRow("execute")}>지금 보내기</ProductButton> : null}
                        {waiting ? <ProductButton type="button" variant="secondary" disabled={actions.cancelDisabled} title={messagesLocked ? messagesLockReason : undefined} aria-label={`${campaign.title} 예약 취소`} onClick={() => stageFromRow("cancel")}>예약 취소</ProductButton> : null}
                        <ProductButton type="button" variant="secondary" aria-haspopup="dialog" aria-label={`${campaign.title} ${failed ? "이유 보기" : "자세히"}`} onClick={() => { setStagedConfirm(null); setDetailCampaignId(campaign.id); }}>{failed ? "이유 보기" : "자세히"}</ProductButton>
                      </div>
                    </li>
                  );
                })}
              </ul>
              {remainingCampaigns > 0 ? (
                <ProductButton
                  id="campaign-history-more"
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    pendingHistoryFocusRef.current = shownCampaigns.length;
                    setHistoryLimit((current) => current + 10);
                  }}
                >
                  {`이전 내역 더 보기 (${remainingCampaigns})`}
                </ProductButton>
              ) : null}
              </>
            ) : (
              <ConsoleEmptyState kind={historyFiltered ? "filtered" : "empty"} title={tabCampaigns.length === 0 ? (historyTab === "ALIMTALK" ? "보낸 알림톡이 없습니다." : "보낸 문자가 없습니다.") : attentionOnly && !historyQuery ? "확인이 필요한 메시지가 없습니다." : "조건에 맞는 메시지가 없습니다."}
                action={tabCampaigns.length === 0 ? undefined : <ProductButton id="message-history-reset" type="button" variant="secondary" onClick={() => { setHistoryQuery(""); showHistory("all"); }}>전체 보기</ProductButton>} />
            )}
            </>)}
            {detailCampaignId && state.kind === "ready" ? <CampaignDetailDrawer
              campaign={state.campaigns.find((item) => item.id === detailCampaignId)}
              eventId={eventId}
              eventName={state.eventName}
              nowMs={nowMs}
              observedAt={state.messageSchedule?.observedAt ?? ""}
              blockedById={blockedById}
              messagesLocked={messagesLocked}
              messagesLockReason={messagesLockReason}
              busyAction={busyAction}
              otherHistoryReceipt={otherHistoryReceipt}
              ambiguousRetryIds={ambiguousRetryIds}
              ambiguousSyncIds={ambiguousSyncIds}
              ambiguousCancelIds={ambiguousCancelIds}
              providerCheck={providerCheck}
              providerCheckChoice={providerCheckChoice}
              providerCheckConfirm={providerCheckConfirm}
              providerCheckError={providerCheckError}
              notice={campaignNotice}
              actionError={campaignError}
              confirm={stagedConfirm && state.kind === "ready" ? (() => {
                const target = state.campaigns.find((item) => item.id === stagedConfirm.id) ?? null;
                const kind = stagedConfirm.kind;
                if (!target) return null;
                const retryAmbiguous = ambiguousRetryIds.includes(target.id);
                return {
                  kind,
                  title: kind === "cancel" ? (target.status === "SCHEDULED" ? "예약을 취소할까요?" : "발송을 취소할까요?") : kind === "execute" ? "지금 보낼까요?" : "다시 보낼까요?",
                  summary: confirmLines(
                    kind === "cancel"
                      ? stagedConfirm.edit === true
                        ? `〈${target.title}〉 예약을 취소하고 같은 내용으로 다시 작성합니다.\n\n서버에 예약 수정 기능이 없어 취소 후 다시 작성합니다. 취소를 확인한 뒤에만 작성 화면으로 이동합니다. 작성을 그만두면 예약은 취소된 채로 남습니다.`
                        : cancelSummary(target)
                      : retryAmbiguous ? "이전과 같은 요청을 다시 확인할까요?\n\n원래 요청이 처리되지 않았다면 발송이 시작될 수 있습니다. 이전 요청의 식별자와 대상을 그대로 사용합니다."
                        : retrySummary(target, kind)
                  ),
                  confirmLabel: kind === "cancel"
                    ? target.status === "SCHEDULED" ? "예약 취소하기" : "발송 요청 취소하기"
                    : kind === "execute" ? "지금 보내기" : "다시 보내기",
                  cancelLabel: kind === "cancel" ? "그대로 두기" : undefined,
                  busy: busyAction === `retry:${target.id}` || busyAction === `cancel:${target.id}`,
                };
              })() : null}
              onClose={() => { setStagedConfirm(null); setDetailCampaignId(null); }}
              onStageHistory={(kind) => {
                const target = state.kind === "ready" ? state.campaigns.find((item) => item.id === detailCampaignId) ?? null : null;
                if (!target) return;
                // Q1: an ordinary cancel never carries the edit intent — only
                // the explicit 예약 수정 entry (onEditReservation) stages
                // edit:true, so a plain 예약 취소 can never chain to compose?edit.
                setStagedConfirm({ id: target.id, kind });
              }}
              onConfirmHistory={() => {
                const staged = stagedConfirm;
                setStagedConfirm(null);
                if (!staged) return;
                // 줄에서 바로 누른 일은 끝나고 목록으로 돌아온다(상세 팝업을 열지 않는다).
                if (staged.fromRow) setDetailCampaignId(null);
                const target = state.kind === "ready" ? state.campaigns.find((item) => item.id === staged.id) ?? null : null;
                if (!target) { setCampaignError("발송 기록이 바뀌었습니다. 상태를 새로고침한 뒤 다시 시도하세요."); return; }
                if (staged.kind === "cancel") void executeCancel(target);
                else void executeRetry(target, staged.kind);
              }}
              onCancelConfirm={() => { if (stagedConfirm?.fromRow) setDetailCampaignId(null); setStagedConfirm(null); }}
              onSync={(campaign) => void syncCampaign(campaign)}
              onCopy={(campaign) => {
                if (state.kind !== "ready") return;
                const target = state.campaigns.find((item) => item.id === campaign.id) ?? null;
                if (!target) { setCampaignError("발송 기록이 바뀌었습니다. 상태를 새로고침한 뒤 다시 시도하세요."); return; }
                // Proven-unsent reload (canReloadCampaign) also routes through
                // compose?copy like ordinary content copy: the drawer closes,
                // recipients/schedule/confirm state stay cleared, and the
                // compose screen re-validates the live row on arrival. Receipt
                // and capability gates live in loadComposeEntry + apply guards.
                setDetailCampaignId(null);
                const closeValue = searchParams.get("closeReturn");
                router.push(`/console/events/${encodeURIComponent(eventId)}/messages/compose?copy=${encodeURIComponent(target.id)}${closeValue ? `&closeReturn=${encodeURIComponent(closeValue)}` : ""}`);
              }}
              onEditReservation={(campaign) => {
                // Q1: the list never edits in place. Confirm the cancel first
                // (existing same-id command), verify the response, and let
                // executeCancel open compose?edit= only then.
                setDetailCampaignId(campaign.id);
                setStagedConfirm({ id: campaign.id, kind: "cancel", edit: true });
              }}
              onRefresh={() => void refresh(true)}
              onOpenProviderCheck={(campaign, participantId, name) => {
                setProviderCheck({ eventId, id: commandId(), name, uncertain: false, payload: { id: campaign.id, participantId, outcome: "ACCEPTED", expectedSubmissionId: campaign.submissionId } });
                setProviderCheckChoice(""); setProviderCheckError(null); setProviderCheckConfirm(false);
                window.requestAnimationFrame(() => document.getElementById("provider-check-heading")?.focus());
              }}
              onChooseProviderCheck={(choice) => setProviderCheckChoice(choice)}
              onConfirmProviderCheck={() => setProviderCheckConfirm(true)}
              onDeferProviderCheck={() => {
                if (!providerCheck) { setProviderCheckConfirm(false); return; }
                const triggerId = `provider-check-trigger-${providerCheck.payload.id}-${providerCheck.payload.participantId}`;
                setProviderCheck(null); setProviderCheckChoice(""); setProviderCheckError(null); setProviderCheckConfirm(false);
                window.requestAnimationFrame(() => document.getElementById(triggerId)?.focus());
              }}
              onRetryProviderCheck={(attempt) => void submitProviderCheck(attempt)}
            /> : null}
          </ConsoleSection>
  );

  // The editor drawer is shared: 템플릿 관리 on the compose page opens it over the draft, and the 템플릿 tab opens it from the library list.
  const templateEditorDrawerNode = templateEditorOpen && state.kind === "ready" ? (
    <TemplateEditorDrawer
      pendingTemplate={pendingTemplate}
      templateDraft={templateDraft}
      previewText={previewMessageExample(templateDraft.body, state.eventName, alimtalkDate(state.eventDate), "홍길동", eventVariables(templateDraft.body, state.eventMeta))}
      editingArchived={Boolean(editingTemplate?.archived)}
      reviewLocked={editingTemplate?.channel === "ALIMTALK" && alimtalkReviewView(editingTemplate).locked}
      canRequestReview={editingTemplate?.channel === "ALIMTALK" && !editingTemplate.archived && !templateDirty && !templateRecoveryLocked && alimtalkReviewView(editingTemplate).canRequest}
      onRequestReview={() => { if (editingTemplate) askTemplateReview(editingTemplate); }}
      templateError={templateError}
      templateFieldError={templateFieldError}
      templateNotice={templateNotice}
      otherTemplateReceipt={otherTemplateReceipt}
      refreshingOtherTemplate={refreshingOtherTemplate}
      checkingTemplate={checkingTemplate}
      abandonTemplateConfirm={abandonTemplateConfirm}
      templateEditConfirm={templateEditConfirm}
      templateResetConfirm={templateResetConfirm}
      messagesLocked={messagesLocked}
      messagesLockReason={messagesLockReason}
      busyAction={busyAction}
      templateRecoveryLocked={templateRecoveryLocked}
      bodyRef={templateBodyRef}
      onClose={() => { if (pendingTemplate === null) setTemplateEditorOpen(false); }}
      onDraftChange={(next) => setTemplateDraft(next)}
      onInsertVariable={insertTemplateVariable}
      onSave={saveTemplate}
      onCheckSave={() => void checkTemplateSave()}
      onRetryPending={() => void executeTemplateSave(pendingTemplate as TemplateAttempt, true)}
      onAbandonRequest={() => setAbandonTemplateConfirm(true)}
      onConfirmAbandon={() => {
        const attempt = pendingTemplateRef.current;
        if (!attempt) return;
        abandonOperatorAttempt(attempt.id); forgetOperatorReceipt(attempt.id);
        templateSaveRef.current = null; pendingTemplateRef.current = null; setPendingTemplate(null);
        setAbandonTemplateConfirm(false); setTemplateError("이전 변경이 반영됐을 수 있습니다. 목록을 확인한 뒤 다시 진행하세요.");
        setRefreshingOtherTemplate(true);
        void refresh(true).finally(() => { if (activeMessageEventRef.current === attempt.eventId) setRefreshingOtherTemplate(false); });
      }}
      onCancelAbandon={() => setAbandonTemplateConfirm(false)}
      onConfirmEdit={() => {
        const latest = state.templates.find(item => item.id === templateEditConfirm?.id);
        if (!latest || latest.archived || !templateEditConfirm || latest.version !== templateEditConfirm.version) { setTemplateEditConfirm(null); setTemplateError("템플릿이 변경됐습니다. 목록을 새로고침한 뒤 다시 선택하세요."); return; }
        openTemplateEditor(latest);
      }}
      onCancelEditConfirm={() => setTemplateEditConfirm(null)}
      onRequestNew={requestNewTemplate}
      onClearDraft={clearTemplateDraft}
      onCancelResetConfirm={() => setTemplateResetConfirm(false)}
    />
  ) : null;

  return (
    <ConsolePage
      pageId={mode === "compose" ? "messageCompose" : listPageId}
      className={styles.workbenchPage}
      headerActions={mode === "compose" ? (
        state.integrations.connected && state.integrations.sender ? <p className={look.sender} id="message-sender">보내는 번호 {formatSender(state.integrations.sender)}</p> : undefined
      ) : state.canManage ? (
        <>
          <ConsoleRefreshButton label="상태 새로고침" disabled={busyAction !== null || refreshingOtherTemplate} onRefresh={() => refresh(true)} />
          {view === "templates" ? (
            <ProductButton id="template-new-open" variant="primary" type="button" icon={<PlusIcon />} disabled={messagesLocked || templateRecoveryLocked || busyAction !== null} title={messagesLocked ? messagesLockReason : undefined} onClick={requestNewTemplate}>새 템플릿</ProductButton>
          ) : messagesLocked ? <ProductButton variant="primary" type="button" disabled title={messagesLockReason}>메시지 보내기</ProductButton> : <ProductLink
            id="message-compose-open"
            variant="primary"
            href={`/console/events/${encodeURIComponent(eventId)}/messages/compose${searchParams.get("closeReturn") ? `?closeReturn=${encodeURIComponent(searchParams.get("closeReturn") ?? "")}` : ""}`}
          >
            메시지 보내기
          </ProductLink>}
        </>
      ) : undefined}
      closeSnapshot={state.closeSnapshot}
      closeNoticeStatus={closeNoticeStatus}
      closeArchiveOpen={archiveConfirm}
      closeArchiveControl={state.canManage && state.canArchive && state.stage === "ENDED" && state.closeSnapshot.archiveAvailable && !state.closeSnapshot.registrationOpen && state.closeSnapshot.openModules.length === 0 ? (
        <div className={styles.closeArchive}>
          {archiveConfirm ? <StageTransitionConfirmation label="보관" busy={busyAction === "archive"} disabled={busyAction !== null} cancelDisabled={busyAction !== null} retry={archiveUnresolved}
            onConfirm={() => void archiveFromCloseFlow()}
            onCancel={() => {
              if (inFlightRef.current || archiveUnresolved && !confirmLeaveForArchive()) return;
              setArchiveConfirm(false);
              requestAnimationFrame(() => document.querySelector<HTMLButtonElement>("[data-close-inline-archive]")?.focus());
            }}>
            {archiveError ? <p role="alert">{archiveError}</p> : null}
            <p>보관 후에는 메시지를 포함한 모든 쓰기가 잠깁니다. 작성 중이거나 예약·연결 대기인 안내도 더 실행할 수 없으므로 대상·내용·발송 결과를 먼저 확인하세요.</p>
          </StageTransitionConfirmation> : <ProductButton type="button" variant="secondary" data-close-inline-archive data-close-linear-next
            disabled={busyAction !== null}
            onClick={() => {
              if (inFlightRef.current || !confirmLeaveForArchive()) return;
              setArchiveError(null);
              setArchiveConfirm(true);
            }}>다음: 보관</ProductButton>}
        </div>
      ) : undefined}
      eventId={eventId}
      eventName={state.eventName}
      feedback={mode === "compose" ? (
        <>
          {campaignNotice ? <ConsoleNotice tone={campaignNotice.kind} role="status">{campaignNotice.message}</ConsoleNotice> : null}
          {handoffNotice && !messagesLocked ? <ConsoleNotice tone="info" role="status" id="handoff-notice">{handoffNotice}</ConsoleNotice> : null}
          {/* The close hub lives on the writing screen during a handoff, so its archive result surfaces here too. */}
          {archiveError ? <ConsoleNotice tone="danger" role="alert">{archiveError}</ConsoleNotice> : null}
          {archiveNotice && !archived ? <ConsoleNotice tone="success" role="status">{archiveNotice}</ConsoleNotice> : null}
        </>
      ) : (
        <>
          {archiveError ? <ConsoleNotice tone="danger" role="alert">{archiveError}</ConsoleNotice> : null}
          {archiveNotice && !archived ? <ConsoleNotice tone="success" role="status">{archiveNotice}</ConsoleNotice> : null}
          {archived ? (
            <ConsoleNotice tone={archiveNotice ? "success" : "info"} role="status">
              {archiveNotice ? `${archiveNotice} ` : ""}보관된 행사는 읽기 전용입니다. 발송 기록은 볼 수 있지만 새로 발송·예약·취소할 수 없습니다.
            </ConsoleNotice>
          ) : null}
          {state.canManage && !state.canWriteMessages && !archived ? (
            <ConsoleNotice tone="warning" role="status">
              이 행사에 대한 메시지 쓰기 권한이 없습니다. 새로 작성·발송·취소할 수 없습니다. 발송 기록과 템플릿 내용은 확인할 수 있습니다.
            </ConsoleNotice>
          ) : null}
          {state.canManage && !state.canArchive && !archived && state.stage === "ENDED" ? (
            <ConsoleNotice tone="warning" role="status">
              보관(행사 단계 변경) 권한이 없습니다. 마감 보관은 설정 쓰기 권한이 있는 운영자에게 요청하세요.
            </ConsoleNotice>
          ) : null}
          {handoffNotice ? <ConsoleNotice tone="info" role="status" id="handoff-notice">{handoffNotice}</ConsoleNotice> : null}
          {campaignNotice && !archived ? <ConsoleNotice tone={campaignNotice.kind} role="status">{campaignNotice.message}</ConsoleNotice> : null}
          {campaignError && !uncertainCreate ? <ConsoleNotice tone="danger" role="alert">{campaignError}</ConsoleNotice> : null}
        </>
      )}
    >
          {mode === "compose" ? null : uncertainCreate ? (
            <section className={styles.sendRecovery} aria-labelledby="message-recovery-heading">
              <h2 id="message-recovery-heading" tabIndex={-1}>발송 요청 확인 필요</h2>
              <p>이미 요청이 기록됐을 수 있습니다. 서버 확인은 메시지를 다시 보내지 않습니다. 같은 요청 재시도는 아직 처리되지 않은 경우 발송을 진행할 수 있습니다.</p>
              {campaignError ? <p className={styles.fieldError} role="alert">{campaignError}</p> : null}
              <div className={styles.sendRecoveryActions}>
                <ProductButton type="button" variant="secondary" disabled={busyAction !== null || checkingCreate || abandonCreateConfirm} onClick={() => void checkCampaignCreate()}>{checkingCreate ? "확인 중…" : "서버 처리 확인"}</ProductButton>
                <ProductButton type="button" variant="secondary" disabled={busyAction !== null || checkingCreate || abandonCreateConfirm || messagesLocked} onClick={() => void executeCampaignCreate(uncertainCreate)}>같은 요청 다시 시도</ProductButton>
                <ProductButton type="button" variant="secondary" disabled={busyAction !== null || checkingCreate || abandonCreateConfirm} onClick={() => setAbandonCreateConfirm(true)}>확인 전 그만두기</ProductButton>
              </div>
              {abandonCreateConfirm ? <ConsoleConfirm
                summary="이전 요청이 이미 발송됐을 수 있습니다. 확인을 그만둬도 요청은 취소되지 않습니다. 발송 기록을 확인하기 전 같은 안내를 다시 보내지 마세요."
                confirmLabel="확인 그만두기"
                onConfirm={() => {
                  const attempt = uncertainCreateRef.current;
                  if (!attempt) return;
                  abandonOperatorAttempt(attempt.id);
                  forgetOperatorReceipt(attempt.id);
                  campaignCreateRef.current = null;
                  uncertainCreateRef.current = null;
                  setUncertainCreate(null);
                  setAbandonCreateConfirm(false);
                  setCampaignError("이전 요청이 발송됐을 수 있습니다. 발송 기록을 확인한 뒤 다시 진행하세요.");
                }}
                onCancel={() => setAbandonCreateConfirm(false)}
              /> : null}
            </section>
          ) : otherCreateReceipt ? (
            <ConsoleNotice tone="warning" role="status">이전에 요청한 발송의 처리 결과를 먼저 확인하세요. 화면 위의 처리 결과 확인에서 서버에 다시 보내지 않고 조회할 수 있습니다.</ConsoleNotice>
          ) : null}
          {otherHistoryReceipt ? <ConsoleNotice tone="warning" role="status">이전 발송 기록 작업의 처리 결과를 먼저 확인하세요. 화면 위의 처리 결과 확인에서 서버에 다시 보내지 않고 조회할 수 있습니다.</ConsoleNotice> : null}

      {mode === "compose" ? null : uncertainMmsUpload ? <section className={styles.sendRecovery} aria-labelledby="mms-upload-recovery-heading">
        <h2 id="mms-upload-recovery-heading" tabIndex={-1}>MMS 사진 확인 필요</h2>
        <p>사진이 이미 올라갔을 수 있습니다. 같은 사진 요청을 다시 시도해 확인하세요. 이 동작은 메시지를 발송하지 않습니다. 선택한 사진은 이 화면에만 유지됩니다.</p>
        {mmsUploadError ? <p className={styles.fieldError} role="alert">{mmsUploadError}</p> : null}
        {mmsRecoveryActions}
        {abandonMmsUploadConfirm ? <ConsoleConfirm
          summary="확인을 그만둬도 이미 업로드된 사진이 서버에 남을 수 있습니다. 발송할 사진을 다시 선택해야 합니다. 그만둘까요?"
          confirmLabel="확인 그만두기"
          onConfirm={() => {
            mmsUploadRef.current = null;
            setUncertainMmsUpload(false);
            setMmsUploadError(null);
            setAbandonMmsUploadConfirm(false);
            setCampaignDraft((current) => ({ ...current, imageFileId: "", imageName: "" }));
            setCampaignFieldError({ field: "imageFileId", message: "발송할 사진을 다시 선택하세요." });
          }}
          onCancel={() => setAbandonMmsUploadConfirm(false)}
        /> : null}
      </section> : null}
      {!state.canManage ? (
        <ConsoleNotice tone="danger" role="alert">메시지 발송을 관리할 운영 권한이 없습니다.</ConsoleNotice>
      ) : mode === "compose" ? (
        <>
          {/* 연결돼 있으면 머리의 「보내는 번호」로 충분하다. 예약이 직접 보내기인지는 「보낼 때」와 확인 팝업이 말한다. */}
          {!state.integrations.connected ? <ConsoleNotice
            role="status"
            tone={newOrgSimOnly ? "info" : "warning"}
            id="message-connection"
            action={newOrgSimOnly ? { label: "도움말 보기", href: "/help" } : { label: "솔라피 연결하기", href: "/console/team#team-operations" }}
          >
            {newOrgSimOnly ? "발송 연결이 없어 연습 기록만 남습니다. 참가자에게는 가지 않습니다." : "발송 연결을 확인할 수 없습니다. 지금은 연습 기록이나 예약만 할 수 있습니다."}
          </ConsoleNotice> : null}
          {renderComposeSections()}
          {templateEditorDrawerNode}
        </>
      ) : (
        <>

          <MessageWorkbench history={view === "templates" ? null : renderHistory()} templates={view !== "templates" ? null : (
            <ConsoleSection
              headingId="templates-heading"
              title={`템플릿 ${state.templates.length}`}
            >
              <ConsoleToast message={templateNotice ?? ""} />
              {templateError && !pendingTemplate ? <ConsoleNotice tone="danger" role="alert">{templateError}</ConsoleNotice> : null}
              {pendingTemplate ? <section className={styles.sendRecovery} aria-labelledby="template-recovery-heading">
                <h2 id="template-recovery-heading" tabIndex={-1}>{pendingTemplate.command === "template.save" ? "템플릿 저장 확인 필요" : pendingTemplate.command !== "template.archive" ? "승인 요청 확인 필요" : pendingTemplate.payload.archived ? "템플릿 끄기 확인 필요" : "템플릿 켜기 확인 필요"}</h2>
                <p>변경이 이미 반영됐을 수 있습니다. 서버 처리 확인은 변경 요청을 다시 보내지 않습니다.</p>
                {templateError ? <p role="alert">{templateError}</p> : null}
                <div className={styles.sendRecoveryActions}>
                  <ProductButton type="button" variant="secondary" disabled={busyAction !== null || checkingTemplate || abandonTemplateConfirm} onClick={() => void checkTemplateSave()}>{checkingTemplate ? "확인 중…" : "서버 처리 확인"}</ProductButton>
                  <ProductButton type="button" variant="secondary" disabled={busyAction !== null || checkingTemplate || abandonTemplateConfirm || messagesLocked} onClick={() => void executeTemplateSave(pendingTemplate, true)}>같은 요청 다시 시도</ProductButton>
                  <ProductButton type="button" variant="secondary" disabled={busyAction !== null || checkingTemplate || abandonTemplateConfirm} onClick={() => setAbandonTemplateConfirm(true)}>확인 전 그만두기</ProductButton>
                </div>
                {abandonTemplateConfirm ? <ConsoleConfirm summary="이미 반영된 변경은 취소되지 않습니다. 확인을 그만두고 목록을 확인할까요?" confirmLabel="확인 그만두기" onConfirm={() => {
                  const attempt = pendingTemplateRef.current;
                  if (!attempt) return;
                  abandonOperatorAttempt(attempt.id); forgetOperatorReceipt(attempt.id);
                  templateSaveRef.current = null; pendingTemplateRef.current = null; setPendingTemplate(null);
                  setAbandonTemplateConfirm(false); setTemplateError("이전 변경이 반영됐을 수 있습니다. 목록을 확인한 뒤 다시 진행하세요.");
                  setRefreshingOtherTemplate(true);
                  void refresh(true).finally(() => { if (activeMessageEventRef.current === attempt.eventId) setRefreshingOtherTemplate(false); });
                }} onCancel={() => setAbandonTemplateConfirm(false)} /> : null}
              </section> : otherTemplateReceipt ? <ConsoleNotice tone="warning" role="status">이전 템플릿 변경 결과를 화면 위의 ‘처리 결과 확인’에서 먼저 확인하세요.</ConsoleNotice> : null}
              {refreshingOtherTemplate ? <ConsoleNotice tone="info" role="status">최신 템플릿 목록을 불러오고 있습니다.</ConsoleNotice> : null}
              <TemplateLibraryList
                templates={state.templates}
                templateQuery={templateQuery}
                templateScope={templateScope}
                messagesLocked={messagesLocked}
                busyAction={busyAction}
                templateRecoveryLocked={templateRecoveryLocked}
                onQueryChange={setTemplateQuery}
                onScopeChange={setTemplateScope}
                onResetFilters={() => { setTemplateQuery(""); setTemplateScope("ACTIVE"); }}
                onUseTemplate={useTemplate}
                onRequestEdit={requestTemplateEdit}
                onArchiveToggle={(template) => confirmAction.ask(template.archived
                  ? { title: "템플릿을 켤까요?", summary: `〈${template.name}〉 템플릿을 「보내기」에서 다시 고를 수 있게 합니다.`, confirmLabel: "켜기", run: () => { void changeTemplateArchive(template, false); } }
                  : { title: "템플릿을 끌까요?", summary: `〈${template.name}〉 템플릿이 「보내기」의 템플릿 목록에 나오지 않습니다. 보낸 내역과 이미 해 둔 예약은 그대로 남고, 언제든 다시 켤 수 있습니다.`, confirmLabel: "끄기", run: () => { void changeTemplateArchive(template, true); } })}
                onReviewRequest={askTemplateReview}
                onReviewCheck={(template) => { void runTemplateReview(template, "template.review-check"); }}
              />
              {templateEditorDrawerNode}
            </ConsoleSection>
            )} autoNotify={view !== "templates" || !Object.values(state.autoNotify).some((rule) => rule?.enabled === true) ? null : (
              <AutoNotifyPanel
                eventId={eventId}
                rules={state.autoNotify}
                eventDate={state.eventDate}
                confirmedCount={state.participants.filter((person) => person.status.toUpperCase() === "APPROVED" && recipientEligible(person)).length}
                canWrite={state.canWriteMessages && !messagesLocked && busyAction === null}
                active={state.integrations.connected && state.messageSchedule?.autoConfigured === true}
                serverNote={`${state.integrations.connected ? "" : "발송 연결이 없어 지금은 보내지 않습니다. "}${scheduleStatusWithTime(state.messageSchedule)} 켜 두면 보내기 전에 연락처·문자 글자·티켓 링크를 확인한 뒤 보냅니다.`}
                preview={(body) => previewMessageParts(body, state.eventName, state.eventDate)}
                scheduledReminders={scheduledManualReminders}
                onSaved={() => void refresh(true)}
              />
            )} />
        </>
      )}
      {confirmAction.dialog}
    </ConsolePage>
  );
}

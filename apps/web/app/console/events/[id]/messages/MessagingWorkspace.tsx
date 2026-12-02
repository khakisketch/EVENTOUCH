"use client";

import { measureMessage, messageContentIssue } from "../../../../../lib/message-composition";
import { findSmsTextIssue } from "../../../../../lib/sms-text-validation.cjs";
import ValidatedForm from "../../../../ui/ValidatedForm";
import ProductButton from "../../../../ui/ProductButton";

import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import ProductLink from "../../../../ui/ProductLink";
import { useRouter, useSearchParams } from "next/navigation";
import { loginHrefForLocation } from "../../../../auth-redirect";
import { readRecipientStatusHandoff } from "../../../console-handoff";
import { useConsoleDraftGuard, useConsoleLeaveConfirmation, UNCONFIRMED_WRITE_CLOSE_MESSAGE } from "../../../console-draft-guard";
import StageTransitionConfirmation from "../../../console-ui/StageTransitionConfirmation";
import ConsoleConfirm from "../../../console-ui/ConsoleConfirm";
import ConsoleDialog from "../../../console-ui/ConsoleDialog";
import ConsoleAvatar from "../../../console-ui/ConsoleAvatar";
import ConsoleEmptyState from "../../../console-ui/ConsoleEmptyState";
import StatusPill from "../../../console-ui/StatusPill";
import ConsoleNotice from "../../../console-ui/ConsoleNotice";
import ConsoleChoiceGroup from "../../../console-ui/ConsoleChoiceGroup";
import ConsoleFormActions from "../../../console-ui/ConsoleFormActions";
import ConsolePage from "../../../console-ui/ConsolePage";
import ConsoleSection from "../../../console-ui/ConsoleSection";
import ConsoleRefreshButton from "../../../console-ui/ConsoleRefreshButton";
import { CalendarIcon, MessageIcon, UsersIcon } from "../../../admin-icons";
import ConsoleSectionNav, { requestConsoleTask } from "../../../console-ui/ConsoleSectionNav";
import { ConsoleWorkTabs } from "../../../console-ui/ConsoleViewSwitch";
import { MESSAGE_WORK_TABS } from "../../../console-ui/console-work-tabs";
import CountTabs from "../../../console-ui/CountTabs";
import ConsoleStatePanel from "../../../console-ui/ConsoleStatePanel";
import { consoleFetch, subscribeConsoleFreshness } from "../../../../../lib/console-api";
import { hasValidScheduledInstant } from "../../../../../lib/message-attention";
import { fitImage, formatImageBytes } from "../../../../../lib/image-fit";
import { abandonOperatorAttempt, acknowledgeOperatorReceipt, confirmsCharsetReviewedMessageCreate, confirmsProviderCheck, confirmsTemplateSave, confirmsTemplateArchive, isOrganizationContextBlock } from "../../../../../lib/operator-context";
import { forgetOperatorReceipt, manageOperatorReceipt } from "../../../../../lib/operator-receipts";
import { useEventReceipts } from "../../../../../lib/use-event-receipts";
import uiStyles from "../../../console-ui/console-ui.module.css";
import { ArrowDownIcon, ArrowRightIcon, ArrowUpIcon, BangIcon, CheckIcon, ClockIcon, PencilIcon, PlusIcon, UploadIcon, XIcon } from "../../../console-ui/ConsoleIcons";
import AutoNotifyPanel from "./AutoNotifyPanel";
import OptionCards, { type OptionCard } from "./OptionCards";
import styles from "./MessagingWorkspace.module.css";
import RecipientChangeReview from "./list/RecipientChangeReview";
import LockedProviderReference from "./list/LockedProviderReference";
import {
  ALIMTALK_CARD_LIMIT,
  ALIMTALK_FALLBACK_NOTICE,
  ALIMTALK_NO_FALLBACK_NOTICE,
  type AudiencePreset,
  type Campaign,
  type CampaignDraft,
  type CampaignFieldError,
  type ChangeDetails,
  type CommandResult,
  EMPTY_CAMPAIGN,
  EMPTY_TEMPLATE,
  EVENT_OFFSET_CHOICES,
  type EventOffset,
  FIELD_LABELS,
  IMMEDIATE_SEND_NEEDS_CONNECTION,
  MMS_IMAGE_MAX_BYTES,
  PURPOSE_TEMPLATES,
  type Participant,
  type ProviderCheckAttempt,
  type PurposeTemplate,
  RECIPIENT_STATUS_OPTIONS,
  type SendPending,
  TEMPLATE_CHANNEL_CHOICES,
  TEMPLATE_VARIABLE_NAMES,
  type Template,
  type TemplateAttempt,
  type TemplateDraft,
  type WorkspaceState,
  asRecord,
  authoringTypeLabel,
  autoCampaignTitle,
  campaignCharsetIssue,
  canReloadCampaign,
  channelLabel,
  deliveryStatusLabel,
  eventOffsetLabel,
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
  messageStatusLabel,
  needsAttention,
  parseRecipientChanges,
  parseTemplate,
  participantStatusLabel,
  previewMessageExample,
  recipientEligible,
  recipientVersionsMatch,
  scheduleCheckedAt,
  scheduleModeDefault,
  scheduleModeNotice,
  scheduleServerStatus,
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
import { parseMessagesBootstrap } from "./shared/use-messages-data";
import {
  CommandFailure,
  commandId,
  fingerprintFor,
  isAmbiguousStatus,
  takeCommandId,
  takeMapCommandId,
} from "./shared/message-commands";

// Same example values as above, with the substituted parts marked so the operator can see
// which words change per person (Reopened 2026-11-24, 시안 A).
// `personName` is the recipient on screen (이름 only; the ticket link and number stay placeholders: no ticket token ever reaches this view).
function previewMessageParts(body: string, eventName: string, eventDate: string, personName = "홍길동"): ReactNode {
  const values: Record<string, string> = {
    이름: personName,
    행사명: eventName || "행사명",
    행사일: eventDate || "행사일",
    티켓링크: "[개별 티켓 링크]",
    럭키번호: "[배정된 번호]",
  };
  return body.split(/(\{\{(?:이름|행사명|행사일|티켓링크|럭키번호)\}\})/g).map((part, index) => {
    const key = /^\{\{(.+)\}\}$/.exec(part)?.[1];
    return key && values[key] ? <mark key={index} className={styles.bubbleVar}>{values[key]}</mark> : part;
  });
}
// Card glyphs that the shared icon set does not have. Decorative; the card text names the choice.
function PhotoGlyph() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><rect x="3.5" y="5.5" width="17" height="13" rx="2.5" /><circle cx="9" cy="10.5" r="1.4" fill="currentColor" stroke="none" /><path d="m5.5 17 4.5-4 3.5 3 2.5-2 3 3" /></svg>;
}
function KakaoGlyph() {
  return <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M12 3C6.5 3 2 6.8 2 11.5c0 2.7 1.5 5.1 3.8 6.7l-.9 3.3 3.7-1.9c.8.2 1.6.3 2.4.3 5.5 0 10-3.8 10-8.4S17.5 3 12 3z" /></svg>;
}

// Reopened 2026-12-02 (owner: V3.3 반영): the four work tabs are the shared underline tabs in the page header
// (발송 내역 | 예약 발송 | 자동 안내 | 템플릿). Composing is a mode of the page, not a tab: while it is open the tab panels are
// hidden by CSS (the tabs stay in place) and choosing a tab closes the composer without touching the draft.
function MessageWorkTabs({ templateAttention, onNavigate, onActivate }: { templateAttention: boolean; onNavigate: (id: string) => void; onActivate: (id: string) => void }) {
  return (
    <ConsoleWorkTabs ariaLabel={MESSAGE_WORK_TABS.ariaLabel}>
      <ConsoleSectionNav mode="tabs" variant="switch" label={MESSAGE_WORK_TABS.navLabel} initialId={MESSAGE_WORK_TABS.tabs[0].id} items={MESSAGE_WORK_TABS.tabs.map((tab) => ({
        id: tab.id,
        label: templateAttention && tab.attentionLabel ? tab.attentionLabel : tab.label,
      }))} onNavigate={onNavigate} onActivate={onActivate} />
    </ConsoleWorkTabs>
  );
}

function MessageWorkbench({ history, scheduled, composer, templates, autoNotify, composerOpen }: { history: ReactNode; scheduled: ReactNode; composer: ReactNode; templates: ReactNode; autoNotify: ReactNode; composerOpen: boolean }) {
  return <div className={styles.workbench} data-composing={composerOpen ? "true" : undefined}>{history}{scheduled}{composer}{templates}{autoNotify}</div>;
}

export type MessagingWorkspaceMode = "list" | "compose";

export default function MessagingWorkspace({ eventId, mode = "list" }: { eventId: string; mode?: MessagingWorkspaceMode }) {
  const router = useRouter();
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
  const [bodyHistoryTick, setBodyHistoryTick] = useState(0);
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
  // 모의 발송 기본값은 연결 상태를 따른다(미연동=켜짐, 연결=꺼짐). 사용자가 체크
  // 상자를 직접 바꾸거나 이전 발송을 다시 쓴 뒤에는 그 값을 존중한다.
  const simulateTouchedRef = useRef(false);
  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const [pendingTemplateUse, setPendingTemplateUse] = useState<Template | null>(null);
  const [templateQuery, setTemplateQuery] = useState("");
  const [templateScope, setTemplateScope] = useState("ACTIVE");
  const [templateArchiveConfirm, setTemplateArchiveConfirm] = useState<Template | null>(null);
  const [templateResetConfirm, setTemplateResetConfirm] = useState(false);
  const [templateEditConfirm, setTemplateEditConfirm] = useState<Template | null>(null);
  const [imagePreviewFailed, setImagePreviewFailed] = useState(false);
  const [imagePreviewRevision, setImagePreviewRevision] = useState(0);
  useEffect(() => { setImagePreviewFailed(false); setImagePreviewRevision(0); }, [campaignDraft.imageFileId]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [templateError, setTemplateError] = useState<string | null>(null);
  const [campaignError, setCampaignError] = useState<string | null>(null);
  const [templateFieldError, setTemplateFieldError] = useState<{ field: string; message: string } | null>(null);
  const [campaignFieldError, setCampaignFieldError] = useState<CampaignFieldError | null>(null);
  const campaignBodyRef = useRef<HTMLTextAreaElement>(null);
  const scheduleInputRef = useRef<HTMLInputElement>(null);
  const [scheduleBadInput, setScheduleBadInput] = useState(false);
  // 보낼 때: 지금 / 행사 기준 / 날짜·시각. Only the choice lives here; the
  // reservation itself is still campaignDraft.scheduled.
  const [scheduleChoice, setScheduleChoice] = useState<"NOW" | "EVENT" | "DATE">("NOW");
  const [eventOffset, setEventOffset] = useState<EventOffset>({ days: 1, time: "18:00" });
  const [loadedPurpose, setLoadedPurpose] = useState<PurposeTemplate | null>(null);
  const [pendingPurpose, setPendingPurpose] = useState<PurposeTemplate | null>(null);
  const [composeNotice, setComposeNotice] = useState<string | null>(null);
  const [scheduleNoteOpen, setScheduleNoteOpen] = useState(false);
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
  // Preserve the close-return param the foundation route wrapper passes
  // through the address (the read-only shell reads it the same way). The
  // footer Cancel keeps it via ProductLink; the review dialog closes back to
  // the same screen. Plain const above the early returns: the hooks rule
  // cares about hooks, and the route param never changes during bootstrap.
  const composeReturnHref = `/console/events/${encodeURIComponent(eventId)}/messages${searchParams.get("closeReturn") ? `?closeReturn=${encodeURIComponent(searchParams.get("closeReturn") ?? "")}` : ""}`;
  // Reopened 2026-12-02 (owner: V3.3 반영, 결정 3): composing is three steps inside the page, not a modal. 1 수신자 선택 → 2 내용 작성 →
  // 3 검토. Every draft value lives in this one component, so moving between steps keeps inputs, selection and the photo.
  const [composeStep, setComposeStep] = useState<1 | 2 | 3>(1);
  const composeStepFocusRef = useRef(false);
  // The review the operator checked: the confirm checkbox is only ever true while that same staged review is still current.
  const [ackedPending, setAckedPending] = useState<SendPending | null>(null);
  // The request that was handed to the server, kept for display while it is in flight or unconfirmed.
  const [executingPending, setExecutingPending] = useState<SendPending | null>(null);
  const [previewIndex, setPreviewIndex] = useState(0);
  const [historyView, setHistoryView] = useState<"history" | "scheduled">("history");
  const [historyPending, setHistoryPending] = useState<{
    id: string;
    kind: "retry" | "execute" | "cancel";
  } | null>(null);
  // History folds under the tabs in a native details region. It opens
  // on the attention deep link and after a successful send that needs to
  // show its row; the operator can fold it otherwise.
  const [historyOpen, setHistoryOpen] = useState(true);
  const [composerOpen, setComposerOpen] = useState(false);
  const scheduleModeTouchedRef = useRef(false);
  const [photoDrag, setPhotoDrag] = useState(false);
  // A field error belongs to one step (수신자 is step 1, everything else step 2): show that step first, then focus the field.
  // In compose mode every section is already on screen, so only flag the
  // pending focus — never touch composeStep (the inert step state must not
  // move under the standalone compose screen).
  const errorFocusPendingRef = useRef(false);
  useEffect(() => {
    if (!campaignFieldError) return;
    if (campaignFieldError.field === "title") setTitleOpen(true);
    if (recipientReviewRequired) return;
    errorFocusPendingRef.current = true;
    if (mode !== "compose") setComposeStep(campaignFieldError.field === "ids" ? 1 : 2);
  }, [campaignFieldError, recipientReviewRequired, mode]);
  useEffect(() => {
    if (!campaignFieldError || !errorFocusPendingRef.current) return;
    const focusOrigin = document.activeElement;
    const timer = window.setTimeout(() => {
      const active = document.activeElement;
      if (active && active !== document.body && active !== focusOrigin && active.isConnected) return;
      const ids: Record<string, string> = { ids: "recipient-status-filter", title: "campaign-title", body: "campaign-body", channel: "campaign-channel", smsFallback: "campaign-sms-fallback", templateId: campaignDraft.channel === "ALIMTALK" ? "campaign-template-cards" : "campaign-template", imageFileId: "campaign-image", scheduled: "campaign-scheduled" };
      const element = document.getElementById(ids[campaignFieldError.field] || "campaign-body") ?? (campaignFieldError.field === "templateId" ? document.getElementById("campaign-template") : null);
      // The field's step may not be on screen yet; the next run (after the step change) lands on it.
      if (!element) return;
      errorFocusPendingRef.current = false;
      element.focus();
      if (typeof campaignFieldError.index === "number" && (element instanceof HTMLTextAreaElement || element instanceof HTMLInputElement)) {
        const code = element.value.codePointAt(campaignFieldError.index) ?? 0;
        element.setSelectionRange(campaignFieldError.index, campaignFieldError.index + (code > 0xffff ? 2 : 1));
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [campaignFieldError, composeStep]);
  useEffect(() => {
    if (recipientReviewRequired && busyAction === null) {
      document.getElementById("recipient-review-refresh")?.focus();
    }
  }, [busyAction, recipientReviewRequired]);
  useEffect(() => { setComposeStep(1); setPreviewIndex(0); setAckedPending(null); setExecutingPending(null); scheduleModeTouchedRef.current = false; setTitleOpen(false); setPendingTemplateUse(null); setRecipientGroup(""); setCharsetCandidatesOnly(false); setScheduleChoice("NOW"); setEventOffset({ days: 1, time: "18:00" }); setLoadedPurpose(null); setPendingPurpose(null); setComposeNotice(null); setHistoryView("history"); }, [eventId]);

  const focusComposerOnOpenRef = useRef(false);
  const focusHistoryOnCloseRef = useRef(false);
  // Focus as part of the opening commit, before a later user keystroke can
  // move elsewhere. A deferred timer can steal focus back from the skip link.
  useLayoutEffect(() => {
    if (!composerOpen || !focusComposerOnOpenRef.current) return;
    focusComposerOnOpenRef.current = false;
    document.getElementById("campaign-heading")?.scrollIntoView({ block: "start" });
    document.getElementById("campaign-step-heading")?.focus({ preventScroll: true });
  }, [composerOpen]);
  // A step change the operator asked for lands on that step's heading (the composer top), never on a stale control.
  useLayoutEffect(() => {
    if (!composerOpen || !composeStepFocusRef.current) return;
    composeStepFocusRef.current = false;
    document.getElementById("campaign-heading")?.scrollIntoView({ block: "start" });
    document.getElementById("campaign-step-heading")?.focus({ preventScroll: true });
  }, [composeStep, composerOpen]);
  // 검토 단계는 검토할 요청이 있을 때만 있다: 보낼 요청이 사라지면(실패·정정) 내용 단계로 돌아가 사유를 보여 준다.
  useEffect(() => {
    // A server field error belongs to its own step (the recipient error to step 1); never override that with a blanket step 2.
    if (composeStep === 3 && sendPending === null && executingPending === null && uncertainCreate === null) setComposeStep(campaignFieldError?.field === "ids" ? 1 : 2);
  }, [composeStep, sendPending, executingPending, uncertainCreate, campaignFieldError]);
  useLayoutEffect(() => {
    if (composerOpen || !historyOpen || !focusHistoryOnCloseRef.current) return;
    focusHistoryOnCloseRef.current = false;
    document.getElementById("message-compose-open")?.focus();
  }, [composerOpen, historyOpen]);
  const [expandedCampaignId, setExpandedCampaignId] = useState<string | null>(null);
  const [historyQuery, setHistoryQuery] = useState("");
  const [historyStatus, setHistoryStatus] = useState("ALL");
  // FAILED reload overwrite guard: set when the composer already holds a
  // draft/selection and the operator asks to load a failed campaign. The
  // in-place ConsoleConfirm below replaces the draft only on confirm.
  const [reloadPending, setReloadPending] = useState<{ id: string } | null>(null);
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
  const historyListRef = useRef<HTMLTableSectionElement | null>(null);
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
  const templateSaveRef = useRef<{ fingerprint: string; commandId: string } | null>(null);
  useEffect(() => {
    const id = templateSaveRef.current?.commandId;
    return busyAction === "template" && id ? manageOperatorReceipt(id) : undefined;
  }, [busyAction]);
  const otherTemplateReceipt = eventReceipts.some((entry) => ["template.save", "template.archive"].includes(entry.command) &&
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
    setTemplateQuery(""); setTemplateScope("ACTIVE"); setTemplateArchiveConfirm(null); setTemplateResetConfirm(false); setTemplateEditConfirm(null);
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

  async function refresh(silent = false, recheckRecipients = false) {
    const requestEventId = eventId;
    if (!silent) setState({ kind: "loading" });
    try {
      const [meResponse, bootstrapResponse] = await Promise.all([
        consoleFetch("/api/auth/me", { cache: "no-store" }),
        consoleFetch(`/api/events/${encodeURIComponent(eventId)}/bootstrap?messageRecipientReview=1`, { cache: "no-store" }),
      ]);
      if (activeMessageEventRef.current !== requestEventId) return false;
      if (meResponse.status === 401 || bootstrapResponse.status === 401) {
        if (recheckRecipients) return false;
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
        if (recheckRecipients) return false;
        if (silent && pendingTemplateRef.current) { setTemplateError("최신 템플릿을 불러오지 못했습니다. 잠시 후 다시 확인하세요."); return false; }
        setState({ kind: "failed", message: "메시지 정보를 불러오지 못했습니다." });
        return false;
      }
      if (parsed.kind === "notFound") {
        if (recheckRecipients) return false;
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
      if (recheckRecipients) return false;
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

  useEffect(() => {
    setAttentionOnly(attentionParam === "1");
  }, [attentionParam]);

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
    setHistoryStatus("ALL");
    setExpandedCampaignId(null);
    pendingHistoryFocusRef.current = null;
  }, [eventId]);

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
  useEffect(() => {
    if (state.kind !== "ready") return;
    if (handoffAppliedRef.current === eventId) return;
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
    setComposerOpen(true);
    setComposeStep(1);
    setHistoryOpen(false);
    window.setTimeout(() => document.getElementById("campaign-heading")?.scrollIntoView({ block: "start" }), 0);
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
  }, [state, eventId]);

  useEffect(() => {
    if (!attentionOnly || state.kind !== "ready") return;
    setHistoryOpen(true);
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
  const templateDirty = editingTemplate
    ? templateDraft.name !== editingTemplate.name ||
      templateDraft.channel !== editingTemplate.channel ||
      templateDraft.body !== editingTemplate.body ||
      templateDraft.solapiTemplateId !== editingTemplate.solapiTemplateId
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
    composeDirty || templateDirty || pendingIntent || sendPending !== null || historyPending !== null || reloadPending !== null;
  useEffect(() => {
    return subscribeConsoleFreshness(() => {
      if (historyGuardDirty || busyAction !== null || inFlightRef.current || uploadingImage) return;
      void refresh(true);
    });
  }, [eventId, historyGuardDirty, busyAction, uploadingImage]);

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
    const payload: Record<string, unknown> = {
      name: templateDraft.name,
      channel: templateDraft.channel,
      body: templateDraft.body,
      solapiTemplateId: templateDraft.solapiTemplateId,
      description: templateDraft.description,
    };
    if (templateDraft.id) { payload.id = templateDraft.id; payload.expectedVersion = templateDraft.version ?? 0; }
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
      if (!saved || !(attempt.command === "template.archive" ? confirmsTemplateArchive(attempt.payload, result, attempt.target) : confirmsTemplateSave(attempt.payload, result))) {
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
      if (attempt.command === "template.save") setTemplateDraft((current) => JSON.stringify(current) === JSON.stringify(attempt.draft) ? { ...saved } : current);
      setTemplateNotice(attempt.command === "template.save" ? "템플릿을 저장했습니다." : saved.archived ? "템플릿을 보관했습니다. 기존 발송 기록과 등록된 예약은 유지됩니다." : "템플릿을 복원했습니다. 새 메시지에서 다시 선택할 수 있습니다.");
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
        handleCommandError(error, "template");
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
    if (template.archived) { setTemplateError("보관된 템플릿은 복원한 뒤 사용하세요."); return; }
    if (!composerOpen) { focusComposerOnOpenRef.current = true; revealComposer(); }
    setSelectedTemplateId(template.id);
    setCampaignDraft((current) => ({ ...current, channel: keepTextFamily(current, template.channel), body: template.body }));
    setPendingTemplateUse(null);
    setCampaignFieldError(null);
    setCampaignError(null);
  }
  function useTemplate(template: Template) {
    if (inFlightRef.current || uncertainCreateRef.current || uncertainMmsUpload) return;
    if (template.archived) { setTemplateError("보관된 템플릿은 복원한 뒤 사용하세요."); return; }
    if (campaignDraft.body.trim() && campaignDraft.body !== template.body) {
      setPendingTemplateUse({ ...template });
      if (!composerOpen) revealComposer();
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
  function selectAudience(preset: AudiencePreset, label: string) {
    if (inFlightRef.current || uncertainCreateRef.current || uncertainMmsUpload || messagesLocked) return;
    const ids = audienceIds(preset);
    if (!ids.length) return;
    setSelectedIds(ids); setChosenPreset(preset);
    setShowSelectedOnly(false); setCharsetCandidatesOnly(false);
    setCampaignFieldError(current => current?.field === "ids" ? null : current);
    setComposeNotice(`${label} ${ids.length}명을 받는 사람으로 골랐습니다.`);
  }
  function applyPurpose(purpose: PurposeTemplate) {
    setPendingPurpose(null);
    setReloadSummary(null);
    setSelectedTemplateId(""); setPendingTemplateUse(null);
    setCampaignDraft(current => ({ ...current, channel: keepTextFamily(current, "SMS"), body: purpose.body }));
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
  function requestPurpose(purpose: PurposeTemplate) {
    if (inFlightRef.current || uncertainCreateRef.current || uncertainMmsUpload || messagesLocked) return;
    if (campaignDraft.body.trim() && campaignDraft.body !== purpose.body) { setPendingPurpose(purpose); return; }
    applyPurpose(purpose);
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
  // Step navigation. A later step needs the earlier one filled (a recipient for 내용, a staged review for 검토); going back is
  // always possible. Moving only changes what is shown: inputs, selection and the photo stay where they are, and nothing is sent.
  function goComposeStep(next: 1 | 2 | 3) {
    if (next === composeStep || inFlightRef.current) return;
    if (next >= 2 && selectedIds.length === 0) return;
    if (next === 3 && sendPending === null) return;
    composeStepFocusRef.current = true;
    setComposeStep(next);
  }

  // Inserts {{name}} at the caret of the template body (end of text when nothing is focused).
  function insertTemplateVariable(name: string) {
    const area = document.getElementById("template-body") as HTMLTextAreaElement | null;
    const token = `{{${name}}}`;
    const start = area ? area.selectionStart : templateDraft.body.length;
    const end = area ? area.selectionEnd : templateDraft.body.length;
    const next = `${templateDraft.body.slice(0, start)}${token}${templateDraft.body.slice(end)}`;
    if (next.length > 2000) return;
    setTemplateDraft({ ...templateDraft, body: next });
    window.requestAnimationFrame(() => { area?.focus(); area?.setSelectionRange(start + token.length, start + token.length); });
  }

  function openTemplateManager() {
    if (inFlightRef.current || uploadingImage) return;
    focusHistoryOnCloseRef.current = false;
    setComposerOpen(false);
    setHistoryOpen(true);
    window.requestAnimationFrame(() => requestConsoleTask("templates-heading", true));
  }

  async function changeTemplateArchive(template: Template, archived: boolean) {
    if (inFlightRef.current || templateRecoveryLocked || state.kind !== "ready" || !state.canWriteMessages || state.stage === "ARCHIVED") return;
    const current = state.templates.find(item => item.id === template.id);
    setTemplateArchiveConfirm(null); setTemplateError(null); setTemplateFieldError(null); setTemplateNotice(null);
    if (!current || current.version !== template.version) {
      setTemplateError("템플릿이 변경됐습니다. 목록을 새로고침한 뒤 다시 확인하세요."); return;
    }
    const payload = { id: template.id, archived, expectedVersion: template.version };
    const fingerprint = fingerprintFor("template.archive", payload);
    const id = takeCommandId(templateSaveRef, fingerprint);
    templateFocusOriginRef.current = document.activeElement;
    await executeTemplateSave({ eventId, id, command: "template.archive", fingerprint, payload, draft: { ...templateDraft }, target: { ...template } }, false);
  }

  function clearTemplateDraft() {
    setTemplateDraft(EMPTY_TEMPLATE); setTemplateError(null); setTemplateFieldError(null); setTemplateNotice(null); setTemplateResetConfirm(false); setTemplateEditConfirm(null);
  }
  function requestNewTemplate() {
    if (inFlightRef.current || templateRecoveryLocked) return;
    setTemplateArchiveConfirm(null); setTemplateEditConfirm(null);
    if (templateDirty) setTemplateResetConfirm(true); else clearTemplateDraft();
  }
  function openTemplateEditor(template: Template) {
    setTemplateDraft({ ...template }); setTemplateError(null); setTemplateFieldError(null); setTemplateNotice(null); setTemplateEditConfirm(null);
  }
  function requestTemplateEdit(template: Template) {
    if (inFlightRef.current || templateRecoveryLocked || template.archived) return;
    setTemplateResetConfirm(false); setTemplateArchiveConfirm(null);
    if (templateDirty) setTemplateEditConfirm({ ...template }); else openTemplateEditor(template);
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

  // Back path to the picker from a warning on another step (이름 확인이 필요한 참가자 보기): show step 1, then land on its filter
  // after React commits. Never sends.
  function jumpToRecipientFilter() {
    setComposeStep(1);
    window.setTimeout(() => {
      document.getElementById("campaign-recipients")?.scrollIntoView({ block: "start", behavior: "instant" });
      document.getElementById("recipient-status-filter")?.focus({ preventScroll: true });
    }, 0);
  }

  function requestCampaignCreate(event?: React.FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (inFlightRef.current || uploadingImage || uncertainMmsUpload) return;
    if (recipientReviewRequired) {
      // The latest recipients must be loaded first: show step 1 and land on its reload button instead of doing nothing.
      setComposeStep(1);
      window.setTimeout(() => document.getElementById("recipient-review-refresh")?.focus(), 0);
      return;
    }
    if (uncertainCreateRef.current || otherCreateReceipt) {
      setCampaignError("이전 발송 요청의 서버 처리 결과를 먼저 확인하세요.");
      return;
    }
    setCampaignError(null);
    setCampaignFieldError(null);
    setCampaignNotice(null);
    if (sendPending && state.kind === "ready" && !recipientVersionsMatch(sendPending, state.participants)) {
      requireRecipientReview();
      return;
    }
    // A re-submit invalidates any earlier pending summary: validation below
    // either replaces it or leaves it cleared.
    setSendPending(null);
    setAckedPending(null);
    if (!selectedIds.length) {
      setCampaignFieldError({ field: "ids", message: "발송 대상을 선택하세요." });
      return;
    }
    const reviewedPeople = new Map(state.kind === "ready" ? state.participants.map(person => [person.id, person]) : []);
    if (selectedIds.some(id => { const person = reviewedPeople.get(id); return !person || !recipientEligible(person); })) {
      requireRecipientReview("발송할 수 없는 수신자가 있습니다. 최신 목록을 불러와 대상을 다시 확인하세요.");
      return;
    }
    const invalidTickets = campaignDraft.body.includes("{{티켓링크}}")
      ? selectedIds.filter(id => reviewedPeople.get(id)?.ticketReview !== "valid").length : 0;
    if (!campaignDraft.simulate && invalidTickets) {
      setCampaignError(`티켓을 사용할 수 없거나 상태를 확인할 수 없는 수신자가 ${invalidTickets}명입니다. 참가자 명단에서 티켓을 확인한 뒤 다시 검토하세요.`);
      return;
    }
    const expectedRecipientVersions = selectedIds.map(id => reviewedPeople.get(id)?.reviewVersion ?? "");
    if (expectedRecipientVersions.some(version => !/^[a-f0-9]{64}$/.test(version))) {
      requireRecipientReview("발송 대상의 최신 정보가 필요합니다. 수신자 목록을 다시 불러오세요.");
      return;
    }
    if (!campaignDraft.body.trim()) {
      setCampaignFieldError({ field: campaignDraft.channel === "ALIMTALK" ? "templateId" : "body", message: campaignDraft.channel === "ALIMTALK" ? "승인된 알림톡 템플릿을 선택하세요." : "메시지 내용을 입력하세요." }); return;
    }
    // An empty record title is filled, never asked for (Reopened 2026-11-23).
    const campaignTitle = campaignDraft.title.trim() ? campaignDraft.title : autoCampaignTitle(loadedPurpose?.label ?? "", campaignDraft.scheduled, koreaToday());
    const isAlimtalk = campaignDraft.channel === "ALIMTALK";
    const boundTemplate = state.kind === "ready"
      ? state.templates.find((template) => template.id === selectedTemplateId)
      : undefined;
    const contentIssue = messageContentIssue(campaignDraft, boundTemplate);
    if (contentIssue) { setCampaignFieldError(contentIssue); return; }
    const charsetIssue = campaignCharsetIssue(campaignDraft, state.kind === "ready" ? state.integrations.provider : "");
    if (charsetIssue) { setCampaignFieldError(charsetIssue); return; }
    if (boundTemplate?.archived) {
      setCampaignFieldError({ field: "templateId", message: "보관된 템플릿입니다. 복원하거나 다른 템플릿을 선택하세요." });
      return;
    }
    if (isAlimtalk && !boundTemplate?.solapiTemplateId) {
      setCampaignFieldError({
        field: "templateId",
        message: "알림톡을 쓰려면 승인된 템플릿을 선택해야 합니다.",
      });
      return;
    }
    const isMms = campaignDraft.channel === "MMS";
    if (isMms && !campaignDraft.imageFileId) {
      setCampaignFieldError({
        field: "imageFileId",
        message: "사진 문자는 사진을 첨부해야 합니다.",
      });
      return;
    }
    if (scheduleBadInput || scheduleInputRef.current?.validity.badInput) {
      setCampaignFieldError({ field: "scheduled", message: "예약 날짜와 시간을 모두 입력하거나 지워 주세요." });
      return;
    }
    const scheduled = campaignDraft.scheduled ? scheduledInstant(campaignDraft.scheduled) : "";
    if (scheduled === null) {
      setCampaignFieldError({ field: "scheduled", message: "올바른 예약 날짜와 시간을 입력하세요." });
      return;
    }
    if (scheduled && Date.parse(scheduled) <= messageNow()) {
      setCampaignFieldError({ field: "scheduled", message: "예약 시각은 현재 이후로 설정하세요." });
      return;
    }
    const scheduledCampaign = Boolean(scheduled);
    // V3.3 결정 2: no known provider connection means an immediate real send is not offered (see immediateRealSendBlocked).
    if (state.kind === "ready" && immediateRealSendBlocked({ connected: state.integrations.connected, simulate: campaignDraft.simulate, scheduled: scheduledCampaign })) {
      setCampaignError(IMMEDIATE_SEND_NEEDS_CONNECTION);
      return;
    }
    // 결정 2 (보안): a leftover automatic-run choice (made while a connection existed) is not registered without one.
    if (scheduledCampaign && !campaignDraft.simulate && campaignDraft.scheduleMode === "AUTO" && state.kind === "ready" && state.integrations.connected !== true) {
      setCampaignFieldError({ field: "scheduled", message: "발송 연결이 없어 자동 실행 예약을 등록할 수 없습니다. 직접 실행으로 등록하세요." });
      return;
    }
    const riskCount = selectedIds.filter(id => {
      const status = reviewedPeople.get(id)?.status;
      return status === "PENDING" || status === "WAITLIST";
    }).length;
    const riskLine = riskCount > 0
      ? `\n선택 대상 중 승인 대기·대기 명단이 ${riskCount}명 포함되어 있습니다.`
      : "";
    // Snapshot the pending payload: background refresh, later draft edits
    // and error handling must not mutate what this request sends. Drafts
    // and selection clear only on proven success below, never on failure.
    const payload: Record<string, unknown> = {
      ids: [...selectedIds],
      expectedRecipientVersions,
      title: campaignTitle,
      channel: campaignDraft.channel,
      body: campaignDraft.body,
      simulate: campaignDraft.simulate,
    };
    if (selectedTemplateId) payload.templateId = selectedTemplateId;
    if (isAlimtalk) payload.smsFallback = campaignDraft.smsFallback;
    if (scheduled) { payload.scheduled = scheduled; payload.scheduleMode = campaignDraft.scheduleMode; }
    // 행사 기준 예약은 규칙도 함께 보내 서버가 행사 날짜 변경을 따라가게 한다.
    if (scheduled && effectiveScheduleChoice === "EVENT") payload.scheduleAnchor = { kind: "EVENT_DATE", days: eventOffset.days, time: eventOffset.time };
    if (isMms) payload.imageFileId = campaignDraft.imageFileId;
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
      reviewedDraft: campaignDraft,
      reviewedIds: selectedIds,
      reviewedTemplateId: selectedTemplateId,
      reviewedAttachmentRevision: attachmentRevision,
      reviewedConnected: state.kind === "ready" && state.integrations.connected === true,
      reviewedScheduleChoice: effectiveScheduleChoice,
      reviewedEventOffset: eventOffset,
      summary: campaignCreateSummary({
        channel: campaignDraft.channel,
        scheduled: scheduledCampaign,
        scheduledAt: scheduled,
        simulate: campaignDraft.simulate,
        isMms,
        count: selectedIds.length,
        riskLine,
        scheduleStatus: state.kind === "ready" ? scheduleStatusWithTime(state.messageSchedule) : "이 서버의 예약 실행 설정을 확인할 수 없습니다.",
        scheduleMode: campaignDraft.scheduleMode,
        smsFallback: campaignDraft.smsFallback,
        connected: state.kind === "ready" && state.integrations.connected === true,
        anchorLabel: scheduledCampaign ? (effectiveScheduleChoice === "EVENT" ? `예약 기준: ${eventOffsetLabel(eventOffset)} · 행사 날짜가 바뀌면 함께 이동` : "예약 기준: 지정한 날짜·시각(행사 날짜가 바뀌어도 그대로)") : undefined,
        bodyFirstLine: previewMessageExample(campaignDraft.body, state.kind === "ready" ? state.eventName : "", state.kind === "ready" ? state.eventDate : "").split("\n").find((line) => line.trim()) || "",
      }),
      confirmLabel: scheduledCampaign
        ? "예약 등록"
        : campaignDraft.simulate
          ? "모의 발송 기록"
          : "발송 요청",
    });
    // The review is its own step: nothing is sent until the confirm there.
    composeStepFocusRef.current = true;
    setComposeStep(3);
  }

  function requireRecipientReview(message = "검토 후 수신자 정보가 바뀌었습니다. 최신 목록을 불러와 대상을 다시 확인하세요.") {
    setSendPending(null);
    setAckedPending(null);
    setRecipientReviewRequired(true);
    setComposeStep(1);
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
      requestAnimationFrame(() => document.getElementById("recipient-status-filter")?.focus());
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
      setAckedPending(null);
      setComposeStep(1); setPreviewIndex(0);
      // Copy follows the returned record's status, not the draft flags:
      // scheduled+simulate comes back SCHEDULED, never SIMULATED.
      const createdStatus = text(created.status);
      setCloseNoticeStatus(createdStatus);
      setCampaignNotice(
        createdStatus === "SCHEDULED"
          ? pending.payload.simulate === true
            ? "모의 예약을 등록했습니다 · 직접 실행 필요. 예약 시각이 지나면 발송 기록에서 ‘발송 실행’을 눌러 주세요. 실행해도 수신자에게 전달되지 않습니다."
            : created.scheduleMode === "AUTO"
              ? "예약 등록했습니다. 예약 시각이 되면 자동으로 발송을 시도합니다."
              : "예약 등록했습니다 · 직접 실행 필요. 예약 시각이 지나면 발송 기록에서 ‘발송 실행’을 눌러 주세요."
          : createdStatus === "SIMULATED"
            ? "모의 발송을 기록했습니다. 수신자에게 전달되지 않았습니다."
            : "발송 요청을 기록했습니다. 결과는 아래 발송 기록에서 확인하세요."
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
      // Proven send consumes the draft and returns to the ledger: closing
      // the compose surface reveals the new row below. Failures never
      // reach here — the draft, selection and receipts stay for retry.
      setComposerOpen(false);
      setHistoryQuery("");
      setHistoryStatus("ALL");
      setHistoryLimit(10);
      // A send made from the 예약 발송 tab lands on 발송 내역, where its new row is.
      setHistoryView("history");
      requestConsoleTask("history-heading");
      await refresh(true);
      // The composer closed above, so the ledger is visible again: unfold
      // so the scroll below lands on the new row.
      setHistoryOpen(true);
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
          ? `모의 실행 결과: ${messageStatusLabel(status)}. 수신자에게 전달되지 않았습니다.`
          : submissionUnconfirmed
            ? "공급사 접수 여부를 아직 확인하지 못했습니다. 발송 기록에서 결과를 다시 조회하세요."
            : `재시도 결과: ${messageStatusLabel(status)}.`,
        submissionUnconfirmed ? "warning" : "success"
      );
      // Next-logical focus: park the following history row before the
      // refresh so keyboard operators land on the next review target.
      if (Number(message.recipientChangeCount) > 0) {
        historyActionFocusRef.current = campaign.id;
        setHistoryStatus("ALL");
        setExpandedCampaignId(campaign.id);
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
        setExpandedCampaignId(campaign.id);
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
              ? "아직 전달 결과가 확정되지 않은 수신자가 있습니다. 잠시 후 다시 확인하세요."
              : `발송 결과를 확인했습니다. ${messageStatusLabel(text(message.status))} 상태입니다.`,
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
      setCampaignNotice(
        Number(message.recipientChangeCount) > 0
          ? "기존 요청을 취소했습니다. 내용·대상 불러오기로 새 검토를 시작하세요."
          : scheduled
          ? "예약을 취소했습니다. 이후 발송 실행을 할 수 없습니다."
          : "발송 요청을 취소했습니다. 이후 재시도로 발송되지 않습니다."
      );
      if (Number(message.recipientChangeCount) > 0) {
        setAttentionOnly(false);
        setHistoryStatus("ALL");
        historyActionFocusRef.current = campaign.id;
        setExpandedCampaignId(campaign.id);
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
    setComposerOpen(true);
    setComposeStep(selectedIds.length ? 2 : 1);
    setHistoryOpen(false);
    setReloadPending(null);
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

  function applyFailedReload(campaign: Campaign) {
    if (state.kind !== "ready") return;
    // Re-validate at confirm time: the overwrite confirm is nonmodal, so
    // the operator may have submitted, started an upload, lost permission,
    // or left an ambiguous receipt open while it stayed on screen. The
    // request-time guard alone cannot cover that race.
    if (!state.canManage || !state.canWriteMessages || state.stage === "ARCHIVED") return;
    if (inFlightRef.current || uploadingImage) return;
    if (failedReloadBlocked()) {
      reportBlockedReload();
      return;
    }
    // Reload from the current history row, not a stale snapshot: a
    // background refresh may have changed or removed it while the confirm
    // stayed open.
    const source = state.campaigns.find((item) => item.id === campaign.id);
    if (!source || !canReloadCampaign(source)) {
      setReloadPending(null);
      setCampaignError("발송 기록이 바뀌었습니다. 상태를 새로고침한 뒤 다시 시도하세요.");
      return;
    }
    // Live roster wins: keep only current non-CANCELLED participants.
    // Missing/deleted count as excluded, never as silent carries. Ids are
    // already deduped by the parser; the seen guard below only skips.
    const byId = new Map(state.participants.map((person) => [person.id, person]));
    const seen = new Set<string>();
    const eligible: string[] = [];
    let excluded = 0;
    let conflictExcluded = 0;
    for (const id of source.recipientIds) {
      if (seen.has(id)) continue;
      seen.add(id);
      const person = byId.get(id);
      if (!person || !recipientEligible(person)) {
        excluded += 1;
        if (person && person.status.toUpperCase() !== "CANCELLED" && person.ticketReview === "cancelled") conflictExcluded += 1;
      }
      else eligible.push(id);
    }
    const allowedChannels = ["SMS", "LMS", "MMS", "ALIMTALK"];
    const storedChannel = allowedChannels.includes(source.channel) ? source.channel : "SMS";
    const channel = textFamilyChannel(storedChannel, source.imageFileId);
    const boundTemplate = source.templateId
      ? state.templates.find((template) => template.id === source.templateId)
      : undefined;
    // Never assume a stale ALIMTALK binding: without a current template
    // carrying a Solapi approval id the composer stays unbound so the
    // existing submit validation asks for a reselection.
    const templateUsable = Boolean(
      boundTemplate && !boundTemplate.archived && (channel !== "ALIMTALK" || (boundTemplate.channel === "ALIMTALK" && boundTemplate.solapiTemplateId && source.body.trim() === boundTemplate.body.trim()))
    );
    const isMms = channel === "MMS";
    simulateTouchedRef.current = true;
    setCampaignDraft({
      title: source.title === "제목 없는 발송" ? "" : source.title,
      channel,
      body: source.body,
      // A stale reservation must never replay: the operator re-picks it.
      scheduled: "",
      scheduleMode: "MANUAL",
      simulate: source.simulate === true,
      smsFallback: source.smsFallback,
      imageFileId: isMms ? source.imageFileId : "",
      imageName: isMms ? source.imageName : "",
    });
    setSelectedTemplateId(templateUsable && boundTemplate ? boundTemplate.id : "");
    setPendingTemplateUse(null);
    setSelectedIds(eligible);
    const nextStep = eligible.length && !excluded && !source.recipientChangeCount ? 2 : 1;
    setComposerOpen(true);
    setHistoryOpen(false);
    // Reveal the reloaded set for review: clear the search/status filters
    // and turn on the existing selected-only mode. The saved template
    // draft (templateDraft) is intentionally untouched. The list dialog opens
    // only when something needs a decision (someone was left out or changed).
    setRecipientQuery("");
    setRecipientStatus("ALL");
    setRecipientGroup("");
    setShowSelectedOnly(eligible.length > 0);
    setCharsetCandidatesOnly(false);
    setSendPending(null);
    setAckedPending(null);
    setComposeStep(nextStep);
    setHistoryPending(null);
    setReloadPending(null);
    setCampaignFieldError(null);
    setCampaignError(null);
    const sourceLabel = `〈${source.title}〉`;
    const reservationLine = source.scheduled ? " 예약 시각은 다시 지정하세요." : "";
    const exclusionLine = conflictExcluded ? ` · 제외 ${excluded}명(취소·삭제·상태 확인 필요)` : excluded ? ` · 제외 ${excluded}명(취소·삭제)` : "";
    const missingPhotoLine = storedChannel === "MMS" && !source.imageFileId ? " 기존 사진이 없어 일반 문자로 불러왔습니다. 사진 문자가 필요하면 사진을 다시 첨부하세요." : "";
    const reselectLine = channel === "ALIMTALK" && !templateUsable
      ? " 승인된 알림톡 템플릿을 다시 선택하세요."
      : "";
    // The summary lives only in the composer, next to the title — never as
    // a global success notice above the header.
    setCampaignNotice(null);
    if (eligible.length === 0) {
      setReloadSummary(conflictExcluded
        ? `${sourceLabel} 내용을 불러왔습니다 · 선택 가능한 대상이 없습니다 · 제외 ${excluded}명(취소·삭제·상태 확인 필요). 수신자를 새로 선택하세요. 바로 발송되지 않습니다. 새 발송 전 내용·대상을 확인하세요.${reservationLine}${reselectLine}${missingPhotoLine}`
        : `${sourceLabel} 내용을 불러왔습니다 · 선택 가능한 대상이 없습니다 · 제외 ${excluded}명(취소·삭제). 수신자를 새로 선택하세요. 바로 발송되지 않습니다. 새 발송 전 내용·대상을 확인하세요.${reservationLine}${reselectLine}${missingPhotoLine}`
      );
    } else {
      setReloadSummary(
        `${sourceLabel} 내용을 불러왔습니다 · 선택 ${eligible.length}명${exclusionLine}. 바로 발송되지 않습니다. 새 발송 전 내용·대상을 확인하세요.${reservationLine}${reselectLine}${missingPhotoLine}`
      );
    }
    window.setTimeout(() => {
      // Discrete task context transfer: land on the in-form summary
      // instantly (no smooth-scroll race), then focus the title without
      // moving the viewport again.
      document.getElementById("campaign-reload-summary")?.scrollIntoView({ behavior: "instant" as ScrollBehavior, block: "start" });
      document.getElementById(nextStep === 1 ? "recipient-search" : "campaign-body")?.focus({ preventScroll: true });
    }, 0);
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
    setHistoryPending(null);
    // Never silently overwrite operator input: reuse the existing
    // ConsoleConfirm grammar when the composer holds anything (draft,
    // selection, template choice) or an unconfirmed send summary.
    if (composeDirty || sendPending !== null) {
      setReloadPending({ id: campaign.id });
      return;
    }
    applyFailedReload(campaign);
  }

  const workTabs = (
    <MessageWorkTabs
      templateAttention={Boolean(pendingTemplate)}
      onNavigate={() => { setCampaignFeedback(null); if (!inFlightRef.current && !uploadingImage && !uncertainMmsUpload) setComposerOpen(false); }}
      onActivate={(id) => { if (id === "history-heading") setHistoryView("history"); else if (id === "scheduled-heading") setHistoryView("scheduled"); }}
    />
  );
  if (state.kind === "loading" || (state.kind === "ready" && loadedMessageEventRef.current !== eventId)) {
    // Compose mode owns its own loading header (messageCompose, no list tabs);
    // list keeps the existing work-tabs header.
    if (mode === "compose") {
      return (
        <ConsolePage pageId="messageCompose" eventId={eventId} back={{ href: composeReturnHref, label: "메시지" }} description="발송 대상과 내용을 확인한 후 메시지를 보냅니다.">
          <ConsoleStatePanel
            kind="loading" shape="form"
            message="메시지 작성 화면을 불러오고 있습니다."
          />
        </ConsolePage>
      );
    }
    return (
      <ConsolePage pageId="messages" eventId={eventId} titleSwitch={workTabs}>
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
        <ConsolePage pageId="messageCompose" eventId={eventId} back={{ href: composeReturnHref, label: "메시지" }} description="발송 대상과 내용을 확인한 후 메시지를 보냅니다.">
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
      <ConsolePage pageId="messages" eventId={eventId} titleSwitch={workTabs}>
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
  // 확인 체크는 저장된 값이 아니라 "지금 검토가 최신인가"에서 나온다: 같은 검토를 체크한 경우에만 참이다.
  const reviewAcknowledged = reviewIsCurrent && sendPending !== null && ackedPending === sendPending;
  const messagesLockReason = archived ? archivedReason : "메시지 쓰기 권한이 없습니다. 기록은 볼 수 있습니다";
  const activeTemplates = state.templates.filter(template => !template.archived);
  const templateSearch = templateQuery.trim().normalize("NFKC").toLocaleLowerCase("ko-KR");
  const visibleTemplates = state.templates.filter(template =>
    (templateScope === "ALL" || (templateScope === "ARCHIVED" ? template.archived : !template.archived)) &&
    (!templateSearch || `${template.name} ${template.body}`.normalize("NFKC").toLocaleLowerCase("ko-KR").includes(templateSearch)));
  const activeParticipants = state.participants.filter(recipientEligible);
  const conflictingRecipients = state.participants.filter(person => person.status.toUpperCase() !== "CANCELLED" && person.ticketReview === "cancelled").length;
  const statusFiltered = recipientStatus === "ALL"
    ? activeParticipants
    : activeParticipants.filter((person) => person.status === recipientStatus);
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
  const ticketLinkInvalidCount = campaignDraft.body.includes("{{티켓링크}}")
    ? selectedPeople.filter(person => person.ticketReview !== "valid").length + selectedCount - selectedPeople.length : 0;
  const visibleSelectedCount = visibleRecipients.filter((person) => selectedSet.has(person.id)).length;
  const outsideVisibleCount = selectedCount - visibleSelectedCount;
  const selectedApproved = selectedPeople.filter((person) => person.status === "APPROVED").length;
  const selectedPending = selectedPeople.filter((person) => person.status === "PENDING").length;
  const selectedWaitlist = selectedPeople.filter((person) => person.status === "WAITLIST").length;
  const selectedMissing = selectedCount - selectedPeople.length;
  const pendingRiskCount = selectedPending + selectedWaitlist;
  const bodyMeasure = measureMessage(campaignDraft.body);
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
  // 예약 자동 실행이 꺼져 있을 때만 의미가 있는 안내다. 연결 띠 한 줄 뒤에 접어 둔다.
  const scheduleNoteApplies = state.kind === "ready" && Boolean(state.messageSchedule?.eligibleForAuto && (!state.messageSchedule.autoConfigured || !state.messageSchedule.workerStarted));
  const blockedById = new Map(state.messageSchedule?.blocked.map(item => [item.id, item]));
  const attentionCampaigns = state.campaigns.filter((campaign) => needsAttention(campaign, nowMs) || blockedById.has(campaign.id));
  const scheduledCount = state.campaigns.filter((campaign) => campaign.status === "SCHEDULED").length;
  // 예약 메시지가 실제로 기다리고 있으면 수동 실행 안내를 접지 않고 바로 보인다(2026-12-01 결정, 11-25 "바로 보임" 취지 유지).
  const scheduleNoteForced = scheduleNoteApplies && scheduledCount > 0;
  const overdueCampaigns = state.campaigns.filter((campaign) => isOverdue(campaign, nowMs));
  // Reservations that only run when someone presses 발송 실행 (manual or simulated) and are already due.
  // A reminder the operator scheduled by hand (title carries the purpose label; automatic ones end with "(자동)").
  const scheduledManualReminders = state.campaigns.filter((campaign) => campaign.status === "SCHEDULED" && campaign.title.includes("리마인드") && !campaign.title.includes("(자동)")).length;
  const autoReminderOn = state.autoNotify.reminder?.enabled === true;
  const manualOverdueCampaigns = overdueCampaigns.filter((campaign) => campaign.simulate || campaign.scheduleMode !== "AUTO");
  // 「예약 발송」 is the SCHEDULED view of the same records (V3.3 V29); 「발송 내역」 keeps 전체 · 확인 필요.
  const historyScope = historyView === "scheduled"
    ? state.campaigns.filter((campaign) => campaign.status === "SCHEDULED")
    : attentionOnly ? attentionCampaigns : state.campaigns;
  const historySearch = historyQuery.trim().toLocaleLowerCase("ko-KR");
  const visibleCampaigns = historyScope.filter((campaign) =>
    (historyView === "scheduled" || historyStatus === "ALL" || campaign.status === historyStatus) &&
    (!historySearch || campaign.title.toLocaleLowerCase("ko-KR").includes(historySearch))
  );
  // Long history reveals incrementally: first 10, then 10 per click. Filters,
  // refresh, retry/sync/cancel and the attention deep link keep their semantics.
  const shownCampaigns = visibleCampaigns.slice(0, historyLimit);
  const remainingCampaigns = visibleCampaigns.length - shownCampaigns.length;
  const scheduledDraft = Boolean(campaignDraft.scheduled);
  const simulateDraft = campaignDraft.simulate === true;
  // Scheduled-first, mirroring server precedence: a scheduled draft is a
  // reservation even when the simulate box is checked.
  const submitModeLabel = scheduleBadInput ? "예약 날짜·시간 확인 필요" : scheduledDraft
    ? simulateDraft
      ? "모의 예약·수동 실행·전달 없음"
      : campaignDraft.scheduleMode === "AUTO" ? "예약 등록·자동 실행" : "예약 등록·수동 실행"
    : simulateDraft
      ? "모의 발송(전달 없음)"
      : "실제 발송 시도";
  const participantsById = new Map(state.participants.map((person) => [person.id, person] as const));
  const reviewTicketInvalid = reviewView && reviewView.reviewedDraft.body.includes("{{티켓링크}}")
    ? reviewView.reviewedIds.filter((id) => participantsById.get(id)?.ticketReview !== "valid").length : 0;
  // V3.3 결정 2: not connected (or a state nobody can read) means no immediate real send; a mock record and a real reservation stay possible.
  // A half-typed reservation time counts as a reservation here, so the button stays pressable and the review names the date problem.
  const immediateRealBlocked = immediateRealSendBlocked({ connected: state.integrations.connected, simulate: simulateDraft, scheduled: scheduledDraft || scheduleBadInput });
  const autoTitlePreview = autoCampaignTitle(loadedPurpose?.label ?? "", campaignDraft.scheduled, koreaToday());
  const audiencePresets = ([
    { key: "approved", label: "참가 확정 전원", hint: "가장 많이 쓰는 대상" },
    { key: "not-entered", label: "확정자 중 아직 입장 안 함", hint: "입장 기록이 확인된 사람만 셉니다" },
    { key: "pending", label: "승인 대기", hint: "승인 전 안내" },
  ] as const).map(preset => {
    const ids = audienceIds(preset.key);
    return { ...preset, count: ids.length, active: chosenPreset === preset.key && ids.length > 0 && ids.length === selectedCount && ids.every(id => selectedSet.has(id)) };
  });
  const eventDayLabel = (days: number) => EVENT_OFFSET_CHOICES.find(choice => choice.days === days)?.label ?? (days > 0 ? `행사 ${days}일 전` : `행사 ${-days}일 후`);
  const whenLabel = scheduleBadInput ? "시각 확인 필요" : campaignDraft.scheduled
    ? (effectiveScheduleChoice === "EVENT" ? `${eventDayLabel(eventOffset.days)} ${eventOffset.time}` : formatWhenShort(campaignDraft.scheduled)) || "시각 확인 필요" : "지금 바로";
  // The audience cards: two presets can hold the same people, so only the chosen one reads as chosen.
  const everyoneAlreadyIn = audiencePresets[0].count > 0 && audiencePresets[0].count === audiencePresets[1].count;
  const audienceCardText: Record<AudiencePreset, { hint: string; note: string }> = {
    approved: { hint: "", note: "" },
    "not-entered": { hint: everyoneAlreadyIn ? "아직 입장 안 한 분 · 지금은 전원과 같음" : "아직 입장 안 한 분", note: "입장 기록이 확인된 사람만 셉니다. 입장 여부를 알 수 없는 사람은 포함하지 않습니다." },
    pending: { hint: "승인 전 안내", note: "" },
  };
  const channelCards: OptionCard[] = [
    { value: "SMS", label: "문자", hint: "한글 45자 넘으면 장문", icon: <MessageIcon /> },
    { value: "MMS", label: "사진 문자", hint: "사진 1장 · 자동 축소", icon: <PhotoGlyph /> },
    { value: "ALIMTALK", label: "카카오 알림톡", hint: "승인된 문구만 · 안 가면 문자 대체", icon: <KakaoGlyph />, tone: "kakao" },
  ];
  const eventResult = state.eventDate ? eventRelativeSchedule(state.eventDate, eventOffset) : "";
  const scheduleCards: OptionCard[] = [
    { value: "NOW", label: "지금", hint: "바로 처리", icon: <ArrowRightIcon /> },
    { value: "EVENT", label: `${eventDayLabel(eventOffset.days)}`, hint: eventResult ? `${formatWhenShort(eventResult)} · 날짜 바뀌면 함께 이동` : "행사일이 없어 쓸 수 없습니다", icon: <ClockIcon />, disabled: !eventDateKnown },
    { value: "DATE", label: "날짜·시각 지정", hint: "직접 지정", icon: <CalendarIcon /> },
  ];
  const serverCanAuto = scheduleModeDefault(state.messageSchedule, state.integrations.connected) === "AUTO";
  // Approved = an alimtalk template that carries the provider's approval id and is not archived.
  const approvedAlimtalkTemplates = state.templates.filter(template => template.channel === "ALIMTALK" && Boolean(template.solapiTemplateId) && !template.archived);
  const alimtalkNeedsTemplate = campaignDraft.channel === "ALIMTALK" && !approvedAlimtalkTemplates.some(template => template.id === selectedTemplateId);
  const recipientReviewNode = recipientReviewRequired ? (
    <div className={uiStyles.formStack}>
      <ConsoleNotice tone="warning" role="status" id="campaign-recipients-error">{campaignFieldError?.message ?? "최신 목록을 불러와 발송 대상을 다시 확인하세요."}</ConsoleNotice>
      <div><ProductButton id="recipient-review-refresh" type="button" variant="secondary" onClick={() => void reloadReviewedRecipients()}>
        {busyAction === "recipient-review" ? "수신자 불러오는 중" : "최신 수신자 불러오기"}
      </ProductButton></div>
    </div>
  ) : null;
  const templateUseDialogNode = (
    <>
                    {pendingTemplateUse ? (
                      <ConsoleDialog title="템플릿을 적용할까요?" onClose={() => setPendingTemplateUse(null)} busy={busyAction !== null || uncertainMmsUpload || Boolean(uncertainCreate)}>
                        <div className={styles.modalConfirm}>
                        <ConsoleConfirm
                        summary={`〈${pendingTemplateUse.name}〉 문구로 바꿉니다. 받는 사람과 사진은 그대로 두며, 발송되지 않습니다.`}
                        confirmLabel="템플릿 적용" cancelLabel="현재 내용 유지"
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
  const templatePickerNode = (
    <div className={styles.templatePicker}>
                    <div className={styles.templatePickerLabel}><label htmlFor="campaign-template">저장한 템플릿</label><ProductButton type="button" className={styles.textButton} variant="ghost" disabled={busyAction !== null || uploadingImage} onClick={openTemplateManager}>템플릿 관리</ProductButton></div>
                    <select
                      id="campaign-template"
                      value={selectedTemplateId}
                      aria-invalid={campaignFieldError?.field === "templateId"}
                      aria-describedby={campaignFieldError?.field === "templateId" ? "campaign-template-error" : undefined}
                      onChange={(event) => {
                        const template = state.templates.find((item) => item.id === event.target.value);
                        if (template) useTemplate(template);
                        else { setSelectedTemplateId(""); setPendingTemplateUse(null); }
                      }}
                    >
                      <option value="">{campaignDraft.channel === "ALIMTALK" ? "승인 템플릿 선택" : "직접 작성"}</option>
                      {state.templates.filter(template => !template.archived || template.id === selectedTemplateId).map((template) => (
                        <option value={template.id} key={template.id}>
                          {template.name} · {template.archived ? "보관됨 · 다시 선택하세요" : familyLabel(template.channel)}
                        </option>
                      ))}
                    </select>
                    {campaignDraft.channel === "ALIMTALK" && approvedAlimtalkTemplates.length === 0 ? (
                      <p className={styles.help} id="campaign-template-empty" role="note">승인된 알림톡 템플릿이 없습니다. <ProductButton type="button" className={styles.textButton} variant="ghost" disabled={busyAction !== null || uploadingImage} onClick={openTemplateManager}>템플릿 관리에서 등록하세요</ProductButton></p>
                    ) : null}
                    {campaignFieldError?.field === "templateId" ? <p className={styles.fieldError} id="campaign-template-error" role="alert">{campaignFieldError.message}</p> : null}
                  </div>
  );

  // Dedicated compose mode (W14, 2-2~2-4 slice): the same three sections one
  // screen under the other — recipient, content, schedule — with the phone
  // preview beside them on wide screens (sticky, desktop) and inside the
  // content flow on phones (CSS § compose). No step state: every section is
  // always mounted, so validation, the draft guard and error focus land on
  // the real fields. The review surface (V31) stays the ConsoleDialog modal
  // below. Compose-only dialog state lives with the other useState calls
  // above; all handlers are shared.
  function composeRequestReview(event?: React.FormEvent<HTMLFormElement>) {
    if (mode !== "compose") return;
    event?.preventDefault();
    if (inFlightRef.current || uploadingImage || uncertainMmsUpload) return;
    // Explicit staging result (no stale sendPending read): requestCampaignCreate
    // is void and stages via setState, so snapshot the staged slot around the
    // call. takeCommandId reuses the same commandId for the identical payload,
    // so a changed id means a genuinely new review was staged: validation
    // failures, recipient-review blocks and duplicate-receipt blocks all bail
    // before staging and leave the slot untouched; a re-submit of the identical
    // draft also keeps the slot and never reopens the dialog.
    // Failure focus: the shared error-focus effect already lands on the real
    // fields; the fallbacks below mirror it for block states that stage no
    // field error (ids/review-block and the read-only refresh button).
    const beforeId = campaignCreateRef.current?.commandId ?? null;
    requestCampaignCreate(event);
    const afterId = campaignCreateRef.current?.commandId ?? null;
    if (afterId !== null && afterId !== beforeId) {
      setComposeDialogOpen(true);
      return;
    }
    if (recipientReviewRequired) window.setTimeout(() => document.getElementById("recipient-review-refresh")?.focus(), 0);
    if (!selectedIds.length) window.setTimeout(() => document.getElementById("campaign-recipients-title")?.focus({ preventScroll: true }), 0);
  }
  function composeCancelReview() {
    if (busyAction !== null || compositionPending) return;
    // Definite failure closure: dismissing the review discards the staged
    // confirmation and its tick, so a later draft can never resurrect it.
    setSendPending(null);
    setAckedPending(null);
    setComposeDialogOpen(false);
    setCampaignFieldError(null);
  }
  function ComposeSections() {
    if (state.kind !== "ready") return null;
    return (
    <div className={styles.composePage} data-mode="compose">
      {uncertainMmsUpload ? <section className={styles.sendRecovery} aria-labelledby="campaign-compose-mms-heading">
        <h2 id="campaign-compose-mms-heading" tabIndex={-1}>MMS 사진 확인 필요</h2>
        <p>사진이 이미 올라갔을 수 있습니다. 같은 사진 요청을 다시 시도해 확인하세요. 이 동작은 메시지를 발송하지 않습니다. 선택한 사진은 이 화면에만 유지됩니다.</p>
        {mmsUploadError ? <p className={styles.fieldError} role="alert">{mmsUploadError}</p> : null}
        <div className={styles.sendRecoveryActions}>
          <ProductButton type="button" variant="secondary" disabled={uploadingImage || busyAction !== null || messagesLocked || abandonMmsUploadConfirm} onClick={() => { const attempt = mmsUploadRef.current; if (attempt) void uploadMmsImage(attempt.file); }}>같은 사진 요청 다시 시도</ProductButton>
          <ProductButton type="button" variant="secondary" disabled={uploadingImage || busyAction !== null || abandonMmsUploadConfirm} onClick={() => setAbandonMmsUploadConfirm(true)}>확인 전 그만두기</ProductButton>
        </div>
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
      {composeNotice ? <ConsoleNotice tone="info" role="status">{composeNotice}</ConsoleNotice> : null}
      {reloadSummary ? (
        <ConsoleNotice tone="info" role="status" id="campaign-reload-summary">{reloadSummary}</ConsoleNotice>
      ) : null}
      <ValidatedForm className={uiStyles.formStack} onSubmit={composeRequestReview}>
        <fieldset className={styles.composeLock} disabled={messagesLocked || compositionPending}>
          <legend className="sr-only">발송 내용과 수신자</legend>
        <div className={styles.composeSections}>
          <section className={styles.composeSectionBlock} aria-labelledby="campaign-recipients-title">
            <h2 className={styles.composeSectionTitle} id="campaign-recipients-title" tabIndex={-1}>발송 대상</h2>
            {recipientReviewNode}
            <div className={styles.purposeLoader}>
              <p className={styles.purposeLabel} id="recipient-preset-label">빠른 선택</p>
              <div className={styles.audiencePresets} role="group" aria-labelledby="recipient-preset-label">
                {audiencePresets.map(preset => <button key={preset.key} type="button" id={`recipient-preset-${preset.key}`} className={styles.audienceCard} aria-pressed={preset.active} disabled={preset.count === 0 || messagesLocked} title={audienceCardText[preset.key].note || undefined} onClick={() => selectAudience(preset.key, preset.label)}>
                  <span className={styles.audienceTile} aria-hidden="true">{preset.key === "approved" ? <CheckIcon /> : preset.key === "pending" ? <BangIcon /> : <ClockIcon />}</span>
                  <span className={styles.audienceText}><strong>{preset.label}</strong>{audienceCardText[preset.key].hint ? <small>{audienceCardText[preset.key].hint}</small> : null}</span>
                  {preset.count === 0 ? <em className={styles.audienceZero}>0명</em> : <b>{preset.count}</b>}
                </button>)}
              </div>
            </div>
            <fieldset id="campaign-recipients" className={styles.recipientPick} aria-describedby={campaignFieldError?.field === "ids" ? "campaign-recipients-error" : "recipient-summary"}>
              <legend className="sr-only">받는 사람 고르기</legend>
              {composeRecipientFields()}
            </fieldset>
            <aside aria-label="선택 요약">
              <div className={styles.selectionBar} id="recipient-summary" role="status" data-empty={selectedCount === 0 ? "true" : undefined}>
                <span className={styles.asideLabel}>선택된 수신자</span>
                <strong className={styles.selectionCount}>선택 {selectedCount}명</strong>
                <span className={styles.selectionPills}>
                  {selectedApproved > 0 ? <StatusPill tone="ok">확정 {selectedApproved}</StatusPill> : null}
                  {selectedPending > 0 ? <StatusPill tone="wait">승인 대기 {selectedPending}</StatusPill> : null}
                  {selectedWaitlist > 0 ? <StatusPill tone="info">대기 명단 {selectedWaitlist}</StatusPill> : null}
                  {selectedMissing > 0 ? <StatusPill tone="neutral">목록 제외 {selectedMissing}</StatusPill> : null}
                </span>
              </div>
              {outsideVisibleCount > 0 ? <p className={styles.help} id="recipient-outside-count" role="status">화면 밖 선택 {outsideVisibleCount}명 유지 중</p> : null}
              <p className={styles.help}>필터를 바꿔도 이미 고른 대상은 유지됩니다.</p>
              {pendingRiskCount > 0 ? (
                <p className={styles.riskWarning} id="recipient-risk-warning" role="alert">
                  선택 대상 중 승인 대기·대기 명단이 {pendingRiskCount}명 있습니다. 발송 전에 대상을 다시 확인하세요.
                </p>
              ) : null}
              {conflictingRecipients > 0 ? <p className={styles.help} role="note">
                신청 상태와 취소 기록이 일치하지 않는 {conflictingRecipients}명은 수신 대상에서 제외했습니다. {" "}
                <ProductLink className={styles.guideAction} variant="ghost" href={`/console/events/${encodeURIComponent(eventId)}/participants?ticket=review`}>참가자 명단에서 확인</ProductLink>
              </p> : null}
              {campaignFieldError?.field === "ids" && !recipientReviewRequired ? <p className={styles.fieldError} id="campaign-recipients-error" role="alert">{campaignFieldError.message}</p> : null}
            </aside>
          </section>
          <section className={styles.composeSectionBlock} aria-labelledby="campaign-content-title">
            <h2 className={styles.composeSectionTitle} id="campaign-content-title" tabIndex={-1}>발송 채널과 내용</h2>
            <div className={styles.composeContentLayout}>
              <div className={styles.composeContentMain}>
                {composeContentFields()}
              </div>
              {renderPreview(campaignDraft, selectedTemplateId, selectedPeople)}
            </div>
          </section>
          <section className={styles.composeSectionBlock} id="campaign-delivery" aria-labelledby="campaign-delivery-title">
            <h2 className={styles.composeSectionTitle} id="campaign-delivery-title" tabIndex={-1}>발송 시간</h2>
            {composeScheduleFields()}
          </section>
        </div>
        <div className={styles.stepFooter} data-compose="true">
          <div className={styles.stepNoteBlock}>
            {campaignError && !uncertainCreate ? <p className={styles.fieldError} id="campaign-compose-error" role="alert">{campaignError}</p> : null}
            {ticketLinkInvalidCount > 0 ? <p className={styles.help} role="note">
              티켓을 사용할 수 없거나 상태를 확인할 수 없는 수신자 {ticketLinkInvalidCount}명 · {simulateDraft ? "모의 기록은 가능하지만 실제 발송 전 확인이 필요합니다." : "실제 발송 전에 티켓을 확인해 주세요."}{" "}
              <ProductLink variant="ghost" href={`/console/events/${encodeURIComponent(eventId)}/participants?ticket=review`}>티켓 확인이 필요한 참가자 보기</ProductLink>
            </p> : null}
            {sendPending && !reviewIsCurrent ? (
            <p className={styles.reviewInvalidated} id="campaign-compose-status" role="status" aria-atomic="true">
              수신자·발송 내용이나 발송 가능 상태가 바뀌었습니다. 발송 검토를 다시 눌러 주세요.
            </p>
            ) : null}
            {immediateRealBlocked && !messagesLocked ? <p className={styles.stepReason} id="campaign-submit-reason">{IMMEDIATE_SEND_NEEDS_CONNECTION}</p> : null}
            <h3 className="sr-only" id="campaign-review-heading" tabIndex={-1}>발송 전 검토</h3>
            <p className={styles.reviewSummary} id="campaign-submit-warning" tabIndex={-1}>
              선택 {selectedCount}명 · {channelLabel(campaignDraft.channel)} · {submitModeLabel}{simulateDraft ? "" : " · 발송은 되돌릴 수 없습니다."}
              {campaignDraft.channel === "MMS" && !simulateDraft ? " 별도 요금이 발생합니다." : ""}
              {selectedCount === 0 ? " 수신자를 먼저 고르세요." : ""}
              {messagesLocked ? ` ${messagesLockReason}` : ""}
            </p>
          </div>
          <div className={styles.stepActions}>
            <ProductLink id="campaign-compose-cancel" variant="ghost" href={composeReturnHref}>취소</ProductLink>
            <ProductButton
              id="campaign-submit"
              variant="primary"
              type="submit"
              disabled={selectedCount === 0 || busyAction !== null || uploadingImage || messagesLocked || otherCreateReceipt || uncertainMmsUpload || compositionPending || immediateRealBlocked}
              aria-describedby={campaignError && !uncertainCreate ? "campaign-submit-warning campaign-compose-error" : "campaign-submit-warning"}
              title={messagesLocked ? messagesLockReason : selectedCount === 0 ? "수신자를 먼저 고르세요." : immediateRealBlocked ? IMMEDIATE_SEND_NEEDS_CONNECTION : undefined}
            >
              {busyAction === "campaign" ? "요청 중…" : scheduledDraft ? "예약하기" : "발송 검토"}
            </ProductButton>
          </div>
        </div>
        </fieldset>
      </ValidatedForm>
      {templateUseDialogNode}
      {pendingPurpose ? (
        <ConsoleDialog title="문구를 바꿀까요?" onClose={() => setPendingPurpose(null)} busy={busyAction !== null || uncertainMmsUpload || Boolean(uncertainCreate)}>
          <div className={styles.modalConfirm}>
            <ConsoleConfirm
              summary={`〈${pendingPurpose.label}〉 문구로 바꿉니다. 받는 사람과 예약은 그대로 두며, 발송되지 않습니다.`}
              confirmLabel="문구 바꾸기" cancelLabel="현재 내용 유지"
              busy={busyAction !== null || uncertainMmsUpload || Boolean(uncertainCreate)}
              onConfirm={() => applyPurpose(pendingPurpose)} onCancel={() => setPendingPurpose(null)} />
          </div>
        </ConsoleDialog>
      ) : null}
      {composeDialogOpen ? (
        <ConsoleDialog
          title={campaignDraft.scheduled ? "예약 발송 검토" : "발송 검토"}
          onClose={() => { if (busyAction === null && !compositionPending) composeCancelReview(); }}
          busy={busyAction !== null || compositionPending}
          canClose={() => busyAction === null && !compositionPending}
          footer={(
            <div className={styles.finalGroup} role="group" aria-label="실행 확인" aria-describedby="campaign-review-lines">
              {sendPending && reviewIsCurrent ? (
                <label className={styles.ackOption}>
                  <input
                    id="campaign-review-ack"
                    type="checkbox"
                    checked={reviewAcknowledged}
                    disabled={busyAction !== null || compositionPending}
                    onChange={(event) => setAckedPending(event.target.checked ? sendPending : null)}
                  />
                  <span>수신자 {sendPending.reviewedIds.length}명, 내용 및 발송 시점을 확인했습니다.</span>
                </label>
              ) : sendPending ? (
                <p className={styles.reviewInvalidated} id="campaign-review-status" role="status">수신자·발송 내용이나 발송 가능 상태가 바뀌었습니다. 발송 검토를 다시 눌러 주세요.</p>
              ) : busyAction === "campaign" ? (
                <p className={styles.stepNote} id="campaign-review-status" role="status">서버에 요청을 보내고 있습니다.</p>
              ) : (
                <p className={styles.stepNote} id="campaign-review-status" role="status">발송 검토할 내용이 없습니다. 이 창을 닫고 내용을 다시 검토하세요.</p>
              )}
              {campaignError && !uncertainCreate ? <p className={styles.fieldError} id="campaign-request-error" role="alert">{campaignError}</p> : null}
              <div className={styles.stepActions}>
                <ProductButton type="button" variant="ghost" disabled={busyAction !== null || compositionPending} onClick={composeCancelReview}>돌아가기</ProductButton>
                {sendPending && !reviewIsCurrent ? (
                  <ProductButton id="campaign-rereview" type="button" variant="primary" disabled={busyAction !== null || compositionPending || messagesLocked} onClick={() => composeRequestReview()}>발송 검토 다시 하기</ProductButton>
                ) : (
                  <ProductButton id="campaign-final" type="button" variant="primary" disabled={!reviewAcknowledged || busyAction !== null || compositionPending} onClick={confirmSend}>
                    {busyAction === "campaign" ? "요청 중…" : reviewView?.confirmLabel ?? "발송 요청"}
                  </ProductButton>
                )}
              </div>
            </div>
          )}
        >
          {campaignError && !uncertainCreate ? <p className={styles.fieldError} id="campaign-request-error" role="alert">{campaignError}</p> : null}
          {reviewView ? (
            <section className={styles.reviewPanel} aria-label="발송 요약">
              <p className={styles.reviewLines} id="campaign-review-lines">{confirmLines(reviewView.summary)}</p>
              {reviewTicketInvalid > 0 ? <p className={styles.help} role="note">
                티켓을 사용할 수 없거나 상태를 확인할 수 없는 수신자 {reviewTicketInvalid}명 · {reviewView.reviewedDraft.simulate ? "모의 기록은 가능하지만 실제 발송 전 확인이 필요합니다." : "실제 발송 전에 티켓을 확인해 주세요."}
              </p> : null}
              <dl className={styles.reviewFacts}>
                <div><dt>행사</dt><dd>{state.eventName}</dd></div>
                <div><dt>기록 이름</dt><dd>{text(reviewView.payload.title)}</dd></div>
                <div><dt>발송 시점</dt><dd>{typeof reviewView.payload.scheduled === "string" ? formatDate(reviewView.payload.scheduled) : "지금 바로"}</dd></div>
                <div><dt>발송 연결</dt><dd>{state.integrations.connected ? `연결됨${state.integrations.sender ? ` · 발신 ${state.integrations.sender}` : ""}` : "미연동"}</dd></div>
              </dl>
              <h4 className={styles.reviewListTitle}>수신자 {reviewView.reviewedIds.length}명</h4>
              <ul className={styles.reviewRecipients} aria-label="수신자 목록" tabIndex={0}>
                {reviewView.reviewedIds.map((id) => {
                  const person = participantsById.get(id);
                  return <li key={id}><span className={styles.recipientName}>{person?.name ?? "목록에 없는 수신자"}</span><span className={styles.recipientMeta}>{person ? `${person.company ? `${person.company} · ` : ""}${person.group} · ${maskPhone(person.phone)} · ${participantStatusLabel(person.status)}` : "최신 목록에서 확인할 수 없습니다"}</span></li>;
                })}
              </ul>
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
  // Compose-mode field groups are module-scope render helpers: the same
  // controls as the list-mode steps mounted together, no `hidden`, no step
  // gating. Handlers, ids and validation stay shared; only the grouping
  // differs. Lowercase call sites (`{composeRecipientFields()}`) keep them
  // plain functions — not components — so the shared refs and hook-owned
  // state stay in the single workspace owner and the step-order source
  // assertions keep passing (the markers stay `data-step` in list order).
  function composeRecipientFields() {
    return (
      <>
        <p className={styles.help} role="status">
          {recipientSearch || showSelectedOnly || recipientStatus !== "ALL" || recipientGroup
            ? `표시 ${visibleRecipients.length}명`
            : `발송 가능 ${activeParticipants.length}명`} · 상태·그룹·이름으로 한 명씩 고릅니다.
        </p>
        <div className={styles.recipientFilters}>
          <div>
            <label htmlFor="recipient-status-filter">수신자 상태</label>
            <select
              id="recipient-status-filter"
              value={recipientStatus}
              disabled={messagesLocked || compositionPending}
              onChange={(event) => setRecipientStatus(event.target.value)}
            >
              {RECIPIENT_STATUS_OPTIONS.map((option) => (
                <option value={option.value} key={option.value}>{option.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="recipient-group-filter">수신자 그룹</label>
            <select id="recipient-group-filter" value={recipientGroup} disabled={messagesLocked || compositionPending} onChange={event => setRecipientGroup(event.target.value)}>
              <option value="">전체 그룹</option>
              {recipientGroups.map(group => <option key={group} value={group}>{group}</option>)}
            </select>
          </div>
          <div className={styles.recipientSearch}>
            <label htmlFor="recipient-search">
              <span className="sr-only">수신자 이름·소속·연락처 검색</span>
            </label>
            <input
              id="recipient-search"
              type="search"
              disabled={messagesLocked || compositionPending}
              placeholder="수신자 이름·소속·연락처 검색"
              value={recipientQuery}
              onChange={(event) => setRecipientQuery(event.target.value)}
              onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); }}
            />
          </div>
        </div>
        <div className={styles.recipientTools}>
          {showSelectedOnly || charsetCandidatesOnly ? <span className={styles.help}>{showSelectedOnly ? "선택 대상만 보는 중입니다." : "이름 확인이 필요한 참가자만 보는 중입니다."}</span> : <label className={styles.selectAllOption}>
            <input
              type="checkbox"
              checked={allVisibleSelected}
              disabled={visibleRecipients.length === 0 || messagesLocked || compositionPending}
              ref={(node) => { if (node) node.indeterminate = someVisibleSelected; }}
              onChange={(event) => setAllRecipients(event.target.checked, visibleRecipients)}
            />
            필터 결과 {visibleRecipients.length}명 모두 선택
          </label>}
          <ProductButton type="button" className={styles.textButton} variant="ghost" id="recipient-clear-all" disabled={messagesLocked || compositionPending} onClick={clearAllRecipients} icon={<XIcon />}>전체 선택 해제</ProductButton>
        </div>
        <label className={styles.selectedOnlyOption}>
          <input
            id="recipient-selected-only"
            type="checkbox"
            disabled={messagesLocked || compositionPending}
            checked={showSelectedOnly}
            aria-describedby={showSelectedOnly ? "recipient-selected-help" : undefined}
            onChange={(event) => { setShowSelectedOnly(event.target.checked); if (event.target.checked) setCharsetCandidatesOnly(false); }}
          />
          선택 대상만 보기
        </label>
        {showSelectedOnly ? <p className={styles.help} id="recipient-selected-help">상태·그룹·검색 조건에 관계없이 선택한 {selectedCount}명 전체를 표시합니다. 조건으로 찾으려면 선택 대상만 보기를 끄세요.</p> : null}
        {charsetCandidatesOnly ? <p className={styles.help} role="status">현재 선택한 참가자 중 이름에 확인이 필요한 {charsetCandidateIds.size}명을 표시합니다. <ProductButton id="recipient-charset-reset" type="button" className={styles.textButton} variant="ghost" disabled={messagesLocked || compositionPending} onClick={() => setCharsetCandidatesOnly(false)}>전체 명단으로</ProductButton></p> : null}
        {visibleRecipients.length ? (
          <ul className={styles.recipientList} aria-label="참가자 선택" tabIndex={messagesLocked || compositionPending ? 0 : undefined} data-locked={messagesLocked || compositionPending ? "true" : undefined}>
            {visibleRecipients.map((person) => (
              <li key={person.id}>
                <label className={styles.recipientRow}>
                  <input
                    type="checkbox"
                    disabled={messagesLocked || compositionPending}
                    checked={selectedSet.has(person.id)}
                    onChange={() => toggleRecipient(person.id)}
                  />
                  <span className={styles.recipientName}>{person.name}</span><ConsoleAvatar className={styles.recipientAvatar} name={person.name} tone={person.status === "APPROVED" ? "ok" : person.status === "PENDING" ? "wait" : person.status === "WAITLIST" ? "info" : "neutral"} />
                  <span className={styles.recipientMeta} data-recipient-meta>
                    {person.company ? `${person.company} · ` : ""}{person.group} · {maskPhone(person.phone)} · {participantStatusLabel(person.status)}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        ) : showSelectedOnly ? (
          <ConsoleEmptyState kind="filtered" title="선택한 대상이 없습니다." />
        ) : activeParticipants.length ? (
          <ConsoleEmptyState kind="filtered" title="조건에 맞는 수신자가 없습니다." />
        ) : (
          <ConsoleEmptyState title="등록된 참가자가 없습니다." />
        )}
      </>
    );
  }
  function composeContentFields() {
    return (
      <>
        <fieldset id="campaign-how-panel" className={styles.stepSection} disabled={messagesLocked || compositionPending}>
          <legend className={styles.sectionTitle}>보내는 방법</legend>
          <OptionCards
            id="campaign-channel"
            legend="보내는 방법"
            value={campaignDraft.channel === "ALIMTALK" ? "ALIMTALK" : campaignDraft.channel === "MMS" ? "MMS" : "SMS"}
            options={channelCards}
            columns={3}
            invalid={campaignFieldError?.field === "channel"}
            describedBy={campaignFieldError?.field === "channel" ? "campaign-channel-error" : undefined}
            onChange={(value) => chooseChannel(value === "ALIMTALK" ? "ALIMTALK" : value === "MMS" ? "MMS" : "SMS")}
          />
          {campaignFieldError?.field === "channel" ? <p className={styles.fieldError} id="campaign-channel-error" role="alert">{campaignFieldError.message}</p> : null}
          {campaignDraft.channel === "ALIMTALK" ? (
            <div className={styles.channelExtra}>
              <ConsoleChoiceGroup id="campaign-sms-fallback" label="알림톡 미전달 시" value={campaignDraft.smsFallback ? "on" : "off"} disabled={messagesLocked}
                options={[
                  { value: "on", label: "문자로 대체", description: ALIMTALK_FALLBACK_NOTICE },
                  { value: "off", label: "대체하지 않음", description: ALIMTALK_NO_FALLBACK_NOTICE },
                ]}
                invalid={campaignFieldError?.field === "smsFallback"}
                describedBy={campaignFieldError?.field === "smsFallback" ? "campaign-sms-fallback-error" : undefined}
                onChange={(value) => { setCampaignDraft({ ...campaignDraft, smsFallback: value === "on" }); setCampaignFieldError(current => current?.field === "smsFallback" ? null : current); }} />
              {campaignFieldError?.field === "smsFallback" ? <p id="campaign-sms-fallback-error" className={styles.fieldError} role="alert">{campaignFieldError.message}</p> : null}
            </div>
          ) : null}
          {campaignDraft.channel === "MMS" ? (
            <div className={styles.photo} data-message-attachment>
              <input
                id="campaign-image"
                className={styles.photoInput}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                disabled={uploadingImage || messagesLocked}
                title={messagesLocked ? messagesLockReason : undefined}
                aria-invalid={campaignFieldError?.field === "imageFileId"}
                aria-describedby={campaignFieldError?.field === "imageFileId" ? "campaign-image-error" : "campaign-image-help"}
                onChange={(event) => { attachPhoto(event.target.files?.[0]); event.target.value = ""; }}
              />
              {campaignDraft.imageFileId ? (
                <div className={styles.photoRow}>
                  <img className={styles.photoThumb} src={imagePreviewUrl ?? `/api/events/${encodeURIComponent(eventId)}/files/${encodeURIComponent(campaignDraft.imageFileId)}`} alt="첨부한 사진 미리보기" />
                  <span className={styles.photoMeta}><strong>{campaignDraft.imageName || "사진 1장"}</strong><small>사진 1장 · 사진 문자로 발송</small></span>
                  <label className={styles.photoAction} htmlFor="campaign-image">바꾸기</label>
                  <ProductButton type="button" variant="ghost" disabled={uploadingImage || messagesLocked || uncertainMmsUpload} onClick={removePhoto}>삭제</ProductButton>
                </div>
              ) : (
                <label
                  className={styles.drop}
                  htmlFor="campaign-image"
                  data-over={photoDrag ? "true" : undefined}
                  data-busy={uploadingImage ? "true" : undefined}
                  onDragOver={(event) => { event.preventDefault(); setPhotoDrag(true); }}
                  onDragLeave={() => setPhotoDrag(false)}
                  onDrop={(event) => { event.preventDefault(); setPhotoDrag(false); attachPhoto(event.dataTransfer.files?.[0]); }}
                >
                  <UploadIcon />
                  <strong>{uploadingImage ? "사진을 준비해 올리는 중입니다" : "사진을 끌어다 놓거나 눌러서 선택"}</strong>
                  <small>사진 1장 · JPG·PNG·WebP · 큰 사진은 자동으로 줄입니다</small>
                </label>
              )}
              <p className={styles.help} id="campaign-image-help" role="status">{uploadingImage ? "사진을 준비해 올리는 중입니다." : campaignDraft.imageFileId ? `첨부됨: ${campaignDraft.imageName || "사진 1장"} · 사진 문자로 보냅니다. 별도 요금이 발생합니다.` : "사진 문자는 별도 요금이 발생합니다."}</p>
              {campaignFieldError?.field === "imageFileId" ? <p className={styles.fieldError} id="campaign-image-error" role="alert">{campaignFieldError.message}</p> : null}
            </div>
          ) : null}
        </fieldset>

        <div className={styles.stepSection}>
          <h3 className={styles.sectionTitle} id="campaign-content" tabIndex={-1}>무엇을 보낼까요</h3>
          {loadedPurpose?.key === "reminder" && autoReminderOn ? (
            <ConsoleNotice tone="warning" role="status" id="campaign-auto-reminder-overlap">자동 리마인드가 이미 켜져 있습니다. 같은 문자가 두 번 갈 수 있어요. 자동 안내에서 확인하세요.</ConsoleNotice>
          ) : null}
          {campaignDraft.channel === "ALIMTALK" ? (
            <div className={styles.templateCards}>
              {approvedAlimtalkTemplates.length > ALIMTALK_CARD_LIMIT ? templatePickerNode : approvedAlimtalkTemplates.length ? (
                <OptionCards
                  id="campaign-template-cards"
                  legend="승인된 알림톡 템플릿"
                  value={alimtalkNeedsTemplate ? "" : selectedTemplateId}
                  columns={2}
                  invalid={campaignFieldError?.field === "templateId"}
                  describedBy={campaignFieldError?.field === "templateId" ? "campaign-template-error" : undefined}
                  options={approvedAlimtalkTemplates.map((template): OptionCard => ({ value: template.id, label: template.name, hint: template.description || undefined, icon: <KakaoGlyph />, tone: "kakao" }))}
                  onChange={(value) => { const template = approvedAlimtalkTemplates.find(item => item.id === value); if (template) pickAlimtalkTemplate(template); }}
                />
              ) : (
                <p className={styles.help} id="campaign-template-empty" role="note">승인된 알림톡 템플릿이 없습니다. <ProductButton type="button" className={styles.textButton} variant="ghost" disabled={busyAction !== null || uploadingImage} onClick={openTemplateManager}>템플릿 관리에서 등록하세요</ProductButton></p>
              )}
              {campaignFieldError?.field === "templateId" ? <p className={styles.fieldError} id="campaign-template-error" role="alert">{campaignFieldError.message}</p> : null}
              <div className={styles.templateHelp}>
                <p className={styles.help}>승인된 문구는 바꿀 수 없고, 받는 사람마다 이름 등만 바뀝니다.</p>
                <ProductButton type="button" className={styles.textButton} variant="ghost" disabled={busyAction !== null || uploadingImage} onClick={openTemplateManager}>템플릿 관리</ProductButton>
              </div>
            </div>
          ) : null}
          {campaignDraft.channel !== "ALIMTALK" ? (
            <div className={styles.purposeLoader} role="group" aria-labelledby="campaign-purpose-label">
              <p id="campaign-purpose-label" className={styles.purposeLabel}>템플릿으로 시작</p>
              <div className={styles.purposeChips}>
                {PURPOSE_TEMPLATES.map(purpose => <button key={purpose.key} type="button" className={styles.purposeChip} aria-pressed={loadedPurpose?.key === purpose.key && campaignDraft.body === purpose.body} disabled={messagesLocked} title={purpose.hint} onClick={() => requestPurpose(purpose)}>
                  <strong>{purpose.label}</strong><small>{purpose.hint}</small>
                </button>)}
                <button type="button" className={styles.purposeChip} disabled={messagesLocked} onClick={() => campaignBodyRef.current?.focus()}><strong>직접 쓰기</strong></button>
              </div>
              {campaignDraft.channel !== "ALIMTALK" ? templatePickerNode : null}
            </div>
          ) : null}
        </div>

        <div className={styles.stepSection}>
          {campaignDraft.channel !== "ALIMTALK" ? <h3 className={styles.sectionTitle} id="campaign-text">내용</h3> : null}
          <div>
            <label className="sr-only" htmlFor="campaign-body">메시지 내용</label>
            {campaignDraft.channel !== "ALIMTALK" ? (
              <div className={styles.editHistory} role="group" aria-label="내용 되돌리기">
                <ProductButton type="button" variant="ghost" disabled={messagesLocked || bodyHistory.current.past.length === 0} aria-keyshortcuts="Control+Z Meta+Z" onClick={() => stepBody("undo")}>실행 취소</ProductButton>
                <ProductButton type="button" variant="ghost" disabled={messagesLocked || bodyHistory.current.future.length === 0} aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z Control+Y" onClick={() => stepBody("redo")}>다시 실행</ProductButton>
                <small>Ctrl/⌘ + Z</small>
              </div>
            ) : null}
            <textarea data-resize-none="true"
              id="campaign-body"
              ref={campaignBodyRef}
              maxLength={2000}
              rows={5}
              value={campaignDraft.body}
              readOnly={campaignDraft.channel === "ALIMTALK"}
              hidden={campaignDraft.channel === "ALIMTALK"}
              aria-invalid={campaignFieldError?.field === "body"}
              aria-describedby={campaignFieldError?.field === "body" ? "campaign-body-error campaign-variables campaign-body-length" : "campaign-variables campaign-body-length"}
              onChange={(event) => {
                setCampaignDraft({ ...campaignDraft, body: event.target.value });
                setCampaignFieldError(current => current?.field === "body" ? null : current);
              }}
              onKeyDown={(event) => {
                if (campaignDraft.channel === "ALIMTALK" || !(event.metaKey || event.ctrlKey) || event.altKey) return;
                const key = event.key.toLowerCase();
                if (key === "z" && !event.shiftKey) { event.preventDefault(); stepBody("undo"); }
                else if ((key === "z" && event.shiftKey) || key === "y") { event.preventDefault(); stepBody("redo"); }
              }}
            />
            {campaignFieldError?.field === "body" ? <p className={styles.fieldError} id="campaign-body-error" role="alert">{campaignFieldError.message}</p> : null}
            <p id="campaign-body-length" className={contentIssue?.field === "body" ? styles.fieldError : styles.help}>
              {campaignDraft.channel === "ALIMTALK" ? `원문 ${bodyMeasure.characters.toLocaleString("ko-KR")}자 · 알림톡 최대 1,000자` : `${bodyMeasure.characters.toLocaleString("ko-KR")}자 · 한글 45자(영문 90자)까지는 단문 SMS, 넘으면 장문 LMS(한글 약 1,000자까지)`}
              {bodyMeasure.personalized ? " · 개인화 후 길이와 문자 유형은 수신자별로 확인합니다." : campaignDraft.channel === "SMS" ? ` · 지금은 ${bodyMeasure.bytes <= 90 ? "단문 SMS" : "장문 LMS"}로 보냅니다` : ""}
            </p>
            {state.kind === "ready" && state.integrations.provider === "solapi" && !campaignDraft.simulate && (campaignDraft.channel !== "ALIMTALK" || campaignDraft.smsFallback) ? <p className={styles.help}>문자로 보낼 수 없는 일부 이모지·제어문자를 확인합니다. 개인화 후 내용과 예약 시점의 수신자 정보도 발송 전에 다시 확인합니다. 다른 문자까지 모두 전달된다는 보장은 아닙니다.</p> : null}
            {charsetIssue && !campaignFieldError ? <p className={styles.fieldError} role="status">{charsetIssue.message}</p> : null}
            {eventNameCharsetIssue ? <p className={styles.fieldError} role="note">현재 행사명에 문자로 보낼 수 없는 글자가 있습니다. 행사 설정에서 이름을 확인하거나 행사명 삽입을 지워 주세요. 최종 내용은 발송 전에 다시 확인합니다.</p> : null}
            {charsetCandidateIds.size ? <p className={styles.fieldError} role="note">현재 화면 기준으로 선택한 참가자 {charsetCandidateIds.size}명의 이름에 문자로 보낼 수 없는 글자가 있습니다. 발송 전 서버에서 다시 확인합니다. {" "}<ProductButton type="button" className={styles.textButton} variant="ghost" onClick={() => { setShowSelectedOnly(false); setCharsetCandidatesOnly(true); jumpToRecipientFilter(); window.setTimeout(() => document.getElementById("recipient-charset-reset")?.focus(), 0); }}>이름 확인이 필요한 참가자 보기</ProductButton></p> : null}
            {campaignDraft.channel !== "ALIMTALK" ? <div className={styles.personalizationTools} role="group" aria-label="개인화 정보 넣기">
              <span>개인화 정보</span>
              {["이름", "행사명", "행사일", "티켓링크", "럭키번호"].map(name => {
                const label = name === "티켓링크" ? "티켓 링크" : name === "럭키번호" ? "럭키 번호" : name;
                return <ProductButton key={name} type="button" variant="ghost" aria-label={`${label} 넣기`} disabled={messagesLocked} onClick={() => insertPersonalization(name)}>{label}</ProductButton>;
              })}
            </div> : null}
            <p className={styles.help} id="campaign-variables" hidden={campaignDraft.channel === "ALIMTALK"}>
              {campaignDraft.channel === "ALIMTALK" ? "선택한 템플릿 문구를 그대로 쓰고 개인화 정보만 자동으로 바뀝니다. 문구를 바꾸려면 템플릿 관리에서 승인 내용과 맞추거나 문자로 바꾸세요." : "받는 사람마다 이름 등이 자동으로 바뀝니다."}
              {campaignDraft.body.includes("{{럭키번호}}") ? <> 럭키 번호는 추첨·투표에서 먼저 발급해야 합니다. <ProductLink className={styles.guideAction} variant="ghost" href={`/console/events/${encodeURIComponent(eventId)}/draws`}>추첨·투표 열기 <ArrowRightIcon /></ProductLink></> : null}
            </p>
          </div>
        </div>
      </>
    );
  }
  function composeScheduleFields() {
    return (
      <>
        <fieldset id="campaign-schedule" data-compose-delivery="campaign-delivery" className={styles.stepSection} disabled={messagesLocked || compositionPending}>
          <legend className={styles.sectionTitle}>발송 시점</legend>
          <OptionCards
            id="campaign-schedule-choice"
            legend="보내는 시점"
            value={effectiveScheduleChoice}
            options={scheduleCards}
            columns={3}
            disabled={messagesLocked}
            onChange={(value) => chooseSchedule(value === "EVENT" ? (eventDateKnown ? "EVENT" : "DATE") : value === "DATE" ? "DATE" : "NOW")}
          />
          {effectiveScheduleChoice === "EVENT" ? <div className={styles.eventOffsetRow}>
            <div>
              <label htmlFor="campaign-event-offset">행사 기준</label>
              <select id="campaign-event-offset" value={eventOffset.days} onChange={(event) => changeEventOffset({ ...eventOffset, days: Number(event.target.value) })}>
                {EVENT_OFFSET_CHOICES.map(choice => <option key={choice.days} value={choice.days}>{choice.label}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="campaign-event-time">시각 (한국 시간)</label>
              <input id="campaign-event-time" type="time" step={60} value={eventOffset.time} onChange={(event) => { if (/^([01]\d|2[0-3]):[0-5]\d$/.test(event.target.value)) changeEventOffset({ ...eventOffset, time: event.target.value }); }} />
            </div>
            <p className={styles.eventOffsetResult} id="campaign-event-result" aria-live="polite">{campaignDraft.scheduled ? `→ ${formatScheduledInput(campaignDraft.scheduled)}` : "행사일을 확인할 수 없습니다."}</p>
            <p className={styles.help}>행사 날짜가 바뀌면 이 예약도 같은 기준으로 함께 옮겨집니다. 옮긴 시각이 이미 지났다면 발송하지 않고 예약을 취소합니다.</p>
          </div> : null}
          {effectiveScheduleChoice === "DATE" ? <div className={styles.dateField}>
            <label htmlFor="campaign-scheduled">예약 시각 (한국 시간)</label>
            <input
              id="campaign-scheduled"
              ref={scheduleInputRef}
              type="datetime-local"
              step={60}
              value={campaignDraft.scheduled}
              aria-invalid={campaignFieldError?.field === "scheduled"}
              aria-describedby={campaignFieldError?.field === "scheduled" ? "campaign-scheduled-error campaign-scheduled-help" : "campaign-scheduled-help"}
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
                  setCampaignFieldError({ field: "scheduled", message: "예약 날짜와 시간을 모두 입력하거나 지워 주세요." });
                }
              }}
            />
            <p className={styles.help} id="campaign-scheduled-help">
              {!campaignDraft.scheduled
                ? "한국 시간 기준입니다. 시각을 입력하지 않으면 즉시 처리합니다."
                : campaignDraft.simulate
                ? "한국 시간 기준입니다. 모의 예약은 시각 이후 직접 실행하며, 실행해도 수신자에게 전달되지 않습니다."
                : "한국 시간 기준입니다."}
            </p>
          </div> : null}
          {scheduledDraft && !simulateDraft && !scheduleBadInput ? (
            <div className={styles.execution} id="campaign-schedule-mode" role="group" aria-label="예약 실행 방식" data-mode={campaignDraft.scheduleMode} data-ready={campaignDraft.scheduleMode === "AUTO" && serverCanAuto ? "true" : undefined}>
              <p role="note">
                {campaignDraft.scheduleMode === "AUTO"
                  ? serverCanAuto
                    ? `→ ${formatScheduledInput(campaignDraft.scheduled)}에 자동으로 나갑니다.`
                    : `→ ${formatScheduledInput(campaignDraft.scheduled)} 예약. 이 서버는 지금 자동 발송이 꺼져 있어, 켜지기 전에는 나가지 않습니다.`
                  : `→ ${formatScheduledInput(campaignDraft.scheduled)} 이후, 발송 기록에서 ‘발송 실행’을 눌러야 나갑니다.${serverCanAuto ? "" : " 이 서버는 자동 발송이 꺼져 있습니다."}`}
              </p>
              {campaignDraft.scheduleMode !== "AUTO" && !(state.kind === "ready" && state.integrations.connected) ? (
                <small className={styles.stepReason} id="campaign-auto-blocked-reason">발송 연결이 없어 자동 발송은 쓸 수 없습니다.</small>
              ) : (
                <ProductButton type="button" variant="ghost" className={styles.textButton} onClick={() => chooseScheduleMode(campaignDraft.scheduleMode === "AUTO" ? "MANUAL" : "AUTO")}>
                  {campaignDraft.scheduleMode === "AUTO" ? "직접 실행으로 바꾸기" : "자동 발송으로 바꾸기"}
                </ProductButton>
              )}
            </div>
          ) : null}
          {scheduledDraft && simulateDraft && effectiveScheduleChoice !== "DATE" ? <p className={styles.help} role="note">모의 예약은 시각 이후 직접 실행하며, 실행해도 수신자에게 전달되지 않습니다.</p> : null}
          {campaignFieldError?.field === "scheduled" ? <p className={styles.fieldError} id="campaign-scheduled-error" role="alert">{campaignFieldError.message}</p> : null}
        </fieldset>

        <div className={styles.recordName}>
          <p>기록 이름 <strong>{campaignDraft.title.trim() || autoTitlePreview}</strong></p>
          <ProductButton type="button" variant="ghost" id="campaign-title-edit" aria-expanded={titleOpen} aria-controls="campaign-title-field" onClick={() => setTitleOpen((open) => !open)}>{titleOpen ? "닫기" : "바꾸기"}</ProductButton>
          <div id="campaign-title-field" hidden={!titleOpen}>
            <label className="sr-only" htmlFor="campaign-title">기록 이름</label>
            <input
              id="campaign-title"
              maxLength={100}
              value={campaignDraft.title}
              placeholder={autoTitlePreview}
              aria-invalid={campaignFieldError?.field === "title"}
              aria-describedby={campaignFieldError?.field === "title" ? "campaign-title-help campaign-title-error" : "campaign-title-help"}
              onChange={(event) => setCampaignDraft({ ...campaignDraft, title: event.target.value })}
            />
            <p className={styles.help} id="campaign-title-help">비워 두면 자동 이름을 씁니다. 장문·사진 문자에는 앞부분이 제목으로 표시됩니다.</p>
            {campaignFieldError?.field === "title" ? <p className={styles.fieldError} id="campaign-title-error" role="alert">{campaignFieldError.message}</p> : null}
          </div>
        </div>
        <div className={styles.stepSection}><label className={styles.simulateOption}>
          <input
            type="checkbox"
            checked={campaignDraft.simulate}
            disabled={newOrgSimOnly}
            title={newOrgSimOnly ? "새 조직에는 발송 수단이 없으므로 모의 기록만 가능합니다. 발송이 연결되면 이 선택은 기본으로 꺼집니다." : undefined}
            onChange={(event) => { simulateTouchedRef.current = true; setCampaignDraft({ ...campaignDraft, simulate: event.target.checked, scheduleMode: event.target.checked ? "MANUAL" : campaignDraft.scheduleMode }); }}
          />
          <span><strong>모의 발송으로 기록</strong><small>{newOrgSimOnly ? "새 조직은 미연동이라 모의 기록만 가능합니다. 발송이 연결되면 이 선택은 기본으로 꺼지고, 실제 발송은 확인 창에서 한 번 더 확인합니다." : !(state.kind === "ready" && state.integrations.connected) ? "발송이 연결되지 않아 기본으로 켜져 있습니다. 끄면 즉시 실제 발송은 할 수 없고 예약 등록만 할 수 있습니다." : "실제 수신자에게 전달되지 않습니다."}</small></span>
        </label></div>
      </>
    );
  }

  // 3단계의 최종 버튼. 체크는 `reviewAcknowledged`(지금 검토가 최신이고 같은 검토를 체크했는가)에서만 나오므로 본문·대상·예약·첨부가
  // 바뀌면 자동으로 풀리고, 요청은 기존 executeCampaignCreate(같은 id·영수증·복구 경로) 하나뿐이다.
  function confirmSend() {
    if (!sendPending || !reviewIsCurrent || !reviewAcknowledged || compositionPending) return;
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
    setAckedPending(null);
    void executeCampaignCreate(pending);
  }

  // 수신자별 미리보기 ‹ i/N ›: 화면에 있는 이름만 바꿔 넣고, 티켓 링크·럭키 번호는 자리 표시로 둔다(이 화면에는 실제 티켓 토큰이 오지 않는다).
  function renderPreview(draft: CampaignDraft, templateId: string, people: Participant[]) {
    if (state.kind !== "ready") return null;
    const needsTemplate = draft.channel === "ALIMTALK" && !approvedAlimtalkTemplates.some((template) => template.id === templateId);
    const at = people.length ? Math.min(previewIndex, people.length - 1) : 0;
    const person = people[at];
    return (
      <aside className={styles.previewPane} aria-labelledby="message-preview-heading">
        <div className={styles.previewHead}>
          <h3 id="message-preview-heading">수신자 미리보기</h3>
          {people.length > 0 ? (
            <div className={styles.previewPager} role="group" aria-label="수신자 넘기기">
              <button type="button" id="message-preview-prev" aria-label="이전 수신자" disabled={at <= 0} onClick={() => setPreviewIndex(at - 1)}>‹</button>
              <span id="message-preview-position" role="status">{at + 1}/{people.length}</span>
              <button type="button" id="message-preview-next" aria-label="다음 수신자" disabled={at >= people.length - 1} onClick={() => setPreviewIndex(at + 1)}>›</button>
            </div>
          ) : null}
        </div>
        <div className={styles.phone} data-channel={draft.channel}>
          <div className={styles.phoneBar} aria-hidden="true"><span>{draft.scheduled ? "예약" : "지금"}</span><span>●●● ▮</span></div>
          {draft.channel === "ALIMTALK" ? <div className={styles.kakaoExampleHeader}>{needsTemplate ? "카카오 알림톡" : "카카오 알림톡 도착 예시"}</div> : <div className={styles.phoneWho}>{state.integrations.connected && state.integrations.sender ? <b>{state.integrations.sender}</b> : null}<span>문자 메시지</span></div>}
          <div className={styles.thread}>
            <small>{draft.scheduled ? formatWhenShort(draft.scheduled) || "예약" : "받는 즉시"}</small>
            {draft.channel === "MMS" && draft.imageFileId ? <div className={styles.attachmentPreview}>
              <img key={`${draft.imageFileId}-${imagePreviewRevision}`} hidden={imagePreviewFailed} src={`/api/events/${encodeURIComponent(eventId)}/files/${encodeURIComponent(draft.imageFileId)}?preview=${imagePreviewRevision}`} alt={`첨부 사진: ${draft.imageName || "사진 1장"}`} onError={() => setImagePreviewFailed(true)} onLoad={() => setImagePreviewFailed(false)} />
              {imagePreviewFailed ? <p className={styles.help}>첨부 사진 미리보기를 불러오지 못했습니다. <ProductButton type="button" className={styles.textButton} variant="ghost" onClick={() => { setImagePreviewFailed(false); setImagePreviewRevision(value => value + 1); }}>사진 다시 보기</ProductButton></p> : null}
            </div> : null}
            <p className={`${styles.bubble} ${draft.channel === "ALIMTALK" ? styles.kakaoBubble : ""}`} id="message-draft-preview">
              {needsTemplate ? <span className={styles.bubbleEmpty}>승인된 알림톡 템플릿을 고르면 받는 사람 화면 예시가 보입니다.</span>
                : draft.body ? previewMessageParts(draft.body, state.eventName, state.eventDate, person?.name) : <span className={styles.bubbleEmpty}>내용을 쓰면 받는 사람 화면에 이렇게 보입니다.</span>}
            </p>
          </div>
        </div>
        <p className={styles.previewCaption} id="message-preview-person">{person ? `${person.name}${person.company ? ` · ${person.company}` : ""} · ${maskPhone(person.phone)}` : "수신자를 고르면 그 사람의 이름으로 보입니다."}</p>
        <p className={styles.help}>{authoringTypeLabel(draft.channel)} · 이름은 고른 수신자의 값이고 티켓 링크·번호는 자리 표시입니다. 개인화 후 길이와 문자 유형은 발송 전에 다시 확인합니다.</p>
      </aside>
    );
  }

  // 「발송 내역」 and 「예약 발송」 are two panels over one list of records. Only the shown panel fills itself, so no row id exists twice.
  const renderHistory = (view: "history" | "scheduled") => (
          <ConsoleSection
            headingId={view === "history" ? "history-heading" : "scheduled-heading"}
            title={view === "history" ? "발송 내역" : "예약 발송"}
            className={`${styles.historySection} ${styles.bareHead}`}
          >
            {view === historyView ? (<>
            {archived && campaignNotice ? <p className={styles.help} role="status">{campaignNotice.message}</p> : null}
            {view === "history" && state.campaigns.length === 0 && !attentionOnly ? (
              <div className={styles.firstMessage}>
                <strong>아직 발송 기록이 없습니다</strong>
                <p>{messagesLocked ? "등록된 발송 기록은 이곳에서 확인합니다." : "메시지를 작성하고 수신자를 선택하면 발송 전에 내용을 확인할 수 있습니다."}</p>
              </div>
            ) : (<>
            {view === "history" ? <CountTabs
              className={styles.historyTabs}
              ariaLabel="발송 빠른 필터"
              value={attentionOnly ? "attention" : historyStatus === "ALL" ? "all" : null}
              onChange={(key) => {
                if (key === "all") {
                  setAttentionOnly(false);
                  setHistoryStatus("ALL"); setHistoryQuery(""); setHistoryLimit(10);
                } else {
                  setAttentionOnly((current) => !current);
                  setHistoryStatus("ALL"); setHistoryQuery(""); setHistoryLimit(10); setHistoryOpen(true);
                }
              }}
              items={[
                { key: "all", label: "전체", count: state.campaigns.length, srLabel: `전체 발송 ${state.campaigns.length}건` },
                { key: "attention", label: "확인 필요", count: attentionCampaigns.length, tone: "wait", srLabel: `확인 필요한 발송 ${attentionCampaigns.length}건` },
              ]}
            /> : null}
            <div className={styles.historyFilters}>
              <label><span className="sr-only">발송 제목 검색</span><input id="message-history-search" type="search" placeholder="발송 제목 검색" value={historyQuery} onChange={(event) => { setHistoryQuery(event.target.value); setHistoryLimit(10); }} /></label>
              {view === "history" ? <label><span className="sr-only">발송 상태</span><select id="message-history-status" value={historyStatus} onChange={(event) => { setHistoryStatus(event.target.value); setHistoryLimit(10); }}>
                <option value="ALL">모든 상태</option>
                {["SCHEDULED", "NEEDS_CONNECTION", "SENDING", "ACCEPTED", "PARTIAL", "FAILED", "SENT", "SIMULATED", "CANCELLED"].map((status) => <option key={status} value={status}>{messageStatusLabel(status)}</option>)}
              </select></label> : null}
              <span role="status">{historyQuery || (view === "history" && historyStatus !== "ALL") ? `검색 결과 ${visibleCampaigns.length}건 · 전체 ${historyScope.length}건` : view === "scheduled" ? `예약 ${historyScope.length}건` : `총 ${historyScope.length}건`}</span>
            </div>
            <details className={styles.historyDetails} open={historyOpen} onToggle={(event) => setHistoryOpen((event.target as HTMLDetailsElement).open)}>
              <summary>
                {historyOpen ? "기록 목록 접기" : `기록 목록 펼치기 (${visibleCampaigns.length}건)`}
              </summary>
            {(view === "scheduled" || !attentionOnly) && manualOverdueCampaigns.length ? (
              <ConsoleNotice tone="warning" role="status" roleOn="body" id="message-overdue-alert"
                action={{ label: "확인 필요한 발송 보기", onClick: () => { setAttentionOnly(true); setHistoryStatus("ALL"); setHistoryQuery(""); setHistoryLimit(10); setHistoryView("history"); requestConsoleTask("history-heading"); } }}>
                예약 시각이 지났지만 아직 실행하지 않은 발송이 {manualOverdueCampaigns.length}건 있습니다. 기록에서 ‘발송 실행’을 눌러야 보내집니다.
              </ConsoleNotice>
            ) : null}
            {view === "history" && attentionOnly ? (
              <ConsoleNotice tone="warning" role="status" roleOn="body" className={styles.attentionFilter}
                action={{ label: "전체 발송 내역 보기", onClick: () => { setAttentionOnly(false); setHistoryStatus("ALL"); setHistoryQuery(""); } }}>
                발송 확인이 필요한 발송만 보고 있습니다 · {visibleCampaigns.length}건{overdueCampaigns.length ? ` · 실행 시점 지난 예약 ${overdueCampaigns.length}건 포함` : ""}
              </ConsoleNotice>
            ) : null}
            {visibleCampaigns.length ? (
              <>
              <div className={styles.historyScroll}>
              <table role="table" className={styles.historyTable}>
                <caption className="sr-only">발송 기록 비교. 제목, 채널, 대상, 요청·예약 시각, 상태와 작업.</caption>
                <thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col">발송 제목</th><th role="columnheader" scope="col">채널</th><th role="columnheader" scope="col">대상</th><th role="columnheader" scope="col">요청·예약</th><th role="columnheader" scope="col">상태</th><th role="columnheader" scope="col">작업</th></tr></thead>
                <tbody role="rowgroup" ref={historyListRef}>
                {shownCampaigns.map((campaign) => {
                  const due = hasValidScheduledInstant(campaign.scheduled) && Date.parse(campaign.scheduled) <= nowMs;
                  const overdue = campaign.status === "SCHEDULED" && isOverdue(campaign, nowMs);
                  const blocked = blockedById.get(campaign.id);
                  const recipientChanged = blocked?.reason === "RECIPIENT_CHANGED";
                  const charsetBlocked = blocked?.reason === "SMS_CHARSET_UNSUPPORTED" || blocked?.reason === "SMS_CHARSET_REVIEW_UNAVAILABLE" || campaign.smsTextProblemCount > 0 || campaign.smsTextProblemUnknown;
                  const resultMatchUnconfirmed = campaign.deliveries.some(delivery => delivery.resultMatchUnconfirmed);
                  const reloadable = canReloadCampaign(campaign);
                  const invalidSchedule = (campaign.status === "SCHEDULED" || Boolean(campaign.scheduled)) && !hasValidScheduledInstant(campaign.scheduled);
                  const canSync = !campaign.genericTransport && (campaign.status === "SENDING" || campaign.status === "PARTIAL");
                  const canCancel = campaign.status === "SCHEDULED" || campaign.status === "NEEDS_CONNECTION";
                  const retryAmbiguous = ambiguousRetryIds.includes(campaign.id);
                  const canRetry = retryAmbiguous ? campaign.status !== "SCHEDULED" : campaign.status === "NEEDS_CONNECTION" && !invalidSchedule;
                  const canExecute = campaign.status === "SCHEDULED" && (due || retryAmbiguous);
                  const syncAmbiguous = ambiguousSyncIds.includes(campaign.id);
                  const cancelAmbiguous = ambiguousCancelIds.includes(campaign.id);
                  const detailOpen = expandedCampaignId === campaign.id || historyPending?.id === campaign.id || reloadPending?.id === campaign.id;
                  return (
                    <Fragment key={campaign.id}>
                    <tr role="row" id={`campaign-${campaign.id}`} tabIndex={-1} data-history-row>
                          <td role="cell" className={styles.historyIdentity}><h3>{campaign.title}</h3>
                            {campaign.simulate && !["SIMULATED", "SCHEDULED"].includes(campaign.status) ? <small>모의 · 실제 전달 없음</small> : null}
                          </td>
                          <td role="cell" className={styles.historyChannel} data-history-channel><span className={styles.mobileCellLabel}>채널 </span><span className={styles.channelChip}><MessageIcon />{channelLabel(campaign.channel)}</span></td>
                          <td role="cell" className={styles.historyCount} data-history-count><span className={styles.mobileCellLabel}>대상 </span><span className={styles.countChip}><UsersIcon />{campaign.recipientIds.length}명</span></td>
                          <td role="cell" className={styles.historyTime} data-history-time><span><span className={styles.mobileCellLabel}>요청 </span><time dateTime={campaign.at || undefined}>{formatDate(campaign.at)}</time></span>
                            {campaign.scheduled || campaign.status === "SCHEDULED" ? <small>예약 {formatSavedSchedule(campaign.scheduled)}</small> : null}
                          </td>
                          <td role="cell" className={styles.historyStatus} data-history-status>
                            <StatusPill tone={resultMatchUnconfirmed ? "wait" : statusTone(campaign.status)}>
                              {campaign.submissionUnconfirmed ? "공급사 접수 미확인" : resultMatchUnconfirmed ? "수신자 결과 확인 필요" : campaign.status === "SENT" && campaign.providerKind !== "solapi" ? "발송 기록 · 전달 근거 미확인" : messageStatusLabel(campaign.status)}
                            </StatusPill>
                            {overdue ? (
                              <StatusPill tone="wait">{campaign.simulate ? "실행 시점 지남·수동 실행 필요" : "실행 시점 지남·상태 확인"}</StatusPill>
                            ) : null}
                            {campaign.status === "SCHEDULED" && campaign.simulate ? (
                              <><StatusPill tone="neutral">모의 예약·전달 없음</StatusPill><StatusPill tone="neutral">직접 실행 필요</StatusPill></>
                            ) : null}
                            {campaign.status === "SCHEDULED" && !campaign.simulate && campaign.scheduleMode !== "AUTO" && !overdue ? (
                              <StatusPill tone="neutral">예약됨 · 직접 실행 필요</StatusPill>
                            ) : null}
                            {["SCHEDULED", "NEEDS_CONNECTION"].includes(campaign.status) && invalidSchedule ? (
                              <StatusPill tone="wait">예약 시각 확인 필요</StatusPill>
                            ) : null}
                            {blocked ? <span id={`campaign-blocked-${campaign.id}`}><StatusPill tone="wait">{recipientChanged ? "수신자 변경 · 발송 보류" : "실행 전 확인 필요"}</StatusPill></span> : null}
                            {!campaign.simulate && ["SCHEDULED", "NEEDS_CONNECTION"].includes(campaign.status) && !campaign.recipientRoutingReviewed && !blocked ? <StatusPill tone="wait">참가 상태·그룹 직접 확인</StatusPill> : null}
                            {campaign.status === "SENDING" && campaign.recipientChangeCount > 0 ? <StatusPill tone="wait">수신자 변경 · 재제출 중단</StatusPill> : null}
                            {retryAmbiguous || syncAmbiguous || cancelAmbiguous ? <StatusPill tone="wait">이전 작업 처리 확인 필요</StatusPill> : null}
                          </td>
                          <td role="cell" className={styles.historyActionCell}><div className={styles.campaignActions}>
                            {canExecute ? (
                              <ProductButton type="button" variant="secondary" disabled={busyAction !== null || messagesLocked || otherHistoryReceipt || syncAmbiguous || cancelAmbiguous || (Boolean(blocked) && !retryAmbiguous)} aria-describedby={blocked ? `campaign-blocked-${campaign.id}` : undefined} title={messagesLocked ? messagesLockReason : blocked && !retryAmbiguous ? "상세에서 사유를 확인하고 해결한 뒤 상태를 새로고침하세요." : undefined} onClick={() => { setReloadPending(null); setHistoryPending({ id: campaign.id, kind: "execute" }); }}>
                                {busyAction === `retry:${campaign.id}` ? "실행 중…" : retryAmbiguous ? "같은 요청 다시 시도" : "발송 실행"}
                              </ProductButton>
                            ) : null}
                            {canRetry ? (
                              <ProductButton type="button" variant="secondary" disabled={busyAction !== null || messagesLocked || otherHistoryReceipt || syncAmbiguous || cancelAmbiguous || ((Boolean(blocked) || charsetBlocked) && !retryAmbiguous)} aria-describedby={blocked ? `campaign-blocked-${campaign.id}` : undefined} title={messagesLocked ? messagesLockReason : blocked && !retryAmbiguous ? "상세에서 사유를 확인하고 해결한 뒤 상태를 새로고침하세요." : undefined} onClick={() => { setReloadPending(null); setHistoryPending({ id: campaign.id, kind: "retry" }); }}>
                                {busyAction === `retry:${campaign.id}` ? "재시도 중…" : retryAmbiguous ? "같은 요청 다시 시도" : "재시도"}
                              </ProductButton>
                            ) : null}
                            {canSync ? (
                              <ProductButton type="button" variant="ghost" disabled={busyAction !== null || messagesLocked || otherHistoryReceipt || retryAmbiguous || cancelAmbiguous} title={messagesLocked ? messagesLockReason : undefined} onClick={() => void syncCampaign(campaign)}>
                                {busyAction === `sync:${campaign.id}` ? "확인 중…" : syncAmbiguous ? "같은 요청 다시 확인" : "발송 결과 확인"}
                              </ProductButton>
                            ) : null}
                            {canCancel ? (
                              <ProductButton type="button" variant="destructive" disabled={busyAction !== null || messagesLocked || otherHistoryReceipt || retryAmbiguous || syncAmbiguous || (blocked?.reason === "AUDIT_UNAVAILABLE" && !cancelAmbiguous)} title={messagesLocked ? messagesLockReason : blocked?.reason === "AUDIT_UNAVAILABLE" && !cancelAmbiguous ? "행사 활동 기록을 확인한 뒤 취소할 수 있습니다." : undefined} aria-describedby={blocked?.reason === "AUDIT_UNAVAILABLE" ? `campaign-blocked-${campaign.id}` : undefined} onClick={() => { setReloadPending(null); setHistoryPending({ id: campaign.id, kind: "cancel" }); }}>
                                {busyAction === `cancel:${campaign.id}` ? "취소 중…" : cancelAmbiguous ? "같은 요청 다시 시도" : campaign.status === "SCHEDULED" ? "예약 취소" : "발송 취소"}
                              </ProductButton>
                            ) : null}
                            {reloadable ? <ProductButton type="button" variant="secondary" disabled={busyAction !== null || uploadingImage || messagesLocked || !state.canManage || otherHistoryReceipt || otherCreateReceipt || uncertainMmsUpload} title={messagesLocked ? messagesLockReason : undefined} onClick={() => requestFailedReload(campaign)}>내용·대상 불러오기</ProductButton> : null}
                            <ProductButton type="button" variant="secondary" aria-label={`${campaign.title} ${detailOpen ? "상세 닫기" : "상세"}`} aria-expanded={detailOpen} aria-controls={`campaign-detail-${campaign.id}`} onClick={() => {
                              setHistoryPending(null); setReloadPending(null);
                              setExpandedCampaignId(expandedCampaignId === campaign.id ? null : campaign.id);
                            }}>{detailOpen ? "상세 닫기" : "상세"}</ProductButton>
                          </div>
                          </td>
                    </tr>
                    <tr role="row" id={`campaign-detail-${campaign.id}`} hidden={!detailOpen} className={styles.historyDetailRow}>
                      <td role="cell" colSpan={6}><div className={styles.campaignCard}>
                        {historyPending?.id === campaign.id ? (
                          <ConsoleConfirm
                            summary={confirmLines(
                              historyPending.kind === "cancel"
                                ? cancelSummary(campaign)
                                : retryAmbiguous ? "이전과 같은 요청을 다시 확인할까요?\n\n원래 요청이 처리되지 않았다면 발송이 시작될 수 있습니다. 이전 요청의 식별자와 대상을 그대로 사용합니다."
                                  : retrySummary(campaign, historyPending.kind)
                            )}
                            confirmLabel={
                              historyPending.kind === "cancel"
                                ? campaign.status === "SCHEDULED" ? "예약 취소하기" : "발송 요청 취소하기"
                                : historyPending.kind === "execute"
                                  ? "실행하기"
                                  : "재시도하기"
                            }
                            cancelLabel={historyPending.kind === "cancel" ? "유지" : undefined}
                            busy={busyAction === `retry:${campaign.id}` || busyAction === `cancel:${campaign.id}`}
                            onConfirm={() => {
                              const pending = historyPending;
                              setHistoryPending(null);
                              if (pending.kind === "cancel") void executeCancel(campaign);
                              else void executeRetry(campaign, pending.kind);
                            }}
                            onCancel={() => setHistoryPending(null)}
                          />
                        ) : null}
                        <dl className={styles.campaignMeta}>
                          <div><dt>채널</dt><dd>{channelLabel(campaign.channel)}</dd></div>
                          {campaign.imageName ? <div><dt>첨부 이미지</dt><dd>{campaign.imageName}</dd></div> : null}
                          <div><dt>대상</dt><dd>{campaign.recipientIds.length}명</dd></div>
                          <div><dt>요청 시각</dt><dd>{formatDate(campaign.at)}</dd></div>
                          {campaign.scheduled || campaign.status === "SCHEDULED" ? <div><dt>예약 시각</dt><dd>{formatSavedSchedule(campaign.scheduled)}</dd></div> : null}
                          {campaign.scheduleAnchor ? <div><dt>예약 기준</dt><dd>{eventOffsetLabel(campaign.scheduleAnchor)} · 행사 날짜가 바뀌면 함께 이동</dd></div> : null}
                          {campaign.scheduled ? <div><dt>예약 실행</dt><dd>{campaign.scheduleMode === "AUTO" && !campaign.simulate ? "자동 실행" : "수동 실행"}</dd></div> : null}
                          <div><dt>시도</dt><dd>{campaign.attempts}회</dd></div>
                        </dl>
                        {campaign.scheduleFollow === "MOVED" ? <p className={styles.campaignHint} role="note">행사 날짜가 바뀌어 예약 시각을 함께 옮겼습니다. 위 예약 시각을 확인하세요.</p> : null}
                        {campaign.scheduleFollow === "CANCELLED_PAST" && campaign.status === "CANCELLED" ? <p className={styles.campaignHint} role="note">행사 날짜가 바뀌어 새 예약 시각이 이미 지났기 때문에 발송하지 않고 취소했습니다. 필요하면 새로 예약하세요.</p> : null}
                        {!campaign.simulate && ["SCHEDULED", "NEEDS_CONNECTION"].includes(campaign.status) && !campaign.recipientRoutingReviewed && !blocked ? <p className={styles.campaignHint} role="note">이전 발송 요청은 예약 당시의 참가 상태와 그룹을 확인할 수 없어 변경 여부를 자동으로 비교하지 않습니다. {campaign.status === "SCHEDULED" && campaign.scheduleMode === "AUTO" ? "자동 실행 시에도 이 비교 없이 발송될 수 있으므로 참가자 명단을 확인하세요." : "발송 실행 전에 참가자 명단을 직접 확인하세요."} <ProductLink variant="secondary" href={`/console/events/${encodeURIComponent(eventId)}/participants`}>참가자 명단 보기</ProductLink></p> : null}
                        {campaign.genericTransport && campaign.genericSubmissionUnconfirmed && campaign.genericAttemptActive !== false ? <p className={styles.campaignHint} role="note">이전 발송 작업이 끝났는지 확인할 수 없어 수동 기록을 잠갔습니다. 공급사 내역과 서버 운영 상태를 확인하세요.</p> : null}
                        {!campaign.genericTransport && campaign.providerKind !== "solapi" && campaign.deliveries.some(delivery => delivery.status === "SENT") ? <p className={styles.campaignHint} role="note">이전 기록의 발송 연결과 전달 근거를 확인할 수 없습니다. 공급사 내역을 확인하세요.</p> : null}
                        {["SENDING", "ACCEPTED", "SENT", "PARTIAL", "FAILED"].includes(campaign.status) && campaign.deliveries.length ? (
                          <p className={styles.campaignHint}>
                            {!campaign.genericTransport && campaign.acceptedCount !== null ? `공급사 접수 ${campaign.acceptedCount}명 · ` : ""}
                            {campaign.genericTransport ? `공급사 접수 ${campaign.deliveries.filter(delivery => delivery.status === "ACCEPTED").length}명 · 미접수 ${campaign.deliveries.filter(delivery => delivery.status === "FAILED").length}명 · 접수 미확인 ${campaign.deliveries.filter(delivery => delivery.status === "SENDING").length}명.` : `${campaign.providerKind === "solapi" ? "전달 확인" : "전달 근거 미확인"} ${campaign.deliveries.filter(delivery => delivery.status === "SENT").length}명 · 실패 ${campaign.deliveries.filter(delivery => delivery.status === "FAILED").length}명 · 확인 중 ${campaign.deliveries.filter(delivery => delivery.status !== "SENT" && delivery.status !== "FAILED").length}명.`}
                            {campaign.genericTransport ? " 이 연결에서는 실제 단말 전달을 조회하지 않습니다." : ""}
                            {campaign.submissionUnconfirmed
                              ? campaign.genericTransport ? " 공급사 접수 여부는 직접 확인해야 합니다. 중복 발송하지 마세요." : " 공급사 응답을 확인하지 못했습니다. 발송 결과 확인은 접수 내역만 다시 조회합니다."
                              : resultMatchUnconfirmed ? " 공급사 내역과 명단의 연락처를 확인하세요."
                              : campaign.status === "SENDING" ? " 공급사 접수는 최종 전달과 다릅니다. 발송 결과 확인으로 다시 조회하세요." : null}
                          </p>
                        ) : null}
                        {campaign.status === "NEEDS_CONNECTION" && !invalidSchedule ? (
                          <p className={styles.campaignHint}>공급사 연결 전입니다. 재시도해도 연결되지 않으면 실제로 전송되지 않습니다.</p>
                        ) : null}
                        {campaign.status === "SENDING" && campaign.recipientChangeCount > 0 ? (
                          <p className={styles.campaignHint}>수신자 변경으로 재제출을 중단했습니다. 이전 요청의 접수 여부는 발송 공급사에서 확인하세요.</p>
                        ) : null}
                        {(campaign.ticketLinkProblemCount > 0 || campaign.ticketLinkProblemUnknown) && ["SENDING", "FAILED"].includes(campaign.status) ? <p className={styles.campaignHint} role="note">
                          {campaign.ticketLinkProblemUnknown ? "수신자와 티켓 상태를 확인할 수 없어" : `사용할 수 없는 티켓이 ${campaign.ticketLinkProblemCount}명 있어`}
                          {campaign.status === "SENDING" ? " 추가 재제출을 중단했습니다. 이전 요청은 접수됐을 수 있으므로 발송 공급사에서 확인하세요." : " 발송하지 않았습니다. 티켓을 확인한 뒤 새 발송을 검토하세요."}{" "}
                          <ProductLink variant="secondary" href={`/console/events/${encodeURIComponent(eventId)}/participants?ticket=review`}>티켓 확인이 필요한 참가자 보기</ProductLink>
                        </p> : null}
                        {campaign.alimtalkUnsupported ? <p className={styles.campaignHint} role="note">현재 발송 연결은 승인된 알림톡 템플릿을 지원하지 않아 발송하지 않았습니다. 알림톡을 지원하는 발송 연결을 확인하세요.</p> : null}
                        {campaign.mmsUnsupported ? <p className={styles.campaignHint} role="note">현재 발송 연결은 사진 문자를 지원하지 않아 발송하지 않았습니다. 사진 문자 발송이 가능한 연결을 확인하세요.</p> : null}
                        {campaign.personalizedTextTooLongCount > 0 ? <p className={styles.campaignHint} role="note">수신자 {campaign.personalizedTextTooLongCount}명의 개인화된 문자 내용이 발송 한도를 넘어 전송하지 않았습니다. 내용을 줄인 뒤 다시 검토하세요.</p> : null}
                        {campaign.smsTextProblemCount > 0 || campaign.smsTextProblemUnknown ? <p className={styles.campaignHint} role="note">{campaign.smsTextProblemUnknown ? "수신자별 문자 내용을 확인할 수 없어 발송을 보류했습니다." : `수신자 ${campaign.smsTextProblemCount}명의 문자에 지원하지 않는 문자 또는 제어문자가 있어 발송을 보류했습니다.`} {reloadable ? "기존 발송의 내용과 대상을 불러와 수정한 뒤 새 요청으로 검토하세요." : "기존 내용을 확인하고, 접수 여부가 불확실하면 공급사에서 먼저 확인하세요."}</p> : null}
                        {campaign.status === "SCHEDULED" && campaign.body ? <div className={styles.scheduledBody}>
                          <h4>예약된 내용</h4>
                          <p className={styles.finalBody}>{previewMessageParts(campaign.body, state.eventName, state.eventDate)}</p>
                          <p className={styles.campaignHint}>받는 사람마다 이름 등이 바뀌는 부분은 강조해 예시로 보여 드립니다. 내용을 바꾸려면 예약을 취소한 뒤 새로 작성하세요.</p>
                        </div> : null}
                        {(charsetBlocked || campaign.submissionUnconfirmed || campaign.deliveryUnconfirmed || campaign.status === "CANCELLED") && campaign.body ? <details className={styles.deliveries}><summary>기존 내용 보기</summary><p className={styles.finalBody}>{campaign.body}</p>{!reloadable ? <p className={styles.campaignHint}>접수 여부를 확인할 수 없으면 공급사에서 먼저 확인하세요. 이 내용 보기는 발송하지 않습니다.</p> : null}</details> : null}
                        {reloadable ? (
                          <>
                            {!campaign.genericTransport && !campaign.alimtalkUnsupported && !campaign.mmsUnsupported && !campaign.ticketLinkProblemCount && !campaign.ticketLinkProblemUnknown && !campaign.personalizedTextTooLongCount ? <p className={styles.campaignHint}>{campaign.recipientChangeCount > 0
                              ? "내용·대상 불러오기를 선택하면 기존 본문과 최신 명단을 새 작성 화면에서 검토할 수 있습니다."
                              : "발송이 실패했습니다. 행의 내용·대상 불러오기로 새 발송을 준비하세요. 바로 발송되지 않습니다."}</p> : null}
                            {reloadPending?.id === campaign.id ? (
                              <ConsoleConfirm
                                summary={confirmLines(`〈${campaign.title}〉 내용을 작성 중인 화면에 불러올까요?\n\n작성 중인 발송 내용·선택이 교체됩니다. 예약 시각은 다시 지정해야 하며, 바로 발송되지 않습니다.`)}
                                confirmLabel="불러오기"
                                // Nonmodal confirm: stay disabled while any
                                // action or upload runs so the overwrite
                                // cannot race a competing submit. The
                                // confirm handler re-validates before
                                // replacing the draft.
                                busy={busyAction !== null || uploadingImage}
                                onConfirm={() => applyFailedReload(campaign)}
                                onCancel={() => setReloadPending(null)}
                              />
                            ) : null}
                          </>
                        ) : null}
                        {campaign.status === "SCHEDULED" && overdue && !blocked ? (
                          <p className={styles.campaignHint}>
                            {campaign.simulate
                              ? "예약 시각이 지났습니다. 발송 실행을 눌러 모의 기록을 남기세요. 실행해도 수신자에게 전달되지 않습니다."
                              : campaign.scheduleMode === "AUTO" ? "예약 시각이 지났습니다. 발송 상태와 자동 실행 설정을 확인하세요." : "예약 시각이 지났습니다. 발송 실행을 눌러 주세요."}
                          </p>
                        ) : null}
                        {blocked ? <p className={styles.campaignHint} role="note">
                          {recipientChanged
                            ? "수신자의 이름·참가 상태·그룹·연락처가 달라졌거나 확인할 수 없습니다. 기존 요청을 취소한 뒤 내용·대상을 불러와 다시 검토하세요."
                            : blocked.reason === "LUCKY_NUMBER_MISSING"
                            ? `수신자 ${blocked.missing}명의 럭키번호가 배정되지 않았습니다. 번호를 배정한 뒤 다시 확인하세요.`
                            : blocked.reason === "TICKET_UNAVAILABLE"
                            ? `티켓을 사용할 수 없는 수신자가 ${blocked.missing}명입니다. 티켓을 확인한 뒤 다시 실행하세요.`
                            : blocked.reason === "TICKET_RECIPIENTS_UNAVAILABLE" ? "수신자와 티켓 상태를 확인할 수 없습니다. 기존 요청을 취소하고 대상을 다시 선택하세요."
                            : blocked.reason === "SMS_CHARSET_UNSUPPORTED" ? `수신자 ${blocked.missing}명의 문자에 지원하지 않는 문자 또는 제어문자가 있습니다. ${campaign.status === "SCHEDULED" ? "예약을 취소한 뒤 안전하게 확인된 경우에만 내용·대상을 불러올 수 있습니다." : "기존 발송 요청의 내용을 확인하고, 접수 여부가 불확실하면 공급사에서 먼저 확인하세요."}`
                            : blocked.reason === "SMS_CHARSET_REVIEW_UNAVAILABLE" ? "수신자별 문자 내용을 확인할 수 없습니다. 기존 내용을 확인하고 운영 담당자와 대상을 다시 확인하세요. 접수 여부가 불확실하면 공급사에서 먼저 확인하세요."
                            : blocked.reason === "AUDIT_UNAVAILABLE" ? "행사 활동 기록을 확인할 수 없어 예약 발송과 취소를 할 수 없습니다. 조직 관리자에게 문의하세요."
                            : blocked.reason === "INVALID_SCHEDULE" ? "예약 시각을 확인할 수 없습니다. 예약을 취소하고 다시 등록하세요."
                            : blocked.reason === "NO_PUBLIC_ORIGIN" ? "티켓 링크의 공개 주소가 설정되지 않았습니다. 운영 담당자에게 공개 주소 설정을 요청하세요."
                            : "발송을 실행하기 전 확인이 필요합니다. 발송 상태를 확인하고 운영 담당자에게 문의하세요."}
                          {blocked.reason === "TICKET_UNAVAILABLE" || blocked.reason === "TICKET_RECIPIENTS_UNAVAILABLE" ? <> <ProductLink variant="secondary" href={`/console/events/${encodeURIComponent(eventId)}/participants?ticket=review`}>티켓 확인이 필요한 참가자 보기</ProductLink></> : null}
                        </p> : null}
                        {recipientChanged && detailOpen ? <RecipientChangeReview key={`${eventId}:${campaign.id}`} eventId={eventId} campaignId={campaign.id} observedAt={state.messageSchedule?.observedAt ?? ""} onRefresh={() => void refresh(true)} /> : null}
                        {["SCHEDULED", "NEEDS_CONNECTION"].includes(campaign.status) && invalidSchedule ? (
                          <p className={styles.campaignHint} role="note">예약 날짜 또는 시간대를 확인할 수 없습니다. {campaign.status === "SCHEDULED" ? "예약" : "발송 요청"}을 취소한 뒤 시각을 확인하여 다시 등록하세요.</p>
                        ) : null}
                        {campaign.status === "SCHEDULED" && !due && !blocked && hasValidScheduledInstant(campaign.scheduled) ? (
                          <p className={styles.campaignHint}>
                            {campaign.simulate
                              ? "예약 시각 이후 발송 실행을 눌러야 기록됩니다. 실행해도 수신자에게 전달되지 않습니다."
                              : scheduleModeNotice(campaign.scheduleMode)}
                          </p>
                        ) : null}
                        <details className={styles.deliveries}>
                          <summary>수신자별 처리 상태 <span>{campaign.deliveries.length}명</span></summary>
                          {campaign.deliveries.length ? (
                            <ul>
                              {campaign.deliveries.map((delivery, index) => (
                                <li key={`${delivery.participantId}-${index}`}>
                                  <span className={styles.deliveryName}>{delivery.name || "이름 미등록"}</span>
                                  <StatusPill tone={statusTone(delivery.status)}>{delivery.manualProviderReview ? `운영자 기록 · ${delivery.manualProviderReview === "ACCEPTED" ? "공급사 접수" : "공급사 미접수"}` : delivery.status === "SENT" && campaign.providerKind !== "solapi" ? "전달 근거 미확인" : delivery.resultMatchUnconfirmed ? "결과 연결 미확인" : deliveryStatusLabel(delivery.status)}</StatusPill>
                                  {campaign.status === "SCHEDULED" && hasValidScheduledInstant(campaign.scheduled)
                                    ? <time dateTime={campaign.scheduled}>예약 {formatDate(campaign.scheduled)}</time>
                                    : <time dateTime={delivery.at || undefined}>{formatDate(delivery.at)}</time>}
                                  {campaign.genericTransport && campaign.genericSubmissionUnconfirmed && campaign.genericAttemptActive !== false && delivery.status === "SENDING" ? <LockedProviderReference name={delivery.name} phone={delivery.snapshotPhone} reference={delivery.reference} /> : null}
                                  {campaign.genericTransport && campaign.genericAttemptActive === false && delivery.status === "SENDING" && !delivery.manualProviderReview && !messagesLocked && !(providerCheck?.payload.id === campaign.id && providerCheck.payload.participantId === delivery.participantId) ? <ProductButton id={`provider-check-trigger-${campaign.id}-${delivery.participantId}`} type="button" variant="secondary" disabled={Boolean(providerCheck) || otherHistoryReceipt || busyAction !== null} onClick={() => {
                                    setProviderCheck({ eventId, id: commandId(), name: delivery.name, uncertain: false, payload: { id: campaign.id, participantId: delivery.participantId, outcome: "ACCEPTED", expectedSubmissionId: campaign.submissionId } });
                                    setProviderCheckChoice(""); setProviderCheckError(null); setProviderCheckConfirm(false);
                                    window.requestAnimationFrame(() => document.getElementById("provider-check-heading")?.focus());
                                  }}>{`${delivery.name} 공급사 확인 기록`}</ProductButton> : null}
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <ConsoleEmptyState kind="filtered" title="표시할 수신 처리 내역이 없습니다." />
                          )}
                        </details>
                        {providerCheck?.payload.id === campaign.id ? <section aria-label="공급사 확인 결과 기록" className={styles.providerCheck}>
                          <h4 id="provider-check-heading" tabIndex={-1}>공급사 확인 결과 기록</h4>
                          <p><strong>{providerCheck.name}</strong> · 공급사 참조 ID <code>{`${providerCheck.payload.id}:${providerCheck.payload.participantId}`}</code></p>
                          <p>공급사에서 최종 접수 또는 미접수를 직접 확인한 결과만 기록하세요. 목록에 보이지 않는 것만으로 미접수를 확정할 수 없습니다. 실제 단말 전달을 확인하는 기능은 아닙니다.</p>
                          <ConsoleChoiceGroup id="provider-check-outcome" label="공급사에서 확인한 결과" value={providerCheckChoice} disabled={Boolean(providerCheck.uncertain) || busyAction !== null} options={[
                            { value: "ACCEPTED", label: "공급사 접수 확인" }, { value: "NOT_ACCEPTED", label: "공급사 미접수 확인" },
                          ]} onChange={(value) => setProviderCheckChoice(value === "ACCEPTED" || value === "NOT_ACCEPTED" ? value : "")} />
                          {providerCheckError ? <p role="alert">{providerCheckError}</p> : null}
                          {providerCheck.uncertain ? <ProductButton type="button" variant="secondary" disabled={busyAction !== null} onClick={() => void submitProviderCheck(providerCheck)}>같은 요청 다시 확인</ProductButton> : <>
                            <ProductButton type="button" variant="secondary" disabled={!providerCheckChoice || busyAction !== null} onClick={() => setProviderCheckConfirm(true)}>기록 내용 확인</ProductButton>{" "}
                            <ProductButton type="button" variant="ghost" disabled={busyAction !== null} onClick={() => {
                              const triggerId = `provider-check-trigger-${providerCheck.payload.id}-${providerCheck.payload.participantId}`;
                              setProviderCheck(null); setProviderCheckConfirm(false);
                              window.requestAnimationFrame(() => document.getElementById(triggerId)?.focus());
                            }}>나중에 확인</ProductButton>
                            {providerCheckConfirm && providerCheckChoice ? <ConsoleConfirm summary={confirmLines(`${providerCheck.name}님의 공급사 ${providerCheckChoice === "ACCEPTED" ? "접수" : "미접수"}를 직접 확인했나요?\n\n이 결과는 운영자 확인 기록이며 실제 단말 전달을 뜻하지 않습니다. 이 동작은 메시지를 다시 보내지 않습니다.`)} confirmLabel="확인 결과 기록" busy={busyAction !== null} onCancel={() => setProviderCheckConfirm(false)} onConfirm={() => {
                              const attempt = { ...providerCheck, payload: { ...providerCheck.payload, outcome: providerCheckChoice } };
                              setProviderCheck(attempt); void submitProviderCheck(attempt);
                            }} /> : null}
                          </>}
                        </section> : null}
                      </div></td>
                    </tr>
                    </Fragment>
                  );
                })}
                </tbody>
              </table>
              </div>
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
                  {`이전 발송 더 보기 (${remainingCampaigns})`}
                </ProductButton>
              ) : null}
              </>
            ) : (
              <ConsoleEmptyState
                kind={historyQuery || historyStatus !== "ALL" || attentionOnly ? "filtered" : "empty"}
                title={historyQuery || (view === "history" && historyStatus !== "ALL") ? "조건에 맞는 발송이 없습니다." : view === "scheduled" ? "예약된 발송이 없습니다." : attentionOnly ? "확인이 필요한 발송이 없습니다." : "아직 발송 기록이 없습니다."}
                description={historyQuery || (view === "history" && historyStatus !== "ALL") ? undefined : view === "scheduled" ? "메시지 작성에서 날짜·시각을 정하면 예약 발송으로 등록됩니다." : attentionOnly ? "전체 발송 내역에서 최근 상태를 확인할 수 있습니다." : "메시지 작성에서 첫 안내를 준비하세요."}
              />
            )}
            {historyQuery || (view === "history" && historyStatus !== "ALL") ? <ProductButton type="button" variant="ghost" onClick={() => { setHistoryQuery(""); setHistoryStatus("ALL"); setHistoryLimit(10); }}>기록 검색·필터 초기화</ProductButton> : null}
            </details>
            <p className={`${styles.help} ${styles.historyFootnote}`}>발송 기록에는 참가자 티켓 링크가 표시되지 않습니다.</p>
            </>)}
            </>) : null}
          </ConsoleSection>
  );

  function revealComposer() {
    if (messagesLocked && !composeDirty && !uncertainCreate) return;
    if (messagesLocked) {
      setShowSelectedOnly(true); setComposeStep(1);
      window.requestAnimationFrame(() => {
        const heading = document.getElementById("campaign-heading");
        heading?.setAttribute("tabindex", "-1"); heading?.focus({ preventScroll: true });
      });
    }
    setHistoryOpen(false);
    if (composerOpen) {
      document.getElementById("campaign-heading")?.scrollIntoView({ block: "start" });
      document.getElementById("campaign-step-heading")?.focus({ preventScroll: true });
      return;
    }
    focusComposerOnOpenRef.current = true;
    setComposerOpen(true);
  }

  return (
    <ConsolePage
      pageId={mode === "compose" ? "messageCompose" : "messages"}
      className={styles.workbenchPage}
      {...(mode === "compose"
        ? { back: { href: composeReturnHref, label: "메시지" }, description: "발송 대상과 내용을 확인한 후 메시지를 보냅니다." }
        : { titleSwitch: state.canManage ? workTabs : undefined })}
      headerActions={mode === "compose" ? undefined : state.canManage ? (
        <>
          <ConsoleRefreshButton label="상태 새로고침" disabled={busyAction !== null || refreshingOtherTemplate} onRefresh={() => refresh(true)} />
          <ProductButton id="message-compose-open" type="button" variant={composerOpen || messagesLocked ? "secondary" : "primary"} disabled={messagesLocked && !composeDirty && !uncertainCreate} title={messagesLocked ? messagesLockReason : undefined} aria-expanded={composerOpen} aria-controls="message-composer" onClick={revealComposer}>
            {messagesLocked && composeDirty ? "작성 내용 보기" : composerOpen ? "작성 중" : composeDirty ? "작성 이어가기" : "메시지 작성"}
          </ProductButton>
        </>
      ) : undefined}
      closeSnapshot={mode === "compose" ? undefined : state.closeSnapshot}
      closeNoticeStatus={closeNoticeStatus}
      closeArchiveOpen={mode === "compose" ? undefined : archiveConfirm}
      closeArchiveControl={mode === "compose" ? undefined : state.canManage && state.canArchive && state.stage === "ENDED" && state.closeSnapshot.archiveAvailable && !state.closeSnapshot.registrationOpen && state.closeSnapshot.openModules.length === 0 ? (
        <div className={styles.closeArchive}>
          {archiveConfirm ? <StageTransitionConfirmation label="보관" busy={busyAction === "archive"} disabled={busyAction !== null} cancelDisabled={busyAction !== null} retry={archiveUnresolved}
            onConfirm={() => void archiveFromCloseFlow()}
            onCancel={() => {
              if (inFlightRef.current || archiveUnresolved && !confirmLeaveForArchive()) return;
              setArchiveConfirm(false);
              requestAnimationFrame(() => document.querySelector<HTMLButtonElement>("[data-close-inline-archive]")?.focus());
            }}>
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
          {campaignError ? <ConsoleNotice tone="danger" role="alert">{campaignError}</ConsoleNotice> : null}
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
          {campaignError && !composerOpen && !uncertainCreate ? <ConsoleNotice tone="danger" role="alert">{campaignError}</ConsoleNotice> : null}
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
        <div className={styles.sendRecoveryActions}>
          <ProductButton type="button" variant="secondary" disabled={uploadingImage || busyAction !== null || messagesLocked || abandonMmsUploadConfirm} onClick={() => { const attempt = mmsUploadRef.current; if (attempt) void uploadMmsImage(attempt.file); }}>같은 사진 요청 다시 시도</ProductButton>
          <ProductButton type="button" variant="secondary" disabled={uploadingImage || busyAction !== null || abandonMmsUploadConfirm} onClick={() => setAbandonMmsUploadConfirm(true)}>확인 전 그만두기</ProductButton>
        </div>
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
          <ConsoleNotice
            className={styles.connectionBar}
            role="status"
            tone={state.integrations.connected ? "success" : newOrgSimOnly ? "info" : "warning"}
            lead={<StatusPill tone={state.integrations.connected ? "ok" : "wait"}>{state.integrations.connected ? "발송 연결됨" : "미연동"}</StatusPill>}
            action={scheduleNoteApplies
              ? (scheduleNoteForced ? undefined : { label: scheduleNoteOpen ? "접기" : "자세히", "aria-expanded": scheduleNoteOpen, "aria-controls": "connection-schedule-note", onClick: () => setScheduleNoteOpen((open) => !open) })
              : (state.integrations.connected ? undefined : { label: "도움말 보기", href: "/help" })}
            detailId="connection-schedule-note"
            detailHidden={!scheduleNoteOpen && !scheduleNoteForced}
            detail={scheduleNoteApplies ? <>
              <p>
                {scheduleServerStatus(state.messageSchedule)} 예약 메시지는 직접 ‘발송 실행’을 눌러야 나갑니다.
                {scheduleCheckedAt(state.messageSchedule) ? <span className={styles.connectionChecked}>{scheduleCheckedAt(state.messageSchedule)}</span> : null}
              </p>
              {state.integrations.connected ? null : <ProductLink className={styles.connectionHelp} variant="ghost" href="/help">도움말 보기</ProductLink>}
            </> : null}
          >
            {state.integrations.connected
              ? `이 조직은 문자를 실제로 발송합니다 · 발신 ${state.integrations.sender || "설정됨"}`
              : newOrgSimOnly
                ? "이 조직은 새 조직이라 발송 수단이 없어 모의 기록만 남고 실제로는 전달되지 않습니다."
                : "이 조직은 발송 연결이 없거나 확인되지 않아 즉시 실제 발송은 할 수 없고, 모의 기록과 예약만 할 수 있습니다."}
          </ConsoleNotice>
          <ComposeSections />
        </>
      ) : (
        <>

          <MessageWorkbench composerOpen={composerOpen} composer={(
          <div id="message-composer" hidden={!composerOpen}>
          <ConsoleSection
            headingId="campaign-heading"
              title={messagesLocked ? "작성 내용 확인" : "메시지 작성"}
              surface="plain"
              className={styles.composeSection}
              action={<div className={styles.composeReturn}><ProductButton id="message-compose-close" type="button" variant="ghost" disabled={busyAction !== null || uploadingImage} onClick={() => {
                focusHistoryOnCloseRef.current = true;
                setComposerOpen(false);
                setHistoryOpen(true);
                requestConsoleTask("history-heading");
                window.history.replaceState(window.history.state, "", "#history-heading");
              }}>발송 내역 보기</ProductButton></div>}
            >
              <ValidatedForm className={uiStyles.formStack} onSubmit={requestCampaignCreate}>
                {/* Reopened 2026-12-02 (owner: V3.3 반영, 결정 3): three steps inside the page. Each step is one screen of the same form;
                    the draft, the selection and the photo live in the workspace state, so moving between steps loses nothing. */}
                <ol className={styles.stepBar} aria-label="메시지 작성 단계">
                  {([[1, "수신자 선택"], [2, "내용 작성"], [3, "검토"]] as const).map(([step, label]) => {
                    const reachable = step === 1 || (step === 2 && selectedCount > 0) || (step === 3 && sendPending !== null);
                    return (
                      <li key={step}>
                        <button type="button" id={`campaign-step-${step}`} className={styles.stepTab}
                          data-state={composeStep === step ? "current" : step < composeStep ? "done" : "todo"}
                          aria-current={composeStep === step ? "step" : undefined}
                          disabled={!reachable || busyAction !== null || compositionPending}
                          title={!reachable ? (step === 3 && selectedCount > 0 ? "발송 검토를 먼저 눌러 주세요." : "수신자를 먼저 고르세요.") : undefined}
                          onClick={() => goComposeStep(step)}>
                          <i aria-hidden="true">{step < composeStep ? <CheckIcon /> : step}</i>
                          <span>{label}</span>
                        </button>
                      </li>
                    );
                  })}
                </ol>
                {composeNotice ? <ConsoleNotice tone="info" role="status">{composeNotice}</ConsoleNotice> : null}
                {reloadSummary ? (
                  <ConsoleNotice tone="info" role="status" id="campaign-reload-summary">{reloadSummary}</ConsoleNotice>
                ) : null}
                {composeStep === 1 ? (
                <div className={styles.stepLayout} data-step="recipients">
                  <fieldset className={`${styles.stepMain} ${styles.composeLock}`} disabled={messagesLocked || compositionPending}>
                    <legend className="sr-only">발송 내용과 수신자</legend>
                    <a
                      className="skip-link"
                      href="#campaign-step-next"
                      data-skip-to="campaign-step-next"
                      onClick={(event) => {
                        event.preventDefault();
                        document.getElementById("campaign-step-next")?.focus();
                      }}
                    >
                      다음 단계로 건너뛰기
                    </a>
                    <h3 className={styles.stepTitle} id="campaign-step-heading" tabIndex={-1}>누구에게 보낼까요?</h3>
                    {recipientReviewNode}
                    <div className={styles.purposeLoader}>
                      <p className={styles.purposeLabel} id="recipient-preset-label">빠른 선택</p>
                      <div className={styles.audiencePresets} role="group" aria-labelledby="recipient-preset-label">
                        {audiencePresets.map(preset => <button key={preset.key} type="button" id={`recipient-preset-${preset.key}`} className={styles.audienceCard} aria-pressed={preset.active} disabled={preset.count === 0 || messagesLocked} title={audienceCardText[preset.key].note || undefined} onClick={() => selectAudience(preset.key, preset.label)}>
                          <span className={styles.audienceTile} aria-hidden="true">{preset.key === "approved" ? <CheckIcon /> : preset.key === "pending" ? <BangIcon /> : <ClockIcon />}</span>
                          <span className={styles.audienceText}><strong>{preset.label}</strong>{audienceCardText[preset.key].hint ? <small>{audienceCardText[preset.key].hint}</small> : null}</span>
                          {preset.count === 0 ? <em className={styles.audienceZero}>0명</em> : <b>{preset.count}</b>}
                        </button>)}
                      </div>
                    </div>
                    <fieldset id="campaign-recipients" className={styles.recipientPick} aria-describedby={campaignFieldError?.field === "ids" ? "campaign-recipients-error" : "recipient-summary"}>
                      <legend className="sr-only">받는 사람 고르기</legend>
                          <p className={styles.help} role="status">
                            {recipientSearch || showSelectedOnly || recipientStatus !== "ALL" || recipientGroup
                              ? `표시 ${visibleRecipients.length}명`
                              : `발송 가능 ${activeParticipants.length}명`} · 상태·그룹·이름으로 한 명씩 고릅니다.
                          </p>
                          <div className={styles.recipientFilters}>
                            <div>
                              <label htmlFor="recipient-status-filter">수신자 상태</label>
                              <select
                                id="recipient-status-filter"
                                value={recipientStatus}
                                disabled={messagesLocked || compositionPending}
                                onChange={(event) => setRecipientStatus(event.target.value)}
                              >
                                {RECIPIENT_STATUS_OPTIONS.map((option) => (
                                  <option value={option.value} key={option.value}>{option.label}</option>
                                ))}
                              </select>
                            </div>
                            <div>
                              <label htmlFor="recipient-group-filter">수신자 그룹</label>
                              <select id="recipient-group-filter" value={recipientGroup} disabled={messagesLocked || compositionPending} onChange={event => setRecipientGroup(event.target.value)}>
                                <option value="">전체 그룹</option>
                                {recipientGroups.map(group => <option key={group} value={group}>{group}</option>)}
                              </select>
                            </div>
                            <div className={styles.recipientSearch}>
                              <label htmlFor="recipient-search">
                                <span className="sr-only">수신자 이름·소속·연락처 검색</span>
                              </label>
                              <input
                                id="recipient-search"
                                type="search"
                                disabled={messagesLocked || compositionPending}
                                placeholder="수신자 이름·소속·연락처 검색"
                                value={recipientQuery}
                                onChange={(event) => setRecipientQuery(event.target.value)}
                                onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); }}
                              />
                            </div>
                          </div>
                          <div className={styles.recipientTools}>
                            {showSelectedOnly || charsetCandidatesOnly ? <span className={styles.help}>{showSelectedOnly ? "선택 대상만 보는 중입니다." : "이름 확인이 필요한 참가자만 보는 중입니다."}</span> : <label className={styles.selectAllOption}>
                              <input
                                type="checkbox"
                                checked={allVisibleSelected}
                                disabled={visibleRecipients.length === 0 || messagesLocked || compositionPending}
                                ref={(node) => { if (node) node.indeterminate = someVisibleSelected; }}
                                onChange={(event) => setAllRecipients(event.target.checked, visibleRecipients)}
                              />
                              필터 결과 {visibleRecipients.length}명 모두 선택
                            </label>}
                            <ProductButton type="button" className={styles.textButton} variant="ghost" id="recipient-clear-all" disabled={messagesLocked || compositionPending} onClick={clearAllRecipients} icon={<XIcon />}>전체 선택 해제</ProductButton>
                          </div>
                          <label className={styles.selectedOnlyOption}>
                            <input
                              id="recipient-selected-only"
                              type="checkbox"
                              disabled={messagesLocked || compositionPending}
                              checked={showSelectedOnly}
                              aria-describedby={showSelectedOnly ? "recipient-selected-help" : undefined}
                              onChange={(event) => { setShowSelectedOnly(event.target.checked); if (event.target.checked) setCharsetCandidatesOnly(false); }}
                            />
                            선택 대상만 보기
                          </label>
                          {showSelectedOnly ? <p className={styles.help} id="recipient-selected-help">상태·그룹·검색 조건에 관계없이 선택한 {selectedCount}명 전체를 표시합니다. 조건으로 찾으려면 선택 대상만 보기를 끄세요.</p> : null}
                          {charsetCandidatesOnly ? <p className={styles.help} role="status">현재 선택한 참가자 중 이름에 확인이 필요한 {charsetCandidateIds.size}명을 표시합니다. <ProductButton id="recipient-charset-reset" type="button" className={styles.textButton} variant="ghost" disabled={messagesLocked || compositionPending} onClick={() => setCharsetCandidatesOnly(false)}>전체 명단으로</ProductButton></p> : null}
                          {visibleRecipients.length ? (
                            <ul className={styles.recipientList} aria-label="참가자 선택" tabIndex={messagesLocked || compositionPending ? 0 : undefined} data-locked={messagesLocked || compositionPending ? "true" : undefined}>
                              {visibleRecipients.map((person) => (
                                <li key={person.id}>
                                  <label className={styles.recipientRow}>
                                    <input
                                      type="checkbox"
                                      disabled={messagesLocked || compositionPending}
                                      checked={selectedSet.has(person.id)}
                                      onChange={() => toggleRecipient(person.id)}
                                    />
                                    <span className={styles.recipientName}>{person.name}</span><ConsoleAvatar className={styles.recipientAvatar} name={person.name} tone={person.status === "APPROVED" ? "ok" : person.status === "PENDING" ? "wait" : person.status === "WAITLIST" ? "info" : "neutral"} />
                                    <span className={styles.recipientMeta} data-recipient-meta>
                                      {person.company ? `${person.company} · ` : ""}{person.group} · {maskPhone(person.phone)} · {participantStatusLabel(person.status)}
                                    </span>
                                  </label>
                                </li>
                              ))}
                            </ul>
                          ) : showSelectedOnly ? (
                            <ConsoleEmptyState kind="filtered" title="선택한 대상이 없습니다." />
                          ) : activeParticipants.length ? (
                            <ConsoleEmptyState kind="filtered" title="조건에 맞는 수신자가 없습니다." />
                          ) : (
                            <ConsoleEmptyState title="등록된 참가자가 없습니다." />
                          )}
                    </fieldset>
                  </fieldset>
                  <aside className={styles.stepAside} aria-label="선택 요약">
                    <div className={styles.selectionBar} id="recipient-summary" role="status" data-empty={selectedCount === 0 ? "true" : undefined}>
                      <span className={styles.asideLabel}>선택된 수신자</span>
                      <strong className={styles.selectionCount}>선택 {selectedCount}명</strong>
                      <span className={styles.selectionPills}>
                        {selectedApproved > 0 ? <StatusPill tone="ok">확정 {selectedApproved}</StatusPill> : null}
                        {selectedPending > 0 ? <StatusPill tone="wait">승인 대기 {selectedPending}</StatusPill> : null}
                        {selectedWaitlist > 0 ? <StatusPill tone="info">대기 명단 {selectedWaitlist}</StatusPill> : null}
                        {selectedMissing > 0 ? <StatusPill tone="neutral">목록 제외 {selectedMissing}</StatusPill> : null}
                      </span>
                    </div>
                    {outsideVisibleCount > 0 ? <p className={styles.help} id="recipient-outside-count" role="status">화면 밖 선택 {outsideVisibleCount}명 유지 중</p> : null}
                    <p className={styles.help}>필터를 바꿔도 이미 고른 대상은 유지됩니다.</p>
                    {pendingRiskCount > 0 ? (
                      <p className={styles.riskWarning} id="recipient-risk-warning" role="alert">
                        선택 대상 중 승인 대기·대기 명단이 {pendingRiskCount}명 있습니다. 발송 전에 대상을 다시 확인하세요.
                      </p>
                    ) : null}
                    {conflictingRecipients > 0 ? <p className={styles.help} role="note">
                      신청 상태와 취소 기록이 일치하지 않는 {conflictingRecipients}명은 수신 대상에서 제외했습니다. {" "}
                      <ProductLink className={styles.inkLink} variant="ghost" href={`/console/events/${encodeURIComponent(eventId)}/participants?ticket=review`}>참가자 명단에서 확인</ProductLink>
                    </p> : null}
                    {campaignFieldError?.field === "ids" && !recipientReviewRequired ? <p className={styles.fieldError} id="campaign-recipients-error" role="alert">{campaignFieldError.message}</p> : null}
                  </aside>
                </div>
                ) : composeStep === 2 ? (
                <div className={styles.stepLayout} data-step="content">
                  <fieldset className={`${styles.stepMain} ${styles.composeLock}`} disabled={messagesLocked || compositionPending}>
                    <legend className="sr-only">발송 내용과 수신자</legend>
                    <a
                      className="skip-link"
                      href="#campaign-body"
                      data-skip-to="campaign-body"
                      onClick={(event) => {
                        event.preventDefault();
                        document.getElementById("campaign-body")?.focus();
                      }}
                    >
                      메시지 작성으로 건너뛰기
                    </a>
                    <h3 className={styles.stepTitle} id="campaign-step-heading" tabIndex={-1}>어떤 내용을 보낼까요? <small>수신자 {selectedCount}명</small></h3>
                    <fieldset id="campaign-how-panel" className={styles.stepSection}>
                      <legend className={styles.sectionTitle}>보내는 방법</legend>
                      <OptionCards
                        id="campaign-channel"
                        legend="보내는 방법"
                        value={campaignDraft.channel === "ALIMTALK" ? "ALIMTALK" : campaignDraft.channel === "MMS" ? "MMS" : "SMS"}
                        options={channelCards}
                        columns={3}
                        invalid={campaignFieldError?.field === "channel"}
                        describedBy={campaignFieldError?.field === "channel" ? "campaign-channel-error" : undefined}
                        onChange={(value) => chooseChannel(value === "ALIMTALK" ? "ALIMTALK" : value === "MMS" ? "MMS" : "SMS")}
                      />
                      {campaignFieldError?.field === "channel" ? <p className={styles.fieldError} id="campaign-channel-error" role="alert">{campaignFieldError.message}</p> : null}
                      {campaignDraft.channel === "ALIMTALK" ? (
                        <div className={styles.channelExtra}>
                          <ConsoleChoiceGroup id="campaign-sms-fallback" label="알림톡 미전달 시" value={campaignDraft.smsFallback ? "on" : "off"} disabled={messagesLocked}
                            options={[
                              { value: "on", label: "문자로 대체", description: ALIMTALK_FALLBACK_NOTICE },
                              { value: "off", label: "대체하지 않음", description: ALIMTALK_NO_FALLBACK_NOTICE },
                            ]}
                            invalid={campaignFieldError?.field === "smsFallback"}
                            describedBy={campaignFieldError?.field === "smsFallback" ? "campaign-sms-fallback-error" : undefined}
                            onChange={(value) => { setCampaignDraft({ ...campaignDraft, smsFallback: value === "on" }); setCampaignFieldError(current => current?.field === "smsFallback" ? null : current); }} />
                          {campaignFieldError?.field === "smsFallback" ? <p id="campaign-sms-fallback-error" className={styles.fieldError} role="alert">{campaignFieldError.message}</p> : null}
                        </div>
                      ) : null}
                      {campaignDraft.channel === "MMS" ? (
                        <div className={styles.photo} data-message-attachment>
                          <input
                            id="campaign-image"
                            className={styles.photoInput}
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            disabled={uploadingImage || messagesLocked}
                            title={messagesLocked ? messagesLockReason : undefined}
                            aria-invalid={campaignFieldError?.field === "imageFileId"}
                            aria-describedby={campaignFieldError?.field === "imageFileId" ? "campaign-image-error" : "campaign-image-help"}
                            onChange={(event) => { attachPhoto(event.target.files?.[0]); event.target.value = ""; }}
                          />
                          {campaignDraft.imageFileId ? (
                            <div className={styles.photoRow}>
                              <img className={styles.photoThumb} src={imagePreviewUrl ?? `/api/events/${encodeURIComponent(eventId)}/files/${encodeURIComponent(campaignDraft.imageFileId)}`} alt="첨부한 사진 미리보기" />
                              <span className={styles.photoMeta}><strong>{campaignDraft.imageName || "사진 1장"}</strong><small>사진 1장 · 사진 문자로 발송</small></span>
                              <label className={styles.photoAction} htmlFor="campaign-image">바꾸기</label>
                              <ProductButton type="button" variant="ghost" disabled={uploadingImage || messagesLocked || uncertainMmsUpload} onClick={removePhoto}>삭제</ProductButton>
                            </div>
                          ) : (
                            <label
                              className={styles.drop}
                              htmlFor="campaign-image"
                              data-over={photoDrag ? "true" : undefined}
                              data-busy={uploadingImage ? "true" : undefined}
                              onDragOver={(event) => { event.preventDefault(); setPhotoDrag(true); }}
                              onDragLeave={() => setPhotoDrag(false)}
                              onDrop={(event) => { event.preventDefault(); setPhotoDrag(false); attachPhoto(event.dataTransfer.files?.[0]); }}
                            >
                              <UploadIcon />
                              <strong>{uploadingImage ? "사진을 준비해 올리는 중입니다" : "사진을 끌어다 놓거나 눌러서 선택"}</strong>
                              <small>사진 1장 · JPG·PNG·WebP · 큰 사진은 자동으로 줄입니다</small>
                            </label>
                          )}
                          <p className={styles.help} id="campaign-image-help" role="status">{uploadingImage ? "사진을 준비해 올리는 중입니다." : campaignDraft.imageFileId ? `첨부됨: ${campaignDraft.imageName || "사진 1장"} · 사진 문자로 보냅니다. 별도 요금이 발생합니다.` : "사진 문자는 별도 요금이 발생합니다."}</p>
                          {campaignFieldError?.field === "imageFileId" ? <p className={styles.fieldError} id="campaign-image-error" role="alert">{campaignFieldError.message}</p> : null}
                        </div>
                      ) : null}
                    </fieldset>

                    <div className={styles.stepSection}>
                      <h3 className={styles.sectionTitle} id="campaign-content" tabIndex={-1}>무엇을 보낼까요</h3>
                      {loadedPurpose?.key === "reminder" && autoReminderOn ? (
                        <ConsoleNotice tone="warning" role="status" id="campaign-auto-reminder-overlap">자동 리마인드가 이미 켜져 있습니다. 같은 문자가 두 번 갈 수 있어요. 자동 안내에서 확인하세요.</ConsoleNotice>
                      ) : null}
                      {campaignDraft.channel === "ALIMTALK" ? (
                        <div className={styles.templateCards}>
                          {approvedAlimtalkTemplates.length > ALIMTALK_CARD_LIMIT ? templatePickerNode : approvedAlimtalkTemplates.length ? (
                            <OptionCards
                              id="campaign-template-cards"
                              legend="승인된 알림톡 템플릿"
                              value={alimtalkNeedsTemplate ? "" : selectedTemplateId}
                              columns={2}
                              invalid={campaignFieldError?.field === "templateId"}
                              describedBy={campaignFieldError?.field === "templateId" ? "campaign-template-error" : undefined}
                              options={approvedAlimtalkTemplates.map((template): OptionCard => ({ value: template.id, label: template.name, hint: template.description || undefined, icon: <KakaoGlyph />, tone: "kakao" }))}
                              onChange={(value) => { const template = approvedAlimtalkTemplates.find(item => item.id === value); if (template) pickAlimtalkTemplate(template); }}
                            />
                          ) : (
                            <p className={styles.help} id="campaign-template-empty" role="note">승인된 알림톡 템플릿이 없습니다. <ProductButton type="button" className={styles.textButton} variant="ghost" disabled={busyAction !== null || uploadingImage} onClick={openTemplateManager}>템플릿 관리에서 등록하세요</ProductButton></p>
                          )}
                          {campaignFieldError?.field === "templateId" ? <p className={styles.fieldError} id="campaign-template-error" role="alert">{campaignFieldError.message}</p> : null}
                          <div className={styles.templateHelp}>
                            <p className={styles.help}>승인된 문구는 바꿀 수 없고, 받는 사람마다 이름 등만 바뀝니다.</p>
                            <ProductButton type="button" className={styles.textButton} variant="ghost" disabled={busyAction !== null || uploadingImage} onClick={openTemplateManager}>템플릿 관리</ProductButton>
                          </div>
                        </div>
                      ) : null}
                      {campaignDraft.channel !== "ALIMTALK" ? (
                      <div className={styles.purposeLoader} role="group" aria-labelledby="campaign-purpose-label">
                    <p id="campaign-purpose-label" className={styles.purposeLabel}>템플릿으로 시작</p>
                    <div className={styles.purposeChips}>
                      {PURPOSE_TEMPLATES.map(purpose => <button key={purpose.key} type="button" className={styles.purposeChip} aria-pressed={loadedPurpose?.key === purpose.key && campaignDraft.body === purpose.body} disabled={messagesLocked} title={purpose.hint} onClick={() => requestPurpose(purpose)}>
                        <strong>{purpose.label}</strong><small>{purpose.hint}</small>
                      </button>)}
                      <button type="button" className={styles.purposeChip} disabled={messagesLocked} onClick={() => campaignBodyRef.current?.focus()}><strong>직접 쓰기</strong></button>
                    </div>
                    {campaignDraft.channel !== "ALIMTALK" ? templatePickerNode : null}
                    {pendingPurpose ? (
                      <ConsoleDialog title="문구를 바꿀까요?" onClose={() => setPendingPurpose(null)} busy={busyAction !== null || uncertainMmsUpload || Boolean(uncertainCreate)}>
                        <div className={styles.modalConfirm}>
                        <ConsoleConfirm
                          summary={`〈${pendingPurpose.label}〉 문구로 바꿉니다. 받는 사람과 예약은 그대로 두며, 발송되지 않습니다.`}
                          confirmLabel="문구 바꾸기" cancelLabel="현재 내용 유지"
                          busy={busyAction !== null || uncertainMmsUpload || Boolean(uncertainCreate)}
                          onConfirm={() => applyPurpose(pendingPurpose)} onCancel={() => setPendingPurpose(null)} />
                        </div>
                      </ConsoleDialog>
                    ) : null}
                  </div>
                      ) : null}
                    </div>

                    <div className={`${styles.composeContent} ${styles.stepSection}`}>
                      {campaignDraft.channel !== "ALIMTALK" ? <h3 className={styles.sectionTitle} id="campaign-text">내용</h3> : null}
                      <div>
                  <label className="sr-only" htmlFor="campaign-body">메시지 내용</label>
                  {campaignDraft.channel !== "ALIMTALK" ? (
                    <div className={styles.editHistory} role="group" aria-label="내용 되돌리기">
                      <ProductButton type="button" variant="ghost" disabled={messagesLocked || bodyHistory.current.past.length === 0} aria-keyshortcuts="Control+Z Meta+Z" onClick={() => stepBody("undo")}>실행 취소</ProductButton>
                      <ProductButton type="button" variant="ghost" disabled={messagesLocked || bodyHistory.current.future.length === 0} aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z Control+Y" onClick={() => stepBody("redo")}>다시 실행</ProductButton>
                      <small>Ctrl/⌘ + Z</small>
                    </div>
                  ) : null}
                  <textarea data-resize-none="true"
                    id="campaign-body"
                    ref={campaignBodyRef}
                    maxLength={2000}
                    rows={5}
                    value={campaignDraft.body}
                    readOnly={campaignDraft.channel === "ALIMTALK"}
                    hidden={campaignDraft.channel === "ALIMTALK"}
                    aria-invalid={campaignFieldError?.field === "body"}
                    aria-describedby={campaignFieldError?.field === "body" ? "campaign-body-error campaign-variables campaign-body-length" : "campaign-variables campaign-body-length"}
                    onChange={(event) => {
                      setCampaignDraft({ ...campaignDraft, body: event.target.value });
                      setCampaignFieldError(current => current?.field === "body" ? null : current);
                    }}
                    onKeyDown={(event) => {
                      if (campaignDraft.channel === "ALIMTALK" || !(event.metaKey || event.ctrlKey) || event.altKey) return;
                      const key = event.key.toLowerCase();
                      if (key === "z" && !event.shiftKey) { event.preventDefault(); stepBody("undo"); }
                      else if ((key === "z" && event.shiftKey) || key === "y") { event.preventDefault(); stepBody("redo"); }
                    }}
                  />
                  {campaignFieldError?.field === "body" ? <p className={styles.fieldError} id="campaign-body-error" role="alert">{campaignFieldError.message}</p> : null}
                  <p id="campaign-body-length" className={contentIssue?.field === "body" ? styles.fieldError : styles.help}>
                    {campaignDraft.channel === "ALIMTALK" ? `원문 ${bodyMeasure.characters.toLocaleString("ko-KR")}자 · 알림톡 최대 1,000자` : `${bodyMeasure.characters.toLocaleString("ko-KR")}자 · 한글 45자(영문 90자)까지는 단문 SMS, 넘으면 장문 LMS(한글 약 1,000자까지)`}
                    {bodyMeasure.personalized ? " · 개인화 후 길이와 문자 유형은 수신자별로 확인합니다." : campaignDraft.channel === "SMS" ? ` · 지금은 ${bodyMeasure.bytes <= 90 ? "단문 SMS" : "장문 LMS"}로 보냅니다` : ""}
                  </p>
                  {state.kind === "ready" && state.integrations.provider === "solapi" && !campaignDraft.simulate && (campaignDraft.channel !== "ALIMTALK" || campaignDraft.smsFallback) ? <p className={styles.help}>문자로 보낼 수 없는 일부 이모지·제어문자를 확인합니다. 개인화 후 내용과 예약 시점의 수신자 정보도 발송 전에 다시 확인합니다. 다른 문자까지 모두 전달된다는 보장은 아닙니다.</p> : null}
                  {charsetIssue && !campaignFieldError ? <p className={styles.fieldError} role="status">{charsetIssue.message}</p> : null}
                  {eventNameCharsetIssue ? <p className={styles.fieldError} role="note">현재 행사명에 문자로 보낼 수 없는 글자가 있습니다. 행사 설정에서 이름을 확인하거나 행사명 삽입을 지워 주세요. 최종 내용은 발송 전에 다시 확인합니다.</p> : null}
                  {charsetCandidateIds.size ? <p className={styles.fieldError} role="note">현재 화면 기준으로 선택한 참가자 {charsetCandidateIds.size}명의 이름에 문자로 보낼 수 없는 글자가 있습니다. 발송 전 서버에서 다시 확인합니다. {" "}<ProductButton type="button" className={styles.textButton} variant="ghost" onClick={() => { setShowSelectedOnly(false); setCharsetCandidatesOnly(true); jumpToRecipientFilter(); window.setTimeout(() => document.getElementById("recipient-charset-reset")?.focus(), 0); }}>이름 확인이 필요한 참가자 보기</ProductButton></p> : null}
                  {campaignDraft.channel !== "ALIMTALK" ? <div className={styles.personalizationTools} role="group" aria-label="개인화 정보 넣기">
                    <span>개인화 정보</span>
                    {["이름", "행사명", "행사일", "티켓링크", "럭키번호"].map(name => {
                      const label = name === "티켓링크" ? "티켓 링크" : name === "럭키번호" ? "럭키 번호" : name;
                      return <ProductButton key={name} type="button" variant="ghost" aria-label={`${label} 넣기`} disabled={messagesLocked} onClick={() => insertPersonalization(name)}>{label}</ProductButton>;
                    })}
                  </div> : null}
                  <p className={styles.help} id="campaign-variables" hidden={campaignDraft.channel === "ALIMTALK"}>
                    {campaignDraft.channel === "ALIMTALK" ? "선택한 템플릿 문구를 그대로 쓰고 개인화 정보만 자동으로 바뀝니다. 문구를 바꾸려면 템플릿 관리에서 승인 내용과 맞추거나 문자로 바꾸세요." : "받는 사람마다 이름 등이 자동으로 바뀝니다."}
                    {campaignDraft.body.includes("{{럭키번호}}") ? <> 럭키 번호는 추첨·투표에서 먼저 발급해야 합니다. <ProductLink className={styles.guideAction} variant="ghost" href={`/console/events/${encodeURIComponent(eventId)}/draws`}>추첨·투표 열기 <ArrowRightIcon /></ProductLink></> : null}
                  </p>
                </div>
                    </div>

                    <fieldset id="campaign-schedule" className={styles.stepSection}>
                      <legend className={styles.sectionTitle}>발송 시점</legend>
                      <OptionCards
                        id="campaign-schedule-choice"
                        legend="보내는 시점"
                        value={effectiveScheduleChoice}
                        options={scheduleCards}
                        columns={3}
                        disabled={messagesLocked}
                        onChange={(value) => chooseSchedule(value === "EVENT" ? (eventDateKnown ? "EVENT" : "DATE") : value === "DATE" ? "DATE" : "NOW")}
                      />
                      {effectiveScheduleChoice === "EVENT" ? <div className={styles.eventOffsetRow}>
                        <div>
                          <label htmlFor="campaign-event-offset">행사 기준</label>
                          <select id="campaign-event-offset" value={eventOffset.days} onChange={(event) => changeEventOffset({ ...eventOffset, days: Number(event.target.value) })}>
                            {EVENT_OFFSET_CHOICES.map(choice => <option key={choice.days} value={choice.days}>{choice.label}</option>)}
                          </select>
                        </div>
                        <div>
                          <label htmlFor="campaign-event-time">시각 (한국 시간)</label>
                          <input id="campaign-event-time" type="time" step={60} value={eventOffset.time} onChange={(event) => { if (/^([01]\d|2[0-3]):[0-5]\d$/.test(event.target.value)) changeEventOffset({ ...eventOffset, time: event.target.value }); }} />
                        </div>
                        <p className={styles.eventOffsetResult} id="campaign-event-result" aria-live="polite">{campaignDraft.scheduled ? `→ ${formatScheduledInput(campaignDraft.scheduled)}` : "행사일을 확인할 수 없습니다."}</p>
                        <p className={styles.help}>행사 날짜가 바뀌면 이 예약도 같은 기준으로 함께 옮겨집니다. 옮긴 시각이 이미 지났다면 발송하지 않고 예약을 취소합니다.</p>
                      </div> : null}
                      {effectiveScheduleChoice === "DATE" ? <div className={styles.dateField}>
                        <label htmlFor="campaign-scheduled">예약 시각 (한국 시간)</label>
                        <input
                          id="campaign-scheduled"
                          ref={scheduleInputRef}
                          type="datetime-local"
                          step={60}
                          value={campaignDraft.scheduled}
                          aria-invalid={campaignFieldError?.field === "scheduled"}
                          aria-describedby={campaignFieldError?.field === "scheduled" ? "campaign-scheduled-error campaign-scheduled-help" : "campaign-scheduled-help"}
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
                              setCampaignFieldError({ field: "scheduled", message: "예약 날짜와 시간을 모두 입력하거나 지워 주세요." });
                            }
                          }}
                        />
                        <p className={styles.help} id="campaign-scheduled-help">
                          {!campaignDraft.scheduled
                            ? "한국 시간 기준입니다. 시각을 입력하지 않으면 즉시 처리합니다."
                            : campaignDraft.simulate
                            ? "한국 시간 기준입니다. 모의 예약은 시각 이후 직접 실행하며, 실행해도 수신자에게 전달되지 않습니다."
                            : "한국 시간 기준입니다."}
                        </p>
                      </div> : null}
                      {scheduledDraft && !simulateDraft && !scheduleBadInput ? (
                        <div className={styles.execution} id="campaign-schedule-mode" role="group" aria-label="예약 실행 방식" data-mode={campaignDraft.scheduleMode} data-ready={campaignDraft.scheduleMode === "AUTO" && serverCanAuto ? "true" : undefined}>
                          <p role="note">
                            {campaignDraft.scheduleMode === "AUTO"
                              ? serverCanAuto
                                ? `→ ${formatScheduledInput(campaignDraft.scheduled)}에 자동으로 나갑니다.`
                                : `→ ${formatScheduledInput(campaignDraft.scheduled)} 예약. 이 서버는 지금 자동 발송이 꺼져 있어, 켜지기 전에는 나가지 않습니다.`
                              : `→ ${formatScheduledInput(campaignDraft.scheduled)} 이후, 발송 기록에서 ‘발송 실행’을 눌러야 나갑니다.${serverCanAuto ? "" : " 이 서버는 자동 발송이 꺼져 있습니다."}`}
                          </p>
                          {campaignDraft.scheduleMode !== "AUTO" && !(state.kind === "ready" && state.integrations.connected) ? (
                            <small className={styles.stepReason} id="campaign-auto-blocked-reason">발송 연결이 없어 자동 발송은 쓸 수 없습니다.</small>
                          ) : (
                            <ProductButton type="button" variant="ghost" className={styles.textButton} onClick={() => chooseScheduleMode(campaignDraft.scheduleMode === "AUTO" ? "MANUAL" : "AUTO")}>
                              {campaignDraft.scheduleMode === "AUTO" ? "직접 실행으로 바꾸기" : "자동 발송으로 바꾸기"}
                            </ProductButton>
                          )}
                        </div>
                      ) : null}
                      {scheduledDraft && simulateDraft && effectiveScheduleChoice !== "DATE" ? <p className={styles.help} role="note">모의 예약은 시각 이후 직접 실행하며, 실행해도 수신자에게 전달되지 않습니다.</p> : null}
                      {campaignFieldError?.field === "scheduled" ? <p className={styles.fieldError} id="campaign-scheduled-error" role="alert">{campaignFieldError.message}</p> : null}
                    </fieldset>

                  <div className={styles.recordName}>
                    <p>기록 이름 <strong>{campaignDraft.title.trim() || autoTitlePreview}</strong></p>
                    <ProductButton type="button" variant="ghost" id="campaign-title-edit" aria-expanded={titleOpen} aria-controls="campaign-title-field" onClick={() => setTitleOpen((open) => !open)}>{titleOpen ? "닫기" : "바꾸기"}</ProductButton>
                    <div id="campaign-title-field" hidden={!titleOpen}>
                      <label className="sr-only" htmlFor="campaign-title">기록 이름</label>
                      <input
                        id="campaign-title"
                        maxLength={100}
                        value={campaignDraft.title}
                        placeholder={autoTitlePreview}
                        aria-invalid={campaignFieldError?.field === "title"}
                        aria-describedby={campaignFieldError?.field === "title" ? "campaign-title-help campaign-title-error" : "campaign-title-help"}
                        onChange={(event) => setCampaignDraft({ ...campaignDraft, title: event.target.value })}
                      />
                      <p className={styles.help} id="campaign-title-help">비워 두면 자동 이름을 씁니다. 장문·사진 문자에는 앞부분이 제목으로 표시됩니다.</p>
                      {campaignFieldError?.field === "title" ? <p className={styles.fieldError} id="campaign-title-error" role="alert">{campaignFieldError.message}</p> : null}
                    </div>
                  </div>
                      <div className={styles.stepSection}><label className={styles.simulateOption}>
                    <input
                      type="checkbox"
                      checked={campaignDraft.simulate}
                      disabled={newOrgSimOnly}
                      title={newOrgSimOnly ? "새 조직에는 발송 수단이 없으므로 모의 기록만 가능합니다. 발송이 연결되면 이 선택은 기본으로 꺼집니다." : undefined}
                      onChange={(event) => { simulateTouchedRef.current = true; setCampaignDraft({ ...campaignDraft, simulate: event.target.checked, scheduleMode: event.target.checked ? "MANUAL" : campaignDraft.scheduleMode }); }}
                    />
                    <span><strong>모의 발송으로 기록</strong><small>{newOrgSimOnly ? "새 조직은 미연동이라 모의 기록만 가능합니다. 발송이 연결되면 이 선택은 기본으로 꺼지고, 실제 발송은 확인 창에서 한 번 더 확인합니다." : !(state.kind === "ready" && state.integrations.connected) ? "발송이 연결되지 않아 기본으로 켜져 있습니다. 끄면 즉시 실제 발송은 할 수 없고 예약 등록만 할 수 있습니다." : "실제 수신자에게 전달되지 않습니다."}</small></span>
                  </label></div>
                  </fieldset>
                  <div className={styles.stepAside}>
                    {renderPreview(campaignDraft, selectedTemplateId, selectedPeople)}
                  </div>
                </div>
                ) : (
                <div className={styles.stepLayout} data-step="review">
                  <fieldset className={`${styles.stepMain} ${styles.composeLock}`} disabled={messagesLocked || compositionPending}>
                    <legend className="sr-only">발송 내용과 수신자</legend>
                    <h3 className={styles.stepTitle} id="campaign-step-heading" tabIndex={-1}>발송 전 최종 확인</h3>
                    <p className={styles.help} id="campaign-review-intro">대상·내용·발송 시점을 검토하세요. 이 단계에서는 아직 발송하지 않습니다.</p>
                    {reviewView ? (
                      <section className={styles.reviewPanel} aria-label="발송 요약">
                        <p className={styles.reviewLines} id="campaign-review-lines">{confirmLines(reviewView.summary)}</p>
                        {reviewTicketInvalid > 0 ? <p className={styles.help} role="note">
                          티켓을 사용할 수 없거나 상태를 확인할 수 없는 수신자 {reviewTicketInvalid}명 · {reviewView.reviewedDraft.simulate ? "모의 기록은 가능하지만 실제 발송 전 확인이 필요합니다." : "실제 발송 전에 티켓을 확인해 주세요."}
                        </p> : null}
                        <dl className={styles.reviewFacts}>
                          <div><dt>행사</dt><dd>{state.eventName}</dd></div>
                          <div><dt>기록 이름</dt><dd>{text(reviewView.payload.title)}</dd></div>
                          <div><dt>발송 시점</dt><dd>{typeof reviewView.payload.scheduled === "string" ? formatDate(reviewView.payload.scheduled) : "지금 바로"}</dd></div>
                          <div><dt>발송 연결</dt><dd>{state.integrations.connected ? `연결됨${state.integrations.sender ? ` · 발신 ${state.integrations.sender}` : ""}` : "미연동"}</dd></div>
                        </dl>
                        <h4 className={styles.reviewListTitle}>수신자 {reviewView.reviewedIds.length}명</h4>
                        <ul className={styles.reviewRecipients} aria-label="수신자 목록" tabIndex={0}>
                          {reviewView.reviewedIds.map((id) => {
                            const person = participantsById.get(id);
                            return <li key={id}><span className={styles.recipientName}>{person?.name ?? "목록에 없는 수신자"}</span><span className={styles.recipientMeta}>{person ? `${person.company ? `${person.company} · ` : ""}${person.group} · ${maskPhone(person.phone)} · ${participantStatusLabel(person.status)}` : "최신 목록에서 확인할 수 없습니다"}</span></li>;
                          })}
                        </ul>
                      </section>
                    ) : null}
                  </fieldset>
                  <div className={styles.stepAside}>
                    {renderPreview(reviewView?.reviewedDraft ?? campaignDraft, reviewView?.reviewedTemplateId ?? selectedTemplateId, reviewView ? reviewView.reviewedIds.flatMap((id) => participantsById.get(id) ?? []) : selectedPeople)}
                  </div>
                </div>
                )}
                {templateUseDialogNode}
                {composeStep === 1 ? (
                <div className={styles.stepFooter}>
                  <p className={styles.stepNote} id="campaign-step-note">{selectedCount === 0 ? "수신자를 선택하세요." : `선택 ${selectedCount}명${outsideVisibleCount > 0 ? ` · 화면 밖 ${outsideVisibleCount}명 포함` : ""}`}</p>
                  <div className={styles.stepActions}>
                    <ProductButton id="campaign-step-next" type="button" variant="primary" disabled={selectedCount === 0 || busyAction !== null || compositionPending} title={selectedCount === 0 ? "수신자를 먼저 고르세요." : undefined} onClick={() => goComposeStep(2)}>
                      {selectedCount > 0 ? `내용 작성 (${selectedCount}명)` : "내용 작성"}
                    </ProductButton>
                  </div>
                </div>
                ) : composeStep === 2 ? (
                <div className={styles.stepFooter}>
                  <div className={styles.stepNoteBlock}>
                    {campaignError && !uncertainCreate ? <p className={styles.fieldError} id="campaign-request-error" role="alert">{campaignError}</p> : null}
                    {ticketLinkInvalidCount > 0 ? <p className={styles.help} role="note">
                      티켓을 사용할 수 없거나 상태를 확인할 수 없는 수신자 {ticketLinkInvalidCount}명 · {simulateDraft ? "모의 기록은 가능하지만 실제 발송 전 확인이 필요합니다." : "실제 발송 전에 티켓을 확인해 주세요."}{" "}
                      <ProductLink variant="ghost" href={`/console/events/${encodeURIComponent(eventId)}/participants?ticket=review`}>티켓 확인이 필요한 참가자 보기</ProductLink>
                    </p> : null}
                    <p className={styles.reviewInvalidated} id="campaign-review-status" role="status" aria-atomic="true">
                      {sendPending && !reviewIsCurrent ? "수신자·발송 내용이나 발송 가능 상태가 바뀌었습니다. 발송 검토를 다시 눌러 주세요." : ""}
                    </p>
                    {immediateRealBlocked && !messagesLocked ? <p className={styles.stepReason} id="campaign-submit-reason">{IMMEDIATE_SEND_NEEDS_CONNECTION}</p> : null}
                    <h3 className="sr-only" id="campaign-review-heading" tabIndex={-1}>발송 전 검토</h3>
                    <p className={styles.reviewSummary} id="campaign-submit-warning" tabIndex={-1}>
                      선택 {selectedCount}명 · {channelLabel(campaignDraft.channel)} · {submitModeLabel}{simulateDraft ? "" : " · 발송은 되돌릴 수 없습니다."}
                      {campaignDraft.channel === "MMS" && !simulateDraft ? " 별도 요금이 발생합니다." : ""}
                      {selectedCount === 0 ? " 수신자를 먼저 고르세요." : ""}
                      {messagesLocked ? ` ${messagesLockReason}` : ""}
                    </p>
                  </div>
                  <div className={styles.stepActions}>
                    <ProductButton id="campaign-step-back" type="button" variant="ghost" disabled={busyAction !== null || compositionPending} onClick={() => goComposeStep(1)}>이전</ProductButton>
                    <ProductButton
                      id="campaign-submit"
                      variant="primary"
                      type="submit"
                      disabled={selectedCount === 0 || busyAction !== null || uploadingImage || messagesLocked || otherCreateReceipt || uncertainMmsUpload || compositionPending || immediateRealBlocked}
                      aria-describedby={campaignError && !uncertainCreate ? "campaign-submit-warning campaign-request-error" : "campaign-submit-warning"}
                      title={messagesLocked ? messagesLockReason : selectedCount === 0 ? "수신자를 먼저 고르세요." : immediateRealBlocked ? IMMEDIATE_SEND_NEEDS_CONNECTION : undefined}
                    >
                      {busyAction === "campaign" ? "요청 중…" : "발송 검토"}
                    </ProductButton>
                  </div>
                </div>
                ) : (
                <div className={styles.stepFooter} data-step="review">
                  <div className={styles.finalGroup} role="group" aria-label="실행 확인" aria-describedby="campaign-review-lines">
                    {sendPending && reviewIsCurrent ? (
                      <label className={styles.ackOption}>
                        <input
                          id="campaign-review-ack"
                          type="checkbox"
                          checked={reviewAcknowledged}
                          disabled={busyAction !== null || compositionPending}
                          onChange={(event) => setAckedPending(event.target.checked ? sendPending : null)}
                        />
                        <span>수신자 {sendPending.reviewedIds.length}명, 내용 및 발송 시점을 확인했습니다.</span>
                      </label>
                    ) : sendPending ? (
                      <p className={styles.reviewInvalidated} id="campaign-review-status" role="status">수신자·발송 내용이나 발송 가능 상태가 바뀌었습니다. 발송 검토를 다시 눌러 주세요.</p>
                    ) : (
                      <p className={styles.stepNote} id="campaign-review-status" role="status">{busyAction === "campaign" ? "서버에 요청을 보내고 있습니다." : "처리 결과를 확인하는 중입니다. 위 안내의 서버 처리 확인을 사용하세요."}</p>
                    )}
                    {campaignError && !uncertainCreate ? <p className={styles.fieldError} id="campaign-request-error" role="alert">{campaignError}</p> : null}
                    <div className={styles.stepActions}>
                      <ProductButton id="campaign-step-back" type="button" variant="ghost" disabled={busyAction !== null || compositionPending} onClick={() => goComposeStep(2)}>이전</ProductButton>
                      {sendPending && !reviewIsCurrent ? (
                        <ProductButton id="campaign-rereview" type="button" variant="primary" disabled={busyAction !== null || compositionPending || messagesLocked} onClick={() => requestCampaignCreate()}>발송 검토 다시 하기</ProductButton>
                      ) : (
                        <ProductButton id="campaign-final" type="button" variant="primary" disabled={!reviewAcknowledged || busyAction !== null || compositionPending} onClick={confirmSend}>
                          {busyAction === "campaign" ? "요청 중…" : reviewView?.confirmLabel ?? "발송 요청"}
                        </ProductButton>
                      )}
                    </div>
                  </div>
                </div>
                )}
              </ValidatedForm>
            </ConsoleSection>
            </div>
            )} templates={(
            <ConsoleSection
              headingId="templates-heading"
              title="템플릿"
              className={`${styles.templateSection} ${styles.bareHead}`}
            >
              {templateNotice ? <ConsoleNotice tone="success" role="status">{templateNotice}</ConsoleNotice> : null}
              {templateError && !pendingTemplate ? <ConsoleNotice tone="danger" role="alert">{templateError}</ConsoleNotice> : null}
              {pendingTemplate ? <section className={styles.sendRecovery} aria-labelledby="template-recovery-heading">
                <h2 id="template-recovery-heading" tabIndex={-1}>{pendingTemplate.command === "template.save" ? "템플릿 저장 확인 필요" : pendingTemplate.payload.archived ? "템플릿 보관 확인 필요" : "템플릿 복원 확인 필요"}</h2>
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
              <div className={styles.templateManager} id="template-details" data-empty={state.templates.length === 0 ? true : undefined}>
                <div className={styles.templateLibraryTools}>
                  <label><span className="sr-only">템플릿 이름·내용 검색</span><input id="template-search" type="search" maxLength={120} placeholder="이름·내용으로 템플릿 찾기" value={templateQuery} onChange={event => setTemplateQuery(event.target.value)} /></label>
                  <label><span className="sr-only">템플릿 상태</span><select id="template-scope" value={templateScope} onChange={event => setTemplateScope(event.target.value)}>
                    <option value="ACTIVE">사용 중 ({activeTemplates.length})</option><option value="ARCHIVED">보관됨 ({state.templates.length - activeTemplates.length})</option><option value="ALL">전체 ({state.templates.length})</option>
                  </select></label>
                  <span role="status" aria-live="polite">{visibleTemplates.length}개</span>
                </div>
                {templateArchiveConfirm ? <div className={styles.templateArchiveReview}>
                  <ConsoleConfirm summary={confirmLines(`〈${templateArchiveConfirm.name}〉 템플릿을 보관할까요?\n\n새 메시지의 선택 목록에서 숨깁니다. 기존 발송 기록과 등록된 예약은 바뀌지 않으며 보관 목록에서 복원할 수 있습니다. 작성 중인 내용은 이 화면에 유지합니다.`)} confirmLabel="템플릿 보관" busy={busyAction !== null || templateRecoveryLocked || messagesLocked} onConfirm={() => { void changeTemplateArchive(templateArchiveConfirm, true); }} onCancel={() => setTemplateArchiveConfirm(null)} />
                </div> : null}
                <div className={styles.templateListPanel}>
                  {visibleTemplates.length ? <ul className={styles.templateList} tabIndex={0} aria-label="메시지 템플릿 목록">
                    {visibleTemplates.map(template => <li key={template.id} className={styles.templateRow} data-template-id={template.id}>
                      <div className={styles.templateSummary}>
                        <strong>{template.name}</strong><span>{familyLabel(template.channel)}</span>
                        {template.description ? <small>{template.description}</small> : null}
                        {template.archived ? <small>보관됨</small> : null}
                        {template.channel === "ALIMTALK" ? <small>승인 ID {template.solapiTemplateId ? "등록됨" : "미등록"}</small> : null}
                      </div>
                      <div className={styles.templateActions}>
                        {!template.archived ? <ProductButton type="button" variant="secondary" disabled={messagesLocked || templateRecoveryLocked || busyAction !== null} onClick={() => useTemplate(template)}>사용</ProductButton> : null}
                        <ProductButton type="button" variant="secondary" disabled={template.archived || templateRecoveryLocked || busyAction !== null} onClick={() => requestTemplateEdit(template)} icon={<PencilIcon />}>{messagesLocked ? "내용 보기" : "편집"}</ProductButton>
                        <ProductButton type="button" variant="secondary" disabled={messagesLocked || templateRecoveryLocked || busyAction !== null} onClick={() => { if (template.archived) void changeTemplateArchive(template, false); else { setTemplateEditConfirm(null); setTemplateResetConfirm(false); setTemplateArchiveConfirm({ ...template }); } }}>{template.archived ? "복원" : "보관"}</ProductButton>
                      </div>
                    </li>)}
                  </ul> : <div className={styles.templateLibraryEmpty}>
                    <p className={styles.help}>{state.templates.length === 0 ? "자주 쓰는 안내를 저장해 두면 다음 발송에 다시 사용할 수 있습니다." : templateScope === "ARCHIVED" && !templateSearch ? "보관된 템플릿이 없습니다. 사용하지 않는 문구를 보관하면 여기에 표시됩니다." : "조건에 맞는 템플릿이 없습니다."}</p>
                    {state.templates.length > 0 ? <ProductButton type="button" className={styles.textButton} variant="ghost" onClick={() => { setTemplateQuery(""); setTemplateScope("ACTIVE"); }}>검색·필터 초기화</ProductButton> : null}
                  </div>}
                </div>

                <ValidatedForm className={uiStyles.formStack} onSubmit={saveTemplate}>
                  {templateEditConfirm ? <ConsoleConfirm summary={`작성 중인 내용을 비우고 〈${templateEditConfirm.name}〉 템플릿을 편집할까요?`} confirmLabel="선택한 템플릿 편집" onConfirm={() => {
                    const latest = state.templates.find(item => item.id === templateEditConfirm.id);
                    if (!latest || latest.archived || latest.version !== templateEditConfirm.version) { setTemplateEditConfirm(null); setTemplateError("템플릿이 변경됐습니다. 목록을 새로고침한 뒤 다시 선택하세요."); return; }
                    openTemplateEditor(latest);
                  }} onCancel={() => setTemplateEditConfirm(null)} /> : null}
                  {templateResetConfirm ? <ConsoleConfirm summary="작성 중인 템플릿 내용을 비우고 새로 작성할까요? 저장된 템플릿은 바뀌지 않습니다." confirmLabel="내용 비우고 새로 작성" onConfirm={clearTemplateDraft} onCancel={() => setTemplateResetConfirm(false)} /> : null}
                  {editingTemplate?.archived ? <div className={styles.templateLibraryEmpty}><p className={styles.help}>보관된 템플릿입니다. 입력은 유지하며 복원한 뒤 수정할 수 있습니다.</p><ProductButton type="button" variant="secondary" disabled={messagesLocked || templateRecoveryLocked || busyAction !== null} onClick={requestNewTemplate}>새 템플릿 작성</ProductButton></div> : null}
                  <fieldset className={styles.composeLock} disabled={messagesLocked || templateRecoveryLocked || busyAction === "template" || editingTemplate?.archived}>
                  <h3>{messagesLocked ? "템플릿 내용" : templateDraft.id ? "템플릿 수정" : "새 템플릿"}</h3>
                  <div>
                    <label htmlFor="template-name">템플릿 이름</label>
                    <input
                      id="template-name"
                      maxLength={80}
                      required
                      value={templateDraft.name}
                      aria-invalid={templateFieldError?.field === "name"}
                      aria-describedby={templateFieldError?.field === "name" ? "template-name-error" : undefined}
                      onChange={(event) => setTemplateDraft({ ...templateDraft, name: event.target.value })}
                    />
                    {templateFieldError?.field === "name" ? <p className={styles.fieldError} id="template-name-error" role="alert">{templateFieldError.message}</p> : null}
                  </div>
                  <div>
                    <label htmlFor="template-description">설명 (선택)</label>
                    <input
                      id="template-description"
                      maxLength={80}
                      value={templateDraft.description}
                      placeholder="예: 입장 전날 저녁에 보내는 기본 안내"
                      aria-describedby="template-description-help"
                      onChange={(event) => setTemplateDraft({ ...templateDraft, description: event.target.value })}
                    />
                    <p className={styles.help} id="template-description-help">보낼 때 템플릿 카드에 한 줄로 보입니다. 받는 사람에게는 나가지 않습니다.</p>
                  </div>
                  <div>
                    <ConsoleChoiceGroup layout="compare" id="template-channel" label="보내는 방법" value={templateDraft.channel === "ALIMTALK" ? "ALIMTALK" : "SMS"}
                      options={TEMPLATE_CHANNEL_CHOICES} invalid={templateFieldError?.field === "channel"}
                      describedBy={templateFieldError?.field === "channel" ? "template-channel-error" : undefined}
                      onChange={(channel) => setTemplateDraft({ ...templateDraft, channel })} />
                    {templateFieldError?.field === "channel" ? <p className={styles.fieldError} id="template-channel-error" role="alert">{templateFieldError.message}</p> : null}
                  </div>
                  {templateDraft.channel === "ALIMTALK" ? (
                    <div>
                      <label htmlFor="template-solapi-id">공급사 승인 ID (Solapi)</label>
                      <input
                        id="template-solapi-id"
                        maxLength={120}
                        required
                        value={templateDraft.solapiTemplateId}
                        aria-invalid={templateFieldError?.field === "solapiTemplateId"}
                        aria-describedby={templateFieldError?.field === "solapiTemplateId" ? "template-solapi-id-error" : undefined}
                        onChange={(event) => setTemplateDraft({ ...templateDraft, solapiTemplateId: event.target.value })}
                      />
                      {templateFieldError?.field === "solapiTemplateId" ? <p className={styles.fieldError} id="template-solapi-id-error" role="alert">{templateFieldError.message}</p> : null}
                    </div>
                  ) : null}
                  <div>
                    <label htmlFor="template-body">메시지 내용</label>
                    <textarea data-resize-none="true"
                      id="template-body"
                      maxLength={2000}
                      required
                      rows={3}
                      value={templateDraft.body}
                      aria-invalid={templateFieldError?.field === "body"}
                      aria-describedby={templateFieldError?.field === "body" ? "template-body-error template-variables" : "template-variables"}
                      onChange={(event) => setTemplateDraft({ ...templateDraft, body: event.target.value })}
                    />
                    <div className={styles.varChips} role="group" aria-label="변수 넣기">
                      {TEMPLATE_VARIABLE_NAMES.map(name => <button key={name} type="button" className={styles.varChip} disabled={messagesLocked || templateRecoveryLocked || busyAction === "template" || Boolean(editingTemplate?.archived)} onClick={() => insertTemplateVariable(name)}>{`{{${name}}}`}</button>)}
                    </div>
                    <p className={styles.help} id="template-variables">위 변수를 누르면 커서 위치에 들어갑니다. 받는 사람마다 이름·행사 정보로 바뀝니다. 럭키번호는 추첨·투표에서 먼저 발급하세요.</p>
                    {templateDraft.channel === "ALIMTALK" ? <p className={styles.help}>공급사(Solapi)에서 승인받은 ID와 문구를 확인해 등록하세요. 승인 문구의 {"#{이름}"} 같은 변수는 위의 {"{{이름}}"} 형식으로 입력하며, 변수명은 제공된 개인화 정보와 같아야 합니다.</p> : null}
                    {templateFieldError?.field === "body" ? <p className={styles.fieldError} id="template-body-error" role="alert">{templateFieldError.message}</p> : null}
                  </div>
                  {templateFieldError && !FIELD_LABELS[templateFieldError.field] ? <p className={styles.fieldError} role="alert">{templateFieldError.message}</p> : null}
                  <ConsoleFormActions>
                    <ProductButton variant="primary" type="submit" disabled={busyAction !== null || messagesLocked} title={messagesLocked ? messagesLockReason : undefined}>
                      {busyAction === "template" ? "저장 중…" : templateDraft.id ? "템플릿 저장" : "템플릿 추가"}
                    </ProductButton>
                    {templateDraft.id ? (
                      <ProductButton type="button" className={styles.textButton} variant="ghost" onClick={requestNewTemplate} icon={<PlusIcon />}>새로 작성</ProductButton>
                    ) : null}
                  </ConsoleFormActions>
                  </fieldset>
                </ValidatedForm>
              </div>
            </ConsoleSection>
            )} autoNotify={(
              <AutoNotifyPanel
                eventId={eventId}
                rules={state.autoNotify}
                canWrite={state.canWriteMessages && !messagesLocked && busyAction === null}
                active={state.integrations.connected && state.messageSchedule?.autoConfigured === true}
                serverNote={`${state.integrations.connected ? "" : "발송 연결이 없어 지금은 보내지 않습니다. "}${scheduleStatusWithTime(state.messageSchedule)} 켜 두면 보내기 전에 연락처·문자 글자·티켓 링크를 확인한 뒤 보냅니다.`}
                preview={(body) => previewMessageParts(body, state.eventName, state.eventDate)}
                scheduledReminders={scheduledManualReminders}
                onSaved={() => void refresh(true)}
              />
            )} history={renderHistory("history")} scheduled={renderHistory("scheduled")} />
        </>
      )}
    </ConsolePage>
  );
}

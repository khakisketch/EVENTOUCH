import { findSmsTextIssue } from "../../../../../../lib/sms-text-validation.cjs";
import { BASIC_TEMPLATES } from "../../../../../../lib/basic-templates.cjs";
import { hasValidScheduledInstant, isOverdueManualMessage, messageNeedsAttention } from "../../../../../../lib/message-attention";
import type { CloseSnapshot } from "../../../../console-event-close";
import type { ConsoleEventMeta } from "../../../../console-ui/ConsolePageHeader";
import type { ConsoleStateReason } from "../../../../console-ui/ConsoleStatePanel";
import type { StatusPillTone } from "../../../../console-ui/StatusPill";
import type { AutoNotifyRules } from "../AutoNotifyPanel";

// Provider MMS photo limit (JPEG). Photos above it are shrunk in the browser first.
const MMS_IMAGE_MAX_BYTES = 200000;
// Approved 알림톡 templates are shown as cards while there are a few; a longer, data-driven list stays the native
// select (UX-CONTRACT: a list that grows with data is never laid out as radios).
const ALIMTALK_CARD_LIMIT = 6;

// 알림톡 아래의 링크 버튼. 주소는 서버가 만든다(server/alimtalk-buttons.js와 같은 값).
type TemplateButton = { name: string; target: "TICKET" | "HOME" | "GUIDE" | "URL"; url?: string };
const ALIMTALK_BUTTON_LIMIT = 5;
const ALIMTALK_BUTTON_TARGETS: readonly { value: TemplateButton["target"]; label: string }[] = [
  { value: "TICKET", label: "입장 QR 티켓" },
  { value: "HOME", label: "참가자 홈" },
  { value: "GUIDE", label: "행사 안내" },
  { value: "URL", label: "직접 입력" },
];

type Template = {
  id: string;
  name: string;
  channel: string;
  body: string;
  solapiTemplateId: string;
  // Optional one-line note on when to use it; shown on the compose cards.
  description: string;
  archived: boolean;
  version: number;
  /** Kakao category code used for the review request. */
  category: string;
  buttons: TemplateButton[];
  /** Kakao review of an alimtalk template written here; null when none was requested. */
  review: { status: string; reason: string; requestedAt: string; decidedAt: string } | null;
  /** The approved template this one is a changed version of; it takes that one's place once Kakao approves it. */
  replaces: string;
};
// notEntered: a confirmed-known "never came in" state from the bootstrap's
// attendance fields (inside/everIn). Unknown or under-review presence is not
// counted, so the 미입장 preset never guesses.
type Participant = { id: string; name: string; company: string; group: string; phone: string; status: string; reviewVersion: string; ticketReview: string; notEntered: boolean; entered: boolean };
function recipientEligible(person: Participant): boolean {
  return person.status.toUpperCase() !== "CANCELLED" && person.ticketReview !== "cancelled";
}
type Delivery = { participantId: string; name: string; status: string; at: string; resultMatchUnconfirmed: boolean; genericProviderResult: string; manualProviderReview: string; snapshotPhone: string; reference: string | null; error: string; statusCode: string };
type Campaign = {
  id: string;
  title: string;
  channel: string;
  body: string;
  templateId: string;
  recipientIds: string[];
  status: string;
  // Server-affirmed marker (W20): a cancelled reservation that provably never
  // reached the provider. Only === true counts; every other value (including
  // a missing field on legacy rows) reads as not safe.
  reservationReloadSafe: boolean;
  scheduled: string;
  scheduleMode: "MANUAL" | "AUTO";
  // Event-relative reservation rule (days before the event date, Korea time)
  // and what the server did the last time the event date changed.
  scheduleAnchor: { days: number; time: string } | null;
  scheduleFollow: "MOVED" | "CANCELLED_PAST" | null;
  simulate: boolean;
  smsFallback: boolean;
  at: string;
  attempts: number;
  acceptedCount: number | null;
  submissionUnconfirmed: boolean;
  recipientChangeCount: number;
  recipientRoutingReviewed: boolean;
  ticketLinkProblemCount: number;
  ticketLinkProblemUnknown: boolean;
  alimtalkUnsupported: boolean;
  mmsUnsupported: boolean;
  personalizedTextTooLongCount: number;
  smsTextProblemCount: number;
  smsTextProblemField: string;
  smsTextProblemUnknown: boolean;
  smsTextReloadSafe: boolean;
  deliveryUnconfirmed: boolean;
  providerGroupId: string;
  genericTransport: boolean;
  genericAttemptActive: boolean | null;
  genericSubmissionUnconfirmed: boolean;
  submissionId: string | null;
  providerKind: string;
  imageFileId: string;
  imageName: string;
  deliveries: Delivery[];
};
type ReadyState = {
  kind: "ready";
  closeSnapshot: CloseSnapshot;
  eventName: string;
  eventDate: string;
  stage: string;
  eventMeta: ConsoleEventMeta;
  canManage: boolean;
  canWriteMessages: boolean;
  canArchive: boolean;
  integrations: { connected: boolean; sender: string; provider: string; orgIsolated: boolean };
  messageSchedule: MessageSchedule | null;
  participants: Participant[];
  templates: Template[];
  campaigns: Campaign[];
  autoNotify: AutoNotifyRules;
};
type RecipientChange = { id: string; name: string; currentName: string | null; identityPhone: string; reasons: string[]; beforeStatus: string | null; afterStatus: string | null; beforeGroup: string | null; afterGroup: string | null; beforePhone: string | null; afterPhone: string | null };
type ChangeDetails = { available: boolean; changes: RecipientChange[] };
type MessageSchedule = { observedAt: string; autoConfigured: boolean; eligibleForAuto: boolean; workerStarted: boolean; lastAttemptAt: string; lastResult: string; blocked: Array<{ id: string; reason: string; missing: number }> };
type WorkspaceState = { kind: "loading" } | { kind: "failed"; message: string; reason?: ConsoleStateReason } | ReadyState;
type TemplateDraft = {
  id: string;
  name: string;
  channel: string;
  body: string;
  solapiTemplateId: string;
  description: string;
  category?: string;
  buttons?: TemplateButton[];
  version?: number;
  replaces?: string;
};
type TemplateCommand = "template.save" | "template.archive" | "template.review-request" | "template.review-check";
type TemplateAttempt = { eventId: string; id: string; command: TemplateCommand; fingerprint: string; payload: Record<string, unknown>; draft: TemplateDraft; target?: Template };
type CampaignDraft = {
  title: string;
  channel: string;
  body: string;
  scheduled: string;
  scheduleMode: "MANUAL" | "AUTO";
  simulate: boolean;
  smsFallback: boolean;
  imageFileId: string;
  imageName: string;
  /** 캠페인 변수 칸(프로그램 이름·시간·장소): 문구가 쓰는 칸만 서버로 보낸다. */
  variables?: Record<string, string>;
};
type CommandResult = Record<string, unknown>;
type ServerError = { message: string; field: string | null; index?: number };
type CampaignFieldError = { message: string; field: string; index?: number };
// In-place confirm for the compose submit: the validated payload snapshot
// plus the exact summary the operator confirms. Immutable state references
// bind that confirmation to the draft/selection the operator reviewed.
type SendPending = {
  eventId: string;
  payload: Record<string, unknown>;
  id: string;
  summary: string;
  confirmLabel: string;
  reviewedDraft: CampaignDraft;
  reviewedIds: string[];
  reviewedTemplateId: string;
  reviewedAttachmentRevision: number;
  // The provider state and the schedule card the review was made under: a change of either makes it stale (결정 2, M4).
  reviewedConnected: boolean;
  reviewedScheduleChoice: "NOW" | "EVENT" | "DATE";
  reviewedEventOffset: EventOffset;
};
type ProviderCheckAttempt = {
  eventId: string; id: string; name: string; uncertain: boolean;
  payload: { id: string; participantId: string; outcome: "ACCEPTED" | "NOT_ACCEPTED"; expectedSubmissionId: string | null };
};

function recipientVersionsMatch(pending: SendPending, people: Participant[]): boolean {
  const versions = pending.payload.expectedRecipientVersions;
  const current = new Map(people.filter(recipientEligible).map(person => [person.id, person.reviewVersion]));
  return Array.isArray(versions) && pending.reviewedIds.every((id, index) => current.get(id) === versions[index]);
}

const EMPTY_TEMPLATE: TemplateDraft = {
  id: "",
  name: "",
  channel: "SMS",
  body: "",
  solapiTemplateId: "",
  description: "",
};
const EMPTY_CAMPAIGN: CampaignDraft = {
  title: "",
  channel: "SMS",
  body: "",
  scheduled: "",
  scheduleMode: "MANUAL",
  simulate: false,
  smsFallback: true,
  imageFileId: "",
  imageName: "",
};

// 알림톡의 행사일은 서버도 이 모양으로 보낸다(koreanDate): "2026-06-13" → "2026년 6월 13일(토)".
function alimtalkDate(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return value;
  const day = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return `${Number(match[1])}년 ${Number(match[2])}월 ${Number(match[3])}일(${"일월화수목금토"[day.getUTCDay()]})`;
}
// 행사 날짜를 쓰는 문구에만 행사 시간·장소를 미리 채운다. 프로그램 안내처럼 다른 시간을 적는 문구는 비워 둔다.
function eventVariables(body: string, meta: { start?: string; end?: string; venue?: string }): Record<string, string> {
  if (!body.includes("{{행사일}}")) return {};
  return {
    ...(meta.start && meta.end ? { 시간: `${meta.start} ~ ${meta.end}` } : {}),
    ...(meta.venue ? { 장소: meta.venue.slice(0, 100) } : {}),
  };
}

// 알림톡을 처음 만들 때 고르는 기본 문구(2026-12-23 소유자가 준 두 알림톡의 모양). 고른 뒤 모두 고칠 수 있다.
type AlimtalkStarter = { key: string; name: string; hint: string; category: string; body: string; buttons: TemplateButton[] };
const ALIMTALK_STARTERS: readonly AlimtalkStarter[] = [
  { key: "guide", name: "행사 안내", hint: "일시·장소와 참여 플랫폼 버튼", category: "004001",
    body: "{{이름}}님, 안녕하세요.\n{{행사명}}에 참가 신청해 주셔서 감사합니다.\n\n■ 행사 정보\n- 일시 : {{행사일}} {{시간}}\n- 장소 : {{장소}}\n- 주요 프로그램 : {{프로그램이름}}\n\n공지사항과 세부 안내는 아래 '참여 플랫폼' 버튼에서 확인해 주세요.\n\n* 행사 당일 등록데스크에서 모바일 티켓(개인 QR)을 보여 주시기 바랍니다.\n\n※ 이 메시지는 {{행사명}}에 참가 신청하신 분께 발송되었습니다.",
    buttons: [{ name: "참여 플랫폼", target: "HOME" }] },
  { key: "entry-qr", name: "입장 QR 안내", hint: "입장 QR코드·행사 안내 버튼", category: "004004",
    body: "{{이름}}님께서 참가 신청하신 {{행사명}}의 입장용 QR코드가 발급되었습니다.\n\n아래 안내를 확인하시고 잊지 말고 참석해 주시기 바랍니다.\n\n[행사 개요]\n\n■ 행사명\n{{행사명}}\n\n■ 일시\n{{행사일}} {{시간}}\n\n■ 장소\n{{장소}}\n\n[행사 입장 안내]\n\n등록데스크에서 아래 '입장 QR코드'를 보여 주시고, 명찰을 받으신 후 입장해 주시기 바랍니다.\n\n본 알림톡은 신청하실 때 적은 전화번호로 발송됩니다. 번호가 잘못 적혀 본인이 아닌 분께 도착했다면 양해 부탁드리며, 메시지를 삭제해 주세요. 감사합니다.",
    buttons: [{ name: "입장 QR코드", target: "TICKET" }, { name: "행사 안내", target: "GUIDE" }] },
];

// Illustrative values never contain a real ticket bearer or recipient data.
// Sending and SMS/LMS classification still use the server's real values.
function previewMessageExample(body: string, eventName: string, eventDate: string, personName = "홍길동", extra: Record<string, string> = {}): string {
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
  return body.replace(/\{\{([^{}\s]+)\}\}/g, (_match, key: string) => Object.hasOwn(values, key) ? values[key] : extra[key] || `[${key}]`);
}

// Reopened 2026-11-23 (owner decision): one-screen checklist composer.
// Audience presets come first (A), content can start from a purpose template
// (B's purposes as a loader, not a separate screen), and the four zones sit
// on one screen (C). A purpose is what one of the five basic templates also fills in
// (who and when); its name and text come from 「템플릿 설정」. It never sends.
type AudiencePreset = "approved" | "not-entered" | "pending";
type EventOffset = { days: number; time: string };
type PurposeTemplate = { key: string; label: string; hint: string; body: string; audience: AudiencePreset | null; schedule: EventOffset | null };
const PURPOSE_TEMPLATES: readonly PurposeTemplate[] = BASIC_TEMPLATES.map(({ id, name, description, body, audience, schedule }) => ({ key: id, label: name, hint: description, body, audience, schedule }));
/** A basic template as it now reads, with who and when it fills in; null for a template of the event's own. */
function purposeOf(template: Template): PurposeTemplate | null {
  const purpose = template.channel === "ALIMTALK" ? undefined : PURPOSE_TEMPLATES.find((item) => item.key === template.id);
  return purpose ? { ...purpose, label: template.name, hint: template.description, body: template.body } : null;
}
const EVENT_OFFSET_CHOICES = [
  { days: 3, label: "행사 3일 전" },
  { days: 2, label: "행사 2일 전" },
  { days: 1, label: "행사 하루 전" },
  { days: 0, label: "행사 당일" },
  { days: -1, label: "행사 다음 날" },
] as const;
// Event-relative scheduling computes one Korea-time datetime-local value from
// the event date. The server stores that absolute time plus the rule
// (scheduleAnchor), so a later change to the event date moves the reservation
// by the same rule, or cancels it when the new time has already passed.
export function eventOffsetLabel(anchor: { days: number; time: string }): string {
  const known = EVENT_OFFSET_CHOICES.find(choice => choice.days === anchor.days);
  const day = known ? known.label : anchor.days > 0 ? `행사 ${anchor.days}일 전` : `행사 ${-anchor.days}일 후`;
  return `${day} ${anchor.time}`;
}
export function eventRelativeSchedule(eventDate: string, offset: EventOffset): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(eventDate);
  if (!match || !/^([01]\d|2[0-3]):[0-5]\d$/.test(offset.time)) return "";
  const day = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) - offset.days));
  if (Number.isNaN(day.getTime())) return "";
  return `${day.toISOString().slice(0, 10)}T${offset.time}`;
}
function koreaToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
// Records need a title; the operator no longer has to invent one. An empty
// title becomes "<purpose or 안내 메시지> · M/D" (the send day, Korea time).
export function autoCampaignTitle(purposeLabel: string, scheduled: string, today: string): string {
  const day = /^\d{4}-(\d{2})-(\d{2})/.exec(scheduled || today);
  return `${purposeLabel || "안내 메시지"}${day ? ` · ${Number(day[1])}/${Number(day[2])}` : ""}`;
}

const FIELD_LABELS: Record<string, string> = {
  name: "템플릿 이름",
  channel: "메시지 채널",
  body: "메시지 내용",
  solapiTemplateId: "공급사 승인 ID",
  title: "발송 제목",
  templateId: "승인된 알림톡 템플릿",
  imageFileId: "첨부 이미지",
  ids: "발송 대상",
  scheduled: "예약 시각",
  scheduleAnchor: "행사 기준 예약",
  buttons: "버튼",
};
const ATTENTION_STATUSES = ["FAILED", "PARTIAL", "NEEDS_CONNECTION"];
// The shared attention contract includes overdue reservations, unconfirmed
// outcomes and server-reported blockers. Timezone-free dates are never due.
function isOverdue(campaign: Campaign, now: number): boolean {
  // An unzoned legacy value cannot be placed on a timeline reliably.
  if (campaign.scheduled && !hasValidScheduledInstant(campaign.scheduled)) return false;
  try {
    return isOverdueManualMessage(campaign as unknown, now);
  } catch {
    return (
      campaign.status === "SCHEDULED" &&
      Boolean(campaign.scheduled) &&
      Number.isFinite(Date.parse(campaign.scheduled)) &&
      Date.parse(campaign.scheduled) <= now
    );
  }
}
function needsAttention(campaign: Campaign, now: number): boolean {
  if (campaign.submissionUnconfirmed ||
    (campaign.status === "SENDING" && campaign.deliveries.some(delivery => delivery.resultMatchUnconfirmed))) return true;
  if (campaign.status === "SCHEDULED" && !hasValidScheduledInstant(campaign.scheduled)) return true;
  try {
    return messageNeedsAttention(campaign as unknown, now);
  } catch {
    return ATTENTION_STATUSES.includes(campaign.status) || isOverdue(campaign, now);
  }
}
// 「명단에서 고르기」 팝업의 좁혀 보기. 사람이 있는 항목만 보인다(전체·참가 확정은 늘 보인다).
const RECIPIENT_STATUS_OPTIONS = [
  { value: "ALL", label: "전체" },
  { value: "APPROVED", label: "참가 확정" },
  { value: "NOT_ENTERED", label: "아직 입장 안 함" },
  { value: "ENTERED", label: "입장함" },
  { value: "PENDING", label: "승인 대기" },
  { value: "WAITLIST", label: "대기 명단" },
];
export function matchesRecipientFilter(person: Pick<Participant, "status" | "notEntered" | "entered">, filter: string): boolean {
  if (filter === "ALL") return true;
  if (filter === "NOT_ENTERED") return person.status === "APPROVED" && person.notEntered;
  if (filter === "ENTERED") return person.entered;
  return person.status === filter;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function text(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}


// V3.3 결정 2 (owner 2026-12-02): an unknown provider state reads as not connected (parseOrgIntegrations never reports an unknown shape as
// connected). Without a connection an immediate real send is not offered; a mock record and a real reservation (run by hand, checked
// again by the server when it runs) are.
export function immediateRealSendBlocked(args: { connected: boolean; simulate: boolean; scheduled: boolean }): boolean {
  return args.connected !== true && !args.simulate && !args.scheduled;
}
const IMMEDIATE_SEND_NEEDS_CONNECTION = "발송 연결이 없어 지금은 바로 보낼 수 없습니다. 연습 기록으로 남기거나 예약하세요. 예약은 연결한 뒤 직접 보내야 나갑니다.";
const ALIMTALK_FALLBACK_NOTICE = "알림톡 미전달 시 문자(SMS/LMS)로 대체 발송을 시도합니다. 대체 문자 요금이 적용될 수 있습니다.";
const ALIMTALK_NO_FALLBACK_NOTICE = "알림톡을 전달하지 못해도 문자로 대체 발송하지 않습니다.";

// Only the Solapi integration uses the documented SMS restriction. This is a
// partial check, not proof that every other character can be delivered.
function campaignCharsetIssue(draft: CampaignDraft, provider: string): CampaignFieldError | null {
  if (provider !== "solapi" || draft.simulate || (draft.channel === "ALIMTALK" && !draft.smsFallback)) return null;
  const body = findSmsTextIssue(draft.body);
  if (body) return draft.channel === "ALIMTALK"
    ? { field: "smsFallback", message: "이 템플릿에는 대체 문자로 보낼 수 없는 문자 또는 제어문자가 있습니다. 문자 대체를 끄거나 다른 승인 템플릿을 선택하세요." }
    : { field: "body", index: body.index, message: "문자로 보낼 수 없는 문자 또는 제어문자가 있습니다. 표시된 위치를 확인하고 수정하세요." };
  // The title is truncated to 40 bytes and exists only for a recipient whose
  // final text becomes LMS/MMS. The server checks that actual sent prefix
  // after personalization, avoiding false rejections for short SMS.
  return null;
}
const MESSAGE_CHANNEL_CHOICES = [
  { value: "SMS", label: "문자", description: "내용 길이에 따라 SMS/LMS를 자동 결정합니다. 사진을 첨부하면 MMS로 보냅니다." },
  { value: "ALIMTALK", label: "카카오 알림톡", description: "승인된 알림톡 템플릿을 선택하고 미전달 시 문자 대체 여부를 정합니다." },
] as const;
const TEMPLATE_CHANNEL_CHOICES = MESSAGE_CHANNEL_CHOICES.map(choice => ({ ...choice,
  description: choice.value === "SMS" ? "사진은 발송할 때 첨부합니다. 내용과 사진에 따라 문자 유형이 자동 결정됩니다." : "카카오가 승인한 문구만 보낼 수 있습니다.",
}));
function textFamilyChannel(channel: string, imageFileId: string): string {
  return channel === "ALIMTALK" ? "ALIMTALK" : imageFileId ? "MMS" : "SMS";
}

// Reopened 2026-11-26: 사진 문자 is a card the operator chooses before the photo exists, so a draft that
// already chose it stays 사진 문자 when a template or purpose text is loaded.
export function keepTextFamily(current: { channel: string; imageFileId: string }, wanted: string): string {
  if (wanted === "ALIMTALK") return "ALIMTALK";
  return current.imageFileId || current.channel === "MMS" ? "MMS" : "SMS";
}
// A reservation goes out by itself only where this server can really run it; elsewhere it waits for 「지금 보내기」.
export function scheduleModeDefault(schedule: MessageSchedule | null, connected: boolean): "AUTO" | "MANUAL" {
  return Boolean(schedule?.eligibleForAuto && schedule.autoConfigured && schedule.workerStarted && connected) ? "AUTO" : "MANUAL";
}
// 채널 표기 어휘(의도적 구분, 혼용 아님):
// - familyLabel: 과금·발송 계열 구분(문자 vs 카카오 알림톡). 수신자 선택·검토 요약에 사용.
// - channelLabel: 확정된 전송 유형 표시(SMS/LMS/MMS/알림톡). 발송 확인 문구·이력에 사용.
// - authoringTypeLabel: 작성 중 미리보기의 유형 힌트. 작성 화면에만 사용.
function familyLabel(channel: string): string {
  return channel === "ALIMTALK" ? "카카오 알림톡" : "문자";
}
function authoringTypeLabel(channel: string): string {
  return channel === "ALIMTALK" ? "카카오 알림톡" : channel === "MMS" ? "MMS · 사진 첨부" : "SMS/LMS · 내용에 따라 자동";
}

function channelLabel(channel: string): string {
  switch (channel) {
    case "LMS": return "LMS · 장문";
    case "MMS": return "MMS · 사진";
    case "ALIMTALK": return "알림톡";
    case "SMS": return "문자";
    default: return "채널 확인 필요";
  }
}


function scheduleModeNotice(mode: "MANUAL" | "AUTO"): string {
  return mode === "AUTO"
    ? "예약 시각 이후 자동 발송을 시도합니다. 자동 실행 설정이나 발송 연결이 꺼져 있으면 처리되지 않으며, 나중에 설정을 켜면 발송될 수 있습니다."
    : "예약 시각이 지나면 「지금 보내기」를 눌러야 나갑니다.";
}

function scheduleServerStatus(value: MessageSchedule | null): string {
  if (!value) return "이 서버의 예약 실행 설정을 확인할 수 없습니다.";
  if (!value.eligibleForAuto) return "이 조직은 현재 자동 예약 실행 대상이 아닙니다.";
  if (!value.autoConfigured) return "이 서버의 예약 자동 실행 설정이 꺼져 있습니다.";
  if (!value.workerStarted) return "이 서버에서 자동 실행 설정은 켜져 있으나 작업자 시작을 확인하지 못했습니다.";
  const result = value.lastResult === "ok" ? "최근 점검 완료"
    : value.lastResult === "failed" ? "최근 점검 실패"
      : value.lastResult === "skipped" ? "최근 점검 건너뜀"
        : value.lastResult === "running" ? "점검 중" : "아직 점검 전";
  return `이 서버의 예약 자동 실행 설정이 켜져 있습니다. ${result}${value.lastAttemptAt ? ` · ${formatDate(value.lastAttemptAt)}` : ""}.`;
}

// 조회 시각은 상태 문장에 섞지 않고 문장 밖에 따로 둔다.
function scheduleCheckedAt(value: MessageSchedule | null): string {
  return value?.observedAt ? `확인 시각 ${formatDate(value.observedAt)}` : "";
}

function scheduleStatusWithTime(value: MessageSchedule | null): string {
  const checked = scheduleCheckedAt(value);
  return `${scheduleServerStatus(value)}${checked ? ` ${checked}.` : ""}`;
}


function participantStatusLabel(status: string): string {
  switch (status) {
    case "APPROVED": return "참가 확정";
    case "WAITLIST": return "대기 명단";
    case "CANCELLED": return "신청 취소";
    case "PENDING": return "승인 대기";
    default: return "상태 확인 필요";
  }
}

// Mirrors ParticipantList maskPhone: same-name/same-company recipients stay
// distinguishable here without exposing full digits on the console.
function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 8) return "연락처 확인 필요";
  return `${digits.slice(0, 3)}-****-${digits.slice(-4)}`;
}

function parseRecipientChanges(value: unknown, count: number): ChangeDetails | null {
  const data = asRecord(value);
  if (!data || typeof data.available !== "boolean" || !Array.isArray(data.changes)) return null;
  if (!data.available) return { available: false, changes: [] };
  if (!Number.isSafeInteger(count) || count < 1 || data.changes.length !== count) return null;
  const allowed = new Set(["missing", "ambiguous", "cancelled", "unavailable", "routing", "status", "group", "phone", "name", "name-unavailable"]);
  const ids = new Set<string>();
  const changes: RecipientChange[] = [];
  for (const item of data.changes) {
    const entry = asRecord(item);
    if (!entry || typeof entry.id !== "string" || !entry.id || ids.has(entry.id) || typeof entry.name !== "string" ||
      typeof entry.identityPhone !== "string" || !Array.isArray(entry.reasons) || !entry.reasons.length ||
      entry.reasons.some((reason) => typeof reason !== "string" || !allowed.has(reason))) return null;
    for (const [reason, before, after] of [["status", "beforeStatus", "afterStatus"], ["group", "beforeGroup", "afterGroup"], ["phone", "beforePhone", "afterPhone"]]) {
      if (entry.reasons.includes(reason) && (typeof entry[before] !== "string" || typeof entry[after] !== "string")) return null;
    }
    ids.add(entry.id);
    changes.push({ id: entry.id, name: entry.name, currentName: typeof entry.currentName === "string" ? entry.currentName : null, identityPhone: entry.identityPhone, reasons: entry.reasons as string[],
      beforeStatus: typeof entry.beforeStatus === "string" ? entry.beforeStatus : null, afterStatus: typeof entry.afterStatus === "string" ? entry.afterStatus : null,
      beforeGroup: typeof entry.beforeGroup === "string" ? entry.beforeGroup : null, afterGroup: typeof entry.afterGroup === "string" ? entry.afterGroup : null,
      beforePhone: typeof entry.beforePhone === "string" ? entry.beforePhone : null, afterPhone: typeof entry.afterPhone === "string" ? entry.afterPhone : null });
  }
  return { available: true, changes };
}


// 상태 문구 SSOT: 캠페인 목록·상세 서랍·작성 후 안내·수신자별 표가 모두 여기서 읽는다.
// 계약(INTEGRATIONS)은 접수≠도착을 구분하는 것이다. 사람 말로는 접수 = 「발송 완료」(보조 「도착 확인 중」),
// 통신사 도착 확인 = 「도착 완료」, 실패 = 「실패 · 사유」, 확인 불가 = 「확인 필요」.
type StatusView = { label: string; sub: string; tone: StatusPillTone };

// 공급사(솔라피) 실패 코드·사유를 운영자가 읽는 말로 바꾼다. 모르는 코드는 공급사 사유를 그대로 보여 준다.
function failureReasonLabel(statusCode: string, providerReason: string): string {
  if (statusCode === "3113") return "번호도용문자차단서비스";
  if (statusCode === "1061" || /발신\s*번호/.test(providerReason)) return "발신번호 미등록";
  const reason = providerReason.trim();
  if (reason) return reason;
  return statusCode ? `공급사 코드 ${statusCode}` : "사유 미확인";
}

function campaignStatusView(status: string): StatusView {
  switch (status) {
    case "NEEDS_CONNECTION": return { label: "연결 필요", sub: "", tone: "wait" };
    case "SIMULATED": return { label: "연습 · 보내지 않음", sub: "", tone: "wait" };
    case "SCHEDULED": return { label: "예약됨", sub: "", tone: "neutral" };
    case "SENDING":
    case "ACCEPTED": return { label: "발송 완료", sub: "도착 확인 중", tone: "ok" };
    case "SENT": return { label: "도착 완료", sub: "", tone: "ok" };
    case "PARTIAL": return { label: "일부 실패", sub: "", tone: "danger" };
    case "FAILED": return { label: "실패", sub: "", tone: "danger" };
    case "CANCELLED": return { label: "취소", sub: "", tone: "neutral" };
    default: return { label: "확인 필요", sub: "", tone: "neutral" };
  }
}

function deliveryStatusView(status: string, error = "", statusCode = ""): StatusView {
  switch (status) {
    case "UNCONNECTED": return { label: "공급자 미연동", sub: "", tone: "wait" };
    case "SIMULATED": return { label: "연습 · 보내지 않음", sub: "", tone: "wait" };
    case "WAITING": return { label: "예약 대기", sub: "", tone: "neutral" };
    case "SENDING":
    case "ACCEPTED": return { label: "발송 완료", sub: "도착 확인 중", tone: "ok" };
    case "SENT": return { label: "도착 완료", sub: "", tone: "ok" };
    case "FAILED": return { label: `실패 · ${failureReasonLabel(statusCode, error)}`, sub: "", tone: "danger" };
    case "CANCELLED": return { label: "취소", sub: "", tone: "neutral" };
    default: return { label: "확인 필요", sub: "", tone: "neutral" };
  }
}

function messageStatusLabel(status: string): string {
  const view = campaignStatusView(status);
  return view.label;
}

function deliveryStatusLabel(status: string, error = "", statusCode = ""): string {
  return deliveryStatusView(status, error, statusCode).label;
}

function statusTone(status: string): StatusPillTone {
  const campaignTone = campaignStatusView(status).tone;
  return campaignTone === "neutral" ? deliveryStatusView(status).tone : campaignTone;
}

function hasExplicitTimeZone(value: string): boolean {
  return /(?:Z|[+-]\d{2}:?\d{2})$/i.test(value);
}

// The composer accepts Korean wall-clock time regardless of the device zone.
// Validate calendar fields before adding the offset: Date.parse alone silently
// normalizes dates such as February 30.
function scheduledInstant(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const calendar = new Date(`${value}:00Z`);
  if (!Number.isFinite(calendar.getTime()) || calendar.toISOString().slice(0, 16) !== value) return null;
  const instant = new Date(`${value}:00+09:00`);
  return Number.isFinite(instant.getTime()) ? instant.toISOString() : null;
}

// One readable date style for people (Reopened 2026-11-24, M12): "1월 15일 (금) 오후 6:00",
// with the year only when it is not this year (Korea time).
function formatHumanInstant(at: Date): string {
  const part = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", ...options }).format(at);
  const year = part({ year: "numeric" });
  const thisYear = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date());
  return `${year === thisYear ? "" : `${year} `}${part({ month: "long", day: "numeric", weekday: "short" })} ${part({ hour: "numeric", minute: "2-digit", hour12: true })}`;
}

function formatDate(value: string): string {
  if (!value) return "기록 시각 확인 중";
  if (!hasExplicitTimeZone(value)) return `시간대 미기록 · 원본 ${value} (확인 필요)`;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return `기록 시각 확인 필요 · 원본 ${value}`;
  return formatHumanInstant(date);
}

function formatScheduledInput(value: string): string {
  const instant = scheduledInstant(value);
  return instant ? formatDate(instant) : "예약 날짜와 시간 확인 필요";
}

// The sentence pill and the phone preview read the reservation as a person would say it:
// "1월 15일 (금) 오후 6:00", with the year only when it is not this year (Korea time).
function formatWhenShort(value: string): string {
  const instant = scheduledInstant(value);
  return instant ? formatHumanInstant(new Date(instant)) : "";
}

function formatSavedSchedule(value: string): string {
  if (!value) return "예약 시각 미기록 (확인 필요)";
  if (!hasExplicitTimeZone(value)) return `시간대 미기록 · 원본 ${value} (확인 필요)`;
  return hasValidScheduledInstant(value) ? formatDate(value) : `예약 시각 확인 필요 · 원본 ${value}`;
}

function serverError(value: unknown): ServerError {
  const data = asRecord(value);
  return {
    message: text(data?.error, "요청을 처리하지 못했습니다."),
    field: typeof data?.field === "string" ? data.field : null,
  };
}


// __PARSE_ORG_INTEGRATIONS_BEGIN__
// Current-org messaging authority: the scoped event bootstrap's
// `state.integrations` (legacy org reports the deployment provider state,
// new orgs report disconnected). /api/health is process-shared and never
// consulted here. Unknown shapes read as disconnected, never connected.
export function parseOrgIntegrations(value: unknown): { connected: boolean; sender: string; provider: string; orgIsolated: boolean } {
  const record = (typeof value === "object" && value !== null && !Array.isArray(value) ? value : null) as Record<string, unknown> | null;
  return {
    connected: record?.connected === true,
    sender: typeof record?.sender === "string" ? record.sender : "",
    provider: typeof record?.provider === "string" ? record.provider : "",
    orgIsolated: record?.orgIsolated === true,
  };
}
// __PARSE_ORG_INTEGRATIONS_END__

// __ORG_SIM_ONLY_BEGIN__
// New-org simulation-only gate: a fresh org never inherits the deployment
// provider, so its composer is simulation-only (default and payload), never
// auto-enabled for real sends. Legacy orgs are unaffected: their real
// attempts keep the NEEDS_CONNECTION path.
export function isNewOrgSimOnly(integrations: { orgIsolated: boolean; connected: boolean }): boolean {
  return integrations.orgIsolated === true && integrations.connected !== true;
}
// __ORG_SIM_ONLY_END__

function parseAutoNotify(value: unknown): AutoNotifyRules {
  const rules = asRecord(asRecord(value)?.rules);
  const rule = (key: "confirmed" | "reminder") => {
    const item = asRecord(rules?.[key]);
    if (!item) return null;
    return {
      enabled: item.enabled === true,
      body: text(item.body),
      days: Number.isInteger(item.days) ? Number(item.days) : 1,
      time: /^([01]\d|2[0-3]):[0-5]\d$/.test(text(item.time)) ? text(item.time) : "18:00",
      issue: text(asRecord(item.issue)?.reason),
    };
  };
  return { confirmed: rule("confirmed"), reminder: rule("reminder") };
}
function parseTemplate(value: unknown): Template | null {
  const item = asRecord(value);
  if (!item || typeof item.id !== "string") return null;
  return {
    id: item.id,
    name: text(item.name),
    channel: text(item.channel, "SMS"),
    body: text(item.body),
    solapiTemplateId: text(item.solapiTemplateId),
    description: text(item.description),
    archived: item.archived === true,
    version: Number.isSafeInteger(item.version) && Number(item.version) >= 0 ? Number(item.version) : 0,
    category: text(item.category, ALIMTALK_CATEGORIES[0].value),
    buttons: Array.isArray(item.buttons) ? item.buttons.flatMap((value): TemplateButton[] => {
      const button = asRecord(value);
      const target = ALIMTALK_BUTTON_TARGETS.find((choice) => choice.value === button?.target)?.value;
      return button && target ? [{ name: text(button.name), target, ...(target === "URL" ? { url: text(button.url) } : {}) }] : [];
    }) : [],
    review: asRecord(item.review) ? { status: text(asRecord(item.review)?.status), reason: text(asRecord(item.review)?.reason),
      requestedAt: text(asRecord(item.review)?.requestedAt), decidedAt: text(asRecord(item.review)?.decidedAt) || text(asRecord(item.review)?.checkedAt) } : null,
    replaces: text(item.replaces),
  };
}

// Kakao's category codes; the server keeps the same list (server/alimtalk-review.js).
const ALIMTALK_CATEGORIES = [
  { value: "004001", label: "행사 이용 안내·공지" },
  { value: "004002", label: "참가 신청 접수" },
  { value: "003001", label: "참가 확정" },
  { value: "004008", label: "행사 날짜 알림" },
  { value: "004004", label: "입장권 안내" },
  { value: "004006", label: "만족도 조사 요청" },
];
type AlimtalkReview = { label: string; tone: "neutral" | "info" | "success" | "danger"; canRequest: boolean; canCheck: boolean; locked: boolean };
function alimtalkReviewView(template: Pick<Template, "solapiTemplateId" | "review">): AlimtalkReview {
  if (template.solapiTemplateId) return { label: "승인됨", tone: "success", canRequest: false, canCheck: false, locked: template.review !== null };
  switch (template.review?.status) {
    case "INSPECTING": return { label: "승인 받는 중", tone: "info", canRequest: false, canCheck: true, locked: true };
    case "REQUESTING":
    case "UNCONFIRMED": return { label: "승인 요청 확인 중", tone: "info", canRequest: false, canCheck: true, locked: true };
    case "REJECTED": return { label: "승인 거절됨", tone: "danger", canRequest: true, canCheck: false, locked: false };
    case "FAILED": return { label: "승인 요청 안 됨", tone: "danger", canRequest: true, canCheck: false, locked: false };
    default: return { label: "승인 요청 전", tone: "neutral", canRequest: true, canCheck: false, locked: false };
  }
}

// An approved wording is never changed in place: 「고치기」 starts a changed version of it that Kakao reads again.
function templateDraftOf(template: Template): TemplateDraft {
  const { id, name, channel, body, solapiTemplateId, description, category, buttons, version, replaces } = template;
  return channel === "ALIMTALK" && solapiTemplateId && template.review
    ? { id: "", name, channel, body, solapiTemplateId: "", description, category, buttons, replaces: id }
    : { id, name, channel, body, solapiTemplateId, description, category, buttons, version, replaces };
}
/** The changed version of an approved template that is not approved yet, if there is one. */
function openRevisionOf(templates: readonly Template[], template: Template): Template | undefined {
  return templates.find((item) => item.replaces === template.id && !item.solapiTemplateId && !item.archived);
}

function parseParticipant(value: unknown, reviewVersions: Record<string, unknown> | null): Participant | null {
  const item = asRecord(value);
  if (!item || typeof item.id !== "string" || !item.id) return null;
  return {
    id: item.id,
    name: text(item.name, "이름 미등록"),
    company: text(item.company),
    group: text(item.group).trim() || "일반",
    phone: text(item.phone),
    status: text(item.status, "PENDING"),
    reviewVersion: text(reviewVersions?.[item.id]),
    ticketReview: text(item.ticketReview, "unknown"),
    notEntered: item.inside === false && item.everIn !== true && item.attendanceReview !== true &&
      (!Object.hasOwn(item, "everIn") || typeof item.everIn === "boolean"),
    entered: item.inside === true || item.everIn === true,
  };
}

function parseDelivery(value: unknown): Delivery | null {
  const item = asRecord(value);
  if (!item) return null;
  const lookup = asRecord(item.providerLookup);
  const phone = text(lookup?.maskedPhone);
  return {
    participantId: text(item.participantId),
    name: text(item.name, "이름 미등록"),
    status: text(item.status),
    at: text(item.at),
    resultMatchUnconfirmed: item.resultMatchUnconfirmed === true,
    genericProviderResult: text(item.genericProviderResult),
    manualProviderReview: text(asRecord(item.manualProviderReview)?.outcome),
    snapshotPhone: /^\d{3}-\*{4}-\d{4}$/.test(phone) ? phone : "",
    reference: typeof lookup?.reference === "string" ? lookup.reference : null,
    error: text(item.error),
    statusCode: text(item.statusCode),
  };
}

function parseCampaign(value: unknown): Campaign | null {
  const item = asRecord(value);
  if (!item || typeof item.id !== "string") return null;
  const ids = Array.isArray(item.recipientIds) ? item.recipientIds.filter((id): id is string => typeof id === "string") : [];
  const deliveries = Array.isArray(item.deliveries) ? item.deliveries.flatMap((delivery) => {
    const parsed = parseDelivery(delivery);
    return parsed ? [parsed] : [];
  }) : [];
  const isRecordedHttpAttempt = asRecord(item.providerSubmission)?.kind === "HTTP" &&
    typeof asRecord(item.providerSubmission)?.id === "string" && Boolean(text(asRecord(item.providerSubmission)?.id));
  for (const delivery of deliveries) {
    // A truncated or mismatched response cannot invent a reference. The
    // server projection already removed ambiguous snapshot information.
    if (!isRecordedHttpAttempt || !delivery.participantId || delivery.participantId.length > 120 ||
        !/^[A-Za-z0-9_-]{8,128}$/.test(item.id) || delivery.reference !== `${item.id}:${delivery.participantId}`) delivery.reference = null;
  }
  return {
    id: item.id,
    title: text(item.title, "제목 없는 발송"),
    channel: text(item.channel, "SMS"),
    // A stray duplicate never inflates the reload exclusion count.
    recipientIds: [...new Set(ids)],
    status: text(item.status),
    scheduled: text(item.scheduled),
    scheduleMode: item.scheduleMode === "AUTO" && item.autoScheduleIntent === "confirmed-v1" ? "AUTO" : "MANUAL",
    scheduleAnchor: (() => {
      const anchor = asRecord(item.scheduleAnchor);
      return anchor && anchor.kind === "EVENT_DATE" && Number.isInteger(anchor.days) && /^([01]\d|2[0-3]):[0-5]\d$/.test(text(anchor.time))
        ? { days: Number(anchor.days), time: text(anchor.time) } : null;
    })(),
    scheduleFollow: (() => {
      const outcome = text(asRecord(item.scheduleFollow)?.outcome);
      return outcome === "MOVED" || outcome === "CANCELLED_PAST" ? outcome : null;
    })(),
    // Server persists simulate on every message (content-results.js); the
    // history and retry copy below must read this stored mode, never the
    // composer's draft flag, or a simulated reservation executes under
    // real-delivery wording.
    simulate: item.simulate === true,
    smsFallback: item.smsFallback !== false,
    at: text(item.at),
    attempts: typeof item.attempts === "number" ? item.attempts : 0,
    acceptedCount: Number.isSafeInteger(item.acceptedCount) && Number(item.acceptedCount) >= 0 ? Number(item.acceptedCount) : null,
    submissionUnconfirmed: item.submissionUnconfirmed === true || item.genericSubmissionUnconfirmed === true || Boolean(text(asRecord(item.providerSubmission)?.id)),
    recipientChangeCount: Number.isSafeInteger(item.recipientChangeCount) && Number(item.recipientChangeCount) > 0 ? Number(item.recipientChangeCount) : 0,
    recipientRoutingReviewed: item.recipientRoutingReviewVersion === 1,
    ticketLinkProblemCount: Number.isSafeInteger(item.ticketLinkProblemCount) && Number(item.ticketLinkProblemCount) > 0 ? Number(item.ticketLinkProblemCount) : 0,
    ticketLinkProblemUnknown: item.ticketLinkProblemUnknown === true,
    alimtalkUnsupported: item.alimtalkUnsupported === true,
    mmsUnsupported: item.mmsUnsupported === true,
    personalizedTextTooLongCount: Number.isSafeInteger(item.personalizedTextTooLongCount) && Number(item.personalizedTextTooLongCount) > 0 ? Number(item.personalizedTextTooLongCount) : 0,
    smsTextProblemCount: Number.isSafeInteger(item.smsTextProblemCount) && Number(item.smsTextProblemCount) > 0 ? Number(item.smsTextProblemCount) : 0,
    smsTextProblemField: text(item.smsTextProblemField),
    smsTextProblemUnknown: item.smsTextProblemUnknown === true,
    smsTextReloadSafe: item.smsTextReloadSafe === true,
    // Affirmative-only (W20): legacy rows miss the field and read as false.
    reservationReloadSafe: item.reservationReloadSafe === true,
    deliveryUnconfirmed: item.deliveryUnconfirmed === true,
    providerGroupId: text(item.providerGroupId),
    genericTransport: item.genericTransport === true || asRecord(item.providerSubmission)?.kind === "HTTP",
    genericAttemptActive: typeof item.genericAttemptActive === "boolean" ? item.genericAttemptActive : null,
    genericSubmissionUnconfirmed: item.genericSubmissionUnconfirmed === true,
    submissionId: text(asRecord(item.providerSubmission)?.id) || null,
    providerKind: text(item.providerKind),
    // Server persists the full compose snapshot on every message
    // (content-results.js bootstrap): body, templateId and the MMS image
    // reference live here so a FAILED campaign can be reloaded without
    // retyping. The image may arrive nested (image.fileId/name) or flat.
    body: text(item.body),
    templateId: text(item.templateId),
    imageFileId: text(asRecord(item.image)?.fileId) || text(item.imageFileId),
    imageName: text(asRecord(item.image)?.name) || text(item.imageName),
    deliveries,
  };
}


const TEMPLATE_VARIABLE_NAMES = ["이름", "행사명", "행사일", "시간", "장소", "티켓링크", "럭키번호"] as const;
const AUTO_VARIABLE_NAMES = ["이름", "행사명", "행사일", "티켓링크", "럭키번호"];
const FIELD_HINTS: Record<string, { label: string; placeholder: string }> = {
  프로그램이름: { label: "프로그램 이름", placeholder: "예: 디자이너 토크" },
  시간: { label: "시간", placeholder: "예: 14:00 – 15:30" },
  장소: { label: "장소", placeholder: "예: 코엑스 A홀 메인홀" },
};
// 보낼 때 운영자가 채우는 칸. 문구에서 읽어 내므로 알림톡에 새 칸을 넣으면 보내기 화면에도 그 칸이 생긴다(서버 campaignFields와 같은 규칙).
function campaignFieldsOf(body: string): { name: string; label: string; placeholder: string }[] {
  const names = [...body.matchAll(/\{\{([^{}\s]+)\}\}/g)].map((match) => match[1]);
  return [...new Set(names)].filter((name) => !AUTO_VARIABLE_NAMES.includes(name))
    .map((name) => ({ name, ...(Object.hasOwn(FIELD_HINTS, name) ? FIELD_HINTS[name] : { label: name, placeholder: "" }) }));
}

// Reload terminal records as a new draft. In-flight and partially delivered
// records cannot use this path because some recipients may already have it.
function canReloadCampaign(campaign: Campaign) {
  const noAcceptanceTrace = !campaign.submissionUnconfirmed && !campaign.genericSubmissionUnconfirmed &&
    !campaign.deliveryUnconfirmed && !campaign.providerGroupId && (campaign.acceptedCount === null || campaign.acceptedCount === 0);
  const safeCharsetCancellation = campaign.status === "CANCELLED" && campaign.smsTextReloadSafe &&
    (campaign.smsTextProblemCount > 0 || campaign.smsTextProblemUnknown) &&
    noAcceptanceTrace;
  return (campaign.status === "FAILED" && noAcceptanceTrace) || (campaign.status === "CANCELLED" && campaign.recipientChangeCount > 0 && noAcceptanceTrace) || safeCharsetCancellation;
}

// W20 reservation edit gate (Q1): a cancelled reservation the server marked
// provably unsent reloads recipients as-is, unlike ordinary content copy
// (recipients cleared) or failed-reload recovery (existing canReloadCampaign).
// The marker is affirmative-only: parse keeps === true, every other stored
// value (including missing on legacy rows) refuses.
function canReloadReservationEdit(campaign: Campaign): boolean {
  if (campaign.status !== "CANCELLED" || campaign.reservationReloadSafe !== true) return false;
  return campaign.recipientIds.length > 0 && !campaign.submissionUnconfirmed && !campaign.genericSubmissionUnconfirmed &&
    !campaign.deliveryUnconfirmed && !campaign.providerGroupId && (campaign.acceptedCount === null || campaign.acceptedCount === 0);
}

// W20 compose-entry: read ?copy/?edit/?template from the address, then strip.
// Returns the first matching action. ?edit wins over ?copy (an edit link
// never silently becomes content copy); ?template is independent but only one
// entry action applies per load.
function readComposeEntryParams(search: string): { kind: "copy" | "edit" | "template"; id: string } | null {
  let edit = "";
  let copy = "";
  let template = "";
  try {
    const params = new URLSearchParams(search);
    edit = (params.get("edit") ?? "").trim();
    copy = (params.get("copy") ?? "").trim();
    template = (params.get("template") ?? "").trim();
  } catch {
    return null;
  }
  if (edit) return { kind: "edit", id: edit };
  if (copy) return { kind: "copy", id: copy };
  if (template) return { kind: "template", id: template };
  return null;
}

export { campaignFieldsOf, templateDraftOf, openRevisionOf, purposeOf, ALIMTALK_BUTTON_LIMIT, ALIMTALK_BUTTON_TARGETS, ALIMTALK_STARTERS, alimtalkDate, eventVariables, ALIMTALK_CATEGORIES, alimtalkReviewView, MMS_IMAGE_MAX_BYTES, ALIMTALK_CARD_LIMIT, recipientEligible, recipientVersionsMatch, EMPTY_TEMPLATE, EMPTY_CAMPAIGN, previewMessageExample, PURPOSE_TEMPLATES, EVENT_OFFSET_CHOICES, koreaToday, FIELD_LABELS, ATTENTION_STATUSES, isOverdue, needsAttention, RECIPIENT_STATUS_OPTIONS, asRecord, text, IMMEDIATE_SEND_NEEDS_CONNECTION, ALIMTALK_FALLBACK_NOTICE, ALIMTALK_NO_FALLBACK_NOTICE, campaignCharsetIssue, MESSAGE_CHANNEL_CHOICES, TEMPLATE_CHANNEL_CHOICES, textFamilyChannel, familyLabel, authoringTypeLabel, channelLabel, scheduleModeNotice, scheduleServerStatus, scheduleCheckedAt, scheduleStatusWithTime, participantStatusLabel, maskPhone, parseRecipientChanges, messageStatusLabel, deliveryStatusLabel, campaignStatusView, deliveryStatusView, failureReasonLabel, statusTone, hasExplicitTimeZone, scheduledInstant, formatHumanInstant, formatDate, formatScheduledInput, formatWhenShort, formatSavedSchedule, serverError, parseAutoNotify, parseTemplate, parseParticipant, parseDelivery, parseCampaign, TEMPLATE_VARIABLE_NAMES, canReloadCampaign, canReloadReservationEdit, readComposeEntryParams };
export type { AlimtalkStarter, TemplateButton, StatusView, Template, Participant, Delivery, Campaign, ReadyState, RecipientChange, ChangeDetails, MessageSchedule, WorkspaceState, TemplateDraft, TemplateAttempt, CampaignDraft, CommandResult, ServerError, CampaignFieldError, SendPending, ProviderCheckAttempt, AudiencePreset, EventOffset, PurposeTemplate };

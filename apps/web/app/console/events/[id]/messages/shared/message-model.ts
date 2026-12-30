
import { BASIC_TEMPLATES } from "../../../../../../lib/basic-templates.cjs";
import { hasValidScheduledInstant, isOverdueManualMessage } from "../../../../../../lib/message-attention";
import type { ConsoleStateReason } from "../../../../console-ui/ConsoleStatePanel";

// Provider MMS photo limits (JPEG, https://solapi.com/guides/sms). Photos above them are shrunk in the browser first.
const MMS_IMAGE_MAX_BYTES = 200000;
const MMS_IMAGE_WITHIN = { width: 1500, height: 1440 };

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
  // Optional one-line note on when to use it; shown under its name.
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
  /** 카카오 채널이 연결되지 않아 서버가 보내기 전에 멈췄다. */
  alimtalkChannelMissing: boolean;
  /** 업체에 넘기기 직전에 서버가 스스로 멈춘 이유(server/message-outbox.js). 없으면 빈 글자. */ stopReason: string;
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
  /** 보낼 때 채운 칸(장소, 준비물 …). */
  variables: Record<string, string>;
  /** 알림톡 버튼(보내기로 한 때의 것). */
  buttons: TemplateButton[];
  /** 발송 업체에 실제로 넘긴 때. 예약은 예약한 때(at)와 다르다. */
  sentAt: string;
  deliveries: Delivery[];
};
type ReadyState = {
  kind: "ready";
  eventName: string;
  eventDate: string;
  /** 문구의 「시간」「장소」 자리에 미리 채우는 것. */
  eventMeta: { start: string; end: string; venue: string };
  stage: string;
  canManage: boolean;
  canWriteMessages: boolean;
  integrations: OrgIntegrations;
  messageSchedule: MessageSchedule | null;
  participants: Participant[];
  /** 럭키번호를 받은 사람. */
  luckyHolders: readonly string[];
  templates: Template[];
  campaigns: Campaign[];
  autoNotify: AutoNotifyRules;
};
type RecipientChange = { id: string; name: string; currentName: string | null; identityPhone: string; reasons: string[]; beforeStatus: string | null; afterStatus: string | null; beforeGroup: string | null; afterGroup: string | null; beforePhone: string | null; afterPhone: string | null };
/** 자동 안내 규칙 하나. issue = 보낼 수 없어 서버가 끈 까닭. */
type AutoNotifyRule = { enabled: boolean; body: string; days: number; time: string; issue: string };
type AutoNotifyRules = { confirmed: AutoNotifyRule | null; reminder: AutoNotifyRule | null };
type ChangeDetails = { available: boolean; changes: RecipientChange[] };
type MessageSchedule = { observedAt: string; autoConfigured: boolean; eligibleForAuto: boolean; workerStarted: boolean; lastAttemptAt: string; lastResult: string; blocked: Array<{ id: string; reason: string; missing: number }> };
type WorkspaceState = { kind: "loading" } | { kind: "failed"; message: string; reason?: ConsoleStateReason } | ReadyState;
type ProviderCheckAttempt = {
  eventId: string; id: string; name: string; uncertain: boolean;
  payload: { id: string; participantId: string; outcome: "ACCEPTED" | "NOT_ACCEPTED"; expectedSubmissionId: string | null };
};

// 메시지의 행사일은 서버도 이 모양으로 보낸다(koreanDate): "2026-06-13" → "2026년 6월 13일(토)".
function koreanDate(value: string): string {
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

type EventOffset = { days: number; time: string };
/** 기본 문구를 고르면 함께 정해지는 받을 사람과 때. 행사가 직접 만든 문구에는 없다. */
function purposeOf(template: Template): { audience: "approved" | "not-entered" | null; schedule: EventOffset | null } | null {
  return template.channel === "ALIMTALK" ? null : BASIC_TEMPLATES.find((item) => item.id === template.id) ?? null;
}
const EVENT_OFFSET_CHOICES = [
  { days: 3, label: "행사 3일 전" },
  { days: 2, label: "행사 2일 전" },
  { days: 1, label: "행사 하루 전" },
  { days: 0, label: "행사 당일" },
  { days: -1, label: "행사 다음 날" },
] as const;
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

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function text(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}
const ALIMTALK_FALLBACK_NOTICE = "알림톡이 안 가면 문자로 대신 보냅니다. 문자 요금이 들 수 있습니다.";
const ALIMTALK_NO_FALLBACK_NOTICE = "알림톡이 안 가도 문자로 대신 보내지 않습니다.";
function textFamilyChannel(channel: string, imageFileId: string): string {
  return channel === "ALIMTALK" ? "ALIMTALK" : imageFileId ? "MMS" : "SMS";
}
// A reservation goes out by itself only where this server can really run it; elsewhere it waits for 「지금 보내기」.
export function scheduleModeDefault(schedule: MessageSchedule | null, connected: boolean): "AUTO" | "MANUAL" {
  return Boolean(schedule?.eligibleForAuto && schedule.autoConfigured && schedule.workerStarted && connected) ? "AUTO" : "MANUAL";
}

/** 자동 예약인데 지금은 서버가 스스로 보낼 수 없을 때. 제때 못 나간 예약은 한 시간까지만 저절로 나간다(server/message-maintenance.js). */
const AUTO_OFF_NOTICE = "지금은 서버의 자동 발송이 꺼져 있습니다. 예약 시각에서 한 시간 안에 켜지지 않으면 저절로 나가지 않습니다.";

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

// 발송 업체(솔라피) 실패 코드·사유를 운영자가 읽는 말로 바꾼다. 모르는 코드는 업체가 준 사유를 그대로 보여 준다.
// 사유가 영어 부호뿐이면(「Forbidden」) 무슨 일인지 먼저 말하고, 업체에 물어볼 때 쓰게 부호를 남긴다.
function failureReasonLabel(statusCode: string, providerReason: string): string {
  if (statusCode === "3113") return "번호도용문자차단서비스";
  if (statusCode === "1061" || /발신\s*번호/.test(providerReason)) return "발신번호 미등록";
  const reason = providerReason.trim();
  // 솔라피 키에서 꺼져 있는 것은 키를 가진 사람이 켜야 풀린다: 무엇을 어디서 켜는지 말한다.
  if (reason.includes("storage:write")) return "솔라피 키에 사진을 올리는 권한이 꺼져 있습니다. 솔라피의 API Key 설정에서 「storage:write」를 켜 주세요";
  if (reason.includes("보낼 수 없는 메시지 타입")) return "솔라피 키가 이 종류의 메시지를 보낼 수 없게 되어 있습니다. 솔라피의 API Key 설정에서 켜 주세요";
  if (reason) return /[가-힣]/.test(reason) ? reason : `발송 업체가 받지 않았습니다 (${reason})`;
  return statusCode ? `발송 업체 코드 ${statusCode}` : "사유 미확인";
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

// The same words for a Korea-time reservation that is still being chosen ("2027-01-15T18:00").
function formatWhenShort(value: string): string {
  const instant = scheduledInstant(value);
  return instant ? formatHumanInstant(new Date(instant)) : "";
}

// __PARSE_ORG_INTEGRATIONS_BEGIN__
// Current-org messaging authority: the scoped event bootstrap's
// `state.integrations` (legacy org reports the deployment provider state,
// new orgs report disconnected). /api/health is process-shared and never
// consulted here. Unknown shapes read as disconnected, never connected.
export type OrgIntegrations = { connected: boolean; sender: string; provider: string; /** 카카오 채널까지 연결되어 알림톡을 보낼 수 있다. */ alimtalkReady: boolean; orgIsolated: boolean };
export function parseOrgIntegrations(value: unknown): OrgIntegrations {
  const record = (typeof value === "object" && value !== null && !Array.isArray(value) ? value : null) as Record<string, unknown> | null;
  return {
    connected: record?.connected === true,
    sender: typeof record?.sender === "string" ? record.sender : "",
    provider: typeof record?.provider === "string" ? record.provider : "",
    alimtalkReady: record?.alimtalkReady === true,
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
function parseButtons(value: unknown): TemplateButton[] {
  return Array.isArray(value) ? value.flatMap((entry): TemplateButton[] => {
    const button = asRecord(entry);
    const target = ALIMTALK_BUTTON_TARGETS.find((choice) => choice.value === button?.target)?.value;
    return button && target ? [{ name: text(button.name), target, ...(target === "URL" ? { url: text(button.url) } : {}) }] : [];
  }) : [];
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
    buttons: parseButtons(item.buttons),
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
    // 다른 카카오 채널에서 받은 승인은 쓸 수 없다(server alimtalk-review forChannel).
    case "CHANNEL_CHANGED": return { label: "다시 승인 필요", tone: "neutral", canRequest: true, canCheck: false, locked: false };
    default: return { label: "승인 요청 전", tone: "neutral", canRequest: true, canCheck: false, locked: false };
  }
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

// 2026-12-30 전에는 서버가 스스로 멈춘 것의 이유를 적지 않고 이 말만 남겼다. 알림톡에서 모두가 이렇게 끝나는 것은 카카오 채널이 없을 때뿐이다:
// 연락처·승인 문구·길이는 보내기 전에 따로 막는다.
const UNSAID_REFUSAL = "접수가 거부되었습니다";
const refusedWithoutChannel = (channel: string, status: string, deliveries: readonly Delivery[]): boolean =>
  channel === "ALIMTALK" && status === "FAILED" && deliveries.length > 0 && deliveries.every((delivery) => delivery.error === UNSAID_REFUSAL);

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
    alimtalkChannelMissing: item.alimtalkChannelMissing === true || refusedWithoutChannel(text(item.channel), text(item.status), deliveries),
    mmsUnsupported: item.mmsUnsupported === true,
    stopReason: text(item.dispatchBlockedReason),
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
    variables: Object.fromEntries(Object.entries(asRecord(item.campaignVariables) ?? {}).filter((entry): entry is [string, string] => typeof entry[1] === "string" && entry[1] !== "")),
    buttons: parseButtons(item.buttons),
    sentAt: text(item.dispatchedAt),
    deliveries,
  };
}

const TEMPLATE_VARIABLE_NAMES = ["이름", "행사명", "행사일", "시간", "장소", "티켓링크", "럭키번호"] as const;
const AUTO_VARIABLE_NAMES = ["이름", "행사명", "행사일", "티켓링크", "럭키번호"];
const FIELD_HINTS: Record<string, { label: string; placeholder: string }> = {
  프로그램이름: { label: "주요 프로그램", placeholder: "예: 오프닝 키노트, 경품 추첨" },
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

export { campaignFieldsOf, openRevisionOf, purposeOf, ALIMTALK_BUTTON_LIMIT, ALIMTALK_BUTTON_TARGETS, ALIMTALK_STARTERS, koreanDate, eventVariables, ALIMTALK_CATEGORIES, alimtalkReviewView, MMS_IMAGE_MAX_BYTES, MMS_IMAGE_WITHIN, recipientEligible, EVENT_OFFSET_CHOICES, koreaToday, isOverdue, asRecord, text, ALIMTALK_FALLBACK_NOTICE, ALIMTALK_NO_FALLBACK_NOTICE, textFamilyChannel, AUTO_OFF_NOTICE, participantStatusLabel, maskPhone, parseRecipientChanges, failureReasonLabel, scheduledInstant, formatDate, formatWhenShort, parseAutoNotify, parseTemplate, parseParticipant, parseCampaign, TEMPLATE_VARIABLE_NAMES, canReloadCampaign };
export type { AutoNotifyRule, AlimtalkStarter, TemplateButton, Template, Participant, Delivery, Campaign, ReadyState, RecipientChange, ChangeDetails, MessageSchedule, WorkspaceState, ProviderCheckAttempt, EventOffset };

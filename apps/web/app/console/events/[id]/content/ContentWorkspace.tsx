"use client";

import ValidatedForm from "../../../../ui/ValidatedForm";
import ProductButton from "../../../../ui/ProductButton";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { FEATURES_CHANGED_EVENT } from "../../../console-ui/FeatureUseSwitch";
import ProductLink from "../../../../ui/ProductLink";
import { useRouter } from "next/navigation";
import { loginHrefForLocation } from "../../../../auth-redirect";
import { useConsoleDraftGuard, useConsoleLeaveConfirmation } from "../../../console-draft-guard";
import ConsoleDialog from "../../../console-ui/ConsoleDialog";
import ConsoleConfirm from "../../../console-ui/ConsoleConfirm";
import PublicationReview, { type PublicationChange, type PublicationDestination } from "../../../console-ui/PublicationReview";
import ConsoleFeedback from "../../../console-ui/ConsoleFeedback";
import ConsoleFormActions from "../../../console-ui/ConsoleFormActions";
import { consolePageHref } from "../../../console-navigation";
import ConsolePage from "../../../console-ui/ConsolePage";
import {
  type ConsoleEventMeta,
} from "../../../console-ui/ConsolePageHeader";
import ConsoleStatePanel, { type ConsoleStateReason } from "../../../console-ui/ConsoleStatePanel";
import ConsoleEmptyState from "../../../console-ui/ConsoleEmptyState";
import ListRow from "../../../console-ui/ListRow";
import StatusPill, { type StatusPillTone } from "../../../console-ui/StatusPill";
import uiStyles from "../../../console-ui/console-ui.module.css";
import styles from "./content.module.css";
import { consoleFetch } from "../../../../../lib/console-api";
import { noticeColorProblem, noticeHex, noticeInk } from "../../../../../lib/notice-color";
import NoticeColorPicker from "../NoticeColorPicker";
import { abandonOperatorAttempt, acknowledgeOperatorReceipt, confirmsContentCommand, isOrganizationContextBlock } from "../../../../../lib/operator-context";
import { forgetOperatorReceipt, manageOperatorReceipt } from "../../../../../lib/operator-receipts";
import { useEventReceipts } from "../../../../../lib/use-event-receipts";
import { normalizeHomeMenus, type HomeProgram } from "../../../../../lib/attendee-home-menus";
import { featureUnavailableMenus, homeRowState, publishedPrograms, timetableHasImage, venueHasInfo } from "../../../../../lib/attendee-home-extras";
import { normalizeVenue } from "../../../../../lib/attendee-screen-status";
import { AttendeeScreenMenu, AttendeeScreenReview, AttendeeScreenStatus, HUB_REVIEW_EVENT, type HeaderMenuItem, type HubReviewDetail } from "../AttendeeScreenHub";
import { followScreenSuffix, useFollowScreenCount } from "../programs/follow-screens";
import { SCREEN_IDLE_PAYLOAD, noticePinned, parseProgramScreen, screenNowLabel, type ProgramScreen } from "../programs/program-display";
import { changeNoticeScreen, noticeScreenPayload, readScreen, type NoticeScreenMode } from "./notice-screen";
import type { PreviewAudience, PreviewSource } from "../../../console-ui/PreviewHead";
import { formatDay } from "../../../../../lib/screen-hub-date";
import { normalizeHomeImage, normalizeHomeStyle } from "../../../../../lib/attendee-home";
import dynamic from "next/dynamic";
import ConsoleSkeleton from "../../../console-ui/ConsoleSkeleton";
// The editor brings the whole tiptap stack. Only the notice dialog needs it, so
// it loads on demand instead of weighing down every visit to this screen
// (2026-11-23). The skeleton holds its place while it arrives.
const RichEditor = dynamic(() => import("./RichEditor"), {
  ssr: false,
  loading: () => <ConsoleSkeleton shape="form" />,
});
import { richSummary } from "../../../../../lib/rich-text";
import ContentPhonePreview, { type PreviewDesign, type PreviewNotice, type PreviewProgram, type PreviewScreen, type PreviewVenue } from "./ContentPhonePreview";
import { canWriteEvent } from "../../../../../lib/event-capabilities";
import TimetableBlock, { type Timetable } from "./TimetableBlock";

// Console authoring for notices, schedule programs, and venue guidance.
// Reads the operator bootstrap; every write goes through the idempotent
// event command path (server/commands/preparation.js stays authoritative on
// field names, limits, and the venue feature gate). Published items alone
// reach the public event page, so each section manages its own publish flag.

// Mirrors server/commands/preparation.js saveNotice.
const NOTICE_TITLE_MAX = 100;
const NOTICE_BODY_MAX = 3000;

// Mirrors server/commands/preparation.js saveProgram.
const PROGRAM_TITLE_MAX = 100;
const PROGRAM_PLACE_MAX = 160;
const PROGRAM_DESCRIPTION_MAX = 4000;

// Mirrors server/commands/preparation.js saveProgram attachment rules.
const PROGRAM_ATTACHMENT_TYPES = ["application/pdf"];
const PROGRAM_ATTACHMENT_MAX_BYTES = 600000;

// Mirrors server/commands/preparation.js saveVenue clean() limits.
const VENUE_LIMITS = { name: 100, address: 200, directions: 400, contact: 120, description: 400 };
const VENUE_MAP_MAX_BYTES = 500000;

type Attachment = { fileId: string; name: string };

// 일정 이미지: 타임테이블·안내도와 같은 규칙(JPG/PNG 500KB 미만, 설명 필수). server/commands/preparation.js saveProgram.
const PROGRAM_IMAGE_TYPES = ["image/jpeg", "image/png"];
const PROGRAM_IMAGE_MAX_BYTES = 499999;
const PROGRAM_IMAGE_ALT_MAX = 240;
type ProgramImage = { fileId: string; name: string; alt: string };

type Notice = {
  id: string;
  title: string;
  body: string;
  published: boolean;
  /** Set the first time it is published and kept after a 게시 내림 (server publishContent). */
  publishedAt: string;
  pinned: boolean;
  color: string;
  textColor: string;
  at: string;
  version: number;
  draft: { title: string; body: string; pinned: boolean; color: string; textColor: string };
};

type ProgramItem = {
  id: string;
  title: string;
  date: string;
  start: string;
  end: string;
  place: string;
  description: string;
  published: boolean;
  publishedAt: string;
  attachment: Attachment | null;
  image: ProgramImage | null;
  version: number;
  draft: { title: string; date: string; start: string; end: string; place: string; description: string; attachment: Attachment | null; image: ProgramImage | null };
};

type Venue = {
  name: string;
  address: string;
  directions: string;
  contact: string;
  description: string;
  map: { image: Attachment | null; alt: string } | null;
};

type WorkspaceState =
  | { kind: "loading" }
  | { kind: "failed"; message: string; reason?: ConsoleStateReason }
  | {
      kind: "ready";
      eventName: string;
      slug: string;
      publishedPage: Record<string, unknown>;
      stage: string;
      eventMeta: ConsoleEventMeta;
      features: string[];
      role: string;
      userId: string;
      memberships: Array<{ accountId: string; eventId: string; write?: unknown }>;
      notices: Notice[];
      program: ProgramItem[];
      timetable: Timetable | null;
      venue: Venue & { draft: Venue; version: number };
      screenEnabled: boolean;
      display: { type: string; noticeId: string };
      // The venue screen's output as 현장 모드 and 참여 프로그램 read it, to name what is on air.
      screen: ProgramScreen;
      design: PreviewDesign;
    };

type ContentTab = "notice" | "program" | "venue";
type Failure = { message: string; field: string | null };
type PublicationKind = "notice" | "program" | "venue";
type PublicationDestinations = { slug: string; public: boolean; home?: boolean; screen?: "off" | "available" | "selected" };
type ReadyWorkspace = Extract<WorkspaceState, { kind: "ready" }>;

function publicationDestinations(state: ReadyWorkspace, kind: PublicationKind, id: string): PublicationDestinations {
  if (kind === "notice") {
    const visible = state.publishedPage.showAnnouncements !== false;
    return { slug: state.slug, public: visible, home: visible && !normalizeHomeMenus(state.publishedPage.homeMenus).hidden.includes("notice"),
      screen: !state.screenEnabled ? "off" : state.display.type === "notice" && state.display.noticeId === id ? "selected" : "available" };
  }
  return { slug: state.slug, public: kind === "program" ? state.publishedPage.showPrograms !== false
    : state.features.includes("venue") && state.publishedPage.showVenue !== false };
}

// The display reference survives unpublishing (saveNotice never clears it)
// and the board only shows published notices, so a bare "고정 중" would
// falsely claim output. Name the actual state; no live polling — the
// bootstrap value is the truth for this screen.
function noticeDisplayLabel(state: ReadyWorkspace, item: Notice): string {
  if (!(state.display.type === "notice" && state.display.noticeId === item.id)) return "";
  if (!state.screenEnabled) return "대형 화면에 고정됨 · 기능 꺼짐";
  if (!item.published) return "대형 화면에 고정됨 · 비공개로 출력되지 않음";
  if (state.screen.hidden) return "대형 화면에 고정됨 · 화면 가림 중";
  return "대형 화면에 고정됨";
}

function samePublicationDestinations(left: PublicationDestinations, right: PublicationDestinations): boolean {
  return left.slug === right.slug && left.public === right.public && left.home === right.home && left.screen === right.screen;
}
type ContentAttempt = {
  eventId: string;
  command: string;
  payload: Record<string, unknown>;
  fingerprint: string;
  commandId: string;
  origin: "notice" | "program" | "row";
  uncertain: boolean;
};

type NoticeDraft = {
  id: string;
  version: number;
  title: string;
  body: string;
  published: boolean;
  pinned: boolean;
  /** 배경색·글자색 (공지마다, 자유 선택). "" = 행사 색 / 배경에 맞춘 글자색. */
  color: string;
  textColor: string;
};

type ProgramDraft = {
  id: string;
  version: number;
  title: string;
  date: string;
  start: string;
  end: string;
  place: string;
  description: string;
  published: boolean;
  attachment: Attachment | null;
  attachmentDirty: boolean;
  image: ProgramImage | null;
  imageDirty: boolean;
};

const EMPTY_NOTICE_DRAFT: NoticeDraft = {
  id: "",
  version: 0,
  title: "",
  body: "",
  published: false,
  pinned: false,
  color: "",
  textColor: "",
};

const EMPTY_PROGRAM_DRAFT: ProgramDraft = {
  id: "",
  version: 0,
  title: "",
  date: "",
  start: "",
  end: "",
  place: "",
  description: "",
  published: false,
  attachment: null,
  attachmentDirty: false,
  image: null,
  imageDirty: false,
};

// 일정 여러 개 한 번에: 한 줄이 일정 하나. "09:00-10:00 개회식 | 대강당" (장소는 | 또는 탭 뒤, 생략 가능).
type BulkProgramLine = { line: number; start: string; end: string; title: string; place: string };
function parseBulkPrograms(raw: string): { items: BulkProgramLine[]; problems: string[] } {
  const items: BulkProgramLine[] = [];
  const problems: string[] = [];
  const pad = (value: string) => value.replace(/^(\d):/u, "0$1:");
  raw.split(/\r?\n/u).forEach((text, index) => {
    const line = text.trim();
    if (!line) return;
    const match = /^(\d{1,2}:\d{2})\s*[-~–]\s*(\d{1,2}:\d{2})\s+(.+)$/u.exec(line);
    if (!match) { problems.push(`${index + 1}번째 줄: 「09:00-10:00 제목 | 장소」 모양으로 적어 주세요.`); return; }
    const start = pad(match[1]);
    const end = pad(match[2]);
    const valid = (time: string) => Number(time.slice(0, 2)) < 24 && Number(time.slice(3)) < 60;
    if (!valid(start) || !valid(end)) { problems.push(`${index + 1}번째 줄: 시간이 올바르지 않습니다.`); return; }
    if (end <= start) { problems.push(`${index + 1}번째 줄: 종료가 시작보다 늦어야 합니다.`); return; }
    const [title, place = ""] = match[3].split(/\s*(?:\||\t)\s*/u).map((part) => part.trim());
    if (!title) { problems.push(`${index + 1}번째 줄: 제목이 없습니다.`); return; }
    if (title.length > PROGRAM_TITLE_MAX || place.length > PROGRAM_PLACE_MAX) { problems.push(`${index + 1}번째 줄: 제목이나 장소가 너무 깁니다.`); return; }
    items.push({ line: index + 1, start, end, title, place });
  });
  return { items, problems };
}

function randomCommandId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `web-${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
}

function text(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function contentVersion(value: Record<string, unknown> | null): number {
  return Number.isSafeInteger(value?.version) && Number(value?.version) >= 0 ? Number(value?.version) : 0;
}

function parseNotice(value: unknown): Notice | null {
  const item = asRecord(value);
  if (!item || typeof item.id !== "string" || !item.id) return null;
  if (typeof item.title !== "string") return null;
  return {
    id: item.id,
    title: item.title,
    body: text(item.body),
    published: item.published === true,
    publishedAt: text(item.publishedAt),
    pinned: item.pinned === true,
    color: noticeHex(item.color),
    textColor: noticeHex(item.textColor),
    at: text(item.at),
    version: contentVersion(item),
    draft: { title: text(asRecord(item.draft)?.title, item.title), body: text(asRecord(item.draft)?.body, text(item.body)), pinned: (asRecord(item.draft) ?? item).pinned === true, color: noticeHex((asRecord(item.draft) ?? item).color), textColor: noticeHex((asRecord(item.draft) ?? item).textColor) },
  };
}

function parseAttachment(value: unknown): Attachment | null {
  const item = asRecord(value);
  if (!item || typeof item.fileId !== "string" || !item.fileId) return null;
  return { fileId: item.fileId, name: text(item.name) };
}

function parseProgramImage(value: unknown): ProgramImage | null {
  const item = asRecord(value);
  if (!item || typeof item.fileId !== "string" || !item.fileId) return null;
  return { fileId: item.fileId, name: text(item.name), alt: text(item.alt) };
}

function parseProgram(value: unknown): ProgramItem | null {
  const item = asRecord(value);
  if (!item || typeof item.id !== "string" || !item.id) return null;
  if (typeof item.title !== "string") return null;
  return {
    id: item.id,
    title: item.title,
    date: text(item.date),
    start: text(item.start),
    end: text(item.end),
    place: text(item.place),
    description: text(item.description),
    published: item.published === true,
    publishedAt: text(item.publishedAt),
    attachment: parseAttachment(item.attachment),
    image: parseProgramImage(item.image),
    version: contentVersion(item),
    draft: (() => { const d = asRecord(item.draft) ?? item; return { title: text(d.title), date: text(d.date), start: text(d.start), end: text(d.end), place: text(d.place), description: text(d.description), attachment: parseAttachment(d.attachment), image: parseProgramImage(d.image) }; })(),
  };
}

// Shared with the hub's 게시 상태 line (lib/attendee-screen-status) so both read a venue the same way.
function parseVenue(value: unknown): Venue {
  return normalizeVenue(value);
}

function noticeColorLabel(color: string, textColor: string): string {
  if (!color && !textColor) return "행사 색 (기본)";
  return `배경 ${color || "행사 색"} · 글자 ${textColor || "자동"}`;
}

// The review shows the card colors as a small card, not only as hex codes.
function noticeColorSample(color: string, textColor: string): ReactNode {
  const label = noticeColorLabel(color, textColor);
  if (!color && !textColor) return label;
  return <span className={styles.colorSample}>
    <span className={styles.colorSwatch} style={{ background: color || "var(--brand)", color: noticeInk(color, textColor) }} aria-hidden="true">공지</span>
    <span>{label}</span>
  </span>;
}

function noticeChanges(item: Notice, publish = true): PublicationChange[] {
  const next = publish ? item.draft : item;
  return [
    { label: "공개 상태", before: item.published ? "게시 중" : "비공개", after: publish ? "게시 중" : "비공개" },
    { label: "제목", before: item.published ? item.title : "", after: publish ? next.title : "참가자에게 보이지 않음" },
    { label: "내용", before: item.published ? item.body : "", after: publish ? next.body : "참가자에게 보이지 않음" },
    { label: "상단 고정", before: item.published && item.pinned ? "고정" : "고정 안 함", after: !publish ? "비공개 (설정 유지)" : next.pinned ? "고정" : "고정 안 함" },
    { label: "카드 색", before: item.published ? noticeColorLabel(item.color, item.textColor) : "", after: publish ? noticeColorLabel(next.color, next.textColor) : "참가자에게 보이지 않음",
      beforeView: noticeColorSample(item.color, item.textColor), afterView: publish ? noticeColorSample(next.color, next.textColor) : undefined },
  ];
}

function programChanges(item: ProgramItem, publish = true): PublicationChange[] {
  const next = publish ? item.draft : item;
  const fields = [
    ["제목", item.title, next.title],
    ["일정", `${item.date} ${item.start}–${item.end}`, `${next.date} ${next.start}–${next.end}`],
    ["장소", item.place, next.place], ["내용", item.description, next.description],
    ["첨부 자료", item.attachment?.name || (item.attachment ? "PDF 자료" : ""),
      (next.attachment?.name || (next.attachment ? "PDF 자료" : "")) + (item.attachment && next.attachment && item.attachment.fileId !== next.attachment.fileId ? " (교체)" : "")],
    ["일정 이미지", item.image ? `${item.image.name || "이미지"}
${item.image.alt}` : "",
      next.image ? `${next.image.name || "이미지"}${item.image && item.image.fileId !== next.image.fileId ? " (교체)" : ""}
${next.image.alt}` : ""],
  ];
  return [{ label: "공개 상태", before: item.published ? "게시 중" : "비공개", after: publish ? "게시 중" : "비공개" },
    ...fields.map(([label, before, after]) => ({ label, before: item.published ? before : "", after: publish ? after : "참가자에게 보이지 않음" }))];
}

function venueChanges(item: Venue & { draft: Venue }): PublicationChange[] {
  return [
    ...([["장소 이름", "name"], ["주소", "address"], ["길찾기", "directions"], ["문의", "contact"], ["안내 문구", "description"]] as const)
      .map(([label, key]) => ({ label, before: item[key], after: item.draft[key] })),
    { label: "안내도", before: item.map ? `${item.map.image?.name || "안내도 이미지"}\n${item.map.alt}` : "",
      after: item.draft.map ? `${item.draft.map.image?.name || "안내도 이미지"}${item.map && item.map.image?.fileId !== item.draft.map.image?.fileId ? " (교체)" : ""}\n${item.draft.map.alt}` : "" },
  ];
}

// 비활성 '초안 저장'·'게시 검토' 버튼 옆에 이유를 한 줄씩 보인다. 버튼은 aria-describedby로 이 줄을 가리킨다.
function DisabledReasons({ idPrefix, save, publish }: { idPrefix: string; save: string | null; publish: string | null }) {
  return (
    <>
      {save ? <p id={`${idPrefix}-save-reason`} className={styles.help}>초안 저장: {save}</p> : null}
      {publish ? <p id={`${idPrefix}-publish-reason`} className={styles.help}>게시 검토: {publish}</p> : null}
    </>
  );
}

function hasChanges(changes: PublicationChange[]): boolean {
  return changes.some(change => change.before !== change.after);
}

function sameVenueText(left: Venue, right: Venue): boolean {
  return (["name", "address", "directions", "contact", "description"] as const).every(key => left[key] === right[key]);
}

function CrumbChevron() {
  return <svg className={styles.crumbIcon} viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d="M14.5 6.5 9 12l5.5 5.5" /></svg>;
}

// Reopened 2026-11-24 (H1): "비공개" mixed two different things. 임시 저장 = never
// published (still being written); 게시 내림 = published once, then taken down on purpose.
// 게시 대기 = published, with a saved edit that waits for a publish review.
type ContentStatus = "live" | "edit" | "draft" | "off";

function contentStatusOf(item: { published: boolean; publishedAt: string }, edited: boolean): ContentStatus {
  if (item.published) return edited ? "edit" : "live";
  return item.publishedAt ? "off" : "draft";
}

// What the editor says about reaching attendees, by the item's real state.
function previewTieText(item: { published: boolean; publishedAt: string } | null): string {
  if (!item) return "게시하기 전까지 참가자에게는 보이지 않습니다.";
  if (item.published) return "게시 중입니다. 수정하면 다시 게시해야 반영됩니다.";
  if (item.publishedAt) return "게시를 내려 참가자에게 보이지 않습니다. 게시 검토를 거쳐 다시 게시하세요.";
  return "아직 참가자에게 보이지 않습니다. 게시 검토를 거쳐 게시하세요.";
}

// Reopened 2026-11-20 (디자인 시스템 적용): state is one StatusPill everywhere
// (ledger rows, editor head). 게시 중 = ok, 수정본 있음 = wait (the draft waits
// on a publish review), 비공개 = neutral. The text carries the meaning.
const STATUS_TONE: Record<ContentStatus, StatusPillTone> = { live: "ok", edit: "wait", draft: "neutral", off: "neutral" };
const STATUS_LABEL: Record<ContentStatus, string> = { live: "게시 중", edit: "게시 대기", draft: "임시 저장", off: "게시 내림" };

function ContentStatusPill({ status, size = "md" }: { status: ContentStatus; size?: "sm" | "md" }) {
  return <StatusPill tone={STATUS_TONE[status]} size={size} dot>{STATUS_LABEL[status]}</StatusPill>;
}

// One flat ledger row for every content type (shared ListRow): a state tile, the title with its state pill beside it
// (the name keeps one line and ends in an ellipsis; the pills never shrink), and a one-line summary. The row
// itself opens the editor; the only other control is a ⋯ menu beside it (a sibling, never nested). A row that is shown
// on the attendee phone says so in its tile (green); the amber tile is an
// edited draft that still waits for a publish review.
function LedgerRow({ status, title, summary, pinned = false, attachment = false, note = "", highlight = false, onOpen, action, disabled, disabledReason }: {
  status: ContentStatus;
  title: string;
  summary: string;
  pinned?: boolean;
  attachment?: boolean;
  note?: string;
  highlight?: boolean;
  onOpen?: () => void;
  // A separate control beside the row button (a ⋯ menu): a sibling of it, never inside it.
  action?: ReactNode;
  disabled: boolean;
  disabledReason?: string;
}) {
  const open = onOpen && !disabled ? onOpen : undefined;
  return (
    <li className={styles.ledgerItem} data-ledger-status={status} data-highlight={highlight ? "true" : undefined} tabIndex={highlight ? -1 : undefined} data-disabled={disabled && onOpen ? "true" : undefined} title={disabled && onOpen ? disabledReason : undefined}>
      <ListRow
        as="div"
        title={(
          <span className={styles.ledgerTitle}>
            <span className={styles.ledgerName}>{title || "제목 없음"}</span>
            {pinned ? <StatusPill tone="info" size="sm">고정</StatusPill> : null}
            {attachment ? <StatusPill tone="neutral" size="sm">PDF</StatusPill> : null}
            <ContentStatusPill status={status} size="sm" />
          </span>
        )}
        meta={summary || note ? <span className={styles.rowSummary}>{[note, summary].filter(Boolean).join(" · ")}</span> : undefined}
        leading={<span className={styles.dot} data-status={status} aria-hidden="true" />}
        onClick={open}
        action={action}
        chevron={Boolean(open)}
        density="comfortable"
      />
    </li>
  );
}

class CommandFailure extends Error {
  field: string | null;

  constructor(failure: Failure) {
    super(failure.message);
    this.field = failure.field;
  }
}

// v1.2 (owner, 2026-12-17): the three tabs of this screen are three menu rows with their own addresses (공지사항 `/content`,
// 타임테이블 `/content/program`, 행사장 정보 `/content/venue`). The open tab is the address, so `initialTab` never changes while
// the screen is mounted; the old `#content-*` fragments and the phone preview's "edit this screen" move to the other address.
const CONTENT_TAB_PAGE = { notice: "content", program: "contentProgram", venue: "contentVenue" } as const;

export default function ContentWorkspace({ eventId, initialTab = "notice" }: { eventId: string; initialTab?: ContentTab }) {
  const router = useRouter();
  const [state, setState] = useState<WorkspaceState>({ kind: "loading" });
  const [notice, setNotice] = useState<string | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // Which authoring tab is open and which attendee screen the phone shows.
  // Switching tabs moves the phone to the matching screen; the phone's own
  // tabs can still look at any other screen without leaving the editor.
  const tab: ContentTab = initialTab;
  const pageId = CONTENT_TAB_PAGE[tab];
  const [previewScreen, setPreviewScreen] = useState<PreviewScreen>(initialTab);
  const [previewStageOpen, setPreviewStageOpen] = useState(false);
  // The hub's "게시 전 N건 확인" link (and a link that arrives with a section hash) points at
  // the first item waiting for a publish review: its tab opens and its row is outlined.
  const [reviewFocus, setReviewFocus] = useState<ContentTab | null>(null);
  const [highlightId, setHighlightId] = useState<string | null>(null);

  const [noticeDialogOpen, setNoticeDialogOpen] = useState(false);
  const [noticeDraft, setNoticeDraft] = useState<NoticeDraft>(EMPTY_NOTICE_DRAFT);
  const [noticeDialogFailure, setNoticeDialogFailure] = useState<Failure | null>(null);
  const [noticeDialogBusy, setNoticeDialogBusy] = useState(false);

  const [programDialogOpen, setProgramDialogOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  // 「게시 검토」 on unsaved changes saves the draft first, then opens the review once the list holds that version.
  const [reviewAfterSave, setReviewAfterSave] = useState<{ kind: "notice" | "program"; id: string; version: number } | null>(null);
  const [publishedPopup, setPublishedPopup] = useState<string | null>(null);
  const [bulkText, setBulkText] = useState("");
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkError, setBulkError] = useState<string | null>(null);
  const [programDraft, setProgramDraft] = useState<ProgramDraft>(EMPTY_PROGRAM_DRAFT);
  const [programDialogFailure, setProgramDialogFailure] = useState<Failure | null>(null);
  const [programDialogBusy, setProgramDialogBusy] = useState(false);
  const [uploadingAttachment, setUploadingAttachment] = useState(false);
  const [programUploadUncertain, setProgramUploadUncertain] = useState(false);
  const [programUploadAbandonConfirm, setProgramUploadAbandonConfirm] = useState(false);
  const programUploadRef = useRef<{ eventId: string; file: File; commandId: string; uncertain: boolean; kind: "attachment" | "image" } | null>(null);
  const programUploadGateRef = useRef(false);
  const [timetableDirty, setTimetableDirty] = useState(false);
  const [, setAttemptRevision] = useState(0);
  const [pendingContent, setPendingContent] = useState<ContentAttempt | null>(null);
  const pendingContentRef = useRef<ContentAttempt | null>(null);
  const activeEventRef = useRef(eventId);
  activeEventRef.current = eventId;
  const [checkingContent, setCheckingContent] = useState(false);
  const [abandonContentConfirm, setAbandonContentConfirm] = useState(false);
  const [contentRecoveryError, setContentRecoveryError] = useState<string | null>(null);
  const otherContentReceipt = useEventReceipts(eventId).some((item) =>
    ["notice.save", "program.save", "venue.save", "timetable.save", "notice.publish", "program.publish", "venue.publish", "notice.publish-reviewed", "program.publish-reviewed", "venue.publish-reviewed"].includes(item.command) && item.commandId !== pendingContentRef.current?.commandId);
  // 화면 위 「사용함/사용안함」 스위치가 기능을 바꾸면 이 화면의 기능 상태도 다시 읽는다. 다시 읽지 않으면 켠 기능을 꺼진 것으로 막는다.
  useEffect(() => {
    const refresh = () => { void load(true); };
    window.addEventListener(FEATURES_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(FEATURES_CHANGED_EVENT, refresh);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId]);
  useEffect(() => {
    if (!pendingContent || pendingContent.eventId !== eventId) return;
    return manageOperatorReceipt(pendingContent.commandId);
  }, [eventId, pendingContent]);

  const [publication, setPublication] = useState<{ kind: PublicationKind; id: string; version: number; published: boolean; destinations: PublicationDestinations } | null>(null);
  const [publicationError, setPublicationError] = useState<string | null>(null);
  const [publicationConflict, setPublicationConflict] = useState(false);
  const venueDraftVersionRef = useRef(0);
  const [venueDraft, setVenueDraft] = useState<Venue | null>(null);
  const [venueFile, setVenueFile] = useState<File | null>(null);
  const [venuePreview, setVenuePreview] = useState<string | null>(null);
  const [venueUploadUncertain, setVenueUploadUncertain] = useState(false);
  const [venueUploadAbandonConfirm, setVenueUploadAbandonConfirm] = useState(false);
  const [venueRestoreConfirm, setVenueRestoreConfirm] = useState(false);
  const venueUploadRef = useRef<{ file: File; commandId: string; attempts: number } | null>(null);
  const venueSaveGateRef = useRef(false);
  const mapTouchedRef = useRef(false);
  const mapEditBaselineRef = useRef<{ fileId: string; alt: string } | null>(null);

  useEffect(() => {
    if (!venueFile) { setVenuePreview(null); return; }
    const url = URL.createObjectURL(venueFile);
    setVenuePreview(url);
    return () => URL.revokeObjectURL(url);
  }, [venueFile]);

  // In-place confirmations for the irreversible deletes (one open at a time,
  // holding only the target id). Dialog dismissal gates stay on
  // window.confirm via canCloseNoticeDialog/canCloseProgramDialog.
  const [noticeDeletePendingId, setNoticeDeletePendingId] = useState<string | null>(null);
  const [programDeletePendingId, setProgramDeletePendingId] = useState<string | null>(null);
  // Pinning a published notice to the venue screen, or giving the screen back to its default
  // rotation, is asked once in place (UI only): it holds the row and which of the two. The actual
  // write reuses postCommand("display.set") with the same idempotency and busy discipline as every
  // other command here. Publishing never touches the screen; only these two menu items do.
  // 대형 화면을 따라가는 독립 스크린 수: 공지 고정·기본 안내 복귀 확인이 함께 바뀌는 수를 알린다. 확인을 열 때마다 한 번 다시 읽는다.
  const followScreens = useFollowScreenCount(eventId);
  const [noticeDisplayPending, setNoticeDisplayPending] = useState<{ id: string; mode: NoticeScreenMode } | null>(null);
  // Synchronous guard: state flags flip only after a rerender, so a double confirm would otherwise run twice.
  const displayApplyRef = useRef(false);
  const [previewSource, setPreviewSource] = useState<PreviewSource>("draft");
  const [previewAudience, setPreviewAudience] = useState<PreviewAudience>("registered");

  // One idempotency id per command+payload fingerprint. Payload literals are
  // rebuilt identically on retry, so the same logical write reuses its id;
  // any edit fingerprints differently and takes a fresh id. Entries clear
  // only on success; ambiguous or rejected responses keep them harmlessly
  // (a corrected payload is a new fingerprint). Toggles and deletes
  // overwrite by id, so a same-payload replay converges instead of doubling.
  const commandIdCache = useRef(new Map<string, string>());
  // Synchronous in-flight gate: state flags flip only after rerender, so
  // same-turn double submits would overlap without this ref.
  const commandBusyRef = useRef(false);
  // Dirty-dismiss baselines: dialog snapshots for canClose, server baseline
  // for the venue draft so silent reloads never wipe unsaved edits.
  const noticeInitialRef = useRef<NoticeDraft>(EMPTY_NOTICE_DRAFT);
  const programInitialRef = useRef<ProgramDraft>(EMPTY_PROGRAM_DRAFT);
  const venueBaselineRef = useRef<Venue | null>(null);

  async function load(silent = false, adoptVenue = false): Promise<boolean> {
    if (!silent) setState({ kind: "loading" });
    try {
      const [meRes, bootRes] = await Promise.all([
        consoleFetch("/api/auth/me", { cache: "no-store" }),
        consoleFetch(`/api/events/${encodeURIComponent(eventId)}/bootstrap`, { cache: "no-store" }),
      ]);
      if (activeEventRef.current !== eventId) return false;
      if (meRes.status === 401 || bootRes.status === 401) {
        router.push(loginHrefForLocation(window.location.pathname, window.location.search));
        return false;
      }
      const me = (await meRes.json().catch(() => null)) as {
        user?: { id?: unknown; role?: unknown } | null;
      } | null;
      const boot = (await bootRes.json().catch(() => null)) as {
        state?: {
          events?: unknown;
          clients?: unknown;
          memberships?: unknown;
          workspaces?: Record<string, unknown>;
        } | null;
      } | null;
      if (activeEventRef.current !== eventId) return false;
      const bootstrap = boot?.state;
      if (!meRes.ok || !bootRes.ok || !me?.user || !bootstrap) {
        if (!silent) setState({ kind: "failed", message: "콘텐츠 정보를 불러오지 못했습니다." });
        else setFailure({ message: "최신 콘텐츠를 불러오지 못했습니다. 다시 확인하세요.", field: null });
        return false;
      }
      const role = typeof me.user.role === "string" ? me.user.role : "";
      const myId = typeof me.user.id === "string" ? me.user.id : "";
      // Raw membership grants ride along untouched: omitted write reads as
      // full access, an explicit [] as read-only. Gates below re-check per
      // section (notice.save for 공지·장소, program.save for 일정) through
      // the capability helper; server/event-permissions.js stays authoritative.
      const memberships: Array<{ accountId: string; eventId: string; write?: unknown }> = Array.isArray(bootstrap.memberships)
        ? bootstrap.memberships.flatMap((item) => {
            const membership = asRecord(item);
            if (!membership || typeof membership.accountId !== "string" || typeof membership.eventId !== "string") return [];
            return [{ accountId: membership.accountId, eventId: membership.eventId, write: membership.write }];
          })
        : [];
      const event = Array.isArray(bootstrap.events)
        ? bootstrap.events.flatMap((item) => {
            const record = asRecord(item);
            return record && record.id === eventId ? [record] : [];
          })[0]
        : undefined;
      const workspace = asRecord(bootstrap.workspaces?.[eventId]);
      if (!event || !workspace) {
        if (!silent) setState({ kind: "failed", message: "행사를 찾을 수 없습니다.", reason: "notFound" });
        else setFailure({ message: "최신 행사 정보를 확인하지 못했습니다. 다시 확인하세요.", field: null });
        return false;
      }
      if (!Array.isArray(workspace.notices) || !Array.isArray(workspace.program) || !asRecord(workspace.venue)) {
        if (!silent) setState({ kind: "failed", message: "콘텐츠 정보가 불완전합니다. 다시 불러오세요." });
        else setFailure({ message: "최신 콘텐츠 정보가 불완전합니다. 다시 확인하세요.", field: null });
        return false;
      }
      const notices = Array.isArray(workspace.notices)
        ? workspace.notices.flatMap((value) => {
            const parsed = parseNotice(value);
            return parsed ? [parsed] : [];
          })
        : [];
      // The server keeps program sorted by date+start; mirror it so the
      // console reads in the same order attendees see.
      const program = (Array.isArray(workspace.program)
        ? workspace.program.flatMap((value) => {
            const parsed = parseProgram(value);
            return parsed ? [parsed] : [];
          })
        : []).sort((left, right) => (left.date + left.start).localeCompare(right.date + right.start));
      const timetableRecord = asRecord(workspace.timetable);
      const timetableImage = asRecord(timetableRecord?.image);
      const timetable: Timetable | null = timetableRecord && typeof timetableImage?.fileId === "string" && timetableImage.fileId
        ? { fileId: timetableImage.fileId, name: text(timetableImage.name), alt: text(timetableRecord.alt) } : null;
      const venueRecord = asRecord(workspace.venue);
      const venue = { ...parseVenue(venueRecord), draft: parseVenue(asRecord(venueRecord?.draft) ?? venueRecord), version: contentVersion(venueRecord) };
      const features = Array.isArray(event.features)
        ? event.features.filter((feature): feature is string => typeof feature === "string")
        : [];
      const displayRecord = asRecord(workspace.display);
      const display = {
        type: typeof displayRecord?.type === "string" ? String(displayRecord.type) : "idle",
        noticeId: typeof displayRecord?.noticeId === "string" ? String(displayRecord.noticeId) : "",
      };
      const pageExperience = asRecord(workspace.pageExperience);
      const publishedDesign = asRecord(pageExperience?.published) ?? {};
      const branding = asRecord(workspace.branding) ?? {};
      const keyvisual = normalizeHomeImage(Object.hasOwn(publishedDesign, "keyvisual") ? publishedDesign.keyvisual : branding.keyvisual);
      // The phone previews the published 참가자 페이지 design; the same
      // normalizers and visibility rules the public pages use.
      const design: PreviewDesign = {
        homeStyle: normalizeHomeStyle(publishedDesign.homeStyle),
        homeMenus: normalizeHomeMenus(publishedDesign.homeMenus),
        accent: /^#[0-9a-f]{6}$/i.test(text(publishedDesign.accent)) ? text(publishedDesign.accent).toUpperCase() : "#E76D26",
        keyvisualUrl: keyvisual?.fileId ? `/api/events/${encodeURIComponent(eventId)}/files/${encodeURIComponent(keyvisual.fileId)}` : keyvisual?.data || null,
        defaultHomeBanner: workspace.defaultHomeBanner === "neutral" ? "neutral" : "legacy",
        intro: text(publishedDesign.intro) || text(branding.tagline) || "참가에 필요한 안내를 확인하세요.",
        showSchedule: publishedDesign.showSchedule !== false,
        showAnnouncements: publishedDesign.showAnnouncements !== false,
        showPrograms: publishedDesign.showPrograms !== false,
        showVenue: publishedDesign.showVenue !== false && features.includes("venue"),
        // 추가 메뉴 (2026-12-16): the same three facts the public home reads, so the phone shows the rows an attendee gets.
        unavailableMenus: featureUnavailableMenus(new Set(features)),
        programs: publishedPrograms(workspace.modules, new Set(features)),
        venueFilled: venueHasInfo(new Set(features), workspace.venue),
        rowState: homeRowState(workspace),
        rankedVote: Array.isArray(workspace.teams) && workspace.teams.some((team) => typeof asRecord(team)?.id === "string" && typeof asRecord(team)?.name === "string"),
        hasTimetable: timetableHasImage(workspace.timetable),
      };
      const client = Array.isArray(bootstrap.clients)
        ? bootstrap.clients.map(asRecord).find((item) => item?.id === event.clientId)
        : undefined;
      setState({
        kind: "ready",
        eventName: text(event.name, eventId),
        slug: text(event.slug),
        publishedPage: asRecord(asRecord(workspace.pageExperience)?.published) ?? {},
        stage: text(event.stage).toUpperCase(),
        eventMeta: {
          clientName: text(client?.name),
          date: text(event.date),
          start: text(event.start),
          end: text(event.end),
          venue: venue.name || text(event.venue),
        },
        features,
        role,
        userId: myId,
        memberships,
        notices,
        program,
        timetable,
        venue,
        screenEnabled: features.includes("screen"),
        display,
        screen: parseProgramScreen(event, workspace),
        design,
      });
      // An accepted canonical refresh invalidates a pending output intent: a
      // notice edited or unpublished-then-republished underneath would
      // otherwise leave a confirm against changed state. Failed loads keep
      // the pending confirm so the operator can still retry it.
      setNoticeDisplayPending(null);
      setVenueDraft((current) => {
        // Preserve an independently dirty venue draft across silent reloads
        // (e.g. a notice publish refreshing state must not wipe typed input).
        const baseline = venueBaselineRef.current;
        if (!adoptVenue && current && baseline && JSON.stringify(current) !== JSON.stringify(baseline)) {
          // Rebase an untouched map only when the remote text is unchanged.
          // Concurrent text edits keep their original revision and conflict
          // rather than silently overwriting the other operator's work.
          if (!mapTouchedRef.current && sameVenueText(baseline, venue.draft)) {
            venueBaselineRef.current = venue.draft;
            venueDraftVersionRef.current = venue.version;
            return { ...current, map: venue.draft.map };
          }
          return current;
        }
        venueBaselineRef.current = venue.draft;
        venueDraftVersionRef.current = venue.version;
        return venue.draft;
      });
      return true;
    } catch {
      if (activeEventRef.current !== eventId) return false;
      if (!silent) setState({ kind: "failed", message: "연결하지 못했습니다. 다시 시도하세요." });
      else setFailure({ message: "최신 콘텐츠를 불러오지 못했습니다. 다시 확인하세요.", field: null });
      return false;
    }
  }

  useEffect(() => {
    setPublication(null);
    setPublicationError(null); setPublicationConflict(false);
    setNoticeDialogOpen(false);
    setProgramDialogOpen(false);
    setVenueDraft(null);
    venueBaselineRef.current = null;
    venueDraftVersionRef.current = 0;
    mapTouchedRef.current = false;
    mapEditBaselineRef.current = null;
    venueUploadRef.current = null;
    setVenueFile(null);
    setVenueUploadUncertain(false);
    setVenueRestoreConfirm(false);
    setFailure(null);
    setNotice(null);
    if (pendingContentRef.current && pendingContentRef.current.eventId !== eventId) {
      pendingContentRef.current = null;
      setPendingContent(null);
      setContentRecoveryError(null);
      setAbandonContentConfirm(false);
      commandIdCache.current.clear();
    }
    if (programUploadRef.current && programUploadRef.current.eventId !== eventId) {
      programUploadRef.current = null;
      setProgramUploadUncertain(false);
      setProgramUploadAbandonConfirm(false);
      setUploadingAttachment(false);
    }
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId]);

  const hadOtherContentReceipt = useRef(false);
  useEffect(() => {
    if (hadOtherContentReceipt.current && !otherContentReceipt && !pendingContentRef.current) void load(true);
    hadOtherContentReceipt.current = otherContentReceipt && !commandBusyRef.current;
    // The scoped receipt's removal requires a fresh canonical list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId, otherContentReceipt]);

  // Draft-guard dirty state, evaluated before every early return below. True
  // diffs against the dialog open-snapshots and the venue server baseline
  // (not merely open dialogs), plus in-flight uploads. Clean post-save
  // screens navigate without a confirm.
  const noticeDialogDirty =
    noticeDialogOpen &&
    JSON.stringify(noticeDraft) !== JSON.stringify(noticeInitialRef.current);
  const programDialogDirty =
    programDialogOpen &&
    JSON.stringify(programDraft) !== JSON.stringify(programInitialRef.current);
  const venueDirty =
    state.kind === "ready" &&
    venueDraft !== null &&
    venueBaselineRef.current !== null &&
    JSON.stringify(venueDraft) !== JSON.stringify(venueBaselineRef.current);
  useConsoleDraftGuard(
    noticeDialogDirty || programDialogDirty || venueDirty || uploadingAttachment || programUploadUncertain || Boolean(venueFile) || venueUploadUncertain || timetableDirty || Boolean(pendingContent),
    pendingContent || programUploadUncertain
      ? "저장 또는 업로드가 이미 처리됐을 수 있습니다. 화면을 떠나면 원래 입력과 파일은 복원되지 않습니다."
      : "작성 중인 콘텐츠나 저장하지 않은 장소 안내·타임테이블이 있습니다. 페이지를 떠나면 사라집니다."
  );

  // A clean open editor follows the saved record: a publish or a refresh
  // moves the item's version, and the next save must carry the new one. A
  // dirty editor is never overwritten.
  useEffect(() => {
    if (state.kind !== "ready" || !noticeDialogOpen || !noticeDraft.id || noticeDialogDirty) return;
    const item = state.notices.find((entry) => entry.id === noticeDraft.id);
    if (!item || (item.version === noticeDraft.version && item.published === noticeDraft.published)) return;
    const snapshot = { id: item.id, ...item.draft, version: item.version, published: item.published };
    noticeInitialRef.current = snapshot;
    setNoticeDraft(snapshot);
  }, [state, noticeDialogOpen, noticeDraft, noticeDialogDirty]);
  useEffect(() => {
    if (state.kind !== "ready" || !programDialogOpen || !programDraft.id || programDialogDirty) return;
    const item = state.program.find((entry) => entry.id === programDraft.id);
    if (!item || (item.version === programDraft.version && item.published === programDraft.published)) return;
    const snapshot = { id: item.id, ...item.draft, version: item.version, published: item.published, attachmentDirty: false, imageDirty: false };
    programInitialRef.current = snapshot;
    setProgramDraft(snapshot);
  }, [state, programDialogOpen, programDraft, programDialogDirty]);

  // Settings and other screens deep-link to the old section anchors
  // (#content-notices / #content-program / #content-venue); they now pick the
  // matching tab, on load and when the hash changes.
  const confirmLeave = useConsoleLeaveConfirmation();
  const confirmLeaveRef = useRef(confirmLeave);
  confirmLeaveRef.current = confirmLeave;
  useEffect(() => {
    const openTab = (target: ContentTab) => {
      if (target === initialTab) { setPreviewScreen(target); setNotice(null); setReviewFocus(target); return; }
      // Another tab is another address: an unsaved notice/schedule/venue draft is asked about first (the console draft guard),
      // and the query (?closeReturn= …) travels with it; the old #hash is dropped.
      const href = consolePageHref(CONTENT_TAB_PAGE[target], eventId);
      if (href && confirmLeaveRef.current()) router.replace(`${href}${window.location.search}`);
    };
    const fromHash = () => {
      const target = ({ "#content-notices": "notice", "#content-program": "program", "#content-venue": "venue" } as Record<string, ContentTab>)[window.location.hash];
      if (target) openTab(target);
    };
    // The hub link of a screen that is already open changes no address, so it sends this instead.
    const fromHub = (event: Event) => {
      const source = (event as CustomEvent<HubReviewDetail>).detail?.source;
      const target = ({ notice: "notice", program: "program", venue: "venue" } as Record<string, ContentTab>)[source ?? "notice"];
      if (target) openTab(target);
    };
    fromHash();
    window.addEventListener("hashchange", fromHash);
    window.addEventListener(HUB_REVIEW_EVENT, fromHub);
    return () => {
      window.removeEventListener("hashchange", fromHash);
      window.removeEventListener(HUB_REVIEW_EVENT, fromHub);
    };
  }, []);

  // 개요의 「새 공지 올리기」 막대는 #content-notice-new 로 와서 「새 공지」 작성 화면을 바로 연다. 주소는 공지 탭으로 되돌려
  // 새로고침해도 빈 작성 화면이 다시 열리지 않게 한다. (불러오는 중 early return 보다 위에 둔다: 훅 순서.)
  useEffect(() => {
    if (state.kind !== "ready" || !reviewAfterSave) return;
    const list = reviewAfterSave.kind === "notice" ? state.notices : state.program;
    const item = list.find((entry) => entry.id === reviewAfterSave.id);
    if (!item || item.version !== reviewAfterSave.version) return;
    setReviewAfterSave(null);
    openPublication(reviewAfterSave.kind, item.id, item.version, true);
  });

  useEffect(() => {
    if (state.kind !== "ready" || window.location.hash !== "#content-notice-new") return;
    window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}#content-notices`);
    setPreviewScreen("notice");
    const writable = canWriteEvent({ role: state.role, userId: state.userId, memberships: state.memberships, eventId }, "notice.save");
    if (writable && state.stage !== "ARCHIVED") openNoticeCreate();
  });

  // Outline the first row of that tab that waits for a publish review, once the list is
  // on screen, and bring it into view. The outline fades after a few seconds.
  useEffect(() => {
    if (!reviewFocus || state.kind !== "ready") return;
    setReviewFocus(null);
    const waiting = reviewFocus === "notice"
      ? state.notices.find((item) => item.published && hasChanges(noticeChanges(item)))
      : reviewFocus === "program" ? state.program.find((item) => item.published && hasChanges(programChanges(item))) : undefined;
    if (!waiting) return;
    setHighlightId(waiting.id);
    // No cleanup on purpose: clearing reviewFocus above re-runs this effect, which must not
    // cancel the scroll or the fade timers it just started.
    window.requestAnimationFrame(() => {
      const row = document.querySelector<HTMLElement>('[data-highlight="true"]');
      row?.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      // The hub link that asked for this may have unmounted with its popover; the waiting row takes focus.
      row?.focus({ preventScroll: true });
    });
    window.setTimeout(() => setHighlightId(null), 4000);
  }, [reviewFocus, state]);

  // Opening an editor moves focus to its first field; closing hands it back
  // to the tab it came from, so keyboard users never land on <body>.
  const editorOpenRef = useRef({ notice: false, program: false });
  useEffect(() => {
    const was = editorOpenRef.current;
    const frame = window.requestAnimationFrame(() => {
      if (noticeDialogOpen && !was.notice) document.getElementById("content-notice-title")?.focus();
      if (programDialogOpen && !was.program) document.getElementById("content-program-title")?.focus();
      if ((was.notice && !noticeDialogOpen) || (was.program && !programDialogOpen)) document.getElementById(was.notice && !noticeDialogOpen ? "content-tab-notice" : "content-tab-program")?.focus();
      editorOpenRef.current = { notice: noticeDialogOpen, program: programDialogOpen };
    });
    return () => window.cancelAnimationFrame(frame);
  }, [noticeDialogOpen, programDialogOpen]);

  async function postCommand(command: string, payload: Record<string, unknown>, validate?: (data: Record<string, unknown> | null) => boolean, origin: ContentAttempt["origin"] = "row"): Promise<Record<string, unknown>> {
    if (archived) {
      throw new CommandFailure({ message: "보관된 행사는 읽기 전용입니다.", field: null });
    }
    if (commandBusyRef.current) {
      throw new CommandFailure({ message: "처리 중입니다. 잠시 뒤 다시 시도하세요.", field: null });
    }
    commandBusyRef.current = true;
    const fingerprint = `${command}:${JSON.stringify(payload)}`;
    const protectsCreate = ["notice.save", "program.save", "venue.save", "timetable.save", "notice.publish", "program.publish", "venue.publish", "notice.publish-reviewed", "program.publish-reviewed", "venue.publish-reviewed"].includes(command);
    const prior = pendingContentRef.current;
    if ((prior && prior.fingerprint !== fingerprint) || (!prior && otherContentReceipt)) {
      commandBusyRef.current = false;
      throw new CommandFailure({ message: "이전 콘텐츠 저장 결과를 먼저 확인하세요.", field: null });
    }
    let commandId = commandIdCache.current.get(fingerprint);
    if (!commandId) {
      commandId = randomCommandId();
      commandIdCache.current.set(fingerprint, commandId);
    }
    const attempt: ContentAttempt = prior ?? { eventId, command, payload: structuredClone(payload), fingerprint, commandId, origin, uncertain: false };
    const markUncertain = () => {
      attempt.uncertain = true;
      if (activeEventRef.current === attempt.eventId) {
        pendingContentRef.current = attempt;
        setPendingContent(attempt);
        // The attempt object is mutated in place: without a render the recovery panel would keep reading uncertain=false.
        setAttemptRevision((value) => value + 1);
      }
    };
    if (protectsCreate) { pendingContentRef.current = attempt; setPendingContent(attempt); }
    const releaseDefinitive = () => {
      commandIdCache.current.delete(fingerprint);
      if (activeEventRef.current === attempt.eventId) { pendingContentRef.current = null; setPendingContent(null); }
    };
    try {
      let response: Response;
      try {
        response = await consoleFetch(`/api/events/${encodeURIComponent(eventId)}/commands`, {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ commandId, command, payload }),
        });
      } catch (error) {
        if (protectsCreate && !(isOrganizationContextBlock(error) && !attempt.uncertain)) markUncertain();
        else if (protectsCreate) releaseDefinitive();
        throw new CommandFailure({ message: protectsCreate && attempt.uncertain
          ? "저장 결과를 확인하지 못했습니다. 서버 처리 확인 또는 같은 요청 다시 시도를 선택하세요."
          : "연결하지 못했습니다. 다시 시도하세요.", field: null });
      }
      const data = (await response.json().catch(() => null)) as {
        error?: unknown;
        field?: unknown;
      } & Record<string, unknown> | null;
      if (activeEventRef.current !== attempt.eventId) throw new CommandFailure({ message: "이전 행사에서 시작한 요청입니다. 해당 행사에서 처리 결과를 확인하세요.", field: null });
      if (!response.ok) {
        const uncertain = attempt.uncertain || response.status >= 500 || [408, 425, 429].includes(response.status);
        if (protectsCreate && uncertain) markUncertain();
        else if (protectsCreate) releaseDefinitive();
        throw new CommandFailure({
          message: protectsCreate && uncertain ? "저장 결과를 확인하지 못했습니다. 서버 처리 확인 또는 같은 요청 다시 시도를 선택하세요."
            : typeof data?.error === "string" ? data.error : "요청을 처리하지 못했습니다.",
          field: typeof data?.field === "string" ? data.field : null,
        });
      }
      if ((protectsCreate && !confirmsContentCommand(command, payload, data)) || (validate && !validate(data))) {
        if (protectsCreate) markUncertain();
        throw new CommandFailure({ message: "서버 처리 결과를 확인하지 못했습니다. 같은 내용으로 다시 확인하세요.", field: null });
      }
      if (protectsCreate) {
        if (command === "venue.save") {
          const saved = asRecord(data?.venue);
          const draft = parseVenue(asRecord(saved?.draft) ?? saved);
          venueBaselineRef.current = draft;
          venueDraftVersionRef.current = contentVersion(saved);
          setVenueDraft(draft);
        }
        if (!(await load(true))) {
          markUncertain();
          throw new CommandFailure({ message: "요청은 처리됐지만 최신 내용을 불러오지 못했습니다. 서버 처리 확인으로 다시 확인하세요.", field: null });
        }
      }
      commandIdCache.current.delete(fingerprint);
      if (protectsCreate) {
        if (activeEventRef.current === attempt.eventId) {
          pendingContentRef.current = null;
          setPendingContent(null);
        }
        acknowledgeOperatorReceipt(commandId);
        forgetOperatorReceipt(commandId);
      }
      return data ?? {};
    } finally {
      commandBusyRef.current = false;
    }
  }

  function openNoticeCreate() {
    if (pendingContentRef.current || otherContentReceipt) { setFailure({ message: "이전 콘텐츠 저장 결과를 먼저 확인하세요.", field: null }); return; }
    noticeInitialRef.current = { ...EMPTY_NOTICE_DRAFT };
    setNoticeDraft(EMPTY_NOTICE_DRAFT);
    setNoticeDialogFailure(null);
    setNoticeDialogOpen(true);
  }

  function openNoticeEdit(item: Notice) {
    if (pendingContentRef.current || otherContentReceipt) { setFailure({ message: "이전 콘텐츠 저장 결과를 먼저 확인하세요.", field: null }); return; }
    setNoticeDisplayPending(null);
    const snapshot = {
      id: item.id,
      ...item.draft,
      version: item.version,
      published: item.published,
    };
    noticeInitialRef.current = snapshot;
    setNoticeDraft(snapshot);
    setNoticeDialogFailure(null);
    setNoticeDialogOpen(true);
  }

  // Dismissal gate for the shared dialog (Escape/backdrop/Cancel): a dirty
  // draft asks once instead of silently discarding typed input.
  function canCloseNoticeDialog(): boolean {
    if (pendingContentRef.current?.origin === "notice") return window.confirm("저장 결과를 확인하지 못했습니다. 이미 저장되었을 수 있습니다. 확인 전 닫을까요?");
    if (JSON.stringify(noticeDraft) === JSON.stringify(noticeInitialRef.current)) return true;
    return window.confirm("작성 중인 내용이 사라집니다. 닫을까요?");
  }

  // A picture for the notice body: the same stored-file upload the other
  // authoring screens use. One command id per picture; a lost response only
  // leaves an unused file, never a half-saved notice.
  async function uploadNoticeImage(file: File): Promise<{ fileId: string; name: string }> {
    let res: Response;
    try {
      res = await consoleFetch(
        `/api/events/${encodeURIComponent(eventId)}/files?name=${encodeURIComponent(file.name)}&commandId=${encodeURIComponent(randomCommandId())}`,
        { method: "POST", headers: { "content-type": file.type }, body: file },
      );
    } catch (error) {
      throw new Error(isOrganizationContextBlock(error) ? "현재 조직을 확인한 뒤 다시 시도하세요." : "이미지를 올리지 못했습니다. 연결을 확인하세요.");
    }
    const data = (await res.json().catch(() => null)) as { file?: { fileId?: unknown; name?: unknown }; error?: unknown } | null;
    const fileId = typeof data?.file?.fileId === "string" ? data.file.fileId : "";
    if (!res.ok || !/^[A-Za-z0-9_-]{1,160}$/.test(fileId)) {
      throw new Error(res.ok || typeof data?.error !== "string" ? "이미지 업로드 결과를 확인하지 못했습니다. 다시 시도하세요." : data.error);
    }
    return { fileId, name: typeof data?.file?.name === "string" ? data.file.name : file.name };
  }

  async function saveNotice(event?: React.FormEvent<HTMLFormElement>, review = false) {
    event?.preventDefault();
    setNoticeDialogFailure(null);
    // The rich editor is not a native field, so its limits are checked here.
    if (!noticeDraft.body.trim()) { setNoticeDialogFailure({ message: "공지 내용을 입력하세요", field: "body" }); return; }
    if (noticeDraft.body.length > NOTICE_BODY_MAX) { setNoticeDialogFailure({ message: `내용은 ${NOTICE_BODY_MAX}자까지 쓸 수 있습니다. 서식과 이미지도 글자 수에 포함됩니다.`, field: "body" }); return; }
    setNoticeDialogBusy(true);
    try {
      const payload: Record<string, unknown> = {
        title: noticeDraft.title,
        body: noticeDraft.body,
        mode: "draft",
        expectedVersion: noticeDraft.version,
        pinned: noticeDraft.pinned,
        color: noticeDraft.color,
        textColor: noticeDraft.textColor,
      };
      if (noticeDraft.id) payload.id = noticeDraft.id;
      const data = await postCommand("notice.save", payload, undefined, "notice");
      // The editor stays open on the saved item so 게시 검토 is one tap away;
      // its snapshot moves to the server's new version so the next save
      // carries the right expectedVersion.
      const saved = parseNotice(data.notice);
      if (saved) {
        const snapshot = { id: saved.id, ...saved.draft, version: saved.version, published: saved.published };
        noticeInitialRef.current = snapshot;
        setNoticeDraft(snapshot);
        if (review) setReviewAfterSave({ kind: "notice", id: saved.id, version: saved.version });
      } else {
        setNoticeDialogOpen(false);
      }
      setNotice("공지 초안을 저장했습니다. 게시 검토 후 참가자 화면에 반영할 수 있습니다.");
      setFailure(null);
    } catch (error) {
      const message = error instanceof Error ? error.message : "저장하지 못했습니다.";
      const field = error instanceof CommandFailure ? error.field : null;
      setNoticeDialogFailure({ message, field });
    } finally {
      setNoticeDialogBusy(false);
    }
  }

  function requestNoticeDelete(item: Notice) {
    if (busy !== null || archived) return;
    setNoticeDisplayPending(null);
    setNoticeDeletePendingId(item.id);
  }

  async function deleteNotice(item: Notice) {
    setBusy(`notice-delete:${item.id}`);
    setNotice(null);
    setFailure(null);
    try {
      await postCommand("notice.delete", { id: item.id });
      if (noticeDraft.id === item.id) setNoticeDialogOpen(false);
      setNotice("공지를 삭제했습니다.");
      await load(true);
    } catch (error) {
      setFailure({
        message: error instanceof Error ? error.message : "삭제하지 못했습니다.",
        field: error instanceof CommandFailure ? error.field : null,
      });
    } finally {
      setBusy(null);
      setNoticeDeletePendingId(null);
    }
  }

  // Pin / return from a notice row's ⋯ menu. Publishing a notice never changes what the venue screen
  // shows: a published notice simply joins the screen's default rotation. Only the operator's explicit
  // choice here pins one (display.set {notice}) or hands the screen back to the rotation
  // (display.set {idle}), and each is confirmed in place first. Output and delete confirms stay
  // mutually exclusive, and either write runs under the shared busy + idempotency gates.
  function requestNoticeDisplay(item: Notice, mode: NoticeScreenMode) {
    if (busy !== null || archived || pendingContentRef.current || otherContentReceipt) return;
    setNoticeDeletePendingId(null);
    void followScreens.refresh();
    setNoticeDisplayPending({ id: item.id, mode });
  }

  // The row's ⋯ trigger takes focus back when its confirm ends: the confirm unmounts, and the trigger is
  // disabled until the write's busy flag clears, so it is focused a couple of frames later.
  function focusNoticeMenu(id: string) {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      document.querySelector<HTMLElement>(`[data-notice-menu="${CSS.escape(id)}"] button`)?.focus();
    }));
  }

  // The screen is read again right before sending (notice-screen.ts): someone else (참여 프로그램, 현장 모드)
  // may have put a vote, quiz or draw on it since this page was read, and a stale 「기본 안내로」 would take
  // that down. The read does not touch this screen's state, so the confirm stays open with its busy flag
  // until the whole step ends. If what is on air is no longer what the operator confirmed, nothing is sent
  // and the screen's current item is named; if it already is what was asked, that counts as done. The gap
  // between this read and the write is a server compare (later work).
  async function applyNoticeDisplay(item: Notice, mode: NoticeScreenMode) {
    if (state.kind !== "ready" || displayApplyRef.current) return;
    displayApplyRef.current = true;
    const seen = state.screen;
    setBusy(`notice-display:${item.id}`);
    setNotice(null);
    setFailure(null);
    let refocus = false;
    try {
      const result = await changeNoticeScreen({
        noticeId: item.id, mode, seen,
        read: () => readScreen(eventId, consoleFetch),
        // A declined or lost earlier try may have left a cached command id: the server would replay its
        // stored answer without changing the screen, so every accepted read starts from a fresh id.
        forget: () => {
          for (const payload of [SCREEN_IDLE_PAYLOAD, noticeScreenPayload(item.id, "pin")]) commandIdCache.current.delete(`display.set:${JSON.stringify(payload)}`);
        },
        send: async (payload) => { await postCommand("display.set", payload); },
      });
      if (activeEventRef.current !== eventId) return;
      if (result.kind === "unreadable") {
        setFailure({ message: result.message, field: null });
        return;
      }
      if (result.kind === "declined") setFailure({ message: result.message, field: null });
      else setNotice(result.kind === "already" ? result.message : mode === "return" ? "대형 화면을 기본 안내로 돌렸습니다." : "공지를 대형 화면에 고정했습니다.");
      await load(true);
      setNoticeDisplayPending(null);
      refocus = true;
    } catch (error) {
      if (activeEventRef.current !== eventId) return;
      const message = error instanceof Error ? error.message : "대형 화면을 바꾸지 못했습니다.";
      setFailure({
        message: error instanceof CommandFailure && error.field === null && ["연결하지 못했습니다. 다시 시도하세요.", "요청을 처리하지 못했습니다."].includes(message)
          ? "반영됐을 수 있습니다. 다시 누르면 최신 상태를 먼저 확인합니다." : message,
        field: error instanceof CommandFailure ? error.field : null,
      });
    } finally {
      displayApplyRef.current = false;
      setBusy(null);
      if (refocus) focusNoticeMenu(item.id);
    }
  }

  function openProgramCreate() {
    if (pendingContentRef.current || otherContentReceipt) { setFailure({ message: "이전 콘텐츠 저장 결과를 먼저 확인하세요.", field: null }); return; }
    programInitialRef.current = { ...EMPTY_PROGRAM_DRAFT };
    setProgramDraft({ ...EMPTY_PROGRAM_DRAFT });
    setProgramDialogFailure(null);
    setProgramDialogOpen(true);
  }

  async function saveBulkPrograms() {
    const { items, problems } = parseBulkPrograms(bulkText);
    if (problems.length || !items.length) {
      setBulkError(problems.length ? problems.slice(0, 3).join(" ") : "적힌 일정이 없습니다.");
      return;
    }
    setBulkBusy(true);
    setBulkError(null);
    let saved = 0;
    try {
      for (const item of items) {
        await postCommand("program.save", { title: item.title, date: "", start: item.start, end: item.end, place: item.place, description: "", mode: "draft", expectedVersion: 0 }, undefined, "program");
        saved += 1;
      }
      setBulkText("");
      setBulkOpen(false);
      setNotice(`일정 ${saved}개를 초안으로 저장했습니다. 게시 검토 후 참가자 화면에 반영할 수 있습니다.`);
      setFailure(null);
    } catch (error) {
      const message = error instanceof Error ? error.message : "저장하지 못했습니다.";
      // Lines already saved are drafts in the list: only the rest stays in the box, so nothing is added twice.
      setBulkText(items.slice(saved).map((item) => `${item.start}-${item.end} ${item.title}${item.place ? ` | ${item.place}` : ""}`).join("\n"));
      setBulkError(`${saved}개를 저장한 뒤 멈췄습니다. ${message} 남은 줄은 그대로 두었습니다.`);
    } finally {
      setBulkBusy(false);
      if (saved) await load(true);
    }
  }

  function openProgramEdit(item: ProgramItem) {
    if (pendingContentRef.current || otherContentReceipt) { setFailure({ message: "이전 콘텐츠 저장 결과를 먼저 확인하세요.", field: null }); return; }
    const snapshot = {
      id: item.id,
      ...item.draft,
      version: item.version,
      published: item.published,
      attachmentDirty: false,
      imageDirty: false,
    };
    programInitialRef.current = snapshot;
    setProgramDraft(snapshot);
    setProgramDialogFailure(null);
    setProgramDialogOpen(true);
  }

  function canCloseProgramDialog(): boolean {
    if (uploadingAttachment) return false;
    if (programUploadUncertain) {
      if (!window.confirm("작성 중인 일정과 원래 파일을 잃으며, 업로드가 이미 처리되어 서버에 파일이 남을 수 있습니다. 닫을까요?")) return false;
      if (programUploadRef.current) abandonOperatorAttempt(programUploadRef.current.commandId);
      programUploadRef.current = null;
      setProgramUploadUncertain(false);
      setProgramUploadAbandonConfirm(false);
      return true;
    }
    if (pendingContentRef.current?.origin === "program") return window.confirm("저장 결과를 확인하지 못했습니다. 이미 저장되었을 수 있습니다. 확인 전 닫을까요?");
    if (JSON.stringify(programDraft) === JSON.stringify(programInitialRef.current)) return true;
    return window.confirm("작성 중인 내용이 사라집니다. 닫을까요?");
  }

  async function uploadProgramFile(file: File, kind: "attachment" | "image" = "attachment") {
    if (programUploadGateRef.current) return;
    if (kind === "image") {
      if (!PROGRAM_IMAGE_TYPES.includes(file.type) || file.size <= 0 || file.size > PROGRAM_IMAGE_MAX_BYTES) {
        setProgramDialogFailure({ message: "JPG 또는 PNG 중 500KB 미만 파일을 선택하세요.", field: "image" });
        return;
      }
    } else {
      if (!PROGRAM_ATTACHMENT_TYPES.includes(file.type)) {
        setProgramDialogFailure({ message: "일정 자료는 PDF로 올려주세요.", field: "attachment" });
        return;
      }
      if (file.size > PROGRAM_ATTACHMENT_MAX_BYTES) {
        setProgramDialogFailure({ message: "600KB 이하 파일을 올려주세요.", field: "attachment" });
        return;
      }
    }
    const field = kind;
    const attempt = programUploadRef.current ?? { eventId, file, commandId: randomCommandId(), uncertain: false, kind };
    programUploadRef.current = attempt;
    programUploadGateRef.current = true;
    setUploadingAttachment(true);
    setProgramDialogFailure(null);
    try {
      const res = await consoleFetch(
        `/api/events/${encodeURIComponent(eventId)}/files?name=${encodeURIComponent(attempt.file.name)}&commandId=${encodeURIComponent(attempt.commandId)}`,
        { method: "POST", headers: { "content-type": attempt.file.type }, body: attempt.file }
      );
      const data = (await res.json().catch(() => null)) as {
        file?: { fileId?: unknown; name?: unknown };
        error?: unknown;
      } | null;
      if (activeEventRef.current !== attempt.eventId) return;
      const fileId = typeof data?.file?.fileId === "string" ? data.file.fileId : "";
      if (!res.ok || !/^[A-Za-z0-9_-]{1,160}$/.test(fileId)) {
        const definitive = !attempt.uncertain && !res.ok && res.status >= 400 && res.status < 500 && ![408, 425, 429].includes(res.status);
        if (definitive) programUploadRef.current = null;
        else { attempt.uncertain = true; setProgramUploadUncertain(true); }
        setProgramDialogFailure({
          message: definitive && typeof data?.error === "string" ? data.error : "업로드 결과를 확인하지 못했습니다. 같은 파일 요청을 다시 확인하세요.",
          field,
        });
        return;
      }
      programUploadRef.current = null;
      setProgramUploadUncertain(false);
      setProgramUploadAbandonConfirm(false);
      const name = typeof data?.file?.name === "string" ? data.file.name : attempt.file.name;
      setProgramDraft((current) => (kind === "image"
        ? { ...current, image: { fileId, name, alt: current.image?.alt ?? "" }, imageDirty: true }
        : { ...current, attachment: { fileId, name }, attachmentDirty: true }));
    } catch (error) {
      if (activeEventRef.current !== attempt.eventId) return;
      if (isOrganizationContextBlock(error) && !attempt.uncertain) {
        programUploadRef.current = null;
        setProgramDialogFailure({ message: "현재 조직을 확인한 뒤 다시 시도하세요.", field });
      } else {
        attempt.uncertain = true;
        setProgramUploadUncertain(true);
        setProgramDialogFailure({ message: "업로드 결과를 확인하지 못했습니다. 같은 파일 요청을 다시 확인하세요.", field });
      }
    } finally {
      programUploadGateRef.current = false;
      if (activeEventRef.current === attempt.eventId) setUploadingAttachment(false);
    }
  }

  async function saveProgram(event?: React.FormEvent<HTMLFormElement>, review = false) {
    event?.preventDefault();
    setProgramDialogFailure(null);
    setProgramDialogBusy(true);
    try {
      const payload: Record<string, unknown> = {
        title: programDraft.title,
        date: programDraft.date,
        start: programDraft.start,
        end: programDraft.end,
        place: programDraft.place,
        description: programDraft.description,
        mode: "draft",
        expectedVersion: programDraft.version,
      };
      if (programDraft.id) payload.id = programDraft.id;
      // The server keeps the stored attachment unless the key is present:
      // absent means untouched, null means cleared, { fileId } means replaced.
      if (programDraft.attachmentDirty) {
        payload.attachment = programDraft.attachment
          ? { fileId: programDraft.attachment.fileId }
          : null;
      }
      // 이미지도 같다: 키가 없으면 그대로, null이면 제거, { fileId, alt }이면 교체·설명 수정. 설명은 필수다.
      if (programDraft.imageDirty) {
        if (programDraft.image && !programDraft.image.alt.trim()) {
          setProgramDialogFailure({ message: "이미지에 대한 설명을 입력하세요.", field: "imageAlt" });
          document.getElementById("content-program-image-alt")?.focus();
          return;
        }
        payload.image = programDraft.image ? { fileId: programDraft.image.fileId, alt: programDraft.image.alt.trim() } : null;
      }
      const data = await postCommand("program.save", payload, undefined, "program");
      const saved = parseProgram(data.program);
      if (saved) {
        const snapshot = { id: saved.id, ...saved.draft, version: saved.version, published: saved.published, attachmentDirty: false, imageDirty: false };
        programInitialRef.current = snapshot;
        setProgramDraft(snapshot);
        if (review) setReviewAfterSave({ kind: "program", id: saved.id, version: saved.version });
      } else {
        setProgramDialogOpen(false);
      }
      setNotice("일정 초안을 저장했습니다. 게시 검토 후 참가자 화면에 반영할 수 있습니다.");
      setFailure(null);
    } catch (error) {
      const message = error instanceof Error ? error.message : "저장하지 못했습니다.";
      const field = error instanceof CommandFailure ? error.field : null;
      setProgramDialogFailure({ message, field });
    } finally {
      setProgramDialogBusy(false);
    }
  }

  function requestProgramDelete(item: ProgramItem) {
    if (busy !== null || archived) return;
    setProgramDeletePendingId(item.id);
  }

  async function deleteProgram(item: ProgramItem) {
    setBusy(`program-delete:${item.id}`);
    setNotice(null);
    setFailure(null);
    try {
      await postCommand("program.delete", { id: item.id });
      if (programDraft.id === item.id) setProgramDialogOpen(false);
      setNotice("일정을 삭제했습니다.");
      await load(true);
    } catch (error) {
      setFailure({
        message: error instanceof Error ? error.message : "삭제하지 못했습니다.",
        field: error instanceof CommandFailure ? error.field : null,
      });
    } finally {
      setBusy(null);
      setProgramDeletePendingId(null);
    }
  }

  async function uploadVenueMap(file: File): Promise<Attachment> {
    const attempt = venueUploadRef.current ?? { file, commandId: randomCommandId(), attempts: 0 };
    venueUploadRef.current = attempt;
    attempt.attempts += 1;
    try {
      const response = await consoleFetch(`/api/events/${encodeURIComponent(eventId)}/files?name=${encodeURIComponent(attempt.file.name)}&commandId=${encodeURIComponent(attempt.commandId)}`, {
        method: "POST", headers: { "content-type": attempt.file.type }, body: attempt.file,
      });
      const data = await response.json().catch(() => null) as { file?: { fileId?: unknown; name?: unknown }; error?: unknown } | null;
      const fileId = typeof data?.file?.fileId === "string" ? data.file.fileId : "";
      if (!response.ok || !fileId) {
        const definitive = !response.ok && response.status >= 400 && response.status < 500 && ![408, 425, 429].includes(response.status);
        if (definitive && attempt.attempts === 1) {
          venueUploadRef.current = null;
          setVenueUploadUncertain(false);
        } else setVenueUploadUncertain(true);
        throw new CommandFailure({ message: definitive && attempt.attempts === 1 && typeof data?.error === "string"
          ? data.error : "안내도 업로드 결과를 확인하지 못했습니다. 같은 파일로 다시 저장하세요.", field: "map" });
      }
      venueUploadRef.current = null;
      setVenueUploadUncertain(false);
      return { fileId, name: typeof data?.file?.name === "string" ? data.file.name : attempt.file.name };
    } catch (error) {
      if (error instanceof CommandFailure) throw error;
      setVenueUploadUncertain(true);
      throw new CommandFailure({ message: "안내도 업로드 결과를 확인하지 못했습니다. 같은 파일로 다시 저장하세요.", field: "map" });
    }
  }

  function touchVenueMap() {
    setVenueRestoreConfirm(false);
    if (mapTouchedRef.current) return;
    const prior = venueBaselineRef.current?.map;
    mapEditBaselineRef.current = { fileId: prior?.image?.fileId ?? "", alt: prior?.alt ?? "" };
    mapTouchedRef.current = true;
  }

  async function restoreLatestVenueMap() {
    if (busy !== null) return;
    setVenueRestoreConfirm(false);
    setBusy("venue:reload");
    try {
      const response = await consoleFetch(`/api/events/${encodeURIComponent(eventId)}/bootstrap`, { cache: "no-store" });
      const data = asRecord(await response.json().catch(() => null));
      const state = asRecord(data?.state);
      const workspaces = asRecord(state?.workspaces);
      const workspace = asRecord(workspaces?.[eventId]);
      if (!response.ok || !workspace) throw new Error("최신 안내도를 불러오지 못했습니다.");
      const venueRecord = asRecord(workspace.venue);
      const latest = parseVenue(asRecord(venueRecord?.draft) ?? venueRecord);
      setVenueDraft((current) => current ? { ...current, map: latest.map } : current);
      if (venueBaselineRef.current) {
        if (sameVenueText(venueBaselineRef.current, latest)) venueDraftVersionRef.current = contentVersion(venueRecord);
        venueBaselineRef.current = { ...venueBaselineRef.current, map: latest.map };
      }
      setVenueFile(null);
      venueUploadRef.current = null;
      setVenueUploadUncertain(false);
      mapTouchedRef.current = false;
      mapEditBaselineRef.current = null;
      setFailure(null);
      setNotice("최신 안내도를 불러왔습니다. 다른 장소 문구는 유지했습니다.");
    } catch {
      setFailure({ message: "다른 운영자가 변경한 최신 안내도를 불러오지 못했습니다. 연결을 확인하고 다시 시도하세요.", field: "map" });
    } finally { setBusy(null); }
  }

  function abandonVenueUpload() {
    if (busy !== null) return;
    const attempt = venueUploadRef.current;
    if (attempt) abandonOperatorAttempt(attempt.commandId);
    venueUploadRef.current = null;
    setVenueUploadUncertain(false);
    setVenueUploadAbandonConfirm(false);
    setVenueFile(null);
    mapTouchedRef.current = false;
    mapEditBaselineRef.current = null;
    setVenueDraft((current) => current ? { ...current, map: venueBaselineRef.current?.map ?? null } : current);
  }

  async function saveVenue(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!venueDraft || venueSaveGateRef.current) return;
    if (venueDraft.map && !venueDraft.map.alt.trim()) {
      setFailure({ message: "안내도에 대한 설명을 입력하세요.", field: "mapAlt" });
      document.getElementById("content-venue-map-alt")?.focus();
      return;
    }
    venueSaveGateRef.current = true;
    setVenueUploadAbandonConfirm(false);
    setVenueRestoreConfirm(false);
    setBusy("venue:save");
    setNotice(null);
    setFailure(null);
    try {
      const snapshot = structuredClone(venueDraft);
      const baseline = venueBaselineRef.current;
      const mapChanged = mapTouchedRef.current || Boolean(venueFile);
      if (venueFile) {
        const image = await uploadVenueMap(venueFile);
        snapshot.map = { image, alt: snapshot.map?.alt ?? "" };
        setVenueDraft((current) => current ? { ...current, map: { image, alt: current.map?.alt ?? snapshot.map!.alt } } : current);
        setVenueFile(null);
      }
      const { map, ...details } = snapshot;
      const expectedMap = mapEditBaselineRef.current ?? { fileId: baseline?.map?.image?.fileId ?? "", alt: baseline?.map?.alt ?? "" };
      const payload = { ...details, mode: "draft", expectedVersion: venueDraftVersionRef.current, ...(mapChanged ? { map, expectedMap } : {}) };
      const validate = (data: Record<string, unknown> | null) => {
        const saved = asRecord(asRecord(data?.venue)?.draft);
        if (!saved || Object.entries(details).some(([key, value]) => saved[key] !== value.trim())) return false;
        if (!mapChanged) return true;
        if (!map) return !saved.map;
        const savedMap = asRecord(saved.map);
        return asRecord(savedMap?.image)?.fileId === map.image?.fileId && savedMap?.alt === map.alt.trim();
      };
      try {
        await postCommand("venue.save", payload, validate);
      } catch (error) {
        // A definitive stale revision may come from an unrelated map edit.
        // Rebase only that untouched asset, only if no remote text changed,
        // and retry once under the newer revision. Uncertain writes never
        // enter this path and retain their original command id.
        if (!(error instanceof CommandFailure) || error.field !== "expectedVersion" || mapChanged || !baseline || pendingContentRef.current) throw error;
        const response = await consoleFetch(`/api/events/${encodeURIComponent(eventId)}/bootstrap`, { cache: "no-store" });
        const data = asRecord(await response.json().catch(() => null));
        const latest = asRecord(asRecord(asRecord(asRecord(data?.state)?.workspaces)?.[eventId])?.venue);
        const latestDraft = parseVenue(asRecord(latest?.draft) ?? latest);
        if (!response.ok || !latest || !sameVenueText(baseline, latestDraft)) throw error;
        await postCommand("venue.save", { ...payload, expectedVersion: contentVersion(latest) }, validate);
      }
      if (mapChanged) { mapTouchedRef.current = false; mapEditBaselineRef.current = null; }
      setNotice("장소 안내 초안을 저장했습니다. 게시 검토 후 참가자 화면에 반영할 수 있습니다.");
    } catch (error) {
      setFailure({
        message: error instanceof Error ? error.message : "저장하지 못했습니다.",
        field: error instanceof CommandFailure ? error.field : null,
      });
    } finally {
      venueSaveGateRef.current = false;
      setBusy(null);
    }
  }

  async function reloadEditorDraft(kind: "notice" | "program" | "venue") {
    if (busy !== null || pendingContentRef.current || otherContentReceipt || !window.confirm("작성 중인 변경을 버리고 다른 운영자가 저장한 최신 초안을 불러올까요?")) return;
    setBusy("draft:reload");
    if (kind === "notice") setNoticeDialogBusy(true);
    if (kind === "program") setProgramDialogBusy(true);
    try {
      if (kind === "venue") {
        if (!(await load(true, true))) throw new Error("최신 초안을 불러오지 못했습니다.");
      } else {
        const response = await consoleFetch(`/api/events/${encodeURIComponent(eventId)}/bootstrap`, { cache: "no-store" });
        const data = asRecord(await response.json().catch(() => null));
        const workspace = asRecord(asRecord(asRecord(data?.state)?.workspaces)?.[eventId]);
        const items = workspace?.[kind === "notice" ? "notices" : "program"];
        const id = kind === "notice" ? noticeDraft.id : programDraft.id;
        const raw = Array.isArray(items) ? items.find(item => asRecord(item)?.id === id) : null;
        if (!response.ok || !raw) throw new Error("최신 초안을 찾을 수 없습니다. 목록을 다시 확인하세요.");
        if (kind === "notice") { const item = parseNotice(raw); if (!item) throw new Error("공지 형식을 확인하지 못했습니다."); openNoticeEdit(item); }
        else { const item = parseProgram(raw); if (!item) throw new Error("일정 형식을 확인하지 못했습니다."); openProgramEdit(item); }
        await load(true);
      }
      setFailure(null);
    } catch (error) {
      const failure = { message: error instanceof Error ? error.message : "최신 초안을 불러오지 못했습니다.", field: null };
      if (kind === "notice") setNoticeDialogFailure(failure);
      else if (kind === "program") setProgramDialogFailure(failure);
      else setFailure(failure);
    } finally {
      setBusy(null);
      if (kind === "notice") setNoticeDialogBusy(false);
      if (kind === "program") setProgramDialogBusy(false);
    }
  }

  async function resolveContentAttempt(mode: "status" | "retry") {
    const attempt = pendingContentRef.current;
    if (!attempt || attempt.eventId !== eventId || checkingContent || commandBusyRef.current) return;
    setCheckingContent(true);
    setContentRecoveryError(null);
    try {
      if (mode === "status") {
        const response = await consoleFetch(`/api/events/${encodeURIComponent(eventId)}/command-receipts/${encodeURIComponent(attempt.commandId)}`, { cache: "no-store" });
        const data = await response.json().catch(() => null) as { status?: unknown; command?: unknown } | null;
        if (activeEventRef.current !== attempt.eventId) return;
        if (response.ok && data?.status === "UNCONFIRMED") {
          setContentRecoveryError("아직 저장 여부를 확인할 수 없습니다. 잠시 후 다시 확인하세요.");
          return;
        }
        if (!response.ok || data?.status !== "APPLIED" || data.command !== attempt.command) {
          setContentRecoveryError(response.status >= 500 || [425, 429].includes(response.status)
            ? "일시적으로 처리 결과를 확인하지 못했습니다. 잠시 후 다시 확인하세요."
            : "처리 결과를 확인하지 못했습니다. 현재 계정과 행사 접근 권한을 확인하세요.");
          return;
        }
        if (!(await load(true, attempt.command === "venue.save"))) throw new Error("처리는 확인됐지만 최신 콘텐츠를 불러오지 못했습니다. 다시 확인하세요.");
        commandIdCache.current.delete(attempt.fingerprint);
        acknowledgeOperatorReceipt(attempt.commandId);
        forgetOperatorReceipt(attempt.commandId);
        pendingContentRef.current = null;
        setPendingContent(null);
      } else {
        await postCommand(attempt.command, attempt.payload, undefined, attempt.origin);
      }
      if (activeEventRef.current !== attempt.eventId) return;
      if (attempt.origin === "notice") setNoticeDialogOpen(false);
      if (attempt.origin === "program") setProgramDialogOpen(false);
      setNoticeDialogFailure(null);
      setProgramDialogFailure(null);
      setFailure(null);
      setNotice("콘텐츠 변경이 반영된 것을 확인했습니다. 최신 목록을 확인하세요.");
      setPublication(null);
    } catch (error) {
      setContentRecoveryError(error instanceof Error ? error.message : "처리 결과를 확인하지 못했습니다.");
    } finally { setCheckingContent(false); }
  }

  function contentRecovery() {
    if (!pendingContent?.uncertain) return null;
    return (
      <section aria-labelledby="content-recovery-heading" className={styles.recovery}>
        <h2 id="content-recovery-heading">콘텐츠 저장 확인 필요</h2>
        <p>이전 저장이 반영됐을 수 있습니다. 서버 확인은 내용을 다시 보내지 않습니다.</p>
        {contentRecoveryError ? <p role="alert">{contentRecoveryError}</p> : null}
        <div className={styles.recoveryActions}>
          <ProductButton type="button" variant="secondary" disabled={checkingContent || abandonContentConfirm} onClick={() => void resolveContentAttempt("status")}>서버 처리 확인</ProductButton>
          <ProductButton type="button" variant="secondary" disabled={checkingContent || abandonContentConfirm} onClick={() => void resolveContentAttempt("retry")}>같은 요청 다시 시도</ProductButton>
          <ProductButton type="button" variant="secondary" disabled={checkingContent || abandonContentConfirm} onClick={() => setAbandonContentConfirm(true)}>확인 전 그만두기</ProductButton>
        </div>
        {abandonContentConfirm ? <ConsoleConfirm
          summary="이미 저장된 내용은 취소되지 않습니다. 입력 화면을 닫고 최신 목록을 확인할까요?"
          confirmLabel="확인 그만두기"
          onConfirm={() => {
            const attempt = pendingContentRef.current;
            if (!attempt) return;
            commandIdCache.current.delete(attempt.fingerprint);
            abandonOperatorAttempt(attempt.commandId);
            forgetOperatorReceipt(attempt.commandId);
            pendingContentRef.current = null;
            setPendingContent(null);
            setAbandonContentConfirm(false);
            if (attempt.origin === "notice") setNoticeDialogOpen(false);
            if (attempt.origin === "program") setProgramDialogOpen(false);
            setFailure(null);
            setNotice("확인을 그만두었습니다. 서버 처리는 취소되지 않았으므로 최신 목록을 확인하세요.");
            void load(true);
          }}
          onCancel={() => setAbandonContentConfirm(false)}
        /> : null}
      </section>
    );
  }

  function openPublication(kind: PublicationKind, id: string, version: number, published: boolean) {
    if (state.kind !== "ready") return;
    setPublicationError(null);
    setPublicationConflict(false);
    setPublication({ kind, id, version, published, destinations: publicationDestinations(state, kind, id) });
  }

  function publicationDetails(): { title: string; changes: PublicationChange[]; destinations: PublicationDestination[]; stale: boolean; destinationsChanged: boolean } | null {
    if (!publication || state.kind !== "ready") return null;
    const eventUrl = `/event/${encodeURIComponent(state.slug)}`;
    const hidden = !publication.published ? "게시를 내리면 이 내용이 보이지 않습니다." : "";
    const destinationsChanged = !samePublicationDestinations(publication.destinations, publicationDestinations(state, publication.kind, publication.id));
    if (publication.kind === "notice") {
      const item = state.notices.find(item => item.id === publication.id);
      if (!item) return null;
      const showNotice = state.publishedPage.showAnnouncements !== false;
      const homeHidden = !showNotice || normalizeHomeMenus(state.publishedPage.homeMenus).hidden.includes("notice");
      const selected = state.display.type === "notice" && state.display.noticeId === item.id;
      return {
        title: publication.published ? "공지 게시 검토" : "공지 게시 내리기",
        changes: noticeChanges(item, publication.published), stale: item.version !== publication.version || destinationsChanged, destinationsChanged,
        destinations: [
          { label: "행사 안내 · 공지", detail: showNotice ? hidden || "게시 후 공개됩니다." : "참가자 화면 설정에서 공지 표시가 꺼져 있어 현재 보이지 않습니다.", href: `${eventUrl}#public-notices`, warning: !showNotice },
          { label: "참가자 홈 · 공지", detail: homeHidden ? "참가자 페이지의 공지 메뉴가 숨겨져 있습니다. 게시 후에도 메뉴를 켜야 보입니다." : hidden || "게시 후 같은 내용이 보입니다.", href: `${eventUrl}/home`, warning: homeHidden },
          { label: selected && state.screenEnabled ? "대형 화면 · 고정" : "대형 화면 · 기본 안내", detail: selected && state.screenEnabled
            ? publication.published ? "이 공지가 대형 화면에 고정되어 있어 게시본도 함께 변경됩니다. 화면을 가린 상태라면 복원 후 보입니다." : "이 공지가 대형 화면에 고정되어 있습니다. 게시를 내리면 대형 화면에서도 공지가 사라집니다."
            : state.screenEnabled ? publication.published ? "게시하면 대형 화면 기본 안내에 자동으로 포함됩니다. 지정해 둔 투표·퀴즈·럭키드로우 화면은 바뀌지 않습니다." : "게시를 내리면 대형 화면 기본 안내에서 빠집니다." : "대형 화면 기능이 꺼져 있습니다.",
            ...(state.screenEnabled ? { href: `/screen/${encodeURIComponent(state.slug)}` } : {}), warning: selected && state.screenEnabled },
        ],
      };
    }
    if (publication.kind === "program") {
      const item = state.program.find(item => item.id === publication.id);
      if (!item) return null;
      const visible = state.publishedPage.showPrograms !== false;
      return { title: publication.published ? "일정 게시 검토" : "일정 게시 내리기", changes: programChanges(item, publication.published), stale: item.version !== publication.version || destinationsChanged, destinationsChanged,
        destinations: [{ label: "행사 안내 · 프로그램", detail: visible ? hidden || "게시하면 행사 안내의 프로그램 일정과 첨부 자료에 반영됩니다." : "참가자 화면 설정에서 프로그램 표시가 꺼져 있어 현재 보이지 않습니다.", href: `${eventUrl}#public-program`, warning: !visible }] };
    }
    const venueEnabled = state.features.includes("venue");
    const visible = venueEnabled && state.publishedPage.showVenue !== false;
    return { title: "장소 안내 게시 검토", changes: venueChanges(state.venue), stale: state.venue.version !== publication.version || destinationsChanged, destinationsChanged,
      destinations: [{ label: "행사 안내 · 장소 안내", detail: visible ? "장소 문구와 안내도가 행사 안내에 반영됩니다. 초안의 안내도 파일은 게시 전까지 공개되지 않습니다." : !venueEnabled ? "행사 설정에서 장소 안내 기능이 꺼져 있어 현재 보이지 않습니다." : "참가자 화면 설정에서 장소 안내 표시가 꺼져 있어 현재 보이지 않습니다.", href: `${eventUrl}#public-venue`, warning: !visible }] };
  }

  async function applyPublication() {
    if (!publication || publicationConflict || busy !== null || archived || pendingContentRef.current || otherContentReceipt) return;
    const review = publicationDetails();
    if (!review || review.stale) { setPublicationError("내용이 바뀌었습니다. 돌아가서 최신 내용을 다시 검토하세요."); return; }
    setBusy("publication");
    setPublicationError(null); setPublicationConflict(false);
    try {
      await postCommand(`${publication.kind}.publish-reviewed`, {
        ...(publication.kind !== "venue" ? { id: publication.id, published: publication.published } : {}),
        expectedVersion: publication.version,
        expectedDestinations: publication.destinations,
      });
      if (activeEventRef.current !== eventId) return;
      setPublication(null);
      setFailure(null);
      setNotice(publication.published ? "검토한 내용을 게시했습니다. 반영 위치에서 확인하세요." : "게시를 내렸습니다. 저장한 초안은 유지됩니다.");
      setPublishedPopup(publication.published ? "참가자 화면에 반영되었습니다." : "참가자 화면에서 내렸습니다.");
    } catch (error) {
      if (activeEventRef.current !== eventId) return;
      setPublicationError(error instanceof Error ? error.message : "게시 결과를 확인하지 못했습니다.");
      if (error instanceof CommandFailure && (error.field === "expectedVersion" || error.field === "expectedDestinations")) {
        setPublicationConflict(true);
        await load(true);
      }
    } finally { setBusy(null); }
  }

  const review = publicationDetails();

  if (state.kind === "loading") {
    return (
      <ConsolePage pageId={pageId} titleAddon={<AttendeeScreenStatus />} eventId={eventId}>
        <ConsoleStatePanel
          kind="loading" shape="split"
          message="콘텐츠 정보를 불러오고 있습니다."
        />
      </ConsolePage>
    );
  }
  if (state.kind === "failed") {
    return (
      <ConsolePage pageId={pageId} titleAddon={<AttendeeScreenStatus />} eventId={eventId}>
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

  const venueFeatureOn = state.features.includes("venue");
  const archived = state.stage === "ARCHIVED";
  const archivedReason = "보관된 행사는 읽기 전용입니다";
  // Direct output is a same-screen shortcut for the operations display: only
  // when the screen feature is on, the operator holds the programs grant for
  // display.set, and the row is published. Unpublished rows, a switched-off
  // screen, and readonly states hide the action instead of disabling it.
  // Section gates mirror the server scope map: 공지·장소는 page (notice.save),
  // 프로그램 일정은 programs (program.save). Neither gate invents access;
  // the server re-checks every command.
  const capabilities = { role: state.role, userId: state.userId, memberships: state.memberships, eventId };
  const canWritePage = canWriteEvent(capabilities, "notice.save");
  const canWritePrograms = canWriteEvent(capabilities, "program.save");
  const canOutputNotice = state.screenEnabled && canWritePrograms && !archived;

  const gated = busy !== null || archived || Boolean(pendingContent) || otherContentReceipt;
  // 처리 중(busy)은 잠깐이라 이유를 적지 않는다. 오래 남는 이유만 문장으로 보인다.
  const blockedReason = archived ? "보관된 행사는 읽기 전용입니다."
    : pendingContent || otherContentReceipt ? "처리 중인 저장·게시 요청의 결과를 먼저 확인해야 합니다." : null;
  const unsavedReason = "저장하지 않은 변경이 있어 먼저 초안을 저장해야 합니다.";
  const venueMapPublishReason = archived ? "보관된 행사는 읽기 전용입니다."
    : !venueFeatureOn ? "장소 안내 기능이 꺼져 있어 검토할 게시 대상이 없습니다."
      : venueDirty || venueFile ? unsavedReason
        : venueUploadUncertain ? "안내도 업로드 결과를 먼저 확인해야 합니다."
          : pendingContent || otherContentReceipt ? blockedReason
            : !hasChanges(venueChanges(state.venue)) ? "저장한 초안이 없어 검토할 게시 대상이 없습니다."
              : null;
  const designHref = `/console/events/${encodeURIComponent(eventId)}/page`;
  const fileUrl = (file: Attachment | null | undefined) => file ? `/api/events/${encodeURIComponent(eventId)}/files/${encodeURIComponent(file.fileId)}` : null;
  const programMeta = (value: { date: string; start: string; end: string; place: string }) =>
    [formatDay(value.date), value.start && value.end ? `${value.start} ~ ${value.end}` : value.start, value.place].filter(Boolean).join(" · ");

  // Phone content. 지금 참가자 화면 is the published items only; 수정한 화면 adds the one item being
  // edited, drawn from its live draft and outlined. The switch is offered only while they differ.
  const editingNotice = noticeDialogOpen && noticeDraft.id ? state.notices.find((item) => item.id === noticeDraft.id) : undefined;
  const editingProgram = programDialogOpen && programDraft.id ? state.program.find((item) => item.id === programDraft.id) : undefined;
  const phoneContent = (showDraft: boolean) => {
    const previewNotices: PreviewNotice[] = [
      ...state.notices.flatMap((item): PreviewNotice[] => {
        if (showDraft && noticeDialogOpen && noticeDraft.id === item.id) {
          return [{ id: item.id, title: noticeDraft.title, body: noticeDraft.body, pinned: noticeDraft.pinned, color: noticeDraft.color, textColor: noticeDraft.textColor, editing: true, unpublished: !item.published }];
        }
        return item.published ? [{ id: item.id, title: item.title, body: item.body, pinned: item.pinned, color: item.color, textColor: item.textColor, editing: false, unpublished: false }] : [];
      }),
      ...(showDraft && noticeDialogOpen && !noticeDraft.id ? [{ id: "", title: noticeDraft.title, body: noticeDraft.body, pinned: noticeDraft.pinned, color: noticeDraft.color, textColor: noticeDraft.textColor, editing: true, unpublished: true }] : []),
    ].sort((left, right) => Number(right.pinned) - Number(left.pinned));
    const previewPrograms: PreviewProgram[] = [
      ...state.program.flatMap((item): PreviewProgram[] => {
        if (showDraft && programDialogOpen && programDraft.id === item.id) {
          return [{ id: item.id, title: programDraft.title, date: programDraft.date, start: programDraft.start, end: programDraft.end, place: programDraft.place, description: programDraft.description, editing: true, unpublished: !item.published }];
        }
        return item.published ? [{ id: item.id, title: item.title, date: item.date, start: item.start, end: item.end, place: item.place, description: item.description, editing: false, unpublished: false }] : [];
      }),
      ...(showDraft && programDialogOpen && !programDraft.id ? [{ id: "", title: programDraft.title, date: programDraft.date, start: programDraft.start, end: programDraft.end, place: programDraft.place, description: programDraft.description, editing: true, unpublished: true }] : []),
    ];
    // A saved draft that is not published yet belongs to the edited screen too.
    const venueEditing = showDraft && venueDraft !== null && (venueDirty || Boolean(venueFile) || hasChanges(venueChanges(state.venue)));
    const venueShown = venueEditing && venueDraft ? venueDraft : state.venue;
    const previewVenue: PreviewVenue = {
      name: venueShown.name, address: venueShown.address, directions: venueShown.directions, contact: venueShown.contact, description: venueShown.description,
      mapUrl: venueEditing ? (venuePreview || fileUrl(venueShown.map?.image)) : fileUrl(state.venue.map?.image),
      mapAlt: venueShown.map?.alt ?? "", editing: venueEditing,
    };
    return { notices: previewNotices, programs: previewPrograms, venue: previewVenue };
  };
  const draftContent = phoneContent(true);
  const publishedContent = phoneContent(false);
  // Compare what attendees would read on the screen the phone is showing, not the editing marks. The
  // home draws no notice, schedule or venue text, so it never differs here.
  const readable = (content: typeof draftContent) => JSON.stringify(
    previewScreen === "notice" ? content.notices.map((item) => [item.id, item.title, item.body ?? "", Boolean(item.pinned), item.color, item.textColor])
      : previewScreen === "program" ? content.programs.map((item) => [item.id, item.title, item.date, item.start, item.end, item.place, item.description ?? ""])
      : previewScreen === "venue" ? { ...content.venue, editing: false }
      : null,
  );
  const canCompare = readable(draftContent) !== readable(publishedContent);
  if (!canCompare && previewSource !== "draft") setPreviewSource("draft");
  const shown = canCompare && previewSource === "published" ? publishedContent : draftContent;
  const renderPhone = (mode: "rail" | "stage") => (
    <ContentPhonePreview
      // The real attendee page exists only once the event is public (server/public-events.js PUBLIC_STAGES); before that the drawing is the preview.
      liveHref={state.slug && ["READY", "LIVE", "ENDED"].includes(state.stage) ? `/event/${encodeURIComponent(state.slug)}/home?preview=attendee` : undefined}
      liveNote={state.slug && !["READY", "LIVE", "ENDED"].includes(state.stage) ? "행사를 공개하면 실제 참가자 화면으로 직접 눌러 볼 수 있습니다." : undefined}
      eventName={state.eventName}
      eventDate={state.eventMeta.date ?? ""}
      screen={previewScreen}
      onScreen={setPreviewScreen}
      editingScreen={activeTab}
      onEditScreen={(next) => { selectTab(next); if (mode === "stage") setPreviewStageOpen(false); }}
      source={canCompare ? previewSource : "draft"}
      canCompare={canCompare}
      onSource={setPreviewSource}
      audience={previewAudience}
      onAudience={setPreviewAudience}
      design={state.design}
      notices={shown.notices}
      programs={shown.programs}
      venue={shown.venue}
      notPublished={{ notice: state.notices.filter((item) => !item.published).length, program: state.program.filter((item) => !item.published).length, venue: hasChanges(venueChanges(state.venue)) }}
      designHref={designHref}
      imageSrc={(fileId) => `/api/events/${encodeURIComponent(eventId)}/files/${encodeURIComponent(fileId)}`}
      mode={mode}
      onExpand={mode === "rail" ? () => setPreviewStageOpen(true) : undefined}
      onClose={mode === "stage" ? () => setPreviewStageOpen(false) : undefined}
    />
  );

  const activeTab = tab;
  function selectTab(next: ContentTab) {
    // Selecting the same work tab restores its preview, never discards the editor.
    if (next === activeTab) { setPreviewScreen(next); return; }
    // Another tab is another menu row: it opens at its own address (the console's draft guard asks first when something is unsaved).
    const href = consolePageHref(CONTENT_TAB_PAGE[next], eventId);
    if (href && confirmLeave()) router.push(`${href}${typeof window === "undefined" ? "" : window.location.search}`);
  }
  function closeNoticeEditor() { if (canCloseNoticeDialog()) setNoticeDialogOpen(false); }
  function closeProgramEditor() { if (canCloseProgramDialog()) setProgramDialogOpen(false); }

  // Header primary: the one orange action of the open tab, hidden while that
  // tab's editor is open (the editor carries its own primary).
  const headerAdd = activeTab === "notice" && canWritePage && !noticeDialogOpen ? (
    <ProductButton type="button" variant="primary" disabled={archived || Boolean(pendingContent) || otherContentReceipt} title={archived ? archivedReason : undefined} onClick={openNoticeCreate}>공지 작성</ProductButton>
  ) : activeTab === "program" && canWritePrograms && !programDialogOpen && !bulkOpen ? (
    <ProductButton type="button" variant="primary" disabled={archived || Boolean(pendingContent) || otherContentReceipt} title={archived ? archivedReason : undefined} onClick={openProgramCreate}>일정 추가</ProductButton>
  ) : undefined;
  // The header 게시 검토 stands down while an editor (or the always-open 장소 form) is on screen:
  // the editor carries its own 게시 검토, so two buttons of one name never compete.
  const activeNoticeEditor = activeTab === "notice" && noticeDialogOpen;
  const activeProgramEditor = activeTab === "program" && programDialogOpen;
  const editorOnScreen = activeNoticeEditor || activeProgramEditor || activeTab === "venue";
  // It only routes to what waits, so it is shown to whoever can write the open tab; the chip's links stay for everyone.
  const headerReview = !editorOnScreen && (activeTab === "program" ? canWritePrograms : canWritePage) ? <AttendeeScreenReview /> : null;

  const noticeDirty = noticeDialogDirty;
  const programDirty = programDialogDirty;
  const displayNote = editingNotice ? noticeDisplayLabel(state, editingNotice) : "";

  const pendingNotice = noticeDisplayPending ? state.notices.find((item) => item.id === noticeDisplayPending.id) : undefined;
  const noticeDisplayConfirm = pendingNotice && noticeDisplayPending && canOutputNotice && pendingNotice.published ? (
    <ConsoleConfirm
      summary={(noticeDisplayPending.mode === "return"
        ? `지금 대형 화면에는 “${screenNowLabel(state.screen)}”이(가) 나가고 있습니다. 고정을 풀고 기본 안내(자동 순환)로 돌아갈까요?`
        : state.screen.display.type === "idle"
          ? `게시본 “${pendingNotice.title}” 공지를 대형 화면에 고정할까요? 풀 때까지 이 공지만 나가고 기본 안내 순환은 멈춥니다.`
          : `지금 대형 화면에는 “${screenNowLabel(state.screen)}”이(가) 나가고 있습니다. 게시본 “${pendingNotice.title}” 공지로 바꿔 고정할까요? 풀 때까지 이 공지만 나갑니다.`) + followScreenSuffix(followScreens)}
      confirmLabel={noticeDisplayPending.mode === "return" ? "기본 안내로 돌아가기" : "대형 화면에 고정"}
      busy={busy !== null}
      onConfirm={() => void applyNoticeDisplay(pendingNotice, noticeDisplayPending.mode)}
      onCancel={() => { setNoticeDisplayPending(null); focusNoticeMenu(pendingNotice.id); }}
    />
  ) : null;

  return (
    <ConsolePage
      pageId={pageId}
      eventId={eventId}
      eventName={state.eventName}
      titleAddon={<AttendeeScreenStatus />}
      feedback={(
        <>
          {archived ? (
            <ConsoleFeedback kind="warning">
              보관된 행사는 읽기 전용입니다. 콘텐츠는 볼 수 있지만 작성·게시·저장할 수 없습니다.
            </ConsoleFeedback>
          ) : null}
          {notice ? <ConsoleFeedback kind="success">{notice}</ConsoleFeedback> : null}
          {otherContentReceipt && !pendingContent ? <ConsoleFeedback kind="warning">이전 콘텐츠 저장 결과를 위의 처리 결과 확인에서 확인해 주세요.</ConsoleFeedback> : null}
          {failure && !activeNoticeEditor && !activeProgramEditor ? (
            <ConsoleFeedback kind="error" id="content-error">{failure.message}</ConsoleFeedback>
          ) : null}
        </>
      )}
    >
      {pendingContent && !((pendingContent.origin === "notice" && activeNoticeEditor) || (pendingContent.origin === "program" && activeProgramEditor) || Boolean(publication)) ? contentRecovery() : null}
      {!canWritePage && !canWritePrograms ? (
        <ConsoleFeedback kind="error">콘텐츠를 관리할 운영 권한이 없습니다.</ConsoleFeedback>
      ) : (
        <>
          {!canWritePage ? (
            <ConsoleFeedback kind="warning">공지·장소 쓰기 권한이 없습니다. 일정만 볼 수 있으며, 변경이 필요하면 담당 행사 운영자에게 요청하세요.</ConsoleFeedback>
          ) : null}
          {!canWritePrograms ? (
            <ConsoleFeedback kind="warning">프로그램 일정 변경은 참여 프로그램 쓰기 권한이 필요합니다. 일정 목록은 볼 수 있으며, 필요하면 담당 행사 운영자에게 요청하세요.</ConsoleFeedback>
          ) : null}
          <div className={styles.layout}>
            <div className={styles.work}>
              <div className={styles.tabBar}>
                {!editorOnScreen ? <h2 id={`content-tab-${activeTab}`} tabIndex={-1} className={styles.editorTitle}>{activeTab === "notice" ? "공지사항" : "행사 일정"}</h2> : null}
                <div className={styles.tabActions}>{headerReview}{headerAdd}<ProductButton className={styles.phoneToggle} type="button" variant="ghost" onClick={() => setPreviewStageOpen(true)}>폰으로 보기</ProductButton></div>
              </div>
              <div id="content-panel" role="region" aria-labelledby={`content-tab-${activeTab}`} className={styles.panel}>
                {activeTab === "notice" ? (
                  noticeDialogOpen ? (
                    <div className={styles.editor}>
                      <div className={styles.editorHead}>
                        <button type="button" className={styles.crumb} disabled={noticeDialogBusy} onClick={closeNoticeEditor}><CrumbChevron />공지 목록으로</button>
                        <span className={styles.editorState}>
                          {noticeDraft.id ? <ContentStatusPill status={contentStatusOf({ published: noticeDraft.published, publishedAt: editingNotice?.publishedAt ?? "" }, Boolean(editingNotice && hasChanges(noticeChanges(editingNotice))))} /> : null}
                          {noticeDirty || !noticeDraft.id ? <StatusPill tone="info">{noticeDraft.id ? "저장 전 변경" : "새 항목 · 저장 전"}</StatusPill> : null}
                        </span>
                      </div>
                      <h2 id="content-notice-dialog-title" className={styles.editorTitle}><span className="sr-only">{noticeDraft.id ? "공지 편집: " : "공지 작성: "}</span>{noticeDraft.title || (noticeDraft.id ? "제목 없음" : "새 공지")}</h2>
                      <p className={styles.previewTie} data-preview-tie>{previewTieText(editingNotice ?? null)}</p>
                      <ValidatedForm className={uiStyles.formStack} onSubmit={(event) => void saveNotice(event)}>
                        <fieldset className={styles.draftFields} disabled={Boolean(pendingContent) || checkingContent || noticeDialogBusy}>
                        <legend className="sr-only">공지 내용</legend>
                        <div>
                          <label htmlFor="content-notice-title">제목</label>
                          <input
                            id="content-notice-title"
                            type="text"
                            maxLength={NOTICE_TITLE_MAX}
                            required
                            value={noticeDraft.title}
                            aria-invalid={noticeDialogFailure?.field === "title"}
                            aria-describedby={noticeDialogFailure?.field === "title" ? "content-notice-title-error" : undefined}
                            onChange={(event) => setNoticeDraft({ ...noticeDraft, title: event.target.value })}
                          />
                          {noticeDialogFailure?.field === "title" ? (
                            <p className={styles.fieldError} id="content-notice-title-error" role="alert">{noticeDialogFailure.message}</p>
                          ) : null}
                        </div>
                        <div>
                          <label id="content-notice-body-label" htmlFor="content-notice-body">내용</label>
                          <RichEditor
                            id="content-notice-body"
                            labelledBy="content-notice-body-label"
                            describedBy={noticeDialogFailure?.field === "body" ? "content-notice-body-error" : "content-notice-body-count"}
                            invalid={noticeDialogFailure?.field === "body"}
                            value={noticeDraft.body}
                            onChange={(body) => setNoticeDraft((current) => ({ ...current, body }))}
                            disabled={Boolean(pendingContent) || checkingContent || noticeDialogBusy || archived}
                            imageSrc={(fileId) => `/api/events/${encodeURIComponent(eventId)}/files/${encodeURIComponent(fileId)}`}
                            uploadImage={uploadNoticeImage}
                          />
                          <p className={`${styles.help} ${styles.fieldNote}`} id="content-notice-body-count">굵게·목록·링크·이미지를 쓸 수 있습니다. {noticeDraft.body.length} / {NOTICE_BODY_MAX}자</p>
                          {noticeDialogFailure?.field === "body" ? (
                            <p className={styles.fieldError} id="content-notice-body-error" role="alert">{noticeDialogFailure.message}</p>
                          ) : null}
                        </div>
                        <label className={styles.check}>
                          <input
                            type="checkbox"
                            checked={noticeDraft.pinned}
                            onChange={(event) => setNoticeDraft({ ...noticeDraft, pinned: event.target.checked })}
                          />
                          참가자 페이지 상단 고정
                        </label>
                        <NoticeColorPicker color={noticeDraft.color} textColor={noticeDraft.textColor} title={noticeDraft.title} body={noticeDraft.body}
                          disabled={Boolean(pendingContent) || checkingContent || noticeDialogBusy || archived}
                          onChange={(next) => setNoticeDraft((current) => ({ ...current, ...next }))} />
                        {noticeColorProblem(noticeDraft.color, noticeDraft.textColor) ? <p className={styles.fieldError} role="alert">{noticeColorProblem(noticeDraft.color, noticeDraft.textColor)}</p> : null}
                        </fieldset>
                        {displayNote ? <p className={styles.help}>{displayNote}</p> : null}
                        {noticeDialogFailure && !["title", "body"].includes(noticeDialogFailure.field ?? "") && !(pendingContent?.origin === "notice" && contentRecoveryError) ? (
                          <p className={styles.fieldError} role="alert">{noticeDialogFailure.message}</p>
                        ) : null}
                        {noticeDialogFailure?.field === "expectedVersion" && !pendingContent ? <ProductButton type="button" variant="secondary" disabled={busy !== null} onClick={() => void reloadEditorDraft("notice")}>최신 초안 불러오기</ProductButton> : null}
                        {pendingContent?.origin === "notice" ? contentRecovery() : null}
                        <p className={styles.help}>{noticeDirty || !noticeDraft.id ? "「게시 검토」를 누르면 초안을 저장하고 바로 검토 창을 엽니다. 게시 전까지 현재 내용이 유지됩니다." : "저장한 초안과 게시본을 비교한 뒤 게시 검토에서 참가자에게 반영합니다."}</p>
                        <ConsoleFormActions>
                          {/* 「게시 검토」가 주 행동(저장 후 검토)이다. 초안 저장은 바꾼 내용이 있을 때 보조(secondary), 없으면 조용한 ghost(ThemeWorkspace와 같은 규칙). */}
                          <ProductButton type="submit" variant={noticeDirty || !noticeDraft.id ? "secondary" : "ghost"} disabled={noticeDialogBusy || archived || Boolean(noticeColorProblem(noticeDraft.color, noticeDraft.textColor)) || Boolean(pendingContent) || checkingContent || otherContentReceipt} title={archived ? archivedReason : undefined} aria-describedby={blockedReason ? "content-notice-save-reason" : undefined}>
                            {noticeDialogBusy ? "저장 중…" : "초안 저장"}
                          </ProductButton>
                          <ProductButton type="button" variant={noticeDirty || !editingNotice || hasChanges(noticeChanges(editingNotice)) ? "primary" : "secondary"}
                            disabled={gated || noticeDialogBusy || Boolean(noticeColorProblem(noticeDraft.color, noticeDraft.textColor)) || Boolean(pendingContent) || checkingContent || otherContentReceipt}
                            aria-describedby={blockedReason ? "content-notice-publish-reason" : undefined}
                            title={archived ? archivedReason : undefined}
                            onClick={(event) => { if (noticeDirty || !editingNotice) { if (event.currentTarget.closest("form")?.reportValidity() !== false) void saveNotice(undefined, true); } else openPublication("notice", editingNotice.id, editingNotice.version, true); }}>게시 검토</ProductButton>
                          {editingNotice ? (
                            <>
                              {editingNotice.published ? <ProductButton type="button" variant="ghost" disabled={gated || noticeDirty || noticeDialogBusy} onClick={() => openPublication("notice", editingNotice.id, editingNotice.version, false)}>게시 내리기</ProductButton> : null}
                              <ProductButton type="button" className={styles.dangerGhost} variant="destructive" disabled={gated || noticeDialogBusy} title={archived ? archivedReason : undefined} onClick={() => requestNoticeDelete(editingNotice)}>삭제</ProductButton>
                            </>
                          ) : null}
                        </ConsoleFormActions>
                        <DisabledReasons idPrefix="content-notice" save={blockedReason} publish={blockedReason} />
                        {editingNotice && noticeDeletePendingId === editingNotice.id ? (
                          <ConsoleConfirm
                            summary={`“${editingNotice.title}” 공지를 삭제할까요? ${editingNotice.published ? "참가자 화면에서 바로 사라지고 되돌릴 수 없습니다." : "되돌릴 수 없습니다."}`}
                            confirmLabel="삭제하기"
                            tone="danger"
                            presentation="dialog"
                            onConfirm={() => { setNoticeDeletePendingId(null); void deleteNotice(editingNotice); }}
                            onCancel={() => setNoticeDeletePendingId(null)}
                          />
                        ) : null}
                      </ValidatedForm>
                    </div>
                  ) : (
                    <>
                    {noticeDisplayConfirm}
                    {state.notices.length ? (
                    <ul className={styles.ledger}>
                      {state.notices.map((item) => {
                        const edited = item.published && hasChanges(noticeChanges(item));
                        const pinnedHere = canOutputNotice && item.published && noticePinned(state.screen, item.id);
                        const menu: HeaderMenuItem[] = canOutputNotice && item.published
                          ? [pinnedHere
                            ? { key: "return", label: "기본 안내로 돌아가기", disabled: gated, onSelect: () => requestNoticeDisplay(item, "return") }
                            : { key: "pin", label: "대형 화면에 고정", disabled: gated, onSelect: () => requestNoticeDisplay(item, "pin") }]
                          : [];
                        return (
                          <LedgerRow
                            key={item.id}
                            status={contentStatusOf(item, edited)}
                            highlight={highlightId === item.id}
                            title={item.draft.title}
                            summary={richSummary(item.draft.body)}
                            pinned={item.pinned}
                            note={noticeDisplayLabel(state, item)}
                            onOpen={canWritePage ? () => openNoticeEdit(item) : undefined}
                            action={menu.length ? <span data-notice-menu={item.id}><AttendeeScreenMenu iconOnly label={`${item.draft.title || "제목 없음"} 대형 화면 메뉴`} items={menu} disabledReason={blockedReason ?? undefined} /></span> : undefined}
                            disabled={gated}
                            disabledReason={archived ? archivedReason : undefined}
                          />
                        );
                      })}
                    </ul>
                    ) : (
                    <ConsoleEmptyState title="등록된 공지가 없습니다."
                      description={canWritePage ? "아래의 「공지 작성」으로 첫 공지를 작성하세요." : undefined} />
                    )}
                    </>
                  )
                ) : null}
                {activeTab === "program" && !programDialogOpen && canWritePrograms && !archived ? (
                  bulkOpen ? (
                    <div className={styles.bulkPanel} data-program-bulk>
                      <label htmlFor="content-program-bulk">한 줄에 일정 하나씩 적으세요</label>
                      <p className={styles.help}>예) 09:00-10:00 개회식 | 대강당 — 장소는 생략해도 됩니다. 날짜는 행사일로 들어가고, 행사 날짜를 바꾸면 함께 옮겨집니다.</p>
                      <textarea data-resize-none="true" id="content-program-bulk" rows={8} value={bulkText} disabled={bulkBusy}
                        placeholder={"09:00-10:00 개회식 | 대강당\n10:00-11:30 기조 발표 | 대강당\n12:00-13:00 점심 | 1층 식당"}
                        onChange={(event) => setBulkText(event.target.value)} />
                      {bulkError ? <p role="alert" className={styles.help}>{bulkError}</p> : null}
                      <div className={styles.bulkActions}>
                        <ProductButton type="button" variant={bulkText.trim() ? "primary" : "secondary"} disabled={bulkBusy || !bulkText.trim() || Boolean(pendingContent) || otherContentReceipt} onClick={() => void saveBulkPrograms()}>{bulkBusy ? "저장 중입니다" : "초안으로 저장"}</ProductButton>
                        <ProductButton type="button" variant="ghost" disabled={bulkBusy} onClick={() => { setBulkOpen(false); setBulkError(null); }}>닫기</ProductButton>
                      </div>
                    </div>
                  ) : (
                    <ProductButton type="button" variant="ghost" className={styles.bulkEntry} data-program-bulk-open disabled={Boolean(pendingContent) || otherContentReceipt} onClick={() => setBulkOpen(true)}>여러 개 한 번에 넣기</ProductButton>
                  )
                ) : null}
                {activeTab === "program" ? (
                  programDialogOpen ? (
                    <div className={styles.editor}>
                      <div className={styles.editorHead}>
                        <button type="button" className={styles.crumb} disabled={programDialogBusy || uploadingAttachment} onClick={closeProgramEditor}><CrumbChevron />일정 목록으로</button>
                        <span className={styles.editorState}>
                          {programDraft.id ? <ContentStatusPill status={contentStatusOf({ published: programDraft.published, publishedAt: editingProgram?.publishedAt ?? "" }, Boolean(editingProgram && hasChanges(programChanges(editingProgram))))} /> : null}
                          {programDirty || !programDraft.id ? <StatusPill tone="info">{programDraft.id ? "저장 전 변경" : "새 항목 · 저장 전"}</StatusPill> : null}
                        </span>
                      </div>
                      <h2 id="content-program-dialog-title" className={styles.editorTitle}><span className="sr-only">{programDraft.id ? "일정 편집: " : "일정 추가: "}</span>{programDraft.title || (programDraft.id ? "제목 없음" : "새 일정")}</h2>
                      <p className={styles.previewTie} data-preview-tie>{previewTieText(editingProgram ?? null)}</p>
                      <ValidatedForm className={uiStyles.formStack} onSubmit={(event) => void saveProgram(event)}>
                        <fieldset className={styles.draftFields} disabled={Boolean(pendingContent) || checkingContent || programDialogBusy}>
                        <legend className="sr-only">일정 내용</legend>
                            <div>
                              <label htmlFor="content-program-title">제목</label>
                              <input
                                id="content-program-title"
                                type="text"
                                maxLength={PROGRAM_TITLE_MAX}
                                required
                                value={programDraft.title}
                                aria-invalid={programDialogFailure?.field === "title"}
                                aria-describedby={programDialogFailure?.field === "title" ? "content-program-title-error" : undefined}
                                onChange={(event) => setProgramDraft({ ...programDraft, title: event.target.value })}
                              />
                              {programDialogFailure?.field === "title" ? (
                                <p className={styles.fieldError} id="content-program-title-error" role="alert">{programDialogFailure.message}</p>
                              ) : null}
                            </div>
                            <div>
                              <label htmlFor="content-program-date">날짜 (비우면 행사일)</label>
                              <input
                                id="content-program-date"
                                type="date"
                                value={programDraft.date}
                                onChange={(event) => setProgramDraft({ ...programDraft, date: event.target.value })}
                              />
                            </div>
                            <div className={uiStyles.formGrid}>
                              <div>
                                <label htmlFor="content-program-start">시작</label>
                                <input
                                  id="content-program-start"
                                  type="time"
                                  required
                                  value={programDraft.start}
                                  onChange={(event) => setProgramDraft({ ...programDraft, start: event.target.value })}
                                />
                              </div>
                              <div>
                                <label htmlFor="content-program-end">종료</label>
                                <input
                                  id="content-program-end"
                                  type="time"
                                  required
                                  value={programDraft.end}
                                  onChange={(event) => setProgramDraft({ ...programDraft, end: event.target.value })}
                                />
                              </div>
                            </div>
                            <div>
                              <label htmlFor="content-program-place">장소</label>
                              <input
                                id="content-program-place"
                                type="text"
                                maxLength={PROGRAM_PLACE_MAX}
                                value={programDraft.place}
                                onChange={(event) => setProgramDraft({ ...programDraft, place: event.target.value })}
                              />
                            </div>
                            <details className={styles.moreFields} open={Boolean(programDraft.description || programDraft.attachment || programDraft.image || programUploadUncertain || ["attachment", "image", "imageAlt"].includes(programDialogFailure?.field ?? ""))}>
                              <summary>더 적기 (선택: 상세 설명 · 자료 · 이미지)</summary>
                            <div>
                              <label htmlFor="content-program-description">상세 설명</label>
                              <textarea data-resize-none="true"
                                id="content-program-description"
                                rows={4}
                                maxLength={PROGRAM_DESCRIPTION_MAX}
                                value={programDraft.description}
                                onChange={(event) => setProgramDraft({ ...programDraft, description: event.target.value })}
                              />
                            </div>
                            <div>
                              <label htmlFor="content-program-attachment">일정 자료 (PDF, 600KB 이하)</label>
                              {programDraft.attachment ? (
                                <p className={styles.attachmentRow}>
                                  <ProductLink href={`/api/events/${encodeURIComponent(eventId)}/files/${encodeURIComponent(programDraft.attachment.fileId)}`} target="_blank" rel="noopener noreferrer">{programDraft.attachment.name || "일정 자료(PDF)"}</ProductLink>
                                  <ProductButton
                                    type="button"
                                    variant="secondary"
                                    disabled={programDialogBusy || uploadingAttachment}
                                    onClick={() => setProgramDraft({ ...programDraft, attachment: null, attachmentDirty: true })}
                                  >
                                    첨부 제거
                                  </ProductButton>
                                </p>
                              ) : (
                                <input
                                  id="content-program-attachment"
                                  type="file"
                                  accept="application/pdf"
                                  disabled={programDialogBusy || uploadingAttachment || programUploadUncertain || archived}
                                  title={archived ? archivedReason : undefined}
                                  aria-invalid={programDialogFailure?.field === "attachment"}
                                  aria-describedby={programDialogFailure?.field === "attachment" ? "content-program-attachment-error" : undefined}
                                  onChange={(event) => {
                                    const file = event.target.files?.[0];
                                    if (file && !archived) void uploadProgramFile(file, "attachment");
                                    event.target.value = "";
                                  }}
                                />
                              )}
                              {uploadingAttachment ? <p className={styles.help} role="status">파일을 올리고 있습니다.</p> : null}
                              {programDialogFailure?.field === "attachment" ? (
                                <p className={styles.fieldError} id="content-program-attachment-error" role="alert">{programDialogFailure.message}</p>
                              ) : null}
                            </div>
                            <div>
                              <label htmlFor="content-program-image">일정 이미지 (JPG·PNG, 500KB 미만)</label>
                              <input
                                id="content-program-image"
                                type="file"
                                accept="image/jpeg,image/png"
                                disabled={programDialogBusy || uploadingAttachment || programUploadUncertain || archived}
                                title={archived ? archivedReason : undefined}
                                aria-invalid={programDialogFailure?.field === "image"}
                                aria-describedby={programDialogFailure?.field === "image" ? "content-program-image-error" : undefined}
                                onChange={(event) => {
                                  const file = event.target.files?.[0];
                                  if (file && !archived) void uploadProgramFile(file, "image");
                                  event.target.value = "";
                                }}
                              />
                              {programDraft.image ? (
                                <>
                                  <figure className={styles.timetablePreview}>
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img src={`/api/events/${encodeURIComponent(eventId)}/files/${encodeURIComponent(programDraft.image.fileId)}`} decoding="async" alt={programDraft.image.alt.trim() || "선택한 일정 이미지 미리보기"} />
                                    <figcaption>{programDraft.image.name || "일정 이미지"}</figcaption>
                                  </figure>
                                  <label htmlFor="content-program-image-alt">이미지 설명</label>
                                  <textarea data-resize-none="true"
                                    id="content-program-image-alt"
                                    rows={2}
                                    maxLength={PROGRAM_IMAGE_ALT_MAX}
                                    value={programDraft.image.alt}
                                    aria-invalid={programDialogFailure?.field === "imageAlt"}
                                    aria-describedby={programDialogFailure?.field === "imageAlt" ? "content-program-image-error" : undefined}
                                    disabled={programDialogBusy || archived}
                                    onChange={(event) => { const alt = event.target.value; setProgramDraft((current) => (current.image ? { ...current, image: { ...current.image, alt }, imageDirty: true } : current)); }}
                                  />
                                  <p className={styles.help}>화면 낭독기와 이미지가 안 보일 때 대신 읽는 글입니다. 저장하면 초안에 들어가고, 게시 검토 뒤 참가자 「프로그램」 화면과 타임테이블 스크린에 보입니다.</p>
                                  <p className={styles.attachmentRow}>
                                    <ProductButton
                                      type="button"
                                      variant="ghost"
                                      disabled={programDialogBusy || uploadingAttachment}
                                      onClick={() => setProgramDraft({ ...programDraft, image: null, imageDirty: true })}
                                    >
                                      이미지 제거
                                    </ProductButton>
                                  </p>
                                </>
                              ) : null}
                              {programDialogFailure?.field === "image" || programDialogFailure?.field === "imageAlt" ? (
                                <p className={styles.fieldError} id="content-program-image-error" role="alert">{programDialogFailure.message}</p>
                              ) : null}
                            </div>
                            <div>
                              {programUploadUncertain ? (
                                <div className={styles.recovery}>
                                  <p>결과를 확인할 때까지 원래 파일을 유지합니다. 화면을 떠나면 파일을 다시 선택해야 합니다.</p>
                                  <div className={styles.recoveryActions}>
                                    <ProductButton type="button" variant="secondary" disabled={uploadingAttachment || programUploadAbandonConfirm} onClick={() => { if (programUploadRef.current) void uploadProgramFile(programUploadRef.current.file, programUploadRef.current.kind); }}>같은 파일 요청 다시 확인</ProductButton>
                                    <ProductButton type="button" variant="secondary" disabled={uploadingAttachment || programUploadAbandonConfirm} onClick={() => setProgramUploadAbandonConfirm(true)}>파일 확인 그만두기</ProductButton>
                                  </div>
                                  {programUploadAbandonConfirm ? <ConsoleConfirm
                                    summary="파일이 이미 서버에 저장됐을 수 있습니다. 확인을 그만둬도 서버 파일은 삭제되지 않습니다."
                                    confirmLabel="확인 그만두기"
                                    onConfirm={() => {
                                      if (programUploadRef.current) abandonOperatorAttempt(programUploadRef.current.commandId);
                                      programUploadRef.current = null;
                                      setProgramUploadUncertain(false);
                                      setProgramUploadAbandonConfirm(false);
                                      setProgramDialogFailure(null);
                                    }}
                                    onCancel={() => setProgramUploadAbandonConfirm(false)}
                                  /> : null}
                                </div>
                              ) : null}
                            </div>
                            </details>
                        </fieldset>
                        {programDialogFailure && !["title", "attachment", "image", "imageAlt"].includes(programDialogFailure.field ?? "") && !(pendingContent?.origin === "program" && contentRecoveryError) ? (
                          <p className={styles.fieldError} role="alert">{programDialogFailure.message}</p>
                        ) : null}
                        {programDialogFailure?.field === "expectedVersion" && !pendingContent ? <ProductButton type="button" variant="secondary" disabled={busy !== null} onClick={() => void reloadEditorDraft("program")}>최신 초안 불러오기</ProductButton> : null}
                        {pendingContent?.origin === "program" ? contentRecovery() : null}
                        <p className={styles.help}>{programDirty || !programDraft.id ? "「게시 검토」를 누르면 초안을 저장하고 바로 검토 창을 엽니다. 게시 전까지 현재 내용이 유지됩니다." : "저장한 초안과 게시본을 비교한 뒤 게시 검토에서 참가자에게 반영합니다."}</p>
                        <ConsoleFormActions>
                          <ProductButton type="submit" variant={programDirty || !programDraft.id ? "secondary" : "ghost"} disabled={programDialogBusy || uploadingAttachment || programUploadUncertain || archived || Boolean(pendingContent) || checkingContent || otherContentReceipt} title={archived ? archivedReason : undefined} aria-describedby={blockedReason ? "content-program-save-reason" : undefined}>
                            {programDialogBusy ? "저장 중…" : "초안 저장"}
                          </ProductButton>
                          <ProductButton type="button" variant={programDirty || !editingProgram || hasChanges(programChanges(editingProgram)) ? "primary" : "secondary"}
                            disabled={gated || programDialogBusy || uploadingAttachment || programUploadUncertain || Boolean(pendingContent) || checkingContent || otherContentReceipt}
                            aria-describedby={blockedReason ? "content-program-publish-reason" : undefined}
                            title={archived ? archivedReason : undefined}
                            onClick={(event) => { if (programDirty || !editingProgram) { if (event.currentTarget.closest("form")?.reportValidity() !== false) void saveProgram(undefined, true); } else openPublication("program", editingProgram.id, editingProgram.version, true); }}>게시 검토</ProductButton>
                          {editingProgram ? (
                            <>
                              {editingProgram.published ? <ProductButton type="button" variant="ghost" disabled={gated || programDirty || programDialogBusy} onClick={() => openPublication("program", editingProgram.id, editingProgram.version, false)}>게시 내리기</ProductButton> : null}
                              <ProductButton type="button" className={styles.dangerGhost} variant="destructive" disabled={gated || programDialogBusy || uploadingAttachment} title={archived ? archivedReason : undefined} onClick={() => requestProgramDelete(editingProgram)}>삭제</ProductButton>
                            </>
                          ) : null}
                        </ConsoleFormActions>
                        <DisabledReasons idPrefix="content-program" save={blockedReason} publish={blockedReason} />
                        {editingProgram && programDeletePendingId === editingProgram.id ? (
                          <ConsoleConfirm
                            summary={`“${editingProgram.title}” 일정을 삭제할까요? ${editingProgram.published ? "참가자 화면에서 바로 사라지고 되돌릴 수 없습니다." : "되돌릴 수 없습니다."}`}
                            confirmLabel="삭제하기"
                            tone="danger"
                            presentation="dialog"
                            onConfirm={() => { setProgramDeletePendingId(null); void deleteProgram(editingProgram); }}
                            onCancel={() => setProgramDeletePendingId(null)}
                          />
                        ) : null}
                      </ValidatedForm>
                    </div>
                  ) : state.program.length ? (
                    <>
                    <ul className={styles.ledger}>
                      {state.program.map((item) => {
                        const edited = item.published && hasChanges(programChanges(item));
                        return (
                          <LedgerRow
                            key={item.id}
                            status={contentStatusOf(item, edited)}
                            highlight={highlightId === item.id}
                            title={item.draft.title}
                            summary={programMeta(item.draft)}
                            attachment={Boolean(item.draft.attachment)}
                            onOpen={canWritePrograms ? () => openProgramEdit(item) : undefined}
                            disabled={gated}
                            disabledReason={archived ? archivedReason : undefined}
                          />
                        );
                      })}
                    </ul>
                    </>
                  ) : (
                    <ConsoleEmptyState title="등록된 일정이 없습니다."
                      description={canWritePrograms ? "아래의 「일정 추가」로 첫 일정을 추가하세요." : undefined} />
                  )
                ) : null}
                {/* Kept mounted (hidden) so a chosen file and its upload identity survive a tab switch or an open editor. */}
                <div hidden={activeTab !== "program" || programDialogOpen}>
                  <TimetableBlock eventId={eventId} timetable={state.timetable} canWrite={canWritePrograms} archived={archived}
                    receiptBlocked={otherContentReceipt || Boolean(pendingContent?.uncertain && pendingContent.command !== "timetable.save")}
                    transientBusy={busy !== null || checkingContent || Boolean(pendingContent && !pendingContent.uncertain && pendingContent.command !== "timetable.save")}
                    awaitingReceipt={Boolean(pendingContent?.uncertain && pendingContent.command === "timetable.save")}
                    onSave={(payload) => postCommand("timetable.save", payload)}
                    onReload={() => load(true)}
                    onDirtyChange={setTimetableDirty} />
                </div>
                {activeTab === "venue" ? (
                  <div className={styles.venuePanel}>
                    <div className={styles.editorHead}><h2 id="content-tab-venue" className={styles.editorTitle}>장소 안내</h2><span className={styles.editorState}>{venueDirty || venueFile ? <StatusPill tone="info">저장 전 변경</StatusPill> : hasChanges(venueChanges(state.venue)) ? <StatusPill tone="wait" dot>게시 대기</StatusPill> : null}</span></div>
                    {venueDirty || venueFile || hasChanges(venueChanges(state.venue)) ? <p className={styles.help}>게시하기 전까지 기존 장소 안내가 유지됩니다.</p> : null}
                    {!venueFeatureOn ? (
                      <p className={styles.featureOff} role="note">
                        장소 안내 기능이 꺼져 있습니다.{" "}
                        <ProductLink href={`/console/events/${encodeURIComponent(eventId)}/settings`}>행사 설정</ProductLink>에서
                        기능을 먼저 켜세요. 켜기 전에는 저장이 반영되지 않습니다.
                      </p>
                    ) : null}
                    {venueDraft && canWritePage ? (
                      <ValidatedForm className={uiStyles.formStack} onSubmit={(event) => void saveVenue(event)}>
                        <fieldset className={styles.draftFields} disabled={Boolean(pendingContent) || checkingContent || busy !== null}><legend className="sr-only">장소 안내 초안</legend>
                        <div className={styles.fieldGroup}>
                          <h3 className={styles.groupTitle} id="content-venue-heading" tabIndex={-1}>장소 기본</h3>
                        <div>
                          <label htmlFor="content-venue-name">장소 이름</label>
                          <input
                            id="content-venue-name"
                            type="text"
                            maxLength={VENUE_LIMITS.name}
                            value={venueDraft.name}
                            onChange={(event) => setVenueDraft({ ...venueDraft, name: event.target.value })}
                          />
                        </div>
                        <div>
                          <label htmlFor="content-venue-address">주소</label>
                          <input
                            id="content-venue-address"
                            type="text"
                            maxLength={VENUE_LIMITS.address}
                            value={venueDraft.address}
                            onChange={(event) => setVenueDraft({ ...venueDraft, address: event.target.value })}
                          />
                        </div>
                        </div>
                        <div className={styles.fieldGroup}>
                          <h3 className={styles.groupTitle}>참가자 안내 문구</h3>
                        <div>
                          <label htmlFor="content-venue-directions">길찾기</label>
                          <textarea data-resize-none="true"
                            id="content-venue-directions"
                            rows={3}
                            maxLength={VENUE_LIMITS.directions}
                            value={venueDraft.directions}
                            onChange={(event) => setVenueDraft({ ...venueDraft, directions: event.target.value })}
                          />
                        </div>
                        <div>
                          <label htmlFor="content-venue-contact">문의</label>
                          <input
                            id="content-venue-contact"
                            type="text"
                            maxLength={VENUE_LIMITS.contact}
                            value={venueDraft.contact}
                            onChange={(event) => setVenueDraft({ ...venueDraft, contact: event.target.value })}
                          />
                        </div>
                        <div>
                          <label htmlFor="content-venue-description">안내 문구</label>
                          <textarea data-resize-none="true"
                            id="content-venue-description"
                            rows={3}
                            maxLength={VENUE_LIMITS.description}
                            value={venueDraft.description}
                            onChange={(event) => setVenueDraft({ ...venueDraft, description: event.target.value })}
                          />
                        </div>
                        </div>
                        <div className={styles.fieldGroup}>
                          <h3 className={styles.groupTitle}>행사장 안내도 · 선택</h3>
                          <p className={styles.help} id="content-venue-map-help">JPG 또는 PNG, 500KB 미만. 공개 행사에서 장소 안내가 켜져 있으면 표시됩니다.</p>
                          {venueDraft.map ? <>
                            {(venuePreview || venueDraft.map.image?.fileId) ? <figure className={styles.venueMapPreview}>
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img src={venuePreview || `/api/events/${encodeURIComponent(eventId)}/files/${encodeURIComponent(venueDraft.map.image!.fileId)}`} alt={venueDraft.map.alt || "선택한 안내도 미리보기"} />
                            </figure> : null}
                            <div>
                              <label htmlFor="content-venue-map-alt">안내도 설명</label>
                              <textarea id="content-venue-map-alt" data-resize-none="true" rows={2} maxLength={240}
                                value={venueDraft.map.alt} disabled={busy !== null} aria-invalid={failure?.field === "mapAlt" || undefined}
                                onChange={(event) => {
                                  touchVenueMap();
                                  setVenueDraft({ ...venueDraft, map: { ...venueDraft.map!, alt: event.target.value } });
                                  setFailure((current) => current?.field === "mapAlt" ? null : current);
                                }} />
                              <p className={styles.help}>이미지가 보이지 않아도 알 수 있도록 주요 동선을 적어주세요.</p>
                            </div>
                            <ProductButton type="button" className={styles.venueMapRemove} variant="secondary" disabled={busy !== null || venueUploadUncertain}
                              onClick={() => { touchVenueMap(); setVenueFile(null); setVenueDraft({ ...venueDraft, map: null }); }}>안내도 제거</ProductButton>
                          </> : null}
                          <div>
                            <label htmlFor="content-venue-map-file">{venueDraft.map ? "안내도 바꾸기" : "안내도 선택"}</label>
                            <input id="content-venue-map-file" type="file" accept="image/jpeg,image/png"
                              aria-describedby="content-venue-map-help" disabled={busy !== null || venueUploadUncertain || !venueFeatureOn || archived}
                              onChange={(event) => {
                                const file = event.currentTarget.files?.[0];
                                event.currentTarget.value = "";
                                if (!file) return;
                                if (!["image/jpeg", "image/png"].includes(file.type) || file.size <= 0 || file.size >= VENUE_MAP_MAX_BYTES) {
                                  setFailure({ message: "JPG 또는 PNG 중 500KB 미만 파일을 선택하세요.", field: "map" });
                                  return;
                                }
                                setFailure(null);
                                touchVenueMap();
                                setVenueFile(file);
                                setVenueDraft({ ...venueDraft, map: { image: null, alt: venueDraft.map?.alt ?? "" } });
                              }} />
                            {venueFile ? <p className={styles.help}>선택한 파일: {venueFile.name}</p> : null}
                          </div>
                          {venueUploadUncertain ? <div className={styles.help} role="alert">
                            <p>업로드 결과가 확인되지 않았습니다. 같은 파일로 다시 저장할 수 있습니다.</p>
                            {venueUploadAbandonConfirm ? <ConsoleConfirm
                              summary="업로드는 이미 완료됐을 수 있습니다. 선택한 파일과 설명을 되돌립니다."
                              confirmLabel="파일 확인 중단" onConfirm={abandonVenueUpload} onCancel={() => setVenueUploadAbandonConfirm(false)} />
                              : <ProductButton type="button" variant="secondary" disabled={busy !== null} onClick={() => setVenueUploadAbandonConfirm(true)}>파일 확인 중단</ProductButton>}
                          </div> : null}
                          {failure?.field === "map" && failure.message.includes("다른 운영자") ? venueRestoreConfirm
                            ? <ConsoleConfirm summary="작성한 안내도와 설명을 버리고 최신 안내도를 불러옵니다. 다른 장소 문구는 유지됩니다."
                                confirmLabel="최신 안내도 불러오기" onConfirm={() => void restoreLatestVenueMap()} onCancel={() => setVenueRestoreConfirm(false)} />
                            : <ProductButton type="button" className={styles.venueMapRemove} variant="secondary"
                                disabled={busy !== null} onClick={() => setVenueRestoreConfirm(true)}>최신 안내도 불러오기</ProductButton> : null}
                        </div>
                        {failure?.field === "expectedVersion" && !pendingContent ? <ProductButton type="button" variant="secondary" disabled={busy !== null} onClick={() => void reloadEditorDraft("venue")}>최신 장소 초안 불러오기</ProductButton> : null}
                        <ConsoleFormActions>
                          <ProductButton
                            type="submit"
                            variant={venueDirty || venueFile ? "primary" : "secondary"}
                            disabled={busy !== null || !venueFeatureOn || archived || Boolean(pendingContent) || otherContentReceipt}
                            aria-describedby={archived || !venueFeatureOn || blockedReason ? "content-venue-save-reason" : undefined}
                            title={archived ? archivedReason : venueFeatureOn ? undefined : "행사 설정에서 장소 안내 기능을 먼저 켜세요"}
                          >
                            {busy === "venue:save" ? "저장 중…" : "초안 저장"}
                          </ProductButton>
                          <ProductButton type="button" variant={!venueDirty && !venueFile && hasChanges(venueChanges(state.venue)) ? "primary" : "secondary"} disabled={busy !== null || !venueFeatureOn || archived || venueDirty || Boolean(venueFile) || venueUploadUncertain || Boolean(pendingContent) || otherContentReceipt || !hasChanges(venueChanges(state.venue))} aria-describedby={venueMapPublishReason ? "content-venue-publish-reason" : undefined} onClick={() => openPublication("venue", "", state.venue.version, true)}>게시 검토</ProductButton>
                        </ConsoleFormActions>
                        <DisabledReasons idPrefix="content-venue" save={archived ? blockedReason : !venueFeatureOn ? "장소 안내 기능이 꺼져 있어 저장할 수 없습니다." : blockedReason} publish={venueMapPublishReason} />
                        </fieldset>
                      </ValidatedForm>
                    ) : !canWritePage ? (
                      <div className={uiStyles.recordMain}>
                        <span>장소 이름: {state.venue.name || "미등록"}</span>
                        <p className={uiStyles.recordMeta}>주소: {state.venue.address || "미등록"}</p>
                        <p className={uiStyles.recordMeta}>길찾기: {state.venue.directions || "미등록"}</p>
                        <p className={uiStyles.recordMeta}>문의: {state.venue.contact || "미등록"}</p>
                        <p className={uiStyles.recordMeta}>안내 문구: {state.venue.description || "미등록"}</p>
                        {state.venue.map?.image?.fileId ? <p className={uiStyles.recordMeta}>
                          안내도: <a href={`/api/events/${encodeURIComponent(eventId)}/files/${encodeURIComponent(state.venue.map.image.fileId)}`} target="_blank" rel="noopener noreferrer">보기 (새 탭)</a> · {state.venue.map.alt}
                        </p> : null}
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </div>
            <div className={styles.railHost}>{renderPhone("rail")}</div>
          </div>
        </>
      )}

      {previewStageOpen ? (
        <ConsoleDialog titleId="content-phone-title" title="참가자 폰 미리보기" presentation="stage" onClose={() => setPreviewStageOpen(false)}>
          {renderPhone("stage")}
        </ConsoleDialog>
      ) : null}
      {publication && review ? <PublicationReview title={review.title}
        description={publication.published ? "저장한 초안과 현재 게시본을 비교하세요. 게시하기를 누르면 아래 위치에 반영됩니다." : "아래 위치에서 게시가 내려갑니다. 작성한 초안과 기존 내용은 보존됩니다."}
        changes={review.changes} destinations={review.destinations} busy={busy !== null || checkingContent}
        disabled={archived || Boolean(pendingContent) || otherContentReceipt || publicationConflict || review.stale || (publication.published && !hasChanges(review.changes))}
        error={review.stale ? review.destinationsChanged ? "게시 위치가 변경되었습니다. 돌아가서 최신 설정을 다시 검토하세요." : "검토 중 내용이 바뀌었습니다. 돌아가서 최신 내용을 다시 검토하세요." : publicationError}
        confirmLabel={publication.published ? "게시하기" : "게시 내리기"}
        onConfirm={() => void applyPublication()} onClose={() => setPublication(null)}>
        {publication.published && !hasChanges(review.changes) ? <p className={styles.help}>게시본과 같은 내용입니다. 먼저 초안을 편집해 저장하세요.</p> : null}
        {publicationConflict && !review.stale ? <ProductButton type="button" variant="secondary" disabled={busy !== null} onClick={() => {
          setBusy("publication:reload");
          void load(true).finally(() => setBusy(null));
        }}>최신 내용 새로고침</ProductButton> : null}
        {pendingContent ? contentRecovery() : null}
      </PublicationReview> : null}
      {publishedPopup ? (
        <ConsoleDialog titleId="content-published-title" title="게시 완료" onClose={() => setPublishedPopup(null)}
          footer={<ProductButton type="button" variant="primary" data-published-ok onClick={() => setPublishedPopup(null)}>확인</ProductButton>}>
          <p role="status">{publishedPopup} 오른쪽 폰 미리보기에서 바로 확인할 수 있습니다.</p>
        </ConsoleDialog>
      ) : null}
    </ConsolePage>
  );
}


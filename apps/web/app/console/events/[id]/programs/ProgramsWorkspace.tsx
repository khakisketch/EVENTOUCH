"use client";

import { eulParticle, eunParticle, roParticle } from "../../../../../lib/korean-particle.cjs";
import { revealDetailsFor } from "../../../../ui/reveal-details";
import ProductButton from "../../../../ui/ProductButton";
import ValidatedForm from "../../../../ui/ValidatedForm";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { FEATURES_CHANGED_EVENT } from "../../../console-ui/FeatureUseSwitch";
import ProductLink from "../../../../ui/ProductLink";
import { useRouter } from "next/navigation";
import { loginHrefForLocation } from "../../../../auth-redirect";
import ConsolePage from "../../../console-ui/ConsolePage";
import ConsoleRefreshButton from "../../../console-ui/ConsoleRefreshButton";
import ConsoleFeedback from "../../../console-ui/ConsoleFeedback";
import ConsoleDialog from "../../../console-ui/ConsoleDialog";
import ConsoleConfirm from "../../../console-ui/ConsoleConfirm";
import { useActionConfirm } from "../../../console-ui/useActionConfirm";
import ConsoleFormActions from "../../../console-ui/ConsoleFormActions";
import { formatConsoleEventMeta } from "../../../console-ui/ConsolePageHeader";
import ConsoleStatePanel, { type ConsoleStateReason } from "../../../console-ui/ConsoleStatePanel";
import { useConsoleDraftGuard } from "../../../console-draft-guard";
import { consoleFetch, subscribeConsoleFreshness } from "../../../../../lib/console-api";
import { useLiveReload } from "../../../../../lib/live-changes";
import { canWriteEvent } from "../../../../../lib/event-capabilities";
import { PARTICIPATION_TYPES, participationTypeLabel, readParticipationHandoff, type ParticipationReview } from "../../../../../lib/participation-work";
import { drawEventProgramKind, drawEventsSnapshot, eventPill, lifecycleSegments, lifecycleSteps, type DrawEvent, type DrawEventsSnapshot, type EventFacts } from "../../../../../lib/participation-events";
import { abandonOperatorAttempt, acknowledgeOperatorReceipt, confirmsModuleSave, confirmsOperationsCommand, confirmsProgramOperation, confirmsQuestionManagement, isOrganizationContextBlock } from "../../../../../lib/operator-context";
import { forgetOperatorReceipt, manageOperatorReceipt } from "../../../../../lib/operator-receipts";
import { useEventReceipts } from "../../../../../lib/use-event-receipts";
import { useOperatorContextSnapshot } from "../../../../../lib/use-operator-context";
import styles from "./programs.module.css";
import PhotoList from "./PhotoGrid";
import { AttendeeScreenMenu, AttendeeScreenStatus } from "../AttendeeScreenHub";
import ConsoleSectionNav, { requestConsoleTask } from "../../../console-ui/ConsoleSectionNav";
import { ConsoleWorkTabs } from "../../../console-ui/ConsoleViewSwitch";
import { CONSOLE_PAGES, programKindPage, type ProgramKind } from "../../../console-navigation";
import { PHOTO_WORK_TABS, PROGRAMS_TABS, PROGRAMS_WORK_TABS } from "../../../console-ui/console-work-tabs";
import usePhoneViewport from "../../../console-ui/use-phone-viewport";
import ProgramTypeIcon from "./ProgramIcons";
import ProgramKindGuide from "./ProgramKindGuide";
import { DrawEntryField, PollStyleField, QuizChoiceFields, QuizKindField, type PollStyle, type QuizKind } from "./ChoiceFields";
import { CHOICE_MIN, choiceIssue } from "../../../../../lib/quiz-choice";
import ReviewDrawer, { questionNeedsReview, quizUngradedCount, REVIEW_TAB_ID, type ReviewTab } from "./ReviewDrawer";
import CountTabs from "../../../console-ui/CountTabs";
import ConsoleEmptyState from "../../../console-ui/ConsoleEmptyState";
import DeviceFrame from "../../../console-ui/DeviceFrame";
import StatusPill from "../../../console-ui/StatusPill";
import TemplateChooser, { TemplateGroups } from "./TemplateChooser";
import DrawEventRow from "./DrawEventRow";
import { GiftIcon, InfoIcon, PlusIcon } from "../../../console-ui/ConsoleIcons";
import { DownloadResponsesButton, ProgramDetailHead, StageBlock, StagePreview, downloadTextFile, responsesCsv, responsesFilename } from "./ProgramDetailParts";
import detailStyles from "./program-detail.module.css";
import { parseDrawEntries, type DrawEntry } from "./draw-entries";
import ProgramListRow, { type ProgramRowItem } from "./ProgramListRow";
import { ScreenAction, type ScreenActionProps } from "./ScreenControls";
import { followScreenSuffix, useFollowScreenCount, type FollowScreens } from "./follow-screens";
import { SCREEN_IDLE_PAYLOAD, moduleScreenTarget, parseProgramScreen, reviewedDisplaySnapshot, screenAirKind, screenLine, screenNowLabel, sameScreenOutput, targetOnAir, type ProgramScreen, type ScreenTarget } from "./program-display";
import { EventStepper, LifecycleMeter, eventPillTone } from "./EventLifecycle";
import QuizLivePanel, { parseQuizConfig, parseQuizLive, parseQuizSets, type QuizConfig, type QuizLiveState, type QuizSet } from "./QuizLivePanel";
import { gradeQuizAnswer, quizAnswerList } from "../../../../../lib/quiz-answer";
import { type GradePayload, type GradeResult } from "./QuizGrading";
import { rankRows } from "../../../../../lib/poll-ranking";
import QuizBulkDialog, { type QuizBulkPayload, type QuizBulkResult } from "./QuizBulkDialog";
import QuizRanking, { parseQuizRanking, type QuizRankingData } from "./QuizRanking";
import { useEventCloseHandoff } from "../../../use-event-close-handoff";
import { readCloseSnapshot, type CloseSnapshot } from "../../../console-event-close";

const PHOTO_APPROVED_NOTICE = "사진을 승인했습니다.";
// 통합 작업판: the chosen program lives in the address (?program=), so reload, back and a shared link land on it. Desktop keeps the
// list and the board side by side (replace); a phone opens the program on its own view (push) and back returns to the list.
const PROGRAM_PARAM = "program";
function readProgramParam(): string | null {
  const value = new URLSearchParams(window.location.search).get(PROGRAM_PARAM);
  return value && /^[\w:.-]{1,200}$/u.test(value) ? value : null;
}
function writeProgramParam(id: string | null, mode: "push" | "replace"): void {
  const url = new URL(window.location.href);
  if (id) url.searchParams.set(PROGRAM_PARAM, id); else url.searchParams.delete(PROGRAM_PARAM);
  const next = url.pathname + url.search + url.hash;
  if (next === window.location.pathname + window.location.search + window.location.hash) return;
  // A pushed entry is marked, so 「← 프로그램 목록」 knows whether going back leaves this program's address or only clears it.
  if (mode === "push") window.history.pushState({ ...(window.history.state ?? {}), programPush: true }, "", next);
  else window.history.replaceState(window.history.state, "", next);
}

// Operator screen for the engagement bundle. Reads the operator bootstrap
// (modules, responses, questions, photos, posts); every write goes through
// the idempotent event command path. The server re-checks role, membership,
// feature flags, and the response lock, so the UI gates below are display
// only and never a permission decision.

type DrawResult = {
  id: string;
  winners: Array<{ name: string; company: string }>;
  at: string;
  poolCount: number;
  published: boolean;
};

export type Module = {
  id: string;
  type: string;
  title: string;
  status: string;
  published: boolean;
  revealed: boolean;
  options: string[];
  /** Poll only: tally stays hidden from phones and the board until close. */
  resultsAfterClose: boolean;
  /** Poll only: "ranking" shows the vote as a podium of 1st to 3rd. */
  pollStyle: PollStyle;
  /** Quiz only: "choice" = 객관식 (options are the choices, answer is one of them). */
  quizKind: QuizKind;
  answer: string;
  /** Quiz only: every accepted answer (the server keeps `answer` as the first one). */
  answers: string[];
  order: number;
  questions: string[];
  drawHistory: DrawResult[];
  /** 간단 추첨 only: "ENTRY" = 응모한 참가자 중에서 뽑는다(없으면 지금 입장 중인 참가자). */
  entryMode: "ENTRY" | null;
};

export type Response = { id: string; moduleId: string; answer: string; ratings: Record<string, unknown>; manualGrade?: "CORRECT" | "INCORRECT" | null; autoGrade?: boolean | null; gradeVersion?: number };
export type Question = {
  id: string;
  moduleId: string;
  name: string;
  text: string;
  answer: string;
  approved: boolean;
  likes: number;
  pendingEdit: { id: string; text: string } | null;
};
type QuestionEditApproval = { id: string; expectedEditId: string; expectedText: string; expectedAnswer: string; expectedNewText: string };
type QuestionEditRejection = QuestionEditApproval & { reason: string };
type QuestionBaseline = { text: string; answer: string; approved: boolean };
type QuestionManageAttempt = { eventId: string; payload: { id: string; answer: string; approved: boolean; expectedText: string; expectedQuestion: QuestionBaseline }; commandId: string; wasApproved: boolean };
type QuestionConflict = { id: string; baseline: QuestionBaseline; mine: string; latest: QuestionBaseline | null; loading: boolean; error: string | null };
function questionBaseline(question: Question): QuestionBaseline {
  return { text: question.text, answer: question.answer, approved: question.approved };
}
type ModuleSaveAttempt = { eventId: string; payload: Record<string, unknown>; commandId: string; wasCreate: boolean; after?: CreateFollowUp };
/** 삭제 확인 팝업의 첫 문장: 띄운 것·진행 중인 것은 지우면 화면에서 내려지고 진행이 끝난다고 먼저 말한다(owner 2026-12-22). */
export function removeLiveLead(onScreen: boolean, running: boolean): string {
  if (onScreen) return "지금 대형 화면에 떠 있습니다. 삭제하면 화면에서 내려지고 진행이 끝납니다. ";
  if (running) return "지금 진행 중입니다. 삭제하면 진행이 끝납니다. ";
  return "";
}

/** 만들기 창의 주 버튼이 저장 뒤에 이어서 하는 일: 라이브 이벤트 현황의 실행 팝업으로(투표·퀴즈 등) 또는 바로 시작(그 밖의 종류). */
type CreateFollowUp = "live" | "start";
type ProgramOperationAttempt = { eventId: string; command: string; payload: Record<string, unknown>; commandId: string };
// A direct quiz/poll start puts the program on the venue screen in the same
// module.status command: no checkbox, no separate send, no second command.
// The reviewed screen output is the one the operator already saw. Module
// scope: the row card reads the same shape through its props.
type DirectStartPending = { id: string; status: "DRAFT" | "OPEN" | "CLOSED" } & (
  // `onAir`: ending a program the venue screen is showing, so the confirmation also offers to take it off.
  | { screen: false; onAir?: ScreenTarget; masked?: boolean }
  | { screen: true; previousLabel: string; expectedDisplay: ReturnType<typeof reviewedDisplaySnapshot> }
);
const PROGRAM_OPERATION_LABELS: Record<string, string> = {
  "quiz.bulk.save": "퀴즈 여러 문제 만들기", "module.status": "콘텐츠 상태 변경", "module.reveal": "퀴즈 정답 공개", "draw.run": "간단 추첨",
  "draw.publish": "럭키드로우 결과 공개", "photo.moderate": "참여 사진 검토", "post.moderate": "게시글 검토",
  "display.set": "대형 화면 출력 변경",
};
export type Photo = { id: string; caption: string; status: string; at: string; name: string; fileId: string; fileName: string };
export type Post = { id: string; body: string; status: string; at: string; name: string };

type WorkspaceState =
  | { kind: "loading" }
  | { kind: "failed"; message: string; reason?: ConsoleStateReason }
  | {
      kind: "ready";
      closeSnapshot: CloseSnapshot;
      eventName: string;
      eventId: string;
      eventMeta?: string;
      archived: boolean;
      stage: string;
      features: string[];
      canManage: boolean;
      canWritePrograms: boolean;
      /** display.set is writable for this account (the gate 현장 모드 uses) and the event is not archived. */
      canDisplay: boolean;
      /** draw.run is writable for this account and the event is not archived: the stage can actually be run from the row's primary button. */
      canRunDraws: boolean;
      screen: ProgramScreen;
      modules: Module[];
      responses: Response[];
      quizRanking: QuizRankingData;
      questions: Question[];
      photos: Photo[];
      posts: Post[];
      drawEvents: DrawEventsSnapshot;
      quizLive: QuizLiveState | null;
      quizConfig: QuizConfig;
      quizSets: QuizSet[];
      drawEntries: DrawEntry[];
    };

type Failure = { message: string; field: string | null };

type ModuleDraft = {
  id: string;
  type: string;
  title: string;
  optionsText: string;
  resultsAfterClose: boolean;
  pollStyle: PollStyle;
  quizKind: QuizKind;
  choiceOptions: string[];
  correctIndex: number;
  answers: string[];
  questionsText: string;
  /** 간단 추첨: true = 응모한 참가자 중에서 뽑는다. */
  entryMode: boolean;
};

const EMPTY_DRAFT: ModuleDraft = {
  id: "",
  type: "poll",
  title: "",
  optionsText: "",
  resultsAfterClose: false,
  pollStyle: "bar",
  quizKind: "text",
  choiceOptions: ["", ""],
  correctIndex: 0,
  answers: [""],
  questionsText: "",
  entryMode: true,
};

const MODULE_TYPES = PARTICIPATION_TYPES;

// 종류를 고르면 기본값이 채워진 채로 만들기 창이 열린다(2026-12-22 라이브 이벤트 쉽게): 이름·내용만 고치면 된다.
// 퀴즈는 문제와 정답이 곧 내용이라 비워 둔다.
function createDraft(type: string): ModuleDraft {
  const base = { ...EMPTY_DRAFT, type };
  if (type === "poll") return { ...base, title: "현장 투표", optionsText: "선택지 1\n선택지 2" };
  if (type === "qa") return { ...base, title: "연사에게 질문하기" };
  if (type === "survey") return { ...base, title: "행사 만족도 조사", questionsText: "전반적인 만족도\n콘텐츠 구성\n현장 운영\n행사장 편의성\n재참석 의향" };
  if (type === "draw") return { ...base, title: "경품 추첨" };
  return base;
}

// Long-list paging: reveal the first page only, then grow incrementally.
// Plain slicing only; creation/edit/status affordances stay above the
// fold and the existing empty states are untouched.
// The two tabs of 참여 프로그램 (sr-only headings inside each panel give the tab strip its panel, see ConsoleSectionNav).
const ALL_TAB_ID = PROGRAMS_TABS.all.id;

// Rows read in running order: what is live first, then what is being
// prepared, then what ended, then anything unknown. The list, its paging and
// the address restore all use this one order.
const STATUS_GROUPS: Array<{ key: string; label: string }> = [
  { key: "OPEN", label: "진행 중" },
  { key: "DRAFT", label: "준비 중" },
  { key: "CLOSED", label: "마감" },
];
function inRunningOrder(modules: Module[]): Module[] {
  return [
    ...STATUS_GROUPS.flatMap((group) => modules.filter((module) => module.status === group.key)),
    ...modules.filter((module) => !STATUS_GROUPS.some((group) => group.key === module.status)),
  ];
}

const MODULE_PAGE_SIZE = 12;
/** While a program runs, responses arrive from phones; the list is read again this often. */
const LIVE_REFRESH_MS = 5000;
// Nested moderation lists stay bounded the same way: first page only,
// then grow on demand. Drafts are keyed by id so paging/filtering never
// drops them.
const MODERATION_PAGE_SIZE = 10;

// Quick-review shortcut target: one backlog class at a time. Q&A keeps its
// two overlapping classes separate (미답변 vs 승인 대기 overlap, so no
// summed total is ever shown).
type ReviewTarget = ParticipationReview;

// __NEXT_VISIBLE_MODERATION_ID_BEGIN__
// Next visible moderation target within one rendered list, in DOM order:
// the row after the processed one, else null so the caller always falls
// back to #moderation-status. Pure order math over the visible row ids —
// never the global store, never a hidden filtered row.
export function nextVisibleModerationId(visibleIds: string[], currentId: string): string | null {
  const at = visibleIds.indexOf(currentId);
  if (at === -1) return visibleIds.length ? visibleIds[0] : null;
  return at + 1 < visibleIds.length ? visibleIds[at + 1] : null;
}
// __NEXT_VISIBLE_MODERATION_ID_END__

// Visible row ids of the single rendered list that contains the processed
// row, in DOM order. Scoped to the row's own <ul> so a next target can never
// come from another module or a filtered-out page.
function visibleModerationRowIds(kind: "question" | "photo" | "post", currentId: string, scope: "list" | "drawer" = "list"): string[] {
  if (typeof document === "undefined") return [];
  const prefix = scope === "drawer" ? `review-${kind}-` : `moderation-${kind}-`;
  const current = document.getElementById(`${prefix}${currentId}`);
  const list = current?.closest("ul");
  if (!list) return [];
  const ids: string[] = [];
  list.querySelectorAll(`li[id^="${prefix}"]`).forEach((row) => {
    const id = row.id.slice(prefix.length);
    if (id) ids.push(id);
  });
  return ids;
}

// Survey average reuses the reports snapshot math (one decimal, null on empty).
function averageLabel(values: number[]): string | null {
  if (!values.length) return null;
  return (values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(1);
}

// Quiz responses are free text (creation sends only the correct `answer`,
// submitResponse requires any non-empty 답변). Grading compares each loaded
// answer against the stored correct answer: non-empty match is 정답,
// non-empty mismatch is 오답, blank is 미채점. Without a stored answer
// everything is 미채점. The distribution groups identical trimmed answers
// with counts; blank answers collapse to 무응답. Aggregate-only: no new API,
// no identities.
function quizGradeCounts(module: Pick<Module, "answer" | "answers">, responses: Response[]): { right: number; wrong: number } {
  let right = 0, wrong = 0;
  for (const response of responses) {
    // Manual grade first, then the server's stored comparison; older responses without one are compared here by the same rule.
    if (response.manualGrade === "CORRECT") right += 1;
    else if (response.manualGrade === "INCORRECT") wrong += 1;
    else if (typeof response.autoGrade === "boolean") { if (response.autoGrade) right += 1; else wrong += 1; }
    else if (response.answer.trim() && quizAnswerList(module).length) {
      if (gradeQuizAnswer(module, response.answer)) right += 1;
      else wrong += 1;
    }
  }
  return { right, wrong };
}

function quizGradeSummary(module: Pick<Module, "answer" | "answers">, responses: Response[]): string {
  const { right, wrong } = quizGradeCounts(module, responses);
  return `정답 ${right} · 오답 ${wrong} · 미채점 ${responses.length - right - wrong}`;
}

function quizAnswerGroups(answers: string[]): Array<{ label: string; count: number }> {
  const counts = new Map<string, number>();
  for (const answer of answers) {
    const trimmed = answer.trim();
    const key = trimmed || "무응답";
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "ko"));
}

function typeLabel(type: string): string {
  return participationTypeLabel(type);
}

function statusLabel(module: Module): string {
  switch (module.status) {
    case "DRAFT":
      return "준비 중";
    case "OPEN":
      return "진행 중";
    case "CLOSED":
      return "마감";
    default:
      return "상태 확인 필요";
  }
}

// 참가자 이름은 운영 화면에서도 가려서 보인다(시안 19): 김민원 → 김*원, 이준 → 이*.
function maskParticipantName(name: string): string {
  const chars = [...name.trim()];
  if (chars.length === 0) return "이름 미등록";
  if (chars.length === 1) return chars[0];
  if (chars.length === 2) return `${chars[0]}*`;
  return `${chars[0]}${"*".repeat(Math.min(2, chars.length - 2))}${chars[chars.length - 1]}`;
}

function entryTime(value: string): string {
  const at = Date.parse(value);
  return Number.isFinite(at) ? new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).format(at) : "—";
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

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

function parseDrawResult(value: unknown): DrawResult | null {
  const item = asRecord(value);
  if (!item || typeof item.id !== "string") return null;
  const winners = Array.isArray(item.winners)
    ? item.winners.flatMap((winner) => {
        const row = asRecord(winner);
        if (!row) return [];
        return [{ name: text(row.name), company: text(row.company) }];
      })
    : [];
  return {
    id: item.id,
    winners,
    at: text(item.at),
    poolCount: typeof item.poolCount === "number" ? item.poolCount : 0,
    published: item.published === true,
  };
}

function parseModule(value: unknown): Module | null {
  const item = asRecord(value);
  if (!item || typeof item.id !== "string" || !item.id) return null;
  return {
    id: item.id,
    type: text(item.type),
    title: text(item.title, "제목 없는 프로그램"),
    status: text(item.status, "DRAFT"),
    published: item.published === true,
    revealed: item.revealed === true,
    options: stringList(item.options),
    resultsAfterClose: item.resultsAfterClose === true,
    pollStyle: item.pollStyle === "ranking" ? "ranking" : "bar",
    quizKind: item.quizKind === "choice" ? "choice" : "text",
    answer: text(item.answer),
    answers: stringList(item.answers),
    order: Number.isSafeInteger(item.order) ? Number(item.order) : 0,
    questions: stringList(item.questions),
    entryMode: item.entryMode === "ENTRY" ? "ENTRY" : null,
    drawHistory: Array.isArray(item.drawHistory)
      ? item.drawHistory.flatMap((row) => {
          const parsed = parseDrawResult(row);
          return parsed ? [parsed] : [];
        })
      : [],
  };
}

class CommandFailure extends Error {
  field: string | null;
  code: string | null;
  statusCode: number | null;

  constructor(failure: Failure & { code?: string | null; statusCode?: number | null }) {
    super(failure.message);
    this.field = failure.field;
    this.code = failure.code ?? null;
    this.statusCode = failure.statusCode ?? null;
  }
}

// v1.2 (owner, 2026-12-17): the participation programs are the proposal's menu rows 럭키드로우 · 투표/설문 · 퀴즈 · Q&A · 만족도 평가 ·
// 포토 이벤트 · 행사 게시판, each at `/programs/{kind}`. They are this one work screen filtered to a kind (list, review, template chooser
// and empty state), with the same commands and receipts. Without a kind (`/programs`) it is the list of every kind, kept for the links
// that name a program or a review (알림·개요).
const REVIEWABLE_KINDS: readonly string[] = ["qa", "quiz", "photo", "board"];

export default function ProgramsWorkspace({ eventId, kind }: { eventId: string; kind?: ProgramKind }) {
  const listPageId = kind ? programKindPage(kind) : "programs";
  const inKind = (type: string) => !kind || type === kind;
  const drawInKind = (event: DrawEvent) => !kind || drawEventProgramKind(event) === kind;
  // 2026-12-22 owner: 종류 화면 사이를 오가는 막대는 없다(들어오고 나가는 길은 라이브 이벤트 현황).
  const kindSwitch = undefined;
  const reviewable = !kind || REVIEWABLE_KINDS.includes(kind);
  const kindName = kind ? CONSOLE_PAGES[listPageId].label : "참여 프로그램";
  const closeHref = useEventCloseHandoff(eventId);
  // 라이브 이벤트 종류 화면의 머리 주 버튼: 그 종류를 바로 만든다(럭키드로우는 무대 럭키드로우 만들기 창으로).
  const quickCreate: { label: string; type: string; href?: string } | null = kind === "draw"
    ? { label: "럭키드로우 만들기", type: "draw", href: closeHref(`/console/events/${encodeURIComponent(eventId)}/draws?new=program`) }
    : kind === "poll" ? { label: "투표 만들기", type: "poll" }
    : kind === "quiz" ? { label: "퀴즈 만들기", type: "quiz" }
    : kind === "qa" ? { label: "Q&A 만들기", type: "qa" }
    : kind === "survey" ? { label: "만족도 평가 만들기", type: "survey" }
    : kind === "photo" ? { label: "포토 이벤트 만들기", type: "photo" }
    : kind === "board" ? { label: "게시판 만들기", type: "board" }
    : null;
  const router = useRouter();
  const confirmAction = useActionConfirm();
  const createFollowUpRef = useRef<CreateFollowUp | null>(null);
  const pendingCommandsRef = useRef(new Map<string, string>());
  const sendingRef = useRef(false);
  // The screen read of the newest load, so a click can compare it with what the operator saw.
  const screenReadRef = useRef<ProgramScreen | null>(null);
  const screenFocusRef = useRef(false);
  const loadSeqRef = useRef(0);
  const liveHoldRef = useRef(false);
  const [liveStale, setLiveStale] = useState(false);
  const [heldNew, setHeldNew] = useState(0);
  const [gradeRetry, setGradeRetry] = useState<GradePayload | null>(null);
  const gradeRetryRef = useRef<GradePayload | null>(null);
  // Tracks a dialog save whose outcome is still unknown (ambiguous failure
  // kept its idempotent key). Dismissal must warn that it may already have
  // applied instead of claiming a cancel.
  const dialogUnresolvedRef = useRef(false);
  const [state, setState] = useState<WorkspaceState>({ kind: "loading" });
  const stateRef = useRef(state);
  const [notice, setNotice] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [templateOpen, setTemplateOpen] = useState(false);
  const [quizBulkOpen, setQuizBulkOpen] = useState(false);
  const [draft, setDraft] = useState<ModuleDraft>(EMPTY_DRAFT);
  const [dialogFailure, setDialogFailure] = useState<Failure | null>(null);
  const [dialogBusy, setDialogBusy] = useState(false);
  const [dialogFieldError, setDialogFieldError] = useState<{ field: string; message: string } | null>(null);
  const [drawCounts, setDrawCounts] = useState<Record<string, string>>({});
  const [drawFailure, setDrawFailure] = useState<{ id: string; message: string; field: string | null } | null>(null);
  const [answerDrafts, setAnswerDrafts] = useState<Record<string, string>>({});
  const [answerBaselines, setAnswerBaselines] = useState<Record<string, QuestionBaseline>>({});
  const [questionConflict, setQuestionConflict] = useState<QuestionConflict | null>(null);
  const questionConflictReadRef = useRef<AbortController | null>(null);
  useEffect(() => () => {
    questionConflictReadRef.current?.abort();
    questionConflictReadRef.current = null;
  }, [eventId]);
  const [answerFailure, setAnswerFailure] = useState<{ id: string; message: string; field: string | null; statusCode?: number | null } | null>(null);
  const moduleSaveRetryRef = useRef<ModuleSaveAttempt | null>(null);
  const [moduleSaveRetry, setModuleSaveRetry] = useState<ModuleSaveAttempt | null>(null);
  const [checkingModuleSave, setCheckingModuleSave] = useState(false);
  const [abandonModuleConfirm, setAbandonModuleConfirm] = useState(false);
  const questionManageRetryRef = useRef<QuestionManageAttempt | null>(null);
  const activeQuestionEventRef = useRef(eventId);
  activeQuestionEventRef.current = eventId;
  const [questionManageRetry, setQuestionManageRetry] = useState<QuestionManageAttempt | null>(null);
  const [checkingQuestion, setCheckingQuestion] = useState(false);
  const [abandonQuestionConfirm, setAbandonQuestionConfirm] = useState(false);
  const [pendingOperation, setPendingOperation] = useState<ProgramOperationAttempt | null>(null);
  const pendingOperationRef = useRef<ProgramOperationAttempt | null>(null);
  const [checkingOperation, setCheckingOperation] = useState(false);
  const [refreshingOperation, setRefreshingOperation] = useState(false);
  const [operationError, setOperationError] = useState<string | null>(null);
  const [abandonOperation, setAbandonOperation] = useState(false);
  const operationFocusOriginRef = useRef<Element | null>(null);
  const activeProgramEventRef = useRef(eventId);
  const loadedProgramEventRef = useRef<string | null>(null);
  const hadOtherOperationRef = useRef(false);
  activeProgramEventRef.current = eventId;
  const operatorContext = useOperatorContextSnapshot();
  const eventReceipts = useEventReceipts(eventId);
  const otherOperationReceipt = eventReceipts.some((item) => Object.hasOwn(PROGRAM_OPERATION_LABELS, item.command) &&
    item.commandId !== pendingOperation?.commandId && ![...pendingCommandsRef.current.values()].includes(item.commandId));
  useEffect(() => pendingOperation && state.kind === "ready" ? manageOperatorReceipt(pendingOperation.commandId) : undefined, [pendingOperation, state.kind]);
  useEffect(() => {
    if (!pendingOperation) return;
    const frame = window.requestAnimationFrame(() => {
      const active = document.activeElement;
      if (active && active !== document.body && active !== operationFocusOriginRef.current && active.isConnected) return;
      const heading = document.getElementById("program-operation-recovery-heading");
      heading?.scrollIntoView({ block: "center", behavior: "instant" as ScrollBehavior }); heading?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [pendingOperation?.commandId]);
  const otherQuestionReceipt = eventReceipts.some((item) => item.command === "question.manage" && item.commandId !== questionManageRetryRef.current?.commandId);
  const otherModuleReceipt = eventReceipts.some((item) => item.command === "module.save" && item.commandId !== moduleSaveRetryRef.current?.commandId);
  useEffect(() => {
    if (!moduleSaveRetry || moduleSaveRetry.eventId !== eventId) return;
    return manageOperatorReceipt(moduleSaveRetry.commandId);
  }, [eventId, moduleSaveRetry]);
  useEffect(() => {
    if (!questionManageRetry || questionManageRetry.eventId !== eventId) return;
    return manageOperatorReceipt(questionManageRetry.commandId);
  }, [eventId, questionManageRetry]);
  useEffect(() => {
    const held = questionManageRetryRef.current;
    if (held && held.eventId !== eventId) {
      pendingCommandsRef.current.delete(JSON.stringify([held.eventId, "question.manage", held.payload]));
      questionManageRetryRef.current = null;
      setQuestionManageRetry(null);
      setAbandonQuestionConfirm(false);
    }
    const moduleHeld = moduleSaveRetryRef.current;
    if (moduleHeld && moduleHeld.eventId !== eventId) {
      pendingCommandsRef.current.delete(JSON.stringify([moduleHeld.eventId, "module.save", moduleHeld.payload]));
      moduleSaveRetryRef.current = null;
      setModuleSaveRetry(null);
      setAbandonModuleConfirm(false);
      dialogUnresolvedRef.current = false;
    }
  }, [eventId]);
  const questionEditRetryRef = useRef<QuestionEditApproval | null>(null);
  const [questionEditRetry, setQuestionEditRetry] = useState<QuestionEditApproval | null>(null);
  const questionRejectRetryRef = useRef<QuestionEditRejection | null>(null);
  const [questionRejectRetry, setQuestionRejectRetry] = useState<QuestionEditRejection | null>(null);
  const [checkingQuestionEdit, setCheckingQuestionEdit] = useState(false);
  const approvalId = questionEditRetry ? pendingCommandsRef.current.get(JSON.stringify([eventId, "question.edit.approve", questionEditRetry])) : null;
  const rejectionId = questionRejectRetry ? pendingCommandsRef.current.get(JSON.stringify([eventId, "question.edit.reject", questionRejectRetry])) : null;
  const otherEditReceipt = eventReceipts.some((item) => ["question.edit.approve", "question.edit.reject"].includes(item.command) && item.commandId !== approvalId && item.commandId !== rejectionId);
  useEffect(() => {
    const ids = [approvalId, rejectionId].filter((id): id is string => Boolean(id));
    const releases = ids.map(manageOperatorReceipt);
    return () => { releases.forEach((release) => release()); };
  }, [approvalId, rejectionId]);
  const editEventRef = useRef(eventId);
  useEffect(() => {
    const previousEvent = editEventRef.current;
    if (previousEvent !== eventId) {
      if (questionEditRetryRef.current) pendingCommandsRef.current.delete(JSON.stringify([previousEvent, "question.edit.approve", questionEditRetryRef.current]));
      if (questionRejectRetryRef.current) pendingCommandsRef.current.delete(JSON.stringify([previousEvent, "question.edit.reject", questionRejectRetryRef.current]));
      questionEditRetryRef.current = null; setQuestionEditRetry(null);
      questionRejectRetryRef.current = null; setQuestionRejectRetry(null);
      setCheckingQuestionEdit(false);
      gradeRetryRef.current = null; setGradeRetry(null);
      pendingCommandsRef.current.clear();
      setDialogOpen(false); setDraft(EMPTY_DRAFT);
      setAnswerDrafts({}); setAnswerBaselines({}); setQuestionConflict(null); setRejectDrafts({});
      setStatusPending(null); setScreenPending(null); setRevealPendingId(null); setDrawPending(null); setPublishPending(null);
      setPhotoPending(null); setPostPending(null);
      setBusy(null); setFailure(null); setNotice(null); setDrawFailure(null);
      pendingOperationRef.current = null; setPendingOperation(null); setCheckingOperation(false);
      setRefreshingOperation(false); setOperationError(null); setAbandonOperation(false);
      hadOtherOperationRef.current = false; loadedProgramEventRef.current = null;
      editEventRef.current = eventId;
    }
  }, [eventId]);
  const [rejectDrafts, setRejectDrafts] = useState<Record<string, string>>({});
  const [rejectFailure, setRejectFailure] = useState<{ id: string; editId: string; message: string; field: string | null } | null>(null);
  // In-place confirmations for irreversible/outward-facing commands. One open
  // at a time: each holds only its target (draw also snapshots the count at
  // trigger time; a direct start also snapshots the reviewed screen output).
  // Dialog dismissal gates stay on window.confirm via
  // confirmDialogClose and are unrelated to these.
  // Module scope (not inside the component): ModuleCard reads the same shape
  // through its props, and the dashboard-style shadowing rules would hide it.
  const [selectedProgram, setSelectedProgram] = useState<string | null>(null);
  // 라이브 이벤트 삭제(owner 2026-12-22): 콘솔 전체 삭제 확인 팝업(2026-12-17 결정)으로 묻는다.
  const [removePending, setRemovePending] = useState<{ command: "module.remove" | "draw.program.delete"; id: string; key: string; title: string; summary: string } | null>(null);
  const selectedSectionRef = useRef<HTMLElement>(null);
  const [programParam, setProgramParam] = useState<string | null>(null);
  const listScrollRef = useRef(0);
  const wasDetailRef = useRef(false);
  const openedFromRowRef = useRef(false);
  const backFromDetailRef = useRef(false);
  const programParamRef = useRef<string | null>(null);
  programParamRef.current = programParam;
  const [screenPending, setScreenPending] = useState<{ target: ScreenTarget | null; hidden?: boolean; seen: ProgramScreen } | null>(null);
  // 대형 화면을 따라가는 독립 스크린 수: 띄우기·내리기 확인이 함께 바뀌는 수를 알린다. 확인을 열 때마다 한 번 다시 읽는다.
  const followScreens = useFollowScreenCount(eventId);
  const askScreen = (pending: { target: ScreenTarget | null; hidden?: boolean; seen: ProgramScreen }) => { void followScreens.refresh(); setScreenPending(pending); };
  const [statusPending, setStatusPending] = useState<DirectStartPending | null>(null);
  const [revealPendingId, setRevealPendingId] = useState<string | null>(null);
  const [drawPending, setDrawPending] = useState<{ id: string; count: number } | null>(null);
  const [publishPending, setPublishPending] = useState<{ moduleId: string; draw: DrawResult } | null>(null);
  const [photoPending, setPhotoPending] = useState<{ id: string; status: "APPROVED" | "HIDDEN" } | null>(null);
  const [postPending, setPostPending] = useState<{ id: string; status: "APPROVED" | "HIDDEN" } | null>(null);
  const [moduleLimit, setModuleLimit] = useState(MODULE_PAGE_SIZE);
  // Client-side list filters only (경품·고객사 목록과 같은 문법): the server
  // contract is untouched, filtering reads the already-loaded modules.
  const [programQuery, setProgramQuery] = useState("");
  const [programStatusFilter, setProgramStatusFilter] = useState("");
  // Nested moderation filters live here (not in the lists) so a quick-review
  // shortcut can set them explicitly in the same batch as clearing the
  // program-level search. Drafts (module dialog, Q&A answers) are untouched
  // by every filter change below.
  const handoffAppliedRef = useRef<string | null>(null);
  const handoffFocusRef = useRef<string | null>(null);
  const [reviewFocusRequest, setReviewFocusRequest] = useState<{ kind: "question" | "photo" | "post"; moduleId: string | null } | null>(null);
  const [handoffNotice, setHandoffNotice] = useState<string | null>(null);
  const [handoffReturn, setHandoffReturn] = useState<{ moduleId: string | null; label: string; href: string } | null>(null);
  const [qaFilter, setQaFilter] = useState<"all" | "unanswered" | "pending" | "approved" | "edits">("all");
  const [photoFilter, setPhotoFilter] = useState<"all" | "PENDING" | "APPROVED" | "HIDDEN">("all");
  const [postFilter, setPostFilter] = useState<"all" | "PENDING" | "APPROVED" | "HIDDEN">("PENDING");
  // Create lands appended at the end of the server list, so a 13th+ module
  // would hide behind 더 보기. A successful create reveals the full list and
  // parks a focus request for the new card heading (effect below).
  const createdFocusRef = useRef<string | null>(null);
  // 더 보기 inserts rows before the focused button: park the first newly
  // revealed index at click time, then focus its card heading after render.
  const programRevealRef = useRef<number | null>(null);
  // Client-side filter snapshot for the reveal focus: the index parks
  // against the filtered list, so focus lands on the filtered card instead
  // of the unfiltered position. Assigned during render below.
  const visibleModulesRef = useRef<Module[]>([]);
  // After a successful moderation, focus lands on the next visible row of
  // the same rendered list (same module, same filter page), else the
  // moderation status line. Row containers carry tabIndex -1 so keyboard
  // operators stay in flow. The request is scheduled only after a confirmed
  // success, never before the write and never on failure, so a pending
  // request can never steal focus later.
  const moderationFocusRef = useRef<{ kind: "question" | "photo" | "post"; id: string | null; scope: "list" | "drawer" } | null>(null);
  // The review drawer is modal, so an action taken while it is open always
  // came from it; follow-through focus then stays inside the drawer.
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<ReviewTab>("all");
  const drawerOpenRef = useRef(false);
  drawerOpenRef.current = drawerOpen;
  const phone = usePhoneViewport();
  // 2026-12-21 owner: 라이브 이벤트 화면을 codex 시안대로 - the program list is its own table-like view on every width, and a row opens the program on its own view
  // (what a phone already did): 12 is the list, 14/17/18/19 are the opened program. Was: list and board side by side from 769px.
  const listDetail = true;
  // Leaving a program's view drops every confirmation that has not been sent yet; nothing is written, nothing is undone.
  function cancelUnconfirmedChoices() {
    setStatusPending(null); setScreenPending(null); setRevealPendingId(null); setDrawPending(null); setPublishPending(null);
    setPhotoPending(null); setPostPending(null);
  }
  // Choosing a program selects it; on a phone it also opens it on its own view. Only a tap on a row adds a history entry:
  // a handoff, a review shortcut or a created program picks by itself and replaces the address, so back leaves for where the operator came from.
  function chooseProgram(id: string, fromRow = false) {
    setSelectedProgram(id);
    setProgramParam(id);
    if (typeof window === "undefined") return;
    if (listDetail && fromRow && programParam === null) listScrollRef.current = window.scrollY;
    openedFromRowRef.current = listDetail && fromRow;
    writeProgramParam(id, listDetail && fromRow && programParam !== id ? "push" : "replace");
    if (listDetail && fromRow) window.scrollTo({ top: 0, behavior: "auto" });
  }
  function backToProgramList() {
    if (busy !== null) return;
    cancelUnconfirmedChoices();
    backFromDetailRef.current = true;
    if (window.history.state?.programPush === true) { window.history.back(); return; }
    writeProgramParam(null, "replace");
    setProgramParam(null);
  }
  useEffect(() => {
    const onPop = () => {
      const id = readProgramParam();
      if (id !== programParamRef.current) {
        setStatusPending(null); setScreenPending(null); setRevealPendingId(null); setDrawPending(null); setPublishPending(null);
        setPhotoPending(null); setPostPending(null);
        if (!id) backFromDetailRef.current = true;
      }
      setProgramParam(id);
      if (id) setSelectedProgram(id);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  const detailActive = listDetail && programParam !== null;
  // Focus and scroll move only for the operator's own tap or back; a handoff keeps its own focus and a resize across 768px steals nothing.
  useEffect(() => {
    const was = wasDetailRef.current;
    wasDetailRef.current = detailActive;
    if (was && !detailActive && backFromDetailRef.current) {
      window.scrollTo({ top: listScrollRef.current, behavior: "auto" });
      window.requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-program-row][aria-pressed="true"]')?.focus({ preventScroll: true }));
    }
    if (!was && detailActive && openedFromRowRef.current) window.requestAnimationFrame(() => window.requestAnimationFrame(() => selectedSectionRef.current?.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true })));
    backFromDetailRef.current = false;
    openedFromRowRef.current = false;
  }, [detailActive]);
  // Reopened 2026-12-02 (V3.3 V36): the review drawer is the 「응답·검토」 tab. `drawerOpen` now means that tab is the shown one.
  // Both tab panels stay mounted (switching never drops a draft or a pending request); the tab strip owns which one shows.
  // The second dispatch covers a first call made before the panels have registered with the tab strip.
  function showReviewTab(open: boolean, focus = false) {
    setDrawerOpen(open);
    const id = open ? REVIEW_TAB_ID : ALL_TAB_ID;
    requestConsoleTask(id);
    window.requestAnimationFrame(() => {
      requestConsoleTask(id);
      // The visible review title (not the sr-only tab anchor) takes focus when the review line opens the tab.
      if (open && focus) document.getElementById("review-drawer-title")?.focus();
    });
  }

  // 보관된 행사는 서버가 모든 쓰기를 거부하므로(409) 쓰기 affordance를
  // 잠그고 읽기·내보내기만 둡니다. programs 스코프가 없는 멤버십([] 등)은
  // 같은 읽기 전용 취급이며, 역할·멤버십 존재 게이트는 그대로 둡니다.
  const writeLocked = state.kind === "ready" && (state.archived || !state.canWritePrograms || Boolean(pendingOperation || otherOperationReceipt || refreshingOperation || (hadOtherOperationRef.current && !otherOperationReceipt)));

  // Display-only feature gate mirror: the server rejects every module write
  // with 409 when the module type is off, so writes are pre-blocked with the
  // same reason instead of sent for a predictable rejection. Reads stay open.
  function isTypeEnabled(type: string): boolean {
    return state.kind !== "ready" || state.features.includes(type);
  }

  function revealMoreModules() {
    programRevealRef.current = moduleLimit;
    setModuleLimit((limit) => limit + MODULE_PAGE_SIZE);
  }

  // Quick-review shortcut: one batch that clears the obstructing
  // program-level search/status, reveals through the relevant module, applies the
  // matching nested filter, then lands keyboard focus on the first visible
  // row of that class. Input drafts are never touched here.
  function runReviewShortcut(target: ReviewTarget) {
    if (state.kind !== "ready") return;
    setProgramQuery("");
    setProgramStatusFilter("");
    setDrawerTab(target === "photo" ? "photo" : target === "post" ? "post" : "question");
    showReviewTab(true);
    const targetModuleIds = new Set(state.questions.filter((question) =>
      target === "qa-unanswered" ? !question.answer.trim() : target === "qa-edits" ? Boolean(question.pendingEdit) : !question.approved
    ).map((question) => question.moduleId));
    const targetIndex = state.modules.findIndex((module) =>
      target === "photo" ? module.type === "photo" : target === "post" ? module.type === "board" : targetModuleIds.has(module.id)
    );
    setModuleLimit(Number.MAX_SAFE_INTEGER);
    if (target === "qa-unanswered") setQaFilter("unanswered");
    else if (target === "qa-pending") setQaFilter("pending");
    else if (target === "qa-edits") setQaFilter("edits");
    else if (target === "photo") setPhotoFilter("PENDING");
    else setPostFilter("PENDING");
    const kind = target === "photo" ? "photo" : target === "post" ? "post" : "question";
    if (targetIndex >= 0) chooseProgram(state.modules[targetIndex].id);
    setReviewFocusRequest({ kind, moduleId: targetIndex >= 0 ? state.modules[targetIndex].id : null });
    return targetIndex >= 0 ? state.modules[targetIndex].id : null;
  }

  function onAnswerChange(question: Question, value: string) {
    setAnswerBaselines((current) => current[question.id] ? current : { ...current, [question.id]: questionBaseline(question) });
    setAnswerDrafts((current) => ({ ...current, [question.id]: value }));
  }

  // Recovery banners (unknown outcomes, conflicts) sit above both tab panels, so they are visible and actionable on either tab:
  // nothing switches tabs when one appears (a forced switch would drop the keyboard focus).

  // 수정안 확인: the drawer hands a pending question edit to the content's own
  // list, where approve/reject and the conflict recovery already live.
  function openQuestionEdit(question: Question) {
    showReviewTab(false);
    setQaFilter("edits");
    setModuleLimit(Number.MAX_SAFE_INTEGER);
    if (question.moduleId) chooseProgram(question.moduleId); else setSelectedProgram(null);
    setReviewFocusRequest({ kind: "question", moduleId: question.moduleId || null });
  }

  useEffect(() => {
    if (!reviewFocusRequest || state.kind !== "ready" || state.eventId !== eventId) return;
    // A shortcut that opened the drawer lands on its first matching item;
    // otherwise (수정안 확인) it lands on the row inside the content's list.
    const drawerRow = drawerOpenRef.current
      ? document.querySelector<HTMLElement>(`li[id^="review-${reviewFocusRequest.kind}-"]`)
      : null;
    const scope = reviewFocusRequest.moduleId
      ? document.getElementById(`module-title-${reviewFocusRequest.moduleId}`)?.closest("li")
      : null;
    const row = drawerRow ?? scope?.querySelector<HTMLElement>(`li[id^="moderation-${reviewFocusRequest.kind}-"]`);
    const target = row ?? document.getElementById(drawerOpenRef.current ? "review-drawer-status" : "moderation-status");
    if (target) {
      revealDetailsFor(target);
      target.scrollIntoView({ block: "nearest" });
      // The drawer shell focuses its own first control as it mounts; landing
      // on the first matching item waits one frame so that never wins.
      if (drawerRow) window.requestAnimationFrame(() => target.focus({ preventScroll: true }));
      else target.focus({ preventScroll: true });
    }
    setReviewFocusRequest(null);
  }, [reviewFocusRequest, state, moduleLimit, eventId]);

  useEffect(() => {
    if (state.kind !== "ready" || state.eventId !== eventId || !state.canManage || handoffAppliedRef.current === eventId) return;
    const url = new URL(window.location.href);
    const handoff = readParticipationHandoff(url.searchParams);
    if (!handoff) return;
    handoffAppliedRef.current = eventId;
    // 현장 모드 is parked (2026-12-01): every handoff returns to the event overview, named like its menu item.
    const returnTo = { label: "행사 홈으로", href: `/console/events/${encodeURIComponent(eventId)}` };
    ["review", "module", "status", "from"].forEach(key => url.searchParams.delete(key));
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    if (handoff.kind === "invalid") {
      setHandoffReturn({ ...returnTo, moduleId: null });
      setHandoffNotice("요청한 작업을 확인하지 못했습니다. 목록에서 콘텐츠나 검토 항목을 선택하세요.");
      return;
    }
    if (handoff.kind === "review") {
      const moduleId = runReviewShortcut(handoff.target) ?? null;
      setHandoffReturn({ ...returnTo, moduleId });
      setHandoffNotice(moduleId ? "선택한 참여 응답으로 이동했습니다. 확인 후 원래 업무 화면으로 돌아갈 수 있습니다." : "이 검토 조건에 맞는 항목이 없습니다. 최신 목록에서 확인할 항목을 선택하세요.");
    } else if (handoff.kind === "module") {
      const at = state.modules.findIndex(module => module.id === handoff.id);
      if (at < 0) { setHandoffReturn({ ...returnTo, moduleId: null }); setHandoffNotice("요청한 참여 프로그램을 찾을 수 없습니다. 최신 목록에서 다시 선택하세요."); return; }
      setProgramQuery(""); setProgramStatusFilter("");
      setModuleLimit(Number.MAX_SAFE_INTEGER);
      chooseProgram(handoff.id);
      handoffFocusRef.current = handoff.id;
      setHandoffReturn({ ...returnTo, moduleId: handoff.id });
      setHandoffNotice("선택한 콘텐츠의 진행·응답 관리를 열었습니다.");
    } else {
      setProgramQuery(""); setProgramStatusFilter(handoff.status);
      setHandoffReturn({ ...returnTo, moduleId: null });
      setHandoffNotice("선택한 진행 상태의 콘텐츠를 표시했습니다.");
      window.requestAnimationFrame(() => document.querySelector<HTMLElement>('[aria-label="진행 상태별 보기"] button[aria-pressed="true"]')?.focus());
    }
    // The accepted event snapshot owns this one-time navigation intent.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, eventId]);

  useEffect(() => {
    const id = handoffFocusRef.current;
    if (!id || state.kind !== "ready" || state.eventId !== eventId) return;
    const heading = document.getElementById(`module-title-${id}`);
    // The card's fold line is not drawn any more: land on the opened program's own title.
    if (!heading?.getClientRects().length) return;
    handoffFocusRef.current = null;
    heading.scrollIntoView({ block: "nearest" });
    heading.focus({ preventScroll: true });
  }, [state, moduleLimit, eventId, handoffReturn, selectedProgram]);

  function moduleInitialDraft(module: Module): ModuleDraft {
    return {
      id: module.id,
      type: module.type,
      title: module.title === "제목 없는 프로그램" ? "" : module.title,
      optionsText: module.options.join("\n"),
      resultsAfterClose: module.resultsAfterClose,
      pollStyle: module.pollStyle,
      quizKind: module.quizKind,
      choiceOptions: module.quizKind === "choice" && module.options.length >= CHOICE_MIN ? module.options : ["", ""],
      correctIndex: module.quizKind === "choice" ? Math.max(0, module.options.indexOf(module.answer)) : 0,
      answers: quizAnswerList(module).length ? quizAnswerList(module) : [""],
      questionsText: module.questions.join("\n"),
      entryMode: module.entryMode === "ENTRY",
    };
  }

  // Cross-route guard predicates: actual diffs plus retained idempotent
  // keys (an ambiguous outcome whose same-request retry is still available).
  // Pristine dialogs and clean saves register nothing: the baseline compare
  // is false on open, and success paths delete their keys.
  const dialogBaseline = state.kind === "ready" && dialogOpen
    ? (() => {
        const editing = draft.id ? state.modules.find((module) => module.id === draft.id) ?? null : null;
        return editing ? moduleInitialDraft(editing) : createDraft(draft.type);
      })()
    : null;
  const dialogDirty = dialogBaseline !== null && JSON.stringify(draft) !== JSON.stringify(dialogBaseline);
  const answerDirty = state.kind === "ready" && Object.entries(answerDrafts).some(([id, value]) => {
    const question = state.questions.find((item) => item.id === id);
    return value !== (answerBaselines[id]?.answer ?? question?.answer ?? "");
  });
  const pendingRetry = pendingCommandsRef.current.size > 0;
  const rejectDirty = state.kind === "ready" && Object.entries(rejectDrafts).some(([editId, value]) =>
    value.trim() !== "" && state.questions.some((question) => question.pendingEdit?.id === editId));
  useConsoleDraftGuard(dialogDirty || answerDirty || rejectDirty || pendingRetry || questionConflict !== null, "작성 중인 콘텐츠 내용이 있습니다.");

  // `background` is the running-program reread: it never replaces the screen with a failure (an ended
  // session is still the shell's to handle), is dropped when a newer read or any write started
  // meanwhile, and leaves the 질문·사진·글 rows where they are.
  async function load(silent = false, background = false) {
    const requestEventId = eventId;
    const stamp = background ? loadSeqRef.current : ++loadSeqRef.current;
    if (!silent) setState({ kind: "loading" });
    try {
      const [meRes, bootRes] = await Promise.all([
        consoleFetch("/api/auth/me", { cache: "no-store" }),
        consoleFetch(`/api/events/${encodeURIComponent(eventId)}/bootstrap`, { cache: "no-store" }),
      ]);
      if (activeProgramEventRef.current !== requestEventId) return false;
      if (background && (!meRes.ok || !bootRes.ok)) return false;
      if (meRes.status === 401 || bootRes.status === 401) {
        if (silent && pendingOperationRef.current) { setOperationError("최신 콘텐츠를 불러오지 못했습니다. 현재 계정과 행사 권한을 확인하세요."); return false; }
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
      const bootstrap = boot?.state;
      if (activeProgramEventRef.current !== requestEventId) return false;
      if (background && (!me?.user || !bootstrap)) return false;
      if (!meRes.ok || !bootRes.ok || !me?.user || !bootstrap) {
        if (silent && pendingOperationRef.current) { setOperationError("최신 콘텐츠를 불러오지 못했습니다. 잠시 후 다시 확인하세요."); return false; }
        setState({ kind: "failed", message: "참여 프로그램 정보를 불러오지 못했습니다." });
        return false;
      }
      const role = typeof me.user.role === "string" ? me.user.role : "";
      const myId = typeof me.user.id === "string" ? me.user.id : "";
      // Retain the raw membership grant: omitted write means full access,
      // [] means read-only. Never default a missing grant to [] here; the
      // capability helper owns that distinction.
      const memberships: Array<{ accountId: string; eventId: string; write?: unknown }> = Array.isArray(bootstrap.memberships)
        ? bootstrap.memberships.flatMap((item) => {
            const membership = asRecord(item);
            if (!membership || typeof membership.accountId !== "string" || typeof membership.eventId !== "string") return [];
            return [{ accountId: membership.accountId, eventId: membership.eventId, write: membership.write }];
          })
        : [];
      const canManage =
        role === "AGENCY" ||
        (role === "MANAGER" &&
          memberships.some((membership) => membership.accountId === myId && membership.eventId === eventId));
      // Programs-scoped write gate (server/event-permissions.js authority).
      // Unknown membership shapes are accepted by the helper; a thrown
      // helper never blocks reads.
      let canWritePrograms = canManage;
      try {
        canWritePrograms = canWriteEvent({ role, userId: myId, memberships, eventId }, "module.save");
      } catch {
        canWritePrograms = canManage;
      }
      const event = Array.isArray(bootstrap.events)
        ? bootstrap.events.flatMap((item) => {
            const record = asRecord(item);
            return record && record.id === eventId ? [record] : [];
          })[0]
        : undefined;
      // The same gate 현장 모드 uses for the venue screen; a helper that throws never opens a write.
      let canDisplay = false;
      try {
        canDisplay = canWriteEvent({ role, userId: myId, memberships, eventId }, "display.set");
      } catch {
        canDisplay = false;
      }
      // The row's primary button promises a run on the draws stage: only offer it to someone whose draw.run the server will accept (a helper that throws never opens a write).
      let canRunDraws = false;
      try {
        canRunDraws = canWriteEvent({ role, userId: myId, memberships, eventId }, "draw.run");
      } catch {
        canRunDraws = false;
      }
      const workspace = asRecord(bootstrap.workspaces?.[eventId]);
      if (!event || !workspace) {
        if (background) return false;
        if (silent && pendingOperationRef.current) { setOperationError("최신 콘텐츠를 불러오지 못했습니다. 행사 접근 권한을 확인하세요."); return false; }
        setState({ kind: "failed", message: "행사를 찾을 수 없습니다.", reason: "notFound" });
        return false;
      }
      const clientName = Array.isArray(bootstrap.clients)
        ? bootstrap.clients
            .map(asRecord)
            .find((client) => client?.id === event.clientId)?.name
        : "";
      const venue = asRecord(workspace.venue);
      const modules = Array.isArray(workspace.modules)
        ? workspace.modules.flatMap((value) => {
            const parsed = parseModule(value);
            return parsed ? [parsed] : [];
          })
        : [];
      const responses: Response[] = Array.isArray(workspace.responses)
        ? workspace.responses.flatMap((value) => {
            const item = asRecord(value);
            if (!item || typeof item.id !== "string" || typeof item.moduleId !== "string") return [];
            // Aggregate-only projection: option tallies and survey averages are
            // computed from these already-loaded answers/ratings. Participant
            // identities are never rendered (no per-person rows, no ids).
            const ratings = asRecord(item.ratings) ?? {};
            return [{ id: item.id, moduleId: item.moduleId, answer: text(item.answer), ratings, manualGrade: item.manualGrade === "CORRECT" || item.manualGrade === "INCORRECT" ? item.manualGrade : null, autoGrade: typeof item.autoGrade === "boolean" ? item.autoGrade : null, gradeVersion: Number.isSafeInteger(item.gradeVersion) ? Number(item.gradeVersion) : 0 }];
          })
        : [];
      const questions: Question[] = Array.isArray(workspace.questions)
        ? workspace.questions.flatMap((value) => {
            const item = asRecord(value);
            if (!item || typeof item.id !== "string") return [];
            return [{
              id: item.id,
              moduleId: text(item.moduleId),
              name: text(item.name, "이름 미등록"),
              text: text(item.text),
              answer: text(item.answer),
              approved: item.approved === true,
              likes: Array.isArray(item.likes) ? item.likes.length : 0,
              pendingEdit: (() => {
                const edit = asRecord(item.pendingEdit);
                return edit && typeof edit.id === "string" && typeof edit.text === "string"
                  ? { id: edit.id, text: edit.text } : null;
              })(),
            }];
          })
        : [];
      const photos: Photo[] = Array.isArray(workspace.photos)
        ? workspace.photos.flatMap((value) => {
            const item = asRecord(value);
            if (!item || typeof item.id !== "string") return [];
            const image = asRecord(item.image);
            return [{
              id: item.id,
              caption: text(item.caption),
              status: text(item.status, "PENDING"),
              at: text(item.at),
              name: text(item.name, "이름 미등록"),
              fileId: image ? text(image.fileId) : "",
              fileName: image ? text(image.name, "photo") : "photo",
            }];
          })
        : [];
      const posts: Post[] = Array.isArray(workspace.posts)
        ? workspace.posts.flatMap((value) => {
            const item = asRecord(value);
            if (!item || typeof item.id !== "string") return [];
            return [{
              id: item.id,
              body: text(item.body),
              status: text(item.status, "PENDING"),
              at: text(item.at),
              name: text(item.name, "이름 미등록"),
            }];
          })
        : [];
      // Dropped, not failed: the operator started something while this read was on its way.
      if (background && (loadSeqRef.current !== stamp || liveHoldRef.current)) return true;
      loadedProgramEventRef.current = requestEventId;
      const next: WorkspaceState = {
        kind: "ready",
        eventId: requestEventId,
        closeSnapshot: readCloseSnapshot(event, workspace),
        eventName: text(event.name, eventId),
        eventMeta: formatConsoleEventMeta({
          clientName: text(clientName),
          date: text(event.date),
          start: text(event.start),
          end: text(event.end),
          venue: text(venue?.name),
        }),
        archived: text(event.stage).toUpperCase() === "ARCHIVED",
        stage: text(event.stage).toUpperCase(),
        features: Array.isArray(event.features)
          ? event.features.filter((feature): feature is string => typeof feature === "string")
          : [],
        canManage,
        canWritePrograms,
        canDisplay: canDisplay && text(event.stage).toUpperCase() !== "ARCHIVED",
        canRunDraws: canRunDraws && text(event.stage).toUpperCase() !== "ARCHIVED",
        screen: screenReadRef.current = parseProgramScreen(event, workspace),
        modules,
        responses,
        quizRanking: parseQuizRanking(workspace.quizRanking),
        questions,
        photos,
        posts,
        drawEvents: drawEventsSnapshot(workspace, event.features),
        quizLive: parseQuizLive(workspace.quizLive),
        quizConfig: parseQuizConfig(workspace.quizConfig),
        quizSets: parseQuizSets(workspace.quizSets),
        drawEntries: parseDrawEntries(workspace),
      };
      // New 질문·사진·글 arrive at the top of their lists: showing them unasked would slide another
      // row under a one-press 승인. They are only counted until the operator rereads.
      const shown = stateRef.current;
      if (background && shown.kind === "ready") {
        const unseen = (fresh: Array<{ id: string }>, seen: Array<{ id: string }>) => fresh.filter((item) => !seen.some((other) => other.id === item.id)).length;
        setHeldNew(unseen(questions, shown.questions) + unseen(photos, shown.photos) + unseen(posts, shown.posts));
        setState({ ...next, questions: shown.questions, photos: shown.photos, posts: shown.posts });
      } else {
        setHeldNew(0);
        setLiveStale(false);
        setState(next);
      }
      return true;
    } catch {
      if (activeProgramEventRef.current !== requestEventId || background) return false;
      if (silent && pendingOperationRef.current) { setOperationError("최신 콘텐츠를 불러오지 못했습니다. 연결을 확인한 뒤 다시 시도하세요."); return false; }
      setState({ kind: "failed", message: "연결하지 못했습니다. 다시 시도하세요." });
      return false;
    }
  }

  useEffect(() => {
    handoffAppliedRef.current = null;
    handoffFocusRef.current = null;
    setReviewFocusRequest(null);
    setSelectedProgram(null);
    setProgramParam(null);
    setScreenPending(null);
    setHandoffNotice(null);
    setHandoffReturn(null);
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId]);

  useEffect(() => {
    if (hadOtherOperationRef.current && !otherOperationReceipt && !pendingOperation) {
      setRefreshingOperation(true);
      const previousEvent = eventId;
      void load(true).finally(() => { if (activeProgramEventRef.current === previousEvent) setRefreshingOperation(false); });
    }
    hadOtherOperationRef.current = otherOperationReceipt;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [otherOperationReceipt, pendingOperation]);

  const hadOtherQuestionReceipt = useRef(false);
  useEffect(() => {
    const other = otherQuestionReceipt || otherEditReceipt;
    if (hadOtherQuestionReceipt.current && !other && !questionManageRetryRef.current && !questionEditRetryRef.current && !questionRejectRetryRef.current) void load(true);
    hadOtherQuestionReceipt.current = other && !sendingRef.current;
    // A shared, status-only confirmation does not return the question body.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId, otherQuestionReceipt, otherEditReceipt]);
  const hadOtherModuleReceipt = useRef(false);
  useEffect(() => {
    if (hadOtherModuleReceipt.current && !otherModuleReceipt && !moduleSaveRetryRef.current) void load(true);
    hadOtherModuleReceipt.current = otherModuleReceipt && !sendingRef.current;
    // The shared confirmation reports commitment, not saved module details.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId, otherModuleReceipt]);

  // 화면 위 「사용함/사용안함」 스위치가 기능을 바꾸면 이 화면의 기능 상태도 다시 읽는다. 다시 읽지 않으면 켠 기능을 꺼진 것으로 막는다.
  useEffect(() => {
    const refresh = () => { void load(true); };
    window.addEventListener(FEATURES_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(FEATURES_CHANGED_EVENT, refresh);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId]);
  // Shared freshness: safe silent lists only. Drafts (module dialog, Q&A
  // answers, pending idempotent keys, in-flight writes) must never be
  // blindly reloaded, so the shared signal only refreshes a clean screen.
  useEffect(() => {
    return subscribeConsoleFreshness(() => {
      if (dialogDirty || answerDirty || pendingRetry || busy !== null || sendingRef.current) return;
      void load(true);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId, dialogDirty, answerDirty, pendingRetry, busy]);

  // Rows must not move under an open question, a draft or an unfinished write.
  liveHoldRef.current = busy !== null || dialogOpen || quizBulkOpen || templateOpen || statusPending !== null || revealPendingId !== null
    || screenPending !== null || drawPending !== null || publishPending !== null || photoPending !== null || postPending !== null
    || dialogDirty || answerDirty || rejectDirty || pendingRetry || questionConflict !== null
    || pendingOperation !== null || otherOperationReceipt || refreshingOperation;
  useLiveReload(eventId, () => load(true, true), { held: () => liveHoldRef.current || sendingRef.current });
  useEffect(() => {
    if (state.kind !== "ready" || selectedProgram !== null || programQuery || programStatusFilter) return;
    const fromAddress = readProgramParam();
    if (fromAddress && (state.modules.some(module => module.id === fromAddress) || state.drawEvents.events.some(event => event.key === fromAddress))) {
      // Only a program beyond the first page needs the list opened up; the page order is running, preparing, ended.
      const place = inRunningOrder(state.modules).findIndex(module => module.id === fromAddress);
      if (place >= moduleLimit) setModuleLimit(Number.MAX_SAFE_INTEGER);
      setSelectedProgram(fromAddress); setProgramParam(fromAddress); return;
    }
    const first = state.modules.find(module => module.status === "OPEN") ?? state.modules.find(module => module.status === "DRAFT") ?? state.modules[0];
    if (first) setSelectedProgram(first.id);
    else if (state.drawEvents.events[0]) setSelectedProgram(state.drawEvents.events[0].key);
  }, [state, selectedProgram, programQuery, programStatusFilter]);
  const liveRunning = state.kind === "ready" && state.modules.some((module) => module.status === "OPEN");
  stateRef.current = state;
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    if (!liveRunning) { setLiveStale(false); return; }
    let stopped = false;
    let failures = 0;
    let timer = 0;
    const tick = async () => {
      if (document.visibilityState === "visible" && !liveHoldRef.current && !sendingRef.current) {
        const read = await loadRef.current(true, true);
        if (stopped) return;
        failures = read ? 0 : failures + 1;
        setLiveStale(failures >= 3);
      }
      // One read at a time: the next wait starts after this one answered.
      if (!stopped) timer = window.setTimeout(tick, LIVE_REFRESH_MS);
    };
    timer = window.setTimeout(tick, LIVE_REFRESH_MS);
    return () => { stopped = true; window.clearTimeout(timer); };
  }, [liveRunning, eventId]);

  // After a create reveal or a 더 보기 expansion, focus the destination card
  // heading. The row heading itself is focusable (tabIndex -1), so no extra
  // live-region announcement is added.
  useEffect(() => {
    if (state.kind !== "ready") return;
    const created = createdFocusRef.current;
    if (created !== null) {
      const target = created === "__latest__"
        ? state.modules[state.modules.length - 1] ?? null
        : state.modules.find((module) => module.id === created) ?? null;
      if (!target) return;
      if (selectedProgram !== target.id) { chooseProgram(target.id); return; }
      createdFocusRef.current = null;
      if (drawerOpenRef.current) showReviewTab(false);
      const heading = document.getElementById(`module-title-${target.id}`);
      heading?.scrollIntoView({ block: "nearest" });
      heading?.focus({ preventScroll: true });
      return;
    }
    if (programRevealRef.current !== null) {
      const index = programRevealRef.current;
      programRevealRef.current = null;
      const target = visibleModulesRef.current[index] ?? null;
      if (!target) return;
      if (drawerOpenRef.current) showReviewTab(false);
      // 새로 펼친 프로그램의 카드 제목은 선택되지 않았으면 hidden 항목 안이라 포커스가 닿지 않는다.
      // 보이는 선택 목록의 같은 행을 우선하고, 카드가 보이는 경우(선택됨)에만 제목을 쓴다.
      const choice = document.getElementById(`program-choice-${target.id}`);
      const heading = document.getElementById(`module-title-${target.id}`);
      const destination = choice && choice.getClientRects().length ? choice : heading && heading.getClientRects().length ? heading : null;
      destination?.scrollIntoView({ block: "nearest" });
      destination?.focus({ preventScroll: true });
    }
    // Moderation follow-through: runs only when a request was scheduled
    // after a confirmed success (the ref stays null while a write is
    // in-flight or failed, so initiating setBusy can never steal focus).
    // Lands on the next visible row of the same list, else always falls
    // back to the moderation status line.
    if (moderationFocusRef.current !== null) {
      const request = moderationFocusRef.current;
      moderationFocusRef.current = null;
      const prefix = request.scope === "drawer" ? "review" : "moderation";
      const row = request.id ? document.getElementById(`${prefix}-${request.kind}-${request.id}`) : null;
      if (row) {
        revealDetailsFor(row);
        row.scrollIntoView({ block: "nearest" });
        row.focus({ preventScroll: true });
        return;
      }
      const status = document.getElementById(request.scope === "drawer" ? "review-drawer-status" : "moderation-status");
      status?.scrollIntoView({ block: "nearest" });
      (status as HTMLElement | null)?.focus?.({ preventScroll: true });
    }
  }, [state, moduleLimit, selectedProgram]);

  async function postCommand(command: string, payload: Record<string, unknown>, wasUnconfirmed = false): Promise<Record<string, unknown>> {
    if (sendingRef.current) throw new Error("이전 요청을 확인하고 있습니다. 잠시 기다려주세요.");
    const held = pendingOperationRef.current;
    if (held && (held.command !== command || JSON.stringify(held.payload) !== JSON.stringify(payload))) throw new Error("이전 작업의 처리 결과를 먼저 확인하세요.");
    sendingRef.current = true;
    loadSeqRef.current += 1;
    const attempt = JSON.stringify([eventId, command, payload]);
    const previous = pendingCommandsRef.current.get(attempt) ?? (held?.command === command && JSON.stringify(held.payload) === JSON.stringify(payload) ? held.commandId : undefined);
    const commandId = previous ?? randomCommandId();
    pendingCommandsRef.current.set(attempt, commandId);
    const focusOrigin = document.activeElement;
    const rememberOperation = () => {
      if (!Object.hasOwn(PROGRAM_OPERATION_LABELS, command) || activeProgramEventRef.current !== eventId) return;
      if (!pendingOperationRef.current) operationFocusOriginRef.current = focusOrigin;
      const frozen: ProgramOperationAttempt = { eventId, command, payload: JSON.parse(JSON.stringify(payload)) as Record<string, unknown>, commandId };
      pendingOperationRef.current = frozen; setPendingOperation(frozen);
      setOperationError("처리 결과를 확인하지 못했습니다. 서버에서 확인하거나 원래 요청을 다시 시도하세요.");
    };
    try {
      const response = await consoleFetch(`/api/events/${encodeURIComponent(eventId)}/commands`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ commandId, command, payload }),
      }).catch((error: unknown) => {
        if (isOrganizationContextBlock(error) && !previous && !wasUnconfirmed) {
          pendingCommandsRef.current.delete(attempt);
          throw new Error("현재 조직을 확인한 뒤 다시 시도하세요.");
        }
        rememberOperation();
        throw new Error("응답을 확인하지 못했습니다. 같은 내용으로 다시 시도하세요.");
      });
      const data = (await response.json().catch(() => null)) as {
        error?: unknown;
        field?: unknown;
      } & Record<string, unknown> | null;
      if (!response.ok) {
        // This guard executes after the locked receipt lookup, including on a
        // retry after response loss. Other 409s/403s remain uncertain there.
        if (command === "question.manage" && response.status === 409 && data?.code === "QUESTION_MANAGEMENT_CHANGED") {
          pendingCommandsRef.current.delete(attempt);
          abandonOperatorAttempt(commandId);
          forgetOperatorReceipt(commandId);
          throw new CommandFailure({ message: "질문 또는 답변이 변경되었습니다.", field: "expectedQuestion", code: "QUESTION_MANAGEMENT_CHANGED" });
        }
        const uncertain = Boolean(previous) || wasUnconfirmed || response.status >= 500 || [408, 425, 429].includes(response.status);
        if (!uncertain) pendingCommandsRef.current.delete(attempt);
        else rememberOperation();
        throw new CommandFailure({
          message: uncertain ? "응답을 확인하지 못했습니다. 같은 내용으로 다시 시도하세요." : typeof data?.error === "string" ? data.error : "요청을 처리하지 못했습니다.",
          field: typeof data?.field === "string" ? data.field : null,
          statusCode: response.status,
        });
      }
      if (!data || Array.isArray(data)) { rememberOperation(); throw new Error("응답을 확인하지 못했습니다. 같은 내용으로 다시 시도하세요."); }
      // display.set carries no id: it is confirmed by the output it set, as 현장 모드 does.
      if (Object.hasOwn(PROGRAM_OPERATION_LABELS, command) && !(command === "display.set"
        ? confirmsOperationsCommand(command, payload, data) : confirmsProgramOperation(command, commandId, payload, data))) {
        rememberOperation(); throw new Error("요청 결과를 확인하지 못했습니다. 같은 요청으로 다시 확인하세요.");
      }
      if (command === "module.save" && !confirmsModuleSave(payload, data)) throw new Error("콘텐츠 저장 결과를 확인하지 못했습니다. 같은 요청으로 다시 확인하세요.");
      if (command === "question.manage" && !confirmsQuestionManagement(payload, data)) throw new Error("질문 처리 결과를 확인하지 못했습니다. 같은 요청으로 다시 확인하세요.");
      if (command === "response.grade" && (data.responseId !== payload.responseId || !Number.isSafeInteger(data.gradeVersion) || Number(data.gradeVersion) <= Number(payload.expectedGradeVersion))) throw new Error("채점 결과를 확인하지 못했습니다. 같은 요청으로 다시 확인하세요.");
      if (command === "question.edit.approve") {
        const result = asRecord(data.question);
        if (!result || result.id !== payload.id || result.text !== payload.expectedNewText || result.approved !== true || result.pendingEdit) {
          throw new Error("수정안 승인 결과를 확인하지 못했습니다. 같은 요청으로 다시 확인하세요.");
        }
      }
      if (command === "question.edit.reject") {
        const result = asRecord(data.question);
        const rejection = asRecord(result?.editRejection);
        if (!result || result.id !== payload.id || result.text !== payload.expectedText || result.answer !== payload.expectedAnswer ||
            result.approved !== true || result.pendingEdit || !rejection || rejection.id !== payload.expectedEditId ||
            rejection.text !== payload.expectedNewText || rejection.reason !== payload.reason) {
          throw new Error("수정안 반려 결과를 확인하지 못했습니다. 같은 요청으로 다시 확인하세요.");
        }
      }
      pendingCommandsRef.current.delete(attempt);
      if (["module.save", "question.manage", "question.edit.approve", "question.edit.reject", "response.grade"].includes(command) || Object.hasOwn(PROGRAM_OPERATION_LABELS, command)) {
        acknowledgeOperatorReceipt(commandId);
        forgetOperatorReceipt(commandId);
      }
      return data;
    } finally {
      sendingRef.current = false;
    }
  }

  async function recoverProgramOperation(retry: boolean) {
    const attempt = pendingOperationRef.current;
    if (!attempt || attempt.eventId !== eventId || checkingOperation || busy !== null || sendingRef.current || operatorContext.changed) return;
    if (retry && (state.kind !== "ready" || state.archived || !state.canWritePrograms)) {
      setOperationError("현재 권한이나 행사 상태에서는 같은 요청을 다시 보낼 수 없습니다. 서버 처리 확인을 이용하세요."); return;
    }
    const focusOrigin = document.activeElement;
    const refocus = () => window.requestAnimationFrame(() => {
      const active = document.activeElement;
      if (active && active !== document.body && active !== focusOrigin && active.isConnected) return;
      const heading = document.getElementById("program-operation-recovery-heading");
      heading?.scrollIntoView({ block: "center", behavior: "instant" as ScrollBehavior }); heading?.focus({ preventScroll: true });
    });
    setCheckingOperation(true); setOperationError(null);
    try {
      if (retry) await postCommand(attempt.command, attempt.payload, true);
      else {
        const response = await consoleFetch(`/api/events/${encodeURIComponent(eventId)}/command-receipts/${encodeURIComponent(attempt.commandId)}`, { cache: "no-store" });
        const result = asRecord(await response.json().catch(() => null));
        if (activeProgramEventRef.current !== attempt.eventId) return;
        if (!(response.ok && result?.status === "APPLIED" && result.command === attempt.command)) {
          setOperationError(response.ok && result?.status === "UNCONFIRMED"
            ? "아직 처리 여부를 확인할 수 없습니다. 요청이 처리 중이거나 도착하지 않았을 수 있습니다."
            : "처리 결과를 확인하지 못했습니다. 연결과 현재 행사 접근 권한을 확인하세요.");
          refocus(); return;
        }
      }
      if (activeProgramEventRef.current !== attempt.eventId || !await load(true)) return;
      pendingCommandsRef.current.delete(JSON.stringify([attempt.eventId, attempt.command, attempt.payload]));
      acknowledgeOperatorReceipt(attempt.commandId); forgetOperatorReceipt(attempt.commandId);
      pendingOperationRef.current = null; setPendingOperation(null); setOperationError(null); setAbandonOperation(false);
      setFailure(null); setDrawFailure(null);
      setNotice("서버에 반영된 것을 확인하고 최신 콘텐츠 결과를 불러왔습니다.");
    } catch {
      if (activeProgramEventRef.current === attempt.eventId) { setOperationError("이전 요청의 처리 여부를 확인하지 못했습니다. 잠시 후 다시 확인하세요."); refocus(); }
    } finally { if (activeProgramEventRef.current === attempt.eventId) setCheckingOperation(false); }
  }

  async function submitGrade(payload: GradePayload, unconfirmed: boolean): Promise<GradeResult> {
    if (writeLocked || sendingRef.current) return { ok: false, message: "이전 작업을 마친 뒤 다시 시도하세요." };
    const held = gradeRetryRef.current;
    if (held && JSON.stringify(held) !== JSON.stringify(payload)) return { ok: false, message: "미확인 채점을 먼저 확인하세요." };
    setBusy(`grade:${payload.responseId}`);
    try {
      await postCommand("response.grade", payload, unconfirmed || Boolean(held));
      gradeRetryRef.current = null; setGradeRetry(null); setNotice("채점을 저장했습니다.");
      await load(true);
      return { ok: true };
    } catch (error) {
      const uncertain = pendingCommandsRef.current.has(JSON.stringify([eventId, "response.grade", payload]));
      if (uncertain) { gradeRetryRef.current = payload; setGradeRetry(payload); }
      return { ok: false, uncertain, message: error instanceof Error ? error.message : "채점을 저장하지 못했습니다." };
    } finally { setBusy(null); }
  }

  // 프로그램 만들기 → template: the existing create dialog with the type preselected.
  function openCreateOfType(type: string) {
    if (writeLocked || moduleSaveRetryRef.current || otherModuleReceipt) return;
    dialogUnresolvedRef.current = false;
    setTemplateOpen(false);
    // 퀴즈는 문제를 한 번에 여러 개 만드는 큰 창으로 연다. 고치기는 아래 한 문제 창 그대로.
    if (type === "quiz") { setQuizBulkOpen(true); return; }
    setDraft(createDraft(type));
    setDialogFailure(null);
    setDialogFieldError(null);
    setDialogOpen(true);
  }

  // 이벤트 만들기 화면(programs?new=1)이 고른 종류를 `?create=`로 넘긴다: 기존 만들기 대화상자를 그 종류로 열고 주소에서 지운다.
  const createHandoffRef = useRef(false);
  useEffect(() => {
    if (createHandoffRef.current || state.kind !== "ready" || !state.canManage) return;
    const wanted = new URLSearchParams(window.location.search).get("create");
    if (!wanted) return;
    createHandoffRef.current = true;
    const url = new URL(window.location.href);
    url.searchParams.delete("create");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    if (MODULE_TYPES.some((type) => type.id === wanted)) openCreateOfType(wanted);
  });

  // 만들기 창의 주 버튼: 대형 화면을 쓸 수 있으면 투표·퀴즈(묶음 없을 때)·간단 추첨·Q&A·만족도는 라이브 이벤트 현황의 실행 팝업으로, 그 밖(사진·게시판)은 만들고 바로 시작.
  function createFollowUpFor(type: string): CreateFollowUp {
    if (state.kind === "ready" && state.canDisplay && state.screen.screenOn && (type === "poll" || type === "draw" || type === "qa" || type === "survey" || (type === "quiz" && !state.quizSets.length))) return "live";
    return "start";
  }

  // 퀴즈 여러 문제 한 번에 만들기: 명령 하나(quiz.bulk.save)가 전부 만들거나 하나도 만들지 않는다. 결과를 모르면 창을 닫고 「콘텐츠 처리 확인」에서 같은 요청을 확인한다.
  async function saveQuizBulk(payload: QuizBulkPayload): Promise<QuizBulkResult> {
    if (writeLocked || sendingRef.current) return { ok: false, message: "이전 작업을 마친 뒤 다시 시도하세요.", field: null };
    try {
      const receipt = await postCommand("quiz.bulk.save", payload as unknown as Record<string, unknown>);
      const made = Array.isArray(receipt.modules) ? receipt.modules.length : payload.questions.length;
      const set = asRecord(receipt.quizSet);
      setQuizBulkOpen(false);
      setFailure(null);
      setNotice(set && typeof set.title === "string"
        ? `퀴즈 ${made}문제를 만들고 ‘${set.title}’ 묶음으로 묶었습니다. 라이브 이벤트에서 이 순서로 진행합니다.`
        : `퀴즈 ${made}문제를 만들었습니다. 목록 맨 아래에서 확인하세요.`);
      await load(true);
      setModuleLimit(Number.MAX_SAFE_INTEGER);
      setProgramQuery(""); setProgramStatusFilter("");
      return { ok: true };
    } catch (error) {
      if (pendingOperationRef.current?.command === "quiz.bulk.save") { setQuizBulkOpen(false); return { ok: true }; }
      return { ok: false, message: error instanceof Error ? error.message : "저장하지 못했습니다.", field: error instanceof CommandFailure ? error.field : null };
    }
  }

  function openEdit(module: Module) {
    if (writeLocked || moduleSaveRetryRef.current || otherModuleReceipt) return;
    dialogUnresolvedRef.current = false;
    setDraft(moduleInitialDraft(module));
    setDialogFailure(null);
    setDialogFieldError(null);
    setDialogOpen(true);
  }

  // Shared dismissal gate for the dialog's Escape, backdrop and Cancel
  // paths, mirroring CreateEventDialog: in-flight writes block on the sync
  // ref (state flips only on re-render), an unresolved save warns that it
  // may already have applied, edited drafts confirm, pristine dialogs close
  // without a confirm.
  function confirmDialogClose(): boolean {
    if (sendingRef.current || dialogBusy) return false;
    if (dialogUnresolvedRef.current) {
      return window.confirm("콘텐츠 저장 결과를 아직 확인하지 못했습니다. 이미 저장되었을 수 있습니다. 결과를 확인하지 않고 닫을까요?");
    }
    if (!dialogDirty) return true;
    return window.confirm("작성 중인 콘텐츠 내용이 있습니다. 닫을까요?");
  }

  async function saveModule(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (writeLocked || moduleSaveRetryRef.current || otherModuleReceipt) return;
    setDialogFailure(null);
    setDialogFieldError(null);
    // Pre-block instead of sending for a predictable 409: the server only
    // saves module types whose feature flag is on.
    if (!isTypeEnabled(draft.type)) {
      setDialogFieldError({ field: "type", message: "꺼져 있는 기능의 콘텐츠는 저장할 수 없습니다. 행사 설정에서 기능을 먼저 켜세요." });
      return;
    }
    const wasCreate = !draft.id;
    const payload: Record<string, unknown> = { type: draft.type, title: draft.title };
    if (draft.id) payload.id = draft.id;
    if (draft.type === "poll") {
      payload.options = draft.optionsText.split(/\r?\n/);
      payload.resultsAfterClose = draft.resultsAfterClose;
      payload.pollStyle = draft.pollStyle;
    }
    if (draft.type === "draw") payload.entryMode = draft.entryMode ? "ENTRY" : "PRESENT";
    if (draft.type === "quiz" && draft.quizKind === "choice") {
      // 객관식: 보기와 정답 보기. 서버가 보기 2~6개와 정답이 그 안에 있는지 다시 확인한다.
      const issue = choiceIssue(draft.choiceOptions, draft.correctIndex);
      if (issue) { setDialogFieldError({ field: "options", message: issue }); return; }
      payload.quizKind = "choice";
      payload.options = draft.choiceOptions.map((option) => option.trim()).filter(Boolean);
      payload.answer = draft.choiceOptions[draft.correctIndex].trim();
    } else if (draft.type === "quiz") {
      payload.quizKind = "text";
      payload.answers = draft.answers.map((answer) => answer.trim()).filter(Boolean);
    }
    if (draft.type === "survey") payload.questions = draft.questionsText.split(/\r?\n/);
    const after = wasCreate ? createFollowUpRef.current : null;
    createFollowUpRef.current = null;
    await submitModuleSave({ eventId, payload, commandId: "", wasCreate, ...(after ? { after } : {}) });
  }

  async function submitModuleSave(request: ModuleSaveAttempt) {
    if (request.eventId !== eventId || writeLocked || dialogBusy || checkingModuleSave) return;
    const held = moduleSaveRetryRef.current;
    if ((held && JSON.stringify(held.payload) !== JSON.stringify(request.payload)) || (!held && otherModuleReceipt)) return;
    setDialogBusy(true);
    setDialogFailure(null);
    setDialogFieldError(null);
    const { payload, wasCreate } = request;
    try {
      const receipt = await postCommand("module.save", payload, Boolean(held));
      if (activeQuestionEventRef.current !== request.eventId) return;
      moduleSaveRetryRef.current = null;
      setModuleSaveRetry(null);
      dialogUnresolvedRef.current = false;
      setDialogOpen(false);
      setNotice(`‘${String(payload.title ?? "")}’ 프로그램을 ${wasCreate ? "만들었습니다" : "저장했습니다"}.`);
      setFailure(null);
      const created = asRecord(receipt.module);
      const createdId = created && typeof created.id === "string" ? created.id : "";
      if (wasCreate && request.after === "live" && createdId && state.kind === "ready") {
        // 라이브 이벤트 현황이 이 카드의 「어느 화면에 띄울까요?」 팝업을 바로 연다(닫혀 있으면 「실행」이 먼저 연다).
        const item = payload.type === "quiz" ? "quizAll" : payload.type === "draw" ? `pick:${createdId}` : payload.type === "poll" ? `poll:${createdId}` : `${String(payload.type)}:${createdId}`;
        router.push(closeHref(`/console/events/${encodeURIComponent(eventId)}/live-board?item=${encodeURIComponent(item)}`));
        return;
      }
      if (wasCreate && request.after === "start" && createdId) {
        // 「만들고 바로 시작」: 목록의 「시작」과 같은 module.status 명령. 시작하면 참가자 화면에 공개된다(버튼 이름이 그 확인이다).
        try {
          await postCommand("module.status", { id: createdId, status: "OPEN" });
          setNotice(`‘${String(payload.title ?? "")}’ 프로그램을 만들고 시작했습니다. 참가자 화면에 공개되었습니다.`);
        } catch (error) {
          setFailure(`만들었지만 시작하지 못했습니다. ${error instanceof Error ? error.message : ""} 「시작」을 다시 눌러 주세요.`.trim());
        }
      }
      await load(true);
      if (wasCreate) {
        // The server appends new modules at the end, which would hide a 13th+
        // module behind 더 보기. Reveal the full list (ordering untouched;
        // edits keep their limit) and park a focus request so the
        // create→start workflow keeps its destination card heading.
        setModuleLimit(Number.MAX_SAFE_INTEGER);
        setProgramQuery(""); setProgramStatusFilter("");
        const saved = asRecord(receipt.module);
        createdFocusRef.current =
          saved && typeof saved.id === "string" && saved.id ? saved.id : "__latest__";
      }
    } catch (error) {
      if (activeQuestionEventRef.current !== request.eventId) return;
      const message = error instanceof Error ? error.message : "저장하지 못했습니다.";
      const field = error instanceof CommandFailure ? error.field : null;
      if (field) setDialogFieldError({ field, message });
      else setDialogFailure({ message, field });
      const commandId = pendingCommandsRef.current.get(JSON.stringify([eventId, "module.save", payload]));
      if (commandId) {
        const pending = { ...request, commandId };
        moduleSaveRetryRef.current = pending;
        setModuleSaveRetry(pending);
        dialogUnresolvedRef.current = true;
      } else dialogUnresolvedRef.current = false;
    } finally {
      setDialogBusy(false);
    }
  }

  async function checkModuleSave() {
    const attempt = moduleSaveRetryRef.current;
    if (!attempt || attempt.eventId !== eventId || checkingModuleSave || dialogBusy) return;
    setCheckingModuleSave(true);
    setDialogFailure(null);
    try {
      const response = await consoleFetch(`/api/events/${encodeURIComponent(eventId)}/command-receipts/${encodeURIComponent(attempt.commandId)}`, { cache: "no-store" });
      const data = await response.json().catch(() => null) as { status?: unknown; command?: unknown } | null;
      if (activeQuestionEventRef.current !== eventId) return;
      if (response.ok && data?.status === "APPLIED" && data.command === "module.save") {
        pendingCommandsRef.current.delete(JSON.stringify([eventId, "module.save", attempt.payload]));
        acknowledgeOperatorReceipt(attempt.commandId);
        forgetOperatorReceipt(attempt.commandId);
        moduleSaveRetryRef.current = null;
        setModuleSaveRetry(null);
        dialogUnresolvedRef.current = false;
        setDialogOpen(false);
        setModuleLimit(Number.MAX_SAFE_INTEGER);
        setNotice("콘텐츠 저장이 서버에 반영된 것을 확인했습니다. 최신 목록을 확인하세요.");
        await load(true);
      } else if (response.ok && data?.status === "UNCONFIRMED") setDialogFailure({ message: "아직 저장 여부를 확인할 수 없습니다. 잠시 후 다시 확인하세요.", field: null });
      else setDialogFailure({ message: response.status >= 500 || [425, 429].includes(response.status)
        ? "일시적으로 처리 결과를 확인하지 못했습니다. 잠시 후 다시 확인하세요."
        : "결과를 확인하지 못했습니다. 현재 계정과 행사 접근 권한을 확인하세요.", field: null });
    } catch { setDialogFailure({ message: "서버에 연결하지 못했습니다. 콘텐츠 요청은 다시 보내지 않았습니다.", field: null }); }
    finally { setCheckingModuleSave(false); }
  }

  function moduleSaveRecovery(): ReactNode {
    if (!moduleSaveRetry) return null;
    return <section className={styles.recovery} aria-labelledby="module-recovery-heading">
      <h2 className={styles.recoveryTitle} id="module-recovery-heading">콘텐츠 저장 확인 필요</h2>
      <p>서버 확인은 콘텐츠를 다시 만들지 않습니다.</p>
      {!dialogOpen && dialogFailure ? <p role="alert">{dialogFailure.message}</p> : null}
      <div className={styles.recoveryActions}>
        <ProductButton type="button" variant="secondary" disabled={dialogBusy || checkingModuleSave || abandonModuleConfirm} onClick={() => void checkModuleSave()}>서버 처리 확인</ProductButton>
        <ProductButton type="button" variant="secondary" disabled={dialogBusy || checkingModuleSave || abandonModuleConfirm || writeLocked} onClick={() => void submitModuleSave(moduleSaveRetry)}>같은 요청 다시 시도</ProductButton>
        <ProductButton type="button" variant="secondary" disabled={dialogBusy || checkingModuleSave || abandonModuleConfirm} onClick={() => setAbandonModuleConfirm(true)}>확인 전 그만두기</ProductButton>
      </div>
      {abandonModuleConfirm ? <ConsoleConfirm
        summary="이미 저장된 콘텐츠는 취소되지 않습니다. 입력 화면을 닫고 최신 목록을 확인할까요?"
        confirmLabel="확인 그만두기"
        onConfirm={() => {
          const attempt = moduleSaveRetryRef.current;
          if (!attempt) return;
          pendingCommandsRef.current.delete(JSON.stringify([eventId, "module.save", attempt.payload]));
          abandonOperatorAttempt(attempt.commandId);
          forgetOperatorReceipt(attempt.commandId);
          moduleSaveRetryRef.current = null;
          setModuleSaveRetry(null);
          setAbandonModuleConfirm(false);
          dialogUnresolvedRef.current = false;
          setDialogOpen(false);
          setNotice("확인을 그만두었습니다. 서버 처리는 취소되지 않았으므로 최신 목록을 확인하세요.");
          void load(true);
        }}
        onCancel={() => setAbandonModuleConfirm(false)}
      /> : null}
    </section>;
  }

  /** The output this module has on the venue screen now, when this account may take it off. */
  function onAirTarget(module: Module): ScreenTarget | null {
    if (state.kind !== "ready" || !state.canDisplay || !state.screen.screenOn) return null;
    // Photo programs share one wall: ending one must not offer to take it from another that still runs.
    if (module.type === "photo" && state.modules.some((other) => other.id !== module.id && other.type === "photo" && other.status === "OPEN")) return null;
    const target = moduleScreenTarget(state.screen, module);
    return target && targetOnAir(state.screen, target) ? target : null;
  }

  /** Every screen write of this page, through the same receipt and recovery path. */
  function sendScreen(payload: Record<string, unknown>) {
    return postCommand("display.set", payload);
  }

  function requestStatusChange(module: Module, status: DirectStartPending["status"]) {
    if (writeLocked || !isTypeEnabled(module.type) || busy !== null || screenPending !== null || state.kind !== "ready") return;
    // Starting a draft publishes it. The picker for already published scenes is not a start gate.
    if ((module.type === "quiz" || module.type === "poll") && module.status === "DRAFT" && status === "OPEN" && state.canDisplay && state.screen.screenOn) {
      void followScreens.refresh();
      setStatusPending({ id: module.id, status, screen: true, previousLabel: screenNowLabel(state.screen), expectedDisplay: reviewedDisplaySnapshot(state.screen) });
    } else {
      const onAir = status === "CLOSED" ? onAirTarget(module) : null;
      if (onAir) void followScreens.refresh();
      setStatusPending({ id: module.id, status, screen: false, ...(onAir ? { onAir, masked: state.screen.hidden } : {}) });
    }
  }

  async function changeStatus(module: Module, pending: DirectStartPending, withScreen: boolean, takeDown = false) {
    if (writeLocked || busy !== null || sendingRef.current || !isTypeEnabled(module.type) || pending.id !== module.id) return;
    if (withScreen && (!pending.screen || state.kind !== "ready" || !state.canDisplay || !state.screen.screenOn)) return;
    const status = pending.status;
    const action = status === "OPEN" ? "시작했습니다" : status === "CLOSED" ? "마감했습니다" : "준비 중으로 되돌렸습니다";
    setBusy(`status:${module.id}`);
    setNotice(null);
    setFailure(null);
    try {
      // The server compares the frozen output and applies BOTH changes under the same lock.
      const payload = withScreen && pending.screen
        ? { id: module.id, status, showOnScreen: true, expectedDisplay: pending.expectedDisplay }
        : { id: module.id, status };
      await postCommand("module.status", payload);
      if (activeProgramEventRef.current !== eventId) return;
      setNotice(`‘${module.title}’ 프로그램을 ${action}.`);
      const read = await load(true);
      const onAir = !pending.screen && takeDown ? pending.onAir : undefined;
      if (!onAir || activeProgramEventRef.current !== eventId) return;
      // A second write, only after the end is in: the screen is read again and left alone if it moved.
      const fresh = read ? screenReadRef.current : null;
      if (!fresh) { setFailure("마감했지만 대형 화면을 확인하지 못해 내리지 않았습니다. 「화면에서 내리기」를 눌러 주세요."); return; }
      if (!targetOnAir(fresh, onAir)) { setNotice(`‘${module.title}’ 프로그램을 마감했습니다. 대형 화면은 그사이 바뀌어 그대로 두었습니다.`); return; }
      try {
        await sendScreen({ ...SCREEN_IDLE_PAYLOAD, expectedDisplay: reviewedDisplaySnapshot(fresh) });
      } catch (error) {
        if (activeProgramEventRef.current !== eventId) return;
        if (error instanceof CommandFailure && error.field === "expectedDisplay") {
          setNotice(`‘${module.title}’ 프로그램을 마감했습니다. 대형 화면은 그사이 바뀌어 그대로 두었습니다.`);
          await load(true);
          return;
        }
        setFailure("마감했지만 대형 화면은 내리지 못했습니다. 화면을 확인하고 「화면에서 내리기」를 눌러 주세요.");
        if (!pendingOperationRef.current) await load(true);
        return;
      }
      if (activeProgramEventRef.current !== eventId) return;
      setNotice(`‘${module.title}’ 프로그램을 마감하고 대형 화면을 기본 안내로 돌렸습니다.`);
      await load(true);
    } catch (error) {
      if (activeProgramEventRef.current !== eventId) return;
      if (error instanceof CommandFailure && error.field === "expectedDisplay") {
        await load(true);
        if (activeProgramEventRef.current !== eventId) return;
        setFailure(`대형 화면이 변경되어 ${module.type === "poll" ? "투표를" : "퀴즈를"} 시작하지 않았습니다. 대형 화면을 확인하고 다시 시작하세요.`);
      } else setFailure(error instanceof Error ? error.message : "상태를 바꾸지 못했습니다.");
    } finally {
      if (activeProgramEventRef.current === eventId) { setBusy(null); setStatusPending(null); }
    }
  }

  function requestQuizReveal(module: Module) {
    if (writeLocked || !isTypeEnabled("quiz") || busy !== null) return;
    setRevealPendingId(module.id);
  }

  async function revealQuiz(module: Module, showOnScreen = false) {
    if (writeLocked || !isTypeEnabled("quiz")) return;
    setBusy(`reveal:${module.id}`);
    setNotice(null);
    setFailure(null);
    try {
      await postCommand("module.reveal", { id: module.id, ...(showOnScreen ? { showOnScreen: true } : {}) });
      if (activeProgramEventRef.current !== eventId) return;
      setNotice(showOnScreen ? "퀴즈 정답을 공개하고 행사장 화면에 표시했습니다." : "퀴즈 정답을 공개했습니다.");
      await load(true);
    } catch (error) {
      if (activeProgramEventRef.current !== eventId) return;
      setFailure(error instanceof Error ? error.message : "정답을 공개하지 못했습니다.");
    } finally {
      if (activeProgramEventRef.current === eventId) { setBusy(null); setRevealPendingId(null); }
    }
  }

  // 대형 화면 출력: the same display.set body the 현장 모드 picker sends (idle = 자동 순환 for taking
  // a program off). It runs through postCommand, so the id, receipt, response check and recovery
  // are those of every other write on this screen; the screen's own read is refreshed after.
  // Before sending, the screen is read again: if someone else changed what is on air since this
  // page was read, nothing is sent (as 현장 모드 does for a quiz) and the operator looks again.
  // `takeDown` is the row being taken off; a head-line take-down compares the stored output instead.
  async function changeScreen(target: ScreenTarget | null, options: { takeDown?: ScreenTarget; focusStatus?: boolean; seen?: ProgramScreen; hidden?: boolean } = {}) {
    if (busy !== null || sendingRef.current) return;
    if (writeLocked || state.kind !== "ready" || !state.canDisplay || !state.screen.screenOn) return;
    const seen = options.seen ?? state.screen;
    if (options.focusStatus) screenFocusRef.current = true;
    const payload = options.hidden !== undefined ? { hidden: options.hidden } : target ? target.payload : SCREEN_IDLE_PAYLOAD;
    setBusy(`screen:${target?.key ?? "idle"}`);
    setNotice(null);
    setFailure(null);
    try {
      const read = await load(true);
      if (activeProgramEventRef.current !== eventId) return;
      const fresh = read ? screenReadRef.current : null;
      if (!fresh) { setFailure("대형 화면의 최신 상태를 확인하지 못해 보내지 않았습니다. 다시 시도하세요."); return; }
      const unchanged = sameScreenOutput(seen, fresh) && (!options.takeDown || targetOnAir(fresh, options.takeDown));
      if (!unchanged) { setFailure("대형 화면이 그사이 바뀌었습니다. 최신 상태를 불러왔으니 확인한 뒤 다시 누르세요."); return; }
      await sendScreen({ ...payload, expectedDisplay: reviewedDisplaySnapshot(seen) });
      if (activeProgramEventRef.current !== eventId) return;
      setNotice(options.hidden !== undefined ? (options.hidden ? "대형 화면을 가렸습니다." : "대형 화면을 다시 표시했습니다.") : target ? `‘${target.title}’${eulParticle(target.title)} 대형 화면에 띄웠습니다.` : "대형 화면을 기본 안내로 전환했습니다.");
      await load(true);
    } catch (error) {
      if (activeProgramEventRef.current !== eventId) return;
      setFailure(error instanceof Error ? error.message : "대형 화면을 바꾸지 못했습니다.");
      // A refused output usually means the program changed since this list was read.
      if (!pendingOperationRef.current) void load(true);
    } finally {
      if (activeProgramEventRef.current === eventId) setBusy(null);
    }
  }

  // 라이브 이벤트 삭제(owner 2026-12-22): 대형 화면에 띄운 것·진행 중인 것도 지운다. 서버가 같은 명령에서 화면에서 내리고
  // 진행을 끝내므로, 확인 팝업 첫 문장에 그 사실을 적고 잃는 것을 사람 말로 덧붙인다.
  function askRemove(key: string) {
    if (state.kind !== "ready" || busy !== null || writeLocked) return;
    setNotice(null); setFailure(null);
    const module = state.modules.find((item) => item.id === key);
    if (module) {
      const name = typeLabel(module.type);
      const shown = state.screen.display.type !== "idle" && state.screen.display.moduleId === module.id;
      if (module.type === "draw" && state.drawEvents.events.some((event) => event.kind === "stage" && event.moduleId === module.id)) {
        setFailure(`‘${module.title}’${eunParticle(module.title)} 무대 럭키드로우에 연결된 추첨입니다. 그 럭키드로우를 삭제하세요.`); return;
      }
      const responses = state.responses.filter((response) => response.moduleId === module.id).length;
      const questions = state.questions.filter((question) => question.moduleId === module.id).length;
      const entries = state.drawEntries.filter((entry) => entry.moduleId === module.id).length;
      const draws = Array.isArray((module as { drawHistory?: unknown[] }).drawHistory) ? ((module as { drawHistory?: unknown[] }).drawHistory ?? []).length : 0;
      const losses = [responses ? `응답 ${responses}개` : "", questions ? `질문 ${questions}개` : "", entries ? `응모 ${entries}명` : "", draws ? `추첨 기록 ${draws}건` : ""].filter(Boolean);
      setRemovePending({ command: "module.remove", id: module.id, key, title: module.title, summary: `${removeLiveLead(shown, module.status === "OPEN")}${name} ‘${module.title}’${eulParticle(module.title)} 삭제합니다. ${losses.length ? `${losses.join("·")}도 함께 지워집니다. ` : ""}지운 뒤에는 되돌릴 수 없습니다.` });
      return;
    }
    const event = state.drawEvents.events.find((item) => item.key === key && item.kind === "stage");
    if (!event) return;
    const programId = key.replace(/^stage:/u, "");
    const shown = screenAirKind(state.screen, { kind: "stage", programId }) === "this";
    const rewards = event.rewardCount ?? 0;
    setRemovePending({ command: "draw.program.delete", id: programId, key, title: event.title, summary: `${removeLiveLead(shown, event.status === "OPEN")}럭키드로우 ‘${event.title}’${eulParticle(event.title)} 삭제합니다. ${event.count ? `당첨 기록 ${event.count}건도 함께 지워집니다. ` : ""}${rewards ? `이미 만든 경품 지급 ${rewards}건은 경품 지급 화면에 남습니다. ` : ""}지운 뒤에는 되돌릴 수 없습니다.` });
  }

  async function confirmRemove() {
    const pending = removePending;
    if (!pending || busy !== null) return;
    setBusy(`remove:${pending.key}`);
    setNotice(null); setFailure(null);
    try {
      await postCommand(pending.command, { id: pending.id });
      if (activeProgramEventRef.current !== eventId) return;
      setRemovePending(null);
      if (selectedProgram === pending.key) { writeProgramParam(null, "replace"); setProgramParam(null); setSelectedProgram(null); }
      setNotice(`‘${pending.title}’${eulParticle(pending.title)} 삭제했습니다.`);
      await load(true);
    } catch (error) {
      if (activeProgramEventRef.current !== eventId) return;
      setRemovePending(null);
      setFailure(error instanceof Error ? error.message : "삭제하지 못했습니다. 다시 시도하세요.");
      if (!pendingOperationRef.current) void load(true);
    } finally {
      if (activeProgramEventRef.current === eventId) setBusy(null);
    }
  }

  // The button that started a screen change can disappear with its result; keep focus on the status line.
  useEffect(() => {
    if (busy !== null || !screenFocusRef.current) return;
    screenFocusRef.current = false;
    // Rows the screen never shows (survey, board) and a phone's list view have no status line: fall back to the program's own name, then its row.
    // A phone's list view keeps the hidden board in the DOM, so "present" is not enough: the target must be on screen.
    const shown = (element: HTMLElement | null) => element !== null && element.getClientRects().length > 0;
    const status = document.getElementById("program-screen-status");
    const target = shown(status) ? status
      : [...(selectedSectionRef.current?.querySelectorAll<HTMLElement>("h3") ?? [])].find(shown)
      ?? document.querySelector<HTMLElement>('[data-program-row][aria-pressed="true"]');
    target?.focus({ preventScroll: true });
  }, [busy]);

  function requestDraw(module: Module) {
    if (writeLocked || !isTypeEnabled("draw") || busy !== null) return;
    const count = Number(drawCounts[module.id] ?? "1");
    if (!Number.isInteger(count) || count < 1 || count > 20) {
      setDrawFailure({ id: module.id, message: "당첨 인원은 1~20명으로 입력하세요.", field: "count" });
      return;
    }
    setDrawPending({ id: module.id, count });
  }

  async function runDraw(module: Module, countOverride?: number) {
    if (writeLocked || !isTypeEnabled("draw")) return;
    const count = countOverride ?? Number(drawCounts[module.id] ?? "1");
    if (!Number.isInteger(count) || count < 1 || count > 20) {
      setDrawFailure({ id: module.id, message: "당첨 인원은 1~20명으로 입력하세요.", field: "count" });
      return;
    }
    setBusy(`draw:${module.id}`);
    setDrawFailure(null);
    setNotice(null);
    setFailure(null);
    try {
      await postCommand("draw.run", { id: module.id, count });
      if (activeProgramEventRef.current !== eventId) return;
      setNotice("추첨을 실행했습니다. 결과를 확인하고 공개하세요.");
      await load(true);
    } catch (error) {
      if (activeProgramEventRef.current !== eventId) return;
      setDrawFailure({
        id: module.id,
        message: error instanceof Error ? error.message : "추첨을 실행하지 못했습니다.",
        field: error instanceof CommandFailure ? error.field : null,
      });
    } finally {
      if (activeProgramEventRef.current === eventId) { setBusy(null); setDrawPending(null); }
    }
  }

  function requestDrawPublish(module: Module) {
    if (writeLocked || !isTypeEnabled("draw") || busy !== null) return;
    const draw = module.drawHistory[0];
    if (!draw?.id || draw.published) return;
    setDrawFailure(null);
    setPublishPending({ moduleId: module.id, draw });
  }

  async function publishDraw(module: Module, reviewed: DrawResult) {
    if (writeLocked || !isTypeEnabled("draw")) return;
    setBusy(`publish:${module.id}`);
    setDrawFailure(null);
    setNotice(null);
    setFailure(null);
    try {
      await postCommand("draw.publish", { id: module.id, expectedDrawId: reviewed.id });
      if (activeProgramEventRef.current !== eventId) return;
      setNotice("럭키드로우 결과를 공개했습니다.");
      await load(true);
    } catch (error) {
      if (activeProgramEventRef.current !== eventId) return;
      setDrawFailure({
        id: module.id,
        message: error instanceof Error ? error.message : "결과를 공개하지 못했습니다.",
        field: error instanceof CommandFailure ? error.field : null,
      });
      if (error instanceof CommandFailure && error.field === "expectedDrawId") await load(true);
    } finally {
      if (activeProgramEventRef.current === eventId) { setBusy(null); setPublishPending(null); }
    }
  }

  // 답변 저장은 바로, 공개 여부가 바뀌는 것(승인·숨기기)은 확인 팝업을 거친다.
  function askManageQuestion(question: Question, approved: boolean) {
    if (approved === question.approved) { void manageQuestion(question, approved); return; }
    confirmAction.ask({
      summary: approved ? `“${question.text}” 질문을 승인할까요? 참가자 화면에 공개됩니다.` : `“${question.text}” 질문을 숨길까요? 참가자 화면에서 사라집니다.`,
      confirmLabel: approved ? "질문 승인" : "질문 숨기기",
      run: () => { void manageQuestion(question, approved); },
    });
  }

  async function manageQuestion(question: Question, approved: boolean) {
    if (writeLocked || !isTypeEnabled("qa") || questionConflict || questionEditRetryRef.current || questionRejectRetryRef.current || questionManageRetryRef.current || otherQuestionReceipt || otherEditReceipt) return;
    const answer = (answerDrafts[question.id] ?? question.answer).trim();
    const baseline = answerBaselines[question.id] ?? questionBaseline(question);
    await submitQuestionManagement({ eventId, payload: { id: question.id, answer, approved, expectedText: baseline.text, expectedQuestion: baseline }, commandId: "", wasApproved: baseline.approved });
  }

  async function submitQuestionManagement(request: QuestionManageAttempt) {
    if (request.eventId !== eventId || writeLocked || !isTypeEnabled("qa") || busy !== null || checkingQuestion || questionEditRetryRef.current || questionRejectRetryRef.current || otherEditReceipt) return;
    const held = questionManageRetryRef.current;
    if ((held && JSON.stringify(held.payload) !== JSON.stringify(request.payload)) || (!held && otherQuestionReceipt)) return;
    const { payload } = request;
    setBusy(`question:${payload.id}`);
    setAnswerFailure(null);
    setNotice(null);
    setFailure(null);
    try {
      await postCommand("question.manage", payload, Boolean(held));
      if (activeQuestionEventRef.current !== request.eventId) return;
      questionManageRetryRef.current = null;
      setQuestionManageRetry(null);
      // The draft is now the saved answer: drop the local entry so the
      // textarea falls back to server truth instead of shadowing it and
      // tripping the unsaved guard on whitespace alone.
      setAnswerDrafts((current) => {
        if (!(payload.id in current)) return current;
        const next = { ...current };
        delete next[payload.id];
        return next;
      });
      setAnswerBaselines((current) => { const next = { ...current }; delete next[payload.id]; return next; });
      setNotice(payload.approved
        ? request.wasApproved ? "답변을 저장했습니다. 공개 상태를 유지합니다." : payload.answer ? "답변을 저장하고 질문을 공개했습니다." : "질문을 공개했습니다. 답변은 무대에서 하거나 나중에 적을 수 있습니다."
        : request.wasApproved ? "질문을 비공개로 전환했습니다." : "답변을 저장했습니다. 비공개 상태를 유지합니다.");
      // Confirmed success only: park the next visible row of this same
      // rendered list (same module, same filter page), else fall back to
      // the moderation status line. answerDrafts for the other rows are
      // untouched by the refresh below. Never scheduled on failure.
      const scope = drawerOpenRef.current ? "drawer" : "list";
      moderationFocusRef.current = {
        kind: "question",
        id: nextVisibleModerationId(visibleModerationRowIds("question", payload.id, scope), payload.id),
        scope,
      };
      await load(true);
    } catch (error) {
      if (activeQuestionEventRef.current !== request.eventId) return;
      if (error instanceof CommandFailure && error.code === "QUESTION_MANAGEMENT_CHANGED") {
        questionManageRetryRef.current = null;
        setQuestionManageRetry(null);
        setAnswerDrafts((current) => ({ ...current, [payload.id]: current[payload.id] ?? payload.answer }));
        setAnswerBaselines((current) => ({ ...current, [payload.id]: payload.expectedQuestion }));
        setAnswerFailure(null);
        setQuestionConflict({ id: payload.id, baseline: payload.expectedQuestion, mine: answerDrafts[payload.id] ?? payload.answer, latest: null, loading: false, error: null });
        // The conflict panel lives in the program list: from the 응답·검토 tab, show that tab first (focus cannot reach a hidden panel).
        if (drawerOpenRef.current) showReviewTab(false);
        window.requestAnimationFrame(() => document.getElementById(`question-conflict-${payload.id}`)?.focus());
        return;
      }
      const commandId = pendingCommandsRef.current.get(JSON.stringify([eventId, "question.manage", payload]));
      if (commandId) {
        const pending = { ...request, commandId };
        questionManageRetryRef.current = pending;
        setQuestionManageRetry(pending);
      }
      setAnswerFailure({
        id: payload.id,
        message: error instanceof Error ? error.message : "질문을 처리하지 못했습니다.",
        field: error instanceof CommandFailure ? error.field : null,
        statusCode: error instanceof CommandFailure ? error.statusCode : null,
      });
    } finally {
      setBusy(null);
    }
  }

  async function checkQuestionManagement() {
    const attempt = questionManageRetryRef.current;
    if (!attempt || attempt.eventId !== eventId || checkingQuestion || busy !== null) return;
    setCheckingQuestion(true);
    setFailure(null);
    try {
      const response = await consoleFetch(`/api/events/${encodeURIComponent(eventId)}/command-receipts/${encodeURIComponent(attempt.commandId)}`, { cache: "no-store" });
      const data = await response.json().catch(() => null) as { status?: unknown; command?: unknown } | null;
      if (activeQuestionEventRef.current !== eventId) return;
      if (response.ok && data?.status === "APPLIED" && data.command === "question.manage") {
        pendingCommandsRef.current.delete(JSON.stringify([eventId, "question.manage", attempt.payload]));
        acknowledgeOperatorReceipt(attempt.commandId);
        forgetOperatorReceipt(attempt.commandId);
        questionManageRetryRef.current = null;
        setQuestionManageRetry(null);
        setAnswerDrafts((current) => { const next = { ...current }; delete next[attempt.payload.id]; return next; });
        setAnswerBaselines((current) => { const next = { ...current }; delete next[attempt.payload.id]; return next; });
        setAnswerFailure(null);
        setNotice("질문 처리가 서버에 반영된 것을 확인했습니다. 최신 답변과 공개 상태를 확인하세요.");
        await load(true);
      } else if (response.ok && data?.status === "UNCONFIRMED") setFailure("아직 질문 처리 여부를 확인할 수 없습니다. 잠시 후 다시 확인하세요.");
      else setFailure(response.status >= 500 || [425, 429].includes(response.status)
        ? "일시적으로 처리 결과를 확인하지 못했습니다. 잠시 후 다시 확인하세요."
        : "처리 결과를 확인하지 못했습니다. 현재 계정과 행사 접근 권한을 확인하세요.");
    } catch { setFailure("서버에 연결하지 못했습니다. 질문 요청은 다시 보내지 않았습니다."); }
    finally { setCheckingQuestion(false); }
  }

  async function refreshQuestionConflict() {
    const conflict = questionConflict;
    if (!conflict || conflict.loading || busy !== null) return;
    setQuestionConflict({ ...conflict, latest: null, loading: true, error: null });
    const controller = new AbortController();
    questionConflictReadRef.current = controller;
    const timeout = window.setTimeout(() => controller.abort(), 12000);
    try {
      // The timeout covers both headers and body reads, even when a transport
      // or test double ignores AbortSignal while consuming a response body.
      const aborted = new Promise<never>((_, reject) => controller.signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true }));
      const reading = (async () => {
        const [meResponse, bootstrapResponse] = await Promise.all([
          consoleFetch("/api/auth/me", { cache: "no-store", signal: controller.signal }),
          consoleFetch(`/api/events/${encodeURIComponent(eventId)}/bootstrap`, { cache: "no-store", signal: controller.signal }),
        ]);
        const [me, boot] = await Promise.all([
          meResponse.json().catch(() => null), bootstrapResponse.json().catch(() => null),
        ]);
        return { meResponse, bootstrapResponse, me: asRecord(me), boot: asRecord(boot) };
      })();
      const { meResponse, bootstrapResponse, me, boot } = await Promise.race([reading, aborted]);
      if (activeQuestionEventRef.current !== eventId || questionConflictReadRef.current !== controller) return;
      const user = asRecord(me?.user);
      const snapshot = asRecord(boot?.state);
      const workspaces = asRecord(snapshot?.workspaces);
      const workspace = asRecord(workspaces?.[eventId]);
      const event = Array.isArray(snapshot?.events) ? snapshot.events.map(asRecord).find((item) => item?.id === eventId) : null;
      const memberships = Array.isArray(snapshot?.memberships) ? snapshot.memberships.flatMap((item) => {
        const membership = asRecord(item);
        return membership && typeof membership.accountId === "string" && typeof membership.eventId === "string"
          ? [{ accountId: membership.accountId, eventId: membership.eventId, write: membership.write }] : [];
      }) : null;
      const row = Array.isArray(workspace?.questions) ? workspace.questions.map(asRecord).find((item) => item?.id === conflict.id) : null;
      if (!meResponse.ok || !bootstrapResponse.ok || !user || typeof user.id !== "string" || typeof user.role !== "string" ||
          !memberships || !event || !workspace || !Array.isArray(event.features) || !event.features.includes("qa") ||
          typeof event.stage !== "string" || event.stage.toUpperCase() === "ARCHIVED" ||
          !canWriteEvent({ role: user.role, userId: user.id, memberships, eventId }, "question.manage") ||
          !row || typeof row.text !== "string" || typeof row.answer !== "string" || typeof row.approved !== "boolean") {
        throw new Error("최신 질문을 확인하지 못했습니다. 행사와 접근 권한을 확인한 뒤 다시 불러오세요.");
      }
      const latest = { text: row.text, answer: row.answer, approved: row.approved };
      setQuestionConflict((current) => current?.id === conflict.id ? { ...current, latest, loading: false, error: null } : current);
    } catch {
      if (activeQuestionEventRef.current !== eventId || questionConflictReadRef.current !== controller) return;
      setQuestionConflict((current) => current?.id === conflict.id ? { ...current, latest: null, loading: false,
        error: "최신 질문을 확인하지 못했습니다. 연결과 행사 접근 권한을 확인한 뒤 다시 불러오세요." } : current);
    } finally {
      window.clearTimeout(timeout);
      if (questionConflictReadRef.current === controller) questionConflictReadRef.current = null;
    }
  }

  function resolveQuestionConflict(choice: "mine" | "latest") {
    const conflict = questionConflict;
    if (!conflict?.latest || conflict.loading || writeLocked || !isTypeEnabled("qa")) return;
    const latest = conflict.latest;
    setState((current) => current.kind !== "ready" ? current : { ...current,
      questions: current.questions.map((question) => question.id === conflict.id ? { ...question, ...latest } : question) });
    setAnswerBaselines((current) => ({ ...current, [conflict.id]: latest }));
    setAnswerDrafts((current) => ({ ...current, [conflict.id]: choice === "mine" ? conflict.mine : latest.answer }));
    setQuestionConflict(null);
    setNotice("최신 질문을 기준으로 다시 검토하세요. 저장하거나 공개하려면 원하는 동작을 다시 선택하세요.");
    window.requestAnimationFrame(() => document.getElementById(`answer-${conflict.id}`)?.focus());
  }

  async function approveQuestionEdit(payload: QuestionEditApproval, retry = false) {
    if (writeLocked || !isTypeEnabled("qa") || busy !== null || questionRejectRetryRef.current || questionManageRetryRef.current || otherQuestionReceipt || otherEditReceipt) return;
    const held = questionEditRetryRef.current;
    if (held && JSON.stringify(held) !== JSON.stringify(payload)) return;
    setBusy(`question-edit:${payload.id}`);
    setAnswerFailure(null);
    setNotice(null);
    try {
      await postCommand("question.edit.approve", payload, retry || Boolean(held));
      questionEditRetryRef.current = null;
      setQuestionEditRetry(null);
      setRejectDrafts((current) => { const next = { ...current }; delete next[payload.expectedEditId]; return next; });
      setNotice("수정안을 승인했습니다. 기존 답변은 유지됩니다.");
      await load(true);
    } catch (error) {
      const uncertain = pendingCommandsRef.current.has(JSON.stringify([eventId, "question.edit.approve", payload]));
      if (uncertain) {
        questionEditRetryRef.current = payload;
        setQuestionEditRetry(payload);
      }
      setAnswerFailure({ id: payload.id, message: error instanceof Error ? error.message : "수정안을 승인하지 못했습니다.", field: null });
    } finally {
      setBusy(null);
    }
  }

  async function rejectQuestionEdit(payload: QuestionEditRejection, retry = false) {
    if (writeLocked || !isTypeEnabled("qa") || busy !== null || questionEditRetryRef.current || questionManageRetryRef.current || otherQuestionReceipt || otherEditReceipt) return;
    const held = questionRejectRetryRef.current;
    if (held && JSON.stringify(held) !== JSON.stringify(payload)) return;
    setBusy(`question-edit:${payload.id}`);
    setRejectFailure(null);
    setNotice(null);
    try {
      await postCommand("question.edit.reject", payload, retry || Boolean(held));
      questionRejectRetryRef.current = null;
      setQuestionRejectRetry(null);
      setRejectDrafts((current) => { const next = { ...current }; delete next[payload.expectedEditId]; return next; });
      setNotice("수정안을 반려했습니다. 작성자는 참여 화면에서 사유를 확인할 수 있습니다.");
      moderationFocusRef.current = {
        kind: "question",
        id: nextVisibleModerationId(visibleModerationRowIds("question", payload.id), payload.id),
        scope: "list",
      };
      await load(true);
    } catch (error) {
      const uncertain = pendingCommandsRef.current.has(JSON.stringify([eventId, "question.edit.reject", payload]));
      if (uncertain) { questionRejectRetryRef.current = payload; setQuestionRejectRetry(payload); }
      setRejectFailure({ id: payload.id, editId: payload.expectedEditId, message: error instanceof Error ? error.message : "수정안을 반려하지 못했습니다.",
        field: error instanceof CommandFailure ? error.field : null });
    } finally {
      setBusy(null);
    }
  }

  async function checkQuestionEdit(kind: "approve" | "reject") {
    const payload = kind === "approve" ? questionEditRetryRef.current : questionRejectRetryRef.current;
    const command = kind === "approve" ? "question.edit.approve" : "question.edit.reject";
    if (!payload || checkingQuestionEdit || busy !== null) return;
    const fingerprint = JSON.stringify([eventId, command, payload]);
    const commandId = pendingCommandsRef.current.get(fingerprint);
    if (!commandId) return;
    setCheckingQuestionEdit(true);
    setFailure(null);
    try {
      const response = await consoleFetch(`/api/events/${encodeURIComponent(eventId)}/command-receipts/${encodeURIComponent(commandId)}`, { cache: "no-store" });
      const data = await response.json().catch(() => null) as { status?: unknown; command?: unknown } | null;
      if (activeQuestionEventRef.current !== eventId) return;
      if (response.ok && data?.status === "APPLIED" && data.command === command) {
        pendingCommandsRef.current.delete(fingerprint);
        acknowledgeOperatorReceipt(commandId);
        forgetOperatorReceipt(commandId);
        if (kind === "approve") { questionEditRetryRef.current = null; setQuestionEditRetry(null); }
        else { questionRejectRetryRef.current = null; setQuestionRejectRetry(null); }
        setRejectDrafts((current) => { const next = { ...current }; delete next[payload.expectedEditId]; return next; });
        setAnswerFailure(null); setRejectFailure(null);
        setNotice("수정안 처리가 서버에 반영된 것을 확인했습니다. 최신 질문 상태를 확인하세요.");
        await load(true);
      } else if (response.ok && data?.status === "UNCONFIRMED") setFailure("아직 수정안 처리 여부를 확인할 수 없습니다. 잠시 후 다시 확인하세요.");
      else setFailure(response.status >= 500 || [425, 429].includes(response.status)
        ? "일시적으로 처리 결과를 확인하지 못했습니다. 잠시 후 다시 확인하세요."
        : "결과를 확인하지 못했습니다. 현재 계정과 행사 접근 권한을 확인하세요.");
    } catch { setFailure("서버에 연결하지 못했습니다. 수정안 요청은 다시 보내지 않았습니다."); }
    finally { setCheckingQuestionEdit(false); }
  }

  function requestPhotoModeration(photo: Photo, status: "APPROVED" | "HIDDEN") {
    if (writeLocked || !isTypeEnabled("photo") || busy !== null) return;
    setPhotoPending({ id: photo.id, status });
  }

  async function moderatePhoto(photo: Photo, status: "APPROVED" | "HIDDEN") {
    if (writeLocked || !isTypeEnabled("photo")) return;
    const action = status === "APPROVED" ? "승인" : "반려";
    setBusy(`photo:${photo.id}`);
    setNotice(null);
    setFailure(null);
    try {
      await postCommand("photo.moderate", { id: photo.id, status });
      if (activeProgramEventRef.current !== eventId) return;
      setNotice(status === "APPROVED" ? PHOTO_APPROVED_NOTICE : `사진을 ${action}했습니다.`);
      // Confirmed success only: next visible row of this same rendered
      // list, else the moderation status line. Never on failure.
      const scope = drawerOpenRef.current ? "drawer" : "list";
      moderationFocusRef.current = {
        kind: "photo",
        id: nextVisibleModerationId(visibleModerationRowIds("photo", photo.id, scope), photo.id),
        scope,
      };
      await load(true);
    } catch (error) {
      if (activeProgramEventRef.current !== eventId) return;
      setFailure(error instanceof Error ? error.message : "사진을 처리하지 못했습니다.");
    } finally {
      if (activeProgramEventRef.current === eventId) { setBusy(null); setPhotoPending(null); }
    }
  }

  // 참가자 사진 → 사진 보고서 보관함. The server needs the consent flag and only files approved photos of this event.
  async function importPhotosToReport(photoIds: string[]): Promise<string | null> {
    if (writeLocked) return "지금은 사진을 가져올 수 없습니다. 권한이나 행사 상태를 확인하세요.";
    try {
      await postCommand("evidence.photo.import", { photoIds, consentConfirmed: true, section: "PARTICIPANT_BOOTH" });
      if (activeProgramEventRef.current !== eventId) return null;
      setNotice(`사진 ${photoIds.length}장을 사진 보고서로 가져왔습니다.`);
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : "사진을 가져오지 못했습니다.";
    }
  }

  function requestPostModeration(post: Post, status: "APPROVED" | "HIDDEN") {
    if (writeLocked || !isTypeEnabled("board") || busy !== null) return;
    setPostPending({ id: post.id, status });
  }

  async function moderatePost(post: Post, status: "APPROVED" | "HIDDEN") {
    if (writeLocked || !isTypeEnabled("board")) return;
    const action = status === "APPROVED" ? "승인" : "반려";
    setBusy(`post:${post.id}`);
    setNotice(null);
    setFailure(null);
    try {
      await postCommand("post.moderate", { id: post.id, status });
      if (activeProgramEventRef.current !== eventId) return;
      setNotice(`게시글을 ${action}했습니다.`);
      // Confirmed success only: next visible row of this same rendered
      // list, else the moderation status line. Never on failure.
      const scope = drawerOpenRef.current ? "drawer" : "list";
      moderationFocusRef.current = {
        kind: "post",
        id: nextVisibleModerationId(visibleModerationRowIds("post", post.id, scope), post.id),
        scope,
      };
      await load(true);
    } catch (error) {
      if (activeProgramEventRef.current !== eventId) return;
      setFailure(error instanceof Error ? error.message : "게시글을 처리하지 못했습니다.");
    } finally {
      if (activeProgramEventRef.current === eventId) { setBusy(null); setPostPending(null); }
    }
  }

  // Reopened 2026-12-02 (V3.3 V36), W27 (2026-12-04): 「전체 프로그램 | 응답·검토」 are the shared underline
  // tabs in the page header (the venue-screen work board lives in the global drawer, opened from the
  // 행사 공통 제어, not on this page). They are drawn while the screen loads or fails too (final place, V12/V38);
  // only a screen the account cannot manage has none. Switching tabs never sends a screen output.
  // 포토 이벤트: 첫 화면은 사진 격자(codex 05)이고, 만든 이벤트(편집·마감)는 옆 탭에 있다. 이벤트가 아직 없으면 만들기 화면이 먼저다.
  const photoFirst = kind === "photo" && state.kind === "ready" && state.canManage && state.modules.some((module) => module.type === "photo");
  const tabSpec = photoFirst ? PHOTO_WORK_TABS : PROGRAMS_WORK_TABS;
  const workTabs = (state.kind === "ready" && !state.canManage) || !reviewable ? undefined : (
    <ConsoleWorkTabs ariaLabel={tabSpec.ariaLabel}>
      <ConsoleSectionNav mode="tabs" variant="switch" label={tabSpec.navLabel} initialId={photoFirst ? REVIEW_TAB_ID : ALL_TAB_ID} items={tabSpec.tabs} onActivate={(id) => setDrawerOpen(id === REVIEW_TAB_ID)} />
    </ConsoleWorkTabs>
  );

  if (state.kind === "loading" || (state.kind === "ready" && loadedProgramEventRef.current !== eventId)) {
    return (
      <ConsolePage pageId={listPageId} eventId={eventId} titleSwitch={kindSwitch} titleAddon={<AttendeeScreenStatus />}>
        <ConsoleStatePanel kind="loading" shape="list" message="참여 프로그램 정보를 불러오고 있습니다." />
      </ConsolePage>
    );
  }
  if (state.kind === "failed") {
    return (
      <ConsolePage pageId={listPageId} eventId={eventId} titleSwitch={kindSwitch} titleAddon={<AttendeeScreenStatus />}>
        {/* ConsoleStatePanel renders "다시 불러오기" and dispatches eventouch:shell-reload before retrying. */}
        <ConsoleStatePanel
          kind="failed"
          message={state.message}
          reason={state.reason}
          onRetry={() => { void load(); }}
          actions={<ProductLink variant="secondary" href="/console">행사 목록으로</ProductLink>}
        />
      </ConsolePage>
    );
  }

  const settingsHref = closeHref(`/console/events/${encodeURIComponent(eventId)}/settings#settings-features`);

  // A row's 띄우기 / 내리기: shown only to an account that can write display.set, for a row whose
  // output the 현장 모드 picker would offer (or that is on air now, to take it off).
  const screenActionFor = (target: ScreenTarget | null): ScreenActionProps | null => {
    if (!target || !state.canDisplay || !state.screen.screenOn) return null;
    const onAir = targetOnAir(state.screen, target);
    return {
      title: target.title,
      onAir,
      replacing: !onAir && state.screen.display.type !== "idle",
      disabled: writeLocked || busy !== null || screenPending !== null || statusPending !== null,
      busy: busy === `screen:${onAir ? "idle" : target.key}`,
      onToggle: () => { if (drawerOpenRef.current) showReviewTab(false); askScreen({ target: onAir ? null : target, seen: state.screen }); },
    };
  };
  const photoModule = state.modules.find((module) => module.type === "photo");
  const photoScreenAction = photoModule ? screenActionFor(moduleScreenTarget(state.screen, photoModule)) : null;
  // Every photo program shares one "photo" output, so only the first photo row carries the button.
  const moduleScreenAction = (module: Module) => module.type === "photo" && module.id !== photoModule?.id ? null : screenActionFor(moduleScreenTarget(state.screen, module));

  // Read-only client filter over the already-loaded modules: no new fetch,
  // no command, no permission change. Read-only filters stay unguarded.
  const programQueryText = programQuery.trim().toLocaleLowerCase("ko-KR");
  // On a phone the open program stays on screen whatever the filter does to it (ending a program under 「진행 중」 must not throw the view back to the list).
  const pinnedId = listDetail && programParam !== null ? programParam : null;
  const kindModules = state.modules.filter((module) => inKind(module.type));
  const visibleModules = kindModules.filter((module) => {
    if (module.id === pinnedId) return true;
    if (programStatusFilter === "DRAFT" || programStatusFilter === "OPEN" || programStatusFilter === "CLOSED") {
      if (module.status !== programStatusFilter) return false;
    }
    if (!programQueryText) return true;
    return `${module.title} ${typeLabel(module.type)}`.toLocaleLowerCase("ko-KR").includes(programQueryText);
  });
  const drawEvents = state.drawEvents.events.filter(drawInKind);
  const visibleDrawEvents = drawEvents.filter((event) => {
    if (event.key === pinnedId) return true;
    if (programStatusFilter && event.status !== programStatusFilter) return false;
    if (!programQueryText) return true;
    return `${event.title} ${event.typeLabel}`.toLocaleLowerCase("ko-KR").includes(programQueryText);
  });
  const totalEvents = kindModules.length + drawEvents.length;
  const statusCount = (status: string) => kindModules.filter((module) => module.status === status).length + drawEvents.filter((event) => event.status === status).length;
  const kindModuleIds = new Set(kindModules.map((module) => module.id));
  // The attendee side opens at 운영 준비 (server ATTENDEE_CONTENT_STAGES = READY·LIVE·ENDED), so an OPEN
  // event in 운영 준비 is joinable by confirmed attendees; only 기획 keeps attendees out entirely.
  const stageNote = statusCount("OPEN") === 0 ? null
    : state.stage === "READY" ? "행사 시작 전이지만, 진행 중인 프로그램에는 참가 확정자가 지금도 참여할 수 있습니다."
    : state.stage === "DRAFT" ? "행사가 기획 단계라 참가자는 아직 참여할 수 없습니다. 운영 준비 단계부터 참여할 수 있습니다."
    : null;
  const hasProgramFilter = programQuery.trim() !== "" || programStatusFilter !== "";
  function clearProgramFilters(): void {
    setProgramQuery("");
    setProgramStatusFilter("");
  }
  function returnToQuestionConflict(): void {
    if (!questionConflict) return;
    const id = questionConflict.id;
    if (state.kind === "ready") { const moduleId = state.questions.find(question => question.id === id)?.moduleId; if (moduleId) chooseProgram(moduleId); else setSelectedProgram(null); }
    clearProgramFilters();
    setQaFilter("all");
    setModuleLimit(Number.MAX_SAFE_INTEGER);
    showReviewTab(false);
    window.requestAnimationFrame(() => {
      const heading = document.getElementById(`question-conflict-${id}`);
      revealDetailsFor(heading);
      heading?.scrollIntoView({ block: "center", behavior: "instant" as ScrollBehavior });
      heading?.focus({ preventScroll: true });
    });
  }

  // Paging slices the running order.
  const ordered = inRunningOrder(visibleModules);
  const shownModules = ordered.slice(0, moduleLimit);
  visibleModulesRef.current = ordered;
  const moduleGroups = [
    ...STATUS_GROUPS,
    { key: "OTHER", label: "상태 확인 필요" },
  ].map((group) => ({
    ...group,
    modules: shownModules.filter((module) => group.key === "OTHER" ? !STATUS_GROUPS.some((known) => known.key === module.status) : module.status === group.key),
    draws: group.key === "OTHER" ? [] : visibleDrawEvents.filter((event) => event.status === group.key),
  })).filter((group) => group.modules.length || group.draws.length);

  // One count for everything attendees sent that still needs a decision.
  // A question needing both an answer and an approval counts once.
  const reviewQuestions = state.kind === "ready" ? state.questions.filter((question) => kindModuleIds.has(question.moduleId) && questionNeedsReview(question)).length : 0;
  const reviewPhotos = state.kind === "ready" && inKind("photo") ? state.photos.filter((photo) => photo.status === "PENDING").length : 0;
  const reviewPosts = state.kind === "ready" && inKind("board") ? state.posts.filter((post) => post.status === "PENDING").length : 0;
  const reviewTotal = reviewQuestions + reviewPhotos + reviewPosts;
  // Quiz answers still without a manual grade wait in 응답·검토 too; they are not part of the 검토할 것 count that the overview and
  // the shortcuts use, but the review line leads to them.
  const ungradedQuiz = state.kind === "ready" && inKind("quiz") ? quizUngradedCount(state.modules, state.responses) : 0;
  const runningCount = kindModules.filter((module) => module.status === "OPEN").length;
  // The rail already carries 출입 관리; the header only offers a way back when another screen handed this one a task.
  // A group head repeats the selected tab (or the only group on screen), so it is spoken for assistive tech only then.
  const selectedId = shownModules.some(module => module.id === selectedProgram) || visibleDrawEvents.some(event => event.key === selectedProgram)
    ? selectedProgram : shownModules[0]?.id ?? visibleDrawEvents[0]?.key ?? null;
  // A phone shows either the list or one program (opened from a row or an address), never both stacked.
  const detailOpen = listDetail && programParam !== null && selectedId === programParam;
  const selectingLocked = busy !== null || statusPending !== null || screenPending !== null || revealPendingId !== null || drawPending !== null || publishPending !== null || photoPending !== null || postPending !== null;
  const screenHref = state.screen.slug ? `/screen/${encodeURIComponent(state.screen.slug)}` : null;
  // 통합 작업판: the large-screen preview, its "지금 화면" label and its extra controls belong to the selected program's board
  // (between its name line and its action row). Types the large screen never shows (survey, board) get none of them.
  const selectedModule = state.modules.find((module) => module.id === selectedId) ?? null;
  const selectedDraw = visibleDrawEvents.find((event) => event.key === selectedId) ?? null;
  const selectedShownOnScreen = selectedModule ? ["poll", "quiz", "qa", "draw", "photo"].includes(selectedModule.type) : selectedDraw !== null;
  const screenIdle = state.screen.display.type === "idle";
  // E-style board: above the preview one line says what the audience screen shows now (the stored output, never the selected program) with
  // the way to open that screen at its end; below the preview sit the selected program's actions, then the screen utilities as their own group.
  const screenHiddenNow = state.screen.hidden;
  const line = screenLine(state.screen);
  // The stored output belongs to another program (or kind) than the selected one: say so and leave the big preview of that other program out.
  const selectedAirKind = selectedModule
    ? screenAirKind(state.screen, { kind: "module", id: selectedModule.id, type: selectedModule.type, firstPhotoId: photoModule?.id ?? null })
    : selectedDraw ? screenAirKind(state.screen, selectedDraw.kind === "stage" ? { kind: "stage", programId: selectedDraw.key.replace(/^stage:/u, "") } : { kind: "none" }) : null;
  const otherOnAir = line.kind === "on" && selectedAirKind === "other";
  const screenPreviewSlot = selectedShownOnScreen ? (
    !state.screen.screenOn ? (
      <p className={styles.screenOff} data-screen-line="off">
        <StatusPill tone="wait" size="sm">대형 화면 꺼짐</StatusPill>
        <ProductLink variant="ghost" href={settingsHref}>행사 설정에서 켜기</ProductLink>
      </p>
    ) : (
      <div className={styles.screenStage}>
        <div className={styles.screenHead}>
          <p id="program-screen-status" role="status" tabIndex={-1} className={styles.screenLabel} data-screen-line={line.kind}>
            <span className={styles.screenTag} data-tone={line.kind === "on" && !otherOnAir ? "live" : "quiet"}>{otherOnAir ? "다른 화면 송출 중" : line.tag}</span>
            <span aria-hidden="true">·</span>
            <strong>{line.name}</strong>
          </p>
        </div>
        {otherOnAir ? <p className={styles.screenOther} data-screen-other="">지금 대형 화면에는 다른 프로그램({line.name})이 나가고 있습니다. 이 프로그램은 아직 대형 화면에 나가지 않습니다.</p> : null}
        {screenHref && !otherOnAir ? <div className={styles.screenFit}><DeviceFrame variant="screen" fixed maxDisplayWidth={960} scrollLabel="대형 화면 미리보기"><iframe className={styles.screenPreview} src={screenHref} title="대형 화면 미리보기" tabIndex={-1} loading="lazy" /></DeviceFrame></div> : null}
      </div>
    )
  ) : null;
  const screenExtraControls = selectedShownOnScreen && state.screen.screenOn && state.canDisplay ? (
    <div role="group" aria-labelledby="program-screen-controls" className={styles.screenUtilities}>
      <span id="program-screen-controls" className={styles.screenUtilityLabel}>대형 화면 조작</span>
      <ProductButton type="button" variant="ghost" disabled={writeLocked || selectingLocked} onClick={() => askScreen({ target: null, hidden: !screenHiddenNow, seen: state.screen })}>{screenHiddenNow ? "다시 보이기" : "화면 가리기"}</ProductButton>
      {!screenIdle ? <ProductButton type="button" variant="ghost" disabled={writeLocked || selectingLocked} onClick={() => askScreen({ target: null, seen: state.screen })}>기본 안내로 전환</ProductButton> : null}
    </div>
  ) : null;

  // A screen-change confirmation names what goes up and what the screen was set to when the operator looked (the same facts as the line).
  const seenLine = screenPending ? screenLine(screenPending.seen) : null;
  const screenConfirmSummary = screenPending === null || seenLine === null ? ""
    : screenPending.hidden !== undefined ? (screenPending.hidden ? "관객 화면을 가릴까요? 프로그램은 계속 진행됩니다." : "관객 화면을 다시 표시할까요?")
    : `${screenPending.target ? `‘${screenPending.target.title}’ 화면으로 바꿀까요?` : "기본 안내로 전환할까요?"} ${seenLine.was}. 진행 중인 프로그램은 종료되지 않습니다.${screenPending.seen.hidden ? " 화면 가림은 유지됩니다." : ""}${followScreenSuffix(followScreens)}`;

  return (
    <ConsolePage
      pageId={listPageId}
      closeSnapshot={state.closeSnapshot}
      eventId={eventId}
      eventName={state.eventName}
      titleAddon={<AttendeeScreenStatus />}
      titleSwitch={kindSwitch}
      headerActions={
        <div className={`${styles.headerActions} console-header-group`}>
          {state.canManage ? <ConsoleRefreshButton label="새로고침" disabled={busy !== null} onRefresh={() => load(true)} /> : null}
          {/* Phones: the header's buttons are one line (V3.3), so the optional way back moves into the one 더 보기 menu. */}
          {handoffReturn && !phone ? <ProductLink variant="ghost" href={handoffReturn.href}>{handoffReturn.label}</ProductLink> : null}
          {handoffReturn && phone ? <AttendeeScreenMenu items={[{ key: "return", label: handoffReturn.label, onSelect: () => router.push(handoffReturn.href) }]} /> : null}
          {state.canManage && quickCreate ? (
            <>
              {/* 종류 화면: 종류 고르기를 건너뛰고 기본값이 채워진 만들기 창을 바로 연다. 다른 방식은 종류 고르기 화면(이 종류만)으로. */}
              {!phone && (kind === "draw" || kind === "poll") ? <ProductLink variant="ghost" href={closeHref(`/console/events/${encodeURIComponent(eventId)}/programs?new=1&kind=${encodeURIComponent(kind)}`)} data-create-other="">{kind === "draw" ? "다른 추첨 방식" : "다른 투표 방식"}</ProductLink> : null}
              {writeLocked || Boolean(moduleSaveRetry) || otherModuleReceipt
                ? <ProductButton type="button" variant="primary" icon={<PlusIcon />} disabled>{quickCreate.label}</ProductButton>
                : quickCreate.href
                  ? <ProductLink variant="primary" href={quickCreate.href} data-create-quick=""><PlusIcon />{quickCreate.label}</ProductLink>
                  : <ProductButton type="button" variant="primary" icon={<PlusIcon />} data-create-quick="" disabled={!isTypeEnabled(quickCreate.type)} onClick={() => openCreateOfType(quickCreate.type)}>{quickCreate.label}</ProductButton>}
            </>
          ) : state.canManage ? (
            writeLocked || Boolean(moduleSaveRetry) || otherModuleReceipt
              ? <ProductButton type="button" variant="primary" icon={<PlusIcon />} disabled>이벤트 만들기</ProductButton>
              : <ProductLink variant="primary" href={closeHref(`/console/events/${encodeURIComponent(eventId)}/programs?new=1`)} data-create-event=""><PlusIcon />이벤트 만들기</ProductLink>
          ) : null}
        </div>
      }
      toolbar={state.canManage ? (
        <>
          {moduleSaveRetry && !dialogOpen ? moduleSaveRecovery() : null}
          {otherModuleReceipt && !moduleSaveRetry && !dialogBusy ? <p role="status">이전 콘텐츠 저장 결과를 위에서 확인한 뒤 변경할 수 있습니다.</p> : null}
          {questionConflict ? <div className={styles.recoveryStrip} role="region" aria-label="질문 변경 확인">
            <span>변경된 질문을 확인한 뒤 답변을 다시 저장할 수 있습니다.</span>
            <ProductButton type="button" variant="secondary" onClick={returnToQuestionConflict}>변경 내용 확인</ProductButton>
          </div> : null}
          {questionManageRetry ? (
            <div className={styles.recoveryStrip} role="region" aria-label="질문 처리 확인">
              <span>질문 처리가 반영됐을 수 있습니다. 서버 확인은 요청을 다시 보내지 않습니다.</span>
              {answerFailure?.id === questionManageRetry.payload.id ? (
                <p role="alert">
                  {answerFailure.statusCode === 403
                    ? "다시 보낸 요청이 서버에서 거부되었습니다 (403). 원래 처리가 반영됐는지는 아직 확인되지 않았습니다. 서버 처리 확인으로 상태를 조회하거나 같은 요청을 다시 확인하세요."
                    : answerFailure.message}
                </p>
              ) : null}
              <ProductButton type="button" variant="secondary" disabled={busy !== null || checkingQuestion || abandonQuestionConfirm} onClick={() => void checkQuestionManagement()}>서버 처리 확인</ProductButton>
              <ProductButton type="button" variant="secondary" disabled={busy !== null || checkingQuestion || abandonQuestionConfirm || writeLocked} onClick={() => void submitQuestionManagement(questionManageRetry)}>원래 질문 처리 다시 확인</ProductButton>
              <ProductButton type="button" variant="secondary" disabled={busy !== null || checkingQuestion || abandonQuestionConfirm} onClick={() => setAbandonQuestionConfirm(true)}>확인 전 그만두기</ProductButton>
              {abandonQuestionConfirm ? <ConsoleConfirm
                summary="이미 반영된 질문 처리는 취소되지 않습니다. 확인을 그만둔 뒤 최신 공개 상태를 살펴보세요."
                confirmLabel="확인 그만두기"
                onConfirm={() => {
                  const attempt = questionManageRetryRef.current;
                  if (!attempt) return;
                  pendingCommandsRef.current.delete(JSON.stringify([eventId, "question.manage", attempt.payload]));
                  abandonOperatorAttempt(attempt.commandId);
                  forgetOperatorReceipt(attempt.commandId);
                  questionManageRetryRef.current = null;
                  setQuestionManageRetry(null);
                  setAbandonQuestionConfirm(false);
                  setNotice("확인을 그만두었습니다. 서버 처리는 취소되지 않았으므로 최신 질문을 확인하세요.");
                  void load(true);
                }}
                onCancel={() => setAbandonQuestionConfirm(false)}
              /> : null}
            </div>
          ) : null}
          {(otherQuestionReceipt || otherEditReceipt) && !questionManageRetry && busy === null ? <p role="status">이전 질문 처리 결과를 위에서 확인한 뒤 질문을 변경할 수 있습니다.</p> : null}
          {questionEditRetry ? (
            <div className={styles.recoveryStrip} role="alert">
              <span>수정안 승인 결과를 확인하지 못했습니다. 원래 질문과 수정안으로 다시 확인하세요.</span>
              <ProductButton type="button" variant="secondary" disabled={busy !== null || checkingQuestionEdit} onClick={() => void checkQuestionEdit("approve")}>서버 처리 확인</ProductButton>
              <ProductButton type="button" variant="secondary" disabled={busy !== null || checkingQuestionEdit}
                onClick={() => void approveQuestionEdit(questionEditRetry, true)}>원래 승인 재확인</ProductButton>
            </div>
          ) : null}
          {questionRejectRetry ? (
            <div className={styles.recoveryStrip} role="alert">
              <span>수정안 반려 결과를 확인하지 못했습니다. 입력한 사유와 원래 요청으로 다시 확인하세요.</span>
              <ProductButton type="button" variant="secondary" disabled={busy !== null || checkingQuestionEdit} onClick={() => void checkQuestionEdit("reject")}>서버 처리 확인</ProductButton>
              <ProductButton type="button" variant="secondary" disabled={busy !== null || checkingQuestionEdit}
                onClick={() => void rejectQuestionEdit(questionRejectRetry, true)}>원래 반려 재확인</ProductButton>
            </div>
          ) : null}
        </>
      ) : undefined}
      feedback={
        <>
          {handoffNotice ? <ConsoleFeedback kind="info">{handoffNotice}</ConsoleFeedback> : null}
          {notice ? (
            <ConsoleFeedback kind="success">
              {notice}
              {/* 승인은 대형 화면을 바꾸지 않는다. 다음 행동만 바로 잇는다. */}
              {notice === PHOTO_APPROVED_NOTICE && photoScreenAction && !photoScreenAction.onAir ? (
                <> <ProductButton type="button" variant="ghost" size="sm" disabled={photoScreenAction.disabled} onClick={() => photoScreenAction.onToggle(true)}>대형 화면에 띄우기</ProductButton></>
              ) : null}
            </ConsoleFeedback>
          ) : null}
          {failure && !pendingOperation ? <ConsoleFeedback kind="error">{failure}</ConsoleFeedback> : null}
          {gradeRetry ? <ConsoleFeedback kind="warning"><p>채점 결과가 아직 확인되지 않았습니다. 다른 채점을 하기 전에 같은 요청을 확인하세요.</p><ProductButton type="button" variant="secondary" disabled={busy !== null || writeLocked} onClick={() => void submitGrade(gradeRetry, true)}>같은 채점 다시 확인</ProductButton></ConsoleFeedback> : null}
          {!state.canManage ? (
            <ConsoleFeedback kind="error">참여 프로그램을 관리할 운영 권한이 없습니다.</ConsoleFeedback>
          ) : null}
          {state.canManage && state.archived ? (
            <ConsoleFeedback kind="warning">보관된 행사는 읽기 전용입니다. 콘텐츠와 응답을 볼 수 있지만 만들거나 바꿀 수 없습니다.</ConsoleFeedback>
          ) : null}
          {state.canManage && !state.archived && !state.canWritePrograms ? (
            <ConsoleFeedback kind="warning">이 행사에 대한 콘텐츠 쓰기 권한이 없습니다. 목록·결과·내보내기는 볼 수 있지만 만들거나 바꿀 수 없습니다.</ConsoleFeedback>
          ) : null}
        </>
      }
    >
      {otherOperationReceipt && !pendingOperation ? <ConsoleFeedback kind="warning">이전 콘텐츠 작업의 처리 결과를 화면 위의 ‘처리 결과 확인’에서 먼저 확인하세요.</ConsoleFeedback> : null}
      {refreshingOperation ? <ConsoleFeedback kind="info">최신 콘텐츠와 결과를 불러오고 있습니다.</ConsoleFeedback> : null}
      {pendingOperation ? <section className={styles.recovery} aria-labelledby="program-operation-recovery-heading">
        <h2 className={styles.recoveryTitle} id="program-operation-recovery-heading" tabIndex={-1}>콘텐츠 처리 확인 필요</h2>
        <p>{PROGRAM_OPERATION_LABELS[pendingOperation.command]} 요청이 반영됐을 수 있습니다. 서버 확인은 요청을 다시 보내지 않습니다.</p>
        {state.archived || !state.canWritePrograms ? <p>현재 권한이나 행사 상태에서는 같은 요청을 다시 보낼 수 없습니다. 서버 처리 확인을 이용하세요.</p> : null}
        {operationError ? <p role="alert">{operationError}</p> : null}
        <div className={styles.recoveryActions}>
          <ProductButton type="button" variant="secondary" disabled={busy !== null || checkingOperation || abandonOperation || operatorContext.changed} onClick={() => void recoverProgramOperation(false)}>{checkingOperation ? "확인 중…" : "서버 처리 확인"}</ProductButton>
          <ProductButton type="button" variant="secondary" disabled={busy !== null || checkingOperation || abandonOperation || operatorContext.changed || state.archived || !state.canWritePrograms} onClick={() => void recoverProgramOperation(true)}>같은 요청 다시 시도</ProductButton>
          <ProductButton type="button" variant="secondary" disabled={busy !== null || checkingOperation || abandonOperation} onClick={() => setAbandonOperation(true)}>확인 전 그만두기</ProductButton>
        </div>
        {abandonOperation ? <ConsoleConfirm summary="이미 처리된 콘텐츠 작업은 취소되지 않습니다. 확인을 그만두고 최신 결과를 확인할까요?" confirmLabel="확인 그만두기" onConfirm={() => {
          const attempt = pendingOperationRef.current;
          if (!attempt) return;
          pendingCommandsRef.current.delete(JSON.stringify([attempt.eventId, attempt.command, attempt.payload]));
          abandonOperatorAttempt(attempt.commandId); forgetOperatorReceipt(attempt.commandId);
          pendingOperationRef.current = null; setPendingOperation(null); setOperationError(null); setAbandonOperation(false);
          setFailure("이전 작업이 반영됐을 수 있습니다. 최신 내용을 확인한 뒤 다시 진행하세요.");
          setRefreshingOperation(true);
          void load(true).finally(() => { if (activeProgramEventRef.current === attempt.eventId) setRefreshingOperation(false); });
        }} onCancel={() => setAbandonOperation(false)} /> : null}
      </section> : null}
      {kind && state.canManage ? <ProgramKindGuide kind={kind} /> : null}
      {workTabs}
      <div className={styles.tabPanel} data-programs-panel="all" data-workspace-section={ALL_TAB_ID}>
      <h2 id={ALL_TAB_ID} className="sr-only">전체 이벤트</h2>
      {/* 2026-12-22 owner: 화면에 띄우기는 라이브 이벤트 현황의 실행 팝업 하나로(「퀴즈 순위」 카드). 여기서는 순위를 보기만 한다. */}
      {state.canManage && inKind("quiz") && state.features.includes("quiz") ? <QuizRanking ranking={state.quizRanking} /> : null}
      {state.canManage ? (
        totalEvents ? (
          <section className={styles.listSection} aria-label="참여 프로그램 목록">
            <div className={styles.screenBar} hidden={!heldNew && !liveStale}>
              {heldNew > 0 ? <p className={styles.screenSteps} role="status">새 질문·사진·글 {heldNew}건이 들어왔습니다. 위의 새로고침을 누르면 목록에 나타납니다.</p> : null}
              {liveStale ? <p className={styles.screenSteps} role="status">응답 수를 갱신하지 못하고 있습니다. 위의 새로고침을 눌러 주세요.</p> : null}
            </div>
            <div className={styles.studioGrid} data-view={detailOpen ? "detail" : "list"}>
            <section className={styles.studioList} aria-label="프로그램 선택">
            <h2>이벤트 목록</h2>
            <div className={styles.listTools}>
              <CountTabs
                ariaLabel="진행 상태별 보기"
                fit="wrap"
                value={programStatusFilter || "all"}
                onChange={(key) => { if (!selectingLocked) setProgramStatusFilter(key === "all" ? "" : key); }}
                items={[
                  { key: "all", label: "전체", count: totalEvents },
                  { key: "OPEN", label: "진행 중", count: statusCount("OPEN") },
                  { key: "DRAFT", label: "준비 중", count: statusCount("DRAFT"), tone: "wait" },
                  { key: "CLOSED", label: "마감", count: statusCount("CLOSED") },
                ]}
                dots={{ OPEN: "live" }}
                aside={<>
                  {state.responses.length ? <span className={styles.responseCount}>받은 응답 <b>{state.responses.length}</b>건</span> : null}
                  {/* 시안 12: 검토할 것은 필터 줄 오른쪽의 한 알약이다. 누르면 「응답·검토」 탭으로 간다. */}
                  {reviewTotal || ungradedQuiz ? (
                    <span role="status" className={styles.reviewStatus}><button type="button" className={styles.reviewChip} id="moderation-status" data-review-chip="" onClick={() => { setDrawerTab("all"); showReviewTab(true, true); }}>
                      <span aria-hidden="true">💬</span>
                      {reviewTotal && !reviewPhotos && !reviewPosts && !ungradedQuiz ? `질문 ${reviewQuestions}개 검토` : `검토할 것 ${reviewTotal + ungradedQuiz}`}
                      <small className="sr-only">{[reviewQuestions ? `질문 ${reviewQuestions}` : "", reviewPhotos ? `사진 ${reviewPhotos}` : "", reviewPosts ? `글 ${reviewPosts}` : "", ungradedQuiz ? `퀴즈 채점 ${ungradedQuiz}` : ""].filter(Boolean).join(" · ")} · 응답·검토로 이동</small>
                    </button></span>
                  ) : <span id="moderation-status" className={styles.reviewLineQuiet} role="status" tabIndex={-1}>참가자가 올린 질문·사진·글 중 검토할 항목이 없습니다.</span>}
                </>}
              />
              {(totalEvents > 0 || hasProgramFilter) ? (
                <label>
                  <span className="sr-only" id="program-search-label">프로그램 검색</span>
                  <input
                    aria-labelledby="program-search-label"
                    type="search"
                    placeholder="이벤트 이름·유형 검색"
                    value={programQuery}
                    disabled={selectingLocked} onChange={(event) => setProgramQuery(event.target.value)}
                  />
                </label>
              ) : null}
            </div>
            {hasProgramFilter ? (
              <p className={styles.resultCount} role="status">
                검색·필터 결과 {visibleModules.length + visibleDrawEvents.length}개 · 전체 {totalEvents}개{" "}
                <ProductButton type="button" variant="ghost" onClick={clearProgramFilters}>검색·필터 지우기</ProductButton>
              </p>
            ) : null}
            <div className={styles.programHead} aria-hidden="true"><span>이벤트</span><span>유형</span><span>참여 상태</span><span>응답</span></div>
            <ul className={styles.studioChoices}>
              {moduleGroups.flatMap(group => [
                ...group.modules.map((module): ProgramRowItem => ({
                  key: module.id, title: module.title, icon: module.type, typeLabel: module.type === "poll" && (module as { pollStyle?: string }).pollStyle === "ranking" ? "득표순 보기" : typeLabel(module.type), status: module.status, kind: module.type,
                  count: module.type === "qa" ? state.questions.filter(question => question.moduleId === module.id).length : state.responses.filter(response => response.moduleId === module.id).length,
                  unit: module.type === "qa" ? "개 질문" : module.type === "poll" ? "표" : "건",
                  onAir: screenAirKind(state.screen, { kind: "module", id: module.id, type: module.type, firstPhotoId: photoModule?.id ?? null }) === "this" && line.kind === "on",
                })),
                ...group.draws.map((event): ProgramRowItem => ({
                  key: event.key, title: event.title, icon: event.icon, typeLabel: event.typeLabel, status: event.status, kind: event.kind,
                  count: event.count, unit: event.unit,
                  onAir: screenAirKind(state.screen, event.kind === "stage" ? { kind: "stage", programId: event.key.replace(/^stage:/u, "") } : { kind: "none" }) === "this" && line.kind === "on",
                })),
              ]).map(item => <ProgramListRow key={item.key} item={item} selected={selectedId === item.key} disabled={selectingLocked || writeLocked} onChoose={() => chooseProgram(item.key, true)}
                {...(state.canManage && (!item.key.startsWith("stage:") ? state.modules.some((module) => module.id === item.key) : item.kind === "stage") ? { onRemove: () => askRemove(item.key) } : {})} />)}
            </ul>
            {state.screen.screenOn ? <p className={styles.listNote}><InfoIcon /> 이벤트를 선택하거나 관객 화면을 새 창으로 열어도 현재 송출은 유지됩니다.</p> : null}
            {visibleModules.length > moduleLimit ? <ProductButton type="button" variant="ghost" onClick={revealMoreModules}>더 보기 ({visibleModules.length - moduleLimit})</ProductButton> : null}
            </section>
            <section className={styles.studioSelected} ref={selectedSectionRef} aria-label="선택한 프로그램">
            <h2 tabIndex={-1}>선택한 프로그램</h2>
            {stageNote ? <p className={styles.help} role="note">{stageNote}</p> : null}
            {visibleModules.length + visibleDrawEvents.length ? (
              <>
                {moduleGroups.map((group) => (
                  <div key={group.key} className={styles.moduleGroup}>
                    <ul className={styles.moduleList}>
                      {group.modules.map((module) => (
                        <ModuleCard
                          key={module.id}
                          selected={selectedId === module.id}
                          module={module}
                          rewardCount={module.type === "draw" ? (state.drawEvents.moduleRewards[module.id] ?? 0) : null}
                          reviewCount={module.type === "qa" ? state.questions.filter((question) => question.moduleId === module.id && questionNeedsReview(question)).length : module.type === "photo" ? reviewPhotos : module.type === "board" ? reviewPosts : 0}
                          rewardsHref={`/console/events/${encodeURIComponent(eventId)}/rewards`}
                          featureOn={state.features.includes(module.type)}
                          // 2026-12-22 owner: 화면에 띄우기는 라이브 이벤트 현황의 실행 팝업 하나로. 현황 카드가 없는 사진만 여기서 띄운다.
                          screenAction={module.type === "photo" ? moduleScreenAction(module) : null}
                          followScreens={followScreens}
                          previewSlot={selectedId === module.id && module.type !== "quiz" && selectedAirKind === "this" ? screenPreviewSlot : null}
                          screenControls={selectedId === module.id && module.type !== "quiz" ? screenExtraControls : null}
                          screen={state.screen}
                          eventName={state.eventName}
                          onBack={backToProgramList}
                          listName={kind ? "전체 이벤트" : undefined}
                          {...(state.canManage ? { onRemove: () => askRemove(module.id) } : {})}
                          screenMode={!state.screen.screenOn ? "off" : selectedId === module.id && line.kind === "on" ? (selectedAirKind === "this" ? "this" : selectedAirKind === "other" ? "other" : "idle") : "idle"}
                          otherName={line.name}
                          canShowOnScreen={state.screen.screenOn && state.canDisplay}
                          entries={state.drawEntries.filter((entry) => entry.moduleId === module.id)}
                          eventId={eventId}
                          busy={busy}
                          locked={writeLocked || questionEditRetry !== null || questionRejectRetry !== null || questionManageRetry !== null || otherQuestionReceipt || otherEditReceipt || moduleSaveRetry !== null || otherModuleReceipt}
                          responses={state.responses.filter((response) => response.moduleId === module.id).length}
                          moduleResponses={state.responses.filter((response) => response.moduleId === module.id)}
                          questions={state.questions.filter((question) => question.moduleId === module.id)}
                          photos={state.photos}
                          posts={state.posts}
                          drawCounts={drawCounts}
                          setDrawCounts={setDrawCounts}
                          drawFailure={drawFailure?.id === module.id ? drawFailure : null}
                          answerDrafts={answerDrafts}
                          onAnswerChange={onAnswerChange}
                          questionConflict={questionConflict}
                          onRefreshQuestionConflict={() => void refreshQuestionConflict()}
                          onResolveQuestionConflict={resolveQuestionConflict}
                          answerFailure={answerFailure}
                          rejectDrafts={rejectDrafts}
                          setRejectDrafts={(updater) => { setRejectDrafts(updater); setRejectFailure(null); }}
                          rejectFailure={rejectFailure}
                          qaFilter={qaFilter}
                          onQaFilter={setQaFilter}
                          photoFilter={photoFilter}
                          onPhotoFilter={setPhotoFilter}
                          postFilter={postFilter}
                          onPostFilter={setPostFilter}
                          onEdit={() => openEdit(module)}
                          closeHref={closeHref}
                          returnLink={handoffReturn?.moduleId === module.id ? handoffReturn : undefined}
                          statusPending={statusPending?.id === module.id ? statusPending : null}
                          onRequestStatus={status => requestStatusChange(module, status)}
                          onConfirmStatus={(withScreen = false, takeDown = false) => {
                            const pending = statusPending;
                            if (pending && pending.id === module.id) void changeStatus(module, pending, withScreen, takeDown);
                          }}
                          onCancelStatus={() => setStatusPending(null)}
                          revealPending={revealPendingId === module.id}
                          onRequestReveal={() => requestQuizReveal(module)}
                          onConfirmReveal={(showOnScreen) => void revealQuiz(module, showOnScreen)}
                          onCancelReveal={() => setRevealPendingId(null)}
                          drawPending={drawPending?.id === module.id ? drawPending : null}
                          onRequestDraw={() => requestDraw(module)}
                          onConfirmDraw={() => {
                            const pending = drawPending;
                            if (pending && pending.id === module.id) void runDraw(module, pending.count);
                          }}
                          onCancelDraw={() => setDrawPending(null)}
                          publishPending={publishPending?.moduleId === module.id ? publishPending.draw : null}
                          onRequestPublishDraw={() => requestDrawPublish(module)}
                          onConfirmPublishDraw={() => {
                            if (publishPending?.moduleId === module.id) void publishDraw(module, publishPending.draw);
                          }}
                          onCancelPublishDraw={() => setPublishPending(null)}
                          photoPending={photoPending}
                          onRequestModeratePhoto={(photo, status) => requestPhotoModeration(photo, status)}
                          onConfirmModeratePhoto={(photo, status) => void moderatePhoto(photo, status)}
                          onCancelModeratePhoto={() => setPhotoPending(null)}
                          onImportPhotos={importPhotosToReport}
                          postPending={postPending}
                          onRequestModeratePost={(post, status) => requestPostModeration(post, status)}
                          onConfirmModeratePost={(post, status) => void moderatePost(post, status)}
                          onCancelModeratePost={() => setPostPending(null)}
                          onManageQuestion={askManageQuestion}
                          onApproveQuestionEdit={(question) => {
                            if (!question.pendingEdit) return;
                            const payload = { id: question.id, expectedEditId: question.pendingEdit.id,
                              expectedText: question.text, expectedAnswer: question.answer, expectedNewText: question.pendingEdit.text };
                            confirmAction.ask({ summary: `“${question.pendingEdit.text}”${roParticle(question.pendingEdit.text)} 바꾸는 수정안을 승인할까요?`, confirmLabel: "수정안 승인", run: () => { void approveQuestionEdit(payload); } });
                          }}
                          onRejectQuestionEdit={(question, reason) => {
                            if (!question.pendingEdit) return;
                            if (!reason.trim()) {
                              setRejectFailure({ id: question.id, editId: question.pendingEdit.id, field: "reason", message: "반려 사유를 입력하세요." });
                              document.getElementById(`reject-reason-${question.id}`)?.focus();
                              return;
                            }
                            void rejectQuestionEdit({ id: question.id, expectedEditId: question.pendingEdit.id,
                              expectedText: question.text, expectedAnswer: question.answer, expectedNewText: question.pendingEdit.text, reason: reason.trim() });
                          }}
                        />
                      ))}
                      {group.draws.map((event) => (
                        <DrawEventRow
                          key={event.key}
                          selected={selectedId === event.key}
                          event={event}
                          eventId={eventId}
                          featureOn={state.features.includes(event.featureKey)}
                          canRun={state.canRunDraws}
                          screenAction={null}
                          closeHref={closeHref}
                          previewSlot={selectedId === event.key ? screenPreviewSlot : null}
                          screenControls={selectedId === event.key ? screenExtraControls : null}
                          {...(state.canManage && event.kind === "stage" ? { onRemove: () => askRemove(event.key), removeDisabled: busy !== null || writeLocked } : {})}
                        />
                      ))}
                    </ul>
                  </div>
                ))}
              </>
            ) : (
              <ConsoleEmptyState
                kind="filtered"
                title="조건에 맞는 프로그램이 없습니다."
                description="검색어·상태 조건을 바꾸거나 지우고 다시 찾아보세요."
                action={<ProductButton type="button" variant="ghost" onClick={clearProgramFilters}>검색·필터 지우기</ProductButton>}
              />
            )}
            </section>
            </div>
            {inKind("quiz") && state.features.includes("quiz") && state.modules.some((module) => module.type === "quiz") && (kind === "quiz" || (detailOpen && selectedModule?.type === "quiz")) ? (
              <QuizLivePanel
                eventId={eventId}
                key={`${eventId}:${state.quizConfig.menuTitle}:${state.quizConfig.textColor}:${state.quizConfig.bgColor}`}
                quizzes={state.modules.filter((module) => module.type === "quiz").map((module) => ({ id: module.id, title: module.title, order: module.order, revealed: module.revealed, answers: module.answers }))}
                sets={state.quizSets}
                live={state.quizLive}
                config={state.quizConfig}
                responseCounts={Object.fromEntries(state.modules.filter((module) => module.type === "quiz").map((module) => [module.id, state.responses.filter((response) => response.moduleId === module.id).length]))}
                locked={writeLocked || !state.canWritePrograms || state.archived || moduleSaveRetry !== null || otherModuleReceipt || busy !== null}
                send={(command, payload) => postCommand(command, payload)}
                reload={() => load(true)}
              />
            ) : null}
          </section>
        ) : (
          <section className={styles.emptyChooser} aria-label="프로그램 만들기">
            <h2 className={styles.emptyChooserTitle}>{kind === "photo" && state.photos.length
              ? `참가자가 올린 사진 ${state.photos.length}장이 있습니다. 「응답·검토」에서 승인하세요`
              : kind ? `아직 만든 ${kindName}${hasFinalConsonant(kindName) ? "이" : "가"} 없습니다. 첫 항목을 만들어 보세요` : "첫 프로그램을 만들어 보세요"}</h2>
            <p>종류를 고르면 해당 설정이 열립니다.</p>
            <TemplateGroups kind={kind} eventId={eventId} closeHref={closeHref} settingsHref={settingsHref} isTypeEnabled={isTypeEnabled} isDrawEnabled={(key) => state.features.includes(key)}
              disabled={writeLocked || Boolean(moduleSaveRetry) || otherModuleReceipt} onPickModule={openCreateOfType} />
          </section>
        )
      ) : null}
      </div>

      {state.canManage && reviewable ? (
        <div className={styles.tabPanel} data-programs-panel="review" data-workspace-section={REVIEW_TAB_ID}>
        {photoFirst ? (
        <section className={styles.listSection} id="review-drawer-title" tabIndex={-1} aria-labelledby={REVIEW_TAB_ID} data-photo-first="">
          <h2 id={REVIEW_TAB_ID} className="sr-only">참가자 사진</h2>
          <PhotoList review photos={state.photos} busy={busy} locked={writeLocked || questionEditRetry !== null || questionRejectRetry !== null || questionManageRetry !== null || otherQuestionReceipt || otherEditReceipt || moduleSaveRetry !== null} featureOn={state.features.includes("photo")} eventId={eventId} pending={photoPending} filter={photoFilter} onFilterChange={setPhotoFilter}
            onRequestModerate={(photo, status) => requestPhotoModeration(photo, status)} onConfirmModerate={(photo, status) => void moderatePhoto(photo, status)} onCancelModerate={() => setPhotoPending(null)} onImport={importPhotosToReport} />
        </section>
        ) : <ReviewDrawer
          eventId={eventId}
          modules={kindModules}
          questions={kind ? state.questions.filter((question) => kindModuleIds.has(question.moduleId)) : state.questions}
          photos={inKind("photo") ? state.photos : []}
          posts={inKind("board") ? state.posts : []}
          tab={drawerTab}
          shown={drawerOpen}
          responses={kind ? state.responses.filter((response) => kindModuleIds.has(response.moduleId)) : state.responses}
          onGrade={submitGrade}
          gradePending={gradeRetry !== null}
          quizLocked={moduleSaveRetry !== null || otherModuleReceipt || !state.features.includes("quiz")}
          onTab={setDrawerTab}
          busy={busy}
          locked={writeLocked || questionEditRetry !== null || questionRejectRetry !== null || questionManageRetry !== null || otherQuestionReceipt || otherEditReceipt}
          conflict={Boolean(questionConflict)}
          answerDrafts={answerDrafts}
          onAnswerChange={onAnswerChange}
          answerFailure={answerFailure}
          onManage={askManageQuestion}
          onOpenEdit={openQuestionEdit}
          photoPending={photoPending}
          onRequestPhoto={(photo, status) => requestPhotoModeration(photo, status)}
          onConfirmPhoto={(photo, status) => void moderatePhoto(photo, status)}
          onCancelPhoto={() => setPhotoPending(null)}
          postPending={postPending}
          onRequestPost={(post, status) => requestPostModeration(post, status)}
          onConfirmPost={(post, status) => void moderatePost(post, status)}
          onCancelPost={() => setPostPending(null)}
        />}
        </div>
      ) : null}

      {confirmAction.dialog}
      {removePending ? <ConsoleConfirm presentation="dialog" tone="danger" dialogTitle="삭제 확인" summary={removePending.summary} confirmLabel="삭제" busy={busy !== null} onConfirm={() => void confirmRemove()} onCancel={() => setRemovePending(null)} /> : null}
      {screenPending ? <ConsoleConfirm dialogTitle="대형 화면 확인" summary={screenConfirmSummary} confirmLabel="확인" busy={busy !== null} onCancel={() => setScreenPending(null)} onConfirm={() => { const pending = screenPending; setScreenPending(null); if (sameScreenOutput(pending.seen, state.screen)) void changeScreen(pending.target, { seen: pending.seen, hidden: pending.hidden, focusStatus: true }); else setFailure("대형 화면이 그사이 바뀌었습니다. 확인한 뒤 다시 선택하세요."); }} /> : null}

      {templateOpen && state.kind === "ready" && state.canManage ? (
        <TemplateChooser
          kind={kind}
          eventId={eventId}
          closeHref={closeHref}
          settingsHref={settingsHref}
          isTypeEnabled={isTypeEnabled}
          isDrawEnabled={(key) => state.features.includes(key)}
          disabled={writeLocked || Boolean(moduleSaveRetry) || otherModuleReceipt}
          onPickModule={openCreateOfType}
          onClose={() => setTemplateOpen(false)}
        />
      ) : null}

      {quizBulkOpen && state.kind === "ready" ? (
        <QuizBulkDialog
          locked={writeLocked || Boolean(moduleSaveRetry) || otherModuleReceipt}
          setsFull={state.quizSets.length >= 20}
          onSubmit={saveQuizBulk}
          onClose={() => setQuizBulkOpen(false)}
        />
      ) : null}

      {dialogOpen && state.kind === "ready" ? (
        <ModuleDialog
          name={quickCreate?.type === draft.type ? quickCreate.label.replace(/ 만들기$/u, "") : "프로그램"}
          draft={draft}
          busy={dialogBusy || checkingModuleSave}
          locked={writeLocked || Boolean(moduleSaveRetry) || otherModuleReceipt}
          frozen={Boolean(moduleSaveRetry) || otherModuleReceipt}
          recovery={moduleSaveRetry ? moduleSaveRecovery() : null}
          typeEnabled={isTypeEnabled(draft.type)}
          isTypeEnabled={isTypeEnabled}
          settingsHref={settingsHref}
          failure={dialogFailure}
          fieldError={dialogFieldError}
          canClose={confirmDialogClose}
          onChange={setDraft}
          onClose={() => {
            if (!dialogBusy) setDialogOpen(false);
          }}
          onSubmit={saveModule}
          followUp={draft.id ? null : createFollowUpFor(draft.type)}
          onFollowUp={(next) => { createFollowUpRef.current = next; }}
        />
      ) : null}
    </ConsolePage>
  );
}

// One quiet line and one number per row, plus an optional thin meter, so the
// list reads at a glance. Everything is derived from the loaded workspace.
type RowSummary = { line: string; warn: string | null; count: number | null; unit: string; meter: number[] | null; meterLabel: string | null };

function rowSummary(module: Module, moduleResponses: Response[], questions: Question[], photos: Photo[], posts: Post[]): RowSummary {
  const type = typeLabel(module.type);
  const answers = moduleResponses.map((response) => response.answer);
  switch (module.type) {
    case "poll": {
      const tally = module.options.map((option) => answers.filter((answer) => answer === option).length);
      const total = moduleResponses.length;
      const top = tally.length && total ? tally.indexOf(Math.max(...tally)) : -1;
      return {
        line: top >= 0 && tally[top] > 0 ? `${type} · 1위 ${module.options[top]} ${Math.round((tally[top] / total) * 100)}%` : `${type} · 선택지 ${module.options.length}개`,
        warn: null, count: total, unit: "응답",
        meter: total ? tally.slice(0, 3).map((value) => Math.round((value / total) * 100)) : null,
        meterLabel: total ? `선택지별 득표 비율 ${tally.map((value) => `${Math.round((value / total) * 100)}%`).join(", ")}` : null,
      };
    }
    case "quiz": {
      const { right } = quizGradeCounts(module, moduleResponses);
      const rate = answers.length ? Math.round((right / answers.length) * 100) : null;
      return { line: rate === null ? type : `${type} · 정답률 ${rate}%`, warn: null, count: answers.length, unit: "응답", meter: rate === null ? null : [rate], meterLabel: rate === null ? null : `정답률 ${rate}%` };
    }
    case "survey":
      return { line: type, warn: null, count: moduleResponses.length, unit: "응답", meter: null, meterLabel: null };
    case "qa": {
      const approved = questions.filter((question) => question.approved).length;
      const rate = questions.length ? Math.round((approved / questions.length) * 100) : null;
      return { line: `${type} · 공개 ${approved}`, warn: null, count: questions.length, unit: "질문", meter: rate === null ? null : [rate], meterLabel: rate === null ? null : `공개 비율 ${rate}%` };
    }
    case "draw": {
      const winners = module.drawHistory.reduce((total, result) => total + result.winners.length, 0);
      const latest = module.drawHistory[0] ?? null;
      return {
        line: module.drawHistory.length ? `${type} · 당첨 ${winners}명` : type,
        warn: latest && !latest.published ? "결과 미공개" : null,
        count: module.drawHistory.length, unit: "회", meter: null, meterLabel: null,
      };
    }
    case "photo": {
      const approved = photos.filter((photo) => photo.status === "APPROVED").length;
      const rate = photos.length ? Math.round((approved / photos.length) * 100) : null;
      return { line: `${type} · 승인 ${approved}`, warn: null, count: photos.length, unit: "장", meter: rate === null ? null : [rate], meterLabel: rate === null ? null : `승인 비율 ${rate}%` };
    }
    case "board": {
      const approved = posts.filter((post) => post.status === "APPROVED").length;
      return { line: `${type} · 승인 ${approved}`, warn: null, count: posts.length, unit: "글", meter: null, meterLabel: null };
    }
    default:
      return { line: type, warn: null, count: moduleResponses.length, unit: "응답", meter: null, meterLabel: null };
  }
}

// "Prepared" is only what the type needs to run, read from saved content.
function moduleConfigured(module: Module): boolean {
  switch (module.type) {
    case "poll": return module.options.length >= 2;
    case "quiz": return quizAnswerList(module).length > 0;
    case "survey": return module.questions.length > 0;
    default: return true;
  }
}

// A module whose content attendees already touched keeps its questions
// locked: the server rejects module.save with 409, so the UI disables
// editing with the same guidance instead of letting the save fail.
// One short line beside the disabled 편집 button: why it is off and what to do instead.
function editLockReason(module: Module, responseCount: number, questions: Question[]): string | null {
  if (module.type === "qa") return questions.length ? "접수된 질문이 있어 설정을 바꿀 수 없습니다. 질문과 답변은 아래에서 관리하세요." : null;
  if (module.type === "draw") return module.drawHistory.length ? "럭키드로우 기록이 있어 설정을 바꿀 수 없습니다. 새 콘텐츠로 만드세요." : null;
  if (module.type === "photo" || module.type === "board") return null;
  return responseCount > 0 ? "받은 응답이 있어 설정을 바꿀 수 없습니다. 새 콘텐츠로 만드세요." : null;
}

function ModuleCard(props: {
  selected: boolean;
  /** Linked reward count; null when this type has no reward path. */
  rewardCount: number | null;
  reviewCount: number;
  rewardsHref: string;
  returnLink?: { label: string; href: string };
  closeHref: (target: string) => string;
  module: Module;
  featureOn: boolean;
  /** 대형 화면에 띄우기 / 내리기 for this row; null when the account or the row cannot. */
  screenAction: ScreenActionProps | null;
  /** 이 화면을 따라가는 독립 스크린 수(없으면 null): 대형 화면에 띄우고 시작하는 확인이 알린다. */
  followScreens?: FollowScreens;
  /** 통합 작업판: the selected row's large-screen preview (under the name line) and the screen utility group (under the action line). */
  previewSlot?: ReactNode;
  screenControls?: ReactNode;
  /** The reviewed venue-screen read this list was drawn from (only for the direct-start guard). */
  screen: ProgramScreen;
  eventId: string;
  busy: string | null;
  locked: boolean;
  responses: number;
  moduleResponses: Response[];
  questions: Question[];
  photos: Photo[];
  posts: Post[];
  drawCounts: Record<string, string>;
  setDrawCounts: (updater: (current: Record<string, string>) => Record<string, string>) => void;
  drawFailure: { id: string; message: string; field: string | null } | null;
  answerDrafts: Record<string, string>;
  onAnswerChange: (question: Question, value: string) => void;
  questionConflict: QuestionConflict | null;
  onRefreshQuestionConflict: () => void;
  onResolveQuestionConflict: (choice: "mine" | "latest") => void;
  answerFailure: { id: string; message: string; field: string | null } | null;
  rejectDrafts: Record<string, string>;
  setRejectDrafts: (updater: (current: Record<string, string>) => Record<string, string>) => void;
  rejectFailure: { id: string; editId: string; message: string; field: string | null } | null;
  qaFilter: "all" | "unanswered" | "pending" | "approved" | "edits";
  onQaFilter: (filter: "all" | "unanswered" | "pending" | "approved" | "edits") => void;
  photoFilter: "all" | "PENDING" | "APPROVED" | "HIDDEN";
  onPhotoFilter: (filter: "all" | "PENDING" | "APPROVED" | "HIDDEN") => void;
  postFilter: "all" | "PENDING" | "APPROVED" | "HIDDEN";
  onPostFilter: (filter: "all" | "PENDING" | "APPROVED" | "HIDDEN") => void;
  onEdit: () => void;
  statusPending: DirectStartPending | null;
  onRequestStatus: (status: DirectStartPending["status"]) => void;
  onConfirmStatus: (withScreen?: boolean, takeDown?: boolean) => void;
  onCancelStatus: () => void;
  revealPending: boolean;
  onRequestReveal: () => void;
  onConfirmReveal: (showOnScreen: boolean) => void;
  onCancelReveal: () => void;
  drawPending: { id: string; count: number } | null;
  onRequestDraw: () => void;
  onConfirmDraw: () => void;
  onCancelDraw: () => void;
  publishPending: DrawResult | null;
  onRequestPublishDraw: () => void;
  onConfirmPublishDraw: () => void;
  onCancelPublishDraw: () => void;
  photoPending: { id: string; status: "APPROVED" | "HIDDEN" } | null;
  onRequestModeratePhoto: (photo: Photo, status: "APPROVED" | "HIDDEN") => void;
  onConfirmModeratePhoto: (photo: Photo, status: "APPROVED" | "HIDDEN") => void;
  onCancelModeratePhoto: () => void;
  onImportPhotos?: (photoIds: string[]) => Promise<string | null>;
  postPending: { id: string; status: "APPROVED" | "HIDDEN" } | null;
  onRequestModeratePost: (post: Post, status: "APPROVED" | "HIDDEN") => void;
  onConfirmModeratePost: (post: Post, status: "APPROVED" | "HIDDEN") => void;
  onCancelModeratePost: () => void;
  onManageQuestion: (question: Question, approved: boolean) => void;
  onApproveQuestionEdit: (question: Question) => void;
  onRejectQuestionEdit: (question: Question, reason: string) => void;
  /** 시안 14·17·18·19 상세 머리·미리보기·추첨 대상. */
  eventName: string;
  listName?: string;
  onBack: () => void;
  /** 상세 머리의 삭제(owner 2026-12-22). 권한이 없으면 없다. */
  onRemove?: () => void;
  /** 대형 화면 상태: 이 프로그램이 나가는 중(this) · 다른 프로그램이 나가는 중(other) · 기본 안내(idle) · 꺼짐(off). */
  screenMode: "this" | "other" | "idle" | "off";
  otherName: string;
  canShowOnScreen: boolean;
  entries: DrawEntry[];
}) {
  const { module } = props;
  const entryDraw = module.type === "draw" && module.entryMode === "ENTRY";
  const [showAllEntries, setShowAllEntries] = useState(false);
  const [revealOnScreen, setRevealOnScreen] = useState(true);
  const lockReason = editLockReason(module, props.responses, props.questions);
  const latestDraw = module.drawHistory[0] ?? null;
  const reviewedDraw = props.publishPending;
  const reviewedNames = reviewedDraw?.winners.slice(0, 3).map((winner) => winner.name || "이름 미등록").join(", ");
  const reviewedOthers = Math.max(0, (reviewedDraw?.winners.length ?? 0) - 3);
  // Reopened 2026-11-24 (H4): the confirmation names the event and says what the change does
  // for attendees, and its button is a plain "시작하기" instead of "시작한다".
  // W27 direct start: a supported start names the old output it replaces (or
  // the plain start when there is nothing to replace on the screen). Prior
  // programs keep running: a direct start never names an earlier program as
  // something it stops.
  // 마감 확인 창의 단추는 누른 단추와 같은 이름이다(투표 마감 → 투표 마감).
  const closeLabel = module.type === "poll" ? "투표 마감" : module.type === "qa" ? "질문 접수 마감" : module.type === "draw" ? (entryDraw ? "응모 마감" : "추첨 마감") : module.type === "survey" ? "설문 마감" : module.type === "quiz" ? "응답만 마감" : "접수 마감";
  const statusConfirm = props.statusPending
    ? props.statusPending.status === "OPEN"
      ? props.statusPending.screen
        ? { summary: `‘${module.title}’ ${module.type === "poll" ? "투표를" : "퀴즈를"} 시작할까요? 지금 대형 화면: ${props.statusPending.previousLabel}. ${props.statusPending.expectedDisplay.hidden ? "화면 가림은 유지됩니다." : "화면 없이 시작하면 대형 화면은 그대로입니다."}`, label: "대형 화면에 띄우고 시작" }
        : { summary: `‘${module.title}’ 프로그램을 시작할까요? 시작하면 참가자 화면에 공개됩니다. 대형 화면은 지금 나가는 화면 그대로 둡니다.`, label: "시작하기" }
      : props.statusPending.status === "CLOSED"
        ? !props.statusPending.screen && props.statusPending.onAir
          ? { summary: `‘${module.title}’ 프로그램을 마감할까요? 마감하면 참가자는 더 이상 참여할 수 없습니다. ${props.statusPending.masked ? "대형 화면은 가린 상태이지만 이 프로그램이 걸려 있어" : "지금 대형 화면에 나가고 있어"}, 두면 그대로 남고 내리면 기본 안내로 돌아갑니다.`, label: "화면은 두고 마감" }
          : { summary: `‘${module.title}’ 프로그램을 마감할까요? 마감하면 참가자는 더 이상 참여할 수 없습니다.`, label: closeLabel }
        : { summary: `‘${module.title}’ 프로그램을 준비 중으로 되돌릴까요?`, label: "준비 중으로 되돌리기" }
    : null;
  // The confirmation sits under the row head, next to the button that asked for it: an
  // open row would otherwise push it a screen below.
  const detailsRef = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (props.selected && detailsRef.current) detailsRef.current.open = true;
  }, [props.selected, Boolean(statusConfirm)]); // eslint-disable-line react-hooks/exhaustive-deps
  const summary = rowSummary(module, props.moduleResponses, props.questions, props.photos, props.posts);
  const state = module.status === "OPEN" ? "live" : module.status === "CLOSED" ? "done" : "prep";
  // A revealed quiz stays closed: its answer is public, so the server refuses to reopen it.
  const revealedQuiz = module.type === "quiz" && module.revealed;
  // 추첨한 응모는 다시 열 수 없다(서버 규칙 DRAW_ENTRY_CLOSED): 버튼을 아예 두지 않는다.
  const entryDrawn = entryDraw && module.drawHistory.length > 0;
  const rowAction = module.status === "DRAFT" ? { label: "시작", to: "OPEN" as const } : module.status === "CLOSED" && !revealedQuiz && !entryDrawn ? { label: "다시 열기", to: "OPEN" as const } : module.status === "OPEN" ? { label: "프로그램 종료", to: "CLOSED" as const } : null;
  const headLabel = rowAction ? (rowAction.to === "CLOSED" ? closeLabel : rowAction.label) : null;
  // 종료 cuts attendee participation and is hard to undo, so it is the destructive role (U1) and its
  // confirmation starts on the safe choice; 시작 / 다시 열기 keep primary / ghost.
  const actionsDisabled = props.busy !== null || props.locked || !props.featureOn;
  const facts: EventFacts = {
    status: module.status,
    configured: moduleConfigured(module),
    hasResult: module.type === "draw" ? module.drawHistory.length > 0 : module.status === "CLOSED",
    rewardCount: props.rewardCount,
  };
  const pill = eventPill(facts, props.reviewCount);
  // ---- 시안 14·17·18·19: 상세 화면의 칸들 ----
  const total = props.moduleResponses.length;
  const stageNote = props.screenMode === "off" ? "대형 화면이 꺼져 있습니다. 행사 설정에서 켜면 띄울 수 있습니다."
    : props.screenMode === "other" ? `지금 대형 화면에는 다른 프로그램(${props.otherName})이 나가고 있습니다. 띄우면 그 화면이 이 화면으로 바뀝니다.`
    : props.screenMode === "idle" ? (module.type === "poll" ? "투표 결과를 띄우면 행사 기본 안내가 이 화면으로 바뀝니다." : module.type === "quiz" ? "문제를 띄우면 행사 기본 안내가 이 화면으로 바뀝니다." : "승인한 질문을 띄우면 행사 기본 안내가 이 화면으로 바뀝니다.")
    : null;
  const stageInMain = module.type === "poll" || module.type === "quiz";
  const stageBlock = module.type === "poll" || module.type === "quiz" || module.type === "qa" ? (
    <StageBlock onAir={props.screenMode === "this"} hasStage note={stageNote}>
      {props.screenMode === "this" && props.previewSlot ? props.previewSlot : (
        <StagePreview module={module} eventName={props.eventName} responses={props.moduleResponses} questions={props.questions} />
      )}
    </StageBlock>
  ) : null;
  const pollRanked = module.type === "poll"
    ? rankRows(module.options, module.options.map((option) => props.moduleResponses.filter((response) => response.answer === option).length))
    : [];
  const pollCard = module.type === "poll" ? (
    <section className={detailStyles.statusCard} aria-label="응답 현황">
      <h4 className={detailStyles.statusTitle}>응답 현황</h4>
      <p className={detailStyles.bigCount}><strong>{total}<small>표</small></strong><span>1인 1표</span></p>
      {pollRanked.length ? (
        <ol className={detailStyles.rankList}>
          {pollRanked.map((row) => <li key={row.name}><b>{row.rank}</b><span>{row.name}</span><span>{row.count}표</span></li>)}
        </ol>
      ) : <p className={styles.help}>선택지가 없습니다.</p>}
    </section>
  ) : null;
  const choiceLetter = module.quizKind === "choice" ? "ABCDEF"[Math.max(0, module.options.indexOf(module.answer))] ?? "" : "";
  const quizAnswerText = module.quizKind === "choice" && choiceLetter ? `${choiceLetter}. ${module.answer}` : quizAnswerList(module).join(" · ");
  const canReveal = module.type === "quiz" && module.status !== "DRAFT" && !module.revealed;
  const quizCard = module.type === "quiz" ? (
    <section className={detailStyles.statusCard} aria-label="퀴즈 진행">
      <h4 className={detailStyles.statusTitle}>지금까지 받은 답</h4>
      <p className={detailStyles.bigCount}><strong>{total}<small>개</small></strong></p>
      <p className={detailStyles.secret}><span aria-hidden="true">🙈</span><span><b>진행자만 볼 수 있어요</b> · 정답 {quizAnswerText || "확인 필요"}</span></p>
      {module.revealed ? <p className={detailStyles.statusNote}>정답을 공개했습니다. 정답을 공개한 퀴즈는 다시 열 수 없습니다.</p> : null}
      {canReveal ? (
        <div className={detailStyles.primaryRow}>
          <label className={detailStyles.check}>
            <input type="checkbox" checked={revealOnScreen && props.canShowOnScreen} disabled={!props.canShowOnScreen || props.busy !== null} onChange={(event) => setRevealOnScreen(event.target.checked)} />
            <span>공개할 때 행사장 화면에도 표시</span>
          </label>
          <ProductButton type="button" variant="primary" disabled={actionsDisabled || props.revealPending} onClick={props.onRequestReveal}>{module.status === "OPEN" ? "마감하고 정답 공개" : "정답 공개"}</ProductButton>
          {module.status === "OPEN" ? <ProductButton type="button" variant="secondary" disabled={actionsDisabled || !!props.statusPending} onClick={() => props.onRequestStatus("CLOSED")}>응답만 마감</ProductButton> : null}
        </div>
      ) : null}
      {props.revealPending ? (
        <ConsoleConfirm
          summary={`‘${module.title}’ 정답을 공개할까요? ${module.status === "OPEN" ? "응답 받기를 마감하고, " : ""}정답을 공개한 뒤에는 응답을 다시 받을 수 없습니다.${revealOnScreen && props.canShowOnScreen ? " 행사장 화면에도 정답이 나갑니다." : ""}`}
          confirmLabel="정답 공개"
          busy={props.busy !== null}
          onConfirm={() => props.onConfirmReveal(revealOnScreen && props.canShowOnScreen)}
          onCancel={props.onCancelReveal}
        />
      ) : null}
      <ResultSummary module={module} moduleResponses={props.moduleResponses} locked={props.locked || props.busy !== null || !props.featureOn} questions={props.questions} photos={props.photos} posts={props.posts} />
    </section>
  ) : null;
  // 간단 추첨: 응모 방식은 응모한 참가자(마감 후 추첨), 기존 방식은 지금 입장 중인 참가자(진행 중 추첨).
  const drawRunnable = entryDraw ? module.status === "CLOSED" : module.status === "OPEN";
  const drawCount = Math.min(20, Math.max(1, Math.trunc(Number(props.drawCounts[module.id] ?? "1")) || 1));
  const setDrawCount = (next: number) => props.setDrawCounts((current) => ({ ...current, [module.id]: String(Math.min(20, Math.max(1, next))) }));
  const sortedEntries = [...props.entries].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const shownEntries = showAllEntries ? sortedEntries : sortedEntries.slice(0, 5);
  const drawTarget = module.type === "draw" ? (
    <section className={detailStyles.drawTarget} aria-label="추첨 대상">
      <h4 className={detailStyles.drawTargetTitle}>추첨 대상</h4>
      {entryDraw ? (
        <>
          <p className={detailStyles.bigNumber}><strong>{sortedEntries.length}</strong><span>명 · 이 이벤트에 응모한 참가자</span></p>
          {sortedEntries.length ? (
            <>
              <table className={detailStyles.entryTable}>
                <thead><tr><th scope="col">참가자</th><th scope="col">응모 시각</th><th scope="col">대상 여부</th></tr></thead>
                <tbody>
                  {shownEntries.map((entry) => (
                    <tr key={entry.id}><td>{maskParticipantName(entry.name)}</td><td>{entryTime(entry.at)}</td><td><span className={detailStyles.okChip}>✓ 추첨 대상</span></td></tr>
                  ))}
                </tbody>
              </table>
              <div className={detailStyles.tableFoot}>
                <span>{showAllEntries ? `전체 응모 ${sortedEntries.length}명` : `최근 응모 ${shownEntries.length}명`}</span>
                {sortedEntries.length > 5 ? <ProductButton type="button" variant="ghost" aria-expanded={showAllEntries} onClick={() => setShowAllEntries((open) => !open)}>{showAllEntries ? "접기" : "전체 명단 ›"}</ProductButton> : null}
              </div>
            </>
          ) : <p className={styles.help}>{module.status === "DRAFT" ? "시작하면 참가자 화면에 「응모하기」가 나옵니다." : "아직 응모한 참가자가 없습니다."}</p>}
        </>
      ) : (
        <p className={detailStyles.bigNumber}><span>추첨하는 순간 행사장 안에 있는 참가자 전원이 대상입니다.{latestDraw ? ` 마지막 추첨의 대상은 ${latestDraw.poolCount}명이었습니다.` : ""}</span></p>
      )}
      {latestDraw ? (
        <p className={styles.detail}>
          최신 결과: {latestDraw.winners.map((winner) => winner.name || "이름 미등록").join(", ") || "당첨자 없음"}
          {latestDraw.published ? " · 공개됨" : " · 미공개"}
        </p>
      ) : <p className={styles.help}>아직 추첨 기록이 없습니다.</p>}
      <EventStepper steps={lifecycleSteps(facts)} rewardsHref={props.rewardsHref} rewardCount={props.rewardCount} />
    </section>
  ) : null;
  const drawCard = module.type === "draw" ? (
    <section className={detailStyles.statusCard} aria-label="당첨자 추첨">
      <h4 className={detailStyles.statusTitle}><GiftIcon className={detailStyles.crumbIcon} /> 당첨자 추첨</h4>
      <div role="group" aria-labelledby={`draw-count-label-${module.id}`} className={detailStyles.drawStepGroup}>
        <span id={`draw-count-label-${module.id}`} className={detailStyles.fieldLabel}>당첨 인원</span>
        <div className={detailStyles.stepper}>
          <button type="button" aria-label="당첨 인원 줄이기" disabled={props.busy !== null || drawCount <= 1} onClick={() => setDrawCount(drawCount - 1)}>−</button>
          <output id={`draw-count-${module.id}`} aria-live="polite" aria-invalid={props.drawFailure?.field === "count"}>{drawCount}명</output>
          <button type="button" aria-label="당첨 인원 늘리기" disabled={props.busy !== null || drawCount >= 20} onClick={() => setDrawCount(drawCount + 1)}>+</button>
        </div>
        <p className={detailStyles.hint}>한 번에 최대 20명까지 뽑을 수 있습니다.</p>
      </div>
      <p className={detailStyles.secret}><span aria-hidden="true">🙈</span><span><b>추첨 결과는 먼저 운영자에게 보입니다.</b> 결과 확인 후 공개 여부를 정하세요. 행사장 화면은 현재 안내를 유지합니다.</span></p>
      <div className={detailStyles.primaryRow}>
        <ProductButton type="button" variant="primary" disabled={props.busy !== null || props.locked || !props.featureOn || !drawRunnable || !!props.drawPending} onClick={props.onRequestDraw}>
          {props.busy === `draw:${module.id}` ? "실행 중…" : `${drawCount}명 추첨하기`}
        </ProductButton>
        {latestDraw && !latestDraw.published ? (
          <ProductButton type="button" variant="secondary" disabled={props.busy !== null || props.locked || !props.featureOn} onClick={props.onRequestPublishDraw}>
            {props.busy === `publish:${module.id}` ? "공개 중…" : "최신 결과 공개"}
          </ProductButton>
        ) : null}
      </div>
      <p className={detailStyles.statusNote}>대상과 인원을 한 번 더 확인한 뒤 실행합니다.</p>
      {props.drawPending ? (
        <ConsoleConfirm
          summary={`“${module.title}” 추첨을 ${props.drawPending.count}명으로 실행할까요? 이미 당첨된 참가자는 제외됩니다.`}
          confirmLabel="실행한다"
          busy={props.busy !== null}
          onConfirm={props.onConfirmDraw}
          onCancel={props.onCancelDraw}
        />
      ) : null}
      {reviewedDraw && reviewedDraw.id === latestDraw?.id && !latestDraw.published ? (
        <ConsoleConfirm
          summary={`당첨자 ${reviewedNames || "없음"}${reviewedOthers ? ` 외 ${reviewedOthers}명` : ""}의 결과를 참가자에게 공개할까요?`}
          confirmLabel="공개한다"
          busy={props.busy !== null}
          onConfirm={props.onConfirmPublishDraw}
          onCancel={props.onCancelPublishDraw}
        />
      ) : reviewedDraw && reviewedDraw.id !== latestDraw?.id ? (
        <p className={styles.fieldError} role="status">럭키드로우 결과가 바뀌었습니다. 최신 결과를 검토한 뒤 공개하세요.</p>
      ) : null}
      {!drawRunnable ? (
        <p className={styles.help}>{entryDraw ? (module.status === "DRAFT" ? "먼저 시작해 응모를 받으세요." : "응모를 마감한 뒤 추첨할 수 있습니다.") : "진행 중인 추첨만 실행할 수 있습니다. 먼저 시작하세요."}</p>
      ) : null}
      {props.drawFailure ? <p className={styles.fieldError} id={`draw-count-${module.id}-error`} role="alert">{props.drawFailure.message}</p> : null}
      <p className={styles.help}>
        간단 추첨은 응답자 중에서 바로 뽑습니다. 쿼터·등급·업체 대상 무대 럭키드로우와 경품 연동은{" "}
        <ProductLink href={props.closeHref(`/console/events/${encodeURIComponent(props.eventId)}/draws`)}>무대 진행</ProductLink>(럭키드로우)과 팀 투표 화면에서 관리합니다.
      </p>
    </section>
  ) : null;
  return (
    <li hidden={!props.selected} className={styles.moduleCard} data-status={module.status} data-feature-off={props.featureOn ? undefined : "true"} data-screen-action={props.screenAction ? "true" : undefined}>
      <details ref={detailsRef} open={props.selected} className={styles.moduleDetails}>
        <summary className={styles.moduleSummary} data-has-action={rowAction ? "true" : undefined}>
          <ProgramTypeIcon type={module.type} state={state} />
          <span className={styles.moduleName}>
            <span className={styles.moduleTitle}>{module.title}</span>
            <span className={styles.moduleLine}>
              <span>{summary.line}</span>
              {props.rewardCount !== null && props.rewardCount > 0 ? <span>경품 {props.rewardCount}</span> : null}
              {summary.warn ? <b className={styles.moduleWarn}>{summary.warn}</b> : null}
              {!props.featureOn ? <b className={styles.moduleWarn}>이 유형이 꺼져 있습니다</b> : null}
              <span className="sr-only"> · {statusLabel(module)}</span>
            </span>
          </span>
          <LifecycleMeter segments={lifecycleSegments(facts)} />
          <span className={styles.moduleCount}>{summary.count !== null && module.status !== "DRAFT" ? <><b>{summary.count}</b>{summary.unit}</> : null}</span>
          <StatusPill tone={eventPillTone(pill.tone)} dot={pill.tone === "live"} align="end">{pill.label}</StatusPill>
        </summary>
      <ProgramDetailHead
        module={module}
        titleId={`module-title-${module.id}`}
        listName={props.listName}
        onBack={props.onBack}
        backDisabled={props.busy !== null}
        actions={<>
          {module.type === "poll" || module.type === "quiz" || module.type === "survey" ? (
            <DownloadResponsesButton disabled={props.moduleResponses.length === 0}
              onDownload={() => downloadTextFile(responsesCsv(module, props.moduleResponses), responsesFilename(props.eventName, module.title))} />
          ) : null}
          {rowAction && headLabel && !(module.type === "quiz" && module.status === "OPEN") ? (
            <ProductButton type="button" variant={rowAction.to === "OPEN" && module.status === "DRAFT" ? "primary" : "secondary"} data-detail-status={rowAction.to}
              disabled={actionsDisabled || !!props.statusPending} onClick={() => props.onRequestStatus(rowAction.to)}>{headLabel}</ProductButton>
          ) : null}
          {props.onRemove ? <ProductButton type="button" variant="ghost" data-program-remove="" disabled={props.busy !== null || props.locked} onClick={props.onRemove}>삭제</ProductButton> : null}
        </>}
      />
      {props.statusPending && statusConfirm ? (
        <ConsoleConfirm
          summary={props.followScreens ? `${statusConfirm.summary}${props.statusPending.screen ? followScreenSuffix(props.followScreens, "대형 화면에 띄우면 ") : props.statusPending.status === "CLOSED" && props.statusPending.onAir ? followScreenSuffix(props.followScreens, "화면을 내리면 ") : ""}` : statusConfirm.summary}
          confirmLabel={statusConfirm.label}
          tone={props.statusPending.status === "CLOSED" ? "danger" : "default"}
          busy={props.busy !== null}
          secondary={props.statusPending.screen ? <ProductButton type="button" variant="ghost" disabled={actionsDisabled} onClick={() => props.onConfirmStatus(false)}>대형 화면 없이 시작</ProductButton>
            : props.statusPending.onAir ? <ProductButton type="button" variant="ghost" disabled={actionsDisabled} onClick={() => props.onConfirmStatus(false, true)}>마감하고 화면 내리기</ProductButton> : undefined}
          onConfirm={() => props.onConfirmStatus(props.statusPending?.screen === true)}
          onCancel={props.onCancelStatus}
        />
      ) : null}
      <div className={styles.opLayout} data-op-layout="" data-detail-type={module.type}>
      <div className={styles.opMain}>
      {stageInMain ? stageBlock : null}
        <div className={styles.moduleBody}>
          {module.type === "draw" ? drawTarget : null}
          {!props.featureOn ? (
            <p className={styles.featureOff} role="note">
              이 유형이 꺼져 있습니다.{" "}
              <ProductLink href={props.closeHref(`/console/events/${encodeURIComponent(props.eventId)}/settings#settings-features`)}>행사 설정</ProductLink>에서
              기능을 먼저 켜세요.
            </p>
          ) : null}


          {module.type === "quiz" ? (
            <p className={styles.detail}>
              퀴즈는 아래 「퀴즈 진행」에서 고른 화면에 한 문제씩 보입니다{" "}
              <ProductButton type="button" variant="secondary" onClick={() => {
                const panel = document.getElementById("quiz-live-panel");
                if (panel) { panel.scrollIntoView({ block: "start", behavior: "smooth" }); panel.focus({ preventScroll: true }); }
              }}>퀴즈 진행으로 이동</ProductButton>
            </p>
          ) : null}

      {module.type === "qa" ? (
        <QuestionList
          questions={props.questions}
          busy={props.busy}
          locked={props.locked}
          featureOn={props.featureOn}
          answerDrafts={props.answerDrafts}
          onAnswerChange={props.onAnswerChange}
          questionConflict={props.questionConflict}
          onRefreshQuestionConflict={props.onRefreshQuestionConflict}
          onResolveQuestionConflict={props.onResolveQuestionConflict}
          answerFailure={props.answerFailure}
          rejectDrafts={props.rejectDrafts}
          setRejectDrafts={props.setRejectDrafts}
          rejectFailure={props.rejectFailure}
          filter={props.qaFilter}
          onFilterChange={props.onQaFilter}
          onManage={props.onManageQuestion}
          onApproveEdit={props.onApproveQuestionEdit}
          onRejectEdit={props.onRejectQuestionEdit}
        />
      ) : null}
      {module.type === "photo" ? (
        <PhotoList photos={props.photos} busy={props.busy} locked={props.locked} featureOn={props.featureOn} eventId={props.eventId} pending={props.photoPending} filter={props.photoFilter} onFilterChange={props.onPhotoFilter} onRequestModerate={props.onRequestModeratePhoto} onConfirmModerate={props.onConfirmModeratePhoto} onCancelModerate={props.onCancelModeratePhoto} onImport={props.onImportPhotos} />
      ) : null}
      {module.type === "board" ? (
        <PostList posts={props.posts} busy={props.busy} locked={props.locked} featureOn={props.featureOn} pending={props.postPending} filter={props.postFilter} onFilterChange={props.onPostFilter} onRequestModerate={props.onRequestModeratePost} onConfirmModerate={props.onConfirmModeratePost} onCancelModerate={props.onCancelModeratePost} />
      ) : null}

        </div>
      </div>
      <aside className={styles.opSide} aria-label="진행">
      {module.type === "qa" ? stageBlock : null}
      {module.type === "poll" ? pollCard : module.type === "quiz" ? quizCard : module.type === "draw" ? drawCard : (
        <section className={styles.opStatus} aria-label="응답 현황">
          <h4 className={styles.opStatusTitle}>응답 현황</h4>
          <ResultSummary
            module={module}
            moduleResponses={props.moduleResponses}
            locked={props.locked || props.busy !== null || !props.featureOn}
            questions={props.questions}
            photos={props.photos}
            posts={props.posts}
          />
        </section>
      )}
      {props.screenAction && module.type !== "quiz" ? (
        <div className={styles.rowActions}>
          <ScreenAction action={props.screenAction} primary={!props.screenAction.onAir} label={module.type === "poll" ? "투표 결과 화면에 띄우기" : module.type === "qa" ? "승인한 질문 화면에 띄우기" : undefined} />
        </div>
      ) : null}
      {module.type === "poll" || module.type === "qa" ? <p className={detailStyles.statusNote}>{module.type === "qa" ? "승인만 하면 현재 송출은 유지됩니다." : "확인 후 행사장 화면에 표시합니다."}</p> : null}
        {props.screenControls ? <details className={styles.moreMenu} open>
          <summary>대형 화면</summary>
          {props.screenControls}
        </details> : null}

          <div className={styles.moduleFoot}>
            <ProductButton
              type="button"
              variant="secondary"
              disabled={lockReason !== null || props.locked || !props.featureOn}
              aria-describedby={lockReason ? `module-lock-${module.id}` : undefined}
              onClick={props.onEdit}
            >
              편집
            </ProductButton>
            {props.featureOn ? <ProductLink variant="ghost" href={`/console/events/${encodeURIComponent(props.eventId)}/live#style=${encodeURIComponent(module.id)}`}>화면 꾸미기</ProductLink> : null}
            {lockReason ? <span className={styles.lockHint} id={`module-lock-${module.id}`}>{lockReason}</span> : null}
          </div>

      </aside>
      </div>
      </details>
      {props.returnLink ? <ProductLink variant="secondary" className={styles.returnLink} href={props.returnLink.href}>{props.returnLink.label}</ProductLink> : null}
    </li>
  );
}

// Result summary uses the loaded workspace; quiz grading reuses the existing
// program write scope and the event-command receipt path. Option tallies (poll), free-text
// answer distribution plus 정답/오답/미채점 grading against the stored answer
// (quiz), per-question count + average reusing the reports snapshot math
// (survey),
// answered/unanswered counts (qa), and approved/pending counts (photo/board).
// Stamp has no dedicated store in this workspace, so it reports the response
// total like the default branch. Shown inline in the expanded row (no second
// fold); 진행/편집/잠금 rules live elsewhere and are untouched.
function ResultSummary(props: {
  module: Module;
  locked: boolean;
  moduleResponses: Response[];
  questions: Question[];
  photos: Photo[];
  posts: Post[];
}) {
  const { module } = props;
  if (module.type === "draw") return null;
  const total = props.moduleResponses.length;
  return (
    <section className={styles.resultSection} aria-label="결과">
      {module.type === "poll" ? (
        <ul className={styles.resultBars}>
          {module.options.length ? (
            (module.pollStyle === "ranking"
              ? rankRows(module.options, module.options.map((option) => props.moduleResponses.filter((response) => response.answer === option).length))
                .map((row) => ({ option: row.name, label: `${row.rank}위 ${row.name}` }))
              : module.options.map((option) => ({ option, label: option }))
            ).map(({ option, label }) => {
              const count = props.moduleResponses.filter((response) => response.answer === option).length;
              return (
                <li key={option}>
                  <span>{label}</span>
                  <span className={styles.resultBar} aria-hidden="true"><i style={{ width: `${total ? Math.round((count / total) * 100) : 0}%` }} /></span>
                  <span>{count}건 · {total ? Math.round((count / total) * 100) : 0}%</span>
                </li>
              );
            })
          ) : (
            <li>선택지가 없습니다.</li>
          )}
          <li className={styles.resultTotal}>전체 응답 {total}건</li>
        </ul>
      ) : null}
      {module.type === "quiz" ? (
        <>
          <p className={styles.detail}>{quizGradeSummary(module, props.moduleResponses)}</p>
          <p className={styles.detail}>자동 비교는 띄어쓰기와 대소문자, 전각·반각 차이를 무시한 일치 기준입니다. 수동 채점이 있으면 해당 결과를 우선합니다.</p>
          <p className={styles.detail}>응답별 수동 채점은 「응답·검토」 탭에서 합니다.</p>
          <p className={styles.detail}>원본 답변 분포</p>
          <ul className={styles.resultList}>
            {quizAnswerGroups(props.moduleResponses.map((response) => response.answer)).map((group) => (
              <li key={group.label}>
                {group.label} · {group.count}건
              </li>
            ))}
            <li>전체 응답 {total}건</li>
          </ul>
        </>
      ) : null}
      {module.type === "survey" ? (
        <ul className={styles.resultList}>
          {(module.questions.length ? module.questions : ["전반적인 만족도", "콘텐츠 구성", "현장 운영", "행사장 편의성", "재참석 의향"]).map((name) => {
            const ratings = props.moduleResponses
              .map((response) => response.ratings[name])
              .map(Number)
              .filter((value) => Number.isFinite(value));
            const average = averageLabel(ratings);
            return (
              <li key={name}>
                {name} · 응답 {ratings.length}건 · 평균 {average === null ? "응답 없음" : `${average} / 5`}
              </li>
            );
          })}
          <li>전체 응답 {total}건</li>
        </ul>
      ) : null}
      {module.type === "qa" ? (
        <p className={styles.detail}>
          답변 {props.questions.filter((question) => question.answer.trim()).length}건 · 미답변 {props.questions.filter((question) => !question.answer.trim()).length}건
        </p>
      ) : null}
      {module.type === "photo" ? (
        <p className={styles.detail}>
          승인 {props.photos.filter((photo) => photo.status === "APPROVED").length}건 · 대기 {props.photos.filter((photo) => photo.status === "PENDING").length}건
        </p>
      ) : null}
      {module.type === "board" ? (
        <p className={styles.detail}>
          승인 {props.posts.filter((post) => post.status === "APPROVED").length}건 · 대기 {props.posts.filter((post) => post.status === "PENDING").length}건
        </p>
      ) : null}
      {module.type === "stamp" || (module.type !== "poll" && module.type !== "quiz" && module.type !== "survey" && module.type !== "qa" && module.type !== "photo" && module.type !== "board") ? (
        <p className={styles.detail}>응답 {total}건</p>
      ) : null}
    </section>
  );
}

function QuestionList(props: {
  questions: Question[];
  busy: string | null;
  locked: boolean;
  featureOn: boolean;
  answerDrafts: Record<string, string>;
  onAnswerChange: (question: Question, value: string) => void;
  questionConflict: QuestionConflict | null;
  onRefreshQuestionConflict: () => void;
  onResolveQuestionConflict: (choice: "mine" | "latest") => void;
  answerFailure: { id: string; message: string; field: string | null } | null;
  rejectDrafts: Record<string, string>;
  setRejectDrafts: (updater: (current: Record<string, string>) => Record<string, string>) => void;
  rejectFailure: { id: string; editId: string; message: string; field: string | null } | null;
  filter: "all" | "unanswered" | "pending" | "approved" | "edits";
  onFilterChange: (filter: "all" | "unanswered" | "pending" | "approved" | "edits") => void;
  onManage: (question: Question, approved: boolean) => void;
  onApproveEdit: (question: Question) => void;
  onRejectEdit: (question: Question, reason: string) => void;
}) {
  const { filter, onFilterChange } = props;
  const [limit, setLimit] = useState(MODERATION_PAGE_SIZE);
  if (!props.questions.length) return <p className={styles.help}>등록된 질문이 없습니다.</p>;
  const unanswered = props.questions.filter((question) => !question.answer.trim()).length;
  const pending = props.questions.filter((question) => !question.approved).length;
  const approvedCount = props.questions.length - pending;
  const editCount = props.questions.filter((question) => question.pendingEdit).length;
  const filtered = props.questions.filter((question) => {
    if (props.questionConflict?.id === question.id) return true;
    if (filter === "unanswered") return !question.answer.trim();
    if (filter === "pending") return !question.approved;
    if (filter === "approved") return question.approved;
    if (filter === "edits") return Boolean(question.pendingEdit);
    return true;
  });
  const shown = filtered.slice(0, limit);
  const conflictQuestion = filtered.find((question) => question.id === props.questionConflict?.id);
  if (conflictQuestion && !shown.some((question) => question.id === conflictQuestion.id)) shown.push(conflictQuestion);
  const remaining = filtered.length - shown.length;
  return (
    <>
      <p className={styles.itemMeta} role="status">
        미답변 {unanswered}건 · 승인 대기 {pending}건 · 전체 조건 {filtered.length}건 중 {shown.length}건 표시
      </p>
      <CountTabs
        ariaLabel="질문 상태별 보기"
        fit="wrap"
        value={filter}
        onChange={(key) => { onFilterChange(key as typeof filter); setLimit(MODERATION_PAGE_SIZE); }}
        items={[
          { key: "pending", label: "승인 대기", count: pending, tone: pending ? "wait" : "default" },
          { key: "approved", label: "승인", count: approvedCount },
          ...(editCount ? [{ key: "edits", label: "수정안 대기", count: editCount, tone: "wait" as const }] : []),
          { key: "unanswered", label: "미답변", count: unanswered },
          { key: "all", label: "전체", count: props.questions.length },
        ]}
      />
      <ul className={styles.itemList}>
        {shown.map((question) => {
          const failure = props.answerFailure?.id === question.id ? props.answerFailure : null;
          const conflict = props.questionConflict?.id === question.id ? props.questionConflict : null;
          const rejectionFailure = props.rejectFailure?.id === question.id && props.rejectFailure.editId === question.pendingEdit?.id ? props.rejectFailure : null;
          return (
            <li key={question.id} id={`moderation-question-${question.id}`} tabIndex={-1} className={styles.itemRow}>
              <p className={styles.itemText}><strong>{question.name}</strong> · {question.text}</p>
              <p className={styles.itemMeta}>
                {question.approved ? "공개됨" : "대기 중"} · 좋아요 {question.likes}개
                {question.answer ? ` · 답변: ${question.answer}` : " · 답변 없음"}
              </p>
              {conflict ? <section className={styles.detail} aria-labelledby={`question-conflict-${question.id}`}>
                <h4 id={`question-conflict-${question.id}`} tabIndex={-1}>질문 또는 답변이 변경되었습니다</h4>
                <p role="status">작성한 답변은 보관했습니다. 최신 내용을 확인하고 어떤 답변으로 계속할지 선택하세요.</p>
                <p><strong>처음 검토한 질문</strong> · {conflict.baseline.text}</p>
                <p><strong>내가 작성한 답변</strong> · {conflict.mine || "답변 없음"}</p>
                {conflict.latest ? <>
                  <p><strong>최신 질문</strong> · {conflict.latest.text}</p>
                  <p><strong>최신 답변</strong> · {conflict.latest.answer || "답변 없음"}</p>
                  <p><strong>현재 공개 상태</strong> · {conflict.latest.approved ? "공개됨" : "비공개"}</p>
                  <p>선택만으로는 저장하거나 공개하지 않습니다.</p>
                  <div className={styles.itemActions}>
                    <ProductButton type="button" variant="secondary" disabled={props.busy !== null || props.locked || !props.featureOn} onClick={() => props.onResolveQuestionConflict("mine")}>내 답변으로 계속</ProductButton>
                    <ProductButton type="button" variant="secondary" disabled={props.busy !== null || props.locked || !props.featureOn} onClick={() => props.onResolveQuestionConflict("latest")}>최신 답변으로 계속</ProductButton>
                  </div>
                </> : null}
                {conflict.error ? <p role="alert">{conflict.error}</p> : null}
                <ProductButton type="button" variant="secondary" disabled={conflict.loading || props.busy !== null} onClick={props.onRefreshQuestionConflict}>
                  {conflict.loading ? "최신 내용 확인 중…" : conflict.latest ? "최신 내용 다시 확인" : "최신 내용 불러오기"}
                </ProductButton>
              </section> : null}
              {question.pendingEdit ? (
                <div className={styles.detail}>
                  <p><strong>수정안 검토 대기</strong></p>
                  <p>수정 후: {question.pendingEdit.text}</p>
                  <p>승인하면 질문이 바뀌며 기존 답변과 좋아요는 유지됩니다.</p>
                  {(props.answerDrafts[question.id] ?? question.answer) !== question.answer
                    ? <p>작성 중인 답변을 먼저 저장하거나 되돌린 뒤 수정안을 승인하세요.</p> : null}
                  <ProductButton type="button" variant="secondary"
                    disabled={props.busy !== null || props.locked || !props.featureOn || Boolean(props.questionConflict) || (props.answerDrafts[question.id] ?? question.answer) !== question.answer}
                    onClick={() => props.onApproveEdit(question)}>수정안 승인</ProductButton>
                  <details className={styles.rejectDisclosure} open>
                    <summary data-disclosure-indicator="">수정안 반려</summary>
                    <p>기존 질문과 답변은 유지됩니다. 사유는 작성자의 참여 화면에만 표시됩니다.</p>
                    <ValidatedForm onSubmit={(event) => {
                      event.preventDefault();
                      const reason = props.rejectDrafts[question.pendingEdit!.id] ?? "";
                      if (props.busy === null && !props.locked && props.featureOn && !props.questionConflict) props.onRejectEdit(question, reason);
                    }}>
                      <label htmlFor={`reject-reason-${question.id}`}>반려 사유</label>
                      <textarea id={`reject-reason-${question.id}`} data-resize-none="true" rows={3} maxLength={300} required
                        value={props.rejectDrafts[question.pendingEdit.id] ?? ""} disabled={props.busy !== null || props.locked || !props.featureOn || Boolean(props.questionConflict)}
                        aria-invalid={Boolean(rejectionFailure)} aria-describedby={rejectionFailure ? `reject-reason-${question.id}-error` : undefined}
                        onChange={(event) => props.setRejectDrafts((current) => ({ ...current, [question.pendingEdit!.id]: event.target.value }))} />
                      {rejectionFailure ? <p className={styles.fieldError} id={`reject-reason-${question.id}-error`} role="alert">{rejectionFailure.message}</p> : null}
                      <ProductButton type="submit" variant="secondary" disabled={props.busy !== null || props.locked || !props.featureOn || Boolean(props.questionConflict)}>
                        사유를 전달하고 반려
                      </ProductButton>
                    </ValidatedForm>
                  </details>
                </div>
              ) : null}
              <label htmlFor={`answer-${question.id}`}>답변</label>
              <textarea data-resize-none="true"
                id={`answer-${question.id}`}
                rows={2}
                maxLength={500}
                disabled={props.busy !== null || props.locked || !props.featureOn || Boolean(props.questionConflict)}
                value={props.answerDrafts[question.id] ?? question.answer}
                aria-invalid={failure?.field === "answer"}
                aria-describedby={failure ? `answer-${question.id}-error` : undefined}
                onChange={(event) => props.onAnswerChange(question, event.target.value)}
              />
              {failure ? <p className={styles.fieldError} id={`answer-${question.id}-error`} role="alert">{failure.message}</p> : null}
              <div className={styles.itemActions}>
                <ProductButton
                  type="button"
                  variant="secondary"
                  disabled={props.busy !== null || props.locked || !props.featureOn || Boolean(props.questionConflict)}
                  onClick={() => props.onManage(question, question.approved)}
                >
                  {question.approved ? "답변 저장·공개 유지" : "답변 저장"}
                </ProductButton>
                {question.approved ? (
                  <ProductButton
                    type="button"
                    variant="secondary"
                    disabled={props.busy !== null || props.locked || !props.featureOn || Boolean(props.questionConflict)}
                    onClick={() => props.onManage(question, false)}
                  >
                    🙈 숨기기<span className="sr-only"> (공개 취소)</span>
                  </ProductButton>
                ) : (
                  <ProductButton
                    type="button"
                    variant="primary"
                    disabled={props.busy !== null || props.locked || !props.featureOn || Boolean(props.questionConflict)}
                    onClick={() => props.onManage(question, true)}
                  >
                    ✓ 질문 승인
                  </ProductButton>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {filtered.length === 0 ? <p className={styles.help}>조건에 맞는 질문이 없습니다.</p> : null}
      {remaining > 0 ? (
        <p className={styles.moreRow}>
          <ProductButton
            type="button"
            variant="secondary"
            onClick={() => {
              const nextIndex = limit;
              setLimit((current) => current + MODERATION_PAGE_SIZE);
              const next = filtered[nextIndex];
              window.setTimeout(() => {
                if (next) document.getElementById(`moderation-question-${next.id}`)?.focus({ preventScroll: false });
              }, 0);
            }}
          >
            더 보기 ({remaining})
          </ProductButton>
        </p>
      ) : null}
    </>
  );
}

/** 이/가 pick: a Hangul word ending in a batchim takes 이. */
function hasFinalConsonant(word: string): boolean {
  const code = word.trim().charCodeAt(word.trim().length - 1) - 0xac00;
  return code >= 0 && code <= 11171 && code % 28 !== 0;
}

function PostList(props: {
  posts: Post[];
  busy: string | null;
  locked: boolean;
  featureOn: boolean;
  pending: { id: string; status: "APPROVED" | "HIDDEN" } | null;
  filter: "all" | "PENDING" | "APPROVED" | "HIDDEN";
  onFilterChange: (filter: "all" | "PENDING" | "APPROVED" | "HIDDEN") => void;
  onRequestModerate: (post: Post, status: "APPROVED" | "HIDDEN") => void;
  onConfirmModerate: (post: Post, status: "APPROVED" | "HIDDEN") => void;
  onCancelModerate: () => void;
}) {
  const { filter, onFilterChange } = props;
  const [limit, setLimit] = useState(MODERATION_PAGE_SIZE);
  if (!props.posts.length) return <p className={styles.help}>작성된 게시글이 없습니다.</p>;
  const pendingCount = props.posts.filter((post) => post.status === "PENDING").length;
  const filtered = props.posts.filter((post) => (filter === "all" ? true : post.status === filter));
  const shown = filtered.slice(0, limit);
  const remaining = filtered.length - shown.length;
  return (
    <>
      <p className={styles.itemMeta} role="status">대기 {pendingCount}건 · 전체 조건 {filtered.length}건 중 {shown.length}건 표시</p>
      <p className={styles.itemMeta}>
        <label htmlFor="post-status-filter">게시글 상태별 보기</label>{" "}
        <select
          id="post-status-filter"
          value={filter}
          onChange={(event) => {
            onFilterChange(event.target.value as "all" | "PENDING" | "APPROVED" | "HIDDEN");
            setLimit(MODERATION_PAGE_SIZE);
          }}
        >
          <option value="PENDING">대기 중만</option>
          <option value="all">전체</option>
          <option value="APPROVED">승인됨만</option>
          <option value="HIDDEN">반려됨만</option>
        </select>
      </p>
      <ul className={styles.itemList}>
        {shown.map((post) => (
          <li key={post.id} id={`moderation-post-${post.id}`} tabIndex={-1} className={styles.itemRow}>
          <p className={styles.itemText}><strong>{post.name}</strong> · {post.body}</p>
          <p className={styles.itemMeta}>{post.status === "APPROVED" ? "승인됨" : post.status === "HIDDEN" ? "반려됨" : "대기 중"}</p>
          <div className={styles.itemActions}>
            <ProductButton
              type="button"
              variant="secondary"
              disabled={props.busy !== null || props.locked || !props.featureOn || post.status === "APPROVED"}
              onClick={() => props.onRequestModerate(post, "APPROVED")}
            >
              승인
            </ProductButton>
            <ProductButton
              type="button"
              variant="secondary"
              disabled={props.busy !== null || props.locked || !props.featureOn || post.status === "HIDDEN"}
              onClick={() => props.onRequestModerate(post, "HIDDEN")}
            >
              반려
            </ProductButton>
          </div>
          {props.pending?.id === post.id ? (
            <ConsoleConfirm
              summary={`이 게시글을 ${props.pending.status === "APPROVED" ? "승인" : "반려"}할까요?`}
              confirmLabel={`${props.pending.status === "APPROVED" ? "승인" : "반려"}한다`}
              busy={props.busy !== null}
              onConfirm={() => props.onConfirmModerate(post, props.pending?.status ?? "APPROVED")}
              onCancel={props.onCancelModerate}
            />
          ) : null}
        </li>
      ))}
    </ul>
      {filtered.length === 0 ? <p className={styles.help}>조건에 맞는 게시글이 없습니다.</p> : null}
      {remaining > 0 ? (
        <p className={styles.moreRow}>
          <ProductButton
            type="button"
            variant="secondary"
            onClick={() => {
              const nextIndex = limit;
              setLimit((current) => current + MODERATION_PAGE_SIZE);
              const next = filtered[nextIndex];
              window.setTimeout(() => {
                if (next) document.getElementById(`moderation-post-${next.id}`)?.focus({ preventScroll: false });
              }, 0);
            }}
          >
            더 보기 ({remaining})
          </ProductButton>
        </p>
      ) : null}
    </>
  );
}

function ModuleDialog(props: {
  /** What the pressed button called it: 「포토 이벤트 만들기」 opens a dialog of that name. */
  name: string;
  draft: ModuleDraft;
  busy: boolean;
  locked: boolean;
  frozen: boolean;
  recovery: ReactNode;
  typeEnabled: boolean;
  isTypeEnabled: (type: string) => boolean;
  settingsHref: string;
  failure: Failure | null;
  fieldError: { field: string; message: string } | null;
  canClose: () => boolean;
  onChange: (draft: ModuleDraft) => void;
  onClose: () => void;
  onSubmit: (event: React.FormEvent<HTMLFormElement>) => void;
  /** 새로 만들 때 주 버튼이 이어서 하는 일. 편집이면 null. */
  followUp: CreateFollowUp | null;
  onFollowUp: (next: CreateFollowUp | null) => void;
}) {
  const { draft, busy, locked, frozen, recovery, typeEnabled, isTypeEnabled, settingsHref, failure, fieldError, canClose, onChange, onClose, onSubmit, followUp, onFollowUp } = props;
  const titleInputRef = useRef<HTMLInputElement>(null);
  function fieldMessage(field: string): string | null {
    return fieldError?.field === field ? fieldError.message : null;
  }
  return (
    <ConsoleDialog
      title={`${props.name} ${draft.id ? "편집" : "만들기"}`}
      titleId="program-dialog-title"
      onClose={onClose}
      busy={busy}
      canClose={canClose}
      initialFocusRef={titleInputRef}
    >
      <ValidatedForm className={styles.form} onSubmit={onSubmit}>
        <fieldset className={styles.draftFields} disabled={frozen || busy}>
        <legend className="sr-only">콘텐츠 내용</legend>
        <div>
          <label htmlFor="program-title">{draft.type === "quiz" ? "문제" : "제목"}</label>
          <input
            id="program-title"
            ref={titleInputRef}
            maxLength={100}
            required
            placeholder={draft.type === "quiz" ? "예) 대한민국의 수도는?" : undefined}
            value={draft.title}
            aria-invalid={fieldError?.field === "title"}
            aria-describedby={fieldMessage("title") ? "program-title-error" : undefined}
            onChange={(event) => onChange({ ...draft, title: event.target.value })}
          />
          {fieldMessage("title") ? <p className={styles.fieldError} id="program-title-error" role="alert">{fieldMessage("title")}</p> : null}
        </div>
        <div>
          {draft.id ? (<>
            <label htmlFor="program-type">유형</label>
            <select
              id="program-type"
              value={draft.type}
              aria-invalid={fieldError?.field === "type"}
              aria-describedby={fieldMessage("type") ? "program-type-error" : undefined}
              onChange={(event) => onChange({ ...draft, type: event.target.value })}
            >
              {MODULE_TYPES.map((type) => {
                // A type that is off in 행사 설정 cannot be created; the one being edited stays choosable.
                const off = !isTypeEnabled(type.id) && type.id !== draft.type;
                return <option key={type.id} value={type.id} disabled={off}>{off ? `${type.label} (행사 설정에서 꺼져 있음)` : type.label}</option>;
              })}
            </select>
            {fieldMessage("type") ? <p className={styles.fieldError} id="program-type-error" role="alert">{fieldMessage("type")}</p> : null}
          </>) : (<>
            {/* The chooser already asked for the type, so it is only named here. */}
            <p className={styles.chosenType}>종류 <b>{MODULE_TYPES.find((type) => type.id === draft.type)?.label ?? draft.type}</b></p>
            {fieldMessage("type") ? <p className={styles.fieldError} id="program-type-error" role="alert">{fieldMessage("type")}</p> : null}
          </>)}
          {!typeEnabled ? (
            <p className={styles.fieldError} role="note">
              이 유형은 행사 설정에서 꺼져 있어 만들 수 없습니다. <ProductLink href={settingsHref}>기능 켜기</ProductLink>
            </p>
          ) : null}
        </div>
        {draft.type === "poll" ? (
          <div>
            <PollStyleField value={draft.pollStyle} onChange={(pollStyle) => onChange({ ...draft, pollStyle })} />
            <label htmlFor="program-options">{draft.pollStyle === "ranking" ? "팀·작품 이름 · 한 줄에 하나씩, 두 개 이상" : "투표 선택지 · 한 줄에 하나씩, 두 개 이상"}</label>
            <textarea data-resize-none="true"
              id="program-options"
              rows={4}
              value={draft.optionsText}
              placeholder={"예) 한식\n양식\n분식"}
              aria-invalid={fieldError?.field === "options"}
              aria-describedby={fieldMessage("options") ? "program-options-error" : undefined}
              onChange={(event) => onChange({ ...draft, optionsText: event.target.value })}
            />
            {fieldMessage("options") ? <p className={styles.fieldError} id="program-options-error" role="alert">{fieldMessage("options")}</p> : null}
            {/* Default off: live results are the common format; some events avoid swaying the vote. */}
            <div className="checkbox-field">
              <label htmlFor="program-results-after-close">
                <input id="program-results-after-close" type="checkbox" checked={draft.resultsAfterClose} onChange={(event) => onChange({ ...draft, resultsAfterClose: event.target.checked })} />
                <span>결과는 마감 후 공개 · 진행 중에는 참여 인원만 보입니다(폰·행사장 화면)</span>
              </label>
            </div>
          </div>
        ) : null}
        {draft.type === "draw" ? <DrawEntryField entry={draft.entryMode} onChange={(entryMode) => onChange({ ...draft, entryMode })} /> : null}
        {draft.type === "quiz" ? <QuizKindField value={draft.quizKind} onChange={(quizKind) => onChange({ ...draft, quizKind })} /> : null}
        {draft.type === "quiz" && draft.quizKind === "choice" ? (
          <QuizChoiceFields options={draft.choiceOptions} correctIndex={draft.correctIndex} error={fieldMessage("options")}
            onChange={(next) => onChange({ ...draft, choiceOptions: next.options, correctIndex: next.correctIndex })} />
        ) : null}
        {draft.type === "quiz" && draft.quizKind === "text" ? (
          <div>
            <label htmlFor="program-answer-0">허용 정답 · 여러 개를 등록할 수 있습니다</label>
            {draft.answers.map((answer, index) => (
              <div key={index} className={styles.answerRow}>
                <input
                  id={`program-answer-${index}`}
                  maxLength={100}
                  required={index === 0}
                  value={answer}
                  placeholder="예) 3번"
                  aria-label={`허용 정답 ${index + 1}`}
                  aria-invalid={fieldError?.field === "answers"}
                  aria-describedby={fieldMessage("answers") ? "program-answer-error" : "program-answer-hint"}
                  onChange={(event) => onChange({ ...draft, answers: draft.answers.map((item, at) => at === index ? event.target.value : item) })}
                />
                {draft.answers.length > 1 ? (
                  <ProductButton type="button" variant="ghost" aria-label={`허용 정답 ${index + 1} 삭제`}
                    onClick={() => onChange({ ...draft, answers: draft.answers.filter((_, at) => at !== index) })}>삭제</ProductButton>
                ) : null}
              </div>
            ))}
            {draft.answers.length < 20 ? (
              <ProductButton type="button" variant="ghost" onClick={() => onChange({ ...draft, answers: [...draft.answers, ""] })}>정답 추가</ProductButton>
            ) : null}
            <p className={styles.detail} id="program-answer-hint">영문 대소문자와 모든 띄어쓰기는 무시하고 비교합니다. 특수문자는 그대로 비교합니다.</p>
            {fieldMessage("answers") ? <p className={styles.fieldError} id="program-answer-error" role="alert">{fieldMessage("answers")}</p> : null}
          </div>
        ) : null}
        {draft.type === "survey" ? (
          <div>
            <label htmlFor="program-questions">설문 질문 · 한 줄에 하나씩</label>
            <textarea data-resize-none="true"
              id="program-questions"
              rows={5}
              value={draft.questionsText}
              placeholder={"전반적인 만족도\n콘텐츠 구성\n현장 운영\n행사장 편의성\n재참석 의향"}
              aria-invalid={fieldError?.field === "questions"}
              aria-describedby={fieldMessage("questions") ? "program-questions-error" : undefined}
              onChange={(event) => onChange({ ...draft, questionsText: event.target.value })}
            />
            {fieldMessage("questions") ? <p className={styles.fieldError} id="program-questions-error" role="alert">{fieldMessage("questions")}</p> : null}
          </div>
        ) : null}
        </fieldset>
        {failure ? <p className={styles.fieldError} role="alert">{failure.message}</p> : null}
        {recovery}
        {followUp === "start" ? <p className={styles.detail}>「만들고 바로 시작」을 누르면 참가자 화면에 바로 공개됩니다.</p> : null}
        <ConsoleFormActions>
          <ProductButton
            type="button"
            variant="ghost"
            disabled={busy}
            onClick={() => { if (!busy && canClose()) onClose(); }}
          >
            취소
          </ProductButton>
          {followUp ? (
            <ProductButton type="submit" variant="secondary" disabled={busy || locked || !typeEnabled} onClick={() => onFollowUp(null)}>만들기만</ProductButton>
          ) : null}
          <ProductButton type="submit" variant="primary" data-create-follow-up={followUp ?? undefined} disabled={busy || locked || !typeEnabled} onClick={() => onFollowUp(followUp)}>
            {busy ? "저장 중…" : draft.id ? "저장" : followUp === "live" ? "만들고 지금 진행" : followUp === "start" ? "만들고 바로 시작" : "만들기"}
          </ProductButton>
        </ConsoleFormActions>
      </ValidatedForm>
    </ConsoleDialog>
  );
}

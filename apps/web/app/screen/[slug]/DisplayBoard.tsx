"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import drawStyles from "./draw-stage.module.css";
import { lightGround, liveStyleCss, liveStyleIsEmpty, parseLiveStyle, resolveLiveStyle, sceneInk, type LiveStyleFields, type LiveStyleView, type SceneKind } from "../../../lib/live-style";
import stageStyles from "./board-stage.module.css";
import { withReaderName } from "../../../lib/notice-name";
import { richPlainText } from "../../../lib/rich-text";
import { publicEventDate } from "../../../lib/public-event-date";
import { useScreenWakeLock } from "../../../lib/use-screen-wake-lock";
import { BangIcon, InfoIcon } from "../../console/console-ui/ConsoleIcons";
import JoinCard from "./JoinCard";
import { useDrawBoardKeys, type DrawKeyProgram } from "./draw-board-keys";
import type { BoardPress } from "../../../lib/screen-press";
import Confetti from "./Confetti";
import WheelScene, { stageNames } from "./WheelScene";
import wheelStyles from "./wheel-scene.module.css";
import { stageWheelOf, type StageWheel } from "../../../lib/stage-wheel";
import { wheelLook, wheelTarget } from "../../../lib/wheel-look";
import { quizBoardFields, quizLiveSelected } from "./quiz-board-scene";
import { QuizOptionGrid, QuizRankBoard, RankingBoard, parseQuizRank, type QuizRankView } from "./board-engage";
import { SceneBoard } from "./scene-stage";
import { parseScenes, type SceneRecord } from "../../../lib/screen-scenes";
import { useQuizBoardKeys, type QuizLiveView } from "./quiz-board-keys";

// Venue-screen status vocabulary (design-system application 2026-11-20): every
// state is an icon, words and a tone on the dark stage; colour never carries
// the meaning alone. The stale notice keeps its role and text for the audits.
// Reopened 2026-11-26: guests read this screen, so it gives no operator
// instructions and no refresh control (it polls by itself), and a stale
// connection is only a small quiet line.
export function StaleNotice({ children, since = "" }: { children: string; since?: string }) {
  return (
    <p className={`display-stale ${stageStyles.stale}`} role="status">
      <BangIcon />
      {children}
      {since ? <span> · {since}</span> : null}
    </p>
  );
}

// A notice is words only and is never allowed to run past the stage silently. Its type steps down
// in tiers: tier N is a body of N lines at the size that makes N lines fill the space the stage
// leaves (board-stage.module.css .noticeBody). The tier is not guessed from the text length: after
// layout the smallest tier whose text is not clamped is kept, measured on the real box, and again
// when the box changes size. Text that still exceeds the last tier ends in a visible ellipsis.
const NOTICE_TIERS = [6, 8, 10, 12, 15];

function NoticeBody({ text }: { text: string }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    const box = boxRef.current;
    const paragraph = textRef.current;
    if (!box || !paragraph) return;
    const fit = () => {
      for (const tier of NOTICE_TIERS) {
        paragraph.style.setProperty("--notice-lines", String(tier));
        if (paragraph.scrollHeight <= paragraph.clientHeight + 1) return;
      }
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(box);
    // A web font that arrives after the first measure changes the line breaks, not the box size.
    const fonts = typeof document !== "undefined" ? document.fonts : undefined;
    let live = true;
    const refit = () => { if (live) fit(); };
    void fonts?.ready.then(refit);
    fonts?.addEventListener?.("loadingdone", refit);
    return () => {
      live = false;
      observer.disconnect();
      fonts?.removeEventListener?.("loadingdone", refit);
    };
  }, [text]);
  return <div ref={boxRef} className={`notice-body ${stageStyles.noticeBody}`}><p ref={textRef} className="preserve-lines">{text}</p></div>;
}

// How long the screen has shown its last good frame, in the words a guest reads.
export function staleSince(lastGoodMs: number, nowMs: number): string {
  if (!lastGoodMs || !nowMs) return "";
  const minutes = Math.max(0, Math.floor((nowMs - lastGoodMs) / 60000));
  if (minutes < 1) return "마지막 확인 1분 이내";
  if (minutes < 60) return `마지막 확인 ${minutes}분 전`;
  return `마지막 확인 ${Math.floor(minutes / 60)}시간 전`;
}

// First load, missing event, failed load and "output off" share one stage:
// a lit icon tile, a headline and one line of guidance, on the same ink the
// board uses. A white page would flash the projector.
export function StateTile({ tone, loading = false }: { tone: "danger" | "info" | "neutral"; loading?: boolean }) {
  return (
    <span className={stageStyles.stateTile} data-tone={tone} data-loading={loading || undefined} aria-hidden="true">
      {loading ? null : tone === "info" ? <InfoIcon /> : <BangIcon />}
    </span>
  );
}

type Notice = { id: string; title: string; body: string };
type ProgramItem = {
  id: string;
  title: string;
  date: string;
  start: string;
  end: string;
  place: string;
  description: string;
};
type DrawWinner = {
  name: string;
  company: string;
  kind?: "PERSON" | "COMPANY";
  luckyNumber?: number | null;
  tier?: string;
  /** The server withholds the name until its clock passes identityRevealAt. */
  identityHidden?: boolean;
  /** Cell-by-cell reveal in progress: the server sends no name, company or number until every cell is open. */
  revealPending?: boolean;
};
/** A drawn name or number shown one cell per operator press: only the opened cells carry text, the rest are null. */
type DrawCells = { by: "name" | "number"; count: number; revealed: number; cells: Array<string | null> };
/** programId: the draw program of the result; spun: it ended a server spin (every screen lands it at at + DRAW_LAND_MS). */
type DrawOutcome = { id: string; at: string; programName: string; programId: string; spun: boolean; winners: DrawWinner[]; reveal?: DrawCells };
type BoardModule = {
  id: string;
  type: string;
  title: string;
  options: string[];
  counts: number[];
  /** Poll set to reveal after close: the board shows only how many voted. */
  resultsHidden: boolean;
  revealed: boolean;
  answer: string;
  /** Quiz only, public once revealed. */
  answers: string[];
  /** 객관식 퀴즈면 "choice" (보기는 options). 없으면 주관식. */
  quizKind: "choice" | "text";
  /** 투표 방식: "ranking"이면 득표 순위로 보여 준다. */
  pollStyle: "ranking" | "bar";
  /** 간단 추첨: 응모한 참가자 중에서 뽑는다. */
  entry: boolean;
  /** Participation state; the quiz problem scene needs OPEN. */
  status: string;
  /** Aggregate quiz response count (public, who-free); polls use counts. */
  responseCount: number;
  drawHistory: DrawOutcome[];
};
type BoardQuestion = { id: string; text: string; answer: string; name: string; moduleId: string };
// The Q&A board follows the program picked in live mode; an older selection
// without a program keeps showing every approved question.
function boardQuestions(data: { display: { moduleId: string | null }; questions: BoardQuestion[] }): BoardQuestion[] {
  const moduleId = data.display.moduleId;
  return moduleId ? data.questions.filter((question) => question.moduleId === moduleId) : data.questions;
}
type BoardPhoto = { id: string; caption: string; fileId: string; data: string };
/** 대형 화면에 올린 장면 한 장: 공개 투영의 값과 그림 주소. */
type BoardScene = SceneRecord & { fileBase: string };
type DisplaySelection = {
  hidden: boolean;
  sceneId: string;
  type: string;
  moduleId: string | null;
  noticeId: string | null;
  /** 이 화면에 띄운 공지 모두(띄운 차례). 둘 이상이면 차례로 나온다. */
  noticeIds: string[];
  drawId: string;
  /** A draw program's scene before any result: the board waits for the first draw. */
  ready: boolean;
  programId: string;
  /** 띄운 룰렛과 그 이름. 예전부터 있던 룰렛은 둘 다 비어 있을 수 있다. */
  rouletteId: string;
  name: string;
  /** 퀴즈 하나의 순위를 띄웠을 때 그 퀴즈. */
  setId: string;
};
type DrawLook = { textColor: string; bgColor: string; bgImage: string };
/** The stage spin the server holds for the draw this board shows (RT-06); startedAt names it, startedMs is on the server clock. */
type DrawSpin = { programId: string; startedAt: string; startedMs: number };
type BoardData = {
  enabled: boolean;
  eventId: string;
  luckyDigits: number;
  drawLook: DrawLook | null;
  /** 화면 꾸미기(행사 기본 + 프로그램별), null이면 꾸미지 않은 원래 화면. */
  liveStyle: LiveStyleView | null;
  drawPrograms: DrawKeyProgram[];
  drawSpin: DrawSpin | null;
  name: string;
  date: string;
  venueName: string;
  notices: Notice[];
  program: ProgramItem[];
  modules: BoardModule[];
  questions: BoardQuestion[];
  photos: BoardPhoto[];
  display: DisplaySelection;
  scenes: BoardScene[];
  /** Client logo for the quiz opening scene (the published page logo; empty when none). */
  logo: string;
  quizLive: QuizLiveView | null;
  quizConfig: { menuTitle: string; textColor: string; bgColor: string };
  /** 퀴즈 순위 공개 장면: 띄웠을 때만 서버가 상위 10명을 보낸다(server/public-events.js publicQuizRank). */
  quizRank: QuizRankView | null;
  /** 여러 개 고르는 투표(서버 voteBoard): 투표 하나와 같은 모양으로 읽어 같은 장면으로 그린다. picks = 한 사람이 고르는 수. */
  voteBoard: (BoardModule & { picks: number }) | null;
  /** 룰렛을 띄웠을 때만: 돌림판과, TV에서 마지막으로 돌린 결과(server/public-events.js publicStageWheel). */
  stageWheel: StageWheel | null;
};

type BoardState =
  | { kind: "loading" }
  | { kind: "missing" }
  | { kind: "failed" }
  | { kind: "disabled"; stale: boolean }
  | { kind: "ready"; data: BoardData; frame: number; frameSince: number; stale: boolean };

const POLL_MS = 5000;
const ACTIVE_DRAW_POLL_MS = 1000;
const POLL_TIMEOUT_MS = 8000;
const ROTATION_MS = 5000;
// A result that ends a spin (the server marks it spun) lands on the server clock: every screen keeps turning until
// drawnAt + this, then shows the number together (the name follows at the server's identityRevealAt, 3 s after the
// draw). A screen that missed the spin turns for what is left of it; after it, the result is simply shown.
// Long enough to cover a pushed or polled update reaching every screen, short enough to leave the number
// on its own for a moment before the name.
const DRAW_LAND_MS = 1500;
const SPIN_FRAME_MS = 70;

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function prefersReducedMotion(): boolean {
  try {
    return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

function toBoard(
  slug: string,
  fileBase: string | undefined,
  data: {
    event?: { id?: unknown; name?: unknown; date?: unknown; features?: unknown } | null;
    workspace?: {
      luckyDigits?: unknown;
      drawStyle?: unknown;
      liveStyle?: unknown;
      drawPrograms?: unknown;
      drawSpin?: unknown;
      venue?: { name?: unknown } | null;
      notices?: unknown;
      program?: unknown;
      modules?: unknown;
      questions?: unknown;
      photos?: unknown;
      display?: unknown;
      scenes?: unknown;
      quizLive?: unknown;
      quizConfig?: unknown;
      branding?: unknown;
      quizRank?: unknown;
      stageWheel?: unknown;
    } | null;
  }
): BoardData | null {
  if (!data.event) return null;
  const workspace = data.workspace ?? {};
  const notices = Array.isArray(workspace.notices)
    ? workspace.notices.flatMap((item) => {
        if (typeof item !== "object" || item === null) return [];
        const notice = item as Record<string, unknown>;
        if (typeof notice.title !== "string") return [];
        return [{ id: text(notice.id), title: notice.title, body: text(notice.body) }];
      })
    : [];
  const program = Array.isArray(workspace.program)
    ? workspace.program.flatMap((item) => {
        if (typeof item !== "object" || item === null) return [];
        const session = item as Record<string, unknown>;
        if (typeof session.title !== "string") return [];
        return [{
          id: text(session.id),
          title: session.title,
          date: text(session.date),
          start: text(session.start),
          end: text(session.end),
          place: text(session.place),
          description: text(session.description),
        }];
      })
    : [];
  const modules = Array.isArray(workspace.modules)
    ? workspace.modules.flatMap((item) => {
        if (typeof item !== "object" || item === null) return [];
        const module = item as Record<string, unknown>;
        if (typeof module.id !== "string" || typeof module.type !== "string") return [];
        const type = module.type;
        const drawHistory: DrawOutcome[] = type === "draw" && Array.isArray(module.drawHistory)
          ? module.drawHistory.flatMap((entry) => {
              if (typeof entry !== "object" || entry === null) return [];
              const record = entry as Record<string, unknown>;
              if (typeof record.id !== "string" || !Array.isArray(record.winners)) return [];
              const winners = record.winners.flatMap((winner) => {
                if (typeof winner !== "object" || winner === null) return [];
                const person = winner as Record<string, unknown>;
                if (typeof person.name !== "string" && typeof person.company !== "string") return [];
                const kind: DrawWinner["kind"] =
                  person.kind === "PERSON" || person.kind === "COMPANY" ? person.kind : undefined;
                const luckyNumber = Number.isSafeInteger(person.luckyNumber) && Number(person.luckyNumber) >= 0
                  ? Number(person.luckyNumber)
                  : person.luckyNumber === null ? null : undefined;
                return [{
                  name: text(person.name),
                  company: text(person.company),
                  ...(kind ? { kind } : {}),
                  ...(luckyNumber !== undefined ? { luckyNumber } : {}),
                  ...(typeof person.tier === "string" && person.tier ? { tier: person.tier } : {}),
                  ...(person.identityHidden === true ? { identityHidden: true } : {}),
                  ...(person.revealPending === true ? { revealPending: true } : {}),
                }];
              });
              const cells = parseDrawCells(record.reveal);
              return [{ id: record.id, at: text(record.at), programName: text(record.programName), programId: text(record.programId), spun: record.spun === true, winners, ...(cells ? { reveal: cells } : {}) }];
            })
          : [];
        return [{
          id: module.id,
          type,
          title: text(module.title),
          options: Array.isArray(module.options)
            ? module.options.filter((option): option is string => typeof option === "string")
            : [],
          counts: Array.isArray(module.counts)
            ? module.counts.map((count) => Number(count) || 0)
            : [],
          resultsHidden: module.resultsHidden === true,
          revealed: module.revealed === true,
          answer: text(module.answer),
          answers: Array.isArray(module["answers"]) ? module["answers"].filter((item): item is string => typeof item === "string") : [],
          quizKind: module.quizKind === "choice" ? ("choice" as const) : ("text" as const),
          pollStyle: module.pollStyle === "ranking" ? ("ranking" as const) : ("bar" as const),
          entry: module.entryMode === "ENTRY",
          status: text(module.status),
          responseCount: Number(module.count) || 0,
          drawHistory,
        }];
      })
    : [];
  const questions = Array.isArray(workspace.questions)
    ? workspace.questions.flatMap((item) => {
        if (typeof item !== "object" || item === null) return [];
        const question = item as Record<string, unknown>;
        if (typeof question.text !== "string") return [];
        return [{
          id: text(question.id),
          text: question.text,
          answer: text(question.answer),
          name: text(question.name),
          moduleId: text(question.moduleId),
        }];
      })
    : [];
  const photos = Array.isArray(workspace.photos)
    ? workspace.photos.flatMap((item) => {
        if (typeof item !== "object" || item === null) return [];
        const photo = item as Record<string, unknown>;
        if (typeof photo.id !== "string") return [];
        const image = typeof photo.image === "object" && photo.image !== null
          ? (photo.image as Record<string, unknown>)
          : {};
        const fileId = text(image.fileId);
        const data = text(image.data);
        if (!fileId && !data) return [];
        return [{
          id: photo.id,
          caption: text(photo.caption),
          fileId: fileId
            ? `/api/public/events/${encodeURIComponent(slug)}/files/${encodeURIComponent(fileId)}`
            : "",
          data,
        }];
      })
    : [];
  const sceneBase = fileBase ?? `/api/public/events/${encodeURIComponent(slug)}/files`;
  const scenes: BoardScene[] = parseScenes(workspace.scenes).map((scene) => ({
    ...scene,
    fileBase: sceneBase,
  }));
  const selection = typeof workspace.display === "object" && workspace.display !== null
    ? (workspace.display as Record<string, unknown>)
    : {};
  const display: DisplaySelection = {
    hidden: selection.hidden === true,
    sceneId: text(selection.sceneId),
    type: text(selection.type) || "idle",
    moduleId: typeof selection.moduleId === "string" ? selection.moduleId : null,
    noticeId: typeof selection.noticeId === "string" ? selection.noticeId : null,
    noticeIds: (Array.isArray(selection.noticeIds) ? selection.noticeIds : [selection.noticeId]).filter((id): id is string => typeof id === "string" && id !== ""),
    drawId: text(selection.drawId),
    ready: selection.ready === true && !text(selection.drawId),
    programId: text(selection.programId),
    rouletteId: text(selection.rouletteId),
    name: text(selection.name),
    setId: text(selection.setId),
  };
  const venue =
    typeof workspace.venue === "object" && workspace.venue !== null
      ? (workspace.venue as Record<string, unknown>)
      : {};
  const hex = (value: unknown) => (typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value : "");
  const styleSource = typeof workspace.drawStyle === "object" && workspace.drawStyle !== null
    ? (workspace.drawStyle as Record<string, unknown>) : null;
  const bgFile = styleSource && typeof styleSource.bgImage === "object" && styleSource.bgImage !== null
    ? text((styleSource.bgImage as Record<string, unknown>).fileId) : "";
  const drawLook: DrawLook | null = styleSource
    ? { textColor: hex(styleSource.textColor), bgColor: hex(styleSource.bgColor),
        bgImage: /^[A-Za-z0-9_-]{1,160}$/.test(bgFile) ? `/api/public/events/${encodeURIComponent(slug)}/files/${encodeURIComponent(bgFile)}` : "" }
    : null;
  const drawPrograms: DrawKeyProgram[] = Array.isArray(workspace.drawPrograms)
    ? workspace.drawPrograms.flatMap((item) => {
        if (typeof item !== "object" || item === null) return [];
        const program = item as Record<string, unknown>;
        if (typeof program.id !== "string" || typeof program.moduleId !== "string") return [];
        return [{ id: program.id, moduleId: program.moduleId, status: text(program.status), quota: Number(program.quota) || 0, winnerCount: Number(program.winnerCount) || 0, name: text(program.name), numbered: program.numbered === true }];
      })
    : [];
  const spinSource = typeof workspace.drawSpin === "object" && workspace.drawSpin !== null
    ? (workspace.drawSpin as Record<string, unknown>) : null;
  const spinStartedMs = spinSource ? Date.parse(text(spinSource.startedAt)) : Number.NaN;
  const drawSpin: DrawSpin | null = spinSource && text(spinSource.programId) && Number.isFinite(spinStartedMs)
    ? { programId: text(spinSource.programId), startedAt: text(spinSource.startedAt), startedMs: spinStartedMs } : null;
  const quizRank = parseQuizRank(workspace.quizRank);
  return {
    quizRank,
    stageWheel: display.type === "roulette" ? stageWheelOf(workspace.stageWheel) : null,
    voteBoard: parseVoteBoard((workspace as Record<string, unknown>).voteBoard),
    luckyDigits: Number.isInteger(workspace.luckyDigits) && Number(workspace.luckyDigits) >= 1 && Number(workspace.luckyDigits) <= 9 ? Number(workspace.luckyDigits) : 2,
    drawLook: drawLook && (drawLook.textColor || drawLook.bgColor || drawLook.bgImage) ? drawLook : null,
    liveStyle: parseLiveStyle(slug, workspace.liveStyle, fileBase),
    drawPrograms,
    drawSpin,
    enabled: Array.isArray(data.event.features) && data.event.features.includes("screen"),
    name: text(data.event.name),
    date: text(data.event.date),
    // Older API responses may still carry venue text after the feature was
    // switched off. The public venue screen must honour the current toggle.
    venueName: Array.isArray(data.event.features) && data.event.features.includes("venue") ? text(venue.name) : "",
    notices,
    program,
    modules,
    questions,
    photos,
    display,
    scenes,
    ...quizBoardFields(slug, data.event.id, workspace),
  };
}

/** 고른 꾸미기를 장면에 입힌다. 아무것도 고르지 않았으면 원래 화면 그대로다. */
function lookProps(look: LiveStyleFields, kind: SceneKind) {
  return {
    style: liveStyleIsEmpty(look) ? undefined : (liveStyleCss(look, kind) as React.CSSProperties),
    "data-cell-shape": look.cellShape || undefined, "data-ground": lightGround(look) ? "light" : undefined,
  };
}

/** 지금 장면의 꾸미기를 찾는 이름표(server/live-style.js). 퀴즈 문제는 자기가 든 퀴즈의 꾸미기를 따른다. */
function lookTarget({ display, quizLive }: Pick<BoardData, "display" | "quizLive">): { moduleId: string | null; group?: string } {
  if (display.type === "roulette") return { moduleId: wheelTarget(display.rouletteId) };
  if (display.type === "vote") return { moduleId: "teamVote" };
  const quiz = (setId: string | undefined) => (setId ? `quizSet:${setId}` : "quizAll");
  if (display.type === "quizrank") return { moduleId: quiz(display.setId) };
  return { moduleId: display.moduleId, ...(display.type === "quiz" ? { group: quiz(quizLive?.setId) } : {}) };
}

function parseVoteBoard(value: unknown): BoardData["voteBoard"] {
  if (typeof value !== "object" || value === null) return null;
  const vote = value as Record<string, unknown>;
  if (!Array.isArray(vote.options)) return null;
  const options = vote.options.flatMap((item) => (typeof item === "object" && item !== null && typeof (item as Record<string, unknown>).name === "string" ? [item as Record<string, unknown>] : []));
  return {
    id: "vote", type: "poll", title: text(vote.title) || "투표", options: options.map((item) => text(item.name)), counts: options.map((item) => Number(item.count) || 0),
    resultsHidden: vote.resultsPublished !== true, revealed: false, answer: "", answers: [], quizKind: "text", pollStyle: "bar", entry: false,
    status: text(vote.status), responseCount: Number(vote.voters) || 0, drawHistory: [], picks: Number(vote.pickCount) || 1,
  };
}

// A session is "in progress" only when it has a start and an end on a known
// day. Times are read as the venue's local time; the clock is the server's, so
// a screen whose own clock drifts still highlights the right line.
function sessionLive(session: ProgramItem, fallbackDate: string, now: number): boolean {
  const date = session.date || fallbackDate;
  if (!now || !date || !session.start || !session.end) return false;
  const start = Date.parse(`${date}T${session.start}:00`);
  const end = Date.parse(`${date}T${session.end}:00`);
  return Number.isFinite(start) && Number.isFinite(end) && now >= start && now < end;
}

/** The one line of a scene that waits for the room: what to do now, large. */
function WaitingLine({ children }: { children: React.ReactNode }) {
  return <div className={stageStyles.quizSlot} data-board-waiting=""><p className={stageStyles.quizSlotValue}>{children}</p></div>;
}

function displayedDraw(board: BoardData): DrawOutcome | null {
  if (board.display.type !== "draw" || board.display.ready) return null;
  const history = board.modules.find((module) => module.id === board.display.moduleId && module.type === "draw")?.drawHistory;
  // Old selections without a result ID still follow the latest published draw.
  return (board.display.drawId ? history?.find((result) => result.id === board.display.drawId) : history?.[0]) ?? null;
}

const IDENTITY_PENDING = "이름 공개 준비 중";

function parseDrawCells(value: unknown): DrawCells | null {
  if (typeof value !== "object" || value === null) return null;
  const record = value as Record<string, unknown>;
  if (!Array.isArray(record.cells) || record.cells.length < 1 || record.cells.length > 12) return null;
  const cells = record.cells.map((cell) => (typeof cell === "string" ? cell : null));
  const revealed = cells.filter((cell) => cell !== null).length;
  return { by: record.by === "name" ? "name" : "number", count: cells.length, revealed, cells };
}

// One cell per operator press, opened first, last, then the middle (the server decides; this only draws what it sent).
// Unopened cells stay covered. A cell that opens flips in (digit-land); reduced motion simply swaps it.
function CellReveal({ outcome, reveal, winner, title }: { outcome: DrawOutcome; reveal: DrawCells; winner: DrawWinner | null; title: string }) {
  const complete = reveal.revealed >= reveal.count;
  const [reduceMotion] = useState(prefersReducedMotion);
  const [confetti, setConfetti] = useState(false);
  const previous = useRef(reveal.revealed);
  useEffect(() => {
    const before = previous.current;
    previous.current = reveal.revealed;
    if (reduceMotion || before >= reveal.count || reveal.revealed < reveal.count) return;
    setConfetti(true);
    const timer = window.setTimeout(() => setConfetti(false), 5200);
    return () => window.clearTimeout(timer);
  }, [reveal.revealed, reveal.count, reduceMotion]);
  const wide = reveal.cells.some((cell) => cell !== null && Array.from(cell).length > 1);
  const label = reveal.by === "name" ? "당첨자" : "럭키번호";
  const spoken = reveal.cells.map((cell) => cell ?? "").join("");
  return (
    <div className={drawStyles.resultStage} key={outcome.id}>
      <section className={drawStyles.personNumberOutcome} aria-label="당첨 참가자">
        <p className={drawStyles.numberLabel}>{label}</p>
        <div
          className={`${drawStyles.slotWindow} ${reveal.by === "name" ? drawStyles.slotWindowName : ""}`}
          style={{ maxWidth: `${reveal.count * (reveal.by === "name" ? 330 : 390)}px`, gridTemplateColumns: `repeat(${reveal.count}, minmax(0, 1fr))` }}
          role="img"
          aria-label={complete ? `${label} ${spoken}` : `${label} ${reveal.revealed}/${reveal.count}칸 공개`}
          data-cells-open={reveal.revealed}
        >
          {reveal.cells.map((cell, index) => cell === null
            ? <span className={drawStyles.slotBlank} key={`${outcome.id}-${index}-covered`} aria-hidden="true">?</span>
            : <span className={drawStyles.slotDigit} data-wide={wide && Array.from(cell).length > 1 ? "true" : undefined} key={`${outcome.id}-${index}-open`}>{cell}</span>)}
          <span className={drawStyles.slotSweep} aria-hidden="true" />
        </div>
        <span className={drawStyles.visuallyHidden} role="status" aria-live="polite">{title} {reveal.revealed}/{reveal.count}칸 공개</span>
        {complete && winner ? (
          <div className={drawStyles.personIdentity}>
            <span className={drawStyles.winnerKind}>당첨 참가자</span>
            {reveal.by === "number" ? <strong className={drawStyles.personName}>{winner.name || "이름 정보 없음"}</strong> : null}
            <span className={drawStyles.winnerCompany} aria-hidden={winner.company ? undefined : true}>{winner.company || "\u00a0"}</span>
            {winner.tier ? <span className={drawStyles.winnerTier}>{winner.tier}</span> : null}
          </div>
        ) : null}
      </section>
      {confetti ? <Confetti /> : null}
    </div>
  );
}

function padLucky(value: number, digits: number): string {
  return String(value).padStart(Math.max(1, digits), "0");
}

// One spinning digit for a frame of the server clock. Decoration only: no result is involved.
function spinDigit(tick: number, index: number): number {
  return (Math.imul((tick + index * 7919) | 0, 2654435761) >>> 16) % 10;
}

// The spin while the stage draw is open: the server's spin (draw.spin.start, every screen on that draw), the
// operator's Space key on this board, or a result still landing. The digits are decoration only; the real
// number comes from the server result. They follow the server clock, so screens on the same clock turn alike.
function SpinningNumber({ digits, reduceMotion, clock }: { digits: number; reduceMotion: boolean; clock: () => number }) {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (reduceMotion) return;
    const step = () => setTick(Math.floor(clock() / SPIN_FRAME_MS));
    step();
    const timer = window.setInterval(step, SPIN_FRAME_MS);
    return () => window.clearInterval(timer);
  }, [reduceMotion, clock]);
  const cells = Array.from({ length: digits }, (_, index) => reduceMotion ? "-" : String(spinDigit(tick, index)));
  return (
    <div className={drawStyles.revealMoment} role="status" aria-live="polite">
      <p className={drawStyles.revealLabel}>럭키번호</p>
      <div
        className={`${drawStyles.slotWindow} ${drawStyles.slotWindowRevealing}`}
        style={{ maxWidth: `${digits * 390}px`, gridTemplateColumns: `repeat(${digits}, minmax(0, 1fr))` }}
        aria-hidden="true"
      >
        {cells.map((cell, index) => <span className={drawStyles.slotBlank} key={index}>{cell}</span>)}
        <span className={drawStyles.slotSweep} />
      </div>
      <span className={drawStyles.visuallyHidden}>추첨 중입니다.</span>
    </div>
  );
}

function DrawReveal({
  outcome,
  moduleTitle,
  animate,
  onRevealComplete,
  digits,
  numbered,
  spinning,
  clock,
}: {
  outcome: DrawOutcome | null;
  moduleTitle: string;
  animate: boolean;
  onRevealComplete: (id: string) => void;
  digits: number;
  /** 번호를 쓰는 추첨인가: 아니면 도는 동안 숫자를 굴리지 않고 바퀴를 돌린다. */
  numbered: boolean;
  spinning: boolean;
  /** Server-clock milliseconds (this screen's clock plus its measured offset). */
  clock: () => number;
}) {
  const [completedOutcomeId, setCompletedOutcomeId] = useState<string | null>(null);
  const [reduceMotion] = useState(prefersReducedMotion);
  // The name arrives a few seconds after the number: when an outcome that was
  // shown without identity gains it, the stage celebrates once.
  const pendingIdentityRef = useRef<Set<string>>(new Set());
  const [confettiId, setConfettiId] = useState<string | null>(null);
  const identityHidden = Boolean(outcome?.winners.some((winner) => winner.identityHidden));
  useEffect(() => {
    if (!outcome) return;
    if (identityHidden) {
      pendingIdentityRef.current.add(outcome.id);
      return;
    }
    if (!pendingIdentityRef.current.delete(outcome.id) || reduceMotion) return;
    setConfettiId(outcome.id);
    const timer = window.setTimeout(() => setConfettiId((current) => current === outcome.id ? null : current), 5200);
    return () => window.clearTimeout(timer);
  }, [outcome?.id, identityHidden, reduceMotion]);
  const revealing = Boolean(outcome && animate && !reduceMotion && completedOutcomeId !== outcome.id);
  useEffect(() => {
    if (!outcome || !animate || completedOutcomeId === outcome.id) {
      return;
    }
    if (reduceMotion) {
      onRevealComplete(outcome.id);
      return;
    }
    const timer = window.setTimeout(() => {
      setCompletedOutcomeId(outcome.id);
      onRevealComplete(outcome.id);
    }, 2600);
    return () => window.clearTimeout(timer);
  }, [outcome?.id, animate, completedOutcomeId, reduceMotion, onRevealComplete]);

  const title = outcome?.programName || moduleTitle || "럭키드로우";
  const singleWinner = outcome?.winners.length === 1 ? outcome.winners[0] : null;
  const luckyNumber = singleWinner?.kind === "PERSON" && Number.isSafeInteger(singleWinner.luckyNumber)
    ? singleWinner.luckyNumber as number
    : null;
  const luckyDigits = luckyNumber === null ? [] : padLucky(luckyNumber, digits).split("");

  if (spinning && !numbered) {
    return (
      <div className={drawStyles.awaitingResult} role="status" aria-live="polite">
        <NeutralRouletteWheel className={drawStyles.waitingWheel} spinning={!reduceMotion} />
        <strong>당첨자를 뽑고 있습니다</strong>
      </div>
    );
  }
  if (spinning) return <SpinningNumber digits={digits} reduceMotion={reduceMotion} clock={clock} />;

  if (!outcome) {
    return (
      <div className={drawStyles.awaitingResult} role="status">
        <NeutralRouletteWheel className={drawStyles.waitingWheel} />
        <strong>추첨 결과를 기다리고 있습니다</strong>
      </div>
    );
  }

  if (outcome.reveal) {
    return <CellReveal outcome={outcome} reveal={outcome.reveal} winner={singleWinner} title={title} />;
  }

  if (revealing) {
    if (singleWinner?.kind === "PERSON" && luckyNumber !== null) {
      return (
        <div className={drawStyles.revealMoment} role="status" aria-live="polite">
          <p className={drawStyles.revealLabel}>럭키번호</p>
          <div
            className={`${drawStyles.slotWindow} ${drawStyles.slotWindowRevealing}`}
            style={{ maxWidth: `${luckyDigits.length * 390}px`, gridTemplateColumns: `repeat(${luckyDigits.length}, minmax(0, 1fr))` }}
            aria-hidden="true"
          >
            {luckyDigits.map((_, index) => <span className={drawStyles.slotBlank} key={`${outcome.id}-blank-${index}`}>—</span>)}
            <span className={drawStyles.slotSweep} />
          </div>
          <span className={drawStyles.visuallyHidden}>{title} 럭키번호를 공개합니다.</span>
        </div>
      );
    }

    return (
      <div className={drawStyles.revealMoment} role="status" aria-live="polite">
        <NeutralRouletteWheel spinning />
        <span className={drawStyles.visuallyHidden}>{title} 당첨 결과를 공개합니다.</span>
      </div>
    );
  }

  if (singleWinner?.kind === "PERSON" && luckyNumber !== null) {
    return (
      <div className={drawStyles.resultStage} key={outcome.id}>
        <section className={drawStyles.personNumberOutcome} aria-label="당첨 참가자">
          <p className={drawStyles.numberLabel}>럭키번호</p>
          <div
            className={drawStyles.slotWindow}
            style={{ maxWidth: `${luckyDigits.length * 390}px`, gridTemplateColumns: `repeat(${luckyDigits.length}, minmax(0, 1fr))` }}
            role="img"
            aria-label={`럭키번호 ${luckyNumber}`}
          >
            {luckyDigits.map((digit, index) => (
              <span className={drawStyles.slotDigit} key={`${outcome.id}-${index}`}>{digit}</span>
            ))}
            <span className={drawStyles.slotSweep} aria-hidden="true" />
          </div>
          <div className={drawStyles.personIdentity}>
            <span className={drawStyles.winnerKind}>당첨 참가자</span>
            {singleWinner.identityHidden
              ? <strong className={`${drawStyles.personName} ${drawStyles.identityPending}`} role="status">{IDENTITY_PENDING}</strong>
              : <strong className={drawStyles.personName}>{singleWinner.name || "이름 정보 없음"}</strong>}
            {/* The affiliation line is always mounted so the number never moves when the identity appears. */}
            <span className={drawStyles.winnerCompany} aria-hidden={singleWinner.company ? undefined : true}>{singleWinner.company || "\u00a0"}</span>
            {singleWinner.tier ? <span className={drawStyles.winnerTier}>{singleWinner.tier}</span> : null}
          </div>
        </section>
        {confettiId === outcome.id ? <Confetti /> : null}
      </div>
    );
  }

  if (singleWinner?.kind === "PERSON") {
    return (
      <div className={drawStyles.resultStage} key={outcome.id}>
        <section className={drawStyles.personNameOutcome} aria-label="당첨 참가자">
          <span className={drawStyles.winnerKind}>당첨 참가자</span>
          <strong className={drawStyles.fallbackPersonName}>{singleWinner.identityHidden ? (singleWinner.luckyNumber === null ? "당첨자 확인 중" : IDENTITY_PENDING) : singleWinner.name || "이름 정보 없음"}</strong>
          {singleWinner.company ? <span className={drawStyles.winnerCompany}>{singleWinner.company}</span> : null}
          {singleWinner.luckyNumber === null ? <span className={drawStyles.numberUnavailable}>럭키번호 미발급</span> : null}
          {singleWinner.tier ? <span className={drawStyles.winnerTier}>{singleWinner.tier}</span> : null}
        </section>
        {confettiId === outcome.id ? <Confetti /> : null}
      </div>
    );
  }

  if (singleWinner?.kind === "COMPANY") {
    return (
      <div className={drawStyles.resultStage} key={outcome.id}>
        <section className={drawStyles.companyOutcome} aria-label="당첨 업체">
          <NeutralRouletteWheel className={drawStyles.companyWheel} />
          <div className={drawStyles.companyIdentity}>
            <span className={drawStyles.winnerKind}>당첨 업체</span>
            <strong className={drawStyles.companyName}>{singleWinner.company || singleWinner.name || "업체 정보 없음"}</strong>
            {singleWinner.tier ? <span className={drawStyles.companyTier}>{singleWinner.tier}</span> : null}
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className={drawStyles.resultStage} key={outcome.id}>
      {outcome.winners.length ? (
        <ol className={drawStyles.winnerGrid}>
          {outcome.winners.map((winner, index) => {
            const isCompany = winner.kind === "COMPANY";
            const number = winner.kind === "PERSON" && Number.isSafeInteger(winner.luckyNumber)
              ? winner.luckyNumber as number
              : null;
            const winnerDisplayName = isCompany
              ? winner.company || winner.name || "업체 정보 없음"
              : winner.identityHidden
                ? IDENTITY_PENDING
              : winner.kind === "PERSON"
                ? winner.name || "이름 정보 없음"
                : winner.name || winner.company || "당첨 정보 없음";
            return (
              <li
                className={`${drawStyles.winnerCard} ${isCompany ? drawStyles.winnerCardCompany : number !== null ? drawStyles.winnerCardNumber : ""}`}
                key={`${outcome.id}-${index}`}
              >
                <span className={drawStyles.winnerKind}>
                  {isCompany ? "당첨 업체" : winner.kind === "PERSON" ? "당첨 참가자" : "당첨 결과"}
                </span>
                {number !== null ? <strong className={drawStyles.gridLuckyNumber}>{padLucky(number, digits)}</strong> : null}
                <strong className={drawStyles.winnerName}>{winnerDisplayName}</strong>
                {winner.kind === "PERSON" && winner.company ? <span className={drawStyles.winnerCompany}>{winner.company}</span> : null}
                {winner.kind === "PERSON" && winner.luckyNumber === null ? <span className={drawStyles.numberUnavailable}>럭키번호 미발급</span> : null}
                {winner.tier ? <span className={drawStyles.winnerTier}>{winner.tier}</span> : null}
              </li>
            );
          })}
        </ol>
      ) : (
        <p className={drawStyles.emptyOutcome}>이번 럭키드로우 결과가 없습니다.</p>
      )}
      {confettiId === outcome.id ? <Confetti /> : null}
    </div>
  );
}

// 꾸미기 로고: 왼쪽 위. 그림이 안 열려도 화면은 그대로다(빈 칸).
function LiveLogo({ src }: { src: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img className={stageStyles.liveLogo} src={src} alt="" decoding="async" data-live-logo="true" onError={(event) => { event.currentTarget.style.display = "none"; }} />;
}

function NeutralRouletteWheel({ className, spinning = false }: { className?: string; spinning?: boolean }) {
  return (
    <div className={`${drawStyles.rouletteWheel} ${spinning ? drawStyles.rouletteWheelSpinning : ""} ${className ?? ""}`} aria-hidden="true">
      <span className={drawStyles.wheelPointer} />
      <span className={drawStyles.wheelHub} />
    </div>
  );
}

// An independent screen (/display/[token]) hands the board its payload instead of letting the board poll the
// public event route: the screen feed owns the transport (stream, fallback polling, ordering) and the board
// only draws. `key` changes when the scene content does, `offsetMs` is the server clock minus this clock and
// `lastGoodMs` is the server time of the last good message. A read-only board never acts on key presses.
export type ExternalBoardFeed = {
  payload: object | null;
  key: string;
  stale: boolean;
  offsetMs: number;
  lastGoodMs: number;
};

export default function DisplayBoard({
  slug,
  publicBase = null,
  external,
  readOnly = false,
  press = null,
  previewFileBase,
}: {
  slug: string;
  publicBase?: string | null;
  external?: ExternalBoardFeed;
  readOnly?: boolean;
  /** TV 화면(/display/[token]) 앞에서 누르기: 경품 추첨은 돌리고 멈추고, 룰렛은 돌린다. */
  press?: BoardPress | null;
  /** Console preview only: read the look's pictures from this base (the operator route) instead of the public files. */
  previewFileBase?: string;
}) {
  const [state, setState] = useState<BoardState>({ kind: "loading" });
  const externalRef = useRef(external);
  externalRef.current = external;
  const [revealId, setRevealId] = useState<string | null>(null);
  // Server clock for the "in progress" line: the response's Date header gives
  // the offset from this screen's clock; a minute-scale highlight needs no more.
  const serverOffsetRef = useRef(0);
  const serverClock = useCallback(() => Date.now() + serverOffsetRef.current, []);
  const [nowMs, setNowMs] = useState(0);
  const [reduceMotion] = useState(prefersReducedMotion);
  // Same clock as nowMs: when the last poll that produced a frame arrived.
  const lastGoodRef = useRef(0);
  // A venue screen stays lit for the whole event.
  useScreenWakeLock(true);
  useEffect(() => {
    const tick = () => setNowMs(Date.now() + serverOffsetRef.current);
    tick();
    const id = window.setInterval(tick, 30000);
    return () => window.clearInterval(id);
  }, []);
  const displayedDrawIdRef = useRef<string | null | undefined>(undefined);
  // The result now landing after a spin (kept turning until its server landing moment, then shown without the
  // blank reveal).
  const [landing, setLanding] = useState<{ id: string; untilMs: number } | null>(null);
  useEffect(() => {
    if (!landing) return;
    const wait = landing.untilMs - (Date.now() + serverOffsetRef.current);
    if (wait <= 0) {
      setLanding(null);
      return;
    }
    const timer = window.setTimeout(() => setLanding((current) => current === landing ? null : current), wait);
    return () => window.clearTimeout(timer);
  }, [landing]);
  const visibleDrawReady = state.kind === "ready" && (
    state.data.display.type === "draw" || state.data.modules.some((module) => module.type === "draw")
  );
  const quizKeys = useQuizBoardKeys(
    state.kind === "ready" ? state.data.quizLive : null,
    state.kind === "ready" ? state.data.eventId : "",
    state.kind === "ready" && !readOnly && state.data.display.type === "quiz" && state.data.quizLive !== null,
  );
  const pollDelay = visibleDrawReady || quizKeys.live
    ? ACTIVE_DRAW_POLL_MS
    : POLL_MS;
  const onRevealComplete = useCallback((id: string) => {
    setRevealId((current) => current === id ? null : current);
  }, []);

  useEffect(() => {
    displayedDrawIdRef.current = undefined;
    setRevealId(null);
    setLanding(null);
  }, [slug]);

  // Space-bar draw (operator session only). The key logic lives in draw-board-keys.ts.
  const refreshNowRef = useRef<() => void>(() => {});
  const boardReady = state.kind === "ready" ? state.data : null;
  const drawScene = boardReady !== null && boardReady.display.type === "draw" && !boardReady.display.hidden;
  const serverSpin = drawScene ? boardReady.drawSpin : null;
  const shownOutcome = boardReady ? displayedDraw(boardReady) : null;
  const shownDrawId = shownOutcome?.id ?? null;
  // The program Space acts on: the one the server spins here, else the ready scene's program, else the program of
  // the result on screen, else (an old result without a program) the first open program of the module.
  const keyProgram = drawScene ? (() => {
    const drawable = (program: DrawKeyProgram) => program.moduleId === boardReady.display.moduleId &&
      program.status === "OPEN" && program.winnerCount < program.quota;
    const byId = (id: string) => boardReady.drawPrograms.find((program) => program.id === id && drawable(program)) ?? null;
    if (serverSpin) return byId(serverSpin.programId);
    if (boardReady.display.programId) return byId(boardReady.display.programId);
    if (shownOutcome?.programId) {
      const shown = boardReady.drawPrograms.find((program) => program.id === shownOutcome.programId);
      if (shown) return drawable(shown) ? shown : boardReady.drawPrograms.find(drawable) ?? null;
    }
    return boardReady.drawPrograms.find(drawable) ?? null;
  })() : null;
  const drawKeys = useDrawBoardKeys({
    eventId: boardReady?.eventId ?? "",
    active: !readOnly && drawScene && Boolean(boardReady?.eventId),
    program: keyProgram,
    serverSpin: serverSpin ? { programId: serverSpin.programId, startedAt: serverSpin.startedAt } : null,
    shownDrawId,
    onDrawn: () => refreshNowRef.current(),
  });
  const settleDraw = drawKeys.settle;
  useEffect(() => {
    if (drawKeys.drawnId && shownDrawId === drawKeys.drawnId) settleDraw();
  }, [shownDrawId, drawKeys.drawnId, settleDraw]);

  // One place that turns a public payload into the board state: the poll below and an external feed both end here.
  // Returns false when the payload names no event (the poll counts that as a failed read).
  const applyPayloadRef = useRef<(payload: object) => boolean>(() => false);
  applyPayloadRef.current = (payload: object) => {
    lastGoodRef.current = Date.now() + serverOffsetRef.current;
    const board = toBoard(slug, previewFileBase, payload);
    if (!board) {
      setState({ kind: "missing" });
      return false;
    }
    if (!board.enabled) {
      displayedDrawIdRef.current = undefined;
      setRevealId(null);
      setLanding(null);
      setState({ kind: "disabled", stale: false });
      return true;
    }
    const nextOutcome = displayedDraw(board);
    const nextDrawId = nextOutcome?.id ?? null;
    if (displayedDrawIdRef.current !== nextDrawId) {
      const changed = displayedDrawIdRef.current !== undefined;
      // A result that ended a spin (the server marks it spun), or that this board's own Space spin is waiting for,
      // keeps turning to one server moment and then shows the number, on every screen alike; this includes a
      // screen that opens inside that moment. Any other new result plays the reveal. After the landing moment,
      // and for any other first load or reconnect, nothing replays (RT-07).
      const landAtMs = nextOutcome ? Date.parse(nextOutcome.at) + DRAW_LAND_MS : Number.NaN;
      const lands = !board.display.hidden && nextOutcome !== null && (nextOutcome.spun || (changed && drawKeys.phase !== "idle"));
      if (lands) {
        setRevealId(null);
        setLanding(Number.isFinite(landAtMs) && landAtMs > Date.now() + serverOffsetRef.current && !prefersReducedMotion()
          ? { id: nextOutcome.id, untilMs: landAtMs } : null);
      } else if (changed) {
        setRevealId(board.display.hidden ? null : nextDrawId);
      }
    }
    displayedDrawIdRef.current = nextDrawId;
    const receivedAt = performance.now();
    setState((prev) => {
      // Fast draw reads update the projection without cutting short the
      // ordinary rotation. After a failure, give the current frame a full turn.
      const previous = prev.kind === "ready" && prev.data.display.type === board.display.type ? prev : null;
      const advance = previous !== null && !previous.stale && receivedAt - previous.frameSince >= ROTATION_MS;
      return {
        kind: "ready", data: board, stale: false,
        frame: (previous?.frame ?? 0) + (advance ? 1 : 0),
        frameSince: !previous || previous.stale || advance ? receivedAt : previous.frameSince,
      };
    });
    return true;
  };

  // External feed: apply the payload when the scene changes, follow its stale flag, and keep the idle
  // rotation turning (a stream sends nothing while the content is unchanged, so no poll advances the frame).
  const externalKey = external?.key;
  const externalOn = external !== undefined;
  useEffect(() => {
    const feed = externalRef.current;
    if (!feed || !feed.payload) return;
    serverOffsetRef.current = feed.offsetMs;
    applyPayloadRef.current(feed.payload);
  }, [externalKey]);
  const externalStale = external?.stale ?? false;
  useEffect(() => {
    const feed = externalRef.current;
    if (!feed) return;
    if (feed.stale) lastGoodRef.current = feed.lastGoodMs;
    setState((prev) => (prev.kind === "ready" || prev.kind === "disabled") && prev.stale !== feed.stale ? { ...prev, stale: feed.stale } : prev);
  }, [externalStale]);
  useEffect(() => {
    if (!externalOn) return;
    // 1초마다 보되, 한 장은 ROTATION_MS 이상 보여 준 뒤에만 넘긴다(종류가 바뀐 직후 첫 장이 짧아지지 않게).
    const id = window.setInterval(() => {
      const now = performance.now();
      setState((prev) => prev.kind === "ready" && !prev.stale && now - prev.frameSince >= ROTATION_MS
        ? { ...prev, frame: prev.frame + 1, frameSince: now }
        : prev);
    }, 1000);
    return () => window.clearInterval(id);
  }, [externalOn]);

  useEffect(() => {
    // The screen feed owns the transport for an external board.
    if (externalRef.current) return;
    let stopped = false;
    let timer: number | null = null;
    let inFlight: AbortController | null = null;
    let backoff = false;
    // 콘솔은 이 화면이 실제로 열려 있을 때만 「어느 화면에 띄울까요?」에 보여 준다. 콘솔 안 미리보기(iframe)는 열린 화면이 아니다.
    let framed = true;
    try { framed = window.self !== window.top; } catch { framed = true; }
    const headers: Record<string, string> = framed ? {} : { "x-eventouch-view": "board" };
    function markUnavailable() {
      setState((prev) => prev.kind === "ready" || prev.kind === "disabled"
        ? { ...prev, stale: true }
        : { kind: "failed" });
    }
    function scheduleNext() {
      if (stopped) return;
      const visible = document.visibilityState === "visible";
      const delay = visible && !backoff ? pollDelay : POLL_MS;
      timer = window.setTimeout(() => {
        timer = null;
        void refresh();
      }, delay);
    }
    async function refresh() {
      if (stopped) return;
      if (document.visibilityState !== "visible") {
        scheduleNext();
        return;
      }
      let failed = false;
      const controller = new AbortController();
      inFlight = controller;
      // The deadline covers the response body as well as the headers.
      const timeout = window.setTimeout(() => controller.abort(), POLL_TIMEOUT_MS);
      try {
        const res = await fetch(
          `/api/public/events/${encodeURIComponent(slug)}`,
          { cache: "no-store", signal: controller.signal, headers }
        );
        if (stopped) return;
        if (res.status === 404) {
          failed = true;
          setState({ kind: "missing" });
          return;
        }
        if (!res.ok) {
          failed = true;
          markUnavailable();
          return;
        }
        const serverDate = Date.parse(res.headers.get("date") ?? "");
        if (Number.isFinite(serverDate)) serverOffsetRef.current = serverDate - Date.now();
        const payload = (await res.json()) as object;
        if (stopped) return;
        if (!applyPayloadRef.current(payload)) failed = true;
      } catch {
        failed = true;
        if (!stopped) {
          // A failed poll keeps the last good frame: a venue screen must
          // never go blank on a transient network drop.
          markUnavailable();
        }
      } finally {
        window.clearTimeout(timeout);
        controller.abort();
        inFlight = null;
        if (!stopped) {
          backoff = failed;
          scheduleNext();
        }
      }
    }
    function onVisibilityChange() {
      if (document.visibilityState !== "visible" || timer === null) return;
      window.clearTimeout(timer);
      timer = null;
      void refresh();
    }
    document.addEventListener("visibilitychange", onVisibilityChange);
    refreshNowRef.current = () => {
      if (timer === null || stopped) return;
      window.clearTimeout(timer);
      timer = null;
      void refresh();
    };
    void refresh();
    return () => {
      stopped = true;
      refreshNowRef.current = () => {};
      inFlight?.abort();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [slug, pollDelay]);

  if (state.kind === "loading") {
    return (
      <p className={`${stageStyles.stateStage} ${stageStyles.stateLoading}`} role="status">
        <StateTile tone="neutral" loading />
        화면을 준비하고 있습니다.
      </p>
    );
  }
  if (state.kind === "missing") {
    return (
      <section className={stageStyles.stateStage}>
        <StateTile tone="danger" />
        <h1>행사를 찾을 수 없습니다</h1>
        <p>표시할 행사 화면이 없습니다.</p>
      </section>
    );
  }
  if (state.kind === "failed") {
    // First load never produced a frame, so there is nothing to keep: the
    // poll loop retries on its own.
    return (
      <section className={stageStyles.stateStage} aria-label="화면 오류">
        <StateTile tone="info" />
        <p role="status">잠시 후 화면이 표시됩니다.</p>
      </section>
    );
  }
  if (state.kind === "disabled") {
    return (
      <section className={stageStyles.stateStage} aria-labelledby="display-disabled-heading">
        <StateTile tone="info" />
        <h1 id="display-disabled-heading">행사장 화면 출력이 꺼져 있습니다</h1>
        <p>화면을 켜면 행사 안내가 표시됩니다.</p>
        {state.stale ? <StaleNotice since={staleSince(lastGoodRef.current, nowMs)}>연결 확인 중 · 마지막으로 확인한 상태입니다</StaleNotice> : null}
      </section>
    );
  }

  const { data, frame, stale } = state;
  if (data.display.hidden) return <div className={stageStyles.maskedStage} role="img" aria-label="관객 화면 가림" />;
  const staleLine = stale ? staleSince(lastGoodRef.current, nowMs) : "";
  const dateLabel = publicEventDate(data.date)?.label ?? data.date;
  const module = data.display.moduleId
    ? data.modules.find((item) => item.id === data.display.moduleId)
    : undefined;

  // Operator-selected output wins when it resolves to published content;
  // otherwise the board cycles what exists instead of showing a blank.
  // join: scenes the room takes part in from a phone (poll, quiz, Q&A) carry the QR card.
  // quiz: one stage for a quiz's whole on-air life (answering, then revealed): same key, so
  // the status pill, the question and the QR card stay mounted and only their words change.
  let selected: {
    key: string;
    title: string;
    body: React.ReactNode;
    join?: boolean;
    joinPurpose?: "page";
    /** 룰렛: 돌림판을 크게 그리는 장면(WheelScene.tsx). */
    wheel?: StageWheel;
    lead?: React.ReactNode;
    quiz?: { scale: string; state: "open" | "closed" | "revealed" };
    poll?: { scale: "s" | "m" | "l"; rows: number; short: boolean };
    /** 참가자 사진: 사진이 남은 높이를 채운다. */
    photos?: boolean;
    notice?: boolean;
    /** One line asks the room to take part (a draw that has no result yet, a roulette, a survey, Q&A before its first question): drawn on the ordinary stage, and an event's own guide replaces that line. */
    waiting?: boolean;
  } | null = null;
  const poll = data.display.type === "vote" ? data.voteBoard : data.display.type === "poll" && module?.type === "poll" ? module : null;
  if (data.display.type === "notice") {
    const chosen = data.display.noticeIds.flatMap((id) => data.notices.filter((item) => item.id === id));
    const notice = chosen.length ? chosen[frame % chosen.length] : data.notices.length === 1 ? data.notices[0] : undefined;
    if (notice) {
      // The board shows words only: formatting and pictures stay on phones. A whole room reads it, so [이름] is nobody's name here.
      const words = withReaderName(richPlainText(notice.body));
      selected = {
        key: `notice-${notice.id}`,
        title: withReaderName(notice.title),
        notice: true,
        body: <NoticeBody text={words} />,
      };
    }
  } else if ((data.display.type === "survey" && module?.type === "survey") || data.display.type === "roulette") {
    // 별점은 휴대폰에서 하는 일이라 TV에는 참여 QR과 할 일 한 줄만 나온다. 룰렛은 돌림판을 크게 그리고 그 TV에서도 돌린다.
    const survey = data.display.type === "survey";
    selected = {
      key: survey && module ? `survey-${module.id}` : `roulette-${data.display.rouletteId}`,
      title: survey ? module?.title || "만족도 평가" : data.display.name || "룰렛",
      join: true,
      waiting: true,
      wheel: data.stageWheel ?? undefined,
      lead: <span className="display-live">{survey ? "의견 받는 중" : "참여하는 중"}</span>,
      body: <WaitingLine>{survey ? "휴대폰에서 별점을 남겨 주세요" : "휴대폰에서 룰렛을 돌려 보세요"}</WaitingLine>,
    };
  } else if (poll) {
    const module = poll;
    const total = module.counts.reduce((sum, count) => sum + count, 0);
    const shownOptions = module.options.slice(0, 8);
    // A closed poll's board is its final tally: no join QR, no "진행 중".
    const pollClosed = module.status === "CLOSED";
    const titleLength = Array.from(module.title).length;
    if (module.pollStyle === "ranking") {
      // 순위 투표: 득표 순 시상대(1등이 가운데). 한 사람 한 표, 결과 숨김 설정은 일반 투표와 같다.
      selected = {
        key: `poll-${module.id}`,
        title: module.title,
        join: !pollClosed,
        lead: <span className="display-live">{pollClosed ? "최종 득표순" : "투표 진행 중"}</span>,
        body: module.resultsHidden
          ? <p className="display-count">{module.responseCount}명 참여 · 득표순은 마감 후 공개합니다</p>
          : <RankingBoard options={module.options} counts={module.counts} closed={pollClosed} />,
      };
    } else selected = {
      key: `poll-${module.id}`,
      title: module.title,
      join: !pollClosed,
      // The title steps down with its length and the rows share what is left (board-stage.module.css),
      // so the title, every option, the response count and the venue footer fit one screen.
      poll: {
        scale: titleLength <= 18 ? "s" : titleLength <= 44 ? "m" : "l",
        rows: Math.max(1, shownOptions.length),
        // Every name fits one line at the larger type size; otherwise a row keeps room for two lines.
        short: shownOptions.every((option) => Array.from(option).length <= 8),
      },
      body: (
        <div className="display-poll">
          <div className="poll-head">
            <span className="display-live">{pollClosed ? "최종 결과" : "투표 진행 중"}</span>
            {module.resultsHidden ? <p className="display-count">{module.responseCount}명 참여 · 결과는 마감 후 공개합니다</p> : <p className="display-count">응답 {total}표</p>}
            {module.options.length > shownOptions.length ? <p className="display-count">외 {module.options.length - shownOptions.length}개 항목</p> : null}
          </div>
          <div className="poll-rows">
            {module.resultsHidden ? shownOptions.map((option) => <div className="poll-row" key={option}><span className="poll-name">{option}</span></div>)
              : shownOptions.map((option, index) => {
                const count = module.counts[index] ?? 0;
                const ratio = total ? Math.round((count / total) * 100) : 0;
                return (
                  <div className="poll-row" key={option} data-leader={count > 0 && count === Math.max(...module.counts.slice(0, shownOptions.length)) ? "true" : undefined}>
                    <span className="poll-name">{option}</span>
                    <div className="poll-bar"><span style={{ width: `${ratio}%` }} /></div>
                    <strong><span className="poll-votes">{count}표</span> <b className="poll-pct">{ratio}%</b></strong>
                  </div>
                );
              })}
          </div>
          {module.resultsHidden ? null : <p className="poll-total" data-poll-total="">총 {total}표 · 1인 {data.voteBoard && module === data.voteBoard ? data.voteBoard.picks : 1}표</p>}
        </div>
      ),
    };
  } else if (data.display.type === "quiz" && quizKeys.live && (selected = quizLiveSelected(data, quizKeys.live, quizKeys.view, quizKeys.hint))) {
    // The live quiz scene is built in quiz-board-scene.tsx.
  } else if (data.display.type === "quiz" && module && module.type === "quiz" && (module.revealed || module.status === "OPEN" || module.status === "CLOSED")) {
    // The answer renders only behind module.revealed (the public projection withholds it
    // until then). Once revealed the quiz no longer takes responses, so the card says it
    // opens the event page instead of inviting an answer.
    const revealed = module.revealed;
    const closed = !revealed && module.status === "CLOSED";
    const length = Array.from(module.title).length;
    const answerLength = revealed ? Array.from(module.answer).length : 0;
    selected = {
      key: `quiz-${module.id}`,
      title: module.title,
      join: !closed,
      joinPurpose: revealed ? "page" : undefined,
      quiz: { scale: length <= 22 ? "m" : length <= 56 ? "l" : length <= 110 ? "xl" : "xxl", state: revealed ? "revealed" : closed ? "closed" : "open" },
      lead: <span className="display-live">{revealed ? "정답 공개" : closed ? "응답 마감" : "답변 받는 중"}</span>,
      body: module.quizKind === "choice" ? (
        <div className={stageStyles.quizSlot}>
          <p className={stageStyles.quizSlotLabel} data-quiz-slot="label">{revealed ? "정답 공개" : `${module.responseCount}명 응답`}</p>
          <QuizOptionGrid options={module.options} reveal={revealed ? module : null} counts={revealed ? module.counts : undefined} />
        </div>
      ) : (
        <div className={stageStyles.quizSlot}>
          <p className={stageStyles.quizSlotLabel} data-quiz-slot="label">{revealed ? "정답" : `${module.responseCount}명 응답`}</p>
          <p className={stageStyles.quizSlotValue} data-quiz-slot="value" data-answer={answerLength > 48 ? "l" : answerLength > 16 ? "m" : "s"}>
            {revealed ? module.answer : closed ? "정답 공개 전입니다" : "휴대폰으로 답변하세요"}
          </p>
        </div>
      ),
    };
  } else if (data.display.type === "draw" && module && module.type === "draw" && !data.display.drawId
    && (data.display.ready ? module.entry && module.status === "OPEN"
      : !module.drawHistory.length && !data.drawPrograms.some((program) => program.moduleId === module.id))) {
    // 간단 추첨은 결과를 공개하기 전에도 화면에 뜬다: 응모를 받는 동안은 참여 QR과 함께, 마감하면 곧 뽑는다고 알린다.
    // 「응모한 사람 중에서」 뽑는 무대 추첨도 응모를 받는 동안은 같은 안내이고, 마감하면 돌리기를 기다리는 장면이 된다.
    const taking = module.entry && module.status === "OPEN";
    selected = {
      key: `draw-waiting-${module.id}`,
      title: module.title || "추첨",
      join: taking,
      waiting: true,
      lead: <span className="display-live">{taking ? "응모 받는 중" : module.entry ? "응모 마감" : "추첨 준비"}</span>,
      body: <WaitingLine>{taking ? "휴대폰으로 응모하세요" : "곧 당첨자를 뽑습니다"}</WaitingLine>,
    };
  } else if (data.display.type === "draw" && module && module.type === "draw") {
    const outcome = displayedDraw(data);
    // While a program spins on the ready scene (the server's spin, this board's Space, or a press on this TV that is on
    // its way to the server), the heading already names that program, as its result will.
    const starting = drawKeys.phase !== "idle" || press?.pending === "spin";
    const spinProgramId = serverSpin?.programId ?? (starting ? keyProgram?.id ?? "" : "");
    const spinName = spinProgramId ? data.drawPrograms.find((program) => program.id === spinProgramId)?.name ?? "" : "";
    const numbered = data.drawPrograms.find((program) => program.id === (spinProgramId || outcome?.programId))?.numbered === true;
    selected = {
      key: `draw-${module.id}`,
      title: outcome?.programName || spinName || module.title || "럭키드로우",
      body: (
        <DrawReveal
          outcome={outcome}
          moduleTitle={module.title}
          animate={Boolean(outcome && revealId === outcome.id && outcome.id !== drawKeys.drawnId)}
          onRevealComplete={onRevealComplete}
          digits={data.luckyDigits}
          numbered={numbered}
          spinning={starting || serverSpin !== null || Boolean(outcome && landing?.id === outcome.id)}
          clock={serverClock}
        />
      ),
    };
  } else if (data.display.type === "qa" && (boardQuestions(data).length || (module?.type === "qa" && module.status === "OPEN"))) {
    // The program's own title names the scene. Before the first approved question it asks for questions with the QR card.
    selected = {
      key: "qa",
      title: (module?.type === "qa" && module.title) || "질문과 답변",
      join: true,
      joinPurpose: module?.type === "qa" && module.status === "CLOSED" ? "page" : undefined,
      waiting: !boardQuestions(data).length,
      body: !boardQuestions(data).length ? <WaitingLine>휴대폰으로 질문을 보내 주세요</WaitingLine> : (
        <div className="display-questions">
          {boardQuestions(data).slice(0, 4).map((question) => (
            <section className="display-question" key={question.id}>
              <h3>{question.text}</h3>
              {question.answer ? <p>{question.answer}</p> : null}
            </section>
          ))}
        </div>
      ),
    };
  } else if (data.display.type === "quizrank" && data.quizRank && data.quizRank.rows.length) {
    selected = {
      key: "quizrank",
      title: data.quizRank.title ? `${data.quizRank.title} 순위` : "퀴즈 순위",
      lead: <span className="display-live">정답 수 순위</span>,
      body: <QuizRankBoard rank={data.quizRank} />,
    };
  } else if (data.display.type === "photo" && data.photos.length) {
    // One photo event names the scene; with several (or none) the photos are the whole event's.
    const photoEvents = data.modules.filter((item) => item.type === "photo" && item.title);
    const photos = data.photos.slice(0, 6);
    selected = {
      key: "photo",
      title: photoEvents.length === 1 ? photoEvents[0].title : "함께한 순간",
      photos: true,
      body: (
        <div className={stageStyles.photos} data-photo-wall="" style={{ "--photo-cols": photos.length === 4 ? 2 : Math.min(3, photos.length) } as React.CSSProperties}>
          {photos.map((photo) => (
            <figure key={photo.id}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className={stageStyles.photoBack} src={photo.fileId || photo.data} alt="" aria-hidden="true" decoding="async" />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={photo.fileId || photo.data} alt={photo.caption} decoding="async" />
              {photo.caption ? <figcaption><span>{photo.caption}</span></figcaption> : null}
            </figure>
          ))}
        </div>
      ),
    };
  }

  if (data.display.type === "scene") {
    const scene = data.scenes.find((item) => item.id === data.display.sceneId);
    if (scene) {
      const look = resolveLiveStyle(data.liveStyle, { kind: "other", moduleId: null });
      return (
        <SceneBoard
          scene={scene} slug={slug} publicBase={publicBase} logoUrl={look.logo || data.logo} venueName={data.venueName}
          stale={stale ? <StaleNotice since={staleLine}>연결 확인 중 · 마지막 화면입니다</StaleNotice> : null}
          readOnly={readOnly}
        />
      );
    }
  }
  if (selected) {
    const drawSelected = data.display.type === "draw" && !selected.waiting;
    const kind: SceneKind = drawSelected ? "draw" : data.display.type === "quiz" ? "quiz" : "other";
    const target = lookTarget(data);
    const look = resolveLiveStyle(data.liveStyle, { kind, ...target }, { draw: data.drawLook, quiz: data.quizConfig });
    // 제목은 비우면 장면의 기본 제목이다(퀴즈 시작 화면은 퀴즈 메뉴 이름).
    // 꾸미기 제목은 이름표 같은 장면(럭키드로우, 퀴즈 시작)의 제목만 바꾼다. 질문·투표·공지처럼 제목이 곧 내용인 장면은
    // 그 글을 그대로 두고, 꾸미기 제목은 그 위에 따로 한 줄로 보인다.
    // 룰렛은 저마다 이름이 있으므로 그 룰렛에 적은 제목만 이름을 대신한다.
    const own = target.moduleId ? data.liveStyle?.programs[target.moduleId] : undefined;
    const retitle = Boolean(look.title) && (drawSelected || selected.key === "quiz-intro" || (data.display.type === "roulette" && Boolean(own?.title)));
    if (retitle) selected = { ...selected, title: look.title };
    // 이 이벤트에만 적은 안내는 화면에 늘 나오는 한 줄(「휴대폰에서 룰렛을 돌려 보세요」)을 대신한다. 행사 전체의 안내는 그 위에 한 줄로 더해진다.
    const words = selected.waiting ? own?.guide : "";
    if (words) selected = { ...selected, body: <WaitingLine>{words}</WaitingLine> };
    const kicker = look.title && !retitle ? look.title : "";
    const wheel = selected.wheel;
    const names = wheel ? stageNames(wheel) : null;
    const notice = drawSelected ? drawKeys.notice || press?.notice : wheel ? press?.notice : "";
    return (
      <section className={`display-board ${drawSelected ? drawStyles.cinematicBoard : stageStyles.dark}`} {...lookProps(look, kind)} aria-live="off" data-surface={readOnly ? "display" : undefined}>
        <header className="display-header">
          {look.logo ? <LiveLogo src={look.logo} /> : !drawSelected ? <span className="display-brand">EVENTOUCH</span> : null}
          {stale ? <StaleNotice since={staleLine}>연결 확인 중 · 마지막 화면입니다</StaleNotice> : null}
          <p className="display-date">{dateLabel}</p>
        </header>
        <div
          className={`display-content ${drawSelected ? drawStyles.cinematicContent : wheel ? wheelStyles.scene : ""}`}
          data-wheel={wheel ? (names ? "true" : "list") : undefined}
          data-join={selected.join && !drawSelected && !wheel ? "true" : undefined}
          data-quiz={selected.quiz?.scale}
          data-poll={selected.poll?.scale}
          data-poll-short={selected.poll?.short ? "true" : undefined}
          data-notice={selected.notice ? "true" : undefined}
          data-photos={selected.photos ? "true" : undefined}
          style={selected.poll ? ({ "--poll-rows": selected.poll.rows } as React.CSSProperties) : undefined}
        >
          <h1>{data.name}{selected.poll ? <span data-board-kind="true"> / 실시간 투표</span> : null}</h1>
          {wheel ? (
            <WheelScene
              key={selected.key} wheel={wheel} names={names} title={selected.title} kicker={kicker} guide={own?.guide || look.guide} look={wheelLook(data.liveStyle, data.display.rouletteId)} ink={sceneInk(look, kind)}
              play={press ?? (readOnly ? "picture" : null)} still={reduceMotion} clock={serverClock} slug={slug} publicBase={publicBase}
            />
          ) : (
            <article
              className={`display-frame ${drawSelected ? drawStyles.cinematicFrame : ""}`}
              key={selected.key}
              data-quiz-state={selected.quiz?.state}
            >
              {kicker ? <p className={stageStyles.liveKicker} data-live-title="true">{kicker}</p> : null}
              {selected.lead}
              <h2 className={drawSelected ? drawStyles.cinematicHeading : undefined}>{selected.title}</h2>
              {look.guide && !words ? <p className={stageStyles.liveGuide} data-live-guide="true">{look.guide}</p> : null}
              {selected.body}
            </article>
          )}
          {selected.join && !drawSelected && !wheel ? <JoinCard slug={slug} publicBase={publicBase} purpose={selected.joinPurpose} /> : null}
        </div>
        {notice ? <p className={drawStyles.keyNotice} role="status">{notice}</p> : null}
        {drawSelected
          ? data.venueName ? <footer className="display-footer"><span>{data.venueName}</span></footer> : null
          : data.venueName ? <footer className="display-footer"><span>{data.venueName}</span></footer> : null}
      </section>
    );
  }

  // 아무것도 띄우지 않았을 때 도는 화면. 공지는 「화면에 띄우기」로 고른 것만 TV에 나온다: 휴대폰에만 올린 공지는 여기 없다.
  const frames: Array<{ key: string; title: string; body: React.ReactNode }> = [];
  if (data.program.length) {
    const shownSessions = data.program.slice(0, 10);
    frames.push({
      key: "program",
      title: "시간표",
      body: (
        <ul style={{ "--rows": shownSessions.length } as React.CSSProperties}>
          {shownSessions.map((session) => {
            const live = sessionLive(session, data.date, nowMs);
            // A session on another day than the event's date keeps its date.
            const when = [session.date && session.date !== data.date ? session.date.slice(5) : "", session.start].filter(Boolean).join(" ");
            return (
              <li className="program-item" key={session.id} data-live={live ? "true" : undefined}>
                <span className="program-time">{when}</span>
                <span className="program-title">{session.title}</span>
                <span className="program-meta">{[session.place, live ? "진행 중" : ""].filter(Boolean).join(" · ")}</span>
              </li>
            );
          })}
          {data.program.length > shownSessions.length ? (
            <li className="program-item">
              <span className="program-title">외 {data.program.length - shownSessions.length}개 일정</span>
            </li>
          ) : null}
        </ul>
      ),
    });
  }
  if (data.venueName) {
    frames.push({
      key: "venue",
      title: "오시는 길",
      body: <p>{data.venueName}</p>,
    });
  }
  if (!frames.length) {
    // Idle keeps the same footer as a selected board: the venue stays
    // visible while waiting, and the idle→selected switch adds content
    // without shifting the frame.
    // 대기 화면도 행사 전체 꾸미기(로고·색)를 따른다.
    const idleLook = resolveLiveStyle(data.liveStyle, { kind: "other", moduleId: null });
    return (
      <section className={`display-board display-idle ${stageStyles.dark}`} {...lookProps(idleLook, "other")}>
        {idleLook.logo ? <LiveLogo src={idleLook.logo} /> : <p>EVENTOUCH</p>}
        <h1>{data.name}</h1>
        <p>{dateLabel}</p>
        {stale ? <StaleNotice since={staleLine}>연결 확인 중 · 마지막 화면입니다</StaleNotice> : null}
        <p>화면 준비 중</p>
        {data.venueName ? <footer className="display-footer"><span>{data.venueName}</span></footer> : null}
      </section>
    );
  }
  const current = frames[frame % frames.length];
  const rotationLook = resolveLiveStyle(data.liveStyle, { kind: "other", moduleId: null });
  return (
    <section className={`display-board ${stageStyles.dark}`} {...lookProps(rotationLook, "other")} aria-live="off" data-surface={readOnly ? "display" : undefined}>
      <header className="display-header">
        {rotationLook.logo ? <LiveLogo src={rotationLook.logo} /> : <span className="display-brand">EVENTOUCH</span>}
        {stale ? <StaleNotice since={staleLine}>연결 확인 중 · 마지막 화면입니다</StaleNotice> : null}
        <p className="display-date">{dateLabel}</p>
      </header>
      <div className="display-content">
        <h1>{data.name}</h1>
        <article className="display-frame" key={current.key}>
          {rotationLook.title ? <p className={stageStyles.liveKicker} data-live-title="true">{rotationLook.title}</p> : null}
          <h2>{current.title}</h2>
          {rotationLook.guide ? <p className={stageStyles.liveGuide} data-live-guide="true">{rotationLook.guide}</p> : null}
          {current.body}
        </article>
      </div>
      {data.venueName ? <footer className="display-footer"><span>{data.venueName}</span></footer> : null}
    </section>
  );
}

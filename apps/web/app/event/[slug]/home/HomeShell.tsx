"use client";

import ValidatedForm from "../../../ui/ValidatedForm";


import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import ProductLink from "../../../ui/ProductLink";
import dynamic from "next/dynamic";
import TicketView from "../ticket/TicketView";
import GuideNoticeList from "../GuideNoticeList";
import { fetchWithDeadline } from "../../../../lib/request-deadline";
import styles from "./home.module.css";
import { StampBoard, StampDialog, type StampDialogState } from "./StampBoard";
import { buildStampBoard, isStampBooth, stampAlertFor, stampChipFor, stampUnavailableMessage } from "../../../../lib/stamp-board";
import AttendeeHomeLanding, { HOME_MENUS, PLAY_KEYS, playMenuKeys, type HomeMenuKey, type HomeOff } from "./AttendeeHomeLanding";
import { PLAY_ROWS, PROGRAM_KINDS, PROGRAM_STATE_WORD, featureUnavailableMenus, programState, rouletteRowState, timetableHasImage, venueEntered, venueHasInfo } from "../../../../lib/attendee-home-extras";
import { koreaClock, parseHomeSessions, type HomeEventTime, type HomeSession } from "../../../../lib/attendee-now";
import { parseHomePhotos, type HomePhoto, type HomeStyle } from "../../../../lib/attendee-home";
import { homeSurfaceStyle } from "../../../../lib/home-surface";
import AttendeeSurface from "../ui/AttendeeSurface";
import AttendeeStateMessage from "../ui/AttendeeStateMessage";
import AttendeeListRow, { AttendeeList } from "../ui/AttendeeListRow";
import BottomAction from "../ui/BottomAction";
import { homeLook } from "../../../../lib/attendee-look";
import { readAttendeeTheme } from "../event-theme";
import { normalizeHomeMenus, type HomeMenus, type HomeProgram } from "../../../../lib/attendee-home-menus";
import { isRecoveryBlocked, useVerificationMode } from "../../../../lib/use-verification-mode";
import { usePublicOrganizerContact } from "../../../../lib/use-public-organizer-contact";
import { publicRecoveryContact } from "../../../../lib/public-recovery-contact";
import { useUnsavedNavigationGuard } from "../../../../lib/use-unsaved-navigation-guard";
import type { GuestReceiptPointer } from "../../../../lib/receipt-recovery";
import { useCommandIds, useGuestReceipts } from "../../../../lib/use-guest-receipts";
import { boothCanAttempt, boothHoursLine, boothOperatingStatus, isBoothContextChanged } from "../../../../lib/booth-availability";
import { captureServerClock, readServerClock, type ServerClock } from "../../../../lib/server-clock";
import { consumeTicketIntake, fetchAttendeeTicket, forgetRefusedTicket, settleVerifiedTicket } from "../../../../lib/attendee-ticket-intake";
import { noTicketHereNote } from "../attendee-guidance";
import { signupAvailability, type SignupAvailability } from "../signup-availability";
import { asRecord, text } from "../../../../lib/json-guards";
import { noticeHex } from "../../../../lib/notice-color";

// The scanner (and its decoder) loads only when the attendee opens it: the
// home shell never pays for jsQR until the first booth scan.
const CameraScan = dynamic(() => import("../../../CameraScan"), {
  ssr: false,
});

// Attendee home shell: ticket, application information, notices, lucky number,
// roulette, ranked vote and booth stamping share one route. The ticket bearer lives in tab memory only
// (sessionStorage, same key as the ticket screen) and travels in the
// Authorization header; it is never rendered or written to persistent
// storage. Guest writes go through the event command path with the resolved
// event id, exactly like the engagement screen.

type PublicEvent = {
  id: string;
  slug: string;
  name: string;
  date: string;
  start: string;
  end: string;
  capacity: number;
  stage: string;
  features: string[];
};

// What a visitor without a ticket can still do about applying (read once with the event); the "no ticket" panels
// only offer "처음 신청하기" while the intake really takes applications.
const SignupContext = createContext<SignupAvailability | null>(null);

const HOME_READ_TIMEOUT_MS = 8000;
const HOME_REFRESH_INTERVAL_MS = 4500;
// Notices, draw numbers and booth info change rarely and nobody is watching a
// counter there, so those tabs refresh on a slower beat (2026-11-23).
const HOME_IDLE_REFRESH_INTERVAL_MS = 20000;

type Notice = { id: string; title: string; body: string; pinned?: boolean; color?: string; textColor?: string; at?: string };

// The home's one status chip, said the way the ticket says it (TicketView entryLabel), shortened.
function homeStatusLabel(participant: Record<string, unknown>): string | null {
  const status = text(participant.status).toUpperCase();
  const paid = ["FREE", "PAID"].includes(text(participant.paymentStatus).toUpperCase());
  if (status === "APPROVED" && paid) return participant.inside === true ? "입장 중" : participant.everIn === true ? "입장 완료" : "참가 확정";
  if (status === "APPROVED") return "결제 확인 필요";
  if (status === "PENDING") return "승인 대기";
  if (status === "WAITLIST") return "대기 명단";
  if (status === "CANCELLED") return "신청 취소";
  return null;
}

type Team = { id: string; name: string; order: number };
type VoteCount = { count: number; ranks: { 1: number; 2: number; 3: number } };
type VoteConfig = { pickCount: number; status: "OPEN" | "CLOSED"; resultsPublished: boolean };
type RoulettePrize = { id: string; tier: number; label: string; noReward?: boolean };
type RouletteResult = { tier: number; label: string; at: string; noReward?: boolean };
type RouletteConfig = {
  status: "DRAFT" | "OPEN" | "CLOSED";
  open: boolean;
  startsAt: string | null;
  endsAt: string | null;
  scheduleNeedsReview: boolean;
  prizes: RoulettePrize[];
};
type RewardEntitlement = { id: string; name: string; status: string; at: string };
type DrawProgram = {
  id: string;
  name: string;
  quota: number;
  moduleId: string;
  status: string;
  published: boolean;
  drawnAt: string;
  winnerCount: number;
  winners: Array<{
    name: string;
    company: string;
    kind?: "PERSON" | "COMPANY";
    tier?: string;
    luckyNumber?: number;
  }>;
};

type TicketWorkspace = {
  teams?: unknown;
  voteCounts?: unknown;
  voteSubmitted?: unknown;
  ownVote?: unknown;
  lucky?: unknown;
  roulette?: unknown;
  rouletteConfig?: unknown;
  rouletteView?: unknown;
  rewards?: unknown;
  voteConfig?: unknown;
  drawPrograms?: unknown;
  booths?: unknown;
  ticketBalance?: unknown;
  visits?: unknown;
  stampMode?: unknown;
  stampGoal?: unknown;
};

type HomeBooth = {
  id: string;
  /** This booth's own 인증 방식 when it overrides the event's; absent follows the event. */
  authMode?: "SELF" | "STAFF";
  name: string;
  limit: number;
  status: string;
  startsAt: string | null;
  endsAt: string | null;
  capacity: number;
  used: number;
  ticketKind: "NONE" | "INCREASE" | "DECREASE";
  ticketQty: number;
  stampImageId: string | null;
};
type StampMode = "SELF" | "STAFF";
type PendingGuestCommand = {
  key: string;
  formKey: string;
  eventId: string;
  slug: string;
  ticketToken: string;
  commandId: string;
  command: string;
  payload: Record<string, unknown>;
  teamNames: Record<string, string>;
  message: string;
};
type CompletedGuestCommand = {
  eventId: string;
  slug: string;
  ticketToken: string;
  message: string;
};

type LoadedTicketContext = { slug: string; eventId: string; ticketToken: string };

type LoadState =
  | { kind: "loading" }
  // Event lookup, ticket, and transport failures read differently and
  // recover differently: an unknown slug is not a lost ticket, and a lost
  // ticket link is not a dropped connection. The reason keeps the panel
  // honest and the retry scoped to the same tab and context.
  | {
      kind: "failed";
      reason: "event-missing" | "ticket-invalid" | "transient";
      message: string;
      eventName: string;
      hasTicket: boolean;
    }
  | {
      kind: "ready";
      eventId: string;
      eventName: string;
      keyvisual: string | null;
      defaultHomeBanner: "legacy" | "neutral";
      homeStyle: HomeStyle;
      accent: string | null;
      homeMenus: HomeMenus;
      programs: HomeProgram[];
      sessions: HomeSession[];
      /** The event's own day and hours, and the published 행사 소개 the home shows as the organizer's welcome. */
      eventTime: HomeEventTime;
      intro: string;
      venue: string;
      /** 행사장 정보 has something to open on the guide page, and the program page is not switched off (추가 메뉴·프로그램 칸). */
      venueInfo: boolean;
      /** A place is entered (the row's line says 준비 중 until then). */
      venueFilled: boolean;
      programsOpen: boolean;
      hasTimetable: boolean;
      rankedVote: boolean;
      /** The organizer's 참가자 문의처 from the public read ("" when none): one line at the bottom of the home. */
      contact?: string;
      /** Whom the home greets and the one status chip; null without a ticket. */
      attendee: { name: string; status: string | null; reentry?: boolean } | null;
      photos: HomePhoto[];
      hasTicket: boolean;
      /** 운영자 미리보기(?preview=attendee): 신청을 마친 참가자 홈을 그대로 보여 주는 가짜 상태. 티켓·쓰기는 서버가 거절한다. */
      preview?: boolean;
      ticketToken: string;
      notices: Notice[];
      teams: Team[];
      voteCounts: Record<string, VoteCount>;
      voteConfig: VoteConfig | null;
      voteSubmitted: boolean;
      ownPicks: Array<{ teamId: string; rank: number | null }>;
      lucky: { number: number; at: string } | null;
      luckyDigits: number;
      drawLook: { textColor: string; bgColor: string; bgImage: string } | null;
      roulette: RouletteResult | null;
      rouletteConfig: RouletteConfig | null;
      rewards: RewardEntitlement[];
      drawPrograms: DrawProgram[];
      stampMode: StampMode;
      /** Per-event stamp-tour goal; null when the event has none (the default). */
      stampGoal: { count: number; prize: string } | null;
      serverClock: ServerClock | null;
      stampStatus?: "checking" | "stale";
      refreshFailed?: boolean;
      booths: HomeBooth[];
      ownVisits: Record<string, number>;
      /** The attendee's own gacha ticket balance, derived on the server. */
      ticketBalance: number;
      hasPrograms: boolean;
      unavailable: HomeOff[];
      /** What a visitor without a ticket can do about applying right now; null when the attendee has a ticket. */
      signup: SignupAvailability | null;
    };

type Tab = HomeMenuKey;

const OTHER_TICKET_RESULT = "앞서 열었던 티켓으로 보낸 내용은 확인했습니다. 지금 티켓의 결과가 아니니 그 티켓을 다시 열어 확인해 주세요.";

function guestCommandName(command: string): string {
  if (command === "lucky.assign") return "럭키번호 발급";
  if (command === "roulette.spin") return "룰렛 추첨";
  if (command === "vote.ranked") return "순위 투표";
  if (command === "booth.visit") return "부스 인증";
  return "참가 활동";
}

function recoveredCommandMessage(pending: PendingGuestCommand, data: Record<string, unknown>): string {
  if (pending.command === "lucky.assign") {
    const lucky = asRecord(data.lucky);
    return typeof lucky?.number === "number" ? `럭키번호 ${lucky.number}번이 발급되었습니다.` : "럭키번호 발급을 확인했습니다.";
  }
  if (pending.command === "roulette.spin") {
    const roulette = asRecord(data.roulette);
    if (!roulette) return "룰렛 추첨 결과를 확인했습니다.";
    return roulette.noReward === true
      ? `${text(roulette.label) || `제${String(roulette.tier)} 슬롯`} · 지급 없음`
      : `룰렛 결과: ${text(roulette.label) || `제${String(roulette.tier)} 경품`}`;
  }
  if (pending.command === "vote.ranked") {
    const vote = asRecord(data.vote);
    const names = Array.isArray(vote?.picks)
      ? vote.picks.flatMap((item) => {
          const pick = asRecord(item);
          return typeof pick?.teamId === "string" && pending.teamNames[pick.teamId]
            ? [{ rank: Number(pick.rank) || 99, name: pending.teamNames[pick.teamId] }]
            : [];
        }).sort((a, b) => a.rank - b.rank).map((pick) => pick.name)
      : [];
    return names.length ? `투표가 접수되었습니다. 내 선택 · ${names.join(" · ")}` : "투표가 접수되었습니다.";
  }
  if (pending.command === "booth.visit") {
    const booth = text(data.booth, "부스");
    return `${booth} 인증을 기록했습니다.`;
  }
  return "반영된 것을 확인했습니다.";
}

function PendingGuestCommandRecovery({
  commands,
  receipts,
  storageAvailable,
  receiptMessage,
  recoveringCommandKey,
  isCurrentContext,
  onRetry,
  onCheck,
  onForget,
  onAbandon,
}: {
  commands: PendingGuestCommand[];
  receipts: GuestReceiptPointer[];
  storageAvailable: boolean;
  receiptMessage: string | null;
  recoveringCommandKey: string | null;
  isCurrentContext: (snapshot: PendingGuestCommand) => boolean;
  onRetry: (key: string) => void;
  onCheck: (pointer: GuestReceiptPointer) => void;
  onForget: (pointer: GuestReceiptPointer) => void;
  onAbandon: (key: string) => void;
}) {
  const savedOnly = receipts.filter((pointer) => !commands.some((command) => command.commandId === pointer.commandId));
  if (!commands.length && !savedOnly.length && !receiptMessage) return null;
  return (
    <section className={styles.commandRecovery} aria-labelledby="pending-command-recovery-title">
      <h2 id="pending-command-recovery-title" className={styles.commandRecoveryTitle}>처리 여부를 확인하지 못한 요청</h2>
      <p className={styles.commandRecoveryMemory}>
        입력한 내용은 이 화면에만 남아 있습니다. {storageAvailable ? "새로고침하면 반영됐는지만 확인할 수 있습니다." : "화면을 떠나기 전에 아래에서 결과를 확인해 주세요."}
      </p>
      {!storageAvailable ? <p role="alert">이 브라우저에서 결과 확인 정보를 저장할 수 없습니다.</p> : null}
      {receiptMessage ? <p role="status">{receiptMessage}</p> : null}
      {commands.map((command) => {
        const recoveryId = `${command.key}:${command.commandId}`;
        const recovering = recoveringCommandKey === recoveryId;
        const sameContext = isCurrentContext(command);
        const pointer = receipts.find((item) => item.commandId === command.commandId);
        return (
          <article className={styles.commandRecoveryItem} key={command.commandId}>
            <h3 className={styles.commandRecoveryItemTitle}>{guestCommandName(command.command)}</h3>
            <p className={styles.commandRecoveryMessage} role="alert">
              {command.message}
            </p>
            {!sameContext ? (
              <p className={styles.commandRecoveryNote} role="note">
                앞서 열었던 티켓으로 보낸 내용입니다. 아래에서 확인해도 그 티켓의 결과만 확인합니다.
              </p>
            ) : null}
            <p className={styles.commandRecoveryNote}>
              ‘확인 중단’을 눌러도 이미 반영된 내용은 취소되지 않습니다.
            </p>
            {recovering ? <p className={styles.commandRecoveryProgress} role="status">결과를 확인하고 있습니다.</p> : null}
            <div className={styles.commandRecoveryActions}>
              {pointer ? <button type="button" className={styles.recoveryRetryButton} disabled={recoveringCommandKey !== null} onClick={() => onCheck(pointer)}>서버 처리 확인</button> : null}
              <button
                type="button"
                className={pointer ? styles.recoveryAbandonButton : styles.recoveryRetryButton}
                disabled={recoveringCommandKey !== null}
                onClick={() => onRetry(command.key)}
              >
                {recovering ? "원래 요청 전송 중…" : "원래 요청 다시 보내기"}
              </button>
              <button
                type="button"
                className={styles.recoveryAbandonButton}
                onClick={() => onAbandon(command.key)}
              >
                확인 중단
              </button>
            </div>
          </article>
        );
      })}
      {savedOnly.map((pointer) => <article className={styles.commandRecoveryItem} key={pointer.commandId}>
        <h3 className={styles.commandRecoveryItemTitle}>{guestCommandName(pointer.command)}</h3>
        <p className={styles.commandRecoveryNote}>반영됐는지만 확인합니다. 다시 보내지 않습니다.</p>
        <div className={styles.commandRecoveryActions}>
          <button type="button" className={styles.recoveryRetryButton} disabled={recoveringCommandKey !== null} onClick={() => onCheck(pointer)}>서버 처리 확인</button>
          <button type="button" className={styles.recoveryAbandonButton} disabled={recoveringCommandKey !== null} onClick={() => onForget(pointer)}>목록에서 지우기</button>
        </div>
      </article>)}
    </section>
  );
}

function CompletedGuestCommandNotices({
  commands,
  isCurrentContext,
}: {
  commands: Array<[string, CompletedGuestCommand]>;
  isCurrentContext: (command: CompletedGuestCommand) => boolean;
}) {
  if (!commands.length) return null;
  return (
    <div className={styles.commandCompletedList}>
      {commands.map(([key, command]) => (
        <p className={styles.commandCompleted} role="status" key={key}>
          {isCurrentContext(command)
            ? command.message
            : OTHER_TICKET_RESULT}
        </p>
      ))}
    </div>
  );
}

// The landing retains the six established entries and adds paths to the
// attendee's application, published event information and participation.
export default function HomeShell({ slug }: { slug: string }) {
  const [state, setState] = useState<LoadState>({ kind: "loading" });
  const [activeTab, setActiveTab] = useState<Tab | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const recoveryBlocked = isRecoveryBlocked(useVerificationMode());
  // With a ticket in hand nothing here says "ask the organizer", so the contact is not requested.
  const organizerContact = usePublicOrganizerContact(slug, recoveryBlocked && !(state.kind === "ready" && state.hasTicket));
  const ticketRef = useRef<string>("");
  const ticketSlugRef = useRef(slug);
  const currentContextRef = useRef<LoadedTicketContext | null>(null);
  const { commandIdsRef, commandIdFor } = useCommandIds();
  const currentCommandIdsRef = useRef<Record<string, string>>({});
  const pendingCommandsRef = useRef<Record<string, PendingGuestCommand>>({});
  const [pendingCommands, setPendingCommands] = useState<Record<string, PendingGuestCommand>>({});
  const [completedCommands, setCompletedCommands] = useState<Record<string, CompletedGuestCommand>>({});
  const [recoveringCommandKey, setRecoveringCommandKey] = useState<string | null>(null);
  const [detailDirty, setDetailDirty] = useState(false);
  // The Korean wall clock for the 「지금 진행 중」 card, read after mount so server and client markup agree.
  const [clock, setClock] = useState<{ date: string; time: string } | null>(null);
  useEffect(() => {
    const tick = () => setClock(koreaClock(new Date()));
    tick();
    const timer = window.setInterval(tick, 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const [activeWrites, setActiveWrites] = useState(0);
  const { receipts, receiptsRef, storageAvailable: receiptStorageAvailable, rememberReceipt, forgetReceipt } = useGuestReceipts(slug);
  const [receiptMessage, setReceiptMessage] = useState<string | null>(null);
  const onDetailDirtyChange = useCallback((dirty: boolean) => setDetailDirty(dirty), []);
  const hasPendingWork = Object.keys(pendingCommands).length > 0 || activeWrites > 0;
  useUnsavedNavigationGuard(detailDirty || hasPendingWork,
    hasPendingWork
      ? "결과를 확인하는 중입니다. 지금 이동해도 보낸 내용은 취소되지 않지만, 다시 보낼 수 없게 될 수 있습니다."
      : "선택하거나 입력한 내용이 있습니다. 이동하면 저장하지 않은 내용이 사라집니다.");
  const detailBackRef = useRef<HTMLButtonElement>(null);
  const menuButtonRefs = useRef<Record<Tab, HTMLButtonElement | null>>({
    qr: null,
    application: null,
    notice: null,
    play: null,
    lucky: null,
    roulette: null,
    vote: null,
    stamp: null,
  });
  const previousTabRef = useRef<Tab | null>(null);

  function tabFromLocation(): Tab | null {
    const value = new URLSearchParams(window.location.search).get("view");
    return value === "application" || HOME_MENUS.some((menu) => menu.key === value) ? (value as Tab) : null;
  }

  useEffect(() => {
    const syncFromHistory = () => setActiveTab(tabFromLocation());
    syncFromHistory();
    window.addEventListener("popstate", syncFromHistory);
    return () => window.removeEventListener("popstate", syncFromHistory);
  }, []);

  useEffect(() => {
    const previous = previousTabRef.current;
    const wasGame = previous !== null && (PLAY_KEYS as readonly string[]).includes(previous);
    if (activeTab === "play" && wasGame && state.kind === "ready") {
      // 허브가 막 그려진 직후라 행 버튼이 아직 연결되기 전일 수 있다. 다음 프레임에 그 게임의 행으로 돌려보내고,
      // 행이 없으면(운영자가 그 사이 게임을 끈 경우) 뒤로가기 버튼으로 둔다.
      const row = previous!;
      window.requestAnimationFrame(() => {
        const node = menuButtonRefs.current[row as Tab];
        if (node) node.focus(); else detailBackRef.current?.focus();
      });
    }
    else if (activeTab && state.kind === "ready") detailBackRef.current?.focus();
    // Back on the home: the tile or row that opened the screen takes focus; a game opened from the 참여하기 row the home
    // does not list (hidden, or off since) falls back to the hub row, then to the ticket tile.
    else if (!activeTab && previous) (menuButtonRefs.current[previous] ?? (wasGame ? menuButtonRefs.current.play : null) ?? menuButtonRefs.current.qr)?.focus();
    previousTabRef.current = activeTab;
  }, [activeTab, state.kind]);

  function updatePendingCommand(key: string, pending: PendingGuestCommand | null) {
    const next = { ...pendingCommandsRef.current };
    if (pending) next[key] = pending;
    else delete next[key];
    pendingCommandsRef.current = next;
    setPendingCommands(next);
  }

  async function sendGuestCommand(snapshot: PendingGuestCommand): Promise<Record<string, unknown>> {
    let response: Response;
    try {
      response = await fetchWithDeadline(`/api/events/${encodeURIComponent(snapshot.eventId)}/commands`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${snapshot.ticketToken}`,
        },
        body: JSON.stringify({
          commandId: snapshot.commandId,
          command: snapshot.command,
          payload: snapshot.payload,
        }),
      });
    } catch {
      throw { message: "서버 응답을 확인하지 못했습니다.", status: 0 };
    }
    const data = (await response.json()) as Record<string, unknown> | null;
    if (!response.ok) {
      throw {
        message: typeof data?.error === "string" ? data.error : "반영하지 못했습니다. 다시 시도해 주세요.",
        status: response.status,
        code: data?.code,
        // Why the server refused (e.g. a booth that is closed vs. not started yet).
        reason: asRecord(data?.details)?.reason,
      };
    }
    const result = asRecord(data);
    const valid = snapshot.command === "lucky.assign"
      ? typeof asRecord(result?.lucky)?.number === "number"
      : snapshot.command === "roulette.spin"
        ? typeof asRecord(result?.roulette)?.tier === "number"
        : snapshot.command === "vote.ranked"
          ? Array.isArray(asRecord(result?.vote)?.picks)
          : snapshot.command === "booth.visit"
            ? typeof result?.name === "string" && typeof result?.booth === "string" &&
              result.visitId === snapshot.commandId && typeof result.participantId === "string" && Boolean(result.participantId) &&
              typeof snapshot.payload.code === "string" &&
              snapshot.payload.code.trim().slice(0, 512).startsWith(`ET:BOOTH:${snapshot.eventId}:`) &&
              result.boothId === snapshot.payload.code.trim().slice(0, 512).slice(`ET:BOOTH:${snapshot.eventId}:`.length) &&
              typeof result.boothId === "string" && Boolean(result.boothId)
            : false;
    if (!valid) throw { message: "성공 응답을 확인하지 못했습니다.", status: 0 };
    return result ?? {};
  }

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    let refreshTimer: number | undefined;
    const readTimeout = window.setTimeout(() => controller.abort(), HOME_READ_TIMEOUT_MS);
    async function load() {
      if (ticketSlugRef.current !== slug) {
        ticketRef.current = "";
        ticketSlugRef.current = slug;
        currentContextRef.current = null;
      }
      // A ticket in the link is consumed once; see lib/attendee-ticket-intake.ts.
      const intake = consumeTicketIntake(slug, ticketRef.current);
      const { ticket, allowSession, storageUsable } = intake;
      ticketRef.current = ticket;
      if (currentContextRef.current &&
        (currentContextRef.current.slug !== slug || currentContextRef.current.ticketToken !== ticket)) {
        currentContextRef.current = null;
      }
      function failLoad(reason: "event-missing" | "ticket-invalid" | "transient", message: string, eventName: string, hasTicket: boolean) {
        const context = currentContextRef.current;
        setState((current) => {
          const sameContext = reason === "transient" && current.kind === "ready" && current.hasTicket &&
            context?.slug === slug && context.eventId === current.eventId && current.ticketToken === ticket;
          if (sameContext && activeTab === "stamp") return { ...current, stampStatus: "stale" };
          if (sameContext && (activeTab === "vote" || activeTab === "roulette")) return { ...current, refreshFailed: true };
          // A background refresh that fails on a quiet tab keeps what the
          // attendee is already reading; the next beat tries again.
          if (sameContext) return current;
          return { kind: "failed", reason, message, eventName, hasTicket };
        });
      }
      try {
        const publicRes = await fetch(`/api/public/events/${encodeURIComponent(slug)}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const publicData = (await publicRes.json().catch(() => null)) as {
          event?: PublicEvent | null;
            workspace?: {
              notices?: unknown;
              modules?: unknown;
              program?: unknown;
              photos?: unknown;
              pageExperience?: { published?: { homeMenus?: unknown; showAnnouncements?: unknown; intro?: unknown; showVenue?: unknown; showPrograms?: unknown } } | null;
          } | null;
        } | null;
        const eventName = text(publicData?.event?.name);
        if (!publicRes.ok || !publicData?.event) {
          if (!cancelled) {
            if (publicRes.status === 404) currentContextRef.current = null;
            failLoad(
              publicRes.status === 404 ? "event-missing" : "transient",
              publicRes.status === 404 ? "요청한 행사 주소를 확인하세요." : "행사 정보를 불러오지 못했습니다.",
              eventName,
              Boolean(ticket),
            );
          }
          return;
        }
        const event = publicData.event;
        // The public projection already excludes drafts and disabled types.
        const programs: HomeProgram[] = Array.isArray(publicData.workspace?.modules) ? publicData.workspace.modules.flatMap((value) => {
          const item = asRecord(value);
          return typeof item?.id === "string" && typeof item.title === "string" ? [{ id: item.id, title: item.title, ...(typeof item.type === "string" ? { type: item.type } : {}), ...(typeof item.status === "string" ? { status: item.status } : {}) }] : [];
        }) : [];
        const hasPrograms = programs.length > 0;
        const sessions = parseHomeSessions(publicData.workspace?.program, text(asRecord(event)?.date) || null);
        const eventTime: HomeEventTime = { date: text(asRecord(event)?.date) || null, start: text(asRecord(event)?.start) || null, end: text(asRecord(event)?.end) || null };
        // Whether the intake takes applications now: the no-ticket home offers "처음 신청하기" by it, and a cancelled ticket's "다시 신청하기" follows the same rule.
        const signup = signupAvailability({
          stage: text(event.stage),
          registrationOpen: asRecord(publicData.workspace)?.registrationOpen === true,
          full: asRecord(publicData.workspace)?.full === true,
          approvalRequired: asRecord(publicData.workspace)?.approvalRequired === true,
        });
        const publishedPage = publicData.workspace?.pageExperience?.published;
        const enabled = new Set(Array.isArray(event.features) ? event.features : []);
        const unavailable: HomeOff[] = [
          ...(publishedPage?.showAnnouncements === false ? ["notice" as const] : []),
          ...featureUnavailableMenus(enabled),
        ];
        // The published look is parsed in one place (event-theme), the same one the
        // ticket, application and engage screens read.
        const { keyvisual, defaultHomeBanner, homeStyle, accent = null } = readAttendeeTheme(slug, publicData.workspace);
        const homeMenus = normalizeHomeMenus(publishedPage?.homeMenus);
        const intro = text(publishedPage?.intro);
        const venue = publishedPage && (publishedPage as { showVenue?: unknown }).showVenue === false ? "" : text(asRecord(asRecord(publicData.workspace)?.venue)?.name);
        // 추가 메뉴의 「행사장 정보」 and the 프로그램 tile follow the page builder's own switches, read the way the guide
        // and program pages read them: the venue needs the 장소 안내 feature, the 장소 switch and something entered.
        const venueInfo = publishedPage?.showVenue !== false && venueHasInfo(enabled, asRecord(publicData.workspace)?.venue);
        const venueFilled = venueEntered(asRecord(publicData.workspace)?.venue);
        const programsOpen = publishedPage?.showPrograms !== false;
        // The program page carries a timetable picture (the public read has it only while the page publishes it), and the ranked
        // team vote has teams: the tile's line and the vote row read these two facts.
        const publicTeams = asRecord(publicData.workspace)?.teams;
        const hasTimetable = programsOpen && timetableHasImage(asRecord(publicData.workspace)?.timetable);
        const rankedVote = Array.isArray(publicTeams) && publicTeams.some((team) => typeof asRecord(team)?.id === "string" && typeof asRecord(team)?.name === "string");
        const contact = publicRecoveryContact(publicData.workspace, event.features);
        // The photo-first home lists approved participant photos only, and only
        // while the 사진 feature is on. The public projection also carries an
        // attendee's own pending photo; parseHomePhotos drops everything that
        // is not approved.
        const photos: HomePhoto[] = enabled.has("photo")
          ? parseHomePhotos(publicData.workspace?.photos, (fileId) => `/api/public/events/${encodeURIComponent(slug)}/files/${encodeURIComponent(fileId)}`)
          : [];
        const notices: Notice[] = Array.isArray(publicData.workspace?.notices)
          ? (publicData.workspace.notices as unknown[]).flatMap((item) => {
              const notice = asRecord(item);
              if (!notice || typeof notice.title !== "string") return [];
              return [{
                id: text(notice.id),
                title: notice.title,
                body: text(notice.body),
                pinned: notice.pinned === true,
                ...(noticeHex(notice.color) ? { color: noticeHex(notice.color) } : {}),
                ...(noticeHex(notice.textColor) ? { textColor: noticeHex(notice.textColor) } : {}),
                ...(typeof notice.at === "string" ? { at: notice.at } : {}),
              }];
            })
          : [];
        const ticketReadStarted = performance.now();
        const { res: ticketRes, data: ticketData } = await fetchAttendeeTicket<{
          serverTimeMs?: unknown;
          error?: unknown;
          event?: { id?: unknown; name?: unknown } | null;
          participant?: Record<string, unknown> | null;
          workspace?: TicketWorkspace | null;
        }>(slug, { ...intake, signal: controller.signal });
        const serverClock = captureServerClock(ticketData?.serverTimeMs, ticketReadStarted, performance.now(), Date.now());
        if (!ticket && ticketRes.status === 404) {
          // 운영자 미리보기: 콘솔의 폰 안에서 신청을 마친 참가자 홈을 그대로 눌러 볼 수 있게 한다. 게시된 내용만 쓰고, 가짜 토큰은
          // 서버가 어떤 읽기·쓰기에서도 거절하므로 참가자 데이터는 만들어지지 않는다.
          const previewAttendee = new URLSearchParams(window.location.search).get("preview") === "attendee";
          if (!cancelled) {
            currentContextRef.current = { slug, eventId: text((event as { id?: unknown }).id), ticketToken: "" };
            setState({
              kind: "ready",
              eventId: text((event as { id?: unknown }).id),
              eventName: event.name,
              keyvisual,
              defaultHomeBanner,
              homeStyle,
              accent,
              homeMenus,
              programs,
              sessions,
              eventTime,
              intro,
              venue,
              venueInfo,
              venueFilled,
              programsOpen,
              hasTimetable,
              rankedVote,
              contact,
              attendee: previewAttendee ? { name: "미리보기 참가자", status: "참가 확정", reentry: true } : null,
              photos,
              hasTicket: previewAttendee,
              preview: previewAttendee || undefined,
              ticketToken: previewAttendee ? "preview-attendee" : "",
              notices,
              teams: [],
              voteCounts: {},
              voteConfig: null,
              voteSubmitted: false,
              ownPicks: [],
              lucky: null,
              luckyDigits: 2,
              drawLook: null,
              roulette: null,
              rouletteConfig: null,
              rewards: [],
              drawPrograms: [],
              stampMode: "STAFF",
              stampGoal: null,
              serverClock: null,
              booths: [],
              ownVisits: {},
              ticketBalance: 0,
              hasPrograms,
              unavailable,
              signup,
            });
          }
          return;
        }
        if (!ticketRes.ok || !ticketData?.participant || !ticketData.workspace) {
          if (!cancelled) {
            const invalid = ticketRes.status === 404 || ticketRes.status === 401;
            if (invalid) currentContextRef.current = null;
            // The server says this link is not usable: stop replaying it on
            // the next load, exactly like the ticket screen. A dropped
            // connection keeps the stored bearer for the retry instead.
            if (ticketRes.status === 404) {
              forgetRefusedTicket(slug);
              ticketRef.current = "";
            }
            failLoad(
              invalid ? "ticket-invalid" : "transient",
              typeof ticketData?.error === "string" ? ticketData.error : invalid
                ? "티켓을 확인할 수 없습니다."
                : "티켓 응답을 확인하지 못했습니다. 같은 화면에서 다시 시도하세요.",
              eventName,
              true,
            );
          }
          return;
        }
        const resolvedTicket = ticket || text(ticketData.participant.ticket);
        if (!cancelled) {
          settleVerifiedTicket(slug, { ticket, resolvedTicket, allowSession, storageUsable });
          if (resolvedTicket) {
            ticketRef.current = resolvedTicket;
            currentContextRef.current = { slug, eventId: text(ticketData.event?.id), ticketToken: resolvedTicket };
          }
        }
        const workspace = ticketData.workspace;
        const teams: Team[] = Array.isArray(workspace.teams)
          ? (workspace.teams as unknown[]).flatMap((item) => {
              const team = asRecord(item);
              if (!team || typeof team.id !== "string" || typeof team.name !== "string") return [];
              return [{ id: team.id, name: team.name, order: Number(team.order) || 0 }];
            }).sort((a, b) => a.order - b.order)
          : [];
        const voteCounts: Record<string, VoteCount> = {};
        const rawCounts = asRecord(workspace.voteCounts);
        if (rawCounts) {
          for (const [teamId, value] of Object.entries(rawCounts)) {
            const entry = asRecord(value);
            const ranks = asRecord(entry?.ranks);
            voteCounts[teamId] = {
              count: typeof entry?.count === "number" ? entry.count : 0,
              ranks: {
                1: typeof ranks?.["1"] === "number" ? (ranks["1"] as number) : 0,
                2: typeof ranks?.["2"] === "number" ? (ranks["2"] as number) : 0,
                3: typeof ranks?.["3"] === "number" ? (ranks["3"] as number) : 0,
              },
            };
          }
        }
        const ownVote = asRecord(workspace.ownVote);
        const ownPicks: Array<{ teamId: string; rank: number | null }> = Array.isArray(ownVote?.picks)
          ? (ownVote.picks as unknown[]).flatMap((item) => {
              const pick = asRecord(item);
              if (!pick || typeof pick.teamId !== "string") return [];
              const rank = Number(pick.rank);
              return [{ teamId: pick.teamId, rank: [1, 2, 3].includes(rank) ? rank : null }];
            })
          : [];
        const luckyRaw = asRecord(workspace.lucky);
        const lucky = luckyRaw && typeof luckyRaw.number === "number"
          ? { number: luckyRaw.number, at: text(luckyRaw.at) }
          : null;
        const luckyDigits = Number.isInteger(asRecord(workspace)?.luckyDigits) && Number(asRecord(workspace)?.luckyDigits) >= 1 && Number(asRecord(workspace)?.luckyDigits) <= 9 ? Number(asRecord(workspace)?.luckyDigits) : 2;
        const lookRaw = asRecord(asRecord(workspace)?.drawStyle);
        const lookColor = (value: unknown) => (typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value : "");
        const lookFile = text(asRecord(lookRaw?.bgImage)?.fileId);
        const drawLook = lookRaw
          ? { textColor: lookColor(lookRaw.textColor), bgColor: lookColor(lookRaw.bgColor), bgImage: /^[A-Za-z0-9_-]{1,160}$/.test(lookFile) ? `/api/public/events/${encodeURIComponent(slug)}/files/${encodeURIComponent(lookFile)}` : "" }
          : null;
        const rouletteRaw = asRecord(workspace.roulette);
        const roulette = rouletteRaw && typeof rouletteRaw.tier === "number"
          ? { tier: rouletteRaw.tier, label: text(rouletteRaw.label), at: text(rouletteRaw.at), ...(rouletteRaw.noReward === true ? { noReward: true as const } : {}) }
          : null;
        const voteConfigRaw = asRecord(workspace.voteConfig);
        const voteConfig = voteConfigRaw && Number.isInteger(voteConfigRaw.pickCount)
          ? {
              pickCount: Math.max(1, Math.min(20, Number(voteConfigRaw.pickCount))),
              status: voteConfigRaw.status === "OPEN" ? "OPEN" as const : "CLOSED" as const,
              resultsPublished: voteConfigRaw.resultsPublished === true,
            }
          : null;
        // The safe public projection is named `rouletteView`; `rouletteConfig`
        // is accepted only for older in-flight server builds during deployment.
        const rouletteConfigRaw =
          asRecord(workspace.rouletteView) ?? asRecord(workspace.rouletteConfig);
        const rouletteConfig: RouletteConfig | null = rouletteConfigRaw
          ? {
              status: rouletteConfigRaw.status === "OPEN"
                ? "OPEN"
                : rouletteConfigRaw.status === "DRAFT" ? "DRAFT" : "CLOSED",
              open: rouletteConfigRaw.open === true,
              startsAt: typeof rouletteConfigRaw.startsAt === "string" ? rouletteConfigRaw.startsAt : null,
              endsAt: typeof rouletteConfigRaw.endsAt === "string" ? rouletteConfigRaw.endsAt : null,
              scheduleNeedsReview: rouletteConfigRaw.scheduleNeedsReview === true,
              prizes: Array.isArray(rouletteConfigRaw.prizes)
                ? rouletteConfigRaw.prizes.flatMap((item) => {
                    const prize = asRecord(item);
                    if (!prize || typeof prize.id !== "string" || typeof prize.label !== "string") return [];
                    return [{
                      id: prize.id,
                      tier: typeof prize.tier === "number" ? prize.tier : 0,
                      label: prize.label,
                      ...(prize.noReward === true ? { noReward: true as const } : {}),
                    }];
                  })
                : [],
            }
          : null;
        const rewards: RewardEntitlement[] = Array.isArray(workspace.rewards)
          ? workspace.rewards.flatMap((item) => {
              const reward = asRecord(item);
              if (!reward || typeof reward.id !== "string" || typeof reward.name !== "string") return [];
              return [{
                id: reward.id,
                name: reward.name,
                status: text(reward.status),
                at: text(reward.at),
              }];
            })
          : [];
        const drawPrograms: DrawProgram[] = Array.isArray(workspace.drawPrograms)
          ? (workspace.drawPrograms as unknown[]).flatMap((item) => {
              const program = asRecord(item);
              if (!program || typeof program.id !== "string") return [];
              const winners = Array.isArray(program.winners)
                ? (program.winners as unknown[]).flatMap((winner) => {
                    const entry = asRecord(winner);
                    if (!entry || typeof entry.name !== "string") return [];
                    const kind: "PERSON" | "COMPANY" | undefined =
                      entry.kind === "PERSON" || entry.kind === "COMPANY" ? entry.kind : undefined;
                    return [{
                      name: entry.name,
                      company: text(entry.company),
                      ...(kind ? { kind } : {}),
                      ...(typeof entry.tier === "string" ? { tier: entry.tier } : {}),
                      ...(typeof entry.luckyNumber === "number" ? { luckyNumber: entry.luckyNumber } : {}),
                    }];
                  })
                : [];
              return [{
                id: program.id,
                name: text(program.name),
                quota: typeof program.quota === "number" ? program.quota : 0,
                moduleId: text(program.moduleId),
                status: text(program.status),
                published: program.published === true,
                drawnAt: text(program.drawnAt),
                winnerCount: typeof program.winnerCount === "number" ? program.winnerCount : winners.length,
                winners,
              }];
            })
          : [];
        const booths: HomeBooth[] = Array.isArray(workspace.booths)
          ? workspace.booths.flatMap((item) => {
              const booth = asRecord(item);
              if (!booth || typeof booth.id !== "string") return [];
              return [{
                id: booth.id,
                name: text(booth.name, "부스"),
                limit: Math.max(1, Number(booth.limit) || 1),
                status: text(booth.status, "UNKNOWN").toUpperCase(),
                startsAt: typeof booth.startsAt === "string" ? booth.startsAt || null : booth.startsAt == null ? null : "invalid",
                endsAt: typeof booth.endsAt === "string" ? booth.endsAt || null : booth.endsAt == null ? null : "invalid",
                capacity: Math.max(0, Number(booth.capacity) || 0),
                used: Math.max(0, Number(booth.used) || 0),
                ticketKind: booth.ticketKind === "INCREASE" || booth.ticketKind === "DECREASE" ? booth.ticketKind : "NONE",
                ticketQty: Math.min(99, Math.max(1, Math.trunc(Number(booth.ticketQty)) || 1)),
                ...(booth.authMode === "SELF" || booth.authMode === "STAFF" ? { authMode: booth.authMode } : {}),
                stampImageId: typeof asRecord(booth.stampImage)?.fileId === "string" ? String(asRecord(booth.stampImage)?.fileId) : null,
              }];
            })
          : [];
        const ticketBalance = Math.max(0, Math.trunc(Number(workspace.ticketBalance)) || 0);
        const ownVisits: Record<string, number> = {};
        if (Array.isArray(workspace.visits)) {
          for (const item of workspace.visits) {
            const visit = asRecord(item);
            if (typeof visit?.boothId === "string") ownVisits[visit.boothId] = (ownVisits[visit.boothId] || 0) + 1;
          }
        }
        if (!cancelled) {
          setState({
            kind: "ready",
            eventId: text(ticketData.event?.id),
            eventName: text(ticketData.event?.name, event.name),
            keyvisual,
            defaultHomeBanner,
            homeStyle,
            accent,
            homeMenus,
            programs,
            sessions,
            eventTime,
            intro,
            venue,
            venueInfo,
            venueFilled: false,
            programsOpen,
            hasTimetable,
            rankedVote,
            contact,
            attendee: { name: text(ticketData.participant.name), status: homeStatusLabel(ticketData.participant), reentry: asRecord(workspace)?.allowReentry !== false },
            photos,
            hasTicket: true,
            ticketToken: resolvedTicket,
            notices,
            teams,
            voteCounts,
            voteConfig,
            voteSubmitted: workspace.voteSubmitted === true || ownPicks.length > 0,
            ownPicks,
            lucky,
            luckyDigits,
            drawLook: drawLook && (drawLook.textColor || drawLook.bgColor || drawLook.bgImage) ? drawLook : null,
            roulette,
            rouletteConfig,
            rewards,
            drawPrograms,
            stampMode: workspace.stampMode === "SELF" ? "SELF" : "STAFF",
            stampGoal: (() => {
              const goal = asRecord(workspace.stampGoal);
              const count = Number(goal?.count);
              return goal && Number.isSafeInteger(count) && count >= 1 && typeof goal.prize === "string" && goal.prize ? { count, prize: goal.prize } : null;
            })(),
            serverClock,
            booths,
            ownVisits,
            ticketBalance,
            hasPrograms,
            unavailable,
            signup,
          });
        }
      } catch {
        if (!cancelled) failLoad("transient", "연결하지 못했습니다. 다시 시도하세요.", "", Boolean(ticketRef.current));
      } finally {
        window.clearTimeout(readTimeout);
        // Schedule after the read settles: a fixed interval can continually
        // discard valid responses on a connection slower than the interval.
        if (!cancelled) {
          const live = activeTab === "vote" || activeTab === "roulette" || activeTab === "stamp";
          refreshTimer = window.setTimeout(() => setReloadTick((tick) => tick + 1), live ? HOME_REFRESH_INTERVAL_MS : HOME_IDLE_REFRESH_INTERVAL_MS);
        }
      }
    }
    void load();
    return () => {
      cancelled = true;
      controller.abort();
      window.clearTimeout(readTimeout);
      window.clearTimeout(refreshTimer);
    };
  }, [slug, reloadTick, activeTab]);

  async function postGuestCommand(
    eventId: string,
    formKey: string,
    command: string,
    payload: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const key = `${slug}:${formKey}`;
    const pending = pendingCommandsRef.current[key];
    if (pending) throw { kind: "uncertain", message: "먼저 앞에서 보낸 내용의 결과를 확인해 주세요." };
    if (currentCommandIdsRef.current[key]) throw { kind: "in-flight", message: "보내는 중입니다. 잠시만 기다려 주세요." };
    setCompletedCommands((current) => {
      const next = { ...current };
      delete next[key];
      return next;
    });
    const snapshot: PendingGuestCommand = {
      key,
      formKey,
      eventId,
      slug,
      ticketToken: ticketRef.current,
      commandId: commandIdFor(key),
      command,
      payload: JSON.parse(JSON.stringify(payload)) as Record<string, unknown>,
      teamNames: state.kind === "ready" ? Object.fromEntries(state.teams.map((team) => [team.id, team.name])) : {},
      message: "보낸 내용이 반영됐는지 아직 알 수 없습니다. 아래 버튼으로 확인해 주세요.",
    };
    currentCommandIdsRef.current[key] = snapshot.commandId;
    rememberReceipt(snapshot);
    setActiveWrites((count) => count + 1);
    try {
      const data = await sendGuestCommand(snapshot);
      if (currentCommandIdsRef.current[key] !== snapshot.commandId) throw { kind: "context-changed" };
      forgetReceipt(snapshot.commandId);
      if (commandIdsRef.current[key] === snapshot.commandId) delete commandIdsRef.current[key];
      if (!isCurrentRequestContext(snapshot)) {
        setCompletedCommands((current) => ({
          ...current,
          [key]: {
            eventId: snapshot.eventId,
            slug: snapshot.slug,
            ticketToken: snapshot.ticketToken,
            message: OTHER_TICKET_RESULT,
          },
        }));
        throw { kind: "context-changed" };
      }
      return data;
    } catch (failure) {
      if ((failure as { kind?: unknown }).kind === "context-changed") throw failure;
      if (currentCommandIdsRef.current[key] !== snapshot.commandId) throw { kind: "context-changed" };
      const details = failure as { message?: unknown; status?: unknown; code?: unknown; reason?: unknown };
      const message = typeof details.message === "string" ? details.message : "반영하지 못했습니다. 다시 시도해 주세요.";
      const status = typeof details.status === "number" ? details.status : 0;
      if (status >= 400 && status < 500 && ![408, 425, 429].includes(status)) {
        forgetReceipt(snapshot.commandId);
        if (commandIdsRef.current[key] === snapshot.commandId) delete commandIdsRef.current[key];
        if (command === "booth.visit" && (isBoothContextChanged(details.code) || details.code === "BOOTH_LIMIT_REACHED") && isCurrentRequestContext(snapshot)) {
          setState((current) => current.kind === "ready" ? { ...current, stampStatus: "checking" } : current);
          refresh();
        }
        throw { kind: "definite", message, code: details.code, reason: details.reason };
      }
      updatePendingCommand(key, { ...snapshot, message: "결과를 받지 못했습니다. 아래 버튼으로 확인해 주세요." });
      throw { kind: "uncertain", message: "결과를 받지 못했습니다. 아래에서 확인해 주세요." };
    } finally {
      if (currentCommandIdsRef.current[key] === snapshot.commandId) delete currentCommandIdsRef.current[key];
      setActiveWrites((count) => Math.max(0, count - 1));
    }
  }

  async function retryPendingCommand(key: string) {
    const pending = pendingCommandsRef.current[key];
    if (!pending || currentCommandIdsRef.current[key]) return;
    const recoveryId = `${key}:${pending.commandId}`;
    currentCommandIdsRef.current[key] = pending.commandId;
    setActiveWrites((count) => count + 1);
    setRecoveringCommandKey(recoveryId);
    try {
      const data = await sendGuestCommand(pending);
      const isStillPending = pendingCommandsRef.current[key]?.commandId === pending.commandId &&
        currentCommandIdsRef.current[key] === pending.commandId;
      if (!isStillPending) return;
      const isCurrentTicket = isCurrentRequestContext(pending);
      const resultMessage = recoveredCommandMessage(pending, data);
      if (isCurrentTicket) {
        setState((current) => {
          if (current.kind !== "ready" || current.eventId !== pending.eventId || current.ticketToken !== pending.ticketToken) return current;
          if (pending.command === "lucky.assign") {
            const lucky = asRecord(data.lucky);
            return typeof lucky?.number === "number"
              ? { ...current, lucky: { number: lucky.number, at: text(lucky.at) } }
              : current;
          }
          if (pending.command === "roulette.spin") {
            const roulette = asRecord(data.roulette);
            return typeof roulette?.tier === "number"
              ? { ...current, roulette: { tier: roulette.tier, label: text(roulette.label), at: text(roulette.at), ...(roulette.noReward === true ? { noReward: true as const } : {}) } }
              : current;
          }
          if (pending.command === "vote.ranked") {
            const vote = asRecord(data.vote);
            const ownPicks = Array.isArray(vote?.picks)
              ? vote.picks.flatMap((item) => {
                  const pick = asRecord(item);
                  if (typeof pick?.teamId !== "string") return [];
                  const rank = Number(pick.rank);
                  return [{ teamId: pick.teamId, rank: [1, 2, 3].includes(rank) ? rank : null }];
                })
              : [];
            return { ...current, voteSubmitted: true, ownPicks };
          }
          return current;
        });
        refresh();
      }
      setCompletedCommands((current) => ({
        ...current,
        [key]: {
          eventId: pending.eventId,
          slug: pending.slug,
          ticketToken: pending.ticketToken,
          message: isCurrentTicket ? resultMessage : OTHER_TICKET_RESULT,
        },
      }));
      forgetReceipt(pending.commandId);
      updatePendingCommand(key, null);
      if (commandIdsRef.current[key] === pending.commandId) delete commandIdsRef.current[key];
    } catch {
      if (pendingCommandsRef.current[key]?.commandId === pending.commandId &&
        currentCommandIdsRef.current[key] === pending.commandId) {
        updatePendingCommand(key, {
          ...pending,
          message: "아직 결과를 확인하지 못했습니다. 연결을 확인한 뒤 다시 눌러 주세요.",
        });
      }
    } finally {
      if (currentCommandIdsRef.current[key] === pending.commandId) delete currentCommandIdsRef.current[key];
      setRecoveringCommandKey((current) => current === recoveryId ? null : current);
      setActiveWrites((count) => Math.max(0, count - 1));
    }
  }

  function abandonPendingCommand(key: string) {
    const pending = pendingCommandsRef.current[key];
    if (pending) forgetReceipt(pending.commandId);
    updatePendingCommand(key, null);
    if (pending && commandIdsRef.current[key] === pending.commandId) delete commandIdsRef.current[key];
    if (pending && currentCommandIdsRef.current[key] === pending.commandId) delete currentCommandIdsRef.current[key];
  }

  async function checkReceipt(pointer: GuestReceiptPointer) {
    if (recoveringCommandKey !== null) return;
    const entry = Object.entries(pendingCommandsRef.current).find(([, pending]) => pending.commandId === pointer.commandId);
    const pending = entry?.[1];
    const token = pending?.ticketToken || ticketRef.current;
    if (!token) { setReceiptMessage("이 내용을 보낸 티켓이 열려 있지 않습니다. 그 티켓을 다시 연 뒤 확인해 주세요."); return; }
    setRecoveringCommandKey(`receipt:${pointer.commandId}`);
    setReceiptMessage(null);
    try {
      const response = await fetch(`/api/events/${encodeURIComponent(pointer.eventId)}/command-receipts/${encodeURIComponent(pointer.commandId)}`, {
        cache: "no-store", headers: { authorization: `Bearer ${token}` },
      });
      const body = await response.json().catch(() => null) as { status?: unknown; command?: unknown } | null;
      if (!receiptsRef.current.some((item) => item.commandId === pointer.commandId) ||
          (pending && pendingCommandsRef.current[entry![0]]?.commandId !== pointer.commandId) ||
          (!pending && ticketRef.current !== token)) return;
      if (response.ok && body?.status === "APPLIED" && body.command === pointer.command) {
        // This lookup only confirms that a command exists, not its booth.
        // Keep an in-memory request until an exact replay validates its target.
        if (pending && pointer.command === "booth.visit") {
          setReceiptMessage("서버에 부스 인증 기록이 있습니다. 어느 부스인지 확인하려면 같은 요청을 다시 확인하세요.");
          return;
        }
        if (entry && pendingCommandsRef.current[entry[0]]?.commandId === pointer.commandId) {
          updatePendingCommand(entry[0], null);
          if (commandIdsRef.current[entry[0]] === pointer.commandId) delete commandIdsRef.current[entry[0]];
        }
        forgetReceipt(pointer.commandId);
        const currentTicket = pending ? isCurrentRequestContext(pending) : ticketRef.current === token;
        setReceiptMessage(currentTicket
          ? pointer.command === "booth.visit" ? "서버에 부스 인증 기록이 있습니다. 인증 내역에서 대상 부스를 확인하세요." : "반영된 것을 확인했습니다. 최신 내용을 불러오니 잠시만 기다려 주세요."
          : OTHER_TICKET_RESULT);
        if (currentTicket) refresh();
      } else if (response.ok && body?.status === "UNCONFIRMED") {
        setReceiptMessage("아직 반영됐는지 알 수 없습니다. 잠시 후 다시 확인해 주세요.");
      } else setReceiptMessage("결과를 확인하지 못했습니다. 이 내용을 보낸 티켓이 열려 있는지 확인해 주세요.");
    } catch { setReceiptMessage("연결하지 못했습니다. 다시 보내지는 않았으니 연결을 확인한 뒤 다시 눌러 주세요."); }
    finally { setRecoveringCommandKey(null); }
  }

  function isCurrentRequestContext(snapshot: Pick<PendingGuestCommand, "slug" | "eventId" | "ticketToken">): boolean {
    const context = currentContextRef.current;
    return context?.slug === snapshot.slug && context.eventId === snapshot.eventId &&
      context.ticketToken === snapshot.ticketToken && slug === snapshot.slug &&
      ticketRef.current === snapshot.ticketToken;
  }

  function refresh() {
    setReloadTick((tick) => tick + 1);
  }

  function openTab(tab: Tab) {
    const url = new URL(window.location.href);
    url.searchParams.set("view", tab);
    // Remember which screen opened this one, so the arrow is named after the screen it really goes back to.
    const from = activeTab === "play" ? "play" : activeTab === "qr" || activeTab === "application" ? "ticket" : null;
    window.history.pushState({ eventouchAttendeeDetail: true, eventouchFrom: from }, "", `${url.pathname}${url.search}${url.hash}`);
    setActiveTab(tab);
  }

  // 허브에서 연 게임은 참여하기로, 모바일 티켓에서 연 참여하기는 모바일 티켓으로 돌아간다. 딥링크로 바로 연 화면이나 다른 화면은 홈으로 간다.
  const openedFrom = typeof window !== "undefined" ? asRecord(window.history.state)?.eventouchFrom : null;
  const backTarget = activeTab !== null && (PLAY_KEYS as readonly string[]).includes(activeTab) && openedFrom === "play"
    ? { name: "참여하기", moved: "참여하기로" }
    : activeTab === "play" && openedFrom === "ticket"
      ? { name: "모바일 티켓", moved: "모바일 티켓으로" }
      : { name: "참가자 홈", moved: "참가자 홈으로" };

  function returnToMenu() {
    if ((detailDirty || activeWrites > 0) && !window.confirm(activeWrites > 0
      ? `아직 보내는 중입니다. 이동해도 보낸 내용은 취소되지 않습니다. ${backTarget.moved} 이동할까요?`
      : `선택하거나 입력한 내용이 사라집니다. ${backTarget.moved} 이동할까요?`)) return;
    const historyState = asRecord(window.history.state);
    if (historyState?.eventouchAttendeeDetail === true) {
      window.history.back();
      return;
    }
    const url = new URL(window.location.href);
    url.searchParams.delete("view");
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
    setActiveTab(null);
  }

  const pendingForSlug = Object.values(pendingCommands).filter((command) => command.slug === slug);
  const completedForSlug = Object.entries(completedCommands).filter(([, command]) => command.slug === slug);
  const recovery = <>
    <PendingGuestCommandRecovery
      commands={pendingForSlug}
      receipts={receipts}
      storageAvailable={receiptStorageAvailable}
      receiptMessage={receiptMessage}
      recoveringCommandKey={recoveringCommandKey}
      isCurrentContext={isCurrentRequestContext}
      onRetry={(key) => void retryPendingCommand(key)}
      onCheck={(pointer) => void checkReceipt(pointer)}
      onForget={(pointer) => {
        if (!window.confirm("목록에서 지워도 보낸 내용은 취소되지 않고, 이미 반영됐을 수 있습니다. 지울까요?")) return;
        forgetReceipt(pointer.commandId);
        setReceiptMessage("목록에서 지웠습니다. 보낸 내용은 취소되지 않았습니다.");
      }}
      onAbandon={abandonPendingCommand}
    />
    <CompletedGuestCommandNotices commands={completedForSlug} isCurrentContext={isCurrentRequestContext} />
  </>;

  if (state.kind === "loading") {
    return (
      <AttendeeSurface as="main" id="main-content" tabIndex={-1} className={styles.homePage}>
        <AttendeeStateMessage kind="info" icon="clock" title="행사를 불러오는 중입니다." className={styles.loading} />
        {recovery}
      </AttendeeSurface>
    );
  }
  if (state.kind === "failed") {
    // Same tab, same context: the retry only bumps the reload tick. The
    // open detail tab (URL ?view=) and the tab-kept ticket bearer stay
    // untouched, so recovery never restarts the whole flow. An unknown slug
    // is final enough that retrying it is not offered; a rejected ticket
    // points at recovery instead of a pointless replay.
    function retrySameTab() {
      setState({ kind: "loading" });
      setReloadTick((tick) => tick + 1);
    }
    const title =
      state.reason === "event-missing"
        ? "행사를 찾을 수 없습니다"
        : state.reason === "ticket-invalid"
          ? "티켓을 확인할 수 없습니다"
          : "행사를 불러올 수 없습니다";
    const guideHref = `/event/${encodeURIComponent(slug)}`;
    // One strong action at the bottom, the way back to the guide beside it.
    const primary = state.reason === "transient"
      ? { label: "다시 시도", onClick: retrySameTab }
      : state.reason === "ticket-invalid" && !recoveryBlocked
        ? { label: "내 티켓 찾기", href: `${guideHref}/ticket/recover` }
        : { label: "행사 안내로", href: guideHref };
    // A missing event has no guide to go back to, and the product's landing page is not
    // for an attendee who followed a message: no button, the address is what to check.
    const secondary = primary.label === "행사 안내로" || state.reason === "event-missing" ? undefined : { label: "행사 안내로", href: guideHref };
    return (
      <AttendeeSurface as="main" id="main-content" tabIndex={-1} className={styles.homePage}>
        <section className={styles.statePanel}>
          <h1 className={styles.stateTitle}>{title}</h1>
          <AttendeeStateMessage kind={state.reason === "transient" ? "error" : "info"} title={state.message}>
            {state.reason === "ticket-invalid" && recoveryBlocked
              ? noTicketHereNote(organizerContact)
              : state.reason === "event-missing"
                ? "문자나 안내문에 적힌 주소를 다시 확인하거나, 행사 주최 측에 문의해 주세요."
                : null}
          </AttendeeStateMessage>
        </section>
        {state.reason === "event-missing" ? null : <BottomAction primary={primary} secondary={secondary} label="다음 행동" />}
        {recovery}
      </AttendeeSurface>
    );
  }

  // 하단 캡슐 없음(소유자 2026-12-11 「티켓 화면 아래 캡슐」이 거슬림): 모든 화면은 위쪽 ← 한 줄로 돌아가고,
  // 홈의 네 칸이 메뉴다.


  const activeMenu = activeTab === "application" ? { label: "신청 정보" } : activeTab ? HOME_MENUS.find((menu) => menu.key === activeTab) ?? null : null;

  // a1 white ground unless the agency picked a ground color (a2); the same look as the landing.
  const homeDesign = activeTab === null || activeTab === "qr" || activeTab === "application";
  // The ticket and the application read like the home (2026-12-10): the untouched sky-blue default
  // becomes the home's quiet grey; a ground the operator picked stays on all three.
  const look = homeDesign ? homeLook(state.homeStyle, state.accent) : { color: state.accent, mode: "a1" as const, ground: null };
  return (
    <SignupContext.Provider value={state.signup}>
    <AttendeeSurface as="main" id="main-content" tabIndex={-1} color={look.color ?? undefined} mode={look.mode} ground={look.ground} className={styles.homePage} data-home-view={activeTab ?? "home"} style={homeDesign && look.mode !== "a1" ? homeSurfaceStyle(state.homeStyle) : undefined}>
      {recovery}
      {activeTab === null ? (
        <AttendeeHomeLanding
          eventName={state.eventName}
          hasTicket={state.hasTicket && Boolean(state.ticketToken)}
          keyvisual={state.keyvisual}
          defaultHomeBanner={state.defaultHomeBanner}
          homeStyle={state.homeStyle}
          accent={state.accent}
          homeMenus={state.homeMenus}
          programs={state.programs}
          sessions={state.sessions}
          clock={clock}
          event={state.eventTime}
          intro={state.intro}
          venue={state.venue}
          venueInfo={state.venueInfo}
          venueFilled={state.venueFilled}
          boothCount={state.booths.length}
          programsOpen={state.programsOpen}
          hasTimetable={state.hasTimetable}
          rankedVote={state.rankedVote}
          canApply={!state.signup || state.signup.kind === "open"}
          recoveryBlocked={recoveryBlocked}
          ticketPanel={<PlayNeedTicket slug={slug} recoveryBlocked={recoveryBlocked} organizerContact={organizerContact} />}
          attendee={state.attendee}
          notices={state.notices}
          roulette={rouletteRowState(state.rouletteConfig)}
          contact={state.contact ?? ""}
          photos={state.photos}
          slug={slug}
          guideQuery={state.preview ? "?preview=attendee" : undefined}
          hasPrograms={state.hasPrograms}
          unavailable={state.unavailable}
          onOpen={openTab}
          menuButtonRef={(key, node) => { menuButtonRefs.current[key] = node; }}
        />
      ) : (
        <>
          {/* Every screen, the ticket too, leaves by the ← at the top (and the browser's back). */}
          <header className={styles.detailHeader}>
            <button
              ref={detailBackRef}
              type="button"
              className={styles.menuBack}
              onClick={returnToMenu}
              aria-label={`${backTarget.moved} 돌아가기`}
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" fill="none">
                <path d="M19 12H5m7 7-7-7 7-7" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
            <h1 className={styles.detailTitle}>{activeMenu?.label ?? state.eventName}</h1>
            {activeTab === "qr" || activeTab === "application" ? null : <span className={styles.detailEventName}>{state.eventName}</span>}
          </header>

          <section className={styles.tabPanel} id={`menu-${activeTab}`} aria-label={activeMenu?.label}>
        {state.refreshFailed && (activeTab === "vote" || activeTab === "roulette") && (
          <AttendeeStateMessage kind="info" icon="refresh" title="최신 상태를 확인하지 못했습니다. 연결을 확인하고 다시 시도하세요." action={{ label: "다시 시도", onClick: refresh }} className={styles.refreshNotice} />
        )}
        {/* One mobile-ticket entry: ?view=application is the same ticket with the application details opened. */}
        {(activeTab === "qr" || activeTab === "application") && (
          <TicketView
            sample={Boolean(state.preview)}
            slug={slug}
            initialTicket={state.ticketToken}
            embedded
            onOpenPlay={() => openTab("play")}
            docked
            signup={state.signup}
            openApplication={activeTab === "application"}
            theme={{ homeStyle: state.homeStyle, keyvisual: state.keyvisual, defaultHomeBanner: state.defaultHomeBanner, accent: state.accent }}
          />
        )}
        {state.unavailable.includes(activeTab) && <div className={styles.statePanel}><AttendeeStateMessage kind="empty" title="현재 이 행사에서 제공하지 않습니다.">참가자 홈에서 다른 안내를 확인하세요.</AttendeeStateMessage></div>}
        {activeTab === "notice" && !state.unavailable.includes(activeTab) && <NoticeTab slug={slug} notices={state.notices} />}
        {activeTab === "play" && (
          <PlayHub
            slug={slug}
            hasTicket={state.hasTicket}
            recoveryBlocked={recoveryBlocked}
            organizerContact={organizerContact}
            keys={playMenuKeys(state.homeMenus, state.unavailable, state.rankedVote)}
            programs={state.programs}
            onOpen={openTab}
            buttonRef={(key, node) => { menuButtonRefs.current[key] = node; }}
          />
        )}
        {activeTab === "lucky" && !state.unavailable.includes(activeTab) && (
          <LuckyTab
            slug={slug}
            hasTicket={state.hasTicket}
            lucky={state.lucky}
            luckyDigits={state.luckyDigits}
            drawLook={state.drawLook}
            rewards={state.rewards}
            drawPrograms={state.drawPrograms}
            pending={Boolean(pendingCommands[`${slug}:lucky`])}
            onAssign={async () => {
              const data = await postGuestCommand(state.eventId, "lucky", "lucky.assign", {});
              const entry = asRecord(data.lucky);
              if (!entry || typeof entry.number !== "number") {
                throw { message: "번호 발급에 실패했습니다.", field: null };
              }
              refresh();
            }}
          />
        )}
        {activeTab === "roulette" && !state.unavailable.includes(activeTab) && (
          <RouletteTab
            slug={slug}
            hasTicket={state.hasTicket}
            roulette={state.roulette}
            config={state.rouletteConfig}
            serverClock={state.serverClock}
            pending={Boolean(pendingCommands[`${slug}:roulette`])}
            onSpin={async () => {
              const data = await postGuestCommand(state.eventId, "roulette", "roulette.spin", {});
              const entry = asRecord(data.roulette);
              if (!entry || typeof entry.tier !== "number") {
                throw { message: "룰렛 돌리기에 실패했습니다.", field: null };
              }
              refresh();
              return { tier: entry.tier, label: text(entry.label), at: text(entry.at), ...(entry.noReward === true ? { noReward: true as const } : {}) };
            }}
          />
        )}
        {activeTab === "stamp" && !state.unavailable.includes(activeTab) && (
          <StampTab
            slug={slug}
            hasTicket={state.hasTicket}
            mode={state.stampMode}
            goal={state.stampGoal}
            goalReward={state.rewards.find((reward) => reward.id.startsWith("stampgoal-")) ?? null}
            serverClock={state.serverClock}
            booths={state.booths}
            ownVisits={state.ownVisits}
            eventId={state.eventId}
            ticketBalance={state.ticketBalance}
            stampStatus={state.stampStatus}
            pending={Boolean(pendingCommands[`${slug}:stamp`])}
            onDirtyChange={onDetailDirtyChange}
            onVisit={async (code) => {
              const data = await postGuestCommand(state.eventId, "stamp", "booth.visit", { code });
              refresh();
              return {
                name: text(data.name), booth: text(data.booth),
                delta: typeof data.delta === "number" ? data.delta : null,
                balance: typeof data.balanceAfter === "number" ? data.balanceAfter : null,
              };
            }}
          />
        )}
        {(activeTab === "roulette" || activeTab === "stamp") && !state.unavailable.includes(activeTab) ? <PersonalRewards rewards={state.rewards} /> : null}
        {activeTab === "vote" && !state.unavailable.includes(activeTab) && (
          <VoteTab
            slug={slug}
            hasTicket={state.hasTicket}
            teams={state.teams}
            voteCounts={state.voteCounts}
            voteConfig={state.voteConfig}
            voteSubmitted={state.voteSubmitted}
            ownPicks={state.ownPicks}
            pending={Boolean(pendingCommands[`${slug}:vote`])}
            onDirtyChange={onDetailDirtyChange}
            onSubmit={async (picks) => {
              await postGuestCommand(state.eventId, "vote", "vote.ranked", { picks });
              refresh();
            }}
          />
        )}
          </section>
        </>
      )}
    </AttendeeSurface>
    </SignupContext.Provider>
  );
}

// 참여하기: 운영자가 켠 게임·투표·부스 인증·참여 콘텐츠를 한곳에 모은다. 참가자는 무엇이 열려 있는지
// 여기서 한눈에 보고 고른다. 새 게임이 생겨도 홈의 메뉴 수는 그대로다. 행의 이름·아이콘·진행 상태 말은
// lib/attendee-home-extras 한 곳에서 읽는다(홈 추가 메뉴·콘솔과 같은 이름).
function PlayHub({
  slug, hasTicket, recoveryBlocked, organizerContact, keys, programs, onOpen, buttonRef,
}: {
  slug: string;
  hasTicket: boolean;
  recoveryBlocked: boolean;
  organizerContact: string;
  keys: HomeMenuKey[];
  programs: HomeProgram[];
  onOpen: (tab: Tab) => void;
  buttonRef: (key: HomeMenuKey, node: HTMLButtonElement | null) => void;
}) {
  const base = `/event/${encodeURIComponent(slug)}`;
  const games = keys.flatMap((key) => (key in PLAY_ROWS ? [{ key, row: PLAY_ROWS[key as keyof typeof PLAY_ROWS] }] : []));
  // One list of what the attendee can really do: what is open now comes first, what waits for a ticket gathers below.
  // The programs are listed by their own titles. Games and programs alike need the ticket: without one the rows are disabled.
  const gameRow = ({ key, row }: (typeof games)[number]) => (
    <AttendeeListRow key={key} ref={(node) => buttonRef(key, node)} icon={row.icon} title={row.title}
      meta={row.meta} onClick={() => onOpen(key)} disabled={!hasTicket} trailing={hasTicket ? undefined : "티켓 필요"} />
  );
  // What the program is doing now, from the public projection: open ones can be taken part in, the others still open
  // (to look at or to read the result) but sit below them.
  const stateOrder = { open: 0, waiting: 1, ended: 2 } as const;
  const orderedPrograms = [...programs].sort((a, b) => stateOrder[programState(a)] - stateOrder[programState(b)]);
  const programRow = (program: HomeProgram) => {
    const kind = PROGRAM_KINDS[program.type ?? ""] ?? { icon: "info" as const, label: "프로그램" };
    const stateWord = PROGRAM_STATE_WORD[programState(program)];
    return (
      <AttendeeListRow key={program.id} icon={kind.icon} title={program.title} meta={stateWord ? `${kind.label} · ${stateWord}` : kind.label}
        href={`${base}/engage?program=${encodeURIComponent(program.id)}&from=play`}
        disabled={!hasTicket} trailing={hasTicket ? undefined : "티켓 필요"} />
    );
  };
  const programRows = orderedPrograms.map(programRow);
  const nothingToShow = !games.length && !programs.length;
  return (
    <section aria-label="참여할 수 있는 것" className={styles.playHub}>
      {nothingToShow ? (
        <AttendeeStateMessage kind="empty" icon="info" title="지금 참여할 수 있는 항목이 없습니다.">
          운영자가 참여 프로그램을 열면 이곳에 나타나요.
        </AttendeeStateMessage>
      ) : hasTicket ? (
        <div className={styles.playCard}>
          <AttendeeList label="참여할 수 있는 것">
            {games.map(gameRow)}
            {programRows}
          </AttendeeList>
        </div>
      ) : (
        <>
          <PlayNeedTicket slug={slug} recoveryBlocked={recoveryBlocked} organizerContact={organizerContact} />
          <div className={styles.playCard}>
            <AttendeeList label="티켓이 있으면 열리는 것">
              {games.map(gameRow)}
              {programRows}
            </AttendeeList>
          </div>
        </>
      )}
    </section>
  );
}

// The 참여하기 hub's explanation for a browser with no ticket and the ways forward (find the ticket, apply). The home's extra
// menus show this same block above their locked rows, so the two places never say it differently.
function PlayNeedTicket({ slug, recoveryBlocked, organizerContact }: { slug: string; recoveryBlocked: boolean; organizerContact: string }) {
  const base = `/event/${encodeURIComponent(slug)}`;
  const signup = useContext(SignupContext);
  const canApply = !signup || signup.kind === "open";
  return (
    <div className={styles.playNeedTicket}>
      <AttendeeStateMessage kind="info" icon="ticket" title="참여하려면 티켓을 확인해 주세요.">
        {recoveryBlocked ? noTicketHereNote(organizerContact) : "게임, 투표와 참여 프로그램은 신청한 티켓을 확인하면 열려요."}
        {!canApply && signup ? ` ${signup.title}` : ""}
      </AttendeeStateMessage>
      <p className={styles.playTicketLinks}>
        {recoveryBlocked ? null : (
          <>
            <ProductLink className={styles.needTicketButton} href={`${base}/ticket/recover`}>내 티켓 찾기</ProductLink>{" "}
          </>
        )}
        {canApply ? <ProductLink className="button button-secondary" href={`${base}/register`}>처음 신청하기</ProductLink> : null}
        {recoveryBlocked && !canApply ? <ProductLink className={styles.needTicketButton} href={base}>행사 안내 보기</ProductLink> : null}
      </p>
    </div>
  );
}

function NoticeTab({ slug, notices }: { slug: string; notices: Notice[] }) {
  if (!notices.length) {
    return (
      <AttendeeStateMessage kind="empty" icon="board" title="등록된 공지사항이 없습니다." action={{ label: "행사 안내 보기", href: `/event/${encodeURIComponent(slug)}` }} />
    );
  }
  // From the menu, the plain list (the home's 공지사항 tile opens the same notices as stories).
  return (
    <GuideNoticeList
      notices={notices}
      headingLevel={2}
      imageSrc={(fileId) => `/api/public/events/${encodeURIComponent(slug)}/files/${encodeURIComponent(fileId)}`}
    />
  );
}

function NeedTicket({ slug }: { slug: string }) {
  // Recovery availability resolves from the existing public health response;
  // until it does the link stays so a working path is never hidden by a
  // failed health read.
  const recoveryBlocked = isRecoveryBlocked(useVerificationMode());
  const organizerContact = usePublicOrganizerContact(slug, recoveryBlocked);
  // "처음 신청하기" only while the intake really takes applications; otherwise the screen says why.
  const signup = useContext(SignupContext);
  const canApply = !signup || signup.kind === "open";
  // A booth link (?view=stamp&booth=ID) comes back to the same booth card after the ticket is recovered.
  const [recoverHref, setRecoverHref] = useState(`/event/${encodeURIComponent(slug)}/ticket/recover`);
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const booth = query.get("booth")?.trim().slice(0, 120);
    if (query.get("view") === "stamp" && booth) {
      const next = `/event/${encodeURIComponent(slug)}/home?view=stamp&booth=${encodeURIComponent(booth)}`;
      setRecoverHref(`/event/${encodeURIComponent(slug)}/ticket/recover?next=${encodeURIComponent(next)}`);
    }
  }, [slug]);
  return (
    <section className={styles.needTicket}>
      <AttendeeStateMessage kind="info" icon="ticket" title="이 브라우저에서 티켓을 찾지 못했습니다.">
        {recoveryBlocked
          ? noTicketHereNote(organizerContact)
          : "신청한 티켓을 확인하면 이 참여를 이어서 할 수 있어요."}
        {!canApply ? ` ${signup.title}` : ""}
      </AttendeeStateMessage>
      <p className={styles.needTicketAction}>
        {recoveryBlocked ? null : (
          <>
            <ProductLink className={styles.needTicketButton} href={recoverHref}>
              내 티켓 찾기
            </ProductLink>{" "}
          </>
        )}
        {recoveryBlocked ? <><ProductLink className={styles.needTicketButton} href={`/event/${encodeURIComponent(slug)}`}>
          행사 안내 보기
        </ProductLink>{" "}</> : null}
        {canApply ? (
          <ProductLink className="button button-secondary" href={`/event/${encodeURIComponent(slug)}/register`}>
            처음 신청하기
          </ProductLink>
        ) : null}
      </p>
    </section>
  );
}

function LuckyTab({
  slug,
  hasTicket,
  lucky,
  luckyDigits,
  drawLook,
  rewards,
  drawPrograms,
  pending,
  onAssign,
}: {
  slug: string;
  hasTicket: boolean;
  lucky: { number: number; at: string } | null;
  luckyDigits: number;
  drawLook: { textColor: string; bgColor: string; bgImage: string } | null;
  rewards: RewardEntitlement[];
  drawPrograms: DrawProgram[];
  pending: boolean;
  onAssign: () => Promise<void>;
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function assign() {
    if (loading) return;
    setLoading(true);
    setError(null);
    try {
      await onAssign();
    } catch (failure) {
      if ((failure as { kind?: unknown }).kind === "uncertain") return;
      const message = (failure as { message?: unknown }).message;
      setError(typeof message === "string" ? message : "번호 발급에 실패했습니다.");
    } finally {
      setLoading(false);
    }
  }

  if (!hasTicket) return <NeedTicket slug={slug} />;

  return (
    <section className={styles.luckyPanel}>
      <div
        className={styles.eticket}
        style={drawLook ? ({
          ...(drawLook.textColor ? { color: drawLook.textColor } : {}),
          ...(drawLook.bgColor ? { background: drawLook.bgColor } : {}),
          ...(drawLook.bgImage ? { backgroundImage: `linear-gradient(rgb(0 0 0 / 30%), rgb(0 0 0 / 30%)), url("${drawLook.bgImage}")`, backgroundSize: "cover", backgroundPosition: "center" } : {}),
        } as React.CSSProperties) : undefined}
      >
        <p className={styles.eticketHead}>럭키 티켓</p>
        <p className={styles.eticketSub}>럭키드로우 번호</p>
        {lucky ? (
          <>
            <p className={styles.eticketNumber} aria-label={`럭키번호 ${lucky.number}번`}>{String(lucky.number).padStart(luckyDigits, "0")}<span>번</span></p>
            <p className={styles.eticketNote}>알림톡으로 안내된 번호와 같습니다. 추첨 발표 시 이 번호를 확인하세요.</p>
          </>
        ) : (
          <>
            <button
              type="button"
              className={styles.assignButton}
              disabled={loading || pending}
              onClick={assign}
            >
              {loading ? "발급 중입니다" : "럭키번호 발급"}
            </button>
            {error ? <AttendeeStateMessage kind="error" title={error} className={styles.stateInline} /> : null}
          </>
        )}
      </div>
      <PersonalRewards rewards={rewards} />
      {drawPrograms.filter((program) => program.published && program.winners.length).length ? (
        <section className={styles.luckyWinners} aria-label="발표된 럭키드로우 결과">
          <h3 className={styles.luckyWinnersTitle}>발표된 럭키드로우 결과</h3>
          {drawPrograms
            .filter((program) => program.published && program.winners.length)
            .map((program) => (
              <article key={program.id} className={styles.luckyWinnerItem}>
                <h4 className={styles.luckyWinnerName}>{program.name}</h4>
                <p className={styles.luckyWinnerList}>
                  {program.winners.map((winner) => winner.name || "이름 공개 준비 중").join(", ")}
                </p>
              </article>
            ))}
        </section>
      ) : null}
    </section>
  );
}

function RouletteTab({
  slug,
  hasTicket,
  roulette,
  config,
  serverClock,
  pending,
  onSpin,
}: {
  slug: string;
  hasTicket: boolean;
  roulette: RouletteResult | null;
  config: RouletteConfig | null;
  serverClock: ServerClock | null;
  pending: boolean;
  onSpin: () => Promise<RouletteResult>;
}) {
  const [spinning, setSpinning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [revealed, setRevealed] = useState<RouletteResult | null>(null);
  const [settlingResult, setSettlingResult] = useState<RouletteResult | null>(null);
  const spinTimer = useRef<number | null>(null);
  const spinInFlightRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (spinTimer.current !== null) window.clearTimeout(spinTimer.current);
    };
  }, []);

  function finishSpin(result: RouletteResult) {
    if (!mountedRef.current || !spinInFlightRef.current) return;
    if (spinTimer.current !== null) {
      window.clearTimeout(spinTimer.current);
      spinTimer.current = null;
    }
    setRevealed(result);
    setSettlingResult(null);
    setSpinning(false);
    spinInFlightRef.current = false;
  }

  async function spin() {
    if (spinning || spinInFlightRef.current) return;
    spinInFlightRef.current = true;
    setSpinning(true);
    setError(null);
    try {
      const result = await onSpin();
      if (!mountedRef.current) {
        spinInFlightRef.current = false;
        return;
      }
      let reduceMotion = false;
      try {
        reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      } catch {
        reduceMotion = false;
      }
      const prizeIndex = roulettePrizeIndex(config?.prizes ?? [], result);
      if (reduceMotion || prizeIndex < 0) {
        setRevealed(result);
        setSettlingResult(null);
        setSpinning(false);
        spinInFlightRef.current = false;
      } else {
        setSettlingResult(result);
        spinTimer.current = window.setTimeout(() => {
          finishSpin(result);
        }, ROULETTE_SPIN_FALLBACK_MS);
      }
    } catch (failure) {
      if (!mountedRef.current) {
        spinInFlightRef.current = false;
        return;
      }
      if ((failure as { kind?: unknown }).kind === "uncertain") {
        setSpinning(false);
        spinInFlightRef.current = false;
        return;
      }
      const message = (failure as { message?: unknown }).message;
      setError(typeof message === "string" ? message : "룰렛 돌리기에 실패했습니다.");
      setSettlingResult(null);
      setSpinning(false);
      spinInFlightRef.current = false;
    }
  }

  if (!hasTicket) return <NeedTicket slug={slug} />;

  const result = revealed ?? (spinning ? null : roulette);
  const open = config?.open === true;
  const prizes = config?.prizes ?? [];
  const matchedPrizeIndex = result ? roulettePrizeIndex(prizes, result) : -1;

  return (
    <section className={styles.roulettePanel}>
      <div className={styles.eticket}>
        <p className={styles.eticketHead}>룰렛</p>
        <h2 className={styles.eticketTitle}>룰렛 이벤트</h2>
        {config?.prizes.length ? (
          <>
            <div className={styles.wheelStage}>
              <RouletteWheel
                prizes={prizes}
                result={result}
                settlingResult={settlingResult}
                spinning={spinning}
                showStart={!result && open && !pending}
                onSpin={spin}
                onSettled={() => {
                  if (settlingResult) finishSpin(settlingResult);
                }}
              />
            </div>
            <ol className={styles.roulettePrizes} aria-label="룰렛 경품 목록">
              {prizes.map((prize, index) => (
                <li key={prize.id}>
                  <span className={styles.roulettePrizeTier}>{roulettePrizeTier(prize, index)}</span>
                  <span className={styles.roulettePrizeName}>{prize.label || "상품명 정보 없음"}</span>
                </li>
              ))}
            </ol>
            <p className={styles.rouletteOddsNote}>
              각 섹터는 경품 목록을 보여주는 표시용입니다. 섹터 크기는 당첨 확률을 나타내지 않습니다.
              섹터 안 번호는 경품 목록 번호와 같습니다.
            </p>
          </>
        ) : (
          // With no prizes the line below ("준비 중" or "운영이 종료되었습니다") already says why;
          // saying "not ready" as well contradicted a closed roulette.
          open || result ? <p className={styles.rouletteWaiting} role="status">룰렛 경품이 아직 준비되지 않았습니다.</p> : null
        )}
        {spinning ? (
          <p className={styles.rouletteSpinStatus} role="status">
            {settlingResult ? "룰렛이 멈추고 있습니다." : "서버가 경품을 추첨하고 있습니다."}
          </p>
        ) : null}
        {result ? (
          <div className={styles.rouletteResult} role="status" aria-live="polite">
            <span className={styles.rouletteResultLabel}>{result.noReward === true ? "내 룰렛 결과" : "내 당첨 경품"}</span>
            <strong className={styles.rouletteResultName}>{result.label || "상품 정보 없음"}</strong>
            {result.noReward === true ? (
              <p className={styles.eticketNote}>이 칸은 지급 없음으로 저장되었습니다. 지급되는 경품이 없습니다.</p>
            ) : null}
            {matchedPrizeIndex < 0 ? (
              <p className={styles.rouletteUnmatched}>
                저장된 당첨 결과가 현재 경품 목록과 일치하지 않아 룰렛 섹터는 표시하지 않았습니다.
              </p>
            ) : null}
            {result.noReward === true ? null : (
              <p className={styles.eticketNote}>당첨 결과는 저장되어 다시 방문해도 확인할 수 있습니다. 현장 수령 안내를 확인하세요.</p>
            )}
          </div>
        ) : open ? (
          <p className={styles.eticketNote}>START를 누르면 서버가 경품을 추첨합니다. 기회는 한 번입니다.</p>
        ) : (
          <p className={styles.rouletteWaiting} role="status">
            {rouletteWaitingMessage(config, serverClock)}
          </p>
        )}
        {error && !result ? <AttendeeStateMessage kind="error" title={error} className={styles.stateInline} /> : null}
      </div>
    </section>
  );
}

const ROULETTE_SPIN_MS = 3400;
const ROULETTE_SPIN_FALLBACK_MS = ROULETTE_SPIN_MS + 500;
const ROULETTE_SPIN_TURNS = 4;

// The attendee's own prizes, wherever one can be won (lucky draw, roulette,
// stamp tab), so an event without the lucky tab still shows them. Only a
// READY prize can be handed over; the desk scans the ticket QR.
function PersonalRewards({ rewards }: { rewards: RewardEntitlement[] }) {
  if (!rewards.length) return null;
  const ready = rewards.some((reward) => reward.status === "READY");
  return (
    <section className={styles.personalRewards} aria-label="내 경품">
      <h3 className={styles.personalRewardsTitle}>내 경품</h3>
      <ul className={styles.personalRewardList}>
        {rewards.map((reward) => (
          <li key={reward.id} className={styles.personalRewardItem}>
            <strong>{reward.name}</strong>
            <span>{reward.status === "RECEIVED" ? "수령 완료" : reward.status === "READY" ? "수령 대기" : reward.status === "CANCELLED" ? "취소됨" : "운영자 확인 중"}</span>
          </li>
        ))}
      </ul>
      <p className={styles.personalRewardsNote}>{ready ? "경품 지급 데스크에서 티켓 QR을 보여 주세요." : "경품은 행사장 안내에 따라 수령하세요."}</p>
    </section>
  );
}

function roulettePrizeIndex(prizes: RoulettePrize[], result: RouletteResult): number {
  if (!Number.isInteger(result.tier) || result.tier < 1) return -1;
  const hasTierMetadata = prizes.some((prize) => Number.isInteger(prize.tier) && prize.tier > 0);
  const index = hasTierMetadata
    ? prizes.findIndex((prize) => prize.tier === result.tier)
    : result.tier - 1;
  const configuredLabel = prizes[index]?.label;
  return configuredLabel?.trim() && configuredLabel === result.label ? index : -1;
}

function roulettePrizeTier(prize: RoulettePrize, index: number): number {
  return Number.isInteger(prize.tier) && prize.tier > 0 ? prize.tier : index + 1;
}

function rouletteRestingRotation(index: number, count: number): number {
  if (count <= 1) return 0;
  const degreesFromPointer = -((index + 0.5) * (360 / count));
  return ((degreesFromPointer % 360) + 360) % 360;
}

function rouletteSlicePath(index: number, count: number): string {
  const step = 360 / count;
  const start = (-90 + index * step) * Math.PI / 180;
  const end = start + step * Math.PI / 180;
  const radius = 148;
  const x1 = (160 + radius * Math.cos(start)).toFixed(2);
  const y1 = (160 + radius * Math.sin(start)).toFixed(2);
  const x2 = (160 + radius * Math.cos(end)).toFixed(2);
  const y2 = (160 + radius * Math.sin(end)).toFixed(2);
  return `M 160 160 L ${x1} ${y1} A ${radius} ${radius} 0 ${step > 180 ? 1 : 0} 1 ${x2} ${y2} Z`;
}

function rouletteLabelPosition(index: number, count: number): { x: number; y: number } {
  if (count === 1) return { x: 160, y: 76 };
  const centerAngle = -90 + (index + 0.5) * (360 / count);
  const radians = centerAngle * Math.PI / 180;
  // Sector-center anchor only. Glyph orientation is handled in RouletteWheel
  // by counter-rotating each label against the rotor angle, so a bare
  // rotation here would compose with the rotor and tilt the text.
  return {
    x: Number((160 + 103 * Math.cos(radians)).toFixed(2)),
    y: Number((160 + 103 * Math.sin(radians)).toFixed(2)),
  };
}

function RouletteWheel({
  prizes,
  result,
  settlingResult,
  spinning,
  showStart,
  onSpin,
  onSettled,
}: {
  prizes: RoulettePrize[];
  result: RouletteResult | null;
  settlingResult: RouletteResult | null;
  spinning: boolean;
  showStart: boolean;
  onSpin: () => void;
  onSettled: () => void;
}) {
  const settlingIndex = settlingResult ? roulettePrizeIndex(prizes, settlingResult) : -1;
  const resultIndex = result ? roulettePrizeIndex(prizes, result) : -1;
  const rotating = settlingResult !== null && settlingIndex >= 0;
  const rotation = rotating
    ? ROULETTE_SPIN_TURNS * 360 + rouletteRestingRotation(settlingIndex, prizes.length)
    : resultIndex >= 0 ? rouletteRestingRotation(resultIndex, prizes.length) : 0;
  // Counter-rotate glyphs against the rotor so sector numbers read upright
  // on screen at rest (net orientation rotation + labelRotation = 0, hence no
  // 6/9 ambiguity once stopped). While the settle animation runs the numbers
  // necessarily travel with the wheel; nothing is read mid-spin (the status
  // line announces the spin and the saved-result panel + legend carry the
  // authoritative result after it stops). Positions still rotate with their
  // sectors, so sector-legend-server-winner mapping is untouched.

  return (
    <div className={styles.wheelAssembly}>
      <svg
        className={styles.wheelSvg}
        viewBox="0 0 320 320"
        role="img"
        aria-label={result && resultIndex < 0
          ? `등록된 경품 ${prizes.length}개 룰렛입니다. 저장된 당첨 결과와 일치하는 섹터가 없습니다. 경품 목록을 확인하세요.`
          : `등록된 경품 ${prizes.length}개를 동일 크기 섹터로 표시한 룰렛. 섹터 번호는 경품 목록 번호와 같습니다.`}
      >
        <g
          className={`${styles.wheelRotor} ${rotating ? styles.wheelRotorAnimating : ""}`}
          style={{ transform: `rotate(${rotation}deg)` }}
          onTransitionEnd={(event) => {
            if (
              rotating &&
              event.target === event.currentTarget &&
              event.propertyName === "transform"
            ) onSettled();
          }}
        >
          {prizes.map((prize, index) => {
            const position = rouletteLabelPosition(index, prizes.length);
            // The wheel carries only the legend number: full prize names stay
            // verbatim in the numbered legend and the saved-result panel.
            // Numbers are counter-rotated below so they read upright at rest
            // for any prize count; mapping still comes from the sector index.
            const label = String(roulettePrizeTier(prize, index));
            const labelRotation = -rotation;
            return (
              <g key={prize.id}>
                {prizes.length === 1 ? (
                  <circle
                    className={`${styles.wheelSlice} ${resultIndex === index ? styles.wheelSliceSelected : ""}`}
                    cx="160"
                    cy="160"
                    r="148"
                    style={{ fill: "var(--ref-wheel-blue)" }}
                  />
                ) : (
                  <path
                    className={`${styles.wheelSlice} ${resultIndex === index ? styles.wheelSliceSelected : ""}`}
                    d={rouletteSlicePath(index, prizes.length)}
                    style={{ fill: index % 2 === 0 ? "var(--ref-wheel-deep)" : "var(--ref-wheel-blue)" }}
                  />
                )}
                <text
                  className={styles.wheelSectorLabel}
                  x={position.x}
                  y={position.y}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  transform={`rotate(${labelRotation} ${position.x} ${position.y})`}
                >
                  {label}
                </text>
              </g>
            );
          })}
          <circle className={styles.wheelHubDisc} cx="160" cy="160" r="45" />
        </g>
        {!result || resultIndex >= 0 ? (
          <path className={styles.wheelPointer} d="M160 38 144 9h32z" />
        ) : null}
      </svg>
      {showStart ? (
        <button
          type="button"
          className={styles.wheelStart}
          disabled={spinning}
          onClick={onSpin}
          aria-label={spinning ? "서버 추첨 결과를 기다리는 중" : "START · 서버 추첨 시작"}
        >
          {spinning ? "···" : "START"}
        </button>
      ) : (
        <span className={styles.wheelHub} aria-hidden="true">LUCKY</span>
      )}
    </div>
  );
}

function rouletteWaitingMessage(config: RouletteConfig | null, serverClock: ServerClock | null): string {
  // A roulette the operator never set up (no prizes) is 준비 중, not 종료: 2026-12-17 its row shows as soon as 추첨 is on.
  if (!config || config.status === "DRAFT" || (config.status === "CLOSED" && !config.prizes.length)) return "룰렛은 아직 준비 중입니다. 운영자가 경품과 시간을 설정하면 이 화면에서 확인할 수 있습니다.";
  if (config.status === "CLOSED") return "룰렛 운영이 종료되었습니다. 이미 참여했다면 당첨 결과는 계속 확인할 수 있습니다.";
  if (config.scheduleNeedsReview) return "룰렛 운영 시간을 확인하고 있습니다. 현장 운영자에게 문의하세요.";
  const reading = readServerClock(serverClock);
  if (!reading) return "룰렛 운영 상태를 확인하고 있습니다. 잠시 후 다시 확인하세요.";
  if (reading && config.startsAt && Number.isFinite(Date.parse(config.startsAt)) && reading.now + reading.uncertaintyMs < Date.parse(config.startsAt)) {
    return `룰렛 운영 예정 · ${formatKoreanDateTime(config.startsAt)}`;
  }
  if (reading && config.endsAt && Number.isFinite(Date.parse(config.endsAt)) && reading.now - reading.uncertaintyMs > Date.parse(config.endsAt)) {
    return "룰렛 운영 시간이 종료되었습니다.";
  }
  return "경품 재고를 모두 사용했거나 운영 상태가 바뀌었습니다. 잠시 후 다시 확인하세요.";
}

function formatKoreanDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date) + " (한국 시간)";
}

function StampTab({
  slug,
  hasTicket,
  mode,
  goal,
  goalReward,
  serverClock,
  booths,
  ownVisits,
  eventId,
  ticketBalance,
  stampStatus,
  pending,
  onDirtyChange,
  onVisit,
}: {
  slug: string;
  hasTicket: boolean;
  mode: StampMode;
  goal: { count: number; prize: string } | null;
  goalReward: RewardEntitlement | null;
  serverClock: ServerClock | null;
  booths: HomeBooth[];
  ownVisits: Record<string, number>;
  eventId: string;
  ticketBalance: number;
  stampStatus?: "checking" | "stale";
  pending: boolean;
  onDirtyChange: (dirty: boolean) => void;
  onVisit: (code: string) => Promise<{ name: string; booth: string; delta: number | null; balance: number | null }>;
}) {
  const [code, setCode] = useState("");
  const [scanSheetOpen, setScanSheetOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [failure, setFailure] = useState<{ message: string; limitReached: boolean } | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [dialog, setDialog] = useState<StampDialogState | null>(null);
  const busyRef = useRef(false);
  const qrButtonRef = useRef<HTMLButtonElement | null>(null);
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const [manualOpen, setManualOpen] = useState(false);
  const clock = readServerClock(serverClock);
  const operatingStatusOf = (booth: HomeBooth) => stampStatus ? "상태 확인 필요" : boothOperatingStatus(booth, clock?.now ?? null, clock?.uncertaintyMs);
  // 운영시간 줄은 관리자가 저장한 startsAt/endsAt을 그대로 읽는다(새 데이터 없음). 안내 문구는 배지와 같은 운영 상태에서 만들고,
  // 대기중의 두 상태(시작 전 / 일시 중단)는 서버 시각과 이미 받은 인증 수(used)로 가른다.
  const hoursOf = (booth: HomeBooth) => boothHoursLine(booth, clock?.now ?? null, clock?.uncertaintyMs, operatingStatusOf(booth));
  const imageSrc = (fileId: string) => `/api/public/events/${encodeURIComponent(slug)}/files/${encodeURIComponent(fileId)}`;
  // A gacha booth has no per-person count; the ticket balance is its limit.
  const availableBooths = stampStatus ? [] : booths.filter((booth) => boothCanAttempt(boothOperatingStatus(booth, clock?.now ?? null, clock?.uncertaintyMs)) &&
    (booth.ticketKind === "DECREASE" ? ticketBalance >= booth.ticketQty : (ownVisits[booth.id] ?? 0) < booth.limit));
  // Fixed booth URL (?view=stamp&booth=ID): opening it only shows the booth. Nothing is sent until 「인증하기」 is tapped.
  const [linkedBoothId, setLinkedBoothId] = useState<string | null>(null);
  useEffect(() => {
    setLinkedBoothId(new URLSearchParams(window.location.search).get("booth")?.trim().slice(0, 120) || null);
  }, []);
  const linkedBooth = linkedBoothId ? booths.find((booth) => booth.id === linkedBoothId) ?? null : null;
  // Why 「인증하기」 is off for the booth opened from its link; null means it can be sent. Never a silent no-op.
  const linkedStatus = linkedBooth ? (stampStatus ? "상태 확인 필요" : boothOperatingStatus(linkedBooth, clock?.now ?? null, clock?.uncertaintyMs)) : "";
  const linkedBlock: string | null = !linkedBooth ? null
    : pending ? "이전 요청을 확인하는 중입니다."
    : !boothCanAttempt(linkedStatus) && !stampStatus ? `지금은 인증할 수 없는 부스입니다. (${linkedStatus})`
    : linkedBooth.ticketKind === "DECREASE" ? (ticketBalance < linkedBooth.ticketQty ? "이용권이 부족합니다. 체험 부스에서 이용권을 받아 오세요." : null)
    : (ownVisits[linkedBooth.id] ?? 0) >= linkedBooth.limit ? "이 부스의 인증 횟수를 모두 사용했습니다." : null;
  const nextBooth = availableBooths[0];
  const canVisit = Boolean(nextBooth);
  // A booth may follow the event's 인증 방식 or have its own; the scan tools show when any booth is scanned by attendees.
  const selfScan = mode === "SELF" || booths.some((booth) => booth.authMode === "SELF");
  const staffNote = mode === "STAFF" || booths.some((booth) => booth.authMode === "STAFF");
  const linkedMode = linkedBooth?.authMode ?? mode;

  useEffect(() => {
    if (!canVisit || !selfScan) { setCameraOpen(false); setScanSheetOpen(false); }
  }, [canVisit, selfScan]);

  useEffect(() => {
    onDirtyChange(canVisit && selfScan && code.trim() !== "");
    return () => onDirtyChange(false);
  }, [canVisit, code, selfScan, onDirtyChange]);

  if (!hasTicket) return <NeedTicket slug={slug} />;

  function closeScanner() {
    setCameraOpen(false);
    setScanSheetOpen(false);
  }
  // A stamp result is shown as the modal over the board, so the scanner closes first.
  function openStampDialog(state: StampDialogState) {
    closeScanner();
    setDialog(state);
  }

  // A camera app hands over the code with the surrounding text; keep the
  // token from ET:BOOTH: on so copy/paste works without manual trimming.
  function normalize(value: string): string {
    // A booth URL (the new fixed QR) and the legacy ET:BOOTH: text both work, so already printed QR codes stay valid.
    const link = value.match(/\/event\/([^/?#\s]+)[^\s]*[?&]booth=([^&#\s]+)/);
    if (link) {
      let linkSlug = "", boothId = "";
      try { linkSlug = decodeURIComponent(link[1]); boothId = decodeURIComponent(link[2]); } catch { /* malformed link: the server rejects the code */ }
      return `ET:BOOTH:${linkSlug === slug ? eventId : `other-${linkSlug}`}:${boothId}`;
    }
    const marker = "ET:BOOTH:";
    const at = value.indexOf(marker);
    return (at === -1 ? value : value.slice(at)).trim();
  }

  async function submit(value: string) {
    if (busyRef.current || !canVisit) return;
    busyRef.current = true;
    setBusy(true);
    setFailure(null);
    setDone(null);
    const scanned = normalize(value);
    const scannedPrefix = `ET:BOOTH:${eventId}:`;
    const scannedBooth = scanned.startsWith(scannedPrefix) ? booths.find((item) => item.id === scanned.slice(scannedPrefix.length)) ?? null : null;
    try {
      const visit = await onVisit(scanned);
      setDone(`${visit.name || "참가자"}님 · ${visit.booth || "부스"} 인증을 기록했습니다.` +
        (visit.delta !== null && visit.balance !== null ? ` ${visit.delta > 0 ? "+" : "-"}${Math.abs(visit.delta)} · 잔액\u00a0${visit.balance}장` : ""));
      setCode("");
      // Only a server success fills a slot and opens the modal; gacha booths hold no stamp, so they keep the status line only.
      if (!scannedBooth || isStampBooth(scannedBooth)) {
        openStampDialog({ kind: "success", boothName: visit.booth || scannedBooth?.name || "부스", imageId: scannedBooth?.stampImageId ?? null });
      }
    } catch (error) {
      const details = error as { kind?: unknown; message?: unknown; code?: unknown; reason?: unknown };
      if (details.kind === "uncertain") return;
      const limitReached = details.code === "BOOTH_LIMIT_REACHED";
      if (details.code === "TICKET_INSUFFICIENT") {
        setFailure({ limitReached: false, message: "이용권이 부족합니다. 체험 부스에서 이용권을 받아 오세요." });
        return;
      }
      if (limitReached) setCode((current) => normalize(current) === normalize(value) ? "" : current);
      // The modal follows the server's reason (closed, ended, sold out), never a guess from the screen's last status.
      const alert = scannedBooth && isStampBooth(scannedBooth) ? stampAlertFor(details.code, details.reason) : null;
      if (alert && scannedBooth) {
        openStampDialog({ kind: alert, boothName: scannedBooth.name, imageId: scannedBooth.stampImageId });
        return;
      }
      setFailure({
        limitReached,
        message: limitReached ? "이 부스의 인증 횟수를 모두 사용했습니다." :
          // The server's WAITING answer is applied to the booth first: a board that has not polled the pause yet
          // still shows OPEN, and its own note would tell a just-paused booth as 「아직 운영 전」.
          stampUnavailableMessage(details.code, details.reason, scannedBooth ?
            hoursOf(details.reason === "WAITING" ? { ...scannedBooth, status: "WAITING" } : scannedBooth).note : null) ??
          (typeof details.message === "string" ? details.message : "인증하지 못했습니다. 다시 시도하세요."),
      });
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  const boardSlots = buildStampBoard(booths, ownVisits, operatingStatusOf, hoursOf);
  const ticketBooths = booths.filter((booth) => booth.ticketKind !== "NONE");
  const manualForced = code.trim() !== "" || pending || busy;
  // 부스 QR 스캔 (mockup ⑩, 2026-12-16): the board comes first and its QR button opens a full-screen camera like a
  // messenger QR scanner; the booth code is the fallback behind 「코드 입력」 (owner 2026-12-15). A stamp result
  // closes it and opens the modal over the board; other results stay here with 「계속 스캔」.
  if (selfScan && cameraOpen && canVisit && !stampStatus) {
    const result = done ?? failure?.message ?? null;
    return (
      <div className={styles.stampScanner} role="region" aria-label="부스 QR 스캔">
        <div className={styles.stampScanBar}>
          <button type="button" className={styles.stampScanBarButton} onClick={closeScanner} aria-label="닫기" autoFocus>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>
          </button>
          <h2 className={styles.stampScanTitle}>부스 QR 스캔</h2>
          <button type="button" className={styles.stampScanBarButton} data-stamp-manual onClick={() => setScanSheetOpen(true)} disabled={busy || pending}>코드 입력</button>
        </div>
        <div className={styles.stampScanCamera}>
          <CameraScan
            variant="field"
            manualHint="오른쪽 위 「코드 입력」으로 부스 코드를 넣으세요."
            suspended={busy || pending || scanSheetOpen || result !== null}
            busy={busy}
            onDetected={(scanned) => { void submit(scanned); }}
            onClose={closeScanner}
          />
        </div>
        {result !== null ? (
          <div className={styles.stampScanResult} data-ok={done ? "" : undefined} role={done ? "status" : "alert"}>
            <p>{result}</p>
            <button type="button" className={styles.submitButton} onClick={() => { setDone(null); setFailure(null); }}>계속 스캔</button>
          </div>
        ) : null}
        {scanSheetOpen ? (
          <div className={styles.stampScanSheet}>
            <ValidatedForm
              className={styles.stampPanel}
              onSubmit={(event) => {
                event.preventDefault();
                setScanSheetOpen(false);
                void submit(code);
              }}
            >
              <div className={styles.stampField}>
                <label htmlFor="booth-code">부스 코드</label>
                <input id="booth-code" type="text" value={code} onChange={(event) => setCode(event.target.value)}
                  placeholder="ET:BOOTH:..." autoComplete="off" spellCheck={false} required autoFocus disabled={busy || pending} />
              </div>
              <button type="submit" className={styles.submitButton} disabled={busy || pending || !code.trim()}>{busy ? "확인 중…" : "인증하기"}</button>
              <button type="button" className={styles.stampScanSheetClose} onClick={() => setScanSheetOpen(false)}>카메라로 돌아가기</button>
            </ValidatedForm>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className={styles.stampPanel}>
      <section className={styles.stampProgress} aria-labelledby="stamp-progress-title">
        <div className={styles.stampHeader}>
          <div className={styles.stampHeaderText}>
            <h2 id="stamp-progress-title" ref={headingRef} tabIndex={-1} className={styles.stampProgressTitle}>부스 이용 인증</h2>
            <p className={styles.stampSub}>부스 QR을 스캔하여 인증하세요.</p>
          </div>
          {selfScan ? (
            <button type="button" ref={qrButtonRef} className={styles.stampQrButton} aria-label="부스 QR 스캔하기"
              onClick={() => { setDone(null); setFailure(null); setCameraOpen(true); }} disabled={busy || pending || !canVisit}>
              <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
                <rect x="3.5" y="3.5" width="7" height="7" rx="1" /><rect x="13.5" y="3.5" width="7" height="7" rx="1" />
                <rect x="3.5" y="13.5" width="7" height="7" rx="1" />
                <path d="M14 14h2.5v2.5H14zM18 14h2.5M14 19h2.5M19 18v2.5" strokeLinecap="round" />
              </svg>
            </button>
          ) : null}
        </div>
        {staffNote && !linkedBoothId ? <p className={styles.stampHint} role="note">직원이 티켓을 확인하는 방식입니다. 부스 직원에게 티켓을 제시하세요.</p> : null}
        {linkedBoothId ? (
          <div className={styles.stampLinkedBooth} role="group" aria-label="QR로 연 부스">
            {linkedBooth ? (
              <>
                <strong>{linkedBooth.name}</strong>
                {linkedBooth.ticketKind !== "NONE" ? (
                  <span>{linkedBooth.ticketKind === "INCREASE" ? `이용권 +${linkedBooth.ticketQty}장 받기` : `이용권 -${linkedBooth.ticketQty}장 사용 · 현장에서 가챠를 이용하세요`}</span>
                ) : null}
                {linkedMode === "SELF" ? (
                  <button type="button" className={styles.submitButton} disabled={busy || pending || stampStatus !== undefined || linkedBlock !== null}
                    onClick={() => void submit(`ET:BOOTH:${eventId}:${linkedBooth.id}`)}>
                    {busy ? "확인 중…" : "인증하기"}
                  </button>
                ) : <span>직원이 티켓을 확인하는 방식입니다. 부스 직원에게 티켓을 제시하세요.</span>}
              </>
            ) : <span>이 행사의 부스가 아닙니다. 부스 QR을 다시 확인해 주세요.</span>}
            {linkedBooth && linkedMode === "SELF" && linkedBlock ? <span role="note">{linkedBlock}</span> : null}
            {/* The outcome of 인증하기 shows right under the button, not below the board. */}
            {failure ? <AttendeeStateMessage kind="error" title={failure.message} className={styles.stateInline} /> : null}
            {done ? <p className={styles.stampDone} role="status">{done}</p> : null}
          </div>
        ) : null}
        {goal ? (() => {
          // Different booths stamped, the same count the server uses for the goal.
          const stamped = Object.values(ownVisits).filter((count) => count > 0).length;
          // 완주 only once the server has registered the prize; counting alone could promise one that does not exist.
          const reached = goalReward !== null && goalReward.status !== "CANCELLED";
          return (
            <div className={styles.stampGoal} data-reached={reached || undefined} role="status">
              <strong>{reached ? "완주했습니다!" : stamped >= goal.count ? "완주 기준을 채웠습니다" : `완주까지 ${Math.max(0, goal.count - stamped)}곳 남음`}</strong>
              <span>
                {reached
                  ? goalReward?.status === "RECEIVED" ? `「${goal.prize}」 수령 완료` : `「${goal.prize}」를 경품 지급 데스크에서 티켓 QR을 보여 주고 받으세요.`
                  : stamped >= goal.count ? "경품 등록을 확인하지 못했습니다. 경품 지급 데스크에 문의하세요."
                  : `부스 ${goal.count}곳 인증하면 「${goal.prize}」 · 지금 ${Math.min(stamped, goal.count)}/${goal.count}`}
              </span>
              <i aria-hidden="true" style={{ width: `${Math.min(100, Math.round((Math.min(stamped, goal.count) / goal.count) * 100))}%` }} />
            </div>
          );
        })() : null}
        {booths.length ? <StampBoard slots={boardSlots} imageSrc={imageSrc} /> : <p className={styles.stampHint} role="status">스탬프 투어는 준비 중이에요. 아직 등록된 부스가 없습니다.</p>}
        {booths.some((booth) => isStampBooth(booth) && operatingStatusOf(booth) === "인증 시 시간 확인") ? (
          <p className={styles.stampHint}>운영 시각을 확인할 수 없어 인증할 때 서버에서 확인합니다.</p>
        ) : null}
        {booths.some((booth) => booth.ticketKind !== "NONE") ? (
          <div className={styles.stampTicketSection}>
            <p className={styles.stampTicketBalance} role="status">이용권 {ticketBalance}장</p>
            {ticketBooths.length ? (
              <ul className={styles.stampBoothList}>
                {ticketBooths.map((booth) => {
                  const operatingStatus = operatingStatusOf(booth);
                  const hours = hoursOf(booth);
                  return (
                    <li className={styles.stampBooth} key={booth.id}>
                      <div className={styles.stampBoothMain}>
                        <div className={styles.stampBoothTitleRow}>
                          <span className={styles.stampBoothName}>{booth.name}</span>
                          <span className={styles.stampBoothStatus} data-tone={stampChipFor(operatingStatus).tone}>{operatingStatus}</span>
                        </div>
                        <p className={styles.stampBoothInventory} data-booth-hours={booth.id}>
                          {`${hours.kind === "always" ? hours.text : hours.kind === "invalid" ? "운영시간 확인 필요" : `운영시간 ${hours.text}`}${hours.note ? ` · ${hours.note}` : ""}`}
                        </p>
                        <p className={styles.stampBoothInventory}>
                          {booth.ticketKind === "INCREASE" ? `이용권 +${booth.ticketQty}장 받기` : `이용권 -${booth.ticketQty}장 (가챠) · 내 이용 ${ownVisits[booth.id] ?? 0}회`}
                        </p>
                        {booth.ticketKind === "DECREASE" && booth.capacity > 0 ? <p className={styles.stampBoothInventory}>{`남은 수량 ${Math.max(0, booth.capacity - booth.used)}개 (전체 ${booth.capacity}개)`}</p> : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </div>
        ) : null}
      </section>
      {failure && !linkedBoothId ? <AttendeeStateMessage kind="error" title={failure.message} className={styles.stateInline} /> : null}
      {done && !linkedBoothId ? <p className={styles.stampDone} role="status">{done}</p> : null}
      {stampStatus ? <p className={styles.stampHint} role="status">{stampStatus === "checking"
        ? "최신 부스 상태를 확인하고 있습니다."
        : "최신 부스 상태를 확인하지 못했습니다. 위 목록은 마지막으로 확인한 정보입니다. 연결되면 다시 확인합니다."}</p> : null}
      {!canVisit && !pending && !busy && !stampStatus ? (
        <p className={styles.stampHint} role="status">지금 인증할 수 있는 부스가 없습니다. 위 스탬프 상태를 확인하세요.</p>
      ) : null}
      {selfScan && (canVisit || pending || busy) ? (
        <details className={styles.stampManual} open={manualOpen || manualForced}
          onToggle={(event) => {
            const element = event.currentTarget;
            // Never collapse under a half-typed code or a request in flight.
            if (!element.open && manualForced) element.open = true;
            else setManualOpen(element.open);
          }}>
          <summary>QR을 읽을 수 없나요? 코드로 입력하기</summary>
          <ValidatedForm
            className={styles.stampPanel}
            onSubmit={(event) => {
              event.preventDefault();
              void submit(code);
            }}
          >
            <div className={styles.stampField}>
              <label htmlFor="booth-code">부스 코드</label>
              <input
                id="booth-code"
                type="text"
                value={code}
                onChange={(event) => setCode(event.target.value)}
                placeholder="부스 링크 또는 ET:BOOTH:..."
                autoComplete="off"
                spellCheck={false}
                required
                disabled={busy || pending}
              />
            </div>
            <button type="submit" className={styles.submitButton} disabled={busy || pending || !code.trim()}>
              {busy ? "확인 중…" : "인증하기"}
            </button>
          </ValidatedForm>
        </details>
      ) : null}
      <p className={styles.stampHint}>
        행사장 입장(체크인) 후 인증할 수 있고, 부스마다 정해진 횟수까지 인증됩니다.
      </p>
      {dialog ? <StampDialog state={dialog} imageSrc={imageSrc} onClose={() => setDialog(null)} fallbackFocus={[qrButtonRef, headingRef]} /> : null}
    </div>
  );
}

function VoteTab({
  slug,
  hasTicket,
  teams,
  voteCounts,
  voteConfig,
  voteSubmitted,
  ownPicks,
  pending,
  onDirtyChange,
  onSubmit,
}: {
  slug: string;
  hasTicket: boolean;
  teams: Team[];
  voteCounts: Record<string, VoteCount>;
  voteConfig: VoteConfig | null;
  voteSubmitted: boolean;
  ownPicks: Array<{ teamId: string; rank: number | null }>;
  pending: boolean;
  onDirtyChange: (dirty: boolean) => void;
  onSubmit: (picks: Array<{ teamId: string }>) => Promise<void>;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    onDirtyChange(selected.length > 0 && !voteSubmitted);
    return () => onDirtyChange(false);
  }, [selected.length, voteSubmitted, onDirtyChange]);
  const exactCount = voteConfig?.pickCount ?? null;
  const maxCount = exactCount ?? 5;
  const requiredCount = exactCount ?? Math.min(teams.length, 5);
  const isClosed = voteConfig?.status === "CLOSED";
  const resultsPublished = voteConfig ? voteConfig.resultsPublished : true;
  const publishedRows = teams
    .map((team) => ({ team, count: voteCounts[team.id]?.count ?? 0 }))
    .sort((a, b) => b.count - a.count || a.team.order - b.team.order);
  const ownTeamIds = new Set(
    ownPicks.map((pick) => pick.teamId).filter((teamId) => teams.some((team) => team.id === teamId)),
  );

  function toggle(teamId: string) {
    setError(null);
    setSelected((prev) => {
      if (prev.includes(teamId)) return prev.filter((id) => id !== teamId);
      if (prev.length >= maxCount) {
        setError(exactCount ? `정확히 ${exactCount}개 팀까지 선택할 수 있습니다.` : "최대 5개 팀까지 선택할 수 있습니다.");
        return prev;
      }
      return [...prev, teamId];
    });
  }

  async function submit() {
    if (loading) return;
    if (exactCount !== null && selected.length !== exactCount) {
      setError(`투표를 제출하려면 정확히 ${exactCount}개 팀을 선택하세요.`);
      return;
    }
    if (!selected.length) {
      setError("최소 한 팀 이상 선택하세요.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await onSubmit(selected.map((teamId) => ({ teamId })));
      setSelected([]);
    } catch (failure) {
      if ((failure as { kind?: unknown }).kind === "uncertain") return;
      const message = (failure as { message?: unknown }).message;
      setError(typeof message === "string" ? message : "투표 제출에 실패했습니다.");
    } finally {
      setLoading(false);
    }
  }

  if (!hasTicket) return <NeedTicket slug={slug} />;

  if (voteSubmitted) {
    const names = ownPicks
      .map((pick) => teams.find((entry) => entry.id === pick.teamId)?.name ?? null)
      .filter(Boolean);
    return (
      <section className={styles.voteSubmitted}>
        <p className={styles.voteSubmittedText}>투표가 접수되었습니다.</p>
        {names.length ? (
          <p className={styles.voteSubmittedNote}>내 선택 · {names.join(" · ")}</p>
        ) : (
          <p className={styles.voteSubmittedNote}>내 투표 기록은 저장되어 있습니다.</p>
        )}
        {isClosed ? <p className={styles.voteStateNote}>투표가 마감되었습니다.</p> : null}
        {resultsPublished ? <PublishedVoteResults rows={publishedRows} ownTeamIds={ownTeamIds} /> : null}
      </section>
    );
  }

  if (isClosed) {
    return (
      <section className={styles.voteWaiting}>
        <p className={styles.voteStateTitle}>투표가 마감되었습니다.</p>
        <p className={styles.voteStateNote}>결과가 공개되면 이 화면에 표시됩니다.</p>
        {resultsPublished ? <PublishedVoteResults rows={publishedRows} ownTeamIds={ownTeamIds} /> : null}
      </section>
    );
  }

  if (!teams.length) {
    return (
      <AttendeeStateMessage kind="empty" icon="vote" title="투표 대상 팀이 아직 등록되지 않았습니다." />
    );
  }

  if (exactCount !== null && teams.length < exactCount) {
    return (
      <section className={styles.voteWaiting}>
        <p className={styles.voteStateTitle}>투표 대상 팀을 준비 중입니다.</p>
        <p className={styles.voteStateNote}>운영자가 {exactCount}개 팀을 등록하면 투표할 수 있습니다.</p>
      </section>
    );
  }

  return (
    <section className={styles.votePanel}>
      <h2 className={styles.voteTitle}>
        {exactCount === null ? `최대 ${requiredCount}개 팀을 선택해주세요` : `정확히 ${exactCount}개 팀을 선택해주세요`}
      </h2>
      <div className={styles.teamGrid} role="group" aria-label="투표 대상 팀">
        {teams.map((team) => {
          const active = selected.includes(team.id);
          return (
            <article
              key={team.id}
              className={`${styles.teamCard} ${active ? styles.teamSelected : ""}`}
            >
              <button
                type="button"
                className={styles.teamPick}
                aria-pressed={active}
                aria-label={`${team.name} 선택`}
                onClick={() => toggle(team.id)}
                disabled={loading || pending}
              >
                <span className={styles.candidateAvatar} aria-hidden="true">
                  {team.name.charAt(0)}
                </span>
                <span className={styles.teamName}>{team.name}</span>
                <span className={`${styles.candidateCheck} ${active ? styles.candidateChecked : ""}`} aria-hidden="true" />
              </button>
            </article>
          );
        })}
      </div>
      <p className={styles.voteCount}>
        선택된 팀: {selected.length} / {exactCount === null ? `최대 ${maxCount}` : requiredCount}
      </p>
      {error ? <AttendeeStateMessage kind="error" title={error} className={styles.stateInline} /> : null}
      <button
        type="button"
        className={styles.submitButton}
        disabled={loading || pending || (exactCount !== null ? selected.length !== exactCount : !selected.length)}
        onClick={submit}
      >
        {loading ? "제출 중입니다" : "투표 제출"}
      </button>
      {resultsPublished ? <PublishedVoteResults rows={publishedRows} ownTeamIds={ownTeamIds} /> : null}
    </section>
  );
}

function PublishedVoteResults({ rows, ownTeamIds }: { rows: Array<{ team: Team; count: number }>; ownTeamIds?: ReadonlySet<string> }) {
  if (!rows.length) return null;
  return (
    <section className={styles.publishedVoteResults} aria-label="공개된 투표 현황">
      <h3>공개된 선택 현황</h3>
      <ul>
        {rows.map(({ team, count }) => {
          const isOwn = ownTeamIds?.has(team.id) === true;
          return (
            <li key={team.id} className={isOwn ? styles.publishedVoteOwnRow : undefined}>
              <span className={isOwn ? styles.publishedVoteOwnName : undefined}>
                {team.name}
                {isOwn ? <span className={styles.publishedVoteOwn}>내 선택</span> : null}
              </span>
              <strong>{count}표</strong>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

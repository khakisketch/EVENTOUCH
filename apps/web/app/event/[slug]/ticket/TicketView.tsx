"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import ProductLink from "../../../ui/ProductLink";
import ProductButton from "../../../ui/ProductButton";
import QRCode from "react-qr-code";
import { useScreenWakeLock } from "../../../../lib/use-screen-wake-lock";
import styles from "./ticket.module.css";
import { isRecoveryBlocked, useVerificationMode } from "../../../../lib/use-verification-mode";
import { usePublicOrganizerContact } from "../../../../lib/use-public-organizer-contact";
import { forgetRecoveredTicket, readRecoveredTicket } from "./recovered-ticket";
import EventBanner from "../EventBanner";
import EventFacts from "../EventFacts";
import AttendeeIcon from "../AttendeeIcons";
import AttendeeStateMessage from "../ui/AttendeeStateMessage";
import BottomAction from "../ui/BottomAction";
import { DEFAULT_ATTENDEE_THEME, type AttendeeTheme } from "../event-theme";
import { readPublicEventContext } from "../../../../lib/public-event-context";
import { publicRecoveryContact } from "../../../../lib/public-recovery-contact";
import ContactText from "../ui/ContactText";
import { noTicketHereNote, organizerContactLine, TICKET_BROWSER_NOTE } from "../attendee-guidance";
import type { SignupAvailability } from "../signup-availability";
import type { PublicEventContext as EventContext } from "../../../../lib/public-event-context";
import { allowSessionForTab, clearSessionForTab, clearTicketRejected, forgetApplied, getAllowedTicketForTab, isTicketRejected, markTicketRejected, rememberApplied, REJECTED_TICKET_BEARER, ticketStorageAvailable } from "../../../../lib/attendee-ticket-identity";
import { clearStoredTicket, readStoredTicket, storeTicket } from "../../../../lib/attendee-ticket-storage";
import { asRecord } from "../../../../lib/json-guards";

type TicketState =
  | { kind: "loading" }
  | { kind: "missing" }
  | { kind: "failed"; message: string; canRecover?: boolean }
  | {
      kind: "ready";
      ticket: string;
      name: string;
      company: string;
      status: string;
      paymentStatus: string;
      inside: boolean;
      everIn: boolean;
      // The public event stage is ENDED (same read as the rest of this state, so a re-check updates it).
      ended: boolean;
      // The event's re-entry rule; anything but an explicit yes sends the guest to the desk.
      allowReentry: boolean;
      eventName: string;
      eventDate: string;
      eventContext: EventContext;
      // The organizer's published contact, when the event shows one (venue guide).
      contact: string;
      application: Array<{ label: string; value: string }>;
      // True only on the navigation that follows a fresh registration: the
      // bearer and this flag arrive together and are cleaned together, so a
      // refresh or a shared link never replays the receipt.
      fresh: boolean;
      recovered: boolean;
    };

function entryLabel(state: {
  inside: boolean;
  everIn: boolean;
  ended: boolean;
  allowReentry: boolean;
  status: string;
  paymentStatus: string;
  ticket: string;
}): string {
  const usable =
    Boolean(state.ticket) &&
    state.status === "APPROVED" &&
    (state.paymentStatus === "FREE" || state.paymentStatus === "PAID");
  if (usable) {
    // After the event the state is a record, not a live presence.
    if (state.ended) return state.inside ? "입장 기록 있음" : state.everIn ? "퇴장 완료" : "참가 확정";
    if (state.inside) return "입장 중";
    if (state.everIn) return state.allowReentry ? "퇴장 · 재입장할 수 있어요" : "퇴장 · 재입장은 데스크에 문의하세요";
    return "참가 확정";
  }
  if (state.status === "PENDING") return "승인 대기";
  if (state.status === "WAITLIST") return "대기 명단";
  if (state.status === "CANCELLED") return "신청 취소";
  if (state.status === "APPROVED" && (state.paymentStatus === "FREE" || state.paymentStatus === "PAID")) return "티켓 확인 필요";
  if (state.status === "APPROVED") return "결제 확인 필요";
  return "상태 확인 필요";
}

const TICKET_READ_TIMEOUT_MS = 8000;
const RECEIPT_VISIBLE_MS = 6000;

type TicketResponse = {
  error?: unknown;
  event?: { name?: unknown; stage?: unknown; date?: unknown; start?: unknown; end?: unknown; features?: unknown } | null;
  participant?: Record<string, unknown> | null;
  workspace?: unknown;
};

async function readTicket(slug: string, bearer: string, controller: AbortController, allowSession = true) {
  const timeout = window.setTimeout(() => controller.abort(), TICKET_READ_TIMEOUT_MS);
  try {
    const res = await fetch(`/api/public/events/${encodeURIComponent(slug)}/ticket`, {
      cache: "no-store",
      credentials: allowSession ? "same-origin" : "omit",
      headers: bearer ? { authorization: `Bearer ${bearer}` } : undefined,
      signal: controller.signal,
    });
    const data = (await res.json().catch(() => null)) as TicketResponse | null;
    // A 404 header is already a definite verdict even if its body stalls.
    if (res.status !== 404 && controller.signal.aborted) throw controller.signal.reason;
    return { res, data };
  } finally {
    window.clearTimeout(timeout);
  }
}

// Only the public stage says the event is over: never the date or a closed intake.
function ticketEnded(event: TicketResponse["event"]): boolean {
  return typeof event?.stage === "string" && event.stage.toUpperCase() === "ENDED";
}

// 01012345678 → 010-1234-5678 (and 02/0xx landlines); anything else is shown as written.
function phoneDisplay(value: string): string {
  const digits = value.replace(/\D/g, "");
  if (digits.length !== value.trim().replace(/[\s-]/g, "").length) return value;
  if (/^02\d{7,8}$/.test(digits)) return digits.replace(/^(02)(\d{3,4})(\d{4})$/, "$1-$2-$3");
  if (/^0\d{9,10}$/.test(digits)) return digits.replace(/^(0\d{2})(\d{3,4})(\d{4})$/, "$1-$2-$3");
  return value;
}

// Only the authenticated participant and the currently published field
// definitions may contribute to this view. Never enumerate unknown answers.
function applicationRows(participant: Record<string, unknown>, workspace: unknown): Array<{ label: string; value: string }> {
  const rows: Array<{ label: string; value: string }> = [];
  for (const [key, label] of [["name", "이름"], ["company", "소속"], ["phone", "연락처"], ["email", "이메일"]] as const) {
    const value = participant[key];
    if (typeof value === "string" && value.trim()) rows.push({ label, value: key === "phone" ? phoneDisplay(value) : value });
  }
  const source = workspace && typeof workspace === "object" ? workspace as Record<string, unknown> : {};
  const answers = participant.answers && typeof participant.answers === "object" && !Array.isArray(participant.answers)
    ? participant.answers as Record<string, unknown> : {};
  if (Array.isArray(source.publishedFields)) for (const item of source.publishedFields) {
    if (!item || typeof item !== "object") continue;
    const field = item as Record<string, unknown>;
    if (typeof field.id !== "string" || typeof field.label !== "string" || !field.label.trim()) continue;
    if (!Object.hasOwn(answers, field.id)) continue;
    const answer = answers[field.id];
    const value = typeof answer === "string" ? answer : typeof answer === "boolean" ? (answer ? "예" : "아니요") : typeof answer === "number" && Number.isFinite(answer) ? String(answer) : Array.isArray(answer) ? answer.filter((v): v is string => typeof v === "string").join(", ") : "";
    if (value.trim()) rows.push({ label: field.label, value });
  }
  return rows;
}

// The receipt copy reads as a bold first sentence and the rest as the explanation.
function firstSentence(text: string): { head: string; rest: string } {
  const cut = text.indexOf(". ");
  return cut < 0 ? { head: text, rest: "" } : { head: text.slice(0, cut + 1), rest: text.slice(cut + 2) };
}

// The product takes no payment: the organizer confirms a fee, so the guest is sent to them.
function feeNote(contact: string): string {
  return `참가비는 주최 측에서 확인합니다. ${organizerContactLine(contact)}`;
}

// No text message is promised for a decision: it depends on the event.
const DECISION_NOTE = "결과는 이 화면에서 확인할 수 있습니다. 행사에 따라 안내 문자가 오지 않을 수 있으니 상태를 다시 확인해 주세요.";

// Once the event is over nothing is still to come: no approval, admission QR or new signup is promised.
// What is true stays (the recorded state, a payment the organizer still has to confirm) and the way out is the organizer.
function endedUnusableCopy(state: { status: string; paymentStatus?: string; ticket: string; contact: string }): { text: string; showRegister: boolean } | null {
  const fee = state.paymentStatus === "PENDING" ? " 참가비는 주최 측에서 확인합니다." : "";
  const ask = ` ${organizerContactLine(state.contact)}`;
  switch (state.status) {
    case "PENDING": return { text: `신청이 접수된 상태로 남아 있습니다.${fee}${ask}`, showRegister: false };
    case "WAITLIST": return { text: `대기 명단에 등록된 상태로 남아 있습니다.${fee}${ask}`, showRegister: false };
    case "CANCELLED": return { text: "신청이 취소된 상태입니다.", showRegister: false };
    case "APPROVED":
      return (state.paymentStatus === "FREE" || state.paymentStatus === "PAID") && !state.ticket
        ? { text: `티켓 QR을 확인할 수 없습니다.${ask}`, showRegister: false }
        : null;
    default: return null;
  }
}

function unusableCopy(state: { status: string; paymentStatus?: string; ticket: string; contact: string; ended?: boolean }): { text: string; showRegister: boolean } {
  if (state.ended) {
    const ended = endedUnusableCopy(state);
    if (ended) return ended;
  }
  // A submitted application must read as a receipt, never as a broken
  // ticket. Each state names what happens next.
  // The server marks payment PENDING even while approval is still pending,
  // so an approval-only promise would be false on a paid event: name both
  // gates when the payment flag is explicitly set. Records without the flag
  // keep the old wording.
  const paymentGate = state.paymentStatus === "PENDING";
  switch (state.status) {
    case "PENDING":
      return {
        text: paymentGate
          ? `신청이 접수되었습니다. 운영자 승인과 참가비 확인 후 상태를 다시 확인하면 입장 QR을 볼 수 있습니다. ${feeNote(state.contact)}`
          : "신청이 접수되었습니다. 운영자 승인 후 상태를 다시 확인하면 입장 QR을 볼 수 있습니다.",
        showRegister: false,
      };
    case "WAITLIST":
      return {
        text: paymentGate
          ? `대기 명단에 등록되어 있습니다. 자리가 나면 운영자가 확정할 수 있습니다. 확정과 참가비 확인이 끝나면 입장 QR을 볼 수 있습니다. ${feeNote(state.contact)}`
          : "대기 명단에 등록되어 있습니다. 자리가 나면 운영자가 확정할 수 있습니다.",
        showRegister: false,
      };
    case "CANCELLED":
      return { text: "신청이 취소된 상태입니다. 다시 참가하려면 새로 신청하세요.", showRegister: true };
    case "APPROVED":
      if ((state.paymentStatus === "FREE" || state.paymentStatus === "PAID") && !state.ticket) {
        return { text: "입장 QR을 확인할 수 없습니다. 상태를 다시 확인하고, 계속되면 행사 운영자에게 문의하세요.", showRegister: false };
      }
      if (state.paymentStatus === "PENDING") return { text: `참가 확정 전에 참가비 확인이 남았습니다. ${feeNote(state.contact)}`, showRegister: false };
      return { text: `참가비 확인 상태를 알 수 없습니다. 상태를 다시 확인해 주세요. ${feeNote(state.contact)}`, showRegister: false };
    default:
      return { text: "신청 상태를 확인할 수 없습니다. 상태를 다시 확인하고, 계속되면 행사 운영자에게 문의하세요.", showRegister: false };
  }
}

function rememberRejectedTicket(slug: string): void {
  markTicketRejected(slug);
}

export default function TicketView({ slug, initialTicket = "", mode = "ticket", theme = DEFAULT_ATTENDEE_THEME, embedded = false, openApplication = false, onOpenPlay, signup = null, docked = false, sample = false }: {
  slug: string;
  initialTicket?: string;
  /** Compatibility: "application" is the same ticket with the application details opened. */
  mode?: "ticket" | "application";
  theme?: AttendeeTheme;
  /** Inside the attendee home: the home header is the screen's h1, so the pass carries no second title. */
  embedded?: boolean;
  /** Opens the application details under the pass (?view=application). */
  openApplication?: boolean;
  onOpenPlay?: () => void;
  /** Inside the attendee home the bottom capsule leads on, so the ticket draws no 참여하기 bar of its own. */
  docked?: boolean;
  /** What a visitor without a ticket can do about applying; null when unknown (the apply link then stays). */
  signup?: SignupAvailability | null;
  /** The console preview: shows a made-up confirmed attendee on the event's published data. Nothing is read or written for a person. */
  sample?: boolean;
}) {
  const wantsApplication = openApplication || mode === "application";
  const applicationRef = useRef<HTMLDetailsElement>(null);
  // Inside the home the header already holds the screen's h1, so this view's own titles are second-level.
  const Heading = embedded ? "h2" : "h1";
  const [state, setState] = useState<TicketState>({ kind: "loading" });
  const [reloadTick, setReloadTick] = useState(0);
  // Keep the last confirmed receipt or QR visible while refreshing.
  const [rechecking, setRechecking] = useState(false);
  const [recheckError, setRecheckError] = useState<string | null>(null);
  const recheckRequestRef = useRef<AbortController | null>(null);
  const [storageAvailable, setStorageAvailable] = useState(true);
  // In-tab bearer memory: sessionStorage can refuse ticket keys (private or
  // restricted modes) while this tab still holds a valid ticket. The ref
  // carries the current bearer across status retries without persisting it
  // anywhere new: no persistent DOM store, no cookie, no URL. It is scoped to this
  // slug and cleared the moment the server definitively rejects the bearer.
  const ticketRef = useRef<{ slug: string; ticket: string }>({ slug: "", ticket: "" });
  // Retain a recovery handoff across a cancelled/restarted load without
  // letting an older ticketRef stand in for the newly verified person.
  const recoveryRef = useRef<{ slug: string; ticket: string }>({ slug: "", ticket: "" });
  const recoveryBlocked = isRecoveryBlocked(useVerificationMode());
  const organizerContact = usePublicOrganizerContact(slug, recoveryBlocked);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    async function load() {
      // A newer load owns the screen: invalidate in-flight manual
      // re-checks, clear their checking/error voice, and never let their
      // late responses write afterwards.
      recheckSeqRef.current += 1;
      setRechecking(false);
      setRecheckError(null);
      // A new slug never inherits another event's bearer.
      if (ticketRef.current.slug !== slug) ticketRef.current = { slug, ticket: "" };
      if (recoveryRef.current.slug !== slug) recoveryRef.current = { slug, ticket: "" };
      if (sample) {
        try {
          const res = await fetch(`/api/public/events/${encodeURIComponent(slug)}`, { cache: "no-store", signal: controller.signal });
          const data = (await res.json().catch(() => null)) as TicketResponse | null;
          if (cancelled) return;
          if (!res.ok || !data?.event) { setState({ kind: "failed", message: "미리보기를 불러오지 못했습니다." }); return; }
          setState({
            kind: "ready",
            ticket: "PREVIEW-SAMPLE",
            name: "홍길동",
            company: "예시 소속",
            status: "APPROVED",
            paymentStatus: "FREE",
            inside: false,
            everIn: false,
            ended: false,
            allowReentry: true,
            eventName: String(data.event?.name ?? ""),
            eventDate: String(data.event?.date ?? ""),
            eventContext: readPublicEventContext(data.event, data.workspace),
            contact: publicRecoveryContact(data.workspace, data.event?.features),
            application: [{ label: "이름", value: "홍길동" }, { label: "연락처", value: "010-0000-0000" }],
            fresh: false,
            recovered: false,
          });
        } catch { if (!cancelled) setState({ kind: "failed", message: "미리보기를 불러오지 못했습니다." }); }
        return;
      }
      const query = new URLSearchParams(window.location.search);
      const storageUsable = ticketStorageAvailable(slug);
      setStorageAvailable(storageUsable);
      const fromLink = query.get("ticket") || "";
      const recoveryMode = query.get("recovered");
      const fromRecovery = recoveryMode === "stored" || recoveryMode === "memory"
        ? readRecoveredTicket(slug) || recoveryRef.current.ticket || (recoveryMode === "stored" ? readStoredTicket(slug) : "")
        : "";
      const hasRecovery = recoveryMode === "stored" || recoveryMode === "memory";
      if (hasRecovery && fromRecovery) recoveryRef.current = { slug, ticket: fromRecovery };
      // Recovery is an explicit request to open the session's attendee,
      // even if this tab still contains a different participant's bearer.
      const preferSession = !fromLink && query.get("session") === "1";
      const rejected = !fromLink && !hasRecovery && !preferSession &&
        (query.get("ticket-error") === "1" || isTicketRejected(slug));
      // A fresh registration arrives with registered=1 on the same
      // navigation as the bearer; it reads as a completion receipt once.
      const justRegistered = query.get("registered") === "1" && Boolean(fromLink);
      // Consume the bearer once: it must not linger in history or a shared
      // link. The tab keeps it in sessionStorage when available, otherwise
      // in this tab's memory only. A venue refresh or a dropped connection
      // restores from sessionStorage (or the verified session); when both
      // are unavailable a full reload loses the ticket and this screen
      // falls back to the missing state with the recovery guidance below.
      // No offline persistence is added: the bearer never outlives the tab.
      if (fromLink) {
        clearSessionForTab(slug);
        clearTicketRejected(slug);
        setStorageAvailable(storeTicket(slug, fromLink));
        ticketRef.current = { slug, ticket: fromLink };
      }
      query.delete("ticket");
      query.delete("registered");
      if (fromLink || hasRecovery || preferSession) query.delete("ticket-error");
      if (!preferSession) query.delete("session");
      const cleaned = `${window.location.pathname}${query.toString() ? `?${query.toString()}` : ""}${window.location.hash}`;
      window.history.replaceState(null, "", cleaned);
      // Explicit recovery must never fall through to an older tab bearer or
      // the browser's shared session if its per-tab handoff has disappeared.
      const ticket = rejected ? REJECTED_TICKET_BEARER : hasRecovery ? fromRecovery : preferSession ? "" : fromLink || ticketRef.current.ticket || initialTicket || getAllowedTicketForTab(slug) || (storageUsable ? readStoredTicket(slug) : "");
      if (hasRecovery && !ticket) {
        if (!cancelled) setState({ kind: "failed", message: "인증한 티켓을 이 탭에서 확인하지 못했습니다. 연락처를 다시 인증하세요.", canRecover: true });
        return;
      }
      try {
        const { res, data } = await readTicket(slug, ticket, controller, preferSession || Boolean(ticket) || storageUsable);
        if (!res.ok || !data?.participant) {
          // The server says this link is not usable; stop replaying it.
          // Without any credential (fresh tab, cleared storage) this is the
          // normal "come back" state, not an error. Late responses from a
          // superseded load must not clobber the current tab's bearer or
          // storage: only the mounted load owns those writes.
          if (res.status === 404 && ticket && !cancelled) {
            if (!(hasRecovery && recoveryMode === "memory")) clearStoredTicket(slug);
            ticketRef.current = { slug, ticket: "" };
            rememberRejectedTicket(slug);
          }
          if (!cancelled) {
            if (!ticket && (res.status === 401 || res.status === 404)) {
              // Nothing opens here any more: the next visit leads with the application again.
              forgetApplied(slug);
              setState({ kind: "missing" });
            }
            else {
              setState({
                kind: "failed",
                message:
                  typeof data?.error === "string"
                    ? data.error
                    : "티켓을 확인할 수 없습니다. 신청 연락처 인증으로 다시 연결하세요.",
                canRecover: res.status === 404,
              });
            }
          }
          return;
        }
        const participant = data.participant;
        const text = (value: unknown): string =>
          typeof value === "string" ? value : "";
        // Session restores carry the token inside the payload; keep it in
        // tab memory (ref, plus sessionStorage when available), exactly
        // like the link-consumed bearer.
        const resolvedTicket = ticket || text(participant.ticket);
        if (!cancelled) {
          clearTicketRejected(slug);
          if (resolvedTicket) {
            ticketRef.current = { slug, ticket: resolvedTicket };
            const stored = storeTicket(slug, resolvedTicket);
            rememberApplied(slug);
            setStorageAvailable(stored && storageUsable);
            // The verified identity replaces an earlier in-memory ticket,
            // even if storage became available during recovery. If the
            // write fails, retain only the newly verified ticket in memory.
            if (stored && storageUsable) clearSessionForTab(slug);
            else allowSessionForTab(slug, resolvedTicket);
            if (!fromLink && (preferSession || (hasRecovery && stored))) {
              if (hasRecovery && stored) forgetRecoveredTicket(slug);
              query.delete("session");
              query.delete("recovered");
              const destination = `${window.location.pathname}${query.toString() ? `?${query.toString()}` : ""}${window.location.hash}`;
              window.history.replaceState(null, "", destination);
            }
          }
          // A session may return a status-only record with no ticket. Do
          // not let the next reload silently select a different session.
          if (!resolvedTicket && !ticket) rememberRejectedTicket(slug);
          setState({
            kind: "ready",
            ticket: resolvedTicket,
            name: text(participant.name),
            company: text(participant.company),
            status: text(participant.status),
            paymentStatus: text(participant.paymentStatus),
            inside: participant.inside === true,
            everIn: participant.everIn === true,
            ended: ticketEnded(data.event),
            allowReentry: asRecord(data.workspace)?.allowReentry === true,
            eventName: text(data.event?.name),
            eventDate: text(data.event?.date),
            eventContext: readPublicEventContext(data.event, data.workspace),
            contact: publicRecoveryContact(data.workspace, data.event?.features),
            application: applicationRows(participant, data.workspace),
            fresh: justRegistered,
            recovered: preferSession || hasRecovery,
          });
        }
      } catch {
        if (!cancelled) {
          setState({
            kind: "failed",
            message: controller.signal.aborted
              ? "티켓 응답이 지연되고 있습니다. 다시 시도하세요."
              : "연결하지 못했습니다. 다시 시도하세요.",
          });
        }
      }
    }
    load();
    return () => {
      cancelled = true;
      controller.abort();
      // An unmounted screen must not receive the manual re-check's late
      // writes either (state, bearer, or storage).
      recheckSeqRef.current += 1;
      recheckRequestRef.current?.abort();
    };
  }, [slug, reloadTick, initialTicket, sample]);

  const usable = state.kind === "ready" && Boolean(state.ticket) && state.status === "APPROVED" &&
    (state.paymentStatus === "FREE" || state.paymentStatus === "PAID");
  const showingQr = usable;
  // Left, and the event does not let them back in on their own: not a "good" state.
  const reentryAtDesk = state.kind === "ready" && usable && !state.ended && !state.inside && state.everIn && !state.allowReentry;
  const awaitingDecision = state.kind === "ready" && ["PENDING", "WAITLIST"].includes(state.status);
  // The attendee holds this screen up at the desk: do not let it dim there.
  useScreenWakeLock(showingQr);
  const recheckSeqRef = useRef(0);
  const liveSlugRef = useRef(slug);
  liveSlugRef.current = slug;
  const recheckTicket = useCallback(async () => {
    if (recheckRequestRef.current || state.kind !== "ready" || sample) return;
    const requestSlug = slug;
    const bearer = ticketRef.current.ticket || state.ticket;
    const seq = ++recheckSeqRef.current;
    const live = () => recheckSeqRef.current === seq && liveSlugRef.current === requestSlug;
    const controller = new AbortController();
    recheckRequestRef.current = controller;
    const retryMessage = showingQr && !state.ended
      ? "최신 상태를 확인하지 못했습니다. 이 QR의 입장 가능 여부는 확정되지 않았습니다. 다시 시도하세요."
      : "최신 상태를 확인하지 못했습니다. 마지막으로 확인한 신청 정보입니다. 다시 시도하세요.";
    setRechecking(true);
    setRecheckError(null);
    try {
      const { res, data } = await readTicket(requestSlug, bearer, controller);
      // A newer slug or a superseding load owns the screen now: drop this
      // late response instead of writing another event's state or bearer.
      if (!live()) return;
      if (!res.ok || !data?.participant) {
        if (res.status === 404 && bearer) {
          clearStoredTicket(requestSlug);
          if (ticketRef.current.slug === requestSlug) ticketRef.current = { slug: requestSlug, ticket: "" };
          rememberRejectedTicket(requestSlug);
        }
        if (res.status === 404) {
          setState({
            kind: "failed",
            message:
              typeof data?.error === "string"
                ? data.error
                : "티켓을 확인할 수 없습니다.",
            canRecover: true,
          });
        } else {
          setRecheckError(retryMessage);
        }
        return;
      }
      const participant = data.participant;
      const text = (value: unknown): string =>
        typeof value === "string" ? value : "";
      const resolvedTicket = bearer || text(participant.ticket);
      if (!live()) return;
      if (resolvedTicket) {
        ticketRef.current = { slug: requestSlug, ticket: resolvedTicket };
        setStorageAvailable(storeTicket(requestSlug, resolvedTicket));
      }
      setState({
        kind: "ready",
        ticket: resolvedTicket,
        name: text(participant.name),
        company: text(participant.company),
        status: text(participant.status),
        paymentStatus: text(participant.paymentStatus),
        inside: participant.inside === true,
        everIn: participant.everIn === true,
        ended: ticketEnded(data.event),
        allowReentry: asRecord(data.workspace)?.allowReentry === true,
        eventName: text(data.event?.name),
        eventDate: text(data.event?.date),
        eventContext: readPublicEventContext(data.event, data.workspace),
        contact: publicRecoveryContact(data.workspace, data.event?.features),
        application: applicationRows(participant, data.workspace),
        fresh: false,
        recovered: false,
      });
    } catch {
      if (!live()) return;
      setRecheckError(retryMessage);
    } finally {
      if (recheckRequestRef.current === controller) recheckRequestRef.current = null;
      if (live()) setRechecking(false);
    }
  }, [showingQr, slug, state, sample]);

  useEffect(() => {
    if (state.kind !== "ready") return;
    const recheckVisibleTicket = () => {
      if (document.visibilityState === "visible") void recheckTicket();
    };
    const recheckRestoredTicket = (event: PageTransitionEvent) => {
      if (event.persisted) recheckVisibleTicket();
    };
    document.addEventListener("visibilitychange", recheckVisibleTicket);
    window.addEventListener("pageshow", recheckRestoredTicket);
    return () => {
      document.removeEventListener("visibilitychange", recheckVisibleTicket);
      window.removeEventListener("pageshow", recheckRestoredTicket);
    };
  }, [recheckTicket, state.kind]);

  // The completion receipt is a toast: after a few seconds it folds away so it stops
  // pushing the QR down on a small phone. (attendee screens review, 2026-11-24)
  const freshReceipt = state.kind === "ready" && state.fresh;
  const [receiptFolded, setReceiptFolded] = useState(false);
  useEffect(() => {
    if (!freshReceipt) return;
    setReceiptFolded(false);
    const timer = window.setTimeout(() => setReceiptFolded(true), RECEIPT_VISIBLE_MS);
    return () => window.clearTimeout(timer);
  }, [freshReceipt]);

  const applicationReady = state.kind === "ready";
  useEffect(() => {
    if (!wantsApplication || !applicationReady) return;
    // Focus stays where the home put it (the back button): this only brings the opened section into view.
    applicationRef.current?.scrollIntoView({ block: "start" });
  }, [wantsApplication, applicationReady]);

  if (state.kind === "loading") {
    return <div className={`ticket-state ${styles.passMessage}`}>
      <AttendeeStateMessage kind="info" icon="clock" title="티켓을 확인하고 있습니다.">
        확인이 오래 걸리면 인터넷 연결을 확인해 주세요.
      </AttendeeStateMessage>
      {/* Native reload still works if hydration fails; once hydrated, retry
          in place so a memory-only bearer survives without entering markup. */}
      <a className={styles.ticketLoadingRetry} href="" onClick={(event) => {
        event.preventDefault();
        setReloadTick((value) => value + 1);
      }}>다시 불러오기</a>
    </div>;
  }
  // The next step of a message screen: the first action is the strong one fixed
  // to the bottom, the second sits beside it, any more stay as quiet links.
  type StateAction = { label: string; href?: string; onClick?: () => void };
  const stateActions = (actions: StateAction[]) => (
    <>
      {actions.slice(2).length ? (
        <p className={styles.ticketMessageActions}>
          {actions.slice(2).map((action) => (
            <ProductLink key={action.label} variant="ghost" href={action.href ?? "#"} onClick={action.onClick}>{action.label}</ProductLink>
          ))}
        </p>
      ) : null}
      <BottomAction label="다음 행동" primary={actions[0]} secondary={actions[1]} />
    </>
  );
  if (state.kind === "missing") {
    const ticketBase = `/event/${encodeURIComponent(slug)}`;
    const actions: StateAction[] = [];
    // "처음 신청하기" only while the intake really takes applications; a closed intake says why instead.
    const canApply = !signup || signup.kind === "open";
    if (recoveryBlocked) {
      if (canApply) actions.push({ label: "처음 신청하기", href: `${ticketBase}/register` });
      actions.push({ label: "행사 안내 보기", href: ticketBase });
    } else {
      actions.push({ label: "연락처 인증으로 티켓 다시 찾기", href: `${ticketBase}/ticket/recover` });
      if (canApply) actions.push({ label: "처음 신청하기", href: `${ticketBase}/register` });
    }
    return (
      <section className={`${styles.ticketCard} ${styles.ticketMessage} ${styles.passMessage}`}>
        <span className={styles.messageIcon} data-tone="wait"><AttendeeIcon name="ticket" size={26} /></span>
        {/* Same state, same words as the home entries: the attendee has no
            ticket here, and the way forward is the same everywhere. */}
        <Heading>티켓이 확인되지 않습니다</Heading>
        <AttendeeStateMessage kind="info" icon="ticket" className={styles.messageInline} title={!storageAvailable ? "이 화면에서 티켓이 확인되지 않습니다." : "이 브라우저에서 티켓을 찾지 못했습니다."}>
          {!storageAvailable ? null : recoveryBlocked
            ? <ContactText>{noTicketHereNote(organizerContact)}</ContactText>
            : "신청할 때 쓴 연락처를 인증하면 다시 열 수 있습니다."}
          {signup && signup.kind !== "open" ? ` ${signup.title}` : ""}
        </AttendeeStateMessage>
        {!storageAvailable ? <p className={styles.ticketIdentityNotice}>브라우저 저장소를 사용할 수 없어 자동으로 티켓을 불러오지 않았습니다. 확인하면 이 브라우저에서 마지막으로 인증한 참가자의 티켓이 열립니다.</p> : null}
        {/* A plain link on purpose: the document reloads with ?session=1 so the ticket is read again from the verified session. */}
        {!storageAvailable ? <p className={styles.ticketMessageActions}><a className={styles.sessionCheck} href={`${ticketBase}/ticket?session=1`}>이 브라우저에서 인증된 티켓 확인</a></p> : null}
        {stateActions(actions)}
      </section>
    );
  }
  if (state.kind === "failed") {
    // A 404 ticket with no SMS route behind it cannot be reconnected: the
    // recover screen would only repeat that verdict, so it steps aside for
    // device + operator guidance.
    const showRecover = state.canRecover && !recoveryBlocked;
    const actions: StateAction[] = [];
    if (showRecover) actions.push({ label: "연락처 인증으로 티켓 다시 찾기", href: `/event/${encodeURIComponent(slug)}/ticket/recover` });
    if (!state.canRecover) actions.push({ label: "다시 시도", onClick: () => { setState({ kind: "loading" }); setReloadTick((tick) => tick + 1); } });
    actions.push({ label: "행사 안내로", href: `/event/${encodeURIComponent(slug)}` });
    return (
      <section className={`${styles.ticketCard} ${styles.ticketMessage} ${styles.passMessage}`}>
        <span className={styles.messageIcon} data-tone="bad"><AttendeeIcon name="info" size={26} /></span>
        <Heading>티켓을 사용할 수 없습니다</Heading>
        <AttendeeStateMessage kind="error" className={styles.messageInline} title={state.message}>
          {state.canRecover
            ? `새 티켓 안내 링크를 확인하세요. ${recoveryBlocked
              ? `새 티켓을 받지 못했다면 행사 주최 측${organizerContact ? `(${organizerContact})` : ""}에 문의하세요.`
              : "링크가 없다면 신청 연락처를 인증해 티켓을 다시 찾을 수 있습니다."}`
            : null}
        </AttendeeStateMessage>
        {stateActions(actions)}
      </section>
    );
  }
  // The status re-check is the pass's utility action: the strong one when there is no QR yet
  // (and in the application view), the quiet one beside "참여 콘텐츠 보기" once the QR is in hand.
  const recheckAction = {
    label: rechecking ? "확인 중입니다" : "상태 다시 확인",
    onClick: () => void recheckTicket(),
    disabled: rechecking,
  };
  const recheckFeedback = (
    <>
      {rechecking ? (
        <AttendeeStateMessage kind="info" icon="refresh" className={styles.ticketRecovery}
          title={showingQr ? "최신 상태를 확인하고 있습니다." : "최신 신청 상태를 확인하고 있습니다."}>
          {showingQr && !state.ended ? "확인이 끝날 때까지 이 QR의 입장 가능 여부는 확정되지 않습니다." : null}
        </AttendeeStateMessage>
      ) : null}
      {recheckError ? <AttendeeStateMessage kind="error" className={styles.ticketRecheckError} title={recheckError} /> : null}
    </>
  );
  const statusUnconfirmed = showingQr && (rechecking || Boolean(recheckError));
  const tone = usable && !statusUnconfirmed && !reentryAtDesk
    ? (state.inside ? "in" : "good")
    : state.status === "CANCELLED" ? "bad" : "wait";
  const facts = (
    <div className={styles.ticketEvent}>
      <EventFacts slug={slug} context={state.eventContext} fallbackDate={state.eventDate} />
    </div>
  );
  // The application details live under the pass (one "mobile ticket" entry), folded so they never push the QR down.
  const applicationDetails = (
    <details className={styles.applicationDetails} ref={applicationRef} open={wantsApplication || undefined}>
      <summary data-disclosure-indicator="">내 신청 정보</summary>
      <p className={styles.applicationNote}>신청한 정보를 확인할 수 있습니다. 변경이 필요하면 <ContactText>{organizerContactLine(state.contact, "행사 운영자에게 문의하세요.")}</ContactText></p>
      {state.application.length ? <dl className={styles.applicationList}>
        {state.application.map((row, index) => <div key={`${row.label}-${index}`}><dt>{row.label}</dt><dd>{row.value}</dd></div>)}
      </dl> : <p className={styles.applicationNote}>표시할 신청 정보가 없습니다.</p>}
    </details>
  );
  // The one place that explains where the ticket opens again (every other screen points here).
  // True boundary: the browser that registered, not the tab (see attendee-guidance.ts).
  const recoveryNote = state.ticket ? !storageAvailable ? (
    <p className={styles.ticketRecovery}>이 브라우저에서 티켓 보관이 차단되어 있습니다. 이 화면을 벗어나거나 새로고침하면 티켓을 다시 확인해야 할 수 있습니다. {state.ended ? "" : "입장 QR 화면을 캡처해 두세요. "}<ContactText>{organizerContactLine(state.contact)}</ContactText></p>
  ) : recoveryBlocked ? (
    <p className={styles.ticketRecovery}>{state.ended ? "이 브라우저에서는 티켓을 다시 열 수 있습니다. 다른 기기나 시크릿 창에서는 열리지 않습니다." : TICKET_BROWSER_NOTE} <ContactText>{organizerContactLine(state.contact)}</ContactText></p>
  ) : (
    <p className={styles.ticketRecovery}>
      이 브라우저에서는 티켓을 다시 열 수 있습니다. 다른 기기나 시크릿 창에서는{" "}
      <ProductLink className={styles.inlineLink} href={`/event/${encodeURIComponent(slug)}/ticket/recover`}>연락처 인증으로 다시 연결</ProductLink>
      {state.ended ? "할 수 있습니다." : "하거나 입장 QR 화면을 캡처해 두세요."}
    </p>
  ) : null;
  return (
    <div className={styles.ticketStack}>
      {state.recovered ? <p className={styles.ticketSuccess} role="status">연결된 티켓입니다. 참가자 이름이 맞는지 확인하세요.</p> : null}
      {/* Fresh registration lands here directly: the receipt is this banner,
          not a separate screen, and it shows exactly once per signup. It
          must not claim admission before the QR exists: a pending or unpaid
          application gets a receipt, only a usable ticket gets the entry claim. */}
      {state.fresh ? (
        usable ? (
          <p className={styles.ticketSuccess} role="status" data-folded={receiptFolded || undefined} aria-hidden={receiptFolded || undefined}>신청이 완료되었습니다. 이 화면이 입장권입니다.</p>
        ) : (
          <p className={styles.ticketSuccess} role="status" data-folded={receiptFolded || undefined} aria-hidden={receiptFolded || undefined}>신청이 접수되었습니다. 아래에서 진행 상태를 확인하세요.</p>
        )
      ) : null}
      <section className={`${styles.ticketCard} ${styles.pass}`}>
        {/* The pass: the event's own banner first, then the band that carries
            the state and the name read at a glance. */}
        {/* Reopened 2026-11-20: the strip is always the short one, so the whole QR stays above the fixed bottom bar on a 390x844 phone. */}
        <EventBanner theme={theme} title={state.eventName} kicker={embedded ? undefined : <h1>모바일 티켓</h1>} compact />
        {state.ended ? <p className={styles.ticketEnded} role="status">행사가 종료되었습니다.</p> : null}
        <header className={styles.ticketBand} data-tone={tone} data-compact={!usable || undefined}>
          <p className={styles.ticketEntryState} aria-live="polite" data-tone={tone}>
            {statusUnconfirmed ? rechecking ? "상태 확인 중" : "상태 확인 필요" : entryLabel(state)}
          </p>
          {/* Two lines at most so a long name never pushes the QR down; the whole name stays in the text and the tooltip. */}
          <h2 className={styles.ticketAttendeeName} title={state.name}>{state.name}</h2>
          {state.company ? <p className={styles.ticketCompany}>{state.company}</p> : null}
        </header>
        {usable ? (
          <>
            <div className={styles.ticketQrWrapper}>
              <span className={styles.tear} aria-hidden="true"><i /><i /></span>
              {recheckFeedback}
              <div className={styles.ticketQr} role="img" aria-label={state.ended ? `${state.name}님의 행사 티켓 QR` : `${state.name}님의 행사 입장 및 퇴장용 QR`}>
                <QRCode value={state.ticket} size={220} />
              </div>
              <p className={styles.ticketInstruction}>{state.ended
                ? statusUnconfirmed
                  ? rechecking ? null : "최신 상태를 다시 확인해 주세요."
                  : state.inside ? "퇴장 기록이 남아 있지 않습니다. 확인이 필요하면 행사 운영자에게 문의하세요." : "신청 정보는 아래에서 확인할 수 있습니다."
                : statusUnconfirmed
                  ? "입장 가능 여부는 현장 데스크에서 확인할 수 있습니다."
                  : "입장할 때 이 QR을 보여 주세요. 퇴장할 때도 같은 QR을 사용합니다."}</p>
              {!state.ended ? <p className={styles.ticketBrightness}><AttendeeIcon name="sun" size={16} />화면을 밝게 하면 더 잘 읽혀요</p> : null}
            </div>
            {facts}
            {applicationDetails}
            {/* The recheck is a quiet utility in the page. The next step once the QR is in hand is the
                event's content, alone in the bottom bar: a second button there would be taller than the
                room under the QR and cover its lower edge on a 390x844 phone. */}
            <p className={styles.ticketMessageActions}>
              {/* Reopened 2026-11-24: a quiet text link read as a caption; checking the state is an action people look for at the door. */}
              <ProductButton type="button" variant="secondary" disabled={rechecking} onClick={() => void recheckTicket()}>
                {rechecking ? "확인 중입니다" : "상태 다시 확인"}
              </ProductButton>
            </p>
            {docked ? null : <BottomAction label="다음 행동" primary={onOpenPlay ? { label: "참여하기", onClick: onOpenPlay } : { label: "참여하기", href: `/event/${encodeURIComponent(slug)}/home?view=play` }} />}
          </>
        ) : (
          <>
            <div className={styles.ticketPending}>
              <AttendeeStateMessage kind={state.status === "CANCELLED" ? "error" : "info"} icon="info" title={firstSentence(unusableCopy(state).text).head}>
                {firstSentence(unusableCopy(state).text).rest || null}
              </AttendeeStateMessage>
              {awaitingDecision && !state.ended ? <p className={styles.ticketDecisionNote}>{DECISION_NOTE}</p> : null}
              {recheckFeedback}
              <BottomAction label="다음 행동" primary={recheckAction} />
              {unusableCopy(state).showRegister ? (
                // The same rule as a first application: only while the intake takes applications; a closed one says why.
                !signup || signup.kind === "open" ? (
                  <p className={styles.ticketMessageActions}>
                    <ProductLink className={styles.buttonSecondary} href={`/event/${encodeURIComponent(slug)}/register`}>다시 신청하기</ProductLink>
                  </p>
                ) : <p className={styles.ticketDecisionNote}>{signup.title}</p>
              ) : null}
            </div>
            {facts}
            {applicationDetails}
          </>
        )}
        {recoveryNote}
      </section>
    </div>
  );
}

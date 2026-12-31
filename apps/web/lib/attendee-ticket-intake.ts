// The tab/URL/storage steps that 참가자 홈 and 참여하기 both run around reading
// the attendee's ticket. Moved here unchanged so the two screens cannot drift:
// each statement below is the one both screens used to carry as a copy.
//
// ticket/TicketView.tsx deliberately does NOT use this. It owns recovery
// (`recovered=`), `registered=` and `initialTicket`, and ranks the bearer
// differently (its tab ref before the tab's allowed session), so it is a
// different contract, not a third copy.
import {
  allowSessionForTab,
  clearSessionForTab,
  clearTicketRejected,
  getAllowedTicketForTab,
  isTicketRejected,
  markTicketRejected,
  REJECTED_TICKET_BEARER,
  ticketStorageAvailable,
} from "./attendee-ticket-identity";
import { clearStoredTicket, readStoredTicket, storeTicket } from "./attendee-ticket-storage";

export type TicketIntake = {
  /** The bearer to send: "" means "no ticket, maybe the verified session". */
  ticket: string;
  /** The server may answer from the browser's verified session (`?session=1`). */
  allowSession: boolean;
  storageUsable: boolean;
};

/**
 * Read this tab's ticket intent from the URL and tab state. A ticket carried by
 * the link is consumed once: kept in the tab, then removed from the address so
 * it does not linger in history or a shared link. `currentTicket` is the
 * screen's own in-memory ticket (its ref) and ranks after the tab's allowed
 * session, exactly as before.
 */
export function consumeTicketIntake(slug: string, currentTicket: string): TicketIntake {
  const query = new URLSearchParams(window.location.search);
  const fromLink = query.get("ticket") || "";
  // Consume a linked bearer once, exactly like the ticket screen: it
  // must not linger in history. Tab-kept afterwards.
  const explicitSession = !fromLink && query.get("session") === "1";
  const rejected = !fromLink && !explicitSession && (query.get("ticket-error") === "1" || isTicketRejected(slug));
  if (fromLink) { clearSessionForTab(slug); clearTicketRejected(slug); storeTicket(slug, fromLink); }
  if (fromLink) {
    query.delete("ticket");
    query.delete("ticket-error");
    query.delete("session");
    const cleaned = `${window.location.pathname}${query.toString() ? `?${query.toString()}` : ""}${window.location.hash}`;
    window.history.replaceState(null, "", cleaned);
  }
  const storageUsable = ticketStorageAvailable(slug);
  const ticket = rejected ? REJECTED_TICKET_BEARER : explicitSession ? "" : fromLink || getAllowedTicketForTab(slug) || currentTicket || (storageUsable ? readStoredTicket(slug) : "");
  const allowSession = !rejected && explicitSession;
  return { ticket, allowSession, storageUsable };
}

/** Ask the server who this ticket (or verified session) is. The caller reads `res.status` and `data`. */
export async function fetchAttendeeTicket<T>(
  slug: string,
  { ticket, allowSession, storageUsable, signal }: TicketIntake & { signal: AbortSignal },
): Promise<{ res: Response; data: T | null }> {
  const res = await fetch(`/api/public/events/${encodeURIComponent(slug)}/ticket`, {
    ...(ticket ? { headers: { authorization: `Bearer ${ticket}` } } : {}),
    credentials: ticket || storageUsable || allowSession ? "same-origin" : "omit",
    cache: "no-store",
    signal,
  });
  const data = (await res.json().catch(() => null)) as T | null;
  return { res, data };
}

/** 이 탭에 있는 내 티켓. 없거나 거절된 티켓이면 빈 글자다. 저장된 것을 바꾸지 않는다. */
export function tabTicket(slug: string): string {
  return isTicketRejected(slug) ? "" : getAllowedTicketForTab(slug) || readStoredTicket(slug);
}

/** 화면이 티켓을 받아들이는 일과 따로, 본인의 것(경품, 투표, 룰렛 결과)만 한 번 읽는다. */
export function readTabTicket<T>(slug: string, ticket: string, signal: AbortSignal) {
  return fetchAttendeeTicket<T>(slug, { ticket, allowSession: false, storageUsable: ticketStorageAvailable(slug), signal });
}

/**
 * The server answered 404 for a ticket we sent: stop replaying it on the next
 * load. A dropped connection must NOT call this (it keeps the stored bearer
 * for the retry). The caller also clears its own in-memory ticket.
 */
export function forgetRefusedTicket(slug: string): void {
  markTicketRejected(slug);
  clearStoredTicket(slug);
}

/**
 * The server accepted the read. Keep the verified ticket in this tab (storage
 * when it works, otherwise tab memory only), drop a stale rejection marker,
 * and tidy the address after a session read. With no ticket at all the visit
 * is marked rejected so a reload does not silently pick another session.
 * The caller sets its own in-memory ticket from `resolvedTicket`.
 */
export function settleVerifiedTicket(
  slug: string,
  { ticket, resolvedTicket, allowSession, storageUsable }: { ticket: string; resolvedTicket: string; allowSession: boolean; storageUsable: boolean },
): void {
  if (!ticket && allowSession) {
    const current = new URLSearchParams(window.location.search);
    current.delete("ticket-error"); current.delete("session");
    window.history.replaceState(null, "", `${window.location.pathname}${current.toString() ? `?${current.toString()}` : ""}${window.location.hash}`);
  }
  if (resolvedTicket) {
    clearTicketRejected(slug);
    const stored = storeTicket(slug, resolvedTicket);
    if (stored && storageUsable) clearSessionForTab(slug);
    else allowSessionForTab(slug, resolvedTicket);
  }
  if (!resolvedTicket && !ticket) markTicketRejected(slug);
}

import { readStoredTicket } from './attendee-ticket-storage';

// A rejected ticket must not silently become another attendee's shared
// browser session after a reload or navigation. This marker contains no
// ticket, participant information, or other credential.
const REJECTED_PREFIX = 'eventouch.ticket-rejected.';
// "This browser signed up for this event": a plain flag kept on the device so a
// returning attendee in a new tab sees 내 티켓 열기 first. It is only a hint for
// which button leads; the ticket page still verifies the session when opened.
// It holds no ticket, contact, or name.
const APPLIED_PREFIX = 'eventouch.applied.';
// Keep the explicitly selected ticket only in the current tab's document
// memory if storage cannot retain it. Never follow a mutable shared cookie
// on subsequent routes: another tab may have switched its participant.
const allowedSessions = new Map<string, string>();
export function allowSessionForTab(slug: string, ticket: string): void { if (ticket) allowedSessions.set(slug, ticket); }
export function getAllowedTicketForTab(slug: string): string { return allowedSessions.get(slug) || ''; }
export function clearSessionForTab(slug: string): void { allowedSessions.delete(slug); }

export function rememberApplied(slug: string): void {
  try { window.localStorage.setItem(APPLIED_PREFIX + slug, '1'); } catch { /* restricted storage */ }
}

export function forgetApplied(slug: string): void {
  try { window.localStorage.removeItem(APPLIED_PREFIX + slug); } catch { /* restricted storage */ }
}

function hasAppliedMark(slug: string): boolean {
  try { return window.localStorage.getItem(APPLIED_PREFIX + slug) === '1'; } catch { return false; }
}

export function markTicketRejected(slug: string): void {
  clearSessionForTab(slug);
  forgetApplied(slug);
  try { window.sessionStorage.setItem(REJECTED_PREFIX + slug, '1'); } catch { /* restricted storage */ }
  const query = new URLSearchParams(window.location.search);
  query.delete('session');
  query.set('ticket-error', '1');
  window.history.replaceState(null, '', `${window.location.pathname}?${query.toString()}${window.location.hash}`);
}

export function isTicketRejected(slug: string): boolean {
  try { return window.sessionStorage.getItem(REJECTED_PREFIX + slug) === '1'; } catch { return false; }
}

// Only a navigation hint (this tab's ticket, or the device's "applied" flag). The ticket page verifies after the click.
export function hasTicketInThisTab(slug: string): boolean {
  if (!slug || isTicketRejected(slug)) return false;
  if (getAllowedTicketForTab(slug)) return true;
  if (readStoredTicket(slug)) return ticketStorageAvailable(slug);
  return hasAppliedMark(slug) && ticketStorageAvailable(slug);
}

export function clearTicketRejected(slug: string): void {
  try { window.sessionStorage.removeItem(REJECTED_PREFIX + slug); } catch { /* restricted storage */ }
}

export function ticketStorageAvailable(slug: string): boolean {
  try {
    // Probe at least the space needed for this event's rejection marker.
    // A nearly full store must not allow a small probe yet fail the marker,
    // then silently restore a different identity on the next route.
    const key = `${REJECTED_PREFIX}${slug}.probe`;
    window.sessionStorage.setItem(key, '1');
    window.sessionStorage.removeItem(key);
    return true;
  } catch { return false; }
}

export const REJECTED_TICKET_BEARER = '!eventouch-rejected-ticket!';

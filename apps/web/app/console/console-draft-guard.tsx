"use client";

import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";

import { holdLiveReloads } from "../../lib/live-changes";

type DraftGuard = {
  register: (id: string, reason: string) => () => void;
  confirmLeave: () => boolean;
};

const GuardContext = createContext<DraftGuard | null>(null);
/** True from a confirmed leave by link while the address is still the one being left (and until LEAVE_STALL_MS passes without a newer press). */
const LeavingContext = createContext(false);
/**
 * How long a confirmed leave keeps the old screen frozen without the address changing. Only the freeze ends here: the pending
 * navigation is NOT cancelled (the router offers no way to), so see the limitation in the provider's comment.
 */
const LEAVE_STALL_MS = 10_000;
const DEFAULT_REASON = "저장하지 않은 변경이 있습니다. 이 페이지를 떠나면 입력한 내용이 사라질 수 있습니다.";
const allowLeave = () => true;
export const UNCONFIRMED_WRITE_CLOSE_MESSAGE = "요청 결과를 아직 확인하지 못했습니다. 이미 저장되었을 수 있으며, 닫아도 서버의 처리는 취소되지 않습니다. 결과를 확인하지 않고 닫을까요?";

/**
 * A warning, not an autosave or offline session. The workspace owns dirty and
 * pending intent; this provider owns one exit check across the console.
 *
 * Only normal same-tab route links are intercepted. Downloads, new tabs,
 * filters and section anchors never discard this workspace and stay native.
 * Browser Back/Forward is deliberately not trapped or rewritten: the platform
 * does not offer a portable cancellable App Router traversal. Do not claim
 * draft restoration across those traversals or after a tab has closed.
 *
 * There is no route-level fallback (2026-12-08), so after a confirmed leave a slow route would keep the old, still editable
 * screen up. The confirmation is therefore a commitment: the screen freezes (`useConsoleLeaving`, the shell makes it inert)
 * until the address changes, so nothing typed after the confirmation can be lost, and a link pressed meanwhile is simply the
 * user's newer target (no second prompt that could not cancel the first move) and restarts the stall timer. The freeze is
 * derived from the address being left (`leavingFrom`), so the first frame of the destination is never inert. A link to the
 * address already shown does not end the freeze either: the router gives no signal that it superseded the pending move.
 * Org-switch and logout exits use `confirmLeave` directly and are not frozen.
 *
 * Remaining limitation: if the address has not changed after LEAVE_STALL_MS the freeze is lifted (so a refused or failed move
 * cannot lock the screen for good) but the pending navigation is not cancelled. Should it still land afterwards, whatever was
 * typed after the lift is lost without a new warning; the draft warning applies again only to the next press of a link.
 */
export function ConsoleDraftGuardProvider({ children }: { children: ReactNode }) {
  const drafts = useRef(new Map<string, string>());
  const pathname = usePathname();
  const [leavingFrom, setLeavingFrom] = useState<string | null>(null);
  const leavingRef = useRef(false);
  const stallTimer = useRef(0);

  const endLeave = useCallback(() => {
    window.clearTimeout(stallTimer.current);
    leavingRef.current = false;
    setLeavingFrom(null);
  }, []);
  /** Freeze the screen at `from` and (re)start the stall timer: a newer press gets its own full window. */
  const holdLeave = useCallback((from: string) => {
    window.clearTimeout(stallTimer.current);
    leavingRef.current = true;
    setLeavingFrom(from);
    stallTimer.current = window.setTimeout(endLeave, LEAVE_STALL_MS);
  }, [endLeave]);
  useEffect(() => { endLeave(); }, [pathname, endLeave]);
  useEffect(() => () => window.clearTimeout(stallTimer.current), []);
  const leaving = leavingFrom !== null && leavingFrom === pathname;

  const beforeUnload = useCallback((event: BeforeUnloadEvent) => {
    if (!drafts.current.size) return;
    event.preventDefault();
    event.returnValue = "";
  }, []);

  const register = useCallback((id: string, reason: string) => {
    const wasEmpty = drafts.current.size === 0;
    drafts.current.set(id, reason.trim() || DEFAULT_REASON);
    // Install only while dirty so clean console pages retain native bfcache.
    if (wasEmpty) window.addEventListener("beforeunload", beforeUnload);
    return () => {
      drafts.current.delete(id);
      if (!drafts.current.size) window.removeEventListener("beforeunload", beforeUnload);
    };
  }, [beforeUnload]);

  // A change made on another device never moves unsaved input: the screen re-reads after the input is saved or dropped.
  useEffect(() => holdLiveReloads(() => drafts.current.size > 0), []);

  const confirmLeave = useCallback(() => {
    if (!drafts.current.size) return true;
    const reasons = [...new Set(drafts.current.values())];
    return window.confirm(`${reasons.join("\n\n")}\n\n이동할까요?`);
  }, []);

  useEffect(() => {
    const confirmedOrganizationExit = () => {
      // Emitted only after explicit confirmation AND a successful org
      // selection. Do not remove warnings while its result is unknown.
      drafts.current.clear();
      window.removeEventListener("beforeunload", beforeUnload);
    };
    window.addEventListener("eventouch:organization-confirmed-exit", confirmedOrganizationExit);
    const onLink = (event: MouseEvent) => {
      if (!drafts.current.size || event.defaultPrevented || event.button !== 0 ||
        event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target instanceof Element ? event.target : null;
      const link = target?.closest<HTMLAnchorElement>("a[href]");
      if (!link || link.hasAttribute("download") || (link.target && link.target !== "_self")) return;
      let url: URL;
      try { url = new URL(link.href, window.location.href); } catch { return; }
      if (url.origin !== window.location.origin || !["http:", "https:"].includes(url.protocol) ||
        url.pathname === window.location.pathname || url.pathname.startsWith("/api/")) return;
      // Already confirmed and the screen is frozen: this link is the newer target, not a second discard.
      if (leavingRef.current) { holdLeave(window.location.pathname); return; }
      if (!confirmLeave()) {
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      holdLeave(window.location.pathname);
    };
    document.addEventListener("click", onLink, true);
    return () => {
      window.removeEventListener("eventouch:organization-confirmed-exit", confirmedOrganizationExit);
      document.removeEventListener("click", onLink, true);
      window.removeEventListener("beforeunload", beforeUnload);
      drafts.current.clear();
    };
  }, [beforeUnload, confirmLeave, holdLeave]);

  const value = useMemo(() => ({ register, confirmLeave }), [register, confirmLeave]);
  return <GuardContext.Provider value={value}><LeavingContext.Provider value={leaving}>{children}</LeavingContext.Provider></GuardContext.Provider>;
}

export function useConsoleDraftGuard(dirty: boolean, reason = DEFAULT_REASON): void {
  const guard = useContext(GuardContext);
  const id = useId();
  useEffect(() => {
    if (!dirty || !guard) return;
    return guard.register(id, reason);
  }, [dirty, guard, id, reason]);
}

/** For explicit exits such as logout; successful save navigation stays owned by its workspace. */
export function useConsoleLeaveConfirmation(): () => boolean {
  return useContext(GuardContext)?.confirmLeave ?? allowLeave;
}

export function useConsoleDraftGuardAvailable(): boolean {
  return useContext(GuardContext) !== null;
}

/** True while a confirmed leave is on its way: the shell freezes the screen being left (inert) so it cannot take new input. */
export function useConsoleLeaving(): boolean {
  return useContext(LeavingContext);
}

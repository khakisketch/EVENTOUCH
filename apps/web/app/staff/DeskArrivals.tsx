"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import ProductButton from "../ui/ProductButton";
import NameTagPrint from "../ui/NameTagPrint";
import { abandonOperatorAttempt, operatorFetch } from "../../lib/operator-context";
import { useLiveReload } from "../../lib/live-changes";
import { forgetOperatorReceipt } from "../../lib/operator-receipts";
import { randomCommandId } from "../../lib/command-id";
import { useDeskShortcuts } from "./desk-shortcuts";
import styles from "./desk-arrivals.module.css";

// The desk's waiting list (owner decision 2026-11-25, layout A). People arrive by scanning the
// desk poster, by a staff line scan or by signing up on site; this laptop prints their name tags
// one at a time, and handing one over is the entry. Every decision is the server's.

const POLL_MS = 3000;
export const STALE_ARRIVAL_MS = 30 * 60_000;
const CLAIM_MS = 60_000;

export type DeskArrival = {
  id: string; participantId: string; name: string; company: string; group: string; source: string; at: string;
  review: null | "PENDING" | "WAITLIST" | "PAYMENT" | "ATTENDANCE" | "REENTRY" | "STATUS" | "EXPIRED";
  namesake?: boolean;
  printedAt: string | null; printFailedAt: string | null; printClaim: { station: string; at: string } | null;
};
export type DeskArrivalView = {
  eventName: string; stage: string; canApprove: boolean; arrivals: DeskArrival[]; entered: number; total: number;
  // This account may admit someone once more at an event that does not allow re-entry.
  canReadmit?: boolean;
  // Server time when read, and how far this device's clock is from it.
  now?: string; skew: number;
  // Who just left through an exit desk, newest first.
  left?: Array<{ id: string; name: string; company: string; at: string }>;
  // Which event/assignment this read belongs to. A claim response prints only when the
  // current scope still matches, so a late answer after a switch never prints at the old desk.
  eventId?: string; assignmentId?: string;
  desk: { id: string; name: string; action: string; open: boolean; nametag: boolean };
};

const REVIEW_TEXT: Record<string, string> = {
  PENDING: "승인 대기", WAITLIST: "대기 명단", PAYMENT: "결제 확인", ATTENDANCE: "출입 기록 확인",
  REENTRY: "재입장 불가", STATUS: "참가 상태 확인", EXPIRED: "티켓 만료",
};

type CommandResult = { ok: true; data: Record<string, unknown> } | { ok: false; message: string; code: string; status: number };

// Handing over, turning away and approving keep one request id until the server gives a definite
// answer, so pressing again after a lost response replays the recorded result instead of being
// refused as already done. Memory only. Printing and line scans take a new id each time: the
// server judges them on the current record, and replaying an old print claim could print twice.
const REPLAYABLE = new Set(["arrival.handover", "arrival.cancel", "participant.status"]);
const unsettled = new Map<string, string>();
// Only these prove that the request recorded nothing; any other failure may hide an applied one.
const refused = (status: number, code: string) => [400, 404, 409, 422].includes(status) && code !== "ORGANIZATION_CONTEXT_CHANGED";

// The shared receipt pointer is dropped either way: the next poll shows what actually happened.
// Synthetic tests stub the operator-context import in the test loader; production always
// takes the operatorFetch path below. No production global test hook.
export async function sendDeskCommand(eventId: string, command: string, assignmentId: string, payload: Record<string, unknown>): Promise<CommandResult> {
  const request = REPLAYABLE.has(command) ? JSON.stringify([eventId, command, assignmentId, payload]) : "";
  const commandId = unsettled.get(request) ?? randomCommandId();
  if (request) unsettled.set(request, commandId);
  const forget = () => { abandonOperatorAttempt(commandId); forgetOperatorReceipt(commandId); };
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 12000);
  try {
    const res = await operatorFetch(`/api/events/${encodeURIComponent(eventId)}/commands`, {
      method: "POST", signal: controller.signal, headers: { "content-type": "application/json" },
      body: JSON.stringify({ commandId, command, assignmentId, payload }),
    });
    const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (res.ok && data) {
      unsettled.delete(request);
      return { ok: true, data };
    }
    forget();
    const code = typeof data?.code === "string" ? data.code : "";
    if (refused(res.status, code)) unsettled.delete(request);
    return { ok: false, message: typeof data?.error === "string" ? data.error : "처리하지 못했습니다. 목록을 확인하세요.", code, status: res.status };
  } catch {
    forget();
    return { ok: false, message: "연결을 확인하세요. 목록이 다시 읽히면 처리 여부가 보입니다.", code: "NETWORK", status: 0 };
  } finally {
    window.clearTimeout(timeout);
  }
}

export function useDeskArrivals(eventId: string, deskId: string, assignmentId: string, enabled: boolean) {
  const [view, setView] = useState<DeskArrivalView | null>(null);
  const [error, setError] = useState("");
  // The last read was refused because the login ended.
  const [expired, setExpired] = useState(false);
  const request = useRef<symbol | null>(null);
  const key = `${eventId}/${deskId}`;
  const refresh = useCallback(async () => {
    if (!enabled || !deskId) return;
    const mine = Symbol("arrivals");
    request.current = mine;
    try {
      const res = await operatorFetch(`/api/events/${encodeURIComponent(eventId)}/desks/${encodeURIComponent(deskId)}/arrivals?assignmentId=${encodeURIComponent(assignmentId)}`, { cache: "no-store" });
      const data = (await res.json().catch(() => null)) as (DeskArrivalView & { error?: string }) | null;
      if (request.current !== mine) return;
      setExpired(res.status === 401);
      if (!res.ok || !data || !Array.isArray(data.arrivals)) {
        setError(data?.error || "도착 목록을 불러오지 못했습니다.");
        return;
      }
      const read = data.now ? Date.parse(data.now) : NaN;
      // 어느 행사, 어느 담당으로 읽은 목록인지는 이 요청이 안다. 이 표시가 없으면 입장 단추와 자동 출력이 잠긴 채로 남는다.
      setView({ ...data, eventId, assignmentId, skew: Number.isFinite(read) ? read - Date.now() : 0 });
      setError("");
    } catch {
      if (request.current === mine) setError("도착 목록을 불러오지 못했습니다. 연결을 확인하세요.");
    }
  }, [eventId, deskId, assignmentId, enabled]);
  useEffect(() => {
    setView(null);
    setError("");
    setExpired(false);
    if (!enabled || !deskId) return;
    void refresh();
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void refresh(); }, POLL_MS);
    return () => { window.clearInterval(timer); request.current = null; };
  }, [key, enabled, deskId, refresh]);
  useLiveReload(enabled && deskId ? eventId : null, refresh, { always: true, gapMs: 1000 });
  return { view: view && view.desk.id === deskId ? view : null, error, expired, refresh };
}

const ago = (at: string, now: number) => {
  const minutes = Math.max(0, Math.floor((now - Date.parse(at)) / 60000));
  return minutes < 1 ? "방금" : `${minutes}분 전`;
};
const stale = (arrival: DeskArrival, now: number) => now - Date.parse(arrival.at) > STALE_ARRIVAL_MS;
const affiliation = (arrival: DeskArrival) => [arrival.company, arrival.group].filter(Boolean).join(" · ");

function stateOf(arrival: DeskArrival, now: number, nametag: boolean): { tone: string; label: string } {
  if (arrival.review) return { tone: "wait", label: REVIEW_TEXT[arrival.review] || "확인 필요" };
  if (arrival.printFailedAt) return { tone: "bad", label: "출력 실패" };
  if (stale(arrival, now)) return { tone: "old", label: "30분 지남" };
  if (!nametag) return { tone: "good", label: "도착" };
  if (arrival.printedAt) return { tone: "good", label: "프린터로 보냄" };
  return { tone: "info", label: arrival.printClaim ? "출력 중" : "출력 대기" };
}

// The person to serve next: the chosen row, else the one already on screen, else the longest
// waiting one that is still fresh. `replaced` means the card changed by itself (handled on
// another device), so its buttons stay off until the operator explicitly confirms this person.
// A locally finished card calls release() with the finished arrival id, so the next person
// after local work stays fast while a meanwhile auto-switched card still needs confirming.
// An empty read keeps the pin: confirmation is only re-asked when a *different* person is on
// screen, never because the list momentarily read empty.
export function useCurrentArrival(view: DeskArrivalView | null, selected: string) {
  const [pin, setPin] = useState({ id: "", replaced: false });
  const now = Date.now() + (view?.skew ?? 0);
  const chosen = view?.arrivals.find((item) => item.id === selected);
  const arrival = chosen ?? view?.arrivals.find((item) => item.id === pin.id) ??
    view?.arrivals.find((item) => !stale(item, now)) ?? null;
  // A late sync re-pin only (the pin id is gone but a person is on screen): confirmation is
  // re-asked only when a *different* person is shown, never for an empty read. An explicit
  // row selection counts as confirmation, so it never re-arms the question by itself.
  if (view && arrival && arrival.id !== pin.id) {
    setPin({ id: arrival.id, replaced: Boolean(pin.id && !chosen && view.arrivals.every((item) => item.id !== pin.id)) });
  }
  // Called when this screen finished with the card (local work): only that finished target is
  // released, so the next person after a completed handover/cancel stays fast without confirming.
  const release = useCallback((finishedId?: string) => setPin((current) =>
    !finishedId || finishedId === current.id ? { id: "", replaced: false } : current), []);
  // Called when the operator confirms an automatically switched card.
  const confirm = useCallback(() => setPin((current) => ({ ...current, replaced: false })), []);
  return { arrival, replaced: pin.replaced && arrival?.id === pin.id, release, confirm };
}

const REENTRY_REASONS = ["식사·외출", "기타"] as const;

export function ArrivalNow({ view, arrival, replaced, busy: working, message, keys = false, onHand, onApprove, onReadmit, onPrint, onCancel, onConfirm }: {
  view: DeskArrivalView; arrival: DeskArrival; replaced: boolean; busy: boolean; message: string;
  /** A laptop desk with a keyboard: Enter hands the person over (the plain 건넸어요 case only). */
  keys?: boolean;
  onHand: () => void; onApprove: () => void; onReadmit: (reason: string) => void; onPrint: () => void; onCancel: () => void;
  /** Explicit operator confirmation for an automatically switched card. */
  onConfirm: () => void;
}) {
  // The one-time re-entry question belongs to the person it was opened for.
  const [readmit, setReadmit] = useState<{ id: string; preset: "" | (typeof REENTRY_REASONS)[number]; other: string } | null>(null);
  // A switched-in card never becomes actionable by itself: only an explicit confirm enables it.
  const busy = working || replaced;
  // Enter is the same press as the primary button, never for a person who still needs a decision.
  const enterHands = keys && !arrival.review && !busy;
  useDeskShortcuts(enterHands, { Enter: onHand });
  const now = Date.now() + view.skew;
  const { nametag } = view.desk;
  const review = arrival.review;
  const approvable = (review === "PENDING" || review === "WAITLIST") && view.canApprove;
  const readmittable = review === "REENTRY" && view.canReadmit === true;
  const asking = readmittable && readmit?.id === arrival.id ? readmit : null;
  const reason = !asking ? "" : asking.preset === "기타" ? asking.other.trim() : asking.preset;
  const kicker = review ? `${REVIEW_TEXT[review]} · 명찰 출력 안 함`
    : arrival.printFailedAt ? "도착 · 명찰 출력 실패"
      : stale(arrival, now) ? "도착한 지 30분이 지났습니다"
        : !nametag ? "도착" : arrival.printedAt ? "도착 · 명찰을 프린터로 보냄" : "도착 · 명찰 출력 전";
  return (
    <section className={styles.now} data-tone={review || arrival.printFailedAt ? "wait" : "good"} aria-label="지금 처리할 참가자">
      <p className={styles.kicker}>{kicker}</p>
      <h2 className={styles.name}>{arrival.name}</h2>
      <p className={styles.affiliation}>{affiliation(arrival) || "소속 없음"}</p>
      {arrival.namesake ? <p className={styles.problem}>이름과 소속이 같은 사람이 있습니다. 휴대폰의 접수 화면을 확인하세요.</p> : null}
      {replaced ? <p className={styles.changed} role="status">앞 사람은 처리되어 다음 사람으로 바뀌었습니다. 이 분이 맞으면 확인해 주세요.</p> : null}
      {message ? <p className={styles.problem} role="alert">{message}</p> : null}
      {replaced ? (
        <ProductButton type="button" variant="primary" className={styles.hand} disabled={working} onClick={onConfirm}>이 분이 맞습니다</ProductButton>
      ) : !review ? (
        <ProductButton type="button" variant="primary" className={styles.hand} disabled={busy} aria-keyshortcuts={keys ? "Enter" : undefined} onClick={onHand}>{nametag ? "건넸어요 · 입장" : "입장 처리"}{keys ? <kbd className={styles.key}>Enter</kbd> : null}</ProductButton>
      ) : approvable ? (
        <ProductButton type="button" variant="primary" className={styles.hand} disabled={busy} onClick={onApprove}>승인하고 입장</ProductButton>
      ) : asking ? (
        <div className={styles.readmit} role="group" aria-label="이번 한 번 재입장 확인">
          <p className={styles.changed}>{arrival.name}님만 이번 한 번 다시 입장합니다. 행사 설정은 바뀌지 않고 사유가 기록됩니다.</p>
          <div className={styles.reasons} role="group" aria-label="재입장 사유">
            {REENTRY_REASONS.map((preset) => (
              <button key={preset} type="button" aria-pressed={asking.preset === preset} disabled={busy} onClick={() => setReadmit({ ...asking, preset })}>{preset}</button>
            ))}
          </div>
          {asking.preset === "기타" ? (
            <input id="staff-reentry-reason" className={styles.search} aria-label="재입장 사유 직접 입력" placeholder="사유를 입력하세요" maxLength={200} autoComplete="off"
              value={asking.other} disabled={busy} onChange={(event) => setReadmit({ ...asking, other: event.target.value })} />
          ) : null}
          <ProductButton type="button" variant="primary" className={styles.hand} disabled={busy || !reason} onClick={() => onReadmit(reason)}>재입장 확정</ProductButton>
        </div>
      ) : !replaced && readmittable ? (
        <ProductButton type="button" variant="primary" className={styles.hand} disabled={busy} onClick={() => setReadmit({ id: arrival.id, preset: "", other: "" })}>이번 한 번 재입장</ProductButton>
      ) : !replaced ? (
        <p className={styles.problem}>{review === "REENTRY" ? "재입장은 행사 책임자에게 요청하세요." : "현장 책임자에게 확인을 요청하세요."}</p>
      ) : null}
      {!replaced ? <div className={styles.nowActions}>
        {nametag && !review ? <ProductButton type="button" variant="ghost" disabled={busy} onClick={onPrint}>{arrival.printedAt || arrival.printFailedAt ? "다시 출력" : "지금 출력"}</ProductButton> : null}
        {asking ? <ProductButton type="button" variant="ghost" disabled={busy} onClick={() => setReadmit(null)}>그만두기</ProductButton> : null}
        <ProductButton type="button" variant="ghost" disabled={busy} onClick={onCancel}>{review ? "돌려보내기" : "취소"}</ProductButton>
      </div> : null}
    </section>
  );
}

export function ArrivalList({ view, error, selected, titled = true, keys = false, onSelect }: {
  view: DeskArrivalView | null; error: string; selected: string; titled?: boolean; keys?: boolean; onSelect: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const now = Date.now() + (view?.skew ?? 0);
  const wanted = query.trim().toLocaleLowerCase();
  const rows = (view?.arrivals ?? []).filter((item) => !wanted || `${item.name} ${item.company}`.toLocaleLowerCase().includes(wanted));
  return (
    <div className={styles.listBlock}>
      {titled ? <h2 className={styles.listHead}><span>기다리는 사람</span><b>{view?.arrivals.length ?? 0}</b></h2> : null}
      {(view?.arrivals.length ?? 0) > 5 ? (
        <input type="search" className={styles.search} aria-label="기다리는 사람에서 찾기" placeholder="기다리는 사람에서 찾기" value={query} onChange={(event) => setQuery(event.target.value)} />
      ) : null}
      {error ? <p className={styles.problem} role="status">{error}</p> : null}
      {keys && rows.length > 1 ? <p className={styles.keyHint}>↑↓ 기다리는 사람 이동</p> : null}
      {rows.length ? (
        <ul className={styles.list} aria-label="도착한 참가자">
          {rows.map((item) => {
            const state = stateOf(item, now, view!.desk.nametag);
            return (
              <li key={item.id}>
                <button type="button" className={styles.row} aria-current={item.id === selected || undefined} data-old={state.tone === "old" || undefined} onClick={() => onSelect(item.id)}>
                  <span className={styles.rowText}><strong>{item.name}</strong><small>{[affiliation(item), ago(item.at, now)].filter(Boolean).join(" · ")}</small></span>
                  <span className={styles.pill} data-tone={state.tone}>{state.label}</span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : <p className={styles.empty}>{wanted ? "찾는 사람이 목록에 없습니다." : "아직 도착한 사람이 없습니다."}</p>}
    </div>
  );
}

// Prints waiting tags in order, one at a time. A claim on the server keeps a second laptop at
// the same desk from printing the same one. Printing starts only on a fresh read: a pending
// effect (a scan, correction or list read that has not answered yet) never auto-prints after a
// desk or event switch, and a forced print passes the same readiness gate. Only the browser
// print dialog going out is reported; that is not proof the paper came out.
export function ArrivalPrinter({ eventId, assignmentId, deskId, action, open, enabled, station, arrival, fresh, view, forced, onForcedHandled, onDone }: {
  // The bound desk, its live direction/open state and the print auto mode, read fresh at render.
  eventId: string; assignmentId: string; deskId: string; action: string; open: boolean; enabled: boolean; station: string;
  // The exact arrival to print (bound target), or "" for none.
  arrival: string;
  // True only when the DeskArrivalView read that produced `view` is current: no list read, scan
  // or correction is pending, no direction question is open, the desk/event match the scope,
  // and no write lock, desk switch or arrival request is in flight.
  fresh: boolean;
  view: DeskArrivalView | null;
  forced: string; onForcedHandled: () => void; onDone: (participantId: string) => void;
}) {
  const [job, setJob] = useState<DeskArrival | null>(null);
  const busy = useRef(false);
  // Tags this screen already sent to the printer, so a lost report never prints them again.
  const printed = useRef(new Map<string, boolean>());
  // A desk or event switch drops a mounted print job: its report would name the old desk.
  // The report below is always scoped to the job's own read, never to the latest render.
  // latestRef carries the freshest render values, so the late claim response checks the
  // current scope (not the claim-time closure it was created with).
  const jobScope = useRef({ eventId, assignmentId, deskId });
  const latestRef = useRef({ eventId, assignmentId, deskId, enabled, fresh, view });
  latestRef.current = { eventId, assignmentId, deskId, enabled, fresh, view };
  useEffect(() => {
    if (job) {
      if (jobScope.current.eventId !== eventId || jobScope.current.assignmentId !== assignmentId ||
        jobScope.current.deskId !== deskId || !view || view.eventId !== eventId ||
        view.assignmentId !== assignmentId || view.desk.id !== deskId) {
        setJob(null); printed.current.clear();
      }
    }
    busy.current = false;
    jobScope.current = { eventId, assignmentId, deskId };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId, assignmentId, deskId, view]);
  useEffect(() => {
    if (!view || !view.desk.nametag || view.desk.id !== deskId || job || busy.current) return;
    if (!fresh) { if (forced) onForcedHandled(); return; }
    const now = Date.now() + view.skew;
    // The exact asked-for arrival, captured at claim time: its id, its read identity and the
    // forced bit all come from this render. The late claim response below re-checks them
    // against latestRef (the freshest render), so a meanwhile switch never prints.
    const wantedId = forced || arrival;
    const claimedRead = { readEventId: view.eventId, readAssignmentId: view.assignmentId, readDeskId: view.desk.id };
    const forcedAtClaim = Boolean(forced);
    const unreported = view.arrivals.find((item) => printed.current.has(item.id) &&
      !item.printedAt && !item.printFailedAt && item.printClaim?.station === station);
    if (unreported && !forced) {
      busy.current = true;
      const report = { eventId, assignmentId, deskId: view.desk.id };
      void sendDeskCommand(report.eventId, "arrival.print-result", report.assignmentId, { deskId: report.deskId, arrivalId: unreported.id, station, ok: printed.current.get(unreported.id)! }).finally(() => { busy.current = false; });
      return;
    }
    // Only the exact bound target prints: no fallback to "the next one" while a specific
    // person was asked for, and no review card ever prints.
    const wanted = view.arrivals.find((item) => item.id === wantedId);
    if (forced) onForcedHandled();
    if (!wanted) return;
    const forcedTarget = forcedAtClaim && forced === wanted.id;
    if (wanted.review || stale(wanted, now) || (!forcedTarget && printed.current.has(wanted.id))) return;
    // A reprint is explicit: the operator pressed 다시 출력/지금 출력 (forced) after seeing
    // the state. Only that forced path may re-enter a reported or claimed card.
    if (!forcedTarget && (wanted.printedAt || wanted.printFailedAt)) return;
    if (!forcedTarget &&
      (wanted.printClaim && wanted.printClaim.station !== station && now - Date.parse(wanted.printClaim.at) <= CLAIM_MS)) return;
    busy.current = true;
    const claim = { eventId, assignmentId, deskId: view.desk.id, station };
    void sendDeskCommand(claim.eventId, "arrival.claim-print", claim.assignmentId, { deskId: claim.deskId, arrivalId: wanted.id, station: claim.station, force: forcedTarget })
      .then((result) => {
        if (!(result.ok && result.data.claimed === true)) { busy.current = false; return; }
        // A late claim response mounts the job only against the freshest render (latestRef):
        // the current scope must still equal the claim, the latest enabled read must name the
        // same event/assignment/desk, and the exact claimed arrival must still be printable
        // there. Nothing falls back to a next person.
        const latestScope = latestRef.current;
        const latestView = latestScope.view;
        if (!latestView || latestScope.eventId !== claim.eventId || latestScope.assignmentId !== claim.assignmentId ||
          latestScope.deskId !== claim.deskId || !latestScope.enabled || !latestScope.fresh) { busy.current = false; return; }
        if (latestView.eventId !== claimedRead.readEventId || (latestView.assignmentId ?? "") !== (claimedRead.readAssignmentId ?? "") ||
          latestView.desk.id !== claimedRead.readDeskId || wantedId !== wanted.id) { busy.current = false; return; }
        const latestArrival = latestView.arrivals.find((item) => item.id === wanted.id);
        if (!latestArrival) { busy.current = false; return; }
        const latestNow = Date.now() + latestView.skew;
        if (latestArrival.review || stale(latestArrival, latestNow) || (!forcedTarget && printed.current.has(latestArrival.id))) { busy.current = false; return; }
        if (!forcedTarget && (latestArrival.printedAt || latestArrival.printFailedAt)) { busy.current = false; return; }
        if (!forcedTarget &&
          (latestArrival.printClaim && latestArrival.printClaim.station !== claim.station && latestNow - Date.parse(latestArrival.printClaim.at) <= CLAIM_MS)) { busy.current = false; return; }
        setJob(latestArrival);
        jobScope.current = { eventId: claim.eventId, assignmentId: claim.assignmentId, deskId: claim.deskId };
      });
  }, [view, deskId, fresh, enabled, forced, arrival, job, eventId, assignmentId, station, onForcedHandled]);

  const settleRef = useRef<(ok: boolean) => void>(() => {});
  settleRef.current = (ok: boolean) => {
    const scope = jobScope.current;
    onDone(job!.participantId);
    printed.current.set(job!.id, ok);
    // Exactly one report per job, scoped to the job's own read: a desk or event switch
    // meanwhile must not move it onto the new desk's record. The printer sends the single
    // copy itself; the arrival write gate lives in arrivalActionable()/runArrival.
    void sendDeskCommand(scope.eventId, "arrival.print-result", scope.assignmentId, { deskId: scope.deskId, arrivalId: job!.id, station, ok })
      // Keep the print output mounted until the report returns, then take the next person.
      .finally(() => { busy.current = false; setJob(null); });
  };

  if (!job || !view) return null;
  const settle = (ok: boolean) => settleRef.current(ok);
  return (
    <div className={styles.offstage} inert>
      <NameTagPrint key={job.id} identity={{ name: job.name, company: job.company, eventName: view.eventName, context: view.desk.name }} onAutoSettled={settle} />
    </div>
  );
}

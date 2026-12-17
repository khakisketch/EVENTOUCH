"use client";

import { useCallback, useEffect, useRef, useState } from "react";

// Space-bar control of the stage draw (LD-07/08). The venue board is a public
// page, so the keys only act when the same browser also holds an operator
// session (checked once through /api/auth/me); everyone else is ignored and
// sees a small hint. The server stays the authority: a stop sends
// draw.program.run (count 1, showOnScreen) and the server re-validates the
// pool at that moment (current-inside, not already a winner, permission).
// The first press also asks the server to spin (draw.spin.start), so every
// screen on the same draw turns with this board (RT-06·HT15). That request
// is best effort: when it fails the board still spins on its own, as before.
// It carries the winner count this board saw, so a start that reaches the
// server after a result landed is refused instead of spinning over it.
// While the server already spins this program (started from the console),
// one press draws.
// A stop names the spin it stops (expectedSpin { programId, startedAt }): the
// server draws only while that very spin still turns, so the board and the
// console stopping together give one result (the other gets DRAW_SPIN_ENDED).
// Without a server spin the stop carries the venue output this board read at
// its first press (expectedDisplay), so a board switched away is not drawn over.
// A stop whose response is lost keeps its exact request: the next press resends
// it with the same command ID, so the server replays its receipt instead of
// drawing twice. The request is dropped only on a definite answer, or once its
// result (history id = command ID) is the one the board shows.

export type DrawKeyProgram = { id: string; moduleId: string; status: string; quota: number; winnerCount: number; name?: string };
export type DrawKeyPhase = "idle" | "spinning" | "drawing";
/** A server spin as the public board reads it (drawSpin), and as a stop names it. */
export type DrawKeySpin = { programId: string; startedAt: string };

type Options = {
  eventId: string;
  /** True only while the board shows a draw scene. */
  active: boolean;
  /** The open, published program that belongs to the displayed draw module. */
  program: DrawKeyProgram | null;
  /** The spin the server shows on this board right now (public drawSpin), or null. */
  serverSpin: DrawKeySpin | null;
  /** The result the board shows now; its id is the command ID that drew it. */
  shownDrawId: string | null;
  /** Called after the server accepted the draw (board should refresh now). */
  onDrawn: () => void;
};

/** One stop as sent: kept whole while its answer is unknown and resent unchanged. */
type StopRequest = { commandId: string; payload: Record<string, unknown>; programId: string; spin: DrawKeySpin | null };

const SUCCESS_SETTLE_MS = 8000;
// The stop waits at most this long for the spin request it follows. A start
// that is still on its way after that is refused by the server once the
// result is in (expectedWinners), so it cannot set the stage spinning again.
const SPIN_START_TIMEOUT_MS = 3000;

function randomCommandId(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return `drawkey-${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

function typingTarget(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null;
  if (!element || typeof element.tagName !== "string") return false;
  return ["INPUT", "TEXTAREA", "SELECT", "BUTTON", "A"].includes(element.tagName) || element.isContentEditable === true;
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

// The stored venue output as the operator bootstrap reads it: what draw.program.run compares (expectedDisplay).
function displaySnapshot(value: unknown): Record<string, unknown> | null {
  const source = record(value);
  if (!source || typeof source.type !== "string") return null;
  const text = (key: string) => (typeof source[key] === "string" ? source[key] : "");
  return { type: source.type, moduleId: text("moduleId"), noticeId: text("noticeId"), drawId: text("drawId"), at: text("at"), hidden: source.hidden === true };
}

export function useDrawBoardKeys({ eventId, active, program, serverSpin, shownDrawId, onDrawn }: Options) {
  const [phase, setPhase] = useState<DrawKeyPhase>("idle");
  const [notice, setNotice] = useState("");
  const [operator, setOperator] = useState<boolean | null>(null);
  const [drawnId, setDrawnId] = useState<string | null>(null);
  const inFlight = useRef(false);
  // The stop whose answer is unknown (lost response, 5xx). Every later press
  // resends exactly this request, so the server replays its receipt.
  const heldStop = useRef<StopRequest | null>(null);
  const phaseRef = useRef<DrawKeyPhase>("idle");
  const operatorRef = useRef<boolean | null>(null);
  const programRef = useRef(program);
  const onDrawnRef = useRef(onDrawn);
  const serverSpinRef = useRef(serverSpin);
  // The spin request of the current press (settles to the spin the server started, or null).
  const spinStart = useRef<Promise<DrawKeySpin | null> | null>(null);
  // The venue output read at the current press, for a stop without a server spin.
  const pressDisplay = useRef<Record<string, unknown> | null>(null);
  const sawServerSpin = useRef(false);
  programRef.current = program;
  onDrawnRef.current = onDrawn;
  serverSpinRef.current = serverSpin;

  const setPhaseBoth = useCallback((next: DrawKeyPhase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  useEffect(() => {
    if (!active || operatorRef.current !== null) return;
    let stopped = false;
    fetch("/api/auth/me", { cache: "no-store", credentials: "same-origin" })
      .then((response) => {
        if (stopped) return;
        operatorRef.current = response.ok;
        setOperator(response.ok);
      })
      .catch(() => { /* unknown: re-checked on the next press */ });
    return () => { stopped = true; };
  }, [active]);

  useEffect(() => {
    if (!active) {
      if (phaseRef.current === "spinning") setPhaseBoth("idle");
      setNotice("");
    }
  }, [active, setPhaseBoth]);

  // A server spin this board was turning with ended without a result (cancelled
  // from the console, or expired): the board stops too. Never while a stop's
  // answer is unknown: that stop may well have drawn (and so ended the spin),
  // and only its own resend may find out.
  const serverSpinKey = serverSpin ? `${serverSpin.programId}|${serverSpin.startedAt}` : "";
  useEffect(() => {
    if (serverSpinKey) {
      sawServerSpin.current = true;
      return;
    }
    if (sawServerSpin.current && phaseRef.current === "spinning" && !inFlight.current && !heldStop.current) setPhaseBoth("idle");
    sawServerSpin.current = false;
  }, [serverSpinKey, setPhaseBoth]);

  // The board shows the result of the stop whose answer was lost: it was drawn.
  // Nothing is resent; the board settles on that result.
  useEffect(() => {
    const held = heldStop.current;
    if (!held || !shownDrawId || shownDrawId !== held.commandId || inFlight.current) return;
    heldStop.current = null;
    setDrawnId(held.commandId);
    setNotice("");
    setPhaseBoth("idle");
  }, [shownDrawId, setPhaseBoth]);

  // A drawing that never shows up on the board must not leave the stage stuck.
  useEffect(() => {
    if (phase !== "drawing" || !drawnId) return;
    const timer = window.setTimeout(() => setPhaseBoth("idle"), SUCCESS_SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [phase, drawnId, setPhaseBoth]);

  // The public projection never carries attendance. With an operator session the
  // event bootstrap (operator-authorized) tells how many people the program could
  // draw right now (null: unknown, the server still re-checks at stop), and the
  // venue output as stored (the guard of a stop without a server spin).
  const readStage = useCallback(async (programId: string): Promise<{ count: number | null; display: Record<string, unknown> | null }> => {
    try {
      const response = await fetch(`/api/events/${encodeURIComponent(eventId)}/bootstrap`, { cache: "no-store", credentials: "same-origin" });
      if (!response.ok) return { count: null, display: null };
      const data = await response.json() as { state?: { workspaces?: Record<string, { drawPrograms?: Array<{ id?: unknown; eligibleCount?: unknown }>; display?: unknown }> } };
      const workspace = data.state?.workspaces?.[eventId];
      const program = workspace?.drawPrograms?.find((item) => item.id === programId);
      return { count: Number.isSafeInteger(program?.eligibleCount) ? Number(program?.eligibleCount) : null, display: displaySnapshot(workspace?.display) };
    } catch {
      return { count: null, display: null };
    }
  }, [eventId]);

  // Ask the server to spin this program on every screen. Never blocks the local spin.
  const startServerSpin = useCallback((programId: string, winnerCount: number) => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), SPIN_START_TIMEOUT_MS);
    spinStart.current = fetch(`/api/events/${encodeURIComponent(eventId)}/commands`, {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ commandId: randomCommandId(), command: "draw.spin.start", payload: { programId, expectedWinners: winnerCount } }),
      signal: controller.signal,
    }).then(async (response) => {
      if (!response.ok) return null;
      const spin = record(record(await response.json().catch(() => null))?.spin);
      return spin && spin.programId === programId && typeof spin.startedAt === "string" && spin.startedAt
        ? { programId, startedAt: spin.startedAt } : null;
    }, () => null).finally(() => window.clearTimeout(timer));
  }, [eventId]);

  // A stop that cannot draw ends the spin it named too, so no screen keeps turning.
  // startedAt names that spin: a newer spin of the same program is left alone.
  const cancelServerSpin = useCallback((spin: DrawKeySpin) => {
    void fetch(`/api/events/${encodeURIComponent(eventId)}/commands`, {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ commandId: randomCommandId(), command: "draw.spin.cancel", payload: { programId: spin.programId, startedAt: spin.startedAt } }),
    }).catch(() => { /* the spin still ends at its server time limit */ });
  }, [eventId]);

  const stop = useCallback(async () => {
    if (inFlight.current) return;
    let request = heldStop.current;
    const target = programRef.current;
    if (!request && !target) {
      setNotice("추첨할 수 있는 진행 중 추첨 프로그램이 없습니다.");
      setPhaseBoth("idle");
      return;
    }
    inFlight.current = true;
    setPhaseBoth("drawing");
    setNotice("");
    try {
      if (!request && target) {
        const started = spinStart.current;
        spinStart.current = null;
        const took = started ? await started : null;
        // The spin on screen (newest read) or the one this press started.
        const shown = serverSpinRef.current && serverSpinRef.current.programId === target.id ? serverSpinRef.current : null;
        const spin = shown ?? (took && took.programId === target.id ? took : null);
        const guard = spin
          ? { expectedSpin: { programId: spin.programId, startedAt: spin.startedAt } }
          : pressDisplay.current ? { expectedDisplay: pressDisplay.current } : {};
        request = { commandId: randomCommandId(), payload: { id: target.id, count: 1, showOnScreen: true, ...guard }, programId: target.id, spin };
        heldStop.current = request;
      }
      if (!request) return;
      const response = await fetch(`/api/events/${encodeURIComponent(eventId)}/commands`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ commandId: request.commandId, command: "draw.program.run", payload: request.payload }),
      });
      const data = await response.json().catch(() => null) as { winners?: unknown; error?: unknown; code?: unknown } | null;
      if (response.ok && data && Array.isArray(data.winners) && data.winners.length === 1) {
        heldStop.current = null;
        pressDisplay.current = null;
        setDrawnId(request.commandId);
        onDrawnRef.current();
        return;
      }
      if (response.status >= 500 || response.status === 408 || response.status === 429) {
        // The result is unknown: keep the same request, never draw again.
        setNotice("응답을 확인하지 못했습니다. 스페이스바를 눌러 같은 추첨의 결과를 다시 확인하세요.");
        setPhaseBoth("spinning");
        return;
      }
      heldStop.current = null;
      pressDisplay.current = null;
      setNotice(response.status === 401 || response.status === 403
        ? "추첨 권한이 있는 운영자로 로그인해야 합니다."
        : typeof data?.error === "string" ? data.error : "추첨하지 못했습니다.");
      // DRAW_SPIN_ENDED: that spin is already over (another stop drew it, or it was cancelled).
      if (request.spin && data?.code !== "DRAW_SPIN_ENDED") cancelServerSpin(request.spin);
      setPhaseBoth("idle");
    } catch {
      setNotice("응답을 확인하지 못했습니다. 스페이스바를 눌러 같은 추첨의 결과를 다시 확인하세요.");
      setPhaseBoth("spinning");
    } finally {
      inFlight.current = false;
    }
  }, [eventId, setPhaseBoth, cancelServerSpin]);

  useEffect(() => {
    if (!active) return;
    function onKey(event: KeyboardEvent) {
      if (event.code !== "Space" || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
      if (typingTarget(event.target)) return;
      event.preventDefault();
      if (inFlight.current || phaseRef.current === "drawing") return;
      if (operatorRef.current !== true) {
        setNotice("운영자 로그인 후 스페이스바로 추첨할 수 있습니다.");
        return;
      }
      // A stop whose answer is unknown: whatever the phase, the press resends it.
      if (heldStop.current) {
        void stop();
        return;
      }
      if (phaseRef.current === "idle") {
        if (!programRef.current) {
          setNotice("추첨할 수 있는 진행 중 추첨 프로그램이 없습니다.");
          return;
        }
        // Already spinning on the server (started from the console): this press stops and draws.
        if (serverSpinRef.current && serverSpinRef.current.programId === programRef.current.id) {
          spinStart.current = null;
          pressDisplay.current = null;
          void stop();
          return;
        }
        setNotice("");
        const target = programRef.current;
        inFlight.current = true;
        void readStage(target.id).then(({ count, display }) => {
          inFlight.current = false;
          if (count === 0) {
            setNotice("지금 추첨할 수 있는 현재 입장 참가자가 없습니다.");
            return;
          }
          if (phaseRef.current !== "idle") return;
          pressDisplay.current = display;
          setPhaseBoth("spinning");
          startServerSpin(target.id, target.winnerCount);
        });
        return;
      }
      void stop();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, stop, setPhaseBoth, readStage, startServerSpin]);

  /** The board calls this once the drawn result is the displayed one. */
  const settle = useCallback(() => {
    if (phaseRef.current === "drawing") setPhaseBoth("idle");
  }, [setPhaseBoth]);

  return { phase, notice, operator, drawnId, settle };
}

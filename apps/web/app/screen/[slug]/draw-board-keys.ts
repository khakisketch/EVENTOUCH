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
// While the server already spins this program (started from the console),
// one press draws.

export type DrawKeyProgram = { id: string; moduleId: string; status: string; quota: number; winnerCount: number; name?: string };
export type DrawKeyPhase = "idle" | "spinning" | "drawing";

type Options = {
  eventId: string;
  /** True only while the board shows a draw scene. */
  active: boolean;
  /** The open, published program that belongs to the displayed draw module. */
  program: DrawKeyProgram | null;
  /** The program the server is spinning on this board right now (public drawSpin), or null. */
  serverSpin: string | null;
  /** Called after the server accepted the draw (board should refresh now). */
  onDrawn: () => void;
};

const SUCCESS_SETTLE_MS = 8000;
// The stop waits at most this long for the spin request it follows, so a slow
// start can never land after the result and set the stage spinning again.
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

export function useDrawBoardKeys({ eventId, active, program, serverSpin, onDrawn }: Options) {
  const [phase, setPhase] = useState<DrawKeyPhase>("idle");
  const [notice, setNotice] = useState("");
  const [operator, setOperator] = useState<boolean | null>(null);
  const [drawnId, setDrawnId] = useState<string | null>(null);
  const inFlight = useRef(false);
  // One command ID per stop press. After a lost response the same ID is
  // sent again, so the server replays its receipt instead of drawing twice.
  const heldCommandId = useRef<string | null>(null);
  const phaseRef = useRef<DrawKeyPhase>("idle");
  const operatorRef = useRef<boolean | null>(null);
  const programRef = useRef(program);
  const onDrawnRef = useRef(onDrawn);
  const serverSpinRef = useRef(serverSpin);
  // The spin request of the current press (settles true when the server took it).
  const spinStart = useRef<Promise<boolean> | null>(null);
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
  // from the console, or expired): the board stops too.
  useEffect(() => {
    if (serverSpin) {
      sawServerSpin.current = true;
      return;
    }
    if (sawServerSpin.current && phaseRef.current === "spinning" && !inFlight.current) setPhaseBoth("idle");
    sawServerSpin.current = false;
  }, [serverSpin, setPhaseBoth]);

  // A drawing that never shows up on the board must not leave the stage stuck.
  useEffect(() => {
    if (phase !== "drawing" || !drawnId) return;
    const timer = window.setTimeout(() => setPhaseBoth("idle"), SUCCESS_SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [phase, drawnId, setPhaseBoth]);

  // The public projection never carries attendance. With an operator session the
  // event bootstrap (operator-authorized) tells how many people the program could
  // draw right now; null means unknown (the server still re-checks at stop).
  const readEligibleCount = useCallback(async (programId: string): Promise<number | null> => {
    try {
      const response = await fetch(`/api/events/${encodeURIComponent(eventId)}/bootstrap`, { cache: "no-store", credentials: "same-origin" });
      if (!response.ok) return null;
      const data = await response.json() as { state?: { workspaces?: Record<string, { drawPrograms?: Array<{ id?: unknown; eligibleCount?: unknown }> }> } };
      const program = data.state?.workspaces?.[eventId]?.drawPrograms?.find((item) => item.id === programId);
      return Number.isSafeInteger(program?.eligibleCount) ? Number(program?.eligibleCount) : null;
    } catch {
      return null;
    }
  }, [eventId]);

  // Ask the server to spin this program on every screen. Never blocks the local spin.
  const startServerSpin = useCallback((programId: string) => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), SPIN_START_TIMEOUT_MS);
    spinStart.current = fetch(`/api/events/${encodeURIComponent(eventId)}/commands`, {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ commandId: randomCommandId(), command: "draw.spin.start", payload: { programId } }),
      signal: controller.signal,
    }).then((response) => response.ok, () => false).finally(() => window.clearTimeout(timer));
  }, [eventId]);

  // A stop that cannot draw ends the server spin too, so no screen keeps turning.
  const cancelServerSpin = useCallback((programId: string) => {
    void fetch(`/api/events/${encodeURIComponent(eventId)}/commands`, {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ commandId: randomCommandId(), command: "draw.spin.cancel", payload: { programId } }),
    }).catch(() => { /* the spin still ends at its server time limit */ });
  }, [eventId]);

  const stop = useCallback(async () => {
    const target = programRef.current;
    if (!target) {
      setNotice("추첨할 수 있는 진행 중 추첨 프로그램이 없습니다.");
      setPhaseBoth("idle");
      return;
    }
    if (inFlight.current) return;
    inFlight.current = true;
    setPhaseBoth("drawing");
    const started = spinStart.current;
    spinStart.current = null;
    const serverTook = started ? await started : false;
    const commandId = heldCommandId.current ?? randomCommandId();
    heldCommandId.current = commandId;
    setNotice("");
    try {
      const response = await fetch(`/api/events/${encodeURIComponent(eventId)}/commands`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ commandId, command: "draw.program.run", payload: { id: target.id, count: 1, showOnScreen: true } }),
      });
      const data = await response.json().catch(() => null) as { winners?: unknown; error?: unknown } | null;
      if (response.ok && data && Array.isArray(data.winners) && data.winners.length === 1) {
        heldCommandId.current = null;
        setDrawnId(commandId);
        onDrawnRef.current();
        return;
      }
      if (response.status >= 500 || response.status === 408 || response.status === 429) {
        // The result is unknown: keep the same ID, never draw again.
        setNotice("응답을 확인하지 못했습니다. 스페이스바를 눌러 같은 추첨의 결과를 다시 확인하세요.");
        setPhaseBoth("spinning");
        return;
      }
      heldCommandId.current = null;
      setNotice(response.status === 401 || response.status === 403
        ? "추첨 권한이 있는 운영자로 로그인해야 합니다."
        : typeof data?.error === "string" ? data.error : "추첨하지 못했습니다.");
      if (serverTook || serverSpinRef.current === target.id) cancelServerSpin(target.id);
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
      if (phaseRef.current === "idle") {
        if (!programRef.current) {
          setNotice("추첨할 수 있는 진행 중 추첨 프로그램이 없습니다.");
          return;
        }
        // Already spinning on the server (started from the console): this press stops and draws.
        if (serverSpinRef.current === programRef.current.id) {
          heldCommandId.current = null;
          spinStart.current = null;
          void stop();
          return;
        }
        heldCommandId.current = null;
        setNotice("");
        const target = programRef.current;
        inFlight.current = true;
        void readEligibleCount(target.id).then((count) => {
          inFlight.current = false;
          if (count === 0) {
            setNotice("지금 추첨할 수 있는 현재 입장 참가자가 없습니다.");
            return;
          }
          if (phaseRef.current !== "idle") return;
          setPhaseBoth("spinning");
          startServerSpin(target.id);
        });
        return;
      }
      void stop();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, stop, setPhaseBoth, readEligibleCount, startServerSpin]);

  /** The board calls this once the drawn result is the displayed one. */
  const settle = useCallback(() => {
    if (phaseRef.current === "drawing") setPhaseBoth("idle");
  }, [setPhaseBoth]);

  return { phase, notice, operator, drawnId, settle };
}

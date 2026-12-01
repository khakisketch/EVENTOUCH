"use client";

// The write engine of 참가자 › 신청 및 접수: event.basics.save (접수 정책), form.publish (게시·접수 열기), form.close and
// contact.save. It follows the rules of the 행사 설정 engine (SettingsWorkspace executeSettingsAttempt) so a write sent
// from here recovers exactly like one sent from there: one idempotency id per command+payload while the outcome is
// unknown, a lost response keeps the id and offers 서버 처리 확인 / 같은 요청 다시 시도 / 확인 전 그만두기, definitive
// 4xx answers drop the id, and a response is only accepted when it proves the request (confirmsSettingsCommand).
// A receipt left by another screen (행사 설정 or 신청 양식) locks the writes here until the shared status panel has
// settled it. Both screens list the same commands in INTAKE_RECEIPT_COMMANDS / SETTINGS_COMMANDS.

import { useEffect, useRef, useState } from "react";
import { consoleFetch } from "../../../../../../lib/console-api";
import { abandonOperatorAttempt, acknowledgeOperatorReceipt, confirmsSettingsCommand, isOrganizationContextBlock } from "../../../../../../lib/operator-context";
import { forgetOperatorReceipt, manageOperatorReceipt } from "../../../../../../lib/operator-receipts";
import { useEventReceipts } from "../../../../../../lib/use-event-receipts";
import { useOperatorContextSnapshot } from "../../../../../../lib/use-operator-context";

export type IntakeCommand = "event.basics.save" | "form.publish" | "form.close" | "contact.save";

/** Every command whose unsettled receipt makes this screen wait (the same set 행사 설정 waits on). */
export const INTAKE_RECEIPT_COMMANDS: ReadonlySet<string> = new Set([
  "event.update", "event.basics.save", "event.features", "form.publish", "form.close", "event.stage", "contact.save",
  "field.save", "field.move", "field.delete",
]);

export const INTAKE_COMMAND_LABEL: Record<IntakeCommand, string> = {
  "event.basics.save": "접수 정책 저장", "form.publish": "양식 게시", "form.close": "접수 닫기", "contact.save": "참가자 문의처 저장",
};

type IntakeAttempt = {
  eventId: string;
  command: IntakeCommand;
  payload: Record<string, unknown>;
  successMessage: string;
  commandId: string;
  fingerprint: string;
};

export type IntakeFailure = { message: string; field?: string };
/** A definitive 409 from a concurrent write: the screen reloads the latest values and says which part changed. */
export type IntakeConflict = "basics" | "form";

function randomCommandId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `web-${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
}

// Deterministic serialization so a retry of the same command sends the same idempotency fingerprint.
function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "";
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const source = value as Record<string, unknown>;
  return `{${Object.keys(source).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(source[key])}`).join(",")}}`;
}

// Timeouts, temporary limits, 5xx and an unreadable body leave the outcome unknown; other 4xx answers are final.
function isAmbiguousFailure(status: number, body: unknown): boolean {
  return [408, 425, 429].includes(status) || status >= 500 || body === null;
}

const FORM_CONFLICT_FIELDS = ["expectedFormVersion", "expectedConsentVersion", "expectedConsentText"];

export function useIntakeWrites({ eventId, canWrite, archived, reload }: {
  eventId: string;
  canWrite: (command: IntakeCommand) => boolean;
  archived: boolean;
  /** Reads the latest bootstrap; resolves false when it could not. */
  reload: () => Promise<boolean>;
}) {
  const operator = useOperatorContextSnapshot();
  const receipts = useEventReceipts(eventId);
  const [pending, setPending] = useState<IntakeAttempt | null>(null);
  const pendingRef = useRef<IntakeAttempt | null>(null);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const busyRef = useRef(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [failure, setFailure] = useState<IntakeFailure | null>(null);
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<IntakeConflict | null>(null);
  const [abandonAsk, setAbandonAsk] = useState(false);
  const commandIds = useRef(new Map<string, string>());
  const activeEventRef = useRef(eventId);
  activeEventRef.current = eventId;
  const latest = useRef({ canWrite, archived, reload });
  latest.current = { canWrite, archived, reload };

  const otherReceipt = receipts.some((entry) => INTAKE_RECEIPT_COMMANDS.has(entry.command) &&
    entry.commandId !== pending?.commandId && ![...commandIds.current.values()].includes(entry.commandId));
  const locked = busy || checking || refreshing || Boolean(pending) || otherReceipt;

  useEffect(() => pending ? manageOperatorReceipt(pending.commandId) : undefined, [pending]);

  // A new event starts clean: nothing from the previous one may stay locked or shown.
  useEffect(() => {
    pendingRef.current = null; setPending(null); busyRef.current = false; setBusy(false); setChecking(false); setRefreshing(false);
    setNotice(null); setFailure(null); setRecoveryError(null); setConflict(null); setAbandonAsk(false); commandIds.current.clear();
  }, [eventId]);

  // When another screen's receipt settles, read the latest values (and tell the shell) before writing again.
  const hadOtherReceipt = useRef(false);
  useEffect(() => {
    if (hadOtherReceipt.current && !otherReceipt && !pendingRef.current) {
      setRefreshing(true);
      void latest.current.reload().finally(() => { if (activeEventRef.current === eventId) setRefreshing(false); });
      window.dispatchEvent(new CustomEvent("eventouch:shell-reload"));
    }
    hadOtherReceipt.current = otherReceipt;
  }, [otherReceipt, eventId]);

  useEffect(() => {
    if (!pending) return;
    const frame = window.requestAnimationFrame(() => {
      const heading = document.getElementById("intake-recovery-heading");
      heading?.scrollIntoView({ behavior: "instant" as ScrollBehavior, block: "center" });
      heading?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [pending]);

  async function finish(attempt: IntakeAttempt, checked: boolean) {
    commandIds.current.delete(attempt.fingerprint);
    acknowledgeOperatorReceipt(attempt.commandId);
    forgetOperatorReceipt(attempt.commandId);
    pendingRef.current = null; setPending(null); setRecoveryError(null); setAbandonAsk(false); setFailure(null); setConflict(null);
    setNotice(checked ? "서버에 반영된 것을 확인했습니다. 최신 내용을 불러왔습니다." : attempt.successMessage);
    window.dispatchEvent(new CustomEvent("eventouch:shell-reload"));
    setRefreshing(true);
    const ok = await latest.current.reload();
    if (activeEventRef.current !== attempt.eventId) return;
    setRefreshing(false);
    if (!ok) setFailure({ message: "저장은 반영됐지만 최신 내용을 불러오지 못했습니다. 새로고침한 뒤 확인하세요." });
  }

  function settleDefinitively(attempt: IntakeAttempt) {
    commandIds.current.delete(attempt.fingerprint);
    abandonOperatorAttempt(attempt.commandId);
    forgetOperatorReceipt(attempt.commandId);
    pendingRef.current = null; setPending(null); setRecoveryError(null); setAbandonAsk(false);
  }

  async function execute(attempt: IntakeAttempt, retry: boolean): Promise<boolean> {
    if (busyRef.current) return false;
    const held = pendingRef.current;
    if ((held && (!retry || held.commandId !== attempt.commandId)) || otherReceipt) {
      setRecoveryError("이전 요청의 처리 결과를 먼저 확인하세요.");
      return false;
    }
    if (latest.current.archived || attempt.eventId !== activeEventRef.current || !latest.current.canWrite(attempt.command)) return false;
    busyRef.current = true; setBusy(true);
    setFailure(null); setNotice(null); setRecoveryError(null); setConflict(null);
    commandIds.current.set(attempt.fingerprint, attempt.commandId);
    const unconfirmed = () => {
      pendingRef.current = attempt; setPending(attempt);
      setRecoveryError("처리 결과를 확인하지 못했습니다. 서버 처리 확인 또는 같은 요청 다시 시도를 선택하세요.");
    };
    try {
      const res = await consoleFetch(`/api/events/${encodeURIComponent(attempt.eventId)}/commands`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ commandId: attempt.commandId, command: attempt.command, payload: attempt.payload }),
      });
      const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      if (activeEventRef.current !== attempt.eventId) return false;
      if (!res.ok || data === null) {
        // These guards run inside the locked command, after receipt replay: even a retry following a lost
        // response is a definitive rejection, a generic 409 is not.
        if (attempt.command === "form.publish" && res.status === 409 && FORM_CONFLICT_FIELDS.includes(String(data?.field))) {
          settleDefinitively(attempt);
          setConflict("form");
          void latest.current.reload();
        } else if (attempt.command === "event.basics.save" && res.status === 409 && data?.code === "EVENT_BASICS_CHANGED") {
          settleDefinitively(attempt);
          setConflict("basics");
          void latest.current.reload();
        } else if (!retry && !res.ok && !isAmbiguousFailure(res.status, data)) {
          commandIds.current.delete(attempt.fingerprint);
          setFailure({ message: typeof data?.error === "string" ? data.error : "처리하지 못했습니다.", field: typeof data?.field === "string" ? data.field : undefined });
        } else {
          unconfirmed();
        }
        return false;
      }
      if (!confirmsSettingsCommand(attempt.command, attempt.eventId, attempt.payload, data)) { unconfirmed(); return false; }
      await finish(attempt, false);
      return true;
    } catch (error) {
      if (activeEventRef.current !== attempt.eventId) return false;
      if (!retry && isOrganizationContextBlock(error)) {
        commandIds.current.delete(attempt.fingerprint);
        setFailure({ message: "현재 조직을 확인한 뒤 다시 시도하세요." });
      } else unconfirmed();
      return false;
    } finally {
      if (activeEventRef.current === attempt.eventId) { busyRef.current = false; setBusy(false); }
    }
  }

  function run(command: IntakeCommand, payload: Record<string, unknown>, successMessage: string): Promise<boolean> {
    if (busyRef.current || pendingRef.current || otherReceipt) return Promise.resolve(false);
    const frozen = JSON.parse(JSON.stringify(payload)) as Record<string, unknown>;
    return execute({ eventId, command, payload: frozen, successMessage, commandId: randomCommandId(), fingerprint: `${command}:${stableStringify(frozen)}` }, false);
  }

  async function check() {
    const attempt = pendingRef.current;
    if (!attempt || attempt.eventId !== activeEventRef.current || busyRef.current) return;
    busyRef.current = true; setChecking(true); setRecoveryError(null);
    try {
      const response = await consoleFetch(`/api/events/${encodeURIComponent(attempt.eventId)}/command-receipts/${encodeURIComponent(attempt.commandId)}`, { cache: "no-store" });
      const data = await response.json().catch(() => null) as { status?: unknown; command?: unknown } | null;
      if (activeEventRef.current !== attempt.eventId) return;
      if (response.ok && data?.status === "APPLIED" && data.command === attempt.command) {
        // The policy save carries a proof (ticketPolicyVersion/ticketImpact) only its own response has: replay it.
        if (attempt.command === "event.basics.save") setRecoveryError("접수 정책 저장은 기록됐습니다. 저장 내용을 확인하려면 같은 요청을 다시 시도하세요.");
        else await finish(attempt, true);
      } else {
        setRecoveryError(response.ok && data?.status === "UNCONFIRMED"
          ? "아직 처리 여부를 확인할 수 없습니다. 잠시 후 다시 확인하세요."
          : "처리 결과를 확인하지 못했습니다. 현재 계정과 행사 접근 권한을 확인한 뒤 다시 확인하세요.");
      }
    } catch {
      if (activeEventRef.current === attempt.eventId) setRecoveryError("서버에 연결하지 못했습니다. 요청은 다시 보내지 않았습니다.");
    } finally {
      if (activeEventRef.current === attempt.eventId) { busyRef.current = false; setChecking(false); }
    }
  }

  async function retry() {
    const attempt = pendingRef.current;
    if (!attempt || checking || attempt.eventId !== activeEventRef.current) return;
    await execute(attempt, true);
  }

  function abandon() {
    const attempt = pendingRef.current;
    if (!attempt) return;
    settleDefinitively(attempt);
    setFailure({ message: "이전 요청이 반영됐을 수 있습니다. 최신 내용을 확인한 뒤 다시 진행하세요." });
    setRefreshing(true);
    void latest.current.reload().finally(() => { if (activeEventRef.current === attempt.eventId) setRefreshing(false); });
  }

  return {
    pending, busy, checking, refreshing, otherReceipt, locked, notice, failure, recoveryError, conflict, abandonAsk,
    operatorChanged: operator.changed,
    setAbandonAsk, clearFailure: () => setFailure(null), clearConflict: () => setConflict(null),
    run, check, retry, abandon,
  };
}

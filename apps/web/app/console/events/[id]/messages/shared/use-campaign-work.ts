"use client";

// 이미 있는 메시지에 하는 일: 지금(다시) 보내기, 취소, 도착 결과 묻기, 업체에서 본 결과 적기.
// 응답을 놓치면 같은 번호로만 다시 보낸다: 서버가 앞의 것과 견주어 한 번만 처리한다(lib/use-safe-post.ts).

import { useEffect, useRef, useState } from "react";
import { abandonOperatorAttempt, acknowledgeOperatorReceipt, confirmsProviderCheck } from "../../../../../../lib/operator-context";
import { forgetOperatorReceipt, manageOperatorReceipt, waitForOperatorReceiptIdle } from "../../../../../../lib/operator-receipts";
import { useEventReceipts } from "../../../../../../lib/use-event-receipts";
import { useSafePost, type RunOutcome } from "../../../../../../lib/use-safe-post";
import { useConsoleDraftGuard, UNCONFIRMED_WRITE_CLOSE_MESSAGE } from "../../../../console-draft-guard";
import type { SupplierCheck } from "../list/SentDetail";
import { asRecord, type ProviderCheckAttempt } from "./message-model";

export type WorkKind = "retry" | "cancel" | "sync";
const COMMANDS: Record<WorkKind, string> = { retry: "message.retry-charset-reviewed", cancel: "message.cancel", sync: "message.sync" };
const CHECK_COMMAND = "message.record-provider-check";
const WORK_COMMANDS = ["message.retry", ...Object.values(COMMANDS), CHECK_COMMAND];
const CREATE_COMMANDS = ["message.create", "message.create-reviewed", "message.create-charset-reviewed"];
const CHECK_UNSURE = "적었는지 확인하지 못했습니다. 「같은 요청 다시 시도」를 눌러 주세요.";

/** 처리됐거나 확실히 거절됐다: 「처리 결과 확인」에 남기지 않는다. 아직 듣고 있는 답이 다시 남겨 놓지 않게 그 뒤에 지운다. */
export const settleReceipt = (commandId: string): Promise<void> => waitForOperatorReceiptIdle(commandId).then(() => { acknowledgeOperatorReceipt(commandId); forgetOperatorReceipt(commandId); });

/** 답이 정말 이 메시지의 결과인지. */
function answers(kind: WorkKind, id: string, data: Record<string, unknown>): boolean {
  const message = asRecord(data.message);
  if (message?.id !== id || typeof message.status !== "string" || !message.status) return false;
  return kind === "cancel" ? message.status === "CANCELLED" : kind !== "retry" || data.messageCharsetPolicyVersion === 1;
}

type Checking = { attempt: ProviderCheckAttempt | null; choice: SupplierCheck["choice"]; asking: boolean; error: string | null };
const NOT_CHECKING: Checking = { attempt: null, choice: "", asking: false, error: null };

export function useCampaignWork(eventId: string, { made, reload, onSettled, onMade, onChecked }: {
  /** 목록에 있는 메시지의 번호. 보내기 창이 열려 있으면 비운다: 그 창이 제 답을 직접 듣는다. */
  made: ReadonlySet<string>;
  /** 끝난 일과 거절된 일 뒤에 행사를 다시 읽는다. */
  reload: () => Promise<boolean>;
  /** 모르던 결과를 「처리 결과 확인」에서 확인했다. */
  onSettled: () => void;
  /** 답을 듣지 못한 보내기가 목록에 있다. */
  onMade: (id: string) => void;
  /** 업체에서 본 결과를 적었다. */
  onChecked: () => void;
}) {
  const { post, sent, drop } = useSafePost();
  const receipts = useEventReceipts(eventId);
  const [busy, setBusy] = useState<string | null>(null);
  const gate = useRef(false);
  /** 결과를 모르는 요청. 같은 버튼을 다시 누르면 같은 번호로 다시 보낸다. */
  const [held, setHeld] = useState<readonly { kind: WorkKind; id: string; commandId: string }[]>([]);
  const latest = useRef({ reload, onSettled, onMade });
  useEffect(() => { latest.current = { reload, onSettled, onMade }; });

  const send = (command: string, payload: Record<string, unknown>, confirms: (data: Record<string, unknown>) => boolean) =>
    post(`/api/events/${encodeURIComponent(eventId)}/commands`, (commandId) => ({ commandId, command, payload }), confirms);
  const forget = (commandId = "") => { drop(commandId); abandonOperatorAttempt(commandId); forgetOperatorReceipt(commandId); };

  /** auto = 창을 열 때 저절로 묻는 것: 누른 사람이 없으므로 결과를 몰라도 남겨 두지 않는다. */
  async function run(kind: WorkKind, id: string, auto = false): Promise<RunOutcome | null> {
    if (gate.current) return null;
    gate.current = true;
    setBusy(`${kind}:${id}`);
    try {
      const outcome = await send(COMMANDS[kind], { id }, (data) => answers(kind, id, data));
      const rest = held.filter((item) => item.kind !== kind || item.id !== id);
      const unsure = !outcome.ok && outcome.uncertain;
      if (unsure && !auto) { setHeld([...rest, { kind, id, commandId: outcome.commandId ?? "" }]); return outcome; }
      setHeld(rest);
      if (!outcome.ok) forget(outcome.commandId);
      if (!unsure) await latest.current.reload();
      return outcome;
    } finally { gate.current = false; setBusy(null); }
  }

  // 모르던 요청이 「처리 결과 확인」에서 풀렸다: 다음에 누르면 새 요청이다.
  const seen = useRef(new Set<string>());
  useEffect(() => {
    const present = new Set(receipts.map((entry) => entry.commandId));
    for (const item of held) if (present.has(item.commandId)) seen.current.add(item.commandId);
    const gone = busy === null ? held.filter((item) => seen.current.has(item.commandId) && !present.has(item.commandId)) : [];
    if (!gone.length) return;
    for (const item of gone) { drop(item.commandId); seen.current.delete(item.commandId); }
    setHeld(held.filter((item) => !gone.includes(item)));
    latest.current.onSettled();
  }, [receipts, held, busy, drop]);
  // 메시지의 번호는 그것을 만든 요청의 번호다: 답을 듣지 못한 보내기가 목록에 있으면 처리된 것이니 더 묻지 않는다.
  const proven = receipts.find((entry) => CREATE_COMMANDS.includes(entry.command) && made.has(entry.commandId))?.commandId ?? "";
  useEffect(() => {
    if (!proven) return;
    void settleReceipt(proven);
    latest.current.onMade(proven);
  }, [proven]);
  // 처리됐다는 것만 알려졌다: 목록을 다시 읽고, 처음 요청은 내용까지 확인될 때까지 둔다.
  useEffect(() => {
    const applied = (event: Event) => {
      const detail = (event as CustomEvent<{ eventId?: string; command?: string; commandId?: string }>).detail;
      if (detail?.eventId === eventId && detail.command === COMMANDS.retry && detail.commandId && sent(detail.commandId)) void latest.current.reload();
    };
    window.addEventListener("eventouch:operator-receipt-applied", applied);
    return () => window.removeEventListener("eventouch:operator-receipt-applied", applied);
  }, [eventId, sent]);

  // ───────── 업체에서 본 결과 적기 ─────────
  const [checking, setChecking] = useState<Checking>(NOT_CHECKING);
  const unresolved = checking.attempt?.uncertain ? checking.attempt.id : "";
  useConsoleDraftGuard(unresolved !== "", UNCONFIRMED_WRITE_CLOSE_MESSAGE);
  useEffect(() => (unresolved ? manageOperatorReceipt(unresolved) : undefined), [unresolved]);
  async function record(attempt: ProviderCheckAttempt) {
    if (gate.current) return;
    gate.current = true;
    setBusy("provider-check");
    setChecking((now) => ({ ...now, error: null }));
    try {
      const outcome = await send(CHECK_COMMAND, attempt.payload, (data) => confirmsProviderCheck(attempt.payload, data));
      if (outcome.ok) { setChecking(NOT_CHECKING); await latest.current.reload(); onChecked(); return; }
      if (outcome.uncertain) setChecking((now) => ({ ...now, attempt: { ...attempt, id: outcome.commandId ?? "", uncertain: true }, asking: false, error: CHECK_UNSURE }));
      else { forget(outcome.commandId); setChecking((now) => ({ ...now, attempt: { ...attempt, uncertain: false }, asking: false, error: outcome.message })); }
    } finally { gate.current = false; setBusy(null); }
  }
  const focusLater = (id: string) => window.requestAnimationFrame(() => document.getElementById(id)?.focus());
  const check: SupplierCheck = {
    ...checking,
    onOpen: (campaign, participantId, name) => {
      setChecking({ ...NOT_CHECKING, attempt: { eventId, id: "", name, uncertain: false, payload: { id: campaign.id, participantId, outcome: "ACCEPTED", expectedSubmissionId: campaign.submissionId } } });
      focusLater("provider-check-heading");
    },
    onChoose: (choice) => setChecking((now) => ({ ...now, choice })),
    onAsk: () => setChecking((now) => ({ ...now, asking: true })),
    onBack: () => setChecking((now) => ({ ...now, asking: false })),
    onLater: () => {
      const payload = checking.attempt?.payload;
      setChecking(NOT_CHECKING);
      if (payload) focusLater(`provider-check-trigger-${payload.id}-${payload.participantId}`);
    },
    onRun: (attempt) => void record(attempt),
  };

  /** 다른 창이나 앞선 방문에서 보낸 요청 가운데 아직 결과를 모르는 것. */
  const others = receipts.filter((entry) => !sent(entry.commandId));
  return {
    busy, run, check,
    holding: (kind: WorkKind, id: string): boolean => held.some((item) => item.kind === kind && item.id === id),
    otherWork: others.some((entry) => WORK_COMMANDS.includes(entry.command)),
    otherSend: others.some((entry) => CREATE_COMMANDS.includes(entry.command)),
    /** 보내기 창이 멈춰야 하는, 그 창이 보내지 않은 요청이 남아 있다. editing이면 예약을 지금 보내거나 취소한 요청도 본다. */
    unanswered: (mine: (commandId: string) => boolean, editing: boolean): boolean => receipts.some((entry) => !mine(entry.commandId) && (CREATE_COMMANDS.includes(entry.command) || editing && [COMMANDS.retry, COMMANDS.cancel].includes(entry.command))),
  };
}

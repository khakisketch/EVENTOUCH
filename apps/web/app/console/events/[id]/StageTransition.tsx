"use client";

// 개요에서 하는 단계 전환 (owner 2026-12-14: 행사 설정의 「진행 단계」를 없애고 개요에서). 행사 설정에 있던 전환 실행을
// 그대로 옮긴 것이다: 같은 `event.stage` 명령, 한 번 더 확인(StageTransitionConfirmation), 요청이 끊겨도 같은
// commandId로만 다시 보내고(영수증 확인·「같은 요청 다시 시도」·「확인 전 그만두기」), 응답은 confirmsSettingsCommand로
// 검증한다. 서버가 권한·단계 규칙을 다시 확인한다.
import { useEffect, useRef, useState } from "react";
import ProductButton from "../../../ui/ProductButton";
import { roParticle } from "../../../../lib/korean-particle.cjs";
import ConsoleConfirm from "../../console-ui/ConsoleConfirm";
import ConsoleFeedback from "../../console-ui/ConsoleFeedback";
import StageTransitionConfirmation from "../../console-ui/StageTransitionConfirmation";
import { eventStageLabel } from "../../../event-stage";
import { consoleFetch } from "../../../../lib/console-api";
import { randomCommandId } from "../../../../lib/command-id";
import { abandonOperatorAttempt, acknowledgeOperatorReceipt, confirmsSettingsCommand, isOrganizationContextBlock } from "../../../../lib/operator-context";
import { forgetOperatorReceipt, manageOperatorReceipt } from "../../../../lib/operator-receipts";
import { classifyRejection } from "../../../../lib/command-outcome";
import styles from "./stage-progress.module.css";

type Attempt = { commandId: string; stage: string };

export default function StageTransition({ eventId, nextStage, disabled, onDone }: {
  eventId: string;
  nextStage: string;
  /** A rule the server would refuse (입장 데스크 없음 …): the button is not offered at all then. */
  disabled: boolean;
  /** The stage changed (proven by the response) or the attempt was settled: reload the overview. */
  onDone: (message: string) => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<Attempt | null>(null);
  const [recovery, setRecovery] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [abandoning, setAbandoning] = useState(false);
  const commandIdRef = useRef<string | null>(null);
  const busyRef = useRef(false);
  const eventRef = useRef(eventId);
  eventRef.current = eventId;
  const label = eventStageLabel(nextStage);

  // A lost response keeps its receipt managed until it is settled, so a reload cannot forget it.
  useEffect(() => (pending ? manageOperatorReceipt(pending.commandId) : undefined), [pending]);

  function settle(attempt: Attempt, message: string) {
    acknowledgeOperatorReceipt(attempt.commandId);
    forgetOperatorReceipt(attempt.commandId);
    commandIdRef.current = null;
    setPending(null); setRecovery(null); setConfirming(false); setAbandoning(false); setError(null);
    onDone(message);
  }

  async function send(attempt: Attempt, retry: boolean) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true); setError(null); setRecovery(null);
    const payload = { stage: attempt.stage };
    const unconfirmed = () => { setPending(attempt); setConfirming(false); setRecovery("처리 결과를 확인하지 못했습니다. 서버 처리 확인 또는 같은 요청 다시 시도를 선택하세요."); };
    try {
      const res = await consoleFetch(`/api/events/${encodeURIComponent(eventId)}/commands`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ commandId: attempt.commandId, command: "event.stage", payload }),
      });
      const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      if (eventRef.current !== eventId) return;
      if (!res.ok || data === null) {
        const outcome = classifyRejection({ command: "event.stage", status: res.status, ok: res.ok, data, retry });
        if (outcome.kind === "definitive") {
          commandIdRef.current = null; setConfirming(false);
          setError(typeof data?.error === "string" ? data.error : "처리하지 못했습니다.");
        } else unconfirmed();
        return;
      }
      if (!confirmsSettingsCommand("event.stage", eventId, payload, data)) { unconfirmed(); return; }
      settle(attempt, `행사를 ${eventStageLabel(attempt.stage)} 단계로 전환했습니다.`);
    } catch (caught) {
      if (eventRef.current !== eventId) return;
      if (!retry && isOrganizationContextBlock(caught)) {
        commandIdRef.current = null; setConfirming(false); setError("현재 조직을 확인한 뒤 다시 시도하세요.");
      } else unconfirmed();
    } finally {
      busyRef.current = false; setBusy(false);
    }
  }

  function submit() {
    if (disabled) return;
    commandIdRef.current ??= randomCommandId();
    void send({ commandId: commandIdRef.current, stage: nextStage }, false);
  }

  async function checkReceipt() {
    if (!pending || busyRef.current) return;
    busyRef.current = true; setChecking(true); setRecovery(null);
    try {
      const res = await consoleFetch(`/api/events/${encodeURIComponent(eventId)}/command-receipts/${encodeURIComponent(pending.commandId)}`, { cache: "no-store" });
      const data = (await res.json().catch(() => null)) as { status?: unknown; command?: unknown } | null;
      if (res.ok && data?.status === "APPLIED" && data.command === "event.stage") settle(pending, `행사를 ${eventStageLabel(pending.stage)} 단계로 전환했습니다.`);
      else setRecovery(res.ok && data?.status === "UNCONFIRMED" ? "아직 처리 여부를 확인할 수 없습니다. 잠시 후 다시 확인하세요." : "처리 결과를 확인하지 못했습니다. 현재 계정과 행사 접근 권한을 확인한 뒤 다시 확인하세요.");
    } catch {
      setRecovery("서버에 연결하지 못했습니다. 요청은 다시 보내지 않았습니다.");
    } finally {
      busyRef.current = false; setChecking(false);
    }
  }

  if (pending) {
    const working = busy || checking || abandoning;
    return (
      <div className={styles.recovery} role="group" aria-label="단계 전환 처리 확인">
        <p><strong>「{eventStageLabel(pending.stage)}」 전환 요청이 반영됐을 수 있어요.</strong> 서버 확인은 요청을 다시 보내지 않습니다.</p>
        {recovery ? <p role="alert">{recovery}</p> : null}
        <div className={styles.recoveryActions}>
          <ProductButton type="button" className="button button-secondary" disabled={working} onClick={() => void checkReceipt()}>{checking ? "확인 중…" : "서버 처리 확인"}</ProductButton>
          <ProductButton type="button" className="button button-secondary" disabled={working} onClick={() => void send(pending, true)}>같은 요청 다시 시도</ProductButton>
          <ProductButton type="button" variant="ghost" disabled={working} onClick={() => setAbandoning(true)}>확인 전 그만두기</ProductButton>
        </div>
        {abandoning ? <ConsoleConfirm summary="이미 반영된 전환은 취소되지 않습니다. 확인을 그만두고 최신 내용을 확인할까요?" confirmLabel="확인 그만두기"
          onConfirm={() => { abandonOperatorAttempt(pending.commandId); forgetOperatorReceipt(pending.commandId); commandIdRef.current = null; setPending(null); setRecovery(null); setAbandoning(false); onDone("이전 전환이 반영됐을 수 있습니다. 최신 내용을 확인하세요."); }}
          onCancel={() => setAbandoning(false)} /> : null}
      </div>
    );
  }

  return (
    <div className={styles.transition}>
      {error ? <ConsoleFeedback kind="error">{error}</ConsoleFeedback> : null}
      {confirming ? (
        <StageTransitionConfirmation label={label} busy={busy} disabled={disabled}
          retry={Boolean(commandIdRef.current && error)} onConfirm={submit} onCancel={() => { setConfirming(false); setError(null); }}>
          {nextStage === "ENDED" ? <p className={styles.note}>종료하면 참가자 변경이 막힙니다. 승인 대기 등 필요한 참가자 처리는 종료 전에 마치세요. 결과 보고서는 생성 시점 값으로 고정됩니다. 마지막 집계가 필요하면 종료한 뒤 새 보고서를 만드세요.</p> : null}
        </StageTransitionConfirmation>
      ) : null}
      <ProductButton type="button" className="button button-secondary" disabled={disabled} onClick={() => { setError(null); setConfirming(true); }}>「{label}」{roParticle(label)} 바꾸기</ProductButton>
    </div>
  );
}

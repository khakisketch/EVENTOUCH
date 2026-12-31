"use client";

import { useEffect, useRef, useState } from "react";
import StepDialog, { QUIT_UNSURE } from "../../../console-ui/StepDialog";
import { StepList, StepNote } from "../../../console-ui/StepParts";
import { useConsoleDraftGuard } from "../../../console-draft-guard";
import { consoleFetch } from "../../../../../lib/console-api";
import { many } from "../../../../../lib/count-words";
import { canWriteEvent } from "../../../../../lib/event-capabilities";
import { cancellationProofMatches } from "../../../../../lib/bulk-cancel-proof";
import { abandonOperatorAttempt, acknowledgeOperatorReceipt, isOrganizationContextBlock } from "../../../../../lib/operator-context";
import { forgetOperatorReceipt, manageOperatorReceipt } from "../../../../../lib/operator-receipts";
import { useOperatorContextSnapshot } from "../../../../../lib/use-operator-context";

type Target = { id: string; name: string; status: string; inside: boolean; company: string; phone: string };
type ReviewedTarget = Target & { paidPaymentIds: string[] };
type Attempt = { commandId: string; targets: ReviewedTarget[] };
type Conflict = { before: Array<Target & { paidPaymentIds: string[] | null }>; latest: ReviewedTarget[] | null };
function record(value: unknown): Record<string, unknown> | null { return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null; }
function id() { return typeof crypto.randomUUID === "function" ? crypto.randomUUID() : `web-${Date.now()}-${Math.floor(Math.random() * 1e9)}`; }
function statusLabel(value: string): string {
  return ({ APPROVED: "참가 확정", PENDING: "승인 대기", WAITLIST: "대기 명단", CANCELLED: "신청 취소" } as Record<string, string>)[value] ?? "상태 확인 필요";
}
function maskPhone(value: unknown): string {
  const digits = typeof value === "string" ? value.replace(/\D/g, "") : "";
  return digits.length >= 8 ? `${digits.slice(0, 3)}-****-${digits.slice(-4)}` : "연락처 확인 필요";
}
function expectedTargets(targets: ReviewedTarget[]) {
  return targets.map(({ id, status, inside, paidPaymentIds }) => ({ id, status, inside, paidPaymentIds: [...paidPaymentIds].sort() }));
}
async function boundedJson(url: string, init: RequestInit) {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 12000);
  try {
    const aborted = new Promise<never>((_, reject) => controller.signal.addEventListener("abort", () => reject(new Error("timeout")), { once: true }));
    const request = (async () => {
      const response = await consoleFetch(url, { ...init, signal: controller.signal });
      return { response, body: record(await response.json().catch(() => null)) };
    })();
    return await Promise.race([request, aborted]);
  } finally { window.clearTimeout(timer); }
}

export default function BulkCancelDialog({ eventId, targets, onClose, onRefresh, onResolved }: {
  eventId: string; targets: Target[]; onClose: () => void; onRefresh: () => Promise<boolean>; onResolved: (ids: string[]) => void;
}) {
  const [reviewed, setReviewed] = useState<ReviewedTarget[] | null>(null);
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const [pending, setPending] = useState<Attempt | null>(null);
  const pendingRef = useRef<Attempt | null>(null);
  const readRef = useRef<AbortController | null>(null);
  const [reading, setReading] = useState(false);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [error, setError] = useState("");
  const active = useRef(true);
  const operator = useOperatorContextSnapshot();
  useConsoleDraftGuard(Boolean(pending) || busy, "선택한 참가자의 취소 처리 결과가 아직 확인되지 않았습니다.");
  useEffect(() => {
    active.current = true;
    void readReview(true);
    return () => { active.current = false; readRef.current?.abort(); readRef.current = null; };
  }, [eventId]);
  useEffect(() => pending ? manageOperatorReceipt(pending.commandId) : undefined, [pending]);

  async function readReview(first = false) {
    if (readRef.current || busyRef.current || operator.changed) return;
    const controller = new AbortController(); readRef.current = controller; setReading(true); setError("");
    const timeout = window.setTimeout(() => controller.abort(), 12000);
    try {
      const aborted = new Promise<never>((_, reject) => controller.signal.addEventListener("abort", () => reject(new Error("timeout")), { once: true }));
      const read = (async () => {
        const [meResponse, bootResponse] = await Promise.all([
          consoleFetch("/api/auth/me", { cache: "no-store", signal: controller.signal }),
          consoleFetch(`/api/events/${encodeURIComponent(eventId)}/bootstrap`, { cache: "no-store", signal: controller.signal }),
        ]);
        const [me, boot] = await Promise.all([meResponse.json(), bootResponse.json()]);
        return { meResponse, bootResponse, me: record(me), boot: record(boot) };
      })();
      const { meResponse, bootResponse, me, boot } = await Promise.race([read, aborted]);
      const user = record(me?.user), state = record(boot?.state), workspaces = record(state?.workspaces), workspace = record(workspaces?.[eventId]);
      const event = Array.isArray(state?.events) ? state.events.map(record).find((entry) => entry?.id === eventId) : null;
      const memberships = Array.isArray(state?.memberships) ? state.memberships.flatMap((value) => {
        const item = record(value); return item && typeof item.accountId === "string" && typeof item.eventId === "string"
          ? [{ accountId: item.accountId, eventId: item.eventId, write: item.write }] : [];
      }) : null;
      if (!meResponse.ok || !bootResponse.ok || !user || typeof user.id !== "string" || typeof user.role !== "string" || !memberships ||
          !event || typeof event.stage !== "string" || ["ENDED", "ARCHIVED"].includes(event.stage.toUpperCase()) ||
          !canWriteEvent({ role: user.role, userId: user.id, memberships, eventId }, "participant.bulk-cancel") ||
          !workspace || workspace.paymentReviewAvailable !== true || !Array.isArray(workspace.participants) || !Array.isArray(workspace.payments)) throw new Error("incomplete");
      const payments = workspace.payments.map(record);
      if (payments.some((payment) => !payment || typeof payment.participantId !== "string" || !payment.participantId ||
          typeof payment.status !== "string" || !payment.status || (payment.status === "PAID" && (typeof payment.id !== "string" || !payment.id || payment.id.length > 120)))) throw new Error("incomplete payment");
      const latest = targets.map((target): ReviewedTarget => {
        const matches = (workspace.participants as unknown[]).map(record).filter((person) => person?.id === target.id);
        const person = matches.length === 1 ? matches[0] : null;
        if (!person || typeof person.name !== "string" || typeof person.status !== "string" ||
            !["PENDING", "APPROVED", "WAITLIST", "CANCELLED"].includes(person.status.toUpperCase()) || typeof person.inside !== "boolean") throw new Error("incomplete participant");
        return { id: target.id, name: person.name, status: person.status.toUpperCase(), inside: person.inside,
          company: typeof person.company === "string" ? person.company : "", phone: maskPhone(person.phone),
          paidPaymentIds: payments.filter((payment) => payment?.participantId === target.id && payment.status === "PAID").map((payment) => payment!.id as string).sort() };
      });
      if (!active.current || controller.signal.aborted || readRef.current !== controller) return;
      if ((first && !reviewed && !conflict && !latest.some((person, index) => person.status !== targets[index].status || person.inside !== targets[index].inside)) ||
          (!first && !conflict && reviewed && JSON.stringify(expectedTargets(latest)) === JSON.stringify(expectedTargets(reviewed)))) {
        setReviewed(latest); setConflict(null);
      } else {
        const before = conflict?.before ?? reviewed ?? targets.map((target) => ({ ...target, paidPaymentIds: null }));
        setConflict({ before, latest });
      }
    } catch {
      if (active.current && readRef.current === controller) setError("명단과 결제 내역을 확인하지 못했습니다. 연결을 확인한 뒤 다시 눌러 주세요.");
    } finally {
      window.clearTimeout(timeout);
      if (readRef.current === controller) { readRef.current = null; if (active.current) setReading(false); }
    }
  }
  async function finish(attempt: Attempt) {
    let refreshed = false;
    let timer = 0;
    try { refreshed = await Promise.race([onRefresh(), new Promise<false>((resolve) => { timer = window.setTimeout(() => resolve(false), 12000); })]); }
    finally { window.clearTimeout(timer); }
    if (!refreshed || !active.current) {
      if (active.current) { pendingRef.current = attempt; setPending(attempt); setError("취소는 됐지만 명단을 다시 불러오지 못했습니다. 「다시 보내기」를 눌러 주세요."); }
      return;
    }
    acknowledgeOperatorReceipt(attempt.commandId); forgetOperatorReceipt(attempt.commandId);
    pendingRef.current = null; setPending(null); onResolved(attempt.targets.map((target) => target.id));
  }
  async function execute(retry: boolean) {
    if (busyRef.current || operator.changed || reading || conflict) return;
    const attempt = retry ? pendingRef.current : reviewed ? { commandId: id(), targets: reviewed.map((target) => ({ ...target, paidPaymentIds: [...target.paidPaymentIds] })) } : null;
    if (!attempt || !attempt.targets.length || (!retry && attempt.targets.some((target) => target.inside || target.status === "CANCELLED"))) return;
    const uncertainBefore = retry && pendingRef.current?.commandId === attempt.commandId;
    const mark = () => { pendingRef.current = attempt; setPending(attempt); setError(""); };
    busyRef.current = true; setBusy(true); setError("");
    try {
      const payload = { ids: attempt.targets.map((target) => target.id), status: "CANCELLED", expectedCancellations: expectedTargets(attempt.targets), requireRosterRefresh: true };
      const { response, body } = await boundedJson(`/api/events/${encodeURIComponent(eventId)}/commands`, { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ commandId: attempt.commandId, command: "participant.bulk-cancel", payload }) });
      if (!active.current) return;
      if (!response.ok) {
        if (response.status === 409 && body?.code === "CANCELLATION_REVIEW_CHANGED") {
          abandonOperatorAttempt(attempt.commandId); forgetOperatorReceipt(attempt.commandId);
          pendingRef.current = null; setPending(null); setReviewed(null);
          setConflict({ before: attempt.targets, latest: null });
          setError("");
          return;
        }
        if (uncertainBefore || response.status >= 500 || [408, 425, 429].includes(response.status)) { mark(); return; }
        setError(typeof body?.error === "string" ? body.error : "선택한 참가자를 취소하지 못했습니다."); return;
      }
      if (!cancellationProofMatches(payload, body)) { mark(); return; }
      pendingRef.current = attempt; await finish(attempt);
    } catch (failure) {
      if (!active.current) return;
      if (!uncertainBefore && !pendingRef.current && isOrganizationContextBlock(failure)) setError("현재 조직을 확인한 뒤 다시 시도하세요. 요청은 보내지 않았습니다.");
      else mark();
    } finally { busyRef.current = false; if (active.current) setBusy(false); }
  }
  async function check() {
    const attempt = pendingRef.current; if (!attempt || busyRef.current || operator.changed) return;
    busyRef.current = true; setBusy(true); setError("");
    try {
      const { response, body } = await boundedJson(`/api/events/${encodeURIComponent(eventId)}/command-receipts/${encodeURIComponent(attempt.commandId)}`, { cache: "no-store" });
      if (!active.current) return;
      if (response.ok && body?.status === "APPLIED" && body.command === "participant.bulk-cancel") setError("서버에 기록이 있습니다. 「다시 보내기」를 눌러 결과를 확인해 주세요.");
      else setError(response.ok && body?.status === "UNCONFIRMED" ? "아직 알 수 없습니다. 잠시 뒤 다시 확인해 주세요." : "확인하지 못했습니다. 연결을 확인한 뒤 다시 눌러 주세요.");
    } catch { if (active.current) setError("서버에 연결하지 못했습니다. 다시 눌러 주세요."); }
    finally { busyRef.current = false; if (active.current) setBusy(false); }
  }
  const inside = reviewed?.some((target) => target.inside) ?? false;
  const canProceed = Boolean(reviewed && !conflict && !reading && !pending && !error && !inside && reviewed.every((target) => target.status !== "CANCELLED"));
  const paidCount = reviewed?.reduce((count, target) => count + target.paidPaymentIds.length, 0) ?? 0;
  /** 이미 취소된 사람이 섞이면 이 창에서는 이어갈 수 없다: 명단에서 다시 고른다. */
  const pickAgain = conflict?.latest?.some((target) => target.status === "CANCELLED") ?? false;
  const frozen = busy || reading || operator.changed;
  function backToRoster() {
    void onRefresh().then((ok) => {
      if (ok && active.current) onClose();
      else if (active.current) setError("최신 명단을 불러오지 못했습니다. 다시 눌러 주세요.");
    });
  }
  const view = pending ? {
    key: "unsure", question: "취소됐는지 확인하지 못했습니다", sub: `고른 ${many(pending.targets.length, "명")}이 이미 취소됐을 수 있습니다. 다시 보내도 두 번 처리되지 않습니다.`,
    secondary: { label: "처리됐는지 확인", disabled: frozen, onPress: () => void check() },
    primary: { label: "다시 보내기", disabled: frozen, onPress: () => void execute(true) },
  } : conflict ? {
    key: "changed", question: "고른 사람의 정보가 그사이 바뀌었습니다",
    sub: pickAgain ? "이미 취소된 사람이 있어 명단에서 다시 골라야 합니다. 아직 취소하지 않았습니다." : "아직 취소하지 않았습니다. 바뀐 내용을 보고 다시 정해 주세요.",
    secondary: { label: "그대로 두기", onPress: onClose },
    primary: pickAgain ? { label: "명단으로 가기", disabled: frozen, onPress: backToRoster }
      : conflict.latest ? { label: "이어서 하기", disabled: frozen, onPress: () => { setReviewed(conflict.latest); setConflict(null); setError(""); } }
        : { label: "바뀐 내용 보기", disabled: frozen, onPress: () => void readReview() },
  } : {
    key: "ask", question: `${many(targets.length, "명")}의 신청을 취소할까요?`,
    sub: `받은 티켓은 쓸 수 없게 됩니다.${paidCount ? ` 결제한 ${many(paidCount, "건")}은 환불 요청으로 바뀝니다.` : ""}`,
    secondary: { label: "그대로 두기", onPress: onClose },
    primary: error || inside ? { label: "다시 확인하기", disabled: frozen, onPress: () => void readReview(!inside) }
      : { label: "신청 취소", danger: true, disabled: frozen || !canProceed, onPress: () => void execute(false) },
  };
  const changes = conflict?.latest ? conflict.latest.flatMap((target) => {
    const before = conflict.before.find((item) => item.id === target.id)!;
    const paidBefore = before.paidPaymentIds === null ? null : before.paidPaymentIds.length;
    const words = [
      before.status !== target.status ? `${statusLabel(before.status)} → ${statusLabel(target.status)}` : "",
      before.inside !== target.inside ? (target.inside ? "입장했습니다" : "퇴장했습니다") : "",
      paidBefore !== null && JSON.stringify([...before.paidPaymentIds!].sort()) !== JSON.stringify(target.paidPaymentIds) ? `결제 ${many(paidBefore, "건")} → ${many(target.paidPaymentIds.length, "건")}` : "",
    ].filter(Boolean);
    return words.length ? [{ key: target.id, title: target.name, note: words.join(" · ") }] : [];
  }) : null;
  const people = conflict ? null : (reviewed ?? targets.map((target) => ({ ...target, paidPaymentIds: [] as string[] })));
  return (
    <StepDialog stepKey={view.key} small alert form={false} question={view.question} sub={view.sub} busy={busy} error={error}
      quit={pending ? QUIT_UNSURE : null} onClose={onClose} secondary={view.secondary} primary={view.primary}>
      {reading ? <StepNote>명단과 결제 내역을 확인하고 있습니다.</StepNote> : null}
      {inside && !conflict && !pending ? <StepNote>안에 있는 사람이 있습니다. 먼저 퇴장 처리한 뒤 다시 확인해 주세요.</StepNote> : null}
      {changes ? <StepList label="바뀐 내용" items={changes} /> : null}
      {people && !pending ? (
        <StepList label="취소할 사람" items={people.map((target) => ({
          key: target.id, title: target.name, note: [target.company, target.phone, target.paidPaymentIds.length ? `환불 요청 ${many(target.paidPaymentIds.length, "건")}` : ""].filter(Boolean).join(" · "),
          end: <small>{target.inside ? "안에 있음" : statusLabel(target.status)}</small>,
        }))} />
      ) : null}
    </StepDialog>
  );
}

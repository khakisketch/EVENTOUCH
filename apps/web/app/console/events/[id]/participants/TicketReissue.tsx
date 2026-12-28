"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { consoleFetch } from "../../../../../lib/console-api";
import { acknowledgeOperatorReceipt, isOrganizationContextBlock } from "../../../../../lib/operator-context";
import { forgetOperatorReceipt, manageOperatorReceipt } from "../../../../../lib/operator-receipts";
import { useOperatorContextSnapshot } from "../../../../../lib/use-operator-context";
import { useConsoleDraftGuard } from "../../../console-draft-guard";
import { buildApprovedMessageHandoffHref } from "../../../console-handoff";
import StepDialog, { QUIT_UNSURE } from "../../../console-ui/StepDialog";
import { StepLink, useCopyAction } from "../../../console-ui/StepLink";

export default function TicketReissue({ eventId, slug, person, resumeCommandId, onRefresh, onIssued, onClose }: {
  eventId: string; slug: string;
  person: { id: string; name: string; ticketRevision: number; company?: string; maskedPhone?: string };
  resumeCommandId?: string;
  onRefresh: () => Promise<boolean>; onIssued: (ticketRevision: number) => void; onClose: () => void;
}) {
  const router = useRouter();
  const operator = useOperatorContextSnapshot();
  const [phase, setPhase] = useState<"confirm" | "pending" | "applied" | "issued" | "superseded" | "changed">(resumeCommandId ? "applied" : "confirm");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [link, setLink] = useState("");
  const [copied, setCopied] = useState(false);
  const attempt = useRef<string | null>(resumeCommandId ?? null);
  const request = useRef<AbortController | null>(null);
  const unresolved = phase === "pending" || phase === "applied";
  const reviewRequired = phase === "changed" || phase === "superseded";
  useConsoleDraftGuard((busy && !reviewRequired) || unresolved || (phase === "issued" && !copied),
    phase === "issued" ? "티켓 링크를 아직 보관하지 못했습니다." : "티켓 재발급 결과를 아직 확인하지 못했습니다.");
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => (unresolved || phase === "issued") && attempt.current ? manageOperatorReceipt(attempt.current) : undefined, [phase, unresolved]);

  async function run(statusOnly = false) {
    if (request.current || operator.changed) return;
    const prior = attempt.current;
    if (statusOnly && !prior) return;
    const commandId = prior ?? (typeof crypto.randomUUID === "function" ? crypto.randomUUID() : `web-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    const base = `/api/events/${encodeURIComponent(eventId)}`;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    const timeout = window.setTimeout(() => controller.abort(), 12000);
    const uncertain = () => {
      attempt.current = commandId;
      setPhase("pending");
    };
    try {
      const response = statusOnly
        ? await consoleFetch(`${base}/command-receipts/${encodeURIComponent(commandId)}`, { signal: controller.signal })
        : await consoleFetch(`${base}/commands`, { method: "POST", signal: controller.signal, headers: { "content-type": "application/json" },
            body: JSON.stringify({ commandId, command: "ticket.reissue-reviewed", payload: { id: person.id, expectedTicketRevision: person.ticketRevision } }) });
      const body = await response.json().catch(() => null);
      if (controller.signal.aborted) throw controller.signal.reason;
      if (statusOnly) {
        if (response.ok && body?.status === "APPLIED" && body.command === "ticket.reissue-reviewed") setPhase("applied");
        else setError("아직 알 수 없습니다. 잠시 뒤 다시 확인해 주세요.");
        return;
      }
      if (response.status === 409 && (body?.code === "TICKET_RESULT_SUPERSEDED" || body?.code === "TICKET_REVISION_CHANGED" || body?.code === "TICKET_STATUS_CONFLICT")) {
        forgetOperatorReceipt(commandId);
        attempt.current = null;
        setPhase(body.code === "TICKET_RESULT_SUPERSEDED" ? "superseded" : "changed");
        return;
      }
      if (!response.ok) {
        if (prior && response.status === 403) {
          uncertain();
          setError("지금 권한으로는 링크를 볼 수 없습니다. 행사 담당자에게 권한을 확인해 주세요.");
        }
        else if (prior || response.status >= 500 || [408, 425, 429].includes(response.status)) uncertain();
        else if (response.status === 400 && (body?.field === "command" || body?.error === "지원하지 않는 참가자 작업입니다")) {
          setError("지금 서버에서는 티켓을 새로 발급할 수 없습니다. 조직 관리자에게 알려 주세요.");
        }
        else setError(typeof body?.error === "string" ? body.error : "티켓을 재발급하지 못했습니다.");
        return;
      }
      const ticket = body?.participant?.ticket;
      const prefix = `ET:${eventId}:T-`;
      if (body?.ticketRevision !== person.ticketRevision + 1 || body?.participant?.id !== person.id ||
          typeof ticket !== "string" || !ticket.startsWith(prefix) || !/^[A-Za-z0-9_-]{43}$/.test(ticket.slice(prefix.length))) {
        uncertain();
        return;
      }
      const publicBase = typeof body.ticketPublicBase === "string" ? body.ticketPublicBase : window.location.origin;
      const url = new URL(`${publicBase}/event/${encodeURIComponent(slug)}/ticket`);
      if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.search || url.hash) {
        uncertain();
        return;
      }
      url.searchParams.set("ticket", ticket);
      setLink(url.toString());
      acknowledgeOperatorReceipt(commandId);
      attempt.current = commandId;
      onIssued(body.ticketRevision);
      setPhase("issued");
    } catch (cause) {
      if (statusOnly) setError("확인하지 못했습니다. 연결을 확인한 뒤 다시 눌러 주세요.");
      else if (!prior && isOrganizationContextBlock(cause)) setError("작업 중인 조직을 확인한 뒤 다시 눌러 주세요.");
      else uncertain();
    } finally {
      window.clearTimeout(timeout);
      request.current = null;
      setBusy(false);
    }
  }

  async function showLatest() {
    if (busy || operator.changed) return;
    setBusy(true);
    setError("");
    try {
      if (await onRefresh()) onClose();
      else setError("최신 정보를 불러오지 못했습니다. 연결을 확인한 뒤 다시 눌러 주세요.");
    } finally {
      setBusy(false);
    }
  }

  /** 링크를 보여 준 뒤에는 확인할 일이 남지 않는다. 결과를 모르는 채 닫으면 「처리 결과 확인」에서 다시 받는다. */
  function settle() {
    if (phase === "issued" && attempt.current) forgetOperatorReceipt(attempt.current);
  }
  function close() { settle(); onClose(); }

  const name = person.name ? `${person.name}님` : "이름을 확인할 수 없는 참가자";
  const who = [person.company?.trim(), person.maskedPhone].filter(Boolean).join(" · ");
  const copyLink = useCopyAction(link, "링크 복사", (message) => { setError(message); if (!message) setCopied(true); });
  const view = phase === "confirm" ? {
    question: `${name}의 티켓을 새로 발급할까요?`,
    sub: <>{who ? <p>{who}</p> : null}<p>지금 티켓의 링크와 QR은 쓸 수 없게 됩니다.</p></>,
    secondary: { label: "취소", onPress: onClose },
    primary: { label: "새 티켓 발급", danger: true, onPress: () => void run() },
  } : unresolved ? {
    question: phase === "applied" ? "새 티켓이 발급됐습니다" : "발급됐는지 확인하지 못했습니다",
    sub: phase === "applied" ? `링크를 받아 ${name}에게 전달해 주세요.` : "링크를 다시 받아도 티켓이 두 번 발급되지 않습니다.",
    secondary: phase === "applied" ? undefined : { label: "처리됐는지 확인", onPress: () => void run(true) },
    primary: { label: "링크 받기", onPress: () => void run() },
  } : reviewRequired ? {
    question: phase === "changed" ? "그사이 티켓이나 참가 상태가 바뀌었습니다" : "발급한 티켓이 그사이 바뀌었습니다",
    sub: "새로 발급하지 않았습니다. 최신 정보를 보고 다시 해 주세요.",
    primary: { label: "최신 정보 보기", onPress: () => void showLatest() },
  } : {
    question: "새 티켓을 발급했습니다",
    sub: `링크를 복사해 ${name}에게 보내거나, 옆에 있으면 QR을 찍게 하세요.`,
    secondary: { label: "문자로 보내기", onPress: () => { settle(); router.push(buildApprovedMessageHandoffHref(eventId, [person.id])); } },
    primary: copyLink,
  };
  const quit = unresolved ? { ...QUIT_UNSURE, sub: "새 티켓이 이미 발급됐을 수 있습니다. 닫은 뒤 화면의 「처리 결과 확인」에서 볼 수 있습니다." }
    : phase === "issued" && !copied ? { question: "링크를 복사하지 않고 닫을까요?", sub: "닫으면 이 링크와 QR을 다시 볼 수 없습니다.", stay: "돌아가기", leave: "닫기" } : null;
  return (
    <StepDialog stepKey={phase} small alert form={false} question={view.question} sub={view.sub} busy={busy}
      error={operator.changed ? "작업 중인 조직이 바뀌었습니다. 조직을 확인한 뒤 계속해 주세요." : error} quit={quit} onClose={close}
      secondary={view.secondary && { ...view.secondary, disabled: phase !== "confirm" && operator.changed }}
      primary={{ ...view.primary, disabled: operator.changed || ("disabled" in view.primary && view.primary.disabled) }}>
      {phase === "issued" && !operator.changed ? <StepLink url={link} title={`${name}의 새 티켓`} /> : undefined}
    </StepDialog>
  );
}

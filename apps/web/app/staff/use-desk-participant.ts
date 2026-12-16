"use client";

import { useEffect, useState } from "react";
import { operatorFetch } from "../../lib/operator-context";

// The desk's read of one participant (name, phone, company, group, registration type and the
// form fields marked 「데스크에 표시」). Shared by the 최근 처리 drawer and the scan result overlay.
// Read-only: it never changes anyone's inside/outside state.

export type DeskParticipantDetail = {
  name: string; phone: string; company: string; group: string; registrationType: string;
  extras: { label: string; value: string }[];
};

export type DeskParticipantState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; detail: DeskParticipantDetail }
  | { status: "error"; message: string };

export function registrationTypeLabel(type: string): string {
  return type === "ONSITE" ? "현장 등록" : type === "PRE" ? "사전 등록" : "";
}

// 010-1234-5678 -> 010-****-5678. Anything that is not a plain phone number keeps only its last 4 digits.
export function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 7) return phone ? "****" : "";
  const tail = digits.slice(-4);
  const head = digits.slice(0, 3);
  return `${head}-****-${tail}`;
}

// Pass null (any empty id) to stay idle. The request aborts when the participant changes or the caller unmounts.
export function useDeskParticipant(target: { eventId: string; deskId: string; assignmentId: string; participantId: string } | null): DeskParticipantState {
  const eventId = target?.eventId ?? "";
  const deskId = target?.deskId ?? "";
  const assignmentId = target?.assignmentId ?? "";
  const participantId = target?.participantId ?? "";
  const enabled = Boolean(eventId && deskId && assignmentId && participantId);
  const [state, setState] = useState<DeskParticipantState>({ status: "idle" });
  useEffect(() => {
    if (!enabled) { setState({ status: "idle" }); return; }
    const controller = new AbortController();
    setState({ status: "loading" });
    (async () => {
      try {
        const res = await operatorFetch(
          `/api/events/${encodeURIComponent(eventId)}/desks/${encodeURIComponent(deskId)}/participants/${encodeURIComponent(participantId)}?assignmentId=${encodeURIComponent(assignmentId)}`,
          { cache: "no-store", signal: controller.signal });
        const data = (await res.json().catch(() => null)) as { participant?: DeskParticipantDetail; error?: string } | null;
        if (controller.signal.aborted) return;
        if (!res.ok || !data?.participant) { setState({ status: "error", message: data?.error || "참가자 정보를 불러오지 못했습니다." }); return; }
        setState({ status: "ready", detail: data.participant });
      } catch {
        if (!controller.signal.aborted) setState({ status: "error", message: "참가자 정보를 불러오지 못했습니다. 연결을 확인하세요." });
      }
    })();
    return () => controller.abort();
  }, [enabled, eventId, deskId, assignmentId, participantId]);
  return state;
}

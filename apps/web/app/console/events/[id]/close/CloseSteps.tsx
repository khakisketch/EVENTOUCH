"use client";

// 행사 마감: 승인 대기 → 열린 이벤트 → 만족도 평가 → 종료 → 보고서를 한 팝업에서 하나씩 묻고 끝낸다(owner 2026-12-28: 버튼마다 다른 화면에 나갔다 오지 않는다).
// 물어볼 것이 없는 질문은 건너뛴다. 종료한 행사에서 열면 보관만 묻는다. 결과 보고서의 ⋯와 행사 홈의 진행 단계가 같은 창을 연다.

import { useState } from "react";
import { useRouter } from "next/navigation";
import StepDialog from "../../../console-ui/StepDialog";
import { StepChoice, StepList, StepNote } from "../../../console-ui/StepParts";
import { DocumentIcon, MessageIcon } from "../../../console-ui/ConsoleIcons";
import { useEventSteps } from "../use-event-steps";
import { many } from "../../../../../lib/count-words";
import { reportAttendanceOf, type ReportAttendance } from "../../../../../lib/report-attendance";
import {
  archiveCalls, archiveWords, asksOf, closeFactsOf, closing, endCalls, endWords, lastChanceWords, leftWords, pendingCalls, reportTitle, type Can, type CloseAsk, type CloseFacts,
} from "./close-model";

const UNSURE = "참가자나 이벤트 기록 가운데 읽지 못한 것이 있어, 남은 일을 다 확인하지 못했습니다.";
type PendingPick = "approve" | "cancel" | "leave";
type Facts = CloseFacts & { attendance: ReportAttendance };
const ANYONE: Can = () => true;
const factsOf = (event: Record<string, unknown>, workspace: Record<string, unknown>): Facts => ({ ...closeFactsOf(event, workspace), attendance: reportAttendanceOf(workspace.participants) });

export default function CloseSteps({ eventId, can = ANYONE, onClose, onChanged, onReport }: {
  eventId: string; /** 이 계정이 보낼 수 있는 명령인지. */ can?: Can; onClose: () => void; /** 저장된 것이 바뀌었다. */ onChanged?: () => void;
  /** 보고서 화면에서 열었으면 만든 보고서를 그 자리에서 보인다. */ onReport?: (reportId: string) => void;
}) {
  const router = useRouter();
  // 권한은 창을 열 때의 것으로 끝까지 간다: 묻는 차례가 도중에 바뀌지 않는다.
  const [may] = useState(() => can);
  const { facts, first, failed, load, busy, error, setError, run: send } = useEventSteps(eventId, factsOf, onChanged);
  const [answered, setAnswered] = useState<CloseAsk[]>([]);
  const [pick, setPick] = useState<PendingPick | null>(null);
  const [made, setMade] = useState("");
  const [sentAt, setSentAt] = useState<CloseAsk | null>(null);

  if (!facts) {
    return failed
      ? <StepDialog stepKey="failed" small question="행사 정보를 불러오지 못했습니다" sub="연결을 확인한 뒤 다시 눌러 주세요." onClose={onClose} primary={{ label: "다시 불러오기", onPress: () => void load() }} />
      : <StepDialog stepKey="loading" small question="행사를 살펴보고 있습니다" onClose={onClose} />;
  }

  // 창을 열 때의 단계와 그때 물어볼 것의 수(진행 줄).
  const began = first ?? facts;
  const total = asksOf(began, began.stage, may).length;
  const asks = asksOf(facts, began.stage, may);
  const at = asks.find((ask) => !answered.includes(ask)) ?? asks[asks.length - 1];
  const left = asks.filter((ask) => !answered.includes(ask)).length;
  const progress = total > 1 && at !== "report" && at !== "done" ? Math.max(0, (total - left + 1) / total) : undefined;
  // 답만 하고 아무것도 보내지 않은 질문으로만 돌아간다.
  const last = [...answered].reverse().find((ask) => asks.includes(ask));
  const onBack = last && at !== "report" && at !== "done" ? () => { setError(""); setAnswered((current) => current.filter((ask) => ask !== last)); } : undefined;
  const next = (ask: CloseAsk) => { setError(""); setAnswered((current) => (current.includes(ask) ? current : [...current, ask])); };

  const base = `/console/events/${encodeURIComponent(eventId)}`;
  const go = (page: string) => { onClose(); router.push(page); };
  // 응답은 끊겼지만 새로 읽은 행사에 되어 있으면 다음 질문이 나온다: 앞 질문에서 난 오류를 거기에 보이지 않는다.
  const run: typeof send = (callsOf) => { setSentAt(at); return send(callsOf); };
  const common = { busy, error: sentAt === at ? error : "", onClose, onBack, progress };

  if (at === "early") {
    return (
      <StepDialog {...common} stepKey="early" question="아직 시작하지 않은 행사입니다. 마감할까요?" sub="마감한 행사는 다시 시작할 수 없습니다."
        secondary={{ label: "취소", onPress: onClose }} primary={{ label: "마감하기", onPress: () => next("early") }} />
    );
  }
  if (at === "pending") {
    const count = facts.pendingIds.length;
    const full = facts.room !== null && facts.room < count;
    return (
      <StepDialog {...common} stepKey="pending" question={`승인을 기다리는 사람이 ${many(count, "명")} 있습니다. 어떻게 할까요?`} sub="행사를 종료하면 더 바꿀 수 없습니다."
        primary={{
          label: pick === "approve" ? `${many(count, "명")} 승인하기` : pick === "cancel" ? `${many(count, "명")} 신청 취소하기` : "다음", disabled: !pick,
          onPress: () => { if (pick === "leave") next("pending"); else if (pick) void run((latest) => pendingCalls(latest, pick === "approve" ? "APPROVED" : "CANCELLED")); },
        }}
        link={{ label: "명단에서 한 명씩 보기", onPress: () => go(`${base}/participants?status=PENDING`) }}>
        <StepChoice title="모두 승인" data-choice="approve" selected={pick === "approve"} disabled={busy || full} onPress={() => setPick("approve")}
          note={full ? `정원이 ${facts.room}자리 남아 모두 승인할 수 없습니다. 명단에서 골라 주세요` : facts.confirmText ? "참가 확정이 되고, 확정 안내 문자가 나갑니다" : "참가 확정이 됩니다"} />
        <StepChoice title="모두 신청 취소" note="참가하지 않는 것으로 정리합니다" data-choice="cancel" selected={pick === "cancel"} disabled={busy} onPress={() => setPick("cancel")} />
        <StepChoice title="그대로 두기" note="승인 대기로 남습니다" data-choice="leave" selected={pick === "leave"} disabled={busy} onPress={() => setPick("leave")} />
      </StepDialog>
    );
  }
  if (at === "events") {
    const open = closing(facts, "events");
    const archiving = facts.stage === "ENDED";
    const must = archiving || open.some((item) => item.running);
    return (
      <StepDialog {...common} stepKey="events" question={`아직 열린 이벤트가 ${many(open.length, "개")} 있습니다. 닫을까요?`}
        sub={archiving ? "열어 둔 채로는 보관할 수 없습니다. 받은 답은 그대로 남습니다." : must ? "진행 중인 퀴즈를 끝내야 행사를 종료할 수 있습니다. 받은 답은 그대로 남습니다." : "닫으면 참가자가 더 참여할 수 없습니다. 받은 답은 그대로 남습니다."}
        primary={{ label: open.length > 1 ? `${many(open.length, "개")} 모두 닫기` : "이벤트 닫기", onPress: () => void run((latest) => closing(latest, "events").flatMap((item) => item.calls)) }}
        link={must ? undefined : { label: "그대로 두기", onPress: () => next("events") }}>
        <StepList label="열린 이벤트" items={open.map((item) => ({ key: item.key, title: item.title, note: item.kind }))} />
      </StepDialog>
    );
  }
  if (at === "survey") {
    const open = closing(facts, "survey");
    const received = open.reduce((sum, item) => sum + item.received, 0);
    return (
      <StepDialog {...common} stepKey="survey" question="만족도 평가는 계속 받을까요?" sub={received ? `지금까지 ${received}명이 답했습니다.` : "아직 답한 사람이 없습니다."}>
        <StepChoice title="계속 받기" note="행사가 끝난 뒤에도 참가자가 답할 수 있습니다" data-choice="keep" disabled={busy} onPress={() => next("survey")} />
        <StepChoice title="그만 받기" note="지금까지 받은 답만 남깁니다" data-choice="stop" disabled={busy} onPress={() => void run((latest) => closing(latest, "survey").flatMap((item) => item.calls))} />
      </StepDialog>
    );
  }
  if (at === "end") {
    const stuck = lastChanceWords(facts.attendance);
    return (
      <StepDialog {...common} stepKey="end" question="행사를 종료할까요?" sub="종료하면 되돌릴 수 없습니다. 문자 보내기와 보고서는 계속 쓸 수 있습니다."
        secondary={{ label: "취소", onPress: onClose }} primary={{ label: "행사 종료하기", onPress: () => void run(endCalls) }}
        link={stuck ? { label: "명단에서 먼저 확인하기", onPress: () => go(`${base}/participants?${facts.attendance.cancellationReview ? "ticket=review" : "attendance=REVIEW"}`) } : undefined}>
        <StepList label="종료하면 달라지는 것" items={endWords(facts).map((line) => ({ key: line, title: line }))} />
        {leftWords(facts) ? <StepNote>{leftWords(facts)}</StepNote> : null}
        {stuck ? <StepNote>{stuck}</StepNote> : null}
        {facts.unreadable ? <StepNote>{UNSURE}</StepNote> : null}
      </StepDialog>
    );
  }
  if (at === "report") {
    const again = facts.reports > 0;
    return (
      <StepDialog {...common} stepKey="report" question={again ? "지금 숫자로 보고서를 새로 만들까요?" : "결과 보고서를 만들까요?"}
        sub={again ? "전에 만든 보고서는 그때 숫자로 남아 있습니다." : "행사를 종료했습니다. 신청·입장·이벤트 결과가 지금 숫자로 담깁니다."}
        primary={{
          label: again ? "새로 만들기" : "보고서 만들기",
          onPress: () => void run((latest) => [{ command: "report.create", payload: { title: reportTitle(latest.name), expectedAttendance: latest.attendance } }]).then((done) => {
            if (!done) return;
            setMade(String((done.data.report as { id?: unknown } | undefined)?.id ?? ""));
            next("report");
          }),
        }}
        link={{ label: again ? "만들어 둔 보고서 쓰기" : "나중에 만들기", onPress: () => next("report") }} />
    );
  }
  if (at === "archive" && facts.unreadable) {
    // 서버도 거절한다(ARCHIVE_PRECONDITIONS_UNAVAILABLE): 되돌릴 수 없는 일이라 누르기 전에 말한다.
    return (
      <StepDialog {...common} stepKey="archive" question="지금은 행사를 보관할 수 없습니다" sub="참가자, 이벤트, 신청 받기 기록 가운데 읽지 못한 것이 있습니다. 다시 확인해도 같으면 조직 관리자에게 알려 주세요."
        secondary={{ label: "취소", onPress: onClose }} primary={{ label: "다시 확인", onPress: () => void run(() => []) }} />
    );
  }
  if (at === "archive") {
    return (
      <StepDialog {...common} stepKey="archive" question="행사를 보관할까요?" sub="보관하면 되돌릴 수 없습니다."
        secondary={{ label: "취소", onPress: onClose }} primary={{ label: "보관하기", onPress: () => void run(archiveCalls) }}>
        <StepList label="보관하면 달라지는 것" items={archiveWords(facts).map((line) => ({ key: line, title: line }))} />
      </StepDialog>
    );
  }
  if (at === "archived") {
    return <StepDialog stepKey="archived" small question="행사를 보관했습니다" sub="참가자 명단과 보고서는 언제든 볼 수 있습니다." onClose={onClose} primary={{ label: "확인", onPress: onClose }} />;
  }
  const has = made || facts.reports > 0;
  return (
    <StepDialog stepKey="done" question="행사를 마감했습니다" sub={made ? "결과 보고서도 만들었습니다." : undefined} onClose={onClose} primary={{ label: "확인", onPress: onClose }}>
      <StepChoice title={has ? "보고서 보기" : "보고서 만들러 가기"} note="글과 사진을 고치고 PDF로 저장합니다" icon={<DocumentIcon />} go data-choice="report"
        onPress={() => { if (made && onReport) { onReport(made); onClose(); } else go(`${base}/reports${made ? `#report-${encodeURIComponent(made)}` : ""}`); }} />
      <StepChoice title="참가자에게 문자 보내기" note="감사 인사나 만족도 평가를 보냅니다" icon={<MessageIcon />} go data-choice="message" onPress={() => go(`${base}/messages/compose`)} />
      {facts.events.length ? <StepNote>열어 둔 이벤트는 「이벤트 진행」에서 닫을 수 있습니다.</StepNote> : null}
    </StepDialog>
  );
}

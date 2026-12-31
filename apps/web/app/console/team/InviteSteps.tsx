"use client";

// 팀원 초대: 이름 → 이메일 → 역할 → 맡을 행사 → 이대로 초대할까요 → 초대 링크. 한 화면에 하나만 묻는다(owner 2026-12-28).
// 링크는 서버가 한 번만 알려 준다. 응답을 놓쳐 링크를 받지 못했으면 만들어 내지 않고, 다시 초대하는 길을 알려 준다.

import { useState } from "react";
import { acknowledgeOperatorReceipt, confirmsInvitation } from "../../../lib/operator-context";
import { forgetOperatorReceipt } from "../../../lib/operator-receipts";
import { useSafePost } from "../../../lib/use-safe-post";
import { useConsoleDraftGuard } from "../console-draft-guard";
import { sortTeamEventsForAssign, teamEventOptionLabel } from "../console-handoff";
import StepDialog, { type StepQuit } from "../console-ui/StepDialog";
import { StepLink, useCopyAction } from "../console-ui/StepLink";
import { StepChoice, StepInput, StepLine, StepNote } from "../console-ui/StepParts";

type InviteEvent = { id: string; name: string; stage: string; date?: string };
type Role = "MANAGER" | "AGENCY";
type Draft = { name: string; email: string; role: Role | ""; eventId: string };
type At = "name" | "email" | "role" | "event" | "review" | "link" | "lost";

const EMPTY: Draft = { name: "", email: "", role: "", eventId: "" };
const MANY = 8;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ROLES: { role: Role; title: string; note: string }[] = [
  { role: "MANAGER", title: "조직 구성원", note: "맡은 행사를 운영합니다" },
  { role: "AGENCY", title: "조직 소유자", note: "이 조직의 모든 행사와 팀, 설정을 관리합니다" },
];
const QUIT: StepQuit = { question: "초대를 그만둘까요?", sub: "적은 내용은 저장되지 않습니다.", stay: "계속하기", leave: "그만두기" };
const QUIT_SENT: StepQuit = { question: "확인하지 않고 닫을까요?", sub: "이미 초대됐을 수 있습니다. 닫은 뒤 화면 위쪽의 「처리 결과 확인」에서 볼 수 있습니다.", stay: "돌아가기", leave: "닫기" };
const QUIT_LINK: StepQuit = { question: "링크를 복사하지 않고 닫을까요?", sub: "닫으면 이 링크를 다시 볼 수 없습니다.", stay: "돌아가기", leave: "닫기" };

export default function InviteSteps({ events, onClose, onInvited }: {
  events: InviteEvent[]; onClose: () => void;
  /** 초대가 저장됐다: 뒤의 목록을 새로 읽는다. */ onInvited: (name: string) => void;
}) {
  const { post } = useSafePost();
  const [at, setAt] = useState<At>("name");
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [before, setBefore] = useState<Draft | null>(null);
  const [find, setFind] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [unsure, setUnsure] = useState(false);
  const [link, setLink] = useState("");
  const [copied, setCopied] = useState(false);
  const copy = useCopyAction(link, "링크 복사", (message) => { setError(message); if (!message) setCopied(true); });

  const name = draft.name.trim();
  const email = draft.email.trim();
  const dirty = JSON.stringify(draft) !== JSON.stringify(EMPTY);
  const open = at === "link" ? !copied : at !== "lost" && (dirty || busy || unsure);
  useConsoleDraftGuard(open, at === "link" ? "초대 링크는 한 번만 보입니다. 떠나면 이 링크를 다시 볼 수 없습니다." : unsure ? QUIT_SENT.sub : undefined);

  const order: At[] = ["name", "email", "role", ...(draft.role === "MANAGER" && events.length ? ["event" as const] : []), "review"];
  const progress = (step: At): number | undefined => (before ? undefined : (order.indexOf(step) + 1) / order.length);
  const go = (next: At) => { setError(""); setFind(""); setAt(next); };
  const put = (next: Partial<Draft>) => { setError(""); setDraft((current) => ({ ...current, ...next })); };
  const back = (step: At) => (before ? () => { setDraft(before); setBefore(null); go("review"); } : order.indexOf(step) > 0 ? () => go(order[order.indexOf(step) - 1]) : undefined);
  const edit = (step: At) => { setBefore(draft); go(step); };
  /** 답했다: 다음 질문으로 가거나, 한 줄만 고치던 중이면 요약으로 돌아간다. */
  const next = (step: At) => { const returning = before !== null; setBefore(null); go(returning ? "review" : order[order.indexOf(step) + 1]); };
  const common = { busy, error, quit: unsure ? QUIT_SENT : dirty ? QUIT : null, onClose };

  function pickRole(role: Role) {
    const changed = role !== draft.role;
    put({ role, ...(changed ? { eventId: "" } : {}) });
    // 구성원으로 정했으면 맡을 행사까지 묻는다. 고치던 중에 역할이 그대로면 바로 돌아간다.
    if (role === "MANAGER" && events.length && (changed || !before)) { setBefore(null); go("event"); return; }
    setBefore(null);
    go("review");
  }
  function pickEvent(eventId: string) { put({ eventId }); setBefore(null); go("review"); }

  async function invite() {
    if (busy || !draft.role) return;
    setBusy(true);
    setError("");
    const body = { name, email, role: draft.role, ...(draft.role === "MANAGER" && draft.eventId ? { eventId: draft.eventId } : {}) };
    const outcome = await post("/api/auth/invitations", (commandId) => ({ commandId, ...body }), (data) => confirmsInvitation(body, data));
    setBusy(false);
    if (outcome.ok) {
      setUnsure(false);
      setLink(`${window.location.origin}/invite/${encodeURIComponent(outcome.data.token as string)}`);
      onInvited(name);
      go("link");
      return;
    }
    if (outcome.code === "INVITATION_LINK_UNAVAILABLE") {
      if (outcome.commandId) { acknowledgeOperatorReceipt(outcome.commandId); forgetOperatorReceipt(outcome.commandId); }
      setUnsure(false);
      onInvited(name);
      go("lost");
      return;
    }
    setUnsure(outcome.uncertain);
    setError(outcome.uncertain ? "초대했는지 확인하지 못했습니다. 한 번 더 눌러도 두 번 초대되지 않습니다."
      : outcome.status === 403 ? "초대할 권한이 없습니다. 조직 소유자에게 부탁해 주세요."
        : outcome.code === "ORGANIZATION_CONTEXT_CHANGED" ? outcome.message : "초대하지 못했습니다. 적은 내용을 확인해 주세요.");
  }

  if (at === "name") {
    return (
      <StepDialog {...common} stepKey="name" progress={progress("name")} question="누구를 초대할까요?" onBack={back("name")} primary={{ label: before ? "바꾸기" : "다음", disabled: !name, onPress: () => next("name") }}>
        <StepInput id="invite-name" label="이름" placeholder="이름" maxLength={60} value={draft.name} onValue={(value) => put({ name: value })} />
      </StepDialog>
    );
  }
  if (at === "email") {
    return (
      <StepDialog {...common} stepKey="email" progress={progress("email")} question="이메일 주소가 무엇인가요?" sub={`${name}님이 이 주소로 로그인합니다.`} onBack={back("email")}
        primary={{ label: before ? "바꾸기" : "다음", disabled: !email, onPress: () => { if (EMAIL.test(email)) next("email"); else setError("이메일 주소를 다시 확인해 주세요."); } }}>
        <StepInput id="invite-email" label="이메일" placeholder="name@example.com" inputMode="email" autoCapitalize="none" spellCheck={false} maxLength={254} value={draft.email} onValue={(value) => put({ email: value })} />
      </StepDialog>
    );
  }
  if (at === "role") {
    return (
      <StepDialog {...common} stepKey="role" progress={progress("role")} question="어떤 역할로 초대할까요?" onBack={back("role")}>
        {ROLES.map((item) => <StepChoice key={item.role} title={item.title} note={item.note} selected={draft.role ? draft.role === item.role : undefined} data-choice={item.role} onPress={() => pickRole(item.role)} />)}
      </StepDialog>
    );
  }
  if (at === "event") {
    const word = find.trim().toLowerCase();
    const found = sortTeamEventsForAssign(events).filter((item) => item.name.toLowerCase().includes(word));
    return (
      <StepDialog {...common} stepKey="event" progress={progress("event")} question="어느 행사를 맡을까요?" sub="행사는 초대한 뒤에도 정할 수 있습니다." onBack={back("event") ?? (() => go("role"))} link={{ label: "나중에 정하기", onPress: () => pickEvent("") }}>
        {events.length > MANY ? <StepInput label="행사 찾기" look="box" placeholder="행사 이름으로 찾기" value={find} onValue={setFind} /> : null}
        {found.map((item) => <StepChoice key={item.id} title={item.name} note={teamEventOptionLabel(item).slice(item.name.length + 3)} selected={draft.eventId ? item.id === draft.eventId : undefined} data-choice={item.id} onPress={() => pickEvent(item.id)} />)}
        {found.length ? null : <StepNote>찾는 행사가 없습니다.</StepNote>}
      </StepDialog>
    );
  }
  if (at === "link") {
    return (
      <StepDialog stepKey="link" question={`${name}님을 초대했습니다`} sub="이 링크를 직접 보내 주세요. 초대 이메일은 가지 않고, 링크는 지금 한 번만 보입니다." error={error} quit={copied ? null : QUIT_LINK} onClose={onClose} primary={copy}>
        <StepLink url={link} title={`${name}님의 초대 링크`} />
      </StepDialog>
    );
  }
  if (at === "lost") {
    return (
      <StepDialog stepKey="lost" small question="초대는 됐지만 링크를 받지 못했습니다" sub={`연결이 끊겨 링크가 오지 않았습니다. 목록에서 ${name}님의 초대를 철회하고 다시 초대해 주세요.`} onClose={onClose} primary={{ label: "확인", onPress: onClose }} />
    );
  }
  const locked = busy || unsure;
  const event = events.find((item) => item.id === draft.eventId);
  return (
    <StepDialog {...common} stepKey="review" progress={1} question="이대로 초대할까요?" sub={draft.role === "AGENCY" ? "조직 소유자는 이 조직의 모든 행사와 팀, 설정을 관리할 수 있습니다." : "바꿀 것이 있으면 누르세요."}
      onBack={unsure ? undefined : () => go(order[order.length - 2])} primary={{ label: "초대하기", onPress: () => void invite() }}>
      <StepLine label="이름" value={name} disabled={locked} onPress={() => edit("name")} />
      <StepLine label="이메일" value={email} disabled={locked} onPress={() => edit("email")} />
      <StepLine label="역할" value={ROLES.find((item) => item.role === draft.role)?.title ?? ""} disabled={locked} onPress={() => edit("role")} />
      {draft.role === "MANAGER" ? <StepLine label="맡을 행사" value={event?.name ?? "나중에 정하기"} disabled={locked || !events.length} onPress={() => edit("event")} /> : null}
    </StepDialog>
  );
}

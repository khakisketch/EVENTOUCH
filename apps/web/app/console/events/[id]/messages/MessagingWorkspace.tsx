"use client";

// 보낸 내역(owner 시안 2026-12-29 1안): 제목 옆의 「메시지 보내기」 하나와 「보낼 예정」「보냄」 목록. 보내기·고치기·취소·결과 보기는 모두 팝업에서 끝난다.
// 이 파일은 행사를 읽고 어느 창을 띄울지만 정한다. 목록의 말은 shared/sent-model, 보내기의 규칙은 send/send-model, 쓰기는 shared/use-campaign-work가 갖는다.

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { consoleFetch, subscribeConsoleFreshness } from "../../../../../lib/console-api";
import { useLiveReload } from "../../../../../lib/live-changes";
import { hasValidScheduledInstant } from "../../../../../lib/message-attention";
import { loginHrefForLocation } from "../../../../auth-redirect";
import ProductButton from "../../../../ui/ProductButton";
import { consolePageHref } from "../../../console-navigation";
import { SendIcon } from "../../../console-ui/ConsoleIcons";
import ConsoleNotice from "../../../console-ui/ConsoleNotice";
import ConsolePage from "../../../console-ui/ConsolePage";
import ConsoleStatePanel from "../../../console-ui/ConsoleStatePanel";
import PageNotices from "../PageNotices";
import SentDetail, { type SentAsk } from "./list/SentDetail";
import SentHistory from "./list/SentHistory";
import SendSteps from "./send/SendSteps";
import { audience, canFix, editAnswers, sendStartFrom, type SendStart } from "./send/send-model";
import type { CampaignActionInput } from "./shared/campaign-actions";
import { listFamily } from "./shared/message-list-model";
import { asRecord, isOverdue, parseCampaign, recipientEligible, scheduleModeDefault, type Campaign, type WorkspaceState } from "./shared/message-model";
import { cancelSummary, confirmLines, retrySummary } from "./shared/message-summary";
import { SENT_VIEW, pressedAnswer, type SentView } from "./shared/sent-model";
import { useCampaignWork, type WorkKind } from "./shared/use-campaign-work";
import { parseMessagesBootstrap } from "./shared/use-messages-data";

/** 응답을 받지 못한 요청: 같은 요청을 다시 보내면 서버가 앞의 것과 견주어 한 번만 처리한다. */
const UNSURE_ANSWER = "처리됐는지 확인하지 못했습니다. 「같은 요청 다시 시도」를 눌러 주세요. 두 번 처리되지 않습니다.";
const FAILED = "메시지 정보를 불러오지 못했습니다.";
const CLOCK_MS = 30_000;

type Told = { text: string; tone: "success" | "warning" | "danger" };
type Asking = { id: string; kind: "retry" | "execute" | "cancel" };

export default function MessagingWorkspace({ eventId }: { eventId: string }) {
  const router = useRouter();
  const search = useSearchParams().toString();
  const attentionParam = new URLSearchParams(search).get("attention") === "1";
  const [state, setState] = useState<WorkspaceState>({ kind: "loading" });
  /** 마지막으로 읽은 내용을 보고 있다(다시 읽기에 실패했다). */
  const [stale, setStale] = useState(false);
  const [view, setView] = useState<SentView>({ ...SENT_VIEW, attention: attentionParam });
  const [told, setTold] = useState<Told | null>(null);
  /** 보고 있는 메시지. */
  const [openId, setOpenId] = useState("");
  const [asking, setAsking] = useState<Asking | null>(null);
  const [sending, setSending] = useState<SendStart | null>(null);
  /** 주소로 부른 보내기(명단에서 고른 사람, 템플릿): 행사를 다 읽은 뒤에 연다. */
  const [wanted, setWanted] = useState<SendStart | null>(null);
  /** 방금 이 화면에서 보내거나 예약한 것. */
  const [freshId, setFreshId] = useState("");
  const [, tick] = useState(0);
  const loaded = useRef(false);
  const alive = useRef(true);
  const popup = useRef(false);
  const clock = useRef<{ serverMs: number; receivedAt: number } | null>(null);
  /** 답을 듣지 못한 채 닫은 보내기. 목록에 나타나면 처리된 것이다. */
  const unheard = useRef("");
  /** 창을 닫고 초점이 갈 줄. */
  const focusRow = useRef("");
  const messageNow = (): number => (clock.current ? clock.current.serverMs + Math.max(0, performance.now() - clock.current.receivedAt) : Date.now());

  /** 행사를 다시 읽는다. 이미 읽은 것이 있으면 실패해도 지우지 않고, 옛 내용이라고만 알린다. */
  async function refresh(): Promise<boolean> {
    const fail = (message: string, reason?: "notFound"): boolean => {
      if (loaded.current) setStale(true); else setState({ kind: "failed", message, ...(reason ? { reason } : {}) });
      return false;
    };
    try {
      const [me, boot] = await Promise.all([
        consoleFetch("/api/auth/me", { cache: "no-store" }),
        consoleFetch(`/api/events/${encodeURIComponent(eventId)}/bootstrap?messageRecipientReview=1`, { cache: "no-store" }),
      ]);
      if (!alive.current) return false;
      if (me.status === 401 || boot.status === 401) {
        // 쓰던 창이 있으면 그대로 둔다: 누를 때 까닭을 말한다.
        if (!popup.current) router.push(loginHrefForLocation(window.location.pathname, window.location.search));
        return false;
      }
      const meData = await me.json().catch(() => null) as unknown;
      const bootstrapData = await boot.json().catch(() => null) as unknown;
      if (!alive.current) return false;
      const receivedAt = performance.now();
      const parsed = parseMessagesBootstrap({ eventId, meOk: me.ok, bootstrapOk: boot.ok, meData, bootstrapData });
      if (parsed.kind === "invalid") return fail(FAILED);
      if (parsed.kind === "notFound") return fail("행사를 찾을 수 없습니다.", "notFound");
      const serverMs = Date.parse(parsed.ready.messageSchedule?.observedAt ?? "");
      clock.current = Number.isFinite(serverMs) ? { serverMs, receivedAt } : null;
      loaded.current = true;
      setState(parsed.ready);
      setStale(false);
      return true;
    } catch {
      return alive.current ? fail("연결하지 못했습니다. 다시 시도하세요.") : false;
    }
  }
  const reload = useRef(refresh);
  useEffect(() => { reload.current = refresh; popup.current = sending !== null || openId !== ""; });
  useEffect(() => {
    alive.current = true;
    void reload.current();
    return () => { alive.current = false; };
  }, []);

  /** 「확인할 것만」에서 나온다: 주소에도 남기지 않는다. */
  const showAll = () => { const url = new URL(window.location.href); url.searchParams.delete("attention"); window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash); };
  /** 방금 보낸 것의 줄이 보이는 목록으로 바꾸고 그 줄을 도드라지게 한다. */
  const point = (id: string) => {
    setFreshId(id);
    if (attentionParam) showAll();
    setView({ ...SENT_VIEW, channel: listFamily((state.kind === "ready" ? state.campaigns : []).find((item) => item.id === id)?.channel ?? "") });
  };
  const work = useCampaignWork(eventId, {
    made: new Set(state.kind === "ready" && !sending ? state.campaigns.map((item) => item.id) : []),
    reload: () => reload.current(),
    onSettled: () => { setTold(null); void reload.current(); },
    onMade: (id) => {
      if (unheard.current !== id) return;
      unheard.current = "";
      point(id);
      setTold({ text: "확인했습니다. 앞서 누른 보내기가 처리되어 아래 목록에 있습니다.", tone: "success" });
    },
    onChecked: () => setTold({ text: "업체에서 확인한 결과를 적었습니다. 휴대폰에 도착했다는 뜻은 아닙니다.", tone: "success" }),
  });

  // 다른 곳에서 바뀐 것을 조용히 따라간다. 묻는 중이거나 누른 일이 끝나지 않았으면 기다린다.
  const held = asking !== null || work.busy !== null;
  useEffect(() => subscribeConsoleFreshness(() => { if (!held) void reload.current(); }), [held]);
  useLiveReload(eventId, () => reload.current(), { held });
  // 예약 시각이 지나면 「지금 보내기」가 나오도록 화면의 시계만 움직인다.
  const waitingClock = state.kind === "ready" && state.campaigns.some((campaign) => campaign.status === "SCHEDULED" && hasValidScheduledInstant(campaign.scheduled) && Date.parse(campaign.scheduled) > messageNow());
  useEffect(() => {
    if (!waitingClock) return;
    const timer = window.setInterval(() => tick((count) => count + 1), CLOCK_MS);
    return () => window.clearInterval(timer);
  }, [waitingClock]);

  // 주소로 부른 창은 한 번만 연다: 새로 고치거나 뒤로 와도 다시 열리지 않게 주소에서 지운다.
  useEffect(() => {
    const url = new URL(window.location.href);
    const start = sendStartFrom(url.search);
    if (!start) return;
    for (const key of ["send", "copy", "edit", "template", "to", "status"]) url.searchParams.delete(key);
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    setWanted(start);
  }, [search]);
  useEffect(() => {
    if (!wanted || state.kind !== "ready") return;
    setWanted(null);
    if (!state.canManage || !state.canWriteMessages || state.stage === "ARCHIVED") return;
    const missing = wanted.kind === "copy" && !state.campaigns.some((item) => item.id === wanted.id) ? "가져올 메시지를 찾지 못했습니다."
      : wanted.kind === "people" && !state.participants.some((person) => wanted.ids.includes(person.id) && recipientEligible(person)) ? "고른 사람에게는 보낼 수 없습니다. 신청을 취소했거나 명단에 없습니다." : "";
    if (missing) setTold({ text: missing, tone: "warning" }); else setSending(wanted);
  }, [wanted, state]);
  // 왼쪽 메뉴의 숫자(확인 필요)는 같은 화면에서 주소만 바꾼다.
  useEffect(() => { setView((current) => (current.attention === attentionParam ? current : { ...SENT_VIEW, attention: attentionParam })); }, [attentionParam]);
  useEffect(() => {
    if (!focusRow.current || sending || openId) return;
    const row = document.getElementById(`campaign-${focusRow.current}`);
    focusRow.current = "";
    if (!row) return;
    row.scrollIntoView({ block: "nearest" });
    row.focus({ preventScroll: true });
  });

  if (state.kind !== "ready") {
    return (
      <ConsolePage pageId="messages" eventId={eventId}>
        {state.kind === "loading" ? <ConsoleStatePanel kind="loading" shape="list" message="메시지 정보를 불러오고 있습니다." />
          : <ConsoleStatePanel kind="failed" message={state.message} reason={state.reason} onRetry={() => { setState({ kind: "loading" }); void refresh(); }} />}
      </ConsolePage>
    );
  }
  if (!state.canManage) return <ConsolePage pageId="messages" eventId={eventId}><ConsoleNotice tone="danger" role="alert">메시지 발송을 관리할 운영 권한이 없습니다.</ConsoleNotice></ConsolePage>;

  const archived = state.stage === "ARCHIVED";
  const locked = archived || !state.canWriteMessages;
  const nowMs = messageNow();
  const everyone = new Set(audience(state.participants, "approved").map((person) => person.id));
  const blocked = new Map(state.messageSchedule?.blocked.map((item) => [item.id, item]));
  const inputOf = (campaign: Campaign): CampaignActionInput => ({
    nowMs, blocked: blocked.get(campaign.id), busy: work.busy !== null, messagesLocked: locked, otherHistoryReceipt: work.otherWork,
    retryAmbiguous: work.holding("retry", campaign.id), syncAmbiguous: work.holding("sync", campaign.id), cancelAmbiguous: work.holding("cancel", campaign.id),
  });
  const open = state.campaigns.find((item) => item.id === openId);
  /** 앞 메시지의 결과가 다른 메시지의 창에 따라 나오지 않게, 창을 열고 닫을 때마다 지운다. 창을 닫으면 보던 쪽(알림톡 | 문자)에 남는다. */
  const show = (id: string) => {
    setTold(null); setAsking(null); setFreshId(""); setOpenId(id);
    const shown = state.campaigns.find((item) => item.id === id);
    if (shown) setView((current) => ({ ...current, channel: listFamily(shown.channel) }));
  };
  const start = (next: SendStart) => { show(""); setSending(next); };

  async function act(kind: WorkKind, campaign: Campaign, auto = false) {
    if (!auto) setTold(null);
    const outcome = await work.run(kind, campaign.id, auto);
    if (!outcome || auto || !alive.current) return;
    if (!outcome.ok) { setTold({ text: outcome.uncertain ? UNSURE_ANSWER : outcome.message, tone: "danger" }); return; }
    const message = asRecord(outcome.data.message) ?? {};
    if (kind === "sync") {
      const unsure = asRecord(message.providerSubmission) !== null;
      setTold({ tone: unsure ? "warning" : "success", text: unsure ? "발송 업체가 받았는지 아직 확인하지 못했습니다. 잠시 뒤 다시 확인해 주세요."
        : message.status === "SENDING" ? "확인했습니다. 아직 도착 소식이 오지 않은 사람이 있습니다. 잠시 뒤 다시 확인해 주세요." : "도착 결과를 새로 확인했습니다." });
    } else if (kind === "retry") {
      const made = parseCampaign(message);
      const answer = made ? pressedAnswer(made) : null;
      if (answer) setTold({ text: answer.text, tone: answer.ok ? "success" : "warning" });
    } else if (Number(message.recipientChangeCount) > 0) {
      setTold({ text: "취소했습니다. 보내려면 「이 내용으로 새로 보내기」를 눌러 받는 사람을 다시 골라 주세요.", tone: "success" });
    } else {
      setTold({ text: `${campaign.status === "SCHEDULED" ? "예약을" : "보내기를"} 취소했습니다. 이 메시지는 나가지 않습니다.`, tone: "success" });
      focusRow.current = campaign.id;
      setOpenId("");
    }
  }

  const ask = (campaign: Campaign): SentAsk | null => {
    if (asking?.id !== campaign.id) return null;
    const busy = work.busy !== null;
    const scheduled = campaign.status === "SCHEDULED";
    if (asking.kind === "cancel") return { title: scheduled ? "예약을 취소할까요?" : "보내기를 취소할까요?", summary: confirmLines(cancelSummary(campaign)), confirmLabel: scheduled ? "예약 취소" : "보내기 취소", cancelLabel: "그대로 두기", danger: true, busy };
    const now = asking.kind === "execute";
    return {
      title: now ? "지금 보낼까요?" : "다시 보낼까요?", confirmLabel: now ? "지금 보내기" : "다시 보내기", busy,
      summary: confirmLines(work.holding("retry", campaign.id) ? `〈${campaign.title}〉 앞서 누른 것이 처리되지 않았다면 이번에 나갑니다. 받는 사람과 내용은 처음 그대로이고, 두 번 나가지 않습니다.` : retrySummary(campaign, asking.kind)),
    };
  };
  const close = (sent?: { id: string; look?: boolean; unsure?: boolean }) => {
    setSending(null);
    if (!sent) return;
    if (sent.unsure) { unheard.current = sent.id; void refresh(); return; }
    point(sent.id);
    if (sent.look) setOpenId(sent.id); else focusRow.current = sent.id;
  };
  const busyPopup = open !== undefined || sending !== null;

  return (
    <ConsolePage pageId="messages" eventId={eventId}
      headerActions={locked ? undefined : <ProductButton type="button" variant="primary" icon={<SendIcon />} aria-haspopup="dialog" data-send-open="" onClick={() => start({ kind: "new" })}>메시지 보내기</ProductButton>}>
      <PageNotices done={!busyPopup && told?.tone === "success" ? told.text : undefined} problem={!busyPopup && told?.tone === "danger" ? told.text : undefined}
        news={!busyPopup && told?.tone === "warning" ? <ConsoleNotice tone="warning" role="status" action={{ label: "닫기", onClick: () => setTold(null) }}>{told.text}</ConsoleNotice> : undefined}
        onClear={() => setTold(null)} stale={stale} onReload={() => void refresh()} archived={archived} locked={!state.canWriteMessages && "메시지를 보내려면"} />
      {!sending && (work.otherSend || work.otherWork) ? <ConsoleNotice tone="warning" role="status">앞서 누른 일이 처리됐는지 먼저 확인해 주세요. 화면 위의 「처리 결과 확인」에서 메시지를 다시 보내지 않고 확인할 수 있습니다.</ConsoleNotice> : null}
      <SentHistory campaigns={state.campaigns} everyone={everyone} view={view} nowMs={nowMs} blocked={blocked} inputOf={inputOf} canWrite={!locked} freshId={freshId} onOpen={show}
        onView={(next) => { if (next.attention === false && attentionParam) showAll(); setView((current) => ({ ...current, ...next })); }}
        late={locked ? [] : state.campaigns.filter((campaign) => isOverdue(campaign, nowMs) && (campaign.simulate || campaign.scheduleMode !== "AUTO"))} />
      {open && !sending ? (
        <SentDetail key={open.id} campaign={open} eventId={eventId} event={{ name: state.eventName, date: state.eventDate, ...state.eventMeta }} everyone={everyone} input={inputOf(open)} busyAction={work.busy}
          autoReady={scheduleModeDefault(state.messageSchedule, state.integrations.connected) === "AUTO"} alimtalkReady={state.integrations.alimtalkReady} observedAt={state.messageSchedule?.observedAt ?? ""} canFix={canFix(editAnswers(open, state), state)}
          notice={told && told.tone !== "danger" ? { message: told.text, kind: told.tone } : null} problem={told?.tone === "danger" ? told.text : null} ask={ask(open)} check={work.check}
          onClose={() => { focusRow.current = open.id; show(""); }} onRefresh={() => void refresh()}
          onStage={(kind) => { setTold(null); setAsking({ id: open.id, kind }); }} onCancelAsk={() => setAsking(null)}
          onConfirm={() => { if (asking) void act(asking.kind === "cancel" ? "cancel" : "retry", open).finally(() => { if (alive.current) setAsking(null); }); }}
          onSync={(campaign, auto) => void act("sync", campaign, auto)}
          onCopy={(campaign) => start({ kind: "copy", id: campaign.id })}
          onEdit={(campaign, step) => start({ kind: "edit", id: campaign.id, step, renew: blocked.has(campaign.id) })} />
      ) : null}
      {sending ? (
        <SendSteps key={JSON.stringify(sending)} eventId={eventId} facts={state} campaigns={state.campaigns} start={sending} clock={messageNow}
          locked={(mine) => (locked ? "이 행사에서는 보낼 수 없습니다. 이 계정의 권한이 바뀌었거나 행사를 보관했습니다."
            : work.unanswered(mine, sending.kind === "edit") ? "앞서 보낸 요청이 처리됐는지 먼저 확인해 주세요. 이 창을 닫으면 화면 위쪽의 「처리 결과 확인」에서 볼 수 있습니다." : "")}
          onClose={close} onBack={sending.kind === "edit" ? () => { const id = sending.id; setSending(null); setOpenId(id); } : undefined}
          onSent={(made) => { setState((current) => (current.kind === "ready" ? { ...current, campaigns: [made, ...current.campaigns.filter((item) => item.id !== made.id)] } : current)); void reload.current(); }}
          onRefresh={() => reload.current()} onConnect={() => router.push("/console/team#team-operations")}
          onTemplates={() => router.push(consolePageHref("messageTemplates", eventId) ?? "/console")} onRoster={() => router.push(consolePageHref("participants", eventId) ?? "/console")} />
      ) : null}
    </ConsolePage>
  );
}

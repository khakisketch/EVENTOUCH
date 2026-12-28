"use client";

// 새 행사 만들기: 이름 → 날짜 → 시간 → 고객사 → 이대로 만들까요 → 「신청을 받을까요?」. 한 화면에 하나만 묻고, 신청도 같은 자리에서 열린다
// (owner 2026-12-28). 지난 행사 복사도 같은 창에서 시작한다. 만들 수 있는지와 주소가 겹치는지는 서버가 정한다.

import { useMemo, useState } from "react";
import { roParticle } from "../../lib/korean-particle.cjs";
import { confirmsClientSave, confirmsEventCreation } from "../../lib/operator-context";
import { useOrganizationReceipts } from "../../lib/use-organization-receipts";
import { useSafePost } from "../../lib/use-safe-post";
import { useConsoleDraftGuard } from "./console-draft-guard";
import StepDialog, { QUIT_MAKING, type StepQuit } from "./console-ui/StepDialog";
import { StepAdd, StepChips, StepChoice, StepInput, StepLine, StepNote, TimeRange } from "./console-ui/StepParts";
import {
  DATE_CHIPS, TIME_CHOICES, awayWords, chipDate, copyName, copySlug, nextSlug, randomSlug, sameName, sourceList, suggestedSlug, type EventSource,
} from "./create-event-model";
import IntakeSteps from "./events/[id]/form/IntakeSteps";
import { SLUG, clockWords, dayWords, rangeProblem, slugProblem } from "./events/[id]/settings/setup-model";

type Client = { id: string; name: string };
type Draft = { name: string; date: string; start: string; end: string; clientId: string; /** 비어 있으면 이름에서 만든 주소를 쓴다. */ slug: string };
type At = "source" | "name" | "date" | "time" | "clock" | "client" | "newClient" | "review" | "slug";

const EMPTY: Draft = { name: "", date: "", start: "", end: "", clientId: "", slug: "" };
const MANY = 8;
const WAITING = ["event.create", "event.duplicate", "client.save"];
const QUIT_UNSURE: Record<"event" | "client", StepQuit> = {
  event: { question: "확인하지 않고 닫을까요?", sub: "행사가 이미 만들어졌을 수 있습니다. 닫은 뒤에 행사 목록에서 확인해 주세요.", stay: "돌아가기", leave: "닫기" },
  client: { question: "확인하지 않고 닫을까요?", sub: "고객사가 이미 등록됐을 수 있습니다. 닫은 뒤에 고객사 화면에서 확인해 주세요.", stay: "돌아가기", leave: "닫기" },
};

export default function CreateEventDialog({ publicBase, clients, sources = [], onClose, onCreated, onClientRegistered }: {
  /** 참가자에게 알리는 주소. */ publicBase: string | null; clients: Client[]; /** 복사할 수 있는 행사. */ sources?: EventSource[]; onClose: () => void;
  /** 다 끝나고 창을 닫을 때 만든 행사로 간다. */ onCreated: (eventId: string) => void; onClientRegistered?: (client: Client) => void;
}) {
  const { post, sent } = useSafePost();
  const receipts = useOrganizationReceipts();
  const [at, setAt] = useState<At>("name");
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [source, setSource] = useState<EventSource | null>(null);
  const [fallback] = useState(randomSlug);
  // 「이대로 만들까요?」에서 한 줄만 고치는 중이면 다 고친 뒤 그리로 돌아간다. 그때까지 적은 것은 before로 되돌릴 수 있다.
  const [before, setBefore] = useState<Draft | null>(null);
  const [added, setAdded] = useState<Client[]>([]);
  const [clientName, setClientName] = useState("");
  const [find, setFind] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [unsure, setUnsure] = useState<"" | "event" | "client">("");
  const [made, setMade] = useState("");

  const dirty = JSON.stringify(draft) !== JSON.stringify(EMPTY) || source !== null || clientName.trim() !== "";
  useConsoleDraftGuard(!made && (dirty || busy || unsure !== ""), unsure ? QUIT_UNSURE[unsure].sub : undefined);
  const allClients = useMemo(
    () => [...clients, ...added.filter((item) => !clients.some((client) => client.id === item.id))].sort((a, b) => a.name.localeCompare(b.name, "ko-KR")),
    [clients, added],
  );

  if (made) return <IntakeSteps eventId={made} publicBase={publicBase} start="ask" onClose={() => onCreated(made)} />;

  const slug = draft.slug || suggestedSlug(draft.name, fallback);
  const order: At[] = source ? ["source", "name", "date", "review"] : ["name", "date", "time", ...(allClients.length ? ["client" as const] : []), "review"];
  const progress = (step: At): number | undefined => (before ? undefined : (order.indexOf(step) + 1) / order.length);
  const go = (next: At) => { setError(""); setFind(""); setAt(next); };
  const put = (next: Partial<Draft>) => { setError(""); setDraft((current) => ({ ...current, ...next })); };
  /** 답했다: 다음 질문으로 가거나, 한 줄만 고치던 중이면 요약으로 돌아간다. */
  const next = (step: At, answer: Partial<Draft> = {}) => { put(answer); setBefore(null); go(before ? "review" : order[order.indexOf(step) + 1]); };
  const back = (step: At) => (before ? () => { setDraft(before); setBefore(null); go("review"); } : order.indexOf(step) > 0 ? () => go(order[order.indexOf(step) - 1]) : undefined);
  const edit = (step: At) => { setBefore(draft); go(step); };
  const quit = unsure ? QUIT_UNSURE[unsure] : dirty ? QUIT_MAKING : null;
  const common = { busy, error, quit, onClose };
  const waiting = receipts.some((item) => WAITING.includes(item.command) && !sent(item.commandId));
  const WAIT = "앞서 보낸 요청의 결과를 아직 확인하지 못했습니다. 이 창을 닫고 화면 위쪽의 확인 칸을 먼저 봐 주세요.";

  async function create() {
    if (busy) return;
    if (waiting) { setError(WAIT); return; }
    setBusy(true);
    setError("");
    const body = { name: draft.name.trim(), slug, ...(source ? {} : { clientId: draft.clientId || null }), date: draft.date, start: draft.start, end: draft.end, capacity: source?.capacity ?? 0 };
    const outcome = await post(source ? `/api/events/${encodeURIComponent(source.id)}/duplicate` : "/api/events", (commandId) => ({ commandId, ...body }), (data) => confirmsEventCreation(body, data));
    setBusy(false);
    if (outcome.ok) { setMade((outcome.data.event as { id: string }).id); return; }
    setUnsure(outcome.uncertain ? "event" : "");
    if (outcome.uncertain) setError("행사가 만들어졌는지 확인하지 못했습니다. 한 번 더 눌러도 행사가 두 개 생기지 않습니다.");
    else if (outcome.status === 409 && outcome.field === "slug") {
      const free = nextSlug(slug);
      setDraft((current) => ({ ...current, slug: free }));
      setError(`이미 쓰는 주소라서 「${free}」${roParticle(free)} 바꿨습니다. 한 번 더 눌러 주세요.`);
    } else setError(outcome.message);
  }

  async function addClient() {
    if (busy) return;
    if (waiting) { setError(WAIT); return; }
    setBusy(true);
    setError("");
    const body = { name: clientName.trim(), contact: "", email: "" };
    const outcome = await post("/api/clients", (commandId) => ({ commandId, ...body }), (data) => confirmsClientSave(body, data));
    setBusy(false);
    setUnsure(!outcome.ok && outcome.uncertain ? "client" : "");
    if (!outcome.ok) { setError(outcome.uncertain ? "고객사가 등록됐는지 확인하지 못했습니다. 한 번 더 눌러도 두 번 등록되지 않습니다." : outcome.message); return; }
    const client = { id: (outcome.data.client as { id: string }).id, name: body.name };
    // 행사를 만들지 않고 닫아도 고객사는 남는다.
    setAdded((current) => [...current, client]);
    onClientRegistered?.(client);
    setClientName("");
    setBefore(null);
    put({ clientId: client.id });
    go("review");
  }

  if (at === "source") {
    const found = sourceList(sources, find);
    return (
      <StepDialog {...common} stepKey="source" progress={before ? undefined : 0.25} question="어느 행사를 복사할까요?" sub="신청서, 공지, 일정, 퀴즈·투표, 부스를 가져옵니다." onBack={() => { setSource(null); go("name"); }}>
        {sources.length > MANY ? <StepInput label="행사 찾기" look="box" placeholder="행사 이름이나 고객사로 찾기" value={find} onValue={setFind} /> : null}
        {found.map((item) => (
          <StepChoice key={item.id} title={item.name} note={[dayWords(item.date, true), item.clientName].filter(Boolean).join(" · ")} go onPress={() => {
            setSource(item);
            setDraft({ name: copyName(item.name), date: "", start: item.start || "09:00", end: item.end || "18:00", clientId: "", slug: copySlug(item.slug) });
            go("name");
          }} />
        ))}
        {found.length ? null : <StepNote>찾는 행사가 없습니다.</StepNote>}
      </StepDialog>
    );
  }
  if (at === "name") {
    const twin = sameName(sources, draft.name);
    return (
      <StepDialog {...common} stepKey="name" progress={progress("name")} question="행사 이름이 무엇인가요?" sub="참가자 휴대폰에도 이 이름이 보입니다." onBack={back("name")}
        primary={{ label: before ? "바꾸기" : "다음", disabled: !draft.name.trim(), onPress: () => next("name") }}
        link={!before && !source && sources.length ? { label: "지난 행사 복사하기", onPress: () => go("source") } : undefined}>
        <StepInput label="행사 이름" value={draft.name} onValue={(name) => put({ name })} />
        {twin ? <StepNote>같은 이름의 행사가 이미 있습니다({dayWords(twin.date, true)}).</StepNote> : null}
      </StepDialog>
    );
  }
  if (at === "date") {
    const words = dayWords(draft.date, true);
    return (
      <StepDialog {...common} stepKey="date" progress={progress("date")} question="언제 하나요?" onBack={back("date")} primary={{ label: before ? "바꾸기" : "다음", disabled: !words, onPress: () => next("date") }}>
        <StepInput label="행사 날짜" type="date" look="row" value={draft.date} onValue={(date) => put({ date })} />
        <StepChips label="자주 쓰는 날짜" items={DATE_CHIPS} onPick={(chip) => put({ date: chipDate(chip) })} />
        {words ? <StepNote>{words} · {awayWords(draft.date)}</StepNote> : null}
      </StepDialog>
    );
  }
  if (at === "time") {
    return (
      <StepDialog {...common} stepKey="time" progress={progress("time")} question="몇 시부터 몇 시까지 하나요?" onBack={back("time")}>
        {TIME_CHOICES.map((item) => (
          <StepChoice key={item.key} title={item.title} note={clockWords(item.start, item.end)} selected={before ? draft.start === item.start && draft.end === item.end : undefined} data-choice={item.key} onPress={() => next("time", { start: item.start, end: item.end })} />
        ))}
        <StepChoice title="직접 정하기" go data-choice="own" onPress={() => { if (!draft.start) put({ start: "09:00", end: "18:00" }); go("clock"); }} />
      </StepDialog>
    );
  }
  if (at === "clock") {
    const problem = rangeProblem(draft.start, draft.end);
    return (
      <StepDialog {...common} stepKey="clock" error={error || problem} progress={progress("time")} question="몇 시부터 몇 시까지 하나요?" onBack={() => go("time")} primary={{ label: before ? "바꾸기" : "다음", disabled: Boolean(problem), onPress: () => next("time") }}>
        <TimeRange start={draft.start} end={draft.end} onValue={put} />
      </StepDialog>
    );
  }
  if (at === "client") {
    const word = find.trim().toLowerCase();
    const found = allClients.filter((item) => item.name.toLowerCase().includes(word));
    return (
      <StepDialog {...common} stepKey="client" progress={progress("client")} question="어느 고객사의 행사인가요?" onBack={back("client")} link={{ label: "고객사 없이 만들기", onPress: () => next("client", { clientId: "" }) }}>
        {allClients.length > MANY ? <StepInput label="고객사 찾기" look="box" placeholder="고객사 이름으로 찾기" value={find} onValue={setFind} /> : null}
        {found.map((item) => <StepChoice key={item.id} title={item.name} selected={before ? item.id === draft.clientId : undefined} onPress={() => next("client", { clientId: item.id })} />)}
        {found.length ? null : <StepNote>찾는 고객사가 없습니다.</StepNote>}
        <StepAdd onPress={() => { setClientName(find.trim()); go("newClient"); }}>새 고객사</StepAdd>
      </StepDialog>
    );
  }
  if (at === "newClient") {
    return (
      <StepDialog {...common} stepKey="new-client" question="고객사 이름을 적어 주세요" sub="담당자와 이메일은 고객사 화면에서 더 적을 수 있습니다."
        onBack={unsure ? undefined : () => { setClientName(""); if (allClients.length) go("client"); else { setBefore(null); go("review"); } }}
        primary={{ label: "고객사 등록", disabled: !clientName.trim(), onPress: () => void addClient() }}>
        <StepInput label="고객사 이름" value={clientName} maxLength={80} disabled={unsure === "client"} onValue={(value) => { setError(""); setClientName(value); }} />
      </StepDialog>
    );
  }
  if (at === "slug") {
    return (
      <StepDialog {...common} stepKey="slug" error={error || slugProblem(draft.slug)} question="참가자 페이지 주소를 적어 주세요" sub="영문 소문자와 숫자, 줄표(-)만 쓸 수 있습니다." onBack={back("slug")}
        primary={{ label: "바꾸기", disabled: !SLUG.test(draft.slug), onPress: () => next("slug") }}>
        <StepInput label="참가자 페이지 주소" value={draft.slug} maxLength={50} autoCapitalize="none" spellCheck={false} onValue={(value) => put({ slug: value.trim().toLowerCase() })} />
        <StepNote>{`참가자가 여는 주소: …/event/${draft.slug || "주소"}`}</StepNote>
      </StepDialog>
    );
  }
  const locked = busy || unsure !== "";
  const client = source ? source.clientName : allClients.find((item) => item.id === draft.clientId)?.name ?? "";
  return (
    <StepDialog {...common} stepKey="review" progress={1} question={source ? "이대로 복사할까요?" : "이대로 만들까요?"} sub={source ? undefined : "바꿀 것이 있으면 누르세요."} onBack={unsure ? undefined : () => go(order[order.length - 2])}
      primary={{ label: source ? "행사 복사" : "행사 만들기", onPress: () => void create() }}>
      <StepLine label="행사 이름" value={draft.name.trim()} disabled={locked} onPress={() => edit("name")} />
      <StepLine label="날짜" value={dayWords(draft.date, true)} disabled={locked} onPress={() => edit("date")} />
      <StepLine label="시간" value={clockWords(draft.start, draft.end)} disabled={locked} onPress={() => edit("time")} />
      <StepLine label="고객사" value={client || "없음"} disabled={locked || source !== null} onPress={() => edit(allClients.length ? "client" : "newClient")} />
      <StepLine label="참가자 페이지 주소" value={`…/event/${slug}`} disabled={locked} onPress={() => { edit("slug"); setDraft((current) => ({ ...current, slug })); }} />
      {source ? <StepNote>{`「${source.name}」에서 신청서, 공지, 일정, 퀴즈·투표, 부스를 가져옵니다. 참가자와 기록, 추첨, 사진과 첨부 파일은 가져오지 않습니다.`}</StepNote> : null}
    </StepDialog>
  );
}

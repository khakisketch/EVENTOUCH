"use client";

// 부스를 더하고, 고치고, 쉬고, 지우고, 방문 기록을 바로잡는 창. 한 화면에 하나만 묻고, 고칠 때는 고른 것 하나만 바로 저장한다.

import { useState } from "react";
import { eulParticle } from "../../../../../lib/korean-particle.cjs";
import { whenWords } from "../../../../../lib/when-words";
import StepDialog, { QUIT_EDITING, QUIT_MAKING, type StepAction } from "../../../console-ui/StepDialog";
import { StepChips, StepChoice, StepInput, StepLine, StepNote, StepRow } from "../../../console-ui/StepParts";
import EventAsk, { ReleaseKeeper } from "../EventAsk";
import PhotoPick from "../settings/PhotoPick";
import { movedKey, movedWords } from "../moved-answer";
import { useEventSteps } from "../use-event-steps";
import type { Call } from "../operations/gate-model";
import {
  LIMIT_MAX, MODE_CHOICES, NAME_MAX, REASON_MAX, TICKET_CHOICES, TICKET_MAX, VISITS_SHOWN, ZONE_MAX, boothFactsOf, boothName, capacityWord, hoursFrom, hoursWord, modeWord, newBooth, removeBoothCall, removeNotes,
  saveBoothCall, statusCall, ticketWord, timeField, undoVisitCall, usingCall, type Booth, type BoothAnswers, type BoothFacts, type BoothStatus, type Visit,
} from "./booth-model";

export type BoothAt = { do: "add" } | { do: "edit" | "rest" | "open" | "visits" | "release" | "remove"; id: string } | { do: "use"; on: boolean };
type Shared = {
  eventId: string; /** 뒤의 화면이 이미 읽어 둔 부스. */ seed: BoothFacts; /** 계정 id → 이름. */ names: ReadonlyMap<string, string>; canEdit: boolean;
  onClose: () => void; onChanged: () => void; /** 끝난 일 한 줄. */ onDone: (text: string) => void;
};

const GONE = "다른 곳에서 이 부스를 지웠습니다. 창을 닫고 다시 확인해 주세요.";
const withBooth = (id: string, callsOf: (booth: Booth) => Call[] | string) => (latest: BoothFacts): Call[] | string => {
  const booth = latest.booths.find((one) => one.id === id);
  return booth ? callsOf(booth) : GONE;
};
const quoted = (name: string): string => `「${name}」${eulParticle(name)}`;

export default function BoothSteps({ at, ...shared }: Shared & { at: BoothAt }) {
  const booth = "id" in at ? shared.seed.booths.find((one) => one.id === at.id) ?? null : null;
  if ("id" in at && !booth) return <StepDialog stepKey="gone" small question="이미 없는 부스입니다" sub="다른 곳에서 지웠습니다." onClose={shared.onClose} primary={{ label: "확인", onPress: shared.onClose }} />;
  const ask = { ...shared, parse: boothFactsOf };
  if (at.do === "add") return <Answers {...shared} booth={null} />;
  if (at.do === "use") {
    return (
      <EventAsk {...ask} yes={at.on ? "사용하기" : "그만 쓰기"} calls={(latest) => (latest.using === at.on ? [] : [usingCall(latest, at.on)])}
        question={at.on ? "이 행사에서 부스를 쓸까요?" : "부스를 그만 쓸까요?"} sub={at.on ? "참가자 화면에 스탬프판이 생깁니다." : "참가자 화면에서 스탬프판과 부스 지도가 사라집니다. 만들어 둔 부스와 방문 기록은 지워지지 않습니다."}
        done={at.on ? "이제 이 행사에서 부스를 씁니다." : "부스를 쓰지 않습니다. 언제든 다시 켤 수 있습니다."} />
    );
  }
  if (!booth) return null;
  const name = boothName(booth);
  if (at.do === "edit") return <Answers {...shared} booth={booth} />;
  if (at.do === "visits") return <Visits {...shared} booth={booth} />;
  if (at.do === "release") {
    const keepers = (shared.seed.keepers[booth.id] ?? []).map((keeper) => ({ id: keeper.id, name: shared.names.get(keeper.accountId) ?? "이름을 알 수 없는 계정" }));
    return <ReleaseKeeper {...ask} place={name} keepers={keepers} still={(latest, id) => Boolean(latest.keepers[booth.id]?.some((one) => one.id === id))} />;
  }
  if (at.do === "remove") {
    return (
      <EventAsk {...ask} danger yes="지우기" question={`${quoted(name)} 지울까요?`} sub="되돌릴 수 없습니다. 참가자 스탬프판과 부스 지도에서도 사라집니다." notes={removeNotes(shared.seed, booth)} done={`${quoted(name)} 지웠습니다.`}
        calls={(latest) => { const now = latest.booths.find((one) => one.id === booth.id); return now ? [removeBoothCall(now)] : []; }} />
    );
  }
  const open = at.do === "open";
  return (
    <EventAsk {...ask} yes={open ? "운영하기" : "쉬기"} calls={withBooth(booth.id, (latest) => (latest.status === (open ? "OPEN" : "WAITING") ? [] : [statusCall(latest, open ? "OPEN" : "WAITING")]))}
      question={open ? `${quoted(name)} 다시 운영할까요?` : `「${name}」 부스를 잠시 쉴까요?`} done={open ? `${quoted(name)} 다시 운영합니다.` : `「${name}」 부스를 잠시 쉽니다.`}
      sub={open ? (shared.seed.stage === "LIVE" ? "누르면 바로 참가자를 받습니다." : "행사를 시작하면 참가자를 받습니다.") : "쉬는 동안에는 스탬프를 받을 수 없습니다. 언제든 다시 운영할 수 있습니다."} />
  );
}

type Step = "name" | "mode" | "all" | "status" | "zone" | "hours" | "time" | "limit" | "capacity" | "ticket" | "qty" | "picture";
const STATUS_CHOICES: ReadonlyArray<{ status: BoothStatus; title: string; note: string }> = [
  { status: "OPEN", title: "운영 중", note: "참가자를 받습니다" },
  { status: "WAITING", title: "쉬는 중", note: "잠시 받지 않습니다" },
  { status: "CLOSED", title: "끝남", note: "이 부스는 끝났습니다" },
];
const statusWord = (status: string): string => STATUS_CHOICES.find((one) => one.status === status)?.title ?? "정해 주세요";
/** 목록에서 그 답을 읽는 말. 그림은 말로 읽지 않는다. */
const answerWord = (booth: Booth, key: keyof BoothAnswers): string =>
  key === "name" || key === "zone" ? booth[key] : key === "mode" ? modeWord(booth.mode) : key === "status" ? statusWord(booth.status) : key === "limit" ? `${booth.limit}번` : key === "capacity" ? capacityWord(booth.capacity)
    : key === "startsAt" || key === "endsAt" ? hoursWord(booth) : key === "ticketKind" || key === "ticketQty" ? ticketWord(booth.ticketKind, booth.ticketQty) : "";

/** 새 부스 = 이름 → 인증 방식 → 확인. 고치기 = 바꿀 것을 누르기. */
function Answers({ eventId, seed, booth, onClose, onChanged, onDone }: Shared & { booth: Booth | null }) {
  const { facts, busy, error, setError, run } = useEventSteps(eventId, boothFactsOf, onChanged, seed);
  const editing = booth !== null;
  const [made, setMade] = useState<BoothAnswers>(newBooth);
  const now: BoothAnswers = booth ? facts?.booths.find((one) => one.id === booth.id) ?? booth : made;
  const used = booth ? (now as Booth).used : 0;
  const [step, setStep] = useState<Step>(editing ? "all" : "name");
  // 지금 화면에서 적고 있는 값. 화면이 바뀔 때 그 값으로 채운다.
  const [typed, setTyped] = useState("");
  const [until, setUntil] = useState("");
  const [kind, setKind] = useState<BoothAnswers["ticketKind"]>("INCREASE");
  const [picture, setPicture] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // 「이대로 추가할까요?」까지 온 뒤에 하나만 고치면 그 목록으로 돌아간다.
  const [reviewing, setReviewing] = useState(editing);

  function go(next: Step) {
    setError("");
    if (next === "name" || next === "zone") setTyped(now[next]);
    if (next === "limit") setTyped(String(now.limit));
    if (next === "capacity") setTyped(now.capacity ? String(now.capacity) : "");
    if (next === "picture") setPicture(now.stampImage);
    if (next === "time") {
      const day = /^\d{4}-\d{2}-\d{2}$/.test(seed.date) ? seed.date : "";
      const bare = !now.startsAt && !now.endsAt;
      setTyped(timeField(now.startsAt) || (bare && day && seed.start ? `${day}T${seed.start}` : ""));
      setUntil(timeField(now.endsAt) || (bare && day && seed.end ? `${day}T${seed.end}` : ""));
    }
    if (next === "all") setReviewing(true);
    setStep(next);
  }
  /** 고치는 중이면 바로 저장하고 목록으로 돌아간다. 새로 만드는 중이면 답을 들고 다음으로 간다. */
  async function answer(patch: Partial<BoothAnswers>, next: Step = "all") {
    if (busy) return;
    if (!editing) { setMade({ ...made, ...patch }); go(reviewing ? "all" : next); return; }
    const calls = (latest: Booth) => { const moved = movedKey(now, latest, patch); return moved ? movedWords(answerWord(latest, moved)) : [saveBoothCall(latest, { ...latest, ...patch })]; };
    if (await run(withBooth(booth.id, calls))) go("all");
  }
  async function add() {
    if (!(await run(() => [saveBoothCall(null, made)]))) return;
    onDone(`${quoted(made.name)} 추가했습니다.`);
    onClose();
  }

  const changed = step === "name" || step === "zone" ? typed.trim() !== now[step] : step === "limit" ? typed !== String(now.limit) : step === "capacity" ? (Number(typed) || 0) !== now.capacity : step === "picture" ? picture !== now.stampImage : false;
  const back = reviewing ? () => go("all") : undefined;
  const common = { busy, error, onClose, onBack: back, quit: editing ? (changed ? QUIT_EDITING : null) : made.name || typed ? QUIT_MAKING : null };
  const write = (value: string) => { setError(""); setTyped(value); };
  const save = (onPress: () => void, disabled = false): StepAction => ({ label: editing ? "바꾸기" : "다음", onPress, disabled });

  if (step === "name") {
    const name = typed.trim();
    return (
      <StepDialog {...common} stepKey="name" progress={reviewing ? undefined : 0.3} question="부스 이름이 무엇인가요?" sub="참가자 스탬프판과 QR 안내판에 이 이름이 나옵니다." primary={save(() => void answer({ name }, "mode"), !name)}>
        <StepInput label="부스 이름" value={typed} maxLength={NAME_MAX} placeholder="예: 클라우드 체험" onValue={write} />
      </StepDialog>
    );
  }
  if (step === "mode") {
    return (
      <StepDialog {...common} stepKey="mode" progress={reviewing ? undefined : 0.65} question="스탬프를 어떻게 찍어 주나요?" onBack={back ?? (() => go("name"))}>
        {MODE_CHOICES.map((one) => <StepChoice key={one.mode} title={one.title} note={one.note} selected={now.mode === null ? undefined : now.mode === one.mode} go={!reviewing} disabled={busy} data-choice={one.mode} onPress={() => void answer({ mode: one.mode })} />)}
      </StepDialog>
    );
  }
  if (step === "status") {
    return (
      <StepDialog {...common} stepKey="status" question="지금 어떤 상태인가요?">
        {STATUS_CHOICES.map((one) => <StepChoice key={one.status} title={one.title} note={one.note} selected={now.status === one.status} disabled={busy} data-choice={one.status} onPress={() => void answer({ status: one.status })} />)}
      </StepDialog>
    );
  }
  if (step === "zone") {
    const zones = [...new Set([...seed.booths.map((one) => one.zone), "A구역", "B구역", "C구역"])].filter(Boolean).slice(0, 6);
    return (
      <StepDialog {...common} stepKey="zone" question="어느 구역에 있나요?" sub="참가자가 부스를 찾을 때 봅니다. 없으면 비워 두세요." primary={save(() => void answer({ zone: typed.trim() }))}>
        <StepInput label="구역" value={typed} maxLength={ZONE_MAX} placeholder="예: A구역" onValue={write} />
        <StepChips label="구역 고르기" items={zones} onPick={write} />
      </StepDialog>
    );
  }
  if (step === "hours") {
    const always = !now.startsAt && !now.endsAt;
    return (
      <StepDialog {...common} stepKey="hours" question="언제 운영하나요?">
        <StepChoice title="행사 내내" note="시간을 따로 정하지 않습니다" selected={always} disabled={busy} data-choice="always" onPress={() => void answer({ startsAt: "", endsAt: "" })} />
        <StepChoice title="시간 정하기" note={always ? "정한 시간에만 받습니다" : hoursWord(now)} selected={!always} go disabled={busy} data-choice="time" onPress={() => go("time")} />
      </StepDialog>
    );
  }
  if (step === "time") {
    const next = () => { const hours = hoursFrom(now, { start: typed, end: until }); if (typeof hours === "string") setError(hours); else void answer(hours); };
    return (
      <StepDialog {...common} stepKey="time" question="몇 시부터 몇 시까지인가요?" sub="한국 시간입니다. 한쪽을 비우면 그쪽은 제한이 없습니다." onBack={() => go("hours")} primary={save(next)}>
        <StepRow unit="부터"><StepInput label="시작" type="datetime-local" look="row" value={typed} onValue={write} /></StepRow>
        <StepRow unit="까지"><StepInput label="끝" type="datetime-local" look="row" value={until} onValue={(value) => { setError(""); setUntil(value); }} /></StepRow>
      </StepDialog>
    );
  }
  if (step === "limit") {
    const limit = Number(typed);
    // 예전에 한도보다 크게 저장해 둔 값은 그대로 둘 수 있다.
    const problem = typed && (limit < 1 || (limit > LIMIT_MAX && limit !== now.limit)) ? `1번에서 ${LIMIT_MAX}번 사이로 적어 주세요.` : "";
    return (
      <StepDialog {...common} stepKey="limit" question="한 사람이 몇 번까지 찍을 수 있나요?" sub="참가자 스탬프판에 그 수만큼 칸이 생깁니다." error={error || problem} primary={save(() => void answer({ limit }), !typed || problem !== "")}>
        <StepRow unit="번"><StepInput label="한 사람이 찍는 횟수" look="count" numeric maxLength={2} value={typed} onValue={write} /></StepRow>
      </StepDialog>
    );
  }
  if (step === "capacity") {
    const capacity = Number(typed) || 0;
    const problem = capacity > 0 && capacity < used ? `이미 ${used.toLocaleString("ko-KR")}번 찍었습니다. 그보다 적게 정할 수 없습니다.` : "";
    return (
      <StepDialog {...common} stepKey="capacity" question="준비한 수량이 몇 개인가요?" sub="찍을 때마다 하나씩 줄고, 다 나가면 더 받지 않습니다." error={error || problem} primary={save(() => void answer({ capacity }), !typed || problem !== "")}
        link={{ label: "수량을 정하지 않기", onPress: () => void answer({ capacity: 0 }) }}>
        <StepRow unit="개"><StepInput label="준비한 수량" look="count" numeric maxLength={6} value={typed} onValue={write} /></StepRow>
        <StepChips label="자주 쓰는 수량" items={["50", "100", "200"]} onPick={write} />
      </StepDialog>
    );
  }
  if (step === "ticket") {
    return (
      <StepDialog {...common} stepKey="ticket" question="이 부스에서 이용권은 어떻게 되나요?" sub="이용권은 참가자가 부스에서 모으거나 쓰는 표입니다.">
        {TICKET_CHOICES.map((one) => (
          <StepChoice key={one.kind} title={one.title} note={one.note} selected={now.ticketKind === one.kind} go={one.kind !== "NONE"} disabled={busy} data-choice={one.kind}
            onPress={() => { if (one.kind === "NONE") { void answer({ ticketKind: "NONE" }); return; } setKind(one.kind); setTyped(String(now.ticketQty)); setError(""); setStep("qty"); }} />
        ))}
      </StepDialog>
    );
  }
  if (step === "qty") {
    const qty = Number(typed);
    const problem = typed && qty < 1 ? `1장에서 ${TICKET_MAX}장 사이로 적어 주세요.` : "";
    return (
      <StepDialog {...common} stepKey="qty" question={kind === "INCREASE" ? "한 번 찍을 때 몇 장을 주나요?" : "한 번 찍을 때 몇 장을 받나요?"} error={error || problem} onBack={() => go("ticket")} primary={save(() => void answer({ ticketKind: kind, ticketQty: qty }), !typed || problem !== "")}>
        <StepRow unit="장"><StepInput label="이용권 장수" look="count" numeric maxLength={2} value={typed} onValue={write} /></StepRow>
      </StepDialog>
    );
  }
  if (step === "picture") {
    return (
      <StepDialog {...common} stepKey="picture" question="스탬프에 어떤 그림을 쓸까요?" sub="정사각형 그림이 가장 잘 맞습니다. 고르지 않으면 기본 스탬프가 찍힙니다." primary={save(() => void answer({ stampImage: picture }), loading)}>
        <PhotoPick eventId={eventId} name="스탬프 그림" value={picture ? { fileId: picture, name: "" } : null} disabled={busy} onValue={(file) => setPicture(file?.fileId ?? null)} onBusy={setLoading} onError={setError} />
      </StepDialog>
    );
  }
  const locked = editing && used > 0;
  const lines = (
    <>
      <StepLine label="이름" value={now.name || "정해 주세요"} disabled={busy} onPress={() => go("name")} />
      {editing ? <StepLine label="상태" value={statusWord(now.status)} disabled={busy} onPress={() => go("status")} /> : null}
      <StepLine label="인증 방식" value={modeWord(now.mode)} disabled={busy || locked} onPress={() => go("mode")} />
      <StepLine label="구역" value={now.zone || "없음"} disabled={busy} onPress={() => go("zone")} />
      <StepLine label="운영 시간" value={hoursWord(now)} disabled={busy} onPress={() => go("hours")} />
      <StepLine label="한 사람이 찍는 횟수" value={`${now.limit}번`} disabled={busy} onPress={() => go("limit")} />
      <StepLine label="준비한 수량" value={capacityWord(now.capacity)} disabled={busy} onPress={() => go("capacity")} />
      <StepLine label="이용권" value={ticketWord(now.ticketKind, now.ticketQty)} disabled={busy || locked} onPress={() => go("ticket")} />
      <StepLine label="스탬프 그림" value={now.stampImage ? "올린 그림" : "기본 스탬프"} disabled={busy} onPress={() => go("picture")} />
      {locked ? <StepNote>이미 다녀간 사람이 있어 인증 방식과 이용권은 바꿀 수 없습니다.</StepNote> : null}
    </>
  );
  if (editing) return <StepDialog {...common} stepKey="all" question="바꿀 것을 누르세요" sub={`「${boothName(now)}」 부스입니다.`} onBack={undefined}>{lines}</StepDialog>;
  return (
    <StepDialog {...common} stepKey="all" progress={1} question="이대로 추가할까요?" sub="바꿀 것이 있으면 누르세요." onBack={() => { setReviewing(false); setError(""); setStep("mode"); }} primary={{ label: "추가하기", onPress: () => void add() }}>
      {lines}
      {seed.stage === "LIVE" ? <StepNote>추가하면 바로 참가자를 받을 수 있습니다.</StepNote> : null}
    </StepDialog>
  );
}

const visitNote = (visit: Visit): string => [
  whenWords(visit.at), visit.delta ? `이용권 ${visit.delta > 0 ? "+" : "−"}${Math.abs(visit.delta)}장${visit.balance === null ? "" : ` (합계 ${visit.balance}장)`}` : "", visit.undone && visit.reason ? `취소 이유: ${visit.reason}` : "",
].filter(Boolean).join(" · ");

/** 최근 방문. 잘못 찍은 것은 이유를 적고 취소한다. 기록은 지워지지 않고 「취소함」으로 남는다. */
function Visits({ eventId, seed, booth, canEdit, onClose, onChanged }: Shared & { booth: Booth }) {
  const { facts, busy, error, setError, run } = useEventSteps(eventId, boothFactsOf, onChanged, seed);
  const now = facts ?? seed;
  const [picked, setPicked] = useState<Visit | null>(null);
  const [why, setWhy] = useState("");
  const [told, setTold] = useState("");
  const all = (now.visits ?? []).filter((visit) => visit.boothId === booth.id);
  const count = now.booths.find((one) => one.id === booth.id)?.used ?? 0;
  const people = now.visitors?.byBooth[booth.id] ?? 0;

  async function undo(visit: Visit) {
    const done = await run((latest) => (latest.visits?.find((one) => one.id === visit.id)?.undone ? "이미 취소한 방문입니다." : [undoVisitCall(visit.id, why.trim())]));
    if (!done) return;
    setTold([
      `${visit.name || "참가자"}님의 방문을 취소했습니다.`, done.data.rewardCancelled === true ? "완주 기준에 못 미쳐 완주 경품도 취소했습니다." : "",
      done.data.rewardReceived === true ? "완주 경품은 이미 받아 갔습니다. 현장에서 돌려받고 「경품 지급」에서 수령을 취소해 주세요." : "",
    ].filter(Boolean).join(" "));
    setPicked(null);
  }

  if (picked) {
    return (
      <StepDialog stepKey="why" question={`${picked.name || "이 참가자"}님의 방문을 취소할까요?`} sub="왜 취소하는지 적어 주세요. 스탬프가 사라지고, 기록에는 「취소함」으로 남습니다." busy={busy} error={error} onClose={onClose} onBack={() => { setError(""); setPicked(null); }}
        primary={{ label: "방문 취소하기", danger: true, disabled: !why.trim(), onPress: () => void undo(picked) }}>
        <StepInput label="취소하는 이유" value={why} maxLength={REASON_MAX} placeholder="예: 다른 사람 티켓을 찍음" onValue={(value) => { setError(""); setWhy(value); }} />
        <StepChips label="자주 쓰는 이유" items={["다른 사람 티켓을 찍음", "두 번 찍음", "참가자가 요청함"]} onPick={setWhy} />
      </StepDialog>
    );
  }
  return (
    <StepDialog stepKey="visits" question={`「${boothName(booth)}」 방문 기록`} error={error} onClose={onClose} secondary={{ label: "닫기", onPress: onClose }}
      sub={now.visits === null ? "방문 기록을 읽지 못했습니다. 잠시 뒤 다시 열어 주세요." : all.length ? `${count.toLocaleString("ko-KR")}회 · 참가자 ${people.toLocaleString("ko-KR")}명${canEdit ? ". 잘못 찍은 방문은 눌러서 취소합니다." : ""}` : "아직 다녀간 사람이 없습니다."}>
      {told ? <StepNote>{told}</StepNote> : null}
      {all.slice(0, VISITS_SHOWN).map((visit) => (
        <StepChoice key={visit.id} flat title={visit.name || "이름을 알 수 없음"} note={visitNote(visit)} tag={visit.undone ? "취소함" : undefined} tagTone="bad" go={canEdit && !visit.undone} disabled={!canEdit || visit.undone}
          onPress={() => { setError(""); setWhy(""); setTold(""); setPicked(visit); }} />
      ))}
      {all.length > VISITS_SHOWN ? <StepNote>최근 {VISITS_SHOWN}번만 보입니다.</StepNote> : null}
    </StepDialog>
  );
}
